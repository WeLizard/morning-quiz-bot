"""«Ночной город»: the host's questions after the end — what is asked, how answers are kept, the bot's side of the talk."""
import asyncio
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from telegram.ext import ApplicationHandlerStop, ConversationHandler, MessageHandler, filters

import application.night_case_survey as service
from application.night_case_survey import Asking, Heard, seat_of
from domain.night_case_survey import ANSWER_LIMIT, KEPT_LIMIT, QUESTIONS, clean_answer, joined, next_question, questions_for
from handlers import night_survey_handlers as handlers
from handlers.mafia_handlers import MafiaHandlers
from handlers.night_survey_handlers import NightSurveyHandlers, render_invitation, render_question

GAME = '0e3b5a52-6a51-4a59-9a39-6c1e0e0e0e0e'
PAYLOAD = {'event': 'ask', 'game_id': GAME, 'room_id': GAME, 'room_title': 'Наши <3', 'case_title': 'Усадьба у озера',
           'account_id': '70a7918e-00ad-40da-9ad8-136a4b2bbc0a', 'hero': 'Доктор', 'side': 'investigation'}


# --- what is asked and what is kept ---

def test_four_open_questions_and_the_shadow_is_not_asked_whom_it_suspected():
    assert [len(questions_for(side)) for side in ('investigation', 'shadow', 'independent')] == [4, 4, 4]
    assert questions_for('investigation') == questions_for('independent') == ('moment', 'suspect', 'dull', 'again')
    assert questions_for('shadow') == ('moment', 'hiding', 'dull', 'again')
    assert {key for side in ('shadow', 'investigation') for key in questions_for(side)} == set(QUESTIONS)


def test_a_passed_question_is_not_asked_again():
    assert next_question('shadow', {}) == 'moment'
    assert next_question('shadow', {'moment': {'text': None}}) == 'hiding'
    assert next_question('shadow', {'moment': {}, 'hiding': {}, 'dull': {}, 'again': {}}) is None


def test_an_answer_is_kept_as_written_without_unseen_characters():
    assert clean_answer('  Письмо!\r\nИ ещё\u0000 часы \n') == 'Письмо!\nИ ещё часы'
    assert clean_answer('ы' * ANSWER_LIMIT) == 'ы' * ANSWER_LIMIT
    for bad in ('', ' \n ', 'ы' * (ANSWER_LIMIT + 1), None, 5):
        with pytest.raises(ValueError):
            clean_answer(bad)


def test_a_second_message_is_added_and_a_repeated_one_is_not():
    assert joined(None, 'Часы') == 'Часы'
    assert joined('Часы', 'И письмо') == 'Часы\nИ письмо'
    assert joined('Часы', 'Часы') == 'Часы'
    assert joined('Часы\nИ письмо', 'И письмо') == 'Часы\nИ письмо'
    assert len(joined('а' * KEPT_LIMIT, 'б')) == KEPT_LIMIT


def test_the_side_is_the_one_played_in_this_case():
    def hero(key, faction, title):
        return {'id': key, 'faction': faction, 'gender': 'm', 'title': title, 'title_forms': {}, 'bio': {}}
    case = {'characters': [hero('doctor', 'investigation', 'Доктор'), hero('butler', 'investigation', 'Дворецкий'), hero('maid', 'independent', 'Горничная')],
            'variants': [{'id': 'a', 'culprit': 'doctor', 'accomplices': []}, {'id': 'b', 'culprit': 'maid', 'accomplices': ['butler']}]}
    doc = {'players': [{'account_id': key, 'character_id': key} for key in ('doctor', 'butler', 'maid')], 'final': {'variant_id': 'b'}}
    assert [seat_of(case, doc, key) for key in ('doctor', 'butler', 'maid')] == [('Доктор', 'investigation'), ('Дворецкий', 'shadow'), ('Горничная', 'shadow')]
    assert seat_of(case, doc, 'stranger') is None
    assert seat_of(case, {**doc, 'final': None}, 'doctor') is None


# --- the look of the messages ---

def test_the_first_message_says_why_it_came_who_reads_and_asks_at_once():
    text, rows = render_invitation(PAYLOAD, Asking('moment', 1, 4))
    assert 'Усадьба у озера' in text and 'Наши &lt;3' in text
    assert 'остались вопросы к тебе: их 4' in text and 'только автор игры' in text
    assert 'Вопрос 1 из 4' in text and QUESTIONS['moment'] in text
    assert [button.text for row in rows for button in row] == ['Пропустить вопрос', 'Не хочу отвечать']
    assert all(len(button.callback_data.encode()) <= 64 for row in rows for button in row)


def test_the_reminder_counts_what_is_left_and_promises_to_be_the_last():
    text, _ = render_invitation({**PAYLOAD, 'event': 'remind'}, Asking('dull', 3, 4))
    assert 'вопросов осталось: 2' in text and 'последнее напоминание' in text and 'Вопрос 3 из 4' in text


# --- the private chat ---

class Database:
    @asynccontextmanager
    async def transaction(self):
        yield object()


def bot():
    return SimpleNamespace(username='QuizzyBot', send_message=AsyncMock(return_value=SimpleNamespace(message_id=78)), send_chat_action=AsyncMock())


def private(text='Часы в гостиной', *, reply_to=None):
    message = SimpleNamespace(text=text, message_id=501, reply_text=AsyncMock(), reply_to_message=SimpleNamespace(message_id=reply_to) if reply_to else None)
    return SimpleNamespace(effective_message=message, effective_user=SimpleNamespace(id=42, is_bot=False), callback_query=None)


class Silence:
    """The bot's job queue in miniature: what waits for the player to fall silent runs when the test says so."""

    def __init__(self):
        self.jobs = []

    def get_jobs_by_name(self, name):
        return tuple(job for job in self.jobs if job.name == name)

    def run_once(self, callback, when, data=None, name=None, user_id=None):
        job = SimpleNamespace(callback=callback, when=when, data=data, name=name, user_id=user_id)
        job.schedule_removal = lambda: self.jobs.remove(job)
        self.jobs.append(job)

    async def falls(self, context):
        jobs, self.jobs = self.jobs, []
        for context.job in jobs:
            await context.job.callback(context)


def listened(monkeypatch, heard, update, *, waiting=()):
    asked, next_ = AsyncMock(return_value=heard), AsyncMock()
    monkeypatch.setattr(service, 'hear', asked)
    monkeypatch.setattr(service, 'asked_next', next_)
    api, stopped = bot(), False
    context = SimpleNamespace(bot=api, application=SimpleNamespace(handlers={0: list(waiting)}))
    try:
        asyncio.run(NightSurveyHandlers(Database()).listen(update, context))
    except ApplicationHandlerStop:
        stopped = True
    return SimpleNamespace(asked=asked, next=next_, bot=api, stopped=stopped)


def test_words_that_answer_nothing_go_on_to_the_other_handlers(monkeypatch):
    update = private()
    done = listened(monkeypatch, None, update)
    assert not done.stopped
    done.bot.send_message.assert_not_awaited()
    update.effective_message.reply_text.assert_not_awaited()


def test_an_answer_brings_the_next_question_which_is_remembered(monkeypatch):
    done = listened(monkeypatch, Heard('kept', GAME, 'moment', Asking('suspect', 2, 4)), private())
    assert done.stopped
    assert QUESTIONS['suspect'] in done.bot.send_message.await_args.args[1]
    assert done.next.await_args.kwargs['message_id'] == 78 and done.next.await_args.kwargs['question'] == 'suspect'


def test_after_the_last_answer_come_thanks_and_no_question(monkeypatch):
    done = listened(monkeypatch, Heard('kept', GAME, 'again', Asking(None, 4, 4)), private())
    assert done.bot.send_message.await_args.args[1] == handlers.THANKS
    done.next.assert_not_awaited()


def test_a_thought_in_several_messages_waits_for_silence_and_then_brings_one_question(monkeypatch):
    talk = NightSurveyHandlers(Database())
    silence, api = Silence(), bot()
    context = SimpleNamespace(bot=api, job_queue=silence, application=SimpleNamespace(handlers={}))
    monkeypatch.setattr(service, 'asked_next', AsyncMock())
    monkeypatch.setattr(service, 'hear', AsyncMock(return_value=Heard('kept', GAME, 'moment', Asking('suspect', 2, 4))))
    # What to ask is decided when the player has finished: the second question may have been answered in the app by then.
    monkeypatch.setattr(service, 'upcoming', AsyncMock(return_value=Asking('dull', 3, 4)))

    async def play():
        for text in ('Письмо', 'которое нашли', 'под дверью'):
            with pytest.raises(ApplicationHandlerStop):
                await talk.listen(private(text), context)
        api.send_message.assert_not_awaited()
        assert [job.when for job in silence.jobs] == [service.THOUGHT], 'every message starts the waiting anew'
        await silence.falls(context)
        assert api.send_message.await_count == 1 and QUESTIONS['dull'] in api.send_message.await_args.args[1]
        # An addition after the last answer is silent while the thanks are on their way, and is confirmed after them.
        service.hear.return_value = Heard('kept', GAME, 'again', Asking(None, 4, 4))
        service.upcoming.return_value = Asking(None, 4, 4)
        more = private('И ещё')
        with pytest.raises(ApplicationHandlerStop):
            await talk.listen(private('Да'), context)
        service.hear.return_value = Heard('added', GAME, 'again', Asking(None, 4, 4))
        with pytest.raises(ApplicationHandlerStop):
            await talk.listen(more, context)
        more.effective_message.reply_text.assert_not_awaited()
        await silence.falls(context)
        assert api.send_message.await_count == 2 and api.send_message.await_args.args[1] == handlers.THANKS
    asyncio.run(play())


def test_a_refusal_during_the_pause_ends_the_talk_without_another_question(monkeypatch):
    talk = NightSurveyHandlers(Database())
    silence, api = Silence(), bot()
    context = SimpleNamespace(bot=api, job_queue=silence, application=SimpleNamespace(handlers={}))
    monkeypatch.setattr(service, 'hear', AsyncMock(return_value=Heard('kept', GAME, 'moment', Asking('suspect', 2, 4))))
    monkeypatch.setattr(service, 'press', AsyncMock(return_value=Heard('refused', GAME)))
    monkeypatch.setattr(service, 'upcoming', AsyncMock(return_value=None))
    query = SimpleNamespace(data=f'ncs:{GAME}:-', answer=AsyncMock(), edit_message_reply_markup=AsyncMock())

    async def play():
        with pytest.raises(ApplicationHandlerStop):
            await talk.listen(private(), context)
        waiting = silence.jobs[0]
        await talk.press(SimpleNamespace(callback_query=query, effective_user=SimpleNamespace(id=42)), context)
        assert silence.jobs == []
        silence.jobs = [waiting]     # the refusal came in the app at the same moment: the job runs and finds nothing to ask
        await silence.falls(context)
        assert [call.args[1] for call in api.send_message.await_args_list] == [handlers.REFUSED]
    asyncio.run(play())


@pytest.mark.parametrize('status, words', [('added', handlers.ADDED), ('unfit', handlers.UNFIT)])
def test_an_addition_and_a_voice_message_are_answered_without_a_new_question(monkeypatch, status, words):
    update = private(None if status == 'unfit' else 'И ещё письмо', reply_to=70)
    done = listened(monkeypatch, Heard(status, GAME, 'moment', None if status == 'unfit' else Asking('dull', 3, 4)), update)
    assert done.stopped and done.asked.await_args.kwargs['reply_to'] == 70
    update.effective_message.reply_text.assert_awaited_once_with(words)
    done.bot.send_message.assert_not_awaited()


def test_a_setup_dialogue_waiting_for_text_gets_it_first_but_a_reply_is_always_the_hosts(monkeypatch):
    class Waiting(ConversationHandler):
        def __init__(self): pass
        def check_update(self, update): return ('state', None)
    free = MessageHandler(filters.TEXT, lambda *_: None)
    heard = Heard('added', GAME, 'moment', Asking('dull', 3, 4))
    done = listened(monkeypatch, heard, private('5'), waiting=[free, Waiting()])
    assert not done.stopped
    done.asked.assert_not_awaited()
    assert listened(monkeypatch, heard, private('5', reply_to=70), waiting=[free, Waiting()]).stopped
    assert listened(monkeypatch, heard, private('5'), waiting=[free]).stopped, 'a listener of any text is not a dialogue'


def test_the_listener_takes_private_text_and_voice_only():
    from datetime import datetime, timezone
    from telegram import Update
    def update(chat, **content):
        return Update.de_json({'update_id': 1, 'message': {'message_id': 5, 'date': int(datetime.now(timezone.utc).timestamp()), 'chat': {'id': 42, 'type': chat, 'first_name': 'И'},
            'from': {'id': 42, 'is_bot': False, 'first_name': 'И'}, **content}}, None)
    listener = NightSurveyHandlers(Database()).get_listener()
    voice = {'voice': {'file_id': 'f', 'file_unique_id': 'u', 'duration': 3}}
    command = {'text': '/start', 'entities': [{'type': 'bot_command', 'offset': 0, 'length': 6}]}
    assert listener.check_update(update('private', text='Часы')) and listener.check_update(update('private', **voice))
    assert not listener.check_update(update('private', **command))
    assert not listener.check_update(update('group', text='Часы'))


def pressed(monkeypatch, heard, data):
    press, next_ = AsyncMock(return_value=heard), AsyncMock()
    monkeypatch.setattr(service, 'press', press)
    monkeypatch.setattr(service, 'asked_next', next_)
    query, api = SimpleNamespace(data=data, answer=AsyncMock(), edit_message_reply_markup=AsyncMock()), bot()
    asyncio.run(NightSurveyHandlers(Database()).press(SimpleNamespace(callback_query=query, effective_user=SimpleNamespace(id=42)), SimpleNamespace(bot=api)))
    return SimpleNamespace(press=press, next=next_, bot=api, query=query)


def test_the_buttons_pass_a_question_or_end_the_talk(monkeypatch):
    skip, quiet = (button.callback_data for row in render_question(Asking('moment', 1, 4), GAME)[1] for button in row)
    done = pressed(monkeypatch, Heard('passed', GAME, 'moment', Asking('suspect', 2, 4)), skip)
    assert (done.press.await_args.kwargs['question'], done.press.await_args.kwargs['game_id'], done.press.await_args.kwargs['user_id']) == ('moment', GAME, 42)
    assert QUESTIONS['suspect'] in done.bot.send_message.await_args.args[1]
    done.query.edit_message_reply_markup.assert_awaited_once_with(None)
    done = pressed(monkeypatch, Heard('refused', GAME), quiet)
    assert done.press.await_args.kwargs['question'] is None
    assert done.bot.send_message.await_args.args[1] == handlers.REFUSED
    done = pressed(monkeypatch, Heard('stale', GAME), skip)
    done.bot.send_message.assert_not_awaited()
    assert done.query.answer.await_args.args[0] == handlers.STALE


def delivered(monkeypatch, *prepared):
    monkeypatch.setattr(service, 'prepare', AsyncMock(side_effect=prepared))
    remembered = AsyncMock()
    monkeypatch.setattr(service, 'asked', remembered)
    queue, api = SimpleNamespace(skipped=AsyncMock(), delivered=AsyncMock()), bot()
    item = {'id': 'n1', 'payload': PAYLOAD, 'chat_id': 42, 'user_id': 42, 'game_id': GAME, 'claim_version': 1}
    asyncio.run(MafiaHandlers(Database())._deliver_night_survey(SimpleNamespace(bot=api), queue, 'w', item))
    return SimpleNamespace(remembered=remembered, queue=queue, bot=api)


def test_the_question_is_sent_once_it_still_stands_and_the_message_is_remembered(monkeypatch):
    first = Asking('moment', 1, 4)
    done = delivered(monkeypatch, first, first)
    done.queue.delivered.assert_awaited_once()
    assert done.remembered.await_args.kwargs['message_id'] == 78 and done.remembered.await_args.kwargs['question'] == 'moment'
    for gone in ((None, None), (first, None), (first, Asking('suspect', 2, 4))):
        done = delivered(monkeypatch, *gone)
        done.queue.skipped.assert_awaited_once()
        done.bot.send_message.assert_not_awaited()
        done.remembered.assert_not_awaited()
