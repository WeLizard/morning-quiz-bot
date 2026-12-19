"""«Призвания»: the player's path after level 50 (docs/tasks/FARM_CALLINGS.md, stage 1, owner decision 2026-12-13).

At full level ``OPEN_LEVEL`` the player chooses one of nine callings. XP earned afterwards in the calling's own branch
(``branch_of``: the source of ``progression.grant_xp`` and, for workshops, the building) adds rank points; the builder's
points come from the coins put into buildings, upgrades, land and the village projects (``invest``). Points times
``MUL[calling]`` percent: the multipliers even out how much XP each branch gives, so every calling walks to rank 10 at a
similar pace (``scripts/farm_balance_sim.py --callings``).

* Ranks 1..10 by ``RANKS`` (points); past rank 10 a mastery star every ``STAR`` points. The first ``STAR_UPKEEP_MAX`` stars of
  the main calling cut the farm's upkeep by ``STAR_UPKEEP`` percent each (``upkeep_pct``).
* The bonus of a calling is ``BONUS_PM`` permille per rank (main) or half of it (second): more output of the branch
  (``extra``: whole units plus a sha256 roll for the remainder, so a retried command never rerolls), shorter trips
  (cartographer), a refund of the builder's prices, more coins for the residents' orders (trader).
* The second calling opens at rank ``SECOND_RANK`` of the main one and earns half the points.
* The first choice is free. Afterwards one change per calendar season (Moscow time): swap the main and the second, pick
  another main, or pick another second. Points of every calling are kept, so a player can come back.

Farm state ``farm['calling'] = {main, second, points: {calling: centipoints}, season}`` — absent until the first choice.
Points are kept in hundredths so that small XP grants times a multiplier lose nothing to rounding.

Stage 2, part 1 (owner's decision 2026-12-13): from rank ``CRAFT_RANK`` of the main or the second calling its own good
opens (``catalog.CALLING_GOODS``; ``opens`` is the gate of recipes and crops). Goods travel as gifts and through the stalls:
* the trail map (cartographer) drops on every ``MAP_EVERY``-th expedition; a farm whose main calling is not the
  cartographer spends one on its next trip start, which is ``MAP_CUT`` percent shorter (``trip_map``);
* the machine grease (mechanic) and the carved frame (builder) are spent by ``calling_use``: a day without bumps on the
  field (``greased``) and carved frames on Филиныч's house. They live in ``farm['boons']`` — any farm that got one as a
  gift may use it, a calling is not needed.
"""
from datetime import datetime, timedelta, timezone
from hashlib import sha256

from .catalog import CALLINGS, CALLING_CRAFT, CALLING_CRAFT_RANK, ITEMS, full_level
from .domain import need, event, inventory

KEY = 'calling'
SCHEMAS = {'calling_choose': {'id'}, 'calling_second': {'id'}, 'calling_use': {'item'}}
OPEN_LEVEL = 50
RANKS = (0, 30_000, 80_000, 160_000, 280_000, 450_000, 680_000, 980_000, 1_360_000, 1_850_000)
STAR = 400_000
STAR_UPKEEP, STAR_UPKEEP_MAX = 2, 5
SECOND_RANK = 5
CRAFT_RANK = CALLING_CRAFT_RANK
MAP_EVERY, MAP_CUT = 3, 25
HELPER_CUT, STAGE_CUT, LAB_CUT = 10, 10, 15     # percent: the smithy, the joinery, the vigor lab (stage 2, part 2)
LAB_SHOPS = ('mill', 'feedmill', 'oil_press')
STALL_LOTS_TRADE_HOUSE = 5
GREASE_SECONDS, GREASE_MAX = 86400, 7 * 86400
BOONS = 'boons'
BONUS_PM = 10                 # permille per rank of the main calling; the second gets half
# Points per 100 XP of the calling's own branch (the builder's: per 100 XP-worth of coins, ``COINS_PER_XP``). Target: rank 10
# (1 850 000 points) in about a year, ~5 000 points a day, for an active player who leans into the branch.
# Measured (scripts/farm_balance_sim.py --callings 60, active, after L50, 2026-12-13): harvest 15 834 XP/day, the builder's
# coins 10 012 XP-worth/day, field 5 607 XP/day. The sim plays the other branches only on the side (animals 1 901, food
# workshops 2 032, textile 615, mills 194, orders 407, trips 73 — it never takes the far lands' orders), so their focused
# day is estimated from the catalog: animals ~4 000, food ~5 000, textile ~2 500, mills ~2 000, trips and far-land orders
# ~1 800, orders/contracts/caravans ~800. FARM_CALLINGS.md keeps the table; check the real pace in the sandbox.
MUL = dict(breeder=30, rancher=130, dyer=200, innkeeper=100, cartographer=280, builder=50, mechanic=65, energy=250, trader=600)
IDS = tuple(c['id'] for c in CALLINGS)
MSK = timezone(timedelta(hours=3))
SEASONS = ('зима', 'весна', 'лето', 'осень')


def branch_of(source, tag=None):
    """The calling whose branch an XP grant belongs to, or None."""
    if source == 'harvest':
        return 'breeder'
    if source == 'animal':
        return 'rancher'
    if source == 'craft':
        return CALLING_CRAFT.get(tag)
    if source == 'field':
        return 'mechanic'
    if source == 'trip' or (source == 'order' and tag == 'land'):
        return 'cartographer'
    if source in ('order', 'contract', 'caravan'):
        return 'trader'
    return None


def state(farm):
    return farm.get(KEY)


def rank(points):
    """Rank 1..10 of a calling with ``points`` (whole points)."""
    return sum(points >= r for r in RANKS)


def stars(points):
    return max(0, (points - RANKS[-1]) // STAR) if points >= RANKS[-1] else 0


def points(farm, cid):
    st = state(farm)
    return (st['points'].get(cid, 0) // 100) if st else 0


def has_rank(farm, cid, r):
    """Whether ``cid`` is the main or the second calling of the farm and has reached rank ``r``."""
    st = state(farm)
    return bool(st) and cid in (st['main'], st['second']) and rank(points(farm, cid)) >= r


def opens(farm, entry):
    """The gate of a calling's own recipe, crop or good: open without ``calling``, else from ``CRAFT_RANK``."""
    cid = entry.get('calling')
    return not cid or has_rank(farm, cid, CRAFT_RANK)


def season(now):
    """Calendar season of a Moscow date, as 'YYYY-N' (N: 0 winter … 3 autumn; December opens the next year's winter)."""
    d = datetime.fromtimestamp(now, MSK)
    year = d.year + (d.month == 12)
    return f'{year}-{d.month % 12 // 3}'


def season_name(key):
    return SEASONS[int(key.split('-')[1])]


def _gain(farm, cid, centi, now):
    st = state(farm)
    before = rank(st['points'].get(cid, 0) // 100)
    st['points'][cid] = st['points'].get(cid, 0) + centi
    after = rank(st['points'][cid] // 100)
    if after > before and now is not None:
        spec = CALLINGS_BY_ID[cid]
        event(farm, now, f'{spec["name"]}: ранг {after}! Титул «{title(cid, after)}», +5 золотых перьев.', 'calling')


def credit(farm, xp, source, tag=None, now=None):
    """Rank points for XP credited by ``progression.grant_xp``."""
    st = state(farm)
    if not st or xp <= 0:
        return
    cid = branch_of(source, tag)
    if cid is None:
        return
    if cid == st['main']:
        _gain(farm, cid, xp * MUL[cid], now)
    elif cid == st['second']:
        _gain(farm, cid, xp * MUL[cid] // 2, now)


COINS_PER_XP = 7          # the L50 reference: INCOME_REF 89 000 coins and PACE 13 000 XP a day


def invest(farm, coins, now=None):
    """The builder's points: coins paid for a building, an upgrade, land or a village project. Returns the centipoints
    added, so that a building taken back in its first minute can take them back too (``revoke``)."""
    st = state(farm)
    if not st or coins <= 0 or 'builder' not in (st['main'], st['second']):
        return 0
    centi = coins * MUL['builder'] // COINS_PER_XP // (1 if st['main'] == 'builder' else 2)
    _gain(farm, 'builder', centi, now)
    return centi


def revoke(farm, centi):
    """Take back the builder's points of a building removed with a full refund."""
    st = state(farm)
    if st and centi > 0 and 'builder' in st['points']:
        st['points']['builder'] = max(0, st['points']['builder'] - centi)


def bonus_pm(farm, cid):
    """Bonus of a calling in permille: ``BONUS_PM`` per rank of the main calling, half for the second."""
    st = state(farm)
    if not st:
        return 0
    if cid == st['main']:
        return BONUS_PM * rank(points(farm, cid))
    if cid == st['second']:
        return BONUS_PM * rank(points(farm, cid)) // 2
    return 0


def _roll(farm, key):
    return int.from_bytes(sha256(f'{farm["id"]}:calling:{key}'.encode()).digest()[:4], 'big') % 1000


def extra(farm, cid, outputs, key):
    """Extra output of a branch: ``{item: qty}`` to add to ``outputs`` (whole part plus a roll for the remainder).
    ``key`` names the harvest or the job for the roll; a callable is called only when there is a bonus to roll."""
    pm = bonus_pm(farm, cid)
    if not pm:
        return {}
    key = key() if callable(key) else key
    out = {}
    for item, qty in sorted(outputs.items()):
        whole, rest = divmod(qty * pm, 1000)
        add = whole + (_roll(farm, f'{key}:{item}') < rest)
        if add:
            out[item] = add
    return out


def trip_seconds(farm, seconds):
    """The cartographer's trips and expeditions are shorter."""
    return seconds * (1000 - bonus_pm(farm, 'cartographer')) / 1000


def on_expedition(farm, total):
    """The cartographer's trail map: every ``MAP_EVERY``-th expedition (``total`` counted with this one) brings one."""
    if total % MAP_EVERY or not has_rank(farm, 'cartographer', CRAFT_RANK):
        return ''
    inventory(farm, {'trail_map': 1})
    return ' На обратном пути нашлась короткая тропа: карта на складе. Её можно подарить соседу.'


def trip_map(farm):
    """Spend one trail map on a trip start: ``True`` when the trip is ``MAP_CUT`` percent shorter. The cartographer keeps
    his maps for the neighbours (his own trips are shorter by his rank anyway), as the main calling or the second."""
    st = state(farm)
    if farm['inventory'].get('trail_map', 0) <= 0 or (st and 'cartographer' in (st['main'], st['second'])):
        return False
    inventory(farm, {'trail_map': 1}, -1)
    return True


# ---------------------------------------------------------------- rank-6 buildings: the effect works while the building stands
def has_building(farm, typ):
    return any(o['type'] == typ for o in farm.get('objects') or ())


def helper_seconds(site, seconds):
    """The smithy: work a helper starts on this farm (a workshop job, a feeding) is ``HELPER_CUT`` percent shorter."""
    return seconds * (100 - HELPER_CUT) / 100 if has_building(site, 'smithy') else seconds


def workshop_seconds(site, typ, seconds):
    """The vigor lab: the mill, the feed mill and the oil press of this farm are ``LAB_CUT`` percent faster."""
    return seconds * (100 - LAB_CUT) / 100 if typ in LAB_SHOPS and has_building(site, 'vigor_lab') else seconds


def stage_cut(farm):
    """The joinery: a village stage this farm puts something into works ``STAGE_CUT`` percent shorter (marks the stage)."""
    return STAGE_CUT if has_building(farm, 'joinery') else 0


def stall_lots(farm, base):
    """The trade house: more places in the own stall."""
    return STALL_LOTS_TRADE_HOUSE if has_building(farm, 'trade_house') else base


def rep_gain(farm, rep):
    """The map tower: friendship with the residents of the far lands grows half as fast again. An order gives one point;
    with the tower the orders alternate two and one (two when the points so far divide by three), 1.5 on average, with
    nothing more to store. The ladder counts ``points >= step``, so a double point never skips a step's reward."""
    return 2 if has_building(farm, 'map_tower') and rep % 3 == 0 else 1


def boons(farm):
    return farm.get(BOONS) or {}


def greased(farm, now):
    """The machine grease is working: the field takes no bumps."""
    return boons(farm).get('grease_until', 0) > now


def use(farm, item, now):
    need(isinstance(item, str) and item in ITEMS and ITEMS[item].get('use'), 'invalid_command', 'Этот товар не применяют.', 422)
    from . import coffee
    if item in coffee.DRINKS:                     # «Кофе в Обжарочной»: an hour's boost
        return coffee.drink(farm, item, now)
    need(farm['inventory'].get(item, 0) > 0, 'not_enough', f'На складе нет: {ITEMS[item]["name"]}.')
    b = farm.setdefault(BOONS, {})
    if item == 'machine_grease':
        start = max(now, b.get('grease_until', 0))
        need(start + GREASE_SECONDS - now <= GREASE_MAX, 'grease_full', 'Техника смазана на неделю вперёд — хватит.')
        inventory(farm, {item: 1}, -1)
        b['grease_until'] = start + GREASE_SECONDS
        days = (b['grease_until'] - now + 86399) // 86400
        text = 'Техника смазана: камни на поле ей не страшны' + (' ещё сутки.' if days <= 1 else f' ещё {days} сут.')
    else:
        need(not b.get('frames'), 'already_done', 'Наличники на доме уже стоят.')
        inventory(farm, {item: 1}, -1)
        b['frames'] = True
        text = 'Резные наличники украсили окна дома.'
    event(farm, now, text, 'calling')
    return text


def refund(farm, coins):
    """The builder's discount, paid back after a building or an upgrade: ``(coins back, text to add)``."""
    back = coins * bonus_pm(farm, 'builder') // 1000
    if back <= 0:
        return 0, ''
    farm['coins'] += back
    return back, f' Скидка строителя: +{back} монет.'


def order_coins(farm, coins):
    """The trader's bonus on a resident's order."""
    return coins * bonus_pm(farm, 'trader') // 1000


def upkeep_pct(farm):
    """Percent the mastery stars of the main calling take off the upkeep."""
    st = state(farm)
    if not st:
        return 0
    return STAR_UPKEEP * min(STAR_UPKEEP_MAX, stars(points(farm, st['main'])))


def title(cid, r):
    titles = CALLINGS_BY_ID[cid]['titles']
    return titles[3] if r >= 10 else titles[(r - 1) // 3]


def farm_title(farm):
    """The title shown under the farm's name, or None."""
    st = state(farm)
    if not st:
        return None
    p = points(farm, st['main'])
    r = rank(p)
    s = stars(p)
    return title(st['main'], r) + (f' ★{s}' if s else '')


# ------------------------------------------------------------------------------------------------------------ commands
def choose(farm, cid, now):
    need(cid in IDS, 'invalid_command', 'Нет такого призвания.', 422)
    need(full_level(farm['xp']) >= OPEN_LEVEL, 'locked', f'Призвание выбирают с {OPEN_LEVEL} уровня.')
    st = state(farm)
    name = CALLINGS_BY_ID[cid]['name']
    if st is None:
        farm[KEY] = dict(main=cid, second=None, points={cid: 0}, season=None)
        event(farm, now, f'Выбрано призвание: {name}. Опыт своей ветки теперь поднимает ранг.', 'calling')
        return f'Призвание выбрано: {name}.'
    need(cid != st['main'], 'same_calling', 'Это призвание уже основное.')
    _season_change(st, now)
    if cid == st['second']:
        st['main'], st['second'] = cid, st['main']
        text = f'Призвания поменялись местами: основное — {name}.'
    else:
        st['main'] = cid
        text = f'Основное призвание теперь: {name}. Очки прежнего сохранились.'
    st['points'].setdefault(cid, 0)
    event(farm, now, text, 'calling')
    return text


def pick_second(farm, cid, now):
    need(cid in IDS, 'invalid_command', 'Нет такого призвания.', 422)
    st = state(farm)
    need(st is not None, 'locked', 'Сначала выбери основное призвание.')
    need(cid != st['main'], 'same_calling', 'Это призвание уже основное.')
    need(cid != st['second'], 'same_calling', 'Это призвание уже второе.')
    need(rank(points(farm, st['main'])) >= SECOND_RANK, 'locked', f'Второе призвание открывается на {SECOND_RANK}-м ранге основного.')
    if st['second'] is not None:
        _season_change(st, now)
    st['second'] = cid
    st['points'].setdefault(cid, 0)
    name = CALLINGS_BY_ID[cid]['name']
    event(farm, now, f'Второе призвание: {name}.', 'calling')
    return f'Второе призвание: {name}. Оно растёт вдвое медленнее.'


def _season_change(st, now):
    key = season(now)
    need(st['season'] != key, 'season_used', f'Призвание уже меняли в этом сезоне ({season_name(key)}). Следующая смена — в новом сезоне.')
    st['season'] = key


def apply(farm, kind, data, now):
    if kind == 'calling_choose':
        return choose(farm, data['id'], now)
    if kind == 'calling_use':
        return use(farm, data['item'], now)
    assert kind == 'calling_second'
    return pick_second(farm, data['id'], now)


def public(farm, now):
    st = state(farm)
    lv = full_level(farm['xp'])
    b = boons(farm)
    out = dict(open=lv >= OPEN_LEVEL, level=OPEN_LEVEL, main=None, second=None, ranks=list(RANKS), star=STAR,
               second_rank=SECOND_RANK, craft_rank=CRAFT_RANK, change=True, season=season_name(season(now)),
               title=farm_title(farm), all={}, grease_until=b.get('grease_until', 0), frames=bool(b.get('frames')))
    if not st:
        return out
    out.update(main=st['main'], second=st['second'], change=st['season'] != season(now))
    for cid, centi in st['points'].items():
        p = centi // 100
        out['all'][cid] = dict(points=p, rank=rank(p), stars=stars(p), bonus_pm=bonus_pm(farm, cid))
    out['upkeep_pct'] = upkeep_pct(farm)
    return out


def earned_feathers(farm):
    """``{key: 5}`` for every rank above 1 reached in any calling (feathers.earned)."""
    st = state(farm)
    if not st:
        return {}
    return {f'calling:{cid}:{r}': 5 for cid, centi in st['points'].items() for r in range(2, rank(centi // 100) + 1)}


def validate(farm):
    from . import coffee
    b = farm.get(BOONS)
    need(b is None or (isinstance(b, dict) and set(b) <= {'grease_until', 'frames', coffee.KEY}
                       and type(b.get('grease_until', 0)) is int and type(b.get('frames', False)) is bool
                       and (coffee.KEY not in b or coffee.valid(b[coffee.KEY]))),
         'invalid_state', 'Повреждены изделия призвания.', 500)
    st = farm.get(KEY)
    if st is None:
        return
    need(isinstance(st, dict) and set(st) == {'main', 'second', 'points', 'season'} and st['main'] in IDS
         and (st['second'] is None or (st['second'] in IDS and st['second'] != st['main']))
         and isinstance(st['points'], dict) and all(k in IDS and type(v) is int and v >= 0 for k, v in st['points'].items())
         and st['main'] in st['points'] and (st['season'] is None or isinstance(st['season'], str)),
         'invalid_state', 'Повреждено призвание.', 500)


CALLINGS_BY_ID = {c['id']: c for c in CALLINGS}
