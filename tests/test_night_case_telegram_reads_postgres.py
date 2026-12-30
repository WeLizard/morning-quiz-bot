"""Every read of a case through the real app by a player signed in through Telegram.

The Telegram channel opens a READ ONLY transaction for a read (storage/mini_app.py), a guest reads in an ordinary one.
A read that asks for a row lock works for the guests of the test tables and answers 503 to everybody who came from
Telegram: on 2026-12-24 the feed and the host's status of a live game failed so. The test walks all GET routes of the
case, so a new one has to be added to ``PATHS`` and is checked the same way.
"""
import tempfile
import time
import unittest
from pathlib import Path

import httpx

from application.night_case import NightCaseApplicationService
from config.night_case_ai_runtime import NightAIRuntimeSettings
from config.night_case_ai import ModelCapabilities, ProfileRegistry
from storage.models import AccountIdentity, NightGameSealed, User
from storage.night_ai import KeyRing
from tests import test_night_case_application as base
from tests import test_night_case_nudges_postgres as reminders
from tests.test_mini_app import ORIGIN, TOKEN, signed
from web.mini_app import MiniAppSettings, create_app
from web.night_case_ai_wiring import NightAIWiring

GAME = '/api/night-case/games/{game_id}'
# Route -> the requests to make: (what is filled into the path, query).
PATHS = {
    '/api/night-case/bootstrap': [({}, {})],
    '/api/night-case/mine': [({}, {})],
    '/api/night-case/ai/presets': [({}, {})],
    '/api/night-case/ai/offers': [({}, {})],
    '/api/rooms/{room_id}/night-case/current': [({}, {})],
    GAME + '/view': [({}, {})],
    GAME + '/talk': [({}, {})],
    GAME + '/survey': [({}, {})],
    GAME + '/ai': [({}, {})],
    GAME + '/history': [({}, {'stream': stream, 'latest': latest}) for stream in ('public', 'self', 'messages') for latest in ('true', 'false')],
    GAME + '/messages/{message_id}': [({}, {})],
}
STARTED = {GAME + '/history', GAME + '/messages/{message_id}'}      # nothing to read before the start
ENDED = {GAME + '/survey'}                                          # asked after the end


class NightCaseTelegramReadsPostgresTests(unittest.IsolatedAsyncioTestCase):
    service = base.NightApplicationPostgresTests.service
    lobby_command = base.NightApplicationPostgresTests.lobby_command
    lobby = base.NightApplicationPostgresTests.lobby
    ready_lobby = base.NightApplicationPostgresTests.ready_lobby
    running = base.NightApplicationPostgresTests.running
    player_command = base.NightApplicationPostgresTests.player_command
    tick = reminders.NightCaseNudgePostgresTests.tick
    asyncTearDown = base.NightApplicationPostgresTests.asyncTearDown

    async def asyncSetUp(self):
        await base.NightApplicationPostgresTests.asyncSetUp(self)
        self.users = {account: 7_000_000_000 + account.int % 1_000_000_000 for account in (*self.accounts[:2], self.accounts[4])}
        async with self.db.transaction() as session:
            for account, user in self.users.items():
                session.add(User(id=user, display_name='Игрок', account_id=account))
            await session.flush()
            session.add_all([AccountIdentity(account_id=account, provider='telegram', provider_subject=str(user), verified_at=self.now)
                             for account, user in self.users.items()])
        settings = NightAIRuntimeSettings(enabled=True, external_allowed=True, environment_id='telegram-reads', deployment_id='test',
            manifest_path=Path(tempfile.gettempdir()).resolve() / 'unused.json', master_keys=KeyRing('k1', {'k1': b'v' * 32}),
            receipt_keys=KeyRing('r1', {'r1': b'h' * 32}))
        wiring = NightAIWiring(settings=settings, registry=ProfileRegistry.cloud({('openai', 'safe-model'): ModelCapabilities()}),
                               clock=lambda: self.now, narration_ready=True)
        self.app = create_app(database=self.db, settings=MiniAppSettings(TOKEN, ORIGIN, offline=True), night_case_enabled=True,
            night_ai_wiring=wiring, night_case_service_factory=lambda session: NightCaseApplicationService(session, lambda: self.now, self.registry))

    async def signed_in(self, account):
        client = httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url=ORIGIN,
                                   headers={'X-Night-Expected-Viewer': str(account)}, params={'identity': 'telegram'})
        self.addAsyncCleanup(client.aclose)
        entered = await client.post('/api/mini/session', json={'init_data': signed(self.users[account], date=int(time.time()))})
        self.assertEqual(entered.status_code, 200, entered.text)
        return client

    async def read_everything(self, client, game, skip=(), **fill):
        for route, requests in PATHS.items():
            if route in skip:
                continue
            for _, query in requests:
                answer = await client.get(route.format(room_id=self.room, game_id=game, **{'message_id': '-', **fill}), params=query)
                with self.subTest(route=route, query=query, client=str(client.headers['x-night-expected-viewer'])):
                    self.assertEqual(answer.status_code, 200, answer.text)

    def test_every_read_route_of_the_case_is_listed_here(self):
        found = set()

        def walk(routes):
            for route in routes:
                if 'GET' in (getattr(route, 'methods', None) or ()) and 'night-case' in route.path and '/admin/' not in route.path:
                    found.add(route.path)
        walk(self.app.routes)
        self.assertEqual(found, set(PATHS))

    async def test_a_lobby_a_running_and_a_closed_case_are_read_from_telegram(self):
        game, _, start_command = await self.ready_lobby()
        owner, guest = [await self.signed_in(account) for account in self.accounts[:2]]
        for client in (owner, guest):
            await self.read_everything(client, game, skip=STARTED | ENDED)
        async with self.db.transaction() as session:
            await self.service(session).start_game(account_id=self.owner, game_id=game, command=start_command)
        command = await self.player_command(game, self.owner, 'say', {'channel': 'square', 'recipients': [], 'text': 'Кто видел ключ?'})
        async with self.db.transaction() as session:
            said = await self.service(session).execute(account_id=self.owner, game_id=game, command=command)
        self.assertTrue(said['receipt']['accepted'], said)
        async with self.db.transaction() as session:
            line = (await self.service(session).history(account_id=self.owner, game_id=game, stream='messages'))['items'][0]
        for client in (owner, guest):
            await self.read_everything(client, game, skip=ENDED, message_id=line['id'])
            self.assertEqual((await client.get(GAME.format(game_id=game) + '/survey')).status_code, 404, 'not before the end')
        feed = await guest.get(GAME.format(game_id=game) + '/history', params={'stream': 'messages', 'latest': 'true'})
        self.assertEqual([row['text'] for row in feed.json()['items']], ['Кто видел ключ?'])
        self.assertEqual((await owner.get(GAME.format(game_id=game) + '/ai')).json()['can_configure'], True, 'the one who started keeps the controls')
        for i in range(40):
            async with self.db.transaction() as session:
                if (await session.get(NightGameSealed, game)).lifecycle == 'finished':
                    break
            await self.tick(game, f'telegram-end-{i:03d}')
        else:
            self.fail('the case did not end')
        for client in (owner, guest):
            await self.read_everything(client, game, message_id=line['id'])

    async def test_who_missed_the_start_reads_the_way_in_and_sits_down_from_telegram(self):
        game, *_ = await self.running()
        client = await self.signed_in(self.accounts[4])        # in the company, not at the table
        view = await client.get(GAME.format(game_id=game) + '/view')
        self.assertEqual(view.status_code, 200, view.text)
        late = view.json()['late']
        self.assertEqual((view.json()['self'], len(late['players']), len(late['heroes'])), (None, 4, 8))
        for route in ('/api/night-case/bootstrap', '/api/night-case/mine', f'/api/rooms/{self.room}/night-case/current'):
            answer = await client.get(route)
            self.assertEqual(answer.status_code, 200, answer.text)
        for route, query in (('/history', {'stream': 'public'}), ('/ai', {}), ('/survey', {})):
            self.assertEqual((await client.get(GAME.format(game_id=game) + route, params=query)).status_code, 404, route)
        command = {'command_id': 'late-seat-telegram', 'character_id': late['heroes'][0]['id'], 'name': 'Опоздавший'}
        headers = {'Origin': ORIGIN, 'X-Mini-CSRF': '1', 'X-Guest-CSRF': '1'}
        taken = await client.post(GAME.format(game_id=game) + '/late-seat', json={**command, 'character_id': 'nobody'}, headers=headers)
        self.assertEqual((taken.status_code, taken.json()['code']), (409, 'seat_taken'), taken.text)
        for _ in range(2):                                     # the second is the retry after a lost answer
            sat = await client.post(GAME.format(game_id=game) + '/late-seat', json=command, headers=headers)
            self.assertEqual((sat.status_code, sat.json()['receipt']['accepted']), (200, True), sat.text)
        await self.read_everything(client, game, skip=ENDED | {GAME + '/messages/{message_id}'})
        view = (await client.get(GAME.format(game_id=game) + '/view')).json()
        self.assertEqual((view['self']['character_id'], 'late' in view), (command['character_id'], False))


if __name__ == '__main__':
    unittest.main()
