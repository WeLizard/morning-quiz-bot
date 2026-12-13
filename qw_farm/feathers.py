"""«Золотые перья»: the account's currency for looks only (docs/tasks/FARM_GOLDEN_FEATHERS.md, owner 2026-12-12).

Feathers never buy coins, XP, goods, speed or a win; stage 1 has only free sources. They belong to the account, not
to the farm or to Telegram: a player who signs in from the browser and from Telegram has one wallet.

Every free feather comes from a fact already kept in the farm state, so ``earned`` is pure and the grant is idempotent:
each grant is one row of ``feather_events`` keyed by ``(account_id, key)``; ``sync`` adds the missing ones
(ON CONFLICT DO NOTHING), and a repeated command, a replayed receipt or two tabs can never pay twice. The balance is the
sum of the rows. Grants are also paid for what a player had done before feathers existed: the facts are the same.
An account merge moves the rows without conflict (``move_no_conflict``): the same chest or level on both accounts
counts once, like the week itself (``login_week.merge`` keeps the larger day count).

Sources (``key`` -> amount):
  ``week:N``       the chest of the N-th full week of «Неделя Филиныча» (every 7th claimed day): 3
  ``statue:TIER``  a tier of Филиныч's statue: plaque 10, bronze 20, silver 30, gold 50
  ``level:N``      every 5th farm level, 5 to 100: 5
  ``calling:ID:R`` rank R (2..10) of a calling, «Призвания» (callings.py): 5
  ``land:LAND``    the fourth chapter of a far land read in «Карта звездочёта»: 5
  ``fest:KEY``     a festival in which the player handed in at least one fair task: 3
  ``tray:N``       every 10th stamp of the tavern tray (tavern.py, «Поднос с характером»): 1
  ``fair:WEEK``    Kaya's contest at the weekend fair (fair_weekend.py): 1-3 by the judges' stars
Spends: ``shop:ITEM`` — a purchase in «Лавка Филиныча» (feather_shop.py), the item's price as a negative amount.
"""
from __future__ import annotations

import sqlalchemy as sa

from .catalog import ROUTES, LEVEL_TOP, full_level

CHEST = 3
STATUE = {'plaque': 10, 'bronze': 20, 'silver': 30, 'gold': 50}
LEVEL_STEP, LEVEL_GIFT = 5, 5
LAND = 5
FESTIVAL = 3
TRAY_STEP, TRAY = 10, 1
# The farm's own text already names the feathers of these sources (the chest gift, the new statue tier).
ANNOUNCED = frozenset({'week', 'statue'})
JOURNAL = 12          # the latest rows shown on the card
MAX_KEY = 64


def table(metadata: sa.MetaData):
    if 'feather_events' in metadata.tables:
        return metadata.tables['feather_events']
    return sa.Table('feather_events', metadata,
        sa.Column('account_id', sa.Uuid, sa.ForeignKey('accounts.id', ondelete='RESTRICT'), primary_key=True),
        sa.Column('key', sa.String(MAX_KEY), primary_key=True),
        sa.Column('source', sa.String(16), nullable=False),
        sa.Column('amount', sa.Integer, nullable=False),
        sa.Column('created_at', sa.Float, nullable=False),
        sa.CheckConstraint('amount <> 0 AND amount BETWEEN -100000 AND 100000', name='ck_feather_events_amount'))


def earned(farm) -> dict:
    """``{key: amount}`` of every free grant the farm state has earned so far."""
    from . import login_week, star_map
    out = {}
    total = (farm.get(login_week.KEY) or {}).get('total', 0)
    for n in range(1, total // 7 + 1):
        out[f'week:{n}'] = CHEST
    for days, tier, *_ in login_week.STATUE:
        if total >= days:
            out[f'statue:{tier}'] = STATUE[tier]
    lv = full_level(farm['xp'])
    for n in range(LEVEL_STEP, min(lv, LEVEL_TOP) + 1, LEVEL_STEP):
        out[f'level:{n}'] = LEVEL_GIFT
    for land in star_map.sheets(farm):
        out[f'land:{land}'] = LAND
    for key, entry in (farm.get('festivals') or {}).items():
        if (entry or {}).get('tasks'):
            out[f'fest:{key}'] = FESTIVAL
    for n in range(1, (farm.get('tavern') or {}).get('stamps', 0) // TRAY_STEP + 1):
        out[f'tray:{n}'] = TRAY
    from .callings import earned_feathers
    out.update(earned_feathers(farm))
    from .fair_weekend import earned_feathers as fair_feathers
    out.update(fair_feathers(farm))
    return out


def source_of(key: str) -> str:
    return key.split(':', 1)[0]


def phrase(n: int) -> str:
    """«1 золотое перо», «3 золотых пера», «10 золотых перьев»."""
    k = abs(n)
    if k % 10 == 1 and k % 100 != 11:
        return f'{n} золотое перо'
    if 2 <= k % 10 <= 4 and not 12 <= k % 100 <= 14:
        return f'{n} золотых пера'
    return f'{n} золотых перьев'


def title(key: str) -> str:
    """What a journal row is for, in the player's words."""
    from . import login_week
    source, _, rest = key.partition(':')
    if source == 'week':
        return f'Сундук недели Филиныча №{rest}'
    if source == 'statue':
        return next(f'Статуя: {name}' for _, tier, name, _ in login_week.STATUE if tier == rest)
    if source == 'level':
        return f'{rest}-й уровень фермы'
    if source == 'calling':
        from .callings import CALLINGS_BY_ID
        cid, _, rank = rest.partition(':')
        return f'{CALLINGS_BY_ID[cid]["name"]}: ранг {rank}' if cid in CALLINGS_BY_ID else 'Призвание'
    if source == 'land':
        return f'«Карта звездочёта»: {ROUTES[rest]["name"]}' if rest in ROUTES else '«Карта звездочёта»'
    if source == 'shop':
        from .catalog import FEATHER_SHOP
        return f'Лавка Филиныча: {FEATHER_SHOP[rest]["name"]}' if rest in FEATHER_SHOP else 'Лавка Филиныча'
    if source == 'fest':
        from . import festivals
        fid = rest.rsplit('-', 1)[0]
        name = (festivals.FESTIVALS.get(fid) or {}).get('name')
        return f'Праздник: {name}' if name else 'Праздник деревни'
    if source == 'tray':
        return f'Печати трактира: {int(rest) * TRAY_STEP}' if rest.isdigit() else 'Печати трактира'
    if source == 'fair':
        return 'Конкурс Каи на ярмарке выходного дня'
    return 'Золотые перья'


def notice(grants) -> str:
    """The text added to a command's notice for grants the farm's own text did not name."""
    quiet = [(k, a) for k, a in grants if source_of(k) not in ANNOUNCED]
    if not quiet:
        return ''
    return ' ' + '; '.join(f'{title(k)}: +{phrase(a)}' for k, a in quiet) + '.'


async def sync(unit, account_id, farm, now):
    """Grant what the farm has earned and the journal lacks; returns the new ``[(key, amount)]``."""
    if not hasattr(unit, 'feather_keys'):
        return []
    due = earned(farm)
    have = await unit.feather_keys(account_id)
    new = sorted(((k, a) for k, a in due.items() if k not in have), key=lambda r: r[0])
    if new:
        await unit.feather_add(account_id, [(k, source_of(k), a) for k, a in new], now)
    return new


async def view(unit, account_id):
    """``{balance, journal: [{key, title, amount, at}]}`` for the owner's card; None without the table (old test units)."""
    if not hasattr(unit, 'feather_view'):
        return None
    balance, rows = await unit.feather_view(account_id, JOURNAL)
    # newest first; rows of one moment (the grants paid on the first open) by source, the larger number first
    def order(row):
        source, _, rest = row[0].partition(':')
        return (-row[2], source, -int(rest) if rest.isdigit() else 0, rest)
    return dict(balance=balance, journal=[dict(key=k, title=title(k), amount=a, at=at) for k, a, at in sorted(rows, key=order)])
