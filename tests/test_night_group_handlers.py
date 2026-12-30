"""The Telegram side of the talk in a group: what the bot answers itself, the buttons, the look of an answer."""
import asyncio
from contextlib import asynccontextmanager
from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from telegram.error import Forbidden
from telegram.ext import ApplicationHandlerStop

import application.night_case_nudges as nudges
import application.night_group_talk as service
import application.room_group as room_group
from application.night_group_talk import Heard, Table
from application.room_group import Company
from handlers import night_group_handlers as handlers
from handlers.night_group_handlers import CALLBACK, NightGroupHandlers, render_company, render_talk, voice_key

VOICES = ({'id': 'host', 'title': 'Ведущий', 'called': ['ведущий']}, {'id': 'house_doctor', 'title': 'Доктор', 'called': ['доктор']},
          {'id': 'watchman', 'title': 'Сторож', 'called': ['сторож']})
ROOM = '0e3b5a52-6a51-4a59-9a39-6c1e0e0e0e0e'


class Database:
    @asynccontextmanager
    async def transaction(self):
        yield object()


def bot(**more):
    return SimpleNamespace(username='QuizzyBot', id=7, can_read_all_group_messages=False, send_message=AsyncMock(return_value=SimpleNamespace(message_id=77)),
                           send_chat_action=AsyncMock(), get_chat_member=AsyncMock(return_value=SimpleNamespace(status='member')), **more)


def group_message(text, *, reply_to=None, mentions=(), chat_type='supergroup'):
    message = SimpleNamespace(text=text, message_id=501, reply_text=AsyncMock(), parse_entities=lambda kinds: dict(enumerate(mentions)),
                              reply_to_message=SimpleNamespace(message_id=reply_to) if reply_to else None)
    user = SimpleNamespace(id=42, is_bot=False, mention_html=lambda: '<a href="tg://user?id=42">Игрок</a>')
    return SimpleNamespace(effective_message=message, effective_user=user, effective_chat=SimpleNamespace(id=-100, type=chat_type))


def listened(monkeypatch, heard, update, *, handler=None, api=None):
    asked = AsyncMock(return_value=heard)
    monkeypatch.setattr(service, 'hear', asked)
    api, handler, stopped = api or bot(), handler or NightGroupHandlers(Database()), False
    try:
        asyncio.run(handler.listen(update, SimpleNamespace(bot=api)))
    except ApplicationHandlerStop:
        stopped = True
    return asked, api, stopped


def test_a_word_among_people_goes_on_to_the_other_handlers(monkeypatch):
    update = group_message('Кто идёт обедать?')
    _, api, stopped = listened(monkeypatch, None, update)
    assert not stopped
    api.send_chat_action.assert_not_awaited()
    update.effective_message.reply_text.assert_not_awaited()


def test_a_word_to_the_game_is_nobody_elses_and_shows_that_somebody_types(monkeypatch):
    asked, api, stopped = listened(monkeypatch, Heard('heard', 'Доктор', ROOM), group_message('А потом?', reply_to=400))
    assert stopped
    assert (asked.await_args.kwargs['reply_to'], asked.await_args.kwargs['user_id'], asked.await_args.kwargs['mentioned']) == (400, 42, False)
    api.send_chat_action.assert_awaited_once()


def test_the_mention_of_the_bot_is_not_a_part_of_the_question(monkeypatch):
    asked, *_ = listened(monkeypatch, None, group_message('@quizzybot, кто там?', mentions=['@quizzybot']))
    assert (asked.await_args.kwargs['text'], asked.await_args.kwargs['mentioned']) == ('кто там?', True)
    asked, *_ = listened(monkeypatch, None, group_message('@friend, кто там?', mentions=['@friend']))
    assert (asked.await_args.kwargs['text'], asked.await_args.kwargs['mentioned']) == ('@friend, кто там?', False)


def test_a_stranger_is_told_once_in_a_while(monkeypatch):
    now = [0.0]
    handler, replies = NightGroupHandlers(Database(), clock=lambda: now[0]), []
    for at in (0.0, 30.0, 700.0):
        now[0] = at
        update = group_message('Доктор, привет')
        assert listened(monkeypatch, Heard('stranger', 'Доктор', ROOM), update, handler=handler)[2]
        replies.append(update.effective_message.reply_text.await_count)
    assert replies == [1, 0, 1]


def test_a_too_long_word_is_refused_aloud(monkeypatch):
    update = group_message('Доктор, ' + 'а' * 600)
    assert listened(monkeypatch, Heard('unfit', 'Доктор', ROOM), update)[2]
    assert '500' in update.effective_message.reply_text.await_args.args[0]


def test_a_broken_database_does_not_take_the_message_from_the_quiz(monkeypatch):
    monkeypatch.setattr(service, 'hear', AsyncMock(side_effect=RuntimeError('synthetic')))
    asyncio.run(NightGroupHandlers(Database()).listen(group_message('Доктор, привет'), SimpleNamespace(bot=bot())))


def test_nothing_is_heard_while_the_answers_are_switched_off(monkeypatch):
    monkeypatch.setenv('MQB_NIGHT_CASE_DELIVERY_ENABLED', '0')
    asked, _, stopped = listened(monkeypatch, Heard('heard'), group_message('Доктор, привет'))
    asked.assert_not_awaited()
    assert not stopped


def heroes(monkeypatch, table, *, linked=True, chat_type='supergroup', api=None):
    monkeypatch.setattr(service, 'table_of', AsyncMock(return_value=table))
    monkeypatch.setattr(room_group, 'group_room', AsyncMock(return_value=object() if linked else None))
    update = group_message('/geroi', chat_type=chat_type)
    asyncio.run(NightGroupHandlers(Database()).heroes(update, SimpleNamespace(bot=api or bot())))
    return update.effective_message.reply_text.await_args


def test_the_list_of_heroes_says_what_is_missing(monkeypatch):
    assert '/delo' in heroes(monkeypatch, None, linked=False).args[0]
    assert heroes(monkeypatch, None).args[0] == handlers.NO_PARTY
    assert heroes(monkeypatch, Table('g', ROOM, ())).args[0] == handlers.NO_HOST
    assert 'в группе' in heroes(monkeypatch, None, chat_type='private').args[0]


def test_the_list_of_heroes_is_buttons_and_promises_only_what_the_bot_can_hear(monkeypatch):
    table = Table('g', ROOM, VOICES)
    call = heroes(monkeypatch, table)
    buttons = [button for row in call.kwargs['reply_markup'].inline_keyboard for button in row]
    assert [button.text for button in buttons] == ['Ведущий', 'Доктор', 'Сторож']
    assert all(len(button.callback_data.encode()) <= 64 for button in buttons)
    assert 'обратись' not in call.args[0]
    admin = bot()
    admin.get_chat_member.return_value = SimpleNamespace(status='administrator')
    assert 'обратись' in heroes(monkeypatch, table, api=admin).args[0]


def pressed(monkeypatch, data, *, table=Table('g', ROOM, VOICES), player=True):
    remembered = AsyncMock()
    monkeypatch.setattr(service, 'table_of', AsyncMock(return_value=table))
    monkeypatch.setattr(service, 'plays', AsyncMock(return_value=player))
    monkeypatch.setattr(service, 'sent', remembered)
    query, api = SimpleNamespace(data=data, answer=AsyncMock(), message=SimpleNamespace(chat=SimpleNamespace(id=-100))), bot()
    update = SimpleNamespace(callback_query=query, effective_user=group_message('').effective_user)
    asyncio.run(NightGroupHandlers(Database()).choose(update, SimpleNamespace(bot=api)))
    return query, api, remembered


def test_a_pressed_hero_waits_for_the_answer_of_this_player(monkeypatch):
    query, api, remembered = pressed(monkeypatch, f'{CALLBACK}:{voice_key("house_doctor")}')
    call = api.send_message.await_args
    assert 'Игрок' in call.args[1] and 'Доктор слушает' in call.args[1]
    assert call.kwargs['reply_markup'].selective is True
    assert {k: remembered.await_args.kwargs[k] for k in ('chat_id', 'message_id', 'game_id', 'voice')} == {
        'chat_id': -100, 'message_id': 77, 'game_id': 'g', 'voice': 'house_doctor'}


@pytest.mark.parametrize('data,table,player', [
    (f'{CALLBACK}:{voice_key("house_doctor")}', Table('g', ROOM, VOICES), False), (f'{CALLBACK}:{voice_key("gone")}', Table('g', ROOM, VOICES), True),
    (f'{CALLBACK}:list', None, True), (f'{CALLBACK}:list', Table('g', ROOM, ()), True)])
def test_a_button_that_leads_nowhere_answers_in_a_window(monkeypatch, data, table, player):
    query, api, remembered = pressed(monkeypatch, data, table=table, player=player)
    assert query.answer.await_args.kwargs['show_alert'] is True
    api.send_message.assert_not_awaited()
    remembered.assert_not_awaited()


def test_the_list_opens_from_the_words_of_the_host(monkeypatch):
    _, api, _ = pressed(monkeypatch, f'{CALLBACK}:list')
    assert 'С кем поговорить' in api.send_message.await_args.args[1]


def test_the_look_of_an_answer():
    url = 'https://t.me/bot/app?startapp=roomid_x'
    base = {'event': 'say', 'voice': 'house_doctor', 'title': 'Доктор <Краев>', 'text': 'Я спал & видел <сон>.', 'silent': False, 'act': False, 'opens': False}
    text, rows = render_talk(base, url=url)
    assert (text, rows) == ('🗣 <b>Доктор &lt;Краев&gt;</b>\nЯ спал &amp; видел &lt;сон&gt;.', [])
    assert render_talk({**base, 'silent': True}, url=url)[0].endswith('\n<i>Я спал &amp; видел &lt;сон&gt;.</i>')
    host = {**base, 'voice': 'host', 'title': 'Ведущий'}
    assert render_talk({**host, 'act': True}, url=url)[1][0][0].text == 'Сделать это в деле'
    opened = render_talk({**host, 'opens': True}, url=url)
    assert opened[0].startswith('🌒 ') and [row[0].text for row in opened[1]] == ['Поговорить с героем', 'Открыть дело']
    assert render_talk({'event': 'notice', 'text': 'Спроси <ещё>'}, url=url) == ('<i>Спроси &lt;ещё&gt;</i>', [])
    assert render_talk({**base, 'note': 'До полуночи <молчит>.'}, url=url)[0].endswith('.\n\n<blockquote>До полуночи &lt;молчит&gt;.</blockquote>')


def test_the_answer_goes_under_the_question_and_is_remembered(monkeypatch):
    from handlers.mafia_handlers import MafiaHandlers
    remembered = AsyncMock()
    monkeypatch.setattr(nudges, 'summary_is_current', AsyncMock(return_value=True))
    monkeypatch.setattr(service, 'sent', remembered)
    item = {'id': 'n1', 'kind': nudges.GROUP_KIND, 'game_id': 'g', 'chat_id': -100, 'user_id': None, 'claim_version': 1,
            'payload': {'event': 'say', 'voice': 'house_doctor', 'title': 'Доктор', 'text': 'Я спал.', 'room_id': ROOM, 'reply_to': 501}}
    queue = SimpleNamespace(delivered=AsyncMock(), skipped=AsyncMock(), uncertain=AsyncMock(), retry_after=AsyncMock())
    api = bot()
    api.send_message.return_value = SimpleNamespace(chat_id=-100, message_id=502)
    asyncio.run(MafiaHandlers(Database())._deliver_night_group(SimpleNamespace(bot=api), queue, 'w', item))
    answered = api.send_message.await_args.kwargs['reply_parameters']
    assert (answered.message_id, answered.allow_sending_without_reply) == (501, True)
    assert {k: remembered.await_args.kwargs[k] for k in ('chat_id', 'message_id', 'game_id', 'voice')} == {
        'chat_id': -100, 'message_id': 502, 'game_id': 'g', 'voice': 'house_doctor'}
    queue.delivered.assert_awaited_once()
    # A summary of the case speaks with the voice of the host, and nothing is sent twice because of a failed note.
    item['payload'] = {'event': 'window', 'window_idx': 2, 'window_count': 14, 'room_id': ROOM, 'case_title': 'Тайна'}
    remembered.side_effect = RuntimeError('synthetic')
    asyncio.run(MafiaHandlers(Database())._deliver_night_group(SimpleNamespace(bot=api), queue, 'w', item))
    assert remembered.await_args.kwargs['voice'] == 'host' and 'reply_parameters' not in api.send_message.await_args.kwargs
    assert queue.delivered.await_count == 2


def test_the_listener_takes_written_words_of_a_group_and_nothing_else():
    from telegram import Update
    listener = NightGroupHandlers(Database()).get_listener()

    def caught(kind='message', chat='supergroup', **message):
        body = {'message_id': 5, 'date': 1766500000, 'chat': {'id': -100, 'type': chat, 'title': 'Наши'},
                'from': {'id': 42, 'is_bot': False, 'first_name': 'И'}, **message}
        return bool(listener.check_update(Update.de_json({'update_id': 1, kind: body}, None)))
    assert caught(text='Доктор, где вы были?') and caught(text='А потом?', chat='group')
    assert not caught(text='Доктор, где вы были?', chat='private')
    assert not caught(kind='edited_message', text='Доктор, где вы были?'), 'a question is asked once'
    assert not caught(text='/geroi', entities=[{'type': 'bot_command', 'offset': 0, 'length': 6}])
    assert not caught(photo=[], caption='Доктор, смотрите')


def test_the_bot_listens_before_every_other_text_handler():
    from pathlib import Path
    source = Path('bot.py').read_text(encoding='utf-8')
    assert 'night_group.get_listener(), group=LISTENER_GROUP' in source and 'night_group.get_handlers()' in source
    assert -90 < handlers.LISTENER_GROUP < -1


# --- /delo: which company the group plays with ------------------------------------------------------------------------

OWNER, OTHER = 'owner', 'other'
FAMILY = Company('0e3b5a52-6a51-4a59-9a39-6c1e0e0e0e01', 'Семейная <компашка>', OWNER, 'lobby', 1, 3)
PLAYS = Company('0e3b5a52-6a51-4a59-9a39-6c1e0e0e0e03', 'Наша <игра>', OWNER, 'running', game_id='g1', window=2, moment={'day': 1, 'part': 'evening'})
ERRAND = {'case_title': 'Тайна', 'room_title': 'Наша', 'room_id': PLAYS.id, 'task': {'question': 'Где хозяин?', 'text': 'Чей <шарф>?', 'place': 'Сад'}}
OLD = Company('0e3b5a52-6a51-4a59-9a39-6c1e0e0e0e02', 'Старый стол', OWNER)
TOKEN = 'T' * 43


def companies(monkeypatch, *, account=OWNER, own=(FAMILY,), linked=None, refusal=None, parties=(), errand=None, member=False):
    """The service of the group's company, faked: what the handler asks of it is returned as a list."""
    asked, rooms = [], {company.id: company for company in (OLD, FAMILY, *own, *parties, *([linked] if linked else ()))}

    async def link_company(session, *, account_id, chat_id, chat_title, room_id, sender_is_admin):
        asked.append(('link', room_id, sender_is_admin))
        if refusal:
            raise room_group.GroupLinkRefused(refusal)

    async def link_group(session, *, code, **more):
        asked.append(('code', code))
        if refusal:
            raise room_group.GroupLinkRefused(refusal)
        return FAMILY

    async def unlink_group(session, **more):
        asked.append(('stop',))
        return linked

    async def call_to_table(session, *, account_id, company, now):
        return TOKEN if company.case == 'lobby' and company.owner_account_id == account_id else None
    for name, fake in {'link_company': link_company, 'link_group': link_group, 'unlink_group': unlink_group, 'call_to_table': call_to_table,
                       'running_parties': AsyncMock(return_value=list(parties)), 'belongs': AsyncMock(return_value=member),
                       'own_companies': AsyncMock(return_value=list(own)), 'group_room': AsyncMock(return_value=linked),
                       'company_of': AsyncMock(side_effect=lambda session, room_id: rooms[room_id])}.items():
        monkeypatch.setattr(room_group, name, fake)
    monkeypatch.setattr(NightGroupHandlers, '_account', AsyncMock(return_value=account))
    monkeypatch.setattr(nudges, 'current_errand', AsyncMock(return_value=errand))
    return asked


def delo(*words, chat_type='supergroup', status='member', api=None):
    update, api = group_message('/delo', chat_type=chat_type), api or bot()
    update.effective_chat.title = 'Наши'
    api.get_chat_member.return_value = SimpleNamespace(status=status)
    asyncio.run(NightGroupHandlers(Database()).delo(update, SimpleNamespace(bot=api, args=list(words))))
    call = update.effective_message.reply_text.await_args
    markup = call.kwargs.get('reply_markup')
    return call.args[0], [button for row in (markup.inline_keyboard if markup else ()) for button in row]


def test_delo_from_the_menu_links_the_only_company_and_calls_the_group_to_the_table(monkeypatch):
    asked = companies(monkeypatch)
    text, (seat,) = delo()
    assert asked == [('link', FAMILY.id, False)]
    assert 'Готово' in text and 'Семейная &lt;компашка&gt;' in text and 'За столом: 1, нужно от 3.' in text and '/geroi' in text
    assert (seat.text, seat.url) == ('Сесть за стол', f'https://t.me/QuizzyBot/play?startapp=room_{TOKEN}')


def test_delo_asks_which_company_when_there_are_several(monkeypatch):
    asked = companies(monkeypatch, own=(FAMILY, OLD))
    text, buttons = delo()
    assert asked == [] and text == handlers.WHICH
    assert [button.text for button in buttons] == ['Семейная <компашка> · идёт сбор', 'Старый стол']
    assert [button.callback_data for button in buttons] == [f'{handlers.COMPANY}:{FAMILY.id}', f'{handlers.COMPANY}:{OLD.id}']
    assert all(len(button.callback_data.encode()) <= 64 for button in buttons)


def test_delo_in_a_linked_group_calls_again_and_only_its_owner_calls(monkeypatch):
    asked = companies(monkeypatch, own=(FAMILY, OLD), linked=FAMILY)
    text, buttons = delo()
    assert asked == [] and 'Готово' not in text and [button.text for button in buttons] == ['Сесть за стол', 'Другая компания']
    companies(monkeypatch, account=OTHER, own=(), linked=FAMILY)
    text, (only,) = delo()
    assert only.text == 'Открыть сбор' and f'roomid_{FAMILY.id}' in only.url and 'Сесть за стол' not in text


def test_a_second_group_joins_the_first_one(monkeypatch):
    asked = companies(monkeypatch, own=(replace(FAMILY, chats=(-200,)),))
    text, buttons = delo()
    assert asked == [('link', FAMILY.id, False)] and 'Готово' in text and '/geroi' in text
    assert [button.text for button in buttons] == ['Сесть за стол']
    asked = companies(monkeypatch, own=(replace(FAMILY, chats=(-200,)), OLD))
    assert 'Готово' in picked(FAMILY.id).edit_message_text.await_args.args[0]
    assert asked == [('link', FAMILY.id, False)]


def test_delo_tells_a_newcomer_what_to_do(monkeypatch):
    companies(monkeypatch, account=None)
    text, (app,) = delo()
    assert text == handlers.NO_ACCOUNT and app.url == 'https://t.me/QuizzyBot/play?startapp=home'
    companies(monkeypatch, own=())
    text, (app,) = delo()
    assert text == handlers.NO_COMPANY and app.text == 'Открыть приложение'
    assert delo(chat_type='private') == (handlers.ONLY_GROUP, [])


def test_delo_still_takes_a_code_and_the_stop_word(monkeypatch):
    asked = companies(monkeypatch, linked=FAMILY)
    assert delo('K7Q4-MD2X')[1][0].text == 'Сесть за стол'
    stopped = delo('Стоп')[0]
    assert 'больше не подключена' in stopped and 'Из игры никто не вышел' in stopped
    assert asked == [('code', 'K7Q4-MD2X'), ('stop',)]
    companies(monkeypatch, refusal='Код <не> подходит.')
    assert delo('AAAA-AAAA') == ('Код &lt;не&gt; подходит.', [])


def test_the_company_without_a_case_says_so_and_a_running_one_calls_nobody():
    text, rows = render_company(OLD, username='QuizzyBot')
    assert 'Дела пока нет' in text and rows[0][0].text == 'Открыть компанию'
    text, rows = render_company(Company(OLD.id, 'Стол', OWNER, 'running'), username='QuizzyBot')
    assert 'Дело уже идёт' in text and rows[0][0].text == 'Открыть дело'
    assert 'можно начинать' in render_company(Company(OLD.id, 'Стол', OWNER, 'lobby', 3, 3), username='QuizzyBot')[0]


def picked(key, *, api=None):
    query = SimpleNamespace(data=f'{handlers.COMPANY}:{key}', answer=AsyncMock(), edit_message_text=AsyncMock(),
                            message=SimpleNamespace(chat=SimpleNamespace(id=-100, title='Наши')))
    update = SimpleNamespace(callback_query=query, effective_user=group_message('').effective_user)
    asyncio.run(NightGroupHandlers(Database()).choose_company(update, SimpleNamespace(bot=api or bot())))
    return query


def test_a_pressed_company_is_linked_in_the_same_message(monkeypatch):
    asked = companies(monkeypatch, own=(FAMILY, OLD))
    query = picked(FAMILY.id)
    assert asked == [('link', FAMILY.id, False)] and query.answer.await_args.args == (None,)
    assert query.edit_message_text.await_args.kwargs['reply_markup'].inline_keyboard[0][0].text == 'Сесть за стол'
    assert picked('list').edit_message_text.await_args.args[0] == handlers.WHICH


def test_somebody_elses_press_changes_nothing(monkeypatch):
    for own, refusal in (((), None), ((OLD,), 'Связать группу может только хозяин компании «Стол».')):
        companies(monkeypatch, account=OTHER, own=own, refusal=refusal)
        query = picked(FAMILY.id)
        query.edit_message_text.assert_not_awaited()
        assert query.answer.await_args.kwargs['show_alert'] is True


# --- the case is running already: the way back, the errand in private, one more game -----------------------------------

def test_a_player_of_a_running_case_is_led_back_and_the_errand_goes_to_private(monkeypatch):
    asked, api = companies(monkeypatch, account=OTHER, own=(), linked=PLAYS, parties=(PLAYS,), errand=ERRAND), bot()
    text, buttons = delo(api=api)
    assert asked == [] and 'ты уже в игре: компания «Наша &lt;игра&gt;», вечер 1-го дня' in text and handlers.ERRAND_SENT in text
    assert 'шарф' not in text and 'Сад' not in text, 'an errand is not read out in the group'
    assert [button.text for button in buttons] == ['Вернуться в игру', 'Моё задание', 'Собрать ещё одну']
    assert f'roomid_{PLAYS.id}' in buttons[0].url and buttons[1].url == 'https://t.me/QuizzyBot?start=delo' and buttons[2].callback_data == 'ngd:new'
    sent = api.send_message.await_args
    assert sent.args[0] == 42 and 'Чей &lt;шарф&gt;?' in sent.args[1] and 'Где хозяин?' in sent.args[1]
    # The bot may not write first: the group says where the errand is and what to press.
    api.send_message.side_effect = Forbidden('bot was blocked by the user')
    assert handlers.ERRAND_WAITS in delo(api=api)[0]
    # A window without errands promises none.
    companies(monkeypatch, account=OTHER, own=(), linked=PLAYS, parties=(PLAYS,))
    text, buttons = delo()
    assert 'задание' not in text.lower() and [button.text for button in buttons] == ['Вернуться в игру', 'Собрать ещё одну']


def from_app(room_id=None, *, text=None, status='member'):
    """«Подключить чат» of the app: Telegram says ``/start delo-<room id>`` in the picked group."""
    update, api = group_message(text or f'/start@QuizzyBot delo-{room_id}'), bot()
    update.effective_chat.title = 'Наши'
    api.get_chat_member.return_value = SimpleNamespace(status=status)
    try:
        asyncio.run(NightGroupHandlers(Database()).link_from_app(update, SimpleNamespace(bot=api, args=[])))
    except ApplicationHandlerStop:
        pass
    call = update.effective_message.reply_text.await_args
    markup = call.kwargs.get('reply_markup')
    return call.args[0], [button.text for row in (markup.inline_keyboard if markup else ()) for button in row]


def test_the_button_of_the_app_links_the_very_company_it_was_pressed_in(monkeypatch):
    asked = companies(monkeypatch, own=(FAMILY, OLD, PLAYS))
    text, buttons = from_app(PLAYS.id, status='administrator')
    assert asked == [('link', PLAYS.id, True)] and 'Готово' in text and 'Дело уже идёт: вечер 1-го дня.' in text and buttons == ['Открыть дело']
    asked = companies(monkeypatch, own=(FAMILY, OLD))
    text, buttons = from_app(FAMILY.id)
    assert asked == [('link', FAMILY.id, False)] and buttons == ['Сесть за стол'], 'no question which company: the button named it'
    # A case that is running keeps its group: the people are called to the new table, the summaries stay where they are.
    asked = companies(monkeypatch, own=(FAMILY, PLAYS), linked=PLAYS)
    text, buttons = from_app(FAMILY.id)
    assert asked == [] and 'Собираем ещё одну игру' in text and buttons == ['Сесть за стол']
    # Somebody else's company, a deleted one, a stranger to the bot.
    companies(monkeypatch, account=OTHER, own=(), refusal='Связать группу может только хозяин компании «Стол <1>».')
    assert from_app(FAMILY.id) == ('Связать группу может только хозяин компании «Стол &lt;1&gt;».', [])
    asked = companies(monkeypatch, account=None, own=())
    assert from_app(FAMILY.id) == (handlers.NO_ACCOUNT, ['Открыть приложение']) and asked == []


def test_the_link_of_the_app_is_heard_in_groups_only_and_is_the_one_the_app_gives():
    from modules.mini_app_launch import group_link_url
    link, made = NightGroupHandlers(Database()).get_group_link(), group_link_url('@QuizzyBot', ROOM)
    assert made == f'https://t.me/QuizzyBot?startgroup=delo-{ROOM}' and len(made.partition('startgroup=')[2]) <= 64
    assert group_link_url('', ROOM) is None and group_link_url('QuizzyBot', 'telegram:-100') is None and group_link_url('x', ROOM) is None
    param = made.partition('startgroup=')[2]
    assert start_caught(link, f'/start@QuizzyBot {param}', chat='supergroup') and start_caught(link, f'/start {param}', chat='group')
    assert not start_caught(link, f'/start {param}') and not start_caught(link, '/start delo', chat='group') and not start_caught(link, '/start', chat='group')
    from pathlib import Path
    assert 'night_group.get_group_link(), group=LISTENER_GROUP' in Path('bot.py').read_text(encoding='utf-8')


def test_only_the_owner_brings_a_chat_to_the_running_case(monkeypatch):
    def owner(linked=None, party=PLAYS, **more):
        asked = companies(monkeypatch, own=(party,), linked=linked, parties=(party,), **more)
        text, buttons = delo()
        return asked, text, [button.text for button in buttons]
    link = [('link', PLAYS.id, False)]
    asked, text, buttons = owner()
    assert asked == link and 'Теперь ведущий пишет и сюда' in text and '/geroi' in text
    assert owner(party=replace(PLAYS, chats=(-200,)))[0] == link, 'the chats of one party stand side by side'
    assert owner(replace(OLD, owner_account_id=OTHER))[0] == link, 'an empty table gives way to a running case'
    asked, text, _ = owner(refusal='Нельзя.')
    assert asked == link and 'ты уже в игре' in text and 'Теперь' not in text and 'Нельзя' not in text
    assert owner(replace(FAMILY, owner_account_id=OTHER))[0] == link, 'and so does a table where only the one who gathers it sits'
    # People sit at the other table: only a press moves anything.
    asked, text, buttons = owner(replace(FAMILY, seated=2))
    assert asked == [] and 'Подключить этот чат' in buttons and 'Теперь' not in text
    assert 'Дело уже идёт' in picked(f'move:{PLAYS.id}').edit_message_text.await_args.args[0] and asked == link
    asked, _, buttons = owner(replace(PLAYS, id='0e3b5a52-6a51-4a59-9a39-6c1e0e0e0e04', owner_account_id=OTHER))
    assert asked == [] and 'Подключить этот чат' not in buttons, 'a running case is never pushed out'
    # A player who is not the owner only hears that he is in the game already.
    for linked in (None, OLD, replace(FAMILY, seated=2)):
        asked = companies(monkeypatch, account=OTHER, own=(), linked=linked, parties=(PLAYS,))
        text, buttons = delo()
        assert asked == [] and 'ты уже в игре' in text and 'Теперь' not in text
        assert [button.text for button in buttons] == ['Вернуться в игру', 'Собрать ещё одну']


def test_the_case_of_this_group_comes_first_among_several(monkeypatch):
    second = replace(PLAYS, id=OLD.id, title='Вторая', game_id='g2')
    companies(monkeypatch, account=OTHER, own=(), linked=second, parties=(PLAYS, second))
    text, buttons = delo()
    assert '«Вторая»' in text and [button.text for button in buttons][:2] == ['Вернуться: Вторая', 'Вернуться: Наша <игра>']


def test_whoever_is_not_at_the_table_hears_that_a_case_is_under_way(monkeypatch):
    def outsider(window=2, **more):
        companies(monkeypatch, own=(), linked=replace(PLAYS, window=window), **more)
        text, buttons = delo()
        return text, [button.text for button in buttons]
    text, buttons = outsider(account=None)
    assert 'уже идёт дело' in text and 'попроси приглашение' in text and buttons == ['Собрать ещё одну']
    text, buttons = outsider(account=OTHER, member=True)
    assert 'подключиться' in text and buttons == ['Подключиться', 'Собрать ещё одну']
    text, buttons = outsider(account=OTHER, member=True, window=5)
    assert 'уже нельзя' in text and buttons == ['Собрать ещё одну'], 'the late seat closes with the fourth window'


def test_one_more_game_is_asked_about_in_its_own_message(monkeypatch):
    def more(**setup):
        companies(monkeypatch, linked=PLAYS, **setup)
        api = bot()
        query = picked('new', api=api)
        query.edit_message_text.assert_not_awaited()
        call = api.send_message.await_args
        return call.args[1], [button.text for row in call.kwargs['reply_markup'].inline_keyboard for button in row]
    text, buttons = more(own=(PLAYS, OLD, FAMILY))
    assert 'какую компанию' in text and buttons == ['Старый стол', 'Семейная <компашка> · идёт сбор']
    assert more(own=(PLAYS,))[1] == ['Открыть приложение'] and 'собери компанию' in more(own=(PLAYS,))[0]
    assert more(own=(), account=None)[1] == ['Открыть приложение']


def test_a_second_game_gathers_beside_the_running_one_and_takes_nothing_from_it(monkeypatch):
    asked = companies(monkeypatch, own=(PLAYS, FAMILY), linked=PLAYS)
    shown = picked(FAMILY.id).edit_message_text.await_args
    assert asked == [] and 'ещё одну игру' in shown.args[0] and 'остаются у дела' in shown.args[0]
    assert [button.text for row in shown.kwargs['reply_markup'].inline_keyboard for button in row] == ['Сесть за стол']


def private(monkeypatch, **setup):
    companies(monkeypatch, own=(), **setup)
    update, api = group_message('/start delo', chat_type='private'), bot()
    with pytest.raises(ApplicationHandlerStop):
        asyncio.run(NightGroupHandlers(Database()).errand(update, SimpleNamespace(bot=api)))
    return update.effective_message.reply_text, api.send_message


def test_the_button_of_the_group_opens_the_errand_in_private(monkeypatch):
    replied, sent = private(monkeypatch, parties=(PLAYS,), errand=ERRAND)
    replied.assert_not_awaited()
    assert 'Чей &lt;шарф&gt;?' in sent.await_args.args[1] and '📍 Сад' in sent.await_args.args[1]
    assert private(monkeypatch, parties=(PLAYS,))[0].await_args.args[0] == handlers.NO_ERRAND
    assert private(monkeypatch, account=None)[0].await_args.args[0] == handlers.NOT_PLAYING


def start_caught(handler, text, chat='private'):
    from telegram import Update
    body = {'message_id': 5, 'date': 1766500000, 'chat': {'id': 42, 'type': chat, 'title': 'Наши'}, 'from': {'id': 42, 'is_bot': False, 'first_name': 'И'},
            'text': text, 'entities': [{'type': 'bot_command', 'offset': 0, 'length': len(text.split()[0])}]}
    made = Update.de_json({'update_id': 1, 'message': body}, SimpleNamespace(username='QuizzyBot', defaults=None))
    made.message.set_bot(SimpleNamespace(username='QuizzyBot'))
    return bool(handler.check_update(made))


def test_the_errand_link_is_not_the_ordinary_start():
    link = NightGroupHandlers(Database()).get_errand_link()
    assert start_caught(link, '/start delo')
    assert not start_caught(link, '/start') and not start_caught(link, '/start farm') and not start_caught(link, '/start delo', chat='supergroup')
    assert not start_caught(link, f'/start delo-{ROOM}')
    from pathlib import Path
    assert 'night_group.get_errand_link(), group=LISTENER_GROUP' in Path('bot.py').read_text(encoding='utf-8')


def test_the_words_of_a_group_do_not_reach_the_log():
    """The library writes every update whole on DEBUG, and the sandbox bot runs with LOG_LEVEL=DEBUG."""
    import logging
    import bot as entry
    entry.update_logging_level(SimpleNamespace(log_level_str='DEBUG', debug_mode=False))
    try:
        for name in ('telegram.ext.Application', 'telegram.ext.ConversationHandler', 'telegram.ext.ExtBot', 'telegram.Bot'):
            assert not logging.getLogger(name).isEnabledFor(logging.DEBUG), name
    finally:
        entry.update_logging_level(SimpleNamespace(log_level_str='INFO', debug_mode=False))


# --- «Ночной город» in the menu of the bot ------------------------------------------------------------------------------

def menu(monkeypatch, *, waiting=(), through=None, **setup):
    companies(monkeypatch, own=(), **setup)
    monkeypatch.setattr(room_group, 'gathering_tables', AsyncMock(return_value=list(waiting)))
    api, query = bot(edit_message_text=AsyncMock()), SimpleNamespace(answer=AsyncMock(), data=through or 'night:menu',
                                                                     message=SimpleNamespace(chat=SimpleNamespace(id=42), message_id=9))
    update = SimpleNamespace(callback_query=query, effective_user=group_message('').effective_user, effective_chat=SimpleNamespace(id=42, type='private'))
    from handlers.mafia_handlers import MafiaHandlers
    run = MafiaHandlers(Database()).callback if through else NightGroupHandlers(Database()).menu
    asyncio.run(run(update, SimpleNamespace(bot=api, args=[])))
    assert query.answer.await_args.args == (None,), 'a way in, not a refusal in a window'
    call = api.edit_message_text.await_args.kwargs
    return call['text'], [button for row in call['reply_markup'].inline_keyboard for button in row]


def test_the_menu_lets_a_player_back_into_his_running_case(monkeypatch):
    """2026-12-26: a player of a running party pressed «Ночной город» and was told to add the bot to a group and send /mafia."""
    for through in (None, 'mafia:open'):      # the second is the button of the menus sent before
        text, buttons = menu(monkeypatch, parties=(PLAYS,), errand=ERRAND, through=through)
        assert 'вечер 1-го дня' in text and '/mafia' not in text and 'шарф' not in text
        assert [button.text for button in buttons] == ['Вернуться в игру', 'Моё задание', '‹ Главное меню']
        assert f'roomid_{PLAYS.id}' in buttons[0].url


def test_the_menu_shows_a_gathering_and_tells_the_rest_where_to_begin(monkeypatch):
    text, buttons = menu(monkeypatch, waiting=(FAMILY,))
    assert 'Идёт сбор' in text and 'Семейная &lt;компашка&gt;' in text and f'roomid_{FAMILY.id}' in buttons[0].url
    for account in (None, OTHER):
        text, buttons = menu(monkeypatch, account=account)
        assert text == handlers.MENU_EMPTY and [button.text for button in buttons] == ['Открыть приложение', '‹ Главное меню']


def test_the_menu_of_the_bot_leads_to_the_answer():
    from modules.telegram_menu import NIGHT_MENU
    patterns = [handler.pattern for handler in NightGroupHandlers(Database()).get_handlers() if hasattr(handler, 'pattern')]
    assert any(pattern.match(NIGHT_MENU) for pattern in patterns)


def started(monkeypatch, *, chat_type='private', **setup):
    """The first screen of the bot after /start."""
    import modules.telegram_menu as menu_module
    import storage.repositories as repositories
    import utils
    companies(monkeypatch, own=(), **setup)
    monkeypatch.setattr(room_group, 'gathering_tables', AsyncMock(return_value=[]))
    monkeypatch.setattr(repositories, 'OperationalRepository', lambda session: AsyncMock())
    monkeypatch.setattr(utils, 'is_user_admin_in_update', AsyncMock(return_value=False))
    monkeypatch.delenv('MINI_APP_URL', raising=False)
    api = bot()
    data = SimpleNamespace(postgres_storage=SimpleNamespace(database=Database()))
    user = SimpleNamespace(id=42, first_name='Игрок', full_name='Игрок')
    update = SimpleNamespace(callback_query=None, effective_user=user, effective_chat=SimpleNamespace(id=42, type=chat_type, title=None))
    asyncio.run(menu_module.home(update, SimpleNamespace(bot=api, bot_data={'app_config': None, 'data_manager': data})))
    call = api.send_message.await_args
    return call.args[1], [button.text for row in call.kwargs['reply_markup'].inline_keyboard for button in row]


def test_start_belongs_to_all_the_games_and_the_button_tells_of_the_case(monkeypatch):
    usual, buttons = started(monkeypatch, account=OTHER)
    assert 'Выбери игру' in usual and '🌒 Ночной город' in buttons
    text, busy = started(monkeypatch, account=OTHER, parties=(PLAYS,), errand=ERRAND)
    assert text == usual and busy == [name + ' · ты в игре' if name == '🌒 Ночной город' else name for name in buttons]
    assert started(monkeypatch, account=OTHER, parties=(PLAYS,), chat_type='supergroup')[1] == buttons, 'the case of one person is not told to a group'
    monkeypatch.setattr(NightGroupHandlers, 'plays', AsyncMock(side_effect=RuntimeError('synthetic')))
    assert started(monkeypatch, account=OTHER, parties=(PLAYS,))[1] == buttons, 'the menu opens even when the cases cannot be read'
