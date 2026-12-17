"""Private daily visit to the village tavern, stored in the farm aggregate."""
from functools import lru_cache
from hashlib import sha256
from itertools import permutations
import math
import random

from . import market, textile, village_effects, daily_bonus
from .catalog import ITEMS, RECIPES, income_ref, level
from .domain import inventory, need, reachable


SCHEMAS = {
    'tavern_order': {'day', 'item'},
    'tavern_serve': {'day', 'cells'},
    'tavern_toast': {'day', 'toast'},
    'tavern_favorite': {'day', 'item'},
}
TOASTS = {'harvest', 'dill', 'foam'}


# The solved tray pays TRAY_PCT % of the day's income in coins, like «Ужин дня», inside the shared daily premium budget
# (daily_bonus): the balance pass of 2026-12-17 found the stamp alone too weak for a daily riddle (FARM_ECONOMY_AUDIT.md §7).
TRAY_PCT = 1


def tray_nominal(farm):
    return max(10, income_ref(level(farm['xp'])) * TRAY_PCT // 100)


# «Поднос с характером» (FARM_VILLAGE_CONSTRUCTION.md §3.2): a new tray of the day for the whole village. The tray is two rows
# of three cells; the residents' conditions leave exactly one placement. Monday-Tuesday: three dishes, conditions on a row or
# a column; Wednesday-Friday: three dishes, the residents speak of neighbours first; the weekend adds bread to the tray.
TRAY_COLS, TRAY_CELLS = 3, 6
TRAY_BASE, TRAY_EXTRA = ('pie', 'tea', 'pancake'), 'bread'
TRAY_SPEAKERS = ('Пух', 'Соня', 'Олег', 'Агата', 'Кая', 'Игорь')
# name (also the accusative), genitive, instrumental
TRAY_WORDS = dict(pie=('пирог', 'пирога', 'пирогом'), tea=('чай', 'чая', 'чаем'),
                  pancake=('оладьи', 'оладий', 'оладьями'), bread=('хлеб', 'хлеба', 'хлебом'))
ABSOLUTE = ('row', 'col')
RELATIVE = ('left', 'above', 'apart', 'rows', 'same', 'before')


def weekday(day):
    """0 = Monday (the Moscow day 0, 1970-01-01, was a Thursday)."""
    return (day + 3) % 7


def _holds(rule, pos):
    kind, a, b = rule
    pa = pos[a]
    ra, ca = divmod(pa, TRAY_COLS)
    if kind == 'row':
        return ra == b
    if kind == 'col':
        return ca == b
    rb, cb = divmod(pos[b], TRAY_COLS)
    if kind == 'left':
        return ra == rb and ca + 1 == cb
    if kind == 'above':
        return ca == cb and ra + 1 == rb
    if kind == 'apart':
        return abs(ra - rb) + abs(ca - cb) != 1
    if kind == 'rows':
        return ra != rb
    if kind == 'same':
        return ra == rb
    return ca < cb                                                   # before: somewhere to the left


def _rule_text(rule, who):
    kind, a, b = rule
    na = TRAY_WORDS[a][0]
    if kind == 'row':
        return f'{who} просит {na} в {"верхний" if b == 0 else "нижний"} ряд.'
    if kind == 'col':
        return f'{who} просит {na} в {("левый", "средний", "правый")[b]} столбец.'
    nb, gb, ib = TRAY_WORDS[b]
    return {'left': f'{who} хочет {na} сразу слева от {gb}.',
            'above': f'{who} хочет {na} прямо над {ib}.',
            'apart': f'{who}: {na} и {nb} не должны стоять рядом.',
            'rows': f'{who} просит {na} и {nb} в разные ряды.',
            'same': f'{who} просит {na} и {nb} в один ряд.',
            'before': f'{who} хочет {na} левее {gb}.'}[kind]


@lru_cache(maxsize=64)
def puzzle(day):
    """The tray of the Moscow day: ``dict(dishes, rules=[(kind, a, b, who, text)], solution)`` with one solution."""
    rng = random.Random(int(sha256(f'tavern-tray:{day}'.encode()).hexdigest()[:16], 16))
    wd = weekday(day)
    dishes = TRAY_BASE + ((TRAY_EXTRA,) if wd >= 5 else ())
    places = [dict(zip(dishes, p)) for p in permutations(range(TRAY_CELLS), len(dishes))]
    target = rng.choice(places)
    rules = [(k, a, r) for k in ('row',) for a in dishes for r in range(2)]
    rules += [(k, a, c) for k in ('col',) for a in dishes for c in range(TRAY_COLS)]
    rules += [(k, a, b) for k in RELATIVE for a in dishes for b in dishes if a != b]
    true = [r for r in rules if _holds(r, target)]
    rng.shuffle(true)
    easy = wd <= 1
    true.sort(key=lambda r: (r[0] in RELATIVE) if easy else (r[0] in ABSOLUTE))
    chosen, left = [], places
    for r in true:
        rest = [p for p in left if _holds(r, p)]
        if len(rest) < len(left):
            chosen.append(r)
            left = rest
        if len(left) == 1:
            break
    # drop what the others already imply: anchors first on the harder days, so the neighbours carry the puzzle
    for r in sorted(chosen, key=lambda r: (r[0] in RELATIVE) if not easy else (r[0] in ABSOLUTE)):
        others = [x for x in chosen if x != r]
        if sum(all(_holds(x, p) for x in others) for p in places) == 1:
            chosen = others
    speakers = list(TRAY_SPEAKERS)
    rng.shuffle(speakers)
    out = [(k, a, b, speakers[i % len(speakers)], _rule_text((k, a, b), speakers[i % len(speakers)]))
           for i, (k, a, b) in enumerate(chosen)]
    cells = [None] * TRAY_CELLS
    for d, at in target.items():
        cells[at] = d
    return dict(dishes=list(dishes), rules=out, solution=cells)


def dishes(farm):
    kitchens = {obj['type'] for obj in farm['objects']} & {'bakery', 'kitchen'}
    if not kitchens:
        return []
    products = set(reachable(farm))
    lv = level(farm['xp'])
    dishes = sorted({
        item for recipe in RECIPES.values()
        if recipe['building'] in kitchens and textile.recipe_level(farm, recipe) <= lv
        and recipe['inputs'].keys() <= products
        for item in recipe['outputs'] if not ITEMS[item].get('bound')
    })
    return dishes


def _offer(farm, day, slot=0):
    choices = dishes(farm)
    if not choices:
        return None
    seed = sha256((f'{farm["id"]}:tavern:{day}' + (f':{slot}' if slot else '')).encode()).hexdigest()[:16]
    item = choices[int(seed, 16) % len(choices)]
    # The same base price as a resident's one-item order, before reputation bonuses.
    base_coins = math.ceil(ITEMS[item]['price'] * 1.45) + 6
    return dict(item=item, qty=1, coins=base_coins * 4 // 5, done=False)


def _receipt(state, day, slot):
    receipt = state.get('orders', {}).get(f'{day}:{slot}')
    if receipt is None and slot == 0:
        receipt = state.get('order')
    return receipt if receipt and receipt['day'] == day else None


def projection(farm, now):
    day = market.moscow_day(now)
    state = farm.get('tavern', {})
    orders = []
    for slot in range(2 if village_effects.perk(farm, 'tavern', 2) else 1):
        receipt = _receipt(state, day, slot)
        order = dict(item=receipt['item'], qty=1, coins=receipt['coins'], done=True) if receipt else _offer(farm, day, slot)
        if order:
            orders.append(dict(order, slot=slot, id=f'{day}:{slot}'))
    toast = state.get('toast')
    return dict(day=day, order=({k: v for k,v in orders[0].items() if k not in ('slot','id')} if orders else None), orders=orders,
                dinner=village_effects.dinner(farm, day), favorite=state.get('favorite'),
                bonus_budget=daily_bonus.public(farm,now),
                dishes=[dict(id=k,name=ITEMS[k]['name']) for k in dishes(farm)],
                can_favorite=village_effects.perk(farm, 'tavern', 3),
                puzzle=dict(done=state.get('puzzle_day') == day, stamps=state.get('stamps', 0), day=day,
                            coins=state.get('puzzle_paid', 0) if state.get('puzzle_day') == day
                            else daily_bonus.quote(farm, now, tray_nominal(farm)),
                            dishes=puzzle(day)['dishes'], rules=[r[4] for r in puzzle(day)['rules']],
                            hard=weekday(day) >= 2),
                toast=toast['key'] if toast and toast['day'] == day else None)


def _serve(cells, day):
    p = puzzle(day)
    words = ', '.join(TRAY_WORDS[d][0] for d in p['dishes'])
    need(isinstance(cells, list) and len(cells) == TRAY_CELLS and cells.count(None) == TRAY_CELLS - len(p['dishes'])
         and all(cells.count(dish) == 1 for dish in p['dishes']),
         'tavern_puzzle', f'Поставь на поднос по одному: {words}.', 422)
    pos = {d: cells.index(d) for d in p['dishes']}
    for kind, a, b, who, text in p['rules']:
        need(_holds((kind, a, b), pos), 'tavern_puzzle', f'Не сходится. {text}', 422)


def command(farm, kind, data, now):
    fields = SCHEMAS[kind]
    need(isinstance(data, dict) and (data.keys() == fields or kind == 'tavern_order' and data.keys() == fields | {'slot'}) and type(data['day']) is int,
         'invalid_command', 'Некорректные параметры действия.', 422)
    day = market.moscow_day(now)
    need(data['day'] == day, 'tavern_stale_day', 'В трактире уже новый день. Открой его снова.')
    state = farm.get('tavern', {})
    if kind == 'tavern_order':
        item = data['item']
        need(isinstance(item, str) and item in ITEMS, 'invalid_command', 'Выбери блюдо из заказа.', 422)
        slot = data.get('slot', 0)
        need(type(slot) is int and 0 <= slot < (2 if village_effects.perk(farm, 'tavern', 2) else 1), 'invalid_command', 'Этот заказ недоступен.', 422)
        receipt = _receipt(state, day, slot)
        need(not receipt, 'tavern_order_done', 'Заказ на сегодня уже сдан.')
        order = _offer(farm, day, slot)
        need(order and order['item'] == item, 'tavern_order_changed', 'Заказ изменился. Открой трактир снова.')
        bonus = village_effects.dinner(farm, day)
        premium = bonus['amount'] if bonus['available'] else 0
        # A legacy daily receipt consumes the dinner quota without a retrospective award.
        if state.get('order', {}).get('day') == day and 'dinner' not in state:
            premium = 0
        coins = order['coins'] + premium
        need(farm['coins'] + coins <= 10 ** 12, 'tavern_balance_full', 'На счёте нет места для оплаты заказа.')
        inventory(farm, {item: order['qty']}, -1)
        if bonus['available']:
            premium = daily_bonus.grant(farm,'dinner',premium,now)
        farm['coins'] += order['coins']
        receipt = dict(day=day, item=item, coins=order['coins'], bonus=premium)
        state['orders'] = {key:value for key,value in state.get('orders',{}).items() if value.get('day') == day}
        state['orders'][f'{day}:{slot}'] = receipt
        if slot == 0:
            state['order'] = receipt
        if bonus['available']:
            budget = daily_bonus.public(farm,now)
            state['dinner'] = dict(day=day, paid=premium, income_ref=budget['ref'], cap=budget['cap'])
        notice = f'Трактир принял заказ. +{coins} монет.'
    elif kind == 'tavern_favorite':
        need(village_effects.perk(farm, 'tavern', 3), 'locked', 'Нужна ступень «Почётный строитель».')
        need(data['item'] in dishes(farm), 'invalid_command', 'Выбери доступное блюдо.', 422)
        state['favorite'] = data['item']
        notice = 'Любимое блюдо выбрано.'
    elif kind == 'tavern_serve':
        need(state.get('puzzle_day') != day, 'tavern_puzzle_done', 'Печать на сегодня уже получена.')
        _serve(data['cells'], day)
        state['puzzle_day'] = day
        state['stamps'] = state.get('stamps', 0) + 1
        paid = daily_bonus.grant(farm, 'tray', tray_nominal(farm), now)
        state['puzzle_paid'] = paid
        notice = 'Печать «Поднос пережил смену» получена!' + (f' +{paid} монет.' if paid else
                                                               ' Дневной запас премий уже исчерпан, монет сегодня нет.')
    else:
        toast = data['toast']
        need(isinstance(toast, str) and toast in TOASTS, 'invalid_command', 'Выбери готовый тост.', 422)
        previous = state.get('toast')
        need(not previous or previous['day'] != day, 'tavern_toast_done', 'Тост на сегодня уже выбран.')
        state['toast'] = dict(day=day, key=toast)
        notice = 'Тост принят!'
    farm['tavern'] = state
    return notice
