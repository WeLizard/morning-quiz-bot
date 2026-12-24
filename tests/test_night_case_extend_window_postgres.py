"""An operator gives a running case more time in its open window (scripts/extend_night_window.py): the window ends later,
the old timer is void, the next window opens at the new end, and nothing a player did is touched."""
import unittest
from datetime import datetime, timedelta
from uuid import uuid4

from sqlalchemy import select

from application.night_case import NightCaseError, OperatorPrincipal
from domain.night_case_engine import _due
from storage.models import GameDeadline, NightEvent, NightGameSealed, NotificationOutbox
from tests import test_night_case_application as base
from tests import test_night_case_nudges_postgres as reminders


def at(value):
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


class NightCaseExtendWindowPostgresTests(unittest.IsolatedAsyncioTestCase):
    service = base.NightApplicationPostgresTests.service
    lobby_command = base.NightApplicationPostgresTests.lobby_command
    lobby = base.NightApplicationPostgresTests.lobby
    ready_lobby = base.NightApplicationPostgresTests.ready_lobby
    running = base.NightApplicationPostgresTests.running
    player_command = base.NightApplicationPostgresTests.player_command
    tick = reminders.NightCaseNudgePostgresTests.tick
    asyncSetUp = base.NightApplicationPostgresTests.asyncSetUp
    asyncTearDown = base.NightApplicationPostgresTests.asyncTearDown

    async def state(self, game):
        async with self.db.transaction() as session:
            sealed = await session.get(NightGameSealed, game)
            deadline = await session.scalar(select(GameDeadline).where(GameDeadline.game_id == game))
            events = len((await session.scalars(select(NightEvent).where(NightEvent.game_id == game))).all())
            reminders_sent = sum(str(game) in str(row.payload) for row in (await session.scalars(select(NotificationOutbox))).all())
            return sealed.kernel, deadline.due_at, events, reminders_sent

    async def extend(self, game, until, *, action='more-time', operator=OperatorPrincipal('owner'), reason='started before sleep'):
        async with self.db.transaction() as session:
            return await self.service(session).extend_window(operator=operator, game_id=game, action_id=action, until=until, reason=reason)

    async def refused(self, code, *args, **kwargs):
        with self.assertRaises(NightCaseError) as caught:
            await self.extend(*args, **kwargs)
        self.assertEqual(caught.exception.code, code)

    async def test_the_open_window_ends_later_and_the_game_goes_on(self):
        game, *_ = await self.running()
        before, due, events, sent = await self.state(game)
        until = at(before['clock']['closes_at']) + timedelta(minutes=30)
        self.assertEqual(due, at(before['clock']['closes_at']))
        result = await self.extend(game, until)
        after, due, events_after, sent_after = await self.state(game)
        self.assertEqual((result['closed_at'], at(result['closes_at'])), (before['clock']['closes_at'], until))
        self.assertEqual(due, until)
        self.assertEqual({key for key in after if after[key] != before[key]} - {'storage_revision', 'revision'}, {'clock'})
        self.assertEqual({key for key in after['clock'] if after['clock'][key] != before['clock'][key]}, {'closes_at', 'timer_seq'})
        self.assertEqual((events_after, sent_after), (events, sent))

        # the players see the new end, and the same action again changes nothing
        async with self.db.transaction() as session:
            view = await self.service(session).get_view(account_id=self.owner, game_id=game)
        self.assertEqual(at(view['public']['clock']['closes_at']), until)
        self.assertEqual(await self.extend(game, until), result)
        self.assertEqual((await self.state(game))[0], after)

        # the timer of the old end does nothing; the new one opens the second window
        self.now = at(before['clock']['closes_at'])
        stale = {'command_id': uuid4().hex, 'kind': 'system.tick', 'window_seq': before['clock']['window_seq'],
                 'timer_seq': before['clock']['timer_seq'], 'params': {'expected_due_at': _due(before)['at']}}
        async with self.db.transaction() as session:
            answer = await self.service(session).advance_due(game_id=game, command=stale)
        self.assertFalse(answer['receipt']['accepted'])
        self.assertEqual((await self.state(game))[0]['clock']['window_idx'], 1)
        await self.tick(game, 'tick-after-extension')
        self.assertEqual(self.now, until)
        self.assertEqual((await self.state(game))[0]['clock']['window_idx'], 2)

    async def test_refusals_change_nothing(self):
        game, *_ = await self.running()
        before = await self.state(game)
        closes = at(before[0]['clock']['closes_at'])
        await self.refused('invalid_command', game, closes)
        await self.refused('invalid_command', game, closes + timedelta(days=1, seconds=1))
        await self.refused('invalid_command', game, closes.replace(tzinfo=None) + timedelta(minutes=30))
        await self.refused('operator_required', game, closes + timedelta(minutes=30), operator='owner')
        await self.refused('operator_required', game, closes + timedelta(minutes=30), reason=' ')
        await self.refused('unavailable', str(uuid4()), closes + timedelta(minutes=30))
        self.assertEqual(await self.state(game), before)

    async def test_a_lobby_has_no_window_to_extend(self):
        game, *_ = await self.ready_lobby()
        await self.refused('game_not_running', game, self.now + timedelta(hours=1))
