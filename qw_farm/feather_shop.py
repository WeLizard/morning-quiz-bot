"""«Лавка Филиныча»: looks bought for golden feathers (docs/tasks/FARM_GOLDEN_FEATHERS.md, stage 2, owner 2026-12-13).

A purchase is one spend row in the account's feather journal (feathers.py, ``feather_events``): key ``shop:ITEM``,
negative amount. The key is unique per account, so an item is bought once and paid once, and the balance stays the
sum of the rows. Bought things are kept for good: Филиныч's outfits are worn and taken off freely, the decor goes to
«Каталог» → «Декор» marked «твоё» and is placed for free; demolishing returns it to the catalogue, never the feathers.

The farm keeps a copy of what the account owns (``farm['feather_shop']['owned']``) so the pure build rules can check it;
``reconcile`` rebuilds that copy from the journal before every command (an account merge moves purchases between
accounts), and the journal stays the only truth.

Outfits sit in three slots (neck, eyes, head): a scarf, glasses and one hat can be worn together.
"""
from __future__ import annotations

from .catalog import FEATHER_SHOP
from .domain import need

KEY = 'feather_shop'
PREFIX = 'shop:'

# id -> name, price in feathers, kind, slot (outfits) or tile size (decor); kept in catalog.py next to BUILDINGS.
# Art: qw_farm/static/feather_shop_art.js (decor) and feather_outfits.js (outfits, scripts/art/village/build_feather_shop.py).
ITEMS: dict[str, dict] = FEATHER_SHOP
DECOR = tuple(k for k, v in ITEMS.items() if v['kind'] == 'decor')
COMMANDS = frozenset({'shop_buy', 'shop_wear'})


def state(farm) -> dict:
    return farm.get(KEY) or {'owned': [], 'wear': []}


def owns(farm, item) -> bool:
    return item in state(farm)['owned']


def wearing(farm) -> list:
    """The looks Филиныч wears (``['scarf', 'top_hat']``), neck first, then eyes, then head."""
    order = {'neck': 0, 'eyes': 1, 'head': 2}
    worn = [ITEMS[i] for i in state(farm)['wear'] if i in ITEMS]
    return [i['look'] for i in sorted(worn, key=lambda i: order[i['slot']])]


def _store(farm, owned, wear):
    owned = sorted(set(owned) & ITEMS.keys())
    wear = [i for i in wear if i in owned and ITEMS[i]['kind'] == 'outfit']
    if owned or wear:
        farm[KEY] = {'owned': owned, 'wear': wear}
    else:
        farm.pop(KEY, None)


def validate(farm):
    s = farm.get(KEY)
    if s is None:
        return
    ok = (type(s) is dict and set(s) == {'owned', 'wear'} and type(s['owned']) is list and type(s['wear']) is list
          and all(i in ITEMS for i in s['owned']) and len(set(s['owned'])) == len(s['owned'])
          and all(i in s['owned'] and ITEMS[i]['kind'] == 'outfit' for i in s['wear'])
          and len({ITEMS[i]['slot'] for i in s['wear']}) == len(s['wear']))
    need(ok, 'invalid_feather_shop', 'Некорректное состояние «Лавки Филиныча».', 500)


async def reconcile(unit, account_id, farm):
    """Make the farm's copy of the owned items match the account's journal."""
    if not hasattr(unit, 'feather_keys'):
        return
    keys = await unit.feather_keys(account_id)
    owned = sorted(k[len(PREFIX):] for k in keys if k.startswith(PREFIX) and k[len(PREFIX):] in ITEMS)
    if owned != state(farm)['owned']:
        _store(farm, owned, state(farm)['wear'])


async def command(unit, farm, account_id, kind, data, now):
    """``shop_buy {item}`` spends feathers; ``shop_wear {item, on}`` dresses Филиныч. Returns the notice."""
    from . import feathers
    item = data.get('item') if isinstance(data, dict) else None
    need(isinstance(item, str) and item in ITEMS, 'shop_item', 'В «Лавке Филиныча» нет такой вещи.', 422)
    spec = ITEMS[item]
    s = state(farm)
    if kind == 'shop_buy':
        need(hasattr(unit, 'feather_view'), 'shop_closed', '«Лавка Филиныча» сейчас закрыта.', 503)
        need(item not in s['owned'], 'shop_owned', f'«{spec["name"]}» уже у тебя.')
        await feathers.sync(unit, account_id, farm, now)        # feathers earned since the farm was last opened count
        balance, _ = await unit.feather_view(account_id, 0)
        need(balance >= spec['price'], 'shop_feathers',
             f'Не хватает перьев: «{spec["name"]}» стоит {feathers.phrase(spec["price"])}, у тебя {balance}.')
        await unit.feather_add(account_id, [(PREFIX + item, 'shop', -spec['price'])], now)
        wear = s['wear']
        if spec['kind'] == 'outfit':           # a new outfit goes on at once, in place of the one in its slot
            wear = [i for i in wear if ITEMS[i]['slot'] != spec['slot']] + [item]
        _store(farm, s['owned'] + [item], wear)
        rest = balance - spec['price']
        if spec['kind'] == 'outfit':
            tail = 'Филиныч уже в обновке.'
        else:
            tail = 'Вещь ждёт тебя в «Каталоге», в разделе «Декор», и ставится бесплатно.'
        return f'Теперь у тебя «{spec["name"]}»: −{feathers.phrase(spec["price"])}, осталось {rest}. {tail}'
    need(spec['kind'] == 'outfit', 'shop_not_outfit', 'Эту вещь не надевают.', 422)
    need(item in s['owned'], 'shop_not_owned', f'Сначала купи «{spec["name"]}» в «Лавке Филиныча».')
    on = bool(data.get('on', True))
    wear = [i for i in s['wear'] if ITEMS[i]['slot'] != spec['slot']] + ([item] if on else [])
    _store(farm, s['owned'], wear)
    return f'Филиныч надел: «{spec["name"]}».' if on else f'Филиныч снял: «{spec["name"]}».'


def public(farm) -> dict:
    """The owner's shop: every item with its price and whether it is bought and worn."""
    s = state(farm)
    return dict(items=[dict(id=k, name=v['name'], price=v['price'], kind=v['kind'], owned=k in s['owned'],
                            **({'look': v['look'], 'slot': v['slot'], 'worn': k in s['wear']} if v['kind'] == 'outfit' else {}))
                       for k, v in ITEMS.items()],
                wear=wearing(farm))
