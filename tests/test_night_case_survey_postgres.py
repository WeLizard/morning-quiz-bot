"""«Ночной город»: the questions after the end on PostgreSQL — a real case ends, the bot and the app ask the same player."""
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import UUID

import httpx
from fastapi import FastAPI
from sqlalchemy import delete, select, update
from telegram.ext import ApplicationHandlerStop

from application.night_case import NightCaseError
from application.night_case_survey import (KIND, LISTENS_FOR, THOUGHT, NightCaseSurvey, answers_page, asked, asked_next, hear, prepare, press,
                                           upcoming)
from domain.night_case_survey import QUESTIONS, questions_for
from storage.models import Account, Game, NightGameSealed, NightSurvey, NotificationOutbox
from tests import test_night_case_nudges_postgres as reminders
from tests.test_night_case_survey import Silence

base = reminders.base


class NightCaseSurveyPostgresTests(unittest.IsolatedAsyncioTestCase):
    service = base.NightApplicationPostgresTests.service
    lobby_command = base.NightApplicationPostgresTests.lobby_command
    lobby = base.NightApplicationPostgresTests.lobby
    ready_lobby = base.NightApplicationPostgresTests.ready_lobby
    running = base.NightApplicationPostgresTests.running
    player_command = base.NightApplicationPostgresTests.player_command
    asyncTearDown = base.NightApplicationPostgresTests.asyncTearDown
    asyncSetUp = reminders.NightCaseNudgePostgresTests.asyncSetUp
    nudges = reminders.NightCaseNudgePostgresTests.nudges
    tick = reminders.NightCaseNudgePostgresTests.tick

    async def closed(self):
        game, *_ = await self.running()
        for i in range(40):
            async with self.db.transaction() as session:
                if (await session.get(NightGameSealed, game)).lifecycle == 'finished':
                    return game
            await self.tick(game, f'survey-end-{i:03d}')
        self.fail('the case did not end')

    async def survey(self, method, account, game, **more):
        async with self.db.transaction() as session:
            return await getattr(NightCaseSurvey(session, self.service(session)), method)(account_id=account, game_id=game, **more)

    async def answer(self, account, game, question, text):
        return await self.survey('answer_survey', account, game, command={'question': question, 'text': text})

    async def row(self, game, account):
        async with self.db.transaction() as session:
            return await session.get(NightSurvey, (game, account))

    async def deliver(self, item, message_id):
        """What the bot does with a queued question (handlers/mafia_handlers.py), without Telegram."""
        async with self.db.transaction() as session:
            asking = await prepare(session, item.payload)
        if asking is not None:
            async with self.db.transaction() as session:
                await asked(session, payload=item.payload, user_id=item.user_id, message_id=message_id, question=asking.question, now=self.now)
        return asking

    async def say(self, user, text, *, reply_to=None, next_id=None, later=timedelta(0)):
        async with self.db.transaction() as session:
            heard = await hear(session, user_id=user, text=text, reply_to=reply_to, now=self.now + later)
        if heard and heard.asking and heard.asking.question and next_id:
            async with self.db.transaction() as session:
                await asked_next(session, game_id=heard.game_id, user_id=user, message_id=next_id, question=heard.asking.question, now=self.now + later)
        return heard

    async def test_the_end_queues_one_question_and_one_reminder_for_each_player_with_telegram(self):
        game = await self.closed()
        rows = await self.nudges(game, KIND)
        self.assertEqual(sorted((r.payload['event'], r.user_id) for r in rows),
                         sorted((event, uid) for event in ('ask', 'remind') for uid in self.telegram.values()))
        for row in rows:
            self.assertGreaterEqual(row.available_at, self.now + timedelta(hours=1 if row.payload['event'] == 'ask' else 25))
            self.assertEqual(set(row.payload), {'event', 'game_id', 'room_id', 'room_title', 'case_title', 'account_id', 'hero', 'side'})
            view = await self.view(game, row.payload['account_id'])
            self.assertEqual((row.payload['side'], row.payload['hero']),
                             (view['self']['faction'], view['public']['looks'][view['self']['character_id']]['title']))
        self.assertIsNone(await self.row(game, self.accounts[0]), 'nobody has said anything yet')

    async def view(self, game, account):
        async with self.db.transaction() as session:
            return await self.service(session).get_view(account_id=UUID(str(account)), game_id=game)

    async def test_nothing_is_asked_before_the_end(self):
        game, *_ = await self.running()
        self.assertEqual(await self.nudges(game, KIND), [])
        with self.assertRaises(NightCaseError) as refused:
            await self.survey('get_survey', self.accounts[0], game)
        self.assertEqual(refused.exception.status, 404)

    async def test_the_app_asks_one_by_one_and_only_a_player(self):
        game, browser_only = await self.closed(), self.accounts[3]
        side = (await self.view(game, browser_only))['self']['faction']
        order = questions_for(side)
        page = await self.survey('get_survey', browser_only, game)
        self.assertEqual(page, {'status': 'open', 'number': 1, 'total': 4, 'question': {'id': order[0], 'text': QUESTIONS[order[0]]}})
        self.assertIsNone(await self.row(game, browser_only), 'looking leaves no trace')
        page = await self.answer(browser_only, game, order[0], '  Когда нашли часы.  ')
        self.assertEqual((page['number'], page['question']['id']), (2, order[1]))
        # A lost reply is repeated: the same words are not written twice, and the page is the same.
        self.assertEqual(await self.answer(browser_only, game, order[0], 'Когда нашли часы.'), page)
        self.assertEqual((await self.answer(browser_only, game, order[1], None))['number'], 3)
        await self.answer(browser_only, game, order[2], 'Середина недели')
        page = await self.answer(browser_only, game, order[3], 'Да!')
        self.assertEqual((page['status'], page['question']), ('done', None))
        kept = await self.row(game, browser_only)
        self.assertEqual({key: value['text'] for key, value in kept.answers.items()},
                         {order[0]: 'Когда нашли часы.', order[1]: None, order[2]: 'Середина недели', order[3]: 'Да!'})
        for command in ({'question': 'none', 'text': 'x'}, {'question': order[0], 'text': ' '}, {'question': order[0]}, {'question': order[0], 'text': 5}):
            with self.assertRaises(NightCaseError) as refused:
                await self.survey('answer_survey', browser_only, game, command=command)
            self.assertEqual(refused.exception.code, 'invalid_command')
        async with self.db.transaction() as session:
            stranger = Account(display_name='Stranger')
            session.add(stranger)
            await session.flush()
            stranger = stranger.id
        try:
            with self.assertRaises(NightCaseError) as refused:
                await self.survey('get_survey', stranger, game)
            self.assertEqual(refused.exception.code, 'unavailable')
        finally:
            async with self.db.transaction() as session:
                await session.delete(await session.get(Account, stranger))

    async def test_the_talk_with_the_bot_from_the_first_question_to_the_last(self):
        game = await self.closed()
        account, user = self.accounts[1], self.telegram[self.accounts[1]]
        ask, remind = [r for r in await self.nudges(game, KIND) if r.user_id == user]
        self.assertIsNone(await self.say(user, 'Привет!'), 'before the question it is just a message')
        self.assertEqual((await self.deliver(ask, 100)).number, 1)
        order = questions_for(ask.payload['side'])
        heard = await self.say(user, 'Письмо под дверью', next_id=101)
        self.assertEqual((heard.status, heard.answered, heard.asking.question), ('kept', order[0], order[1]))
        # A second message on the first question is added to it, not taken for the answer to the next one.
        self.assertEqual((await self.say(user, 'И музыка', reply_to=100)).status, 'added')
        self.assertIsNone(await self.say(user, 'Мимо', reply_to=999), 'a reply to another message is not for the host')
        self.assertEqual((await self.say(user, None)).status, 'unfit')
        # The app goes on from the same place, and the reminder asks what is still open.
        self.assertEqual((await self.survey('get_survey', account, game))['question']['id'], order[1])
        await self.answer(account, game, order[1], 'Дворецкий')
        self.assertEqual((await self.deliver(remind, 102)).question, order[2])
        async with self.db.transaction() as session:
            passed = await press(session, user_id=user, game_id=game, question=order[2], now=self.now)
            again = await press(session, user_id=user, game_id=game, question=order[2], now=self.now)
        self.assertEqual((passed.status, passed.asking.question, again.status), ('passed', order[3], 'stale'))
        async with self.db.transaction() as session:
            await asked_next(session, game_id=game, user_id=user, message_id=103, question=order[3], now=self.now)
        last = await self.say(user, 'Сыграю')
        self.assertEqual((last.status, last.asking.question), ('kept', None))
        self.assertIsNone(await self.say(user, 'А что нового?', later=THOUGHT), 'the talk is over: plain words are not answers')
        self.assertEqual((await self.say(user, 'И подлиннее', reply_to=103)).status, 'added')
        kept = await self.row(game, account)
        self.assertEqual(kept.status, 'done')
        self.assertEqual([kept.answers[key]['text'] for key in order], ['Письмо под дверью\nИ музыка', 'Дворецкий', None, 'Сыграю\nИ подлиннее'])
        self.assertEqual([kept.answers[key]['via'] for key in order], ['telegram', 'app', 'telegram', 'telegram'])
        async with self.db.transaction() as session:
            self.assertIsNone(await prepare(session, remind.payload), 'nothing left to remind of')

    async def test_a_thought_in_several_messages_is_one_answer(self):
        game = await self.closed()
        account, user = self.accounts[1], self.telegram[self.accounts[1]]
        ask = next(r for r in await self.nudges(game, KIND) if r.user_id == user)
        await self.deliver(ask, 400)
        order = questions_for(ask.payload['side'])

        async def after_the_pause(message_id):
            async with self.db.transaction() as session:
                asking = await upcoming(session, user_id=user, game_id=game)
                if asking.question:
                    await asked_next(session, game_id=game, user_id=user, message_id=message_id, question=asking.question, now=self.now)
            return asking.question
        for text in ('Письмо', 'которое нашли', 'под дверью'):
            heard = await self.say(user, text)
            self.assertEqual((heard.status, heard.answered), ('kept', order[0]))
        self.assertEqual(await after_the_pause(401), order[1])
        await self.say(user, 'Дворецкий')
        await self.answer(account, game, order[2], None)      # passed over in the app while the bot was waiting
        self.assertEqual(await after_the_pause(402), order[3])
        self.assertEqual((await self.say(user, 'Да')).status, 'kept')
        late = await self.say(user, 'Но с окнами покороче', later=THOUGHT / 2)
        self.assertEqual((late.status, late.answered), ('added', order[3]))
        self.assertIsNone(await after_the_pause(403))
        self.assertIsNone(await self.say(user, 'Как дела?', later=THOUGHT * 2))
        kept = await self.row(game, account)
        self.assertEqual([kept.answers[key]['text'] for key in order],
                         ['Письмо\nкоторое нашли\nпод дверью', 'Дворецкий', None, 'Да\nНо с окнами покороче'])

    async def test_the_whole_way_through_the_queue_the_real_handlers_and_back(self):
        """The queued question is sent by the bot's own delivery, a typed answer and a press bring the next ones, the reminder is dropped."""
        from handlers.mafia_handlers import MafiaHandlers
        from handlers.night_survey_handlers import THANKS, NightSurveyHandlers
        game, user = await self.closed(), self.telegram[self.accounts[1]]
        posted = []

        async def send_message(chat_id, text, **more):
            posted.append((chat_id, text, more.get('reply_markup')))
            return SimpleNamespace(chat_id=chat_id, message_id=600 + len(posted))
        silence = Silence()
        context = SimpleNamespace(bot=SimpleNamespace(username='QuizzyBot', id=7, send_message=send_message, send_chat_action=AsyncMock()),
                                  application=SimpleNamespace(handlers={}), job_queue=silence)
        mail, ears = MafiaHandlers(self.db), NightSurveyHandlers(self.db)

        async def deliver(event):
            async with self.db.transaction() as session:   # the party's clock is not the clock of the queue; only this question is due
                await session.execute(update(NotificationOutbox).where(NotificationOutbox.status == 'pending')   # and no letter of another test
                    .values(available_at=datetime.now(timezone.utc) + timedelta(days=1)))
                # Before anything else that is due: the base is shared, and one pass takes only the oldest letters.
                await session.execute(update(NotificationOutbox).where(NotificationOutbox.dedupe_key == f'night:{game}:survey:{event}:{user}')
                    .values(available_at=datetime(2000, 1, 1, tzinfo=timezone.utc)))
            await mail._deliver_notifications(context)
            async with self.db.transaction() as session:
                return await session.scalar(select(NotificationOutbox.status).where(NotificationOutbox.dedupe_key == f'night:{game}:survey:{event}:{user}'))
        mine = lambda: [(text, markup) for chat, text, markup in posted if chat == user]

        async def write(text):
            message = SimpleNamespace(text=text, message_id=501, reply_text=AsyncMock(), reply_to_message=None)
            with self.assertRaises(ApplicationHandlerStop):
                await ears.listen(SimpleNamespace(effective_message=message, effective_user=SimpleNamespace(id=user, is_bot=False)), context)
        self.assertEqual(await deliver('ask'), 'delivered')
        self.assertIn(QUESTIONS['moment'], mine()[-1][0])
        await write('Часы в гостиной')
        await write('и письмо')
        self.assertEqual(len(mine()), 1, 'the next question waits until the player falls silent')
        await silence.falls(context)
        self.assertIn('Вопрос 2 из 4', mine()[-1][0])
        skip = mine()[-1][1].inline_keyboard[0][0].callback_data
        query = SimpleNamespace(data=skip, answer=AsyncMock(), edit_message_reply_markup=AsyncMock())
        await ears.press(SimpleNamespace(callback_query=query, effective_user=SimpleNamespace(id=user)), context)
        self.assertIn(QUESTIONS['dull'], mine()[-1][0])
        await write('Нигде')
        await silence.falls(context)
        await write('Да')
        await silence.falls(context)
        self.assertEqual((len(mine()), mine()[-1][0]), (5, THANKS))
        kept = await self.row(game, self.accounts[1])
        self.assertEqual((kept.status, kept.answers['moment']['text']), ('done', 'Часы в гостиной\nи письмо'))
        self.assertEqual(await deliver('remind'), 'skipped')
        self.assertEqual(len(mine()), 5)

    async def test_who_refused_or_switched_the_messages_off_is_left_alone(self):
        game = await self.closed()
        rows = await self.nudges(game, KIND)
        quiet, off = self.accounts[0], self.accounts[2]
        ask, remind = [r for r in rows if r.user_id == self.telegram[quiet]]
        await self.deliver(ask, 200)
        async with self.db.transaction() as session:
            self.assertEqual((await press(session, user_id=self.telegram[quiet], game_id=game, question=None, now=self.now)).status, 'refused')
        self.assertIsNone(await self.deliver(remind, 201))
        self.assertIsNone(await self.say(self.telegram[quiet], 'Просто так'))
        self.assertEqual((await self.survey('get_survey', quiet, game))['question'], None)
        async with self.db.transaction() as session:
            (await session.get(Account, off)).game_preferences = {'night_case_notifications': False}
        self.assertIsNone(await self.deliver(next(r for r in rows if r.user_id == self.telegram[off]), 202))
        async with self.db.transaction() as session:
            other = await press(session, user_id=self.telegram[off], game_id=game, question='moment', now=self.now)
        self.assertEqual(other.status, 'stale', 'a button of another player changes nothing')

    async def test_plain_words_are_an_answer_for_a_while_and_never_during_a_game_of_pictures(self):
        game = await self.closed()
        account, user = self.accounts[1], self.telegram[self.accounts[1]]
        ask = next(r for r in await self.nudges(game, KIND) if r.user_id == user)
        await self.deliver(ask, 300)
        self.assertIsNone(await self.say(user, 'Кошка', later=LISTENS_FOR + timedelta(minutes=1)))
        self.assertEqual((await self.say(user, 'Кошка', reply_to=300, later=LISTENS_FOR + timedelta(minutes=1))).status, 'kept')
        async with self.db.transaction() as session:
            from storage.games import GameRepository
            from storage.repositories import OperationalRepository
            await OperationalRepository(session).ensure_chat({'id': user, 'type': 'private'})
            await GameRepository(session).create_current(chat_id=user, mode='photo', state={'status': 'active', 'phase': 'question'})
        try:
            self.assertIsNone(await self.say(user, 'Кошка'), 'the player is guessing a picture')
            self.assertEqual((await self.say(user, 'Собака', reply_to=300)).answered, 'moment')
        finally:
            async with self.db.transaction() as session:      # the bot restores every unfinished game of pictures it finds in the base
                await session.execute(delete(Game).where(Game.chat_id == user))
        self.assertEqual((await self.row(game, account)).answers['moment']['text'], 'Кошка\nСобака')

    async def test_the_owner_reads_the_answers_by_party_in_the_admin_panel(self):
        from web.night_survey_admin import make_night_survey_router
        game, account = await self.closed(), self.accounts[3]
        order = questions_for((await self.view(game, account))['self']['faction'])
        await self.answer(account, game, order[1], 'Дворецкий <b>')
        await self.answer(account, game, order[0], None)
        async with self.db.transaction() as session:
            await press(session, user_id=1, game_id=game, question=None, now=self.now)   # not a player: nothing appears
        app = FastAPI()
        app.state.admin_database = self.db
        app.include_router(make_night_survey_router())
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url='http://admin') as client:
            reply = await client.get('/api/admin/night-surveys?limit=100')
        self.assertEqual((reply.status_code, reply.headers['cache-control']), (200, 'private, no-store'))
        party = next(item for item in reply.json()['items'] if item['game_id'] == game)
        self.assertEqual((party['players'], len(party['people'])), (4, 1))
        self.assertTrue(party['case'] and party['ending'] and party['ended_at'])
        person = party['people'][0]
        self.assertEqual(person['answers'], [{'question': QUESTIONS[order[0]], 'text': None, 'via': 'app'}, {'question': QUESTIONS[order[1]], 'text': 'Дворецкий <b>', 'via': 'app'}])
        self.assertEqual(person['status'], 'open')
