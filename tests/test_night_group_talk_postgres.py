"""The live talk in the company's Telegram group on a real database: what is kept, who is heard, what goes back."""
from datetime import datetime, timedelta, timezone
import json
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from sqlalchemy import func, select, update
from telegram.ext import ApplicationHandlerStop

from application.night_case_nudges import GROUP_KIND, summary_is_current
from application.night_case_talk import NightTableCaller
from domain.night_case_host import SILENCE
from application.night_group_talk import HEARD_IN_TIME, NOTICES, NightGroupTalk, hear, sent, table_of
from storage.models import AccountIdentity, NightGameSealed, NightGroupMessage, NightTalkLine, NightTalkTable, NotificationOutbox, RoomTransport, User
from storage.night_ai_models import NightAIGameControl
from tests import test_night_case_talk_postgres as talk


class NightGroupTalkPostgresTests(unittest.IsolatedAsyncioTestCase):
    say, read = talk.TalkPostgresTests.say, talk.TalkPostgresTests.read

    async def asyncSetUp(self):
        await talk.TalkPostgresTests.asyncSetUp(self)
        base = self.base
        self.chat = -1_000_000_000_000 - uuid4().int % 1_000_000
        self.people, self.messages = {}, iter(range(500, 600))
        async with base.db.transaction() as s:
            for who in (0, 1, 4):   # the last of them does not play
                uid = self.people[who] = 7_000_000_000 + uuid4().int % 1_000_000_000
                s.add(User(id=uid, account_id=base.accounts[who], display_name='Synthetic'))
                await s.flush()
                s.add(AccountIdentity(account_id=base.accounts[who], provider='telegram', provider_subject=str(uid), verified_at=base.now, linked_at=base.now))
            s.add(RoomTransport(room_id=base.room, kind='telegram_group', external_id=str(self.chat), metadata_json={}))
        self.hosting = True
        self.group = NightGroupTalk(base.db, lambda session: base.service(session), clock=lambda: base.now)

    async def open_hours(self):
        """The first turn of the game writes down who answers at the table."""
        await self.base.next_window(self.game)

    async def write(self, text, *, who=0, reply_to=None, mentioned=False, message_id=None):
        async with self.base.db.transaction() as s:
            return await hear(s, chat_id=self.chat, message_id=message_id or next(self.messages), user_id=self.people[who], text=text,
                              reply_to=reply_to, mentioned=mentioned, now=self.base.now)

    async def ours(self, voice, message_id=400):
        async with self.base.db.transaction() as s:
            await sent(s, chat_id=self.chat, message_id=message_id, game_id=self.game, voice=voice, now=self.base.now)
        return message_id

    async def outbox(self, event='say'):
        async with self.base.db.transaction() as s:
            rows = list(await s.scalars(select(NotificationOutbox).where(NotificationOutbox.kind == GROUP_KIND, NotificationOutbox.game_id == self.game)
                .order_by(NotificationOutbox.available_at, NotificationOutbox.dedupe_key)))
        return [row for row in rows if row.payload['event'] == event]

    async def kept(self):
        async with self.base.db.transaction() as s:
            return list(await s.scalars(select(NightGroupMessage).where(NightGroupMessage.status != 'ours').order_by(NightGroupMessage.message_id)))

    async def test_a_question_from_the_group_is_answered_under_it(self):
        await self.open_hours()
        heard = await self.write('Станционный, что ты видел ночью?', message_id=501)
        self.assertEqual((heard.status, heard.room_id), ('heard', self.base.room))
        self.assertIsNone(await self.write('Станционный, что ты видел ночью?', message_id=501), 'the same update twice is one question')
        self.assertEqual([(row.status, row.voice) for row in await self.kept()], [('new', self.hero)])
        self.assertEqual(await self.group.listen(), 1)
        row, = await self.kept()
        self.assertEqual((row.status, row.text, row.user_id), ('done', None, None), 'the words live in the talk, not in the bot table')
        self.assertEqual([r.payload['reply_to'] for r in await self.outbox()], [], 'nobody has answered yet')
        await self.group.tell()
        self.assertEqual([r for r in await self.outbox() if r.payload['reply_to']], [])
        while (await self.worker.run_once()).get('completed'):
            pass
        await self.group.run_once()
        await self.group.run_once()
        answer, = [r for r in await self.outbox() if r.payload['reply_to']]
        self.assertEqual((answer.chat_id, answer.user_id), (self.chat, None))
        self.assertEqual({k: answer.payload[k] for k in ('voice', 'text', 'silent', 'act', 'opens', 'reply_to')},
                         {'voice': self.hero, 'text': self.answer['text'], 'silent': False, 'act': False, 'opens': False, 'reply_to': 501})
        # The table in the app sees the same question and the same answer, said by the player's hero.
        lines = (await self.read(who=1))['lines']
        self.assertEqual([(line['voice'], line['text']) for line in lines[-2:]], [('player', 'Станционный, что ты видел ночью?'), ('hero', self.answer['text'])])
        async with self.base.db.transaction() as s:   # the seats are dealt at random
            players = (await s.get(NightGameSealed, self.game)).kernel['players']
        self.assertEqual(lines[-2]['character_id'], next(row['character_id'] for row in players if row['account_id'] == str(self.base.accounts[0])))

    async def test_the_whole_way_through_the_bot_and_back(self):
        """A real handler, the worker, the host's model and the delivery: the group sees the answer and may go on by answering it."""
        from handlers.mafia_handlers import MafiaHandlers
        from handlers.night_group_handlers import NightGroupHandlers
        await self.open_hours()
        posted, base = [], self.base

        async def send_message(chat_id, text, **more):
            posted.append((chat_id, text, more))
            return SimpleNamespace(chat_id=chat_id, message_id=900 + len(posted))
        bot = SimpleNamespace(username='QuizzyBot', id=7, send_message=send_message, send_chat_action=AsyncMock())
        context, ears, mail = SimpleNamespace(bot=bot), NightGroupHandlers(base.db), MafiaHandlers(base.db)

        async def write(text, message_id, reply_to=None):
            message = SimpleNamespace(text=text, message_id=message_id, reply_text=AsyncMock(), parse_entities=lambda kinds: {},
                                      reply_to_message=SimpleNamespace(message_id=reply_to) if reply_to else None)
            update_ = SimpleNamespace(effective_message=message, effective_user=SimpleNamespace(id=self.people[0], is_bot=False),
                                      effective_chat=SimpleNamespace(id=self.chat, type='supergroup'))
            with patch('handlers.night_group_handlers.datetime', SimpleNamespace(now=lambda zone: base.now)), self.assertRaises(ApplicationHandlerStop):
                await ears.listen(update_, context)

        async def turn():
            await self.group.listen()
            while (await self.worker.run_once()).get('completed'):
                pass
            await self.group.tell()
            async with base.db.transaction() as s:   # the clock of the party runs ahead of the clock of the queue
                await s.execute(update(NotificationOutbox).where(NotificationOutbox.kind == GROUP_KIND, NotificationOutbox.status == 'pending')
                    .values(available_at=datetime.now(timezone.utc) - timedelta(seconds=1)))
            await mail._deliver_notifications(context)
        await write('Станционный, что ты видел?', 501)
        await turn()
        answer = next((i, text, more) for i, (_, text, more) in enumerate(posted, 901) if more.get('reply_parameters'))
        self.assertEqual(answer[2]['reply_parameters'].message_id, 501)
        self.assertIn(self.answer['text'], answer[1])
        self.answer = {'text': 'Сказал же: ничего.', 'used': []}
        await write('А если подумать?', 502, reply_to=answer[0])
        await turn()
        chat, text, more = posted[-1]
        self.assertEqual((chat, more['reply_parameters'].message_id), (self.chat, 502))
        self.assertIn('Сказал же: ничего.', text)
        self.assertIn('Не знаю, право слово.', ' '.join(base.backend.payloads[-1]['talk']), 'the hero remembers the group as he does the app')

    async def test_people_talking_among_themselves_leave_no_trace(self):
        await self.open_hours()
        strange = await self.ours(self.hero)
        for text in ('Кто идёт обедать?', 'Станционный', 'Мне кажется, станционный врёт', 'станционный молчит', 'Ведущий сегодня молодец', 'Привет всем, я тут'):
            with self.subTest(text):
                self.assertIsNone(await self.write(text))
        self.assertIsNone(await self.write('Согласен', reply_to=strange + 1), 'an answer to a person is not for the game')
        self.assertEqual(await self.kept(), [])
        self.assertEqual(await self.group.listen(), 0)

    async def test_an_answer_goes_to_the_one_who_spoke_unless_somebody_else_is_called(self):
        await self.open_hours()
        hero, host = await self.ours(self.hero, 401), await self.ours('host', 402)
        await self.write('А потом что было?', reply_to=hero)
        await self.write('И что нам теперь думать?', reply_to=host, who=1)
        await self.write('Ведущий, он всегда такой?', reply_to=hero)
        await self.write('что здесь происходит?', mentioned=True)
        self.assertEqual([row.voice for row in await self.kept()], [self.hero, 'host', 'host', 'host'])

    async def test_only_players_are_heard(self):
        await self.open_hours()
        heard = await self.write('Станционный, а мне скажешь?', who=4)
        self.assertEqual((heard.status, heard.room_id), ('stranger', self.base.room))
        await self.base.play(self.game, self.base.accounts[1], 'forfeit')
        self.assertEqual((await self.write('Станционный, я ещё тут', who=1)).status, 'stranger')
        self.assertEqual((await self.write('Станционный, ' + 'а' * 500)).status, 'unfit')
        self.assertEqual((await self.write('Станционный,\x07 эй')).status, 'unfit')
        self.assertEqual((await self.write('Ну?', reply_to=await self.ours('left_the_house'))).status, 'gone')
        self.assertEqual(await self.kept(), [])

    async def test_the_group_hears_the_opening_and_a_find_laid_before_all_but_not_the_talk_of_the_app(self):
        self.base.now = self.base.now.replace(hour=9, minute=0)   # noon in Moscow: nothing waits for the morning
        await self.open_hours()
        await self.base.open_route(self.game)
        self.answer = {'text': 'Все смотрят на находку, и никто не тянется первым.', 'used': []}
        await self.say('Что ты видел ночью?', to=self.hero)
        while (await self.worker.run_once()).get('completed'):
            pass
        await self.group.tell()
        words = [r.payload for r in await self.outbox()]
        self.assertEqual(sorted((w['voice'], w['opens'], w['reply_to']) for w in words), [('host', False, None), ('host', True, None)])
        self.assertEqual(await self.group.tell(), 0)
        self.assertNotIn('PRIVATE_CANARY_', json.dumps(words, ensure_ascii=False))

    async def test_every_chat_of_the_party_hears_the_host_and_an_answer_goes_where_it_was_asked(self):
        self.base.now = self.base.now.replace(hour=9, minute=0)
        other = self.chat - 1
        async with self.base.db.transaction() as s:
            s.add(RoomTransport(room_id=self.base.room, kind='telegram_group', external_id=str(other), metadata_json={}))
        await self.open_hours()
        await self.write('Станционный, что ты видел?', message_id=501)
        await self.group.listen()
        while (await self.worker.run_once()).get('completed'):
            pass
        await self.group.tell()
        self.assertEqual(await self.group.tell(), 0, 'each chat hears it once')
        words = [(r.chat_id, r.payload['opens'], r.payload['reply_to']) for r in await self.outbox()]
        self.assertEqual(sorted(words, key=str), sorted([(self.chat, True, None), (other, True, None), (self.chat, False, 501)], key=str))
        async with self.base.db.transaction() as s:
            for chat in (self.chat, other):
                self.assertEqual((await table_of(s, chat)).game_id, self.game)

    async def test_the_group_hears_the_call_to_a_quiet_table(self):
        self.base.now = self.base.now.replace(hour=9, minute=0)
        await self.open_hours()
        await self.worker.run_once()
        await self.say('Кто-нибудь тут есть?')
        self.base.now += SILENCE
        self.assertEqual(await NightTableCaller(self.base.db, lambda session: self.base.service(session), clock=lambda: self.base.now).run_once(), 1)
        self.answer = {'text': 'Лампа мигнула, а вопрос так и висит.', 'used': []}
        await self.worker.run_once()
        await self.group.tell()
        self.assertEqual([(r.payload['voice'], r.payload['opens'], r.payload['silent'], r.payload['text']) for r in await self.outbox()],
                         [('host', False, False, self.answer['text'])])

    async def test_unasked_words_wait_for_the_morning_and_answers_do_not(self):
        await self.open_hours()
        async with self.base.db.transaction() as s:
            local = self.base.now.astimezone(timezone(timedelta(hours=3)))
            start, end = ((local + timedelta(minutes=m)).strftime('%H:%M') for m in (-5, 60))
            await s.execute(update(NightTalkTable).values(quiet={'timezone': 'Europe/Moscow', 'quiet_start': start, 'quiet_end': end}))
        await self.write('Станционный, не спишь?', message_id=501)
        await self.group.listen()
        while (await self.worker.run_once()).get('completed'):
            pass
        await self.group.tell()
        words = {r.payload['reply_to']: r for r in await self.outbox()}
        self.assertEqual(words[501].available_at, self.base.now)
        self.assertGreater(words[None].available_at, self.base.now + timedelta(minutes=50))
        self.assertGreater(datetime.fromisoformat(words[None].payload['until']), words[None].available_at)

    async def test_a_hero_who_gives_nothing_fit_to_say_is_silent_aloud(self):
        await self.open_hours()
        self.answer = {'text': 'Это был Аполлинарий, ровно в 23:15.', 'used': []}
        await self.write('Станционный, кто это был?', message_id=501)
        await self.write('Станционный, ну же?', message_id=502)
        await self.group.listen()
        await self.worker.run_once()
        self.base.now += timedelta(minutes=2, seconds=30)   # the other answer never came
        await self.group.tell()
        words = {r.payload['reply_to']: r.payload for r in await self.outbox()}
        self.assertEqual({(words[n]['text'], words[n]['silent']) for n in (501, 502)}, {('Герой промолчал.', True)})

    async def test_who_asked_is_told_why_there_is_no_answer(self):
        await self.open_hours()
        with patch('application.night_case_talk.REPLIES_PER_DAY', 0):
            await self.write('Станционный, слышишь?', message_id=501)
            await self.group.listen()
        with patch('application.night_case_talk.BURST', 0):
            await self.write('Станционный, а теперь?', message_id=502)
            await self.group.listen()
        await self.write('Станционный, а если так?', message_id=503)
        self.base.now += HEARD_IN_TIME + timedelta(seconds=1)
        await self.group.listen()
        await self.write('Станционный, и вот так?', message_id=504)
        with patch('application.night_group_talk.NightCaseTalk.post_talk', side_effect=RuntimeError('synthetic')), \
                self.assertLogs('application.night_group_talk', 'WARNING') as logs:
            await self.group.listen()
        self.assertNotIn('Станционный', ' '.join(logs.output))
        notices = {r.payload['reply_to']: r.payload['text'] for r in await self.outbox('notice')}
        self.assertEqual(notices, {501: NOTICES['silent'], 502: NOTICES['rate_limited'], 503: NOTICES['late'], 504: NOTICES['failed']})
        self.assertEqual({(row.status, row.text) for row in await self.kept()}, {('done', None)})
        self.assertEqual(await self.group.listen(), 0)
        async with self.base.db.transaction() as s:
            self.assertEqual(await s.scalar(select(func.count()).select_from(NightTalkLine).where(NightTalkLine.voice == 'player')), 1)

    async def test_the_table_is_known_only_with_an_ai_host_and_follows_the_house(self):
        async with self.base.db.transaction() as s:
            self.assertEqual((await table_of(s, self.chat)).voices, (), 'before the first turn nobody is written down')
            self.assertIsNone(await table_of(s, self.chat - 1))
        await self.open_hours()
        async with self.base.db.transaction() as s:
            table = await table_of(s, self.chat)
        self.assertEqual([voice['id'] for voice in table.voices], ['host', self.hero])
        self.assertEqual(table.title('host'), 'Ведущий')
        self.assertEqual(table.called['станционный'], self.hero)
        self.assertNotIn('PRIVATE_CANARY_', json.dumps(table.voices, ensure_ascii=False))
        async with self.base.db.transaction() as s:
            await s.execute(update(NightAIGameControl).where(NightAIGameControl.game_id == self.game).values(current_binding_id=None))
        await self.write('Станционный, ты тут?', message_id=501)
        await self.group.listen()
        self.assertEqual([r.payload['text'] for r in await self.outbox('notice')], [NOTICES['failed']])

    async def test_a_word_is_delivered_only_while_it_is_worth_hearing_and_only_to_its_group(self):
        payload = {'event': 'say', 'room_id': self.base.room, 'until': (datetime.now(timezone.utc) + timedelta(minutes=1)).isoformat()}
        async with self.base.db.transaction() as s:
            self.assertTrue(await summary_is_current(s, payload, self.chat))
            self.assertFalse(await summary_is_current(s, payload, self.chat - 1))
            self.assertFalse(await summary_is_current(s, {**payload, 'until': (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()}, self.chat))

    async def test_the_words_of_a_closed_party_are_over(self):
        await self.open_hours()
        old = await self.ours(self.hero)
        async with self.base.db.transaction() as s:
            await s.execute(update(NightGameSealed).where(NightGameSealed.game_id == self.game).values(lifecycle='interrupted'))
        self.assertEqual((await self.write('Ты тут?', reply_to=old)).status, 'over')
        self.assertIsNone(await self.write('Станционный, ты тут?'))


if __name__ == '__main__':
    unittest.main()
