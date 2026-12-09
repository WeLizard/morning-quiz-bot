"""Winter dome: the Alchemy blueprint («Записки оранжерейщика») lets a plantation hectare grow through the winter."""
import asyncio
from copy import deepcopy
from datetime import datetime, timezone
import json
import os
from uuid import uuid4

import pytest

from qw_farm import alchemy_notes, catalog, economy, plantations, winter_dome
from qw_farm.construction import merge_effect_state
from qw_farm.domain import FarmError, apply, new_farm, project, validate_state
from qw_farm.persistence import Unit
from qw_farm.service import FarmService, Principal
from storage.database import normalize_database_url

DAY = economy.DAY
SHEETS = {stage for stage, _, _, _ in winter_dome.NOTES}


def moscow(year, month, day):
    return int(datetime(year, month, day, tzinfo=plantations.MOSCOW).timestamp())


WINTER, SPRING = moscow(2027, 12, 1), moscow(2028, 3, 1)
T0 = moscow(2027, 10, 1)


def farm(lv=46, coins=3_000_000, wood=500):
    state = new_farm(str(uuid4()), 'Фермер', T0)
    state.update(xp=catalog.LEVELS[lv - 1], coins=coins, starter_credit=0)
    state['inventory']['wood'] = wood
    return state


def cmd(state, kind, data, at=T0, speed=1):
    return apply(state, state, kind, data, at, 'dome-test', speed)


def error(code, action, *args):
    with pytest.raises(FarmError) as raised:
        action(*args)
    assert raised.value.code == code


def hectare(state, n=1):
    return state['plantations'][n - 1]


def bought(sheets=SHEETS, at=T0):
    state = farm()
    cmd(state, 'buy_plantation', {'step': 1}, at)
    cmd(state, 'buy_plantation', {'step': 2}, at)
    winter_dome.BRIDGE.learn(state, sheets, at)
    return state


def test_blueprint_learns_monotonically_and_is_ready_only_when_whole():
    state = farm()
    bridge = winter_dome.BRIDGE
    assert bridge.learn(state, {'glasshouse_2', 'dyers_1', 'glasshouse_9'}, T0) == ['hotbed']
    assert bridge.learn(state, {'glasshouse_2'}, T0 + 5) == []
    assert not winter_dome.ready(state) and winter_dome.public(state) is None
    assert bridge.learn(state, {'glasshouse_1', 'glasshouse_4'}, T0 + 9) == ['double_glazing', 'winter_dome']
    assert not winter_dome.ready(state)
    assert bridge.learn(state, {'glasshouse_3'}, T0 + 9) == ['heat_stone']
    assert winter_dome.ready(state)
    assert winter_dome.public(state) == {'cost': winter_dome.COST, 'goods': winter_dome.GOODS}
    assert 'dyeworks' not in state
    validate_state(state)


def test_owner_view_hides_partial_blueprint_and_visitor_sees_nothing():
    owner, visitor = farm(), farm()
    winter_dome.BRIDGE.learn(owner, SHEETS - {'glasshouse_4'}, T0)
    view = project(owner, owner, T0)
    assert winter_dome.KEY not in view and 'winter_dome' not in view
    for leak in ('double_glazing', 'hotbed', 'heat_stone', 'Записка', 'glasshouse'):
        assert leak not in json.dumps(view, ensure_ascii=False)
    winter_dome.BRIDGE.learn(owner, SHEETS, T0)
    assert project(owner, owner, T0)['winter_dome'] == {'cost': winter_dome.COST, 'goods': winter_dome.GOODS}
    owner['settings']['visibility'] = 'public'
    seen = project(owner, visitor, T0)
    assert 'winter_dome' not in seen and winter_dome.KEY not in seen


def test_build_needs_the_whole_blueprint_pays_once_and_stays_after_uproot():
    state = bought(SHEETS - {'glasshouse_4'})
    error('locked', cmd, state, 'build_dome', dict(plantation=1, revision=0))
    winter_dome.BRIDGE.learn(state, SHEETS, T0)
    state['inventory']['wood'] = winter_dome.GOODS['wood'] - 1
    error('missing_goods', cmd, state, 'build_dome', dict(plantation=1, revision=0))
    state['inventory']['wood'] = winter_dome.GOODS['wood'] + 7
    coins = state['coins']
    cmd(state, 'build_dome', dict(plantation=1, revision=0))
    assert state['coins'] == coins - winter_dome.COST
    assert state['inventory']['wood'] == 7
    assert hectare(state)['dome'] == T0 and hectare(state)['revision'] == 1
    error('dome_built', cmd, state, 'build_dome', dict(plantation=1, revision=1))
    error('stale_object', cmd, state, 'build_dome', dict(plantation=2, revision=5))
    cmd(state, 'plant_plantation', dict(plantation=1, revision=1, crop='cotton_field'))
    cmd(state, 'uproot_plantation', dict(plantation=1, revision=2))
    assert hectare(state)['dome'] == T0 and hectare(state)['crop'] is None
    assert plantations.owner_view(state, T0)[0]['dome'] is True
    assert plantations.owner_view(state, T0)[1]['dome'] is False
    validate_state(json.loads(json.dumps(state)))


def test_planting_under_a_dome_grows_straight_through_winter():
    state = bought(at=WINTER - DAY)
    cmd(state, 'build_dome', dict(plantation=1, revision=0), WINTER - DAY)
    cmd(state, 'plant_plantation', dict(plantation=1, revision=1, crop='cotton_field'), WINTER - DAY)
    cmd(state, 'plant_plantation', dict(plantation=2, revision=0, crop='cotton_field'), WINTER - DAY)
    domed, open_air = hectare(state, 1)['cycle'], hectare(state, 2)['cycle']
    assert domed['winter_pause'] is False and domed['ready_at'] == WINTER + 3 * DAY
    assert open_air['winter_pause'] is True and open_air['ready_at'] == SPRING + 3 * DAY
    views = plantations.owner_view(state, WINTER + DAY)
    assert [v['state'] for v in views] == ['growing', 'winter']
    cmd(state, 'plantation_auto', dict(plantation=1, revision=2), WINTER + 3 * DAY)
    after = hectare(state, 1)['cycle']
    assert after['winter_pause'] is False and after['ready_at'] == WINTER + 5 * DAY
    validate_state(state)


def test_dome_over_a_sleeping_planting_counts_autumn_growth_and_runs_the_rest_now():
    state = bought(at=WINTER - DAY)
    cmd(state, 'plant_plantation', dict(plantation=1, revision=0, crop='cotton_field'), WINTER - DAY)
    cycle = deepcopy(hectare(state)['cycle'])
    assert cycle['ready_at'] == SPRING + 3 * DAY and cycle['young_until'] == SPRING + DAY
    built = WINTER + 10 * DAY
    assert plantations.owner_view(state, built)[0]['state'] == 'winter'
    cmd(state, 'build_dome', dict(plantation=1, revision=1), built)
    cycle = hectare(state)['cycle']
    # one autumn day of four was grown before winter: three remain, one of them still young
    assert cycle['winter_pause'] is False
    assert cycle['ready_at'] == built + 3 * DAY and cycle['young_until'] == built + DAY
    assert plantations.owner_view(state, built)[0]['state'] == 'young'
    assert plantations.owner_view(state, built + 2 * DAY)[0]['state'] == 'growing'
    validate_state(state)


def test_dome_over_a_ripe_sleeping_planting_only_drops_the_pause():
    state = bought(at=T0)
    cmd(state, 'plant_plantation', dict(plantation=1, revision=0, crop='vineyard'), T0)
    ready = hectare(state)['cycle']['ready_at']
    assert ready < WINTER
    cmd(state, 'build_dome', dict(plantation=1, revision=1), WINTER + DAY)
    assert hectare(state)['cycle']['ready_at'] == ready and hectare(state)['cycle']['winter_pause'] is False
    validate_state(state)


def test_active_time_skips_whole_winters():
    assert plantations.active_between(WINTER - DAY, SPRING + DAY) == 2 * DAY
    assert plantations.active_between(WINTER + DAY, SPRING - DAY) == 0
    assert plantations.active_between(WINTER + DAY, SPRING - DAY, pause=False) == SPRING - WINTER - 2 * DAY
    next_winter = moscow(2028, 12, 1)
    assert plantations.active_between(WINTER - DAY, next_winter + DAY) == DAY + next_winter - SPRING


def test_cotton_sleeps_and_pays_like_a_vineyard_in_winter():
    for crop in ('vineyard', 'cotton_field'):
        assert plantations.upkeep_per_hectare(crop, WINTER + DAY) == catalog.PLANTATION_WINTER_UPKEEP
        assert plantations.upkeep_per_hectare(crop, WINTER - DAY) == catalog.PLANTATION_UPKEEP
        assert plantations.upkeep_per_hectare(crop, WINTER + DAY, True) == catalog.PLANTATION_UPKEEP
    for crop in ('tea_garden', 'coffee_grove', None):
        assert plantations.upkeep_per_hectare(crop, WINTER + DAY) == catalog.PLANTATION_UPKEEP


def test_domed_vineyard_pays_full_upkeep_in_winter():
    assert plantations.upkeep_per_hectare('vineyard', WINTER + DAY) == catalog.PLANTATION_WINTER_UPKEEP
    assert plantations.upkeep_per_hectare('vineyard', WINTER + DAY, True) == catalog.PLANTATION_UPKEEP
    state = bought(at=T0)
    cmd(state, 'plant_plantation', dict(plantation=1, revision=0, crop='vineyard'), T0)
    cmd(state, 'plant_plantation', dict(plantation=2, revision=0, crop='vineyard'), T0)
    cmd(state, 'build_dome', dict(plantation=1, revision=1), T0)
    autumn, winter = (economy.base_upkeep(state, at=at) for at in (T0, WINTER + DAY))
    # only the open-air vineyard rests and pays less; the domed one keeps growing at the full rate
    assert autumn - winter == catalog.PLANTATION_UPKEEP - catalog.PLANTATION_WINTER_UPKEEP


def test_merge_is_union_and_validation_rejects_broken_state():
    main, secondary = farm(), farm()
    winter_dome.BRIDGE.learn(main, {'glasshouse_1'}, T0 + 100)
    winter_dome.BRIDGE.learn(secondary, {'glasshouse_1', 'glasshouse_4'}, T0)
    merge_effect_state(main, secondary, T0 + 200)
    assert main[winter_dome.KEY]['unlocked'] == {'double_glazing': T0, 'winter_dome': T0}
    for value in ([], {'unlocked': {'mordant': T0}}, {'unlocked': {'hotbed': -1}}):
        broken = farm()
        broken[winter_dome.KEY] = value
        error('invalid_state', validate_state, broken)
    state = bought()
    cmd(state, 'plant_plantation', dict(plantation=1, revision=0, crop='cotton_field'))
    hectare(state)['dome'] = T0
    error('invalid_plantations', validate_state, state)  # a sleeping cycle under a dome
    hectare(state)['dome'] = 'yes'
    hectare(state)['cycle']['winter_pause'] = False
    error('invalid_plantations', validate_state, state)


def test_refresh_is_quiet_outside_postgresql():
    class Plain:
        dialect = 'sqlite'
        asynchronous = True

    state = farm()
    assert asyncio.run(alchemy_notes.refresh(Plain(), state, str(uuid4()), T0)) == {}
    assert winter_dome.KEY not in state


@pytest.fixture
def pg_url():
    raw = os.getenv('TEST_DATABASE_URL')
    if not raw:
        pytest.skip('TEST_DATABASE_URL is not configured')
    return normalize_database_url(raw)


def test_seals_of_both_expeditions_reach_the_farm_in_one_open(pg_url):
    from storage.models import AlchemyStageClaim
    from tests.test_farm_oleg_pg import environment, seeded
    from qw_farm import dyeworks

    async def scenario():
        async with environment(pg_url) as env:
            owner, farm_id = await seeded(env, T0)
            claimed = datetime.fromtimestamp(T0, timezone.utc)
            async with env.db.transaction() as session:
                for stage, campaign in [(s, winter_dome.CAMPAIGN) for s in sorted(SHEETS)] + [
                        ('dyers_1', dyeworks.CAMPAIGN), ('glasshouse_9', winter_dome.CAMPAIGN)]:
                    session.add(AlchemyStageClaim(account_id=owner, stage_id=stage, campaign_id=campaign,
                                                  catalog_revision='test', reward={}, claimed_at=claimed))
            async with env.db.transaction() as session:
                service = FarmService(Unit(session, env.schema), Principal(str(owner), 'Игрок'), clock=lambda: T0 + 60)
                shown = (await service.view())['farm']
            assert shown['winter_dome'] == {'cost': winter_dome.COST, 'goods': winter_dome.GOODS}
            assert [r['recipe'] for r in shown['dyeworks']['recipes']] == ['mordant']
            async with env.db.transaction() as session:
                stored = await Unit(session, env.schema).get(farm_id)
            assert stored[winter_dome.KEY] == {'unlocked': {u: T0 + 60 for u in ('double_glazing', 'hotbed', 'heat_stone', 'winter_dome')}}
    asyncio.run(scenario())


@pytest.mark.parametrize('bridge', alchemy_notes.bridges(), ids=lambda b: b.key)
def test_bridge_notes_match_the_alchemy_catalog(bridge):
    from pathlib import Path
    data = json.loads((Path(__file__).resolve().parents[1] / 'minigames/alchemia-1.0/data.json').read_text(encoding='utf-8'))
    campaign = next(c for c in data['campaigns'] if c['id'] == bridge.campaign)
    assert [(s['id'], s['riddle']) for s in campaign['stages']] == [(stage, [unlock]) for stage, unlock, _, _ in bridge.notes]
    assert [s['title'] for s in campaign['stages']] == [title for _, _, _, title in bridge.notes]
