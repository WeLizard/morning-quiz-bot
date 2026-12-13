"""«Ярмарка выходного дня» on the built «Ярмарочное поле» (docs/tasks/FARM_VILLAGE_CONSTRUCTION.md §3.3, owner 2026-12-13).

Saturdays and Sundays, Moscow time, for a farm from FUND_LEVEL whose village has the fairground open (the farm's mirror
``village_bonus.open``). Two things to do:
  * Kaya's contest «Лучший товар»: one piece of a good of the week's theme, once a weekend; three judges give 2-4 stars by
    the good's price among the theme's goods and +1 for one of their three favourites of the week (shown in advance);
    coins from the shared daily bonus and 1-3 golden feathers by the stars (``fair:WEEK``, feathers.earned);
  * Pukh's ballista contest: the weekend's best score of the ballista goes to the fair's table.
The boards (five best of the village) read the farms' own records, like the honour bench of the tavern.
"""
from __future__ import annotations

from functools import lru_cache
from hashlib import sha256
import random

import sqlalchemy as sa

from . import daily_bonus
from .catalog import CROPS, FUND_LEVEL, ITEMS, RECIPES, income_ref, level
from .domain import inventory, need, unbound

KEY = 'fair_week'
COMMANDS = {'fair_enter'}
JUDGES = ('Кая', 'Агата', 'Олег')
FAVOURITES = 3
COIN_DIVISOR = 300                      # coins = stars x income_ref / 300 (15 stars: 5% of a day before the bonus cap)
FEATHER_STARS = ((13, 3), (11, 2), (8, 1))       # 13+ needs the top of the theme and two judges' favourite
BOARD = 5
KEEP_WEEKS = 8                          # feather records kept in the farm; granted rows stay in the ledger anyway
THEMES = (
    ('bakery', 'Выпечка', ('bakery', 'confectionery')),
    ('dairy', 'Молочный стол', ('dairy', 'creamery', 'oil_press')),
    ('kitchen', 'Кухня Агаты', ('kitchen', 'cannery', 'sausage_shop', 'smokehouse', 'noodle_shop')),
    ('drinks', 'Напитки', ('teahouse', 'juicery', 'cellar', 'syrupery', 'tea_factory')),
    ('craft', 'Рукоделие', ('loom', 'weavery', 'spinnery', 'tailor', 'dyeworks', 'soapery')),
    ('harvest', 'Урожай', ('dryer',)),
)


def weekday(day):
    return (day + 3) % 7                # 0 = Monday


def week_of(day):
    return (day + 3) // 7               # Monday-to-Sunday weeks; the fair is the Saturday and Sunday of its week


def weekend(day):
    return weekday(day) >= 5


def theme(week):
    return THEMES[week % len(THEMES)]


@lru_cache(maxsize=None)
def theme_items(theme_id):
    """The goods of a theme, cheapest first: what the theme's buildings make (and, for the harvest, the crops)."""
    tid, _, buildings = next(t for t in THEMES if t[0] == theme_id)
    out = {o for r in RECIPES.values() if r['building'] in buildings for o in r['outputs']}
    if tid == 'harvest':
        out |= set(CROPS)
    out = {k for k in out if k in ITEMS and not ITEMS[k].get('bound') and not ITEMS[k].get('calling') and ITEMS[k].get('price', 0) > 0}
    return tuple(sorted(out, key=lambda k: (ITEMS[k]['price'], k)))


def base_stars(item, items):
    prices = [ITEMS[k]['price'] for k in items]
    median, top = prices[len(prices) // 2], prices[min(len(prices) - 1, int(len(prices) * 0.85))]
    p = ITEMS[item]['price']
    return 4 if p >= top else 3 if p >= median else 2


@lru_cache(maxsize=64)
def favourites(week):
    """Each judge's three favourites of the week: Kaya from the dearer half, Agata from the cheaper one, Oleg from all."""
    items = theme_items(theme(week)[0])
    rng = random.Random(int(sha256(f'fair-week:{week}'.encode()).hexdigest()[:16], 16))
    half = len(items) // 2
    pools = (items[half:], items[:half], items)
    return tuple(tuple(sorted(rng.sample(pool, min(FAVOURITES, len(pool))))) for pool in pools)


def judge(item, week):
    items = theme_items(theme(week)[0])
    base = base_stars(item, items)
    return [base + (item in fav) for fav in favourites(week)]


def feathers_for(stars):
    return next((n for at, n in FEATHER_STARS if stars >= at), 0)


def is_open(farm):
    return 'fairground' in ((farm.get('village_bonus') or {}).get('open') or [])


def _state(farm, week):
    st = farm.get(KEY)
    if not isinstance(st, dict):
        st = {}
    if st.get('week') != week:
        st = dict(week=week, entry=None, ballista=None, feathers=st.get('feathers', {}))
    return st


def earned_feathers(farm):
    return {f'fair:{w}': n for w, n in ((farm.get(KEY) or {}).get('feathers') or {}).items() if n > 0}


def enter(farm, data, now):
    from .progression import moscow_day
    need(isinstance(data, dict) and set(data) == {'week', 'item'}, 'invalid_command', 'Некорректные параметры действия.', 422)
    day = moscow_day(now)
    week = week_of(day)
    need(level(farm['xp']) >= FUND_LEVEL, 'locked', f'Конкурс открывается с {FUND_LEVEL} уровня.')
    need(weekend(day), 'fair_closed', 'Ярмарка работает по субботам и воскресеньям.')
    need(data['week'] == week, 'fair_stale', 'Ярмарка уже сменилась. Открой поле снова.')
    item = data['item']
    need(isinstance(item, str) and item in theme_items(theme(week)[0]), 'not_in_theme',
         f'На этой неделе Кая принимает только «{theme(week)[1].lower()}».', 422)
    unbound([item])
    st = _state(farm, week)
    need(not st.get('entry'), 'fair_entered', 'Товар на конкурс этих выходных уже выставлен.')
    inventory(farm, {item: 1}, -1)
    stars = judge(item, week)
    total = sum(stars)
    coins = daily_bonus.grant(farm, 'fair_contest', min(total * income_ref(level(farm['xp'])) // COIN_DIVISOR,
                                                        max(0, 10 ** 12 - farm['coins'])), now)   # grant pays it in
    st['entry'] = dict(item=item, stars=stars, total=total, at=int(now), coins=coins)
    feathers = dict(st.get('feathers') or {})
    feathers[str(week)] = feathers_for(total)
    st['feathers'] = dict(sorted(feathers.items(), key=lambda kv: int(kv[0]))[-KEEP_WEEKS:])
    farm[KEY] = st
    marks = ', '.join(f'{name} — {s}' for name, s in zip(JUDGES, stars))
    text = f'Кая приняла «{ITEMS[item]["name"]}». Судьи: {marks}. Всего звёзд: {total}.'
    if coins:
        text += f' +{coins} мон.'
    return text


def record_ballista(farm, score, now):
    """Pukh's ballista at the weekend fair: keep the weekend's best score (called after a scored, non-practice shot)."""
    from .progression import moscow_day
    day = moscow_day(now)
    if not (weekend(day) and is_open(farm) and level(farm['xp']) >= FUND_LEVEL) or type(score) is not int or score <= 0:
        return False
    st = _state(farm, week_of(day))
    best = st.get('ballista') or {}
    if score <= best.get('score', 0):
        farm[KEY] = st
        return False
    st['ballista'] = dict(score=score, at=int(now))
    farm[KEY] = st
    return True


def merge(main, secondary):
    """An account merge: the newer week wins; in one week the better entry and score; the feather records add up by max."""
    a, b = main.get(KEY) or {}, secondary.get(KEY) or {}
    if not b:
        return
    feathers = dict(a.get('feathers') or {})
    for w, n in (b.get('feathers') or {}).items():
        feathers[w] = max(n, feathers.get(w, 0))
    if b.get('week', -1) > a.get('week', -1):
        out = dict(b)
    else:
        out = dict(a)
        if b.get('week') == a.get('week'):
            for k, field in (('entry', 'total'), ('ballista', 'score')):
                if (b.get(k) or {}).get(field, 0) > (a.get(k) or {}).get(field, 0):
                    out[k] = b[k]
    out['feathers'] = dict(sorted(feathers.items(), key=lambda kv: int(kv[0]))[-KEEP_WEEKS:])
    main[KEY] = out


async def boards(unit, week):
    """Five best of the village in the week's contest and ballista: [{name, total, item}], [{name, score}]."""
    s = unit.t['states']
    accounts = s.metadata.tables.get('accounts')
    w = s.c.payload[KEY]['week'].as_integer()
    out = []
    for path, field in (('entry', 'total'), ('ballista', 'score')):
        value = s.c.payload[KEY][path][field].as_integer()
        at = s.c.payload[KEY][path]['at'].as_integer()
        q = sa.select(s.c.name, s.c.payload[KEY][path]['item'].as_string(), value).where(w == week, value > 0)
        if accounts is not None and 'rating_hidden' in accounts.c and 'account_id' in s.c:
            q = q.join(accounts, accounts.c.id == s.c.account_id).where(accounts.c.rating_hidden.is_(False))
        rows = (await unit.execute(q.order_by(value.desc(), at, s.c.name).limit(BOARD))).all()
        out.append([dict(name=n, item=i, total=v) if path == 'entry' else dict(name=n, score=v) for n, i, v in rows])
    return out


async def projection(unit, farm, now):
    from .progression import moscow_day
    day = moscow_day(now)
    week = week_of(day)
    active = weekend(day)
    shown = week if active else week - 1            # on weekdays: the last fair's results
    tid, name, _ = theme(week)
    st = _state(farm, week) if active else (farm.get(KEY) or {})
    items = theme_items(tid)
    stock = farm.get('inventory') or {}
    own = sorted(({'id': k, 'qty': stock[k], 'stars': judge(k, week)} for k in items
                  if stock.get(k, 0) > 0 and not ITEMS[k].get('bound')), key=lambda r: (-sum(r['stars']), r['id']))
    contest, ballista = await boards(unit, shown) if hasattr(unit, 't') and 'states' in unit.t else ([], [])
    return dict(open=is_open(farm), active=active, level_ok=level(farm['xp']) >= FUND_LEVEL, level=FUND_LEVEL,
                week=week, theme=dict(id=tid, name=name, count=len(items)),
                judges=[dict(name=j, favourites=list(f)) for j, f in zip(JUDGES, favourites(week))],
                own=own[:12], entry=st.get('entry') if st.get('week') == week else None,
                ballista=st.get('ballista') if st.get('week') == week else None,
                board=dict(week=shown, contest=contest, ballista=ballista,
                           theme=theme(shown)[1]),
                feather_stars=[list(x) for x in FEATHER_STARS])


def validate(farm):
    st = farm.get(KEY)
    if st is None:
        return
    need(isinstance(st, dict) and type(st.get('week')) is int and isinstance(st.get('feathers', {}), dict)
         and all(isinstance(k, str) and k.lstrip('-').isdigit() and type(v) is int and 0 <= v <= 3
                 for k, v in (st.get('feathers') or {}).items()),
         'invalid_state', 'Некорректное состояние ярмарки.', 500)
