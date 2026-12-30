"""What the heroes run by the game do by themselves in a window (players' survey of 2026-12-30: «боты выполняли бы хоть одно действие
и выкладывали бы улики»).

One of them lays a find before the whole table: a move of the kernel (``system.hero_act``), so it can be cited like any other.
Others call a player aside: «зайди ко мне, есть разговор». A call is an errand of its kind (``night_case_tasks``): nothing is stored,
it follows from the kernel alone and leads to a question the player has not asked that hero yet.

Who does what is the author's (``content/night_city/*.voices.json``: ``shows`` and the ``calls`` of a hero) and never depends on
the solution. A hero does not touch what a player carries in the pocket, and shows only what anybody could look at.
"""
from __future__ import annotations

from datetime import datetime, timedelta
import hashlib
from typing import Any
from zoneinfo import ZoneInfo

from domain.night_case_delivery import heard_answers
from domain.night_case_seats import joined_windows
from domain.night_case_tasks import TEXT_LIMIT, _pockets, open_deeds, shuffled
from domain.night_case_text import Renderer
from domain.night_case_time import _civil_slot, _parse, _stamp

HERO_OWNER = 'hero:'
EARLY, LATE = 0.2, 0.7       # the share of the waking window in which a hero does something
LEFT_TO_PEOPLE = 2           # so many unseen things for every player: with fewer the heroes only look on


def hero_owner(character_id: str) -> str:
    return HERO_OWNER + character_id


def hero_of(owner: str) -> str | None:
    """The hero of the game who has put a row on the board; None for a player's row."""
    return owner[len(HERO_OWNER):] if owner.startswith(HERO_OWNER) else None


def shown_by(doc, owner: str) -> str | None:
    """Whose hero has put it on the board, a player's or the game's."""
    return hero_of(owner) or next((row['character_id'] for row in doc['players'] if row['account_id'] == owner), None)


def plain_find(action) -> str | None:
    """The find of a deed that is the same for anybody and under every solution: such a deed a hero may do too."""
    if action['kind'] != 'examine' or action['available_when'] or action.get('personal_step') or len(action['outcomes']) != 1:
        return None
    outcome, = action['outcomes']
    if outcome['guard']['variants'] != 'all' or outcome['guard']['when'] or len(outcome['effects']) != 1:
        return None
    effect, = outcome['effects']
    return effect['observation'] if effect['kind'] == 'grant_observation' and effect['audience'] == 'actor' else None


def _concealed(case_doc) -> set[str]:
    return {row['character'] for row in case_doc.get('module_data', {}).get('turning_point', {}).get('concealed_npcs', ())}


def household(case_doc, doc) -> dict[str, dict[str, Any]]:
    """Heroes run by the game who are free to walk about the house."""
    hidden, closed = _concealed(case_doc), {row['location'] for row in doc['public'].get('locks', ())}
    return {row['character_id']: row for row in doc['npcs'] if row['status'] == 'active' and row['character_id'] not in hidden and row['location'] not in closed}


def acted(doc) -> dict[int, str]:
    """Window -> the hero of the game who laid a find in it."""
    owners = {row['id']: hero_of(row['owner_account_id']) for row in doc['public']['board']}
    return {event['window_idx']: owners[event['payload']['board_id']] for event in doc['public']['chronicle']
            if event['kind'] == 'board' and owners[event['payload']['board_id']]}


def may_show(case_doc, doc, character_id: str, action_id: str) -> str | None:
    """The find this hero may lay before the table now, or None. The gate of the kernel."""
    clock = doc['clock']
    action = next((row for row in case_doc['actions'] if row['id'] == action_id), None)
    if action is None or clock['phase'] != 'investigation' or clock['opening_pending'] or clock['window_idx'] in acted(doc) or character_id not in household(case_doc, doc):
        return None
    found, public = plain_find(action), doc['public']
    shown = {row['observation_id'] for row in (*public['observations'], *public['board'])}
    if found is None or found in shown or found in _pockets(doc) or action['location'] in {row['location'] for row in public.get('locks', ())}:
        return None
    return found


def moment_of(clock, rules, seed: str) -> datetime | None:
    """When in the open window it happens: not at once, not at the very end, and before people go to bed."""
    if clock['phase'] != 'investigation' or not clock['closes_at']:
        return None
    opened, closes, zone = _parse(clock['opened_at']), _parse(clock['closes_at']), ZoneInfo(rules.timezone)
    day = opened.astimezone(zone).date()
    bed = next(at for days in (0, 1) if (at := _civil_slot(day + timedelta(days=days), rules.quiet_start, zone)) > opened)
    share = EARLY + (LATE - EARLY) * int(hashlib.sha256(seed.encode()).hexdigest()[:8], 16) / 0xffffffff
    return opened + (min(bed, closes) - opened) * share


def find_of(case_doc, doc, shows, *, busy=()) -> dict[str, str] | None:
    """Who lays what in this window: ``character_id`` and ``action_id``, or None. ``busy``: the errands the players are on now.

    A house nobody has looked into for a whole window waits for its people, and the last things to find are theirs."""
    if not shows or doc['idle_windows'] or doc['final'] is not None:
        return None
    held, playing = _pockets(doc), sum(row['status'] == 'active' for row in doc['players'])
    if sum(not row['gives'] & held for row in open_deeds(case_doc, doc)) <= LEFT_TO_PEOPLE * playing:
        return None
    window = doc['clock']['window_idx']
    seed, last = f"{doc['game_id']}:{window}", acted(doc).get(window - 1)
    for row in shuffled([row for row in shows if row['action'] not in busy], seed, lambda row: row['action']):
        for character in sorted(shuffled(row['by'], seed, str), key=lambda who: who == last):
            if may_show(case_doc, doc, character, row['action']):
                return {'character_id': character, 'action_id': row['action']}
    return None


def find_moment(doc, rules) -> datetime | None:
    return moment_of(doc['clock'], rules, f"{doc['game_id']}:{doc['clock']['window_idx']}:find")


def words_of(case_doc, doc, shows) -> dict[str, str]:
    """Board row -> what the hero said when he laid it."""
    said, renderer = {row['action']: row['by'] for row in shows or ()}, Renderer(case_doc, doc)
    result = {}
    for row in doc['public']['board']:
        character = hero_of(row['owner_account_id'])
        text = character and said.get(row['source']['source_id'], {}).get(character)
        if text:
            result[row['id']] = renderer.text(text)
    return result


def _questions(case_doc, heroes) -> list[dict[str, Any]]:
    """Every question with a call written for it; ``answers`` are the authored texts, whatever the solution. ``aloud``: with a live
    talk the hero answers it at the common table too (``talks`` of the voices)."""
    voices = {hero['character']: hero for hero in heroes if hero.get('calls')}
    return [{'character_id': row['character'], 'option_id': option['id'], 'question': option['label'], 'call': voices[row['character']]['calls'][option['id']],
             'answers': [row['body']['text'] for row in option['outcomes']] + [option['fallback']['text']], 'aloud': option['id'] in voices[row['character']]['talks']}
            for row in case_doc['dialogues'] for node in row['nodes'] for option in node['options'] if option['id'] in voices.get(row['character'], {}).get('calls', {})]


def _given(case_doc, doc, heroes) -> dict[str, dict[str, Any]]:
    """Account -> the question it is called for in the running window. Read window by window from the start of the case, so nobody is
    called twice for the same thing, and what happens in the middle of a window moves nobody's call."""
    joined, gone, removed = joined_windows(doc), {}, {}
    for event in doc['public']['chronicle']:
        if event['kind'] == 'status':
            who, status = event['payload']['character_id'], event['payload']['status']
            if status == 'removed':
                removed[who] = event['window_idx']
            elif status == 'ghost' or event['payload']['controller'] == 'npc':
                gone[who] = event['window_idx']
    seats = {row['account_id']: row['character_id'] for row in doc['players']}
    authored = {row['character_id'] for row in doc['npcs'] if row['origin'] == 'authored'} - _concealed(case_doc)
    questions, heard = _questions(case_doc, heroes), {account: heard_answers(doc, account) for account in seats}
    # First of all what the hero does not tell at the common table.
    order = {account: sorted(shuffled(questions, f"{doc['game_id']}:{account}", lambda row: row['character_id'] + row['option_id']), key=lambda row: row['aloud'])
             for account in seats}
    turns, called, result = dict.fromkeys(seats, 0), {account: set() for account in seats}, {}
    for window in range(1, doc['clock']['window_idx'] + 1):
        pool = {who for who in authored if removed.get(who, window) >= window} | {who for who, came in joined.items() if came >= window}
        here = [account for account, who in seats.items() if joined.get(who, 0) < window and gone.get(who, window) >= window]
        result = {}
        for account in sorted(here, key=turns.get)[:(len(here) + 1) // 2]:
            turns[account] += 1
            before, taken = [text for idx, text in heard[account] if idx < window], {row['character_id'] for row in result.values()}
            given = next((row for row in order[account] if row['character_id'] in pool - taken and (row['character_id'], row['option_id']) not in called[account]
                          and not any(answer in text for answer in row['answers'] for text in before)), None)
            if given is not None:
                called[account].add((given['character_id'], given['option_id']))
                result[account] = given
    return result


def calls_of(case_doc, doc, rules, heroes) -> dict[str, dict[str, Any]]:
    """Account -> the hero who wants a word with this player in the running window. Every second player is called, in turn.

    ``state``: 'open' until the player has asked, then 'heard'. ``at``: when he is called; before it he knows nothing."""
    clock = doc['clock']
    if not heroes or clock['phase'] != 'investigation' or clock['opening_pending'] or doc['final'] is not None:
        return {}
    window, here, result = clock['window_idx'], household(case_doc, doc), {}
    places, players = {row['id']: row['name'] for row in case_doc['locations']}, {row['account_id']: row for row in doc['players']}
    for account, given in _given(case_doc, doc, heroes).items():
        who, player = given['character_id'], players[account]
        if player['status'] not in {'active', 'fog'} or who not in here:
            continue
        room = here[who]['location']
        result[account] = {'character_id': who, 'option_id': given['option_id'], 'question': given['question'], 'aloud': given['aloud'],
                           'text': Renderer(case_doc, doc, player['character_id']).text(given['call']),
                           'location': room, 'place': places[room], 'at': moment_of(clock, rules, f"{doc['game_id']}:{window}:{who}"),
                           'state': 'heard' if any(answer in text for answer in given['answers'] for _, text in heard_answers(doc, account)) else 'open'}
    return result


def call_of(case_doc, doc, rules, heroes, account_id: str, now: datetime) -> dict[str, Any] | None:
    """The call as the player sees it: nothing before its time has come."""
    call = calls_of(case_doc, doc, rules, heroes).get(account_id)
    return {**{key: value for key, value in call.items() if key != 'aloud'}, 'at': _stamp(call['at'])} if call and call['at'] <= now else None


def check_shows(shows, case_doc, need) -> None:
    """``need(condition, what)`` refuses the file. A hero never brings what decides the case: that is for the players."""
    need(type(shows) is list and shows, 'shows')
    actions = {row['id']: row for row in case_doc['actions']}
    characters, hidden, seen = {row['id'] for row in case_doc['characters']}, _concealed(case_doc), set()
    keys = {key for variant in case_doc['variants'] for key in variant['key_proofs']}
    for row in shows:
        action = row['action']
        need(action in actions and action not in seen, f'show {action}')
        seen.add(action)
        found = plain_find(actions[action])
        need(found is not None and found not in keys, f'show {action} is not a plain find')
        need(type(row['by']) is dict and row['by'] and set(row['by']) <= characters - hidden, f'show {action} by')
        for text in row['by'].values():
            need(type(text) is str and 0 < len(text.strip()) <= TEXT_LIMIT, f'show {action} words')


def check_calls(character_id: str, calls, case_doc, need) -> None:
    options = {option['id'] for row in case_doc['dialogues'] if row['character'] == character_id for node in row['nodes'] for option in node['options'] if not option['available_when']}
    need(type(calls) is dict and calls and set(calls) <= options, f'{character_id} calls')
    for text in calls.values():
        need(type(text) is str and 0 < len(text.strip()) <= TEXT_LIMIT, f'{character_id} call words')
