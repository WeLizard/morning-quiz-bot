"""«Ярмарка выходного дня» and the tray of the day (docs/tasks/FARM_VILLAGE_CONSTRUCTION.md §3.2-3.3)."""
from itertools import permutations

import pytest

from qw_farm import fair_weekend as fw, feathers, tavern
from qw_farm.catalog import ITEMS
from qw_farm.domain import FarmError
from tests.test_farm_village_construction import DAY, T0, World, run

FRIDAY = T0                                      # T0 is the morning of the Moscow day 20000, a Friday
assert fw.weekday(20000) == 4


# ------------------------------------------------------------------------------------------------------------ tray
def test_every_tray_of_ten_weeks_has_one_solution_and_the_week_grows_harder():
    for day in range(20000, 20070):
        p = tavern.puzzle(day)
        places = [dict(zip(p['dishes'], q)) for q in permutations(range(6), len(p['dishes']))]
        solved = [q for q in places if all(tavern._holds(r[:3], q) for r in p['rules'])]
        assert len(solved) == 1 and 2 <= len(p['rules']) <= 6
        assert [d for d in p['solution'] if d] and sorted(d for d in p['solution'] if d) == sorted(p['dishes'])
        wd = tavern.weekday(day)
        assert len(p['dishes']) == (4 if wd >= 5 else 3)
        kinds = {r[0] for r in p['rules']}
        if wd <= 1:
            assert kinds <= set(tavern.ABSOLUTE)                          # Monday, Tuesday: rows and columns
        else:
            assert kinds & set(tavern.RELATIVE)                           # from Wednesday the neighbours speak
        assert all(r[4].startswith(r[3]) for r in p['rules'])             # every condition has its resident
    assert tavern.puzzle(20001) == tavern.puzzle(20001) and tavern.puzzle(20001) != tavern.puzzle(20002)


def test_tray_stamps_bring_a_feather_every_ten():
    farm = {'xp': 0, 'tavern': {'stamps': 23}}
    got = {k: v for k, v in feathers.earned(farm).items() if k.startswith('tray:')}
    assert got == {'tray:1': 1, 'tray:2': 1}
    assert feathers.title('tray:2') == 'Печати трактира: 20'


# ------------------------------------------------------------------------------------------------------------ rules
def test_themes_judges_and_stars():
    for tid, _, _ in fw.THEMES:
        items = fw.theme_items(tid)
        assert len(items) >= 12 and all(not ITEMS[k].get('bound') and not ITEMS[k].get('calling') for k in items)
    week = fw.week_of(20001)
    assert fw.weekend(20001) and fw.weekend(20002) and not fw.weekend(20003) and fw.week_of(20002) == week
    items = fw.theme_items(fw.theme(week)[0])
    kaya, agata, oleg = fw.favourites(week)
    half = len(items) // 2
    assert set(kaya) <= set(items[half:]) and set(agata) <= set(items[:half]) and set(oleg) <= set(items)
    assert fw.judge(items[0], week) == [2 + (items[0] in f) for f in (kaya, agata, oleg)]
    assert fw.judge(items[-1], week)[0] == 4 + (items[-1] in kaya)
    assert [fw.feathers_for(s) for s in (6, 7, 8, 10, 11, 12, 13, 15)] == [0, 0, 1, 1, 2, 2, 3, 3]
    assert {fw.theme(w)[0] for w in range(week, week + 6)} == {t[0] for t in fw.THEMES}


def test_merge_keeps_the_better_week_entry_and_every_feather():
    a = {fw.KEY: dict(week=5, entry=dict(item='bread', total=7), ballista=dict(score=30), feathers={'4': 1})}
    b = {fw.KEY: dict(week=5, entry=dict(item='pie', total=11), ballista=None, feathers={'4': 2, '5': 2})}
    fw.merge(a, b)
    assert a[fw.KEY]['entry']['item'] == 'pie' and a[fw.KEY]['ballista']['score'] == 30
    assert a[fw.KEY]['feathers'] == {'4': 2, '5': 2}


# ------------------------------------------------------------------------------------------------------------ live
async def _village_with_fair(w):
    await w.player('a', lv=30, coins=10_000)
    await w.player('b', lv=30, coins=10_000)
    await w.player('low', lv=5)
    await w.build('a')
    for pid in ('stalls', 'tavern', 'greenhouse', 'fairground', 'road'):
        await w.force(pid, status='done', stage=2, opened_at=T0)


def test_weekend_contest_stars_coins_feathers_board_and_the_ballista():
    async def scenario():
        w = World()
        await _village_with_fair(w)
        week = fw.week_of(20001)
        items = fw.theme_items(fw.theme(week)[0])
        top, cheap = items[-1], items[0]
        await w.grant('a', {top: 2, cheap: 1})
        await w.grant('b', {cheap: 1})
        friday = (await w.build('a'))['fairground']['weekend']
        assert friday['active'] is False and friday['week'] == week and friday['theme']['id'] == fw.theme(week)[0]
        assert [j['name'] for j in friday['judges']] == list(fw.JUDGES)
        with pytest.raises(FarmError) as error:
            await w.cmd('a', 'fair_enter', {'week': week, 'item': top})
        assert error.value.code == 'fair_closed'

        w.now[0] = FRIDAY + DAY                                          # Saturday
        sat = (await w.build('a'))['fairground']['weekend']
        assert sat['active'] and sat['own'][0]['id'] == top and sat['entry'] is None
        coins0 = (await w.farm('a'))['coins']
        res = await w.cmd('a', 'fair_enter', {'week': week, 'item': top})
        stars = fw.judge(top, week)
        farm = await w.farm('a')
        assert f'Всего звёзд: {sum(stars)}' in res['notice'] and farm['inventory'][top] == 1
        assert farm['coins'] > coins0 and farm[fw.KEY]['entry']['stars'] == stars
        assert fw.earned_feathers(farm) == ({f'fair:{week}': fw.feathers_for(sum(stars))} if fw.feathers_for(sum(stars)) else {})
        for data, code in (({'week': week, 'item': cheap}, 'fair_entered'), ({'week': week + 1, 'item': cheap}, 'fair_stale')):
            with pytest.raises(FarmError) as error:
                await w.cmd('a', 'fair_enter', data)
            assert error.value.code == code
        with pytest.raises(FarmError) as error:
            await w.cmd('b', 'fair_enter', {'week': week, 'item': 'wood'})
        assert error.value.code == 'not_in_theme'
        with pytest.raises(FarmError) as error:
            await w.cmd('low', 'fair_enter', {'week': week, 'item': cheap})
        assert error.value.code == 'locked'
        w.now[0] += 3600
        await w.cmd('b', 'fair_enter', {'week': week, 'item': cheap})
        async with w.db.transaction() as unit:                          # a shot of Pukh's ballista this weekend
            farm_b = await unit.by_account(w.players['b'].aid)
            assert fw.record_ballista(farm_b, 420, w.now[0]) and not fw.record_ballista(farm_b, 100, w.now[0])
            await unit.save(farm_b)
        board = (await w.build('a'))['fairground']['weekend']['board']
        na, nb = (await w.farm('a'))['name'], (await w.farm('b'))['name']
        assert [r['name'] for r in board['contest']] == [na, nb] and board['contest'][0]['total'] == sum(stars)
        assert board['contest'][0]['item'] == top and board['ballista'] == [dict(name=nb, score=420)]

        w.now[0] = FRIDAY + 3 * DAY                                       # Monday: the last fair's results stay on the board
        mon = (await w.build('a'))['fairground']['weekend']
        assert not mon['active'] and mon['board']['week'] == week and len(mon['board']['contest']) == 2
        assert mon['entry'] is None and mon['week'] == week + 1
    run(scenario())


def test_the_ballista_counts_only_at_the_weekend_with_the_field_built():
    farm = {'xp': 10 ** 9, 'village_bonus': {'open': ['fairground']}}
    assert not fw.record_ballista(farm, 300, FRIDAY)
    assert fw.record_ballista(farm, 300, FRIDAY + DAY)
    assert not fw.record_ballista({'xp': 10 ** 9, 'village_bonus': {'open': []}}, 300, FRIDAY + DAY)
