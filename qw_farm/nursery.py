"""The breeder's «Питомник» (docs/tasks/FARM_CALLINGS.md §2, owner 2026-12-19): sort seeds from two crops crossed.

* ``nursery_cross {a, b, map}``: two different bed crops from the store, ``CROSS_QTY`` of each, give one pack of
  «Сортовые семена» (``SEEDS``). Once a Moscow day; with ``map`` true a second cross the same day spends one «Карта
  короткой тропы» of the cartographer (the foreign good of rank 3 the building asks for). Needs the nursery on the farm.
* ``sort_sow {object, revision}``: one pack on a growing bed of one's own: the harvest of that bed is ``BONUS_PERMILLE``
  per mille larger, the fraction carried in ``farm['sort_carry'][crop]`` as the fertilizer does (they add up).
  Digging an unripe sown bed gives the pack back.
* The pack is an ordinary good of the store: sold (below the cheapest cross), given to a neighbour.

Farm state ``farm['nursery'] = {day: last cross day or None, extra: last map cross day or None}``; a bed crop carries
``sort = 1``. All optional: an old save without them is valid.
"""
from .catalog import CROPS, ITEMS, tick
from .domain import need, inventory

KEY = 'nursery'
SEEDS = 'sort_seeds'
MAP = 'trail_map'
CROSS_QTY = 10
BONUS_PERMILLE = 300
DAY_SHIFT = 10800        # Moscow day
SCHEMAS = {'nursery_cross': {'a', 'b', 'map'}, 'sort_sow': {'object', 'revision'}}


def day_of(now):
    return int((tick(now) + DAY_SHIFT) // 86400)


def has_nursery(farm):
    return any(o.get('type') == 'nursery' for o in farm.get('objects', ()))


def crossable(crop):
    c = CROPS.get(crop)
    return bool(c) and not c.get('exotic') and not c.get('orchard')


def state(farm):
    return farm.get(KEY) or dict(day=None, extra=None)


def cross(farm, a, b, use_map, now):
    need(has_nursery(farm), 'nursery_needed', 'Скрещивать можно в Питомнике.')
    need(type(use_map) is bool and isinstance(a, str) and isinstance(b, str), 'invalid_command', 'Некорректные параметры действия.', 422)
    need(crossable(a) and crossable(b), 'not_a_crop', 'Скрестить можно только культуры с грядок.', 422)
    need(a != b, 'same_crop', 'Нужны две разные культуры.')
    today, st = day_of(now), dict(state(farm))  # type: dict
    if use_map:
        need(st['day'] == today, 'cross_free', 'Сегодняшнее скрещивание ещё не сделано — карта не нужна.')
        need(st['extra'] != today, 'cross_done', 'Сегодня оба скрещивания сделаны. Новое — завтра.')
    else:
        need(st['day'] != today, 'cross_done', 'Сегодня уже скрещивали. Второе — за карту короткой тропы, или завтра.')
    spend = {a: CROSS_QTY, b: CROSS_QTY, **({MAP: 1} if use_map else {})}
    inventory(farm, spend, -1)
    inventory(farm, {SEEDS: 1})
    st['extra' if use_map else 'day'] = today
    farm[KEY] = st
    return f'Скрещены {ITEMS[a]["name"].lower()} и {ITEMS[b]["name"].lower()}: сортовые семена ×1.'


def sow(farm, obj, now):
    crop = obj.get('crop')
    need(obj.get('type') == 'plot' and crop, 'not_planted', 'Сортовые семена посыпают на засеянную грядку.')
    need(crop['ready_at'] > now, 'already_ripe', 'Грядка уже поспела — собери урожай.')
    need(crop.get('sort') != 1, 'already_sorted', 'Эта грядка уже посыпана сортовыми семенами.')
    inventory(farm, {SEEDS: 1}, -1)
    crop['sort'] = 1
    obj['revision'] += 1
    return f'{ITEMS[crop["id"]]["name"]}: урожай с этой грядки будет на 30 % больше.'


def bonus(farm, crop, qty):
    """Extra whole pieces at the harvest of a sown bed; the fraction is carried on the farm."""
    if crop.get('sort') != 1:
        return 0
    carry = farm.setdefault('sort_carry', {})
    extra, rest = divmod(carry.get(crop['id'], 0) + qty * BONUS_PERMILLE, 1000)
    if rest:
        carry[crop['id']] = rest
    else:
        carry.pop(crop['id'], None)
    return extra


def give_back(farm, crop):
    """An unripe sown bed dug up returns its pack."""
    if crop.get('sort') == 1:
        inventory(farm, {SEEDS: 1})
        crop.pop('sort', None)


def apply(farm, kind, data, now, obj=None):
    if kind == 'nursery_cross':
        return cross(farm, data['a'], data['b'], data['map'], now)
    return sow(farm, obj, now)


def public(farm, now):
    if not has_nursery(farm):
        return None
    st, today = state(farm), day_of(now)
    return dict(crossed=st['day'] == today, extra=st['extra'] == today, qty=CROSS_QTY)


def validate(farm):
    st = farm.get(KEY)
    if st is not None:
        need(isinstance(st, dict) and set(st) == {'day', 'extra'}
             and all(v is None or type(v) is int for v in st.values()), 'invalid_state', 'Повреждён Питомник.', 500)
    carry = farm.get('sort_carry', {})
    need(isinstance(carry, dict) and all(k in ITEMS and type(v) is int and 0 <= v <= 999 for k, v in carry.items()),
         'invalid_state', 'Повреждён счётчик сортовых семян.', 500)
    for o in farm.get('objects', ()):
        if o.get('type') == 'plot' and o.get('crop'):
            need(o['crop'].get('sort', 0) in (0, 1) and type(o['crop'].get('sort', 0)) is int,
                 'invalid_state', 'Повреждена отметка сортовых семян.', 500)
