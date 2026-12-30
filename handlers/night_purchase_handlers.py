"""«Ночной город»: the bot takes the stars for an AI host, gives them back and answers questions about money.

A Telegram adapter only: what is sold, when a payment is good and when the money returns decides
``application/night_case_purchase.py``. The invoice itself is made by the app (``web/telegram_stars.py``).

Telegram repeats nothing once an update is taken, so a payment is kept in two ways: at once by ``paid`` and, if the base was
away at that moment, by ``reconcile``, which reads the list of star payments from Telegram itself.
"""
import asyncio
from datetime import datetime, timezone
import hashlib
from html import escape
import logging
from types import SimpleNamespace
from uuid import UUID, uuid4

from telegram import InlineKeyboardButton as Button, InlineKeyboardMarkup, Update
from telegram.constants import ChatType
from telegram.error import BadRequest, TelegramError
from telegram.ext import CommandHandler, MessageHandler, PreCheckoutQueryHandler, filters

from modules.mini_app_launch import room_url

logger = logging.getLogger(__name__)

CURRENCY = 'XTR'
REFUND_EVERY, RECONCILE_EVERY = 20, 600
PAGE = 100   # of the list of star payments
RECORD_PAUSES = (0, 1, 3)

REFUSALS = {
    'stale': 'Этот счёт устарел. Вернись в комнату игры и нажми «Купить» ещё раз.',
    'off_sale': 'Этот ведущий больше не продаётся. Выбери в комнате другого.',
    'game_over': 'Эта партия уже закончилась. Звёзды не списаны.',
    'taken': 'У этой партии уже есть ИИ-ведущий. Звёзды не списаны.',
    'unknown': 'Сейчас не получается проверить покупку. Попробуй через минуту, звёзды не списаны.',
}
REASONS = {
    'twice': 'за эту партию заплатили дважды',
    'not_started': 'дело так и не началось',
    'taken': 'пока шла оплата, в партии уже заработал другой ИИ-ведущий',
    'unavailable': 'ведущий не смог подключиться',
    'never_spoke': 'ведущий не дал ни одного ответа',
    'cancelled': 'покупка отменена',
    'operator': 'возврат от автора игры',
}
STATES = {'paid': 'оплачено, ведущий подключится сам', 'active': 'ведёт дело', 'done': 'дело закончено', 'refund_due': 'звёзды возвращаются',
          'refunded': 'звёзды возвращены'}
IN_PRIVATE = 'Об оплате поговорим наедине: открой чат со мной и напиши там эту же команду.'
ASK = ('Чтобы спросить об оплате, напиши команду и вопрос одним сообщением, например:\n'
       '<code>/paysupport ведущий замолчал, верните звёзды</code>\n'
       'Вопрос прочитает автор игры. Условия покупки: /terms')
NO_PAYMENTS = 'Покупок с этого аккаунта Telegram пока нет.'
SENT = 'Вопрос № {number} передан автору игры. Он напишет тебе в Telegram.'
TOO_MANY = 'Сегодня вопросов уже слишком много. Напиши, пожалуйста, завтра.'
NOT_SENT = 'Не получилось передать вопрос. Попробуй ещё раз через минуту.'


def stars(count: int) -> str:
    """«1 звезда», «3 звезды», «100 звёзд»."""
    tail, teen = count % 10, count % 100 in range(11, 15)
    return f'{count} ' + ('звёзд' if teen or tail not in (1, 2, 3, 4) else 'звезда' if tail == 1 else 'звезды')


def render_paid(purchase) -> str:
    """The answer to a payment: what happens next, or why the money goes back."""
    title = f'ИИ-ведущий «{escape(purchase.title)}»'
    if purchase.status in {'refund_due', 'refunded'}:
        return f'Оплата прошла, но {REASONS.get(purchase.reason, "партия уже не ждёт ведущего")}. {stars(purchase.stars).capitalize()} вернутся сами в течение минуты.'
    return (f'⭐ Оплата прошла: {title}.\nВернись в игру. Если дело ещё не началось, ведущий включится вместе с ним. '
            'Если уже идёт — через несколько секунд.')


def render_refund(purchase) -> str:
    return f'⭐ {stars(purchase.stars).capitalize()} за ИИ-ведущего «{escape(purchase.title)}» возвращены: {REASONS.get(purchase.reason, "возврат")}.'


def render_payments(purchases) -> str:
    if not purchases:
        return NO_PAYMENTS
    rows = []
    for row in purchases:
        state = STATES.get(row.status, row.status)
        if row.status in {'refund_due', 'refunded'} and row.reason in REASONS:
            state += f' ({REASONS[row.reason]})'
        rows.append(f'• {row.paid_at:%d.%m.%Y} — «{escape(row.title)}», {stars(row.stars)}: {state}')
    return 'Твои последние покупки:\n' + '\n'.join(rows)


def _purchase_id(payload):
    try:
        return UUID(payload)
    except (ValueError, TypeError, AttributeError):
        return None


class NightPurchaseHandlers:
    def __init__(self, database):
        self.database = database
        self._read = 0        # star payments of Telegram already looked through
        self._stuck = set()   # refunds Telegram refuses: said once in the log, tried again after a restart

    async def ask(self, update: Update, context):
        """Telegram asks right before it takes the stars and waits ten seconds for the answer."""
        from application.night_case_purchase import check_payment
        query = update.pre_checkout_query
        purchase_id = _purchase_id(query.invoice_payload)
        try:
            if query.currency != CURRENCY or purchase_id is None:
                no = 'stale'
            else:
                async with self.database.transaction() as session:
                    no = await asyncio.wait_for(check_payment(session, purchase_id=purchase_id, stars=query.total_amount,
                                                              now=datetime.now(timezone.utc)), 7)
        except Exception:
            logger.exception('A star payment was not checked')
            no = 'unknown'
        await query.answer(ok=no is None, error_message=REFUSALS[no] if no else None)

    async def paid(self, update: Update, context):
        """The stars are taken. Nothing may lose this message."""
        message, user = update.effective_message, update.effective_user
        payment = message.successful_payment
        if payment.currency != CURRENCY:
            logger.error('A payment in an unknown currency: %s', payment.currency)
            return
        for pause in RECORD_PAUSES:
            await asyncio.sleep(pause)
            try:
                purchase = await self._record(payment.invoice_payload, user.id, payment.total_amount, payment.telegram_payment_charge_id)
                break
            except Exception:
                logger.exception('A star payment was not recorded, trying again')
        else:   # ``reconcile`` finds it in the list of Telegram
            await message.reply_text('Оплата прошла, записываю её. Ведущий подключится в течение десяти минут.')
            return
        if purchase is None:
            logger.error('A star payment for nothing: charge %s', payment.telegram_payment_charge_id)
            await message.reply_text('Оплата прошла, но я не нахожу партию. Напиши /paysupport и свой вопрос: звёзды вернём.')
            return
        await message.reply_text(render_paid(purchase), parse_mode='HTML', reply_markup=await self._back(context, purchase))

    async def _record(self, payload, payer_id, amount, charge_id):
        from application.night_case_purchase import record_payment
        purchase_id = _purchase_id(payload)
        if purchase_id is None:
            return None
        async with self.database.transaction() as session:
            return await record_payment(session, purchase_id=purchase_id, payer_id=payer_id, stars=amount, charge_id=charge_id,
                                        now=datetime.now(timezone.utc))

    async def _back(self, context, purchase):
        """The way back to the room of the party."""
        from application.night_case_purchase import room_of
        async with self.database.transaction() as session:
            url = room_url(getattr(context.bot, 'username', None), await room_of(session, purchase.game_id) or '')
        return InlineKeyboardMarkup([[Button('Вернуться в игру', url=url)]]) if url else None

    async def terms(self, update: Update, context):
        from application.night_case_purchase import TERMS
        await update.effective_message.reply_text('<b>Условия покупки ИИ-ведущего</b>\n\n' + '\n\n'.join(escape(line) for line in TERMS), parse_mode='HTML')

    async def support(self, update: Update, context):
        """``/paysupport``: the payments of this person; words after the command go to the author of the game."""
        from application.night_case_purchase import payments_of
        message, user = update.effective_message, update.effective_user
        if not message or not user:
            return
        if update.effective_chat.type != ChatType.PRIVATE:
            await message.reply_text(IN_PRIVATE)
            return
        question = ' '.join(context.args or ()).strip()
        async with self.database.transaction() as session:
            purchases = await payments_of(session, user.id)
        listed = render_payments(purchases)
        if not question:
            await message.reply_text(f'{listed}\n\n{ASK}', parse_mode='HTML')
            return
        await message.reply_text(await self._pass_on(user, question, purchases, message.message_id))

    async def _pass_on(self, user, question, purchases, message_id):
        from storage import problem_reports
        from storage.games import GameRepository
        from storage.mini_app import MiniAppError
        bought = '\n'.join(f'{row.id} {row.status} {row.stars}' for row in purchases) or 'нет'
        body = f'Вопрос об оплате: {question}'[:problem_reports.TEXT_MAX - 400] + f'\n\nНаписать: {"@" + user.username if user.username else "имени в Telegram нет"}\nПокупки:\n{bought}'
        try:
            async with self.database.transaction() as session:
                account = purchases[0].account_id if purchases else await GameRepository(session).account_for_telegram_user(user.id)
                who = SimpleNamespace(account_id=str(account), channel='telegram', telegram_user_id=user.id, display_name=user.full_name)
                digest = hashlib.sha256(f'paysupport:{user.id}:{message_id}'.encode()).digest()
                number, _ = await problem_reports.create_report(session, who, request_id=UUID(bytes=digest[:16]), body=body[:problem_reports.TEXT_MAX],
                    context={}, images=[], client_ip_hash=hashlib.sha256(f'telegram:{user.id}'.encode()).hexdigest())
        except MiniAppError as error:
            return TOO_MANY if error.status == 429 else NOT_SENT
        except Exception:
            logger.exception('A question about a payment was not passed on')
            return NOT_SENT
        return SENT.format(number=number)

    async def refund_job(self, context):
        """Send back what the rules marked. The mark goes only after Telegram has agreed: a repeated refund is not a second one."""
        from application.night_case_purchase import refund_done, refunds_due
        async with self.database.transaction() as session:
            due = [row for row in await refunds_due(session) if row.id not in self._stuck]
        for row in due:
            try:
                await context.bot.refund_star_payment(row.payer_id, row.charge_id)
            except BadRequest as error:
                if 'ALREADY_REFUNDED' not in str(error).upper():
                    self._stuck.add(row.id)
                    logger.error('Telegram refuses the refund of purchase %s: %s', row.id, error)
                    continue
            except TelegramError as error:   # unknown outcome: the next pass asks again
                logger.warning('The refund of purchase %s waits: %s', row.id, type(error).__name__)
                continue
            async with self.database.transaction() as session:
                first = await refund_done(session, row.id, datetime.now(timezone.utc))
            if first:
                try:
                    await context.bot.send_message(row.payer_id, render_refund(row), parse_mode='HTML')
                except TelegramError:
                    logger.info('The payer of %s does not hear about the refund', row.id)

    async def reconcile_job(self, context):
        """Payments Telegram knows of and the base does not. The list goes from the oldest, the full pages are not read twice."""
        while True:
            page = (await context.bot.get_star_transactions(offset=self._read, limit=PAGE)).transactions
            for item in page:
                payload, payer = getattr(item.source, 'invoice_payload', None), getattr(item.source, 'user', None)
                if payload and payer:   # money in; a refund has a receiver and no source
                    if await self._record(payload, payer.id, item.amount, item.id) is None:
                        logger.error('A star payment for nothing: charge %s', item.id)
            if len(page) < PAGE:
                return
            self._read += PAGE

    def install(self, job_queue):
        if job_queue is None:
            return
        for name, job, interval, first in (('night_star_refunds', self.refund_job, REFUND_EVERY, 5),
                                           ('night_star_payments', self.reconcile_job, RECONCILE_EVERY, 15)):
            for old in job_queue.get_jobs_by_name(name):
                old.schedule_removal()
            job_queue.run_repeating(job, interval=interval, first=first, name=name)

    def get_handlers(self):
        return [
            PreCheckoutQueryHandler(self.ask),
            MessageHandler(filters.SUCCESSFUL_PAYMENT, self.paid),
            CommandHandler('terms', self.terms),
            CommandHandler('paysupport', self.support),
        ]
