"""When the host of a table speaks up by himself. The game looks at the table all the time and gives him the word.

The owner's wish (2026-12-25): the host makes situations people can play and helps them to; he does not chatter into the
void. So he answers a find, a hearing, a guess or a newcomer at once, picks up words nobody answered, stirs a silent
table once and then waits for somebody to speak, and warns of the last hour. Most of these words carry ``offers``: deeds
of the game that stand as buttons right under them. Only what the whole table knows is looked at. What he then says is a
model's work: see ``application/night_case_talk.py``.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Iterable
from zoneinfo import ZoneInfo

from domain.night_case_heroes import shown_by
from domain.night_case_tasks import board_in_order

RESTS = timedelta(minutes=2)                 # between two words of the host that nobody asked for
FAILED_RESTS = timedelta(minutes=10)         # after a word the model did not give; longer with every failure in a row
IN_FLOW = 6                                  # lines of the players in a row: he joins a lively talk
PAUSE = timedelta(minutes=2)                  # or their talk stops and the last words hang in the air
SILENCE = timedelta(hours=1)                 # he stirs a quiet table, once until somebody speaks
LAST_HOUR, TOO_LATE = timedelta(hours=1), timedelta(minutes=3)
LONG_WINDOW = timedelta(hours=3)             # a shorter one has no last hour to speak of


@dataclass(frozen=True)
class Said:
    """One line of the table. ``view`` is what the game noted when it gave the word (None for a player's line)."""
    at: datetime
    voice: str                               # player, hero, host
    heard: bool = True                       # the table reads it; False: the model gave nothing
    waits: bool = False                      # still being thought of
    asked: bool = False                      # an answer to somebody
    character: str | None = None
    view: dict[str, Any] = field(default_factory=dict)

    @property
    def own(self) -> bool:
        """A word of the host nobody asked for. The opening of a window is not one: it comes with the window."""
        return self.voice == 'host' and not self.asked and not self.view.get('opens')


@dataclass(frozen=True)
class Turn:
    kind: str                                # host_clue, host_event, host_remark, host_call
    why: str | None = None                   # told to the model: what has happened
    marks: tuple[str, ...] = ()              # what is spoken of with this word, so that it is not spoken of twice
    clue: str | None = None
    aloud: bool = False                      # worth telling the group too
    offers: bool = False                     # deeds of the game are laid under the word


def _parse(value: str) -> datetime:
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


def _for(gap: timedelta) -> str:
    minutes = int(gap.total_seconds() // 60)
    return f'{minutes // 5 * 5} минут' if minutes < 60 else 'больше часа' if minutes < 120 else 'не первый час'


def _events(doc, title, spoken, marks) -> Iterable[Turn]:
    """What the table has just seen happen in this window, the newest matter first in weight, not in time."""
    window, public = doc['clock']['window_idx'], doc['public']
    now = [row for row in public['chronicle'] if row['window_idx'] == window]
    laid = {row['payload']['board_id'] for row in now if row['kind'] == 'board'}
    known, clues, guesses = {row['observation_id'] for row in public['observations']}, [], []
    for row in board_in_order(doc):
        oid, fresh = row['observation_id'], row['id'] in laid and 'board:' + row['id'] not in marks
        if oid is None:
            guesses += [row] if fresh and row['kind'] == 'claim' else []
        elif oid not in known:
            known.add(oid)
            clues += [row] if fresh else []
    if clues:
        yield Turn('host_clue', marks=tuple('board:' + row['id'] for row in clues), clue=clues[-1]['observation_id'], aloud=True)
    hearing = doc.get('hearing')
    if hearing and 'hearing:' + hearing['id'] not in marks:
        yield Turn('host_event', f"Открыто слушание: обвиняют героя {title(hearing['suspect'])}. Стол решает, хватает ли доказательств.", ('hearing:' + hearing['id'],))
    if guesses:
        who = shown_by(doc, guesses[-1]['owner_account_id'])
        yield Turn('host_event', f"{title(who) if who else 'Кто-то'} выкладывает на доску свою догадку: «{guesses[-1]['text'][:200]}»", tuple('board:' + row['id'] for row in guesses))
    came = [row['payload']['character_id'] for row in now if row['kind'] == 'player_joined']
    came = [who for who in came if who not in spoken and 'came:' + who not in marks]
    if came:
        yield Turn('host_event', f"За стол {'сел новый человек' if len(came) == 1 else 'сели новые люди'}: {', '.join(map(title, came))}. Введи в разговор и дай с чего начать.",
                   tuple('came:' + who for who in came), offers=True)


def next_turn(doc: dict[str, Any], rules: dict[str, Any], said: Iterable[Said], now: datetime, *, title, night: bool) -> Turn | None:
    """The word the host should have now, or None. ``said`` — the lines of this window and some before it, oldest first."""
    clock, said = doc['clock'], list(said)
    if not clock['closes_at'] or _parse(clock['closes_at']) - now < TOO_LATE:
        return None
    opened, closes = _parse(clock['opened_at']), _parse(clock['closes_at'])
    own = [row for row in said if row.own]
    if any(row.waits for row in own):
        return None
    failed = next((i for i, row in enumerate(reversed(own)) if row.heard), len(own))
    if own and now < own[-1].at + (FAILED_RESTS * min(failed, 6) if failed else RESTS):
        return None
    marks = {mark for row in said if row.heard for mark in row.view.get('marks', ())}
    spoken = {row.character for row in said if row.voice == 'player'}
    for turn in _events(doc, title, spoken, marks):
        return turn
    hour = f"hour:{clock['window_idx']}"
    if not night and closes - now <= LAST_HOUR and closes - opened >= LONG_WINDOW and hour not in marks:
        until = closes.astimezone(ZoneInfo(rules['timezone']))
        return Turn('host_event', f'Осталось меньше часа: в {until:%H:%M} по часам живых людей придут новые дела, а неистраченные пропадут.', (hour,), aloud=True, offers=True)
    heard = [row for row in said if row.heard or row.waits]
    alone = []
    for row in reversed(heard):
        if row.voice != 'player':
            break
        alone.append(row)
    if alone and (len(alone) >= IN_FLOW or now - alone[0].at >= PAUSE) and now - alone[0].at < SILENCE:
        return Turn('host_remark', None if len(alone) >= IN_FLOW else 'На последние слова никто не ответил.', offers=True)
    since = max([opened, *(row.at for row in heard[-1:])])
    last = max((i for i, row in enumerate(said) if row.voice == 'player'), default=-1)
    tried = any(row.heard and row.voice == 'host' and not row.asked and row.at >= opened for row in said[last + 1:])
    if not night and not tried and now - since >= SILENCE:
        return Turn('host_call', f'За столом тихо {_for(now - since)}.', aloud=True, offers=True)
    return None
