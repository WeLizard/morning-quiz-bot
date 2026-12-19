"""«Заводская слобода», stage 1 (docs/tasks/FARM_KOMBINAT.md, rules approved 2026-12-18): разряды built in parts, 8-hour
shifts with the wage, «Автоповтор» while the player is away, the undo canon, the store, the truck, the city's orders and
the callings' bonuses."""
import copy
from datetime import datetime, timedelta, timezone

import pytest

from qw_farm import callings as cl, kombinat as kb
from qw_farm.catalog import LEVELS, ITEMS, public_catalog, _av
from qw_farm.domain import FarmError, apply, new_farm, project, validate_state
from qw_farm.expansion import upgrade_state, settle

MSK = timezone(timedelta(hours=3))
T = int(datetime(2027, 3, 10, 9, tzinfo=MSK).timestamp())     # 09:00 Moscow: three 8-hour shifts fit into the day
H, DAY = 3600, 86400
seq = iter(range(1, 100000))
n = [0]


def farm(lv=71, calling=None):
    f = upgrade_state(new_farm('00000000-0000-4000-8000-0000000020%02d' % next(seq), 'Ферма', T - DAY * 30))
    f.update(xp=LEVELS[lv - 1], coins=10 ** 7, starter_credit=0)
    if calling:
        f['calling'] = dict(main=calling, second=None, points={calling: cl.RANKS[5] * 100}, season=None)
    return f


def cmd(f, kind, data, at=T):
    n[0] += 1
    settle(f, at)
    return apply(f, f, kind, data, at, f'kb{n[0]:06d}')


def err(code, fn, *a):
    with pytest.raises(FarmError) as e:
        fn(*a)
    assert e.value.code == code, e.value.code


def stock(f, **goods):
    for k, q in goods.items():
        f['inventory'][k] = f['inventory'].get(k, 0) + q
    return f


def build(f, line, at=T):
    coins, goods = kb.cost(f, line)
    stock(f, **goods)
    return cmd(f, 'kombinat_build', dict(coins=coins, items=goods), at)


def canning(lv=71, calling=None):
    f = farm(lv, calling)
    build(f, 'canning')
    return f


def test_box_prices_follow_the_workshop_law_and_the_rules_table():
    table = dict(tomato_paste_box=2060, cucumber_jar_box=2040, apricot_compote_box=2300, condensed_milk_box=2570,
                 cheese_head_box=2930, cottage_cheese_box=2320, chintz_roll=2530, linen_roll=2400, wool_roll=3000)
    for box, line, _n, raw, _c in kb.BOX_ROWS:
        av = _av(kb.SHIFT_SECONDS, kb.LINES[line]['level'])
        assert ITEMS[box]['price'] == sum(ITEMS[k]['price'] * q for k, q in raw.items()) + -(-av // kb.BOXES)
        assert abs(ITEMS[box]['price'] - table[box]) <= 5, (box, ITEMS[box]['price'])
    assert [kb.added_value(x) for x in kb.ORDER] == [4609, 4752, 4944]     # the law rounds up (the rules wrote 4 608)
    assert [kb.shift_xp(x) for x in kb.ORDER] == [230, 237, 247]
    assert kb.wage(farm(), 'canning') == 1153


ACTIVE_PACE = 34_000      # XP a day of the active player after level 50 (FARM_KOMBINAT.md «Зачем ступень», the simulator)


def test_the_xp_stays_within_the_steps_limit():
    """Three lines, three shifts each: no more than +7 % to the pace (rules: «не больше +7 % к опыту»)."""
    xp = sum(kb.shift_xp(x) * kb.SHIFTS_A_DAY for x in kb.ORDER)
    assert 6 <= xp * 100 / ACTIVE_PACE <= 7, xp


def test_the_land_is_closed_below_level_71():
    f = farm(70)
    settle(f, T)
    assert kb.KEY not in f and project(f, f, T)['kombinat'] is None
    err('locked', cmd, f, 'kombinat_build', dict(coins=1000, items={}))
    assert 'kombinat' in public_catalog() and public_catalog()['kombinat']['level'] == 71


def test_a_razryad_is_built_in_parts_pit_frame_built():
    f = farm()
    settle(f, T)
    view = project(f, f, T)['kombinat']
    assert view['site'] == 'canning' and view['lines']['canning']['stage'] == 0 and view['lines']['dairy']['stage'] is None
    coins = f['coins']
    cmd(f, 'kombinat_build', dict(coins=400_000, items={}))
    assert f['coins'] == coins - 400_000 and kb.stage(f, 'canning') == 1      # 400 000 of 500 000 + 50 400 of goods
    stock(f, wood=5000, cut_stone=900)
    cmd(f, 'kombinat_build', dict(coins=10 ** 6, items=dict(wood=5000, cut_stone=900)))
    assert f['coins'] == coins - 500_000 and f['inventory']['wood'] == 3000 and f['inventory']['cut_stone'] == 100
    assert kb.built(f, 'canning') and kb.stage(f, 'canning') == 2 and kb.site(f) == 'dairy'
    assert kb.stage(f, 'dairy') is None                                       # level 74 for the dairy combine
    err('locked', cmd, f, 'kombinat_build', dict(coins=1000, items={}))
    f['xp'] = LEVELS[73]
    assert kb.stage(f, 'dairy') == 0
    err('invalid_command', cmd, f, 'kombinat_build', dict(coins=0, items=dict(linen=1)))     # the dairy takes no linen
    validate_state(f)


def test_the_builder_pays_less():
    assert kb.cost(farm(calling='builder'), 'canning') == (425_000, dict(wood=1700, cut_stone=680))


def test_a_shift_spends_raw_and_wage_and_gives_boxes_and_xp():
    f = stock(canning(), tomato=400)
    coins, xp = f['coins'], f['xp']
    cmd(f, 'kombinat_shift', dict(line='canning', item='tomato_paste_box', buy=False))
    assert f['inventory']['tomato'] == 100 and f['coins'] == coins - 1153
    err('line_busy', cmd, f, 'kombinat_shift', dict(line='canning', item='tomato_paste_box', buy=False))
    settle(f, T + 8 * H - 1)
    assert not f['kombinat']['store']
    settle(f, T + 8 * H)
    assert f['kombinat']['store'] == {'tomato_paste_box': 5} and f['xp'] - xp == 230
    err('missing_goods', cmd, f, 'kombinat_shift', dict(line='canning', item='tomato_paste_box', buy=False), T + 8 * H)
    err('invalid_command', cmd, f, 'kombinat_shift', dict(line='canning', item='wool_roll', buy=False), T + 8 * H)
    err('locked', cmd, f, 'kombinat_shift', dict(line='dairy', item='condensed_milk_box', buy=False), T + 8 * H)
    validate_state(f)


def test_missing_raw_goods_are_bought_from_the_residents_at_one_and_a_half():
    f = stock(canning(), tomato=100)
    coins = f['coins']
    cmd(f, 'kombinat_shift', dict(line='canning', item='tomato_paste_box', buy=True))
    assert f['inventory'].get('tomato', 0) == 0
    assert f['coins'] == coins - 1153 - -(-ITEMS['tomato']['price'] * 200 * 150 // 100)


def test_three_shifts_a_day_on_a_line():
    """With the innkeeper's 6.4-hour shifts a fourth start would fit into the Moscow day: the cap stops it."""
    f = stock(canning(calling='innkeeper'), tomato=2000)
    t0 = kb.day_start(kb.day_of(T) + 1) + 60
    step = kb.shift_seconds(f, 'canning')
    for k in range(3):
        cmd(f, 'kombinat_shift', dict(line='canning', item='tomato_paste_box', buy=False), t0 + k * step)
    err('shift_limit', cmd, f, 'kombinat_shift', dict(line='canning', item='tomato_paste_box', buy=False), t0 + 3 * step)
    cmd(f, 'kombinat_shift', dict(line='canning', item='tomato_paste_box', buy=False), t0 + DAY - 60)   # the next Moscow day


def test_the_foreman_repeats_shifts_while_the_player_is_away():
    f = stock(canning(), tomato=60 * 5 * 7)              # raw goods for seven shifts
    cmd(f, 'kombinat_shift', dict(line='canning', item='tomato_paste_box', buy=False))
    cmd(f, 'kombinat_auto', dict(line='canning', enabled=True))
    settle(f, T + 2 * DAY + 1)
    st = f['kombinat']
    # day 1 from 09:00: 09, 17, 01 (next day's count) …; never more than three starts a Moscow day, then the raw goods end
    assert st['store']['tomato_paste_box'] % 5 == 0
    shifts = st['store']['tomato_paste_box'] // 5 + (1 if st['lines']['canning']['shift'] else 0)
    assert shifts == 7 and f['inventory'].get('tomato', 0) == 0
    settle(f, T + 5 * DAY)
    assert st['store']['tomato_paste_box'] == 35 and st['lines']['canning']['shift'] is None
    stock(f, tomato=300)
    settle(f, T + 5 * DAY + 10)                          # raw goods came back: the foreman starts at once
    assert st['lines']['canning']['shift']['started_at'] == T + 5 * DAY + 10
    validate_state(f)


def test_the_foreman_keeps_the_daily_cap():
    f = stock(canning(), tomato=60 * 5 * 20)
    cmd(f, 'kombinat_shift', dict(line='canning', item='tomato_paste_box', buy=False))
    cmd(f, 'kombinat_auto', dict(line='canning', enabled=True))
    starts = []
    for hour in range(0, 4 * 24):
        before = f['kombinat']['lines']['canning']['shift']
        settle(f, T + hour * H)
        sh = f['kombinat']['lines']['canning']['shift']
        if sh and sh is not before:
            starts.append(sh['started_at'])
    per_day = {}
    for at in [T] + starts:
        per_day[kb.day_of(at)] = per_day.get(kb.day_of(at), 0) + 1
    assert max(per_day.values()) <= kb.SHIFTS_A_DAY


def test_a_shift_the_cap_put_off_starts_at_the_new_day():
    f = stock(canning(calling='innkeeper'), tomato=2000)
    t0 = kb.day_start(kb.day_of(T) + 1) + 60
    step = kb.shift_seconds(f, 'canning')
    cmd(f, 'kombinat_shift', dict(line='canning', item='tomato_paste_box', buy=False), t0)
    cmd(f, 'kombinat_auto', dict(line='canning', enabled=True), t0 + 10)
    settle(f, t0 + DAY + 5 * 3600)                       # back the next morning at five
    sh = f['kombinat']['lines']['canning']['shift']       # three shifts on day one, the fourth at the next day's start
    assert f['kombinat']['store']['tomato_paste_box'] == 15 and sh['started_at'] == t0 - 60 + DAY, sh


def test_turning_the_foreman_on_starts_an_idle_line():
    f = stock(canning(), tomato=600)
    cmd(f, 'kombinat_shift', dict(line='canning', item='tomato_paste_box', buy=False))
    settle(f, T + 9 * H)
    assert 'Первая уже началась' in cmd(f, 'kombinat_auto', dict(line='canning', enabled=True), T + 9 * H)
    assert f['kombinat']['lines']['canning']['shift']['started_at'] == T + 9 * H


def test_a_cancelled_shift_follows_the_undo_canon():
    f = stock(canning(), tomato=600)
    coins = f['coins']
    cmd(f, 'kombinat_shift', dict(line='canning', item='tomato_paste_box', buy=False))
    cmd(f, 'kombinat_cancel', dict(line='canning'), T + 30)
    assert f['coins'] == coins and f['inventory']['tomato'] == 600 and kb._count(f['kombinat'], 'canning', kb.day_of(T)) == 0
    cmd(f, 'kombinat_shift', dict(line='canning', item='tomato_paste_box', buy=False), T + 60)
    cmd(f, 'kombinat_cancel', dict(line='canning'), T + 2 * H)
    assert f['coins'] == coins - 1153 and f['inventory']['tomato'] == 300 + 150
    settle(f, T + 10 * H)
    assert not f['kombinat']['store']
    err('no_job', cmd, f, 'kombinat_cancel', dict(line='canning'), T + 10 * H)


def test_selling_and_taking_boxes():
    f = canning()
    f['kombinat']['store'] = {'tomato_paste_box': 7}
    coins = f['coins']
    cmd(f, 'kombinat_sell', dict(item='tomato_paste_box', qty=2))
    assert f['coins'] == coins + 2 * ITEMS['tomato_paste_box']['price'] and f['kombinat']['truck']['left_at'] == T
    cmd(f, 'kombinat_take', dict(item='tomato_paste_box', qty=5))
    assert f['inventory']['tomato_paste_box'] == 5 and not f['kombinat']['store']
    err('missing_goods', cmd, f, 'kombinat_sell', dict(item='tomato_paste_box', qty=1))
    settle(f, T + kb.TRUCK_RUN)
    assert f['kombinat']['truck'] is None


def test_the_city_puts_out_orders_for_the_open_lines():
    f = canning()
    settle(f, T)
    today = [o for o in f['kombinat']['orders'] if o['id'].startswith(f'{kb.day_of(T)}-')]
    assert len(today) == 3 and all(kb.BOX_LINE[o['item']] == 'canning' for o in today)
    again = farm()
    again['id'] = f['id']
    build(again, 'canning')
    settle(again, T)
    assert again['kombinat']['orders'] == f['kombinat']['orders']        # every reader sees the same orders
    o = today[0]
    assert o['pay'] == -(-ITEMS[o['item']]['price'] * o['qty'] * 115 // 100)
    f['kombinat']['store'] = {o['item']: o['qty'] - 1}
    stock(f, **{o['item']: 1})                                           # the last box from the farm's store
    coins = f['coins']
    cmd(f, 'kombinat_order', dict(order=o['id']))
    assert f['coins'] == coins + o['pay'] and not f['kombinat']['store'] and f['inventory'][o['item']] == 0
    assert f['kombinat']['wagon'] == dict(left_at=T, back_at=T + kb.WAGON_RUN, item=o['item'])   # the order rides to the city
    validate_state(f)
    f['kombinat']['wagon'].pop('item')                                   # a run from before the load was kept
    validate_state(f)
    for broken in (dict(item='wheat'), dict(item=o['item'], qty=1)):
        bad = copy.deepcopy(f)
        bad['kombinat']['wagon'].update(broken)
        err('invalid_state', validate_state, bad)
    bad = copy.deepcopy(f)
    bad['kombinat']['truck'] = dict(left_at=T, back_at=T + kb.TRUCK_RUN, item=o['item'])   # the truck carries no order
    err('invalid_state', validate_state, bad)
    err('not_found', cmd, f, 'kombinat_order', dict(order=o['id']))
    late = today[1]
    settle(f, late['until'])
    assert late not in f['kombinat']['orders']                          # burnt out without a fine
    validate_state(f)


def test_the_trader_and_the_cartographer_get_better_orders():
    t, c, p = canning(calling='trader'), canning(calling='cartographer'), canning()
    for f in (t, c, p):
        settle(f, T)
    day = kb.day_of(T)
    assert len([o for o in t['kombinat']['orders'] if o['id'].startswith(f'{day}-')]) == 4
    assert all(o['pay'] == -(-ITEMS[o['item']]['price'] * o['qty'] * 120 // 100) for o in t['kombinat']['orders'])
    assert all(o['until'] - kb.day_start(day) in (3 * DAY, 4 * DAY) for o in c['kombinat']['orders'] if o['id'].startswith(f'{day}-'))
    assert all(o['until'] - kb.day_start(day) in (2 * DAY, 3 * DAY) for o in p['kombinat']['orders'] if o['id'].startswith(f'{day}-'))


def test_the_callings_bonuses_on_the_lines():
    assert kb.shift_seconds(farm(calling='mechanic'), 'dairy') == 8 * H * 9 // 10
    assert kb.shift_seconds(farm(calling='innkeeper'), 'canning') == 8 * H * 8 // 10
    assert kb.shift_seconds(farm(calling='innkeeper'), 'dairy') == 8 * H
    assert kb.shift_seconds(farm(calling='rancher'), 'dairy') == 8 * H * 8 // 10
    assert kb.shift_seconds(farm(calling='dyer'), 'textile') == 8 * H * 8 // 10
    assert kb.shift_raw(farm(calling='breeder'), 'tomato_paste_box') == {'tomato': 270}
    assert kb.shift_raw(farm(calling='breeder'), 'cheese_head_box') == {'milk': 550}
    assert kb.wage(farm(calling='energy'), 'canning') == -(-kb.added_value('canning') * 25 * 8 // 1000)


def test_all_three_lines_and_the_projection():
    f = farm(78)
    for line in kb.ORDER:
        build(f, line)
    stock(f, tomato=300, milk=450, chintz=20)
    for line, box in (('canning', 'tomato_paste_box'), ('dairy', 'condensed_milk_box'), ('textile', 'chintz_roll')):
        cmd(f, 'kombinat_shift', dict(line=line, item=box, buy=False))
    view = project(f, f, T + H)['kombinat']
    assert view['site'] is None and all(view['lines'][x]['stage'] == 2 and view['lines'][x]['shift'] for x in kb.ORDER)
    assert len(view['orders']) == 3
    settle(f, T + 8 * H)
    assert f['kombinat']['store'] == dict(tomato_paste_box=5, condensed_milk_box=5, chintz_roll=5)
    validate_state(f)
