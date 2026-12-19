"""«Кофе в Обжарочной» (docs/tasks/FARM_COFFEE.md, the owner's idea 2026-12-18, the menu approved 2026-12-19).

A drink lies in the storehouse like any good; «Выпить» (the command ``calling_use``, as the machine grease) spends one cup
and starts its boost for ``SECONDS``. One cup works at a time: a new one replaces the old, boosts never stack. The boost
touches only what starts while it works — a workshop job queued, a bed planted, a feeding, an expedition sent; work that
is already going keeps its time. The espresso of the Чайная беседка is the menu's espresso: the farm already has it, a
second «Эспрессо» from the roastery would be the same thing under one name twice.

Farm state ``farm['boons']['coffee'] = {item, until}`` (the boons of «Призвания», callings.BOONS); the client shows the cup
and the time left.
"""
from .catalog import ITEMS
from .domain import need, inventory, event

KEY = 'coffee'
SECONDS = 3600
CUT = 10                      # percent: faster, shorter or more coins
# drink -> what it boosts, the text of the boost
DRINKS = {
    'espresso': ('workshops', 'мастерские фермы работают на 10 % быстрее'),
    'cappuccino': ('crops', 'грядки растут на 10 % быстрее'),
    'honey_raf': ('orders', 'заказы жителей приносят на 10 % больше монет'),
    'cherry_coffee': ('animals', 'животные дают продукцию на 10 % быстрее'),
    'ginger_coffee': ('expeditions', 'экспедиция, отправленная сейчас, на 10 % короче'),
}


def cup(farm, now):
    """The cup working now: ``{item, until}`` or ``None``."""
    c = (farm.get('boons') or {}).get(KEY)
    return c if c and now is not None and c['until'] > now else None


def works(farm, boost, now):
    c = cup(farm, now)
    return bool(c) and DRINKS[c['item']][0] == boost


def faster(farm, boost, seconds, now):
    """``seconds`` of work that starts now, ``CUT`` percent shorter while the cup of that ``boost`` works."""
    return seconds * (100 - CUT) / 100 if farm is not None and works(farm, boost, now) else seconds


def more_coins(farm, coins, now):
    """The coins the honey r-rraf adds to a resident's order."""
    return coins * CUT // 100 if works(farm, 'orders', now) else 0


def drink(farm, item, now):
    need(farm['inventory'].get(item, 0) > 0, 'not_enough', f'На складе нет: {ITEMS[item]["name"]}.')
    b = farm.setdefault('boons', {})
    before = cup(farm, now)
    inventory(farm, {item: 1}, -1)
    b[KEY] = dict(item=item, until=now + SECONDS)
    text = f'{ITEMS[item]["name"]}: час {DRINKS[item][1]}.'
    if before:
        text += f' {ITEMS[before["item"]]["name"]} больше не действует — работает одна чашка.'
    event(farm, now, text, 'coffee')
    return text


def public(farm, now):
    c = cup(farm, now)
    return dict(item=c['item'], until=c['until'], text=DRINKS[c['item']][1]) if c else None


def valid(c):
    return isinstance(c, dict) and set(c) == {'item', 'until'} and c['item'] in DRINKS and type(c['until']) is int
