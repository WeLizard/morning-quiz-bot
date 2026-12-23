"""Festivals engine and the pilot «Посиделки»: calendar, windows and overlaps, fair tasks and purchases, privacy, replay."""
import asyncio
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import pytest

from qw_farm import economy, festivals as F
from qw_farm.catalog import BUILDINGS, LEVELS, income_ref
from qw_farm.decor_buffs import TABLE
from qw_farm.domain import FarmError, apply, new_farm, project, validate_state
from qw_farm.expansion import upgrade_state
from qw_farm.service import FarmService, Principal
from tests.test_farm_platform import farm_pg_url  # noqa: F401  (fixture: skips without TEST_DATABASE_URL)

MSK = timezone(timedelta(hours=3))


def ts(y, m, d, h=12, minute=0, second=0):
    return int(datetime(y, m, d, h, minute, second, tzinfo=MSK).timestamp())


FAIR = ts(2026, 11, 26)          # first fair day of the pilot, Moscow noon
FAIR2 = ts(2026, 11, 27)
AFTER = ts(2026, 12, 5)


def orthodox_easter(year):
    """Julian (Meeus) Easter converted to the Gregorian calendar: independent of the table under test."""
    a, b, c = year % 4, year % 7, year % 19
    d = (19 * c + 15) % 30
    e = (2 * a + 4 * b - d + 34) % 7
    month, day = divmod(d + e + 114, 31)
    return date(year, month, day + 1) + timedelta(days=13)


def farm(coins=10 ** 6, xp=LEVELS[29], inv=None, at=FAIR):
    f = upgrade_state(new_farm(str(uuid4()), 'Fest', at))
    f.update(xp=xp, coins=coins, starter_credit=0, inventory=dict(inv or {}))
    f['progress'].update(day=10 ** 9, dew=10 ** 9)
    economy.state(f)['billed_day'] = 10 ** 9      # no upkeep bill in the middle of the arithmetic
    return f


def cmd(f, kind, data, at=FAIR, key=None):
    return apply(f, f, kind, data, at, key or f'{kind}-{at}-{len(f["events"])}')


def code(f, kind, data, at=FAIR):
    before = deepcopy(f)
    with pytest.raises(FarmError) as error:
        cmd(f, kind, data, at)
    assert f == before, 'a refused command leaves the farm untouched'
    return error.value.code


def task(tid, option=0, fest='posidelki'):
    return {'festival': fest, 'task': tid, 'option': option}


def buy(item, fest='posidelki'):
    return {'festival': fest, 'item': item}


# ---- calendar ----------------------------------------------------------------------------------------------------------------
def test_movable_tables_match_the_easter_arithmetic_and_the_design_table():
    doc = {2027: ((3, 8), (3, 14)), 2028: ((2, 21), (2, 27)), 2029: ((2, 12), (2, 18)), 2030: ((3, 4), (3, 10))}
    for year in range(2026, 2031):
        sunday = orthodox_easter(year) - timedelta(days=49)       # Forgiveness Sunday closes Масленица
        mon = sunday - timedelta(days=6)
        assert F.MOVING['maslenitsa'][year] == ((mon.month, mon.day), (sunday.month, sunday.day))
        july = date(year, 7, 1)
        second_sunday = july + timedelta(days=(6 - july.weekday()) % 7 + 7)
        fri = second_sunday - timedelta(days=2)
        assert F.MOVING['fisher_day'][year] == ((fri.month, fri.day), (second_sunday.month, second_sunday.day))
    for year, row in doc.items():
        assert F.MOVING['maslenitsa'][year] == row
    assert F.MOVING['fisher_day'][2027] == ((7, 9), (7, 11)) and F.MOVING['fisher_day'][2030] == ((7, 12), (7, 14))


def test_table_reaches_at_least_a_year_past_today():
    assert (F.TABLE_END - date.today()).days >= 365, 'extend FESTIVALS MOVING: the table is about to run out'
    for fid, rows in F.MOVING.items():
        assert max(rows) == F.TABLE_END.year


def test_every_fair_lies_inside_its_decoration_window_for_all_years():
    for year in range(2026, 2032):
        for o in F.occurrences(year):
            if o['id'] in F.MOVING and year not in F.MOVING[o['id']]:
                continue
            assert all(o['deco'][0] <= a <= b <= o['deco'][1] for a, b in o['fair']), o
            assert o['key'] == f'{o["id"]}-{year}'


def test_design_windows_for_fixed_festivals():
    def span(fid, year):
        o = next(o for o in F.occurrences(year) if o['id'] == fid)
        d = lambda n: date.fromordinal(n + F.EPOCH)
        return d(o['deco'][0]), d(o['deco'][1]), [(d(a), d(b)) for a, b in o['fair']]
    assert span('new_year', 2027) == (date(2026, 12, 20), date(2027, 1, 14), [(date(2026, 12, 30), date(2027, 1, 8))])
    assert span('posidelki', 2026) == (date(2026, 11, 20), date(2026, 11, 30), [(date(2026, 11, 26), date(2026, 11, 30))])
    assert span('pumpkin_night', 2027)[2] == [(date(2027, 10, 31), date(2027, 10, 31))]
    assert [a for a, _ in span('spas', 2027)[2]] == [date(2027, 8, 14), date(2027, 8, 19), date(2027, 8, 29)]
    assert span('maslenitsa', 2027) == (date(2027, 3, 8), date(2027, 3, 14), [(date(2027, 3, 8), date(2027, 3, 14))])
    assert span('fisher_day', 2028)[2] == [(date(2028, 7, 9), date(2028, 7, 9))]
    assert len(F.FESTIVALS) == 16 and F.birthday  # sixteen calendar festivals; the personal birthday is kept out of the table


def test_calendar_has_one_festival_per_day_and_the_documented_overlap_results():
    def who(y, m, d):
        c = F.current(ts(y, m, d))
        return c and (c['id'], c['phase'])
    assert who(2027, 3, 7) == ('spring_flowers', 'fair')
    assert who(2027, 3, 8) == ('spring_flowers', 'fair')          # 8 March beats the first day of Масленица
    assert who(2027, 3, 9) == ('maslenitsa', 'fair')
    assert who(2027, 3, 14) == ('maslenitsa', 'fair')             # the show evening is never lost
    assert [who(2030, 3, d)[0] for d in (4, 5, 6, 7, 8, 9, 10)] == ['maslenitsa'] * 2 + ['spring_flowers'] * 3 + ['maslenitsa'] * 2
    # 2029: Рыбака (06-08.07) covers Купала (05-08.07); the fair day decides (design 9.1, rule 4)
    assert [who(2029, 7, d) for d in (5, 6, 7, 8)] == [('kupala', 'decor'), ('kupala', 'fair'), ('kupala', 'fair'), ('fisher_day', 'fair')]
    assert [who(2028, 7, d) for d in (6, 7, 8, 9)] == [('kupala', 'fair'), ('kupala', 'fair'), ('kupala', 'decor'), ('fisher_day', 'fair')]
    assert who(2026, 12, 1) is None and who(2027, 6, 25) is None


def test_moscow_day_boundaries_not_utc_and_not_device_time():
    utc = lambda *a: int(datetime(*a, tzinfo=timezone.utc).timestamp())
    assert F.current(utc(2026, 11, 25, 20, 59, 59))['phase'] == 'decor'    # 23:59:59 Moscow on the 25th
    assert F.current(utc(2026, 11, 25, 21, 0, 0))['phase'] == 'fair'       # 00:00 Moscow on the 26th
    assert F.current(utc(2026, 11, 30, 20, 59, 59))['phase'] == 'fair'
    assert F.current(utc(2026, 11, 30, 21, 0, 0)) is None
    assert F.current(utc(2026, 11, 19, 20, 59, 59)) is None
    assert F.current(utc(2026, 11, 19, 21, 0, 0))['id'] == 'posidelki'
    c = F.current(FAIR)
    assert c['starts_at'] == ts(2026, 11, 20, 0) and c['ends_at'] == ts(2026, 12, 1, 0) and c['fair_ends_at'] == ts(2026, 12, 1, 0)


def test_per_day_cache_and_upcoming_preview():
    F._resolved.cache_clear()
    for _ in range(3):
        F.current(FAIR)
        F.current(FAIR + 3600)
    info = F._resolved.cache_info()
    assert info.hits >= 5
    soon = F.upcoming(ts(2026, 11, 10))
    assert soon['id'] == 'posidelki' and soon['days'] == 10 and soon['soon'] and soon['starts_at'] == ts(2026, 11, 20, 0)
    far = F.upcoming(ts(2026, 12, 2))
    assert far['id'] == 'new_year' and not far['soon']
    assert F.upcoming(ts(2026, 11, 22))['id'] == 'new_year'


def test_magpie_comes_on_the_first_fair_day_only_except_spas():
    assert F.current(FAIR)['magpie'] and not F.current(FAIR2)['magpie']
    assert all(F.current(ts(2027, 8, d))['magpie'] for d in (14, 19, 29))
    assert not F.current(ts(2027, 8, 20)) or not F.current(ts(2027, 8, 20))['magpie']
    assert not F.current(ts(2026, 11, 22))['magpie']


def test_birthday_needs_a_real_creation_date():
    f = farm()
    f['created_at'] = ts(2025, 11, 26)
    assert F.birthday(f, FAIR) == {'years': 1}
    assert F.birthday(f, FAIR2) is None and F.birthday(f, ts(2025, 11, 26)) is None
    del f['created_at']
    assert F.birthday(f, FAIR) is None
    f['created_at'] = ts(2024, 2, 29)
    assert F.birthday(f, ts(2025, 2, 28)) == {'years': 1}


def lives(good):
    """A wired item is really in the world: placed decor of the catalog or a drawn dress of the farm and the village."""
    static = Path(F.__file__).parent / 'static'
    if good['orchard']:
        return True
    if good['place'] in ('farm1', 'farm2'):
        spec, side = BUILDINGS[good['id']], int(good['place'][-1])
        return (spec['name'], spec['w'], spec['h'], spec['cost'], spec['decor']) == (good['name'], side, side, 0, True) and good['id'] in TABLE
    if good['place'] == 'village':
        return any(f'vf-own-{good["id"]}"' in p.read_text(encoding='utf-8') for p in static.glob('village-fest-*.svg'))
    return good['place'] in F.WORN and any(f"'{good['id']}'" in (static / f).read_text(encoding='utf-8')
                                           for f in ('scene.js', 'scene_buildings.js', 'festival_art.js'))


def test_every_new_year_item_that_is_sold_or_given_lives_in_the_world():
    assert [g['id'] for g in F.CONTENT['new_year']['goods'] if not g['wired']] == ['fest_ny_scroll']   # not for sale
    assert {b['id'] for b in BUILDINGS.values() if b.get('festival')} == {
        g['id'] for fid in F.FESTIVALS for g in F.content(fid)['goods'] if g['wired'] and g['place'] in ('farm1', 'farm2')}


def test_festival_decor_stands_as_many_times_as_the_farm_owns_it():
    day, later = ts(2026, 12, 30), ts(2027, 12, 30)
    f = farm(at=day)
    at = lambda n: dict(type='fest_ny_fir', x=n, y=1)
    f['objects'] = []
    assert code(f, 'build', at(0), day) == 'festival_locked'
    cmd(f, 'festival_buy', buy('fest_ny_fir', 'new_year'), day)
    coins = f['coins']
    cmd(f, 'build', at(0), day)
    assert f['coins'] == coins and code(f, 'build', at(1), day) == 'festival_placed'
    cmd(f, 'festival_buy', buy('fest_ny_fir', 'new_year'), later)          # the fair of the next year: a second one
    cmd(f, 'build', at(1), later)
    assert code(f, 'build', at(2), later) == 'festival_placed'
    validate_state(f)


def test_the_farm_wears_its_cell_free_goods_only_while_their_festival_acts_and_guests_see_them():
    day = ts(2026, 12, 30)
    f = farm(at=day)
    f['settings']['visibility'] = 'public'
    for item in ('fest_ny_icicles', 'fest_ny_bullfinch', 'fest_ny_fir'):
        cmd(f, 'festival_buy', buy(item, 'new_year'), day)
    assert project(f, f, day)['festival']['dress'] == ['fest_ny_icicles', 'fest_ny_bullfinch']   # the fir stands on a cell
    assert project(f, farm(), day)['festival']['dress'] == ['fest_ny_icicles', 'fest_ny_bullfinch']
    assert F.owner_view(f, ts(2027, 1, 20))['dress'] == []
    assert F.owner_view(f, ts(2027, 12, 25))['dress'] == ['fest_ny_icicles', 'fest_ny_bullfinch']   # next year they are out again


# ---- content contract --------------------------------------------------------------------------------------------------------
def test_content_contract_and_pilot_shape():
    F.validate_content()
    c = F.CONTENT['posidelki']
    assert 3 <= len(c['tasks']) <= 5
    sold = [g for g in c['goods'] if g['source'] == 'fair']
    assert {g['kind'] for g in sold} >= {'decor_big', 'tree_decor', 'graft', 'voucher', 'mascot', 'curio'}
    assert all(g['bound'] for g in c['goods']) and all(lives(g) for g in c['goods'] if g['wired'])
    assert any(g['seller'] == 'magpie' for g in sold) and any(g['seller'] == 'sonya' for g in sold)
    assert all(F.CONTENT[f] for f in F.FESTIVALS)                                    # every festival of the calendar has its content
    for g in sold:
        assert F.price(g) == max(1, -(-g['k'] * income_ref(g['level']) // 100))
    big = next(g for g in sold if g['kind'] == 'decor_big')
    assert F.price(big) == 600 * income_ref(20) // 100


# ---- tasks -------------------------------------------------------------------------------------------------------------------
def test_task_takes_goods_gives_a_festival_item_and_never_coins_or_xp():
    f = farm(inv={'yarn': 5})
    coins, xp = f['coins'], f['xp']
    text = cmd(f, 'festival_task', task('yarn'))
    assert f['inventory']['yarn'] == 1 and 'Корзинка с пряжей' in text
    assert (f['coins'], f['xp']) == (coins, xp)
    assert f['festivals']['posidelki-2026']['rewards'] == {'fest_posid_basket': 1}
    assert code(f, 'festival_task', task('yarn')) == 'already_claimed'
    validate_state(f)


def test_task_alternative_option_and_missing_goods():
    f = farm(inv={'wool': 6})
    assert code(f, 'festival_task', task('yarn', 0)) == 'missing_goods'
    cmd(f, 'festival_task', task('yarn', 1))
    assert f['inventory']['wool'] == 0


@pytest.mark.parametrize('data', [task('yarn', 9), task('yarn', -1), task('yarn', True), task('yarn', '0')])
def test_task_rejects_bad_option(data):
    f = farm(inv={'yarn': 9})
    assert code(f, 'festival_task', data) == 'invalid_option'


def test_task_level_gate_closed_fair_and_unknown_ids():
    low = farm(xp=LEVELS[3], inv={'yarn': 9, 'pie': 9})
    assert code(low, 'festival_task', task('yarn')) == 'locked'
    cmd(low, 'festival_task', task('tea'))                                  # level 3 is enough for the pie task
    f = farm(inv={'yarn': 9})
    assert code(f, 'festival_task', task('yarn'), ts(2026, 11, 22)) == 'tasks_not_open'     # decoration only, fair not open yet
    assert code(f, 'festival_task', task('yarn'), ts(2026, 12, 2)) == 'fair_closed'
    assert code(f, 'festival_task', task('yarn', fest='new_year'), FAIR) == 'fair_closed'
    assert code(f, 'festival_task', task('yarn', fest='nope')) == 'unknown_festival'
    assert code(f, 'festival_task', task('ghost')) == 'unknown_task'


def test_finishing_every_task_gives_the_memorable_item_once_and_it_is_not_for_sale():
    f = farm(inv={'yarn': 4, 'mittens': 2, 'pillow': 2, 'pie': 3})
    texts = [cmd(f, 'festival_task', task(t)) for t in ('yarn', 'warm', 'pillows')]
    assert not f['festivals']['posidelki-2026']['keepsake'] and 'Носки года' not in ''.join(texts)
    last = cmd(f, 'festival_task', task('tea'))
    assert f['festivals']['posidelki-2026']['keepsake'] and 'Носки года' in last
    assert F.collection(f)['fest_posid_socks']['count'] == 1
    assert code(f, 'festival_buy', buy('fest_posid_socks')) == 'unknown_item'
    assert code(f, 'festival_buy', buy('fest_posid_basket')) == 'unknown_item'          # task rewards are not sold either
    validate_state(f)


# ---- fair purchases ----------------------------------------------------------------------------------------------------------
def test_buy_charges_the_value_law_price_and_grants_no_xp_or_coins():
    f = farm()
    g = F.good_of('posidelki', 'fest_posid_lights')
    cost = -(-90 * income_ref(8) // 100)
    assert F.price(g) == cost
    coins, xp = f['coins'], f['xp']
    text = cmd(f, 'festival_buy', buy('fest_posid_lights'))
    assert f['coins'] == coins - cost and f['xp'] == xp and str(cost) in text
    assert f['festivals']['posidelki-2026']['bought'] == {'fest_posid_lights': 1}
    assert code(f, 'festival_buy', buy('fest_posid_lights')) == 'limit_reached'
    assert f['coins'] == coins - cost


def test_buy_rules_level_funds_unknown_and_magpie_day():
    low = farm(xp=LEVELS[3])
    assert code(low, 'festival_buy', buy('fest_posid_quilt')) == 'locked'
    poor = farm(coins=10)
    assert code(poor, 'festival_buy', buy('fest_posid_wreath')) == 'insufficient_coins'
    f = farm()
    assert code(f, 'festival_buy', buy('nope')) == 'unknown_item'
    assert code(f, 'festival_buy', buy('fest_posid_lantern'), FAIR2) == 'seller_away'     # Сорока only on the first fair day
    cmd(f, 'festival_buy', buy('fest_posid_lantern'), FAIR)
    assert code(f, 'festival_buy', buy('fest_posid_lantern'), FAIR) == 'limit_reached'
    assert code(f, 'festival_buy', buy('fest_posid_wreath', fest='new_year'), ts(2026, 12, 31)) == 'unknown_item'   # stub festival: no goods yet


def test_past_festivals_shop_x15_and_limit_is_per_year():
    f = farm()
    assert code(f, 'festival_buy', buy('fest_posid_wreath'), ts(2026, 11, 10)) == 'festival_not_past'     # never happened yet
    g = F.good_of('posidelki', 'fest_posid_wreath')
    fair_price, late_price = F.price(g), -(-F.price(g) * 150 // 100)
    assert late_price == F.past_price(g) and late_price > fair_price
    before = f['coins']
    cmd(f, 'festival_buy', buy('fest_posid_wreath'), AFTER)
    assert before - f['coins'] == late_price and 'Лавке прошлых праздников' in f['events'][0]['text']
    assert 'fest_posid_wreath' in f['festivals']['posidelki-2026']['bought']
    assert code(f, 'festival_buy', buy('fest_posid_wreath'), AFTER) == 'limit_reached'
    # the magpie's goods are available later at the past price
    cmd(f, 'festival_buy', buy('fest_posid_lantern'), AFTER)
    # the memorable item of a year never returns
    assert code(f, 'festival_buy', buy('fest_posid_socks'), AFTER) == 'unknown_item'
    # next year the same festival sells again at the fair price under a fresh key
    c0 = f['coins']
    cmd(f, 'festival_buy', buy('fest_posid_wreath'), ts(2027, 11, 26))
    assert c0 - f['coins'] == fair_price and 'posidelki-2027' in f['festivals']
    validate_state(f)


def test_fair_buy_inside_a_live_fair_uses_the_fair_price_not_the_past_one():
    f = farm()
    g = F.good_of('posidelki', 'fest_posid_window')
    c0 = f['coins']
    cmd(f, 'festival_buy', buy('fest_posid_window'), ts(2027, 11, 28))                      # 2027 fair while 2026 is "past"
    assert c0 - f['coins'] == F.price(g)


def test_command_schemas_are_strict_and_owner_only():
    f = farm(inv={'yarn': 5})
    with pytest.raises(FarmError) as e:
        cmd(f, 'festival_task', {'festival': 'posidelki', 'task': 'yarn', 'option': 0, 'coins': 99})
    assert e.value.code == 'invalid_command'
    with pytest.raises(FarmError) as e:
        cmd(f, 'festival_task', {'festival': 'posidelki', 'task': 'yarn'})
    assert e.value.code == 'invalid_command'
    other = farm()
    with pytest.raises(FarmError) as e:
        apply(f, other, 'festival_buy', buy('fest_posid_wreath'), FAIR, 'k-other')
    assert e.value.code == 'not_owner'


# ---- migration, validation, privacy -------------------------------------------------------------------------------------------
def test_old_farm_without_festivals_loads_and_stays_unchanged_otherwise():
    f = farm()
    del f['festivals']
    before = deepcopy({k: v for k, v in f.items() if k != 'festivals'})
    upgrade_state(f)
    assert f['festivals'] == {} and {k: v for k, v in f.items() if k != 'festivals'} == before
    validate_state(f)
    view = project(f, f, FAIR)['festival']
    assert view['fair']['id'] == 'posidelki' and view['collection'] == {}


@pytest.mark.parametrize('bad', [
    {'ghost-2026': {}},
    {'posidelki-1999': F.blank()},
    {'posidelki-2026': {**F.blank(), 'bought': {'fest_posid_basket': 1}}},                  # a task reward cannot be "bought"
    {'posidelki-2026': {**F.blank(), 'bought': {'fest_posid_wreath': 2}}},                  # over the yearly limit
    {'posidelki-2026': {**F.blank(), 'tasks': {'ghost': 1}}},
    {'april_fools-2027': {**F.blank(), 'rewards': {'fest_fool_cake': 1}}},                 # a fair lot is not a task reward
    {'posidelki-2026': {'tasks': {}}},
])
def test_validate_state_rejects_corrupt_festival_state(bad):
    f = farm()
    f['festivals'] = bad
    with pytest.raises(FarmError) as e:
        validate_state(f)
    assert e.value.code == 'invalid_festivals'


def test_neighbours_see_the_world_calendar_but_never_the_collection_or_economy():
    owner, guest = farm(inv={'yarn': 4}), farm()
    owner['settings']['visibility'] = 'public'
    cmd(owner, 'festival_task', task('yarn'))
    cmd(owner, 'festival_buy', buy('fest_posid_wreath'))
    mine = project(owner, owner, FAIR)
    assert mine['festival']['fair']['tasks'][0]['done'] and mine['festival']['collection']
    seen = project(owner, guest, FAIR)
    assert set(seen['festival']) == {'current', 'upcoming', 'birthday', 'dress'}
    assert seen['festival']['current']['id'] == 'posidelki' and 'festivals' not in seen
    flat = repr(seen)
    for secret in ('fest_posid_basket', 'fest_posid_wreath', 'bought', 'rewards', 'keepsake'):
        assert secret not in flat


def test_owner_view_lists_goods_prices_status_and_the_past_shop():
    f = farm(xp=LEVELS[7])
    view = F.owner_view(f, FAIR)
    goods = {g['id']: g for g in view['fair']['goods']}
    assert goods['fest_posid_quilt']['status'] == 'locked' and goods['fest_posid_wreath']['status'] == 'ok'
    assert goods['fest_posid_lantern']['away'] is False
    cmd(f, 'festival_buy', buy('fest_posid_wreath'))
    assert F.owner_view(f, FAIR)['fair']['goods'][2]['status'] == 'owned'
    assert F.owner_view(f, FAIR2)['fair']['goods'][-1]['away'] is True
    # Тыквенная ночь 2026 is the only festival over since the launch; its lots (filled later) are in the past shop at x1.5
    assert [p['key'] for p in view['past']] == ['pumpkin_night-2026'] and F.owner_view(f, ts(2026, 12, 1))['fair'] is None
    past = next(p for p in F.owner_view(f, AFTER)['past'] if p['id'] == 'posidelki')
    assert past['id'] == 'posidelki' and past['key'] == 'posidelki-2026'
    assert next(g for g in past['goods'] if g['id'] == 'fest_posid_wreath')['status'] == 'owned'
    assert next(g for g in past['goods'] if g['id'] == 'fest_posid_lights')['price'] == F.past_price(F.good_of('posidelki', 'fest_posid_lights'))
    fools = F.owner_view(f, ts(2027, 4, 1))
    assert fools['fair']['id'] == 'april_fools' and not fools['fair']['todo'] and fools['fair']['tasks'] and fools['fair']['goods']


# ---- service: idempotency by command_id and the ledger -------------------------------------------------------------------------
class FakeUnit:
    def __init__(self, account_id, farm):
        self.account_id, self.farm, self.receipts, self.records = account_id, farm, {}, []

    async def lock(self, *keys): pass
    async def by_account(self, account_id): return self.farm if account_id == self.account_id else None
    async def get(self, farm_id): return self.farm if farm_id == self.farm['id'] else None
    async def owner_account(self, farm_id): return self.account_id
    async def save(self, farm, account_id=None): self.farm = farm
    async def receipt(self, account_id, key): return self.receipts.get((account_id, key))
    async def remember(self, account_id, key, fingerprint, result, now):
        self.receipts[(account_id, key)] = {'fingerprint': fingerprint, 'result': result}
    async def record(self, actor, key, kind, before, after, now): self.records.append((key, kind))


def test_service_replay_charges_once_and_writes_one_ledger_record():
    async def run():
        f = farm(inv={'yarn': 4})
        unit = FakeUnit('acc', f)
        service = FarmService(unit, Principal('acc', 'Игрок'), clock=lambda: FAIR)
        first = await service.command('fest-buy-0001', 'festival_buy', buy('fest_posid_wreath'))
        coins = unit.farm['coins']
        replay = await service.command('fest-buy-0001', 'festival_buy', buy('fest_posid_wreath'))
        assert replay == first and unit.farm['coins'] == coins
        with pytest.raises(FarmError) as reused:
            await service.command('fest-buy-0001', 'festival_buy', buy('fest_posid_lights'))
        assert reused.value.code == 'key_reused'
        with pytest.raises(FarmError) as again:
            await service.command('fest-buy-0002', 'festival_buy', buy('fest_posid_wreath'))
        assert again.value.code == 'limit_reached' and unit.farm['coins'] == coins
        done = await service.command('fest-task-001', 'festival_task', task('yarn'))
        assert await service.command('fest-task-001', 'festival_task', task('yarn')) == done
        assert unit.farm['festivals']['posidelki-2026']['rewards'] == {'fest_posid_basket': 1} and unit.farm['inventory']['yarn'] == 0
        assert [k for k, kind in unit.records if kind.startswith('festival')] == ['fest-buy-0001', 'fest-task-001']
        shown = await service.open()
        assert shown['farm']['festival']['fair']['id'] == 'posidelki'
    asyncio.run(run())


# ---- PostgreSQL acceptance (skipped without TEST_DATABASE_URL, like the other farm PG tests) ----------------------------------
def test_postgres_festival_commands_replay_once_and_neighbour_view_is_clean(farm_pg_url):
    from qw_farm.persistence import Unit
    from tests.test_farm_platform import accepted, command, environment, player, raw_farm, view

    async def scenario():
        async with environment(farm_pg_url) as env:
          # Guest sessions live 30 days: start the clock at the fair before the players sign in.
          env.now[0] = FAIR
          async with player(env) as owner, player(env, 'telegram') as other:
            async with env.db.transaction() as db:
                unit = Unit(db, env.schema)
                state = await unit.by_account(owner.account_id)
                state.update(xp=LEVELS[29], coins=10 ** 6, starter_credit=0)
                state['inventory']['yarn'] = 4
                state['settings']['visibility'] = 'public'
                validate_state(state)
                await unit.save(state)
            before = await raw_farm(env, owner)
            key = str(uuid4())
            first = await accepted(owner, 'festival_buy', buy('fest_posid_wreath'), key=key)
            assert await accepted(owner, 'festival_buy', buy('fest_posid_wreath'), key=key) == first
            after = await raw_farm(env, owner)
            assert after['coins'] < before['coins'] and after['festivals']['posidelki-2026']['bought'] == {'fest_posid_wreath': 1}
            assert (await command(owner, 'festival_buy', buy('fest_posid_wreath'))).status_code == 409
            await accepted(owner, 'festival_task', task('yarn'))
            mine = await view(owner)
            assert mine['festival']['fair']['tasks'][0]['done'] and mine['festival']['collection']
            seen = await view(other, owner.farm_id)
            assert set(seen['festival']) == {'current', 'upcoming', 'birthday', 'dress'} and 'festivals' not in seen
            assert (await command(other, 'festival_buy', buy('fest_posid_lights'), target=owner.farm_id)).status_code == 403
            env.now[0] = ts(2026, 12, 2)
            assert (await command(owner, 'festival_task', task('warm'))).status_code == 409   # the fair is over
    asyncio.run(scenario())


def test_past_shop_hides_last_years_lots_while_the_same_fair_is_open():
    f = farm(xp=LEVELS[7])
    live = F.owner_view(f, ts(2027, 11, 28))
    assert live['fair']['id'] == 'posidelki'
    assert all(p['id'] != 'posidelki' for p in live['past'])               # the stall sells at the fair price, no x1.5 list beside it
    after = F.owner_view(f, ts(2027, 12, 5))
    assert [p['key'] for p in after['past'] if p['id'] == 'posidelki'] == ['posidelki-2027']
    c0 = f['coins']
    cmd(f, 'festival_buy', buy('fest_posid_wreath'), ts(2027, 11, 28))
    assert c0 - f['coins'] == F.price(F.good_of('posidelki', 'fest_posid_wreath'))


def test_magpie_first_means_the_first_fair_day_the_festival_actually_gets():
    # Maslenitsa 2027 (8-14 March) loses 8 March to Spring Flowers (higher priority, fair 6-8 March): the magpie comes on the 9th
    assert F.current(ts(2027, 3, 8))['id'] == 'spring_flowers'
    assert F.current(ts(2027, 3, 9))['id'] == 'maslenitsa' and F.current(ts(2027, 3, 9))['magpie']
    assert not F.current(ts(2027, 3, 10))['magpie']
    # an untouched festival keeps its own first day
    assert F.current(ts(2026, 11, 26))['magpie'] and not F.current(ts(2026, 11, 27))['magpie']


def test_split_festival_year_has_one_key_for_both_runs_and_the_magpie_comes_once():
    a, b = F.current(ts(2030, 3, 4)), F.current(ts(2030, 3, 9))
    assert a['id'] == b['id'] == 'maslenitsa' and a['key'] == b['key'] == 'maslenitsa-2030'
    assert a['starts_at'] != b['starts_at']                                 # two runs, so starts_at alone is not a once-per-year mark
    assert F.public_calendar(farm(), ts(2030, 3, 4))['current']['key'] == 'maslenitsa-2030'
    assert [d for d in range(4, 11) if F.current(ts(2030, 3, d)) and F.current(ts(2030, 3, d))['id'] == 'maslenitsa' and F.current(ts(2030, 3, d))['magpie']] == [4]


# ---- content of the filled festivals: «Новый год», «Масленица», «Весенние цветы» --------------------------------------------------
FILLED = tuple(f for f in F.FESTIVALS if f != 'posidelki')     # the pilot has its own checks (unwired orchard lots, the tower)
FIRST_FAIR_DAY = {'new_year': ts(2026, 12, 30), 'maslenitsa': ts(2027, 3, 9), 'spring_flowers': ts(2027, 3, 6)}
FIRST_FAIR_DAY.update({o['id']: F._ts(o['fair'][0][0]) + 3600 for o in F.occurrences(2027) if o['id'] not in FIRST_FAIR_DAY})
# Value law: small things 0.5-2 income days, big ones 5-10, scroll 0.25; audit vouchers 0.02.
K_RANGE = {'decor': (50, 200), 'tree_decor': (50, 200), 'wall': (25, 100), 'roof': (25, 100), 'path': (50, 200), 'village': (25, 100),
           'mascot': (100, 300), 'curio': (100, 300), 'decor_big': (500, 1000), 'scroll': (25, 25), 'graft': (8, 12), 'voucher': (2, 2),
           'joke': (1, 3)}                                                      # Даша's «Честная лавка»: 1-3 % of a day, a symbol
PREFIX = {'new_year': 'fest_ny_', 'maslenitsa': 'fest_mas_', 'spring_flowers': 'fest_flw_', 'april_fools': 'fest_fool_',
          'cosmonautics': 'fest_cosm_', 'spring_sowing': 'fest_sow_', 'milk_day': 'fest_milk_', 'berry_fest': 'fest_berry_',
          'kupala': 'fest_kup_', 'fisher_day': 'fest_fish_', 'cucumber_day': 'fest_cuc_', 'spas': 'fest_spas_',
          'knowledge_day': 'fest_know_', 'harvest_fair': 'fest_harv_', 'pumpkin_night': 'fest_pn_'}


def _everything_obtainable(level_no):
    """Goods a farm with every workshop and animal can have at ``level_no`` (the forest drops wood and the rest regardless)."""
    from qw_farm.catalog import ANIMALS, ITEMS, RECIPES
    from qw_farm.domain import reachable
    f = farm(xp=LEVELS[level_no - 1])
    f['objects'] = [{'type': t} for t in {r['building'] for r in RECIPES.values()}] + [{'type': 'barn', 'animal': a} for a in ANIMALS]
    return set(reachable(f)) | {i for i, v in ITEMS.items() if v['kind'] == 'forest'}


@pytest.mark.parametrize('fid', FILLED)
def test_filled_festival_content_contract(fid):
    from qw_farm.catalog import ITEMS, ORCHARD_WIRED
    c = F.CONTENT[fid]
    goods = c['goods']
    ids = [g['id'] for g in goods]
    assert len(ids) == len(set(ids)) and all(i.startswith(PREFIX[fid]) for i in ids)
    assert 3 <= len(c['tasks']) <= 5 and len({t['reward'] for t in c['tasks']}) == len(c['tasks'])
    assert sum(g['source'] == 'keepsake' for g in goods) == 1                      # exactly one memorable item of the year
    keep = next(g for g in goods if g['source'] == 'keepsake')
    assert keep['kind'] == 'keepsake' and keep['limit'] == 1 and F.price(keep) == 0 and keep['place'] in ('farm1', 'fence')
    for g in goods:
        assert g['bound'] and g['limit'] == 1                                      # festival items are bound, one of each per year
        assert g['level'] <= 30
        if g['source'] != 'keepsake':
            assert F.price(g) == max(1, -(-g['k'] * income_ref(g['level']) // 100))        # the value law, nothing hand-priced
            assert F.past_price(g) == -(-F.price(g) * 150 // 100)
        if g['orchard']:
            assert g['kind'] in ('voucher', 'graft') and g['place'] == 'orchard' and g['wired'] == bool(ORCHARD_WIRED)
            assert g['ref'] == '' or (g['ref'] in ITEMS and ITEMS[g['ref']].get('orchard'))
        else:
            assert not g['ref'] and (not g['wired'] or lives(g)), g['id']
        if g['source'] == 'fair':
            assert g['seller'] in ('agata', 'sonya', 'magpie', 'host')
            lo, hi = K_RANGE[g['kind']]
            assert lo <= g['k'] <= hi, (g['id'], g['k'])
        else:
            assert g['seller'] == 'agata' and g['source'] != 'fair'
    assert len([g for g in goods if g['kind'] in ('decor', 'decor_big', 'wall', 'roof', 'path', 'village', 'mascot', 'tree_decor')]) >= 4
    assert any(g['seller'] == 'magpie' and g['kind'] == 'curio' for g in goods)
    assert sum(g['kind'] == 'decor_big' for g in goods) <= 1                         # one 2x2 per festival


def test_ids_are_unique_across_all_festivals():
    ids = [g['id'] for fid in F.FESTIVALS for g in F.content(fid)['goods']]
    assert len(ids) == len(set(ids))


def test_new_year_has_every_decor_form_the_owner_decided_on():
    goods = F.CONTENT['new_year']['goods']
    places = {g['place'] for g in goods}
    assert {'farm1', 'farm2', 'fence', 'roof', 'path', 'village', 'mascot', 'orchard'} <= places     # 1x1, 2x2, fence, roof, path, square, mascot
    assert sum(g['place'] == 'village' for g in goods) >= 2                                        # more than one square place
    assert {g['kind'] for g in goods} >= {'tree_decor', 'graft', 'voucher', 'scroll', 'curio', 'keepsake', 'mascot', 'decor_big'}
    assert {g['seller'] for g in goods} == {'agata', 'sonya', 'magpie'}
    voucher = next(g for g in goods if g['kind'] == 'voucher')
    assert voucher['ref'] == 'voucher_orchard' and voucher['orchard']
    assert F.CONTENT['new_year']['goods'][-1]['source'] == 'keepsake'
    assert [t['host'] for t in F.CONTENT['new_year']['tasks']].count('Агата') >= 1 and any(t['host'] == 'Соня' for t in F.CONTENT['new_year']['tasks'])


@pytest.mark.parametrize('fid', FILLED)
def test_tasks_are_completable_from_obtainable_goods_at_their_level(fid):
    from qw_farm.catalog import ITEMS
    from qw_farm.catalog import DYE_GOODS
    for t in F.CONTENT[fid]['tasks']:
        have = _everything_obtainable(t['level'])
        assert 1 <= t['level'] <= 30
        for i, option in enumerate(t['options']):
            assert all(ITEMS[k]['kind'] in ('product', 'crop', 'forest', 'fish') and not ITEMS[k].get('bound') for k in option)
            if set(option) & set(DYE_GOODS):     # a dyer's alternative (costume, ribbons): never one of the two ordinary options
                assert i >= 2 and set(option) - set(DYE_GOODS) <= have, f'{fid}/{t["id"]} option {i}'
                continue
            assert set(option) <= have, f'{fid}/{t["id"]} option {i} needs goods not obtainable at level {t["level"]}: {set(option) - have}'
        assert len(t['options']) >= 2                                                # a fallback from ordinary goods
        assert sum(ITEMS[k]['price'] * q for k, q in t['options'][0].items()) > 0


@pytest.mark.parametrize('fid', FILLED)
def test_full_festival_run_tasks_keepsake_once_fair_limits_and_past_shop(fid):
    c = F.CONTENT[fid]
    day = FIRST_FAIR_DAY[fid]
    need_inv = {}
    for t in c['tasks']:
        for k, q in t['options'][0].items():
            need_inv[k] = need_inv.get(k, 0) + q
    f = farm(coins=10 ** 9, inv=need_inv, at=day)
    coins, xp = f['coins'], f['xp']
    key = F.current(day)['key']
    for n, t in enumerate(c['tasks']):
        text = cmd(f, 'festival_task', task(t['id'], 0, fid), day)
        assert (n == len(c['tasks']) - 1) == ('навсегда в коллекции' in text)
    assert (f['coins'], f['xp']) == (coins, xp) and not any(f['inventory'].values())
    e = f['festivals'][key]
    assert e['keepsake'] is True and set(e['rewards']) == {t['reward'] for t in c['tasks']}
    keep = next(g for g in c['goods'] if g['source'] == 'keepsake')
    assert F.collection(f)[keep['id']]['count'] == 1
    assert code(f, 'festival_buy', buy(keep['id'], fid), day) == 'unknown_item'
    # fair: every lot once; the second purchase is refused; the Magpie sells on the first fair day
    sold = [g for g in c['goods'] if F.for_sale(g)]
    for g in c['goods']:
        if g['source'] == 'fair' and not F.for_sale(g):   # a scroll that opens no recipe yet is not sold for empty coins
            assert g['kind'] == 'scroll' and not g['wired']
            assert code(f, 'festival_buy', buy(g['id'], fid), day) == 'unknown_item'
    before = f['coins']
    for g in sold:
        cmd(f, 'festival_buy', buy(g['id'], fid), day)
        assert code(f, 'festival_buy', buy(g['id'], fid), day) == 'limit_reached'
    assert before - f['coins'] == sum(F.price(g) for g in sold)
    validate_state(f)
    # the owner view lists exactly the sold lots and the tasks, and is clean of private fields for a neighbour
    view = project(f, f, day)['festival']
    assert [g['id'] for g in view['fair']['goods']] == [g['id'] for g in sold] and view['fair']['keepsake']['got'] is True
    assert all(g['status'] == 'owned' for g in view['fair']['goods']) and all(t['done'] for t in view['fair']['tasks'])
    # past shop: after the fair a lot is bought at x1.5 of THIS year's table; the keepsake and task rewards never appear there
    g0 = sold[0]
    year = int(key.rsplit('-', 1)[1])
    later = ts(year + 1, 7, 1) if fid != 'new_year' else ts(2027, 1, 20)
    fresh = farm(coins=10 ** 9, at=later)
    c0 = fresh['coins']
    cmd(fresh, 'festival_buy', buy(g0['id'], fid), later)
    assert c0 - fresh['coins'] == F.past_price(g0)
    assert code(fresh, 'festival_buy', buy(keep['id'], fid), later) == 'unknown_item'
    listed = [x['id'] for p in F.owner_view(fresh, later)['past'] if p['id'] == fid for x in p['goods']]
    assert listed == [g['id'] for g in sold]


def test_new_year_magpie_is_there_on_the_first_fair_day_only_and_the_year_toy_is_per_year():
    first = FIRST_FAIR_DAY['new_year']
    f = farm(coins=10 ** 9, at=first)
    ball = 'fest_ny_ball'
    assert F.current(first)['key'] == 'new_year-2027' and F.current(first)['magpie']
    assert not F.current(ts(2026, 12, 31))['magpie']
    assert code(f, 'festival_buy', buy(ball, 'new_year'), ts(2026, 12, 31)) == 'seller_away'
    cmd(f, 'festival_buy', buy(ball, 'new_year'), first)
    # next year's occurrence is a new key: the toy of 2028 is a separate keepsake, the collection keeps both years
    f2 = farm(coins=10 ** 9, inv={'pie': 9, 'pancake': 20, 'cheese': 9, 'mittens': 5, 'scarf': 3, 'wool_plaid': 3, 'gingerbread': 9}, at=first)
    for year_start in (first, ts(2027, 12, 30)):
        for t in F.CONTENT['new_year']['tasks']:
            cmd(f2, 'festival_task', task(t['id'], 0, 'new_year'), year_start)
    assert F.collection(f2)['fest_ny_year_toy']['years'] == [2027, 2028] and F.collection(f2)['fest_ny_year_toy']['count'] == 2
    validate_state(f2)


def test_new_year_fair_window_and_name_of_the_toy():
    assert F.current(ts(2026, 12, 29))['phase'] == 'decor' and F.current(ts(2026, 12, 30))['phase'] == 'fair'
    assert F.current(ts(2027, 1, 8))['phase'] == 'fair' and F.current(ts(2027, 1, 9))['phase'] == 'decor'
    assert F.current(ts(2027, 1, 14))['id'] == 'new_year' and F.current(ts(2027, 1, 15)) is None
    assert F.owner_view(farm(), ts(2026, 12, 30))['fair']['todo'] is False


# ---- «не успели к празднику» (owner's decision 2026-11-19): the list before the fair, the same price after it -------------------
def _inv_for(fid):
    need_inv = {}
    for t in F.CONTENT[fid]['tasks']:
        for k, q in t['options'][0].items():
            need_inv[k] = need_inv.get(k, 0) + q
    return need_inv


def test_tasks_are_shown_before_the_fair_and_taken_only_from_its_first_day():
    before = ts(2027, 3, 31)                                   # «День смеха»: decoration 31.03, the fair 01.04
    f = farm(inv=_inv_for('april_fools'), at=before)
    view = F.owner_view(f, before)
    assert view['fair'] is None and view['prep']['mode'] == 'preview' and view['prep']['id'] == 'april_fools'
    assert view['prep']['opens_at'] == F._ts(F._first_fair_day('april_fools-2027'))
    assert all(t['locked'] and t['preview'] and not t['done'] for t in view['prep']['tasks'])
    assert [t['id'] for t in view['prep']['tasks']] == [t['id'] for t in F.CONTENT['april_fools']['tasks']]
    assert code(f, 'festival_task', task('hidden', 0, 'april_fools'), before) == 'tasks_not_open'
    assert f['inventory'] == _inv_for('april_fools')          # nothing was taken
    fair = ts(2027, 4, 1)
    assert F.owner_view(f, fair)['prep'] is None and F.owner_view(f, fair)['fair']['tasks']


def test_unfinished_tasks_are_taken_after_the_fair_at_the_same_price_and_still_give_the_keepsake():
    fair, late = ts(2027, 4, 1), ts(2027, 4, 2)               # «День смеха»: the decoration lasts one more day
    f = farm(inv=_inv_for('april_fools'), at=fair)
    tasks = F.CONTENT['april_fools']['tasks']
    cmd(f, 'festival_task', task(tasks[0]['id'], 0, 'april_fools'), fair)
    view = F.owner_view(f, late)
    assert view['fair'] is None and view['prep']['mode'] == 'late'
    assert [t['done'] for t in view['prep']['tasks']] == [True] + [False] * (len(tasks) - 1)
    assert not any(t['locked'] for t in view['prep']['tasks'])
    coins = f['coins']
    for n, t in enumerate(tasks[1:]):
        text = cmd(f, 'festival_task', task(t['id'], 0, 'april_fools'), late)
        assert (n == len(tasks) - 2) == ('навсегда в коллекции' in text)
    assert f['coins'] == coins and not any(f['inventory'].values())      # exactly the listed goods, no discount, no coins
    assert f['festivals']['april_fools-2027']['keepsake'] is True
    assert F.owner_view(f, late)['prep']['keepsake']['got'] is True
    # the fair lots are not sold at the fair price after the fair: only the past shop (x1.5)
    g = next(g for g in F.CONTENT['april_fools']['goods'] if g['source'] == 'fair')
    c0 = f['coins']
    cmd(f, 'festival_buy', buy(g['id'], 'april_fools'), late)
    assert c0 - f['coins'] == F.past_price(g)
    # the decoration is over: nothing more is taken
    assert code(farm(inv=_inv_for('april_fools'), at=ts(2027, 4, 3)), 'festival_task', task(tasks[1]['id'], 0, 'april_fools'),
                ts(2027, 4, 3)) == 'fair_closed'


def test_task_modes_follow_the_calendar():
    modes = {}
    for fid in F.FESTIVALS:
        occ = next(o for o in F.occurrences(2027) if o['id'] == fid)
        days = range(occ['deco'][0], occ['deco'][1] + 1)
        modes[fid] = {F.task_mode(F.current(F._ts(d) + 3600), F._ts(d) + 3600) for d in days
                      if (F.current(F._ts(d) + 3600) or {}).get('key') == occ['key']}
    assert modes['april_fools'] == {'preview', 'fair', 'late'}
    assert modes['new_year'] == {'preview', 'fair', 'late'}                # 09.01-14.01 after the fair
    assert 'late' not in modes['fisher_day'] and 'late' not in modes['posidelki']  # the fair is the last day
    assert modes['maslenitsa'] == {'fair'}                                 # the whole week is the fair
    assert F.task_mode(None, ts(2027, 5, 20)) is None


def test_player_facing_festival_texts_carry_no_developer_notes():
    # Names and notes are shown in the fair shops; a «TODO» or an item id there is a leaked developer note.
    for fid in F.CONTENT:
        for g in F.content(fid)['goods']:
            for text in (g['name'], g['note'] or ''):
                assert 'TODO' not in text and '_*' not in text, (fid, g['id'], text)


def test_every_orchard_lot_is_wired_with_the_orchard():
    """A voucher or graft lot of any festival gives its warehouse item once the orchard exists (a «Посиделки» voucher was once
    sold for coins with nothing delivered, because only the later festivals carried ``wired``)."""
    from qw_farm.catalog import ORCHARD_WIRED
    lots = [g for fid in F.CONTENT for g in F.content(fid)['goods'] if g['orchard']]
    assert lots and all(g['wired'] == ORCHARD_WIRED for g in lots), [g['id'] for g in lots if g['wired'] != ORCHARD_WIRED]


def test_buying_the_posidelki_voucher_in_the_past_shop_delivers_it():
    f = farm(at=AFTER)
    cmd(f, 'festival_buy', buy('fest_posid_voucher'), AFTER)
    cmd(f, 'festival_buy', buy('fest_posid_graft'), AFTER)
    assert f['inventory'].get('voucher_orchard') == 1 and f['inventory'].get('fest_posid_graft') == 1
    validate_state(f)


def test_posidelki_orchard_lots_bought_before_the_fix_are_delivered_once():
    f = farm(at=AFTER)
    F.state(f)['posidelki-2026'] = dict(tasks={}, bought={'fest_posid_voucher': 1, 'fest_posid_graft': 1, 'fest_posid_lantern': 1},
                                        rewards={}, keepsake=False, tower=False)     # the shape a pre-fix purchase left
    upgrade_state(f, AFTER)
    assert f['inventory'].get('voucher_orchard') == 1 and f['inventory'].get('fest_posid_graft') == 1
    assert 'довезли' in f['events'][0]['text'] and F.state(f)['posidelki-2026']['repaired'] is True
    validate_state(f)
    upgrade_state(f, AFTER + 60)                                                        # a later load gives nothing more
    assert f['inventory'].get('voucher_orchard') == 1 and f['inventory'].get('fest_posid_graft') == 1


def test_a_posidelki_lot_bought_after_the_fix_is_never_delivered_twice():
    f = farm(at=AFTER)
    cmd(f, 'festival_buy', buy('fest_posid_voucher'), AFTER)
    upgrade_state(f, AFTER + 60)
    assert f['inventory'].get('voucher_orchard') == 1 and F.state(f)['posidelki-2026']['repaired'] is True
    g = farm(at=AFTER)
    F.state(g)['posidelki-2026'] = dict(tasks={}, bought={}, rewards={}, keepsake=False, tower=False)
    upgrade_state(g, AFTER)                                                             # settled with nothing owed
    cmd(g, 'festival_buy', buy('fest_posid_graft'), AFTER)
    upgrade_state(g, AFTER + 60)
    assert g['inventory'].get('fest_posid_graft') == 1


def test_the_repair_mark_is_only_valid_on_posidelki_entries():
    f = farm(at=AFTER)
    F.state(f)['new_year-2027'] = dict(tasks={}, bought={}, rewards={}, keepsake=False, tower=False, repaired=True)
    with pytest.raises(FarmError):
        validate_state(f)


def test_no_lot_on_sale_promises_what_the_game_does_not_have():
    """Audit 2026-12-13 (FARM_LOOSE_ENDS 1.3, 1.4): no lot for coins says «ждёт сад» or «когда его подключат»."""
    for fid in F.FESTIVALS:
        for g in F.content(fid)['goods']:
            assert 'ждёт сад' not in g['note'], g['id']
            if F.for_sale(g):
                assert 'подключат' not in g['note'], g['id']
