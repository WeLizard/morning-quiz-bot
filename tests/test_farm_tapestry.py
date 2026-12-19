"""The dyer's «Гобеленная» (docs/tasks/FARM_CALLINGS.md §2): two tapestries woven from dyed yarn, one in the builder's
carved frame. A tapestry is a good of the store, hung on the farm as decor with its own buff (from the store, back to the
store) or given to a resident of the far lands once a week for friendship."""
from datetime import datetime, timedelta, timezone

import pytest

from qw_farm import callings as cl, decor_buffs as db, expeditions, land_guides as lg, star_map
from qw_farm.catalog import LEVELS, BUILDINGS, ITEMS, RECIPES, TAPESTRIES, TAPESTRY_SECONDS, CALLING_CRAFT, _av
from qw_farm.domain import FarmError, apply, new_farm, project, validate_state
from qw_farm.expansion import upgrade_state

MSK = timezone(timedelta(hours=3))
T = int(datetime(2027, 3, 10, 12, tzinfo=MSK).timestamp())          # a Wednesday
seq = iter(range(1, 100000))
n = [0]


def farm(lv=50):
    f = upgrade_state(new_farm('00000000-0000-4000-8000-0000000009%02d' % next(seq), 'Ферма', T - 86400 * 30))
    f.update(xp=LEVELS[lv - 1], coins=10 ** 7, starter_credit=0)
    return f


def dyer(f, rank=6):
    f['calling'] = dict(main='dyer', second=None, points={'dyer': cl.RANKS[rank - 1] * 100}, season=None)
    return f


def cmd(f, kind, data, at=T):
    n[0] += 1
    return apply(f, f, kind, data, at, f'tp{n[0]:06d}')


def err(code, fn, *a):
    with pytest.raises(FarmError) as e:
        fn(*a)
    assert e.value.code == code, e.value.code


def free_spot(f, w=1, h=1):
    taken = {(o['x'] + dx, o['y'] + dy) for o in f['objects'] for dx in range(o.get('w', 1)) for dy in range(o.get('h', 1))}
    return next((x, y) for y in range(f['size'] - h) for x in range(f['size'] - w)
                if not any((x + dx, y + dy) in taken for dx in range(w) for dy in range(h)))


def build(f, typ, at=T, **extra):
    b = BUILDINGS[typ]
    x, y = free_spot(f, b['w'], b['h'])
    cmd(f, 'build', dict(type=typ, x=x, y=y, **extra), at)
    return next(o for o in f['objects'] if o['type'] == typ and o['x'] == x and o['y'] == y)


def test_the_house_weaves_two_tapestries_one_in_the_builders_frame():
    own = {k: r for k, r in RECIPES.items() if r['building'] == 'tapestry_house'}
    assert set(own) == set(TAPESTRIES) and CALLING_CRAFT['tapestry_house'] == 'dyer'
    assert own['tapestry_lands']['inputs']['carved_frame'] == 1 and ITEMS['carved_frame']['calling'] == 'builder'
    for k in TAPESTRIES:
        it, deco = ITEMS[k], BUILDINGS[k]
        assert it['tapestry'] and 'calling' not in it and it['about'] and 'calling' not in own[k]
        value = sum(ITEMS[i]['price'] * q for i, q in own[k]['inputs'].items()) + _av(TAPESTRY_SECONDS, 50)
        assert it['price'] == -(-value * 11 // 50) * 5              # the workshop law +10 % of a calling's good, to 5
        assert deco['decor'] and deco['tapestry'] and deco['cost'] == 0 and deco['w'] == deco['h'] == 1
        b = db.BUFFS[k]
        assert b['verb'] == 'yield' and b['pct'] == 10               # earned decor
    assert db.BUFFS['tapestry_meadow']['kind'] == 'group' and db.BUFFS['tapestry_meadow']['target'] == 'fiber'
    assert (db.BUFFS['tapestry_lands']['kind'], db.BUFFS['tapestry_lands']['target']) == ('animal', 'sheepfold')


def test_only_a_dyer_of_rank_6_builds_it_and_queues_a_tapestry():
    f = dyer(farm(), rank=5)
    err('calling_locked', build, f, 'tapestry_house')
    f = dyer(farm())
    house = build(f, 'tapestry_house')
    f['inventory'].update(madder_yarn=2, saffron_yarn=2, wool_cloth=1)
    cmd(f, 'queue', dict(object=house['id'], recipe='tapestry_meadow'))
    job = house['jobs'][0]
    assert job['outputs'] == {'tapestry_meadow': 1} and not f['inventory'].get('madder_yarn')
    validate_state(f)


def test_a_tapestry_is_hung_from_the_store_and_comes_back_when_taken_down():
    f = farm(20)                                                    # anybody may hang one he was given
    err('farm_reward_decor_unavailable', lambda: build(f, 'tapestry_meadow', T, gift=True))
    f['inventory']['tapestry_meadow'] = 1
    coins = f['coins']
    deco = build(f, 'tapestry_meadow', T, gift=True)
    assert f['coins'] == coins and not f['inventory'].get('tapestry_meadow')
    err('farm_reward_decor_unavailable', lambda: build(f, 'tapestry_meadow', T, gift=True))
    validate_state(f)
    text = cmd(f, 'demolish', dict(object=deco['id'], revision=deco['revision']), T + 3600)
    assert 'вернулся на склад' in text and f['inventory']['tapestry_meadow'] == 1 and f['coins'] == coins
    validate_state(f)


def test_a_hung_tapestry_helps_its_neighbours():
    f = farm()
    plot = dict(id='p', type='plot', x=3, y=3, w=1, h=1, crop=dict(id='flax'))
    f['objects'] += [dict(id='t', type='tapestry_meadow', x=4, y=3, w=1, h=1), plot]
    keys = db.keys_of(plot)
    assert db.best(f, plot, 'yield', keys) == 10
    assert sum(db.extra(f, plot, keys, s) for s in range(1000)) in range(60, 140)
    plot['crop'] = dict(id='wheat')
    assert db.best(f, plot, 'yield', db.keys_of(plot)) == 0


def resident(f, land='flood_meadows'):
    f['expeditions'] = f.get('expeditions') or expeditions.blank()
    f['expeditions']['trips'][land] = 1
    f['land_guides'] = {land: dict(camp=2, rep=0, day=None)}
    return land


def test_a_resident_takes_a_tapestry_once_a_week_for_three_points():
    f = farm()
    land = resident(f)
    f['inventory'].update(tapestry_meadow=2, tapestry_lands=1, bread=5)
    assert project(f, f, T)['land_guides'][land]['gift'] == dict(done=False, rep=lg.GIFT_REP)
    err('not_a_gift', cmd, f, 'land_gift', dict(land=land, item='bread'))
    text = cmd(f, 'land_gift', dict(land=land, item='tapestry_meadow'))
    assert '+3 к дружбе' in text and f['land_guides'][land]['rep'] == 3 and f['inventory']['tapestry_meadow'] == 1
    assert project(f, f, T)['land_guides'][land]['gift']['done'] is True
    sunday = T + 4 * 86400 - 3600 * 3                               # Sunday 09:00 Moscow: the same week
    err('gift_done', cmd, f, 'land_gift', dict(land=land, item='tapestry_lands'), sunday)
    monday = T + 5 * 86400 - 3600 * 12                              # Monday 00:00 Moscow: a new week
    assert lg.week_of(monday) == lg.week_of(T) + 1 and lg.week_of(monday - 1) == lg.week_of(T)
    cmd(f, 'land_gift', dict(land=land, item='tapestry_lands'), monday)
    assert f['land_guides'][land]['rep'] == 6
    validate_state(f)


def test_no_gift_before_the_camp_and_the_friend_chapter_opens_by_a_gift():
    f = farm()
    land = resident(f)
    f['land_guides'][land]['camp'] = 1
    f['inventory']['tapestry_meadow'] = 1
    err('camp_needed', cmd, f, 'land_gift', dict(land=land, item='tapestry_meadow'))
    f['land_guides'][land].update(camp=2, rep=star_map.FRIEND - 1)
    star_map._land(f, land)['ch'] = 3                                 # chapters 1-3 read, the fourth waits for «Друг»
    text = cmd(f, 'land_gift', dict(land=land, item='tapestry_meadow'))
    assert star_map.chapter(f, land) == 4 and 'новая глава' in text


def test_validate_accepts_the_gift_week_and_rejects_a_broken_one():
    f = farm()
    land = resident(f)
    f['land_guides'][land]['gift'] = 5
    validate_state(f)
    f['land_guides'][land]['gift'] = 'x'
    err('invalid_state', validate_state, f)


def test_a_place_off_the_lands_edge_says_so():
    """A tap left of the land's edge came as x = -1 and was answered «Недопустимое количество» (2026-12-19)."""
    f = farm()
    err('outside_land', cmd, f, 'build', dict(type='plot', x=-1, y=3))
    err('outside_land', cmd, f, 'build', dict(type='plot', x=3, y=f['size']))
    err('invalid_number', cmd, f, 'build', dict(type='plot', x='1', y=3))
