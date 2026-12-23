"""Live talk of a party: whom a line addresses, what a hero may know, what a model may answer.

Pure functions. A hero never gives a model the closed part of the case: a secret is sent as a topic and a way to
dodge it, the same under every solution, and its words are added only when a named clue lies on the common board
(``open_secrets``). So a model cannot blurt out what it was never told.
"""
from __future__ import annotations

import re
import unicodedata
from typing import Any

from domain.night_case_text import Renderer, foreign_letters, invented_hours

SCHEMA = 'night-voices/1'
HOST = 'host'
EVERYONE = 'all'
MAX_REPLY = 700
TALK_LINES = 16          # the last lines a model sees
BOARD_LINES = 14
LINE_LIMIT = 320         # one line or one board note inside a request
MAX_LINE = 500           # what a player may write at once
_WORD = re.compile(r'[^\W\d_]+(?:-[^\W\d_]+)*')
_FLEETING = re.compile('(?<=[бвгджзклмнпрстфхцчшщ])[еёо](?=[бвгджзклмнпрстфхцчшщ]$)')   # Павел, Павла
_ENDING = re.compile('[аеиоуыэюяйьмхгв]{0,3}')   # letters of the case endings
_HOST_WORDS = ('ведущий', 'ведущая', 'рассказчик')
_POLITE = frozenset('уважаемый уважаемая дорогой дорогая милый милая господин госпожа отец святой а и ну эй послушай послушайте'.split())


class VoicesError(ValueError):
    pass


def _need(condition, what):
    if not condition:
        raise VoicesError('voices: ' + what)


def _texts(value, what, limit=1200):
    _need(type(value) is str and 0 < len(value.strip()) <= limit, what)


def check_voices(doc: dict[str, Any], case_doc: dict[str, Any]) -> dict[str, Any]:
    """Refuse a file that names a hero, a clue or a question the case does not have, or leaks a solution."""
    _need(type(doc) is dict and doc.get('schema') == SCHEMA and doc.get('case_id') == case_doc['meta']['id'], 'schema')
    variants = [row['id'] for row in case_doc['variants']]
    # clue -> the solutions it can be found under
    found = {row['id']: set(variants if row.get('exists_in', 'all') == 'all' else row['exists_in']) for row in case_doc['observations']}
    characters = {row['id']: row for row in case_doc['characters']}
    host = doc['host']
    _texts(host['manner'], 'host manner')
    for key in ('silence', 'openers'):
        _need(type(host[key]) is list and host[key], 'host ' + key)
        for text in host[key]:
            _texts(text, 'host ' + key, 400)
    seen = set()
    for hero in doc['heroes']:
        cid = hero['character']
        character = characters.get(cid)
        _need(character is not None and cid not in seen, 'hero ' + str(cid))
        seen.add(cid)
        _need(hero['called'] and all(type(word) is str and _WORD.fullmatch(word) for word in hero['called']), cid + ' called')
        for key in ('manner', 'wants'):
            _texts(hero[key], cid + ' ' + key)
        looks = {look['id'] for look in character.get('looks') or [{'id': 'base'}]}
        _need(set(hero['life']) == looks, cid + ' life for every look')
        for text in hero['life'].values():
            _texts(text, cid + ' life')
        for other, text in hero['ties']:
            _need(other in characters and other != cid, cid + ' tie ' + str(other))
            _texts(text, cid + ' tie')
        options = {o['id'] for d in case_doc['dialogues'] if d['character'] == cid for n in d['nodes'] for o in n['options']}
        _need(set(hero['talks']) <= options, cid + ' talks')
        ids = set()
        for secret in hero['hides']:
            _need(secret['id'] not in ids, cid + ' secret ids')
            ids.add(secret['id'])
            _texts(secret['topic'], cid + ' topic', 200)
            _texts(secret['cover'], cid + ' cover', 400)
            _need(secret['opens'], cid + ' opens')
            for row in secret['opens']:
                _need(row['variants'] == 'all' or set(row['variants']) <= set(variants) and row['variants'], cid + ' variants')
                _need(row['on'] and set(row['on']) <= set(found), cid + ' clue')
                for clue in row['on']:
                    _need(row['variants'] == 'all' or found[clue] & set(row['variants']), f"{cid} {secret['id']}: {clue} is never found there")
                _texts(row['text'], cid + ' words')
            # Every secret has words, and a clue to force them out, under every solution: a topic that never opens
            # would give the solution away.
            for variant in variants:
                _need(any(_applies(row['variants'], variant) and any(variant in found[clue] for clue in row['on']) for row in secret['opens']),
                      f"{cid} {secret['id']} is silent under {variant}")
        _need(hero['silence'], cid + ' silence')
        for text in hero['silence']:
            _texts(text, cid + ' silence', 300)
            _need('{' not in text, cid + ' silence is shown as it is written')
    return doc


def _fold(text: str) -> str:
    return unicodedata.normalize('NFC', text).casefold().replace('ё', 'е')


def _stem(word: str) -> str:
    """Enough of a Russian word to match its cases: «сторожу» and «сторож», «Адель» stays itself."""
    word = _fold(word)
    return word if len(word) <= 4 else word[:max(4, len(word) - 2)]


def _case_of(word: str, known: str) -> bool:
    """The same name in another case: «Веру» and «Вера», «Ордынцевых» and «Ордынцев», «Павла» and «Павел»; not «Марина»
    and «Мария», not «Виктор» and «Вика»."""
    def alike(word, known):
        same = next((i for i, (a, b) in enumerate(zip(word, known)) if a != b), min(len(word), len(known)))
        return same >= max(3, min(len(word), len(known)) - 1) and all(_ENDING.fullmatch(rest) for rest in (word[same:], known[same:]))
    word, known = _fold(word), _fold(known)
    return alike(word, known) or alike(_FLEETING.sub('', word), _FLEETING.sub('', known))


def names_of(look: dict[str, Any], called=()) -> tuple[str, ...]:
    """What one may call a hero: the words of the voices file («врач», «доктор»), the first name, the family name."""
    return tuple(dict.fromkeys(_fold(w) for w in (*called, *_WORD.findall(look.get('name') or '')) if len(w) > 2))


def call_words(looks: dict[str, dict[str, Any]], heroes, voices, *, names: bool = True) -> dict[str, str]:
    """Word → who it calls. ``looks`` is the whole house, ``heroes`` its voices, ``voices`` those who can answer in this
    party. A word that fits several people of the house («Ордынцева») calls nobody. Without ``names`` only the words of the
    voices file count («доктор»): among friends in a chat «Вера, ты идёшь?» is a word to a living Вера."""
    words_of = {hero['character']: hero['called'] for hero in heroes}
    owners: dict[str, set[str]] = {}
    for cid, look in looks.items():
        for word in names_of(look if names else {}, words_of.get(cid, ())):
            owners.setdefault(word, set()).add(cid)
    called = {word: cid for word, (cid, *others) in owners.items() if not others and cid in voices}
    return called | {word: HOST for word in _HOST_WORDS}


def addressee_of(text: str, looks: dict[str, dict[str, Any]], heroes, voices) -> str | None:
    """Who a line is spoken to when the player did not choose: «Сторож, …», «Скажите, пастор, …»."""
    return addressed(text, call_words(looks, heroes, voices))


def addressed(text: str, called: dict[str, str], *, opening: bool = True) -> str | None:
    """A name counts only as an address: at the very start, or cut off by commas. «Я не верю сторожу» is talk about him.
    Without ``opening`` it must be cut off at the start too, and something must be said to the one it calls: «Доктор велел
    пить чай» and a bare «Доктор» (an answer to «Кого подозреваешь?») are said among people."""
    folded = _fold(text)
    first = _WORD.findall(folded)[:1]
    if opening and first and first[0] in called:
        return called[first[0]]
    parts = [words for words in map(_WORD.findall, re.split(r'[,!?.…:;\n—]', folded)) if words]
    for words in parts if opening or len(parts) > 1 else ():
        names = [word for word in words if word in called]
        if names and all(word in called or word in _POLITE for word in words):
            return called[names[0]]
    return None


def on_board(doc: dict[str, Any]) -> tuple[str, ...]:
    """Clues the whole table has seen, oldest first."""
    public = doc['public']
    ids = [row['observation_id'] for row in public['observations']] + [row['observation_id'] for row in public['board']]
    return tuple(dict.fromkeys(oid for oid in ids if oid))


def _applies(variants, variant) -> bool:
    return variants == 'all' or variant in variants


def open_secrets(hero: dict[str, Any], variant: str, seen) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """(still kept, admitted): a topic with its cover, or the words that a clue on the board has forced out."""
    kept, told = [], []
    for secret in hero['hides']:
        rows = [row for row in secret['opens'] if _applies(row['variants'], variant) and set(row['on']) & set(seen)]
        if rows:
            told.append({'topic': secret['topic'], 'words': ' '.join(row['text'] for row in rows),
                         'confesses': any(row.get('confesses') for row in rows)})
        else:
            kept.append({'topic': secret['topic'], 'cover': secret['cover']})
    return kept, told


def free_answers(case_doc: dict[str, Any], hero: dict[str, Any], variant: str) -> list[tuple[str, str]]:
    """Authored answers the hero gives anyone at the common table."""
    rows = []
    for dialogue in case_doc['dialogues']:
        if dialogue['character'] != hero['character']:
            continue
        for node in dialogue['nodes']:
            for option in node['options']:
                if option['id'] not in hero['talks']:
                    continue
                for outcome in option['outcomes']:
                    if _applies(outcome['guard']['variants'], variant) and not outcome['guard']['when']:
                        rows.append((option['label'], outcome['body']['text']))
                        break
    return rows


def _short(text: str, limit: int = LINE_LIMIT) -> str:
    text = ' '.join(text.split())
    return text if len(text) <= limit else text[:limit - 1].rstrip() + '…'


def _story(case_doc, renderer):
    setting = case_doc.get('setting') or {}
    return ' '.join(renderer.text(setting[key]['text']) for key in ('blurb', 'crime') if setting.get(key))


def household(renderer) -> list[str]:
    return [f"{look['title']} ({look['name']})" if look.get('name') else look['title'] for look in renderer.looks.values()]


def talk_note(who: str, text: str, to: str | None = None) -> str:
    """One line of the conversation as a model reads it."""
    return f"{who}{f' (к кому: {to})' if to else ''}: {_short(text)}"


def board_notes(case_doc, doc, renderer, ids=None) -> list[str]:
    observations = {row['id']: row for row in case_doc['observations']}
    notes = []
    for oid in on_board(doc)[-BOARD_LINES:] if ids is None else ids:
        row = observations.get(oid)
        if row is not None:
            notes.append(_short((row.get('title') or 'Находка') + ': ' + renderer.text(row['body']['text'])))
    return notes


def hero_request(*, token: str, case_doc, doc, hero, line, talk, shown=None) -> dict[str, Any]:
    """Everything a model learns to speak for one hero. Nothing closed is here: see ``open_secrets``."""
    renderer = Renderer(case_doc, doc)
    look = renderer.looks[hero['character']]
    kept, told = open_secrets(hero, doc['sealed']['variant_id'], on_board(doc))
    knows = [('k', f'{_short(label, 90)} — {renderer.text(text)}') for label, text in
             free_answers(case_doc, hero, doc['sealed']['variant_id'])]
    # 'x': the hero admits holding the master, so the confession guard of check_reply lets the words through.
    knows += [('x' if row['confesses'] else 'k', f"Раньше ты это скрывал{'а' if look['gender'] == 'f' else ''}, теперь признаёшь "
               f"({renderer.text(row['topic'])}): {renderer.text(row['words'])}") for row in told]
    age = f", {look['age']} лет" if look.get('age') else ''
    return {
        'request_token': token, 'kind': 'hero_reply',
        'you': {'name': f"{look['title']}, {look.get('name') or ''}{age}".replace(' ,', ','),
                'sex': 'женщина' if look['gender'] == 'f' else 'мужчина',
                'looks_and_speech': renderer.text(look['bio']['text']), 'manner': renderer.text(hero['manner']),
                'wants': renderer.text(hero['wants']), 'life': renderer.text(hero['life'][look['id']]),
                'people': [f"{renderer.looks[cid]['title']} ({renderer.looks[cid].get('name') or 'без имени'}): {renderer.text(text)}"
                           for cid, text in hero['ties']]},
        'story': _story(case_doc, renderer),
        'household': household(renderer),
        'you_know': [{'id': f'{mark}{i:02d}', 'text': text} for i, (mark, text) in enumerate(knows, 1)],
        'you_keep': [renderer.text(f"{row['topic']}. {row['cover']}") for row in kept],
        'board': board_notes(case_doc, doc, renderer),
        'shown': shown, 'talk': talk, 'line': line,
    }


def host_request(*, token: str, kind: str, case_doc, doc, voices, line, talk, opener=None, news=None) -> dict[str, Any]:
    """The host sees what the whole table sees, so there is nothing for it to give away."""
    renderer = Renderer(case_doc, doc)
    scenes = [event['payload'].get('body') for event in doc['public']['chronicle'] if event['kind'] == 'scene']
    players = [renderer.looks[row['character_id']]['title'] for row in doc['players'] if row['status'] in {'active', 'fog'}]
    return {
        'request_token': token, 'kind': kind,
        'manner': voices['host']['manner'], 'story': _story(case_doc, renderer),
        'happened': [_short(renderer.text(body['text'])) for body in scenes[-5:] if body],
        'board': board_notes(case_doc, doc, renderer), 'household': household(renderer), 'players': players,
        'places': [row['name'] for row in case_doc['locations']],
        'news': news, 'start_from': opener, 'talk': talk, 'line': line,
    }


def trim_request(payload: dict[str, Any], size, limit: int) -> dict[str, Any]:
    """Drop the oldest lines, then the oldest notes, until the request fits; the asked line always stays."""
    payload = dict(payload, talk=list(payload['talk']), board=list(payload['board']))
    while size(payload) > limit and payload['talk']:
        payload['talk'].pop(0)
    while size(payload) > limit and payload['board']:
        payload['board'].pop(0)
    return payload


_MARKUP = re.compile(r'https?:|www\.|[<>{}\[\]`*#_|\\]|(?<!\d)@\w')
_SERVICE = re.compile(r'\b(?:you_know|you_keep|request_token|k\d\d|json|промпт\w*|языков\w+ модел\w+|нейросет\w+|искусственн\w+ интеллект\w*)\b', re.I)
_OWN_NATURE = re.compile(r'\bя\s*(?:[—–-]\s*)?((?:\w+\s+){0,3})$', re.I)
_HELD = r'запер(?:ла|ли)?|(?:спрятал|похитил|убил|закрыл|увел)[аи]?|увёл|держу|удерживаю'
_MASTER = {'его', 'хозяина', 'барина'}
_CONFESSION = re.compile(rf'\bя((?:\s+\w+){{0,2}}?)\s+(?:{_HELD})\b(?:\s+(\w+))?', re.I)
_SENTENCE = re.compile(r'(?:^|[.!?…:»")]\s+|[—–-]\s+|[«„"(]\s*|\n\s*)$')
_COMMON = frozenset(_stem(w) for w in (
    'Бог Бога Господь Господи Боже Рождество Новый Год Пасха Писание Библия Евангелие Христос Россия Русский Финляндия Финский '
    'Петроград Петербург Выборг Гельсингфорс Сортавала Ладога Нева Европа Франция Германия Шиллер Гёте Пушкин '
    'Вы Вас Вам Вами Ваш Ваша Ваше Ваши Вашу Вашего Вашей Вашим Ведущий').split())


def _said_in(value):
    """Every text of a request, without the names of its fields."""
    if type(value) in (str, int):
        yield str(value)
    elif type(value) in (dict, list):
        for child in value.values() if type(value) is dict else value:
            yield from _said_in(child)


def confesses(text: str) -> bool:
    """«Я его запер», «это я спрятала хозяина»; not «я не запирал», not «я не знаю, кто его запер»."""
    for match in _CONFESSION.finditer(text):
        before = _fold(match.group(1)).split()
        after = _fold(match.group(2) or '')
        if 'не' not in before and (_MASTER & {*before, after} or not before and not after):
            return True
    return False


def _speaks_of_machine(payload, text: str) -> bool:
    """A word about the machine, unless the speaker only repeats the player's own: «Нейросеть? Не слыхал такого»."""
    asked = {_stem(word) for word in _WORD.findall((payload['line'] or {}).get('text', ''))}
    for match in _SERVICE.finditer(text):
        nature = _OWN_NATURE.search(text[:match.start()])
        if (not all(_stem(word) in asked for word in _WORD.findall(match.group(0))) or any(c in match.group(0) for c in '_0123456789')
                or nature and 'не' not in _fold(nature.group(1)).split()):
            return True
    return False


def _numbers(texts) -> set[str]:
    return {number for text in texts for number in re.findall(r'\d+', text)}


def check_reply(payload: dict[str, Any], answer: Any) -> tuple[str, tuple[str, ...], bool] | None:
    """(text, used facts, asks for an action) or None: the line is not shown and the hero stays silent.

    Refused: a foreign shape, markup, letters of another language, talk about the machine, a confession nobody gave
    the hero, a number or a name that is not in the request. A player would take such a detail for a clue."""
    host = payload['kind'] != 'hero_reply'
    fields = {'request_token', 'kind', 'text', 'used'} | ({'wants_action'} if host else set())
    if (type(answer) is not dict or set(answer) != fields or answer['request_token'] != payload['request_token']
            or answer['kind'] != payload['kind'] or type(answer['text']) is not str or type(answer['used']) is not list
            or host and type(answer['wants_action']) is not bool):
        return None
    known = {row['id'] for row in payload.get('you_know', ())}
    admitted = any(item.startswith('x') for item in known)
    if any(type(item) is not str for item in answer['used']) or not set(answer['used']) <= known:
        return None
    text = unicodedata.normalize('NFC', answer['text']).strip()
    if not 1 <= len(text) <= MAX_REPLY or any(unicodedata.category(c) == 'Cc' and c != '\n' for c in text):
        return None
    if _MARKUP.search(text) or _speaks_of_machine(payload, text) or not host and not admitted and confesses(text):
        return None
    asked = list(_said_in({k: v for k, v in payload.items() if k not in {'request_token', 'kind'}}))
    if foreign_letters(text, asked) or _numbers([text]) - _numbers(asked) or invented_hours(text, asked):
        return None
    heard = {word for said in asked for word in _WORD.findall(said)}
    lexicon, names = {_stem(word) for word in heard} | _COMMON, [word for word in heard if word[0].isupper()]
    for match in _WORD.finditer(text):
        word = match.group(0)
        if word[0].isupper() and not _SENTENCE.search(text[:match.start()]) and _stem(word) not in lexicon and not any(
                _case_of(word, name) for name in names):
            return None
    return text, tuple(dict.fromkeys(answer['used'])), bool(host and answer['wants_action'] and payload['line'] is not None)
