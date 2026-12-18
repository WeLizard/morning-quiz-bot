"""Residents of the far lands, their camps and orders (FARM_DYEWORKS_AND_ENDGAME.md §4а.9, parts 2 and 3)."""
import pytest

from qw_farm import land_guides as lg, market
from qw_farm.catalog import LEVELS, ROUTES, ITEMS, REP_POINTS, income_ref
from qw_farm.domain import FarmError, apply, new_farm, validate_state, project
from qw_farm.expansion import upgrade_state

T0 = 1_800_000_000
seq = iter(range(1, 100000))
n = [0]


def farm(lv=40):
    f = upgrade_state(new_farm('00000000-0000-4000-8000-0000000002%02d' % next(seq), 'Ферма', T0))
    f.update(xp=LEVELS[lv - 1], coins=10 ** 6, starter_credit=0)
    for item, q in dict(bread=400, cheese=200, tea=200, wood=500, cut_stone=50, woad=100, herbs=100, honey=200, flax=200,
                        madder_root=100, hay=100).items():
        f['inventory'][item] = q
    return f


def cmd(f, kind, data, at=T0):
    n[0] += 1
    return apply(f, f, kind, data, at, f'lg{n[0]:06d}')


def err(code, fn, *a, **k):
    with pytest.raises(FarmError) as e:
        fn(*a, **k)
    assert e.value.code == code, e.value.code


def back_from(f, land='flood_meadows', at=T0):
    cmd(f, 'start_trip', dict(route=land, guide=''), at)
    trip = f['trips'][-1]
    cmd(f, 'collect_trip', dict(trip=trip['id']), trip['ready_at'])
    return trip['ready_at']


def test_every_land_has_a_resident_with_goods_the_catalog_knows():
    assert set(lg.GUIDES) == {r for r, x in ROUTES.items() if x['kind'] == 'expedition'}
    for land, g in lg.GUIDES.items():
        assert len(g['wants']) == 3 and all(k in ITEMS for k in g['wants']), land
        first, second = lg.camp_stages(land)
        assert first['coins'] > 0 and set(second) == {k for k in ROUTES[land]['outputs'] if not ITEMS[k].get('bound')}
        assert all(k in ITEMS for k in first if k != 'coins')
    # lands before the quarry never ask for its stone
    assert 'cut_stone' not in lg.camp_stages('flood_meadows')[0] and 'cut_stone' in lg.camp_stages('sea_coast')[0]


def test_the_resident_appears_after_the_first_expedition_and_only_greets_without_a_camp():
    f = farm()
    assert project(f, f, T0)['land_guides'] == {}
    err('land_unknown', cmd, f, 'land_camp', dict(land='flood_meadows'))
    at = back_from(f)
    row = project(f, f, at)['land_guides']['flood_meadows']
    assert row['name'] == 'Цапля Варвара' and row['camp'] == 0 and 'order' not in row and row['text'] == lg.GUIDES['flood_meadows']['hello']
    assert row['camp_need'] == lg.camp_stages('flood_meadows')[0]
    err('camp_needed', cmd, f, 'land_order', dict(land='flood_meadows', day=lg.day_of(at), item='bread'), at)


def test_the_camp_takes_two_stages_and_opens_the_order():
    f = farm()
    at = back_from(f)
    coins, wood = f['coins'], f['inventory']['wood']
    cmd(f, 'land_camp', dict(land='flood_meadows'), at)
    assert f['coins'] == coins - ROUTES['flood_meadows']['cost'] * 3 and f['inventory']['wood'] == wood - 160
    woad = f['inventory']['woad']
    cmd(f, 'land_camp', dict(land='flood_meadows'), at)
    assert f['inventory']['woad'] == woad - 24
    err('camp_done', cmd, f, 'land_camp', dict(land='flood_meadows'), at)
    row = project(f, f, at)['land_guides']['flood_meadows']
    assert row['camp'] == 2 and row['order']['done'] is False and row['order']['item'] in lg.GUIDES['flood_meadows']['wants']
    validate_state(f)


def test_a_stage_without_the_goods_changes_nothing():
    f = farm()
    at = back_from(f)
    f['inventory']['wood'] = 10
    before = dict(f['inventory']), f['coins']
    err('missing_goods', cmd, f, 'land_camp', dict(land='flood_meadows'), at)
    assert (dict(f['inventory']), f['coins']) == before
    assert 'flood_meadows' not in f.get('land_guides', {})


def built(f, land='flood_meadows'):
    at = back_from(f, land)
    cmd(f, 'land_camp', dict(land=land), at)
    cmd(f, 'land_camp', dict(land=land), at)
    return at


def test_one_order_a_day_pays_coins_xp_raw_and_reputation():
    f = farm()
    at = built(f)
    o = project(f, f, at)['land_guides']['flood_meadows']['order']
    f['inventory'][o['item']] = o['qty'] + 5
    coins, xp, woad = f['coins'], f['xp'], f['inventory']['woad']
    cmd(f, 'land_order', dict(land='flood_meadows', day=o['day'], item=o['item']), at)
    assert f['inventory'][o['item']] == 5 and f['coins'] == coins + o['coins'] and f['xp'] > xp
    assert f['inventory']['woad'] == woad + lg.ORDER_RAW and f['land_guides']['flood_meadows']['rep'] == 1
    err('order_done', cmd, f, 'land_order', dict(land='flood_meadows', day=o['day'], item=o['item']), at)
    assert project(f, f, at)['land_guides']['flood_meadows']['order']['done'] is True
    # tomorrow a new one; a stale day or item is refused
    err('stale_order', cmd, f, 'land_order', dict(land='flood_meadows', day=o['day'], item=o['item']), at + 86400)
    o2 = project(f, f, at + 86400)['land_guides']['flood_meadows']['order']
    wrong = next(k for k in lg.GUIDES['flood_meadows']['wants'] if k != o2['item'])
    err('stale_order', cmd, f, 'land_order', dict(land='flood_meadows', day=o2['day'], item=wrong), at + 86400)
    validate_state(f)


def test_order_is_deterministic_and_worth_a_percent_of_the_day():
    f = farm(36)
    for land in lg.GUIDES:
        a, b = lg.order_of(f, land, 20000), lg.order_of(f, land, 20000)
        assert a == b
        value = ITEMS[a['item']]['price'] * a['qty']
        assert a['qty'] == lg.ORDER_QTY_MAX or abs(value - income_ref(36) // 100) <= ITEMS[a['item']]['price']


def test_unreachable_goods_are_not_asked():
    f = farm(34)                    # chintz (level 41) is not yet made at level 34
    items = {lg.order_of(f, 'south_caravan', d)['item'] for d in range(20000, 20060)}
    assert items == {'tea', 'gingerbread'}


def test_reputation_steps_add_haul_on_that_land_only():
    assert [lg.rep_info(p)['bonus'] for p in REP_POINTS] == [0, 5, 10, 15, 20, 25]
    assert lg.rep_info(10 ** 5)['bonus'] == 25
    f = farm()
    back_from(f)
    lg.entry(f, 'flood_meadows')['rep'] = REP_POINTS[-1]            # «Лучший друг»: +25 %
    got = [dict(lg.boost(f, ROUTES['flood_meadows'], dict(ROUTES['flood_meadows']['outputs']), f's{i}')) for i in range(400)]
    mean = sum(g['woad'] for g in got) / len(got)
    assert all(15 <= g['woad'] <= 15 for g in got) and abs(mean - 15) < .01          # 12 * 1.25 = 15 exactly
    small = [lg.boost(f, ROUTES['meadow_weaving'], dict(ROUTES['meadow_weaving']['outputs']), f'w{i}')['herbs'] for i in range(400)]
    assert set(small) == {2, 3} and abs(sum(small) / 400 - 2.5) < .1                  # 2 * 1.25 on average
    other = lg.boost(f, ROUTES['steppe_kurgan'], dict(ROUTES['steppe_kurgan']['outputs']), 'x')
    assert other == ROUTES['steppe_kurgan']['outputs']


def test_the_road_shortens_expeditions_and_its_master_pays_less_for_camps():
    f = farm()
    cmd(f, 'start_trip', dict(route='flood_meadows', guide=''))
    plain = f['trips'][-1]['ready_at'] - T0
    f['trips'].clear()
    f['village_bonus'] = dict(tiers={'road': 2}, open=['road'])
    cmd(f, 'start_trip', dict(route='flood_meadows', guide=''))
    assert f['trips'][-1]['ready_at'] - T0 == pytest.approx(plain * .8, abs=1)
    assert lg.camp_need(f, 'flood_meadows', 0) == {k: q * 3 // 4 for k, q in lg.camp_stages('flood_meadows')[0].items()}


def test_land_work_is_not_shortened_by_the_road():
    r = ROUTES['meadow_weaving']
    f = farm()
    f['village_bonus'] = dict(tiers={}, open=['road'])
    assert lg.trip_seconds(f, r, r['seconds']) == r['seconds']


def test_extra_income_with_the_residents_stays_below_a_quarter():
    for lv in (30, 32, 34, 36, 38, 40, 45, 50):
        extra = market.max_extra_daily(lv)
        total = extra['total'] + lg.max_extra_daily(lv)
        assert total / extra['reference'] <= .25, (lv, total, extra['reference'])


def test_validate_rejects_broken_camps():
    f = farm()
    f['land_guides'] = {'flood_meadows': dict(camp=3, rep=0, day=None)}
    err('invalid_state', validate_state, f)
    f['land_guides'] = {'nowhere': dict(camp=0, rep=0, day=None)}
    err('invalid_state', validate_state, f)


def test_a_helper_of_the_road_packs_one_bread_less_and_gets_it_back_on_abort():
    f = farm()
    f['village_bonus'] = dict(tiers={'road': 1}, open=['road'])
    bread = f['inventory']['bread']
    cmd(f, 'start_trip', dict(route='flood_meadows', guide=''))
    assert f['inventory']['bread'] == bread - (ROUTES['flood_meadows']['inputs']['bread'] - 1)
    cmd(f, 'abort_trip', dict(trip=f['trips'][-1]['id']))
    assert f['inventory']['bread'] == bread
    f['village_bonus'] = dict(tiers={'road': 1}, open=[])                # the perk works only while the road is open
    cmd(f, 'start_trip', dict(route='flood_meadows', guide=''))
    assert f['inventory']['bread'] == bread - ROUTES['flood_meadows']['inputs']['bread']


def test_with_the_map_tower_the_orders_give_two_points_and_one_in_turn():
    f = farm()
    f['objects'].append(dict(id='map_tower-1', type='map_tower', x=0, y=0, w=2, h=2, revision=0, level=1, jobs=[],
                             animal=None, animal_job=None))
    at = built(f)
    seen = []
    for d in range(4):
        day = at + d * 86400
        o = project(f, f, day)['land_guides']['flood_meadows']['order']
        f['inventory'][o['item']] = o['qty']
        cmd(f, 'land_order', dict(land='flood_meadows', day=o['day'], item=o['item']), day)
        seen.append(f['land_guides']['flood_meadows']['rep'])
    assert seen == [2, 3, 5, 6]
    row = project(f, f, at + 4 * 86400)['land_guides']['flood_meadows']
    assert row['tower'] is True and row['gain'] == 2                 # 6 points: the next order gives two
