"""«Неделя Филиныча» (owner's decisions 2026-12-12): one farm gift per Moscow day, a missed day never resets the week,
day 7 is the chest, and the statue counts all claimed days (30 / 100 / 200 / 365), not a streak."""
import pytest

from qw_farm import login_week as lw
from qw_farm.catalog import EXOTIC_CROPS, LEVELS, income_ref
from qw_farm.construction import merge_effect_state
from qw_farm.domain import FarmError, apply, project, validate_state
from qw_farm.progression import moscow_day
from tests.test_farm_automation_r7 import T0, farm

DAY = 86400


def state(level=5):
    s = farm(coins=100, xp=LEVELS[level - 1])
    s['inventory'] = {}
    return s


def claim(s, at=T0):
    return apply(s, s, 'claim_login', {}, at, f'claim-{at}-{len(s["events"])}')


def code(s, at=T0):
    with pytest.raises(FarmError) as caught:
        claim(s, at)
    return caught.value.code


def test_first_gift_is_a_seed_pack_of_the_best_open_foreign_crop():
    s = state(level=7)
    text = claim(s)
    best = max((c for c in EXOTIC_CROPS.values() if c['level'] <= 7), key=lambda c: c['level'])
    assert s['inventory'][best['seed']] == lw.SEED_PACK
    assert text == f'Неделя Филиныча, день 1 — заморские семена: {best["name"].lower()} ×3.'
    assert s['login_week'] == dict(day=moscow_day(T0), total=1)
    validate_state(s)


def test_below_the_first_foreign_crop_day_one_pays_coins():
    s = state(level=1)
    claim(s)
    assert s['coins'] == 100 + income_ref(1) * 4 // 100
    assert not any(k.startswith('seed_') for k in s['inventory'])


def test_one_gift_per_moscow_day_and_the_next_day_opens_at_moscow_midnight():
    s = state()
    claim(s)
    assert code(s, T0 + 60) == 'claimed_today'
    midnight = (moscow_day(T0) + 1) * DAY - 3 * 3600   # 00:00 Moscow time in UTC seconds
    assert code(s, midnight - 1) == 'claimed_today'
    assert claim(s, midnight).startswith('Неделя Филиныча, день 2 —')


def test_a_missed_day_never_resets_the_week():
    s = state()
    claim(s)
    claim(s, T0 + 5 * DAY)   # four days away: the next gift is still day 2
    assert s['inventory']['wildberry'] == lw.FOREST['wildberry'] and s['inventory']['hazelnut'] == lw.FOREST['hazelnut']
    assert s['login_week']['total'] == 2


def test_a_whole_week_ends_with_the_chest_and_starts_again():
    s = state(level=12)
    ref = income_ref(12)
    for d in range(6):
        claim(s, T0 + d * DAY)
    assert s['market']['decor_credits'] == [lw.DECOR[0]]
    assert s['inventory']['feather'] == 2
    coins = s['coins']
    text = claim(s, T0 + 6 * DAY)
    assert text.startswith('Неделя Филиныча, день 7 —')
    assert s['coins'] == coins + ref * 10 // 100
    assert s['inventory']['honey'] == 1 and s['inventory']['jam'] == 1
    assert claim(s, T0 + 7 * DAY).startswith('Неделя Филиныча, день 1 —')
    for d in range(8, 11):
        claim(s, T0 + d * DAY)
    assert s['market']['decor_credits'] == [lw.DECOR[0], lw.DECOR[1]]   # a new piece each week
    validate_state(s)


def test_full_free_decor_turns_into_coins():
    s = state()
    s['login_week'] = dict(day=-1, total=3)
    s.setdefault('market', {})['decor_credits'] = ['bench'] * 5
    coins = s['coins']
    claim(s)
    assert s['market']['decor_credits'] == ['bench'] * 5
    assert s['coins'] == coins + income_ref(5) * 4 // 100


def test_the_statue_counts_all_days_and_announces_each_tier():
    s = state()
    s['login_week'] = dict(day=-1, total=29)
    text = claim(s)
    assert '30 дней на ферме — Табличка Филиныча!' in text
    view = lw.public(s, T0)['statue']
    assert view == dict(tier='plaque', name='Табличка Филиныча', next=100, goal='бронзовой статуи', left=70)
    assert lw.statue(365)[:2] == ('gold', 'Золотой Филиныч') and lw.statue(1000)[2] is None


def test_card_shows_the_current_week_and_todays_state():
    s = state()
    view = lw.public(s, T0)
    assert view['today'] is False and view['next_day'] == 1 and view['total'] == 0
    assert [g['day'] for g in view['gifts']] == list(range(1, 8)) and not any(g['taken'] for g in view['gifts'])
    claim(s)
    view = lw.public(s, T0)
    assert view['today'] is True and view['next_day'] is None
    assert [g['taken'] for g in view['gifts']] == [True] + [False] * 6
    s['login_week'] = dict(day=moscow_day(T0), total=7)   # day 7 claimed today: the finished week stays on the card
    assert all(g['taken'] for g in lw.public(s, T0)['gifts'])
    assert not any(g['taken'] for g in lw.public(s, T0 + DAY)['gifts'])


def test_the_owner_sees_the_week_and_a_visitor_does_not():
    s, guest = state(), state()
    guest['id'] = 'guest-farm'
    s['settings']['visibility'] = 'public'
    assert project(s, s, T0)['login_week']['next_day'] == 1
    assert 'login_week' not in project(s, guest, T0)


def test_merge_keeps_the_larger_count_and_the_later_day():
    main, other = state(), state()
    main['login_week'] = dict(day=moscow_day(T0), total=10)
    other['login_week'] = dict(day=moscow_day(T0) - 1, total=40)
    merge_effect_state(main, other, T0)
    assert main['login_week'] == dict(day=moscow_day(T0), total=40)
    assert code(main) == 'claimed_today'


def test_broken_state_is_rejected():
    s = state()
    s['login_week'] = dict(day=0, total=-1)
    with pytest.raises(FarmError):
        validate_state(s)


def build_statue(s, x=3, y=3):
    return apply(s, s, 'build', dict(type='owl_statue', x=x, y=y), T0, f'statue-{x}-{y}-{len(s["events"])}')


def test_the_statue_opens_at_thirty_days_and_stands_once_for_free():
    s = state()
    s['login_week'] = dict(day=-1, total=29)
    with pytest.raises(FarmError) as caught:
        build_statue(s)
    assert caught.value.code == 'statue_locked'
    text = claim(s)
    assert 'Статуя ждёт тебя в «Каталоге», в разделе «Декор».' in text
    coins = s['coins']
    build_statue(s)
    assert s['coins'] == coins and [o['type'] for o in s['objects']].count('owl_statue') == 1
    with pytest.raises(FarmError) as caught:
        build_statue(s, 5, 5)
    assert caught.value.code == 'statue_placed'
    validate_state(s)


def test_owner_and_visitor_see_the_tier_the_days_have_reached():
    s, guest = state(), state()
    guest['id'] = 'guest-farm'
    s['settings']['visibility'] = 'public'
    s['login_week'] = dict(day=-1, total=30)
    build_statue(s)
    for total, tier in ((30, 'plaque'), (100, 'bronze'), (200, 'silver'), (365, 'gold')):
        s['login_week']['total'] = total
        for viewer in (s, guest):
            statue = next(o for o in project(s, viewer, T0)['objects'] if o['type'] == 'owl_statue')
            assert statue['tier'] == tier
    assert 'tier' not in next(o for o in s['objects'] if o['type'] == 'owl_statue')   # stored farm stays clean
