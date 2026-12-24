"""«Ночной город»: what the host asks a player once the case is closed, and how the answers are kept together.

The questions are open and few: more than four are abandoned half way. An id names one question for good: a question that
asks about something else gets a new id, so an old answer is never read under words the player has not seen.
"""
from __future__ import annotations

import unicodedata

ANSWER_LIMIT = 4096        # characters: a whole Telegram message
KEPT_LIMIT = 8192          # an answer that was added to
MOMENT, SUSPECT, HIDING, DULL, AGAIN = 'moment', 'suspect', 'hiding', 'dull', 'again'
QUESTIONS = {
    MOMENT: 'Какой момент запомнился больше всего?',
    SUSPECT: 'Кто казался тебе виновным и что сбило с толку?',
    HIDING: 'Что было труднее всего скрывать и кто подобрался к правде ближе всех?',
    DULL: 'Где было скучно или непонятно, что делать?',
    AGAIN: 'Хочется ли сыграть ещё? Чего для этого не хватает?',
}


def questions_for(side: str) -> tuple[str, ...]:
    """The ids in the order they are asked. The Shadow knew who did it: it is asked how the secret was kept."""
    return MOMENT, HIDING if side == 'shadow' else SUSPECT, DULL, AGAIN


def next_question(side: str, answers: dict) -> str | None:
    """The first question the player has neither answered nor passed over; None when there is nothing left to ask."""
    return next((key for key in questions_for(side) if key not in answers), None)


def clean_answer(text) -> str:
    """The player's words as they are kept, or ValueError: empty, too long, not text."""
    if type(text) is not str:
        raise ValueError('answer: text expected')
    text = unicodedata.normalize('NFC', text.replace('\r\n', '\n').replace('\r', '\n'))
    text = ''.join(c for c in text if c in '\n\t' or unicodedata.category(c) not in {'Cc', 'Cs'}).strip()
    if not 1 <= len(text) <= ANSWER_LIMIT:
        raise ValueError('answer: length')
    return text


def joined(kept: str | None, more: str) -> str:
    """People write in several messages: a second word on the same question is added, a repeated one is not."""
    if not kept:
        return more
    if more == kept or kept.endswith('\n' + more):
        return kept
    return f'{kept}\n{more}'[:KEPT_LIMIT]
