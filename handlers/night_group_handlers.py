"""«Ночной город» in the company's group: ``/delo`` links the group and calls people to the table, then they talk to the
host and the heroes there. The button «Подключить чат» of the app does the same for one company (``?startgroup=delo-<room id>``).
Whoever writes ``/delo`` while they are in a running case is shown the way back to it and gets their
errand of the window in private messages (``?start=delo`` asks for it from there): in the group only its open question is told.

A Telegram adapter only: whose company it is decides ``application/room_group.py``, what is for the game and who may speak —
``application/night_group_talk.py``. The answers come through the notification outbox (``MafiaHandlers._deliver_night_group``).

Without admin rights a bot sees in a group only commands and answers to its own messages, so there the talk goes by answers
and by the buttons of ``/geroi``; a bot that is an admin of the group also hears «Доктор, …».
"""
from datetime import datetime, timezone
import hashlib
from html import escape
import logging
import os
import time

from telegram import ForceReply, InlineKeyboardButton as Button, InlineKeyboardMarkup, MessageEntity, Update
from telegram.constants import ChatAction, ChatType
from telegram.error import TelegramError
from telegram.ext import ApplicationHandlerStop, CallbackQueryHandler, CommandHandler, MessageHandler, filters

from modules.mini_app_launch import GROUP_LINK_PARAM, room_invite_param, room_url, short_name_from_env, startapp_url
from modules.telegram_menu import NIGHT_MENU, acknowledge, card

logger = logging.getLogger(__name__)

LISTENER_GROUP = -50        # before every other handler of text: a word to the game is nobody else's
CALLBACK = 'ngt'
COMPANY = 'ngd'             # the buttons of /delo
STOP_WORDS = {'стоп', 'stop', 'off', 'выкл'}
HINT_EVERY = 600.0          # seconds between two «ты не игрок» in one group
STRANGER = 'С ведущим и героями говорят игроки дела. Собрать следующую партию можно в приложении.'
OVER = 'Это дело уже закрыто, в доме никого нет. Новое можно начать в приложении.'
GONE = 'За столом этого героя сейчас нет. С кем поговорить — /geroi.'
UNFIT = 'Так много в доме за раз не выслушают: до 500 знаков. Скажи короче.'
NOT_LINKED = 'Эта группа ещё не играет. Кто собрал компанию в приложении, пишет здесь /delo — и я позову всех за стол.'
ONLY_GROUP = 'Команду /delo пишут в группе, куда добавлен бот: я подключу её к твоей компании и позову всех за стол.'
NO_ACCOUNT = 'Мы ещё не знакомы: открой приложение кнопкой ниже и собери компанию в «Ночном городе». Потом повтори /delo здесь.'
NO_COMPANY = ('У тебя пока нет своей компании. Собери её в «Ночном городе» и повтори /delo здесь. '
              'Если компанию собрал кто-то другой, /delo пишет он.')
WHICH = 'С какой компанией играет эта группа?'
WHICH_NEW = 'Какую компанию зовём за стол?'
ABOUT = ('Сюда придут новые окна, слушания и итог дела. В партии с ИИ-ведущим здесь же говорят с ведущим и героями: /geroi. '
         'Роли, тайны и письма сюда не попадают. Отключить: <code>/delo стоп</code>.')
CASE_NOTES = {'lobby': ' · идёт сбор', 'running': ' · дело идёт'}
NO_PARTY = 'Сейчас дело не идёт. Когда партия начнётся, здесь можно будет говорить с ведущим и героями.'
NO_HOST = 'Эта партия идёт без ИИ-ведущего: герои в ней не отвечают.'
NEW_ELSEWHERE = 'Новую игру собирают в приложении: открой «Ночной город» и собери компанию. Потом повтори /delo здесь, и я позову всех за стол.'
ERRAND_SENT = 'Твоё задание отправил тебе в личные сообщения.'
ERRAND_WAITS = 'Твоё задание у меня в личных сообщениях. Нажми «Моё задание», а там «Старт»: первым я написать не могу.'
NO_ERRAND = 'Твоего задания у меня сейчас нет. Загляни в дело: оно там, над полем для слов.'
NOT_PLAYING = 'Сейчас ты ни в одном деле не участвуешь. Напиши /delo в группе или открой «Ночной город» в приложении.'
ERRAND_LINK = 'delo'         # t.me/<bot>?start=delo: the private chat shows the errand
MENU_EMPTY = ('🌒 <b>Ночной город</b>\n\nСейчас ты ни в одном деле не участвуешь. Открой приложение: там собирают компанию, '
              'садятся за стол и играют. Если тебя позвали, открой приглашение.')


def voice_key(voice: str) -> str:
    """A voice inside callback data: ids are longer than the 64 bytes Telegram gives."""
    return hashlib.sha256(voice.encode()).hexdigest()[:12]


def render_talk(payload: dict, *, url: str | None = None):
    """One word of the talk for the group: the speaker, the words, and what may be done next."""
    text = escape(str(payload.get('text') or ''))
    if payload.get('event') == 'notice':
        return f'<i>{text}</i>', []
    speaker = ('🌒 ' if payload.get('voice') == 'host' else '🗣 ') + f'<b>{escape(str(payload.get("title") or ""))}</b>'
    rows = []
    if payload.get('opens'):
        rows.append([Button('Поговорить с героем', callback_data=f'{CALLBACK}:list')])
    if url and (payload.get('act') or payload.get('opens')):
        rows.append([Button('Сделать это в деле' if payload.get('act') else 'Открыть дело', url=url)])
    note = f'\n\n<blockquote>{escape(str(payload["note"]))}</blockquote>' if payload.get('note') else ''   # the game's own remark
    return f'{speaker}\n' + (f'<i>{text}</i>' if payload.get('silent') else text) + note, rows


def errand_lines(task: dict) -> list[str]:
    """The errand of the window, for the private chat of the one it was given to."""
    return ['<b>Твоё задание</b>', escape(str(task.get('text') or '')), f'📍 {escape(str(task.get("place") or ""))}', '',
            f'Весь стол сейчас выясняет: <b>{escape(str(task.get("question") or ""))}</b>',
            'Что найдёшь, увидишь только ты. Рассказать столу или промолчать, решать тебе.']


def render_errand(payload: dict, *, url: str | None = None):
    """The errand on its own, when the player asked for it."""
    head = f'🌒 <b>{escape(str(payload.get("case_title") or "Ночной город"))}</b>'
    if payload.get('room_title'):
        head += ' · ' + escape(str(payload['room_title']))
    return '\n'.join([head, '', *errand_lines(payload['task'])]), [[Button('Открыть дело', url=url)]] if url else []


def errand_url(username: str | None) -> str | None:
    """Opens the private chat with the bot; «Старт» there asks for the errand."""
    return f'https://t.me/{username}?start={ERRAND_LINK}' if username else None


def under_way(company) -> str:
    """«компания «Наши», окно 2 из 14»."""
    return f'компания «{escape(company.title)}»' + (f', окно {company.window} из {company.windows}' if company.window and company.windows else '')


def render_company(company, *, username, invite: str | None = None, linked: bool = False, switch: bool = False, beside: bool = False):
    """The company and what goes on there, with the button that leads to it. ``beside``: this group follows another case that
    is running, and stays with it."""
    title = escape(company.title)
    lines = [f'🌒 Собираем ещё одну игру: компания «{title}». Сводки в этой группе остаются у дела, которое уже идёт.' if beside else
             f'🌒 Эта группа играет с компанией «{title}».' if linked else f'🌒 Готово: эта группа играет с компанией «{title}».']
    url, label = room_url(username, company.id), 'Открыть компанию'
    if company.case == 'lobby':
        enough = company.seated >= company.needs_from
        lines.append(f'Идёт сбор на дело. За столом: {company.seated}, ' + ('можно начинать.' if enough else f'нужно от {company.needs_from}.'))
        label = 'Открыть сбор'
        if invite:
            lines[-1] += ' Жми «Сесть за стол» и выбирай героя.'
            url, label = startapp_url(username, room_invite_param(invite), short_name_from_env()), 'Сесть за стол'
    elif company.case == 'running':
        lines.append('Дело уже идёт' + (f': окно {company.window} из {company.windows}.' if company.window and company.windows else '.'))
        label = 'Открыть дело'
    else:
        lines.append('Дела пока нет: его собирают в приложении. Соберёшь — напиши /delo ещё раз, и я позову всех за стол.')
    rows = [[Button(label, url=url)]] if url else []
    if beside:
        return '\n\n'.join(lines), rows
    if switch:
        rows.append([Button('Другая компания', callback_data=f'{COMPANY}:list')])
    return '\n\n'.join([*lines, ABOUT]), rows


class NightGroupHandlers:
    def __init__(self, database, *, clock=time.monotonic):
        self.database, self.clock = database, clock
        self._hinted = {}

    # --- the words of the players --------------------------------------------

    async def listen(self, update: Update, context):
        """Every text of a group passes here; what is not for the game goes on untouched and is not kept."""
        from application.night_group_talk import hear
        message, user, chat = update.effective_message, update.effective_user, update.effective_chat
        if not message or not message.text or not user or user.is_bot or os.getenv('MQB_NIGHT_CASE_DELIVERY_ENABLED', '1') == '0':
            return
        text, mentioned = self._without_mention(message, context)
        try:
            async with self.database.transaction() as session:
                heard = await hear(session, chat_id=chat.id, message_id=message.message_id, user_id=user.id, text=text, mentioned=mentioned,
                                   reply_to=message.reply_to_message.message_id if message.reply_to_message else None, now=datetime.now(timezone.utc))
        except Exception:
            logger.exception('Night group message %s not read', message.message_id)
            return
        if heard is None:
            return
        if heard.status == 'heard':
            try:
                await context.bot.send_chat_action(chat.id, ChatAction.TYPING)
            except TelegramError:
                logger.info('Typing sign unavailable')
        elif heard.status in {'gone', 'unfit'}:
            await message.reply_text({'gone': GONE, 'unfit': UNFIT}[heard.status])
        elif self._may_hint(chat.id):
            await message.reply_text({'over': OVER, 'stranger': STRANGER}[heard.status], reply_markup=self._open(context, heard.room_id))
        raise ApplicationHandlerStop

    @staticmethod
    def _without_mention(message, context):
        """«@бот, кто там?» → «кто там?»: the mention calls the game, it is not a part of the question."""
        name, text = '@' + str(getattr(context.bot, 'username', None) or ''), message.text
        found = [part for part in message.parse_entities([MessageEntity.MENTION]).values() if part.lower() == name.lower()]
        for part in found:
            text = text.replace(part, ' ')
        return (text.strip(' ,:—-\n') or message.text, True) if found else (text, False)

    def _may_hint(self, chat_id) -> bool:
        now = self.clock()
        if now - self._hinted.get(chat_id, -HINT_EVERY) < HINT_EVERY:
            return False
        self._hinted[chat_id] = now
        return True

    @staticmethod
    def _open(context, room_id):
        url = room_url(getattr(context.bot, 'username', None), room_id) if room_id else None
        return InlineKeyboardMarkup([[Button('Открыть дело', url=url)]]) if url else None

    # --- the company of the group --------------------------------------------

    async def delo(self, update: Update, context):
        """``/delo`` in a group: its owner links the company (В11) and calls the people of the group to the table."""
        from application.room_group import GroupLinkRefused, link_group, unlink_group
        message, user, chat = update.effective_message, update.effective_user, update.effective_chat
        if not message or not user or not chat:
            return
        if chat.type not in {ChatType.GROUP, ChatType.SUPERGROUP}:
            await message.reply_text(ONLY_GROUP)
            return
        word = ' '.join(getattr(context, 'args', None) or [])
        admin, rows, errands = await self._is_admin(context, chat.id, user.id), [], None
        async with self.database.transaction() as session:
            account = await self._account(session, user.id)
            table = None if word else await self._table(session, context, user, account, chat, admin)
            if table is not None:
                text, rows, errands = table
            elif account is None:
                text, rows = NO_ACCOUNT, self._app(context)
            else:
                # A refusal is answered from inside the transaction: a wrong code is counted (room_limits).
                try:
                    if word.lower() in STOP_WORDS:
                        room = await unlink_group(session, account_id=account, chat_id=chat.id, sender_is_admin=admin)
                        text = ('Эта группа и так не подключена к делу.' if room is None else
                                f'Группа больше не подключена к компании «{escape(room.title)}». Из игры никто не вышел: '
                                'места, роли и ходы остались, играть можно в приложении.')
                    elif word:
                        room = await link_group(session, account_id=account, chat_id=chat.id, chat_title=chat.title or '', code=word,
                                                now=datetime.now(timezone.utc), sender_is_admin=admin)
                        text, rows = await self._linked(session, context, account, room.id)
                    else:
                        text, rows = await self._find_company(session, context, account, chat, admin)
                except GroupLinkRefused as refused:
                    text = escape(refused.message)
        if errands:
            text += '\n\n' + (ERRAND_SENT if await self._send_errands(context, user.id, errands) else ERRAND_WAITS)
        await message.reply_text(text, parse_mode='HTML', reply_markup=InlineKeyboardMarkup(rows) if rows else None)

    async def _table(self, session, context, user, account, chat, admin):
        """The case that is running already: for one of its players the way back, for the rest of its group what goes on here.

        None: there is none, ``/delo`` gathers a new one. Otherwise the text, the buttons and the errands to send in private."""
        from application.night_case_nudges import current_errand
        from application.room_group import GroupLinkRefused, belongs, company_of, group_room, link_company, running_parties
        username, room = getattr(context.bot, 'username', None), await group_room(session, chat.id)
        here = await company_of(session, room.id) if room is not None else None
        mine = await running_parties(session, account) if account is not None else []
        mine.sort(key=lambda company: here is None or company.id != here.id)      # the case of this very group comes first
        if not mine:
            if here is None or here.case != 'running':
                return None
            return self._stranger(username, here, member=account is not None and await belongs(session, account, here.id))
        lines, rows, party = [f'{user.mention_html()}, ты уже в игре: {under_way(mine[0])}.'], [], mine[0]
        for company in mine:
            url = room_url(username, company.id)
            rows += [[Button('Вернуться в игру' if len(mine) == 1 else f'Вернуться: {company.title}'[:60], url=url)]] if url else []
        if party.owner_account_id == account and (here is None or here.id != party.id):      # one more chat of the party
            if here is None or here.waits:
                try:
                    await link_company(session, account_id=account, chat_id=chat.id, chat_title=chat.title or '', room_id=party.id, sender_is_admin=admin)
                    lines.append('Теперь ведущий пишет и сюда. Другие чаты этой партии остаются на связи. ' + ABOUT)
                except GroupLinkRefused:
                    logger.info('The group stays with its company')
            elif here.case != 'running':
                rows.append([Button('Подключить этот чат', callback_data=f'{COMPANY}:move:{party.id}')])
        errands = [payload for company in mine if (payload := await current_errand(session, game_id=company.game_id, user_id=user.id))]
        if errands and username:
            rows.append([Button('Моё задание', url=errand_url(username))])
        rows.append([Button('Собрать ещё одну', callback_data=f'{COMPANY}:new')])
        return '\n\n'.join(lines), rows, errands

    @staticmethod
    def _stranger(username, company, *, member: bool):
        """For whoever is not at the table of the case this group plays."""
        from domain.night_case_engine import LATE_LAST_WINDOW
        lines, rows, url = [f'🌒 Здесь уже идёт дело: {under_way(company)}. Тебя за столом нет.'], [], room_url(username, company.id)
        if company.window > LATE_LAST_WINDOW:
            lines.append('Подсесть уже нельзя: дело зашло далеко. Можно собрать ещё одну игру.')
        elif member:
            lines.append('Ещё можно подключиться и взять свободного героя. Или собрать ещё одну игру.')
            rows += [[Button('Подключиться', url=url)]] if url else []
        else:
            lines.append('Чтобы подключиться, попроси приглашение у того, кто собрал компанию. Или собери ещё одну игру.')
        return '\n\n'.join(lines), [*rows, [Button('Собрать ещё одну', callback_data=f'{COMPANY}:new')]], None

    @staticmethod
    async def _send_errands(context, user_id, errands) -> bool:
        """An errand is the player's own: only the private chat. False when the bot may not write there first."""
        for payload in errands:
            text, rows = render_errand(payload, url=room_url(getattr(context.bot, 'username', None), payload.get('room_id', '')))
            try:
                await context.bot.send_message(user_id, text, parse_mode='HTML', reply_markup=InlineKeyboardMarkup(rows) if rows else None)
            except TelegramError as error:
                logger.info('An errand was not taken in private: %s', type(error).__name__)
                return False
        return True

    async def errand(self, update: Update, context):
        """``/start delo`` in the private chat, from the button «Моё задание» of the group."""
        from application.night_case_nudges import current_errand
        from application.room_group import running_parties
        message, user = update.effective_message, update.effective_user
        if not message or not user:
            return
        username = getattr(context.bot, 'username', None)
        async with self.database.transaction() as session:
            account = await self._account(session, user.id)
            mine = await running_parties(session, account) if account is not None else []
            errands = [payload for company in mine if (payload := await current_errand(session, game_id=company.game_id, user_id=user.id))]
        if errands:
            await self._send_errands(context, user.id, errands)
        else:
            url = room_url(username, mine[0].id) if mine else None
            rows = [[Button('Открыть дело', url=url)]] if url else self._app(context)
            await message.reply_text(NO_ERRAND if mine else NOT_PLAYING, reply_markup=InlineKeyboardMarkup(rows) if rows else None)
        raise ApplicationHandlerStop

    async def _find_company(self, session, context, account, chat, admin):
        """No code: the group's own company, the only one of the caller, or a choice of theirs."""
        from application.room_group import group_room, link_company, own_companies
        room, own = await group_room(session, chat.id), await own_companies(session, account)
        if room is not None:
            others = any(company.id != room.id for company in own)
            return await self._linked(session, context, account, room.id, linked=True,
                                      switch=others and (admin or room.owner_account_id == account))
        if not own:
            return NO_COMPANY, self._app(context)
        if len(own) > 1:
            return WHICH, self._choice(own)
        await link_company(session, account_id=account, chat_id=chat.id, chat_title=chat.title or '', room_id=own[0].id, sender_is_admin=admin)
        return await self._linked(session, context, account, own[0].id)

    async def link_from_app(self, update: Update, context):
        """«Подключить чат» of the app: Telegram has brought the bot to the picked group and says ``/start delo-<room id>`` in it."""
        from application.room_group import GroupLinkRefused, company_of, group_room, link_company
        message, user, chat = update.effective_message, update.effective_user, update.effective_chat
        named = GROUP_LINK_PARAM.search(message.text or '') if message else None
        if named is None or not user or not chat:
            return
        admin, rows = await self._is_admin(context, chat.id, user.id), []
        async with self.database.transaction() as session:
            account = await self._account(session, user.id)
            company, room = await company_of(session, named[1]), await group_room(session, chat.id)
            here = await company_of(session, room.id) if room is not None else None
            if account is None:
                text, rows = NO_ACCOUNT, self._app(context)
            elif self._keeps(here, company) and company.case != 'running' and company.owner_account_id == account:
                text, rows = await self._linked(session, context, account, company.id, beside=True)
            else:
                try:
                    await link_company(session, account_id=account, chat_id=chat.id, chat_title=chat.title or '', room_id=named[1], sender_is_admin=admin)
                    text, rows = await self._linked(session, context, account, named[1])
                except GroupLinkRefused as refused:
                    text = escape(refused.message)
        await message.reply_text(text, parse_mode='HTML', reply_markup=InlineKeyboardMarkup(rows) if rows else None)
        raise ApplicationHandlerStop

    @staticmethod
    def _keeps(here, company) -> bool:
        """The group follows another case that is running: a table that only gathers does not take it."""
        return here is not None and company is not None and here.case == 'running' and here.id != company.id

    async def _linked(self, session, context, account, room_id, **more):
        from application.room_group import call_to_table, company_of
        company = await company_of(session, room_id)
        try:
            invite = await call_to_table(session, account_id=account, company=company, now=datetime.now(timezone.utc))
        except LookupError:      # the owner has left the company: it still plays, nobody new is called
            invite = None
        return render_company(company, username=getattr(context.bot, 'username', None), invite=invite, **more)

    async def choose_company(self, update: Update, context):
        """A pressed company. Anybody may press; only its owner links it."""
        from application.room_group import GroupLinkRefused, company_of, group_room, link_company, own_companies
        query, user = update.callback_query, update.effective_user
        chat = query.message.chat if query and query.message else None
        if not query or not user or chat is None:
            return
        key, refusal, text, rows = str(query.data).partition(':')[2], None, None, []
        said, move, key = None, key.startswith('move:'), key.removeprefix('move:')
        admin = await self._is_admin(context, chat.id, user.id)
        async with self.database.transaction() as session:
            account = await self._account(session, user.id)
            own = await own_companies(session, account) if account is not None else []
            room = await group_room(session, chat.id)
            here = await company_of(session, room.id) if room is not None else None
            if key == 'new':
                # Its own message: the one with the button is about the case under way and stays.
                free = [company for company in own if company.case != 'running']
                said = (NO_ACCOUNT, self._app(context)) if account is None else (WHICH_NEW, self._choice(free)) if free else (NEW_ELSEWHERE, self._app(context))
            elif not own:
                refusal = 'Компанию подключает тот, кто её собрал.'
            elif key == 'list':
                text, rows = WHICH, self._choice(own)
            elif not move and self._keeps(here, next((company for company in own if company.id == key), None)):
                text, rows = await self._linked(session, context, account, key, beside=True)     # a running case keeps its group
            else:
                try:
                    await link_company(session, account_id=account, chat_id=chat.id, chat_title=chat.title or '', room_id=key, sender_is_admin=admin)
                    text, rows = await self._linked(session, context, account, key)
                except GroupLinkRefused as refused:
                    refusal = refused.message
        await acknowledge(query, refusal, alert=refusal is not None)
        if said is not None:
            await context.bot.send_message(chat.id, f'{user.mention_html()}, {said[0][0].lower()}{said[0][1:]}', parse_mode='HTML',
                                           reply_markup=InlineKeyboardMarkup(said[1]) if said[1] else None)
        if text is not None:
            await query.edit_message_text(text, parse_mode='HTML', reply_markup=InlineKeyboardMarkup(rows) if rows else None)

    @staticmethod
    def _choice(companies):
        return [[Button(company.title[:40] + CASE_NOTES.get(company.case, ''), callback_data=f'{COMPANY}:{company.id}')] for company in companies]

    @staticmethod
    def _app(context):
        url = startapp_url(getattr(context.bot, 'username', None), 'home', short_name_from_env())
        return [[Button('Открыть приложение', url=url)]] if url else []

    @staticmethod
    async def _account(session, user_id):
        from storage.games import GameRepository
        return await GameRepository(session).existing_account_for_telegram_user(user_id)

    @staticmethod
    async def _is_admin(context, chat_id, user_id) -> bool:
        try:
            return (await context.bot.get_chat_member(chat_id, user_id)).status in {'creator', 'administrator'}
        except TelegramError:
            return False

    # --- whom to speak to ----------------------------------------------------

    async def heroes(self, update: Update, context):
        """``/geroi``: who answers in this party, as buttons."""
        message, chat = update.effective_message, update.effective_chat
        if not message or not chat:
            return
        if chat.type not in {ChatType.GROUP, ChatType.SUPERGROUP}:
            await message.reply_text('Команду /geroi пишут в группе компании. В приложении с героями говорят в «Гостиной» дела.')
            return
        text, rows = await self._list(chat.id, context)
        await message.reply_text(text, parse_mode='HTML', reply_markup=InlineKeyboardMarkup(rows) if rows else None)

    async def _list(self, chat_id, context):
        from application.night_group_talk import table_of
        from application.room_group import group_room
        async with self.database.transaction() as session:
            table = await table_of(session, chat_id)
            if table is None:
                return (NOT_LINKED if await group_room(session, chat_id) is None else NO_PARTY), []
        if not table.voices:
            return NO_HOST, []
        buttons = [Button(voice['title'], callback_data=f'{CALLBACK}:{voice_key(voice["id"])}') for voice in table.voices]
        lines = ['<b>С кем поговорить?</b>', 'Нажми на героя и напиши ему. Ответить можно и на любое его сообщение здесь.']
        if await self._hears_all(chat_id, context):
            lines.append('Или просто обратись: «Ведущий, что было ночью?»')
        return '\n'.join(lines), [buttons[i:i + 2] for i in range(0, len(buttons), 2)]

    @staticmethod
    async def _hears_all(chat_id, context) -> bool:
        if getattr(context.bot, 'can_read_all_group_messages', False) is True:
            return True
        try:
            return (await context.bot.get_chat_member(chat_id, context.bot.id)).status == 'administrator'
        except TelegramError:
            return False

    async def choose(self, update: Update, context):
        """A pressed hero: the next message of this player, written as an answer, is for them."""
        from application.night_group_talk import plays, sent, table_of
        query, user = update.callback_query, update.effective_user
        chat = query.message.chat if query and query.message else None
        if not query or not user or chat is None:
            return
        key = str(query.data).partition(':')[2]
        async with self.database.transaction() as session:
            table = await table_of(session, chat.id)
            player = table is not None and await plays(session, table.game_id, user.id)
        if table is None or not table.voices:
            await acknowledge(query, NO_PARTY if table is None else NO_HOST, alert=True)
            return
        if not player:
            await acknowledge(query, STRANGER, alert=True)
            return
        if key == 'list':
            await acknowledge(query)
            text, rows = await self._list(chat.id, context)
            await context.bot.send_message(chat.id, text, parse_mode='HTML', reply_markup=InlineKeyboardMarkup(rows) if rows else None)
            return
        voice = next((row for row in table.voices if voice_key(row['id']) == key), None)
        if voice is None:
            await acknowledge(query, 'За столом этого героя сейчас нет.', alert=True)
            return
        await acknowledge(query)
        # Selective: the reply field opens only for the player named in the text.
        asked = await context.bot.send_message(chat.id, f'{user.mention_html()}, {escape(voice["title"])} слушает. Напиши ответом на это сообщение.',
            parse_mode='HTML', reply_markup=ForceReply(selective=True, input_field_placeholder=f'{voice["title"]}: что скажешь?'[:64]))
        async with self.database.transaction() as session:
            await sent(session, chat_id=chat.id, message_id=asked.message_id, game_id=table.game_id, voice=voice['id'], now=datetime.now(timezone.utc))

    def get_errand_link(self):
        """Stands before the ordinary /start (``LISTENER_GROUP``)."""
        return CommandHandler('start', self.errand, filters=filters.ChatType.PRIVATE & filters.Regex(rf'^/start(?:@\w+)?\s+{ERRAND_LINK}$'))

    def get_group_link(self):
        """Stands there too: only the link of the app, never the ordinary /start of a group."""
        return CommandHandler('start', self.link_from_app, filters=filters.ChatType.GROUPS & filters.Regex(rf'^/start(?:@\w+)?\s+{GROUP_LINK_PARAM.pattern}$'))

    async def menu(self, update: Update, context):
        """«Ночной город» in the menu of the bot: whoever plays goes straight to the table, whoever does not is told where to begin.

        In a group it is ``/delo``."""
        user, chat = update.effective_user, update.effective_chat
        if not user or not chat:
            return
        await acknowledge(update.callback_query)
        if chat.type != ChatType.PRIVATE:
            context.args = []
            return await self.delo(update, context)
        back = [Button('‹ Главное меню', callback_data='nav:home')]
        lines, rows = await self.where(user.id, getattr(context.bot, 'username', None))
        if not lines:
            return await card(update, context, MENU_EMPTY, [*self._app(context), back])
        await card(update, context, '\n\n'.join(['🌒 <b>Ночной город</b>', *lines]), [*rows, back])

    async def where(self, user_id, username):
        """What goes on with this player: a line and the buttons for every case he plays or waits for. Both empty: nothing does."""
        from application.night_case_nudges import current_errand
        from application.room_group import gathering_tables, running_parties
        async with self.database.transaction() as session:
            account = await self._account(session, user_id)
            playing = await running_parties(session, account) if account is not None else []
            waiting = await gathering_tables(session, account) if account is not None else []
            busy = [company for company in playing if await current_errand(session, game_id=company.game_id, user_id=user_id)]
        lines, rows = [], []
        for company in playing:
            lines.append(f'Ты в игре: {under_way(company)}.')
            rows.append([Button('Вернуться в игру' if len(playing) == 1 else f'Вернуться: {company.title}'[:60], url=room_url(username, company.id))])
        if busy and username:
            rows.append([Button('Моё задание', url=errand_url(username))])
        for company in waiting:
            lines.append(f'Идёт сбор: компания «{escape(company.title)}», за столом {company.seated}.')
            rows.append([Button(f'Открыть сбор: {company.title}'[:60], url=room_url(username, company.id))])
        return lines, [row for row in rows if row[0].url]

    def get_listener(self):
        return MessageHandler(filters.ChatType.GROUPS & filters.UpdateType.MESSAGE & filters.TEXT & ~filters.COMMAND, self.listen)

    async def plays(self, user_id) -> bool:
        """Is this person at the table of a running case?"""
        from application.room_group import running_parties
        async with self.database.transaction() as session:
            account = await self._account(session, user_id)
            return account is not None and bool(await running_parties(session, account))

    def get_handlers(self):
        return [CommandHandler('geroi', self.heroes), CallbackQueryHandler(self.choose, pattern=rf'^{CALLBACK}:'),
                CommandHandler('delo', self.delo), CallbackQueryHandler(self.choose_company, pattern=rf'^{COMPANY}:'),
                CallbackQueryHandler(self.menu, pattern=rf'^{NIGHT_MENU}$')]
