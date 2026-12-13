"""«Кооператив», stage 1 (docs/tasks/FARM_COOPERATIVE.md): founding, invites, the shared building site, the elevator, the
flour mill, the truck's runs, the residents and the payout by shares. Runs on the local SQLite harness (``DemoDatabase``)
through FarmService, the same path as the game's commands.
"""
import asyncio
from types import SimpleNamespace
from uuid import uuid4

import pytest
import sqlalchemy as sa

from qw_farm import coop, economy, progression
from qw_farm.catalog import LEVELS, full_level
from qw_farm.domain import FarmError, new_farm, validate_state
from qw_farm.expansion import upgrade_state
from qw_farm.persistence import DemoDatabase
from qw_farm.service import FarmService, Principal

DAY = 86400
T0 = 20_000 * DAY - economy.TZ_OFFSET + 9 * 3600       # 09:00 Moscow
N = [0]


def key():
    N[0] += 1
    return f'cmd-coop-{N[0]:06d}'


class World:
    def __init__(self):
        self.db = DemoDatabase(':memory:')
        self.now = [T0]
        self.players = {}

    async def player(self, name, lv=51, coins=2_000_000, items=None, calling=None):
        aid = uuid4()
        async with self.db.transaction() as unit:
            await unit.execute(self.db.accounts.insert().values(id=aid, name=name, recovery_hash=uuid4().hex * 2))
            farm = upgrade_state(new_farm(str(uuid4()), name, self.now[0]))
            farm.update(xp=LEVELS[lv - 1], coins=coins)
            farm['inventory'].update(items or {})
            if calling:
                farm['calling'] = {'main': calling, 'second': None, 'points': {}, 'season': None}
            progression.touch(farm, self.now[0])
            validate_state(farm)
            await unit.save(farm, aid)
            self.players[name] = SimpleNamespace(aid=aid, fid=farm['id'])
        return self.players[name]

    async def run(self, name, fn):
        p = self.players[name]
        async with self.db.transaction() as unit:
            service = FarmService(unit, Principal(str(p.aid), name), clock=lambda: self.now[0])
            return await fn(service, unit)

    async def cmd(self, name, kind, data=None, command_id=None):
        return await self.run(name, lambda s, u: s.command(command_id or key(), kind, data or {}, None))

    async def view(self, name):
        return (await self.run(name, lambda s, u: s.view()))['farm']

    async def coop(self, name):
        return (await self.view(name))['cooperative']

    async def farm(self, name):
        return await self.run(name, lambda s, u: u.by_account(self.players[name].aid))

    async def grant(self, name, items=None, coins=0):
        async with self.db.transaction() as unit:
            farm = await unit.by_account(self.players[name].aid)
            for k, q in (items or {}).items():
                farm['inventory'][k] = farm['inventory'].get(k, 0) + q
            farm['coins'] += coins
            await unit.save(farm)

    async def neighbours(self, a, b):
        async with self.db.transaction() as unit:
            fa = await unit.by_account(self.players[a].aid)
            fb = await unit.by_account(self.players[b].aid)
            fa['neighbors'][fb['id']] = {'status': 'accepted'}
            fb['neighbors'][fa['id']] = {'status': 'accepted'}
            await unit.save(fa)
            await unit.save(fb)


def run(coro):
    return asyncio.run(coro)


async def build_all(w, name):
    """Fund the three buildings in full from one player's farm."""
    need = {}
    for b in coop.ORDER_BUILD:
        for k, q in coop.BUILDINGS[b]['goods'].items():
            need[k] = need.get(k, 0) + q
    await w.grant(name, need, coins=sum(v['coins'] for v in coop.BUILDINGS.values()))
    for b in coop.ORDER_BUILD:
        await w.cmd(name, 'coop_build', {'building': b, 'coins': coop.BUILDINGS[b]['coins'], 'items': dict(coop.BUILDINGS[b]['goods'])})


# ----------------------------------------------------------------------------------------------------------- pure rules
def test_orders_are_the_same_for_every_reader_and_fit_the_truck():
    st = coop.blank(uuid4(), 'x', T0)
    day = coop.moscow_day(T0)
    a, b = coop.orders(st, day), coop.orders(st, day)
    assert a == b and len(a) == coop.ORDERS_A_DAY
    assert all(2 <= o['qty'] <= coop.TRUCK_SACKS and o['pay'] == o['qty'] * coop.SACKS[o['sack']]['price'] * 130 // 100 for o in a)
    st['members']['x'] = {'calling': 'trader'}
    assert len(coop.orders(st, day)) == coop.ORDERS_A_DAY + 1


def test_shares_keep_seven_days_and_the_residents_part_goes_to_the_treasury():
    st = coop.blank(uuid4(), 'x', T0)
    st['members'] = {'a': {}, 'b': {}}
    d = 100
    coop._add_share(st, 'a', d - 8, 999_999)          # too old: dropped by the window
    coop._add_share(st, 'a', d, 3000)
    coop._add_share(st, 'b', d - 1, 1000)
    coop._add_share(st, 'residents', d, 6000)
    coop._payout(st, 10_000, d, T0)
    assert st['owed'] == {'a': 9000 * 3000 // 10000, 'b': 9000 * 1000 // 10000}
    assert st['treasury'] == 10_000 - sum(st['owed'].values())


# ----------------------------------------------------------------------------------------------------------- service
def test_locked_below_level_51_and_founded_from_51():
    async def go():
        w = World()
        await w.player('low', lv=50)
        await w.player('top', lv=51)
        with pytest.raises(FarmError) as e:
            await w.cmd('low', 'coop_found')
        assert e.value.code == 'locked'
        assert (await w.coop('low'))['unlocked'] is False
        await w.cmd('top', 'coop_found')
        view = await w.coop('top')
        assert view['coop']['members'][0]['me'] and view['coop']['build']['elevator']['stage'] == 0
        with pytest.raises(FarmError):
            await w.cmd('top', 'coop_found')
    run(go())


def test_residents_help_the_site_every_day_and_a_long_break_is_not_replayed():
    async def go():
        w = World()
        await w.player('a')
        await w.cmd('a', 'coop_found')
        w.now[0] += DAY
        assert (await w.coop('a'))['coop']['build']['elevator']['coins'] == coop.RESIDENT_COINS
        w.now[0] += 60 * DAY
        got = (await w.coop('a'))['coop']['build']['elevator']['coins']
        assert got == coop.RESIDENT_COINS * (1 + coop.CATCH_UP_DAYS)
    run(go())


def test_full_chain_build_deliver_mill_run_and_payout_by_shares():
    async def go():
        w = World()
        await w.player('a')
        await w.player('b')
        await w.cmd('a', 'coop_found')
        await w.neighbours('a', 'b')
        b_fid = w.players['b'].fid
        await w.cmd('a', 'coop_invite', {'farm': b_fid})
        invites = (await w.coop('b'))['invites']
        assert len(invites) == 1
        await w.cmd('b', 'coop_join', {'coop': invites[0]['id']})
        xp0 = (await w.farm('a'))['xp']
        await build_all(w, 'a')
        view = (await w.coop('a'))['coop']
        assert all(v['built'] and v['stage'] == 2 for v in view['build'].values())
        assert (await w.farm('a'))['xp'] > xp0
        with pytest.raises(FarmError):
            await w.cmd('a', 'coop_build', {'building': 'garage', 'coins': 1})
        # the first order of the day: grain for its sacks in, the sacks milled on both lines, then the run
        order = view['orders'][0]
        inputs = {k: q * order['qty'] for k, q in coop.SACKS[order['sack']]['inputs'].items()}
        before = (await w.farm('b'))['inventory']
        await w.grant('b', inputs)
        await w.cmd('b', 'coop_deliver', {'items': inputs})
        inv_b = (await w.farm('b'))['inventory']
        assert all(inv_b.get(k, 0) == before.get(k, 0) for k in inputs)   # exactly what was sent left the farm
        left = order['qty']
        while left:
            for who in ('a', 'b')[:min(2, left)]:
                await w.cmd(who, 'coop_mill', {'sack': order['sack']})
                left -= 1
            if left:
                with pytest.raises(FarmError) as e:
                    await w.cmd('a', 'coop_mill', {'sack': order['sack']})
                assert e.value.code == 'busy'
            w.now[0] += coop.BATCH_SECONDS
        view = (await w.coop('a'))['coop']
        assert view['sacks'] == {order['sack']: order['qty']} and view['lines'] == []
        coins_b = (await w.farm('b'))['coins']
        await w.cmd('a', 'coop_run', {'order': order['id']})
        with pytest.raises(FarmError) as e:
            await w.cmd('a', 'coop_run', {'order': order['id']})
        assert e.value.code in ('busy', 'stale_order')
        w.now[0] += order['seconds']
        await w.view('b')                                   # b's own visit collects b's part of the pay
        got_b = (await w.farm('b'))['coins'] - coins_b
        assert got_b > 0
        assert any('доля выручки' in e['text'] for e in (await w.farm('b'))['events'])
    run(go())


def test_join_needs_an_invite_and_leaving_keeps_the_building_site():
    async def go():
        w = World()
        await w.player('a')
        await w.player('c')
        await w.cmd('a', 'coop_found')
        cid = (await w.coop('a'))['coop']['id']
        with pytest.raises(FarmError) as e:
            await w.cmd('c', 'coop_join', {'coop': cid})
        assert e.value.code == 'not_invited'
        with pytest.raises(FarmError) as e:
            await w.cmd('a', 'coop_invite', {'farm': w.players['c'].fid})
        assert e.value.code == 'not_neighbor'
        await w.cmd('a', 'coop_build', {'building': 'elevator', 'coins': 50_000})
        await w.cmd('a', 'coop_leave')
        assert (await w.coop('a'))['coop'] is None
        assert 'cooperative' not in (await w.farm('a'))
    run(go())


def test_a_repeated_command_id_does_not_pay_twice():
    async def go():
        w = World()
        await w.player('a')
        await w.cmd('a', 'coop_found')
        await w.cmd('a', 'coop_build', {'building': 'elevator', 'coins': 10_000}, command_id='cmd-coop-same-1')
        await w.cmd('a', 'coop_build', {'building': 'elevator', 'coins': 10_000}, command_id='cmd-coop-same-1')
        assert (await w.coop('a'))['coop']['build']['elevator']['coins'] == 10_000
    run(go())


def test_mill_waits_for_the_elevator_and_grain_waits_for_the_elevator():
    async def go():
        w = World()
        await w.player('a', items={'wheat': 100})
        await w.cmd('a', 'coop_found')
        with pytest.raises(FarmError) as e:
            await w.cmd('a', 'coop_build', {'building': 'mill', 'coins': 1000})
        assert e.value.code == 'locked'
        with pytest.raises(FarmError) as e:
            await w.cmd('a', 'coop_deliver', {'items': {'wheat': 100}})
        assert e.value.code == 'locked'
    run(go())


def test_sacks_go_to_the_farm_for_the_members_own_share_only():
    async def go():
        w = World()
        await w.player('a')
        await w.player('b')
        await w.cmd('a', 'coop_found')
        await w.neighbours('a', 'b')
        await w.cmd('a', 'coop_invite', {'farm': w.players['b'].fid})
        await w.cmd('b', 'coop_join', {'coop': (await w.coop('b'))['invites'][0]['id']})
        await build_all(w, 'a')
        flour = coop.SACKS['fine_flour']['inputs']
        await w.grant('a', {k: 2 * q for k, q in flour.items()})
        await w.cmd('a', 'coop_deliver', {'items': {k: 2 * q for k, q in flour.items()}})
        for _ in range(2):
            await w.cmd('a', 'coop_mill', {'sack': 'fine_flour'})
        w.now[0] += coop.BATCH_SECONDS
        view = (await w.coop('a'))['coop']
        assert view['sacks'] == {'fine_flour': 2} and view['my_share'] > 2 * 1900
        # a new member without contributions takes nothing; groats have no use on the farm
        with pytest.raises(FarmError) as e:
            await w.cmd('b', 'coop_take', {'sack': 'fine_flour', 'qty': 1})
        assert e.value.code == 'share_too_small'
        with pytest.raises(FarmError):
            await w.cmd('a', 'coop_take', {'sack': 'groats_rice', 'qty': 1})
        with pytest.raises(FarmError) as e:
            await w.cmd('a', 'coop_take', {'sack': 'fine_flour', 'qty': 3})
        assert e.value.code == 'not_enough'
        flour0 = (await w.farm('a'))['inventory'].get('flour', 0)
        share0 = view['my_share']
        await w.cmd('a', 'coop_take', {'sack': 'fine_flour', 'qty': 1})
        assert (await w.farm('a'))['inventory']['flour'] == flour0 + 40
        view = (await w.coop('a'))['coop']
        assert view['sacks'] == {'fine_flour': 1} and view['my_share'] == share0 - 1900
    run(go())


def test_spending_the_share_takes_the_newest_days_first():
    st = coop.blank(uuid4(), 'x', T0)
    d = 100
    coop._add_share(st, 'a', d - 6, 1000)       # about to leave the window
    coop._add_share(st, 'a', d - 1, 500)
    coop._add_share(st, 'a', d, 700)
    coop._spend_share(st, 'a', d, 1000)
    assert st['shares']['a'] == {str(d - 6): 1000, str(d - 1): 200}
    assert coop.own_share(st, 'a', d) == 1200
