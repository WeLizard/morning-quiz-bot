"""«Вьюк на двоих» at the «Шафрановая стоянка» (FARM_DYEWORKS_AND_ENDGAME.md §4а.3): the joint load of two neighbours."""
from collections import Counter

import pytest

from qw_farm import land_games as lg
from qw_farm.catalog import LEVELS, ROUTES
from qw_farm.domain import FarmError, apply, new_farm, validate_state
from qw_farm.expansion import upgrade_state

T0 = 1_800_000_000
n = [0]
ids = iter(range(1, 100000))
CAMP = ROUTES['caravan_camp']


def farm(lv=34, caravan=True, name='Ферма'):
    f = upgrade_state(new_farm('00000000-0000-4000-8000-0000000003%02d' % next(ids), name, T0))
    f.update(xp=LEVELS[lv - 1], coins=10 ** 6, starter_credit=0)
    f['inventory'].update(bread=20, tea=20, cheese=20)
    if caravan:
        f['expeditions'] = dict(trips={'south_caravan': 1}, dry=0, notes=[], finds={})
    return f


def pair(**kw):
    a, b = farm(name='Лесная', **kw), farm(name='Речная', **kw)
    a['neighbors'][b['id']] = {'name': b['name'], 'status': 'accepted', 'accepted_at': T0}
    b['neighbors'][a['id']] = {'name': a['name'], 'status': 'accepted', 'accepted_at': T0}
    return a, b


def cmd(f, kind, data, at=T0, other=None):
    n[0] += 1
    return apply(f, other or f, kind, data, at, f'pk{n[0]:06d}')


def code(fn, *a, **k):
    with pytest.raises(FarmError) as e:
        fn(*a, **k)
    return e.value.code


def start(play=True, at=T0):
    a, b = pair()
    cmd(a, 'caravan_invite', dict(route='caravan_camp', play=play), at, other=b)
    cmd(b, 'caravan_join', {}, at + 10, other=a)
    return a, b, a['trips'][0], b['trips'][0]


def perfect_moves(plan):
    """Six equal pairs, heaviest at the bottom, the same nest on both sides: tilt 0, nothing heavy on top, nothing cracked."""
    left = Counter()
    by_kind = {}
    for i, k in enumerate(plan['pile']):
        by_kind.setdefault(k, []).append(i)
    pairs = sorted((k for k, idx in by_kind.items() for _ in range(len(idx) // 2)), key=lambda k: -lg._WEIGHT[k])[:6]
    moves = []
    for slot, k in enumerate(pairs):
        col = slot % 2
        for _ in range(2):
            moves.append([by_kind[k][left[k]], col])
            left[k] += 1
    return moves


# ------------------------------------------------------------------------------------------------ pure rules
@pytest.mark.parametrize('seed', ['a', 'b', 'c', 'd', 'e', 'f'])
def test_pile_has_six_pairs_and_a_perfect_load(seed):
    plan = lg.make_pack_plan(seed)
    assert plan == lg.make_pack_plan(seed) and len(plan['pile']) == 14
    assert sum(c // 2 for c in Counter(plan['pile']).values()) >= 6
    res = lg.pack_finish(plan, perfect_moves(plan))
    assert (res['score'], res['tilt'], res['inv'], res['cracked'], res['master']) == (1000, 0, 0, 0, 0)


def test_tilt_heavy_on_top_and_cracks_are_counted():
    plan = dict(v=1, pile=['oil', 'pot', 'saffron', 'dishes', 'silk', 'carpet', 'spice', 'pot', 'oil', 'silk', 'carpet', 'spice', 'saffron', 'dishes'])
    # left: oil, then pot on it (heavier on a fragile jug); right: saffron outer
    st = lg.pack_state(plan, [[0, 0], [2, 1], [1, 0]])
    assert st['load'] == [[['oil', 'pot'], []], [[], ['saffron']]]
    assert lg.pack_tilt(st['load']) == 4 + 5 - 2
    s = lg.pack_score(st['load'])
    assert (s['inv'], s['cracked'], s['even'], s['low'], s['safe']) == (1, 1, 600 * 5 // 12, 225, 75)


@pytest.mark.parametrize('moves', [
    [[0, 0], [0, 1]],                                  # the same bundle twice
    [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0]],   # a fourth bundle in the left inner column
    [[0, 2]], [[14, 0]], [[-1, 0]], [[0, '0']], [[0]], 'x',
    [[i, i % 2] for i in range(13)],                   # more than twelve
])
def test_bad_moves_are_rejected(moves):
    assert lg.pack_state(lg.make_pack_plan('a'), moves) is None


def test_the_master_loads_for_nobody_and_earns_nothing():
    plan = lg.make_pack_plan('a')
    res = lg.pack_finish(plan, [])
    assert res['master'] == 12 and len(res['moves']) == 12 and res['score'] == 0 and res['load_score'] > 0
    half = lg.pack_finish(plan, perfect_moves(plan)[:6])
    assert half['master'] == 6 and half['score'] == half['load_score'] * 6 // 12
    assert lg.pack_state(plan, half['moves']) is not None


# ------------------------------------------------------------------------------------------------ the joint work
def test_route_is_joint_land_work_of_the_caravan():
    assert CAMP['kind'] == 'land' and CAMP['land'] == 'south_caravan' and CAMP['joint'] and CAMP['game'] == 'pack'
    f = farm()
    assert code(cmd, f, 'start_trip', dict(route='caravan_camp', guide='')) == 'joint_route'


def test_both_neighbours_need_the_caravan_behind_them():
    a, b = pair()
    b['expeditions']['trips'] = {}
    assert code(cmd, a, 'caravan_invite', dict(route='caravan_camp'), other=b) == 'land_unknown'
    assert code(cmd, b, 'caravan_invite', dict(route='caravan_camp'), other=a) == 'land_unknown'
    assert code(cmd, a, 'caravan_invite', dict(route='kurgan_madder'), other=b) == 'invalid_command'
    assert code(cmd, a, 'caravan_invite', dict(route='south_caravan', play=False), other=b) == 'invalid_command'


def test_join_gives_both_the_same_game_and_halves():
    a, b, ta, tb = start()
    assert ta['id'] == tb['id'] and ta['outputs'] == tb['outputs'] == {'saffron_stigma': 2} and ta['xp'] == tb['xp'] == 60
    ga, gb = ta['game'], tb['game']
    assert ga['plan'] == gb['plan'] and (ga['side'], gb['side']) == (0, 1) and ga['moves'] == gb['moves'] == []
    assert ga['expires_at'] == gb['expires_at'] == min(ta['ready_at'], tb['ready_at'])
    assert a['coins'] == b['coins'] == 10 ** 6 - 30 and a['inventory']['bread'] == b['inventory']['bread'] == 19
    validate_state(a)
    validate_state(b)


def test_without_the_game_the_master_loads_and_it_is_shorter():
    a, b, ta, tb = start(play=False)
    assert 'game' not in ta and 'game' not in tb and ta['ready_at'] - ta['started_at'] == CAMP['seconds'] * 8 // 10
    cmd(a, 'collect_trip', dict(trip=ta['id']), ta['ready_at'])
    assert a['inventory']['saffron_stigma'] == 2


def test_without_the_game_a_trail_map_still_shortens_its_half():
    a, b = pair()
    b['inventory']['trail_map'] = 1
    cmd(a, 'caravan_invite', dict(route='caravan_camp', play=False), T0, other=b)
    cmd(b, 'caravan_join', {}, T0 + 10, other=a)
    ta, tb = a['trips'][0], b['trips'][0]
    assert tb['map'] and b['inventory'].get('trail_map', 0) == 0
    assert ta['ready_at'] - ta['started_at'] == CAMP['seconds'] * 8 // 10
    assert tb['ready_at'] - tb['started_at'] == CAMP['seconds'] * 75 // 100 * 8 // 10


def test_turns_alternate_and_a_perfect_load_pays_x16_to_both():
    a, b, ta, tb = start()
    moves = perfect_moves(ta['game']['plan'])
    assert code(cmd, b, 'pack_move', dict(trip=ta['id'], bundle=moves[0][0], col=0), T0 + 20, other=a) == 'not_your_turn'
    for i, (bundle, col) in enumerate(moves):
        me, other = (a, b) if i % 2 == 0 else (b, a)
        cmd(me, 'pack_move', dict(trip=ta['id'], bundle=bundle, col=col), T0 + 30 + i, other=other)
        if i == 0:
            assert code(cmd, a, 'pack_move', dict(trip=ta['id'], bundle=moves[1][0], col=0), T0 + 31, other=b) == 'not_your_turn'
            assert b['events'][0]['text'].endswith('Твой ход у верблюда.')
    assert ta['game']['state'] == tb['game']['state'] == 'done' and ta['game']['q'] == tb['game']['q'] == 1600
    assert ta['game']['moves'] == tb['game']['moves'] == moves
    assert code(cmd, a, 'trip_play', dict(trip=ta['id'], log={}), T0 + 50) == 'no_game'
    cmd(a, 'collect_trip', dict(trip=ta['id']), ta['ready_at'])
    cmd(b, 'collect_trip', dict(trip=tb['id']), tb['ready_at'])
    assert a['inventory']['saffron_stigma'] == b['inventory']['saffron_stigma'] == 3
    validate_state(a)
    validate_state(b)


def test_a_bad_move_and_a_move_after_the_end_are_refused():
    a, b, ta, tb = start()
    plan = ta['game']['plan']
    cmd(a, 'pack_move', dict(trip=ta['id'], bundle=0, col=0), T0 + 20, other=b)
    assert code(cmd, b, 'pack_move', dict(trip=ta['id'], bundle=0, col=0), T0 + 21, other=a) == 'bad_move'
    assert code(cmd, b, 'pack_move', dict(trip=ta['id'], bundle=1, col=3), T0 + 21, other=a) == 'bad_move'
    end = ta['game']['expires_at']
    assert code(cmd, b, 'pack_move', dict(trip=ta['id'], bundle=1, col=0), end, other=a) == 'game_expired'
    assert ta['game']['moves'] == tb['game']['moves'] == [[0, 0]] and len(plan['pile']) == 14


def test_moves_left_are_made_by_the_master_alike_on_both_farms():
    a, b, ta, tb = start()
    moves = perfect_moves(ta['game']['plan'])[:4]
    for i, (bundle, col) in enumerate(moves):
        me, other = (a, b) if i % 2 == 0 else (b, a)
        cmd(me, 'pack_move', dict(trip=ta['id'], bundle=bundle, col=col), T0 + 30 + i, other=other)
    cmd(a, 'collect_trip', dict(trip=ta['id']), ta['ready_at'])
    cmd(b, 'collect_trip', dict(trip=tb['id']), tb['ready_at'] + 999)
    res = lg.pack_finish(ta['game']['plan'], moves)
    assert res['master'] == 8 and res['score'] == res['load_score'] * 4 // 12
    assert a['inventory']['saffron_stigma'] == b['inventory']['saffron_stigma']


def test_a_move_needs_the_partners_open_half():
    a, b, ta, tb = start()
    b['trips'].remove(tb)
    assert code(cmd, a, 'pack_move', dict(trip=ta['id'], bundle=0, col=0), T0 + 20, other=b) == 'partner_left'
    c = farm()
    assert code(cmd, a, 'pack_move', dict(trip=ta['id'], bundle=0, col=0), T0 + 20, other=c) == 'no_game'
