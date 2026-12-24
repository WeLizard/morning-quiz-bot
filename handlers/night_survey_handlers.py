"""«Ночной город»: the host asks a player about the closed case in the private chat, and the player answers in their own words.

A Telegram adapter only: what is asked, what counts as an answer and where it is kept decides ``application/night_case_survey.py``.
The first question and the reminder come through the notification outbox (``MafiaHandlers._deliver_night_survey``).

Any other text of a private chat goes on to the other handlers untouched and is not kept.
"""
from datetime import datetime, timezone
from html import escape
import logging
import os

from telegram import InlineKeyboardButton as Button, InlineKeyboardMarkup, Update
from telegram.error import TelegramError
from telegram.ext import ApplicationHandlerStop, CallbackQueryHandler, ConversationHandler, MessageHandler, filters

from modules.telegram_menu import acknowledge

logger = logging.getLogger(__name__)

CALLBACK = 'ncs'
QUIET = '-'                 # in the callback instead of a question: «Не хочу отвечать»
ASK = ('Дело закрыто, а у ведущего остались вопросы к тебе: их {left}. Отвечай своими словами, можно подробно. '
       'Читает ответы только автор игры, другим игрокам они не видны.')
REMIND = 'Ведущий ещё ждёт твоих слов о закрытом деле, вопросов осталось: {left}. Это последнее напоминание.'
HOW = 'Напиши ответ сообщением сюда.'
THANKS = 'Это всё, спасибо! По таким ответам решают, что менять в следующих делах. Вспомнишь ещё что-то — ответь на любой из вопросов выше, я допишу.'
ADDED = 'Записано, добавлю к ответу.'
REFUSED = 'Хорошо, больше не спрашиваю. Спасибо за игру!'
UNFIT = 'Разобрать могу только текст, до 4096 знаков. Напиши, пожалуйста, словами.'
STALE = 'Этот вопрос уже закрыт.'


def render_question(asking, game_id: str):
    """One question with its number and the ways not to answer it."""
    return (f'🌒 <b>Вопрос {asking.number} из {asking.total}</b>\n{escape(asking.text)}',
            [[Button('Пропустить вопрос', callback_data=f'{CALLBACK}:{game_id}:{asking.question}')],
             [Button('Не хочу отвечать', callback_data=f'{CALLBACK}:{game_id}:{QUIET}')]])


def render_invitation(payload: dict, asking):
    """The message that starts the talk (or reminds of it): the case, why the host writes, and the question itself."""
    title = f'🌒 <b>{escape(str(payload.get("case_title") or "Ночной город"))}</b>'
    if payload.get('room_title'):
        title += ' · ' + escape(str(payload['room_title']))
    question, rows = render_question(asking, payload['game_id'])
    intro = (REMIND if payload.get('event') == 'remind' else ASK).format(left=asking.total - asking.number + 1)
    return f'{title}\n{intro}\n\n{question.removeprefix("🌒 ")}\n\n<i>{HOW}</i>', rows


class NightSurveyHandlers:
    def __init__(self, database):
        self.database = database

    async def listen(self, update: Update, context):
        """Every text of a private chat passes here; what is not an answer to the host goes on."""
        from application.night_case_survey import hear
        message, user = update.effective_message, update.effective_user
        if not message or not user or user.is_bot or os.getenv('MQB_NIGHT_CASE_DELIVERY_ENABLED', '1') == '0':
            return
        reply = message.reply_to_message.message_id if message.reply_to_message else None
        if reply is None and self._someone_waits(update, context):
            return
        try:
            async with self.database.transaction() as session:
                heard = await hear(session, user_id=user.id, text=message.text, reply_to=reply, now=datetime.now(timezone.utc))
        except Exception:
            logger.exception('Night survey message %s not read', message.message_id)
            return
        if heard is None:
            return
        if heard.status == 'unfit':
            await message.reply_text(UNFIT)
        elif heard.status == 'added':
            await message.reply_text(ADDED)
        else:
            await self._go_on(context, user.id, heard)
        raise ApplicationHandlerStop

    @staticmethod
    def _someone_waits(update, context) -> bool:
        """A setup dialogue of the bot is waiting for this very text (a number of questions, a time): it goes there."""
        return any(isinstance(handler, ConversationHandler) and handler.check_update(update)
                   for handlers in context.application.handlers.values() for handler in handlers)

    async def press(self, update: Update, context):
        """«Пропустить вопрос» or «Не хочу отвечать»."""
        from application.night_case_survey import press
        query, user = update.callback_query, update.effective_user
        if not query or not user:
            return
        parts = query.data.split(':') if isinstance(query.data, str) else []
        if len(parts) != 3:
            await acknowledge(query)
            return
        async with self.database.transaction() as session:
            heard = await press(session, user_id=user.id, game_id=parts[1], question=None if parts[2] == QUIET else parts[2],
                                now=datetime.now(timezone.utc))
        await acknowledge(query, STALE if heard.status == 'stale' else None)
        try:   # the buttons of a closed question lead nowhere
            await query.edit_message_reply_markup(None)
        except TelegramError:
            logger.info('Buttons of a survey question stay')
        if heard.status == 'refused':
            await context.bot.send_message(user.id, REFUSED)
        elif heard.status == 'passed':
            await self._go_on(context, user.id, heard)

    async def _go_on(self, context, user_id, heard):
        """The next question, or thanks when there is none."""
        from application.night_case_survey import asked_next
        if heard.asking.question is None:
            await context.bot.send_message(user_id, THANKS)
            return
        text, rows = render_question(heard.asking, heard.game_id)
        message = await context.bot.send_message(user_id, text, parse_mode='HTML', reply_markup=InlineKeyboardMarkup(rows))
        async with self.database.transaction() as session:
            await asked_next(session, game_id=heard.game_id, user_id=user_id, message_id=message.message_id,
                             question=heard.asking.question, now=datetime.now(timezone.utc))

    def get_listener(self):
        return MessageHandler(filters.ChatType.PRIVATE & filters.UpdateType.MESSAGE & ~filters.COMMAND
                              & (filters.TEXT | filters.VOICE | filters.VIDEO_NOTE), self.listen)

    def get_handlers(self):
        return [CallbackQueryHandler(self.press, pattern=rf'^{CALLBACK}:')]
