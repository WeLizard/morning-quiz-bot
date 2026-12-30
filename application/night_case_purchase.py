"""An AI host bought for one party.

The operator puts an AI host on sale (``NightAIOffer``): a profile with a price in Telegram Stars. A player buys it for
the whole table of one party; the operator's key does the work. The way of a purchase:

    invoice -> paid -> active -> done
                  \\-> refund_due -> refunded

``invoice``  the app made it and asked Telegram for a payment link; it costs nobody anything.
``paid``     the bot recorded the payment. The start of the case or the worker gives the party its AI host.
``active``   the host is granted. It stays bought until the case ends, whoever leaves the table.
``refund_due``  the money goes back; the bot sends it and marks ``refunded``.

The money comes back by itself when the case never began, when the AI host could not be granted or never answered, and
when the same party was paid for twice. The buyer may take it back until the case begins, the operator at any time.

The payment side (``check_payment``, ``record_payment``, ``refunds_due``, ``refund_done``) needs no AI configuration, so
the bot cannot fail to record a payment because of a broken model list. The caller owns every transaction.
"""
from __future__ import annotations

import asyncio
import copy
import logging
from dataclasses import dataclass
from datetime import timedelta
from uuid import UUID, uuid4

from sqlalchemy import case, func, select

from application.night_case_ai import BindingCaps, NightAIControlError
from storage.admin_actions import operation_fence
from storage.models import Account, Game, Room
from storage.night_ai_control import PURCHASE, narrator_working
from storage.night_ai_models import (NightAIBinding, NightAIDispatchAttempt, NightAIGameControl, NightAIOffer,
                                     NightAIProfile, NightAIPurchase)

logger = logging.getLogger(__name__)

LIVE = ('paid', 'active')
INVOICE_LIFE = timedelta(hours=12)
UNSTARTED = timedelta(days=3)   # a paid party that does not begin gives the money back
FULL_CAPS = BindingCaps()

# One text for the app and for /terms: what is bought, when the money comes back, whom to ask.
TERMS = (
    'Ты покупаешь ИИ-ведущего на одну партию «Ночного города». Он пишет сцены и отвечает всем игрокам за столом.',
    'Цена указана в звёздах Telegram и списывается один раз. Подписки нет.',
    'Ведущий работает до конца партии. На партию даётся ограниченное число ответов, оно указано у каждой нейросети. '
    'Если ответы закончатся, дело продолжит сама игра.',
    'Сюжет, улики и правила одинаковы с ИИ и без него. ИИ иногда ошибается в словах, но на исход дела не влияет.',
    'Звёзды вернутся сами, если дело не началось за три дня, если ведущий не включился или не ответил ни разу. '
    'До начала дела покупку можно отменить в комнате.',
    'Вопросы об оплате: команда /paysupport в боте игры. Поддержка Telegram такими покупками не занимается.',
)


def _text(value, limit, *, empty=False):
    if type(value) is not str or len(value) > limit or not empty and not value.strip() or any(ord(c) < 32 for c in value if c != '\n'):
        raise NightAIControlError('invalid_config', 422)
    return value.strip()


def _refund(purchase, reason):
    purchase.status, purchase.reason = 'refund_due', reason


async def _lock_game(session, game_id):
    return await session.scalar(select(Game).where(Game.id == game_id).with_for_update().execution_options(populate_existing=True))


async def _lock_purchase(session, *criteria):
    return await session.scalar(select(NightAIPurchase).where(*criteria).with_for_update().execution_options(populate_existing=True))


# The payment side: called by the bot.

async def check_payment(session, *, purchase_id, stars, now) -> str | None:
    """Why this payment must not go through, or None. Telegram asks right before it takes the stars."""
    purchase = await session.get(NightAIPurchase, purchase_id)
    if purchase is None or purchase.status != 'invoice' or purchase.stars != stars or purchase.created_at + INVOICE_LIFE <= now:
        return 'stale'
    offer = await session.get(NightAIOffer, purchase.offer_id)
    profile = await session.get(NightAIProfile, purchase.profile_id)
    if offer is None or not offer.enabled or profile is None or not profile.enabled:
        return 'off_sale'
    game = await session.get(Game, purchase.game_id)
    if game is None or game.status not in {'lobby', 'running'}:
        return 'game_over'
    if await session.scalar(select(NightAIPurchase.id).where(NightAIPurchase.game_id == game.id, NightAIPurchase.status.in_(LIVE)).limit(1)):
        return 'taken'
    if game.status == 'running' and narrator_working(await _current(session, game.id), now):
        return 'taken'
    return None


async def _current(session, game_id):
    return await session.scalar(select(NightAIBinding).join(NightAIGameControl, NightAIGameControl.current_binding_id == NightAIBinding.id)
                                .where(NightAIGameControl.game_id == game_id))


async def record_payment(session, *, purchase_id, payer_id, stars, charge_id, now) -> NightAIPurchase | None:
    """The stars are taken: keep that whatever has happened to the party. Unserved money is marked to go back.

    The same charge is recorded once; None means that no such purchase was ever made here."""
    await operation_fence(session)
    known = await session.scalar(select(NightAIPurchase).where(NightAIPurchase.charge_id == charge_id))
    if known is not None:
        return known
    found = await session.get(NightAIPurchase, purchase_id)
    if found is None:
        return None
    game = await _lock_game(session, found.game_id)
    purchase = await _lock_purchase(session, NightAIPurchase.id == purchase_id)
    if purchase.status not in {'invoice', 'cancelled'}:   # one invoice paid twice
        purchase = NightAIPurchase(id=uuid4(), created_at=now, **{key: getattr(purchase, key) for key in
            ('game_id', 'account_id', 'offer_id', 'profile_id', 'title', 'stars', 'max_requests', 'method')})
        session.add(purchase)
        reason = 'twice'
    elif game.status not in {'lobby', 'running'}:
        reason = 'not_started'
    elif await session.scalar(select(NightAIPurchase.id).where(NightAIPurchase.game_id == game.id, NightAIPurchase.status.in_(LIVE)).limit(1)):
        reason = 'twice'
    else:
        reason = None
    purchase.stars, purchase.payer_id, purchase.charge_id, purchase.paid_at, purchase.closed_at = stars, payer_id, charge_id, now, None
    if reason is None:
        purchase.status = 'paid'
    else:
        _refund(purchase, reason)
    await session.flush()
    return purchase


async def refunds_due(session, *, limit=20) -> list[NightAIPurchase]:
    return list((await session.scalars(select(NightAIPurchase).where(NightAIPurchase.status == 'refund_due')
                                       .order_by(NightAIPurchase.paid_at).limit(limit))).all())


async def refund_done(session, purchase_id, now) -> bool:
    purchase = await _lock_purchase(session, NightAIPurchase.id == purchase_id)
    if purchase is None or purchase.status != 'refund_due':
        return False
    purchase.status, purchase.closed_at = 'refunded', now
    await session.flush()
    return True


async def payments_of(session, payer_id, *, limit=5) -> list[NightAIPurchase]:
    return list((await session.scalars(select(NightAIPurchase).where(NightAIPurchase.payer_id == payer_id)
                                       .order_by(NightAIPurchase.paid_at.desc()).limit(limit))).all())


async def room_of(session, game_id) -> str | None:
    """The room of the party: the way back to it after the payment."""
    return await session.scalar(select(Game.room_id).where(Game.id == game_id))


@dataclass(frozen=True)
class Invoice:
    purchase_id: UUID
    title: str
    stars: int
    case_title: str


class NightCasePurchases:
    """The party side: over the AI control service, on its session and clock."""

    def __init__(self, ai):
        self.ai, self.session, self.repo = ai, ai.session, ai.repo

    async def _answers(self, purchase, *, succeeded=False):
        """Requests spent for this purchase, over every time its host was switched on."""
        query = select(func.count()).select_from(NightAIDispatchAttempt).join(NightAIBinding, NightAIBinding.id == NightAIDispatchAttempt.binding_id).where(
            NightAIBinding.granted_by_subject == PURCHASE + str(purchase.id))
        return await self.session.scalar(query.where(NightAIDispatchAttempt.status == 'succeeded') if succeeded else query)

    async def grant(self, control, purchase, now):
        """The bought host takes the place prepared by ``_switch``. Never more requests than were paid for."""
        left = purchase.max_requests - await self._answers(purchase)
        if left <= 0:
            raise NightAIControlError('purchase_spent')
        profile = await self.session.get(NightAIProfile, purchase.profile_id, populate_existing=True)
        profile, revision = await self.repo.profile_revision(profile.id, profile.current_revision)
        caps = BindingCaps(total_requests=left, total_reserved_tokens=FULL_CAPS.total_reserved_tokens * left // FULL_CAPS.total_requests)
        binding = await self.ai._grant(control, profile, revision, mode='admin', granted_by=PURCHASE + str(purchase.id), caps=caps, now=now)
        purchase.status, purchase.binding_id = 'active', binding.id
        await self.session.flush()
        return binding

    async def at_start(self, control, mode, now):
        """The start of a paid party: its binding, or None — then the case goes on the way ``mode`` says.

        The host of the party may still prefer an own key; a host that cannot be granted never stops the start."""
        purchase = await _lock_purchase(self.session, NightAIPurchase.game_id == control.game_id, NightAIPurchase.status == 'paid')
        if purchase is None:
            if mode == 'bought':
                raise NightAIControlError('purchase_missing')
            return None
        if mode == 'byok':
            _refund(purchase, 'cancelled')
            await self.session.flush()
            return None
        try:
            return await self.grant(control, purchase, now)
        except NightAIControlError as error:
            logger.warning('Night purchase could not be granted: %s', error.code)
            _refund(purchase, 'unavailable')
            await self.session.flush()
            return None

    async def _buyer(self, locked, account_id):
        """Who may pay: the host of the room before the start, any player after it while no AI host works."""
        if locked.sealed.lifecycle == 'lobby':
            return await self.ai._lobby_owner(locked, account_id)
        control = await self.ai._running_starter(locked, account_id, locked.control.epoch if locked.control else 0, key='free')
        if control.current_binding_id and narrator_working(await self.repo.binding(control.current_binding_id, lock=False), self.ai._now()):
            raise NightAIControlError('narrator_taken')

    async def open(self, *, account_id, game_id, offer_id, stars) -> Invoice:
        """An invoice for this party. ``stars`` is the price the player saw: a changed price is shown again first."""
        await operation_fence(self.session)
        await self.ai._account_scope(account_id, game_id)
        await self.repo.config_lock()
        locked = await self.ai._locked(game_id)
        await self._buyer(locked, account_id)
        offer = await self.session.get(NightAIOffer, offer_id, populate_existing=True)
        profile = await self.session.get(NightAIProfile, offer.profile_id, populate_existing=True) if offer else None
        if offer is None or profile is None or not offer.enabled or not profile.enabled:
            raise NightAIControlError('off_sale', 404)
        if offer.stars != stars:
            raise NightAIControlError('price_changed')
        if await self._live(game_id) is not None:
            raise NightAIControlError('already_bought')
        now, reuse = self.ai._now(), None
        for row in (await self.session.scalars(select(NightAIPurchase).where(NightAIPurchase.game_id == game_id,
                NightAIPurchase.account_id == account_id, NightAIPurchase.status == 'invoice').with_for_update())).all():
            if (row.offer_id, row.stars, row.max_requests) == (offer.id, offer.stars, offer.max_requests) and row.created_at + INVOICE_LIFE / 2 > now:
                reuse = row   # the same button once more
            else:
                row.status, row.closed_at = 'cancelled', now
        if reuse is None:
            reuse = NightAIPurchase(id=uuid4(), game_id=game_id, account_id=account_id, offer_id=offer.id, profile_id=offer.profile_id,
                title=offer.title, stars=offer.stars, max_requests=offer.max_requests, method='stars', status='invoice', created_at=now)
            self.session.add(reuse)
        await self.session.flush()
        room = await self.session.get(Room, locked.game.room_id)
        return Invoice(reuse.id, offer.title, offer.stars, (room.title if room else '')[:80])

    async def _live(self, game_id):
        return await self.session.scalar(select(NightAIPurchase).where(NightAIPurchase.game_id == game_id, NightAIPurchase.status.in_(LIVE)))

    async def cancel(self, *, account_id, game_id):
        """Until the case begins the buyer may think again. A repeated press finds nothing to cancel and is no error."""
        await operation_fence(self.session)
        await self.ai._account_scope(account_id, game_id)
        locked = await self.ai._locked(game_id)
        if locked.sealed.lifecycle != 'lobby':
            raise NightAIControlError('game_not_lobby')
        purchase = await _lock_purchase(self.session, NightAIPurchase.game_id == game_id, NightAIPurchase.status == 'paid')
        if purchase is not None:
            if purchase.account_id != account_id:
                raise NightAIControlError('not_found', 404)
            _refund(purchase, 'cancelled')
            await self.session.flush()
        return {'status': 'cancelled'}

    async def resume(self, *, account_id, game_id, expected_epoch):
        """Bring the bought host back after the party was switched to the authored text."""
        await operation_fence(self.session)
        await self.ai._account_scope(account_id, game_id)
        await self.repo.config_lock()
        locked = await self.ai._locked(game_id)
        control = await self.ai._running_starter(locked, account_id, expected_epoch, key='free')
        purchase = await _lock_purchase(self.session, NightAIPurchase.game_id == game_id, NightAIPurchase.status == 'active')
        if purchase is None:
            raise NightAIControlError('purchase_missing')
        now = self.ai._now()
        if control.current_binding_id == purchase.binding_id and narrator_working(await self.repo.binding(purchase.binding_id, lock=False), now):
            return {'epoch': control.epoch, 'status': 'ai'}
        await self.ai._switch(control, now)
        await self.grant(control, purchase, now)
        return {'epoch': control.epoch, 'status': 'ai'}

    async def settle(self, purchase_id):
        """One look of the worker at a live purchase: give the host, give the money back, or close the account."""
        await operation_fence(self.session)
        found = await self.session.get(NightAIPurchase, purchase_id)
        if found is None or found.status not in LIVE:
            return None
        await self.repo.config_lock()
        locked = await self.ai._locked(found.game_id)
        purchase = await _lock_purchase(self.session, NightAIPurchase.id == purchase_id)
        if purchase.status not in LIVE:
            return None
        now, life = self.ai._now(), locked.sealed.lifecycle
        running = life == 'running' and locked.game.status == 'running'
        if purchase.status == 'paid':
            if running:
                await self._grant_running(locked, purchase, now)
            elif life != 'lobby' or purchase.paid_at + UNSTARTED <= now:
                _refund(purchase, 'not_started')
        elif not running:
            if await self._answers(purchase, succeeded=True):
                purchase.status, purchase.closed_at = 'done', now
            else:
                _refund(purchase, 'never_spoke')
        else:
            binding = await self.repo.binding(purchase.binding_id, lock=False)
            if binding is not None and binding.status == 'active' and binding.health != 'ok' and not await self._answers(purchase, succeeded=True):
                await self._withdraw(locked.control, purchase, now)
                _refund(purchase, 'never_spoke')
        await self.session.flush()
        return purchase.status

    async def _grant_running(self, locked, purchase, now):
        control = locked.control
        if control is None or control.starter_account_id is None:
            return _refund(purchase, 'unavailable')
        if control.current_binding_id and narrator_working(await self.repo.binding(control.current_binding_id, lock=False), now):
            return _refund(purchase, 'taken')   # somebody's key took the place while the stars were on their way
        await self.ai._switch(control, now)
        try:
            await self.grant(control, purchase, now)
        except NightAIControlError as error:
            logger.warning('Night purchase could not be granted: %s', error.code)
            _refund(purchase, 'unavailable')

    async def _withdraw(self, control, purchase, now):
        if control is not None and purchase.binding_id is not None and control.current_binding_id == purchase.binding_id:
            await self.ai._switch(control, now)

    # What the players and the operator see.

    async def offers(self, account_id):
        await operation_fence(self.session)
        await self.ai._account(account_id)
        rows = (await self.session.scalars(select(NightAIOffer).join(NightAIProfile, NightAIProfile.id == NightAIOffer.profile_id)
            .where(NightAIOffer.enabled.is_(True), NightAIProfile.enabled.is_(True)).order_by(NightAIOffer.stars, NightAIOffer.title))).all()
        return {'items': [{'id': str(row.id), 'title': row.title, 'about': row.about, 'sample': copy.deepcopy(row.sample),
                           'stars': row.stars, 'answers': row.max_requests} for row in rows], 'terms': list(TERMS)}

    async def of_game(self, game_id, viewer_id):
        """The live purchase of a party for those who may act on it: its buyer and the one who runs the party."""
        row = await self._live(game_id)
        if row is None:
            row = await self.session.scalar(select(NightAIPurchase).where(NightAIPurchase.game_id == game_id,
                NightAIPurchase.status.in_(('refund_due', 'refunded'))).order_by(NightAIPurchase.paid_at.desc()).limit(1))
        if row is None:
            return None
        spent = await self._answers(row) if row.status == 'active' else 0
        return {'title': row.title, 'stars': row.stars, 'status': row.status, 'reason': row.reason, 'mine': row.account_id == viewer_id,
                'answers_left': max(0, row.max_requests - spent)}

    async def save_offer(self, *, operator, offer_id, profile_id, title, about, sample, stars, max_requests, enabled):
        principal = await self.ai._admin(operator)
        title, about = _text(title, 60), _text(about, 200, empty=True)
        if sample is not None:
            if type(sample) is not dict or set(sample) != {'asked', 'answer'}:
                raise NightAIControlError('invalid_config', 422)
            sample = {'asked': _text(sample['asked'], 300, empty=True), 'answer': _text(sample['answer'], 900)}
        if type(stars) is not int or not 1 <= stars <= 10000 or type(max_requests) is not int or not 50 <= max_requests <= 1200 or type(enabled) is not bool:
            raise NightAIControlError('invalid_config', 422)
        profile = await self.session.get(NightAIProfile, profile_id, populate_existing=True)
        if profile is None or profile.scope != 'admin' or profile.created_by_subject != principal:
            raise NightAIControlError('not_found', 404)
        if enabled and not profile.enabled:
            raise NightAIControlError('profile_disabled')
        now = self.ai._now()
        offer = await self.session.get(NightAIOffer, offer_id, populate_existing=True, with_for_update=True) if offer_id else None
        if offer_id and offer is None:
            raise NightAIControlError('not_found', 404)
        if offer is None:
            offer = NightAIOffer(id=uuid4(), created_by_subject=principal, created_at=now)
            self.session.add(offer)
        offer.profile_id, offer.title, offer.about, offer.sample = profile.id, title, about, sample
        offer.stars, offer.max_requests, offer.enabled, offer.updated_at = stars, max_requests, enabled, now
        await self.session.flush()
        return {'offer_id': str(offer.id)}

    async def admin_offers(self, operator):
        await self.ai._admin(operator)
        rows = (await self.session.execute(select(NightAIOffer, NightAIProfile.label, NightAIProfile.enabled)
            .join(NightAIProfile, NightAIProfile.id == NightAIOffer.profile_id).order_by(NightAIOffer.stars, NightAIOffer.title))).all()
        return {'items': [{'id': str(row.id), 'profile_id': str(row.profile_id), 'profile_label': label, 'profile_enabled': on,
            'title': row.title, 'about': row.about, 'sample': copy.deepcopy(row.sample), 'stars': row.stars, 'max_requests': row.max_requests,
            'enabled': row.enabled} for row, label, on in rows], 'has_more': False}

    async def admin_purchases(self, operator, *, limit=50, offset=0):
        """The paid ones, newest first, with what the host really did for the money."""
        await self.ai._admin(operator)
        paid = select(NightAIPurchase, Account.display_name).join(Account, Account.id == NightAIPurchase.account_id).where(NightAIPurchase.charge_id.is_not(None))
        rows = (await self.session.execute(paid.order_by(NightAIPurchase.paid_at.desc(), NightAIPurchase.id).offset(offset).limit(limit + 1))).all()
        work = {}
        if rows:
            subjects = [PURCHASE + str(row.id) for row, _ in rows[:limit]]
            work = {subject: (sent, good) for subject, sent, good in (await self.session.execute(
                select(NightAIBinding.granted_by_subject, func.count(), func.sum(case((NightAIDispatchAttempt.status == 'succeeded', 1), else_=0)))
                .select_from(NightAIDispatchAttempt).join(NightAIBinding, NightAIBinding.id == NightAIDispatchAttempt.binding_id)
                .where(NightAIBinding.granted_by_subject.in_(subjects)).group_by(NightAIBinding.granted_by_subject))).all()}
        total = await self.session.scalar(select(func.coalesce(func.sum(NightAIPurchase.stars), 0)).where(NightAIPurchase.status.in_((*LIVE, 'done'))))
        iso = lambda value: value.isoformat() if value else None
        return {'items': [{'id': str(row.id), 'game_id': row.game_id, 'buyer': name, 'title': row.title, 'stars': row.stars, 'status': row.status,
            'reason': row.reason, 'paid_at': iso(row.paid_at), 'requests': work.get(PURCHASE + str(row.id), (0, 0))[0],
            'answers': int(work.get(PURCHASE + str(row.id), (0, 0))[1])} for row, name in rows[:limit]], 'has_more': len(rows) > limit, 'stars_total': int(total)}

    async def refund(self, *, operator, purchase_id):
        """The operator gives the money back; a host that still works stops."""
        await self.ai._admin(operator)
        await self.repo.config_lock()
        found = await self.session.get(NightAIPurchase, purchase_id)
        if found is None or found.charge_id is None:
            raise NightAIControlError('not_found', 404)
        locked = await self.ai._locked(found.game_id)
        purchase = await _lock_purchase(self.session, NightAIPurchase.id == purchase_id)
        if purchase.status in {*LIVE, 'done'}:
            await self._withdraw(locked.control, purchase, self.ai._now())
            purchase.closed_at = None
            _refund(purchase, 'operator')
            await self.session.flush()
        return {'id': str(purchase.id), 'status': purchase.status}


class NightPurchaseKeeper:
    """The worker's side: every live purchase gets a look, one transaction each."""

    def __init__(self, database, control_factory, *, interval=3.0):
        self.database, self.control_factory, self.interval = database, control_factory, interval

    async def run_once(self):
        async with self.database.transaction() as session:
            ids = (await session.scalars(select(NightAIPurchase.id).where(NightAIPurchase.status.in_(LIVE)).order_by(NightAIPurchase.paid_at))).all()
        counts = {}
        for purchase_id in ids:
            try:
                async with self.database.transaction() as session:
                    status = await NightCasePurchases(self.control_factory(session)).settle(purchase_id)
            except Exception as error:   # one broken party keeps nobody else waiting
                logger.warning('Night purchase was not settled: %s', type(error).__name__)
                status = 'error'
            counts[status] = counts.get(status, 0) + 1
        return counts

    async def run_forever(self, stopping: asyncio.Event):
        while not stopping.is_set():
            try:
                await self.run_once()
            except Exception as error:
                logger.warning('Night purchases pass failed (%s); will retry', type(error).__name__)
            try:
                await asyncio.wait_for(stopping.wait(), timeout=self.interval)
            except TimeoutError:
                pass
