"""«Ночной город»: the live talk in the Telegram groups of a company.

The bot does not know the case. It hands over what a player said to the host or a hero (``hear``), the game worker puts the
line into the party's own talk (``NightCaseTalk.post_talk``) and the answer goes back through the notification outbox
(``NightGroupTalk``). A message that is not addressed to the game is neither stored nor sent anywhere.

Every group hears what the whole table hears: answers to what was asked in that group, the host's opening of new hours, its
call to a table that went quiet and the scene of a find laid before everybody. Roles, secrets, whispers and finds a player keeps never come here: the talk
itself has none of them.
"""
from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import logging

from sqlalchemy import String, and_, cast, exists, func, or_, select
from sqlalchemy.dialects.postgresql import insert

from application.night_case import NightCaseError, historical_aliases
from application.night_case_nudges import GROUP_KIND, after_quiet_hours
from application.night_case_talk import LATE, REPLY_WAITS, NightCaseTalk, stands_alone
from application.room_group import KIND as GROUP_LINK
from domain.night_case_delivery_state import normalize_say_text
from domain.night_case_talk import HOST, MAX_LINE, addressed
from domain.night_case_talk_limits import words_and_note
from storage.admin_actions import operation_fence
from storage.games import GameRepository
from storage.models import (Game, GamePlayer, NightGameSealed, NightGroupMessage, NightRenderJob, NightRendering, NightTalkLine,
    NightTalkTable, NotificationOutbox, Room, RoomTransport)
from storage.notifications import NotificationQueue

logger = logging.getLogger(__name__)
POLL = 0.7                                  # seconds: a person in the group looks at the chat and waits
HEARD_IN_TIME = timedelta(minutes=2)        # an older question was asked while the game was down: nobody waits for it
STILL_NEWS = REPLY_WAITS + LATE + timedelta(minutes=2)
NOTICES = {
    'window_closed': 'Часы игры сейчас закрыты, в доме разошлись по комнатам. Спроси, когда откроется новое окно.',
    'rate_limited': 'Столько вопросов сразу в доме не слышат. Подожди минуту и спроси снова.',
    'silent': 'Герои сегодня больше не отвечают. Ходить и говорить между собой можно в деле.',
    'late': 'Вопрос потерялся: игра была недоступна. Спроси ещё раз.',
    'failed': 'Этот вопрос не дошёл. Спроси ещё раз или загляни в дело.',
}


@dataclass(frozen=True)
class Table:
    """The running party of the group's company. ``voices`` is empty when it plays without an AI host."""
    game_id: str
    room_id: str
    voices: tuple

    @property
    def called(self) -> dict[str, str]:
        return {word: voice['id'] for voice in self.voices for word in voice['called']}

    def title(self, voice: str) -> str | None:
        return next((row['title'] for row in self.voices if row['id'] == voice), None)


@dataclass(frozen=True)
class Heard:
    """What the bot does next: heard, over (the party has ended), gone (the hero left), stranger (not a player), unfit."""
    status: str
    title: str | None = None
    room_id: str | None = None


async def table_of(session, chat_id: int) -> Table | None:
    """The running party of the company this group is linked to, or None."""
    row = (await session.execute(select(Game.id, Game.room_id, NightTalkTable.voices)
        .join(RoomTransport, and_(RoomTransport.room_id == Game.room_id, RoomTransport.kind == GROUP_LINK))
        .join(NightGameSealed, NightGameSealed.game_id == Game.id)
        .outerjoin(NightTalkTable, NightTalkTable.game_id == Game.id)
        .where(RoomTransport.external_id == str(chat_id), NightGameSealed.lifecycle == 'running', Game.is_current))).first()
    return None if row is None else Table(row[0], row[1], tuple(row[2] or ()))


async def plays(session, game_id: str, user_id: int) -> bool:
    account = await GameRepository(session).existing_account_for_telegram_user(user_id)
    return account is not None and await session.scalar(select(exists().where(GamePlayer.game_id == game_id,
        GamePlayer.status != 'departed', GamePlayer.account_id.in_(await historical_aliases(session, account))))) is True


async def hear(session, *, chat_id: int, message_id: int, user_id: int, text: str, now: datetime,
               reply_to: int | None = None, mentioned: bool = False) -> Heard | None:
    """One group message. None: it is not for the game (or was already heard), and nothing of it is kept.

    A message is for the game when it calls the host or a hero («Доктор, …»), answers a message of the game or mentions
    the bot. A word that calls somebody wins over the message it answers."""
    ours = await session.get(NightGroupMessage, (chat_id, reply_to)) if reply_to is not None else None
    if ours is not None and ours.status != 'ours':
        ours = None
    table = await table_of(session, chat_id)
    if table is None or not table.voices:
        return Heard('over') if ours is not None else None
    to = addressed(text, table.called, opening=False)
    if to is None and ours is not None:
        if ours.game_id != table.game_id:
            return Heard('over', room_id=table.room_id)
        to = ours.voice
    if to is None:
        if not mentioned:
            return None
        to = HOST
    title = table.title(to)
    if title is None:
        return Heard('gone', room_id=table.room_id)
    if not await plays(session, table.game_id, user_id):
        return Heard('stranger', title, table.room_id)
    try:
        text = normalize_say_text(text).strip()
    except ValueError:
        return Heard('unfit', title, table.room_id)
    if len(text) > MAX_LINE or len(text.encode()) > 2048:
        return Heard('unfit', title, table.room_id)
    kept = await session.scalar(insert(NightGroupMessage).values(chat_id=chat_id, message_id=message_id, game_id=table.game_id,
        status='new', voice=to, user_id=user_id, text=text, created_at=now).on_conflict_do_nothing().returning(NightGroupMessage.message_id))
    return Heard('heard', title, table.room_id) if kept is not None else None


async def sent(session, *, chat_id: int, message_id: int, game_id: str, voice: str, now: datetime) -> None:
    """The bot has put a message of the game into the group: an answer to it is an answer to this voice."""
    await session.execute(insert(NightGroupMessage).values(chat_id=chat_id, message_id=message_id, game_id=game_id,
        status='ours', voice=voice, created_at=now).on_conflict_do_nothing())


def _utc_now():
    return datetime.now(timezone.utc)


class NightGroupTalk:
    """The game worker's side: carries the players' words from the group into the talk and the answers back."""

    def __init__(self, database, service_factory, *, clock=_utc_now, batch_size=10):
        self.database, self.service_factory, self.clock, self.batch_size = database, service_factory, clock, batch_size

    async def run_once(self) -> dict:
        return {'heard': await self.listen(), 'told': await self.tell()}

    async def run_forever(self, stopping: asyncio.Event, *, interval=POLL):
        while not stopping.is_set():
            try:
                await self.run_once()
            except asyncio.CancelledError:
                raise
            except Exception as error:
                logger.warning('Night group talk pass failed (%s); will retry after the interval', type(error).__name__)
            try:
                await asyncio.wait_for(stopping.wait(), timeout=interval)
            except TimeoutError:
                pass

    # --- from the group ----------------------------------------------------

    async def listen(self) -> int:
        async with self.database.transaction() as session:
            waiting = (await session.execute(select(NightGroupMessage.chat_id, NightGroupMessage.message_id)
                .where(NightGroupMessage.status == 'new')
                .order_by(NightGroupMessage.created_at, NightGroupMessage.message_id).limit(self.batch_size))).all()
        for key in waiting:
            try:
                async with self.database.transaction() as session:
                    await self._hear_one(session, tuple(key))
            except asyncio.CancelledError:
                raise
            except Exception as error:   # one bad message must not deafen the game to the others
                logger.warning('Night group message failed: %s', type(error).__name__)
                async with self.database.transaction() as session:
                    await self._close(session, tuple(key), 'failed')
        return len(waiting)

    @staticmethod
    async def _taken(session, key):
        return await session.scalar(select(NightGroupMessage).where(NightGroupMessage.chat_id == key[0],
            NightGroupMessage.message_id == key[1], NightGroupMessage.status == 'new').with_for_update(skip_locked=True))

    async def _hear_one(self, session, key) -> None:
        await operation_fence(session)   # before any row lock, as the talk itself does
        row = await self._taken(session, key)
        if row is None:
            return
        if row.created_at < self.clock() - HEARD_IN_TIME:
            return await self._finish(session, row, 'late')
        account = await GameRepository(session).existing_account_for_telegram_user(row.user_id)
        if account is None:
            return await self._finish(session, row, 'failed')
        command = f'tg:{row.chat_id}:{row.message_id}'
        try:
            await NightCaseTalk(session, self.service_factory(session)).post_talk(account_id=account, game_id=row.game_id,
                command={'command_id': command, 'text': row.text, 'to': row.voice, 'shown': None})
        except NightCaseError as error:
            return await self._finish(session, row, error.code)
        line = await session.scalar(select(NightTalkLine.id).where(NightTalkLine.game_id == row.game_id,
            NightTalkLine.sender_account_id == account, NightTalkLine.command_id == command))
        answered = await session.scalar(select(exists().where(NightTalkLine.game_id == row.game_id, NightTalkLine.reply_to == line)))
        row.line_id = line
        await self._finish(session, row, None if answered else 'silent')

    async def _close(self, session, key, notice) -> None:
        row = await self._taken(session, key)
        if row is not None:
            await self._finish(session, row, notice)

    async def _finish(self, session, row, notice) -> None:
        """The words leave the table of messages; a refusal is told to the person who asked."""
        row.status, row.text, row.user_id = 'done', None, None
        await session.flush()
        if notice is None:
            return
        now = self.clock()
        room_id = await session.scalar(select(Game.room_id).where(Game.id == row.game_id))
        await NotificationQueue.enqueue_in(session, kind=GROUP_KIND, dedupe_key=f'night:{row.game_id}:unheard:{row.chat_id}:{row.message_id}',
            payload={'event': 'notice', 'game_id': row.game_id, 'room_id': room_id, 'text': NOTICES.get(notice, NOTICES['failed']),
                     'voice': HOST, 'reply_to': row.message_id, 'until': (now + STILL_NEWS).isoformat()},
            game_id=row.game_id, chat_id=row.chat_id, user_id=None, available_at=now)

    # --- to the group ------------------------------------------------------

    async def tell(self) -> int:
        """Queue every new word of the host and the heroes that belongs to a group. Each goes out once to each group."""
        now, told = self.clock(), 0
        async with self.database.transaction() as session:
            key = func.concat('night:', NightTalkLine.game_id, ':say:', NightTalkLine.id, ':', RoomTransport.external_id)
            rows = (await session.execute(select(NightTalkLine, NightRenderJob, NightRendering, NightTalkTable, Room.id, Room.title,
                    RoomTransport.external_id, NightGroupMessage.message_id)
                .join(NightRenderJob, NightRenderJob.job_id == NightTalkLine.job_id)
                .join(NightTalkTable, NightTalkTable.game_id == NightTalkLine.game_id)
                .join(NightGameSealed, NightGameSealed.game_id == NightTalkLine.game_id)
                .join(Game, Game.id == NightTalkLine.game_id).join(Room, Room.id == Game.room_id)
                .join(RoomTransport, and_(RoomTransport.room_id == Game.room_id, RoomTransport.kind == GROUP_LINK))
                .outerjoin(NightRendering, NightRendering.job_id == NightTalkLine.job_id)
                .outerjoin(NightGroupMessage, and_(NightGroupMessage.line_id == NightTalkLine.reply_to,
                    cast(NightGroupMessage.chat_id, String) == RoomTransport.external_id))
                .where(NightTalkLine.created_at > now - STILL_NEWS, NightGameSealed.lifecycle == 'running',
                    or_(NightGroupMessage.message_id.is_not(None), and_(NightTalkLine.reply_to.is_(None), or_(
                        NightRenderJob.frozen_view['opens'].as_boolean(), NightRenderJob.frozen_view['aloud'].as_boolean(),
                        NightRenderJob.frozen_view['clue'].as_string().is_not(None)))),
                    ~exists().where(NotificationOutbox.dedupe_key == key))
                .order_by(NightTalkLine.created_at, NightTalkLine.seq))).all()
            for line, job, rendering, table, room_id, room_title, chat, asked in rows:
                said = rendering is not None and rendering.source == 'ai'
                if rendering is None and now <= job.expires_at + LATE:
                    continue   # still thinking
                if asked is None and not said and not job.frozen_view['opens']:
                    continue   # a word nobody asked for is heard only when there is one
                voice = line.character_id or HOST
                title = next((row['title'] for row in table.voices if row['id'] == voice), None)
                if title is None:
                    continue
                text, note = job.fallback if rendering is None else rendering.text, None
                if job.frozen_view.get('closed'):
                    text, note = words_and_note(text)
                told += await NotificationQueue.enqueue_in(session, kind=GROUP_KIND, dedupe_key=f'night:{line.game_id}:say:{line.id}:{chat}',
                    payload={'event': 'say', 'game_id': line.game_id, 'room_id': room_id, 'room_title': (room_title or '')[:80],
                             'voice': voice, 'title': title, 'text': text, 'note': note,
                             'silent': asked is not None and not said and not stands_alone(job), 'act': said and 'act' in rendering.catalog_ids,
                             'opens': asked is None and job.frozen_view['opens'], 'window_idx': line.window_idx, 'reply_to': asked,
                             'until': (now + STILL_NEWS if asked is not None else self._morning(now, table) + timedelta(hours=1)).isoformat()},
                    game_id=line.game_id, chat_id=int(chat), user_id=None,
                    available_at=now if asked is not None else self._morning(now, table))
        return told

    @staticmethod
    def _morning(now, table):
        """Nobody asked for these words: at night they wait, like the summaries of the case."""
        return after_quiet_hours(now, table.quiet)
