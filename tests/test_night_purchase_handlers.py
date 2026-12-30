"""The Telegram side of buying an AI host: the question before the payment, the record, the refund and the words about money."""
import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from telegram import SuccessfulPayment
from telegram.error import BadRequest, NetworkError

import application.night_case_purchase as service
from handlers import night_purchase_handlers as handlers
from handlers.night_purchase_handlers import NightPurchaseHandlers, REASONS, REFUSALS, render_payments, render_refund, stars

NOW = datetime(2026, 12, 30, tzinfo=timezone.utc)
BUYER = 42


class Database:
    broken = 0

    @asynccontextmanager
    async def transaction(self):
        if self.broken:
            self.broken -= 1
            raise ConnectionError('the base is away')
        yield object()


def purchase(**changed):
    return SimpleNamespace(**{**dict(id=uuid4(), account_id=uuid4(), game_id='g', title='GigaChat <4>', stars=150, status='paid', reason=None, payer_id=BUYER,
                                     charge_id='charge', paid_at=NOW), **changed})


def bot(**more):
    return SimpleNamespace(username='QuizzyBot', **{**dict(send_message=AsyncMock(), refund_star_payment=AsyncMock(return_value=True)), **more})


def asked(monkeypatch, answer, *, payload=None, currency='XTR'):
    monkeypatch.setattr(service, 'check_payment', answer if isinstance(answer, AsyncMock) else AsyncMock(return_value=answer))
    query = SimpleNamespace(invoice_payload=payload or str(uuid4()), currency=currency, total_amount=150, answer=AsyncMock())
    asyncio.run(NightPurchaseHandlers(Database()).ask(SimpleNamespace(pre_checkout_query=query), None))
    return query.answer.await_args.kwargs


def test_a_good_payment_is_let_through_and_a_bad_one_is_explained(monkeypatch):
    assert asked(monkeypatch, None) == {'ok': True, 'error_message': None}
    for code in ('stale', 'off_sale', 'game_over', 'taken'):
        assert asked(monkeypatch, code) == {'ok': False, 'error_message': REFUSALS[code]}
    assert not asked(monkeypatch, None, payload='something else')['ok']
    assert not asked(monkeypatch, None, currency='RUB')['ok']


def test_no_stars_are_taken_while_the_base_is_away(monkeypatch):
    assert asked(monkeypatch, AsyncMock(side_effect=ConnectionError())) == {'ok': False, 'error_message': REFUSALS['unknown']}


def paid(monkeypatch, row, *, broken=0):
    recorded = AsyncMock(return_value=row)
    monkeypatch.setattr(service, 'record_payment', recorded)
    monkeypatch.setattr(service, 'room_of', AsyncMock(return_value=str(uuid4())))
    monkeypatch.setattr(handlers, 'RECORD_PAUSES', (0, 0, 0))
    database = Database()
    database.broken = broken
    message = SimpleNamespace(reply_text=AsyncMock(), successful_payment=SuccessfulPayment('XTR', 150, str(uuid4()), 'charge-7', ''))
    asyncio.run(NightPurchaseHandlers(database).paid(SimpleNamespace(effective_message=message, effective_user=SimpleNamespace(id=BUYER)),
                                                     SimpleNamespace(bot=bot())))
    return recorded, message.reply_text.await_args


def test_a_payment_is_recorded_and_the_player_knows_what_is_next(monkeypatch):
    recorded, said = paid(monkeypatch, purchase())
    assert {k: recorded.await_args.kwargs[k] for k in ('payer_id', 'stars', 'charge_id')} == {'payer_id': BUYER, 'stars': 150, 'charge_id': 'charge-7'}
    assert 'GigaChat &lt;4&gt;' in said.args[0] and 'Вернись в игру' in said.args[0]
    assert said.kwargs['reply_markup'].inline_keyboard[0][0].url.startswith('https://t.me/QuizzyBot')
    _, said = paid(monkeypatch, purchase(status='refund_due', reason='twice'))
    assert '150 звёзд вернутся' in said.args[0] and REASONS['twice'] in said.args[0]


def test_a_payment_survives_a_short_break_of_the_base(monkeypatch):
    recorded, said = paid(monkeypatch, purchase(), broken=2)
    assert recorded.await_count == 1 and 'Оплата прошла: ' in said.args[0]
    recorded, said = paid(monkeypatch, purchase(), broken=3)
    assert recorded.await_count == 0 and 'записываю' in said.args[0]   # the list of Telegram brings it later


def test_payments_the_base_has_missed_come_from_the_list_of_telegram(monkeypatch):
    recorded = AsyncMock(return_value=purchase())
    monkeypatch.setattr(service, 'record_payment', recorded)
    monkeypatch.setattr(handlers, 'PAGE', 2)
    payer = SimpleNamespace(id=BUYER)
    income = [SimpleNamespace(id=f'charge-{n}', amount=100, source=SimpleNamespace(user=payer, invoice_payload=str(uuid4()))) for n in range(3)]
    refund = SimpleNamespace(id='charge-0', amount=100, source=None, receiver=SimpleNamespace(user=payer, invoice_payload=None))
    history = [income[0], refund, income[1], income[2]]

    async def page(offset, limit):
        return SimpleNamespace(transactions=tuple(history[offset:offset + limit]))
    api, handler = bot(get_star_transactions=AsyncMock(side_effect=page)), NightPurchaseHandlers(Database())
    asyncio.run(handler.reconcile_job(SimpleNamespace(bot=api)))
    assert [call.kwargs['charge_id'] for call in recorded.await_args_list] == ['charge-0', 'charge-1', 'charge-2']
    history.append(SimpleNamespace(id='charge-3', amount=100, source=SimpleNamespace(user=payer, invoice_payload=str(uuid4()))))
    asyncio.run(handler.reconcile_job(SimpleNamespace(bot=api)))
    assert recorded.await_args.kwargs['charge_id'] == 'charge-3' and recorded.await_count == 4   # the full pages are not read again


def refund(monkeypatch, outcome, *, passes=1):
    row, done = purchase(status='refund_due', reason='not_started'), AsyncMock(return_value=True)
    monkeypatch.setattr(service, 'refunds_due', AsyncMock(return_value=[row]))
    monkeypatch.setattr(service, 'refund_done', done)
    api, handler = bot(refund_star_payment=AsyncMock(side_effect=outcome)), NightPurchaseHandlers(Database())
    for _ in range(passes):
        asyncio.run(handler.refund_job(SimpleNamespace(bot=api)))
    return api, done


def test_a_refund_is_marked_only_after_telegram_agrees(monkeypatch):
    api, done = refund(monkeypatch, [True])
    api.refund_star_payment.assert_awaited_once_with(BUYER, 'charge')
    assert done.await_count == 1 and REASONS['not_started'] in api.send_message.await_args.args[1]
    api, done = refund(monkeypatch, [NetworkError('timeout'), BadRequest('CHARGE_ALREADY_REFUNDED')], passes=2)
    assert done.await_count == 1   # the first try had gone through after all
    api, done = refund(monkeypatch, [BadRequest('USER_BOT_INVALID')] * 2, passes=2)
    assert done.await_count == 0 and api.refund_star_payment.await_count == 1 and api.send_message.await_count == 0


def support(monkeypatch, words, *, bought=(), chat='private'):
    monkeypatch.setattr(service, 'payments_of', AsyncMock(return_value=list(bought)))
    import storage.problem_reports as reports
    created = AsyncMock(return_value=(31, True))
    monkeypatch.setattr(reports, 'create_report', created)
    message = SimpleNamespace(reply_text=AsyncMock(), message_id=5)
    update = SimpleNamespace(effective_message=message, effective_user=SimpleNamespace(id=BUYER, full_name='Игрок', username='player'), effective_chat=SimpleNamespace(type=chat))
    asyncio.run(NightPurchaseHandlers(Database()).support(update, SimpleNamespace(args=words.split(), bot=bot())))
    return message.reply_text.await_args.args[0], created


def test_paysupport_shows_the_purchases_and_passes_the_words_on(monkeypatch):
    said, created = support(monkeypatch, '', bought=[purchase(status='active')])
    assert 'ведёт дело' in said and '/terms' in said and created.await_count == 0
    row = purchase(status='done')
    said, created = support(monkeypatch, 'верните звёзды', bought=[row])
    assert '№ 31' in said
    who, told = created.await_args.args[1], created.await_args.kwargs
    assert who.account_id == str(row.account_id) and who.telegram_user_id == BUYER
    assert '@player' in told['body']   # the author has somebody to answer
    assert 'верните звёзды' in told['body'] and str(row.id) in told['body'] and row.charge_id not in told['body']
    said, created = support(monkeypatch, 'верните', chat='supergroup')
    assert said == handlers.IN_PRIVATE and created.await_count == 0


def test_every_reason_of_the_rules_has_words():
    import inspect
    import re
    source = inspect.getsource(service)
    reasons = set(re.findall(r"_refund\(purchase, '(\w+)'\)", source)) | set(re.findall(r"^ +reason = '(\w+)'$", source, re.M))
    assert len(reasons) >= 6 and reasons <= set(REASONS)
    codes = set(re.findall(r"^        return '(\w+)'$", inspect.getsource(service.check_payment), re.M))
    assert codes == set(REFUSALS) - {'unknown'}


@pytest.mark.parametrize('count, words', [(1, '1 звезда'), (3, '3 звезды'), (11, '11 звёзд'), (100, '100 звёзд'), (122, '122 звезды')])
def test_stars_are_counted_in_russian(count, words):
    assert stars(count) == words


def test_the_words_of_a_refund_and_of_the_list():
    assert render_refund(purchase(reason='cancelled')) == '⭐ 150 звёзд за ИИ-ведущего «GigaChat &lt;4&gt;» возвращены: покупка отменена.'
    assert '30.12.2026' in render_payments([purchase()]) and render_payments([]) == handlers.NO_PAYMENTS


def test_the_bot_takes_payments_and_answers_about_money():
    """Wiring: the handlers are in bot.py, the updates are asked for, the jobs are installed."""
    from pathlib import Path
    from telegram.ext import CommandHandler, PreCheckoutQueryHandler
    from modules.telegram_api_ext import allowed_updates
    text = (Path(__file__).resolve().parents[1] / 'bot.py').read_text(encoding='utf-8')
    assert 'add_handlers(night_purchase.get_handlers())' in text and 'night_purchase.install(' in text
    assert {'pre_checkout_query', 'message'} <= set(allowed_updates())
    made = NightPurchaseHandlers(Database()).get_handlers()
    assert any(isinstance(h, PreCheckoutQueryHandler) for h in made)
    assert {c for h in made if isinstance(h, CommandHandler) for c in h.commands} == {'terms', 'paysupport'}
