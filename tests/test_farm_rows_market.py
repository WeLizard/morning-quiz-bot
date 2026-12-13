"""The residents' stalls on the market rows (owner's choice 2026-12-13, option 1): every good of a theme the farm could
make by its level, two catalog prices (the «товар дня» one and a half, −10% for a helper of the rows), up to ten pieces
of each good a Moscow day."""
import math

import pytest

from qw_farm import rows_market as R
from qw_farm.catalog import ITEMS, LEVELS, RECIPES, BUILDINGS, BARN_SELL_BONUS
from qw_farm.domain import FarmError, apply, project, validate_state
from qw_farm.progression import moscow_day
from tests.test_farm_automation_r7 import T0, farm

DAY = 86400


def state(level=20, coins=100000, tier=0, rows=True):
    s = farm(coins=coins, xp=LEVELS[level - 1])
    s['inventory'] = {}
    if rows:
        s['village_bonus'] = dict(open=['stalls'], tiers=dict(stalls=tier))
    return s


def run(s, kind, data, at=T0):
    return apply(s, s, kind, data, at, f'{kind}-{at}-{len(s["events"])}-{data}')


def code(s, kind, data, at=T0, other=None):
    with pytest.raises(FarmError) as caught:
        apply(s, other or s, kind, data, at, f'x-{at}-{data}')
    return caught.value.code


def plain(s, at=T0):
    """A good on sale today that is not the «товар дня» of its stall."""
    goods, picks = R.stock(s), R.deals(s, moscow_day(at))
    for stall, items in goods.items():
        for item in items:
            if picks.get(stall) != item:
                return item
    raise AssertionError('no plain good')


def test_the_rows_sell_nothing_before_they_are_built():
    s = state(rows=False)
    assert code(s, 'rows_buy', {'item': 'wheat', 'qty': 1}) == 'rows_closed'
    assert 'rows_market' not in project(s, s, T0)
    assert R.public(s, T0) is None


def test_every_stall_has_goods_and_never_sells_bound_or_special_things():
    assert set(R.STALL_OF.values()) <= set(R.STALL_IDS)
    for item in R.STALL_OF:
        spec = ITEMS[item]
        assert not spec.get('bound') and not spec.get('exotic') and spec['kind'] in R.KINDS, item
    s = state(level=30)
    goods = R.stock(s)
    assert all(goods[stall] for stall in R.STALL_IDS), {k: len(v) for k, v in goods.items()}
    assert sum(map(len, goods.values())) >= 150                 # «очень большой выбор»
    assert 'wheat' in goods['igor'] and 'milk' in goods['kaya'] and 'bread' in goods['agata'] and 'wood' in goods['krot']


def test_the_choice_grows_with_the_level_and_stays_within_reach():
    low, high = R.stock(state(level=5)), R.stock(state(level=30))
    for stall in R.STALL_IDS:
        assert set(low[stall]) <= set(high[stall])
    assert sum(map(len, high.values())) > sum(map(len, low.values()))
    # a workshop of a higher level: its goods are not sold to a level 5 farm
    late = next(r for r in RECIPES.values() if r['building'] == 'confectionery')
    item = next(iter(late['outputs']))
    assert BUILDINGS['confectionery']['level'] > 5 and item not in {i for v in low.values() for i in v}
    assert code(state(level=5), 'rows_buy', {'item': item, 'qty': 1}) == 'rows_item'


def test_a_purchase_costs_two_prices_and_lands_in_the_warehouse():
    s = state()
    item = plain(s)
    coins = s['coins']
    text = run(s, 'rows_buy', {'item': item, 'qty': 3})
    paid = 3 * 2 * ITEMS[item]['price']
    assert s['coins'] == coins - paid
    assert s['inventory'][item] == 3
    assert s['rows_market'] == dict(day=moscow_day(T0), bought={item: 3})
    assert text == f'Куплено: {ITEMS[item]["name"]} ×3 за {paid} монет. Сегодня можно взять ещё 7 шт.'
    validate_state(s)


def test_the_good_of_the_day_and_the_helper_discount():
    s = state(tier=1)
    stall, item = next(iter(R.deals(s, moscow_day(T0)).items()))
    base = ITEMS[item]['price']
    coins = s['coins']
    run(s, 'rows_buy', {'item': item, 'qty': 2})
    assert s['coins'] == coins - 2 * max(1, math.ceil(base * 150 * 90 / 10000))
    other = plain(s)
    assert R.price(s, other) == max(1, math.ceil(ITEMS[other]['price'] * 200 * 90 / 10000))
    # the same stall shows the same good of the day all day, another day may pick another one
    assert R.deals(s, moscow_day(T0))[stall] == item


def test_ten_pieces_a_day_and_a_new_moscow_day():
    s = state()
    item = plain(s)
    run(s, 'rows_buy', {'item': item, 'qty': 6})
    assert code(s, 'rows_buy', {'item': item, 'qty': 5}) == 'rows_left'
    run(s, 'rows_buy', {'item': item, 'qty': 4})
    assert code(s, 'rows_buy', {'item': item, 'qty': 1}) == 'rows_sold_out'
    assert code(s, 'rows_buy', {'item': item, 'qty': 11}) != 'rows_sold_out'   # more than the cap is never valid
    tomorrow = T0 + DAY
    run(s, 'rows_buy', {'item': item, 'qty': 10}, tomorrow)
    assert s['rows_market'] == dict(day=moscow_day(tomorrow), bought={item: 10})
    validate_state(s)


def test_no_coins_no_goods_and_only_the_owner_buys():
    s = state(coins=1)
    item = plain(s)
    assert code(s, 'rows_buy', {'item': item, 'qty': 1}) == 'insufficient_coins'
    assert s['inventory'] == {} and 'rows_market' not in s
    rich = state()
    neighbour = state()
    neighbour['id'] = '00000000-0000-4000-8000-0000000000aa'
    assert code(rich, 'rows_buy', {'item': item, 'qty': 1}, other=neighbour) == 'not_owner'


def test_buying_never_pays_back_at_the_warehouse():
    s = state(level=45, tier=1)
    best_sale = 100 + max(BARN_SELL_BONUS.values())
    for stall, items in R.stock(s).items():
        for item in items:
            cheapest = R.price(s, item, deal=True)
            assert cheapest * 100 >= ITEMS[item]['price'] * best_sale, item


def test_the_projection_lists_six_stalls_with_today_left():
    s = state()
    item = plain(s)
    run(s, 'rows_buy', {'item': item, 'qty': 4})
    view = project(s, s, T0)['rows_market']
    assert [x['id'] for x in view['stalls']] == list(R.STALL_IDS)
    assert view['daily'] == R.DAILY and view['discount'] == 0
    rows = {row[0]: row for x in view['stalls'] for row in x['items']}
    assert rows[item] == [item, R.price(s, item), R.DAILY - 4]
    stranger = state()
    stranger['id'] = '00000000-0000-4000-8000-0000000000bb'
    s['settings']['visibility'] = 'public'
    assert 'rows_market' not in project(s, stranger, T0)     # a visitor never sees the owner's stalls and purchases


@pytest.mark.parametrize('bad', [
    {'day': 1},
    {'day': 1, 'bought': {'wheat': 11}},
    {'day': 1, 'bought': {'nope': 1}},
    {'day': '1', 'bought': {}},
])
def test_validate_rejects_a_broken_state(bad):
    s = state()
    s['rows_market'] = bad
    with pytest.raises(FarmError):
        validate_state(s)
