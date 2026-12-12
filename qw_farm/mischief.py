"""Neighbours' mischief (owner decisions of 2026-12-12).

Accepted neighbours may, without the owner's consent:
* «стырить» a couple of ripe, unharvested crops from one bed (never the whole bed, once per bed);
* «стащить мелочь» — one piece of something the owner keeps more than 20 of, with a note;
* play a harmless prank (goose, raccoon, goat) that the owner clears with one tap.

The only protection is the guard dog (helper ``watchdog``): it sometimes catches a thief, who then pays the owner a fine
and takes nothing. The dog's mood for a pair of farms is fixed for the day, so retrying a command cannot dodge it.
"""
from hashlib import sha256

from .catalog import CROPS, ITEMS
from .domain import daily, event, inventory, need, pay

STEAL_MAX = 2          # pieces from one bed; a bed always keeps at least one
PINCH_MIN_STOCK = 21   # «больше 20 штук»
FINE = 20              # coins a caught thief pays the owner
CATCH_PERCENT = 35
STEAL_PER_NEIGHBOUR = 1
PINCH_PER_NEIGHBOUR = 1
MISCHIEF_PER_DAY = 4   # thefts of both kinds from all neighbours together
PRANK_SECONDS = 1200
PRANKS = {
    'goose': ('присылает гуся. Ущерб: ноль. Самоуверенность гуся: огромная.', 'Гусь отправился на разведку. Урожай в безопасности.'),
    'raccoon': ('подпускает енота: он опрокинул ведро у амбара. Ничего не пропало.', 'Енот побежал опрокидывать ведро. Ничего не пропадёт.'),
    'goat': ('выпускает козу: она бродит по огороду и жуёт сорняки. Грядки целы.', 'Коза ушла в гости. Она ест только сорняки.'),
}
NOTES = ('«Взял одну, честно-честно»', '«Верну пирогом»', '«Это для дела»', '«Не сердись, сосед»', '«Твой склад и так ломится»')


def _roll(me, other, kind, now):
    """A number 0..99 fixed for this thief, owner, kind and day."""
    return int(sha256(f'{me["id"]}:{other["id"]}:{kind}:{int(now // 86400)}'.encode()).hexdigest()[:8], 16) % 100


def guarded(farm):
    return 'watchdog' in farm.get('helpers', {})


def _caught(me, other, kind, now):
    if not guarded(other) or _roll(me, other, kind, now) >= CATCH_PERCENT:
        return False
    fine = min(FINE, max(0, me['coins']))
    if fine:
        pay(me, fine)
        other['coins'] += fine
    event(other, now, f'Пёс Дружок поймал вора у {"грядок" if kind == "steal" else "склада"}: это {me["name"]}. '
                      f'Штраф {fine} монет — тебе.', 'social')
    event(me, now, f'Пёс Дружок с фермы «{other["name"]}» тебя поймал. Штраф {fine} монет хозяину.', 'social')
    return True


def _limits(me, other, kind, now):
    need(me['stats']['harvests'] >= 4, 'mischief_locked', 'Тырить у соседей можно после четырёх своих сборов урожая.', 403)
    daily(me, f'{kind}:{other["id"]}', now, STEAL_PER_NEIGHBOUR if kind == 'steal' else PINCH_PER_NEIGHBOUR)
    daily(me, 'mischief_total', now, MISCHIEF_PER_DAY)


def steal(me, other, obj, now):
    need(obj['type'] == 'plot', 'cannot_steal', 'Стащить можно только с грядки.', 422)
    crop = obj.get('crop')
    need(crop and crop['ready_at'] <= now, 'not_ripe', 'Здесь ещё нечего стащить: урожай не созрел.')
    need(not crop.get('stolen'), 'already_stolen', 'С этой грядки уже стащили. Хозяину надо что-то оставить.')
    need(crop['yield_qty'] >= 2, 'too_small', 'Тут всего одна штука — пусть останется хозяину.')
    _limits(me, other, 'steal', now)
    crop['stolen'] = True
    obj['revision'] += 1
    if _caught(me, other, 'steal', now):
        return 'Пёс Дружок поймал тебя у грядки! Штраф ушёл хозяину.'
    qty = min(STEAL_MAX, crop['yield_qty'] - 1)
    crop['yield_qty'] -= qty
    inventory(me, {crop['id']: qty})
    name = (ITEMS.get(crop['id']) or CROPS.get(crop['id']) or {}).get('name', crop['id'])
    event(other, now, f'{me["name"]} тащит с грядки: {name} ×{qty}. Остальное на месте.', 'social')
    return f'Стащено: {name} ×{qty}. Хозяин увидит, кто это был.'


def pinch(me, other, now):
    stock = sorted(k for k, q in other['inventory'].items()
                   if q >= PINCH_MIN_STOCK and k in ITEMS and not ITEMS[k].get('bound'))
    need(stock, 'nothing_to_pinch', 'У соседа на складе нет ничего, чего у него больше двадцати.')
    _limits(me, other, 'pinch', now)
    if _caught(me, other, 'pinch', now):
        return 'Пёс Дружок поймал тебя у склада! Штраф ушёл хозяину.'
    roll = _roll(me, other, 'pinch-item', now)
    item = stock[roll % len(stock)]
    inventory(other, {item: 1}, -1)
    inventory(me, {item: 1})
    note = NOTES[roll % len(NOTES)]
    event(other, now, f'{me["name"]} берёт со склада: {ITEMS[item]["name"]} ×1 и оставляет записку {note}.', 'social')
    return f'Стащено со склада: {ITEMS[item]["name"]} ×1. Записка оставлена.'


def prank(me, other, kind, now):
    need(kind in PRANKS, 'invalid_command', 'Такой шалости нет.', 422)
    need(not any(p['until'] > now for p in other['pranks']), 'prank_active', 'У соседа уже кто-то хозяйничает. Загляни позже.')
    daily(me, f'prank:{other["id"]}', now, 2)
    daily(me, 'prank_total', now, 5)
    other['pranks'] = [dict(kind=kind, from_name=me['name'], until=now + PRANK_SECONDS)]
    event(other, now, f'{me["name"]} {PRANKS[kind][0]}', kind)
    return PRANKS[kind][1]
