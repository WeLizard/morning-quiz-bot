"""Work on the far lands: «Отмели с вайдой» with «Плетёнка» and «Склон кургана» with «Корень марены»
(docs/tasks/FARM_DYEWORKS_AND_ENDGAME.md §4а.2)."""
import json
import os
from pathlib import Path

import pytest

from qw_farm import land_games as lg, trip_games as tg
from qw_farm.catalog import LEVELS, ROUTES
from qw_farm.domain import FarmError, apply, new_farm, validate_state
from qw_farm.expansion import upgrade_state

T0 = 1_800_000_000
n = [0]
ids = iter(range(1, 100000))


def farm(lv=33, lands=('flood_meadows', 'steppe_kurgan'), hire=True):
    f = upgrade_state(new_farm('00000000-0000-4000-8000-0000000002%02d' % next(ids), 'Lands', T0))
    f.update(xp=LEVELS[lv - 1], coins=10 ** 6, starter_credit=0)
    f['inventory'].update(bread=20, tea=20)
    if lands:
        f['expeditions'] = dict(trips={k: 1 for k in lands}, dry=0, notes=[], finds={})
    if hire:
        cmd(f, 'hire_helper', dict(helper='squirrel'))
    return f


def cmd(f, kind, data, at=T0):
    n[0] += 1
    return apply(f, f, kind, data, at, f'ld{n[0]:06d}')


def start(f, route, guide='', at=T0):
    cmd(f, 'start_trip', dict(route=route, guide=guide), at)
    return f['trips'][-1]


def code(fn, *a, **k):
    with pytest.raises(FarmError) as e:
        fn(*a, **k)
    return e.value.code


# ------------------------------------------------------------------------------------------------ routes
def test_routes_belong_to_their_lands():
    w, m = ROUTES['meadow_weaving'], ROUTES['kurgan_madder']
    assert (w['kind'], w['land'], w['game'], w['level']) == ('land', 'flood_meadows', 'weave', 30)
    assert (m['kind'], m['land'], m['game'], m['level']) == ('land', 'steppe_kurgan', 'root', 32)
    assert 'woad' in w['outputs'] and 'madder_root' in m['outputs']


def test_work_opens_after_the_first_expedition_to_its_land_and_its_level():
    f = farm(lands=('flood_meadows',))
    assert code(start, f, 'kurgan_madder') == 'land_unknown'
    assert start(f, 'meadow_weaving')['kind'] == 'land'
    assert code(start, farm(lv=31), 'kurgan_madder') == 'locked'
    assert code(start, farm(lands=()), 'meadow_weaving') == 'land_unknown'


def test_going_yourself_has_the_land_game_and_a_guide_goes_without_it():
    f = farm()
    me = start(f, 'meadow_weaving')
    assert me['game']['kind'] == 'weave' and me['game']['q'] == 1000
    sent = start(f, 'kurgan_madder', 'squirrel')
    assert 'game' not in sent and sent['outputs'] == ROUTES['kurgan_madder']['outputs']   # no specialty bonus on the lands
    assert sent['ready_at'] - T0 == ROUTES['kurgan_madder']['seconds'] * 8 // 10


def test_collecting_pays_the_haul_and_is_not_a_forest_walk():
    f = farm()
    trip = start(f, 'kurgan_madder')
    assert trip['game']['kind'] == 'root'
    before, forages = f['inventory'].get('madder_root', 0), f['stats']['forages']
    cmd(f, 'collect_trip', dict(trip=trip['id']), trip['ready_at'])
    assert f['inventory']['madder_root'] == before + 4 and f['stats']['forages'] == forages
    assert f['expeditions']['trips'] == {'flood_meadows': 1, 'steppe_kurgan': 1}   # work does not count as an expedition
    validate_state(f)


# ------------------------------------------------------------------------------------------------ weave
def perfect_taps(seed, extra=0):
    plan, solution = lg.weave_solution(seed)
    taps, t = [], 500
    for _ in range(extra):                              # four taps on a tile bring it back
        for _ in range(4):
            taps.append([t, 0]); t += 100
    for cell, (shown, solved) in enumerate(zip(plan['tiles'], solution)):
        for _ in range(lg.taps_to(shown, solved)):
            taps.append([t, cell]); t += 100
    return plan, taps


def test_weave_plan_is_deterministic_and_a_tree_of_reeds():
    for seed in ('a', 'b', 'c', 'd'):
        plan, solution = lg.weave_solution(seed)
        assert plan == lg.make_weave_plan(seed)
        assert lg.matched(solution, 4, 4) == lg.ends(solution) == 2 * 15            # a spanning tree: 15 reeds, both ends meet
        assert all(0 < m < 15 for m in solution)                                  # no empty tile, no cross
        assert plan['par'] >= lg.WEAVE['min_par'] and lg.matched(plan['tiles'], 4, 4) < 30


def test_perfect_weave_is_x16_and_extra_taps_cost():
    plan, taps = perfect_taps('a')
    r = lg.weave_result(plan, dict(v=1, taps=taps))
    assert r['woven'] and r['taps'] == plan['par'] and r['score'] == 1000 and tg.quality(1000, 'weave') == 1600
    plan, taps = perfect_taps('a', extra=2)
    assert lg.weave_result(plan, dict(v=1, taps=taps))['score'] == 1000 - 20 * 8
    plan, taps = perfect_taps('a', extra=10)
    assert lg.weave_result(plan, dict(v=1, taps=taps))['score'] == 500


def test_unwoven_basket_pays_for_the_ends_it_joined_and_taps_after_weaving_are_ignored():
    plan, taps = perfect_taps('b')
    empty = lg.weave_result(plan, dict(v=1, taps=[]))
    assert empty['score'] == 0 and not empty['woven']
    half = lg.weave_result(plan, dict(v=1, taps=taps[:-1]))
    assert not half['woven'] and 0 < half['score'] <= 400
    tail = taps + [[taps[-1][0] + 200, 3], [taps[-1][0] + 400, 5]]
    assert lg.weave_result(plan, dict(v=1, taps=tail)) == lg.weave_result(plan, dict(v=1, taps=taps))


@pytest.mark.parametrize('log', [
    dict(v=2, taps=[]), dict(v=1), dict(v=1, taps=[[100, 16]]), dict(v=1, taps=[[100, 1], [150, 2]]),
    dict(v=1, taps=[[100, 1.0]]), dict(v=1, taps=[[90001, 1]]), dict(v=1, taps=[[-1, 1]]), dict(v=1, taps=[[t * 100, 0] for t in range(201)]),
])
def test_weave_rejects_illegal_logs(log):
    assert lg.weave_result(lg.make_weave_plan('a'), log) is None


# ------------------------------------------------------------------------------------------------ root
def trace(plan, speed=500, gap=30, only=None):
    """One stroke per branch tip, from the stem down to the tip, at ``speed`` units per second."""
    beads, strokes, t = plan['beads'], [], 200
    leaves = [i for i in range(len(beads)) if not any(b['p'] == i for b in beads)]
    for leaf in leaves[:only]:
        path = [leaf]
        while beads[path[-1]]['p'] >= 0:
            path.append(beads[path[-1]]['p'])
        path.reverse()
        k = 0
        stroke, step = [[t, beads[path[k]]['x'], beads[path[k]]['y']]], speed * gap // 1000
        for a, b in zip(path[k:], path[k + 1:]):
            ax, ay, bx, by = beads[a]['x'], beads[a]['y'], beads[b]['x'], beads[b]['y']
            parts = max(1, -(-int(((bx - ax) ** 2 + (by - ay) ** 2) ** .5) // step))
            for j in range(1, parts + 1):
                t += gap
                stroke.append([t, ax + (bx - ax) * j // parts, ay + (by - ay) * j // parts])
        strokes.append(stroke)
        t += 300
    return strokes


def test_root_plan_is_deterministic_and_branches():
    for seed in ('a', 'b', 'c'):
        plan = lg.make_root_plan(seed)
        assert plan == lg.make_root_plan(seed) and plan['beads'][0]['p'] == -1
        assert 38 <= len(plan['beads']) - 1 <= 60 and len(plan['hard']) == 3
        assert sum(1 for i in range(len(plan['beads'])) if not any(b['p'] == i for b in plan['beads'])) >= 3   # leaves
        assert all(0 <= b['p'] < i for i, b in enumerate(plan['beads']) if i)


def test_careful_tracing_collects_the_whole_root():
    plan = lg.make_root_plan('a')
    r = lg.root_result(plan, dict(v=1, strokes=trace(plan)))
    assert (r['score'], r['lost'], r['got']) == (1000, 0, r['total']) and tg.quality(1000, 'root') == 1600


def test_rushing_tears_the_root_and_loses_what_grows_past_the_tear():
    plan = lg.make_root_plan('a')
    r = lg.root_result(plan, dict(v=1, strokes=trace(plan, speed=2400)))
    assert r['torn'] and 0 < r['lost'] < r['total'] // 2 and r['score'] < 1000
    hard = lg.root_result(plan, dict(v=1, strokes=trace(plan, speed=1000)))   # fine in soft soil, too fast in hard soil
    assert hard['torn'] and hard['score'] < 1000
    soft = dict(plan, hard=[])
    assert lg.root_result(soft, dict(v=1, strokes=trace(plan, speed=1000)))['score'] == 1000


def test_a_stroke_off_the_root_does_nothing_and_a_stray_finger_ends_the_stroke():
    plan = lg.make_root_plan('a')
    assert lg.root_result(plan, dict(v=1, strokes=[[[100, 0, 1300], [130, 5, 1300]]]))['got'] == 0
    b = plan['beads'][0]
    away = [[100 + 40 * i, b['x'] + 10 * i, b['y'] - 15 * i] for i in range(12)]          # up into the sky, slowly
    r = lg.root_result(plan, dict(v=1, strokes=[away]))
    assert r['got'] == 0 and r['lost'] == 0


@pytest.mark.parametrize('log', [
    dict(v=2, strokes=[]), dict(v=1, strokes=[[]]), dict(v=1, strokes=[[[100, 1, 2], [110, 1, 2]]]),
    dict(v=1, strokes=[[[100, 1, 2]], [[100, 1, 2]]]), dict(v=1, strokes=[[[45001, 1, 2]]]), dict(v=1, strokes=[[[100, 1, 9999]]]),
    dict(v=1, strokes=[[[100, 1.5, 2]]]), dict(v=1, strokes=[[[100 + i, 1, 2]] for i in range(0, 21 * 20, 20)]),
])
def test_root_rejects_illegal_logs(log):
    assert lg.root_result(lg.make_root_plan('a'), log) is None


# ------------------------------------------------------------------------------------------------ the command
def test_trip_play_pays_x16_once_not_faster_than_the_clock():
    f = farm()
    trip = start(f, 'kurgan_madder')
    log = dict(v=1, strokes=trace(trip['game']['plan']))
    assert code(cmd, f, 'trip_play', dict(trip=trip['id'], log=log), T0 + 1) == 'too_fast'
    cmd(f, 'trip_play', dict(trip=trip['id'], log=log), T0 + 60)
    assert trip['game']['state'] == 'done' and trip['game']['q'] == 1600 and trip['game']['got'] == trip['game']['total']
    assert tg.final_outputs(trip) == {'madder_root': 6, 'hay': 3}
    assert code(cmd, f, 'trip_play', dict(trip=trip['id'], log=log), T0 + 61) == 'already_played'
    validate_state(f)
    cmd(f, 'collect_trip', dict(trip=trip['id']), trip['ready_at'])
    w = start(f, 'meadow_weaving', at=trip['ready_at'])
    assert code(cmd, f, 'trip_play', dict(trip=w['id'], log=dict(v=1, taps=[[100, 99]])), w['started_at'] + 30) == 'bad_log'


# ------------------------------------------------------------------------------------------------ the client copy
FIXTURE = Path(__file__).resolve().parent / 'fixtures' / 'farm_trip_games' / 'land.json'


def fixture_data():
    cases, plans = [], {}
    for seed in ('l1', 'l2'):
        wp, taps = perfect_taps(seed)
        rp = lg.make_root_plan(seed)
        plans['weave/' + seed], plans['root/' + seed] = wp, rp
        logs = [('weave', 'perfect', dict(v=1, taps=taps)), ('weave', 'extra', dict(v=1, taps=perfect_taps(seed, 3)[1])),
                ('weave', 'half', dict(v=1, taps=taps[:len(taps) // 2])), ('weave', 'bad', dict(v=1, taps=[[5, 0], [10, 1]])),
                ('root', 'perfect', dict(v=1, strokes=trace(rp))), ('root', 'rush', dict(v=1, strokes=trace(rp, speed=2400))),
                ('root', 'hard', dict(v=1, strokes=trace(rp, speed=1000))), ('root', 'two', dict(v=1, strokes=trace(rp, only=2))),
                ('root', 'bad', dict(v=1, strokes=[[[100, 1, 2], [101, 1, 2]]]))]
        for kind, name, log in logs:
            res = lg.result(kind, plans[f'{kind}/{seed}'], log)
            cases.append(dict(name=f'{seed}/{kind}/{name}', kind=kind, plan_ref=f'{kind}/{seed}', log=log, result=res))
        # «Вьюк на двоих»: the log is the list of moves so far; the result is the master's finish (None for a bad move)
        from tests.test_farm_pack_game import perfect_moves
        pp = plans['pack/' + seed] = lg.make_pack_plan(seed)
        best = perfect_moves(pp)
        for name, moves in (('perfect', best), ('half', best[:6]), ('none', []), ('wrong', best[:1] + [[best[0][0], 1]]),
                            ('swapped', [[b, 1 - c] for b, c in best[:7]])):
            res = lg.pack_finish(pp, moves) if lg.pack_state(pp, moves) is not None else None
            cases.append(dict(name=f'{seed}/pack/{name}', kind='pack', plan_ref=f'pack/{seed}', log=moves, result=res))
        # «Раскол»: the generator's cuts, a cut along the false vein first, a cut off the veins, half the cuts, broken logs
        sp, cuts = lg.split_solution(seed)
        plans['split/' + seed] = sp
        played = lambda cs, gap=200: dict(v=1, cuts=[[gap * (k + 1), *c] for k, c in enumerate(cs)])
        false = next(v[:3] for v in sp['veins'] if v[:3] not in cuts)
        units = lg._vein_units(sp)
        across = [[0, x, 0] for x in range(1, sp['w'])] + [[1, y, 0] for y in range(1, sp['h'])]
        plain = next(c for c in across if any((c[0], c[1], t) not in units for t in range(sp['h'] if c[0] == 0 else sp['w'])))
        for name, log in (('perfect', played(cuts)), ('false', played(cuts + [false])),
                          ('plain', played([plain])), ('plain_then', played([plain] + cuts[:3])), ('half', played(cuts[:len(cuts) // 2])), ('none', played([])),
                          ('fast', played(cuts, gap=100)), ('nowhere', played([[0, 0, 0]])),
                          ('spent', played([plain, plain[:1] + [plain[1]] + [1]] * 5))):
            cases.append(dict(name=f'{seed}/split/{name}', kind='split', plan_ref=f'split/{seed}', log=log,
                              result=lg.result('split', sp, log)))
        # «Сеть у косяка»: leading throws, throws at the shadow, a run let go, broken logs
        from tests.test_farm_shoal_game import at_shadow, perfect_throws
        cp = plans['shoal/' + seed] = lg.make_shoal_plan(seed)
        best = perfect_throws(cp)
        for name, throws in (('perfect', best), ('shadow', at_shadow(cp)), ('skip', perfect_throws(cp, skip=(0, 3))),
                             ('early', perfect_throws(cp, wait=400)), ('late', perfect_throws(cp, wait=10 ** 6)), ('none', []),
                             ('two', [best[0], [best[0][0] + 100, 500, 500]]), ('soon', [[100, 500, 500]])):
            log = dict(v=1, throws=throws)
            cases.append(dict(name=f'{seed}/shoal/{name}', kind='shoal', plan_ref=f'shoal/{seed}', log=log,
                              result=lg.result('shoal', cp, log)))
        # «Перегон»: the shepherd, the shepherd with whistles, a straight push, an early hand-in, nobody, broken logs
        from tests.test_farm_herd_game import play, shepherd, straight_down
        hp = plans['herd/' + seed] = lg.make_herd_plan(seed)
        best = play(hp, shepherd)
        for name, log in (('perfect', best), ('whistle', play(hp, shepherd, whistle_every=5000)), ('down', play(hp, straight_down)),
                          ('early', play(hp, shepherd, end=12_000)), ('none', play(hp)),
                          ('late', dict(best, end=1000)), ('soon', dict(v=1, moves=[], whistles=[1000, 2000], end=5000))):
            cases.append(dict(name=f'{seed}/herd/{name}', kind='herd', plan_ref=f'herd/{seed}', log=log, result=lg.result('herd', hp, log)))
        # «Шишкобой»: on the beat, sloppy, off the beat, a box that stands still, an early hand-in, nobody, broken logs
        from tests.test_farm_cones_game import mash, on_beat, play as cones_play
        kp = plans['cones/' + seed] = lg.make_cones_plan(seed)
        best = cones_play(kp, on_beat())
        for name, log in (('perfect', best), ('sloppy', cones_play(kp, on_beat(2, 90), 250, 40, 1)), ('mash', cones_play(kp, mash)),
                          ('still', cones_play(kp, on_beat(9), still=True)), ('early', cones_play(kp, on_beat(), end=8_000)),
                          ('none', cones_play(kp)), ('late', dict(best, end=1000)), ('soon', dict(v=1, hits=[1000, 2000], moves=[], end=5000))):
            cases.append(dict(name=f'{seed}/cones/{name}', kind='cones', plan_ref=f'cones/{seed}', log=log, result=lg.result('cones', kp, log)))
        # «Звёздная карта»: a sharp eye, an average one, a masher, an early hand-in, nobody, broken logs
        from tests.test_farm_stars_game import masher, perfect, person
        sp = plans['stars/' + seed] = lg.make_stars_plan(seed)
        best = perfect(sp)
        for name, log in (('perfect', best), ('sharp', person(sp, 4, .6, .9, .03, 1)), ('average', person(sp, 7, .9, .7, .08, 2)),
                          ('mash', masher(sp, 3)), ('early', dict(v=1, taps=[t for t in best['taps'] if t[0] < 3000], end=3000)),
                          ('none', dict(v=1, taps=[], end=60_000)), ('late', dict(best, end=1000)),
                          ('soon', dict(v=1, taps=[[0, 0, 0], [100, 0, 1]], end=1000))):
            cases.append(dict(name=f'{seed}/stars/{name}', kind='stars', plan_ref=f'stars/{seed}', log=log, result=lg.result('stars', sp, log)))
    return dict(rules=lg.public_rules(), plans=plans, cases=cases)


def test_js_fixture_is_current():
    data = json.loads(json.dumps(fixture_data()))
    if os.getenv('FARM_TRIPS_WRITE_FIXTURES'):
        FIXTURE.write_text(json.dumps(data, sort_keys=True, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8', newline='\n')
    assert json.loads(FIXTURE.read_text(encoding='utf-8')) == data, 'regenerate with FARM_TRIPS_WRITE_FIXTURES=1'
