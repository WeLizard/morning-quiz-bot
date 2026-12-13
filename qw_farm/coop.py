"""«Кооператив», stage 1 (docs/tasks/FARM_COOPERATIVE.md, owner approval 2026-12-13): a shared land of neighbours from
level 51 with an elevator, a flour mill and a garage with a truck that carries sacks to the city.

STATE. One row of ``system_states`` per cooperative, key ``farm.coop:<uuid>``, payload ``state`` below. A farm keeps only a
mirror ``farm['cooperative'] = {'id': <uuid>}``. Members, invites and shares are keyed by farm id (neighbours are keyed so too).

LOCKS. Every read that may change the row and every command lock the row (``FOR UPDATE``) after the farm's own advisory
lock, never the reverse; a command changes only the caller's farm and the coop row. Money for other members is not paid
into their farms: it waits in ``owed`` and moves into a farm on that farm's own visit (``tick_account``).

LAZY TIME (``sync``): finished mill batches become sacks, a truck that is back pays out, every new Moscow day the residents
bring grain (or coins to the building site before the elevator stands), start the free mill lines and every second day send
the truck; the treasury above ``TREASURY_KEEP`` goes to the building site. Orders of the day come from sha256(coop, day), so
every reader sees the same three.

SHARES. Every contribution adds its value (coins, goods at their price, work) to ``shares[farm][day]``. A run's pay goes 10 %
to the treasury and 90 % to the members by their shares of the last ``SHARE_DAYS`` days; the residents' part of the shares
goes to the treasury. A member who comes back after a break gets a share again with the first new contribution.
"""
from __future__ import annotations

from copy import deepcopy
from hashlib import sha256
from uuid import UUID, uuid4

import sqlalchemy as sa

from . import callings, progression
from .catalog import ITEMS, full_level
from .domain import FarmError, need, inventory, pay, event, named
from .economy import TZ_OFFSET

KEY_PREFIX = 'farm.coop:'
COOP_LEVEL = 51
COMMANDS = frozenset({'coop_found', 'coop_invite', 'coop_join', 'coop_leave', 'coop_build', 'coop_deliver', 'coop_mill', 'coop_run', 'coop_take'})
HOUR, DAY = 3600, 86400
SHARE_DAYS = 7
TREASURY_PCT = 10
FUEL_PCT = 2
RUN_PAY_PCT = 130
WORK_PCT = 5                  # a mill batch or a run counts as work worth 5 % of its sacks
COINS_PER_XP = callings.COINS_PER_XP
RUN_XP_PCT = 20
BARN_CAP = 20_000
LINES = 2
BATCH_SECONDS = 4 * HOUR
TRUCK_SACKS = 6
ORDERS_A_DAY = 3
ORDER_HOURS = (4, 5, 6, 8)
TREASURY_KEEP = 20_000
RESIDENT_GRAIN = {'wheat': 600, 'barley': 30, 'corn': 140}     # about 6 000 coins a day
RESIDENT_COINS = 6_000        # before the elevator stands the residents help the building site instead
RESIDENT_RUN_EVERY = 2
RESIDENTS = ('Механик Крот', 'Агата', 'Почтальон Ёж')
CATCH_UP_DAYS = 7
LOG_MAX = 20
MEMBERS_MAX = 50              # «размер не ограничен» in the game; a technical cap for the row size
INVITES_MAX = 30

GRAINS = ('wheat', 'barley', 'millet', 'buckwheat', 'rice', 'chickpea', 'oat', 'corn')
BUILDINGS = {
    'elevator': dict(name='Элеватор', coins=300_000, goods={'barley': 1500, 'wood': 400}, after=None,
                     text='Принимает зерно участников, хранит до 20 000 зерна.'),
    'mill': dict(name='Мукомольня', coins=200_000, goods={'wood': 300, 'flour': 200}, after='elevator',
                 text='Две линии: мука высшего сорта, крупа и гранулированный комбикорм.'),
    'garage': dict(name='Гараж с грузовиком', coins=250_000, goods={'wood': 300, 'oil': 60}, after=None,
                   text='Грузовик возит мешки в город по заказам.'),
}
ORDER_BUILD = ('elevator', 'mill', 'garage')


def _groats(grain, name):
    return dict(name=name, inputs={grain: 20}, price=20 * ITEMS[grain]['price'] * 125 // 100)


SACKS = {
    'fine_flour': dict(name='Мука высшего сорта', inputs={'wheat': 120, 'barley': 10}, price=1900),
    'groats_buckwheat': _groats('buckwheat', 'Гречневая крупа'),
    'groats_millet': _groats('millet', 'Пшено'),
    'groats_rice': _groats('rice', 'Рис в мешках'),
    'pellet_feed': dict(name='Гранулированный комбикорм', inputs={'barley': 20, 'corn': 20, 'chickpea': 5}, price=4200),
}
# Sacks a member may take to the farm (the doc's «Куда ещё»): what one sack becomes in the farm's storehouse. Groats have no use
# on the farm yet. Taking costs the member's share at the sack's city price, newest contributions first.
TAKE = {'fine_flour': ('flour', 40), 'pellet_feed': ('feed', 120)}
CITY = ('Пекарня города', 'Крупяная лавка', 'Городской рынок', 'Столовая завода', 'Кормовой склад')
# Stage 1 bonuses of the callings (the doc's table): main calling of any member works for the whole cooperative.
BONUS = dict(breeder='Партии на мукомольне на 25 % быстрее', trader='+1 заказ города в день, рейсы платят +10 %',
             mechanic='Грузовик везёт +2 мешка', cartographer='Рейсы на 20 % короче',
             builder='Вклад в стройку засчитывается с +15 %')
OTHER_WEIGHT_PCT = 105


def key_of(cid):
    return KEY_PREFIX + str(cid)


def moscow_day(at):
    return progression.moscow_day(at)


def day_start(day):
    return day * DAY - TZ_OFFSET


# ------------------------------------------------------------------------------------------------------------ pure rules
def blank(cid, name, now):
    return dict(v=1, id=str(cid), name=name, created_at=now, members={}, invites=[], build={b: {'coins': 0, 'goods': {}} for b in BUILDINGS},
                barn={}, sacks={}, lines=[], truck=None, orders={'day': None, 'taken': []}, shares={}, owed={}, treasury=0,
                residents_day=moscow_day(now), log=[])


def built(st, b):
    need_ = BUILDINGS[b]
    got = st['build'][b]
    return got['coins'] >= need_['coins'] and all(got['goods'].get(k, 0) >= q for k, q in need_['goods'].items())


def progress(st, b):
    """0..1 of the building: coins and goods each count by their value."""
    need_, got = BUILDINGS[b], st['build'][b]
    total = need_['coins'] + sum(q * ITEMS[k]['price'] for k, q in need_['goods'].items())
    have = min(got['coins'], need_['coins']) + sum(min(got['goods'].get(k, 0), q) * ITEMS[k]['price'] for k, q in need_['goods'].items())
    return have / total


def stage(st, b):
    """What the land shows: 0 — the pit, 1 — the frame (half the value is in), 2 — built."""
    return 2 if built(st, b) else 1 if progress(st, b) >= .5 else 0


def callings_of(st):
    return {m.get('calling') for m in st['members'].values() if m.get('calling')}


def has(st, cid):
    return cid in callings_of(st)


def truck_cap(st):
    return TRUCK_SACKS + (2 if has(st, 'mechanic') else 0)


def batch_seconds(st):
    return BATCH_SECONDS * 3 // 4 if has(st, 'breeder') else BATCH_SECONDS


def _log(st, at, text):
    st['log'] = (st['log'] + [[at, text]])[-LOG_MAX:]


def _add_share(st, who, day, value):
    if value <= 0:
        return
    s = st['shares'].setdefault(who, {})
    s[str(day)] = s.get(str(day), 0) + value
    for k in [k for k in s if int(k) <= day - SHARE_DAYS]:
        del s[k]


def _weight(st, who):
    m = st['members'].get(who)
    if m is None or m.get('calling') in BONUS or not m.get('calling'):
        return 100
    return OTHER_WEIGHT_PCT


def share_values(st, day):
    """Weighted shares of the last SHARE_DAYS days: members still in the coop and the residents."""
    out = {}
    for who, days in st['shares'].items():
        if who != 'residents' and who not in st['members']:
            continue
        v = sum(q for d, q in days.items() if day - SHARE_DAYS < int(d) <= day)
        if v > 0:
            out[who] = v * _weight(st, who) // 100
    return out


def own_share(st, who, day):
    """The member's own contributions of the last SHARE_DAYS days (unweighted): what he may take to the farm in sacks."""
    return sum(q for d, q in st['shares'].get(who, {}).items() if day - SHARE_DAYS < int(d) <= day)


def _spend_share(st, who, day, value):
    """Takes ``value`` off the member's share, newest days first (a take cannot ride on contributions about to expire)."""
    s = st['shares'].get(who, {})
    for d in sorted((k for k in s if day - SHARE_DAYS < int(k) <= day), key=int, reverse=True):
        cut = min(s[d], value)
        s[d] -= cut
        value -= cut
        if not s[d]:
            del s[d]
        if not value:
            return


def orders(st, day):
    """The three (four with a trader) city orders of a Moscow day, the same for every reader."""
    n = ORDERS_A_DAY + (1 if has(st, 'trader') else 0)
    kinds = list(SACKS)
    out = []
    for i in range(n):
        h = sha256(f"{st['id']}:{day}:{i}".encode()).digest()
        sack = kinds[h[0] % len(kinds)]
        qty = 2 + h[1] % (truck_cap(st) - 1)
        hours = ORDER_HOURS[h[2] % len(ORDER_HOURS)]
        if has(st, 'cartographer'):
            hours = hours * 4 / 5
        pay_ = qty * SACKS[sack]['price'] * RUN_PAY_PCT // 100
        if has(st, 'trader'):
            pay_ = pay_ * 110 // 100
        out.append(dict(id=f'{day}-{i}', city=CITY[h[3] % len(CITY)], sack=sack, qty=qty, seconds=int(hours * HOUR), pay=pay_))
    return out


def _payout(st, amount, day, at):
    """A run's pay: the treasury part, then the members by shares; the residents' part goes to the treasury."""
    keep = amount * TREASURY_PCT // 100
    rest = amount - keep
    shares = share_values(st, day)
    total = sum(shares.values())
    if total <= 0:
        st['treasury'] += amount
        return
    paid = 0
    for who, v in sorted(shares.items()):
        if who == 'residents':
            continue
        part = rest * v // total
        if part:
            st['owed'][who] = st['owed'].get(who, 0) + part
            paid += part
    st['treasury'] += amount - paid


def _start_batch(st, sack, at, who):
    sp = SACKS[sack]
    for k, q in sp['inputs'].items():
        st['barn'][k] = st['barn'].get(k, 0) - q
        if not st['barn'][k]:
            del st['barn'][k]
    st['lines'].append(dict(sack=sack, started=at, ready_at=at + batch_seconds(st), by=who))


def _can_batch(st, sack):
    return all(st['barn'].get(k, 0) >= q for k, q in SACKS[sack]['inputs'].items())


def _dispatch(st, order, at, who):
    st['sacks'][order['sack']] -= order['qty']
    if not st['sacks'][order['sack']]:
        del st['sacks'][order['sack']]
    st['orders']['taken'].append(order['id'])
    st['truck'] = dict(order=order['id'], city=order['city'], sack=order['sack'], qty=order['qty'], pay=order['pay'],
                       left_at=at, back_at=at + order['seconds'], by=who)


def _fuel(order):
    return max(1, order['pay'] * FUEL_PCT // 100)


def _roll_orders(st, day):
    if st['orders'].get('day') != day:
        st['orders'] = {'day': day, 'taken': []}


def _residents_day(st, day, at):
    """One day of the residents' work, at the start of that Moscow day."""
    if not built(st, 'elevator'):
        b = next((b for b in ORDER_BUILD if not built(st, b)), None)
        if b:
            st['build'][b]['coins'] += RESIDENT_COINS
            _add_share(st, 'residents', day, RESIDENT_COINS)
            _log(st, at, f'Жители принесли на стройку {RESIDENT_COINS:,} монет.'.replace(',', ' '))
        return
    room = BARN_CAP - sum(st['barn'].values())
    brought = 0
    for k, q in RESIDENT_GRAIN.items():
        q = min(q, room)
        if q <= 0:
            continue
        st['barn'][k] = st['barn'].get(k, 0) + q
        room -= q
        brought += q * ITEMS[k]['price']
    _add_share(st, 'residents', day, brought)
    if built(st, 'mill'):
        for sack in SACKS:
            while len(st['lines']) < LINES and _can_batch(st, sack):
                _start_batch(st, sack, at, 'residents')
    if built(st, 'garage') and st['truck'] is None and day % RESIDENT_RUN_EVERY == 0:
        _roll_orders(st, day)
        for o in orders(st, day):
            if o['id'] not in st['orders']['taken'] and st['sacks'].get(o['sack'], 0) >= o['qty'] and st['treasury'] >= _fuel(o):
                st['treasury'] -= _fuel(o)
                _dispatch(st, o, at, 'residents')
                _log(st, at, f'{RESIDENTS[2]} повёз в город: {SACKS[o["sack"]]["name"].lower()} ×{o["qty"]}.')
                break


def sync(st, now):
    """Lazy transitions up to ``now``, in time order. Returns True when the state changed."""
    before = deepcopy(st)
    while True:
        events = []
        for i, line in enumerate(st['lines']):
            if line['ready_at'] <= now:
                events.append((line['ready_at'], 0, 'line', i))
        if st['truck'] and st['truck']['back_at'] <= now:
            events.append((st['truck']['back_at'], 1, 'truck', None))
        nxt = st['residents_day'] + 1
        start = day_start(nxt)
        if start <= now:
            events.append((start, 2, 'day', nxt))
        if not events:
            break
        at, _, kind, arg = min(events)
        if kind == 'line':
            line = st['lines'].pop(arg)
            st['sacks'][line['sack']] = st['sacks'].get(line['sack'], 0) + 1
        elif kind == 'truck':
            t = st['truck']
            st['truck'] = None
            _payout(st, t['pay'], moscow_day(at), at)
            _log(st, at, f'Грузовик вернулся из города: {t["pay"]:,} монет.'.replace(',', ' '))
        else:
            if moscow_day(now) - arg >= CATCH_UP_DAYS:      # a long-forgotten coop: skip the old days, not replay a month
                st['residents_day'] = moscow_day(now) - CATCH_UP_DAYS
                continue
            st['residents_day'] = arg
            _residents_day(st, arg, at)
    # the treasury above its keep goes to the building site
    spare = st['treasury'] - TREASURY_KEEP
    b = next((b for b in ORDER_BUILD if not built(st, b)), None)
    if spare > 0 and b:
        put = min(spare, BUILDINGS[b]['coins'] - st['build'][b]['coins'])
        if put > 0:
            st['build'][b]['coins'] += put
            st['treasury'] -= put
    for b in ORDER_BUILD:
        if built(st, b) and not st.get('opened', {}).get(b):
            st.setdefault('opened', {})[b] = now
            _log(st, now, f'Построено: {BUILDINGS[b]["name"].lower()}.')
    return st != before


# ------------------------------------------------------------------------------------------------------------ SQL
def _table(unit):
    return unit.t['states'].metadata.tables['system_states']


async def _load(unit, cid, lock=True):
    t = _table(unit)
    q = sa.select(t.c.payload).where(t.c.key == key_of(cid))
    if lock:
        q = q.with_for_update()
    row = (await unit.execute(q)).scalar_one_or_none()
    return deepcopy(row) if row else None


async def _save(unit, st):
    t = _table(unit)
    await unit.execute(t.update().where(t.c.key == key_of(st['id'])).values(payload=st))


async def _insert(unit, st):
    t = _table(unit)
    await unit.execute(t.insert().values(key=key_of(st['id']), payload=st))


async def _invited(unit, farm_id):
    """Cooperatives that invite this farm (read-only scan; a handful of rows)."""
    t = _table(unit)
    rows = (await unit.execute(sa.select(t.c.payload).where(t.c.key.like(KEY_PREFIX + '%')))).scalars().all()
    return [dict(id=r['id'], name=r['name'], members=len(r['members'])) for r in rows if farm_id in r.get('invites', [])]


def available(unit):
    t = getattr(unit, 't', None)
    return isinstance(t, dict) and 'states' in t and 'system_states' in t['states'].metadata.tables


def _member_view(st, farm):
    m = st['members'].setdefault(farm['id'], {'joined_at': 0})
    m['name'] = farm.get('name') or 'Ферма'
    m['calling'] = (farm.get('calling') or {}).get('main')
    return m


async def tick_account(unit, farm, account_id, now):
    """The farm's own visit: lazy transitions of its coop and the money owed to it."""
    mirror = farm.get('cooperative')
    if not mirror or not available(unit):
        return
    st = await _load(unit, mirror['id'])
    if st is None or farm['id'] not in st['members']:
        farm.pop('cooperative', None)                 # the row is gone or the farm left from another device
        return
    before = deepcopy(st)
    sync(st, now)
    _member_view(st, farm)
    owed = st['owed'].pop(farm['id'], 0)
    if owed:
        farm['coins'] += owed
        event(farm, now, f'Кооператив: твоя доля выручки рейсов — {owed:,} монет.'.replace(',', ' '), 'cooperative')
    if st != before:
        await _save(unit, st)


# ------------------------------------------------------------------------------------------------------------ commands
def _grant(farm, value, now, source='coop'):
    xp = value // COINS_PER_XP
    if xp > 0:
        progression.grant_xp(farm, xp, source, now, True)


def _items_arg(data, allowed):
    items = data.get('items')
    need(isinstance(items, dict) and 0 < len(items) <= 12 and all(isinstance(k, str) and k in allowed and type(q) is int and 0 < q <= 1_000_000
                                                                for k, q in items.items()), 'invalid_command', 'Некорректный вклад.', 422)
    return items


async def command(unit, farm, account_id, kind, data, now):
    need(available(unit), 'coop_unavailable', 'Кооператив сейчас недоступен.', 503)
    need(isinstance(data, dict), 'invalid_command', 'Некорректные параметры действия.', 422)
    need(full_level(farm['xp']) >= COOP_LEVEL, 'locked', f'Кооператив открывается с {COOP_LEVEL} уровня.')
    fid = farm['id']
    day = moscow_day(now)
    if kind == 'coop_found':
        need(set(data) == set(), 'invalid_command', 'Некорректные параметры действия.', 422)
        need(not farm.get('cooperative'), 'coop_member', 'Ты уже в кооперативе.')
        cid = uuid4()
        st = blank(cid, f'Кооператив «{farm.get("name") or "Ферма"}»', now)
        st['members'][fid] = {'joined_at': now}
        _member_view(st, farm)
        _log(st, now, f'{farm.get("name") or "Ферма"} основывает кооператив. Жители {", ".join(RESIDENTS)} — с нами.')
        await _insert(unit, st)
        farm['cooperative'] = {'id': str(cid)}
        return 'Кооператив основан. Жители деревни уже вышли на стройку.'
    if kind == 'coop_join':
        need(set(data) == {'coop'} and isinstance(data['coop'], str), 'invalid_command', 'Некорректные параметры действия.', 422)
        need(not farm.get('cooperative'), 'coop_member', 'Сначала выйди из своего кооператива.')
        try:
            cid = str(UUID(data['coop']))
        except ValueError:
            raise FarmError('not_found', 'Кооператив не найден.', 404)
        st = await _load(unit, cid)
        need(st is not None, 'not_found', 'Кооператив не найден.', 404)
        need(fid in st['invites'], 'not_invited', 'Нужно приглашение участника кооператива.', 403)
        need(len(st['members']) < MEMBERS_MAX, 'coop_full', 'В кооперативе нет места.')
        sync(st, now)
        st['invites'].remove(fid)
        st['members'][fid] = {'joined_at': now}
        _member_view(st, farm)
        _log(st, now, f'{farm.get("name") or "Ферма"} вступает в кооператив.')
        await _save(unit, st)
        farm['cooperative'] = {'id': cid}
        return f'Ты в кооперативе: {st["name"]}.'
    need(farm.get('cooperative'), 'no_coop', 'Сначала основай кооператив или прими приглашение.')
    st = await _load(unit, farm['cooperative']['id'])
    need(st is not None and fid in st['members'], 'no_coop', 'Кооператив не найден.', 404)
    sync(st, now)
    _member_view(st, farm)
    name = farm.get('name') or 'Ферма'
    if kind == 'coop_leave':
        need(set(data) == set(), 'invalid_command', 'Некорректные параметры действия.', 422)
        owed = st['owed'].pop(fid, 0)
        farm['coins'] += owed
        del st['members'][fid]
        st['shares'].pop(fid, None)
        _log(st, now, f'{name} выходит из кооператива. Вложенное остаётся общим.')
        await _save(unit, st)
        farm.pop('cooperative', None)
        return 'Ты вышел из кооператива. Вложенное осталось кооперативу, полученное — твоё.'
    if kind == 'coop_invite':
        need(set(data) == {'farm'} and isinstance(data['farm'], str), 'invalid_command', 'Некорректные параметры действия.', 422)
        other = data['farm']
        need(farm['neighbors'].get(other, {}).get('status') == 'accepted', 'not_neighbor', 'Пригласить можно только соседа.', 403)
        need(other not in st['members'], 'coop_member', 'Сосед уже в кооперативе.')
        need(len(st['invites']) < INVITES_MAX, 'coop_full', 'Слишком много приглашений ждут ответа.')
        if other not in st['invites']:
            st['invites'].append(other)
        await _save(unit, st)
        return 'Приглашение отправлено. Сосед увидит его в «Кооперативе».'
    if kind == 'coop_build':
        need(set(data) <= {'building', 'coins', 'items'} and data.get('building') in BUILDINGS, 'invalid_command', 'Такой постройки нет.', 422)
        b = data['building']
        bd, got = BUILDINGS[b], st['build'][b]
        need(not built(st, b), 'built', 'Эта постройка уже готова.')
        if bd['after']:
            need(built(st, bd['after']), 'locked', f'Сначала нужен {BUILDINGS[bd["after"]]["name"].lower()}.')
        coins = data.get('coins', 0)
        need(type(coins) is int and 0 <= coins <= 10 ** 9, 'invalid_command', 'Некорректный вклад.', 422)
        items = _items_arg(data, bd['goods']) if data.get('items') else {}
        coins = min(coins, bd['coins'] - got['coins'])
        items = {k: min(q, bd['goods'][k] - got['goods'].get(k, 0)) for k, q in items.items()}
        items = {k: q for k, q in items.items() if q > 0}
        need(coins > 0 or items, 'nothing_needed', 'Этого стройке уже хватает.')
        pay(farm, coins)
        if items:
            inventory(farm, items, -1)
        got['coins'] += coins
        for k, q in items.items():
            got['goods'][k] = got['goods'].get(k, 0) + q
        value = coins + sum(q * ITEMS[k]['price'] for k, q in items.items())
        if (farm.get('calling') or {}).get('main') == 'builder':
            value = value * 115 // 100
        _add_share(st, fid, day, value)
        _grant(farm, value, now)
        callings.invest(farm, coins, now)
        parts = ([f'{coins:,} монет'.replace(',', ' ')] if coins else []) + [f'{named(ITEMS, k)["name"].lower()} ×{q}' for k, q in items.items()]
        _log(st, now, f'{name}: на стройку «{bd["name"]}» — {", ".join(parts)}.')
        sync(st, now)
        await _save(unit, st)
        return f'Вклад в «{bd["name"]}» принят.' + (' Постройка готова!' if built(st, b) else '')
    if kind == 'coop_deliver':
        need(set(data) == {'items'}, 'invalid_command', 'Некорректные параметры действия.', 422)
        need(built(st, 'elevator'), 'locked', 'Зерно принимает элеватор: сначала его нужно построить.')
        items = _items_arg(data, GRAINS)
        room = BARN_CAP - sum(st['barn'].values())
        need(room > 0, 'barn_full', 'Элеватор полон: сначала смелите зерно на мукомольне.')
        took = {}
        for k, q in items.items():
            q = min(q, room)
            if q > 0:
                took[k] = q
                room -= q
        inventory(farm, took, -1)
        for k, q in took.items():
            st['barn'][k] = st['barn'].get(k, 0) + q
        value = sum(q * ITEMS[k]['price'] for k, q in took.items())
        _add_share(st, fid, day, value)
        _grant(farm, value, now)
        _log(st, now, f'{name} сдаёт на элеватор: ' + ', '.join(f'{ITEMS[k]["name"].lower()} ×{q}' for k, q in took.items()) + '.')
        await _save(unit, st)
        return 'Зерно на элеваторе.'
    if kind == 'coop_mill':
        need(set(data) == {'sack'} and data.get('sack') in SACKS, 'invalid_command', 'Такого мешка нет.', 422)
        need(built(st, 'mill'), 'locked', 'Сначала нужно построить мукомольню.')
        need(len(st['lines']) < LINES, 'busy', 'Обе линии мукомольни заняты.')
        need(_can_batch(st, data['sack']), 'not_enough', 'На элеваторе не хватает зерна для этой партии.')
        _start_batch(st, data['sack'], now, fid)
        value = SACKS[data['sack']]['price'] * WORK_PCT // 100
        _add_share(st, fid, day, value)
        _grant(farm, value, now)
        await _save(unit, st)
        return f'Партия «{SACKS[data["sack"]]["name"]}» на мукомольне.'
    if kind == 'coop_run':
        need(set(data) == {'order'} and isinstance(data['order'], str), 'invalid_command', 'Такого заказа нет.', 422)
        need(built(st, 'garage'), 'locked', 'Сначала нужно построить гараж с грузовиком.')
        need(st['truck'] is None, 'busy', 'Грузовик ещё в рейсе.')
        _roll_orders(st, day)
        o = next((o for o in orders(st, day) if o['id'] == data['order']), None)
        need(o is not None, 'stale_order', 'Этот заказ уже сменился.')
        need(o['id'] not in st['orders']['taken'], 'stale_order', 'Этот заказ уже отвезли.')
        need(st['sacks'].get(o['sack'], 0) >= o['qty'], 'not_enough', 'Для заказа не хватает мешков.')
        fuel = _fuel(o)
        if st['treasury'] >= fuel:
            st['treasury'] -= fuel
        else:
            pay(farm, fuel)
        _dispatch(st, o, now, fid)
        value = o['pay'] * WORK_PCT // 100
        _add_share(st, fid, day, value)
        _grant(farm, value + o['pay'] * RUN_XP_PCT // 100, now)
        _log(st, now, f'{name} отправляет грузовик: {o["city"].lower()}, {SACKS[o["sack"]]["name"].lower()} ×{o["qty"]}.')
        await _save(unit, st)
        return f'Грузовик уехал в город. Вернётся через {o["seconds"] // 3600} ч.'
    if kind == 'coop_take':
        need(set(data) == {'sack', 'qty'} and data.get('sack') in TAKE and type(data.get('qty')) is int and 0 < data['qty'] <= 1000,
             'invalid_command', 'Этот мешок на ферму не забрать.', 422)
        sack, qty = data['sack'], data['qty']
        need(st['sacks'].get(sack, 0) >= qty, 'not_enough', 'В амбаре кооператива нет столько мешков.')
        value = qty * SACKS[sack]['price']
        need(own_share(st, fid, day) >= value, 'share_too_small',
             'Забрать можно мешки на сумму твоего вклада за последние 7 дней.')
        _spend_share(st, fid, day, value)
        st['sacks'][sack] -= qty
        if not st['sacks'][sack]:
            del st['sacks'][sack]
        item, per = TAKE[sack]
        inventory(farm, {item: qty * per})
        _log(st, now, f'{name} забирает на ферму: {SACKS[sack]["name"].lower()} ×{qty}.')
        await _save(unit, st)
        return f'На склад фермы: {ITEMS[item]["name"].lower()} ×{qty * per}.'
    raise FarmError('invalid_command', 'Неизвестное действие.', 422)


# ------------------------------------------------------------------------------------------------------------ projection
def rules():
    return dict(level=COOP_LEVEL, grains=list(GRAINS), barn_cap=BARN_CAP, lines=LINES, share_days=SHARE_DAYS, treasury_pct=TREASURY_PCT, fuel_pct=FUEL_PCT,
                residents=list(RESIDENTS), bonus=BONUS, take={k: dict(item=i, qty=q) for k, (i, q) in TAKE.items()},
                buildings={b: dict(name=v['name'], coins=v['coins'], goods=v['goods'], after=v['after'], text=v['text']) for b, v in BUILDINGS.items()},
                sacks={k: dict(name=v['name'], inputs=v['inputs'], price=v['price']) for k, v in SACKS.items()})


async def projection(unit, farm, account_id, now):
    if not available(unit):
        return None
    out = dict(rules=rules(), unlocked=full_level(farm['xp']) >= COOP_LEVEL, coop=None, invites=[])
    mirror = farm.get('cooperative')
    if not mirror:
        if out['unlocked']:
            out['invites'] = await _invited(unit, farm['id'])
        return out
    st = await _load(unit, mirror['id'], lock=False)
    if st is None:
        return out
    sync(st, now)                     # a read-only view: the row itself moves on the members' commands and visits
    day = moscow_day(now)
    shares = share_values(st, day)
    total = sum(shares.values()) or 1
    _roll_orders(st, day)
    out['coop'] = dict(
        id=st['id'], name=st['name'], treasury=st['treasury'],
        members=[dict(farm=f, name=m.get('name') or 'Ферма', calling=m.get('calling'), me=f == farm['id'],
                      share=round(100 * shares.get(f, 0) / total)) for f, m in sorted(st['members'].items(), key=lambda x: x[1].get('joined_at', 0))],
        residents_share=round(100 * shares.get('residents', 0) / total),
        my_share=own_share(st, farm['id'], day),
        invites=list(st['invites']),
        build={b: dict(coins=st['build'][b]['coins'], goods=st['build'][b]['goods'], built=built(st, b), stage=stage(st, b),
                       progress=round(progress(st, b), 4)) for b in BUILDINGS},
        barn=st['barn'], sacks=st['sacks'], lines=st['lines'], truck=st['truck'], truck_cap=truck_cap(st),
        batch_seconds=batch_seconds(st),
        orders=[dict(o, taken=o['id'] in st['orders']['taken']) for o in orders(st, day)],
        bonuses=sorted(c for c in callings_of(st) if c in BONUS),
        log=list(reversed(st['log'])))
    return out


def validate(farm):
    m = farm.get('cooperative')
    if m is None:
        return
    need(type(m) is dict and set(m) == {'id'} and isinstance(m['id'], str), 'invalid_coop', 'Некорректная запись кооператива.', 500)
