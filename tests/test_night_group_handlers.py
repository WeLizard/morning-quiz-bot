"""The Telegram side of the talk in a group: what the bot answers itself, the buttons, the look of an answer."""
import asyncio
from contextlib import asynccontextmanager
from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from telegram.ext import ApplicationHandlerStop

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


def test_the_answer_goes_under_the_question_and_is_remembered(monkeypatch):
    import application.night_case_nudges as nudges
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
OLD = Company('0e3b5a52-6a51-4a59-9a39-6c1e0e0e0e02', 'Старый стол', OWNER)
TOKEN = 'T' * 43


def companies(monkeypatch, *, account=OWNER, own=(FAMILY,), linked=None, refusal=None):
    """The service of the group's company, faked: what the handler asks of it is returned as a list."""
    asked, rooms = [], {company.id: company for company in (*own, *([linked] if linked else ()), OLD, FAMILY)}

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
                       'own_companies': AsyncMock(return_value=list(own)), 'group_room': AsyncMock(return_value=linked),
                       'company_of': AsyncMock(side_effect=lambda session, room_id: rooms[room_id])}.items():
        monkeypatch.setattr(room_group, name, fake)
    monkeypatch.setattr(NightGroupHandlers, '_account', AsyncMock(return_value=account))
    return asked


def delo(*words, chat_type='supergroup', status='member'):
    update, api = group_message('/delo', chat_type=chat_type), bot()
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


def test_a_second_group_is_called_to_the_table_and_the_first_one_keeps_the_game(monkeypatch):
    asked = companies(monkeypatch, own=(replace(FAMILY, chat_id=-200),))
    text, buttons = delo()
    assert asked == [], 'nothing moves without a word of the owner'
    assert 'играет с другой группой' in text and 'За столом: 1' in text and '/geroi' not in text
    assert [button.text for button in buttons] == ['Сесть за стол', 'Перенести игру сюда']
    assert buttons[1].callback_data == f'{handlers.COMPANY}:move:{FAMILY.id}'
    # The same when the company was picked from several; only «Перенести» moves the game.
    asked = companies(monkeypatch, own=(replace(FAMILY, chat_id=-200), OLD))
    shown = picked(FAMILY.id).edit_message_text.await_args
    assert asked == [] and 'играет с другой группой' in shown.args[0]
    assert 'Готово' in picked(f'move:{FAMILY.id}').edit_message_text.await_args.args[0]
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
    assert 'больше не подключена' in delo('Стоп')[0]
    assert asked == [('code', 'K7Q4-MD2X'), ('stop',)]
    companies(monkeypatch, refusal='Код <не> подходит.')
    assert delo('AAAA-AAAA') == ('Код &lt;не&gt; подходит.', [])


def test_the_company_without_a_case_says_so_and_a_running_one_calls_nobody():
    text, rows = render_company(OLD, username='QuizzyBot')
    assert 'Дела пока нет' in text and rows[0][0].text == 'Открыть компанию'
    text, rows = render_company(Company(OLD.id, 'Стол', OWNER, 'running'), username='QuizzyBot')
    assert 'Дело уже идёт' in text and rows[0][0].text == 'Открыть дело'
    assert 'можно начинать' in render_company(Company(OLD.id, 'Стол', OWNER, 'lobby', 3, 3), username='QuizzyBot')[0]


def picked(key):
    query = SimpleNamespace(data=f'{handlers.COMPANY}:{key}', answer=AsyncMock(), edit_message_text=AsyncMock(),
                            message=SimpleNamespace(chat=SimpleNamespace(id=-100, title='Наши')))
    update = SimpleNamespace(callback_query=query, effective_user=group_message('').effective_user)
    asyncio.run(NightGroupHandlers(Database()).choose_company(update, SimpleNamespace(bot=bot())))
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
