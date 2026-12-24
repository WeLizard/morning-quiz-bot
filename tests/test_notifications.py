import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import select
from telegram.error import BadRequest, Forbidden, RetryAfter, TelegramError

from handlers.mafia_handlers import MafiaHandlers
from storage.models import Chat, NotificationOutbox
from storage.notifications import NotificationQueue
from tests.local_database import isolated_database
from tests.test_postgres_members import pg_env


def _lobby():
    return {
        'status': 'day',
        'revision': 4,
        'round': 1,
        'players': [{'name': 'Player', 'ready': True, 'alive': True}],
        'can_start': False,
        'can_advance': False,
    }


def test_notification_outbox_deduplicates_claims_and_completes(pg_env):
    async def run():
        async with isolated_database(pg_env) as (database, _):
            async with database.transaction() as session:
                first = await NotificationQueue.enqueue_in(
                    session, kind='mafia.phase', dedupe_key='phase:one',
                    payload={'lobby': _lobby()}, chat_id=-100,
                )
                duplicate = await NotificationQueue.enqueue_in(
                    session, kind='mafia.phase', dedupe_key='phase:one',
                    payload={'lobby': _lobby()}, chat_id=-100,
                )
                await NotificationQueue.enqueue_in(
                    session, kind='future.mode', dedupe_key='future:one',
                    payload={'event': 'ready'}, chat_id=-100,
                )
            assert first is True and duplicate is False

            queue = NotificationQueue(database)

            async def claim(worker):
                return await queue.claim(worker, kinds={'mafia.phase'})

            claims = await asyncio.gather(claim('worker:a'), claim('worker:b'))
            claimed = [item for item in claims if item is not None]
            assert len(claimed) == 1
            item = claimed[0]
            worker = 'worker:a' if claims[0] else 'worker:b'
            assert item['attempts'] == 1 and item['kind'] == 'mafia.phase'
            assert await queue.delivered(item['id'], worker, claim_version=item['claim_version']) is True
            assert await queue.claim('worker:c', kinds={'mafia.phase'}) is None

            async with database.transaction() as session:
                rows = (await session.scalars(
                    select(NotificationOutbox).order_by(NotificationOutbox.kind)
                )).all()
                assert [(row.kind, row.status) for row in rows] == [
                    ('future.mode', 'pending'), ('mafia.phase', 'delivered')
                ]

    asyncio.run(run())


@pytest.mark.parametrize('completion', ['delivered', 'retry_after', 'uncertain'])
def test_old_claim_cannot_complete_new_attempt_with_same_worker_id(pg_env, completion):
    async def run():
        async with isolated_database(pg_env) as (database, _):
            async with database.transaction() as session:
                await NotificationQueue.enqueue_in(
                    session, kind='test', dedupe_key='fenced-claim', payload={},
                )
            queue = NotificationQueue(database)
            old = await queue.claim('constant-worker')
            assert old['claim_version'] == 1
            assert await queue.retry_after(
                old['id'], 'constant-worker', 0, claim_version=old['claim_version'],
            )
            current = await queue.claim('constant-worker')
            assert current['id'] == old['id']
            assert current['claim_version'] == 3 and current['attempts'] == 2
            async with database.transaction() as session:
                row = await session.get(NotificationOutbox, current['id'])
                before = (row.status, row.version, row.attempts, row.claimed_by,
                          row.claimed_at, row.available_at, row.delivered_at, row.last_error)
            args = {'delivered': (), 'retry_after': (3600,), 'uncertain': ('LateError',)}
            assert not await getattr(queue, completion)(
                old['id'], 'constant-worker', *args[completion],
                claim_version=old['claim_version'],
            )
            async with database.transaction() as session:
                row = await session.get(NotificationOutbox, current['id'])
                assert (row.status, row.version, row.attempts, row.claimed_by,
                        row.claimed_at, row.available_at, row.delivered_at, row.last_error) == before
            assert await getattr(queue, completion)(
                current['id'], 'constant-worker', *args[completion],
                claim_version=current['claim_version'],
            )
            assert not await getattr(queue, completion)(
                current['id'], 'constant-worker', *args[completion],
                claim_version=current['claim_version'],
            )
            async with database.transaction() as session:
                row = await session.get(NotificationOutbox, current['id'])
                assert row.version == 4
                assert row.status == {'delivered': 'delivered', 'retry_after': 'pending',
                                      'uncertain': 'uncertain'}[completion]
    asyncio.run(run())


def test_telegram_delivery_distinguishes_retry_after_from_uncertain_failure(pg_env):
    async def run():
        async with isolated_database(pg_env) as (database, _):
            async with database.transaction() as session:
                await NotificationQueue.enqueue_in(
                    session, kind='mafia.phase', dedupe_key='phase:retry',
                    payload={'lobby': _lobby()}, chat_id=-101,
                )
            retry_bot = SimpleNamespace(
                username='MorningQuizTestBot',
                send_message=AsyncMock(side_effect=RetryAfter(5)),
            )
            await MafiaHandlers(database)._deliver_notifications(SimpleNamespace(bot=retry_bot))
            async with database.transaction() as session:
                row = await session.scalar(select(NotificationOutbox))
                assert row.status == 'pending' and row.attempts == 1
                assert row.last_error == 'RetryAfter'

            async with database.transaction() as session:
                row = await session.scalar(select(NotificationOutbox))
                # Explicitly make the synthetic retry due without sleeping.
                from datetime import datetime, timezone
                row.available_at = datetime.now(timezone.utc)
            failed_bot = SimpleNamespace(
                username='MorningQuizTestBot',
                send_message=AsyncMock(side_effect=TelegramError('connection lost')),
            )
            await MafiaHandlers(database)._deliver_notifications(SimpleNamespace(bot=failed_bot))
            async with database.transaction() as session:
                row = await session.scalar(select(NotificationOutbox))
                assert row.status == 'uncertain' and row.attempts == 2
                assert row.last_error == 'TelegramError'

    asyncio.run(run())


@pytest.mark.parametrize('error, note, gone', [
    (BadRequest('Chat not found'), 'BadRequest: Chat not found', True),
    (Forbidden('bot was kicked from the group chat'), 'Forbidden: bot was kicked from the group chat', True),
    (BadRequest('Message is too long'), 'BadRequest: Message is too long', False),
])
def test_explicit_refusal_is_rejected_with_its_reason_and_retires_a_lost_group(pg_env, error, note, gone):
    async def run():
        async with isolated_database(pg_env) as (database, _):
            async with database.transaction() as session:
                session.add(Chat(id=-103, type='group', title='Group'))
                await session.flush()
                await NotificationQueue.enqueue_in(session, kind='mafia.phase', dedupe_key='phase:refused',
                                                   payload={'lobby': _lobby()}, chat_id=-103)
            bot = SimpleNamespace(username='MorningQuizTestBot', send_message=AsyncMock(side_effect=error))
            await MafiaHandlers(database)._deliver_notifications(SimpleNamespace(bot=bot))
            await MafiaHandlers(database)._deliver_notifications(SimpleNamespace(bot=bot))
            bot.send_message.assert_awaited_once()
            async with database.transaction() as session:
                row = await session.scalar(select(NotificationOutbox))
                assert (row.status, row.last_error) == ('rejected', note)
                assert (await session.get(Chat, -103)).is_active is not gone
    asyncio.run(run())


def test_schedule_rests_a_week_after_a_private_chat_refused_and_wakes_on_delivery(pg_env):
    from datetime import datetime, timedelta, timezone
    from storage.schedule_source import ScheduleSource

    async def run():
        async with isolated_database(pg_env) as (database, _):
            now = datetime.now(timezone.utc)

            def row(chat_id, name, status, ago, error=None):
                return NotificationOutbox(id=name, kind='classic.question', dedupe_key=name, chat_id=chat_id, payload={},
                                          status=status, last_error=error, claimed_at=now - ago)
            async with database.transaction() as session:
                session.add_all([Chat(id=n, type='private', title='Player') for n in (1, 2, 3, 4)])
                await session.flush()
                blocked = 'Forbidden: bot was blocked by the user'
                session.add_all([
                    row(1, 'one', 'delivered', timedelta(days=2)), row(1, 'two', 'rejected', timedelta(days=1), blocked),
                    row(2, 'three', 'rejected', timedelta(days=2), blocked), row(2, 'four', 'delivered', timedelta(days=1)),
                    row(3, 'five', 'rejected', timedelta(days=8), blocked),
                    row(4, 'six', 'rejected', timedelta(days=1), 'BadRequest: Message is too long')])
            states = await ScheduleSource(database, SimpleNamespace(default_chat_settings={}, daily_quiz_defaults={})).read()
            assert {chat_id: state.active for chat_id, state in states.items()} == {1: False, 2: True, 3: True, 4: True}
            async with database.transaction() as session:   # the Mini App still opens for the player who blocked the bot
                assert (await session.get(Chat, 1)).is_active is True
    asyncio.run(run())


@pytest.mark.parametrize('flag, enabled', [(None, True), ('1', True), ('0', False)])
def test_farm_request_delivery_flag_filters_before_claim(monkeypatch, flag, enabled):
    if flag is None:
        monkeypatch.delenv('MQB_FARM_REQUEST_DELIVERY_ENABLED', raising=False)
    else:
        monkeypatch.setenv('MQB_FARM_REQUEST_DELIVERY_ENABLED', flag)
    claim = AsyncMock(return_value=None)
    monkeypatch.setattr(NotificationQueue, 'claim', claim)
    bot = SimpleNamespace(send_message=AsyncMock())
    asyncio.run(MafiaHandlers(object())._deliver_notifications(SimpleNamespace(bot=bot)))
    claim.assert_awaited_once()
    expected = {'mafia.phase', 'classic.question', 'classic.finished',
                'photo.question', 'photo.hint', 'photo.feedback', 'photo.result',
                'photo.finished', 'problem_report.text', 'problem_report.images',
                'mafia.room_phase', 'night_case.nudge', 'night_case.group', 'night_case.survey'}
    if enabled:
        expected.add('farm.request')
    assert claim.await_args.kwargs['kinds'] == expected
    bot.send_message.assert_not_awaited()


def test_paused_farm_requests_stay_untouched_while_other_notifications_deliver(pg_env, monkeypatch):
    monkeypatch.setenv('MQB_FARM_REQUEST_DELIVERY_ENABLED', '0')

    async def run():
        async with isolated_database(pg_env) as (database, _):
            async with database.transaction() as session:
                # Deliberately lacks farm delivery payload: it must never reach that handler.
                await NotificationQueue.enqueue_in(
                    session, kind='farm.request', dedupe_key='farm:paused',
                    payload={'event': 'request'}, chat_id=-102,
                )
                await NotificationQueue.enqueue_in(
                    session, kind='mafia.phase', dedupe_key='phase:unpaused',
                    payload={'lobby': _lobby()}, chat_id=-103,
                )
            async with database.transaction() as session:
                row = await session.scalar(select(NotificationOutbox).where(NotificationOutbox.kind == 'farm.request'))
                before = {column.name: getattr(row, column.name) for column in NotificationOutbox.__table__.columns}
            bot = SimpleNamespace(username='MorningQuizTestBot', send_message=AsyncMock())
            await MafiaHandlers(database)._deliver_notifications(SimpleNamespace(bot=bot))
            bot.send_message.assert_awaited_once()
            assert bot.send_message.await_args.args[0] == -103
            async with database.transaction() as session:
                row = await session.scalar(select(NotificationOutbox).where(NotificationOutbox.kind == 'farm.request'))
                after = {column.name: getattr(row, column.name) for column in NotificationOutbox.__table__.columns}
                assert after == before
                assert row.status == 'pending' and row.attempts == 0 and row.claimed_at is None
                other = await session.scalar(select(NotificationOutbox).where(NotificationOutbox.kind == 'mafia.phase'))
                assert other.status == 'delivered' and other.attempts == 1

    asyncio.run(run())
