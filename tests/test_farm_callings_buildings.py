"""«Призвания», stage 2, part 2: the own buildings of rank 6 (docs/tasks/FARM_CALLINGS.md §2). The village stage of the
joinery and the stall places of the trade house are in test_farm_village_construction.py."""
from datetime import datetime, timedelta, timezone

import pytest

from qw_farm import callings as cl
from qw_farm.catalog import LEVELS, BUILDINGS, CALLINGS, CALLING_BUILDINGS, CALLING_BUILDING_RANK, RECIPES, ANIMALS
from qw_farm.domain import FarmError, apply, new_farm, validate_state
from qw_farm.expansion import upgrade_state, make_job, start_feed

MSK = timezone(timedelta(hours=3))
T = int(datetime(2027, 3, 10, 12, tzinfo=MSK).timestamp())
seq = iter(range(1, 100000))
R6 = cl.RANKS[CALLING_BUILDING_RANK - 1]


def farm(lv=50):
    f = upgrade_state(new_farm('00000000-0000-4000-8000-0000000008%02d' % next(seq), 'Ферма', T - 86400 * 30))
    f.update(xp=LEVELS[lv - 1], coins=10 ** 7, starter_credit=0)
    return f


def calling(f, main, pts, second=None, second_pts=0):
    f['calling'] = dict(main=main, second=second, points={main: pts * 100, **({second: second_pts * 100} if second else {})}, season=None)
    return f


def free_spot(s, w=2, h=2, size=None):
    taken = {(o['x'] + dx, o['y'] + dy) for o in s['objects'] for dx in range(o.get('w', 1)) for dy in range(o.get('h', 1))}
    size = size or s['size']
    return next((x, y) for y in range(size - h) for x in range(size - w)
                if not any((x + dx, y + dy) in taken for dx in range(w) for dy in range(h)))


def build(f, typ):
    x, y = free_spot(f)
    apply(f, f, 'build', dict(type=typ, x=x, y=y), T, f'cb-{typ}-{len(f["events"])}-{next(seq)}')
    return next(o for o in f['objects'] if o['type'] == typ and o['x'] == x and o['y'] == y)


def err(code, fn, *a):
    with pytest.raises(FarmError) as e:
        fn(*a)
    assert e.value.code == code, e.value.code


def test_the_working_buildings_are_one_per_calling_from_rank_6_and_the_innkeeper_has_none():
    assert CALLING_BUILDINGS == dict(mechanic='smithy', builder='joinery', energy='vigor_lab', trader='trade_house',
                                     cartographer='map_tower', dyer='tapestry_house', breeder='nursery')
    ids = {c['id'] for c in CALLINGS}
    for cid, typ in CALLING_BUILDINGS.items():
        b = BUILDINGS[typ]
        assert cid in ids and b['calling'] == cid and b['calling_rank'] == 6 and b['about']
        assert b['w'] == b['h'] == 2 and b['level'] == 50
        own = [r for r in RECIPES.values() if r['building'] == typ]
        if b.get('passive'):
            assert not own                                                       # no recipes: the effect is the building
        elif typ == 'tapestry_house':                                            # it weaves (test_farm_tapestry.py)
            assert len(own) == 2
        else:                                                                    # the nursery crosses in its panel
            assert typ == 'nursery' and not own
    assert 'innkeeper' not in CALLING_BUILDINGS                                  # the village has its «Трактир»


def test_a_building_opens_at_rank_6_of_the_main_or_the_second_calling_and_stands_once():
    f = calling(farm(), 'mechanic', R6 - 1)
    err('calling_locked', build, f, 'smithy')
    f['calling']['points']['mechanic'] = R6 * 100
    build(f, 'smithy')
    validate_state(f)
    err('calling_building_placed', build, f, 'smithy')
    err('calling_locked', build, f, 'joinery')                                   # another calling's building
    g = calling(farm(), 'breeder', cl.RANKS[-1], second='trader', second_pts=R6)
    build(g, 'trade_house')                                                       # the second calling builds its own too
    h = farm()
    err('calling_locked', build, h, 'vigor_lab')                                 # no calling at all


def job_seconds(site, typ, recipe, helper):
    obj = next(o for o in site['objects'] if o['type'] == typ)
    return make_job(obj, RECIPES[recipe], T, 1, 'j', None if helper else site, site)['seconds']


def place(f, typ):
    """Put a building straight into the state (no build command): only the effect is under test."""
    x, y = free_spot(f, size=40)
    obj = dict(id=f'{typ}-{next(seq)}', type=typ, x=x, y=y, w=2, h=2, revision=0, level=1, jobs=[], animal=None, animal_job=None)
    f['objects'].append(obj)
    return obj


def test_the_vigor_lab_makes_the_mill_feed_mill_and_oil_press_15_percent_faster_and_nothing_else():
    f = farm()
    for typ in ('mill', 'feedmill', 'oil_press', 'bakery'):
        if not any(o['type'] == typ for o in f['objects']):
            place(f, typ)
    pick = {typ: next(r['id'] for r in RECIPES.values() if r['building'] == typ and not r.get('calling'))
            for typ in ('mill', 'feedmill', 'oil_press', 'bakery')}
    before = {typ: job_seconds(f, typ, rid, False) for typ, rid in pick.items()}
    place(f, 'vigor_lab')
    after = {typ: job_seconds(f, typ, rid, False) for typ, rid in pick.items()}
    for typ in ('mill', 'feedmill', 'oil_press'):
        assert after[typ] == pytest.approx(before[typ] * .85, abs=1), typ
    assert after['bakery'] == before['bakery']


def test_the_smithy_speeds_up_what_the_helpers_start_but_not_the_players_own_work():
    f = farm()
    if not any(o['type'] == 'bakery' for o in f['objects']):
        place(f, 'bakery')
    rid = next(r['id'] for r in RECIPES.values() if r['building'] == 'bakery' and not r.get('calling'))
    helper, own = job_seconds(f, 'bakery', rid, True), job_seconds(f, 'bakery', rid, False)
    place(f, 'smithy')
    assert job_seconds(f, 'bakery', rid, True) == pytest.approx(helper * .9, abs=1)
    assert job_seconds(f, 'bakery', rid, False) == own
    # a feeding by a helper is shorter too; one by the player is not
    animal = next(a for a in ANIMALS.values() if a['building'] == 'coop')
    coop = place(f, 'coop')
    coop['animal'] = animal['id']
    f['inventory'].update({k: 100 for k in animal['inputs']}, feed=100, grass=0)
    start_feed(f, coop, T, 1, False)
    by_helper = coop['animal_job']['ready_at'] - T
    coop['animal_job'] = None
    start_feed(f, coop, T, 1, True)
    by_player = coop['animal_job']['ready_at'] - T
    assert by_helper == pytest.approx(by_player * .9, abs=1)


def test_the_effects_follow_the_building_not_the_calling():
    f = farm()
    assert cl.stall_lots(f, 3) == 3 and cl.stage_cut(f) == 0
    place(f, 'trade_house')
    place(f, 'joinery')
    assert cl.stall_lots(f, 3) == 5 and cl.stage_cut(f) == 10


def test_the_map_tower_makes_friendship_with_the_residents_grow_half_as_fast_again():
    from qw_farm.catalog import REP_POINTS
    f = farm()
    assert cl.rep_gain(f, 0) == 1
    place(f, 'map_tower')
    rep, steps = 0, []
    while rep < REP_POINTS[-1]:
        rep += cl.rep_gain(f, rep)
        steps.append(rep)
    assert steps[:4] == [2, 3, 5, 6] and len(steps) == REP_POINTS[-1] * 2 // 3     # «Друг» after 20 orders, not 30
