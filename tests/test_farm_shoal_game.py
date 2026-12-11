"""«Морское побережье» and its land work «Сеть у косяка» (docs/tasks/FARM_DYEWORKS_AND_ENDGAME.md §4а.5)."""
import pytest

from qw_farm import land_games as lg, trip_games as tg
from qw_farm.catalog import ITEMS, RECIPES, ROUTES, _av
from qw_farm.domain import validate_state
from tests.test_farm_land_games import T0, cmd, code, farm, start

SEEDS = [f'c{k}' for k in range(60)]
S = lg.SHOAL


def perfect_throws(plan, wait=1200, skip=()):
    """Throw ``wait`` ms into every run where the shoal will be when the net lands; runs in ``skip`` are let go."""
    throws, start = [], 0
    for k, run in enumerate(plan['runs']):
        if k in skip:
            start += run['end'] + S['haul_ms']
            continue
        t = min(wait, run['end'])
        x, y = lg.shoal_at(run, t + S['flight_ms'])
        throws.append([start + t, max(0, min(S['size'], x)), max(0, min(S['size'], y))])
        start += t + S['flight_ms'] + S['haul_ms']
    return throws


def at_shadow(plan, wait=1200):
    """The naive throw: right where the shoal is now."""
    throws, start = [], 0
    for run in plan['runs']:
        x, y = lg.shoal_at(run, wait)
        throws.append([start + wait, x, y])
        start += wait + S['flight_ms'] + S['haul_ms']
    return throws


# ------------------------------------------------------------------------------------------------ the plan
@pytest.mark.parametrize('seed', SEEDS)
def test_plan_is_deterministic_and_every_run_stays_in_the_sea(seed):
    plan = lg.make_shoal_plan(seed)
    assert plan == lg.make_shoal_plan(seed) and len(plan['runs']) == S['runs']
    for run in plan['runs']:
        assert S['stay_ms'] <= run['end'] <= S['run_max'] and 1 <= run['w'] <= 3
        assert all(lg._inside(*lg.shoal_at(run, t)) for t in range(0, run['end'] + 1, S['step_ms']))
        speed = (run['vx'] ** 2 + run['vy'] ** 2) ** .5
        assert S['speed_min'] - 2 <= speed <= S['speed_max'] + 2
        if run['turn']:
            assert S['turn_min'] <= run['turn'] <= S['turn_max'] and (run['vx2'], run['vy2']) != (run['vx'], run['vy'])
    res = lg.shoal_result(plan, dict(v=1, throws=perfect_throws(plan)))
    assert res['score'] == 1000 and res['caught'] == S['runs']


def test_throwing_at_the_shadow_misses_and_leading_catches():
    scores = [lg.shoal_result(p, dict(v=1, throws=at_shadow(p)))['score'] for p in map(lg.make_shoal_plan, SEEDS)]
    assert max(scores) < 200, 'the net flies 0.9 s: where the shoal is now is not where it will be'


def test_catch_falls_off_with_the_distance():
    run = lg.make_shoal_plan('a')['runs'][0]
    x, y = lg.shoal_at(run, 2000)
    assert lg.shoal_catch(run, 2000, x, y) == 1000
    assert lg.shoal_catch(run, 2000, x + S['full'], y) == 1000
    assert lg.shoal_catch(run, 2000, x + (S['full'] + S['zero']) // 2, y) == 500
    assert lg.shoal_catch(run, 2000, x + S['zero'], y) == 0


def test_a_run_nobody_throws_at_is_empty_and_the_next_waits_for_its_end():
    plan = lg.make_shoal_plan('a')
    throws = perfect_throws(plan, skip=(1,))
    res = lg.shoal_result(plan, dict(v=1, throws=throws))
    w = [r['w'] for r in plan['runs']]
    assert res['catches'][1] == 0 and res['caught'] == 4 and res['score'] == 1000 * (sum(w) - w[1]) // sum(w)
    assert res['starts'][2] == res['starts'][1] + plan['runs'][1]['end'] + S['haul_ms']
    assert lg.shoal_result(plan, dict(v=1, throws=[]))['score'] == 0


@pytest.mark.parametrize('log', [
    None, [], dict(v=1), dict(v=2, throws=[]), dict(v=1, throws=[], x=1), dict(v=1, throws='x'),
    dict(v=1, throws=[[100, 500, 500]]),                                 # before the first ripple
    dict(v=1, throws=[[1000, 500]]), dict(v=1, throws=[[1000, 500, 500.0]]), dict(v=1, throws=[[1000, -1, 500]]),
    dict(v=1, throws=[[1000, 500, 1001]]), dict(v=1, throws=[[60_001, 500, 500]]),
    dict(v=1, throws=[[1000, 500, 500], [1100, 500, 500]]),               # the net is still out
    dict(v=1, throws=[[1000 + 3000 * k, 500, 500] for k in range(6)]),
])
def test_bad_logs_are_rejected(log):
    assert lg.shoal_result(lg.make_shoal_plan('a'), log) is None


# ------------------------------------------------------------------------------------------------ the land and its work
def test_coast_is_an_expedition_and_the_net_is_its_work():
    c, n = ROUTES['sea_coast'], ROUTES['coast_net']
    assert (c['kind'], c['level'], c['game'], c['rare']) == ('expedition', 35, 'trek', 'amber')
    assert (n['kind'], n['land'], n['game'], n['level']) == ('land', 'sea_coast', 'shoal', 35)
    assert set(c['outputs']) == {'salt', 'seaweed', 'herring'} and set(n['outputs']) == {'herring', 'salt'}


def test_net_opens_after_the_first_coast_trip_and_level_35():
    assert code(start, farm(lv=35, lands=('flood_meadows',)), 'coast_net') == 'land_unknown'
    assert code(start, farm(lv=34, lands=('sea_coast',)), 'coast_net') == 'locked'
    trip = start(farm(lv=35, lands=('sea_coast',)), 'coast_net')
    assert trip['game']['kind'] == 'shoal' and trip['game']['q'] == 1000


def test_a_perfect_net_pays_x16_not_faster_than_the_clock():
    f = farm(lv=35, lands=('sea_coast',))
    trip = start(f, 'coast_net')
    plan = trip['game']['plan']
    assert plan == lg.make_shoal_plan(trip['game']['seed'])
    throws = perfect_throws(plan)
    assert code(cmd, f, 'trip_play', dict(trip=trip['id'], log=dict(v=1, throws=throws)), T0 + 1) == 'too_fast'
    cmd(f, 'trip_play', dict(trip=trip['id'], log=dict(v=1, throws=throws)), T0 + 60)
    assert trip['game']['state'] == 'done' and trip['game']['q'] == 1600 and trip['game']['caught'] == 5
    assert tg.final_outputs(trip) == {'herring': 6, 'salt': 3}
    validate_state(f)


@pytest.mark.parametrize('rid', ['smoked_herring', 'sea_kale', 'brine_cheese'])
def test_the_sea_goods_pay_by_the_workshop_law(rid):
    r = RECIPES[rid]
    value_in = sum(ITEMS[k]['price'] * q for k, q in r['inputs'].items())
    value_out = sum(ITEMS[k]['price'] * q for k, q in r['outputs'].items())
    assert abs(value_out - value_in - _av(r['seconds'], r['level'])) <= 0.10 * _av(r['seconds'], r['level'])
    assert {'herring', 'seaweed', 'salt'} & set(r['inputs'])
