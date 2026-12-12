"""«Золотые перья», stage 1 (docs/tasks/FARM_GOLDEN_FEATHERS.md): free feathers from facts of the farm, granted once
per key into the account's journal, shown on the owner's card; the pheasants' item is «Фазанье перо» now."""
import asyncio
import tempfile
from pathlib import Path
from uuid import uuid4

from qw_farm import feathers
from qw_farm.catalog import ITEMS, LEVELS
from qw_farm.domain import new_farm, validate_state
from qw_farm.expansion import upgrade_state
from qw_farm.persistence import DemoDatabase
from qw_farm.progression import moscow_day
from qw_farm.service import FarmService, Principal

NOW = 1_800_000_000


def farm(level=1, days=0):
    s = upgrade_state(new_farm(str(uuid4()), 'Перья', NOW), NOW)
    s.update(xp=LEVELS[level - 1], coins=500)
    if days:
        s['login_week'] = dict(day=-1, total=days)
    return s


def test_earned_counts_chests_statue_levels_lands_and_fairs():
    s = farm(level=17, days=100)
    s['star_map'] = dict(lands={'flood_meadows': dict(ch=4, read=4), 'steppe_kurgan': dict(ch=4, read=3)}, finale=False)
    s['festivals'] = {'new_year-2027': dict(tasks={'t1': 1}, bought={}, rewards={}, keepsake=False, tower=False),
                      'maslenitsa-2027': dict(tasks={}, bought={'x': 1}, rewards={}, keepsake=False, tower=False)}
    got = feathers.earned(s)
    assert [k for k in got if k.startswith('week:')] == [f'week:{n}' for n in range(1, 15)]   # 100 days: 14 chests
    assert got['statue:plaque'] == 10 and got['statue:bronze'] == 20 and 'statue:silver' not in got
    assert [k for k in got if k.startswith('level:')] == ['level:5', 'level:10', 'level:15']
    assert got['land:flood_meadows'] == 5 and 'land:steppe_kurgan' not in got   # a land counts at its fourth chapter
    assert got['fest:new_year-2027'] == 3 and 'fest:maslenitsa-2027' not in got   # only a fair with a handed-in task
    assert sum(got.values()) == 14 * 3 + 30 + 15 + 5 + 3
    assert feathers.earned(farm()) == {}


def test_words_and_titles():
    assert [feathers.phrase(n) for n in (1, 3, 10, 11, 21, 24)] == [
        '1 золотое перо', '3 золотых пера', '10 золотых перьев', '11 золотых перьев', '21 золотое перо', '24 золотых пера']
    assert feathers.title('week:4') == 'Сундук недели Филиныча №4'
    assert feathers.title('statue:gold') == 'Статуя: Золотой Филиныч'
    assert feathers.title('level:20') == '20-й уровень фермы'
    assert feathers.title('fest:new_year-2027') == 'Праздник: Новый год'
    assert feathers.notice([('week:1', 3), ('statue:plaque', 10)]) == ''   # the farm's own text names these
    assert feathers.notice([('level:10', 5)]) == ' 10-й уровень фермы: +5 золотых перьев.'


def test_the_pheasants_feather_has_its_own_name():
    assert ITEMS['golden_feather']['name'] == 'Фазанье перо'


def run(fn):
    with tempfile.TemporaryDirectory() as tmp:
        db = DemoDatabase(Path(tmp) / 'farm.db')
        try:
            return asyncio.run(fn(db))
        finally:
            db.engine.dispose()


async def seed(db, state):
    account = uuid4()
    async with db.transaction() as unit:
        await unit.execute(db.accounts.insert().values(id=account, name='Перья', recovery_hash=uuid4().hex))
        validate_state(state)
        await unit.save(state, account)
    return account


def service(unit, account, at=NOW):
    return FarmService(unit, Principal(str(account), 'Перья'), clock=lambda: at)


def test_opening_the_farm_pays_what_was_earned_before_feathers_existed_and_only_once():
    async def scenario(db):
        account = await seed(db, farm(level=12, days=30))
        async with db.transaction() as unit:
            first = (await service(unit, account).open())['farm']['golden_feathers']
        async with db.transaction() as unit:
            again = (await service(unit, account).open())['farm']['golden_feathers']
        return first, again
    first, again = run(scenario)
    assert first['balance'] == again['balance'] == 4 * 3 + 10 + 2 * 5   # four chests, the plaque, levels 5 and 10
    assert {r['key'] for r in first['journal']} == {'week:1', 'week:2', 'week:3', 'week:4', 'statue:plaque', 'level:5', 'level:10'}


def test_the_seventh_claim_names_the_chest_feathers_and_a_replay_never_pays_twice():
    async def scenario(db):
        account = await seed(db, farm(level=3, days=6))
        async with db.transaction() as unit:
            result = await service(unit, account).command('claim-week-day-7', 'claim_login', {})
        async with db.transaction() as unit:
            replay = await service(unit, account).command('claim-week-day-7', 'claim_login', {})
        async with db.transaction() as unit:
            wallet = (await service(unit, account).open())['farm']['golden_feathers']
        return result, replay, wallet
    result, replay, wallet = run(scenario)
    assert 'день 7 — мёд ×1, варенье ×1' in result['notice'] and result['notice'].endswith('3 золотых пера.')
    assert result['golden_feathers']['balance'] == 3 and replay == result
    assert wallet['balance'] == 3 and [r['title'] for r in wallet['journal']] == ['Сундук недели Филиныча №1']


def test_a_level_reached_by_a_command_is_announced():
    async def scenario(db):
        s = farm(level=4, days=0)
        s['xp'] = LEVELS[4] - 1   # one XP short of level 5
        s['login_week'] = dict(day=moscow_day(NOW) - 1, total=0)
        account = await seed(db, s)
        async with db.transaction() as unit:
            before = (await service(unit, account).open())['farm']['golden_feathers']['balance']
        async with db.transaction() as unit:
            await unit.execute(db.schema['states'].update().values(xp=LEVELS[4]))
        async with db.transaction() as unit:
            result = await service(unit, account).command('claim-week-day-1', 'claim_login', {})
        return before, result
    before, result = run(scenario)
    assert before == 0
    assert result['notice'].endswith(' 5-й уровень фермы: +5 золотых перьев.')
    assert result['golden_feathers']['balance'] == 5
