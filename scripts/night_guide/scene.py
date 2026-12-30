"""The training case of the guide «Как играть»: the real client of «Ночной город» with an invented party.

Nothing here comes from the texts of a real case: people play those, and a guide must not give anything away. Rooms, faces and
things are drawn by the public art pack of the world, taken from the running site.
"""
from __future__ import annotations

import json
import pathlib
import sys
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from domain.night_case_state import STEADY, rules_snapshot
from domain.night_case_time import calendar_of

SITE = 'https://quiz.mr-lizard.ru'
HOST = 'https://guide.local'
PACK = '4ee9aee8bc6a3c8ad50a200ad42379a037f11384fc1da87b4a8ec02c4716e52b'
ME = '00000000-0000-4000-8000-000000000001'
NOW = '2026-12-01T17:05:00Z'
CACHE: dict[str, tuple[bytes, str]] = {}

ART = {'manifest_sha256': PACK, 'manifest_url': f'/app/night/packs/{PACK}/assets.json'}
LOOKS = {'investigator': ('Следователь из города', 'm'), 'maid': ('Горничная', 'f'), 'gardener': ('Садовник', 'm'), 'cook': ('Повар', 'm'),
         'niece_artist': ('Племянница-художница', 'f'), 'butler': ('Дворецкий', 'm'), 'housekeeper': ('Экономка', 'f'), 'watchman': ('Сторож', 'm')}
NAMES = {'investigator': 'Карл Рейн', 'maid': 'Анна Лис', 'gardener': 'Пётр Ильич Дубов', 'cook': 'Фёдор Кузьмич Паров', 'niece_artist': 'Вера Лис',
         'butler': 'Степан Львович Гром', 'housekeeper': 'Марфа Павловна Тихая', 'watchman': 'Илмари Ветров'}
FORMS = {'watchman': {'gen': 'Сторожа', 'dat': 'Сторожу', 'acc': 'Сторожа'}}
SEATS = [(ME, 'investigator', 'Ты'), ('a1', 'maid', 'Маша'), ('a2', 'cook', 'Олег'), ('a3', 'niece_artist', 'Света')]


def look(who):
    title, gender = LOOKS[who]
    return {'title': title, 'name': NAMES[who], 'title_forms': FORMS.get(who, {}), 'gender': gender, 'art': {'asset_id': f'manor_char_{who}', 'alt': title}}


def thing(key, title, words, art, kind='proof'):
    return {'observation_id': key, 'kind': kind, 'title': title, 'body': {'text': words}, 'art': {'asset_id': art, 'alt': title}}


CALENDAR = thing('calendar', 'Старый календарь', 'Карманный календарь с пометками от руки. Почерк мелкий, с наклоном.', 'manor_item_owner_calendar')
LETTER = thing('letter', 'Письмо без подписи', 'Две строки и ни одного имени. Чья рука, по одному листу не сказать.', 'manor_item_owner_letter')
KEY = thing('key', 'Ключ с биркой', 'Маленький ключ. Надпись на бирке стёрлась.', 'manor_item_service_key')
RUMOUR = thing('rumour', 'Слова сторожа', '«Кто-то ходил по саду ночью. Лица не видел».', 'manor_char_watchman', 'claim')


def act(key, label):
    return {'kind': 'choice', 'label': label, 'quote': {'kind': 'act', 'params': {'action_id': key}, 'selection_id': 's' + key, 'cost': 1}}


def move(room, label):
    return {'kind': 'choice', 'label': label, 'quote': {'kind': 'move', 'params': {'location': room}, 'selection_id': 'm' + room, 'cost': 0}}


def board(*things):
    owners = ['a1', 'a3', 'a2']
    return [{'id': f'b{i}', 'owner_account_id': owners[i % 3], 'kind': 'proof' if row['kind'] == 'proof' else 'testimony', 'observation_id': row['observation_id'], 'observation': row}
            for i, row in enumerate(things)]


# The invented house stands as the real one is drawn: (id, name, words, cell on the map, neighbours, what waits there).
HOUSE = [
    ('library', 'Библиотека', 'Полки до потолка, кресло у камина и стол, заваленный бумагами.', [1, 3, 1, 1], ['main_hall'], {'look': ['Осмотреть стол', 'Осмотреть полку']}),
    ('main_hall', 'Главный зал', 'Часы и лестница.', [2, 2, 1, 2], ['library', 'kitchen_wing', 'winter_garden', 'servants_quarters', 'tower_room'],
     {'look': ['Осмотреть часы', 'Осмотреть вешалку', 'Заглянуть под лестницу']}),
    ('winter_garden', 'Зимний сад', 'Пальмы за стеклом.', [3, 2, 1, 1], ['main_hall', 'boathouse'], {'look': ['Осмотреть кадку'], 'match': 1}),
    ('kitchen_wing', 'Кухня', 'Пахнет хлебом.', [2, 4, 1, 1], ['main_hall', 'cellar'], {'look': ['Осмотреть буфет', 'Осмотреть плиту']}),
    ('servants_quarters', 'Комнаты прислуги', 'Узкий коридор.', [1, 2, 1, 1], ['main_hall'], {'goal': ['Прочитать письмо у окна']}),
    ('boathouse', 'Лодочный домик', 'Вёсла и лёд.', [3, 3, 1, 1], ['winter_garden'], {'look': ['Осмотреть лодку']}),
    ('cellar', 'Погреб', 'Бочки.', [1, 4, 1, 1], ['kitchen_wing'], {}),
    ('tower_room', 'Бельведер', 'Круглая комната.', [2, 1, 1, 1], ['main_hall'], None)]


def house(at, **more):
    """The map as the server tells it to one who stands in ``at``; a room with None behind it is locked. ``more`` — other deeds by room."""
    rooms, ways, queue = {row[0]: row for row in HOUSE}, {at: []}, [at]
    for room in queue:
        for door in rooms[room][4]:
            if door not in ways and rooms[door][5] is not None:
                ways[door] = [*ways[room], door]
                queue.append(door)
    return [{'id': key, 'cell': cell, 'way': ways.get(key), 'look': [], 'goal': [], 'match': 0, **(waits or {}), **more.get(key, {})}
            for key, _name, _words, cell, _doors, waits in HOUSE]


RULES = rules_snapshot('Europe/Moscow', STEADY)
OPENED = ['2026-11-30T16:00:00Z', '2026-12-01T06:00:00Z', '2026-12-01T10:00:00Z', '2026-12-01T16:00:00Z', '2026-12-02T06:00:00Z', '2026-12-02T10:00:00Z', '2026-12-02T16:00:00Z',
          '2026-12-03T06:00:00Z', '2026-12-03T10:00:00Z', '2026-12-03T16:00:00Z', '2026-12-04T06:00:00Z', '2026-12-04T10:00:00Z', '2026-12-04T16:00:00Z', '2026-12-05T06:00:00Z']


def calendar(clock):
    """The days of the case as the server counts them, with new actions three times a day."""
    now = clock['window_idx']
    windows = [{'kind': 'window', 'payload': {'window_idx': i + 1, 'opened_at': at}} for i, at in enumerate(OPENED[:now])]
    closes = clock.get('closes_at') or (OPENED[now] if now < len(OPENED) else None)
    return calendar_of({'clock': {'window_idx': now, 'closes_at': closes, 'timezone': 'Europe/Moscow'}, 'public': {'chronicle': windows}}, RULES)


def party(**changes):
    """The view of the player as the server gives it."""
    view = {
        'game_id': 'game', 'mode': 'night_case', 'server_now': NOW, 'runtime_status': 'running',
        'public': {
            'world': 'manor_lake', 'art': ART, 'chronicle': [], 'observations': [], 'board': board(LETTER, RUMOUR, CALENDAR), 'npcs': [
                {'character_id': who, 'status': 'active'} for who in ('housekeeper', 'watchman', 'butler')],
            'clock': {'window_idx': 4, 'window_seq': 4, 'phase': 'investigation', 'timezone': 'Europe/Moscow',
                      'opened_at': '2026-12-01T16:00:00Z', 'closes_at': '2026-12-02T06:00:00Z'},
            'locations': [{'id': key, 'name': name, 'body': {'text': words}, 'connects': doors, 'art': {'asset_id': f'manor_loc_{key}'}}
                          for key, name, words, _cell, doors, _waits in HOUSE],
            'players': [{'account_id': a, 'character_id': c, 'name': n, 'status': 'active'} for a, c, n in SEATS],
            'looks': {who: look(who) for who in LOOKS}},
        'self': {
            'account_id': ME, 'actor_seq': 1, 'status': 'active', 'location': 'library', 'character_id': 'investigator', 'ap': 3, 'faction': 'investigation',
            'role': {'title': 'Следователь из города', 'name': NAMES['investigator'], 'gender': 'm', 'age': 40, 'art': {'asset_id': 'manor_char_investigator'},
                     'bio': {'text': 'Приехал по письму и задаёт вопросы, на которые в доме не любят отвечать.'}},
            'secrets': [{'text': 'Ты приехал раньше, чем всем сказал.'}],
            'goal': {'body': {'text': 'Узнай, кто написал письмо без подписи.'}, 'criteria': {'text': 'Письмо сличено с почерком автора.'}},
            'observations': [KEY], 'communication': {'remaining': 4}, 'matches': {'rooms': [], 'here': []}, 'traces': [], 'joined_window': 1, 'house': house('library'),
            'nearby': [{'character_id': 'maid', 'controller': 'player', 'account_id': 'a1'}],
            'task': {'question': 'Кто написал письмо без подписи?', 'text': 'Осмотри стол в библиотеке: бумаги на нём кто-то перебирал.', 'action_id': 'desk',
                     'label': 'Осмотреть стол', 'location': 'library', 'place': 'Библиотека', 'state': 'open'}},
        'menu': [act('desk', 'Осмотреть стол'), act('shelf', 'Осмотреть полку'),
                 {'kind': 'form', 'command_kind': 'say', 'channel': 'square', 'label': 'Всем'},
                 {'kind': 'form', 'command_kind': 'pin', 'label': 'Показать столу'},
                 {'kind': 'choice', 'label': 'Показать', 'quote': {'kind': 'pin', 'params': {'observation_id': 'key'}, 'selection_id': 'pin', 'cost': 0}},
                 move('main_hall', 'Главный зал')]}
    for path, value in changes.items():
        spot = view
        *way, last = path.split('__')
        for step in way:
            spot = spot[step]
        spot[last] = value
    view['calendar'] = calendar(view['public']['clock'])
    return view


def lobby():
    who = lambda key, name, age: {'id': key, 'title': LOOKS[key][0], 'multiple': False, 'looks': [
        {'id': 'base', 'gender': LOOKS[key][1], 'age': age, 'title': LOOKS[key][0], 'name': name, 'art': {'asset_id': f'manor_char_{key}', 'alt': LOOKS[key][0]}}]}
    return {'game_id': 'game', 'mode': 'night_case', 'server_now': NOW, 'runtime_status': 'ok', 'public': {'world': 'manor_lake', 'style_pack': None, 'art': ART},
            'lobby': {'lobby_revision': 1, 'seating': 'open', 'case': {'title': 'Учебное дело'}, 'timezone': 'Europe/Moscow', 'windows': {'slots': list(RULES.slots), 'count': 14},
                      'allowed_counts': list(range(3, 13)), 'can_start': False, 'self_seat': '1', 'self': {'name': 'Ты', 'address_form': 'm', 'ready': False},
                      'seats': [{'seat': '1', 'name': 'Ты', 'ready': False, 'character_id': None, 'look_id': None}, {'seat': '2', 'name': 'Маша', 'ready': True, 'character_id': 'maid', 'look_id': None},
                                {'seat': '3', 'name': 'Олег', 'ready': True, 'character_id': 'cook', 'look_id': None}],
                      'heroes': [who('investigator', 'Карл', 40), who('maid', 'Анна', 22), who('cook', 'Фёдор', 51), who('niece_artist', 'Вера', 27)],
                      'npc_heroes': [{'id': key, 'title': LOOKS[key][0], 'art': {'asset_id': f'manor_char_{key}'}} for key in ('housekeeper', 'watchman')]}}


def line(key, who, words, voice='player', minute=1, mine=False):
    return {'id': key, 'voice': voice, 'character_id': who, 'to': 'all', 'reply_to': None, 'window_idx': 4, 'at': f'2026-12-01T17:0{minute}:00Z', 'mine': mine,
            'state': 'said', 'text': words, 'shown': None, 'act': False, 'offers': [], 'note': None}


TALK = [line('l1', None, 'Письмо без подписи лежит на столе, и никто не признаёт свою руку. Кто осмотрит стол в библиотеке, а кто спросит экономку?', 'host', 1),
        line('l2', 'investigator', 'Экономка, кто был в библиотеке вечером?', minute=2, mine=True),
        line('l3', 'housekeeper', 'Я в чужие дела нос не сую, голубчик. Но свечу там жгли до полуночи.', 'hero', 2)]


VOTE = {'kind': 'form', 'entry_id': 'vote', 'label': 'vote', 'command_kind': 'vote', 'cost': 0, 'subject_ids': [], 'board_ids': ['b0', 'b1'], 'hearing_id': 'h1'}


def talk(lines=TALK):
    return {'enabled': True, 'changed': True, 'rev': str(len(lines)), 'voices': ['housekeeper', 'watchman', 'butler'], 'people': ['maid', 'cook', 'niece_artist'],
            'can_write': True, 'lines': lines, 'older': False}


STYLES = ('shell/qw-tokens.css', 'shell/qw-shell.css', 'styles.css', 'night-city.css', 'night-case.css')
SCRIPTS = ('shell/qw-shell.js', 'night-city-kit.js', 'night-guide.js', 'night-host.js', 'night-case-ui.js')
PAGE = ('<!doctype html><html lang=ru><meta charset=utf-8><meta name=viewport content="width=device-width,viewport-fit=cover">'
        + ''.join(f'<link rel=stylesheet href=/app/{name}>' for name in STYLES) + '<body><div class=shell><main id=content></main></div>'
        + ''.join(f'<script src=/app/{name}></script>' for name in SCRIPTS))
# The party lives in the page: a deed of the film changes ``window.party`` and the client reads it anew.
OPEN = '''([party, talk, me, room]) => { Object.assign(window, {party, talk});
  window.NightCase.open({host: document.getElementById('content'), target: room ? {roomId: 'room'} : null, identity: 'guest', isCurrent: () => true, revealRole: Boolean(party?.reveal),
    bootstrap: {enabled: true, viewer_account_id: me, capabilities: {ai_narrator: true, free_intent: false}, cases: [{id: 'training', title: 'Учебное дело', world: 'manor_lake'}]},
    request: async (url, init) => { if (init?.method && init.method !== 'GET') return window.act ? window.act(url, init) : {receipt: {accepted: true}};
      if (url.includes('/talk')) return window.talk; if (url.endsWith('/ai')) return {status: 'ai', epoch: 1, own_words: false}; if (url.includes('/current')) return {game_id: 'game'};
      if (url.includes('/view')) return window.party; if (url.includes('/history?')) return {items: window.party.history?.[new URL(url, location).searchParams.get('stream')] || [], next_cursor: null}; if (url.includes('/rooms/room')) return {id: 'room', title: 'Наша компания', role: 'owner'};
      if (url.includes('assets.json')) return (await fetch(url)).json(); return {items: []}; }}); }'''


def serve(route):
    path = route.request.url.removeprefix(HOST).split('?')[0]
    if path == '/':
        return route.fulfill(body=PAGE, content_type='text/html')
    if path.startswith('/app/night/'):
        if path not in CACHE:
            try:
                with urllib.request.urlopen(SITE + path, timeout=30) as answer:
                    CACHE[path] = answer.read(), answer.headers['content-type']
            except OSError:
                return route.fulfill(status=404, body='')
        body, kind = CACHE[path]
        return route.fulfill(body=body, content_type=kind)
    client = ROOT / 'web'
    file = client / path.removeprefix('/app/') if path.startswith('/app/shell/') else client / 'mini_client' / path.removeprefix('/app/')
    return route.fulfill(path=str(file)) if file.is_file() else route.fulfill(status=404, body='')


def start(browser, view, lines=None, *, size=(390, 844), scale=2, room=True, **context):
    page = browser.new_context(viewport={'width': size[0], 'height': size[1]}, device_scale_factor=scale, locale='ru-RU', timezone_id='Europe/Moscow', **context).new_page()
    page.errors = []
    page.on('pageerror', lambda error: page.errors.append(str(error)))
    page.route('**/*', serve)
    page.goto(HOST + '/')
    page.evaluate(OPEN, [json.loads(json.dumps(view)), lines or talk(), ME, room])
    page.wait_for_timeout(2200)
    return page


def tab(page, name):
    page.locator('.ncase-tabs button', has_text=name).first.click()
    page.wait_for_timeout(500)