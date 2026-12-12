"""«Старая обсерватория» and its land work «Звёздная карта» (docs/tasks/FARM_DYEWORKS_AND_ENDGAME.md §4а.8)."""
import math
import random
import statistics

import pytest

from qw_farm import land_games as lg, trip_games as tg
from qw_farm.catalog import ITEMS, RECIPES, ROUTES, _av
from qw_farm.domain import validate_state
from tests.test_farm_land_games import T0, cmd, code, farm, start

SEEDS = [f's{k}' for k in range(30)]
S = lg.STARS


# ------------------------------------------------------------------------------------------------ bots
def walk(r):
    """The stars to tap for a figure: the start, then along the undrawn lines; a lit star with lines left when the pen is stuck."""
    left, pen, taps = [list(e) for e in r['edges']], r['start'], [r['start']]
    while left:
        e = next((e for e in left if pen in e), None)
        if e is None:
            lit = {x for x in taps}
            e = next(e for e in left if e[0] in lit or e[1] in lit)
            pen = e[0] if e[0] in lit else e[1]
            taps.append(pen)
        left.remove(e)
        pen = e[1] if e[0] == pen else e[0]
        taps.append(pen)
    return taps


def person(plan, find_s, tap_s, p_true, p_slip, seed):
    """A modelled player: looks for the figure (find_s), takes the decoy for it with 1 - p_true (one blot, then looks again),
    taps the next star every tap_s and slips onto a wrong star with p_slip (one blot)."""
    rnd, t, taps = random.Random(seed), 0.0, []
    for k, r in enumerate(plan['rounds']):
        others = [i for i in range(len(r['stars'])) if i not in {x for e in r['edges'] for x in e}]
        while True:
            t += max(.5, rnd.gauss(find_s, find_s * .3)) * 1000
            if rnd.random() < p_true:
                break
            taps.append([t, k, r['decoy_stars'][0]])
            t += 400
        for s in walk(r):
            if rnd.random() < p_slip:
                taps.append([t, k, rnd.choice(others)])
                t += tap_s * 1000
            taps.append([t, k, s])
            t += max(.2, rnd.gauss(tap_s, tap_s * .25)) * 1000
        t += S['swap_ms'] + 100
    log, last = [], None
    for ms, k, s in taps:
        ms = int(ms) if last is None else max(int(ms), last + S['tap_gap'])
        if ms >= S['limit_ms']:
            break
        log.append([ms, k, s])
        last = ms
    return dict(v=1, taps=log, end=min(S['limit_ms'], (last or 0) + 200))


def masher(plan, seed):
    """Taps any star of the sky five times a second."""
    rnd, st, taps, t = random.Random(seed), lg.stars_start(plan), [], 0
    while t < S['limit_ms'] - 200 and not lg.stars_over(plan, st):
        star = rnd.randrange(len(plan['rounds'][st['found']]['stars']))
        taps.append([t, st['found'], star])
        t += 200 + (S['swap_ms'] if lg.stars_tap(plan, st, t, star) == 'done' else 0)
    return dict(v=1, taps=taps, end=t)


def perfect(plan, gap=400):
    taps, t = [], 0
    for k, r in enumerate(plan['rounds']):
        for s in walk(r):
            taps.append([t, k, s])
            t += gap
        t += S['swap_ms']
    return dict(v=1, taps=taps, end=taps[-1][0] + 100)


# ------------------------------------------------------------------------------------------------ the plan
@pytest.mark.parametrize('seed', SEEDS[:10])
def test_plan_is_deterministic_and_its_skies_are_readable(seed):
    plan = lg.make_stars_plan(seed)
    assert plan == lg.make_stars_plan(seed) and len(plan['rounds']) == S['rounds']
    assert len({r['figure'] for r in plan['rounds']}) == S['rounds']
    for r in plan['rounds']:
        name, points, lines = lg.STAR_FIGURES[r['figure']]
        assert r['name'] == name and r['sketch'] == points and r['lines'] == lines and len(r['edges']) == len(lines)
        stars = r['stars']
        for i, (x, y, m) in enumerate(stars):
            assert S['pole'] <= math.hypot(x, y) <= S['sky'] and m in (1, 2, 3)
            assert all(math.hypot(x - u, y - v) >= S['gap'] for u, v, _ in stars[i + 1:])
        true = {x for e in r['edges'] for x in e}
        assert r['start'] in true and len(true) == len(points) and not true & set(r['decoy_stars'])
        assert len(r['decoy_stars']) == len(points) and r['decoy'] in ('mirror', 'odd')
        assert len(stars) >= 2 * len(points) + S['fill'] - 4, 'the sky is not too empty'


def test_a_mirror_decoy_never_matches_the_figure():
    for seed in SEEDS:
        for r in lg.make_stars_plan(seed)['rounds']:
            if r['decoy'] == 'mirror':
                true = sorted({x for e in r['edges'] for x in e})
                assert lg._star_likeness([r['stars'][i] for i in true], [r['stars'][i] for i in r['decoy_stars']]) >= S['mirror_min']


def test_every_figure_differs_from_its_mirror_and_keeps_its_stars_apart():
    for key, (_, points, lines) in lg.STAR_FIGURES.items():
        small = lg._star_copy(points, 0, S['scale'][0], False, 0, 0)
        assert lg._star_likeness(small, lg._star_copy(points, 0, S['scale'][0], True, 0, 0)) >= S['mirror_min'], key
        assert min(math.hypot(a[0] - b[0], a[1] - b[1]) for i, a in enumerate(points) for b in points[i + 1:]) >= 80, key
        assert {x for l in lines for x in l} == set(range(len(points))), key


# ------------------------------------------------------------------------------------------------ the pen
def test_the_pen_draws_moves_and_blots():
    plan = lg.make_stars_plan('s1')
    r, st = plan['rounds'][0], lg.stars_start(plan)
    a, b = r['edges'][0]
    other = next(i for i in range(len(r['stars'])) if i not in {x for e in r['edges'] for x in e})
    assert lg.stars_tap(plan, st, 0, b if b != r['start'] else other) == 'blot', 'the first tap must be the start'
    assert lg.stars_tap(plan, st, 200, r['start']) == 'start'
    nxt = b if a == r['start'] else a
    assert lg.stars_tap(plan, st, 400, nxt) == 'line' and st['lines'] == 1
    assert lg.stars_tap(plan, st, 600, r['start']) == 'move', 'back along a drawn line: the pen moves, no blot'
    assert lg.stars_tap(plan, st, 800, other) == 'blot' and st['blots'] == 2


def test_a_line_to_a_lit_star_closes_a_loop():
    plan = next(p for p in map(lg.make_stars_plan, SEEDS) if any(r['figure'] == 'kovsh' for r in p['rounds']))
    k = next(i for i, r in enumerate(plan['rounds']) if r['figure'] == 'kovsh')
    st = lg.stars_start(plan)
    st['found'] = k
    got = [lg.stars_tap(plan, st, 0, s) for s in walk(plan['rounds'][k])]
    assert got[-1] == 'done' and st['found'] == k + 1 and st['lines'] == 7 and st['blots'] == 0


# ------------------------------------------------------------------------------------------------ skill
def test_finding_the_figures_decides_the_score():
    sharp, average, weak, mashed = [], [], [], []
    for i, seed in enumerate(SEEDS):
        plan = lg.make_stars_plan(seed)
        sharp.append(lg.stars_result(plan, person(plan, 4, .6, .9, .03, i))['score'])
        average.append(lg.stars_result(plan, person(plan, 7, .9, .7, .08, i))['score'])
        weak.append(lg.stars_result(plan, person(plan, 11, 1.2, .5, .15, i))['score'])
        mashed.append(lg.stars_result(plan, masher(plan, i))['score'])
    assert statistics.median(sharp) >= 900
    assert statistics.median(weak) < statistics.median(average) < statistics.median(sharp)
    assert statistics.median(mashed) <= 50, 'tapping at random gets nothing'
    plan = lg.make_stars_plan('s0')
    assert lg.stars_result(plan, perfect(plan)) == dict(score=1000, end=perfect(plan)['end'], found=3, blots=0,
                                                        lines=sum(len(r['edges']) for r in plan['rounds']),
                                                        total=sum(len(r['edges']) for r in plan['rounds']))
    assert lg.stars_result(plan, dict(v=1, taps=[], end=60_000))['score'] == 0


def test_an_early_hand_in_keeps_what_is_drawn():
    plan = lg.make_stars_plan('s4')
    full = perfect(plan)
    cut = [t for t in full['taps'] if t[0] < 5000]
    res = lg.stars_result(plan, dict(v=1, taps=cut, end=5000))
    assert res['score'] < 1000 and res['lines'] > 0 and res['end'] == 5000


@pytest.mark.parametrize('bad', [
    None, [], dict(v=1), dict(v=2, taps=[], end=0), dict(v=1, taps=[], end=0, x=1), dict(v=1, taps='x', end=0),
    dict(v=1, taps=[], end=60_001), dict(v=1, taps=[], end=-1), dict(v=1, taps=[], end=1.0),
    dict(v=1, taps=[[0, 0]], end=100), dict(v=1, taps=[[0, 0, 0.0]], end=100), dict(v=1, taps=[[0, 0, True]], end=100),
    dict(v=1, taps=[[0, 1, 0]], end=100),                                    # the second round before the first is done
    dict(v=1, taps=[[0, 0, 999]], end=100), dict(v=1, taps=[[200, 0, 0]], end=100),
    dict(v=1, taps=[[0, 0, 0], [100, 0, 1]], end=1000),                      # faster than tap_gap
    dict(v=1, taps=[[k * 150, 0, 0] for k in range(401)], end=60_000),       # more taps than the limit
])
def test_bad_logs_are_rejected(bad):
    assert lg.stars_result(lg.make_stars_plan('a'), bad) is None


def test_the_next_sky_comes_after_the_swap_and_nothing_after_the_last():
    plan = lg.make_stars_plan('s2')
    log = perfect(plan)
    first = len(walk(plan['rounds'][0]))
    early = [list(t) for t in log['taps']]
    early[first][0] = early[first - 1][0] + S['swap_ms'] - 50
    assert lg.stars_result(plan, dict(log, taps=early)) is None, 'a tap on the next sky before it is there'
    extra = log['taps'] + [[log['taps'][-1][0] + 300, 2, 0]]
    assert lg.stars_result(plan, dict(log, taps=extra, end=extra[-1][0])) is None, 'a tap after the last figure'


# ------------------------------------------------------------------------------------------------ the land and its work
def test_the_observatory_is_an_expedition_and_the_dome_is_its_work():
    o, w = ROUTES['old_observatory'], ROUTES['observatory_stars']
    assert (o['kind'], o['level'], o['game'], o['rare'], o['cost'], o['seconds']) == ('expedition', 38, 'trek', 'astrolabe', 950, 12 * 3600)
    assert (w['kind'], w['land'], w['game'], w['level'], w['seconds']) == ('land', 'old_observatory', 'stars', 38, 3 * 3600)
    assert o['outputs'] == {'meteor_dust': 6, 'star_sheet': 5} and w['outputs'] == {'star_sheet': 2, 'meteor_dust': 2}
    assert ITEMS['astrolabe']['kind'] == 'find' and tg.TREK['budget']['old_observatory'] == 22


def test_the_dome_opens_after_the_first_observatory_trip_and_level_38():
    assert code(start, farm(lv=38, lands=('north_taiga',)), 'observatory_stars') == 'land_unknown'
    assert code(start, farm(lv=37, lands=('old_observatory',)), 'observatory_stars') == 'locked'
    trip = start(farm(lv=38, lands=('old_observatory',)), 'observatory_stars')
    assert trip['game']['kind'] == 'stars' and trip['game']['q'] == 1000


def test_found_constellations_pay_more_not_faster_than_the_clock():
    f = farm(lv=38, lands=('old_observatory',))
    trip = start(f, 'observatory_stars')
    plan = trip['game']['plan']
    assert plan == lg.make_stars_plan(trip['game']['seed'])
    log = person(plan, 4, .6, .9, .03, 1)
    res = lg.stars_result(plan, log)
    assert code(cmd, f, 'trip_play', dict(trip=trip['id'], log=log), T0 + 1) == 'too_fast'
    out = cmd(f, 'trip_play', dict(trip=trip['id'], log=log), T0 + log['end'] // 1000 + 2)
    g = trip['game']
    assert g['state'] == 'done' and (g['found'], g['blots']) == (res['found'], res['blots']) and g['q'] == 1000 + 600 * res['score'] // 1000
    assert tg.final_outputs(trip)['star_sheet'] > 2
    assert f'Звёздная карта: созвездий {res["found"]} из 3, клякс {res["blots"]}.' in str(out)
    validate_state(f)


@pytest.mark.parametrize('rid', ['star_yarn', 'star_candle', 'sky_shawl'])
def test_the_observatory_goods_pay_by_the_workshop_law(rid):
    r = RECIPES[rid]
    value_in = sum(ITEMS[k]['price'] * q for k, q in r['inputs'].items())
    value_out = sum(ITEMS[k]['price'] * q for k, q in r['outputs'].items())
    assert abs(value_out - value_in - _av(r['seconds'], r['level'])) <= 0.10 * _av(r['seconds'], r['level'])
    assert {'meteor_dust', 'star_sheet', 'star_yarn'} & set(r['inputs'])
