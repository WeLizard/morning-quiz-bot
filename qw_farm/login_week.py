"""«Неделя Филиныча»: a daily gift for coming to the farm (owner's decisions 2026-12-12).

Farm only: no gifts go to other games. The player claims one gift per Moscow day (``claim_login``); the server owns the
day, so a changed phone clock gains nothing. A missed day never resets the week: the next claim simply takes the next
gift, and day 7 (the chest) always comes after six claims. Every claim also counts towards Филиныч's statue, which grows
with the total number of claimed days, not with a streak: 30 a plaque, 100 bronze, 200 silver, 365 gold.

Gifts reuse goods that already have a use: foreign seeds (one pack = 3 plantings, the merchant's best crop open at the
player's level), forest berries and nuts (jam, oil), feathers (pillows, quilts), a free decor piece through the same
``decor_credits`` the caravan uses, and coins scaled by the level's daily income (``income_ref``), so a gift means the
same at level 2 and level 40. The coins are a separate fixed source, outside the shared premium budget of
``daily_bonus``: at most 20% of one day's income a week.

State: ``farm['login_week'] = {day, total}`` — the Moscow day of the last claim and the number of claimed days.
"""
from .catalog import ITEMS, EXOTIC_CROPS, MARKET, BUILDINGS, income_ref, level, tick
from .domain import need, inventory
from . import market, progression

SCHEMAS = {'claim_login': set()}
KEY = 'login_week'
MAX_COINS = 10**12
SEED_PACK = 3                     # one pack of foreign seeds: three plantings
COIN_PCT = {3: 4, 6: 6, 7: 10}    # coin days: percent of the level's daily income
FOREST = {'wildberry': 3, 'hazelnut': 2}
FEATHERS = {'feather': 2}
CHEST = {'honey': 1, 'jam': 1}
DECOR = MARKET['caravan']['decor']   # the caravan's free decor, one piece in turn each week
# days, tier, name, «до …» (genitive for the card: «До бронзовой статуи — 70 дней»)
STATUE = ((30, 'plaque', 'Табличка Филиныча', 'таблички'), (100, 'bronze', 'Бронзовый Филиныч', 'бронзовой статуи'),
          (200, 'silver', 'Серебряный Филиныч', 'серебряной статуи'), (365, 'gold', 'Золотой Филиныч', 'золотой статуи'))
STATUE_ID = 'owl_statue'   # the building of the statue (catalog BUILDINGS)
TITLES = {1: 'Семена', 2: 'Лесная корзинка', 3: 'Монеты', 4: 'Декор', 5: 'Перья', 6: 'Монеты', 7: 'Сундук'}

assert all(k in ITEMS for k in (*FOREST, *FEATHERS, *CHEST)) and all(d in BUILDINGS for d in DECOR) and STATUE_ID in BUILDINGS


def _state(farm):
    return farm.get(KEY) or dict(day=-1, total=0)


def _coins(farm, pct):
    return max(1, income_ref(level(farm['xp'])) * pct // 100)


def _seed(farm):
    lv = level(farm['xp'])
    open_ = [c for c in EXOTIC_CROPS.values() if c['level'] <= lv]
    return max(open_, key=lambda c: c['level'])['seed'] if open_ else None


def gift(farm, weekday, week):
    """What the gift of ``weekday`` (1..7) of the player's ``week`` (0, 1, ...) is now: ``{items, coins, decor}``.

    Pure, so the card the client draws and the tests agree with what the server pays."""
    if weekday == 1:
        seed = _seed(farm)
        return dict(items={seed: SEED_PACK}, coins=0, decor=None) if seed else dict(items={}, coins=_coins(farm, 4), decor=None)
    if weekday == 2:
        return dict(items=dict(FOREST), coins=0, decor=None)
    if weekday == 4:
        credits = farm.get('market', {}).get('decor_credits', [])
        if len(credits) < 5:
            return dict(items={}, coins=0, decor=DECOR[week % len(DECOR)])
        return dict(items={}, coins=_coins(farm, 4), decor=None)   # five free pieces already wait in the catalogue
    if weekday == 5:
        return dict(items=dict(FEATHERS), coins=0, decor=None)
    if weekday == 7:   # the chest; its golden feathers are granted by feathers.py (key ``week:N``) from the same claim
        from . import feathers
        return dict(items=dict(CHEST), coins=_coins(farm, COIN_PCT[7]), decor=None, feathers=feathers.CHEST)
    return dict(items={}, coins=_coins(farm, COIN_PCT[weekday]), decor=None)


def statue(total):
    """``(tier id or None, name or None, next threshold or None, «до …» of the next tier or None)`` for the day total."""
    reached = [s for s in STATUE if total >= s[0]]
    ahead = [s for s in STATUE if total < s[0]]
    tier = reached[-1] if reached else None
    nxt = ahead[0] if ahead else None
    return (tier[1] if tier else None, tier[2] if tier else None, nxt[0] if nxt else None, nxt[3] if nxt else None)


def statue_tier(farm):
    """The tier of Филиныч's statue on this farm, None before 30 claimed days."""
    return statue(_state(farm)['total'])[0]


def dress_statue(farm, objects):
    """Put the current tier on the statue among projected ``objects`` (copies), so the scene draws the right one."""
    tier = statue_tier(farm) or 'plaque'
    for obj in objects:
        if obj['type'] == STATUE_ID:
            obj['tier'] = tier


def _lower(name):
    return name[:1].lower() + name[1:]


def _describe(g):
    parts = [f'{_lower(ITEMS[k]["name"])} ×{q}' for k, q in g['items'].items()]
    if g['decor']:
        parts.append(f'{_lower(BUILDINGS[g["decor"]]["name"])} (бесплатно в «Каталоге»)')
    if g['coins']:
        parts.append(f'{g["coins"]} монет')
    if g.get('feathers'):
        from .feathers import phrase
        parts.append(phrase(g['feathers']))
    return ', '.join(parts)


def claim(farm, now):
    day = progression.moscow_day(tick(now))
    s = _state(farm)
    need(s['day'] != day, 'claimed_today', 'Сегодняшний подарок уже у тебя. Приходи завтра.')
    weekday, week = s['total'] % 7 + 1, s['total'] // 7
    g = gift(farm, weekday, week)
    need(farm['coins'] + g['coins'] <= MAX_COINS, 'balance_full', 'На счёте нет места для монет.')
    if g['items']:
        inventory(farm, g['items'])
    if g['decor']:
        market.upgrade_market(farm)['decor_credits'].append(g['decor'])
    farm['coins'] += g['coins']
    before = statue(s['total'])[0]
    farm[KEY] = dict(day=day, total=s['total'] + 1)
    text = f'Неделя Филиныча, день {weekday} — {_describe(g)}.'
    tier, name, _, _ = statue(farm[KEY]['total'])
    if tier != before:
        from . import feathers
        text += f' {farm[KEY]["total"]} дней на ферме — {name}! +{feathers.phrase(feathers.STATUE[tier])}.'
        if before is None:
            text += ' Статуя ждёт тебя в «Каталоге», в разделе «Декор».'
    return text


def public(farm, now):
    day = progression.moscow_day(tick(now))
    s = _state(farm)
    today = s['day'] == day
    # The week on the card: the days of the current seven, claimed ones first. After a claim of day 7 the card keeps
    # showing the finished week until tomorrow.
    done = s['total'] % 7 or (7 if today and s['total'] else 0)
    week = (s['total'] - done) // 7
    gifts = [dict(day=d, title=TITLES[d], text=_describe(gift(farm, d, week)), taken=d <= done) for d in range(1, 8)]
    tier, name, nxt, goal = statue(s['total'])
    return dict(day=day, today=today, total=s['total'], next_day=None if today else s['total'] % 7 + 1, gifts=gifts,
                statue=dict(tier=tier, name=name, next=nxt, goal=goal, left=nxt - s['total'] if nxt else 0))


def merge(main, secondary):
    """Two accounts of one person: the same days were usually claimed on both, so keep the larger count, never
    the sum, and the later claim day, so the merge never opens a second gift today."""
    left, right = _state(main), _state(secondary)
    if secondary.get(KEY) is not None:
        main[KEY] = dict(day=max(left['day'], right['day']), total=max(left['total'], right['total']))


def validate(farm):
    s = farm.get(KEY)
    if s is None:
        return
    need(type(s) is dict and set(s) == {'day', 'total'} and all(type(s[k]) is int for k in s)
         and s['day'] >= -1 and 0 <= s['total'] <= 100000, 'invalid_login_week', 'Некорректная неделя Филиныча.', 500)
