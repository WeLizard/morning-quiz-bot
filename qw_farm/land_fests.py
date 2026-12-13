"""«События земель»: the festivals of the far lands (FARM_DYEWORKS_AND_ENDGAME.md §4а.9, part 5).

Every far land keeps one festival of the village calendar (``festivals.py``). While its decoration window goes, the land is
dressed on the map and its resident gives a chain of three tasks, in order, to a player whose camp there is finished
(``land_guides`` camp 2):

1. hand over goods from the resident's order list, ``QTY_MUL`` times a daily order;
2. collect one work on this land during the festival;
3. hand over another good from the list, ``QTY_MUL`` times a daily order.

A handing over (``land_fest {land, step, item}``) is paid like the daily order (coins with the premium and XP) but gives no
reputation point: friendship stays with the daily orders. The whole chain gives the land's festival decor once per game
(a repeat gives the coins of one more order instead) and ``BOOST`` percent more haul of the player's expeditions and work on
this land started until the festival ends; it multiplies the reputation bonus (``land_guides.boost``).

The chain opens anew every year: the occurrence key of the festival (``festivals.current()['key']``, e.g. ``kupala-2027``)
names the year. The goods and their quantity are derived from the farm id, the land and that key, so a retry or a reload
meets the same task.

Farm state ``farm['land_fests'] = {land: {key: occurrence key, step: 0..3, gift: bool}}`` — absent in older saves.
"""
from hashlib import sha256
import math

from .catalog import ITEMS, ROUTES, LAND_FEST_DECOR, income_ref, level
from .domain import need, inventory
from . import festivals, land_guides, progression

KEY = 'land_fests'
SCHEMAS = {'land_fest': {'land', 'step', 'item'}}
STEPS = 3
QTY_MUL = 3              # a handing over is this many daily orders
BOOST = 50               # percent more haul after the chain, until the festival ends

FESTS = {land: fid for _, _, land, fid in LAND_FEST_DECOR}
GIFTS = {land: gid for gid, _, land, _ in LAND_FEST_DECOR}

# land -> what the resident says while the festival goes, after each handing over and at the end
TEXTS = {
    'old_observatory': dict(
        hello='«Сегодня ночь, когда учитель запускал бочку-ракету. Не долетала, конечно. Но звёзды смеялись. Поможешь устроить праздник?»',
        work='«Чай есть. Теперь сходи на работу у купола — пусть и звёзды видят, что мы не бездельничаем».',
        done='«Ракета стоит, флажки висят. Возьми телескоп — учитель смотрел в него на луну, а я на тебя теперь посмотрю».'),
    'stone_quarry': dict(
        hello='«Весна, субботник. В карьере тоже сеют: каменные клумбы под рассаду. Подсобишь?»',
        work='«Сытый камнетёс — полкарьера. Теперь поработай на ломке, а я клумбу дотешу».',
        done='«Клумба готова. Одну тебе — на ферме цветы любят, когда под ними камень тёплый».'),
    'flood_meadows': dict(
        hello='«Купальская ночь. Венки пускаем по протоке, костёр жжём на бугре. Без гостей не то».',
        work='«Теперь осоки нарежь у протоки — на венки. Сама не успею».',
        done='«Венков хватило на всех. Самый пышный — тебе, на шест, чтобы издалека видно».'),
    'sea_coast': dict(
        hello='«День рыбака. На доске пишем, кто поймал самую большую. Давай поможешь с угощением, а там посмотрим».',
        work='«Теперь сходи на промысел. Чья рыба на доску ляжет — того и праздник».',
        done='«На доске теперь ты. А круг возьми — у маяка без круга нельзя, примета».'),
    'south_caravan': dict(
        hello='«Спасы: мёд, яблоки, орехи. Караван раскладывает ковёр и угощает всех, кто зайдёт. Поможешь собрать стол?»',
        work='«Теперь сходи за шафраном. Без пряностей Спас — просто среда».',
        done='«Стол ломится. А этот сундучок — тебе. Пустой не отдам: пахнуть будет всю зиму».'),
    'mountain_pasture': dict(
        hello='«Ярмарка урожая. У нас — выставка: яки, сыры, кто кого перерастёт. Подсобишь хозяйству?»',
        work='«Подои на выгоне — выставочный сыр сам себя не сварит».',
        done='«Розетка наша, первое место. Сырную голову — тебе, на бочке, как у людей».'),
    'steppe_kurgan': dict(
        hello='«Посиделки. Ветер воет, а мы на кошме, с чаем, с нитками. Посидишь с нами?»',
        work='«Теперь сходи к кургану на работу — а я пока клубок домотаю».',
        done='«Хорошо посидели. Пуф возьми, войлочный. На ферме тоже бывают длинные вечера».'),
    'north_taiga': dict(
        hello='«Новый год в тайге: кедр наряжаем прямо в снегу. Шишки есть, а угощения нет. Выручишь?»',
        work='«Теперь сходи в кедрач за орехами — на кедр повесим, золочёные».',
        done='«Кедр горит. Маленький, в кадке, — тебе. Пусть и на ферме будет Новый год».'),
}


def state(farm):
    return farm.setdefault(KEY, {})


def going(land, now):
    """The festival of the land acting now (``festivals.current``) or None."""
    cur = festivals.current(now)
    return cur if cur and cur['id'] == FESTS.get(land) else None


def _entry(farm, land, key):
    """The land's chain of this occurrence: a new year (a new key) starts the chain over, the gift stays."""
    e = state(farm).setdefault(land, dict(key=key, step=0, gift=False))
    if e['key'] != key:
        e.update(key=key, step=0)
    return e


def _camp(farm, land):
    return ((farm.get(land_guides.KEY) or {}).get(land) or {}).get('camp', 0)


def task(farm, land, key, step):
    """A handing over of the chain (steps 0 and 2): the item, its quantity and the pay of an order of that value."""
    wants = [k for k in land_guides.GUIDES[land]['wants'] if land_guides._reachable(farm, k)] or \
        [land_guides.GUIDES[land]['wants'][0]]
    pick = int.from_bytes(sha256(f'{farm["id"]}:{land}:{key}:fest'.encode()).digest()[:4], 'big') % len(wants)
    item = wants[(pick + (step == 2)) % len(wants)]
    price = ITEMS[item]['price']
    target = income_ref(level(farm['xp'])) * land_guides.ORDER_PCT // 100
    qty = max(1, min(land_guides.ORDER_QTY_MAX, round(target / price))) * QTY_MUL
    value = price * qty
    return dict(item=item, qty=qty, coins=math.ceil(value * (100 + land_guides.ORDER_PREMIUM) / 100),
                xp=max(5, value // land_guides.ORDER_XP_DIV))


def deliver(farm, land, step, item, now):
    need(land in FESTS, 'unknown_land', 'Такой земли нет.', 422)
    fest = going(land, now)
    need(fest is not None, 'fest_over', 'Праздник этой земли уже прошёл. Он вернётся через год.')
    need(_camp(farm, land) >= 2, 'camp_needed', 'Сначала построй стоянку на этой земле.')
    e = _entry(farm, land, fest['key'])
    need(type(step) is int and step == e['step'] and step in (0, 2), 'stale_fest', 'Задание уже сменилось. Обнови экран.')
    t = task(farm, land, fest['key'], step)
    need(item == t['item'], 'stale_fest', 'Задание уже сменилось. Обнови экран.')
    inventory(farm, {item: t['qty']}, -1)
    farm['coins'] += t['coins']
    progression.grant_xp(farm, t['xp'], 'order', now, True, tag='land')
    e['step'] += 1
    who = land_guides.GUIDES[land]['name']
    text = f'{who}: спасибо! +{t["coins"]} монет, +{t["xp"]} XP.'
    if e['step'] == 1:
        return text + ' ' + TEXTS[land]['work']
    return text + ' ' + _finish(farm, land, e, now)


def _finish(farm, land, e, now):
    e['step'] = STEPS
    tail = ' До конца праздника добыча на этой земле ×1,5.'
    if not e['gift']:
        e['gift'] = True
        name = next(n for gid, n, l, _ in LAND_FEST_DECOR if l == land)
        return TEXTS[land]['done'] + f' Подарок: «{name}» — поставь его на ферме.' + tail
    coins = land_guides.order_of(farm, land, land_guides.day_of(now))['coins']     # a repeat: one more order's coins
    farm['coins'] += coins
    who = land_guides.GUIDES[land]['name']
    return f'{who}: «Праздник удался! Подарок у тебя с прошлого года есть — вот {coins} монет к столу».' + tail


def on_collect(farm, trip, kind, now):
    """Step 2: a work on the land collected during its festival. Returns a sentence for the event."""
    if kind != 'land':
        return ''
    land = (ROUTES.get(trip['route']) or {}).get('land')
    fest = going(land, now) if land in FESTS else None
    if fest is None or _camp(farm, land) < 2:
        return ''
    e = _entry(farm, land, fest['key'])
    if e['step'] != 1:
        return ''
    e['step'] = 2
    return f' {land_guides.GUIDES[land]["name"]} ждёт ещё одно угощение к празднику.'


def boost(farm, land, now):
    """Percent more haul of the land for a trip started now: ``BOOST`` after the chain of the festival that goes."""
    fest = going(land, now) if land in FESTS else None
    e = (farm.get(KEY) or {}).get(land)
    return BOOST if fest and e and e['key'] == fest['key'] and e['step'] >= STEPS else 0


def gifts(farm):
    return [GIFTS[land] for land, e in (farm.get(KEY) or {}).items() if e.get('gift')]


def owns(farm, decor):
    return decor in gifts(farm)


def apply(farm, kind, data, now):
    assert kind == 'land_fest'
    return deliver(farm, data['land'], data['step'], data['item'], now)


def public(farm, now):
    """The festival of the far lands going now (at most one: one festival acts on a day) and this farm's chain there."""
    out = dict(gifts=gifts(farm), now=None)
    cur = festivals.current(now)
    land = next((l for l, fid in FESTS.items() if cur and cur['id'] == fid), None)
    if land is None:
        return out
    e = (farm.get(KEY) or {}).get(land)
    step = e['step'] if e and e['key'] == cur['key'] else 0
    row = dict(land=land, fest=cur['name'], ends_at=cur['ends_at'], step=step, steps=STEPS, camp=_camp(farm, land) >= 2,
               gift=GIFTS[land], owned=bool(e and e.get('gift')), boost=BOOST if step >= STEPS else 0, text=TEXTS[land]['hello'])
    if step in (0, 2):
        row['task'] = task(farm, land, cur['key'], step)
    elif step == 1:
        row['work'] = TEXTS[land]['work']
    else:
        row['done'] = TEXTS[land]['done']
    out['now'] = row
    return out


def validate(farm):
    st = farm.get(KEY)
    if st is None:
        return
    need(isinstance(st, dict) and all(
        k in FESTS and isinstance(e, dict) and set(e) == {'key', 'step', 'gift'} and isinstance(e['key'], str)
        and type(e['step']) is int and 0 <= e['step'] <= STEPS and type(e['gift']) is bool
        for k, e in st.items()), 'invalid_state', 'Повреждены праздники дальних земель.', 500)


def max_extra_daily(lv):
    """Upper bound of the festival's addition per day: ``BOOST`` % on top of the full reputation bonus of the dearest haul
    of one land (one festival acts on a day) both trip places can bring in a day."""
    open_lands = [land for land in FESTS if ROUTES[land]['level'] <= lv]
    if not open_lands:
        return 0
    rate = max(sum(ITEMS[k]['price'] * q for k, q in r['outputs'].items()) / r['seconds']
               for r in ROUTES.values() if land_guides.land_of(r) in open_lands and r['level'] <= lv)
    rep = land_guides.REP_BONUS * (len(land_guides.REP_NAMES) - 1)
    return round(rate * 2 * 86400 * (100 + rep) * BOOST / 100 / 100)
