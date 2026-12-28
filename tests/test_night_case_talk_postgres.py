"""Live talk on a real database: the line, the reply job, the (fake) provider and what the table reads back."""
from datetime import timedelta, timezone
import hashlib
import json
import os
import unittest
from unittest.mock import patch
from uuid import uuid4
from zoneinfo import ZoneInfo

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import func, select, update
from sqlalchemy.exc import DBAPIError

from application.night_case import AvailabilityDecision, CompletedOutage, NightCaseError
from application.night_case_ai_dispatch import RENDER_TEMPLATE_HASH
from application.night_case_ai_narration import NightAINarrationWorker
from application.night_case_director import NightCaseDirectorHook
from application.night_case_talk import ASKED_ONLY, BURST_WINDOW, TALK_KIND, NightCaseTalk, NightTableCaller, TransitionHooks
from domain.night_case_host import FAILED_RESTS, IN_FLOW, PAUSE, RESTS, SILENCE
from domain.night_case_talk_limits import FLOOD_WINDOW, PER_VOICE
from storage.models import NightGameSealed, NightNarratorLimit, NightRenderJob, NightTalkLine, NightTalkTable
from storage.night_ai_models import NightAIBinding, NightAIGameControl
from storage.night_cases import canonical_json
from tests import test_night_ai_dispatch_application_postgres as harness

KEPT, TOLD = 'Крутит пуговицу и молчит.', 'Ключ от будки лежал у тебя в кармане.'
def voices_for(hero):
    return {
        'host': {'manner': 'Просто.', 'silence': ['Ведущий промолчал.'], 'openers': ['Открыто первое окно.', 'Поезд гудит вдали.'], 'moves': ['Погаси свет.', 'Устрой круг.']},
        'heroes': [{'character': hero, 'called': ['станционный'], 'manner': 'Коротко.', 'wants': 'Покоя.', 'life': {'base': 'Живёт при станции.'}, 'ties': [],
                    'talks': ['ask'], 'silence': ['Герой промолчал.'],
                    'hides': [{'id': 'key', 'topic': 'где был ключ', 'cover': KEPT,
                               'opens': [{'variants': 'all', 'on': ['proof_common'], 'text': TOLD}]}]}]}


class TalkPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        from tests.night_case_test_database import night_case_test_url
        if os.getenv('TEST_DATABASE_URL') != night_case_test_url():
            raise RuntimeError('talk PG requires TEST_DATABASE_URL to match the guarded Night Case URL')
        base = self.base = harness.DispatchApplicationPostgresTests('test_scene_dispatch_comes_from_legal_published_proofs')
        voices = patch('application.night_case_talk.voices_of', lambda case: voices_for(self.hero))
        self.hero = 'nobody_yet'   # who is free is known only once the seats are dealt
        voices.start()
        self.addCleanup(voices.stop)
        await base.asyncSetUp()
        # The case opens at half past seven in the evening: the window is long, whatever hour the test itself runs at.
        evening = base.now.astimezone(ZoneInfo('Europe/Berlin')).replace(hour=19, minute=30, second=0, microsecond=0)
        base.now = (evening if evening > base.now else evening + timedelta(days=1)).astimezone(timezone.utc)

        def guard(sync):
            with Operations.context(MigrationContext.configure(sync)):
                harness.migration('0057').install_guard()
        async with base.db.engine.begin() as connection:
            await connection.run_sync(guard)
        self.addAsyncCleanup(base.cleanup)
        plain = base.service

        def service(session):
            app = plain(session)
            if self.hosting:
                app.transition_hook = TransitionHooks(session, NightCaseDirectorHook(session, template_hash=RENDER_TEMPLATE_HASH),
                                                      NightCaseTalk(session, app))
            return app
        self.hosting = False
        base.service = service
        base.dispatcher.app_factory = base.dispatcher.orchestration.factory = service
        self.answer = {'text': 'Не знаю, право слово.', 'used': []}
        base.backend.talk = lambda payload: {**({} if payload['kind'] == 'hero_reply' else {'wants_action': payload['kind'] == 'host_reply',
            'buttons': [row['id'] for row in payload['offers']]}), **self.answer}
        self.worker = NightAINarrationWorker(base.db, base.dispatcher, clock=lambda: base.now, owner='talk:test', talk=True)
        self.game, self.binding = await base.start()
        async with base.db.transaction() as s:
            state = (await s.get(NightGameSealed, self.game)).kernel
        self.hero = next(row['character_id'] for row in state['npcs'] if row['character_id'] != 'missing_keeper')
        self.seated = next(row['character_id'] for row in state['players'] if row['account_id'] == str(base.accounts[0]))

    async def say(self, text, *, to=None, shown=None, who=0, command_id=None):
        async with self.base.db.transaction() as s:
            return await NightCaseTalk(s, self.base.service(s)).post_talk(account_id=self.base.accounts[who], game_id=self.game,
                command={'command_id': command_id or uuid4().hex, 'text': text, 'to': to, 'shown': shown})

    async def read(self, who=0, seen=None):
        async with self.base.db.transaction() as s:
            return await NightCaseTalk(s, self.base.service(s)).get_talk(account_id=self.base.accounts[who], game_id=self.game, seen=seen)

    async def refused(self, code, *args, **kwargs):
        with self.assertRaises(NightCaseError) as caught:
            await self.say(*args, **kwargs)
        self.assertEqual(caught.exception.code, code)

    def sent(self):
        return self.base.backend.payloads[-1]

    async def test_hero_answers_everyone_in_the_room(self):
        page = await self.say('Что ты видел ночью?', to=self.hero)
        self.assertEqual([(line['voice'], line['state']) for line in page['lines']], [('player', 'said'), ('hero', 'waits')])
        self.assertIsNone(page['lines'][1]['text'])
        self.assertTrue(await self.worker.someone_waits())
        self.assertEqual((await self.worker.run_once()).get('completed'), 1)
        self.assertFalse(await self.worker.someone_waits())
        other = await self.read(who=1)
        self.assertEqual((other['lines'][1]['text'], other['lines'][1]['state']), (self.answer['text'], 'said'))
        self.assertEqual([line['mine'] for line in other['lines']], [False, False])
        self.assertNotEqual(other['rev'], page['rev'])
        self.assertEqual(await self.read(who=1, seen=other['rev']), {'enabled': True, 'rev': other['rev'], 'changed': False})
        self.assertEqual(self.sent()['kind'], 'hero_reply')
        self.assertEqual(self.sent()['line']['text'], 'Что ты видел ночью?')
        self.assertNotIn('PRIVATE_CANARY_', json.dumps(self.sent(), ensure_ascii=False))
        # The answer counts against the player who asked, not against the starter.
        await self.say('А вы?', to=self.hero, who=1)
        await self.worker.run_once()
        async with self.base.db.transaction() as s:
            spent = {row.scope: row.reserved_requests for row in await s.scalars(select(NightNarratorLimit).where(NightNarratorLimit.scope.like('nai:actor:%')))}
        self.assertEqual(spent, {f'nai:actor:{self.base.accounts[i]}:minute': 1 for i in (0, 1)})
        self.assertIn('Не знаю, право слово.', ' '.join(self.sent()['talk']), 'the hero remembers what was said')

    async def test_the_game_answers_for_a_player_who_is_away_until_he_is_back(self):
        async def status(value):
            async with self.base.db.transaction() as s:
                row = await s.get(NightGameSealed, self.game)
                kernel = json.loads(json.dumps(row.kernel))
                seat = next(p for p in kernel['players'] if p['account_id'] == str(self.base.accounts[1]))
                seat['status'], seat['missed_windows'] = value, 2 if value == 'fog' else 0
                row.kernel, row.snapshot_hash = kernel, hashlib.sha256(canonical_json(kernel, max_bytes=16 * 1024 * 1024)).hexdigest()
            return seat['character_id']
        self.hero = await status('active')
        page = await self.read()
        self.assertEqual((page['voices'], self.hero in page['people']), ([], True), 'a living player answers for himself')
        await status('fog')
        page = await self.read()
        self.assertEqual((page['voices'], self.hero in page['people']), ([self.hero], False))
        self.assertEqual((await self.read(who=1))['voices'], [], 'nobody talks to his own hero')
        page = await self.say('Где ты был ночью?', to=self.hero)
        self.assertEqual([line['voice'] for line in page['lines']], ['player', 'hero'])
        await self.worker.run_once()
        self.assertEqual(self.sent()['you_know'], [])
        self.assertNotIn(KEPT, json.dumps(self.sent(), ensure_ascii=False))
        self.assertEqual((await self.read())['lines'][-1]['text'], self.answer['text'])
        await status('active')
        page = await self.say('С возвращением!', to=self.hero)
        self.assertEqual((page['voices'], page['lines'][-1]['voice']), ([], 'player'), 'the hero is his again')

    async def test_secret_opens_when_its_clue_is_on_the_board(self):
        await self.say('Где ключ?', to=self.hero)
        await self.worker.run_once()
        self.assertIn(KEPT, ' '.join(self.sent()['you_keep']))
        self.assertNotIn(TOLD, json.dumps(self.sent(), ensure_ascii=False))
        await self.refused('invalid_command', 'Гляди.', to=self.hero, shown='proof_common')
        await self.base.open_route(self.game)
        await self.say('А это что?', to=self.hero, shown='proof_common')
        await self.worker.run_once()
        self.assertEqual(self.sent()['you_keep'], [])
        self.assertIn(TOLD, json.dumps(self.sent()['you_know'], ensure_ascii=False))
        self.assertTrue(self.sent()['shown'])
        self.assertEqual((await self.read())['lines'][2]['shown']['id'], 'proof_common')

    async def test_unfit_answer_is_asked_for_once_more_and_then_not_shown(self):
        self.answer = {'text': 'Это был Аполлинарий, ровно в 23:15.', 'used': []}
        await self.say('Кто это был?', to=self.hero)
        with self.assertLogs('application.night_case_ai_dispatch', 'WARNING') as told:
            await self.worker.run_once()
            self.assertEqual((await self.read())['lines'][-1]['state'], 'waits', 'the player still waits for a word')
            self.base.now += timedelta(seconds=2)
            await self.worker.run_once()
        self.assertEqual(len(self.base.backend.payloads), 2)
        self.assertEqual([('asking again' in row, 'rule of number' in row) for row in told.output], [(True, True), (False, True)])
        self.assertNotIn('Аполлинарий', ' '.join(told.output))
        self.assertEqual(await self.worker.run_once(), {}, 'not asked a third time')
        line = (await self.read())['lines'][-1]
        self.assertEqual((line['state'], line['text']), ('silent', 'Герой промолчал.'))
        self.answer = {'text': 'Не скажу.', 'used': []}
        await self.say('А всё-таки?', to=self.hero)
        await self.worker.run_once()
        self.assertNotIn('промолчал', ' '.join(self.sent()['talk']), 'silence is not something the hero said')

    async def test_a_second_answer_that_fits_is_shown(self):
        self.answer = {'text': 'Это был Аполлинарий.', 'used': []}
        await self.say('Кто это был?', to=self.hero)
        await self.worker.run_once()
        self.answer = {'text': 'Не разглядел.', 'used': []}
        self.base.now += timedelta(seconds=2)
        await self.worker.run_once()
        self.assertEqual([(line['state'], line['text']) for line in (await self.read())['lines']][1:], [('said', 'Не разглядел.')])

    async def test_retry_sends_the_same_bytes_whatever_was_said_meanwhile(self):
        self.base.backend.inference_statuses = [503]
        await self.say('Слышишь меня?', to=self.hero)
        await self.worker.run_once()
        self.assertEqual((await self.read())['lines'][-1]['state'], 'waits')
        first = self.sent()
        await self.say('Тише, он думает.', to='all', who=1)
        self.base.now += timedelta(seconds=5)
        self.assertEqual((await self.worker.run_once()).get('completed'), 1)
        self.assertEqual(self.sent(), first)
        self.assertEqual([line['state'] for line in (await self.read())['lines']], ['said'] * 3)
        for change in ({'request': {'kind': 'hero_reply'}}, {'reply_to': None}):
            with self.assertRaisesRegex(DBAPIError, 'night_history_immutable'):
                async with self.base.db.transaction() as s:
                    await s.execute(update(NightTalkLine).where(NightTalkLine.voice == 'hero').values(**change))

    async def test_the_host_speaks_after_a_restart_before_anybody_moves(self):
        ended = self.base.now + timedelta(seconds=40)
        outage = CompletedOutage('restart-' + uuid4().hex, self.base.now + timedelta(seconds=10), ended)
        plain = self.base.service

        async def availability(context): return AvailabilityDecision(False, (outage,))

        def service(session):
            app = plain(session)
            app.availability_hook = availability
            return app
        self.base.service = service
        self.base.dispatcher.app_factory = self.base.dispatcher.orchestration.factory = service
        self.base.now = ended + timedelta(seconds=5)
        await self.say('Ты ещё тут?', to=self.hero)
        with self.assertLogs('application.night_case_ai_narration', 'WARNING'):
            await self.worker.run_once()
        self.assertEqual((await self.read())['lines'][-1]['state'], 'waits')
        self.assertEqual(self.base.backend.payloads, [])
        async with self.base.db.transaction() as s:
            await service(s).catch_up(game_id=self.game)
        self.base.now += timedelta(seconds=5)
        self.assertEqual((await self.worker.run_once()).get('completed'), 1)
        line = (await self.read())['lines'][-1]
        self.assertEqual((line['state'], line['text']), ('said', self.answer['text']))

    async def test_late_answer_leaves_the_authored_words(self):
        await self.say('Ау?', to=self.hero)
        self.base.now += timedelta(minutes=3)
        line = (await self.read())['lines'][-1]
        self.assertEqual((line['state'], line['text']), ('silent', 'Герой промолчал.'))
        self.assertEqual(await self.worker.run_once(), {})

    async def test_lost_response_and_changed_command(self):
        first = await self.say('Кто здесь?', to=self.hero, command_id='same-command')
        self.assertEqual(await self.say('Кто здесь?', to=self.hero, command_id='same-command'), first)
        await self.refused('command_conflict', 'Кто там?', to=self.hero, command_id='same-command')

    async def test_host_is_called_by_name_and_offers_the_action(self):
        page = await self.say('Ведущий, я иду на станцию')
        self.assertEqual((page['lines'][0]['to'], page['lines'][1]['voice']), ('host', 'host'))
        await self.worker.run_once()
        self.assertEqual(self.sent()['kind'], 'host_reply')
        self.assertTrue((await self.read())['lines'][1]['act'])

    async def test_players_talk_freely_and_the_host_steps_in(self):
        for i in range(IN_FLOW - 1):
            page = await self.say(f'Реплика {i}', who=i % 2)
        self.assertTrue(all(line['voice'] == 'player' and line['to'] == 'all' for line in page['lines']))
        self.assertFalse(await self.worker.someone_waits())
        page = await self.say('И ещё одна', who=1)
        self.assertEqual(page['lines'][-1]['voice'], 'player', 'nobody asked the host: its word is seen only once it is said')
        await self.worker.run_once()
        self.assertEqual((await self.read())['lines'][-1]['voice'], 'host')
        self.assertEqual((self.sent()['kind'], self.sent()['line']), ('host_remark', None))
        self.assertFalse((await self.read())['lines'][-1]['act'])
        silent, players = self.sent()['silent'], self.sent()['players']
        self.assertEqual(len(silent), len(players) - 2, 'the host knows who has not said a word')
        self.assertTrue(set(silent) < set(players))

    async def test_words_left_in_the_air_are_picked_up_by_the_game(self):
        self.hosting = True
        await self.base.next_window(self.game)
        await self.worker.run_once()
        await self.say('Кто-нибудь тут есть?')
        self.assertEqual(await self.call(), 0, 'people have just spoken')
        self.base.now += PAUSE
        self.assertEqual(await self.call(), 1)
        self.assertEqual(await self.call(), 0, 'he is already thinking')
        asked = await self.answered()
        self.assertEqual((asked['kind'], asked['why']), ('host_remark', 'На последние слова никто не ответил.'))
        self.assertEqual((await self.read())['lines'][-1]['voice'], 'host')

    async def test_whoever_is_lost_is_answered_at_once_and_even_without_a_model(self):
        page = await self.say('Никто не понимает, как тут играть')
        self.assertEqual([(line['voice'], line['to']) for line in page['lines']], [('player', 'all'), ('host', 'all')])
        await self.worker.run_once()
        self.assertEqual((self.sent()['kind'], self.sent()['line']['text']), ('host_reply', 'Никто не понимает, как тут играть'))
        self.assertTrue(self.sent()['how'] and self.sent()['now'])
        self.base.backend.status = 401
        await self.say('Ведущий, что мне делать?', who=1)
        await self.worker.run_once()
        line = (await self.read())['lines'][-1]
        self.assertEqual((line['voice'], line['state']), ('host', 'said'))
        self.assertIn('«Показать столу»', line['text'])

    async def call(self):
        return await NightTableCaller(self.base.db, lambda session: self.base.service(session), clock=lambda: self.base.now).run_once()

    async def answered(self):
        """Lets the model give everything it was asked for; returns the last request of the talk."""
        while (await self.worker.run_once()).get('completed'):
            pass
        return next(row for row in reversed(self.base.backend.payloads) if 'talk' in row)

    async def quiet(self, start, end):
        """The quiet hours of the party: a real table has them at night, a test must not depend on the hour it runs at."""
        rules = patch('application.night_case_talk.after_quiet_hours', lambda now, doc: now if not start <= now < end else end)
        rules.start(); self.addCleanup(rules.stop)
        return rules

    async def test_a_quiet_table_is_stirred_once_each_time_in_another_way(self):
        self.hosting = True
        await self.quiet(self.base.now - timedelta(days=2), self.base.now - timedelta(days=1))
        moves = []
        for hour in range(2):
            await self.say('Сторож, вы тут?', to=self.hero)
            await self.answered()
            self.base.now += SILENCE - timedelta(minutes=1)
            self.assertEqual(await self.call(), 0)
            self.base.now += timedelta(minutes=1)
            self.assertEqual(await self.call(), 1)
            asked = await self.answered()
            self.assertEqual((asked['kind'], asked['line']), ('host_call', None))
            self.assertIn('тихо', asked['why'])
            self.assertEqual((await self.read())['lines'][-1]['text'], self.answer['text'])
            moves.append(asked['move'])
            self.base.now += SILENCE
            self.assertEqual(await self.call(), 0, 'nobody has answered: he does not talk into the void')
        self.assertEqual(moves, ['Погаси свет.', 'Устрой круг.'])

    async def test_the_hosts_words_bring_deeds_that_each_player_sees_for_himself(self):
        self.answer = {'text': 'Свет мигнул. Кто за что возьмётся? Станционный, а вы что молчите?', 'used': [], 'wants_action': False}
        await self.say('Никто не понимает, как тут играть')
        asked = await self.answered()
        offers = (await self.read())['lines'][-1]['offers']
        deeds = [row for row in offers if 'action_id' in row]
        self.assertTrue(deeds and all(set(row) == {'action_id', 'label', 'location'} for row in deeds))
        self.assertEqual([row for row in offers if 'character_id' in row], [{'character_id': self.hero}])
        self.assertEqual(len(asked['offers']), len(offers))
        self.assertTrue(all(any(row['label'] in told['text'] for told in asked['offers']) for row in deeds))
        page = await self.read()
        self.assertEqual((await self.read(seen=page['rev']))['changed'], False)
        async with self.base.db.transaction() as s:
            job = await s.scalar(select(NightRenderJob).where(NightRenderJob.game_id == self.game, NightRenderJob.kind == TALK_KIND))
            self.assertTrue(all(set(row) <= {'action', 'hero'} for row in job.frozen_view['offers']))
        with patch('application.night_case_talk.offers_for', lambda case, doc, offers, *, known, heroes: [{'known': sorted(known)}]):
            mine, others = [(await self.read(who=who))['lines'][-1]['offers'][0]['known'] for who in (0, 1)]
        async with self.base.db.transaction() as s:
            doc = (await s.get(NightGameSealed, self.game)).kernel
        for who, known in ((0, mine), (1, others)):
            self.assertEqual(known, sorted({row['observation_id'] for row in doc['knowledge'] if row['account_id'] == str(self.base.accounts[who])}))

    async def test_a_question_to_the_host_brings_deeds_and_a_named_deed_leaves_the_earlier_ones(self):
        self.answer = {'text': 'Свет мигнул. Кто за что возьмётся?', 'used': [], 'wants_action': False}
        await self.say('Что у нас дальше?', to='host')
        self.assertTrue((await self.answered())['offers'])
        first = (await self.read())['lines'][-1]
        self.assertTrue(first['offers'])
        self.answer = {'text': 'Рука тянется к щеколде.', 'used': [], 'wants_action': True}
        await self.say('Хочу осмотреть фонарь', to='host', who=1)
        await self.answered()
        lines = (await self.read())['lines']
        self.assertEqual((lines[-1]['act'], lines[-1]['offers']), (True, []))
        self.assertEqual([line['id'] for line in lines if line['offers']], [first['id']])

    async def test_the_button_of_a_hero_stands_only_under_words_said_to_him(self):
        deeds = lambda page: [row for row in page['lines'][-1]['offers'] if 'action_id' in row]
        asks = lambda page: [row for row in page['lines'][-1]['offers'] if 'character_id' in row]
        self.answer = {'text': 'Станционный, а вы что видели?', 'used': [], 'wants_action': False}
        await self.say('Что у нас дальше?', to='host')
        await self.answered()
        page = await self.read()
        self.assertEqual(asks(page), [{'character_id': self.hero}])
        self.assertEqual((await self.read())['rev'], page['rev'], 'the same after a reload')
        self.answer = {'text': 'Свет мигнул. Кто за что возьмётся?', 'used': [], 'wants_action': False}   # marks the hero and does not name him
        await self.say('А теперь?', to='host', who=1)
        await self.answered()
        page = await self.read()
        self.assertEqual(asks(page), [])
        self.assertTrue(deeds(page), 'the deeds he marked stay')
        async with self.base.db.transaction() as s:
            job = await s.scalar(select(NightRenderJob).where(NightRenderJob.game_id == self.game, NightRenderJob.kind == TALK_KIND).order_by(NightRenderJob.knowledge_revision))
            self.assertIn(self.hero, job.frozen_view['heroes'])

    async def test_words_about_a_find_stay_tied_to_it(self):
        await self.base.open_route(self.game)
        self.answer = {'text': 'Вижу впервые.', 'used': []}
        await self.say('А это что?', to=self.hero, shown='proof_common')
        await self.worker.run_once()
        shown = self.sent()['shown']
        self.assertEqual(set(shown), {'id', 'title', 'text', 'whose', 'not_seen'})
        self.assertTrue(any(row.startswith(shown['id'] + ' ') for row in self.sent()['board']))
        await self.say('А вообще как дела?', to=self.hero)
        await self.worker.run_once()
        self.assertIsNone(self.sent()['shown'])
        mark = f"о находке {shown['id']} «{shown['title']}»"
        asked, told = self.sent()['talk'][-2:]
        self.assertIn(mark, asked)
        self.assertIn(mark, told, 'the answer is tied to the find of the question')
        self.assertTrue(told.endswith('Вижу впервые.'))

    async def test_a_mark_the_shown_find_does_not_have_is_asked_again_and_never_shown(self):
        await self.base.open_route(self.game)
        self.answer = {'text': 'Это напечатано на машинке.', 'used': []}
        await self.say('А это что?', to=self.hero, shown='proof_common')
        with self.assertLogs('application.night_case_ai_dispatch', 'WARNING') as told:
            await self.worker.run_once()
        self.assertIn('rule of borrowed', told.output[0])
        first = self.sent()
        self.answer = {'text': 'Как это сделано, не разобрать.', 'used': []}
        self.base.now += timedelta(seconds=2)
        await self.worker.run_once()
        self.assertEqual(self.sent(), first, 'the same question')
        lines = (await self.read())['lines']
        self.assertEqual([(line['state'], line['text']) for line in lines[1:]], [('said', 'Как это сделано, не разобрать.')])

    async def test_nobody_is_woken_at_night(self):
        await self.say('Сторож, вы тут?', to=self.hero)
        await self.answered()
        self.base.now += SILENCE
        night = await self.quiet(self.base.now, self.base.now + timedelta(hours=1))
        self.assertEqual(await self.call(), 0)
        night.stop()
        await self.quiet(self.base.now - timedelta(days=2), self.base.now - timedelta(days=1))
        self.assertEqual(await self.call(), 1)

    async def test_a_guess_on_the_board_gets_its_scene_from_the_game_itself(self):
        self.hosting = True
        await self.base.next_window(self.game)
        await self.worker.run_once()
        await self.base.play(self.game, self.base.owner, 'claim', {'text': 'Он уехал утренним поездом'})
        self.assertTrue(await self.worker.someone_waits(), 'without a look of the worker')
        while (await self.worker.run_once()).get('completed'):
            pass
        asked = next(row for row in self.base.backend.payloads if row['kind'] == 'host_event')
        self.assertIn('«Он уехал утренним поездом»', asked['why'])

    async def test_a_party_without_a_host_is_not_looked_at(self):
        self.hosting = True
        await self.base.next_window(self.game)
        async with self.base.db.transaction() as s:
            await s.execute(update(NightAIGameControl).where(NightAIGameControl.game_id == self.game).values(current_binding_id=None))
        self.base.now += SILENCE
        self.assertEqual(await self.call(), 0)

    async def test_host_makes_a_scene_of_a_clue_laid_on_the_table(self):
        self.hosting = True
        await self.base.next_window(self.game)
        await self.base.open_route(self.game)
        # The opening of the hours is no word of its own: a clue laid right after it still gets its scene.
        self.assertEqual([line['state'] for line in (await self.read())['lines']], ['waits'])
        self.answer = {'text': 'Все смотрят на находку, и никто не тянется первым.', 'used': []}
        while (await self.worker.run_once()).get('completed'):
            pass
        clue = next(row for row in self.base.backend.payloads if row['kind'] == 'host_clue')
        self.assertTrue(clue['news'])
        self.assertTrue(any(clue['news'].endswith(row) for row in clue['board']))
        self.assertNotIn('PRIVATE_CANARY_', json.dumps(clue, ensure_ascii=False))
        page = await self.read()
        self.assertEqual([(line['voice'], line['text'], line['act']) for line in page['lines']], [('host', self.answer['text'], False)] * 2)

    async def test_a_failed_word_of_the_host_leaves_no_trace(self):
        self.hosting = True
        self.base.backend.status = 401
        await self.base.open_route(self.game)
        await self.worker.run_once()
        self.assertEqual((await self.read())['lines'], [])

    async def test_the_host_rests_between_its_own_words_and_saves_the_last_answers(self):
        async def own():
            async with self.base.db.transaction() as s:
                return await s.scalar(select(func.count()).select_from(NightRenderJob).where(NightRenderJob.game_id == self.game, NightRenderJob.kind == TALK_KIND))
        with patch('domain.night_case_host.IN_FLOW', 1):
            with patch('application.night_case_talk.REPLIES_PER_DAY', ASKED_ONLY):
                await self.say('Раз', to='all')
                self.assertEqual(await own(), 0)
            await self.say('Два', to='all')
            self.assertEqual(await own(), 1)
            await self.worker.run_once()
            await self.say('Три', to='all')
            self.assertEqual(await own(), 1)
            self.base.now += RESTS
            await self.say('Четыре', to='all')
            self.assertEqual(await own(), 2)
            self.answer = {'text': '<b>Нет</b>', 'used': []}
            for _ in range(2):   # refused, asked once more, refused again
                await self.worker.run_once()
                self.base.now += timedelta(seconds=2)
            self.base.now += RESTS
            await self.say('Пять', to='all')
            self.assertEqual(await own(), 2, 'he had no words: the next try is not in two minutes')
            self.base.now += FAILED_RESTS
            await self.say('Шесть', to='all')
            self.assertEqual(await own(), 3)

    async def test_a_spent_share_is_answered_without_the_model(self):
        for i in range(PER_VOICE):
            await self.say(f'Вопрос {i}', to=self.hero)
            await self.answered()
            self.base.now += FLOOD_WINDOW
        paid = len(self.base.backend.payloads)
        page = await self.say('И ещё вопрос', to=self.hero)
        line = page['lines'][-1]
        self.assertEqual((line['voice'], line['character_id'], line['state'], line['offers']), ('hero', self.hero, 'said', []))
        self.assertIn('до полуночи тебе больше не ответит', line['note'], 'the plain truth is told by the game, beside the words')
        self.assertNotIn('полуночи', line['text'])
        self.assertFalse(await self.worker.someone_waits())
        self.assertEqual(await self.worker.run_once(), {})
        self.assertEqual(len(self.base.backend.payloads), paid, 'the model was not asked')
        self.assertEqual((await self.read(who=1))['lines'][-1]['text'], line['text'])
        # Another player and another voice are still answered; the ready phrase is no part of what a model reads.
        await self.say('А мне ответите?', to=self.hero, who=1)
        await self.answered()
        self.assertEqual((await self.read())['lines'][-1]['text'], self.answer['text'])
        self.assertNotIn('до полуночи', ' '.join(self.sent()['talk']))
        await self.say('Что дальше?', to='host')
        await self.answered()
        self.assertEqual(self.sent()['kind'], 'host_reply')

    async def test_questions_one_after_another_wait_and_the_rules_are_told_anyway(self):
        for i in range(3):
            await self.say(f'Вопрос {i}', to=self.hero)
        await self.answered()
        paid = len(self.base.backend.payloads)
        self.assertIn('слишком часто', (await self.say('И ещё', to=self.hero))['lines'][-1]['note'])
        self.assertIn('«Показать столу»', (await self.say('Как тут играть?'))['lines'][-1]['text'])
        self.assertEqual((await self.worker.run_once(), len(self.base.backend.payloads)), ({}, paid))
        self.base.now += FLOOD_WINDOW
        self.assertEqual((await self.say('Теперь можно?', to=self.hero))['lines'][-1]['state'], 'waits')

    async def test_the_host_has_so_many_words_of_his_own_a_day(self):
        with patch('domain.night_case_host.IN_FLOW', 1), patch('application.night_case_talk.OWN_WORDS_PER_DAY', 1):
            for expected in (1, 1):
                await self.say('Ну и ночь', to='all')
                await self.answered()
                self.assertEqual(sum(row['kind'].startswith('host_') for row in self.base.backend.payloads), expected)
                self.base.now += RESTS
            await self.say('Ведущий, вы тут?')
            await self.answered()
            self.assertEqual(self.sent()['kind'], 'host_reply', 'asked, he answers')

    async def test_a_find_gets_his_word_when_the_chatter_of_the_day_is_spent(self):
        """The live party of 2026-12-26: twelve words by two in the afternoon, and the finds after them met silence."""
        self.hosting = True
        with patch('application.night_case_talk.OWN_WORDS_PER_DAY', 0):
            await self.base.open_route(self.game)
            await self.answered()
        self.assertIn('host_clue', [row['kind'] for row in self.base.backend.payloads])

    async def test_an_unfit_answer_is_asked_for_again_while_the_clock_runs(self):
        """The clock never stands still between two looks at it: a pause counted from the first of them must not fail."""
        def running():
            self.base.now += timedelta(milliseconds=5)
            return self.base.now
        self.answer = {'text': 'Это был Аполлинарий, ровно в 23:15.', 'used': []}
        await self.say('Кто это был?', to=self.hero)
        with patch.object(self.base.dispatcher, 'clock', running):
            self.assertEqual(await self.worker.run_once(), {'deferred': 1})
        self.base.now += timedelta(seconds=2)
        self.answer = {'text': 'Не скажу.', 'used': []}
        await self.worker.run_once()
        self.assertEqual((await self.read())['lines'][-1]['text'], 'Не скажу.')

    async def test_a_word_the_model_did_not_give_is_not_held_against_the_player(self):
        self.answer = {'text': '<b>Нет</b>', 'used': []}
        await self.say('Вопрос', to=self.hero)
        for _ in range(2):
            await self.worker.run_once()
            self.base.now += timedelta(seconds=2)
        self.assertEqual((await self.read())['lines'][-1]['state'], 'silent')
        self.answer = {'text': 'Не знаю.', 'used': []}
        for i in range(PER_VOICE):
            self.base.now += FLOOD_WINDOW
            await self.say(f'Вопрос {i}', to=self.hero)
            await self.answered()
            self.assertIsNone((await self.read())['lines'][-1]['note'])

    async def test_flood_and_strangers_are_refused(self):
        for i in range(8):
            await self.say(f'Раз {i}', to='all')
        await self.refused('rate_limited', 'Девять', to='all')
        self.base.now += BURST_WINDOW
        await self.say('Теперь можно', to='all')
        await self.refused('unavailable', 'Я мимо', to='all', who=4)
        await self.refused('invalid_command', 'Кому?', to=self.seated)
        await self.refused('invalid_command', 'а' * 501, to='all')
        await self.refused('invalid_command', '  ', to='all')

    async def test_host_opens_the_hours_even_without_a_model(self):
        self.hosting = True
        await self.base.next_window(self.game)
        async with self.base.db.transaction() as s:
            jobs = list(await s.scalars(select(NightRenderJob).where(NightRenderJob.game_id == self.game, NightRenderJob.kind == TALK_KIND)))
        self.assertEqual([job.fallback for job in jobs], ['Поезд гудит вдали.'])
        self.assertEqual((await self.read())['lines'][0]['state'], 'waits')
        self.base.backend.status = 401
        await self.worker.run_once()
        line = (await self.read())['lines'][0]
        self.assertEqual((line['state'], line['text'], line['voice']), ('said', 'Поезд гудит вдали.', 'host'))

    async def test_talk_never_holds_the_clock_of_the_party(self):
        self.hosting = True
        with patch.object(NightCaseTalk, '_reply', side_effect=RuntimeError('synthetic')):
            await self.base.next_window(self.game)
        self.assertEqual((await self.read())['lines'], [])

    async def test_a_reader_cannot_end_the_wait(self):
        await self.say('Ты тут?', to=self.hero)
        async with self.base.db.transaction() as s:
            job = await s.scalar(select(NightRenderJob.job_id).where(NightRenderJob.kind == TALK_KIND))
            with self.assertRaises(NightCaseError):
                await self.base.service(s).get_rendering(account_id=self.base.owner, game_id=self.game, job_id=job)
        self.assertEqual((await self.read())['lines'][-1]['state'], 'waits')

    async def test_days_share_leaves_the_stories_their_requests(self):
        with patch('application.night_case_talk.REPLIES_PER_DAY', 1):
            await self.say('Раз', to=self.hero)
            page = await self.say('Два', to=self.hero)
        self.assertEqual([line['voice'] for line in page['lines']], ['player', 'hero', 'player'])

    async def test_party_without_an_ai_host_has_no_talk(self):
        async with self.base.db.transaction() as s:
            await s.execute(update(NightAIGameControl).where(NightAIGameControl.game_id == self.game).values(current_binding_id=None))
        self.assertEqual(await self.read(), {'enabled': False})
        await self.refused('unavailable', 'Ау', to='all')

    async def test_older_lines_are_read_page_by_page(self):
        with patch('application.night_case_talk.SHOWN', 2):
            for words in ('Раз', 'Два', 'Три', 'Четыре', 'Пять'):
                page = await self.say(words, to='all')
            said, above = [line['text'] for line in page['lines']], page
            self.assertEqual((said, page['older']), (['Четыре', 'Пять'], True))
            while above['older']:
                async with self.base.db.transaction() as s:
                    above = await NightCaseTalk(s, self.base.service(s)).get_talk(account_id=self.base.accounts[1], game_id=self.game,
                                                                                 before=above['lines'][0]['id'])
                said = [line['text'] for line in above['lines']] + said
        self.assertEqual(said, ['Раз', 'Два', 'Три', 'Четыре', 'Пять'])
        with self.assertRaises(NightCaseError):
            async with self.base.db.transaction() as s:
                await NightCaseTalk(s, self.base.service(s)).get_talk(account_id=self.base.accounts[0], game_id=self.game, before=uuid4().hex)

    async def test_people_keep_talking_when_the_host_is_gone(self):
        async with self.base.db.transaction() as s:
            await s.execute(update(NightAIBinding).where(NightAIBinding.id == self.binding).values(health='auth_error'))
        page = await self.say('Ты слышишь?', to=self.hero)
        self.assertEqual([line['voice'] for line in page['lines']], ['player'])

    async def test_a_person_takes_the_hero_the_game_was_about_to_answer_for(self):
        self.hosting = True
        asked = await self.say('Где вы были ночью?', to=self.hero)
        self.assertEqual([line['state'] for line in asked['lines']], ['said', 'waits'])
        late = 4                                    # in the company, missed the start
        async with self.base.db.transaction() as s:
            await self.base.service(s).take_late_seat(account_id=self.base.accounts[late], game_id=self.game,
                command={'command_id': uuid4().hex, 'character_id': self.hero, 'name': 'Опоздавший'})
        before = len(self.base.backend.payloads)
        for _ in range(3):
            await self.worker.run_once()
        self.assertFalse([p for p in self.base.backend.payloads[before:] if p.get('kind') == 'hero_reply'], 'the game no longer speaks for this hero')
        page = await self.read(who=late)
        reply = next(line for line in page['lines'] if line['voice'] == 'hero')
        self.assertNotEqual(reply['text'], self.answer['text'])
        self.assertNotIn(self.hero, page['voices'])
        self.assertTrue(page['can_write'])
        spoken = (await self.say('А теперь?', to=self.hero))['lines']
        self.assertEqual((spoken[-1]['voice'], spoken[-1]['to']), ('player', self.hero), 'said to the person, and no model answers')
        self.assertIn(self.hero, (await self.read())['people'])
        self.assertNotIn(self.hero, page['people'], 'nobody speaks to himself')
        spoken = (await self.say('Теперь отвечаю я.', who=late))['lines']
        self.assertEqual([(line['voice'], line['character_id'], line['mine']) for line in spoken if line['text'] == 'Теперь отвечаю я.'], [('player', self.hero, True)])
        async with self.base.db.transaction() as s:
            table = await s.get(NightTalkTable, self.game)
        self.assertNotIn(self.hero, [seat['id'] for seat in table.voices], 'the group cannot call the hero any more')

    async def test_who_left_no_longer_hears_the_table(self):
        await self.say('Ну и ночь', to='all')
        await self.base.play(self.game, self.base.accounts[1], 'forfeit')
        with self.assertRaises(NightCaseError):
            await self.read(who=1)
        await self.refused('unavailable', 'Я ещё тут', to='all', who=1)
        async with self.base.db.transaction() as s:
            self.assertEqual(await s.scalar(select(func.count()).select_from(NightTalkLine)), 1)


if __name__ == '__main__':
    unittest.main()
