"""The errand of a window: one question for the whole table, and for every player an own thing to look into.

Pure functions, nothing is stored. The errand of a window follows from the kernel alone: from what the table had been shown and what
every player had known when the window opened, so it stands still until the next one. It is the same under every solution.

The words are the author's and stand beside the case (``content/night_city/*.voices.json``, ``tasks``).
"""
from __future__ import annotations

import hashlib
from typing import Any

from domain.night_case_text import Renderer

QUESTION_LIMIT = 90
TEXT_LIMIT = 150


def board_in_order(doc: dict[str, Any]) -> list[dict[str, Any]]:
    """The board as it was filled, oldest first. A stored party keeps its rows sorted by id, so the order is read from the chronicle."""
    public, laid = doc['public'], {}
    for event in public['chronicle']:
        if event['kind'] == 'board':
            laid.setdefault(event['payload']['board_id'], len(laid))
    return sorted(public['board'], key=lambda row: laid.get(row['id'], -1))


def on_board(doc: dict[str, Any]) -> tuple[str, ...]:
    """Clues the whole table has seen, oldest first."""
    public = doc['public']
    ids = [row['observation_id'] for row in public['observations']] + [row['observation_id'] for row in board_in_order(doc)]
    return tuple(dict.fromkeys(oid for oid in ids if oid))


def open_deeds(case_doc, doc) -> list[dict[str, Any]]:
    """Things anybody may look at that nobody has shown the table yet: ``action``, its room and what may be found by it.

    Only the plain offers of the rooms, the same for every hero and under every solution; what is found there is not told."""
    public = doc['public']
    places, shown = {row['id']: row['name'] for row in case_doc['locations']}, {row['observation_id'] for row in (*public['observations'], *public['board'])}
    rows = []
    for action in case_doc['actions']:
        gives = gives_of(action)
        if action['kind'] == 'examine' and not action['available_when'] and not action.get('personal_step') and gives and not gives & shown:
            rows.append({'action': action['id'], 'label': action['label'], 'location': action['location'], 'place': places[action['location']], 'gives': gives})
    return rows


def matches(case_doc, doc, known) -> list[dict[str, Any]]:
    """Finds that may be put side by side by whoever has the ``known`` ones: ``action``, its room and what may come of it.

    Such a deed opens by knowing the finds and by nothing else. It is the same under every solution, true trail or false. What it
    puts together is for the player to see in the room: elsewhere only the room is told (the players did not know the game had this)."""
    public = doc['public']
    shown = {row['observation_id'] for row in (*public['observations'], *public['board'])}
    closed = {row['location'] for row in public.get('locks', ())}
    rows = []
    for action in case_doc['actions']:
        gives = gives_of(action)
        needs = action['available_when']
        if (action['kind'] == 'interact' and needs and not action.get('personal_step') and all(row['kind'] == 'knows' and row['observation'] in known for row in needs)
                and gives and not gives & shown and action['location'] not in closed):
            rows.append({'action': action['id'], 'location': action['location'], 'gives': gives})
    return rows


def known_to(doc, account_id: str) -> set[str]:
    """Clues this player has seen: his own finds and what the table has been shown."""
    return set(on_board(doc)) | {row['observation_id'] for row in doc['knowledge'] if row['account_id'] == account_id}


def matches_for(case_doc, doc, account_id: str) -> list[dict[str, Any]]:
    """Matches this player can still make, in any room of the house."""
    known, done = known_to(doc, account_id), {row['action_key'] for row in doc['action_uses'] if row['account_id'] == account_id}
    return [row for row in matches(case_doc, doc, known) if row['action'] not in done and not row['gives'] <= known]


def matches_of(case_doc, doc, account_id: str) -> dict[str, list[str]]:
    """For one player's screen: ``rooms`` where there is something to match and the deeds of the room he is in (``here``)."""
    player = next(row for row in doc['players'] if row['account_id'] == account_id)
    rows = matches_for(case_doc, doc, account_id)
    return {'rooms': sorted({row['location'] for row in rows}), 'here': [row['action'] for row in rows if row['location'] == player['location']]}


def gives_of(action) -> set[str]:
    """What may be found by this deed, whatever the solution."""
    return {effect['observation'] for outcome in action['outcomes'] for effect in outcome['effects'] if effect['kind'] == 'grant_observation'}


def only_tells(action) -> bool:
    """A look that gives a find and changes nothing else."""
    return action['kind'] == 'examine' and not action.get('personal_step') and all(
        effect['kind'] == 'grant_observation' for outcome in action['outcomes'] for effect in outcome['effects'])


def _pockets(doc, *, but=None) -> set[str]:
    """What the players who are in the game have found by their own hands."""
    here = {row['account_id'] for row in doc['players'] if row['status'] == 'active'} - {but}
    return {row['observation_id'] for row in doc['knowledge'] if row['account_id'] in here and row['source']['kind'] == 'action'}


def in_pockets(case_doc, doc, traces) -> set[str]:
    """Deeds that nobody can do now, because the thing is in somebody's pocket: the host does not send anybody for them."""
    held = _pockets(doc) if traces else set()
    return {action['id'] for action in case_doc['actions'] if action['id'] in (traces or ()) and gives_of(action) & held}


def taken_things(case_doc, doc, traces, account_id: str) -> dict[str, dict[str, Any]]:
    """Things this player cannot pick up because somebody else has: action -> its room, the trace left there, and the find if the table has it.

    ``traces`` (voices of the case) names what can be carried away. A thing in somebody's pocket is a trump: it stays with him until
    he shows it. When he drops out of the game (out of sight, removed or gone for good) it lies in its place again. Who took it is
    never told. (The owner, 2026-12-29.) What cannot be carried (a lock, footprints, words) everybody looks at for himself, until the
    table has it: from then on it would cost an action and tell nothing new (players' survey, 2026-12-30)."""
    if not traces:
        return {}
    shown, held = set(on_board(doc)), _pockets(doc, but=account_id)
    own = {row['observation_id'] for row in doc['knowledge'] if row['account_id'] == account_id}
    used = {row['action_key'] for row in doc['action_uses'] if row['account_id'] == account_id}
    result = {}
    for action in case_doc['actions']:
        carried = action['id'] in traces
        if action['id'] in used or not carried and not only_tells(action):
            continue
        gives = gives_of(action)
        laid = sorted(gives & shown)
        if laid or carried and gives & held and not gives & own:
            result[action['id']] = {'location': action['location'], 'text': traces.get(action['id']), 'observation_id': laid[0] if laid else None}
    return result


def traces_here(case_doc, doc, traces, account_id: str) -> list[dict[str, Any]]:
    """The same for the room the player stands in: a trace says that somebody has been here, so it is seen on the spot only."""
    room = next(row['location'] for row in doc['players'] if row['account_id'] == account_id)
    return [{'text': row['text'], 'observation_id': row['observation_id']}
            for row in taken_things(case_doc, doc, traces, account_id).values() if row['location'] == room]


def check_traces(traces, case_doc, need) -> None:
    need(type(traces) is dict and traces, 'traces')
    actions = {row['id']: row for row in case_doc['actions']}
    for key, text in traces.items():
        need(key in actions and only_tells(actions[key]), f'trace {key} does more than a find')
        need(type(text) is str and 0 < len(text.strip()) <= TEXT_LIMIT and '{' not in text, f'trace {key} text')


def shuffled(rows, seed: str, key) -> list:
    return sorted(rows, key=lambda row: hashlib.sha256(f'{seed}:{key(row)}'.encode()).hexdigest())


def check_tasks(chapters, case_doc: dict[str, Any], need) -> None:
    """``need(condition, what)`` refuses the file: an errand is one of the plain offers of the rooms, and named once."""
    deeds = {row['action'] for row in open_deeds(case_doc, {'public': {'board': [], 'observations': []}})}
    characters, seen = {row['id'] for row in case_doc['characters']}, set()
    need(type(chapters) is list and chapters, 'tasks')
    for chapter in chapters:
        question = chapter['question']
        need(type(question) is str and 0 < len(question.strip()) <= QUESTION_LIMIT and '{' not in question, 'task question')
        need(type(chapter['deeds']) is list and chapter['deeds'], 'task deeds')
        for row in chapter['deeds']:
            action = row['action']
            need(action in deeds and action not in seen, f'task {action}')
            seen.add(action)
            need(type(row['text']) is str and 0 < len(row['text'].strip()) <= TEXT_LIMIT, f'task {action} text')
            need(set(row.get('about', ())) <= characters, f'task {action} about')


def _board_before(doc, window: int) -> set[str]:
    """What the whole table had seen when the window opened."""
    public = doc['public']
    late = {event['payload'].get('board_id') for event in public['chronicle'] if event['kind'] == 'board' and event['window_idx'] >= window}
    return ({row['observation_id'] for row in public['observations'] if row['source']['window_idx'] < window or row['source']['kind'] == 'initial'}
            | {row['observation_id'] for row in public['board'] if row['observation_id'] and row['id'] not in late})


def _table(case_doc, doc, chapters):
    """(question, deeds in the order they are given out) of the running window, or None: before the case, at the final hearing."""
    clock = doc['clock']
    if not chapters or doc['final'] is not None or clock['phase'] != 'investigation':
        return None
    window, words = clock['window_idx'], {row['action']: row for chapter in chapters for row in chapter['deeds']}
    laid = [{'observation_id': key} for key in _board_before(doc, window)]
    deeds = {row['action']: row for row in open_deeds(case_doc, {'public': {'board': laid, 'observations': []}})}
    turned = [chapters[(window - 1 + i) % len(chapters)] for i in range(len(chapters))]
    left = [(chapter, [deeds[row['action']] for row in chapter['deeds'] if row['action'] in deeds]) for chapter in turned]
    left = [(chapter, rows) for chapter, rows in left if rows]
    if not left:
        return None
    order = [{**row, 'text': words[row['action']]['text'], 'about': words[row['action']].get('about', ())} for _, rows in left
             for row in shuffled(rows, f"{doc['game_id']}:{window}", lambda row: row['action'])]
    return left[0][0]['question'], order


def question_of(case_doc, doc, chapters) -> str | None:
    """What the table finds out in this window: open to everybody."""
    table = _table(case_doc, doc, chapters)
    return table and table[0]


def tasks_of(case_doc, doc, chapters, traces=None) -> dict[str, dict[str, Any]]:
    """Account -> its errand; ``state``: 'open', 'found' by this player alone, 'shown' to the whole table by anybody,
    'gone' — somebody else has carried the thing away in this window (``taken_things``). What was carried away before it is given to
    nobody, whoever holds it now: a player who comes back in the middle of a window must not change the errands of the others.

    Nobody gets what somebody else was given, what they had found before, or a thing about their own hero.
    The seats go in the order they were taken: whoever sits down later comes last and moves nobody's errand."""
    table = _table(case_doc, doc, chapters)
    if table is None:
        return {}
    question, order = table
    if traces:
        carried = {row['observation_id'] for row in doc['knowledge'] if row['source']['kind'] == 'action' and row['source']['window_idx'] < doc['clock']['window_idx']}
        order = [row for row in order if row['action'] not in traces or not row['gives'] & carried]
    window, renderer, shown, taken, result = doc['clock']['window_idx'], Renderer(case_doc, doc), set(on_board(doc)), set(), {}
    for player in doc['players']:
        account = player['account_id']
        mine = [row for row in doc['knowledge'] if row['account_id'] == account]
        before = {row['observation_id'] for row in mine if row['source']['window_idx'] < window or row['source']['kind'] == 'initial'}
        given = next((row for row in order if row['action'] not in taken and player['character_id'] not in row['about'] and not row['gives'] & before), None)
        if given is None:
            continue
        taken.add(given['action'])
        known = given['gives'] & {row['observation_id'] for row in mine}
        result[account] = {'question': question, 'text': renderer.text(given['text']), 'action_id': given['action'], 'label': given['label'],
                           'location': given['location'], 'place': given['place'],
                           'state': 'shown' if given['gives'] & shown else 'found' if known else 'gone' if given['action'] in taken_things(case_doc, doc, traces, account) else 'open'}
    return result


def task_of(case_doc, doc, chapters, account_id: str, traces=None) -> dict[str, Any] | None:
    return tasks_of(case_doc, doc, chapters, traces).get(account_id)
