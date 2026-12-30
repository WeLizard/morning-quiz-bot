"""The Telegram groups of a company: where the bot posts the open summaries of its «Ночной город» cases.

Owner decision В11 (2026-12-10): the owner of the company adds the bot to the group and links it with ``/delo``.
The bot finds the caller's companies itself (2026-12-24); ``/delo <invite code>`` names one directly. A code or a
pressed button only names the company; the link is made for its owner alone.
The group then gets public summaries (a new window, a hearing, the end of the case) and never a role,
a secret, a clue or a message. The company (``Room``), not the chat, owns its cases: the link is a
delivery address kept in ``room_transports`` as kind ``telegram_group``. A party gathers people of different
chats, so its owner may link several groups (2026-12-26); one group serves at most one company. The players need
no group at all: the bot knows their case in the private chat.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import and_, cast, delete, func, select
from sqlalchemy.dialects.postgresql import JSONB, JSONPATH

from application import room_limits
from application.rooms import RoomApplicationService, night_case_table_summary
from domain.night_case_time import moment_at
from storage.models import Game, GamePlayer, NightGameSealed, Room, RoomInvite, RoomMembership, RoomTransport, User

KIND = 'telegram_group'
COMPANIES_SHOWN = 6                 # buttons under «which company»
PARTIES_SHOWN = 3                   # running cases of one player under «you are in the game already»
CALL_SECONDS = 24 * 60 * 60         # the seat button in the group: a day, like the invitation of the app
CALL_USES = 20                      # more than a full table: somebody opens it twice from another account


class GroupLinkRefused(LookupError):
    """The link was refused; ``message`` is safe to show in the group."""

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


@dataclass(frozen=True)
class Company:
    """A company as a group may see it. ``case``: 'lobby', 'running' or None; the seats are of a lobby, the window of a running
    case; ``chats``: its groups."""
    id: str
    title: str
    owner_account_id: object
    case: str | None = None
    seated: int = 0
    needs_from: int = 0
    chats: tuple[int, ...] = ()
    game_id: str | None = None
    window: int = 0
    moment: dict | None = None          # the part of the day the running window opened in (domain/night_case_time.py)

    @property
    def waits(self) -> bool:
        """Nobody plays, and at the table sits at most the one who gathers it: such a company does not hold a group."""
        return self.case != 'running' and self.seated <= 1


# When the first window of the case opened.
_BEGAN = func.jsonb_path_query_first(NightGameSealed.kernel, cast('$.public.chronicle[*] ? (@.kind == "window").payload.opened_at', JSONPATH), type_=JSONB)


def _companies():
    """Standalone rooms with the case they are gathering or playing now; that case first, then the newest."""
    chats = (select(func.array_agg(RoomTransport.external_id)).where(RoomTransport.room_id == Room.id, RoomTransport.kind == KIND)
             .correlate(Room).scalar_subquery())
    return (select(Room, NightGameSealed.lifecycle, NightGameSealed.lobby, chats, NightGameSealed.game_id,
                   NightGameSealed.kernel['clock']['window_idx'].as_integer(), NightGameSealed.kernel['clock'], _BEGAN)
            .outerjoin(Game, and_(Game.room_id == Room.id, Game.mode == 'night_case', Game.is_current.is_(True)))
            .outerjoin(NightGameSealed, and_(NightGameSealed.game_id == Game.id,
                                             NightGameSealed.lifecycle.in_(('lobby', 'running'))))
            .where(Room.kind == 'standalone')
            .order_by(NightGameSealed.game_id.is_(None), Game.created_at.desc(), Room.created_at.desc(), Room.id))


def _company(room, lifecycle, lobby, chats, game_id, window, clock, began) -> Company:
    table = night_case_table_summary(lobby) if lifecycle == 'lobby' and lobby else {}
    return Company(room.id, room.title, room.owner_account_id, lifecycle, table.get('seated', 0), table.get('needs_from', 0),
                   tuple(sorted(map(int, chats or ()))), game_id, (window or 0) if lifecycle == 'running' else 0,
                   moment_at(began, clock['opened_at'], clock['timezone']) if lifecycle == 'running' and began and clock['opened_at'] else None)


async def own_companies(session, account_id) -> list[Company]:
    """The companies this account owns, the ones with a case under way first."""
    rows = await session.execute(_companies().where(Room.owner_account_id == account_id).limit(COMPANIES_SHOWN))
    return [_company(*row) for row in rows]


async def running_parties(session, account_id) -> list[Company]:
    """The companies in whose running case this account sits at the table, the newest case first."""
    from application.night_case import historical_aliases
    seated = select(GamePlayer.game_id).where(GamePlayer.status != 'departed',
                                              GamePlayer.account_id.in_(await historical_aliases(session, account_id)))
    rows = await session.execute(_companies().where(NightGameSealed.lifecycle == 'running', NightGameSealed.game_id.in_(seated)).limit(PARTIES_SHOWN))
    return [_company(*row) for row in rows]


async def belongs(session, account_id, room_id: str) -> bool:
    """Is this account a member of the company?"""
    return await session.scalar(select(RoomMembership.status).where(
        RoomMembership.room_id == room_id, RoomMembership.account_id == account_id)) == 'active'


async def gathering_tables(session, account_id) -> list[Company]:
    """The companies of this account, own or joined, where a case is being gathered."""
    joined = select(RoomMembership.room_id).where(RoomMembership.account_id == account_id, RoomMembership.status == 'active')
    rows = await session.execute(_companies().where(NightGameSealed.lifecycle == 'lobby', Room.id.in_(joined)).limit(PARTIES_SHOWN))
    return [_company(*row) for row in rows]


async def company_of(session, room_id: str) -> Company | None:
    row = (await session.execute(_companies().where(Room.id == room_id).limit(1))).first()
    return None if row is None else _company(*row)


async def call_to_table(session, *, account_id, company: Company, now: datetime) -> str | None:
    """An invitation for the people of the group while the case gathers, asked for by the owner; None otherwise."""
    if company.case != 'lobby' or company.owner_account_id != account_id:
        return None
    invite = await RoomApplicationService(session).create_invite(
        account_id=account_id, room_id=company.id, expires_in_seconds=CALL_SECONDS, max_uses=CALL_USES, now=now)
    return invite['invite_code']


async def group_room(session, chat_id: int) -> Room | None:
    """The company the group is linked to, or None."""
    link = await session.scalar(select(RoomTransport).where(
        RoomTransport.kind == KIND, RoomTransport.external_id == str(chat_id)))
    return None if link is None else await session.get(Room, link.room_id)


async def room_group_chats(session, room_id: str) -> list[int]:
    """The Telegram groups of a company, in the order they were linked."""
    return [int(external) for external in await session.scalars(select(RoomTransport.external_id).where(
        RoomTransport.kind == KIND, RoomTransport.room_id == room_id).order_by(RoomTransport.id))]


async def chats_of(session, account_id, room_id: str) -> dict:
    """What the owner sees in the app: the names of the groups the host writes to. ``known``: the bot can tell in Telegram that
    this account is the owner, so a new group may be linked."""
    names = [str((link or {}).get('title') or '') for link in await session.scalars(select(RoomTransport.metadata_json).where(
        RoomTransport.kind == KIND, RoomTransport.room_id == room_id).order_by(RoomTransport.id))]
    known = await session.scalar(select(User.id).where(User.account_id == account_id).limit(1))
    return {'chats': names, 'known': known is not None}


async def link_group(session, *, account_id, chat_id: int, chat_title: str, code: object, now: datetime,
                     sender_is_admin: bool) -> Room:
    """Link the group to the company the invite code names. Who may do it: ``_link``.

    A group already serving another company is relinked only by that company's owner or a group admin; a table nobody
    has come to (``Company.waits``) gives way to a case that is running.
    The caller must COMMIT when it catches ``GroupLinkRefused`` after a wrong code: the failure is counted
    in the same ledger as codes typed in the app (``room_limits``), so the command cannot be used to guess.
    """
    try:
        await room_limits.check_code_entry_allowed(session, account_id, now)
    except room_limits.RoomRateLimited as limited:
        raise GroupLinkRefused(str(limited)) from limited
    normalized = room_limits.normalize_short_code(code)
    room = None
    if normalized is not None:
        invite = await session.scalar(select(RoomInvite).where(
            RoomInvite.short_hash.in_(room_limits.short_code_hashes(normalized))).limit(1))
        if invite is not None:
            room = await session.scalar(select(Room).where(
                Room.id == invite.room_id, Room.kind == 'standalone').with_for_update())
            if room is not None and (invite.revoked_at is not None or invite.expires_at <= now):
                raise GroupLinkRefused('Код устарел. Создай новое приглашение в приложении и пришли его код.')
    if room is None:
        await room_limits.record_code_failure(session, account_id, now)
        raise GroupLinkRefused('Код не подходит. Проверь буквы и цифры.')
    return await _link(session, room, account_id=account_id, chat_id=chat_id, chat_title=chat_title,
                       sender_is_admin=sender_is_admin)


async def link_company(session, *, account_id, chat_id: int, chat_title: str, room_id: str, sender_is_admin: bool) -> Room:
    """Link the group to a company the caller picked from their own. The rules are those of ``link_group``."""
    room = await session.scalar(select(Room).where(Room.id == room_id, Room.kind == 'standalone').with_for_update())
    if room is None:
        raise GroupLinkRefused('Этой компании больше нет.')
    return await _link(session, room, account_id=account_id, chat_id=chat_id, chat_title=chat_title,
                       sender_is_admin=sender_is_admin)


async def _link(session, room: Room, *, account_id, chat_id: int, chat_title: str, sender_is_admin: bool) -> Room:
    if room.owner_account_id != account_id:
        raise GroupLinkRefused(f'Связать группу может только хозяин компании «{room.title}».')
    current = await group_room(session, chat_id)
    if (current is not None and current.id != room.id and current.owner_account_id != account_id and not sender_is_admin
            and not ((await company_of(session, current.id)).waits and (await company_of(session, room.id)).case == 'running')):
        raise GroupLinkRefused(f'Группа уже получает сводки компании «{current.title}». '
                               'Перепривязать её может админ группы или хозяин той компании.')
    await forget_group(session, chat_id)   # the other groups of the company stay
    session.add(RoomTransport(room_id=room.id, kind=KIND, external_id=str(chat_id),
                              metadata_json={'title': str(chat_title or '')[:120], 'linked_by': str(account_id)}))
    await session.flush()
    return room


async def unlink_group(session, *, account_id, chat_id: int, sender_is_admin: bool) -> Room | None:
    """Stop the summaries in this group: the company's owner or a group admin. None if nothing was linked."""
    room = await group_room(session, chat_id)
    if room is None:
        return None
    if room.owner_account_id != account_id and not sender_is_admin:
        raise GroupLinkRefused(f'Отключить сводки может хозяин компании «{room.title}» или админ группы.')
    await forget_group(session, chat_id)
    return room


async def forget_group(session, chat_id: int) -> None:
    """Drop the link of a group the bot can no longer write to (removed from it, or the group is gone)."""
    await session.execute(delete(RoomTransport).where(
        RoomTransport.kind == KIND, RoomTransport.external_id == str(chat_id)))


async def move_group(session, old_chat_id: int, new_chat_id: int) -> None:
    """A group upgraded to a supergroup gets a new chat id; the link follows it."""
    link = await session.scalar(select(RoomTransport).where(
        RoomTransport.kind == KIND, RoomTransport.external_id == str(old_chat_id)))
    if link is not None:
        link.external_id = str(new_chat_id)
        await session.flush()
