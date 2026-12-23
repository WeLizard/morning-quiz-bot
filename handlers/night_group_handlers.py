"""«Ночной город» in the company's group: words to the host and the heroes, and their answers.

A Telegram adapter only: what is for the game and who may speak decides ``application/night_group_talk.py``. The answers come
through the notification outbox (``MafiaHandlers._deliver_night_group``).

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

from modules.mini_app_launch import room_url
from modules.telegram_menu import acknowledge

logger = logging.getLogger(__name__)

LISTENER_GROUP = -50        # before every other handler of text: a word to the game is nobody else's
CALLBACK = 'ngt'
HINT_EVERY = 600.0          # seconds between two «ты не игрок» in one group
STRANGER = 'С ведущим и героями говорят игроки дела. Собрать следующую партию можно в приложении.'
OVER = 'Это дело уже закрыто, в доме никого нет. Новое можно начать в приложении.'
GONE = 'За столом этого героя сейчас нет. С кем поговорить — /geroi.'
UNFIT = 'Так много в доме за раз не выслушают: до 500 знаков. Скажи короче.'
NOT_LINKED = ('Эта группа ещё не связана с компанией. Хозяин компании пишет здесь <code>/delo КОД</code> — код приглашения '
              'есть в приложении: компания → «Пригласить».')
NO_PARTY = 'Сейчас дело не идёт. Когда партия начнётся, здесь можно будет говорить с ведущим и героями.'
NO_HOST = 'Эта партия идёт без ИИ-ведущего: герои в ней не отвечают.'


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
    return f'{speaker}\n' + (f'<i>{text}</i>' if payload.get('silent') else text), rows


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

    def get_listener(self):
        return MessageHandler(filters.ChatType.GROUPS & filters.UpdateType.MESSAGE & filters.TEXT & ~filters.COMMAND, self.listen)

    def get_handlers(self):
        return [CommandHandler('geroi', self.heroes), CallbackQueryHandler(self.choose, pattern=rf'^{CALLBACK}:')]
