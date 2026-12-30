"""The map of the house for one player: every room, the way there and what he would find to do in it.

Pure functions over the kernel document; the deeds come from the gate of the menu (``night_case_projection.could_do``). The map
tells of things only: who is in which room is seen on the spot, so talk is not on it. A match is told as a room and never by its
label: what goes with what is for the player to see there (``night_case_tasks.matches``).

Where the rooms stand on the drawing is the author's and lies beside the case (``content/night_city/*.voices.json``, ``plan``).
"""
from __future__ import annotations

from collections.abc import Collection
from typing import Any

from domain.night_case_projection import _connections
from domain.night_case_tasks import gives_of, known_to, matches_for

PLAN_COLUMNS = 3        # wider does not fit a phone
PLAN_ROWS = 8


def ways_from(case_doc, doc, start: str) -> dict[str, list[str]]:
    """The shortest way to every room that can be reached on foot: the rooms to pass, the last one is the room itself."""
    closed, ways, queue = {row['location'] for row in doc['public'].get('locks', ())}, {start: []}, [start]
    for room in queue:
        for beside in _connections(case_doc, doc, room):
            if beside not in ways and beside not in closed:
                ways[beside] = [*ways[room], beside]
                queue.append(beside)
    return ways


def rooms_of(case_doc, doc, deeds: dict[str, list[dict[str, Any]]], account_id: str, *, gone: Collection[str] = (), plan=None) -> list[dict[str, Any]]:
    """``deeds``: ``could_do`` of this player; ``gone``: things somebody has carried away. A deed that would only repeat what
    the player knows already is left out: he may still do it in the room, but nothing calls him there."""
    start = next(row['location'] for row in doc['players'] if row['account_id'] == account_id)
    known, ways = known_to(doc, account_id), ways_from(case_doc, doc, start)
    actions, matched = {row['id']: row for row in case_doc['actions']}, {row['action'] for row in matches_for(case_doc, doc, account_id)}
    result = []
    for room in case_doc['locations']:
        rows = {'look': [], 'goal': [], 'match': 0}
        for deed in deeds.get(room['id'], ()) if room['id'] in ways else ():
            action = actions.get(deed['id']) if deed['kind'] == 'act' else None
            if action is not None and (action['id'] in gone or gives_of(action) & known):
                continue
            if action is not None and action['id'] in matched:
                rows['match'] += 1
            else:
                rows['goal' if action is not None and action.get('personal_step') else 'look'].append(deed['label'])
        result.append({'id': room['id'], 'cell': list(plan[room['id']]) if plan else None, 'way': ways.get(room['id']), **rows})
    return result


def check_plan(plan, case_doc, need) -> None:
    """``plan``: room -> [column, row, width, height]; every room once, none over another."""
    need(type(plan) is dict and set(plan) == {row['id'] for row in case_doc['locations']}, 'plan: every room of the house')
    taken = set()
    for room, cell in plan.items():
        need(type(cell) is list and len(cell) == 4 and all(type(value) is int and value >= 1 for value in cell), f'plan {room}')
        column, row, width, height = cell
        need(column + width - 1 <= PLAN_COLUMNS and row + height - 1 <= PLAN_ROWS, f'plan {room} is off the drawing')
        cells = {(x, y) for x in range(column, column + width) for y in range(row, row + height)}
        need(not cells & taken, f'plan {room} stands on another room')
        taken |= cells
