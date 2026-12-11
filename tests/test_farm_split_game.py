"""«Каменный карьер» and its land work «Раскол» (docs/tasks/FARM_DYEWORKS_AND_ENDGAME.md §4а.4)."""
import pytest

from qw_farm import land_games as lg, textile, trip_games as tg
from qw_farm.catalog import ITEMS, RECIPES, ROUTES, _av
from qw_farm.domain import validate_state
from tests.test_farm_dyeworks_craft import SEAL_OF, dyefarm
from tests.test_farm_land_games import T0, cmd, code, farm, start

SEEDS = [f's{k}' for k in range(60)]


def played(cuts, gap=200):
    return dict(v=1, cuts=[[gap * (k + 1), *c] for k, c in enumerate(cuts)])


# ------------------------------------------------------------------------------------------------ the plan
@pytest.mark.parametrize('seed', SEEDS)
def test_plan_is_deterministic_and_a_fair_slab(seed):
    plan, cuts = lg.split_solution(seed)
    S = lg.SPLIT
    assert plan == lg.make_split_plan(seed) and (plan['w'], plan['h']) == (5, 6)
    assert plan['wedges'] == len(cuts) + 1 and len(plan['veins']) == len(cuts) + 1
    assert len(plan['order']) >= S['blocks_min'] and len({tuple(o) for o in plan['order']}) >= 3
    assert all(o[0] <= o[1] <= S['max_dim'] and S['block_min'] <= o[0] * o[1] <= S['block_max'] for o in plan['order'])
    assert 1 <= len(plan['flaws']) <= S['waste_max']
    res = lg.split_result(plan, played(cuts))
    assert res['score'] == 1000 and res['wedges'] == len(cuts), 'the generator\'s cuts are a perfect play on the veins'
    assert res['blocks'] == len(plan['order']) and all(lg.SPLIT['block_min'] > w * h for (_, _, w, h), f in
                                                        zip(res['pieces'], res['flags']) if not f)


def test_a_cut_along_a_whole_vein_costs_one_wedge_and_off_the_veins_two():
    plan, cuts = lg.split_solution('a')
    units = lg._vein_units(plan)
    pieces = [[0, 0, 5, 6]]
    assert lg.split_cut(plan, pieces, cuts[0], units) == 1
    off = next([a, line, 0] for a in (0, 1) for line in range(1, 5 if a == 0 else 6)
               if any((a, line, t) not in units for t in range(6 if a == 0 else 5)))
    assert lg.split_cut(plan, [[0, 0, 5, 6]], off, units) == 2
    assert lg.split_cut(plan, [[0, 0, 5, 6]], [0, 0, 0], units) is None, 'a line on the edge crosses no piece'


def test_the_false_vein_spoils_a_block_and_a_flaw_never_makes_one():
    for seed in SEEDS[:20]:
        plan, cuts = lg.split_solution(seed)
        false = next(v[:3] for v in plan['veins'] if v[:3] not in cuts)
        res = lg.split_result(plan, played(cuts + [false]))
        assert res is not None and res['score'] < 1000 and res['wedges'] == plan['wedges']
        crumbs = [p for p, f in zip(res['pieces'], res['flags']) if not f]
        assert any(x <= fx < x + w and y <= fy < y + h for x, y, w, h in crumbs for fx, fy in plan['flaws'])


def test_rotated_blocks_match_the_order():
    plan = dict(v=1, w=5, h=6, veins=[], flaws=[], order=[[2, 3]], wedges=1)
    assert lg.split_score(plan, [[0, 0, 3, 2]])[:2] == (1000, 1)
    assert lg.split_score(plan, [[0, 0, 2, 3], [2, 0, 3, 2]])[:2] == (1000, 1), 'one order line takes one block'
    plan['flaws'] = [[1, 1]]
    assert lg.split_score(plan, [[0, 0, 3, 2]])[:2] == (0, 0)


@pytest.mark.parametrize('log', [
    None, [], dict(v=1), dict(v=2, cuts=[]), dict(v=1, cuts=[], x=1), dict(v=1, cuts='x'),
    dict(v=1, cuts=[[100, 0, 2]]), dict(v=1, cuts=[[100, 2, 2, 0]]), dict(v=1, cuts=[[100, 0, 2.0, 0]]),
    dict(v=1, cuts=[[60_001, 0, 2, 0]]), dict(v=1, cuts=[[200, 0, 2, 0], [300, 0, 3, 0]]),
    dict(v=1, cuts=[[200 * (k + 1), 0, 9, 0] for k in range(2)]), dict(v=1, cuts=[[200 * (k + 1), 0, 1, 0] for k in range(25)]),
])
def test_bad_logs_are_rejected(log):
    assert lg.split_result(lg.make_split_plan('a'), log) is None


def test_wedges_run_out():
    plan, cuts = lg.split_solution('a')
    units = lg._vein_units(plan)
    offs = [[a, line, t] for a in (0, 1) for line in range(1, 5 if a == 0 else 6) for t in range(6 if a == 0 else 5)
            if (a, line, t) not in units]
    log, pieces, spent = [], [[0, 0, 5, 6]], 0
    for c in offs:
        cost = lg.split_cut(plan, pieces, c, units)
        if cost is None:
            continue
        log.append(c)
        spent += cost
        if spent > plan['wedges']:
            break
    assert spent > plan['wedges'] and lg.split_result(plan, played(log)) is None
    assert lg.split_result(plan, played(log[:-1])) is not None


# ------------------------------------------------------------------------------------------------ the land and its work
def test_quarry_is_an_expedition_and_split_is_its_work():
    q, s = ROUTES['stone_quarry'], ROUTES['quarry_split']
    assert (q['kind'], q['level'], q['game'], q['rare']) == ('expedition', 33, 'trek', 'ammonite')
    assert (s['kind'], s['land'], s['game'], s['level']) == ('land', 'stone_quarry', 'split', 33)
    assert set(q['outputs']) == {'alum', 'clay', 'rubble_stone'} and 'cut_stone' in s['outputs']
    assert all(ITEMS[k]['kind'] == 'expedition' for k in ('alum', 'clay', 'rubble_stone', 'cut_stone'))


def test_split_opens_after_the_first_quarry_trip_and_level_33():
    assert code(start, farm(lands=('flood_meadows',)), 'quarry_split') == 'land_unknown'
    assert code(start, farm(lv=32, lands=('stone_quarry',)), 'quarry_split') == 'locked'
    trip = start(farm(lands=('stone_quarry',)), 'quarry_split')
    assert trip['game']['kind'] == 'split' and trip['game']['q'] == 1000


def test_quarry_expedition_starts_and_brings_its_haul():
    f = farm(lands=())
    f['inventory'].update(cheese=10)
    trip = start(f, 'stone_quarry')
    assert trip['kind'] == 'expedition' and trip['game']['kind'] == 'trek'
    validate_state(f)


def test_a_perfect_split_pays_x16():
    f = farm(lands=('stone_quarry',))
    trip = start(f, 'quarry_split')
    plan, cuts = lg.split_solution(trip['game']['seed'])
    assert plan == trip['game']['plan']
    assert code(cmd, f, 'trip_play', dict(trip=trip['id'], log=played(cuts, gap=5000)), T0 + 1) == 'too_fast'
    cmd(f, 'trip_play', dict(trip=trip['id'], log=played(cuts)), T0 + 60)
    assert trip['game']['state'] == 'done' and trip['game']['q'] == 1600
    assert tg.final_outputs(trip) == {'cut_stone': 5, 'clay': 3}
    validate_state(f)


# ------------------------------------------------------------------------------------------------ the dyeworks
def test_alum_mordant_needs_the_mordant_seal_and_pays_by_the_workshop_law():
    r = RECIPES['mordant_alum']
    assert textile.recipe_level(dyefarm(), r) == 10 ** 6
    assert textile.recipe_level(dyefarm([SEAL_OF['mordant']]), r) == 25
    value_in = sum(ITEMS[k]['price'] * q for k, q in r['inputs'].items())
    value_out = sum(ITEMS[k]['price'] * q for k, q in r['outputs'].items())
    assert abs(value_out - value_in - _av(r['seconds'], r['level'])) <= 0.10 * _av(r['seconds'], r['level'])
