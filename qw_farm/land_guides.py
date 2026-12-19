"""Residents of the far lands and their camps (FARM_DYEWORKS_AND_ENDGAME.md §4а.9, parts 2 and 3).

Each of the eight far lands has one resident. The game calls them «житель земли»: the word «проводник» already names the
helpers a player hires and sends on trips (HELPERS, role ``guide``), so the land's resident never borrows it on screen.

* The resident is met when the first expedition to the land has come back (``expeditions.trips[land] >= 1``).
* The camp («Стоянка») is the player's own building on that land, two stages: village materials (wood, cut stone, coins),
  then the land's own raw goods. ``land_camp {land}`` pays the next stage at once. Without the finished camp the resident
  only gets acquainted; with it he gives one order a day.
* The order (``land_order {land, day, item}``) asks for goods of the farm from the resident's list, for about ``ORDER_PCT``
  percent of the player's daily reference income. It pays coins, XP and a little raw of the land, and one point of the
  land's reputation. The ladder is the village one (``catalog.REP_NAMES`` / ``REP_POINTS``); each step gives
  ``REP_BONUS`` percent more haul of the player's own expeditions and work on this land (at most 25 %).
* A tapestry of the dyer's «Гобеленная» (``land_gift {land, item}``, ``catalog.TAPESTRIES``) is a gift a resident takes
  once a Moscow week (``week_of``) once his camp stands: ``GIFT_REP`` points of friendship, nothing else.
* The «Большой тракт» (``construction`` project ``road``) makes every expedition 20 % shorter for everybody once it is
  open; its «Мастер» tier makes the camps a quarter cheaper (``CAMP_DISCOUNT``).

Farm state ``farm['land_guides'] = {land: {camp: 0..2, rep: points, day: last delivered day or None[, gift: week]}}`` — absent in older
saves, an entry appears with the first camp stage or order. The order of the day is derived, not stored: from the day, the
farm id and the player's level, so a retry of the same command meets the same order and nothing can be rerolled.
"""
from hashlib import sha256
import math

from .catalog import ITEMS, RECIPES, ROUTES, REP_NAMES, REP_POINTS, TAPESTRIES, income_ref, level, tick
from .domain import need, inventory, pay
from . import progression

KEY = 'land_guides'
SCHEMAS = {'land_camp': {'land'}, 'land_order': {'land', 'day', 'item'}, 'land_gift': {'land', 'item'}}
ORDER_PCT = 1            # value of the goods of one order, percent of income_ref of the player's level
ORDER_QTY_MAX = 40
ORDER_PREMIUM = 35       # percent paid on top of the goods' price
ORDER_XP_DIV = 5         # XP = value // ORDER_XP_DIV (as the caravan)
ORDER_RAW = 3            # pieces of the land's first raw good
REP_BONUS = 5            # percent more haul per reputation step
CAMP_DISCOUNT = 25       # percent off both camp stages for a «Мастер» of the Большой тракт
ROAD_SPEED = 80          # percent of an expedition's time once the Большой тракт is open
DAY_SHIFT = 10800        # Moscow day, as the village errands
GIFT_REP = 3             # friendship points of a tapestry, once a week per resident

# land -> resident: name, what he is, what he asks of the farm, how he greets before the camp and once it stands
GUIDES = {
    'flood_meadows': dict(name='Цапля Варвара', who='плетёт корзины из осоки', wants=('bread', 'honey', 'flax'),
                          hello='Варвара стоит в протоке на одной ноге и не сводит глаз с осоки. «Корзину на ветер не сплетёшь. '
                                'Поставь на сухом бугре стоянку — тогда и поговорим о деле».',
                          camp='«Вот и сухо, и видно далеко. Хлеба бы к ужину, да мёду, а льна — на ручки корзин».'),
    'steppe_kurgan': dict(name='Сурок Байбак', who='хранитель кургана', wants=('cheese', 'dried_apples', 'wool_cloth'),
                          hello='Байбак свистит с вершины кургана и прячется. Потом осторожно выглядывает: «Ветер тут '
                                'злой. Без стоянки ты до вечера не досидишь, а я при чужих не разговорчивый».',
                          camp='«Курган любит, когда гостей кормят. Сыру бы, яблок сушёных, а сукна — от ветра под камень».'),
    'stone_quarry': dict(name='Барсук Прохор', who='каменотёс', wants=('soup', 'kvass', 'wood'),
                         hello='Прохор не отрывается от клина: «Камень спешки не любит. Сложишь себе стоянку — '
                               'приходи, покажу, где у глыбы слабое место».',
                         camp='«Без похлёбки и квасу камень не колется. И брёвен подкинь — катки под глыбы стёрлись».'),
    'south_caravan': dict(name='Верблюд Бархан', who='караванщик', wants=('tea', 'gingerbread', 'chintz'),
                          hello='Бархан жуёт что-то сухое и смотрит поверх твоей головы: «Караван гостя у огня примет. '
                                'А огонь разводят на своей стоянке, не на чужой».',
                          camp='«Дорога длинная. Чаю бы, пряников медовых, а ситца — на подарки в городах за песками».'),
    'sea_coast': dict(name='Баклан Кузьма', who='смотритель маяка', wants=('bread', 'barrel_pickles', 'yarn'),
                      hello='Кузьма сушит крылья на перилах маяка: «С моря видать всякого. Поставь стоянку повыше '
                            'от прилива — тогда будем соседи, а не прохожие».',
                      camp='«Хлеб, соленья в бочке — это для зимовки. А пряжа — сети чинить, их опять порвала сельдь».'),
    'mountain_pasture': dict(name='Горный козёл Елисей', who='пастух', wants=('salt', 'bread', 'wool'),
                             hello='Елисей стоит на уступе, где и тропы-то нет: «Яки чужих не любят. Обживись тут, '
                                   'поставь стоянку — тогда подпустят».',
                             camp='«Соли якам, хлеба пастухам, а шерсть — на подстилки, в горах ночи холодные».'),
    'north_taiga': dict(name='Бурундук Кедрыч', who='промысловик', wants=('jam', 'honey_candle', 'mittens'),
                        hello='Кедрыч набивает щёки орехами и говорит невнятно: «В тайге без зимовья никак. '
                              'Сруби себе избушку — потом и про орехи потолкуем».',
                        camp='«Варенья к чаю, свечку медовую — в зимовье темно, и варежки, а то лапы мёрзнут».'),
    'old_observatory': dict(name='Летучая мышь Луня', who='ученица звездочёта', wants=('tea', 'honey_candle', 'apple_pie'),
                            hello='Луня висит вниз головой под куполом и шепчет звёздам их имена. «Звездочёт ушёл и '
                                  'не вернулся. Останься на холме — со своей стоянкой ночь не страшная».',
                            camp='«Ночи длинные. Чаю, свечу медовую — читать карты, и яблочного пирога. Учитель его любил».'),
}


def lands():
    return tuple(GUIDES)


def land_of(route):
    """The far land of a route: an expedition is its own land, a work on a land names it."""
    if route.get('kind') == 'expedition':
        return route['id']
    return route.get('land')


def state(farm):
    return farm.setdefault(KEY, {})


def entry(farm, land):
    return state(farm).setdefault(land, dict(camp=0, rep=0, day=None))


def met(farm, land):
    return (farm.get('expeditions') or {}).get('trips', {}).get(land, 0) >= 1


def day_of(now):
    return int((tick(now) + DAY_SHIFT) // 86400)


def week_of(now):
    """Moscow week, Monday to Sunday (day 0 of the epoch was a Thursday)."""
    return (day_of(now) + 3) // 7


# ------------------------------------------------------------------------------------------------------------ the camp
def _raw(land):
    """The land's raw goods: its expedition's haul without the bound seeds for the own beds (they are never handed over)."""
    return {k: q for k, q in ROUTES[land]['outputs'].items() if not ITEMS[k].get('bound')}


def camp_stages(land):
    """Two stages: village materials, then the land's own raw goods (twice one expedition's haul). The lands before the
    quarry (levels 30 and 32) ask wood instead of cut stone: there is no stone yet."""
    route = ROUTES[land]
    early = route['level'] < ROUTES['stone_quarry']['level']
    first = dict(wood=160) if early else dict(wood=80, cut_stone=12)
    first['coins'] = route['cost'] * 3
    second = {k: q * 2 for k, q in _raw(land).items()}
    return first, second


def camp_need(farm, land, stage):
    """The need of a camp stage for this farm: a «Мастер» of the Большой тракт pays a quarter less (at least 1 of each)."""
    from .construction import perk
    need_ = dict(camp_stages(land)[stage])
    if perk(farm, 'road', 2):
        need_ = {k: max(1, q * (100 - CAMP_DISCOUNT) // 100) for k, q in need_.items()}
    return need_


def build_camp(farm, land):
    need(land in GUIDES, 'unknown_land', 'Такой земли нет.', 422)
    need(met(farm, land), 'land_unknown', f'Сначала дойди до земли «{ROUTES[land]["name"]}» с экспедицией.')
    stage = (state(farm).get(land) or {}).get('camp', 0)
    need(stage < 2, 'camp_done', 'Стоянка уже построена.')
    cost = camp_need(farm, land, stage)
    coins = cost.pop('coins', 0)
    need(farm['coins'] >= coins, 'insufficient_coins', f'На стоянку нужно {coins} монет.')
    inventory(farm, cost, -1)
    pay(farm, coins)
    e = entry(farm, land)
    e['camp'] += 1
    who = GUIDES[land]['name']
    if e['camp'] == 1:
        return f'«{ROUTES[land]["name"]}»: каркас стоянки стоит. Осталось обшить его тем, что даёт сама земля.'
    return f'«{ROUTES[land]["name"]}»: стоянка готова. {who} теперь заходит в гости и даёт заказ раз в день.'


# ------------------------------------------------------------------------------------------------------------ the order
def _reachable(farm, item):
    recipe = RECIPES.get(item)
    if recipe is None:
        return True              # crops, animal goods and forest goods: no recipe level of their own
    from .textile import recipe_level
    return recipe_level(farm, recipe) <= level(farm['xp'])


def order_of(farm, land, day):
    """Today's order of a resident: an item from his list that this farm can make, and its quantity (deterministic)."""
    wants = [k for k in GUIDES[land]['wants'] if _reachable(farm, k)] or [GUIDES[land]['wants'][0]]
    pick = int.from_bytes(sha256(f'{farm["id"]}:{land}:{day}:order'.encode()).digest()[:4], 'big') % len(wants)
    item = wants[pick]
    price = ITEMS[item]['price']
    target = income_ref(level(farm['xp'])) * ORDER_PCT // 100
    qty = max(1, min(ORDER_QTY_MAX, round(target / price)))
    value = price * qty
    raw = next(iter(_raw(land)))
    return dict(item=item, qty=qty, coins=math.ceil(value * (100 + ORDER_PREMIUM) / 100), xp=max(5, value // ORDER_XP_DIV),
                raw={raw: ORDER_RAW})


def deliver(farm, land, day, item, now):
    need(land in GUIDES, 'unknown_land', 'Такой земли нет.', 422)
    e = state(farm).get(land)
    need(e is not None and e['camp'] >= 2, 'camp_needed', 'Сначала построй стоянку на этой земле.')
    today = day_of(now)
    need(type(day) is int and day == today, 'stale_order', 'Заказ уже сменился. Обнови экран.')
    need(e['day'] != today, 'order_done', 'Сегодня заказ уже сдан. Новый — завтра.')
    o = order_of(farm, land, today)
    need(item == o['item'], 'stale_order', 'Заказ уже сменился. Обнови экран.')
    before = rep_info(e['rep'])
    inventory(farm, {o['item']: o['qty']}, -1)
    from . import coffee
    coins = o['coins'] + coffee.more_coins(farm, o['coins'], now)   # the honey r-rraf
    farm['coins'] += coins
    inventory(farm, o['raw'])
    progression.grant_xp(farm, o['xp'], 'order', now, True, tag='land')
    e['day'] = today
    from . import callings
    e['rep'] += callings.rep_gain(farm, e['rep'])   # the map tower: friendship half as fast again
    after = rep_info(e['rep'])
    who = GUIDES[land]['name']
    text = f'{who} благодарит: +{coins} монет, +{o["xp"]} XP, ' + \
        ', '.join(f'{ITEMS[k]["name"].lower()} ×{q}' for k, q in o['raw'].items()) + '.'
    if after['level'] > before['level']:
        text += f' Теперь вы — «{after["name"]}»: добыча на этой земле +{after["bonus"]}%.'
    from . import star_map
    return text + star_map.on_order(farm, land, e['rep'])   # «Карта звездочёта»: chapters 3 and 4


def gift(farm, land, item, now):
    """A tapestry for the resident: ``GIFT_REP`` points of friendship, once a week."""
    need(land in GUIDES, 'unknown_land', 'Такой земли нет.', 422)
    need(item in TAPESTRIES, 'not_a_gift', 'Жителям дальних земель дарят гобелены.', 422)
    e = state(farm).get(land)
    need(e is not None and e['camp'] >= 2, 'camp_needed', 'Сначала построй стоянку на этой земле.')
    week = week_of(now)
    need(e.get('gift') != week, 'gift_done', 'На этой неделе подарок уже отдан. Следующий — с понедельника.')
    before = rep_info(e['rep'])
    inventory(farm, {item: 1}, -1)
    e['gift'] = week
    e['rep'] += GIFT_REP
    after = rep_info(e['rep'])
    who = GUIDES[land]['name']
    text = f'{who} вешает «{ITEMS[item]["name"]}» у стоянки: +{GIFT_REP} к дружбе.'
    if after['level'] > before['level']:
        text += f' Теперь вы — «{after["name"]}»: добыча на этой земле +{after["bonus"]}%.'
    from . import star_map
    return text + star_map.on_friend(farm, land, e['rep'])   # «Карта звездочёта»: the fourth chapter at «Друг»


# ------------------------------------------------------------------------------------------------------------ reputation
def rep_info(points):
    lv = sum(points >= p for p in REP_POINTS) - 1
    nxt = REP_POINTS[lv + 1] if lv + 1 < len(REP_POINTS) else None
    return dict(points=points, level=lv, name=REP_NAMES[lv], bonus=lv * REP_BONUS, next=nxt)


def haul_bonus(farm, land):
    e = (farm.get(KEY) or {}).get(land)
    return rep_info(e['rep'])['bonus'] if e else 0


def boost(farm, route, outputs, seed, now=None):
    """More haul for the reputation of the land, times ``land_fests.BOOST`` after the chain of the land's festival going
    now: the whole part of the extra and the remainder by a fixed roll, so a small haul gets the promised share on average
    and a retry of the command cannot reroll it."""
    land = land_of(route)
    bonus = haul_bonus(farm, land) if land else 0
    from . import land_fests
    fest = land_fests.boost(farm, land, now) if land and now is not None else 0
    if not bonus and not fest:
        return outputs
    for k, q in outputs.items():
        if fest:                     # (100 + rep) × (100 + fest) per ten thousand
            extra, scale = q * ((100 + bonus) * (100 + fest) - 10000), 10000
        else:
            extra, scale = q * bonus, 100
        whole, part = divmod(extra, scale)
        roll = int.from_bytes(sha256(f'{seed}:{k}:haul'.encode()).digest()[:4], 'big') % scale
        outputs[k] = q + whole + (1 if roll < part else 0)
    return outputs


def provisions(farm, route):
    """What a trip takes from the store: an expedition of a «Помощник» of the Большой тракт packs one bread less."""
    from .construction import perk, ROAD_BREAD
    inputs = dict(route['inputs'])
    if route.get('kind') == 'expedition' and inputs.get('bread', 0) > ROAD_BREAD and perk(farm, 'road', 1):
        inputs['bread'] -= ROAD_BREAD
    return inputs


def trip_seconds(farm, route, seconds):
    """The Большой тракт: expeditions take ``ROAD_SPEED`` % of their time once the village has opened it."""
    if route.get('kind') == 'expedition' and 'road' in (farm.get('village_bonus') or {}).get('open', ()):
        return seconds * ROAD_SPEED / 100
    return seconds


# ------------------------------------------------------------------------------------------------------------ commands
def apply(farm, kind, data, now):
    if kind == 'land_camp':
        return build_camp(farm, data['land'])
    if kind == 'land_gift':
        return gift(farm, data['land'], data['item'], now)
    assert kind == 'land_order'
    return deliver(farm, data['land'], data['day'], data['item'], now)


def public(farm, now):
    """The residents this farm has met: the camp, the next camp stage, the reputation and today's order."""
    today = day_of(now)
    out = {}
    for land, g in GUIDES.items():
        if not met(farm, land):
            continue
        e = (farm.get(KEY) or {}).get(land) or dict(camp=0, rep=0, day=None)
        from . import callings
        row = dict(name=g['name'], who=g['who'], camp=e['camp'], rep=rep_info(e['rep']),
                   gain=callings.rep_gain(farm, e['rep']), tower=callings.has_building(farm, 'map_tower'),
                   text=g['camp'] if e['camp'] >= 2 else g['hello'])
        if e['camp'] < 2:
            row['camp_need'] = camp_need(farm, land, e['camp'])
        else:
            row['order'] = dict(order_of(farm, land, today), day=today, done=e['day'] == today)
            row['gift'] = dict(done=e.get('gift') == week_of(now), rep=GIFT_REP)
        out[land] = row
    return out


def validate(farm):
    st = farm.get(KEY)
    if st is None:
        return
    need(isinstance(st, dict) and all(
        k in GUIDES and isinstance(e, dict) and set(e) - {'gift'} == {'camp', 'rep', 'day'} and type(e['camp']) is int
        and 0 <= e['camp'] <= 2 and type(e['rep']) is int and 0 <= e['rep'] <= 10 ** 6
        and (e['day'] is None or type(e['day']) is int) and type(e.get('gift', 0)) is int
        for k, e in st.items()), 'invalid_state', 'Повреждены стоянки дальних земель.', 500)


# ------------------------------------------------------------------------------------------------------------ balance
def max_extra_daily(lv):
    """Upper bound of what the residents add per day for an active player (coins + XP, 1 XP counted as 1 coin): one order
    from every land open at this level, and the full +25 % on the dearest haul both trip places can bring in a day."""
    open_lands = [land for land in GUIDES if ROUTES[land]['level'] <= lv]
    if not open_lands:
        return 0
    target = income_ref(lv) * ORDER_PCT // 100
    orders = 0
    for land in open_lands:
        raw = next(iter(_raw(land)))
        orders += math.ceil(target * ORDER_PREMIUM / 100) + max(5, target // ORDER_XP_DIV) + ITEMS[raw]['price'] * ORDER_RAW + 1
    rate = max(sum(ITEMS[k]['price'] * q for k, q in r['outputs'].items()) / r['seconds']
               for r in ROUTES.values() if land_of(r) in open_lands and r['level'] <= lv)
    haul = rate * 2 * 86400 * (REP_BONUS * (len(REP_NAMES) - 1)) / 100
    return round(orders + haul)
