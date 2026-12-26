"""How many answers of the model one player may have, and what he hears once they are spent.

Every answer costs money and the whole table shares one purse, so one talkative player must not empty it. The owner's rule
(2026-12-25): he may go on writing, but what comes back is a ready phrase that says plainly there will be no more answers;
and words spent on one hero must not close the others, or the case cannot be played.
"""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timedelta
import re
from typing import Iterable
from zoneinfo import ZoneInfo

PER_VOICE = 5                                # answers of one hero (or of the host) to one player a day
PER_DAY = 20                                 # of all of them together; a hero not yet asked today answers once more even then
FLOOD, FLOOD_WINDOW = 3, timedelta(minutes=5)
# The host leads the game: a find, a hearing, a guess, a newcomer and the last hour always get his word. Only what he adds to
# the talk of people and says into a silence is counted. (2026-12-26: he had spent all twelve on finds and fell silent at two.)
CHATTER = frozenset({'host_remark', 'host_call'})
OWN_WORDS_PER_DAY = 12                       # of that chatter

_CLOSED = {
    'voice': ('На сегодня мне больше нечего тебе сказать. Поговори с другими.', 'Мы с тобой сегодня уже наговорились. Расспроси кого-нибудь ещё.',
              'Довольно на сегодня. Всё, что можно, уже сказано.'),
    'day': ('Хватит на сегодня разговоров.', 'Сегодня ты всех уже расспросил{а}. Займись делами в комнатах.', 'На сегодня вопросы кончились.'),
    'flood': ('Не всё сразу.', 'Погоди, дай дух перевести.', 'Не части, пожалуйста.'),
}


@dataclass(frozen=True)
class Closed:
    reason: str                              # voice, day, flood
    minutes: int = 0                         # how long a flood is waited out


def day_start(now: datetime, zone: str) -> datetime:
    """Midnight by the clock of the party."""
    return now.astimezone(ZoneInfo(zone)).replace(hour=0, minute=0, second=0, microsecond=0)


def closed_to(answers: Iterable[tuple[datetime, str]], voice: str, now: datetime, zone: str) -> Closed | None:
    """Whether the model stays silent for a player who has already had these ``answers``: (when, whose voice)."""
    answers = sorted(answers)
    today = Counter(who for at, who in answers if at >= day_start(now, zone))
    if today[voice] >= PER_VOICE:
        return Closed('voice')
    if today[voice] and sum(today.values()) >= PER_DAY:
        return Closed('day')
    lately = [at for at, _ in answers if at > now - FLOOD_WINDOW]
    if len(lately) >= FLOOD:
        return Closed('flood', max(1, -int((now - lately[-FLOOD] - FLOOD_WINDOW).total_seconds() // 60)))
    return None


def closed_words(closed: Closed, title: str, seed: int, *, woman: bool) -> str:
    """A ready phrase, and in brackets the plain truth: whoever reads it must not wait for an answer."""
    phrases = _CLOSED[closed.reason]
    said = phrases[seed % len(phrases)].replace('{а}', 'а' if woman else '')
    truth = {'voice': f'{title} до полуночи тебе больше не ответит. Другие герои ответят.',
             'day': f'{title} до полуночи тебе больше не ответит. Ответят только те, с кем ты сегодня ещё не говорил{"а" if woman else ""}.',
             'flood': f'Вопросы идут слишком часто. Спроси снова через {closed.minutes} мин.'}[closed.reason]
    return f'{said} ({truth})'


def words_and_note(text: str) -> tuple[str, str | None]:
    """A phrase of ``closed_words`` taken apart: what the hero says, and the plain truth, which is the game's own word and is
    shown in a wrapper of its own. Kept lines cannot be rewritten, so they are taken apart when they are read."""
    match = re.fullmatch(r'(.+?) \(([^()]+)\)', text, re.S)
    return (match[1], match[2]) if match else (text, None)
