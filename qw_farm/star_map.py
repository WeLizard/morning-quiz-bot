"""«Карта звездочёта»: the story of the far lands (FARM_DYEWORKS_AND_ENDGAME.md §4а.9, part 4).

The old hedgehog Аверьян of the observatory went through all eight lands after the star that falls and does not go out.
In every land he drew a sheet of the map and left it with the resident. Each resident tells four chapters, only while the
player's camp on the land is finished (``land_guides`` camp 2):

1. the first expedition to the land that comes back after the camp;
2. a work on the land played by the player himself with ×1,3 or more (``q >= GOOD_Q``); «Вьюк на двоих» counts when the
   load came through whole (the players made moves and nothing cracked);
3. the resident's order delivered after chapter 2;
4. friendship «Друг» (``FRIEND`` reputation points): the sheet of the map and a keepsake for the farm.

A chapter becomes available (``ch``) by its trigger and is read (``read``) by the command ``star_read {land}``; reading
chapter 4 gives the sheet and the keepsake. With all eight sheets Луня tells the finale (``star_read {land: 'finale'}``):
the globe for the farm and the fog beyond the mountains lifts. No coins or XP: the story itself is the reward.

Farm state ``farm['star_map'] = {lands: {land: {ch: 0..4, read: 0..ch}}, finale: bool}`` — absent in older saves.
"""
from .catalog import ROUTES, KEEPSAKE_DECOR
from .domain import need
from .land_games import PACK_MOVES
from . import land_guides

KEY = 'star_map'
SCHEMAS = {'star_read': {'land'}}
CHAPTERS = 4
GOOD_Q = 1300           # ×1,3 of the autopilot
FRIEND = 10             # reputation points of «Друг» (catalog.REP_POINTS[3])
FINALE = 'finale'


# land -> its four chapters
STORY = {
    'flood_meadows': ((
        '«Ёж в шляпе с полями? Был такой. Сидел на моём бугре ночами и считал звёзды вслух — сбивал меня со счёта прутьев. '
        'Звал себя Аверьяном, звездочётом со старой обсерватории».',
        '«Крепко плетёшь. Аверьян тоже пробовал — у него вышла не корзина, а сетка. Сказал, что ею удобно ловить созвездия. '
        'Висит у меня в шалаше, вся в узлах».',
        '«Он ел мой хлеб и спрашивал, куда течёт река. Я сказала: к морю. А он: "Вода знает дорогу, а звезда — нет. '
        'Значит, дорогу ей найду я"».',
        '«Перед уходом он оставил свёрток: "Отдай тому, кто придёт сюда не на один день". Ты, похоже, пришёл не на один. '
        'Держи лист. И корзину в придачу — с ней по лугу ходить веселее».')),
    'steppe_kurgan': ((
        '«Колючий, в шляпе, с трубой? Полночи сидел на вершине кургана. Я свистел — он не уходил. Пришлось познакомиться».',
        '«Ты вынул корень целиком. А Аверьян здесь выкопал камень с дыркой, посмотрел сквозь неё на небо и сказал, что это '
        'лучший телескоп в степи. Камень так и лежит у норы».',
        '«Он говорил, что раз в год одна звезда падает и не гаснет. "Куда-то же она падает, Байбак. Кто-то должен проверить". '
        'Я бы не пошёл: ветер».',
        '«Курган хранит то, что ему доверили. Аверьян доверил лист — для того, с кем я разговорюсь. Разговорились же. '
        'И бабу каменную возьми, маленькую. От ветра помогает».')),
    'stone_quarry': ((
        '«Заходил звездочёт. Просил вытесать ему ровную плиту, чтобы небо мерить. Я вытесал. Он на ней потом и спал».',
        '«Ровно колешь. А вот этот скол видишь? Аверьян бил сам — косо, поперёк жилы. Зато на сколе вышла звезда, пять лучей '
        'как по линейке. Сказал, это знак, что он на верном пути».',
        '«Он мерил шагами, сколько до гор, и всё записывал. Зачем, спрашиваю. "Карта без расстояний — просто картинка". '
        'С тех пор и я камень меряю дважды».',
        '«Лист он положил под плиту: "Найдёт тот, кому ты сам покажешь". Показываю. И межевой камень бери — тот, со звездой».')),
    'south_caravan': ((
        '«Мы шли с востока, он — на восток. Попросился до колодца, ехал на тюках и всю дорогу не спал: смотрел, как звёзды '
        'встают над песком».',
        '«Хорошо довезли. Аверьян за дорогу выучил караванный узел и тут же завязал им свою трубу, чтобы не потерять. '
        'Развязывали всем караваном».',
        '«Старые погонщики звали падающую звезду Путеводной. Кто дойдёт туда, где она лежит, больше никогда не заблудится. '
        'Он слушал и кивал, как будто уже знал».',
        '«Караванщик держит слово, даже если ждать годами. Вот его лист. И кумган возьми — у колодца без него никуда».')),
    'sea_coast': ((
        '«Он просил погасить маяк на часок: свет мешал звёздам. Я не погасил — корабли же. Он не обиделся и смотрел '
        'из-за маяка, с подветренной стороны».',
        '«Хороший улов. Аверьян однажды вытащил сетью бутылку, а в ней — карту моря, без единой звезды. Долго смеялся '
        'и дорисовал звёзды сам».',
        '«Спросил, видно ли с маяка, куда падают звёзды. В море, говорю. Он покачал головой: "Не в море. Дальше". '
        'Я с тех пор смотрю дальше».',
        '«Смотритель отвечает за то, что ему оставили. Вот лист — в бутылке, как он любил. И якорь забирай: мне он уже '
        'ничего не держит, а у тебя постоит».')),
    'mountain_pasture': ((
        '«Ёж залез на самый высокий уступ, куда и мои козы не ходят. Сказал, что оттуда небо ближе на целый рог».',
        '«Стадо целое — молодец. А Аверьяна однажды стадо провело само: заблудился в тумане, и яки довели его до шалаша. '
        'Он записал, что у яков внутри компас».',
        '«Он оставил мне дело: в ночь звездопада смотреть, где гаснут звёзды. Смотрю. Все гаснут над горами. Кроме одной — '
        'та уходит за перевал».',
        '«Пастух отдаёт то, что берёг, когда видит, что стадо в надёжных руках. Вот лист. И колокольчик вожака — '
        'по нему тебя найдёт любой як».')),
    'north_taiga': ((
        '«Ночевал у меня в дупле. Места занял — как три зимних запаса. Но рассказывал так, что я ему всё простил».',
        '«Метко бьёшь. А он кидал шишки в небо: проверял, где кончается тайга и начинается небо. Ни одна не долетела. '
        'Записал: "Небо выше шишек"».',
        '«Спрашивал, есть ли за тайгой дорога. Звериная тропа, говорю, до перевала, а дальше не знаю. "Вот и узнаю", — '
        'сказал он».',
        '«Я прячу запасы, а не секреты. Лист лежал между орехами — держи. И туесок кедровый: в нём хорошо хранить то, '
        'что дорого».')),
    'old_observatory': ((
        '«Ты знаешь моего учителя? Аверьян ушёл три года назад и сказал: "Жди, когда придёт тот, кто соберёт карту". '
        'Я ждала. Ты пришёл».',
        '«Ты нашёл созвездие быстрее меня! Учитель так же смотрел на небо — будто книгу читал. А я пока по слогам».',
        '«Он оставил записку: "Восемь листов — восемь земель. Один у Луни, семь у тех, кто меня приютил". Свой лист я отдам, '
        'когда мы подружимся».',
        '«Мы подружились. Вот мой лист — купол и звёзды над ним. Учитель говорил: отсюда начинается карта. И солнечные часы '
        'возьми: ночью они отдыхают, а днём не дадут тебе опоздать».')),
}
GLOBE = 'ks_globe'
# what each sheet of the map shows
SHEETS = {'flood_meadows': 'Река и луга', 'steppe_kurgan': 'Курган', 'stone_quarry': 'Карьер', 'south_caravan': 'Караванная тропа',
          'sea_coast': 'Берег', 'mountain_pasture': 'Пастбище', 'north_taiga': 'Тайга', 'old_observatory': 'Купол'}
FINALE_TEXT = ('«Давай сложим. Река, курган, карьер, караванная тропа, берег, пастбище, тайга, купол… И пунктир — за перевал, '
               'туда, где на карте ни одной горы. Учитель подписал: "Падь Упавшей звезды. Я здесь. Приходите". Смотри, туман '
               'над горами расходится. А глобус он велел отдать тому, кто соберёт карту. Говорил, Земля круглая — дороги '
               'на ней не кончаются».')
KEEPSAKES = {land: ks for ks, _, land in KEEPSAKE_DECOR if land}   # land -> its keepsake (catalog.KEEPSAKE_DECOR)
NAMES = {ks: name for ks, name, _ in KEEPSAKE_DECOR}

assert set(STORY) == set(land_guides.GUIDES) == set(KEEPSAKES) == set(SHEETS) and all(len(t) == CHAPTERS for t in STORY.values())
assert GLOBE in NAMES


# ------------------------------------------------------------------------------------------------------------ state
def peek(farm):
    return farm.get(KEY) or dict(lands={}, finale=False)


def _land(farm, land):
    st = farm.setdefault(KEY, dict(lands={}, finale=False))
    return st['lands'].setdefault(land, dict(ch=0, read=0))


def chapter(farm, land):
    return (peek(farm)['lands'].get(land) or {}).get('ch', 0)


def sheets(farm):
    return sorted(land for land, e in peek(farm)['lands'].items() if e['read'] >= CHAPTERS)


def owns_keepsake(farm, ks):
    if ks == GLOBE:
        return peek(farm)['finale']
    return any(KEEPSAKES[land] == ks for land in sheets(farm))


def owned_keepsakes(farm):
    out = [KEEPSAKES[land] for land in sheets(farm)]
    return out + [GLOBE] if peek(farm)['finale'] else out


def _camp(farm, land):
    return ((farm.get(land_guides.KEY) or {}).get(land) or {}).get('camp', 0) >= 2


def _advance(farm, land, to):
    """Open chapter ``to`` of the land when the camp stands and chapter ``to - 1`` is open. A sentence for the event."""
    if land not in STORY or not _camp(farm, land) or chapter(farm, land) != to - 1:
        return ''
    _land(farm, land)['ch'] = to
    who = land_guides.GUIDES[land]['name']
    return f' {who} хочет что-то рассказать: новая глава «Карты звездочёта».'


# ------------------------------------------------------------------------------------------------------------ triggers
def _good_game(game):
    if not game or game.get('state') != 'done':
        return False
    if game['kind'] == 'pack':
        return game.get('master', PACK_MOVES) < PACK_MOVES and game.get('cracked', 1) == 0
    return game.get('q', 0) >= GOOD_Q


def on_collect(farm, trip, kind):
    """Chapters 1 and 2: an expedition that came back, a work on the land played well. Returns a sentence for the event."""
    route = ROUTES.get(trip['route']) or {}
    if kind == 'expedition':
        return _advance(farm, route.get('id'), 1)
    if kind == 'land' and _good_game(trip.get('game')):
        return _advance(farm, route.get('land'), 2)
    return ''


def on_order(farm, land, rep):
    """Chapters 3 and 4 after an order delivered: the order after chapter 2, then friendship «Друг» (both at once when
    the player was already a friend)."""
    third = _advance(farm, land, 3)
    fourth = on_friend(farm, land, rep)
    return third or fourth


def on_friend(farm, land, rep):
    """Chapter 4 once the friendship has reached «Друг» (by an order or by a tapestry given)."""
    return _advance(farm, land, 4) if rep >= FRIEND else ''


# ------------------------------------------------------------------------------------------------------------ command
def read(farm, land):
    if land == FINALE:
        st = peek(farm)
        need(not st['finale'], 'finale_read', 'Карта звездочёта уже собрана.')
        need(len(sheets(farm)) == len(STORY), 'map_incomplete', 'Сначала собери все восемь листов карты.')
        farm[KEY]['finale'] = True
        return 'Карта звездочёта собрана. Луня дарит глобус звездочёта, а туман за горами расходится.'
    need(land in STORY, 'unknown_land', 'Такой земли нет.', 422)
    e = peek(farm)['lands'].get(land)
    need(e is not None and e['read'] < e['ch'], 'no_chapter', 'Новой главы пока нет.')
    e = _land(farm, land)
    e['read'] += 1
    who = land_guides.GUIDES[land]['name']
    if e['read'] == CHAPTERS:
        return f'{who} отдаёт лист карты звездочёта и подарок для фермы — «{NAMES[KEEPSAKES[land]]}». Он ждёт в строительстве.'
    return f'«Карта звездочёта»: {who}, глава {e["read"]}.'


def apply(farm, kind, data, now):
    assert kind == 'star_read'
    return read(farm, data['land'])


# ------------------------------------------------------------------------------------------------------------ projection
def public(farm):
    """Only what the player has opened: the chapters up to ``ch`` per land, the sheets, the finale once all sheets are in."""
    st = peek(farm)
    lands = {}
    for land, e in st['lands'].items():
        ks = KEEPSAKES[land]
        lands[land] = dict(ch=e['ch'], read=e['read'], chapters=list(STORY[land][:e['ch']]), keepsake=ks, keepsake_name=NAMES[ks],
                           sheet=SHEETS[land])
    have = sheets(farm)
    out = dict(lands=lands, sheets=have, total=len(STORY), finale=st['finale'], keepsakes=owned_keepsakes(farm),
               globe=GLOBE, globe_name=NAMES[GLOBE])
    if st['finale'] or len(have) == len(STORY):
        out['finale_text'] = FINALE_TEXT
    return out


def validate(farm):
    st = farm.get(KEY)
    if st is None:
        return
    need(isinstance(st, dict) and set(st) == {'lands', 'finale'} and type(st['finale']) is bool and isinstance(st['lands'], dict)
         and all(land in STORY and isinstance(e, dict) and set(e) == {'ch', 'read'} and type(e['ch']) is int
                 and type(e['read']) is int and 0 <= e['read'] <= e['ch'] <= CHAPTERS for land, e in st['lands'].items())
         and (not st['finale'] or sum(e['read'] >= CHAPTERS for e in st['lands'].values()) == len(STORY)),
         'invalid_state', 'Повреждена карта звездочёта.', 500)
