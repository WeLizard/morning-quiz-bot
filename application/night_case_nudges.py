"""«Ночной город»: private Telegram nudges about a running case (MQB-012 stage 11, delivery plan §5 step 1).

The room in the mini app stays the source of truth; a nudge only says that something is waiting there.
It carries public facts only — the day of the case, that a hearing opened and on whom (the accusation is
public), that a whisper or a letter arrived — never a clue or the text of a message. The one exception is the
start nudge: it carries the player's own «Досье» (role, side, secrets, goal; owner decision В12, 2026-12-10),
built from that player's own projection and sent only to their private chat. It goes to every seated player,
the one who pressed «Начать» included, so the dossier is at hand in Telegram. A player who missed windows is
also told in the next window's nudge that the hero is about to drop out of sight, or already has and waits for them:
the one it concerns is by definition not looking at the app.

A nudge that gives the player new moves also carries their errand of the window (domain/night_case_tasks.py), and only
theirs. The group hears the open question of the window and that the errands went to private messages; not everybody
guesses to look there, so it hears that once more before the window closes (owner's word of 2026-12-25).

Between the windows a private message says that a hero run by the game calls the player aside, that a new find lies on the
table (to who has been in this window and left: the others have the window itself to come for) and that the actions left will
be gone soon. The players asked for more of them (survey of 2026-12-30); whoever finds it too much keeps only the main ones.

Nudges are written into the shared notification outbox in the same transaction as the move that caused
them. Dedupe is per game, event and Telegram user, so a replayed command or a racing deadline never sends
twice. The bot delivers them (handlers/mafia_handlers.py) and drops the stale ones at sending time.
"""
from __future__ import annotations

from datetime import datetime, timedelta, time, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import select

from application.room_group import room_group_chats
from application.room_telegram import telegram_members
from domain.night_case_heroes import shown_by
from domain.night_case_state import RulesSnapshot
from domain.night_case_text import chosen_looks, public_look
from domain.night_case_time import moments, timetable
from domain.night_case_tasks import question_of, tasks_of
from storage.models import Account, NightGameSealed, NightPresence, NightTalkLine, NotificationOutbox, Room
from storage.notifications import NotificationQueue

KIND = 'night_case.nudge'
GROUP_KIND = 'night_case.group'
MAIN_EVENTS = frozenset({'start', 'window', 'hearing', 'whisper', 'letter', 'final', 'called'})
MORE_EVENTS = frozenset({'invite', 'find', 'moves'})   # what «Только главное» leaves out
EVENTS = MAIN_EVENTS | MORE_EVENTS
GROUP_EVENTS = frozenset({'start', 'window', 'reminder', 'hearing', 'final'})
REMINDER_BEFORE = timedelta(hours=3)      # of the errands and the actions left: so long before the window closes, or a third of a short window
REMINDER_EVENING = timedelta(hours=1, minutes=30)   # or so long before the quiet hours, if the window closes in or after them
REMINDER_AFTER = timedelta(hours=1)       # and not sooner than so long after they were given
AWAY_AFTER = timedelta(minutes=5)         # not «в сети» any more: the client reports an open case every three minutes
TALK_EVENTS = frozenset({'say', 'notice'})   # the live talk in the group (application/night_group_talk.py)
# Account-wide choice in «Профиль → Настройки» (domain/account_game_preferences.py): absent — all, 'main' — MAIN_EVENTS, False — none.
PREFERENCE, ONLY_MAIN = 'night_case_notifications', 'main'
_PLAYING = {'active', 'fog', 'ghost'}


def _hero_name(case_doc, doc, character_id):
    look = public_look(chosen_looks(case_doc, doc)[character_id])
    return str(look.get('name') or look.get('title') or '')[:80]


def _public_facts(case_doc, before, after):
    """The public facts of one transition: [(event, dedupe part, extra, who hears it)].

    The start, a new window, a hearing opened (the accusation is public) and the end of the case. Shared by the
    private nudges and the group summaries, so both tell the same story.
    """
    clock = after['clock']
    playing = [p['account_id'] for p in after['players'] if p['status'] in _PLAYING]
    facts = []
    if before is None:
        facts.append(('start', 'start', {'window_idx': clock['window_idx'], 'window_seq': clock['window_seq']}, playing))
    elif after['final'] is not None:
        if before['final'] is None:
            facts.append(('final', 'final', {'final_code': after['final'].get('code')},
                          [p['account_id'] for p in after['players']]))
    elif (clock['window_seq'] != before['clock']['window_seq'] and clock['phase'] in {'investigation', 'final_hearing'}
          and clock['opened_at'] is not None):
        extra = {'window_idx': clock['window_idx'], 'window_seq': clock['window_seq'],
                 'final_hearing': clock['phase'] == 'final_hearing'}
        facts.append(('window', f"window:{clock['window_seq']}", extra, playing))
    hearing = after.get('hearing')
    if after['final'] is None and hearing and (before is None or (before.get('hearing') or {}).get('id') != hearing['id']):
        extra = {'hearing_id': hearing['id'], 'suspect': _hero_name(case_doc, after, hearing['suspect'])}
        facts.append(('hearing', hearing['id'], extra, hearing['eligible_accounts']))
    return facts


def absence(player, rules_doc, *, final_hearing=False):
    """What the player who missed the last window risks in the one that opens now: None, 'fog', 'hidden' or 'last'.

    'fog' — one more miss and the hero drops out of sight; 'hidden' — it already has, a visit brings it back;
    'last' — one more miss and the host takes the hero for good: only in parties started before 2026-12-23, by the
    rule they were sealed with (domain/night_case_engine.py closes a window the same way). The final hearing is the
    last window, so it gives no warning.
    """
    missed = player.get('missed_windows') or 0
    if not missed or final_hearing or player['status'] not in {'active', 'fog'}:
        return None
    if player['status'] == 'active':
        return 'fog' if missed + 1 >= rules_doc['afk_fog_windows'] else None
    leaves = rules_doc['afk_depart_windows']
    return 'last' if leaves and missed + 1 >= leaves else 'hidden'


def vote_waits(case_doc, after, account) -> str | None:
    """Whom the table accuses, for a player who may vote, has not, and will not be able to once this window closes."""
    hearing = after.get('hearing')
    if (not hearing or hearing.get('resolve_window') != after['clock']['window_idx'] or account not in hearing.get('eligible_accounts', ())
            or any(vote['account_id'] == account for vote in hearing.get('votes', ()))):
        return None
    return _hero_name(case_doc, after, hearing['suspect'])


def verdict_of(case_doc, after, events) -> dict | None:
    """How the hearing that has just closed ended, as the table saw it. Why an accusation did not hold is nobody's to know."""
    closed = next((e['payload'] for e in events if e['kind'] == 'hearing' and e['payload']['stage'] == 'closed'), None)
    return closed and {'suspect': _hero_name(case_doc, after, closed['suspect']), 'outcome': closed['resolution'] if closed['resolution'] in {'wrong', 'cancelled'} else 'none'}


def votes_until(after, rules_doc) -> dict | None:
    """When the vote of the hearing ends by the timetable; the table may be done earlier."""
    hearing = after.get('hearing')
    until = hearing and timetable(after['clock'], RulesSnapshot(rules_doc)).get(hearing['resolve_window'] + 1)
    return {'votes_until': until, 'timezone': rules_doc['timezone']} if until else None


def case_nudges(case_doc, before, after, messages, events, *, actor_account=None, rules_doc=None):
    """What each player should hear about one transition: [(account id, event, dedupe part, extra)].

    ``before`` is the kernel before the transition (None at start); ``events`` and ``messages`` are the
    transition's own. The actor already saw the change in the app and is not nudged about it, except at the
    start: that nudge carries the player's own dossier. With ``rules_doc`` the nudge of a new window tells a
    player who missed the last one what the next miss costs (``absence``).
    """
    result = []
    seats = {p['account_id']: p for p in after['players']}
    for event, part, extra, accounts in _public_facts(case_doc, before, after):
        extra = {k: v for k, v in extra.items() if k != 'final_code'}
        for a in accounts:
            risk = absence(seats[a], rules_doc, final_hearing=extra['final_hearing']) if event == 'window' and rules_doc else None
            vote = vote_waits(case_doc, after, a) if event == 'window' and seats[a]['status'] == 'active' else None
            result.append((a, event, part, {**extra, **({'absence': risk} if risk else {}), **({'vote': vote} if vote else {})}))
    for message in messages:
        if message['channel'] == 'whisper':
            result += [(a, 'whisper', 'whisper:' + message['id'], {}) for a in message['recipient_account_ids']
                       if a != message['sender_account_id']]
    for event in events:
        if event['kind'] == 'player_joined':   # who came later gets the same dossier as everybody at the start
            result += [(a, 'start', 'start', {}) for a, p in seats.items() if p['character_id'] == event['payload']['character_id']]
        if event['kind'] in {'story_offer', 'ghost_whisper_received'} and event['audience']['kind'] == 'accounts':
            name = 'letter' if event['kind'] == 'story_offer' else 'whisper'
            result += [(a, name, 'event:' + event['event_id'], {}) for a in event['audience']['ids']]
    return [r for r in result if r[0] != actor_account or r[1] == 'start']


def group_summaries(case_doc, before, after):
    """The open summaries of one transition for the company's group (owner decision В11): [(event, part, extra)].

    The start, a new window, a hearing and the end of the case; never who is who, a secret, a clue or a message.
    """
    return [(event, part, extra) for event, part, extra, _ in _public_facts(case_doc, before, after)
            if event in GROUP_EVENTS]


def errand(task) -> dict | None:
    """The errand as a private message carries it."""
    return task and {key: task[key] for key in ('question', 'text', 'place')}


SIDES = {'investigation': 'Твоя сторона — следствие', 'shadow': 'Твоя сторона — Тень'}
DOSSIER_LIMIT = 1200   # per text piece; a Telegram message holds 4096 characters with markup


def _text(value) -> str:
    """Body text of a case field ({"text": …} or a plain string), trimmed for a Telegram page."""
    if hasattr(value, 'get') and 'body' in value:   # a secret: {"variants": …, "body": {"text": …}}
        value = value['body']
    raw = value.get('text') if hasattr(value, 'get') else value
    text = ' '.join(str(raw or '').split())
    return text if len(text) <= DOSSIER_LIMIT else text[:DOSSIER_LIMIT - 1].rstrip() + '…'


def dossier_card(own) -> dict:
    """The private dossier of the «Досье» card in Telegram (owner decision В12, 2026-12-10): role, secret, goal.

    Built from the player's own projection (the same ``self`` the «Досье» screen shows), at the start of the case.
    Only this player's role, side, secrets and goal; never the truth of the case, other players or clues.
    """
    role = own.get('role') or {}
    faction = own.get('faction')
    side = SIDES.get(faction) or ('Ты сама по себе' if role.get('gender') == 'f' else 'Ты сам по себе')
    goal = own.get('goal') or {}
    return {'title': _text(role.get('title'))[:80], 'age': role.get('age') if type(role.get('age')) is int else None,
            'side': side, 'bio': _text(role.get('bio')), 'secrets': [_text(s) for s in (own.get('secrets') or [])][:4],
            'goal': _text(goal.get('body')), 'criteria': _text(goal.get('criteria')), 'shadow': faction == 'shadow'}


def after_quiet_hours(now: datetime, rules_doc) -> datetime:
    """``now``, or the end of the case's quiet hours (its own time zone) if ``now`` falls inside them."""
    zone = ZoneInfo(rules_doc['timezone'])
    local = now.astimezone(zone)
    start, end = (time.fromisoformat(rules_doc[k]) for k in ('quiet_start', 'quiet_end'))
    at = local.time()
    inside = (start <= at or at < end) if start > end else (start <= at < end)
    if not inside:
        return now
    day = local.date() if at < end else local.date() + timedelta(days=1)
    return datetime.combine(day, end, zone).astimezone(now.tzinfo)


def reminder_at(given: datetime, closes_at: str | None, rules_doc) -> datetime | None:
    """When the group is reminded of the errands ``given`` then: before the window closes and before people go to bed."""
    if not closes_at:
        return None
    closes = datetime.fromisoformat(closes_at.replace('Z', '+00:00'))
    at = closes - min(REMINDER_BEFORE, (closes - given) / 3)
    if after_quiet_hours(at, rules_doc) != at:
        zone, start = ZoneInfo(rules_doc['timezone']), time.fromisoformat(rules_doc['quiet_start'])
        local = at.astimezone(zone)
        day = local.date() if local.time() >= start else local.date() - timedelta(days=1)
        at = datetime.combine(day, start, zone) - REMINDER_EVENING
    return at.astimezone(given.tzinfo) if at >= given + REMINDER_AFTER else None


async def enqueue_case_nudges(session, *, game, case_doc, rules_doc, before, after, messages, events, actor_key, now,
                              dossier=None, chapters=None, traces=None) -> int:
    """Queue the nudges and the group summaries of one transition, inside the caller's transaction.

    Returns how many were new. ``dossier(account_id)`` gives the player's own projection; the start nudge then
    carries the «Досье» card. ``chapters`` are the authored errands of the case, if it has any. Each group of the company
    (``application/room_group.py``) gets one summary per fact.
    """
    if not game.room_id:
        return 0
    actor = actor_key if actor_key and actor_key != 'system' else None
    planned = case_nudges(case_doc, before, after, messages, events, actor_account=actor, rules_doc=rules_doc)
    summaries = group_summaries(case_doc, before, after)
    members = dict(await telegram_members(session, game.room_id, {a for a, *_ in planned})) if planned else {}
    groups = await room_group_chats(session, game.room_id) if summaries else []
    found = await _enqueue_find(session, game=game, case_doc=case_doc, rules_doc=rules_doc, after=after, events=events, now=now)
    if not members and not groups:
        return found
    room = await session.get(Room, game.room_id)
    base = {'game_id': game.id, 'room_id': game.room_id, 'room_title': (room.title if room else '')[:80],
            'case_title': str(case_doc['meta']['title'])[:80], 'window_count': rules_doc['window_count']}
    due = after_quiet_hours(now, rules_doc)
    queued = found
    opened = {'start', 'window'} & ({event for _, event, *_ in planned} | {event for event, *_ in summaries})
    tasks = tasks_of(case_doc, after, chapters, traces) if opened else {}
    # What the new window gives and when the next one comes: people asked each other whether it is once a day (2026-12-25).
    window = {'actions': rules_doc['ap_per_window'], 'closes_at': after['clock']['closes_at'], 'timezone': rules_doc['timezone'],
              'moment': moments(after)[after['clock']['window_idx']]} if opened else {}
    votes, verdict = votes_until(after, rules_doc), verdict_of(case_doc, after, events)
    if opened and verdict:
        window['verdict'] = verdict
    playing = {p['account_id'] for p in after['players'] if p['status'] in {'active', 'fog'}}
    for account, event, part, extra in planned:
        user_id = members.get(_uuid(account))
        if user_id is None:
            continue
        if event == 'start' and dossier is not None:
            extra = {**extra, 'dossier': dossier_card(dossier(str(account)))}
        if event in opened:
            extra = {**extra, **window}
        if event == 'hearing' and votes:
            extra = {**extra, **votes}
        if event in opened and str(account) in tasks:
            extra = {**extra, 'window_seq': after['clock']['window_seq'], 'task': errand(tasks[str(account)])}
        queued += await NotificationQueue.enqueue_in(
            session, kind=KIND, dedupe_key=f'night:{game.id}:{part}:{user_id}',
            payload={**base, 'event': event, 'account_id': str(account), **extra},
            game_id=game.id, chat_id=user_id, user_id=user_id, available_at=due)
        remind = reminder_at(due, window['closes_at'], rules_doc) if event in opened and account in playing and not extra.get('final_hearing') else None
        if remind is not None:
            queued += await NotificationQueue.enqueue_in(session, kind=KIND, dedupe_key=f"night:{game.id}:moves:{after['clock']['window_seq']}:{user_id}",
                payload={**base, 'event': 'moves', 'account_id': str(account), 'window_seq': after['clock']['window_seq'], 'closes_at': window['closes_at'], 'timezone': window['timezone']},
                game_id=game.id, chat_id=user_id, user_id=user_id, available_at=remind)
    if not groups:
        return queued
    question = question_of(case_doc, after, chapters) if tasks else None
    posts = []
    for event, part, extra in summaries:
        remind = None
        if event in opened:
            extra = {**extra, **window, **({'question': question} if question else {})}
            remind = reminder_at(due, window['closes_at'], rules_doc) if question else None
        elif event == 'hearing' and votes:
            extra = {**extra, **votes}
        posts.append((event, part, extra, due))
        if remind is not None:
            posts.append(('reminder', 'reminder:' + part, extra, remind))
    for group in groups:
        for event, part, extra, at in posts:
            queued += await NotificationQueue.enqueue_in(
                session, kind=GROUP_KIND, dedupe_key=f'night:{game.id}:group:{part}:{group}',
                payload={**base, 'event': event, **extra}, game_id=game.id, chat_id=group, user_id=None, available_at=at)
    return queued


async def enqueue_called(session, *, game, case_doc, rules_doc, account, by: str, now) -> bool:
    """A living player has been spoken to in the common room: tell them in private, if they are not looking.

    Only that they were called and by whose hero (everybody at the table reads that); the words and the clue stay in the
    case. One message for one absence: the key holds the time they were last seen, so more words before they come back add
    nothing. Whoever is at the table now may still be leaving: the message waits until they would count as gone, and is
    dropped at delivery if they have looked in or spoken since (``nudge_is_current``)."""
    seen = (await _seen(session, game.id, {account})).get(_uuid(account))
    return bool(await _enqueue_unseen(session, game=game, case_doc=case_doc, rules_doc=rules_doc, now=now, event='called',
                                      told={account: (seen, f'called:{_since(seen)}', {'by': by[:80]})}))


async def enqueue_invites(session, *, game, case_doc, rules_doc, doc, calls, now) -> int:
    """Heroes run by the game call players aside (domain/night_case_heroes.py: calls_of): once for a window, to who has not asked
    yet and still has an action for it. The words are the hero's own, written for this player alone."""
    waits = {p['account_id'] for p in doc['players'] if p['status'] in {'active', 'fog'} and p['ap'] > 0 and not p['finished_window']}
    due, clock = {account: call for account, call in calls.items() if account in waits and call['state'] == 'open' and call['at'] <= now}, doc['clock']
    if not due:
        return 0
    seen = await _seen(session, game.id, due)
    return await _enqueue_unseen(session, game=game, case_doc=case_doc, rules_doc=rules_doc, now=now, event='invite', told={
        account: (seen.get(_uuid(account)), f"invite:{clock['window_seq']}", {'window_seq': clock['window_seq'], 'place': call['place'], 'text': call['text'],
            'by': public_look(chosen_looks(case_doc, doc)[call['character_id']])['title'][:80]}) for account, call in due.items()})


async def _enqueue_find(session, *, game, case_doc, rules_doc, after, events, now) -> int:
    """Something new lies on the table: to those who have been in this window and left. One message for one absence, whatever else
    is laid before they come back; what it is they see in the case."""
    laid = {event['payload']['board_id'] for event in events if event['kind'] == 'board'}
    row = next((row for row in after['public']['board'] if row['id'] in laid and row['observation_id']), None) if laid else None
    if row is None or after['final'] is not None:
        return 0
    opened = datetime.fromisoformat(after['clock']['opened_at'].replace('Z', '+00:00'))
    others = {p['account_id'] for p in after['players'] if p['status'] == 'active' and p['account_id'] != row['owner_account_id']}
    seen = await _seen(session, game.id, others)
    by = public_look(chosen_looks(case_doc, after)[shown_by(after, row['owner_account_id'])])['title'][:80]
    return await _enqueue_unseen(session, game=game, case_doc=case_doc, rules_doc=rules_doc, now=now, event='find',
        told={account: (at, f'find:{_since(at)}', {'by': by, 'window_seq': after['clock']['window_seq']}) for account in others if (at := seen.get(_uuid(account))) is not None and at >= opened})


def _since(seen) -> int:
    return int(seen.timestamp()) if seen else 0


async def _seen(session, game_id, accounts) -> dict[UUID, datetime]:
    return dict((await session.execute(select(NightPresence.account_id, NightPresence.seen_at)
        .where(NightPresence.game_id == game_id, NightPresence.account_id.in_({_uuid(account) for account in accounts})))).all())


async def _enqueue_unseen(session, *, game, case_doc, rules_doc, now, event, told) -> int:
    """A private message about what the player would have seen in the open case. ``told``: account -> (last seen, dedupe part, extra).

    Whoever is in the case now may still be leaving: the message waits until they would count as gone."""
    members = dict(await telegram_members(session, game.room_id, set(told))) if game.room_id and told else {}
    if not members:
        return 0
    room, queued = await session.get(Room, game.room_id), 0
    for account, (seen, part, extra) in told.items():
        user_id = members.get(_uuid(account))
        if user_id is None:
            continue
        due = now if seen is None else max(now, seen + AWAY_AFTER)
        queued += await NotificationQueue.enqueue_in(session, kind=KIND, dedupe_key=f'night:{game.id}:{part}:{user_id}',
            payload={'event': event, 'game_id': game.id, 'room_id': game.room_id, 'room_title': (room.title if room else '')[:80],
                     'case_title': str(case_doc['meta']['title'])[:80], 'account_id': str(account), **extra, 'at': now.isoformat()},
            game_id=game.id, chat_id=user_id, user_id=user_id, available_at=after_quiet_hours(due, rules_doc))
    return queued


def _uuid(value):
    return UUID(str(value))


async def current_errand(session, *, game_id: str, user_id: int) -> dict | None:
    """The errand of the running window as it was sent to this Telegram user, or None. The bot itself cannot read a case."""
    window = NightGameSealed.kernel['clock']['window_seq'].as_integer()
    payload = await session.scalar(select(NotificationOutbox.payload)
        .join(NightGameSealed, NightGameSealed.game_id == NotificationOutbox.game_id)
        .where(NotificationOutbox.game_id == game_id, NotificationOutbox.user_id == user_id, NotificationOutbox.kind == KIND,
               NightGameSealed.lifecycle == 'running', NotificationOutbox.payload['window_seq'].as_integer() == window,
               NotificationOutbox.payload['task']['text'].as_string().is_not(None)).limit(1))
    return payload


async def nudge_is_current(session, payload) -> bool:
    """Delivery-time check: drop a nudge the player can no longer act on, or one they switched off."""
    account = await session.get(Account, _uuid(payload.get('account_id')))
    choice = (account.game_preferences or {}).get(PREFERENCE) if account is not None else False
    return choice is not False and payload.get('event') in (MAIN_EVENTS if choice == ONLY_MAIN else EVENTS) and await _fact_is_current(session, payload)


async def summary_is_current(session, payload, chat_id) -> bool:
    """Delivery-time check of a group message: the group still serves this company and the fact still stands.

    A word of the talk is worth hearing only for a while: ``until`` is written when it is queued."""
    if chat_id not in await room_group_chats(session, payload.get('room_id')):
        return False
    if payload.get('event') in TALK_EVENTS:
        return datetime.fromisoformat(payload['until']) > datetime.now(timezone.utc)
    return payload.get('event') in GROUP_EVENTS and await _fact_is_current(session, payload)


async def _fact_is_current(session, payload) -> bool:
    sealed = await session.get(NightGameSealed, payload.get('game_id'))
    if sealed is None or sealed.lifecycle not in {'running', 'finished'}:
        return False
    if payload['event'] == 'final':
        return sealed.lifecycle == 'finished'
    if sealed.lifecycle != 'running':
        return False
    kernel = sealed.kernel or {}
    if payload['event'] in {'called', 'invite', 'find'}:
        account, at = _uuid(payload['account_id']), datetime.fromisoformat(payload['at'])
        seen = (await _seen(session, sealed.game_id, {account})).get(account)
        if (seen is not None and seen > at) or not any(p['account_id'] == str(account) and p['status'] in {'active', 'fog'} for p in kernel['players']):
            return False
        return await session.scalar(select(NightTalkLine.id).where(NightTalkLine.game_id == sealed.game_id, NightTalkLine.sender_account_id == account,
            NightTalkLine.created_at > at).limit(1)) is None if payload['event'] == 'called' else kernel['clock']['window_seq'] == payload['window_seq']
    if payload['event'] in {'window', 'reminder', 'moves'}:
        if (kernel.get('clock') or {}).get('window_seq') != payload.get('window_seq'):
            return False
        # No move left, the player's own or anybody's: there is nothing to remind of.
        return payload['event'] == 'window' or any(p['status'] in {'active', 'fog'} and p['ap'] > 0 and not p['finished_window'] for p in kernel['players']
                                                   if payload['event'] == 'reminder' or p['account_id'] == payload['account_id'])
    if payload['event'] == 'hearing':
        return (kernel.get('hearing') or {}).get('id') == payload.get('hearing_id')
    return True
