"""Account-owned expedition commands in the caller's authenticated transaction."""
from datetime import datetime, time as clock, timedelta
from hashlib import sha256
import re

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

from domain.alchemy_journey import riddle_step, validate_stage
from storage.alchemy import MOSCOW, AlchemyService, load_catalog, _moscow_day, _resolve_now
from storage.mini_app import MiniAppError
from storage.models import AlchemyClaimCommand, AlchemyStageClaim


# Keys to riddle notes: three a week, renewed on Moscow Monday, never saved up.
RIDDLE_KEYS_PER_WEEK = 3
KEY_PREFIX = 'key:'


def _week(moment):
    day = _moscow_day(moment)
    start = datetime.combine(day - timedelta(days=day.weekday()), clock(0), tzinfo=MOSCOW)
    return start, start + timedelta(days=7)


async def _keys_used(session, account_id, moment):
    start, _ = _week(moment)
    return await session.scalar(select(func.count()).select_from(AlchemyClaimCommand).where(
        AlchemyClaimCommand.account_id == account_id,
        AlchemyClaimCommand.fingerprint.startswith(KEY_PREFIX),
        AlchemyClaimCommand.created_at >= start))


async def riddle_keys(session, account_id, now=None):
    moment = _resolve_now(now)
    used, (_, end) = await _keys_used(session, account_id, moment), _week(moment)
    return {'left': max(RIDDLE_KEYS_PER_WEEK - used, 0), 'limit': RIDDLE_KEYS_PER_WEEK,
            'renews_at': end.isoformat()}


async def journey_projection(session, account_id, now=None):
    rows = (await session.scalars(select(AlchemyStageClaim).where(
        AlchemyStageClaim.account_id == account_id).order_by(
        AlchemyStageClaim.claimed_at, AlchemyStageClaim.stage_id))).all()
    return {'catalog_revision': load_catalog().revision,
            'claims': [row.stage_id for row in rows],
            'expedition_points': sum(row.reward['points'] for row in rows),
            'claim_receipts': [{'stage_id': row.stage_id, 'campaign_id': row.campaign_id,
                'catalog_revision': row.catalog_revision, 'reward': dict(row.reward),
                'claimed_at': row.claimed_at.isoformat()} for row in rows],
            'riddle_keys': await riddle_keys(session, account_id, now)}


def collection(row):
    """Everything the player has opened counts for a stage: server crafts, imported
    offline progress and discoveries made before server checks existed alike."""
    return {'discovered': set(row.discovered or []) | set(row.verified_discovered or []),
            'crafted': set(row.crafted or []) | set(row.verified_crafted or [])}


def _seal(account_id, stage, catalog, moment):
    return AlchemyStageClaim(account_id=account_id, stage_id=stage.id,
        campaign_id=stage.campaign_id, catalog_revision=catalog.revision,
        reward={'points': stage.points, 'seal': stage.seal}, claimed_at=moment)


async def claim_ready(session, account_id, row, moment):
    """Seal every stage whose goals the player already has, in campaign order.

    Called under the locked progress row, so it serializes with claim_stage."""
    catalog = load_catalog()
    claimed = set((await session.scalars(select(AlchemyStageClaim.stage_id).where(
        AlchemyStageClaim.account_id == account_id))).all())
    opened, fresh = collection(row), []
    for stage in catalog.stages.values():  # campaign order: previous stages come first
        if stage.id in claimed:
            continue
        try:
            validate_stage(stage, claimed=claimed, **opened, recipes=catalog.recipes)
        except ValueError:
            continue
        session.add(_seal(account_id, stage, catalog, moment))
        claimed.add(stage.id)
        fresh.append(stage.id)
    if fresh:
        await session.flush()
    return fresh


class AlchemyJourneyService:
    def __init__(self, database, session):
        self.database, self.session = database, session

    async def use_riddle_key(self, *, account_id, user_id=None, command_id, stage_id,
                             catalog_revision, now=None):
        """Spend one weekly key: one experiment toward the current riddle, never its answer."""
        if (not isinstance(command_id, str) or not re.fullmatch(r'[A-Za-z0-9_-]{8,64}', command_id)
                or not isinstance(stage_id, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', stage_id)
                or not isinstance(catalog_revision, str) or not re.fullmatch(r'[a-f0-9]{64}', catalog_revision)):
            raise MiniAppError(422, 'Некорректная команда ключа')
        session, catalog = self.session, load_catalog()
        fingerprint = KEY_PREFIX + sha256((stage_id + ':' + catalog_revision).encode('ascii')).hexdigest()[:60]
        row = await AlchemyService(self.database)._locked_account_progress(
            session, account_id, user_id=user_id)
        moment = _resolve_now(now)
        receipt = await session.get(AlchemyClaimCommand, command_id)
        if receipt is not None:
            if receipt.account_id != account_id or receipt.fingerprint != fingerprint:
                raise MiniAppError(409, 'Идентификатор уже использован для другой команды', code='command_reused')
            return dict(receipt.result)
        # Refusals come before the receipt is written, so they never spend a key.
        if catalog_revision != catalog.revision:
            raise MiniAppError(409, 'Каталог изменился. Обнови игру и повтори.', code='catalog_changed')
        stage = catalog.stages.get(stage_id)
        if stage is None or not stage.riddle:
            raise MiniAppError(422, 'У этого этапа нет загадки')
        claimed = set((await journey_projection(session, account_id, moment))['claims'])
        if stage_id in claimed or not set(stage.previous) <= claimed:
            raise MiniAppError(409, 'Ключ открывает только текущую записку', code='stage_not_current')
        opened = collection(row)['discovered']
        answer = next((item for item in stage.riddle if item not in opened), None)
        if answer is None:
            raise MiniAppError(409, 'Загадка уже разгадана', code='riddle_solved')
        # A shown step the player has not made yet is shown again for free.
        last = await session.scalar(select(AlchemyClaimCommand).where(
            AlchemyClaimCommand.account_id == account_id, AlchemyClaimCommand.fingerprint == fingerprint)
            .order_by(AlchemyClaimCommand.created_at.desc()).limit(1))
        shown = (last.result or {}).get('recipe', {}).get('key') if last else None
        if shown in catalog.recipes and catalog.recipes[shown][2] not in collection(row)['discovered']:
            return {**dict(last.result), **await journey_projection(session, account_id, moment),
                    'command_id': command_id, 'repeated': True}
        inserted = await session.scalar(insert(AlchemyClaimCommand).values(
            id=command_id, account_id=account_id, fingerprint=fingerprint, result={},
            created_at=moment).on_conflict_do_nothing().returning(AlchemyClaimCommand.id))
        if not inserted:
            raise MiniAppError(409, 'Команда ключа уже обрабатывается; повтори', code='command_reused')
        if await _keys_used(session, account_id, moment) > RIDDLE_KEYS_PER_WEEK:  # counts this one
            raise MiniAppError(409, 'Ключи этой недели кончились', code='no_keys')
        step = riddle_step(answer, opened, catalog.recipes)
        if step is None:
            raise MiniAppError(409, 'Из открытого к разгадке пока не дойти', code='riddle_unreachable')
        a, b, result_element = catalog.recipes[step]
        result = {**await journey_projection(session, account_id, moment), 'command_id': command_id,
                  'stage_id': stage_id, 'recipe': {'key': step, 'a': a, 'b': b},
                  'final': result_element == answer, 'repeated': False}
        (await session.get(AlchemyClaimCommand, command_id)).result = result
        return result

    async def claim_stage(self, *, account_id, user_id=None, command_id, stage_id,
                          catalog_revision, now=None):
        if (not isinstance(command_id, str) or not re.fullmatch(r'[A-Za-z0-9_-]{8,64}', command_id)
                or not isinstance(stage_id, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', stage_id)
                or not isinstance(catalog_revision, str) or not re.fullmatch(r'[a-f0-9]{64}', catalog_revision)):
            raise MiniAppError(422, 'Некорректная команда этапа')
        session, catalog = self.session, load_catalog()
        fingerprint = sha256((stage_id + ':' + catalog_revision).encode('ascii')).hexdigest()
        # Account progress serializes claims with crafts without global contention.
        row = await AlchemyService(self.database)._locked_account_progress(
            session, account_id, user_id=user_id)
        moment = _resolve_now(now)
        inserted = await session.scalar(insert(AlchemyClaimCommand).values(
            id=command_id, account_id=account_id, fingerprint=fingerprint, result={},
            created_at=moment).on_conflict_do_nothing().returning(AlchemyClaimCommand.id))
        if not inserted:
            receipt = await session.get(AlchemyClaimCommand, command_id)
            if receipt.account_id != account_id or receipt.fingerprint != fingerprint:
                raise MiniAppError(409, 'Идентификатор уже использован для другого этапа', code='command_reused')
            return dict(receipt.result)
        if catalog_revision != catalog.revision:
            raise MiniAppError(409, 'Каталог изменился. Обнови игру и повтори.', code='catalog_changed')
        stage = catalog.stages.get(stage_id)
        if stage is None:
            raise MiniAppError(422, 'Такого этапа нет в каталоге')
        projection = await journey_projection(session, account_id)
        awarded = 0
        existing = await session.get(AlchemyStageClaim, (account_id, stage_id))
        if existing is None:
            try:
                validate_stage(stage, claimed=projection['claims'], **collection(row),
                               recipes=catalog.recipes)
            except ValueError as error:
                raise MiniAppError(409, str(error), code='stage_ineligible') from None
            existing = _seal(account_id, stage, catalog, moment)
            session.add(existing)
            await session.flush()
            awarded = stage.points
        result = {**await journey_projection(session, account_id), 'command_id': command_id,
                  'verified_discovered': list(row.verified_discovered),
                  'verified_crafted': list(row.verified_crafted),
                  'stage_id': stage_id, 'reward': dict(existing.reward),
                  'awarded_expedition_points': awarded}
        (await session.get(AlchemyClaimCommand, command_id)).result = result
        return result
