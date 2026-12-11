"""«Горное пастбище» and its land work «Перегон» (docs/tasks/FARM_DYEWORKS_AND_ENDGAME.md §4а.6)."""
import math
import statistics

import pytest

from qw_farm import land_games as lg, trip_games as tg
from qw_farm.catalog import ITEMS, RECIPES, ROUTES, _av
from qw_farm.domain import validate_state
from tests.test_farm_land_games import T0, cmd, code, farm, start

SEEDS = [f'h{k}' for k in range(24)]
H = lg.HERD


# ------------------------------------------------------------------------------------------------ bots
def _free(st):
    return [i for i, pen in enumerate(st['pen']) if not pen]


def shepherd(plan, st, behind=130):
    """Drive the stragglers of the lowest stage to its gate from behind; fetch a yak that strays from the group first."""
    F, free = H['fx'], _free(st)
    if not free:
        return None
    stage = min(lg.herd_stage(st, i) for i in free)
    pts = [(st['p'][i][0] / F, st['p'][i][1] / F) for i in free if lg.herd_stage(st, i) == stage]
    gx, gy = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
    tx, ty = plan['gaps'][stage], H['fences'][stage] + 80
    fx, fy = max(pts, key=lambda p: math.hypot(p[0] - gx, p[1] - gy))
    far = math.hypot(fx - gx, fy - gy)
    if far > 60 + 25 * math.sqrt(len(pts)):
        x, y = fx + (fx - gx) / far * 70, fy + (fy - gy) / far * 70
    else:
        d = math.hypot(gx - tx, gy - ty) or 1
        x, y = gx + (gx - tx) / d * behind, gy + (gy - ty) / d * behind
    return [max(0, min(H['size'], round(x))), max(0, min(H['size'], round(y)))]


def straight_down(plan, st):
    """The naive drive: stay above the herd and push it down, never round to the gate."""
    F, free = H['fx'], _free(st)
    gx = sum(st['p'][i][0] for i in free) / len(free) / F
    gy = sum(st['p'][i][1] for i in free) / len(free) / F
    return [round(gx), max(0, round(gy - 150))]


def play(plan, bot=None, every=100, whistle_every=0, end=None):
    """Step the herd like the client does and return the log it sends (moves at the step they apply)."""
    st, moves, whistles = lg.herd_start(plan), [], []
    stop = H['limit_ms'] if end is None else end
    while st['t'] < stop and not all(st['pen']):
        if bot and st['t'] % every == 0:
            target = bot(plan, st)
            if target and target != st['target']:
                st['target'] = target
                moves.append([st['t'], *target])
        if whistle_every and st['t'] % whistle_every == 0 and st['t'] and lg.herd_whistle_ok(st):
            st['whistle'] = st['t']
            whistles.append(st['t'])
        lg.herd_step(plan, st)
    return dict(v=1, moves=moves, whistles=whistles, end=st['t'])


# ------------------------------------------------------------------------------------------------ the plan and the replay
@pytest.mark.parametrize('seed', SEEDS[:8])
def test_plan_is_deterministic_gates_zigzag_and_yaks_start_apart(seed):
    plan = lg.make_herd_plan(seed)
    assert plan == lg.make_herd_plan(seed) and len(plan['gaps']) == len(H['fences']) and len(plan['yaks']) == H['yaks']
    assert all(H['gap_min'] <= x <= H['gap_max'] for x in plan['gaps'])
    assert all(abs(a - b) >= H['shift'] for a, b in zip(plan['gaps'], plan['gaps'][1:]))
    for k, (x, y) in enumerate(plan['yaks']):
        assert H['start_y'][0] <= y <= H['start_y'][1] < H['fences'][0]
        assert all(math.dist((x, y), q) >= 2 * H['yak_r'] + 6 for q in plan['yaks'][k + 1:])
    assert all(len(row) == H['limit_ms'] // H['wander_ms'] + 1 for row in plan['wander'])
    for spans in plan['stubborn']:
        assert H['stubborn'][0] <= len(spans) <= H['stubborn'][1]
        assert all(H['stubborn_ms'][0] <= b - a <= H['stubborn_ms'][1] and b <= H['limit_ms'] for a, b in spans)


def test_a_good_shepherd_pens_the_herd_and_skill_decides():
    best, naive, idle, times = [], [], [], []
    for seed in SEEDS:
        plan = lg.make_herd_plan(seed)
        res = lg.herd_result(plan, play(plan, shepherd))
        best.append(res['score'])
        times.append(res['end'])
        naive.append(lg.herd_result(plan, play(plan, straight_down))['score'])
        idle.append(lg.herd_result(plan, play(plan))['score'])
    assert min(best) >= 950 and statistics.median(best) == 1000 and statistics.median(times) <= 45_000
    assert statistics.median(naive) <= 300, 'pushing the herd straight down jams it against the walls'
    assert statistics.median(idle) == 0 and max(idle) < 250, 'a dog sitting at the top drives nobody home'


def test_walls_hold_the_yaks_outside_the_gates():
    plan = lg.make_herd_plan('h1')
    st = lg.herd_start(plan)
    for t in range(0, H['limit_ms'], H['step_ms']):            # the dog pushes straight down through the middle
        st['target'] = [500, min(1000, 60 + t // 60)]
        lg.herd_step(plan, st)
        for i, (x, y) in enumerate(st['p']):
            for k, fy in enumerate(H['fences']):
                gl, gr = plan['gaps'][k] - H['gap'] // 2, plan['gaps'][k] + H['gap'] // 2
                if not gl * H['fx'] <= x <= gr * H['fx']:
                    assert abs(y - fy * H['fx']) >= H['fence_pad'] * H['fx'], (t, i, k)


def test_score_counts_a_quarter_per_wall_and_the_pen_whole():
    plan = lg.make_herd_plan('h2')
    st = lg.herd_start(plan)
    F = H['fx']
    st['p'][0][1] = (H['fences'][0] + 30) * F                   # past the first wall
    st['p'][1][1] = (H['fences'][2] + 30) * F                   # past the third
    st['pen'][2] = True
    assert [lg.herd_stage(st, i) for i in range(3)] == [1, 3, 4]
    assert lg.herd_score(st) == 1000 * 8 // 28


def test_the_whistle_pulls_the_herd_together():
    plan = lg.make_herd_plan('h3')
    spread = []
    for whistle in (False, True):
        st = lg.herd_start(plan)
        for _ in range(20):
            lg.herd_step(plan, st)
        if whistle:
            st['whistle'] = st['t']
        for _ in range(H['whistle_ms'] // H['step_ms']):
            lg.herd_step(plan, st)
        cx = sum(p[0] for p in st['p']) / len(st['p'])
        cy = sum(p[1] for p in st['p']) / len(st['p'])
        spread.append(sum(math.hypot(p[0] - cx, p[1] - cy) for p in st['p']))
    assert spread[1] < spread[0] * .8


def test_an_early_hand_in_stops_the_replay_there():
    plan = lg.make_herd_plan('h4')
    full = play(plan, shepherd)
    early = play(plan, shepherd, end=10_000)
    res = lg.herd_result(plan, early)
    assert res['end'] == 10_000 and res['score'] < lg.herd_result(plan, full)['score']
    assert lg.herd_result(plan, dict(full, end=10_000)) is None, 'moves after the hand-in'


@pytest.mark.parametrize('log', [
    None, [], dict(v=1), dict(v=2, moves=[], whistles=[], end=0), dict(v=1, moves=[], whistles=[], end=0, x=1),
    dict(v=1, moves='x', whistles=[], end=0), dict(v=1, moves=[], whistles=[], end=60_050),
    dict(v=1, moves=[], whistles=[], end=1025), dict(v=1, moves=[], whistles=[], end=-50), dict(v=1, moves=[], whistles=[], end=1.0),
    dict(v=1, moves=[[100, 500]], whistles=[], end=1000), dict(v=1, moves=[[100, 500, 500.0]], whistles=[], end=1000),
    dict(v=1, moves=[[110, 500, 500]], whistles=[], end=1000),                     # not on a step
    dict(v=1, moves=[[100, 500, 500], [100, 400, 400]], whistles=[], end=1000),     # twice in a step
    dict(v=1, moves=[[200, 500, 500], [100, 400, 400]], whistles=[], end=1000),
    dict(v=1, moves=[[100, 1001, 500]], whistles=[], end=1000), dict(v=1, moves=[[100, 500, -1]], whistles=[], end=1000),
    dict(v=1, moves=[], whistles=[1000, 5000], end=10_000),                         # the whistle again too soon
    dict(v=1, moves=[], whistles=[1010], end=10_000), dict(v=1, moves=[], whistles=[True], end=10_000),
    dict(v=1, moves=[[1000, 500, 500]], whistles=[], end=1000),                     # a move at the hand-in step
])
def test_bad_logs_are_rejected(log):
    assert lg.herd_result(lg.make_herd_plan('a'), log) is None


# ------------------------------------------------------------------------------------------------ the land and its work
def test_pasture_is_an_expedition_and_the_drive_is_its_work():
    p, d = ROUTES['mountain_pasture'], ROUTES['pasture_drive']
    assert (p['kind'], p['level'], p['game'], p['rare'], p['cost'], p['seconds']) == ('expedition', 36, 'trek', 'edelweiss', 800, 12 * 3600)
    assert (d['kind'], d['land'], d['game'], d['level'], d['seconds']) == ('land', 'mountain_pasture', 'herd', 36, 3 * 3600)
    assert p['outputs'] == {'mountain_herbs': 8, 'yak_milk': 6} and d['outputs'] == {'yak_milk': 4, 'mountain_herbs': 2}
    assert ITEMS['edelweiss']['kind'] == 'find'


def test_drive_opens_after_the_first_pasture_trip_and_level_36():
    assert code(start, farm(lv=36, lands=('sea_coast',)), 'pasture_drive') == 'land_unknown'
    assert code(start, farm(lv=35, lands=('mountain_pasture',)), 'pasture_drive') == 'locked'
    trip = start(farm(lv=36, lands=('mountain_pasture',)), 'pasture_drive')
    assert trip['game']['kind'] == 'herd' and trip['game']['q'] == 1000


def test_a_whole_herd_pays_x16_not_faster_than_the_clock():
    f = farm(lv=36, lands=('mountain_pasture',))
    trip = start(f, 'pasture_drive')
    plan = trip['game']['plan']
    assert plan == lg.make_herd_plan(trip['game']['seed'])
    log = play(plan, shepherd)
    assert lg.herd_result(plan, log)['penned'] == H['yaks'], 'this seed needs a plan the shepherd pens whole'
    assert code(cmd, f, 'trip_play', dict(trip=trip['id'], log=log), T0 + 1) == 'too_fast'
    cmd(f, 'trip_play', dict(trip=trip['id'], log=log), T0 + log['end'] // 1000 + 2)
    assert trip['game']['state'] == 'done' and trip['game']['q'] == 1600 and trip['game']['penned'] == H['yaks']
    assert tg.final_outputs(trip) == {'yak_milk': 6, 'mountain_herbs': 3}
    validate_state(f)


@pytest.mark.parametrize('rid', ['highland_cheese', 'mountain_tea', 'salt_tea'])
def test_the_mountain_goods_pay_by_the_workshop_law(rid):
    r = RECIPES[rid]
    value_in = sum(ITEMS[k]['price'] * q for k, q in r['inputs'].items())
    value_out = sum(ITEMS[k]['price'] * q for k, q in r['outputs'].items())
    assert abs(value_out - value_in - _av(r['seconds'], r['level'])) <= 0.10 * _av(r['seconds'], r['level'])
    assert {'yak_milk', 'mountain_herbs'} & set(r['inputs'])
