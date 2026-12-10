"""A company's Telegram group: where the bot posts the open summaries of its «Ночной город» cases.

Owner decision В11 (2026-12-10): the owner of the company adds the bot to the group and writes
``/delo <invite code>`` there. The code only names the company; the link is made for its owner alone.
The group then gets public summaries (a new window, a hearing, the end of the case) and never a role,
a secret, a clue or a message. The company (``Room``), not the chat, owns its cases: the link is a
delivery address kept in ``room_transports`` as kind ``telegram_group``. One company has at most one
group and one group serves at most one company; a new link replaces the old one.
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import delete, or_, select

from application import room_limits
from storage.models import Room, RoomInvite, RoomTransport

KIND = 'telegram_group'


class GroupLinkRefused(LookupError):
    """The link was refused; ``message`` is safe to show in the group."""

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


async def group_room(session, chat_id: int) -> Room | None:
    """The company the group is linked to, or None."""
    link = await session.scalar(select(RoomTransport).where(
        RoomTransport.kind == KIND, RoomTransport.external_id == str(chat_id)))
    return None if link is None else await session.get(Room, link.room_id)


async def room_group_chat(session, room_id: str) -> int | None:
    """The Telegram group of a company, or None."""
    external = await session.scalar(select(RoomTransport.external_id).where(
        RoomTransport.kind == KIND, RoomTransport.room_id == room_id).limit(1))
    return None if external is None else int(external)


async def link_group(session, *, account_id, chat_id: int, chat_title: str, code: object, now: datetime,
                     sender_is_admin: bool) -> Room:
    """Link the group to the company the invite code names. Only the company's owner may do it.

    A group already serving another company is relinked only by that company's owner or a group admin.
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
    if room.owner_account_id != account_id:
        raise GroupLinkRefused(f'Связать группу может только хозяин компании «{room.title}».')
    current = await group_room(session, chat_id)
    if current is not None and current.id != room.id and current.owner_account_id != account_id and not sender_is_admin:
        raise GroupLinkRefused(f'Группа уже получает сводки компании «{current.title}». '
                               'Перепривязать её может админ группы или хозяин той компании.')
    await session.execute(delete(RoomTransport).where(RoomTransport.kind == KIND, or_(
        RoomTransport.room_id == room.id, RoomTransport.external_id == str(chat_id))))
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
