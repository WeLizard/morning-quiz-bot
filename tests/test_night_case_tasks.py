"""The errand of a window: an own thing to look into for every player, one question for the table (domain/night_case_tasks.py)."""
import copy
import json
from pathlib import Path

import pytest

from domain.night_case_talk import VoicesError, check_voices
from domain.night_case_tasks import open_deeds, question_of, task_of, tasks_of
from domain.night_case_text import invented_hours

CONTENT = Path('content/night_city')
CASE = json.loads((CONTENT / 'manor_lake.case.json').read_text(encoding='utf-8'))
VOICES = json.loads((CONTENT / 'manor_lake.voices.json').read_text(encoding='utf-8'))
CHAPTERS = VOICES['tasks']
HEROES = [row['id'] for row in CASE['characters'] if row['can_be_player']]
DEEDS = {row['action']: row for row in open_deeds(CASE, {'public': {'board': [], 'observations': []}})}
ABOUT = {row['action']: row.get('about', ()) for chapter in CHAPTERS for row in chapter['deeds']}


def party(size=9, window=1, phase='investigation', game='g'):
    return {'game_id': game, 'clock': {'window_idx': window, 'window_seq': window, 'phase': phase}, 'final': None, 'sealed': {'looks': {}},
            'players': [{'account_id': f'a{i}', 'character_id': hero, 'name': f'И{i}', 'status': 'active'} for i, hero in enumerate(HEROES[:size])],
            'npcs': [], 'knowledge': [], 'action_uses': [], 'public': {'chronicle': [], 'board': [], 'observations': []}}


def find(doc, account, action, window, kind='action'):
    """The player looks into it and learns what is there."""
    for key in DEEDS[action]['gives']:
        doc['knowledge'].append({'account_id': account, 'observation_id': key, 'source': {'kind': kind, 'window_idx': window}})


def show(doc, action, window):
    for key in DEEDS[action]['gives']:
        board = f"b{len(doc['public']['board'])}"
        doc['public']['board'].append({'id': board, 'owner_account_id': 'a0', 'observation_id': key})
        doc['public']['chronicle'].append({'kind': 'board', 'window_idx': window, 'payload': {'board_id': board}})


def test_everybody_gets_an_own_errand_and_never_about_their_own_hero():
    for size in (4, 9, 12):
        for window in range(1, 14):
            doc = party(size, window)
            tasks = tasks_of(CASE, doc, CHAPTERS)
            assert set(tasks) == {row['account_id'] for row in doc['players']}
            assert len({task['action_id'] for task in tasks.values()}) == size, 'nobody is sent after somebody else'
            for row in doc['players']:
                task = tasks[row['account_id']]
                assert row['character_id'] not in ABOUT[task['action_id']] and task['state'] == 'open' and '{' not in task['text']
                assert (task['label'], task['location']) == (DEEDS[task['action_id']]['label'], DEEDS[task['action_id']]['location'])


def test_the_errand_stands_still_until_the_window_closes():
    doc = party(window=2)
    given = tasks_of(CASE, doc, CHAPTERS)
    mine, other = given['a0']['action_id'], given['a1']['action_id']
    find(doc, 'a0', mine, 2)
    assert task_of(CASE, doc, CHAPTERS, 'a0') == {**given['a0'], 'state': 'found'}
    show(doc, other, 2)      # somebody else has laid it on the board
    assert task_of(CASE, doc, CHAPTERS, 'a1') == {**given['a1'], 'state': 'shown'}
    # Whoever sits down later comes last: the errands of the rest do not move.
    doc['players'].append({'account_id': 'late', 'character_id': HEROES[10], 'name': 'Л', 'status': 'active'})
    after = tasks_of(CASE, doc, CHAPTERS)
    assert {key: after[key]['action_id'] for key in given} == {key: task['action_id'] for key, task in given.items()} and 'late' in after


def test_what_was_found_or_shown_before_is_not_asked_again():
    doc = party(window=1)
    for window in range(1, 14):
        doc['clock']['window_idx'] = window
        for account, task in tasks_of(CASE, doc, CHAPTERS).items():
            assert not DEEDS[task['action_id']]['gives'] & {row['observation_id'] for row in doc['knowledge'] if row['account_id'] == account}
            find(doc, account, task['action_id'], window)
    doc = party(window=2)
    for action in list(ABOUT)[:40]:
        show(doc, action, 1)
    assert not {task['action_id'] for task in tasks_of(CASE, doc, CHAPTERS).values()} & set(list(ABOUT)[:40])
    for action in list(ABOUT)[40:]:
        show(doc, action, 1)
    assert tasks_of(CASE, doc, CHAPTERS) == {} and question_of(CASE, doc, CHAPTERS) is None


def test_what_somebody_carried_away_before_is_given_to_nobody_and_his_return_moves_no_errand():
    traces = VOICES['traces']
    doc = party(window=3)
    held = [task['action_id'] for task in tasks_of(CASE, doc, CHAPTERS, traces).values() if task['action_id'] in traces]
    assert held
    last = doc['players'][-1]['account_id']
    for action in held:
        find(doc, last, action, 2)
    given = tasks_of(CASE, doc, CHAPTERS, traces)
    assert not {task['action_id'] for task in given.values()} & set(held)
    doc['players'][-1]['status'] = 'fog'
    assert {a: t['action_id'] for a, t in tasks_of(CASE, doc, CHAPTERS, traces).items()} == {a: t['action_id'] for a, t in given.items()}


def test_a_find_the_hero_came_with_counts_as_known():
    doc = party(1, window=3)
    find(doc, 'a0', task_of(CASE, doc, CHAPTERS, 'a0')['action_id'], 3, kind='initial')
    assert task_of(CASE, doc, CHAPTERS, 'a0')['state'] == 'open'


def test_the_question_of_the_window_is_one_for_all_and_turns_with_the_windows():
    questions = [question_of(CASE, party(window=window), CHAPTERS) for window in range(1, 6)]
    assert questions == [chapter['question'] for chapter in CHAPTERS]
    assert {task['question'] for task in tasks_of(CASE, party(window=2), CHAPTERS).values()} == {questions[1]}
    # A chapter the table has read to the end is passed over.
    doc = party(window=2)
    for row in CHAPTERS[1]['deeds']:
        show(doc, row['action'], 1)
    assert question_of(CASE, doc, CHAPTERS) == questions[2]


def test_no_errands_without_words_at_the_final_hearing_or_after_the_end():
    assert tasks_of(CASE, party(), None) == {}
    assert tasks_of(CASE, party(window=14, phase='final_hearing'), CHAPTERS) == {}
    assert tasks_of(CASE, {**party(), 'final': {'code': 'solved'}}, CHAPTERS) == {}


def test_the_errand_does_not_depend_on_the_solution():
    # Nothing of the sealed part but the looks of the heroes is read.
    doc = party()
    assert tasks_of(CASE, {**doc, 'sealed': {'looks': {}, 'variant_id': 'variant_a'}}, CHAPTERS) == tasks_of(CASE, doc, CHAPTERS)


def test_the_words_of_the_errands_send_to_plain_things_near_by_and_invent_no_hours():
    known = [CASE['setting'][key]['text'] for key in ('blurb', 'crime')]
    assert len(ABOUT) == sum(len(chapter['deeds']) for chapter in CHAPTERS) >= 40
    assert not {DEEDS[action]['location'] for action in ABOUT} & {'cellar', 'boathouse'}, 'three moves do not reach there from every room'
    for chapter in CHAPTERS:
        for row in chapter['deeds']:
            assert not invented_hours(row['text'], known), row['text']
            assert ' сам ' not in row['text'].lower() or 'хозяин' in row['text'].lower() or ' он ' in row['text'], 'the reader has no gender here'


@pytest.mark.parametrize('spoil', [
    lambda tasks: tasks[0]['deeds'][0].update(action='no_such_deed'),
    lambda tasks: tasks[1]['deeds'].append(copy.deepcopy(tasks[0]['deeds'][0])),
    lambda tasks: tasks[0]['deeds'][0].update(text=' '),
    lambda tasks: tasks[0]['deeds'][0].update(about=['nobody']),
    lambda tasks: tasks[0].update(question=''),
    lambda tasks: tasks[0].update(deeds=[]),
    lambda tasks: tasks.clear(),
])
def test_a_broken_errand_refuses_the_file(spoil):
    doc = copy.deepcopy(VOICES)
    assert check_voices(doc, CASE) is doc
    spoil(doc['tasks'])
    with pytest.raises(VoicesError):
        check_voices(doc, CASE)
