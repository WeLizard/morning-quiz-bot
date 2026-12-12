"""«Северная тайга» and its land work «Шишкобой» (docs/tasks/FARM_DYEWORKS_AND_ENDGAME.md §4а.7)."""
import random
import statistics

import pytest

from qw_farm import land_games as lg, trip_games as tg
from qw_farm.catalog import ITEMS, RECIPES, ROUTES, _av
from qw_farm.domain import validate_state
from tests.test_farm_land_games import T0, cmd, code, farm, start

SEEDS = [f'c{k}' for k in range(24)]
C = lg.CONES


# ------------------------------------------------------------------------------------------------ bots
def land_x(thing):
    """Where a thing in flight crosses the rim of the box, and in how many steps (None when it is already below)."""
    F = C['fx']
    x, y, vx, vy, _ = thing
    if y >= C['rim'] * F:
        return None
    k = 0
    while y < C['rim'] * F:
        k += 1
        vy += C['g']
        x += vx
        y += vy
    return x / F, k


def catcher(st, err=0, rnd=None):
    """Go to the soonest cone the box can still reach; step aside from a branch that lands there."""
    F, box = C['fx'], st['box'] / C['fx']
    goals = sorted((land + (thing[4],) for thing in st['air'] if (land := land_x(thing))), key=lambda g: g[1])
    best = next((x for x, k, br in goals if not br and abs(x - box) <= C['box_speed'] * k + C['half_w'] - 10), None)
    if best is None:
        return None
    for x, _, br in goals:
        if br and abs(x - best) < C['half_w'] + 8:
            best += (C['half_w'] + 10) * (1 if best < x else -1)
    if err:
        best += (rnd or random).uniform(-err, err)
    return round(max(C['box_x'][0], min(C['box_x'][1], best)))


def on_beat(max_air=1, sd=0):
    """Strike at an extreme of the sway (off by a random error ``sd`` ms) when at most ``max_air`` cones are in flight."""
    def rule(plan, st, rnd):
        (t0, _, _), _ = lg.cones_beat(plan, st['t'])
        aim = t0 + (round(rnd.gauss(0, sd) / C['step_ms']) * C['step_ms'] if sd else 0)
        return st['t'] == aim and sum(1 for thing in st['air'] if not thing[4]) <= max_air
    return rule


def mash(plan, st, rnd):
    return True


def play(plan, rule=None, every=50, err=0, seed=0, still=False, end=None):
    """Step the cedar like the client does and return the log it sends (input at the step it applies)."""
    rnd, st, hits, moves = random.Random(seed), lg.cones_start(plan), [], []
    stop = C['limit_ms'] if end is None else end
    while st['t'] < stop and not lg.cones_over(st):
        if not still and st['t'] % every == 0:
            x = catcher(st, err, rnd)
            if x is not None and x != st['target']:
                st['target'] = x
                moves.append([st['t'], x])
        if rule and lg.cones_ready(st) and st['hits'] < C['hits_max'] and rule(plan, st, rnd):
            lg.cones_hit(plan, st)
            hits.append(st['t'])
        lg.cones_step(plan, st)
    return dict(v=1, hits=hits, moves=moves, end=st['t'])


# ------------------------------------------------------------------------------------------------ the plan and the replay
@pytest.mark.parametrize('seed', SEEDS[:8])
def test_plan_is_deterministic_and_the_sway_alternates(seed):
    plan = lg.make_cones_plan(seed)
    assert plan == lg.make_cones_plan(seed) and len(plan['hits']) == C['hits_max']
    ext = plan['ext']
    assert ext[0][0] == C['ext0'] and ext[-1][0] >= C['limit_ms']
    for (a, s, amp), (b, s2, _) in zip(ext, ext[1:]):
        assert s2 == -s and C['half'][0] <= b - a <= C['half'][1] and C['amp'][0] <= amp <= C['amp'][1]
    for h in plan['hits']:
        assert [C['y0'][k][0] <= c[1] <= C['y0'][k][1] for k, c in enumerate(h['cones'])] == [True] * 3
        assert h['branch'] is None or h['branch'][3] == C['branch_vy']


def test_the_beat_grades_a_hit():
    plan = lg.make_cones_plan('c1')
    t0 = plan['ext'][3][0]
    assert [lg.cones_beat(plan, t0 + d)[1] for d in (0, 50, -50, 100, 150, 200)] == [0, 0, 0, 1, 1, 2]


def test_a_good_catcher_on_the_beat_fills_the_box_and_skill_decides():
    best, sloppy, mashed, still, times = [], [], [], [], []
    for i, seed in enumerate(SEEDS):
        plan = lg.make_cones_plan(seed)
        res = lg.cones_result(plan, play(plan, on_beat()))
        best.append(res['score'])
        times.append(res['end'])
        sloppy.append(lg.cones_result(plan, play(plan, on_beat(2, 90), 250, 40, i))['score'])
        mashed.append(lg.cones_result(plan, play(plan, mash))['score'])
        still.append(lg.cones_result(plan, play(plan, on_beat(9), still=True))['score'])
    assert statistics.median(best) >= 850 and min(best) >= 700 and statistics.median(times) <= 35_000
    assert statistics.median(sloppy) < statistics.median(best)
    assert statistics.median(mashed) <= 700, 'striking off the beat knocks too few cones'
    assert statistics.median(still) <= 300, 'a box that stands still catches little'
    assert lg.cones_result(lg.make_cones_plan('c0'), play(lg.make_cones_plan('c0')))['score'] == 0


def test_cones_fly_to_the_leaning_side_and_the_box_catches_on_the_rim():
    plan = lg.make_cones_plan('c2')
    st = lg.cones_start(plan)
    e = plan['ext'][1]
    while st['t'] < e[0]:
        lg.cones_step(plan, st)
    grade, n = lg.cones_hit(plan, st)
    assert grade == 0 and n == 3 and st['left'] == C['crown'] - 3
    lands = [land_x(thing)[0] for thing in st['air'] if not thing[4]]
    assert sum((x - 500) * e[1] > 0 for x in lands) >= 2, 'most cones fly to the side the crown leans'
    st['target'] = round(lands[0])
    st['box'] = st['target'] * C['fx']
    while st['air']:
        lg.cones_step(plan, st)
    got = st['caught'] + st['branches']                 # a branch that falls into the box knocks a caught cone out
    assert got >= 1 and len([g for g in st['ground'] if not g[1]]) == 3 - got


def test_a_branch_in_the_box_knocks_a_cone_out():
    plan = lg.make_cones_plan('c5')
    st = lg.cones_start(plan)
    st['caught'], F = 2, C['fx']
    st["air"] = [[500 * F, C["rim"] * F - 10, 0, 0, 1]]
    lg.cones_step(plan, st)
    assert st['caught'] == 1 and st['branches'] == 1


def test_an_early_hand_in_stops_the_replay_there():
    plan = lg.make_cones_plan('c4')
    full = play(plan, on_beat())
    early = play(plan, on_beat(), end=8_000)
    res = lg.cones_result(plan, early)
    assert res['end'] == 8_000 and res['score'] < lg.cones_result(plan, full)['score']
    assert lg.cones_result(plan, dict(full, end=8_000)) is None, 'input after the hand-in'


@pytest.mark.parametrize('log', [
    None, [], dict(v=1), dict(v=2, hits=[], moves=[], end=0), dict(v=1, hits=[], moves=[], end=0, x=1),
    dict(v=1, hits='x', moves=[], end=0), dict(v=1, hits=[], moves=[], end=45_050), dict(v=1, hits=[], moves=[], end=1025),
    dict(v=1, hits=[], moves=[], end=-50), dict(v=1, hits=[], moves=[], end=1.0),
    dict(v=1, hits=[1000, 2000], moves=[], end=5000),                               # the колот is not up yet
    dict(v=1, hits=[1010], moves=[], end=5000), dict(v=1, hits=[True], moves=[], end=5000), dict(v=1, hits=[5000], moves=[], end=5000),
    dict(v=1, hits=list(range(0, 50_000, 1200)), moves=[], end=45_000),             # more hits than the plan has
    dict(v=1, hits=[], moves=[[100]], end=1000), dict(v=1, hits=[], moves=[[100, 500.0]], end=1000),
    dict(v=1, hits=[], moves=[[110, 500]], end=1000), dict(v=1, hits=[], moves=[[100, 500], [100, 400]], end=1000),
    dict(v=1, hits=[], moves=[[100, 30]], end=1000), dict(v=1, hits=[], moves=[[100, 960]], end=1000),
    dict(v=1, hits=[], moves=[[1000, 500]], end=1000),
])
def test_bad_logs_are_rejected(log):
    assert lg.cones_result(lg.make_cones_plan('a'), log) is None


# ------------------------------------------------------------------------------------------------ the land and its work
def test_taiga_is_an_expedition_and_the_cedar_grove_is_its_work():
    t, w = ROUTES['north_taiga'], ROUTES['taiga_cones']
    assert (t['kind'], t['level'], t['game'], t['rare'], t['cost'], t['seconds']) == ('expedition', 37, 'trek', 'birch_letter', 900, 12 * 3600)
    assert (w['kind'], w['land'], w['game'], w['level'], w['seconds']) == ('land', 'north_taiga', 'cones', 37, 3 * 3600)
    assert t['outputs'] == {'cedar_nuts': 6, 'cloudberry': 6, 'resin': 4} and w['outputs'] == {'cedar_nuts': 4, 'resin': 1}
    assert ITEMS['birch_letter']['kind'] == 'find'


def test_the_grove_opens_after_the_first_taiga_trip_and_level_37():
    assert code(start, farm(lv=37, lands=('mountain_pasture',)), 'taiga_cones') == 'land_unknown'
    assert code(start, farm(lv=36, lands=('north_taiga',)), 'taiga_cones') == 'locked'
    trip = start(farm(lv=37, lands=('north_taiga',)), 'taiga_cones')
    assert trip['game']['kind'] == 'cones' and trip['game']['q'] == 1000


def test_a_full_box_pays_more_not_faster_than_the_clock():
    f = farm(lv=37, lands=('north_taiga',))
    trip = start(f, 'taiga_cones')
    plan = trip['game']['plan']
    assert plan == lg.make_cones_plan(trip['game']['seed'])
    log = play(plan, on_beat())
    res = lg.cones_result(plan, log)
    assert code(cmd, f, 'trip_play', dict(trip=trip['id'], log=log), T0 + 1) == 'too_fast'
    out = cmd(f, 'trip_play', dict(trip=trip['id'], log=log), T0 + log['end'] // 1000 + 2)
    assert trip['game']['state'] == 'done' and trip['game']['caught'] == res['caught'] and trip['game']['q'] == 1000 + 600 * res['score'] // 1000
    assert tg.final_outputs(trip)['cedar_nuts'] > 4
    assert f'Шишкобой: в коробе {res["caught"]} шишек из 45.' in str(out)
    validate_state(f)


@pytest.mark.parametrize('rid', ['cedar_oil', 'cloudberry_jam', 'pine_soap'])
def test_the_taiga_goods_pay_by_the_workshop_law(rid):
    r = RECIPES[rid]
    value_in = sum(ITEMS[k]['price'] * q for k, q in r['inputs'].items())
    value_out = sum(ITEMS[k]['price'] * q for k, q in r['outputs'].items())
    assert abs(value_out - value_in - _av(r['seconds'], r['level'])) <= 0.10 * _av(r['seconds'], r['level'])
    assert {'cedar_nuts', 'cloudberry', 'resin'} & set(r['inputs'])
