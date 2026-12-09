"""Far expeditions: rare finds, the dyer's notes and the neighbours' «Южный караван» (FARM_DYEWORKS_AND_ENDGAME.md §3.3, §3.5).

An expedition is a trip of kind ``expedition`` (``catalog.ROUTES``): it shares the two trip places with the forest and the lake,
starts with ``start_trip`` and ends with ``collect_trip`` like any trip; a guide shortens it, going alone gives the «Переход»
minigame (``trip_games``, kind ``trek``). This module adds what only expeditions have.

Finds (``on_collect``). Rolls come from sha256 of the farm and the trip, so a retry of the same command cannot reroll:
  * the dyer's notes («Записки красильщика»): the next note in order, with a chance of ``NOTE_STEP`` permille per expedition
    since the last note (``dry`` + 1), so the ``NOTE_PITY``-th dry expedition always brings one; four notes in all. A note is a
    sheet with a verse, bound to the farm and shown only in the expedition journal: no item, no hint where the answer is;
  * a rare find of the route (``route['rare']``, an item that can be sold): ``RARE_BASE`` permille, + up to ``RARE_PLAY`` for a
    played «Переход» (score / 1000).
  Aborted expeditions find nothing (``undo.abort_trip`` never calls ``on_collect``).

Farm state ``farm['expeditions'] = {trips: {route: n}, dry, notes: [stage], finds: {item: n}}`` (absent in older saves).

«Южный караван» (route ``joint``): never alone. Two neighbours, each pays half of the provisions and the fee, each gets half of
the haul in his own trip. ``caravan_invite {}`` (target: the neighbour's farm) takes the inviter's half at once and writes the
invitation to both farms; ``caravan_join {}`` (target: the inviter's farm) takes the guest's half and starts a trip on both farms
in one transaction; ``caravan_cancel {}`` (target: the partner's farm) withdraws or declines and returns the inviter's half. An
invitation that nobody answers in ``INVITE_SECONDS`` lapses on the next settle of each farm on its own (the inviter gets his
half back). A caravan trip is led by the caravan master: it never takes the player's own place, only one of the two trip places.
"""
from copy import deepcopy
from hashlib import sha256

from .catalog import ITEMS, ROUTES, level
from .domain import need, inventory, pay, event

KEY = 'expeditions'
CARAVAN = 'caravan_invite'
SOCIAL_SCHEMAS = {'caravan_invite': set(), 'caravan_join': set(), 'caravan_cancel': set()}
NOTE_STEP = 250                  # permille per expedition since the last note: the 4th dry expedition always brings one
NOTE_PITY = 1000 // NOTE_STEP
RARE_BASE, RARE_PLAY = 120, 80   # permille
INVITE_SECONDS = 24 * 3600
# The verses are the stage briefs of the Alchemy expedition «Записки красильщика» (minigames/alchemia-1.0/data.json,
# campaign ``paths_camp_dyers``); tests keep both copies equal.
NOTES = (
    ('dyers_1', 'Записка первая. Замок для цвета',
     'Гончарный ком и едкий сок\nСведи, чтоб вышла соль-замок:\nОна без цвета, но крепка —\nУдержит краску на века.'),
    ('dyers_2', 'Записка вторая. Синий на ветру',
     'Наряд ветвей в кадушке скрыт,\nНезримый рой над ним кипит.\nТкань выйдет жёлтой поутру,\nНо станет синей на ветру.'),
    ('dyers_3', 'Записка третья. Красный под землёй',
     'Ищи не ветви, а опоры,\nЧто прячет кустик под землёй.\nСмешай с тем, чем творят узоры, —\nИ алый вспыхнет, как живой.'),
    ('dyers_4', 'Записка четвёртая. Нити полудня',
     'Лиловый венчик расцветает,\nА в нём три нити — рыжий мёд.\nДобавь, что в небе днём сияет, —\nИ полдень на холсте взойдёт.'),
)
NOTE_IDS = tuple(n[0] for n in NOTES)


def expedition_routes():
    return {k: r for k, r in ROUTES.items() if r['kind'] == 'expedition'}


def blank():
    return dict(trips={}, dry=0, notes=[], finds={})


def state(farm):
    return farm.setdefault(KEY, blank())


def roll(farm, trip, label):
    """0..999 from the farm, the trip and a label: the same trip always rolls the same."""
    return int.from_bytes(sha256(f'{farm["id"]}:{trip["id"]}:{label}'.encode()).digest()[:4], 'big') % 1000


def rare_chance(trip):
    game = trip.get('game') or {}
    played = game.get('score', 0) if game.get('state') == 'done' else 0
    return RARE_BASE + RARE_PLAY * played // 1000


def on_collect(farm, trip, now):
    """Count the expedition, roll the note and the rare find. Returns a sentence for the event and the notice."""
    st = state(farm)
    route = ROUTES[trip['route']]
    st['trips'][route['id']] = st['trips'].get(route['id'], 0) + 1
    text = ''
    if len(st['notes']) < len(NOTES):
        if roll(farm, trip, 'note') < NOTE_STEP * (st['dry'] + 1):
            note = NOTES[len(st['notes'])]
            st['notes'].append(note[0])
            st['dry'] = 0
            text += f' В дорожной сумке — потрёпанный лист: «{note[1]}». Он ждёт в журнале экспедиций.'
        else:
            st['dry'] += 1
    rare = route['rare']
    if roll(farm, trip, 'rare') < rare_chance(trip):
        inventory(farm, {rare: 1})
        st['finds'][rare] = st['finds'].get(rare, 0) + 1
        text += f' Редкая находка: {ITEMS[rare]["name"]}!'
    return text


def public(farm, now):
    """Owner view: counters, the finds and only the notes already found (title and verse)."""
    st = farm.get(KEY) or blank()
    found = set(st['notes'])
    invite = farm.get(CARAVAN)
    return dict(trips=dict(st['trips']), finds=dict(st['finds']), total=sum(st['trips'].values()),
                notes=[dict(id=i, title=t, text=x) for i, t, x in NOTES if i in found],
                caravan=deepcopy(invite) if invite and invite['expires_at'] > now else None)


def merge(main, secondary):
    """Account merge: counters and finds add up, the notes are the union in note order (the longer pity wins)."""
    a, b = main.get(KEY), secondary.get(KEY)
    if not b:
        return
    a = deepcopy(a or blank())
    for k, v in b['trips'].items():
        a['trips'][k] = a['trips'].get(k, 0) + v
    for k, v in b['finds'].items():
        a['finds'][k] = a['finds'].get(k, 0) + v
    notes = set(a['notes']) | set(b['notes'])
    a['notes'] = [n for n in NOTE_IDS if n in notes]
    a['dry'] = max(a['dry'], b['dry']) if len(a['notes']) < len(NOTES) else 0
    main[KEY] = a


def validate(farm):
    st = farm.get(KEY)
    if st is not None:
        routes = expedition_routes()
        need(isinstance(st, dict) and set(st) == set(blank()) and isinstance(st['trips'], dict) and isinstance(st['finds'], dict)
             and all(k in routes and type(v) is int and v >= 0 for k, v in st['trips'].items())
             and all(k in ITEMS and ITEMS[k]['kind'] == 'find' and type(v) is int and v >= 0 for k, v in st['finds'].items())
             and type(st['dry']) is int and 0 <= st['dry'] < NOTE_PITY
             and isinstance(st['notes'], list) and st['notes'] == list(NOTE_IDS[:len(st['notes'])]),
             'invalid_state', 'Повреждён журнал экспедиций.', 500)
    invite = farm.get(CARAVAN)
    if invite is not None:
        need(isinstance(invite, dict) and invite.get('role') in {'lead', 'guest'} and isinstance(invite.get('partner'), str)
             and isinstance(invite.get('id'), str) and type(invite.get('expires_at')) is int
             and (invite['role'] == 'guest' or isinstance(invite.get('taken'), dict)),
             'invalid_state', 'Повреждено приглашение в караван.', 500)


# ---------------------------------------------------------------------------------------------------- «Южный караван»
def caravan_route():
    return next(r for r in ROUTES.values() if r.get('joint'))


def half(route):
    return dict(coins=route['cost'] // 2, items={k: q // 2 for k, q in route['inputs'].items()},
                outputs={k: q // 2 for k, q in route['outputs'].items()})


def _refund(farm, invite):
    from .undo import restore_gift
    taken = invite['taken']
    farm['coins'] += taken['coins']
    restore_gift(farm, taken.get('gift', 0), taken['coins'])
    inventory(farm, taken['items'])


def settle(farm, now):
    """A lapsed invitation: the inviter gets his half back; each farm cleans its own copy on its own settle."""
    invite = farm.get(CARAVAN)
    if invite and invite['expires_at'] <= now:
        farm.pop(CARAVAN)
        if invite['role'] == 'lead':
            _refund(farm, invite)
            event(farm, now, f'«Южный караван»: приглашение для соседа ({invite["partner_name"]}) истекло без ответа. Провиант и плата вернулись на склад.',
                  'caravan_cancel')


def _neighbours(me, other):
    need(me['id'] != other['id'], 'own_farm', 'Для каравана нужен сосед.', 422)
    need(other['id'] not in me['blocked'] and me['id'] not in other['blocked']
         and me['neighbors'].get(other['id'], {}).get('status') == 'accepted'
         and other['neighbors'].get(me['id'], {}).get('status') == 'accepted',
         'not_neighbor', 'В караван ходят только с соседом.', 403)


def _free_place(farm, who):
    need(len(farm['trips']) < 2, 'trip_limit', f'{who}: заняты оба места для поездок.')


def _invite_of(farm, role, partner, cid=None):
    invite = farm.get(CARAVAN)
    return invite if (invite and invite['role'] == role and invite['partner'] == partner and (cid is None or invite['id'] == cid)) else None


def apply_social(me, other, kind, data, now, command_id, speed=1):
    from .expansion import new_trip
    route = caravan_route()
    _neighbours(me, other)
    part = half(route)
    if kind == 'caravan_invite':
        for farm, who in ((me, 'Тебе'), (other, 'Соседу')):
            need(level(farm['xp']) >= route['level'], 'locked', f'{who} нужен {route["level"]} уровень для «{route["name"]}».')
        need(not me.get(CARAVAN), 'caravan_pending', 'Ты уже ждёшь ответа по каравану. Сначала отмени прежнее приглашение.')
        need(not other.get(CARAVAN), 'caravan_busy', f'{other["name"]} уже собирается в караван с кем-то другим.')
        need(not any(t['route'] == route['id'] for t in me['trips']), 'caravan_active', 'Ты уже в пути с караваном.')
        inventory(me, part['items'], -1)
        gift = pay(me, part['coins'])
        until = now + INVITE_SECONDS
        me[CARAVAN] = dict(id=command_id, role='lead', partner=other['id'], partner_name=other['name'], created_at=now,
                           expires_at=until, taken=dict(coins=part['coins'], gift=gift, items=part['items']))
        other[CARAVAN] = dict(id=command_id, role='guest', partner=me['id'], partner_name=me['name'], created_at=now, expires_at=until)
        event(other, now, f'{me["name"]} зовёт тебя в «{route["name"]}»: провиант пополам. Ответь на экране экспедиций.', 'caravan_invite')
        return f'Приглашение отправлено: {other["name"]}. Твоя половина провианта и платы уже в обозе; ответ ждём сутки.'
    if kind == 'caravan_cancel':
        mine = me.get(CARAVAN)
        need(mine and mine['partner'] == other['id'], 'no_caravan', 'Приглашения в караван нет.')
        theirs = _invite_of(other, 'guest' if mine['role'] == 'lead' else 'lead', me['id'], mine['id'])
        me.pop(CARAVAN)
        if theirs:
            other.pop(CARAVAN)
        lead = me if mine['role'] == 'lead' else other if theirs else None
        if lead is not None:
            _refund(lead, mine if lead is me else theirs)
        if mine['role'] == 'lead':
            if theirs:
                event(other, now, f'«{route["name"]}»: {me["name"]} отменяет поход.', 'caravan_cancel')
            return 'Приглашение в караван отменено. Провиант и плата вернулись на склад.'
        if theirs:
            event(other, now, f'«{route["name"]}»: {me["name"]} не сможет пойти. Провиант и плата вернулись на склад.', 'caravan_cancel')
        return 'Караван отменён: в этот раз без тебя.'
    assert kind == 'caravan_join'
    mine = _invite_of(me, 'guest', other['id'])
    need(mine is not None and mine['expires_at'] > now, 'no_caravan', 'Приглашения в караван нет или оно уже истекло.')
    lead = _invite_of(other, 'lead', me['id'], mine['id'])
    need(lead is not None and lead['expires_at'] > now, 'no_caravan', 'Сосед уже отменил приглашение.')
    need(level(me['xp']) >= route['level'], 'locked', f'«{route["name"]}» открывается с {route["level"]} уровня.')
    _free_place(me, 'У тебя')
    _free_place(other, f'У соседа ({other["name"]})')
    inventory(me, part['items'], -1)
    gift = pay(me, part['coins'])
    me.pop(CARAVAN)
    other.pop(CARAVAN)
    for farm, mate, taken in ((me, other, dict(coins=part['coins'], gift=gift, items=part['items'])),
                              (other, me, deepcopy(lead['taken']))):
        trip = new_trip(farm, route, '', command_id, now, speed, part['outputs'], taken)
        trip.update(partner=mate['id'], partner_name=mate['name'])
        farm['trips'].append(trip)
        farm['trip_seq'] += 1
    event(other, now, f'«{route["name"]}» выступил в путь: {me["name"]} идёт с тобой. Половина добычи — твоя.', 'caravan_join')
    return f'«{route["name"]}» выступил в путь вместе с соседом ({other["name"]}). Можно закрыть игру: добыча не пропадёт.'

