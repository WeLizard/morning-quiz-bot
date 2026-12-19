"""«Заводская слобода», stage 1 (docs/tasks/FARM_KOMBINAT.md, rules approved by the owner 2026-12-18): a personal factory
land from level 71 with three buildings, one per разряд, each opening a line.

* Разряд 1 (level 71): the canning combine, the railway branch with the station and the goods wagon, the truck.
  Разряд 2 (74): the dairy combine. Разряд 3 (78): the textile factory. Разряды 4–5 are stages 2–3 of the task.
* BUILDING (``kombinat_build {coins, items}``): coins and goods go to the next разряд, a part at a time, like the
  cooperative's building sites; the land shows the pit, then the frame once half the value is in, then the building.
* SHIFTS (``kombinat_shift {line, item, buy}``): ``SHIFT_SECONDS`` long; the raw goods of ``BOXES`` boxes leave the store at
  once and the workers get their wage (``WAGE_PCT`` of the shift's added value). With ``buy`` the missing raw goods are bought
  from the residents at ``BUY_PCT`` of their price (no dead end without one's own raw goods). At the end ``BOXES`` boxes come
  to the factory's store and the XP (added value / ``XP_DIV``). At most ``SHIFTS_A_DAY`` shifts a Moscow day on a line.
* «Автоповтор» (``kombinat_auto {line, enabled}``): after a shift the next one starts at once with the same box while the
  raw goods and the coins for the wage last — also while the player is away (``settle``, lazy time).
* Cancelling a shift (``kombinat_cancel {line}``) follows ``undo.py``: in the first ``UNDO_WINDOW`` seconds the raw goods
  and the wage come back in full and the shift does not count, later half of the raw goods, no wage, no boxes, no XP.
* SALES. Boxes are sold from the factory's store at their price (``kombinat_sell``, the truck's run) or taken to the
  farm's store (``kombinat_take``) for the village fund and gifts. The city puts out ``ORDERS_A_DAY`` orders a day for the
  open lines; an order pays ``ORDER_PCT`` of the boxes' price at once (``kombinat_order``, the wagon leaves for the city)
  and burns out without a fine when its days are over.

The added value of a shift follows the workshop law ``catalog._av`` at the line's level; a box costs its raw goods plus a
fifth of that value. The callings give the bonuses of the rules' table (the main calling).

STATE ``farm['kombinat']`` (made at level 71, an older save without it is valid)::

    {build: {line: {coins, goods}}, lines: {line: {item, auto, shift, wait}}, days: {line: [day, n]}, store: {box: qty},
     orders: [order], orders_day: day, truck: run | None, wagon: run | None}

``shift`` is ``None`` or ``{item, started_at, done_at, raw, wage, bought}``; ``wait`` is when the foreman starts the next shift
that the daily cap put off (or None); a run is ``{left_at, back_at}`` (the picture only); the wagon's also has the order's
``item``, the load of the flat wagon behind the village's train while it is on the way to the city.
"""
from __future__ import annotations

import math
from hashlib import sha256

from . import callings, progression
from .catalog import (ITEMS, full_level as farm_level, _av, tick, KOMBINAT_BOX_ROWS as BOX_ROWS, KOMBINAT_LINE_LEVEL,
                      KOMBINAT_SHIFT_SECONDS as SHIFT_SECONDS, KOMBINAT_BOXES as BOXES)
from .domain import need, inventory, pay, named, number
from .economy import TZ_OFFSET

KEY = 'kombinat'
OPEN_LEVEL = 71
HOUR, DAY = 3600, 86400
SHIFTS_A_DAY = 3
WAGE_PCT = 25
XP_DIV = 20
BUY_PCT = 150
ORDERS_A_DAY = 3
ORDER_PCT = 115
ORDER_QTY = (4, 5, 6, 8)
ORDER_DAYS = (2, 3)
CATCH_UP_DAYS = 7
UNDO_WINDOW = 60
LATE_REFUND_PCT = 50
TRUCK_RUN = 40 * 60          # the truck's run to the residents and back (the picture; the coins come at once)
WAGON_RUN = 3 * HOUR         # the wagon to the city and back
SCHEMAS = {'kombinat_build': {'coins', 'items'}, 'kombinat_shift': {'line', 'item', 'buy'},
           'kombinat_auto': {'line', 'enabled'}, 'kombinat_cancel': {'line'}, 'kombinat_sell': {'item', 'qty'},
           'kombinat_take': {'item', 'qty'}, 'kombinat_order': {'order'}}

# line: the building, its разряд, the level of the разряд and the cost of the разряд
LINES = {
    'canning': dict(id='canning', name='Консервная линия', building='Консервный комбинат', razryad=1, level=KOMBINAT_LINE_LEVEL['canning'],
                    coins=500_000, goods={'wood': 2000, 'cut_stone': 800},
                    about='Кирпичный цех с пилообразной крышей и высокой трубой. Открывает ветку со станцией, вагон и грузовик.'),
    'dairy': dict(id='dairy', name='Молочная линия', building='Молочный комбинат', razryad=2, level=KOMBINAT_LINE_LEVEL['dairy'],
                  coins=700_000, goods={'wood': 1000, 'cut_stone': 600},
                  about='Белый корпус с синей полосой и двумя стальными танками. К составу добавляется цистерна «Молоко».'),
    'textile': dict(id='textile', name='Текстильная линия', building='Текстильная фабрика', razryad=3, level=KOMBINAT_LINE_LEVEL['textile'],
                    coins=900_000, goods={'wood': 1200, 'linen': 60},
                    about='Двухэтажный корпус с арочными окнами: вырастает из Красильни, ткёт рулоны из ткани и пряжи фермы.'),
}
ORDER = ('canning', 'dairy', 'textile')

BOX_LINE = {b: line for b, line, *_ in BOX_ROWS}
RAW = {b: raw for b, _, _, raw, _ in BOX_ROWS}

# the main calling's bonus (the rules' table): permille off the shift time of lines, raw goods of lines, the wage, the cost
SPEED_PM = {'rancher': {'dairy': 200}, 'dyer': {'textile': 200}, 'innkeeper': {'canning': 200},
            'mechanic': {'canning': 100, 'dairy': 100, 'textile': 100}}
RAW_PM = {'breeder': {'canning': 100}}
WAGE_PM = {'energy': 200}
COST_PM = {'builder': 150}
BONUS = dict(rancher='Молочная линия на 20 % быстрее', dyer='Текстильная линия на 20 % быстрее',
             innkeeper='Консервная линия на 20 % быстрее', breeder='Консервная линия берёт на 10 % меньше сырья',
             mechanic='Все линии на 10 % быстрее', energy='Зарплата рабочим на 20 % ниже',
             trader='+1 заказ города в день, заказы платят +5 %', cartographer='Срок заказов на 1 день длиннее',
             builder='Разряды фабрики на 15 % дешевле')


def added_value(line):
    """The added value of one shift of the line: the workshop law at the level of its разряд."""
    return _av(SHIFT_SECONDS, LINES[line]['level'])


def box_price(box):
    """The catalog price of a box (catalog.py: its raw goods plus a fifth of the shift's added value)."""
    return ITEMS[box]['price']


# ------------------------------------------------------------------------------------------------------------ pure rules
def day_of(at):
    return progression.moscow_day(at)


def day_start(day):
    return day * DAY - TZ_OFFSET


def main_calling(farm):
    return (farm.get('calling') or {}).get('main')


def _pm(table, farm, line=None):
    got = table.get(main_calling(farm), 0)
    return got.get(line, 0) if isinstance(got, dict) else got


def shift_seconds(farm, line):
    return SHIFT_SECONDS * (1000 - _pm(SPEED_PM, farm, line)) // 1000


def shift_raw(farm, box):
    """Raw goods of one shift (``BOXES`` boxes), the breeder's saving rounded up."""
    cut = _pm(RAW_PM, farm, BOX_LINE[box])
    return {k: math.ceil(q * BOXES * (1000 - cut) / 1000) for k, q in RAW[box].items()}


def wage(farm, line):
    return math.ceil(added_value(line) * WAGE_PCT / 100 * (1000 - _pm(WAGE_PM, farm)) / 1000)


def shift_xp(line):
    return added_value(line) // XP_DIV


def cost(farm, line):
    """(coins, goods) of the разряд that opens the line; the builder pays less."""
    cut = _pm(COST_PM, farm)
    spec = LINES[line]
    return (math.ceil(spec['coins'] * (1000 - cut) / 1000),
            {k: math.ceil(q * (1000 - cut) / 1000) for k, q in spec['goods'].items()})


def orders_a_day(farm):
    return ORDERS_A_DAY + (1 if main_calling(farm) == 'trader' else 0)


def order_pct(farm):
    return ORDER_PCT + (5 if main_calling(farm) == 'trader' else 0)


def order_extra_days(farm):
    return 1 if main_calling(farm) == 'cartographer' else 0


def blank():
    return dict(build={line: dict(coins=0, goods={}) for line in ORDER},
                lines={line: dict(item=None, auto=False, shift=None, wait=None) for line in ORDER},
                days={}, store={}, orders=[], orders_day=None, truck=None, wagon=None)


def state(farm):
    return farm.get(KEY)


def built(farm, line, st=None):
    st = st or state(farm)
    if not st:
        return False
    coins, goods = cost(farm, line)
    got = st['build'][line]
    return got['coins'] >= coins and all(got['goods'].get(k, 0) >= q for k, q in goods.items())


def progress(farm, line, st=None):
    """0..1 of the building: coins and goods each count by their value."""
    st = st or state(farm)
    coins, goods = cost(farm, line)
    got = st['build'][line]
    total = coins + sum(q * ITEMS[k]['price'] for k, q in goods.items())
    have = min(got['coins'], coins) + sum(min(got['goods'].get(k, 0), q) * ITEMS[k]['price'] for k, q in goods.items())
    return have / total


def site(farm, st=None):
    """The line whose разряд is being built now (the first not built), or None when stage 1 is complete."""
    st = st or state(farm)
    return next((line for line in ORDER if not built(farm, line, st)), None)


def stage(farm, line, st=None):
    """What the land shows for the line's building: None — nothing yet, 0 — the pit, 1 — the frame, 2 — built."""
    st = st or state(farm)
    if not st:
        return None
    if built(farm, line, st):
        return 2
    if line != site(farm, st) or farm_level(farm['xp']) < LINES[line]['level']:
        return None
    return 1 if progress(farm, line, st) >= .5 else 0


def open_lines(farm, st=None):
    st = st or state(farm)
    return [line for line in ORDER if built(farm, line, st)]


def _orders_for(farm, day):
    """The city's orders put out on ``day``: drawn from sha256(farm, day) over the lines open now."""
    lines = open_lines(farm)
    if not lines:
        return []
    out = []
    for i in range(orders_a_day(farm)):
        h = sha256(f'{farm["id"]}:kombinat:{day}:{i}'.encode()).digest()
        line = lines[h[0] % len(lines)]
        boxes = [b for b, ln, *_ in BOX_ROWS if ln == line]
        box = boxes[h[1] % len(boxes)]
        qty = ORDER_QTY[h[2] % len(ORDER_QTY)]
        days = ORDER_DAYS[h[3] % len(ORDER_DAYS)] + order_extra_days(farm)
        out.append(dict(id=f'{day}-{i}', item=box, qty=qty, pay=math.ceil(box_price(box) * qty * order_pct(farm) / 100),
                        until=day_start(day + days), city=CITY[h[4] % len(CITY)][line]))
    return out


CITY = (
    dict(canning='Столовая завода', dairy='Детский сад города', textile='Ателье на Садовой'),
    dict(canning='Городской рынок', dairy='Молочный магазин', textile='Швейная фабрика города'),
    dict(canning='Вокзальный буфет', dairy='Кондитерская «Север»', textile='Театральная мастерская'),
    dict(canning='Больница города', dairy='Столовая завода', textile='Магазин «Ткани»'),
)


# ------------------------------------------------------------------------------------------------------------ lazy time
def _count(st, line, day):
    got = st['days'].get(line)
    return got[1] if got and got[0] == day else 0


def _bump(st, line, day, by=1):
    st['days'][line] = [day, _count(st, line, day) + by]


def _resources(farm, line, box):
    """Whether the farm can pay a shift of ``box`` now (own raw goods and the wage)."""
    raw = shift_raw(farm, box)
    return all(farm['inventory'].get(k, 0) >= q for k, q in raw.items()) and farm['coins'] >= wage(farm, line)


def _start(farm, st, line, box, at, buy=False):
    raw = shift_raw(farm, box)
    bought = {}
    if buy:
        bought = {k: q - farm['inventory'].get(k, 0) for k, q in raw.items() if farm['inventory'].get(k, 0) < q}
    own = {k: q - bought.get(k, 0) for k, q in raw.items() if q - bought.get(k, 0) > 0}
    price = sum(math.ceil(ITEMS[k]['price'] * q * BUY_PCT / 100) for k, q in bought.items())
    w = wage(farm, line)
    pay(farm, price + w)
    if own:
        inventory(farm, own, -1)
    st['lines'][line].update(item=box, wait=None, shift=dict(item=box, started_at=at, done_at=at + shift_seconds(farm, line),
                                                               raw=raw, wage=w, bought=price))
    _bump(st, line, day_of(at))
    return price, w


def _finish(farm, st, line):
    sh = st['lines'][line]['shift']
    st['store'][sh['item']] = st['store'].get(sh['item'], 0) + BOXES
    st['lines'][line]['shift'] = None
    progression.grant_xp(farm, shift_xp(line), 'kombinat', sh['done_at'], False)
    return sh


def _next_start(st, line, after):
    """The first moment from ``after`` when the line may start a shift under the daily cap."""
    day = day_of(after)
    return after if _count(st, line, day) < SHIFTS_A_DAY else day_start(day + 1)


def _roll_orders(farm, st, now):
    today = day_of(now)
    if open_lines(farm, st):
        # the first orders come the day the first line opens; after a break only the days whose orders may still be open
        first = today if st['orders_day'] is None else max(st['orders_day'] + 1, today - ORDER_DAYS[-1] - 1)
        for day in range(first, today + 1):
            st['orders'].extend(_orders_for(farm, day))
        st['orders_day'] = today
    st['orders'] = [o for o in st['orders'] if o['until'] > now]


def settle(farm, now):
    """Finished shifts become boxes; a line with «Автоповтор» starts the next shift where it can; the day's orders come."""
    now = tick(now)
    if farm_level(farm['xp']) < OPEN_LEVEL and not state(farm):
        return
    st = farm.setdefault(KEY, blank())
    for line in ORDER:
        ln = st['lines'][line]
        for _ in range(SHIFTS_A_DAY * (CATCH_UP_DAYS + 1)):
            sh = ln['shift']
            if sh and sh['done_at'] <= now:
                done = _finish(farm, st, line)
                if not ln['auto']:
                    break
                at = _next_start(st, line, done['done_at'])
                if at > now:
                    ln['wait'] = at              # the daily cap: the foreman starts the next shift when the new day comes
                    break
                if not _resources(farm, line, done['item']):
                    break
                _start(farm, st, line, done['item'], at)
                continue
            if sh is None and ln['auto'] and ln['item']:
                # a shift the cap put off starts at the day's start; one that waited for raw goods or coins starts now
                at = _next_start(st, line, ln['wait'] if ln['wait'] and ln['wait'] <= now else now)
                if at <= now and _resources(farm, line, ln['item']):
                    _start(farm, st, line, ln['item'], at)
                    continue
            break
    for run in ('truck', 'wagon'):
        if st[run] and st[run]['back_at'] <= now:
            st[run] = None
    _roll_orders(farm, st, now)


# ------------------------------------------------------------------------------------------------------------ commands
def _line(data):
    need(data.get('line') in LINES, 'invalid_command', 'Нет такой линии.', 422)
    return data['line']


def _box(item):
    need(isinstance(item, str) and item in BOX_LINE, 'invalid_command', 'Это не товар слободы.', 422)
    return item


def build(farm, st, data, now):
    line = site(farm, st)
    need(line is not None, 'kombinat_built', 'Все разряды этапа уже построены.')
    spec = LINES[line]
    need(farm_level(farm['xp']) >= spec['level'], 'locked', f'{spec["building"]} строится с {spec["level"]} уровня.')
    coins_need, goods_need = cost(farm, line)
    got = st['build'][line]
    coins = data['coins']
    items = data['items']
    need(type(coins) is int and coins >= 0 and isinstance(items, dict), 'invalid_command', 'Некорректные параметры действия.', 422)
    coins = min(coins, coins_need - got['coins'])
    goods = {}
    for k, q in items.items():
        need(k in goods_need, 'invalid_command', f'{named(ITEMS, k)["name"]} на эту стройку не нужен.', 422)
        number(q, 1, 1_000_000)
        left = goods_need[k] - got['goods'].get(k, 0)
        if left > 0:
            goods[k] = min(q, left)
    need(coins > 0 or goods, 'nothing_to_give', 'На стройку нечего отдать: этого уже хватает.')
    if coins:
        pay(farm, coins)
        callings.invest(farm, coins, now)      # the builder's points, as for every building
    if goods:
        inventory(farm, goods, -1)
    got['coins'] += coins
    for k, q in goods.items():
        got['goods'][k] = got['goods'].get(k, 0) + q
    if built(farm, line, st):
        return f'{spec["building"]} построен: открыта {spec["name"].lower()}.'
    return f'{spec["building"]}: стройка — {math.floor(progress(farm, line, st) * 100)} %.'


def shift(farm, st, data, now):
    line = _line(data)
    box = _box(data['item'])
    need(type(data['buy']) is bool, 'invalid_command', 'Некорректные параметры действия.', 422)
    need(BOX_LINE[box] == line, 'invalid_command', 'Этот товар делает другая линия.', 422)
    need(built(farm, line, st), 'locked', f'Сначала построй: {LINES[line]["building"]}.')
    need(st['lines'][line]['shift'] is None, 'line_busy', 'Смена на этой линии ещё идёт.')
    need(_count(st, line, day_of(now)) < SHIFTS_A_DAY, 'shift_limit',
         f'Сегодня на этой линии уже {SHIFTS_A_DAY} смены. Следующая — завтра.')
    if not data['buy']:
        missing = [ITEMS[k]['name'].lower() for k, q in shift_raw(farm, box).items() if farm['inventory'].get(k, 0) < q]
        need(not missing, 'missing_goods', f'На смену не хватает: {", ".join(missing)}. Можно докупить у жителей.')
    price, w = _start(farm, st, line, box, now, data['buy'])
    bought = f', сырьё у жителей — {price} монет' if price else ''
    return f'{LINES[line]["building"]}: смена началась — {ITEMS[box]["name"].lower()}. Зарплата рабочим {w} монет{bought}.'


def auto(farm, st, data, now):
    line = _line(data)
    need(type(data['enabled']) is bool, 'invalid_command', 'Неверный режим автоповтора.', 422)
    need(built(farm, line, st), 'locked', f'Сначала построй: {LINES[line]["building"]}.')
    ln = st['lines'][line]
    if data['enabled']:
        need(ln['item'] is not None, 'no_job', 'Сначала запусти смену с нужным товаром.')
    ln['auto'] = data['enabled']
    ln['wait'] = None
    if not data['enabled']:
        return 'Автоповтор выключен: текущая смена доработает.'
    text = f'Бригадир на линии: смены «{ITEMS[ln["item"]]["name"].lower()}» пойдут одна за другой, пока хватает сырья.'
    if ln['shift'] is None and _count(st, line, day_of(now)) < SHIFTS_A_DAY and _resources(farm, line, ln['item']):
        _start(farm, st, line, ln['item'], now)
        text += ' Первая уже началась.'
    return text


def cancel(farm, st, data, now):
    line = _line(data)
    ln = st['lines'][line]
    sh = ln['shift']
    need(sh is not None, 'no_job', 'На линии нет смены.')
    need(sh['done_at'] > now, 'already_done', 'Смена уже закончилась — ящики на складе.')
    ln.update(shift=None, auto=False, wait=None)
    if now - sh['started_at'] <= UNDO_WINDOW:
        inventory(farm, sh['raw'])
        farm['coins'] += sh['wage'] + sh['bought']
        _bump(st, line, day_of(sh['started_at']), -1)
        return 'Смена отменена: сырьё и зарплата вернулись.'
    back = {k: q * LATE_REFUND_PCT // 100 for k, q in sh['raw'].items() if q * LATE_REFUND_PCT // 100 > 0}
    if back:
        inventory(farm, back)
    return 'Смена остановлена: вернулась половина сырья, зарплата осталась у рабочих.'


def _take_boxes(farm, st, box, qty):
    """Boxes for an order: the factory's store first, then the farm's."""
    have = st['store'].get(box, 0)
    from_store = min(have, qty)
    need(from_store + farm['inventory'].get(box, 0) >= qty, 'missing_goods', f'Не хватает: {ITEMS[box]["name"].lower()}.')
    if from_store:
        _store_add(st, box, -from_store)
    if qty > from_store:
        inventory(farm, {box: qty - from_store}, -1)


def _store_add(st, box, qty):
    left = st['store'].get(box, 0) + qty
    need(left >= 0, 'missing_goods', 'На складе слободы столько нет.')
    if left:
        st['store'][box] = left
    else:
        st['store'].pop(box, None)


def sell(farm, st, data, now):
    box = _box(data['item'])
    qty = number(data['qty'], 1, 999)
    _store_add(st, box, -qty)
    coins = box_price(box) * qty
    farm['coins'] += coins
    st['truck'] = dict(left_at=now, back_at=now + TRUCK_RUN)
    return f'Грузовик повёз жителям: {ITEMS[box]["name"].lower()} ×{qty}. +{coins} монет.'


def take(farm, st, data, now):
    box = _box(data['item'])
    qty = number(data['qty'], 1, 999)
    _store_add(st, box, -qty)
    inventory(farm, {box: qty})
    return f'На склад фермы: {ITEMS[box]["name"].lower()} ×{qty}.'


def deliver(farm, st, data, now):
    order = next((o for o in st['orders'] if o['id'] == data['order']), None)
    need(order is not None and order['until'] > now, 'not_found', 'Этот заказ уже закрыт. Обнови слободу.', 404)
    _take_boxes(farm, st, order['item'], order['qty'])
    farm['coins'] += order['pay']
    st['orders'].remove(order)
    st['wagon'] = dict(left_at=now, back_at=now + WAGON_RUN, item=order['item'])   # the order rides behind the village's train
    return f'{order["city"]}: вагон ушёл в город. +{order["pay"]} монет.'


HANDLERS = dict(kombinat_build=build, kombinat_shift=shift, kombinat_auto=auto, kombinat_cancel=cancel,
                kombinat_sell=sell, kombinat_take=take, kombinat_order=deliver)


def apply(farm, kind, data, now):
    need(farm_level(farm['xp']) >= OPEN_LEVEL, 'locked', f'Заводская слобода открывается с {OPEN_LEVEL} уровня.')
    st = farm.setdefault(KEY, blank())
    return HANDLERS[kind](farm, st, data, now)


# ------------------------------------------------------------------------------------------------------------ views
def rules():
    """What the panel needs to explain the land (the client catalog)."""
    return dict(
        level=OPEN_LEVEL, shift_seconds=SHIFT_SECONDS, boxes=BOXES, shifts_a_day=SHIFTS_A_DAY, wage_pct=WAGE_PCT,
        buy_pct=BUY_PCT, orders_a_day=ORDERS_A_DAY, order_pct=ORDER_PCT, undo_window=UNDO_WINDOW,
        late_refund_pct=LATE_REFUND_PCT, truck_run=TRUCK_RUN, wagon_run=WAGON_RUN, bonus=BONUS,
        lines={line: dict(LINES[line], added_value=added_value(line), xp=shift_xp(line),
                          boxes=[dict(id=b, raw=RAW[b], price=box_price(b)) for b, ln, *_ in BOX_ROWS if ln == line])
               for line in ORDER})


def public(farm, now):
    """The owner's view: None below the level; else the land by stages, the lines, the store and the open orders."""
    st = state(farm)
    if farm_level(farm['xp']) < OPEN_LEVEL or not st:
        return None
    lines = {}
    for line in ORDER:
        ln = st['lines'][line]
        coins, goods = cost(farm, line)
        lines[line] = dict(stage=stage(farm, line, st), built=built(farm, line, st), item=ln['item'], auto=ln['auto'],
                           shift=ln['shift'], today=_count(st, line, day_of(now)),
                           seconds=shift_seconds(farm, line), wage=wage(farm, line),
                           raw={b: shift_raw(farm, b) for b, ln_, *_ in BOX_ROWS if ln_ == line},
                           cost=dict(coins=coins, goods=goods), paid=st['build'][line],
                           progress=round(progress(farm, line, st), 4))
    return dict(site=site(farm, st), lines=lines, store=dict(st['store']), orders=[dict(o) for o in st['orders']],
                truck=st['truck'], wagon=st['wagon'], calling=main_calling(farm),
                bonus=BONUS.get(main_calling(farm)))


def validate(farm):
    st = farm.get(KEY)
    if st is None:
        return
    bad = ('invalid_state', 'Повреждена Заводская слобода.', 500)
    need(isinstance(st, dict) and set(st) == {'build', 'lines', 'days', 'store', 'orders', 'orders_day', 'truck', 'wagon'}, *bad)
    need(set(st['build']) == set(ORDER) and set(st['lines']) == set(ORDER), *bad)
    for line in ORDER:
        b = st['build'][line]
        need(isinstance(b, dict) and type(b.get('coins')) is int and b['coins'] >= 0 and isinstance(b.get('goods'), dict)
             and all(k in LINES[line]['goods'] and type(q) is int and q > 0 for k, q in b['goods'].items()), *bad)
        ln = st['lines'][line]
        need(isinstance(ln, dict) and set(ln) == {'item', 'auto', 'shift', 'wait'} and type(ln['auto']) is bool
             and (ln['wait'] is None or type(ln['wait']) is int)
             and (ln['item'] is None or BOX_LINE.get(ln['item']) == line), *bad)
        sh = ln['shift']
        need(sh is None or (isinstance(sh, dict) and BOX_LINE.get(sh.get('item')) == line
                            and all(type(sh.get(k)) is int for k in ('started_at', 'done_at', 'wage', 'bought'))
                            and isinstance(sh.get('raw'), dict)), *bad)
    need(isinstance(st['days'], dict) and all(k in LINES and isinstance(v, list) and len(v) == 2
                                              and all(type(x) is int for x in v) for k, v in st['days'].items()), *bad)
    need(isinstance(st['store'], dict) and all(k in BOX_LINE and type(q) is int and q > 0 for k, q in st['store'].items()), *bad)
    need(isinstance(st['orders'], list) and all(isinstance(o, dict) and o.get('item') in BOX_LINE and type(o.get('qty')) is int
                                                and type(o.get('pay')) is int and type(o.get('until')) is int
                                                for o in st['orders']), *bad)
    need(st['orders_day'] is None or type(st['orders_day']) is int, *bad)
    for run in ('truck', 'wagon'):
        r = st[run]
        # the wagon carries the order's box (runs from before 2026-12-19 have none)
        need(r is None or (isinstance(r, dict) and set(r) - {'item'} == {'left_at', 'back_at'}
                           and type(r['left_at']) is int and type(r['back_at']) is int
                           and ('item' not in r or (run == 'wagon' and r['item'] in BOX_LINE))), *bad)
