"""«Ночной город»: the host's questions to each player after the case is closed.

One set of answers per player and party, whichever way they come: the closing screen of the case (``NightCaseSurvey``) or the
private chat with the bot (``prepare`` → ``asked`` → ``hear`` / ``press``). Only the owner of the project reads them, in the
admin panel (``answers_page``); nothing of them goes to the other players, to the group or to the AI host.

The bot asks an hour after the end, never in the quiet hours of the case, and reminds once, a day later, those who have
questions left. Both messages are queued with the end itself and are checked again when they are about to be sent.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import UUID

from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.dialects.postgresql import insert

from application.night_case import NightCaseError, _atomic
from application.night_case_nudges import PREFERENCE, after_quiet_hours
from application.room_telegram import telegram_members
from domain.night_case_survey import QUESTIONS, clean_answer, joined, next_question, questions_for
from domain.night_case_text import chosen_looks
from storage.models import Account, Game, NightCase, NightGameSealed, NightSurvey, Room
from storage.notifications import NotificationQueue

KIND = 'night_case.survey'
ASK_AFTER = timedelta(hours=1)          # first the ending and «кто был кем», then the questions
REMIND_AFTER = timedelta(days=1)
LISTENS_FOR = timedelta(days=3)         # later a plain message is not an answer any more; a reply to a question always is
THOUGHT = timedelta(seconds=10)         # a thought is written in several messages: the next question waits for this long a silence


@dataclass(frozen=True)
class Asking:
    """The next question for the player, or none left. ``number`` counts from one."""
    question: str | None
    number: int
    total: int

    @property
    def text(self) -> str | None:
        return QUESTIONS[self.question] if self.question else None


@dataclass(frozen=True)
class Heard:
    """What came of a private message or a press: kept (the talk goes on), added (nothing new to say to it), passed, refused, stale, unfit."""
    status: str
    game_id: str
    answered: str | None = None
    asking: Asking | None = None


def seat_of(case_doc, doc, account_id: str) -> tuple[str, str] | None:
    """(the hero's title, the side) of a player in a closed case."""
    player = next((row for row in doc['players'] if row['account_id'] == account_id), None)
    if player is None or doc['final'] is None:
        return None
    hero = player['character_id']
    variant = next(row for row in case_doc['variants'] if row['id'] == doc['final']['variant_id'])
    guilty = hero == variant['culprit'] or hero in variant['accomplices']
    side = 'shadow' if guilty else next(row for row in case_doc['characters'] if row['id'] == hero)['faction']
    return str(chosen_looks(case_doc, doc)[hero]['title'])[:80], side


def _asking(side: str, answers: dict) -> Asking:
    question, order = next_question(side, answers), questions_for(side)
    return Asking(question, order.index(question) + 1 if question else len(order), len(order))


async def _row(session, game_id, account_id, seat, now) -> NightSurvey:
    """The player's row, locked; made at the first need."""
    hero, side = seat
    await session.execute(insert(NightSurvey).values(game_id=game_id, account_id=account_id, hero=hero, side=side, status='open',
        answers={}, asked={}, created_at=now, updated_at=now).on_conflict_do_nothing())
    return await session.scalar(select(NightSurvey).where(NightSurvey.game_id == game_id, NightSurvey.account_id == account_id)
        .with_for_update().execution_options(populate_existing=True))


def _keep(row: NightSurvey, question: str, text: str | None, via: str, now: datetime) -> None:
    """Write an answer (or None: passed over) into the row; words of an answered question are added to what had been said."""
    before = row.answers.get(question)
    said = before['text'] if before else None
    if text is None and before:      # a late «Пропустить» does not wipe an answer
        return
    row.answers = {**row.answers, question: {'text': None if text is None else joined(said, text), 'via': via, 'at': now.isoformat()}}
    row.status = 'open' if next_question(row.side, row.answers) else 'done'
    row.updated_at = now


# --- the closing screen of the case ------------------------------------------

class NightCaseSurvey:
    """The questions on the screen of a closed case. ``app`` is the party's NightCaseApplicationService on the same session."""

    def __init__(self, session, app):
        self.session, self.app, self.clock = session, app, app.clock

    async def _seat(self, account_id, game_id):
        account, locked, seats = await self.app._access(account_id, game_id, history=True, snapshot=True)
        if locked.sealed.lifecycle != 'finished':
            raise NightCaseError('unavailable', 404)
        case, _, state = await self.app._runtime(locked)
        # The seat the closing screen shows by itself; after an account merge it may be the seat of the merged one.
        mine = account.id if account.id in seats else sorted(seats, key=str)[0]
        seat = seat_of(case.readonly(), state.document(), str(mine))
        if seat is None:
            raise NightCaseError('unavailable', 404)
        return mine, seat

    @staticmethod
    def _page(row, side):
        asking = _asking(side, row.answers if row else {})
        status = row.status if row else 'open'
        return {'status': status, 'number': asking.number, 'total': asking.total,
                'question': {'id': asking.question, 'text': asking.text} if status == 'open' and asking.question else None}

    async def get_survey(self, *, account_id, game_id):
        mine, seat = await self._seat(account_id, game_id)
        return self._page(await self.session.get(NightSurvey, (game_id, mine)), seat[1])

    @_atomic
    async def answer_survey(self, *, account_id, game_id, command):
        if type(command) is not dict or set(command) != {'question', 'text'} or type(command['question']) is not str:
            raise NightCaseError('invalid_command', 422)
        mine, seat = await self._seat(account_id, game_id)
        if command['question'] not in questions_for(seat[1]):
            raise NightCaseError('invalid_command', 422)
        try:
            text = None if command['text'] is None else clean_answer(command['text'])
        except ValueError:
            raise NightCaseError('invalid_command', 422) from None
        now = self.clock()
        row = await _row(self.session, game_id, mine, seat, now)
        _keep(row, command['question'], text, 'app', now)
        await self.session.flush()
        return self._page(row, seat[1])


# --- the private chat with the bot -------------------------------------------

async def enqueue_surveys(session, *, game, case_doc, rules_doc, before, after, now) -> int:
    """Queue the question and one reminder for every player the bot may write to, in the transaction that closes the case."""
    if not game.room_id or after['final'] is None or (before is not None and before['final'] is not None):
        return 0
    members = await telegram_members(session, game.room_id, {row['account_id'] for row in after['players']})
    if not members:
        return 0
    room = await session.get(Room, game.room_id)
    first = after_quiet_hours(now + ASK_AFTER, rules_doc)
    queued = 0
    for account, user_id in members:
        seat = seat_of(case_doc, after, str(account))
        if seat is None:
            continue
        hero, side = seat
        for event, due in (('ask', first), ('remind', after_quiet_hours(first + REMIND_AFTER, rules_doc))):
            queued += await NotificationQueue.enqueue_in(session, kind=KIND, dedupe_key=f'night:{game.id}:survey:{event}:{user_id}',
                payload={'event': event, 'game_id': game.id, 'room_id': game.room_id, 'room_title': (room.title if room else '')[:80],
                         'case_title': str(case_doc['meta']['title'])[:80], 'account_id': str(account), 'hero': hero, 'side': side},
                game_id=game.id, chat_id=user_id, user_id=user_id, available_at=due)
    return queued


async def prepare(session, payload) -> Asking | None:
    """The question to send now, or None: everything is answered, the player refused or switched the messages off."""
    account = await session.get(Account, UUID(payload['account_id']))
    if account is None or (account.game_preferences or {}).get(PREFERENCE) is False:
        return None
    if await session.scalar(select(NightGameSealed.lifecycle).where(NightGameSealed.game_id == payload['game_id'])) != 'finished':
        return None
    row = await session.get(NightSurvey, (payload['game_id'], account.id))
    if row is not None and row.status != 'open':
        return None
    asking = _asking(payload['side'], row.answers if row else {})
    return asking if asking.question else None


async def asked(session, *, payload, user_id: int, message_id: int, question: str, now: datetime) -> None:
    """The first question or the reminder is in the chat: what is written there next is the answer to it."""
    row = await _row(session, payload['game_id'], UUID(payload['account_id']), (payload['hero'], payload['side']), now)
    _asked(row, user_id, message_id, question, now)
    await session.flush()


async def asked_next(session, *, game_id: str, user_id: int, message_id: int, question: str, now: datetime) -> None:
    row = await _of_user(session, user_id, game_id)
    if row is not None:
        _asked(row, user_id, message_id, question, now)
        await session.flush()


def _asked(row, user_id, message_id, question, now):
    row.asked = {**row.asked, str(message_id): question}
    row.user_id, row.asked_at = user_id, now


async def _of_user(session, user_id, game_id):
    return await session.scalar(select(NightSurvey).where(NightSurvey.user_id == user_id, NightSurvey.game_id == game_id)
        .with_for_update().execution_options(populate_existing=True))


async def _addressed(session, user_id, reply_to, now):
    """The survey and the question a private message speaks to: (row, question), or None when it is not an answer."""
    rows = select(NightSurvey).where(NightSurvey.user_id == user_id).order_by(NightSurvey.asked_at.desc()).limit(1).with_for_update()
    if reply_to is not None:
        row = await session.scalar(rows.where(NightSurvey.asked.has_key(str(reply_to))))
        return None if row is None or row.status == 'refused' else (row, row.asked[str(reply_to)])
    # A game of pictures in this chat is waiting for words too: there the player is guessing.
    if await session.scalar(select(exists().where(Game.chat_id == user_id, Game.mode == 'photo', Game.is_current, Game.ended_at.is_(None)))):
        return None
    row = await session.scalar(rows.where(or_(and_(NightSurvey.status == 'open', NightSurvey.asked_at > now - LISTENS_FOR),
                                              and_(NightSurvey.status == 'done', NightSurvey.updated_at > now - THOUGHT))))
    if row is None:
        return None
    last = row.asked[max(row.asked, key=int)]
    if row.status == 'done' and row.answers.get(last, {}).get('via') != 'telegram':
        return None          # the talk was finished in the app: there is no unfinished thought here
    return row, last


async def hear(session, *, user_id: int, text: str | None, reply_to: int | None, now: datetime) -> Heard | None:
    """A private message to the bot. None: it is not an answer to the host, and nothing of it is kept.

    ``text`` None is a voice or a video message: the host asks for words."""
    found = await _addressed(session, user_id, reply_to, now)
    if found is None:
        return None
    row, question = found
    try:
        text = clean_answer(text)
    except ValueError:
        return Heard('unfit', row.game_id, question)
    was_open = row.status == 'open'
    _keep(row, question, text, 'telegram', now)
    await session.flush()
    asking = _asking(row.side, row.answers)
    more = asking.question not in row.asked.values() if asking.question else was_open
    return Heard('kept' if more else 'added', row.game_id, question, asking)


async def upcoming(session, *, user_id: int, game_id: str) -> Asking | None:
    """What the player hears when the thought is over: the next question, or an Asking without one (thanks). None: refused meanwhile."""
    row = await _of_user(session, user_id, game_id)
    return None if row is None or row.status == 'refused' else _asking(row.side, row.answers)


async def press(session, *, user_id: int, game_id: str, question: str | None, now: datetime) -> Heard:
    """«Пропустить вопрос», or «Не хочу отвечать» when ``question`` is None."""
    row = await _of_user(session, user_id, game_id)
    if row is None or row.status == 'refused' or question is not None and question not in questions_for(row.side):
        return Heard('stale', game_id)
    if question is None:
        if row.status != 'open':
            return Heard('stale', game_id)
        row.status, row.updated_at = 'refused', now
        await session.flush()
        return Heard('refused', game_id)
    if question in row.answers:
        return Heard('stale', game_id, question)
    _keep(row, question, None, 'telegram', now)
    await session.flush()
    return Heard('passed', game_id, question, _asking(row.side, row.answers))


# --- the owner's reading ------------------------------------------------------

async def answers_page(session, *, limit: int = 30) -> list[dict]:
    """The last parties where somebody has answered, the newest answer first; within a party, by hero."""
    spoke = NightSurvey.answers != {}
    recent = (await session.execute(select(NightSurvey.game_id, func.max(NightSurvey.updated_at).label('last')).where(spoke)
        .group_by(NightSurvey.game_id).order_by(func.max(NightSurvey.updated_at).desc(), NightSurvey.game_id).limit(limit))).all()
    if not recent:
        return []
    ids = [row.game_id for row in recent]
    parties = {row.id: row for row in (await session.execute(
        select(Game.id, Game.ended_at, Room.title.label('room'), NightCase.content['meta']['title'].as_string().label('case'),
               NightGameSealed.kernel['final']['code'].as_string().label('ending'),
               func.jsonb_array_length(NightGameSealed.kernel['players']).label('players'))
        .join(NightGameSealed, NightGameSealed.game_id == Game.id)
        .join(NightCase, (NightCase.case_id == NightGameSealed.case_id) & (NightCase.version == NightGameSealed.version))
        .outerjoin(Room, Room.id == Game.room_id).where(Game.id.in_(ids)))).all()}
    people = {}
    for row, name in (await session.execute(select(NightSurvey, Account.display_name).join(Account, Account.id == NightSurvey.account_id)
            .where(NightSurvey.game_id.in_(ids)).order_by(NightSurvey.hero, NightSurvey.account_id))).all():
        people.setdefault(row.game_id, []).append({
            'name': name, 'hero': row.hero, 'side': row.side, 'status': row.status, 'updated_at': row.updated_at.isoformat(),
            'answers': [{'question': QUESTIONS[key], 'text': row.answers[key]['text'], 'via': row.answers[key]['via']}
                        for key in questions_for(row.side) if key in row.answers]})
    return [{'game_id': key, 'room': parties[key].room or '', 'case': parties[key].case, 'ending': parties[key].ending,
             'ended_at': parties[key].ended_at.isoformat() if parties[key].ended_at else None, 'players': parties[key].players,
             'people': people[key]} for key in ids]
