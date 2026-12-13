"""«События земель»: the festival chains of the far lands' residents, the festival decor and the ×1,5 haul
(FARM_DYEWORKS_AND_ENDGAME.md §4а.9, part 5)."""
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from qw_farm import land_fests as lf, land_guides as lg, expeditions, farm_rewards, festivals, market
from qw_farm.catalog import LEVELS, BUILDINGS, ROUTES
from qw_farm.domain import FarmError, apply, new_farm, validate_state, project
from qw_farm.expansion import upgrade_state
from qw_farm.integration import dev_clock

MSK = timezone(timedelta(hours=3))
KUPALA = int(datetime(2027, 7, 6, 12, tzinfo=MSK).timestamp())          # Иван Купала 2027: 5-8 July
AFTER = int(datetime(2027, 7, 9, 12, tzinfo=MSK).timestamp())
KUPALA_NEXT = int(datetime(2028, 7, 6, 12, tzinfo=MSK).timestamp())
OFF = int(datetime(2027, 6, 1, 12, tzinfo=MSK).timestamp())               # no festival of a far land
seq = iter(range(1, 100000))
n = [0]


def farm(lv=40, t=KUPALA):
    f = upgrade_state(new_farm('00000000-0000-4000-8000-0000000004%02d' % next(seq), 'Ферма', t - 86400 * 30))
    f.update(xp=LEVELS[lv - 1], coins=10 ** 7, starter_credit=0)
    for item, q in dict(bread=900, tea=200, wood=900, cut_stone=90, woad=200, herbs=100, honey=900, flax=900).items():
        f['inventory'][item] = q
    f.setdefault('expeditions', expeditions.blank())['trips']['flood_meadows'] = 1        # the resident is met
    return f


def cmd(f, kind, data, at=KUPALA):
    n[0] += 1
    return apply(f, f, kind, data, at, f'lf{n[0]:06d}')


def err(code, fn, *a, **k):
    with pytest.raises(FarmError) as e:
        fn(*a, **k)
    assert e.value.code == code, e.value.code


def camp(f, at=KUPALA):
    cmd(f, 'land_camp', dict(land='flood_meadows'), at)
    cmd(f, 'land_camp', dict(land='flood_meadows'), at)


def hand(f, at=KUPALA):
    t = lf.public(f, at)['now']
    f['inventory'][t['task']['item']] = f['inventory'].get(t['task']['item'], 0) + t['task']['qty']
    return cmd(f, 'land_fest', dict(land='flood_meadows', step=t['step'], item=t['task']['item']), at)


def work(f, at=KUPALA):
    cmd(f, 'start_trip', dict(route='meadow_weaving', guide=''), at)
    trip = f['trips'][-1]
    cmd(f, 'collect_trip', dict(trip=trip['id']), trip['ready_at'])
    return trip['ready_at']


def free(f):
    """The first free 1×1 cell of the farm."""
    from copy import deepcopy
    from qw_farm.domain import place
    for y in range(20):
        for x in range(20):
            try:
                place(deepcopy(f), x, y, 1, 1)
                return x, y
            except FarmError:
                pass
    raise AssertionError('no free cell')


def chain(f, at=KUPALA):
    hand(f, at)
    t = work(f, at)
    hand(f, t)
    return t


def test_every_land_has_a_festival_of_the_calendar_and_drawn_decor():
    art = (Path(__file__).resolve().parents[1] / 'qw_farm' / 'static' / 'land_fest_art.js').read_text(encoding='utf-8')
    assert set(lf.FESTS) == set(lg.GUIDES) and len(set(lf.FESTS.values())) == len(lf.FESTS)
    for land, fid in lf.FESTS.items():
        assert fid in festivals.FESTIVALS and land in lf.TEXTS
        gift = lf.GIFTS[land]
        assert BUILDINGS[gift]['land_fest'] and BUILDINGS[gift]['cost'] == 0 and f'{gift}(s, p)' in art
        assert gift not in farm_rewards.ALLOWED_DECOR


def test_outside_the_festival_nothing_goes():
    f = farm(t=OFF)
    camp(f, OFF)
    assert lf.public(f, OFF)['now'] is None
    err('fest_over', cmd, f, 'land_fest', dict(land='flood_meadows', step=0, item='bread'), OFF)


def test_without_the_camp_the_resident_only_invites():
    f = farm()
    now = lf.public(f, KUPALA)['now']
    assert now['land'] == 'flood_meadows' and now['fest'] == 'Иван Купала' and not now['camp'] and now['step'] == 0
    err('camp_needed', cmd, f, 'land_fest', dict(land='flood_meadows', step=0, item=now['task']['item']))


def test_the_task_is_fixed_and_the_two_handings_ask_different_goods():
    f = farm()
    camp(f)
    a, b = lf.task(f, 'flood_meadows', 'kupala-2027', 0), lf.task(f, 'flood_meadows', 'kupala-2027', 0)
    assert a == b
    o = lg.order_of(f, 'flood_meadows', lg.day_of(KUPALA))
    assert lf.task(f, 'flood_meadows', 'kupala-2027', 0)['qty'] % lf.QTY_MUL == 0
    assert a['item'] != lf.task(f, 'flood_meadows', 'kupala-2027', 2)['item']
    assert o['qty'] * lf.QTY_MUL >= lf.QTY_MUL


def test_the_chain_in_order_gives_the_gift_once_and_pays_like_orders():
    f = farm()
    camp(f)
    coins, rep = f['coins'], f['land_guides']['flood_meadows']['rep']
    t0 = lf.public(f, KUPALA)['now']['task']
    hand(f)
    assert f['coins'] == coins + t0['coins'] and f['land_guides']['flood_meadows']['rep'] == rep   # no friendship point
    assert lf.public(f, KUPALA)['now']['step'] == 1
    err('stale_fest', cmd, f, 'land_fest', dict(land='flood_meadows', step=1, item='bread'))
    t = work(f)
    assert lf.public(f, t)['now']['step'] == 2
    text = hand(f, t)
    now = lf.public(f, t)
    assert now['now']['step'] == 3 and now['now']['owned'] and now['now']['boost'] == 50 and 'lf_wreath' in now['gifts']
    assert 'Купальский венок на шесте' in text and '×1,5' in text
    v = project(f, f, t)
    assert v['land_fests']['gifts'] == ['lf_wreath']
    coins = f['coins']
    x, y = free(f)
    cmd(f, 'build', dict(type='lf_wreath', x=x, y=y), t)
    assert f['coins'] == coins
    err('land_fest_placed', cmd, f, 'build', dict(type='lf_wreath', **dict(zip('xy', free(f)))), t)


def test_the_gift_cannot_be_built_before_the_chain():
    f = farm()
    err('land_fest_locked', cmd, f, 'build', dict(type='lf_wreath', x=0, y=0))


def test_a_work_before_the_first_handing_does_not_count():
    f = farm()
    camp(f)
    work(f)
    assert lf.public(f, KUPALA)['now']['step'] == 0


def test_the_haul_is_half_again_until_the_festival_ends():
    f = farm()
    camp(f)
    t = chain(f)
    base = ROUTES['meadow_weaving']['outputs']
    out = lg.boost(f, ROUTES['meadow_weaving'], dict(base), 'seed', t)
    assert all(out[k] >= q * 3 // 2 for k, q in base.items())
    assert lg.boost(f, ROUTES['meadow_weaving'], dict(base), 'seed', AFTER) == base       # the festival is over
    assert lg.boost(f, ROUTES['steppe_kurgan'], dict(ROUTES['steppe_kurgan']['outputs']), 'x', t) == ROUTES['steppe_kurgan']['outputs']
    # with the friendship bonus the two multiply: (1 + 25 %) × 1,5 on average
    f['land_guides']['flood_meadows']['rep'] = 30
    got = [lg.boost(f, ROUTES['meadow_weaving'], dict(base), f's{i}', t)['woad'] for i in range(400)]
    assert abs(sum(got) / len(got) - base['woad'] * 1.875) < .1


def test_next_year_the_chain_opens_again_and_pays_coins_instead_of_the_gift():
    f = farm()
    camp(f)
    chain(f)
    assert lf.public(f, KUPALA_NEXT)['now']['step'] == 0 and lf.public(f, KUPALA_NEXT)['now']['owned']
    hand(f, KUPALA_NEXT)
    t = work(f, KUPALA_NEXT)
    coins = f['coins']
    task = lf.public(f, t)['now']['task']
    text = hand(f, t)
    assert f['coins'] > coins + task['coins'] and 'монет к столу' in text
    assert lf.gifts(f) == ['lf_wreath']


def test_validate_rejects_a_broken_chain():
    f = farm()
    f['land_fests'] = {'flood_meadows': dict(key='kupala-2027', step=4, gift=False)}
    err('invalid_state', validate_state, f)
    f['land_fests'] = {'nowhere': dict(key='kupala-2027', step=0, gift=False)}
    err('invalid_state', validate_state, f)


def test_extra_income_with_the_festival_stays_below_a_quarter():
    for lv in (30, 32, 34, 36, 38, 40, 45, 50):
        extra = market.max_extra_daily(lv)
        total = extra['total'] + lg.max_extra_daily(lv) + lf.max_extra_daily(lv)
        assert total / extra['reference'] <= .25, (lv, total, extra['reference'])


def test_the_dev_clock_moves_only_inside_the_dev_container():
    base = lambda: KUPALA
    env = dict(QW_FARM_DEV_DATE='2027-11-25', MQB_DEV_CONTAINER='1')
    assert dev_clock(base, env, docker=False) is base
    assert dev_clock(base, dict(env, MQB_DEV_CONTAINER=''), docker=True) is base
    assert dev_clock(base, dict(MQB_DEV_CONTAINER='1'), docker=True) is base
    moved = dev_clock(base, env, docker=True)()
    assert festivals.current(moved)['id'] == 'posidelki' and (moved - KUPALA) % 86400 == 0
