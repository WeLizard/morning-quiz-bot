"""«Кофе в Обжарочной» (docs/tasks/FARM_COFFEE.md): five drinks, one cup at a time, an hour's boost of what starts in it."""
from datetime import datetime, timedelta, timezone

import pytest

from qw_farm import coffee
from qw_farm.catalog import LEVELS, ITEMS, RECIPES, CROPS, ANIMALS, ROUTES
from qw_farm.domain import FarmError, apply, new_farm, validate_state, project
from qw_farm.expansion import upgrade_state, make_job, start_feed, plant

MSK = timezone(timedelta(hours=3))
T = int(datetime(2027, 3, 10, 12, tzinfo=MSK).timestamp())
seq = iter(range(1, 100000))


def farm(lv=50):
    f = upgrade_state(new_farm('00000000-0000-4000-8000-0000000009%02d' % next(seq), 'Ферма', T - 86400 * 30))
    f.update(xp=LEVELS[lv - 1], coins=10 ** 7, starter_credit=0)
    return f


def cmd(f, kind, data, at=T):
    return apply(f, f, kind, data, at, f'cf-{kind}-{next(seq)}')


def drink(f, item, at=T):
    f['inventory'][item] = f['inventory'].get(item, 0) + 1
    return cmd(f, 'calling_use', dict(item=item), at)


def place(f, typ):
    taken = {(o['x'] + dx, o['y'] + dy) for o in f['objects'] for dx in range(o.get('w', 1)) for dy in range(o.get('h', 1))}
    x, y = next((x, y) for y in range(38) for x in range(38)
                if not any((x + dx, y + dy) in taken for dx in range(2) for dy in range(2)))
    obj = dict(id=f'{typ}-{next(seq)}', type=typ, x=x, y=y, w=2, h=2, revision=0, level=1, jobs=[], animal=None, animal_job=None)
    f['objects'].append(obj)
    return obj


def test_the_menu_is_five_drinks_and_four_are_brewed_in_the_roastery():
    assert set(coffee.DRINKS) == {'espresso', 'cappuccino', 'honey_raf', 'cherry_coffee', 'ginger_coffee'}
    assert ITEMS['honey_raf']['name'] == 'Медовый р-рраф'
    for item in coffee.DRINKS:
        assert ITEMS[item]['use'] == 'Выпить' and ITEMS[item]['about']
    assert RECIPES['espresso']['building'] == 'teahouse'               # the espresso the farm already had
    for item in ('cappuccino', 'honey_raf', 'cherry_coffee', 'ginger_coffee'):
        r = RECIPES[item]
        assert r['building'] == 'coffee_roastery' and 'coffee_beans' in r['inputs'] and r['outputs'] == {item: 1}
        assert ITEMS[item]['price'] > sum(ITEMS[k]['price'] * q for k, q in r['inputs'].items())


def test_a_cup_works_an_hour_and_a_new_one_replaces_it():
    f = farm()
    text = drink(f, 'cappuccino')
    assert 'грядки' in text and f['inventory']['cappuccino'] == 0
    assert project(f, f, T)['coffee'] == dict(item='cappuccino', until=T + coffee.SECONDS, text=coffee.DRINKS['cappuccino'][1])
    text = drink(f, 'espresso', T + 600)
    assert 'Капучино больше не действует' in text
    assert coffee.works(f, 'workshops', T + 600) and not coffee.works(f, 'crops', T + 600)
    assert not coffee.works(f, 'workshops', T + 600 + coffee.SECONDS)
    assert project(f, f, T + 600 + coffee.SECONDS)['coffee'] is None
    validate_state(f)


def test_no_cup_no_drink():
    f = farm()
    with pytest.raises(FarmError) as e:
        cmd(f, 'calling_use', dict(item='honey_raf'))
    assert e.value.code == 'not_enough'


def test_the_espresso_makes_a_job_queued_in_its_hour_shorter():
    f = farm()
    bakery = next((o for o in f['objects'] if o['type'] == 'bakery'), None) or place(f, 'bakery')
    rid = next(r['id'] for r in RECIPES.values() if r['building'] == 'bakery' and not r.get('calling'))
    plain = make_job(bakery, RECIPES[rid], T, 1, 'a', f, f)['seconds']
    drink(f, 'espresso')
    assert make_job(bakery, RECIPES[rid], T + 60, 1, 'b', f, f)['seconds'] == pytest.approx(plain * .9, abs=1)
    assert make_job(bakery, RECIPES[rid], T + coffee.SECONDS, 1, 'c', f, f)['seconds'] == plain


def test_the_cappuccino_makes_a_bed_planted_in_its_hour_grow_faster():
    f = farm()
    bed = next(o for o in f['objects'] if o['type'] == 'plot')
    wheat = CROPS['wheat']
    plant(f, bed, wheat, T, 1)
    plain = bed['crop']['ready_at'] - T
    drink(f, 'cappuccino')
    plant(f, bed, wheat, T + 10, 1)
    assert bed['crop']['ready_at'] - (T + 10) == pytest.approx(plain * .9, abs=1)


def test_the_cherry_coffee_makes_a_feeding_shorter():
    f = farm()
    animal = next(a for a in ANIMALS.values() if a['building'] == 'coop')
    coop = place(f, 'coop')
    coop['animal'] = animal['id']
    f['inventory'].update({k: 100 for k in animal['inputs']}, feed=100, grass=0)
    start_feed(f, coop, T, 1)
    plain = coop['animal_job']['ready_at'] - T
    coop['animal_job'] = None
    drink(f, 'cherry_coffee')
    start_feed(f, coop, T, 1)
    assert coop['animal_job']['ready_at'] - T == pytest.approx(plain * .9, abs=1)


def test_the_ginger_coffee_shortens_an_expedition_and_not_a_forest_walk():
    from qw_farm.expansion import new_trip
    f = farm()
    exp = next(r for r in ROUTES.values() if r.get('kind') == 'expedition')
    walk = next(r for r in ROUTES.values() if r.get('kind', 'forest') == 'forest')
    before = {r['id']: new_trip(f, r, '', 'x', T, 1, {}, {})['ready_at'] - T for r in (exp, walk)}
    drink(f, 'ginger_coffee')
    after = {r['id']: new_trip(f, r, '', 'y', T, 1, {}, {})['ready_at'] - T for r in (exp, walk)}
    assert after[exp['id']] == pytest.approx(before[exp['id']] * .9, abs=1)
    assert after[walk['id']] == before[walk['id']]


def test_the_honey_raf_adds_a_tenth_to_the_order_board():
    gains = []
    for with_cup in (False, True):
        f = farm()
        if with_cup:
            drink(f, 'honey_raf')
        order = f['orders'][0]
        for item, q in order['needs'].items():
            f['inventory'][item] = f['inventory'].get(item, 0) + q
        coins = f['coins']
        cmd(f, 'order', dict(order=order['id']))
        gains.append(f['coins'] - coins)
    assert gains[1] == gains[0] + gains[0] * coffee.CUT // 100
