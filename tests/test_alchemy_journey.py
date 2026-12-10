"""Verified expeditions and replay boundaries in private disposable PG schemas."""
import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from decimal import Decimal
import json
import time
from uuid import UUID

import httpx
import pytest
from sqlalchemy import func, inspect, select, text

from domain.alchemy_journey import catalog_revision, validate_stage
from storage.alchemy import AlchemyService, BASE_ELEMENTS, load_catalog
from storage.guest_accounts import GuestAccounts
from storage.mini_app import MiniAppError
from storage.models import (Account, AchievementGrant, AlchemyClaimCommand,
    AlchemyCraftCommand, AlchemyProgress, AlchemyStageClaim, User)
from tests.local_database import isolated_database
from tests.test_postgres_members import pg_env
from tests.test_mini_app import ORIGIN, TOKEN, signed
from web.mini_app import MiniAppSettings, create_app

CATALOG = load_catalog()
REVISION = CATALOG.revision


def chain(goals):
    opened, used, result = set(BASE_ELEMENTS), set(), []
    while not set(goals) <= opened:
        candidates = [(key, recipe) for key, recipe in CATALOG.recipes.items()
                      if key not in used and {recipe[0], recipe[1]} <= opened]
        assert candidates, 'Catalog goals must be reachable'
        for key, recipe in candidates:
            used.add(key)
            if recipe[2] not in opened:
                opened.add(recipe[2])
                result.append(recipe)
    return result


async def guest(db):
    profile, raw = await GuestAccounts(db).start()
    return AlchemyService(db), raw, profile['account_id']


async def craft_goals(service, raw, account_id, goals):
    for index, recipe in enumerate(chain(goals)):
        response = await service.guest_craft(raw, expected_account_id=account_id,
            command_id=f'chain-{index:04d}', ingredient_a=recipe[0], ingredient_b=recipe[1])
        assert response['verified'] is True and response['awarded'] == 0


async def no_auto_claim(*_args):
    return []


def test_domain_requires_opened_result_and_previous_stages():
    stage = CATALOG.stages['garden1']
    with pytest.raises(ValueError, match='Открытия'):
        validate_stage(stage, claimed=[], discovered=[],
            crafted=CATALOG.recipe_keys, recipes=CATALOG.recipes)
    with pytest.raises(ValueError, match='Опыт'):
        validate_stage(stage, claimed=[], discovered=stage.goals,
            crafted=[], recipes=CATALOG.recipes)
    with pytest.raises(ValueError, match='предыдущие'):
        validate_stage(CATALOG.stages['garden2'], claimed=[],
            discovered=CATALOG.element_ids,
            crafted=CATALOG.recipe_keys, recipes=CATALOG.recipes)
    raw = {'x': [1, 2], 'y': 3}
    assert catalog_revision(raw) == catalog_revision({'y': 3, 'x': [1, 2]})
    assert catalog_revision(raw) != catalog_revision({'x': [1, 3], 'y': 3})


def test_guest_false_pair_reverifies_only_after_legitimate_chain(pg_env):
    async def run():
        async with isolated_database(pg_env) as (db, _):
            service, raw, account_id = await guest(db)
            first = await service.guest_craft(raw, expected_account_id=account_id,
                command_id='unverified-pair-01', ingredient_a='air', ingredient_b='steam')
            assert first['verified'] is False
            await service.guest_craft(raw, expected_account_id=account_id,
                command_id='verify-steam-0001', ingredient_a='fire', ingredient_b='water')
            # Reproduce the previous DB invariant in this test's private schema:
            # it blocks the same pair even after its prerequisites are verified.
            async with db.engine.begin() as connection:
                await connection.exec_driver_sql('ALTER TABLE alchemy_craft_commands ADD CONSTRAINT uq_alchemy_craft_account_recipe UNIQUE (account_id, ingredient_a, ingredient_b)')
            with pytest.raises(MiniAppError) as old_constraint:
                await service.guest_craft(raw, expected_account_id=account_id,
                    command_id='verified-pair-0002', ingredient_a='steam', ingredient_b='air')
            assert old_constraint.value.status == 409
            async with db.engine.begin() as connection:
                await connection.exec_driver_sql('ALTER TABLE alchemy_craft_commands DROP CONSTRAINT uq_alchemy_craft_account_recipe')
            second = await service.guest_craft(raw, expected_account_id=account_id,
                command_id='verified-pair-0002', ingredient_a='steam', ingredient_b='air')
            assert second['verified'] is True and second['result'] == first['result']
            assert (await service.guest_craft(raw, expected_account_id=account_id,
                command_id='unverified-pair-01', ingredient_a='air', ingredient_b='steam')) == first
            with pytest.raises(MiniAppError) as error:
                await service.guest_craft(raw, expected_account_id=account_id,
                    command_id='verified-pair-0002', ingredient_a='earth', ingredient_b='earth')
            assert error.value.status == 409
            async with db.transaction() as session:
                assert await session.scalar(select(func.count()).select_from(User)) == 0
                assert await session.scalar(select(func.count()).select_from(AchievementGrant)) == 0
                assert await session.scalar(select(func.count()).select_from(AlchemyCraftCommand)) == 3
                assert (await session.get(AlchemyProgress, UUID(account_id))).points_total == Decimal('0')
    asyncio.run(run())


def test_import_counts_claim_replay_concurrency_snapshot_and_ownership(pg_env, monkeypatch):
    # The manual claim command is checked here on its own; automatic sealing has its own test.
    monkeypatch.setattr('application.alchemy_journey.claim_ready', no_auto_claim)
    async def run():
        async with isolated_database(pg_env) as (db, _):
            service, raw, account_id = await guest(db)
            command = {'command_id': 'claim-recovery-0001', 'stage_id': 'garden1',
                       'catalog_revision': REVISION}
            with pytest.raises(MiniAppError) as error:
                await service.guest_claim_stage(raw, expected_account_id=account_id, **command)
            assert error.value.code == 'stage_ineligible'
            async with db.transaction() as session:
                assert await session.scalar(select(func.count()).select_from(AlchemyClaimCommand)) == 0
            # Offline and pre-check discoveries are the player's own: they count for stages.
            await service.guest_sync(raw, expected_account_id=account_id,
                discovered=CATALOG.element_ids, crafted=CATALOG.recipe_keys, attempts=99999)
            responses = await asyncio.gather(*[service.guest_claim_stage(raw,
                expected_account_id=account_id, **{**command, 'command_id': f'claim-concurrent-{i:02d}'})
                for i in range(5)])
            assert sum(r['awarded_expedition_points'] for r in responses) == 10
            assert all(r['expedition_points'] == 10 for r in responses)
            replayed = await asyncio.gather(*[service.guest_claim_stage(raw,
                expected_account_id=account_id, **{**command, 'command_id': 'claim-concurrent-00'})
                for _ in range(3)])
            assert all(result == responses[0] for result in replayed)
            first = await service.guest_claim_stage(raw, expected_account_id=account_id, **command)
            assert first['awarded_expedition_points'] == 0
            with pytest.raises(MiniAppError) as reused:
                await service.guest_claim_stage(raw, expected_account_id=account_id,
                    **{**command, 'stage_id': 'garden2'})
            assert reused.value.code == 'command_reused'
            # Reward/receipt remains a snapshot even if a later catalog changes.
            with monkeypatch.context() as patch:
                from dataclasses import replace
                patch.setattr('application.alchemy_journey.load_catalog',
                              lambda: replace(CATALOG, revision='f' * 64))
                assert await service.guest_claim_stage(raw, expected_account_id=account_id, **command) == first
            restored = await AlchemyService(db).guest_progress(raw)
            assert restored['claims'] == ['garden1'] and restored['expedition_points'] == 10
            assert restored['crafted'] and restored['attempts'] == 99999
            assert restored['claim_receipts'][0]['reward'] == {'points': 10, 'seal': CATALOG.stages['garden1'].seal}
            _, other_raw, other_id = await guest(db)
            with pytest.raises(MiniAppError) as owner:
                await service.guest_claim_stage(other_raw, expected_account_id=other_id, **command)
            assert owner.value.code == 'command_reused'
            assert (await service.guest_progress(other_raw))['claims'] == []
            with pytest.raises(MiniAppError) as stale:
                await service.guest_claim_stage(raw, expected_account_id=account_id,
                    **{**command, 'command_id': 'stale-catalog-001', 'catalog_revision': '0' * 64})
            assert stale.value.code == 'catalog_changed'
            async with db.transaction() as session:
                assert await session.scalar(select(func.count()).select_from(AlchemyStageClaim)) == 1
                (await session.get(Account, UUID(account_id))).moderation_revision += 1
            with pytest.raises(MiniAppError) as blocked:
                await service.guest_claim_stage(raw, expected_account_id=account_id, **command)
            assert blocked.value.status == 401
    asyncio.run(run())


def test_stages_seal_themselves_from_any_discovery(pg_env):
    async def run():
        async with isolated_database(pg_env) as (db, _):
            service, raw, account_id = await guest(db)
            stage = CATALOG.stages['garden1']
            seen = []
            for index, recipe in enumerate(chain(stage.goals)):
                done = await service.guest_craft(raw, expected_account_id=account_id,
                    command_id=f'auto-chain-{index:04d}', ingredient_a=recipe[0], ingredient_b=recipe[1])
                seen.append(done['claims'])
            # Sealed by the craft that opened the last goal, not before.
            assert seen[0] == [] and done['claims'] == ['garden1']
            assert done['expedition_points'] == stage.points
            # Old offline progress opened long ago seals every stage it covers, in campaign order.
            _, old_raw, old_id = await guest(db)
            imported = await service.guest_sync(old_raw, expected_account_id=old_id,
                discovered=CATALOG.element_ids, crafted=CATALOG.recipe_keys, attempts=10)
            assert imported['claims'] and set(imported['claims']) == set(CATALOG.stages)
            assert imported['expedition_points'] == sum(item.points for item in CATALOG.stages.values())
            again = await service.guest_sync(old_raw, expected_account_id=old_id)
            assert again['claims'] == imported['claims'] and again['awarded'] == 0
            async with db.transaction() as session:
                progress = await session.get(AlchemyProgress, UUID(old_id))
                # Stages count by the collection; rated progress and points stay server-checked.
                assert set(progress.verified_discovered) == BASE_ELEMENTS
                assert progress.points_total == Decimal('0')
    asyncio.run(run())


def test_mini_cookie_switch_cannot_write_or_project_into_original_actor(pg_env):
    async def run():
        now = int(time.time())
        async with isolated_database(pg_env) as (db, _):
            app = create_app(database=db, settings=MiniAppSettings(TOKEN, ORIGIN, offline=True), clock=lambda: now)
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=ORIGIN) as client:
                for user_id in (981020000061, 981020000062):
                    response = await client.post('/api/mini/session', json={
                        'init_data': signed(user_id, date=now, query_id=f'actor-fence-{user_id}')})
                    assert response.status_code == 200
                    assert (await client.get('/api/mini/me')).json()['user_id'] == str(user_id)
                headers = {'Origin': ORIGIN, 'X-Mini-CSRF': '1', 'X-Mini-User': '981020000061'}
                cases = [('sync', {'discovered': ['steam']}),
                    ('craft', {'command_id': 'actor-fence-craft-01', 'ingredient_a': 'water', 'ingredient_b': 'fire'}),
                    ('claim-stage', {'command_id': 'actor-fence-claim-01', 'stage_id': 'garden1', 'catalog_revision': REVISION})]
                for route, payload in cases:
                    response = await client.post('/api/mini/alchemy/' + route, headers=headers, json=payload)
                    assert response.status_code == 409 and response.json()['code'] == 'profile_changed'
                projection = await client.get('/api/mini/alchemy', headers=headers)
                assert projection.status_code == 409 and projection.json()['code'] == 'profile_changed'
                async with db.transaction() as session:
                    for model in (AlchemyProgress, AlchemyCraftCommand, AlchemyStageClaim, AlchemyClaimCommand):
                        assert await session.scalar(select(func.count()).select_from(model)) == 0
                accepted = await client.post('/api/mini/alchemy/sync', headers={**headers, 'X-Mini-User': '981020000062'}, json={'discovered': ['steam']})
                assert accepted.status_code == 200
                assert (await client.post('/api/mini/alchemy/sync', headers={'Origin': ORIGIN, 'X-Mini-CSRF': '1'}, json={})).status_code == 422
    asyncio.run(run())


def test_guest_logout_and_expiry_reject_claim_without_receipt(pg_env):
    async def run():
        from storage.models import GuestSession
        from storage.guest_accounts import credential_hash
        async with isolated_database(pg_env) as (db, _):
            service, raw, account_id = await guest(db)
            command = {'expected_account_id': account_id, 'command_id': 'ended-session-claim',
                       'stage_id': 'garden1', 'catalog_revision': REVISION}
            await GuestAccounts(db).logout(raw)
            with pytest.raises(MiniAppError) as logout:
                await service.guest_claim_stage(raw, **command)
            assert logout.value.status == 401
            _, expired, expired_id = await guest(db)
            async with db.transaction() as session:
                (await session.get(GuestSession, GuestSession.key(credential_hash(expired)))).expires_at = datetime(2000, 1, 1, tzinfo=timezone.utc)
            with pytest.raises(MiniAppError) as expiry:
                await service.guest_claim_stage(expired, **{**command, 'expected_account_id': expired_id})
            assert expiry.value.status == 401
            async with db.transaction() as session:
                assert await session.scalar(select(func.count()).select_from(AlchemyClaimCommand)) == 0
                assert await session.scalar(select(func.count()).select_from(AlchemyStageClaim)) == 0
    asyncio.run(run())


def test_claim_failure_after_insert_rolls_back_claim_and_receipt(pg_env, monkeypatch):
    async def run():
        import application.alchemy_journey as journey
        async with isolated_database(pg_env) as (db, _):
            service, raw, account_id = await guest(db)
            monkeypatch.setattr('application.alchemy_journey.claim_ready', no_auto_claim)
            await craft_goals(service, raw, account_id, CATALOG.stages['garden1'].goals)
            original, calls = journey.journey_projection, []
            async def fail_after_claim(session, actor):
                calls.append(actor)
                if len(calls) == 2:
                    raise RuntimeError('synthetic projection failure')
                return await original(session, actor)
            with monkeypatch.context() as patch:
                patch.setattr(journey, 'journey_projection', fail_after_claim)
                with pytest.raises(RuntimeError, match='synthetic'):
                    await service.guest_claim_stage(raw, expected_account_id=account_id,
                        command_id='rollback-claim-01', stage_id='garden1', catalog_revision=REVISION)
            async with db.transaction() as session:
                assert await session.scalar(select(func.count()).select_from(AlchemyStageClaim)) == 0
                assert await session.scalar(select(func.count()).select_from(AlchemyClaimCommand)) == 0
            assert (await service.guest_claim_stage(raw, expected_account_id=account_id,
                command_id='rollback-claim-01', stage_id='garden1', catalog_revision=REVISION))['awarded_expedition_points'] == 10
    asyncio.run(run())


@pytest.mark.parametrize('identity', ['guest', 'mini'])
def test_http_strict_auth_claim_and_restore(pg_env, identity):
    async def run():
        now = int(time.time())
        async with isolated_database(pg_env) as (db, _):
            app = create_app(database=db, settings=MiniAppSettings(TOKEN, ORIGIN, offline=True), clock=lambda: now)
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=ORIGIN) as client:
                prefix = '/api/' + identity + '/alchemy'
                headers = {'Origin': ORIGIN, 'X-Guest-CSRF' if identity == 'guest' else 'X-Mini-CSRF': '1'}
                if identity == 'guest':
                    profile = await client.post('/api/guest/start', headers=headers)
                    account_id = profile.json()['account_id']
                    headers['X-Guest-Account'] = account_id
                else:
                    response = await client.post('/api/mini/session', json={'init_data': signed(981020000029, date=now, query_id='alchemy-claim-test')})
                    assert response.status_code == 200, response.text
                    headers['X-Mini-User'] = '981020000029'
                    async with db.transaction() as session:
                        account_id = str((await session.get(User, 981020000029)).account_id)
                body = {'command_id': 'http-claim-0001', 'stage_id': 'garden1', 'catalog_revision': REVISION}
                assert (await client.post(prefix + '/claim-stage', json=body)).status_code == 403
                for invalid in ({**body, 'claims': ['garden1']}, {**body, 'stage_id': None}):
                    assert (await client.post(prefix + '/claim-stage', headers=headers, json=invalid)).status_code == 400
                duplicate = '{"command_id":"http-claim-0001","command_id":"http-claim-0002","stage_id":"garden1","catalog_revision":"' + REVISION + '"}'
                assert (await client.post(prefix + '/claim-stage', headers={**headers, 'Content-Type': 'application/json'}, content=duplicate)).status_code == 400
                assert (await client.post(prefix + '/claim-stage', headers=headers, content='x' * 513)).status_code == 415
                assert (await client.post(prefix + '/claim-stage', headers={**headers, 'Content-Type': 'application/json'}, content='x' * 513)).status_code == 413
                imported = await client.post(prefix + '/sync', headers=headers, json={'attempts': 1000})
                assert imported.status_code == 200 and imported.json()['claims'] == []
                rejected = await client.post(prefix + '/claim-stage', headers=headers, json=body)
                assert rejected.status_code == 409 and rejected.json()['code'] == 'stage_ineligible'
                async with db.transaction() as session:
                    score_before = (await session.get(User, 981020000029)).global_score if identity == 'mini' else 0
                for index, recipe in enumerate(chain(CATALOG.stages['garden1'].goals)):
                    crafted = await client.post(prefix + '/craft', headers=headers, json={
                        'command_id': f'http-chain-{index:04d}', 'ingredient_a': recipe[0], 'ingredient_b': recipe[1]})
                    assert crafted.status_code == 200 and crafted.json()['verified'] is True, crafted.text
                # The last craft of the stage seals it by itself; the manual claim only confirms.
                assert crafted.json()['claims'] == ['garden1'] and crafted.json()['expedition_points'] == 10
                claimed = await client.post(prefix + '/claim-stage', headers=headers, json=body)
                assert claimed.status_code == 200 and claimed.json()['expedition_points'] == 10
                assert claimed.json()['awarded_expedition_points'] == 0
                assert (await client.post(prefix + '/claim-stage', headers=headers, json=body)).json() == claimed.json()
                restored = (await client.post(prefix + '/sync', headers=headers, json={})).json()
                assert restored['crafted'] and restored['attempts'] == 1000 and restored['claims'] == ['garden1']
                assert set(CATALOG.stages['garden1'].goals) <= set(restored['verified_discovered'])
                async with db.transaction() as session:
                    assert await session.scalar(select(func.count()).select_from(AlchemyStageClaim)) == 1
                    if identity == 'mini':
                        assert (await session.get(User, 981020000029)).global_score == score_before
                    else:
                        assert await session.scalar(select(func.count()).select_from(User)) == 0
                if identity == 'guest':
                    changed = await client.post(prefix + '/craft', headers={**headers, 'X-Guest-Account': '00000000-0000-0000-0000-000000000000'},
                        json={'command_id': 'stale-tab-00001', 'ingredient_a': 'water', 'ingredient_b': 'fire'})
                    assert changed.status_code == 409 and changed.json()['code'] == 'profile_changed'
    asyncio.run(run())


def test_additive_migration_preserves_progress_and_blocks_receipt_loss(pg_env, monkeypatch):
    async def run():
        from alembic.config import Config
        from alembic.migration import MigrationContext
        from alembic.operations import Operations
        from alembic.script import ScriptDirectory
        migration = ScriptDirectory.from_config(Config('alembic.ini')).get_revision('20261009_0025').module
        async with isolated_database(pg_env) as (db, _):
            service, raw, account_id = await guest(db)
            await service.guest_sync(raw, expected_account_id=account_id, discovered=['steam'], attempts=10)
            async with db.engine.begin() as connection:
                def roundtrip(sync):
                    before = list(sync.execute(text('SELECT * FROM alchemy_progress')).mappings())
                    operations = Operations(MigrationContext.configure(sync))
                    with monkeypatch.context() as patch:
                        patch.setattr(migration, 'op', operations)
                        migration.downgrade()
                        assert 'uq_alchemy_craft_account_recipe' in {c['name'] for c in inspect(sync).get_unique_constraints('alchemy_craft_commands')}
                        migration.upgrade()
                    assert list(sync.execute(text('SELECT * FROM alchemy_progress')).mappings()) == before
                    assert not inspect(sync).get_unique_constraints('alchemy_craft_commands')
                await connection.run_sync(roundtrip)
            await craft_goals(service, raw, account_id, CATALOG.stages['garden1'].goals)
            await service.guest_claim_stage(raw, expected_account_id=account_id,
                command_id='migration-claim-01', stage_id='garden1', catalog_revision=REVISION)
            async with db.engine.begin() as connection:
                def blocked(sync):
                    with monkeypatch.context() as patch:
                        patch.setattr(migration, 'op', Operations(MigrationContext.configure(sync)))
                        with pytest.raises(RuntimeError, match='Preserve expedition'):
                            migration.downgrade()
                    assert sync.scalar(text('SELECT count(*) FROM alchemy_stage_claims')) == 1
                await connection.run_sync(blocked)
    asyncio.run(run())


def test_complete_alembic_chain_reaches_new_head_in_private_schema(pg_env):
    async def run():
        from alembic.config import Config
        from alembic.migration import MigrationContext
        from alembic.operations import Operations
        from alembic.runtime.environment import EnvironmentContext
        from alembic.script import ScriptDirectory
        from storage.models import Base
        from qw_farm.integration import register_models
        register_models()
        scripts = ScriptDirectory.from_config(Config('alembic.ini'))
        heads = scripts.get_heads()
        assert len(heads) == 1, f'expected one Alembic head, got {heads}'
        async with isolated_database(pg_env) as (db, schema):
            async with db.engine.begin() as connection:
                # Remove only this fixture's empty synthetic tables to exercise
                # real Alembic from base instead of create_all.
                await connection.run_sync(Base.metadata.drop_all)
                def upgrade(sync):
                    with EnvironmentContext(Config('alembic.ini'), scripts,
                            fn=lambda current, _: scripts._upgrade_revs('head', current)) as environment:
                        environment.configure(connection=sync, version_table_schema=schema)
                        environment.run_migrations()
                    assert sync.scalar(text('SELECT version_num FROM alembic_version')) == heads[0]
                    tables = set(inspect(sync).get_table_names())
                    assert {'alchemy_progress', 'alchemy_craft_commands', 'alchemy_stage_claims', 'alchemy_claim_commands'} <= tables
                    for name in ('alchemy_stage_claims', 'alchemy_claim_commands'):
                        assert {column['name'] for column in inspect(sync).get_columns(name)} == set(Base.metadata.tables[name].columns.keys())
                    assert not inspect(sync).get_unique_constraints('alchemy_craft_commands')
                await connection.run_sync(upgrade)
    asyncio.run(run())


def test_existing_mini_login_and_craft_contract_in_private_schemas(pg_env, monkeypatch):
    from tests import test_mini_app as existing
    @asynccontextmanager
    async def private_scenario(url):
        async with isolated_database(url) as (database, _):
            yield database
    monkeypatch.setattr(existing, 'scenario', private_scenario)
    existing.test_login_uses_http_only_cookie_and_cookie_writes_require_csrf(pg_env)
    existing.test_alchemy_sync_imports_without_reward_and_craft_is_server_authoritative(pg_env)


def test_riddle_step_walks_a_shortest_path_from_the_collection():
    from domain.alchemy_journey import riddle_step
    opened = set(BASE_ELEMENTS)
    for _ in range(40):
        key = riddle_step('mordant', opened, CATALOG.recipes)
        if key is None:
            break
        a, b, result = CATALOG.recipes[key]
        assert {a, b} <= opened and result not in opened
        opened.add(result)
    assert 'mordant' in opened, 'keys lead to the answer step by step'
    assert riddle_step('mordant', opened, CATALOG.recipes) is None, 'nothing to show once solved'


def test_riddle_keys_three_a_week_not_saved_up(pg_env):
    from datetime import timedelta
    from application.alchemy_journey import AlchemyJourneyService, riddle_keys
    monday = datetime(2026, 12, 7, 9, 0, tzinfo=timezone.utc)
    async def run():
        async with isolated_database(pg_env) as (db, _):
            service, raw, account_id = await guest(db)
            # Only the four elements and the fabric: the answer is several steps away.
            await service.guest_sync(raw, expected_account_id=account_id, discovered=['fabric'])
            async def key(command_id, stage_id='dyers_1', when=monday):
                async with db.transaction() as session:
                    return await AlchemyJourneyService(db, session).use_riddle_key(
                        account_id=UUID(account_id), command_id=command_id, stage_id=stage_id,
                        catalog_revision=REVISION, now=when)
            async def make(response):
                result = CATALOG.recipes[response['recipe']['key']][2]
                assert result != 'mordant'
                await service.guest_sync(raw, expected_account_id=account_id, discovered=[result])
            with pytest.raises(MiniAppError) as later:
                await key('key-not-current', 'dyers_2')
            assert later.value.code == 'stage_not_current'
            first = await key('key-week1-0001')
            a, b, _ = CATALOG.recipes[first['recipe']['key']]
            assert first['recipe'] == {'key': first['recipe']['key'], 'a': a, 'b': b}
            assert {a, b} <= BASE_ELEMENTS | {'fabric'} and first['final'] is False
            assert first['riddle_keys']['left'] == 2 and first['repeated'] is False
            assert await key('key-week1-0001') == first, 'a repeated command spends nothing'
            again = await key('key-week1-0002', when=monday + timedelta(days=1))
            assert again['repeated'] is True and again['recipe'] == first['recipe']
            assert again['riddle_keys']['left'] == 2, 'an unmade step is shown again for free'
            await make(first)
            second = await key('key-week1-0003', when=monday + timedelta(days=2))
            assert second['recipe'] != first['recipe'] and second['riddle_keys']['left'] == 1
            await make(second)
            third = await key('key-week1-0004', when=monday + timedelta(days=5))
            assert third['riddle_keys']['left'] == 0
            await make(third)
            with pytest.raises(MiniAppError) as empty:
                await key('key-week1-0005', when=monday + timedelta(days=6))
            assert empty.value.code == 'no_keys'
            # Moscow Monday renews to three, never more: the unused week is not carried over.
            next_week = datetime(2026, 12, 13, 21, 0, 1, tzinfo=timezone.utc)
            async with db.transaction() as session:
                assert (await riddle_keys(session, UUID(account_id), next_week))['left'] == 3
                assert (await riddle_keys(session, UUID(account_id), next_week + timedelta(days=21)))['left'] == 3
            renewed = await key('key-week2-0001', when=next_week)
            assert renewed['riddle_keys']['left'] == 2
            async with db.transaction() as session:
                assert await session.scalar(select(func.count()).select_from(AlchemyStageClaim)) == 0
            # Once the answer is opened the note is solved and sealed; no key is spent on it.
            await service.guest_sync(raw, expected_account_id=account_id, discovered=['mordant'],
                crafted=[k for k, r in CATALOG.recipes.items() if r[2] == 'mordant'][:1])
            assert 'dyers_1' in (await service.guest_progress(raw))['claims']
            with pytest.raises(MiniAppError) as solved:
                await key('key-week2-0002', when=next_week)
            assert solved.value.code == 'stage_not_current'
    asyncio.run(run())


@pytest.mark.parametrize('identity', ['guest', 'mini'])
def test_http_riddle_key(pg_env, identity):
    async def run():
        now = int(time.time())
        async with isolated_database(pg_env) as (db, _):
            app = create_app(database=db, settings=MiniAppSettings(TOKEN, ORIGIN, offline=True), clock=lambda: now)
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=ORIGIN) as client:
                prefix = '/api/' + identity + '/alchemy'
                headers = {'Origin': ORIGIN, 'X-Guest-CSRF' if identity == 'guest' else 'X-Mini-CSRF': '1'}
                if identity == 'guest':
                    profile = await client.post('/api/guest/start', headers=headers)
                    headers['X-Guest-Account'] = profile.json()['account_id']
                else:
                    response = await client.post('/api/mini/session', json={'init_data': signed(981020000031, date=now, query_id='alchemy-key-test')})
                    assert response.status_code == 200, response.text
                    headers['X-Mini-User'] = '981020000031'
                synced = await client.post(prefix + '/sync', headers=headers, json={'discovered': ['acid', 'clay', 'fabric']})
                assert synced.json()['riddle_keys']['left'] == 3
                body = {'command_id': 'http-key-00001', 'stage_id': 'dyers_1', 'catalog_revision': REVISION}
                assert (await client.post(prefix + '/riddle-key', json=body)).status_code == 403
                assert (await client.post(prefix + '/riddle-key', headers=headers, json={**body, 'extra': 1})).status_code == 400
                used = await client.post(prefix + '/riddle-key', headers=headers, json=body)
                assert used.status_code == 200, used.text
                assert used.json()['recipe']['key'] in CATALOG.recipes and used.json()['riddle_keys']['left'] == 2
                assert set((used.json()['recipe']['a'], used.json()['recipe']['b'])) <= {'acid', 'clay', 'fabric', *BASE_ELEMENTS}
                wrong = await client.post(prefix + '/riddle-key', headers=headers, json={**body, 'command_id': 'http-key-00002', 'stage_id': 'garden1'})
                assert wrong.status_code == 422
    asyncio.run(run())
