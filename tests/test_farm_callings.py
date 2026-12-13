"""«Призвания» and levels 51-100 (docs/tasks/FARM_CALLINGS.md, stage 1)."""
from copy import deepcopy
from datetime import datetime, timedelta, timezone

import pytest

from qw_farm import callings as cl, economy, feathers, progression
from qw_farm.catalog import LEVELS, FARM_TOP, LEVEL_TOP, CALLINGS, CALLING_CRAFT, full_level, level, income_ref
from qw_farm.domain import FarmError, apply, new_farm, validate_state, project, place
from qw_farm.expansion import upgrade_state, take_job, bonus_outputs

MSK = timezone(timedelta(hours=3))
T = int(datetime(2027, 3, 10, 12, tzinfo=MSK).timestamp())          # spring 2027
SUMMER = int(datetime(2027, 6, 10, 12, tzinfo=MSK).timestamp())
seq = iter(range(1, 100000))
n = [0]


def farm(lv=50, t=T):
    f = upgrade_state(new_farm('00000000-0000-4000-8000-0000000005%02d' % next(seq), 'Ферма', t - 86400 * 30))
    f.update(xp=LEVELS[lv - 1], coins=10 ** 7, starter_credit=0)
    return f


def cmd(f, kind, data, at=T):
    n[0] += 1
    return apply(f, f, kind, data, at, f'cl{n[0]:06d}')


def err(code, fn, *a, **k):
    with pytest.raises(FarmError) as e:
        fn(*a, **k)
    assert e.value.code == code, e.value.code


def with_points(f, main, pts, second=None, second_pts=0):
    f['calling'] = dict(main=main, second=second, points={main: pts * 100, **({second: second_pts * 100} if second else {})}, season=None)
    return f


def free(f, w=1, h=1):
    for y in range(40):
        for x in range(40):
            try:
                place(deepcopy(f), x, y, w, h)
                return x, y
            except FarmError:
                pass
    raise AssertionError('no free cell')


# ------------------------------------------------------------------------------------------------------------ levels
def test_levels_go_to_100_with_a_4_percent_step_and_the_tables_stop_at_50():
    assert len(LEVELS) == LEVEL_TOP == 100 and FARM_TOP == 50
    assert LEVELS[49] == 990100 and LEVELS[50] - LEVELS[49] == 64064
    steps = [LEVELS[i] - LEVELS[i - 1] for i in range(50, 100)]
    assert all(b == a * 104 // 100 for a, b in zip(steps, steps[1:]))
    xp = 1887317                                         # the best sandbox farm on 2026-12-13
    assert full_level(xp) == 61 and level(xp) == 50
    assert income_ref(level(xp)) == income_ref(50)
    assert full_level(LEVELS[-1] * 10) == 100


def test_the_client_sees_the_full_level_and_feathers_go_on_to_100():
    f = farm(73)
    assert project(f, f, T)['level'] == 73
    got = feathers.earned(f)
    assert got['level:70'] == 5 and 'level:75' not in got
    assert sum(1 for k in got if k.startswith('level:')) == 14


def test_undoing_a_build_never_takes_the_xp_below_the_full_level():
    f = farm(61)
    f['xp'] = LEVELS[60] + 3
    assert progression.revoke_xp(f, 100) == 3


# ------------------------------------------------------------------------------------------------------------ choosing
def test_the_choice_opens_at_level_50_and_the_first_one_is_free():
    f = farm(49)
    err('locked', cmd, f, 'calling_choose', dict(id='breeder'))
    f = farm(50)
    err('invalid_command', cmd, f, 'calling_choose', dict(id='wizard'))
    assert 'Селекционер' in cmd(f, 'calling_choose', dict(id='breeder'))
    assert f['calling'] == dict(main='breeder', second=None, points={'breeder': 0}, season=None)
    validate_state(f)
    pub = project(f, f, T)['callings']
    assert pub['open'] and pub['main'] == 'breeder' and pub['change'] and pub['title'] == 'Юный селекционер'


def test_one_change_per_calendar_season_and_points_are_kept():
    f = with_points(farm(), 'breeder', 50_000)
    assert 'Торговец' in cmd(f, 'calling_choose', dict(id='trader'))
    assert f['calling']['main'] == 'trader' and f['calling']['points']['breeder'] == 5_000_000
    err('season_used', cmd, f, 'calling_choose', dict(id='breeder'))
    assert project(f, f, T)['callings']['change'] is False
    cmd(f, 'calling_choose', dict(id='breeder'), SUMMER)           # a new season
    assert f['calling']['main'] == 'breeder' and cl.points(f, 'breeder') == 50_000


def test_the_second_calling_opens_at_rank_5_and_swaps_with_the_main():
    f = with_points(farm(), 'dyer', cl.RANKS[3])
    err('locked', cmd, f, 'calling_second', dict(id='breeder'))
    f['calling']['points']['dyer'] = cl.RANKS[4] * 100
    err('same_calling', cmd, f, 'calling_second', dict(id='dyer'))
    cmd(f, 'calling_second', dict(id='breeder'))                   # the first second is free
    assert f['calling']['second'] == 'breeder' and f['calling']['season'] is None
    f['calling']['points']['breeder'] = cl.RANKS[4] * 100
    cmd(f, 'calling_choose', dict(id='breeder'))                   # a swap uses the season's change
    assert (f['calling']['main'], f['calling']['second']) == ('breeder', 'dyer')
    err('season_used', cmd, f, 'calling_second', dict(id='trader'), T)


def test_validate_rejects_a_broken_calling():
    f = with_points(farm(), 'breeder', 10)
    for broken in (dict(main='x', second=None, points={'x': 0}, season=None),
                   dict(main='breeder', second='breeder', points={'breeder': 0}, season=None),
                   dict(main='breeder', second=None, points={'breeder': -1}, season=None),
                   dict(main='breeder', second=None, points={}, season=None)):
        f['calling'] = broken
        err('invalid_state', validate_state, f)


# ------------------------------------------------------------------------------------------------------------ points
def test_points_come_from_the_own_branch_only_and_the_second_earns_half():
    f = with_points(farm(), 'breeder', 0, 'dyer', 0)
    progression.grant_xp(f, 100, 'harvest', T, False)
    progression.grant_xp(f, 100, 'craft', T, False, tag='dyeworks')
    progression.grant_xp(f, 100, 'craft', T, False, tag='kitchen')    # innkeeper: not chosen
    progression.grant_xp(f, 100, 'quest', T, False)                   # no branch
    assert f['calling']['points'] == {'breeder': 100 * cl.MUL['breeder'], 'dyer': 100 * cl.MUL['dyer'] // 2}


def test_branches_cover_every_calling():
    assert {cl.branch_of(*a) for a in [('harvest',), ('animal',), ('field',), ('trip',), ('order', 'land'), ('order',),
                                         ('contract',), ('caravan',)]} | set(CALLING_CRAFT.values()) | {'builder'} \
        == {c['id'] for c in CALLINGS}


def test_ranks_titles_and_stars():
    assert [cl.rank(p) for p in (0, 29_999, 30_000, 279_999, 280_000, 1_850_000)] == [1, 1, 2, 4, 5, 10]
    assert [cl.title('breeder', r) for r in (1, 3, 4, 7, 10)] == ['Юный селекционер', 'Юный селекционер', 'Селекционер',
                                                                   'Мастер сортов', 'Академик полей']
    assert cl.stars(1_850_000 + 399_999) == 0 and cl.stars(1_850_000 + 800_000) == 2
    f = with_points(farm(), 'trader', 1_850_000 + 800_000)
    assert cl.farm_title(f) == 'Купец первой гильдии ★2'
    assert cl.upkeep_pct(f) == 4
    with_points(f, 'trader', 1_850_000 + 400_000 * 9)
    assert cl.upkeep_pct(f) == 10


def test_a_new_rank_writes_the_journal_and_earns_feathers():
    f = with_points(farm(), 'breeder', cl.RANKS[1] - 1)
    progression.grant_xp(f, 10, 'harvest', T, False)
    assert 'ранг 2' in f['events'][0]['text']
    assert feathers.earned(f)['calling:breeder:2'] == 5 and 'calling:breeder:3' not in feathers.earned(f)
    assert feathers.title('calling:breeder:2') == 'Селекционер: ранг 2'


# ------------------------------------------------------------------------------------------------------------ bonuses
def test_extra_output_is_the_bonus_on_average_and_never_rerolls():
    f = with_points(farm(), 'dyer', cl.RANKS[9])           # rank 10: +10 %
    assert cl.bonus_pm(f, 'dyer') == 100
    got = sum(cl.extra(f, 'dyer', {'yarn': 3}, f'k{i}').get('yarn', 0) for i in range(2000))
    assert 540 <= got <= 660                                # 2000 jobs × 3 × 10 % = 600
    assert cl.extra(f, 'dyer', {'yarn': 3}, 'same') == cl.extra(f, 'dyer', {'yarn': 3}, 'same')
    assert cl.extra(f, 'dyer', {'yarn': 30}, 'x')['yarn'] == 3
    assert cl.extra(f, 'breeder', {'wheat': 30}, 'x') == {}
    with_points(f, 'breeder', 0, 'dyer', cl.RANKS[9])
    assert cl.bonus_pm(f, 'dyer') == 50                     # the second gets half


def test_a_workshop_of_the_branch_pays_the_extra_into_the_store():
    f = with_points(farm(), 'innkeeper', cl.RANKS[9])
    obj = dict(id='o1', type='bakery', jobs=[], revision=0)
    jobs = [dict(id=f'j{i}', recipe='bread', outputs={'bread': 10}, xp=5, ready_at=0) for i in range(3)]
    obj['jobs'] = list(jobs)
    before = f['inventory'].get('bread', 0)
    for j in jobs:
        take_job(f, obj, j, T)
    assert f['inventory']['bread'] == before + 33          # 10 % of 10, three times
    assert f['calling']['points']['innkeeper'] > cl.RANKS[9] * 100


def test_the_traders_orders_pay_more():
    plain, trader = farm(), with_points(farm(), 'trader', cl.RANKS[9])
    gains = []
    for f in (plain, trader):
        order = f['orders'][0]
        for item, q in order['needs'].items():
            f['inventory'][item] = f['inventory'].get(item, 0) + q
        coins = f['coins']
        cmd(f, 'order', dict(order=order['id']))
        gains.append(f['coins'] - coins)
    assert gains[1] == gains[0] + gains[0] * 100 // 1000 or gains[1] > gains[0]


def test_the_cartographers_trips_are_shorter():
    f = with_points(farm(), 'cartographer', cl.RANKS[9])
    assert cl.trip_seconds(f, 10_000) == 9_000
    assert cl.trip_seconds(farm(), 10_000) == 10_000


def test_the_builder_gets_a_discount_and_cannot_farm_points_by_taking_a_building_back():
    f = with_points(farm(), 'builder', cl.RANKS[9])
    x, y = free(f)
    coins, pts = f['coins'], f['calling']['points']['builder']
    text = cmd(f, 'build', dict(type='dc_flowercart', x=x, y=y))
    obj = f['objects'][-1]
    assert 'Скидка строителя: +260 монет' in text and coins - f['coins'] == 2340 and obj['paid'] == 2340
    assert f['calling']['points']['builder'] - pts == obj['calling_pts'] > 0
    cmd(f, 'demolish', dict(object=obj['id'], revision=obj['revision']))   # inside the first minute: everything back
    assert f['coins'] == coins and f['calling']['points']['builder'] == pts


def test_mastery_stars_cut_the_upkeep():
    f = farm()
    base = economy.upkeep(f, T)
    with_points(f, 'breeder', cl.RANKS[9] + cl.STAR * 3)
    assert economy.upkeep(f, T) == base * 94 // 100


def test_a_visitor_sees_the_title_but_not_the_points():
    owner = with_points(farm(), 'rancher', cl.RANKS[6])
    guest = farm()
    owner['settings']['visibility'] = 'public'
    view = project(owner, guest, T)
    assert view['calling_title'] == 'Мастер пород' and 'callings' not in view and 'calling' not in view
