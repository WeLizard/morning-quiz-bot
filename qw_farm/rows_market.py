"""The residents' stalls on the market rows (owner's choice 2026-12-13, option 1).

Once the village has built «Торговые ряды», six residents keep a stall there and sell for coins every good of their
theme that the farm could make itself by its level: crops, animal goods, forest and lake catches, expedition materials
and the products of every workshop whose recipe is open by level (the farm need not own the workshop). Bound goods,
exotic crops, merchant wares, rare finds and festival-only recipes are never sold.

Price: two catalog prices; the «товар дня» of each stall costs one and a half. The rows' first perk («помощник»)
takes 10% off both. Each good: up to ``DAILY`` pieces a Moscow day. Two catalog prices keep making the good yourself
the better way, selling a bought good back to the warehouse is a loss, and the daily cap keeps a resident's order
(which pays up to about two prices with reputation) from becoming a coin pump.

State: ``farm['rows_market'] = {day, bought: {item: qty}}``, reset on a new Moscow day. Old farms get none.
"""
import hashlib
import math

from .catalog import (ITEMS, CROPS, ANIMALS, RECIPES, ROUTES, BUILDINGS, TREES, tick, level, crop_open, route_level)
from .domain import need, named, number, inventory, pay
from . import progression

SCHEMAS = {'rows_buy': {'item', 'qty'}}
DAILY = 10
PRICE_PCT, DEAL_PCT, PERK_PCT = 200, 150, 10

# id, resident, stall name, what it sells (one line for the card)
STALLS = (
    ('igor', 'Суслик Игорь', 'Овощной ряд', 'Урожай грядок, полей и сада, грибы, ягоды, орехи'),
    ('kaya', 'Кошка Кая', 'Молочный ряд', 'Молоко, яйца, сыры, кисломолочное, колбасы, рыба'),
    ('agata', 'Агата', 'Хлебный и сладкий ряд', 'Мука, хлеб, пироги, сладости, варенье, мёд, заготовки'),
    ('filinych', 'Филиныч', 'Чайный ряд', 'Чай, кофе, соки, морсы, квас и погребные напитки'),
    ('sonya', 'Кошка Соня', 'Ткани', 'Шерсть, пух, перья, пряжа, полотно, одежда, мыло и свечи'),
    ('krot', 'Механик Крот', 'Стройматериалы и корма', 'Древесина, сено, зерносмесь; камень, глина и смола — после экспедиций'),
)
STALL_IDS = tuple(s[0] for s in STALLS)

BUILDING_STALL = {
    'feedmill': 'krot',
    'dairy': 'kaya', 'creamery': 'kaya', 'smokehouse': 'kaya', 'sausage_shop': 'kaya',
    'mill': 'agata', 'bakery': 'agata', 'confectionery': 'agata', 'kitchen': 'agata', 'cannery': 'agata',
    'noodle_shop': 'agata', 'oil_press': 'agata', 'dryer': 'agata', 'syrupery': 'agata',
    'teahouse': 'filinych', 'tea_factory': 'filinych', 'coffee_roastery': 'filinych', 'juicery': 'filinych',
    'cellar': 'filinych', 'energy_shop': 'filinych',
    'spinnery': 'sonya', 'weavery': 'sonya', 'loom': 'sonya', 'tailor': 'sonya', 'soapery': 'sonya',
}
FOOD_ANIMAL_GOODS = {'egg', 'milk', 'duck_egg', 'goat_milk', 'truffle', 'meat', 'turkey_egg', 'quail_egg', 'ostrich_egg'}
ROUTE_ITEM_STALL = {
    'wood': 'krot', 'clay': 'krot', 'rubble_stone': 'krot', 'cut_stone': 'krot', 'resin': 'krot', 'salt': 'krot',
    'alum': 'krot', 'woad': 'sonya', 'madder_root': 'sonya', 'saffron_stigma': 'sonya',
    'seaweed': 'kaya', 'herring': 'kaya', 'yak_milk': 'kaya', 'mountain_herbs': 'filinych', 'hay': 'krot',
    'tea_leaf': 'filinych', 'coffee_cherry': 'filinych', 'cotton': 'sonya',   # raw goods of the plantations
}
NEVER = {'meteor_dust', 'star_sheet'}            # the stargazer's sheets stay a find of the observatory road
KINDS = {'crop', 'product', 'forest', 'fish', 'expedition'}


def _route_stall(route, item):
    if item in ROUTE_ITEM_STALL:
        return ROUTE_ITEM_STALL[item]
    return 'kaya' if route.get('kind') == 'fishing' or route.get('category') == 'fishing' else 'igor'


def _stall_map():
    """item -> stall id; the first producer in this order wins (crops, animals, roads, then workshops)."""
    out = {}
    for c in CROPS.values():
        out.setdefault(c['id'], 'igor')
    for t in TREES.values():
        out.setdefault(t['fruit'], 'igor')
    for a in ANIMALS.values():
        for item in a['outputs']:
            out.setdefault(item, 'agata' if item == 'honey' else 'kaya' if item in FOOD_ANIMAL_GOODS else 'sonya')
    for r in ROUTES.values():
        for item in r['outputs']:
            out.setdefault(item, _route_stall(r, item))
    for b in BUILDING_STALL:
        for r in RECIPES.values():
            if r['building'] == b:
                for item in r['outputs']:
                    out.setdefault(item, BUILDING_STALL[b])
    for item in ('tea_leaf', 'coffee_cherry', 'cotton'):
        out.setdefault(item, ROUTE_ITEM_STALL[item])
    return {k: v for k, v in out.items() if k in ITEMS and not ITEMS[k].get('bound') and not ITEMS[k].get('exotic')
            and ITEMS[k]['kind'] in KINDS and k not in NEVER}


STALL_OF = _stall_map()


def in_reach(farm):
    """What the farm could make itself by its level: like ``domain.reachable`` but without owning the workshop or the
    animal. Plus whatever the farm really can make now (a bearing tree, a plantation)."""
    from .domain import reachable, expeditions_done
    from .textile import recipe_level
    lv, done = level(farm['xp']), expeditions_done(farm)
    from .callings import opens
    out = {k for k, v in CROPS.items() if crop_open(v, lv, done) and not v.get('orchard') and opens(farm, v)}
    out |= {t['fruit'] for t in TREES.values() if t['level'] <= lv}
    out |= set(reachable(farm))
    for _ in range(20):
        old = len(out)
        for r in ROUTES.values():
            if route_level(r) <= lv and not r.get('joint') and not r.get('secret') and not r.get('land') \
                    and set(r['inputs']) <= out:
                out.update(r['outputs'])
        for a in ANIMALS.values():
            if a['level'] <= lv and set(a['inputs']) <= out:
                out.update(a['outputs'])
        for r in RECIPES.values():
            if r['building'] in BUILDING_STALL and not r.get('exclusive') and not r.get('upgrade_level') \
                    and BUILDINGS.get(r['building'], {}).get('level', 0) <= lv and recipe_level(farm, r) <= lv \
                    and set(r['inputs']) <= out:
                out.update(r['outputs'])
        if len(out) == old:
            break
    return out


def is_open(farm):
    from .construction import rows_open
    return rows_open(farm)


def discount(farm):
    from .construction import perk
    return PERK_PCT if perk(farm, 'stalls', 1) else 0


def price(farm, item, deal=False):
    base = int(ITEMS[item]["price"]) * (DEAL_PCT if deal else PRICE_PCT)
    return max(1, math.ceil(base * (100 - discount(farm)) / 10000))


def stock(farm):
    """{stall id: [item, ...]} sorted by the catalog price, then the name; empty stalls are kept."""
    reach = in_reach(farm)
    out = {s: [] for s in STALL_IDS}
    for item, stall in STALL_OF.items():
        if item in reach:
            out[stall].append(item)
    for items in out.values():
        items.sort(key=lambda i: (ITEMS[i]['price'], ITEMS[i]['name']))
    return out


def deals(farm, day, goods=None):
    """The «товар дня» of every stall: a roll on the farm, the day and the stall, so it is the same all day."""
    goods = goods if goods is not None else stock(farm)
    out = {}
    for stall, items in goods.items():
        if items:
            roll = int(hashlib.sha256(f'{farm["id"]}:{day}:{stall}:rows'.encode()).hexdigest()[:8], 16)
            out[stall] = items[roll % len(items)]
    return out


def _today(farm, day):
    s = farm.get('rows_market')
    return s['bought'] if s and s.get('day') == day else {}


def buy(farm, data, now):
    need(is_open(farm), 'rows_closed', 'Торговые ряды ещё не построены.')
    item = named(ITEMS, data['item'])['id']
    qty = number(data['qty'], 1, DAILY)
    goods = stock(farm)
    stall = STALL_OF.get(item)
    need(stall is not None and item in goods[stall], 'rows_item', f'«{ITEMS[item]["name"]}» в рядах пока не продают.')
    day = progression.moscow_day(tick(now))
    bought = _today(farm, day)
    left = DAILY - bought.get(item, 0)
    need(left > 0, 'rows_sold_out', f'«{ITEMS[item]["name"]}» на сегодня раскупили. Завтра привезут ещё.')
    need(qty <= left, 'rows_left', f'Сегодня можно взять ещё {left} шт.')
    deal = deals(farm, day, goods).get(stall) == item
    total = price(farm, item, deal) * qty
    pay(farm, total)
    inventory(farm, {item: qty})
    if farm.get('rows_market', {}).get('day') != day:
        farm['rows_market'] = dict(day=day, bought={})
    farm['rows_market']['bought'][item] = bought.get(item, 0) + qty
    farm['stats']['rows_bought'] = farm['stats'].get('rows_bought', 0) + qty
    rest = left - qty
    tail = f' Сегодня можно взять ещё {rest} шт.' if rest else ' На сегодня это всё, завтра привезут ещё.'
    return f'Куплено: {ITEMS[item]["name"]} ×{qty} за {total} монет.{tail}'


def public(farm, now):
    """Owner-only read model; never mutates the farm. ``None`` until the rows are built."""
    if not is_open(farm):
        return None
    day = progression.moscow_day(tick(now))
    goods = stock(farm)
    picks = deals(farm, day, goods)
    bought = _today(farm, day)
    stalls = []
    for sid, who, name, about in STALLS:
        stalls.append(dict(id=sid, who=who, name=name, about=about, deal=picks.get(sid),
                           items=[[i, price(farm, i, picks.get(sid) == i), DAILY - bought.get(i, 0)] for i in goods[sid]]))
    return dict(day=day, daily=DAILY, discount=discount(farm), price_pct=PRICE_PCT, deal_pct=DEAL_PCT, stalls=stalls)


def validate(farm):
    s = farm.get('rows_market')
    if s is None:
        return
    need(isinstance(s, dict) and set(s) == {'day', 'bought'} and type(s['day']) is int and isinstance(s['bought'], dict)
         and len(s['bought']) <= len(ITEMS)
         and all(k in ITEMS and type(v) is int and 1 <= v <= DAILY for k, v in s['bought'].items()),
         'invalid_rows_market', 'Некорректные покупки в рядах.', 500)
