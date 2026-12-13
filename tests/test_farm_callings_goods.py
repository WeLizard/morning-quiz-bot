"""«Призвания», stage 2, part 1: the own good of every calling from rank 3 (docs/tasks/FARM_CALLINGS.md, «Этап 2»)."""
from datetime import datetime, timedelta, timezone

import pytest

from qw_farm import callings as cl, catalog as C, rows_market, textile
from qw_farm.catalog import LEVELS, ITEMS, RECIPES, CROPS, CALLINGS, CALLING_GOODS
from qw_farm.domain import FarmError, apply, new_farm, validate_state, reachable, project
from qw_farm.expansion import upgrade_state

MSK = timezone(timedelta(hours=3))
T = int(datetime(2027, 3, 10, 12, tzinfo=MSK).timestamp())
seq = iter(range(1, 100000))
n = [0]
R3 = cl.RANKS[cl.CRAFT_RANK - 1]


def farm(lv=50):
    f = upgrade_state(new_farm('00000000-0000-4000-8000-0000000007%02d' % next(seq), 'Ферма', T - 86400 * 30))
    f.update(xp=LEVELS[lv - 1], coins=10 ** 7, starter_credit=0)
    return f


def calling(f, main, pts, second=None, second_pts=0):
    f['calling'] = dict(main=main, second=second, points={main: pts * 100, **({second: second_pts * 100} if second else {})}, season=None)
    return f


def cmd(f, kind, data, at=T):
    n[0] += 1
    return apply(f, f, kind, data, at, f'cg{n[0]:06d}')


def err(code, fn, *a, **k):
    with pytest.raises(FarmError) as e:
        fn(*a, **k)
    assert e.value.code == code, e.value.code


def test_every_calling_has_one_own_good_and_the_recipes_pay_by_the_workshop_law():
    assert {c['id'] for c in CALLINGS} == set(CALLING_GOODS)
    assert all(len(goods) == 1 for goods in CALLING_GOODS.values()), CALLING_GOODS
    for rid, r in RECIPES.items():
        if not r.get('calling'):
            continue
        out = next(iter(r['outputs']))
        assert ITEMS[out]['calling'] == r['calling'] and r['level'] == 50
        assert all(k in ITEMS and not ITEMS[k].get('calling') for k in r['inputs']), rid      # ordinary goods only
        value_in = sum(ITEMS[k]['price'] * q for k, q in r['inputs'].items())
        value_out = sum(ITEMS[k]['price'] * q for k, q in r['outputs'].items())
        law = value_in + C._av(r['seconds'], 50)
        assert law <= value_out <= law * 1.15, (rid, value_out, law)
    boxes = [r for r in RECIPES.values() if r['outputs'] == {'fair_box': 1}]
    assert len(boxes) == 3
    for r in boxes:                                       # a dairy good, a treat and a textile good, about 1.2 of the three
        parts = {C.CALLING_CRAFT[next(x['building'] for x in RECIPES.values() if k in x['outputs'])] for k in r['inputs']}
        assert parts == {'rancher', 'innkeeper', 'dyer'}, r['id']
        ratio = ITEMS['fair_box']['price'] / sum(ITEMS[k]['price'] for k in r['inputs'])
        assert 1.17 <= ratio <= 1.23, (r['id'], ratio)
    pumpkin = CROPS['giant_pumpkin']
    assert pumpkin['calling'] == 'breeder' and not pumpkin['field'] and C.crop_class(pumpkin['seconds']) == 'medium'
    best = max((c for c in CROPS.values() if c['seconds'] == pumpkin['seconds'] and not c.get('calling')),
               key=lambda c: c['yield_qty'] * c['price'] - c['cost'])
    assert pumpkin['yield_qty'] * pumpkin['price'] - pumpkin['cost'] > best['yield_qty'] * best['price'] - best['cost']


@pytest.mark.parametrize('cid', [c['id'] for c in CALLINGS])
def test_the_good_opens_at_rank_3_of_the_main_or_the_second_calling_only(cid):
    good = CALLING_GOODS[cid][0]
    recipes = [r for r in RECIPES.values() if r.get('calling') == cid]
    other = next(c['id'] for c in CALLINGS if c['id'] != cid)
    cases = [(farm(), False), (calling(farm(), cid, R3 - 1), False), (calling(farm(), cid, R3), True),
             (calling(farm(), other, cl.RANKS[9], cid, R3), True), (calling(farm(), other, cl.RANKS[9], cid, R3 - 1), False),
             (calling(farm(), other, cl.RANKS[9]), False)]
    for f, open_ in cases:
        assert cl.opens(f, ITEMS[good]) is open_
        for r in recipes:
            assert (textile.recipe_level(f, r) <= 50) is open_, (r['id'], open_)
        if cid == 'breeder':
            assert ('giant_pumpkin' in reachable(f)) is open_
        else:
            assert good not in reachable(f) or open_       # reachable also needs the workshop and the goods in reach


def test_points_kept_from_a_former_calling_do_not_open_its_good():
    f = calling(farm(), 'rancher', cl.RANKS[9])
    f['calling']['points']['dyer'] = cl.RANKS[9] * 100            # was the dyer once, switched away
    assert not cl.opens(f, ITEMS['pattern_cloth']) and cl.opens(f, ITEMS['medal_cheese'])


def test_queue_refuses_a_closed_good_and_takes_an_open_one():
    f = farm()
    dairy = dict(id='d1', type='dairy', x=30, y=30, w=2, h=2, level=1, jobs=[], revision=0)
    f['objects'].append(dairy)
    f['inventory'].update(highland_cheese=4, honey=2)
    err('wrong_building', cmd, f, 'queue', dict(object='d1', recipe='medal_cheese'))
    calling(f, 'rancher', R3)
    cmd(f, 'queue', dict(object='d1', recipe='medal_cheese'))
    assert dairy['jobs'][-1]['recipe'] == 'medal_cheese' and f['inventory']['highland_cheese'] == 2


def test_only_the_breeder_sows_the_giant_pumpkin():
    f = farm()
    plot = next(o for o in f['objects'] if o['type'] == 'plot' and o['crop'] is None)
    err('locked', cmd, f, 'plant', dict(object=plot['id'], crop='giant_pumpkin', revision=plot['revision']))
    calling(f, 'breeder', R3)
    cmd(f, 'plant', dict(object=plot['id'], crop='giant_pumpkin', revision=plot['revision']))
    assert plot['crop']['id'] == 'giant_pumpkin'


def test_the_rows_sell_no_good_of_a_closed_calling():
    goods = {g for gs in CALLING_GOODS.values() for g in gs}
    assert not rows_market.in_reach(farm()) & goods
    reach = rows_market.in_reach(calling(farm(), 'breeder', R3))
    assert reach & goods == {'giant_pumpkin'}


# ---------------------------------------------------------------------------------------------------- the trail map
def expedition(f, at):
    for item in ('bread', 'cheese', 'tea'):
        f['inventory'][item] = 60
    cmd(f, 'start_trip', dict(route='flood_meadows', guide=''), at)
    trip = f['trips'][-1]
    cmd(f, 'collect_trip', dict(trip=trip['id']), trip['ready_at'])
    return trip['ready_at'] + 1


def test_the_cartographer_finds_a_map_every_third_expedition_and_keeps_it():
    f = calling(farm(), 'cartographer', R3)
    at = T
    got = []
    for _ in range(6):
        at = expedition(f, at)
        got.append(f['inventory'].get('trail_map', 0))
    assert got == [0, 0, 1, 1, 1, 2]                      # his own trips never spend it: the maps are for neighbours
    plain = farm()
    at = T
    for _ in range(3):
        at = expedition(plain, at)
    assert plain['inventory'].get('trail_map', 0) == 0


def test_a_second_calling_cartographer_keeps_his_maps_too():
    f = calling(farm(), 'breeder', cl.RANKS[4], 'cartographer', R3)
    f['inventory']['trail_map'] = 2
    for item in ('bread', 'cheese', 'tea'):
        f['inventory'][item] = 60
    cmd(f, 'start_trip', dict(route='flood_meadows', guide=''))
    assert 'map' not in f['trips'][-1] and f['inventory']['trail_map'] == 2


def test_the_loom_branch_adds_nothing_to_another_callings_own_good():
    from qw_farm.expansion import craft_bonus
    f = calling(farm(), 'dyer', cl.RANKS[-1], 'builder', R3)
    loom = dict(id='o1', type='loom')
    assert craft_bonus(f, loom, dict(id='j1', recipe='carved_frame', outputs={'carved_frame': 100})) == {}
    plain = next(r for r in RECIPES.values() if r['building'] == 'loom' and not r.get('calling'))
    out = next(iter(plain['outputs']))
    assert craft_bonus(f, loom, dict(id='j2', recipe=plain['id'], outputs={out: 100})).get(out, 0) > 0


def test_a_gifted_map_makes_the_next_trip_a_quarter_shorter_and_comes_back_on_undo():
    plain, mapped = farm(), farm()
    mapped['inventory']['trail_map'] = 1
    for f in (plain, mapped):
        for item in ('bread', 'cheese', 'tea'):
            f['inventory'][item] = 60
        cmd(f, 'start_trip', dict(route='flood_meadows', guide=''))
    a, b = plain['trips'][-1], mapped['trips'][-1]
    assert b['map'] is True and 'map' not in a and mapped['inventory'].get('trail_map', 0) == 0
    assert abs((b['ready_at'] - T) - (a['ready_at'] - T) * .75) <= 1
    text = cmd(mapped, 'abort_trip', dict(trip=b['id']), T + 5)
    assert mapped['inventory']['trail_map'] == 1 and ITEMS['trail_map']['name'] in text
    validate_state(mapped)


# ---------------------------------------------------------------------------------------- grease and carved frames
def test_grease_lasts_a_day_stacks_up_to_a_week_and_any_farm_may_use_a_gift():
    f = farm(30)                                          # no calling at all: it was a gift
    f['inventory']['machine_grease'] = 9
    cmd(f, 'calling_use', dict(item='machine_grease'))
    assert cl.greased(f, T + 86399) and not cl.greased(f, T + 86400)
    for _ in range(6):
        cmd(f, 'calling_use', dict(item='machine_grease'))
    assert f['boons']['grease_until'] == T + 7 * 86400 and f['inventory']['machine_grease'] == 2
    err('grease_full', cmd, f, 'calling_use', dict(item='machine_grease'))
    validate_state(f)


def test_carved_frames_go_on_once_and_show_in_the_projection():
    f = farm()
    err('not_enough', cmd, f, 'calling_use', dict(item='carved_frame'))
    f['inventory']['carved_frame'] = 2
    cmd(f, 'calling_use', dict(item='carved_frame'))
    err('already_done', cmd, f, 'calling_use', dict(item='carved_frame'))
    assert f['inventory']['carved_frame'] == 1 and project(f, f, T)['house_frames'] is True and project(f, f, T)['callings']['frames'] is True
    err('invalid_command', cmd, f, 'calling_use', dict(item='bread'))
    g = farm()
    assert project(g, g, T)['house_frames'] is False


def test_validate_rejects_broken_boons():
    for bad in ([], {'grease_until': '1'}, {'frames': 1}, {'gift': True}):
        f = farm()
        f['boons'] = bad
        with pytest.raises(FarmError):
            validate_state(f)


def test_the_projection_names_the_craft_rank():
    out = cl.public(farm(), T)
    assert out['craft_rank'] == 3 and out['grease_until'] == 0 and out['frames'] is False
