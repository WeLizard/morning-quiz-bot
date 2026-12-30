"""The purchase of an AI host against a real base: the money is never lost, never taken twice and never overspent."""
import asyncio
import os
import unittest
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

from sqlalchemy import func, select, update

from application.night_case_ai import NightAIControlError
from application.night_case_purchase import (NightCasePurchases, NightPurchaseKeeper, check_payment, payments_of,
                                             record_payment, refund_done, refunds_due)
from storage.models import Game, GamePlayer, NightGameSealed, NightRenderJob
from storage.night_ai_dispatch import DispatchSource, NightAIDispatchRepository, QuotaDebit, ReserveSpec
from storage.night_ai_control import PURCHASE, narrator_owner
from storage.night_cases import json_hash
from storage.night_ai_models import NightAIBinding, NightAIGameControl, NightAIJobBinding, NightAIPurchase
from tests import test_night_ai_control_postgres as control

PAYER = 700100200


@unittest.skipUnless(os.getenv('NIGHT_AI_CONTROL_TESTS') == '1', 'explicit NIGHT_AI_CONTROL_TESTS=1 required')
class NightAIPurchasePostgresTests(unittest.IsolatedAsyncioTestCase):
    for name in ('service', 'lobby_command', 'lobby', 'ready_lobby', 'player_command', 'asyncTearDown', 'ai', 'call', 'profile',
                 'start', 'synthetic_render_jobs'):
        locals()[name] = getattr(control.NightAIControlPostgresTests, name)
    del name

    async def asyncSetUp(self):
        await control.NightAIControlPostgresTests.asyncSetUp(self)
        self.profile_id, _ = await self.profile()
        self.offer = await self.save_offer()

    async def buy(self, method, **kwargs):
        async with self.db.transaction() as session:
            return await getattr(NightCasePurchases(self.ai(session)), method)(**kwargs)

    async def save_offer(self, offer_id=None, **changed):
        value = dict(profile_id=self.profile_id, title='Синтетик', about='Быстрый и дешёвый', sample={'asked': 'Привет', 'answer': 'Здравствуй.'},
                     stars=100, max_requests=700, enabled=True)
        return UUID((await self.buy('save_offer', operator=self.admin, offer_id=offer_id, **{**value, **changed}))['offer_id'])

    async def open(self, game, account=None, stars=100, offer=None):
        return (await self.buy('open', account_id=account or self.owner, game_id=game, offer_id=offer or self.offer, stars=stars)).purchase_id

    async def pay(self, purchase, charge=None, payer=PAYER):
        """What the bot does: the question of Telegram, then the record of the payment."""
        async with self.db.transaction() as session:
            no = await check_payment(session, purchase_id=purchase, stars=100, now=self.now)
        if no:
            return no
        return await self.record(purchase, charge, payer)

    async def record(self, purchase, charge=None, payer=PAYER):
        async with self.db.transaction() as session:
            row = await record_payment(session, purchase_id=purchase, payer_id=payer, stars=100, charge_id=charge or 'charge-' + uuid4().hex, now=self.now)
            return row and (row.status, row.reason)

    async def row(self, purchase):
        async with self.db.transaction() as session:
            return await session.get(NightAIPurchase, purchase)

    async def settle(self, purchase):
        """One look of the worker; other tests leave their own live purchases in the same base."""
        return await self.buy('settle', purchase_id=purchase)

    async def refused(self, code, call):
        with self.assertRaises(NightAIControlError) as caught:
            await call
        self.assertEqual(caught.exception.code, code)

    async def host(self, game):
        async with self.db.transaction() as session:
            row = await session.get(NightAIGameControl, game)
            return row, await session.get(NightAIBinding, row.current_binding_id) if row.current_binding_id else None

    async def answered(self, game, count=1, status='succeeded'):
        """Requests already sent by the current host, as the dispatcher leaves them."""
        _, binding = await self.host(game)
        for _ in range(count):
            job = (await self.synthetic_render_jobs(game))[0]
            tokens, minute = 20, self.now.replace(second=0, microsecond=0)
            debits = tuple(QuotaDebit(scope, period, 1, tokens, 10**6, 10**9) for scope, period in (
                ('nai:global:minute', minute), (f'nai:actor:{self.owner}:minute', minute),
                (f'game:{game}:day', self.now.replace(hour=0, minute=0, second=0, microsecond=0)),
                (f'game:{game}:total', datetime(1970, 1, 1, tzinfo=timezone.utc))))
            async with self.db.transaction() as session:
                session.add(NightAIJobBinding(job_id=job, game_id=game, epoch=binding.epoch, binding_id=binding.id))
                await session.flush()
                expires = (await session.get(NightRenderJob, job)).expires_at
                attempts, nonce = NightAIDispatchRepository(session), uuid4()
                row = await attempts.reserve(ReserveSpec(id=uuid4(), source=DispatchSource('render', job), game_id=game, binding_id=UUID(str(binding.id)),
                    epoch=binding.epoch, attempt_no=1, config_hash=binding.config_hash, caps_hash=json_hash(binding.caps), payload_hash='b' * 64,
                    source_expires_at=expires, worker_id='test', lease_nonce=nonce, reserved_at=self.now, lease_until=self.now + timedelta(seconds=30),
                    network_deadline=self.now + timedelta(seconds=12), reserved_input_units=tokens // 2, reserved_output_tokens=tokens // 2, quota_debits=debits))
                self.assertTrue(await attempts.authorize_send(row.id, nonce, self.now))
                good = status == 'succeeded'
                self.assertTrue(await attempts.finish(row.id, nonce, now=self.now, status=status, error_code=None if good else 'timeout',
                    response_hash='c' * 64 if good else None, usage={'input_tokens': 5, 'output_tokens': 5} if good else None))

    async def finish(self, game):
        async with self.db.transaction() as session:
            await session.execute(update(NightGameSealed).where(NightGameSealed.game_id == game).values(lifecycle='finished'))
            await session.execute(update(Game).where(Game.id == game).values(status='finished'))

    async def test_paid_in_the_lobby_the_start_gives_the_host_and_the_end_closes_the_account(self):
        game, _, command = await self.ready_lobby()
        purchase = await self.open(game)
        self.assertEqual(await self.open(game), purchase)   # the button twice is one invoice
        await self.refused('price_changed', self.open(game, stars=90))
        await self.refused('not_found', self.open(game, account=self.accounts[1]))   # before the start only the host of the room pays
        self.assertEqual(await self.pay(purchase, 'charge-1'), ('paid', None))
        self.assertEqual(await self.record(purchase, 'charge-1'), ('paid', None))   # Telegram repeats itself
        self.assertEqual(await self.settle(purchase), 'paid')   # nothing to do before the start
        await self.refused('already_bought', self.open(game))
        _, started = await self.start('authored', game=game, start_command=command)   # an old screen does not lose the purchase
        self.assertEqual(started['status'], 'ai')
        row, binding = await self.host(game)
        self.assertEqual((binding.granted_by_subject, binding.mode, binding.caps['total_requests'], narrator_owner(row, binding)),
                         (PURCHASE + str(purchase), 'admin', 700, None))
        await self.answered(game)
        self.assertEqual(await self.settle(purchase), 'active')
        await self.finish(game)
        self.assertEqual(await self.settle(purchase), 'done')
        self.assertIsNone(await self.settle(purchase))
        async with self.db.transaction() as session:
            self.assertEqual([row.id for row in await payments_of(session, PAYER)][:1], [purchase])

    async def test_the_bought_host_outlives_the_one_who_began_the_case(self):
        game, _, command = await self.ready_lobby()
        await self.pay(await self.open(game))
        await self.start('bought', game=game, start_command=command)
        async with self.db.transaction() as session:
            await session.execute(update(GamePlayer).where(GamePlayer.game_id == game, GamePlayer.account_id == self.owner).values(status='left'))
        cleaned = await self.call('cleanup_game', operator=self.admin, game_id=game, client_request_id=uuid4().hex)
        self.assertEqual(cleaned['result']['closed_bindings'], 0)
        async with self.db.transaction() as session:
            row = await session.get(NightAIGameControl, game)
            speaker = await self.ai(session)._voice_account(row, await session.get(NightAIBinding, row.current_binding_id))
        self.assertIn(speaker, set(self.accounts) - {self.owner})

    async def test_any_player_buys_during_the_case_and_the_worker_gives_the_host(self):
        game, _ = await self.start('authored')
        purchase = await self.open(game, account=self.accounts[1])
        await self.pay(purchase)
        await NightPurchaseKeeper(self.db, self.ai).run_once()   # the pass of the worker itself
        self.assertEqual((await self.row(purchase)).status, 'active')
        self.assertEqual((await self.host(game))[1].granted_by_subject, PURCHASE + str(purchase))
        await self.refused('narrator_taken', self.call('stage_or_activate_byok', account_id=self.accounts[2], game_id=game, expected_epoch=2,
            settings=self.settings, secret=b'synthetic-guest', client_request_id=uuid4().hex))

    async def test_a_bought_host_comes_back_with_what_is_left_of_the_answers(self):
        game, _, command = await self.ready_lobby()
        offer = await self.save_offer(self.offer, max_requests=50)
        await self.pay(await self.open(game, offer=offer))
        await self.start('bought', game=game, start_command=command)
        await self.answered(game, 2)
        await self.call('use_authored', account_id=self.owner, game_id=game, expected_epoch=1, client_request_id=uuid4().hex)
        self.assertIsNone((await self.host(game))[1])
        back = await self.buy('resume', account_id=self.owner, game_id=game, expected_epoch=2)
        self.assertEqual((back['status'], (await self.host(game))[1].caps['total_requests']), ('ai', 48))
        async with self.db.transaction() as session:
            seen = await NightCasePurchases(self.ai(session)).of_game(game, self.owner)
        self.assertEqual((seen['answers_left'], seen['mine'], seen['status']), (48, True, 'active'))

    async def test_two_payments_for_one_party_leave_one_and_return_the_other(self):
        game, _ = await self.start('authored')
        first, second = [await self.open(game, account=who) for who in self.accounts[1:3]]
        outcomes = await asyncio.gather(self.record(first), self.record(second))   # both passed the question of Telegram
        self.assertEqual(sorted(outcomes, key=str), [('paid', None), ('refund_due', 'twice')])
        paid = first if outcomes[0][0] == 'paid' else second
        self.assertEqual(await self.record(paid), ('refund_due', 'twice'))   # one invoice paid from two phones
        self.assertEqual(await self.pay(paid), 'stale')
        async with self.db.transaction() as session:
            due = await refunds_due(session)
            mine = [row for row in due if row.game_id == game]
            self.assertEqual(len(mine), 2)
            for row in mine:
                self.assertTrue(await refund_done(session, row.id, self.now))
                self.assertFalse(await refund_done(session, row.id, self.now))
        async with self.db.transaction() as session:
            self.assertEqual(await session.scalar(select(func.count()).select_from(NightAIPurchase).where(
                NightAIPurchase.game_id == game, NightAIPurchase.status == 'refunded')), 2)

    async def test_money_comes_back_when_the_case_did_not_begin_or_the_host_said_nothing(self):
        waiting, _, _ = await self.ready_lobby()
        purchase = await self.open(waiting)
        await self.pay(purchase)
        self.now += timedelta(days=3)
        await self.settle(purchase)
        self.assertEqual(((await self.row(purchase)).status, (await self.row(purchase)).reason), ('refund_due', 'not_started'))

    async def test_a_silent_host_is_refunded_at_the_end(self):
        game, _, command = await self.ready_lobby()
        purchase = await self.open(game)
        await self.pay(purchase)
        await self.start('bought', game=game, start_command=command)
        await self.answered(game, status='failed')
        await self.finish(game)
        await self.settle(purchase)
        self.assertEqual((await self.row(purchase)).reason, 'never_spoke')

    async def test_a_host_whose_key_is_refused_is_refunded_at_once(self):
        game, _, command = await self.ready_lobby()
        purchase = await self.open(game)
        await self.pay(purchase)
        await self.start('bought', game=game, start_command=command)
        async with self.db.transaction() as session:
            (await session.get(NightAIBinding, (await session.get(NightAIPurchase, purchase)).binding_id)).health = 'auth_error'
        await self.settle(purchase)
        self.assertEqual((await self.row(purchase)).reason, 'never_spoke')
        self.assertIsNone((await self.host(game))[1])   # the case goes on with the authored text

    async def test_a_profile_switched_off_after_the_payment_does_not_stop_the_start(self):
        game, _, command = await self.ready_lobby()
        purchase = await self.open(game)
        await self.pay(purchase)
        await self.call('set_profile_enabled', operator=self.admin, profile_id=self.profile_id, enabled=False, client_request_id=uuid4().hex)
        _, started = await self.start('bought', game=game, start_command=command)
        self.assertEqual((started['status'], (await self.row(purchase)).reason), ('authored', 'unavailable'))

    async def test_the_buyer_may_think_again_before_the_start_and_the_start_waits_for_a_payment(self):
        game, _, command = await self.ready_lobby()
        purchase = await self.open(game)
        await self.refused('purchase_missing', self.start('bought', game=game, start_command=command))
        await self.pay(purchase)
        await self.buy('cancel', account_id=self.owner, game_id=game)
        await self.buy('cancel', account_id=self.owner, game_id=game)
        self.assertEqual(((await self.row(purchase)).status, (await self.row(purchase)).reason), ('refund_due', 'cancelled'))
        _, started = await self.start('authored', game=game, start_command=command)
        self.assertEqual(started['status'], 'authored')

    async def test_an_offer_off_sale_or_an_old_invoice_takes_no_money(self):
        game, _, _ = await self.ready_lobby()
        purchase = await self.open(game)
        await self.save_offer(self.offer, enabled=False)
        self.assertEqual(await self.pay(purchase), 'off_sale')
        await self.refused('off_sale', self.open(game))
        self.assertNotIn(str(self.offer), [row['id'] for row in (await self.buy('offers', account_id=self.owner))['items']])
        await self.save_offer(self.offer)
        self.now += timedelta(hours=12)
        self.assertEqual(await self.pay(purchase), 'stale')
        self.assertIsNone(await self.record(uuid4()))   # a payment nobody asked for is not invented

    async def test_the_operator_returns_the_money_and_sees_what_was_done_for_it(self):
        game, _, command = await self.ready_lobby()
        purchase = await self.open(game)
        await self.pay(purchase)
        await self.start('bought', game=game, start_command=command)
        await self.answered(game, 1)
        listed = next(row for row in (await self.buy('admin_purchases', operator=self.admin))['items'] if row['id'] == str(purchase))
        self.assertEqual((listed['requests'], listed['answers'], listed['stars'], listed['status']), (1, 1, 100, 'active'))
        for _ in range(2):
            self.assertEqual((await self.buy('refund', operator=self.admin, purchase_id=purchase))['status'], 'refund_due')
        self.assertIsNone((await self.host(game))[1])
        await self.refused('invalid_config', self.save_offer(self.offer, stars=0))


if __name__ == '__main__':
    unittest.main()
