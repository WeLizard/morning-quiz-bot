"""The breeder's «Питомник» (docs/tasks/FARM_CALLINGS.md §2): two crops crossed once a day into a pack of sort seeds,
a second cross for the cartographer's trail map, the pack on a growing bed gives 30 % more of its harvest."""
from datetime import datetime, timedelta, timezone

import pytest

from qw_farm import callings as cl, nursery as nu
from qw_farm.catalog import LEVELS, BUILDINGS, CROPS, ITEMS, CALLING_BUILDINGS
from qw_farm.domain import FarmError, apply, new_farm, project, validate_state
from qw_farm.expansion import upgrade_state

MSK = timezone(timedelta(hours=3))
T = int(datetime(2027, 3, 10, 12, tzinfo=MSK).timestamp())
seq = iter(range(1, 100000))
n = [0]


def farm(lv=50):
    f = upgrade_state(new_farm('00000000-0000-4000-8000-0000000010%02d' % next(seq), 'Ферма', T - 86400 * 30))
    f.update(xp=LEVELS[lv - 1], coins=10 ** 7, starter_credit=0)
    return f


def breeder(f, rank=6):
    f['calling'] = dict(main='breeder', second=None, points={'breeder': cl.RANKS[rank - 1] * 100}, season=None)
    return f


def cmd(f, kind, data, at=T):
    n[0] += 1
    return apply(f, f, kind, data, at, f'nu{n[0]:06d}')


def err(code, fn, *a):
    with pytest.raises(FarmError) as e:
        fn(*a)
    assert e.value.code == code, e.value.code


def free_spot(f, w, h):
    taken = {(o['x'] + dx, o['y'] + dy) for o in f['objects'] for dx in range(o.get('w', 1)) for dy in range(o.get('h', 1))}
    return next((x, y) for y in range(f['size'] - h + 1) for x in range(f['size'] - w + 1)
                if not any((x + dx, y + dy) in taken for dx in range(w) for dy in range(h)))


def with_nursery(f):
    x, y = free_spot(f, 2, 2)
    cmd(f, 'build', dict(type='nursery', x=x, y=y))
    return f


def cross(f, a='wheat', b='carrot', use_map=False, at=T):
    return cmd(f, 'nursery_cross', dict(a=a, b=b, map=use_map), at)


def test_the_nursery_is_the_breeders_building_and_the_pack_prints_no_coins():
    assert CALLING_BUILDINGS['breeder'] == 'nursery' and BUILDINGS['nursery']['calling_rank'] == 6
    cheapest = sorted(ITEMS[c]['price'] for c in CROPS if nu.crossable(c))[:2]
    assert ITEMS[nu.SEEDS]['price'] < sum(cheapest) * nu.CROSS_QTY
    f = breeder(farm(), rank=5)
    x, y = free_spot(f, 2, 2)
    err('calling_locked', cmd, f, 'build', dict(type='nursery', x=x, y=y))


def test_one_cross_a_day_and_a_second_for_a_trail_map():
    f = with_nursery(breeder(farm()))
    f['inventory'].update(wheat=40, carrot=40, corn=20, trail_map=1)
    assert project(f, f, T)['nursery'] == dict(crossed=False, extra=False, qty=nu.CROSS_QTY)
    err('cross_free', cross, f, 'wheat', 'carrot', True)
    assert 'сортовые семена ×1' in cross(f)
    assert f['inventory']['wheat'] == 30 and f['inventory']['carrot'] == 30 and f['inventory'][nu.SEEDS] == 1
    err('cross_done', cross, f)
    cross(f, 'wheat', 'corn', True)
    assert f['inventory'][nu.SEEDS] == 2 and not f['inventory'].get('trail_map')
    assert project(f, f, T)['nursery'] == dict(crossed=True, extra=True, qty=nu.CROSS_QTY)
    err('cross_done', cross, f, 'wheat', 'corn', True)
    cross(f, at=T + 86400)                                           # the next Moscow day
    validate_state(f)


def test_a_cross_needs_the_nursery_two_bed_crops_and_enough_of_them():
    f = breeder(farm())
    f['inventory'].update(wheat=40, carrot=5, egg=40)
    err('nursery_needed', cross, f)
    with_nursery(f)
    err('same_crop', cross, f, 'wheat', 'wheat')
    err('not_a_crop', cross, f, 'wheat', 'egg')
    err('missing_goods', cross, f)
    assert f['inventory']['wheat'] == 40 and not f.get('nursery')   # nothing spent, the day not used


def bed(f, crop='saffron'):
    plot = next(o for o in f['objects'] if o['type'] == 'plot' and o.get('crop') is None)
    cmd(f, 'plant', dict(object=plot['id'], crop=crop, revision=plot['revision']))
    return plot


def test_a_pack_on_a_growing_bed_gives_thirty_percent_more():
    f = farm()
    f['inventory'][nu.SEEDS] = 3
    plot = bed(f, 'wheat')
    cmd(f, 'sort_sow', dict(object=plot['id'], revision=plot['revision']))
    assert plot['crop']['sort'] == 1 and f['inventory'][nu.SEEDS] == 2
    err('already_sorted', cmd, f, 'sort_sow', dict(object=plot['id'], revision=plot['revision']))
    got = []
    for k in range(10):                                              # 3 wheat a bed: +0.9 a harvest, carried
        before = f['inventory'].get('wheat', 0)
        cmd(f, 'harvest', dict(object=plot['id'], revision=plot['revision']), plot['crop']['ready_at'] + 1)
        got.append(f['inventory']['wheat'] - before)
        if k < 9:
            f['inventory'][nu.SEEDS] = 1
            plot2 = bed(f, 'wheat') if plot['crop'] is None else plot
            cmd(f, 'sort_sow', dict(object=plot2['id'], revision=plot2['revision']))
    base = CROPS['wheat']['yield_qty'] * 10
    assert sum(got) >= base + 8                                      # 30 % of 30, the breeder's own extra on top may add
    validate_state(f)


def test_a_ripe_bed_takes_no_pack_and_an_unripe_dug_one_gives_it_back():
    f = farm()
    f['inventory'][nu.SEEDS] = 1
    plot = bed(f, 'carrot')
    err('already_ripe', cmd, f, 'sort_sow', dict(object=plot['id'], revision=plot['revision']), plot['crop']['ready_at'])
    cmd(f, 'sort_sow', dict(object=plot['id'], revision=plot['revision']))
    assert not f['inventory'].get(nu.SEEDS)
    cmd(f, 'dig_up', dict(object=plot['id'], revision=plot['revision']), T + 5)
    assert f['inventory'][nu.SEEDS] == 1


def test_validate_rejects_a_broken_nursery():
    f = farm()
    f['nursery'] = dict(day='x', extra=None)
    err('invalid_state', validate_state, f)
