"""«Ночной город» nudges on PostgreSQL: a real case writes them in the move's transaction, once, publicly."""
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import UUID, uuid4

from sqlalchemy import select

from application.night_case_nudges import GROUP_KIND, KIND, current_errand, nudge_is_current, summary_is_current
from application.room_group import (GroupLinkRefused, belongs, link_company, link_group, room_group_chats, running_parties,
    unlink_group)
from application.night_case import NightCaseError
from application.night_case_nudges import AWAY_AFTER
from application.night_case_talk import NightCaseTalk
from domain.night_case_engine import _due
from domain.night_case_tasks import open_deeds
from storage.models import Account, AccountIdentity, NightGameSealed, NightPresence, NightTalkLine, NotificationOutbox, Room, RoomJoinAttempt, RoomMembership, User
from tests import test_night_case_application as base

# Everything a nudge may carry. Anything else (a clue, a message text) is a leak; the start nudge alone carries
# the player's own dossier, checked against their own projection.
PUBLIC_PAYLOAD = {'game_id', 'room_id', 'room_title', 'case_title', 'window_count', 'event', 'account_id',
                  'window_idx', 'window_seq', 'final_hearing', 'hearing_id', 'suspect', 'actions', 'closes_at', 'timezone', 'moment', 'verdict'}


class NightCaseNudgePostgresTests(unittest.IsolatedAsyncioTestCase):
    service = base.NightApplicationPostgresTests.service
    lobby_command = base.NightApplicationPostgresTests.lobby_command
    lobby = base.NightApplicationPostgresTests.lobby
    ready_lobby = base.NightApplicationPostgresTests.ready_lobby
    running = base.NightApplicationPostgresTests.running
    player_command = base.NightApplicationPostgresTests.player_command
    asyncTearDown = base.NightApplicationPostgresTests.asyncTearDown

    async def asyncSetUp(self):
        await base.NightApplicationPostgresTests.asyncSetUp(self)
        chapters = [{'question': 'Где хозяин?', 'deeds': [{'action': row['action'], 'text': f'Дело {i}'} for i, row in enumerate(
            open_deeds(self.doc, {'public': {'board': [], 'observations': []}}))]}]
        voices = patch('application.night_case.voices_of', lambda case: {'tasks': chapters})
        voices.start()
        self.addCleanup(voices.stop)
        # Three of the four seated players opened the bot; the fourth plays only in the browser.
        self.telegram = {}
        async with self.db.transaction() as session:
            for account in self.accounts[:3]:
                uid = 7_000_000_000 + uuid4().int % 1_000_000_000
                self.telegram[account] = uid
                session.add(User(id=uid, account_id=account, display_name='Synthetic'))
            await session.flush()
            for account, uid in self.telegram.items():
                session.add(AccountIdentity(account_id=account, provider='telegram', provider_subject=str(uid),
                                            verified_at=self.now, linked_at=self.now))

    async def nudges(self, game, kind=KIND):
        async with self.db.transaction() as session:
            return list((await session.scalars(select(NotificationOutbox).where(
                NotificationOutbox.game_id == game, NotificationOutbox.kind == kind)
                .order_by(NotificationOutbox.available_at, NotificationOutbox.user_id))).all())

    async def tick(self, game, command_id):
        async with self.db.transaction() as session:
            doc = (await session.get(NightGameSealed, game)).kernel
            due = _due(doc)
            self.now = datetime.fromisoformat(due['at'].replace('Z', '+00:00'))
            command = {'command_id': command_id, 'kind': 'system.tick', 'window_seq': doc['clock']['window_seq'],
                       'timer_seq': doc['clock']['timer_seq'], 'params': {'expected_due_at': due['at']}}
            result = await self.service(session).advance_due(game_id=game, command=command)
        self.assertTrue(result['receipt']['accepted'])
        return command

    async def current(self, row):
        async with self.db.transaction() as session:
            return await nudge_is_current(session, row.payload)

    async def test_a_player_spoken_to_is_called_once_while_away_and_never_told_the_words(self):
        game, *_ = await self.running()
        async with self.db.transaction() as session:
            doc = (await session.get(NightGameSealed, game)).kernel
        seats = {UUID(row['account_id']): row['character_id'] for row in doc['players']}
        speaker, listener, browser = self.accounts[0], self.accounts[1], self.accounts[3]
        voices = patch('application.night_case_talk.voices_of', lambda case: {'host': {'silence': ['…'], 'openers': ['…'], 'moves': []},
            'heroes': [{'character': cid, 'called': [f'герой{chr(1072 + i)}']} for i, cid in enumerate(seats.values())]})
        hosted = patch.object(NightCaseTalk, '_hosted', AsyncMock(return_value=True))
        night = patch('application.night_case_nudges.after_quiet_hours', lambda now, rules: now)
        for stub in (voices, hosted, night):
            stub.start(); self.addCleanup(stub.stop)

        async def say(who, to, text='СЕКРЕТНЫЕ СЛОВА', *, command=None):
            async with self.db.transaction() as session:
                return await NightCaseTalk(session, self.service(session)).post_talk(account_id=who, game_id=game,
                    command={'command_id': command or uuid4().hex, 'text': text, 'to': to, 'shown': None})

        async def seen(who, at):
            async with self.db.transaction() as session:
                await session.merge(NightPresence(game_id=game, account_id=who, seen_at=at))

        calls = lambda: self.nudges(game)
        called = lambda rows: [row for row in rows if row.payload['event'] == 'called']
        page = await say(speaker, seats[listener], command='the-same-command')
        self.assertEqual([(line['voice'], line['to']) for line in page['lines']], [('player', seats[listener])], 'no model speaks for a person')
        self.assertEqual(set(page['people']), set(seats.values()) - {seats[speaker]})
        await say(speaker, seats[listener], command='the-same-command')
        await say(self.accounts[2], seats[listener])
        await say(speaker, seats[browser])            # no Telegram: nobody to write to
        await say(speaker, None, 'Просто мысли вслух')
        rows = called(await calls())
        self.assertEqual([row.user_id for row in rows], [self.telegram[listener]], 'one message for one absence')
        self.assertLessEqual(set(rows[0].payload), {'event', 'game_id', 'room_id', 'room_title', 'case_title', 'account_id', 'by', 'at'})
        self.assertNotIn('СЕКРЕТНЫЕ', str(rows[0].payload))
        self.assertEqual((rows[0].available_at, await self.current(rows[0])), (self.now, True))
        # Looked in after the words: the message is not sent; a new absence is called again, and only once it is one.
        self.now += timedelta(minutes=1)
        await seen(listener, self.now)
        self.assertFalse(await self.current(rows[0]))
        self.now += timedelta(minutes=1)
        await say(speaker, seats[listener])
        fresh = [row for row in called(await calls()) if row.id != rows[0].id]
        self.assertEqual([row.available_at for row in fresh], [self.now - timedelta(minutes=1) + AWAY_AFTER], 'he may still be at the table')
        self.assertTrue(await self.current(fresh[0]))
        self.now += timedelta(seconds=30)
        await say(listener, 'all', 'Я тут')          # answered, from the group for one
        self.assertFalse(await self.current(fresh[0]))
        with self.assertRaises(NightCaseError):
            await say(speaker, seats[speaker])

    async def test_a_plain_address_calls_a_player_and_talk_about_him_does_not(self):
        game, *_ = await self.running()
        async with self.db.transaction() as session:
            other = next(row['character_id'] for row in (await session.get(NightGameSealed, game)).kernel['players'] if row['account_id'] == str(self.accounts[1]))
        voices = patch('application.night_case_talk.voices_of', lambda case: {'host': {'silence': ['…'], 'openers': ['…'], 'moves': []},
            'heroes': [{'character': other, 'called': ['звездочёт']}]})
        hosted = patch.object(NightCaseTalk, '_hosted', AsyncMock(return_value=True))
        for stub in (voices, hosted):
            stub.start(); self.addCleanup(stub.stop)
        for text in ('Звездочёт, это ваше?', 'Звездочёт велел молчать'):
            async with self.db.transaction() as session:
                await NightCaseTalk(session, self.service(session)).post_talk(account_id=self.accounts[0], game_id=game,
                    command={'command_id': uuid4().hex, 'text': text, 'to': None, 'shown': None})
        async with self.db.transaction() as session:
            lines = list(await session.scalars(select(NightTalkLine.addressee).where(NightTalkLine.game_id == game).order_by(NightTalkLine.seq)))
        self.assertEqual(lines, [other, 'all'])

    async def test_start_and_windows_nudge_telegram_players_once_with_public_facts_only(self):
        game, *_ = await self.running()
        rows = await self.nudges(game)
        # Everyone seated with Telegram, the owner who pressed «Начать» included; the browser-only player has none.
        # Each will also be reminded of the actions left, before the window closes.
        self.assertEqual(sorted((r.payload['event'], r.user_id) for r in rows),
                         sorted((event, uid) for uid in self.telegram.values() for event in ('start', 'moves')))
        await self.assert_own_dossiers(game, [row for row in rows if row.payload['event'] == 'start'])
        left = next(row for row in rows if row.payload['event'] == 'moves')
        self.assertGreater(left.available_at, self.now)
        self.assertTrue(await self.current(left))
        command = await self.tick(game, 'nudge-tick-1')
        self.assertFalse(await self.current(left), 'those actions are gone')
        windows = [r for r in await self.nudges(game) if r.payload['event'] == 'window']
        self.assertEqual(sorted(r.user_id for r in windows), sorted(self.telegram.values()))
        self.assertEqual({r.payload['window_idx'] for r in windows}, {2})
        self.assertTrue(all(r.available_at == self.now for r in windows), 'a 09:00/19:00 window is not quiet time')
        # Nobody opened the first window: each is told, about their own seat only, what the next miss costs.
        self.assertEqual({r.payload.get('absence') for r in windows}, {'fog'})
        own = {'start': {'dossier', 'task'}, 'window': {'absence', 'task'}}
        for row in await self.nudges(game):
            self.assertLessEqual(set(row.payload), PUBLIC_PAYLOAD | own.get(row.payload['event'], set()))
            self.assertEqual(row.chat_id, row.user_id)
        # Each carries the errand its addressee sees in the app, and nobody else's.
        for row in windows:
            async with self.db.transaction() as session:
                own_view = (await self.service(session).get_view(account_id=UUID(row.payload['account_id']), game_id=game))['self']
                kept = await current_errand(session, game_id=game, user_id=row.user_id)
            task = row.payload.get('task')
            self.assertEqual(task, own_view['task'] and {key: own_view['task'][key] for key in ('question', 'text', 'place')})
            self.assertEqual(kept and (kept['task'], kept['window_seq']), task and (task, 2), '«Моё задание» shows the running window')
        given = [row.payload['task']['text'] for row in windows if 'task' in row.payload]
        # The synthetic case has two things to look at for four players; the browser-only one may have got one of them.
        self.assertIn(sorted(given), (['Дело 0', 'Дело 1'], ['Дело 0'], ['Дело 1']))
        # A replayed tick is the same transition: nothing new is queued.
        async with self.db.transaction() as session:
            await self.service(session).advance_due(game_id=game, command=command)
        self.assertEqual(len(await self.nudges(game)), 12, 'the window and the reminder of the actions left, twice for three players')
        self.assertTrue(await self.current(windows[0]))
        await self.tick(game, 'nudge-tick-2')
        self.assertFalse(await self.current(windows[0]), 'a window that has passed is not worth a message')

    async def assert_own_dossiers(self, game, rows):
        """Each start nudge holds exactly the dossier its addressee sees in the app (their own projection)."""
        from application.night_case_nudges import dossier_card
        for row in rows:
            async with self.db.transaction() as session:
                view = await self.service(session).get_view(account_id=UUID(row.payload['account_id']), game_id=game)
            card = row.payload['dossier']
            self.assertTrue(card['title'] and card['goal'] and card['side'], card)
            self.assertEqual(card, dossier_card(view['self']))

    async def test_switched_off_reminders_are_dropped_at_delivery_and_the_end_reaches_everyone(self):
        game, *_ = await self.running()
        async with self.db.transaction() as session:
            (await session.get(Account, self.accounts[1])).game_preferences = {'night_case_notifications': False}
        start = {r.user_id: r for r in await self.nudges(game)}
        self.assertFalse(await self.current(start[self.telegram[self.accounts[1]]]))
        self.assertTrue(await self.current(start[self.telegram[self.accounts[2]]]))
        for i in range(40):
            async with self.db.transaction() as session:
                if (await session.get(NightGameSealed, game)).lifecycle == 'finished':
                    break
            await self.tick(game, f'nudge-end-{i:03d}')
        else:
            self.fail('the case did not end')
        finals = [r for r in await self.nudges(game) if r.payload['event'] == 'final']
        self.assertEqual(sorted(r.user_id for r in finals), sorted(self.telegram.values()))
        self.assertTrue(await self.current(next(r for r in finals if r.user_id == self.telegram[self.owner])))


    async def link(self, account, code, chat, *, admin=False):
        """``/delo`` as the bot runs it: a refusal is answered inside the transaction, so a wrong code is counted."""
        async with self.db.transaction() as session:
            try:
                return await link_group(session, account_id=account, chat_id=chat, chat_title='Наши', code=code,
                                        now=datetime.now(timezone.utc), sender_is_admin=admin)
            except GroupLinkRefused as refused:
                return refused

    async def invite_code(self):
        from application.rooms import RoomApplicationService
        async with self.db.transaction() as session:
            invite = await RoomApplicationService(session).create_invite(
                account_id=self.owner, room_id=self.room, expires_in_seconds=3600, max_uses=5)
        return invite['short_code']

    async def test_the_owner_links_a_group_by_code_and_it_gets_open_summaries_once(self):
        code, chat = await self.invite_code(), -1_000_000_000_000 - uuid4().int % 1_000_000
        refused = await self.link(self.accounts[1], code, chat, admin=True)
        self.assertIsInstance(refused, GroupLinkRefused)
        self.assertIn('только хозяин', refused.message)
        wrong = await self.link(self.owner, 'AAAA-AAAA', chat)
        self.assertEqual(wrong.message, 'Код не подходит. Проверь буквы и цифры.')
        async with self.db.transaction() as session:
            fails = list((await session.scalars(select(RoomJoinAttempt).where(
                RoomJoinAttempt.account_id == self.owner, RoomJoinAttempt.kind == 'code_fail'))).all())
        self.assertEqual(len(fails), 1, 'a wrong code counts against guessing, like in the app')
        room = await self.link(self.owner, code.lower().replace('-', ' '), chat)
        self.assertEqual(room.id, self.room)

        game, *_ = await self.running()
        rows = await self.nudges(game, GROUP_KIND)
        self.assertEqual({r.payload['event'] for r in rows} - {'reminder'}, {'start'})
        self.assertFalse([r for r in rows if {'dossier', 'task', 'account_id'} & set(r.payload)], 'who is who and the errands stay private')
        command = await self.tick(game, 'group-tick-1')
        second = [r for r in await self.nudges(game, GROUP_KIND) if r.payload['window_seq'] == 2]
        rows, reminders = ([r for r in second if (r.payload['event'] == 'reminder') is late] for late in (False, True))
        self.assertEqual([(r.payload['event'], r.payload['window_idx'], r.chat_id, r.user_id) for r in rows],
                         [('window', 2, chat, None)])
        self.assertLessEqual(set(rows[0].payload), PUBLIC_PAYLOAD - {'account_id'} | {'question'})
        # The group is told once more where the errands are: later, and only while somebody still has a move.
        self.assertEqual(len(reminders), 1)
        self.assertGreater(reminders[0].available_at, rows[0].available_at)
        self.assertEqual(reminders[0].payload['question'], rows[0].payload['question'])
        async with self.db.transaction() as session:
            self.assertTrue(await summary_is_current(session, reminders[0].payload, chat))
            tried = await session.begin_nested()
            sealed = await session.get(NightGameSealed, game)
            sealed.kernel = {**sealed.kernel, 'players': [{**row, 'ap': 0} for row in sealed.kernel['players']]}
            self.assertFalse(await summary_is_current(session, reminders[0].payload, chat), 'every move is spent')
            await tried.rollback()
        before = len(await self.nudges(game, GROUP_KIND))
        async with self.db.transaction() as session:
            await self.service(session).advance_due(game_id=game, command=command)
            self.assertTrue(await summary_is_current(session, rows[0].payload, chat))
        self.assertEqual(len(await self.nudges(game, GROUP_KIND)), before, 'a replayed tick posts nothing new')

        # A stranger cannot switch it off; the owner can, and a queued summary is then dropped.
        async with self.db.transaction() as session:
            with self.assertRaises(GroupLinkRefused):
                await unlink_group(session, account_id=self.accounts[2], chat_id=chat, sender_is_admin=False)
        async with self.db.transaction() as session:
            self.assertEqual((await unlink_group(session, account_id=self.owner, chat_id=chat,
                                                 sender_is_admin=False)).id, self.room)
            self.assertEqual(await room_group_chats(session, self.room), [])
            self.assertFalse(await summary_is_current(session, rows[0].payload, chat))

    async def test_a_new_link_joins_the_others_and_the_end_is_summed_up_without_the_ending_text(self):
        code = await self.invite_code()
        first, second = (-1_000_000_000_000 - uuid4().int % 1_000_000 for _ in range(2))
        await self.link(self.owner, code, first)
        await self.link(self.owner, code, second)
        async with self.db.transaction() as session:
            self.assertEqual(await room_group_chats(session, self.room), [first, second], 'a party has people of different chats')
        game, *_ = await self.running()
        for i in range(40):
            async with self.db.transaction() as session:
                if (await session.get(NightGameSealed, game)).lifecycle == 'finished':
                    break
            await self.tick(game, f'group-end-{i:03d}')
        finals = [r for r in await self.nudges(game, GROUP_KIND) if r.payload['event'] == 'final']
        self.assertEqual(sorted(row.chat_id for row in finals), sorted([first, second]))
        self.assertLessEqual(set(finals[0].payload), (PUBLIC_PAYLOAD - {'account_id'}) | {'final_code'})
        self.assertTrue(finals[0].payload['final_code'])

    async def delo(self, account, *, chat, press=None):
        """``/delo`` from the menu (no code), or a pressed company, through the bot's own handler."""
        from handlers.night_group_handlers import COMPANY, NightGroupHandlers
        self.bot = bot = SimpleNamespace(username='QuizzyBot', get_chat_member=AsyncMock(return_value=SimpleNamespace(status='member')), send_message=AsyncMock())
        here = SimpleNamespace(id=chat, type='supergroup', title='Наши')
        user = SimpleNamespace(id=self.telegram[account], mention_html=lambda: 'Игрок')
        message = SimpleNamespace(reply_text=AsyncMock(), chat=here)
        query = SimpleNamespace(data=f'{COMPANY}:{press}', answer=AsyncMock(), edit_message_text=AsyncMock(), message=message)
        update = SimpleNamespace(effective_message=message, effective_user=user, effective_chat=here, callback_query=query)
        handler, context = NightGroupHandlers(self.db), SimpleNamespace(bot=bot, args=[])
        await (handler.choose_company if press else handler.delo)(update, context)
        call = (query.edit_message_text if press else message.reply_text).await_args
        if call is None:
            return query.answer.await_args.args[0], []
        markup = call.kwargs['reply_markup']
        return call.args[0], [button for row in (markup.inline_keyboard if markup else ()) for button in row]

    async def test_delo_without_a_code_links_the_owners_company_and_seats_the_group(self):
        from application.rooms import RoomApplicationService
        chat, newcomer = -1_000_000_000_000 - uuid4().int % 1_000_000, uuid4()
        async with self.db.transaction() as session:
            (await session.get(Room, self.room)).title = 'Семейная'
            session.add(Account(id=newcomer, display_name='Newcomer'))
        self.assertIn('пока нет своей компании', (await self.delo(self.accounts[1], chat=chat))[0])
        await self.lobby()
        text, (seat,) = await self.delo(self.owner, chat=chat)
        self.assertIn('Готово', text)
        self.assertRegex(text, r'За столом: 1, нужно от \d')
        async with self.db.transaction() as session:
            self.assertEqual(await room_group_chats(session, self.room), [chat])
            joined = await RoomApplicationService(session).join_by_invite(
                account_id=newcomer, invite_code=seat.url.partition('startapp=room_')[2])
        self.assertEqual((joined['id'], joined['joined']), (self.room, True), 'the button in the group lets a newcomer in')
        # A second group is called to the same table, and both stay with it.
        second = chat - 1
        text, buttons = await self.delo(self.owner, chat=second)
        self.assertEqual([button.text for button in buttons], ['Сесть за стол'])
        async with self.db.transaction() as session:
            self.assertEqual(await room_group_chats(session, self.room), [chat, second])
        # A member who is not the owner sees the state, and gives nobody a way in.
        text, (look,) = await self.delo(self.accounts[1], chat=chat)
        self.assertEqual((look.text, 'startapp=roomid_' in look.url), ('Открыть сбор', True))

    async def test_several_companies_are_a_choice_and_only_the_owner_makes_it(self):
        chat, quiet = -1_000_000_000_000 - uuid4().int % 1_000_000, uuid4().hex
        async with self.db.transaction() as session:
            (await session.get(Room, self.room)).title = 'Идёт'
            await session.flush()
            session.add(Room(id=quiet, kind='standalone', title='Новее, но без дела', owner_account_id=self.owner))
            await session.flush()
            session.add(RoomMembership(room_id=quiet, account_id=self.owner, role='owner'))
        await self.lobby()
        _, buttons = await self.delo(self.owner, chat=chat)
        self.assertEqual([button.text for button in buttons], ['Идёт · идёт сбор', 'Новее, но без дела'], 'the case under way comes first')
        async with self.db.transaction() as session:
            self.assertEqual(await room_group_chats(session, self.room), [], 'nothing is linked before the choice')
        self.assertEqual((await self.delo(self.accounts[1], chat=chat, press=self.room))[0], 'Компанию подключает тот, кто её собрал.')
        text, buttons = await self.delo(self.owner, chat=chat, press=self.room)
        self.assertIn('Идёт сбор', text)
        async with self.db.transaction() as session:
            with self.assertRaises(GroupLinkRefused):
                await link_company(session, account_id=self.accounts[1], chat_id=chat, chat_title='', room_id=quiet, sender_is_admin=True)
            self.assertEqual(await room_group_chats(session, self.room), [chat])

    async def test_delo_leads_the_players_of_a_running_case_back_to_it(self):
        """The first family party (2026-12-25): the group was linked to an empty table while everybody played elsewhere."""
        chat, stranger, empty = -1_000_000_000_000 - uuid4().int % 1_000_000, uuid4(), uuid4().hex
        async with self.db.transaction() as session:
            (await session.get(Room, self.room)).title = 'Семейная'
            session.add(Account(id=stranger, display_name='Stranger'))
            await session.flush()
            session.add(Room(id=empty, kind='standalone', title='Пустой стол', owner_account_id=stranger))
            await session.flush()
            await link_company(session, account_id=stranger, chat_id=chat, chat_title='', room_id=empty, sender_is_admin=False)
        game, *_ = await self.running()
        # Two errands for four players: ask as one of those who have got one, not the owner.
        busy = [UUID(row.payload['account_id']) for row in await self.nudges(game) if row.payload.get('task')]
        asker = next((account for account in busy if account != self.owner), None)
        if asker is None:
            self.skipTest('the errands went to the owner and the browser-only player')
        text, buttons = await self.delo(asker, chat=chat)
        self.assertIn('ты уже в игре: компания «Семейная», ', text)
        self.assertRegex(text, r'«Семейная», (утро|полдень|после полудня|вечер|ночь) 1-го дня\.')
        self.assertIn('Твоё задание отправил тебе в личные сообщения', text)
        self.assertEqual([button.text for button in buttons], ['Вернуться в игру', 'Моё задание', 'Собрать ещё одну'])
        self.assertIn(f'roomid_{self.room}', buttons[0].url)
        self.assertEqual(self.bot.send_message.await_args.args[0], self.telegram[asker], 'the errand is read in private')
        async with self.db.transaction() as session:
            self.assertEqual(await room_group_chats(session, self.room), [], 'a player who is not the owner moves nothing')
        self.assertIn('Теперь ведущий пишет и сюда', (await self.delo(self.owner, chat=chat))[0])
        await self.delo(self.owner, chat=chat - 1)
        async with self.db.transaction() as session:
            self.assertEqual(await room_group_chats(session, self.room), [chat, chat - 1], 'the empty table gave way, and both chats stay')
        # Nobody takes the group from a case that is running, and whoever is not at the table is told about it.
        async with self.db.transaction() as session:
            with self.assertRaises(GroupLinkRefused):
                await link_company(session, account_id=stranger, chat_id=chat, chat_title='', room_id=empty, sender_is_admin=False)
            self.assertEqual(await running_parties(session, stranger), [])
            mine, = await running_parties(session, self.owner)
            self.assertEqual((mine.id, mine.window, mine.moment, mine.waits), (self.room, 1, {'day': 1, 'part': 'noon'}, False))
            self.assertTrue(await belongs(session, self.owner, self.room))
            self.assertFalse(await belongs(session, stranger, self.room))


if __name__ == '__main__':
    unittest.main()
