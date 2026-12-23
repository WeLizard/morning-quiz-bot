from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from .bot_handover import waiting_chats_in
from .models import Chat, NotificationOutbox, User, SystemState
from .schedule_plan import build_schedule_plan


REFUSED_PAUSE = timedelta(days=7)


async def refused_chats_in(session, *, now=None):
    """Private chats whose last message Telegram refused as unreachable (the player blocked the bot): one try a week.

    A group has ``Chat.is_active`` for this. A private chat keeps it: the Mini App opens by the same flag, and a player
    who blocked the bot still plays there. Any delivered message ends the pause by itself.
    """
    since = (now or datetime.now(timezone.utc)) - REFUSED_PAUSE
    last = (select(NotificationOutbox.chat_id, NotificationOutbox.status, NotificationOutbox.last_error)
            .where(NotificationOutbox.chat_id > 0, NotificationOutbox.claimed_at > since,
                   NotificationOutbox.status.in_(('delivered', 'rejected')))
            .order_by(NotificationOutbox.chat_id, NotificationOutbox.claimed_at.desc())
            .distinct(NotificationOutbox.chat_id))
    return {chat_id for chat_id, status, error in (await session.execute(last)).all()
            if status == 'rejected' and ((error or '').startswith('Forbidden') or 'chat not found' in (error or '').lower())}


@dataclass
class ScheduleState:
    values: dict
    revision: int
    active: bool


class ScheduleSource:
    def __init__(self, database, config):
        self.database, self.config = database, config

    async def read(self, chat_id=None):
        statement = select(Chat.id, Chat.settings, Chat.settings_revision, Chat.is_active, Chat.bot_blocked,
                           User.bot_blocked).outerjoin(User, User.id == Chat.id)
        if chat_id is not None:
            statement = statement.where(Chat.id == int(chat_id))
        async with self.database.transaction() as session:
            rows = (await session.execute(statement)).all()
            control = await session.get(SystemState, 'maintenance_status')
            maintenance = bool(control and control.payload.get('maintenance_mode'))
            # Chats the old bot still serves: no scheduled pushes from here until they are released.
            waiting = await waiting_chats_in(session)
            refused = await refused_chats_in(session)
        return {cid: ScheduleState(deepcopy(values or {}), revision,
                                   active and not blocked and not private_blocked and not maintenance
                                   and cid not in waiting and cid not in refused)
                for cid, values, revision, active, blocked, private_blocked in rows}

    def plan(self, state, kind):
        if state is None or not state.active:
            return build_schedule_plan({}, kind)
        return build_schedule_plan(state.values, kind, defaults=self.config.default_chat_settings,
                                   daily_defaults=self.config.daily_quiz_defaults)

    async def is_current(self, chat_id, kind, token):
        if not token:
            return False
        state = (await self.read(chat_id)).get(int(chat_id))
        plan = self.plan(state, kind)
        return bool(plan.times) and plan.token == token
