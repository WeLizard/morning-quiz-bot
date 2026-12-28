"""What a player is offered to do: one list for the screen, for free words and for the host."""
from __future__ import annotations

import json

from config.night_case_voices import voices_of
from domain.night_case_projection import available_actions
from domain.night_case_tasks import taken_things


def traces_of(case):
    return (voices_of(case) or {}).get('traces')


def open_actions(case,rules,state,actor,*,now_utc):
    """What the player may do now: the kernel's own list without the things somebody has carried away (domain/night_case_tasks.py)."""
    entries=available_actions(case,rules,state,actor,now_utc=now_utc)
    gone=taken_things(case.readonly(),state.document(),traces_of(case),actor.account_id)
    if not gone: return entries
    return tuple(e for e in entries if getattr(e,'quote',None) is None or e.quote.kind!='act' or json.loads(e.quote.params).get('action_id') not in gone)
