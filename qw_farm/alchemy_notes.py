"""Bridges from «Алхимия» to the farm: expeditions whose sealed notes teach the farm something.

Each note of such an expedition is a riddle. When the server has recorded the seal of a stage for an account
(``alchemy_stage_claims``), the farm of the same account learns what that note unlocks. The check is server-side
only: the client never reports a solved riddle. The farm never names the Atlas or tells where the riddles are:
the player is meant to make the connection alone.

Unlocks are monotonic: something once learned stays learned (a later catalog revision or an account merge never
takes it back). Bridges: ``dyeworks.BRIDGE`` (dye recipes, «Записки красильщика») and ``winter_dome.BRIDGE``
(sheets of the winter dome blueprint, «Записки оранжерейщика»).
"""
from copy import deepcopy
from uuid import UUID

import sqlalchemy as sa

from .domain import need


class NoteBridge:
    """One Alchemy expedition -> one farm state key ``{'unlocked': {unlock_id: learned_at}}``.

    ``notes`` is a tuple of ``(stage_id, unlock_id, name, note_title)`` in note order.
    """

    def __init__(self, key, campaign, notes, broken):
        self.key, self.campaign, self.notes, self.broken = key, campaign, notes, broken
        self.unlock_of = {stage: unlock for stage, unlock, _, _ in notes}

    def blank(self):
        return dict(unlocked={})

    def state(self, farm):
        return farm.get(self.key) or self.blank()

    def unlocked(self, farm):
        """Unlock ids the farm has learned, in note order."""
        known = self.state(farm)['unlocked']
        return [unlock for _, unlock, _, _ in self.notes if unlock in known]

    def complete(self, farm):
        return len(self.state(farm)['unlocked']) == len(self.notes)

    def learn(self, farm, stages, now):
        """Record newly sealed notes. Returns the unlock ids learned by this call."""
        current = deepcopy(self.state(farm))
        fresh = [unlock for stage, unlock, _, _ in self.notes if stage in stages and unlock not in current['unlocked']]
        if not fresh:
            return []
        for unlock in fresh:
            current['unlocked'][unlock] = int(now)
        farm[self.key] = current
        return fresh

    def learned(self, farm):
        """Only what the farm has already learned: no note titles, no count of what is left."""
        known = self.state(farm)['unlocked']
        return [dict(id=unlock, name=name, learned_at=known[unlock])
                for _, unlock, name, _ in self.notes if unlock in known]

    def merge(self, main, secondary):
        """Account merge: the union of both farms' unlocks, earliest date wins."""
        left, right = self.state(main)['unlocked'], self.state(secondary)['unlocked']
        if not right:
            return
        merged = dict(left)
        for unlock, at in right.items():
            merged[unlock] = min(at, merged.get(unlock, at))
        main[self.key] = dict(unlocked=merged)

    def validate(self, farm):
        value = farm.get(self.key)
        if value is None:
            return
        known = set(self.unlock_of.values())
        need(isinstance(value, dict) and set(value) == {'unlocked'} and isinstance(value['unlocked'], dict)
             and all(k in known and type(v) is int and v >= 0 for k, v in value['unlocked'].items()),
             'invalid_state', self.broken, 500)


def bridges():
    from . import dyeworks, winter_dome
    return (dyeworks.BRIDGE, winter_dome.BRIDGE)


def keys():
    return {bridge.key for bridge in bridges()}


async def claimed_stages(unit, account_id, campaigns):
    """{campaign_id: {stage_id}} sealed by the server for this account; empty outside PostgreSQL."""
    if getattr(unit, 'dialect', None) != 'postgresql' or not getattr(unit, 'asynchronous', False):
        return {}
    try:
        account = UUID(str(account_id))
    except (ValueError, TypeError, AttributeError):
        return {}
    from storage.models import AlchemyStageClaim as claims
    rows = await unit.execute(sa.select(claims.campaign_id, claims.stage_id).where(
        claims.account_id == account, claims.campaign_id.in_(sorted(campaigns))))
    sealed = {}
    for campaign, stage in rows.all():
        sealed.setdefault(campaign, set()).add(stage)
    return sealed


async def refresh(unit, farm, account_id, now):
    """Pull the server-verified seals of every bridge into the owner's farm (called under the farm lock).

    Returns ``{key: [unlock ids learned by this call]}`` for bridges that learned something."""
    all_bridges = bridges()
    sealed = await claimed_stages(unit, account_id, {bridge.campaign for bridge in all_bridges})
    fresh = {}
    for bridge in all_bridges:
        learned = bridge.learn(farm, sealed.get(bridge.campaign, set()) & set(bridge.unlock_of), now)
        if learned:
            fresh[bridge.key] = learned
    return fresh


def merge(main, secondary):
    for bridge in bridges():
        bridge.merge(main, secondary)


def validate(farm):
    for bridge in bridges():
        bridge.validate(farm)
