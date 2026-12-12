"""Little finds around the farm and the wild duck on the lake (owner's choice 2026-12-12, «Утка и находки», option 1).

Finds: the trees, bushes, flower patches and stones outside the fenced square are drawn by the scene from the farm id, so
the server does not know where they stand. The client sends ``forage {spot}`` with the spot's id (``tree:12:-7``); the
server owns everything that matters: the daily count per kind (Moscow day), «one spot once a day», and what is found
(a roll on farm id, spot and day, so a repeat of the same tap never rerolls). A forged spot id gains nothing beyond the
daily count of its kind. Every find goes into a chain that already exists: a nut for the oil press, berries for jam,
a bouquet for a resident or the loom, a stone for building; now and then an old coin.

Duck: ``feed_duck {food}`` once a Moscow day with bread (1) or grain (wheat, 3); the duck leaves a feather (the same
feathers as the geese give, for pillows and quilts). After seven feedings in all, ducklings follow her on the pond.
State: ``farm['finds'] = {day, taken, total}``, ``farm['duck'] = {day, total}``. Old farms get the defaults.
"""
import hashlib
import re

from .catalog import ITEMS, level, tick, FISHING_LEVEL
from .domain import need, inventory
from . import progression

SCHEMAS = {'forage': {'spot'}, 'feed_duck': {'food'}}
DAILY = {'tree': 4, 'bush': 2, 'flowers': 2, 'rock': 2}   # about ten taps a day in all
SPOT = re.compile(r'^(tree|bush|flowers|rock):-?\d{1,3}:-?\d{1,3}$')
COIN = 10                      # «старая монетка» under a stone
FOOD = {'bread': 1, 'wheat': 3}
DUCKLINGS_AFTER = 7
DUCK_LEVEL = FISHING_LEVEL     # the lake opens with fishing, as for the swans
NAMES = {'tree': 'Под деревом', 'bush': 'В кустах', 'flowers': 'Среди цветов', 'rock': 'Под камнем'}


def _roll(farm, spot, day):
    return int(hashlib.sha256(f'{farm["id"]}:{spot}:{day}'.encode()).hexdigest()[:8], 16) % 100


def reward(farm, spot, day):
    """What the spot gives on that day: ``(items, coins)``. Pure, so the client text and the tests agree with the server."""
    kind, r = spot.split(':', 1)[0], _roll(farm, spot, day)
    if kind == 'tree':
        return ({'hazelnut': 1} if r < 70 else {'wood': 2}), 0
    if kind == 'bush':
        return ({'wildberry': 2} if r < 60 else {'blackberry': 1}), 0
    if kind == 'flowers':
        return {'bouquet': 1}, 0
    return ({}, COIN) if r < 30 else ({'rubble_stone': 1}, 0)


def _finds(farm, day):
    s = farm.setdefault('finds', dict(day=-1, taken=[], total=0))
    if s['day'] != day:
        s['day'], s['taken'] = day, []
    return s


def forage(farm, spot, now):
    need(isinstance(spot, str) and SPOT.match(spot), 'invalid_spot', 'Тут ничего нет.', 422)
    day = progression.moscow_day(tick(now))
    s, kind = _finds(farm, day), spot.split(':', 1)[0]
    need(spot not in s['taken'], 'found_today', 'Здесь сегодня уже искали. Загляни завтра.')
    need(sum(t.split(':', 1)[0] == kind for t in s['taken']) < DAILY[kind], 'finds_done',
         'На сегодня тут всё нашлось. Завтра будет новое.')
    items, coins = reward(farm, spot, day)
    if items:
        inventory(farm, items)
    farm['coins'] += coins
    s['taken'].append(spot)
    s['total'] += 1
    farm['stats']['forages'] = farm['stats'].get('forages', 0) + 1
    got = ', '.join(f'{ITEMS[k]["name"]} ×{q}' for k, q in items.items()) or f'старая монетка, +{coins} монет'
    return f'{NAMES[kind]}: {got}.'


def feed_duck(farm, food, now):
    need(food in FOOD, 'invalid_food', 'Утка ест хлеб или зерно.', 422)
    need(level(farm['xp']) >= DUCK_LEVEL, 'locked', f'Утка подплывёт к берегу с {DUCK_LEVEL} уровня.')
    day = progression.moscow_day(tick(now))
    d = farm.setdefault('duck', dict(day=-1, total=0))
    need(d['day'] != day, 'duck_full', 'Утка сегодня сыта. Приходи завтра.')
    inventory(farm, {food: FOOD[food]}, -1)
    inventory(farm, {'feather': 1})
    d['day'], d['total'] = day, d['total'] + 1
    text = f'Утка съела {ITEMS[food]["name"].lower()} ×{FOOD[food]} и оставила перо: +1 к перьям на складе.'
    if d['total'] == DUCKLINGS_AFTER:
        text += ' За уткой поплыли утята!'
    return text


def public(farm, now):
    """Owner-only read model; never mutates the farm."""
    day = progression.moscow_day(tick(now))
    s = farm.get('finds') or {}
    taken = list(s.get('taken', [])) if s.get('day') == day else []
    d = farm.get('duck') or {}
    total = d.get('total', 0)
    return dict(day=day, daily=DAILY, taken=taken, total=s.get('total', 0),
                duck=dict(fed_today=d.get('day') == day, total=total, ducklings=total >= DUCKLINGS_AFTER,
                          to_ducklings=max(0, DUCKLINGS_AFTER - total), food=FOOD, level=DUCK_LEVEL,
                          unlocked=level(farm['xp']) >= DUCK_LEVEL))


def validate(farm):
    s, d = farm.get('finds'), farm.get('duck')
    if s is not None:
        need(isinstance(s, dict) and set(s) == {'day', 'taken', 'total'} and type(s['day']) is int and type(s['total']) is int
             and isinstance(s['taken'], list) and len(s['taken']) <= sum(DAILY.values())
             and all(isinstance(t, str) and SPOT.match(t) for t in s['taken']), 'invalid_finds', 'Некорректные находки.', 500)
    if d is not None:
        need(isinstance(d, dict) and set(d) == {'day', 'total'} and type(d['day']) is int and type(d['total']) is int
             and d['total'] >= 0, 'invalid_duck', 'Некорректное состояние утки.', 500)
