"""Finds around the farm and the wild duck (owner's choice 2026-12-12, option 1): daily counts per kind, one spot once a
day, finds that go into existing chains, the duck's feather once a day and the ducklings after seven feedings."""
import pytest

from qw_farm import finds
from qw_farm.construction import STONE_FOR_WOOD
from qw_farm.catalog import FISHING_LEVEL, LEVELS, ITEMS, RECIPES
from qw_farm.domain import FarmError, apply, project, validate_state
from qw_farm.progression import moscow_day
from tests.test_farm_automation_r7 import T0, farm

DAY = 86400


def state(level=FISHING_LEVEL, **inv):
    s = farm(coins=100, xp=LEVELS[level - 1])
    s['inventory'] = dict(inv)
    return s


def run(s, kind, data, at=T0):
    return apply(s, s, kind, data, at, f'{kind}-{at}-{len(s["events"])}-{data}')


def code(s, kind, data, at=T0):
    with pytest.raises(FarmError) as caught:
        run(s, kind, data, at)
    return caught.value.code


def test_every_find_feeds_an_existing_chain():
    # recipes, a resident's wish (a bouquet for Агата) and the village building, where stone counts for wood
    used = {k for r in RECIPES.values() for k in r['inputs']} | {'bouquet'} | set(STONE_FOR_WOOD)
    s = state()
    for kind in finds.DAILY:
        for i in range(40):
            items, coins = finds.reward(s, f'{kind}:{i}:{-i}', moscow_day(T0))
            assert items or coins == finds.COIN
            for item in items:
                assert item in ITEMS and item in used, item


def test_forage_grants_the_find_counts_and_never_repeats_a_spot():
    s = state()
    coins = s['coins']
    items, extra = finds.reward(s, 'tree:3:-2', moscow_day(T0))
    text = run(s, 'forage', {'spot': 'tree:3:-2'})
    assert text.startswith('Под деревом')
    for k, q in items.items():
        assert s['inventory'][k] == q
    assert s['coins'] == coins + extra
    assert s['finds'] == dict(day=moscow_day(T0), taken=['tree:3:-2'], total=1)
    assert code(s, 'forage', {'spot': 'tree:3:-2'}) == 'found_today'
    validate_state(s)


def test_daily_count_per_kind_and_a_new_moscow_day():
    s = state()
    for i in range(finds.DAILY['bush']):
        run(s, 'forage', {'spot': f'bush:{i}:9'})
    assert code(s, 'forage', {'spot': 'bush:7:9'}) == 'finds_done'
    run(s, 'forage', {'spot': 'flowers:1:9'})          # other kinds keep their own count
    run(s, 'forage', {'spot': 'bush:0:9'}, T0 + DAY)  # the next day the same spot gives again
    assert s['finds']['taken'] == ['bush:0:9'] and s['finds']['total'] == 4
    assert sum(finds.DAILY.values()) == 10


def test_forged_spots_are_refused():
    s = state()
    for spot in ('tree', 'tree:1', 'house:1:1', 'tree:1:1:1', 'tree:abc:1', 'tree:1234:1', 7, None, 'tree:1:1 '):
        assert code(s, 'forage', {'spot': spot}) == 'invalid_spot'
    assert 'finds' not in s or s['finds']['taken'] == []


def test_the_same_spot_and_day_always_give_the_same():
    s = state()
    day = moscow_day(T0)
    assert all(finds.reward(s, f'rock:{i}:2', day) == finds.reward(s, f'rock:{i}:2', day) for i in range(30))
    rolls = {str(finds.reward(s, f'rock:{i}:2', day)) for i in range(60)}
    assert len(rolls) == 2                            # a stone: an old coin or a rubble stone


def test_duck_eats_bread_or_grain_once_a_day_and_leaves_a_feather():
    s = state(bread=2, wheat=10)
    text = run(s, 'feed_duck', {'food': 'bread'})
    assert s['inventory'] == {'bread': 1, 'wheat': 10, 'feather': 1}
    assert 'перо' in text
    assert code(s, 'feed_duck', {'food': 'wheat'}) == 'duck_full'
    run(s, 'feed_duck', {'food': 'wheat'}, T0 + DAY)
    assert s['inventory']['wheat'] == 10 - finds.FOOD['wheat'] and s['inventory']['feather'] == 2
    assert code(s, 'feed_duck', {'food': 'cake'}, T0 + 2 * DAY) == 'invalid_food'
    validate_state(s)


def test_duck_needs_food_and_the_lake_level():
    assert code(state(), 'feed_duck', {'food': 'bread'}) == 'missing_goods'
    assert code(state(level=FISHING_LEVEL - 1, bread=3), 'feed_duck', {'food': 'bread'}) == 'locked'


def test_ducklings_after_seven_feedings():
    s = state(bread=20)
    for d in range(finds.DUCKLINGS_AFTER - 1):
        run(s, 'feed_duck', {'food': 'bread'}, T0 + d * DAY)
        assert not finds.public(s, T0 + d * DAY)['duck']['ducklings']
    text = run(s, 'feed_duck', {'food': 'bread'}, T0 + 6 * DAY)
    assert 'утята' in text
    view = finds.public(s, T0 + 6 * DAY)['duck']
    assert view['ducklings'] and view['to_ducklings'] == 0 and view['fed_today']


def test_owner_view_shows_today_and_visitors_see_nothing():
    s = state(bread=1)
    run(s, 'forage', {'spot': 'flowers:2:-3'})
    run(s, 'feed_duck', {'food': 'bread'})
    own = project(s, s, T0)['finds']
    assert own['taken'] == ['flowers:2:-3'] and own['daily'] == finds.DAILY and own['duck']['fed_today']
    assert project(s, s, T0 + DAY)['finds']['taken'] == []
    other = farm(coins=100)
    other['id'] = 'visitor'
    s['settings']['visibility'] = 'public'
    assert 'finds' not in project(s, other, T0)


def test_finds_are_the_owners_own():
    s, other = state(), farm(coins=100)
    other['id'] = 'visitor'
    with pytest.raises(FarmError) as caught:
        apply(other, s, 'forage', {'spot': 'tree:1:1'}, T0, 'x')
    assert caught.value.code == 'not_owner'
