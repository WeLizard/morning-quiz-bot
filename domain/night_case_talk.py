"""Live talk of a party: whom a line addresses, what a hero may know, what a model may answer.

Pure functions. A hero never gives a model the closed part of the case: a secret is sent as a topic and a way to
dodge it, the same under every solution, and its words are added only when a named clue lies on the common board
(``open_secrets``). So a model cannot blurt out what it was never told.
"""
from __future__ import annotations

import re
import unicodedata
from collections import Counter
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from domain.night_case_heroes import check_calls, check_shows, shown_by
from domain.night_case_house import check_plan
from domain.night_case_tasks import board_in_order, check_tasks, check_traces, in_pockets, matches, on_board, open_deeds, question_of, shuffled
from domain.night_case_time import moment_name, moments
from domain.night_case_text import Renderer, foreign_letters, invented_hours, premise

SCHEMA = 'night-voices/1'
HOST = 'host'
EVERYONE = 'all'
MAX_REPLY = 700
REPEAT_FROM = 60         # «Не знаю» may be said twice, a whole speech may not
TALK_LINES = 16          # the last lines a model sees
TALK_KEPT = 8            # so many of them stay when a long party has to be cut to fit
BOARD_LINES = 14
LINE_LIMIT = 320         # one board note inside a request; a line of the talk goes whole
MAX_LINE = 500           # what a player may write at once
SHOWN_LIMIT = 900        # the find a hero is looking at is told whole
LEADS = 6                # things the host may point at in one request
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
    for key in ('silence', 'openers', 'moves'):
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
        if 'calls' in hero:
            check_calls(cid, hero['calls'], case_doc, _need)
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
    if 'tasks' in doc:
        check_tasks(doc['tasks'], case_doc, _need)
    if 'shows' in doc:
        check_shows(doc['shows'], case_doc, _need)
    if 'traces' in doc:
        check_traces(doc['traces'], case_doc, _need)
    if 'plan' in doc:
        check_plan(doc['plan'], case_doc, _need)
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


# «Как тут играть?», «Что мне делать?», «Не понимаю, куда нажимать»: a word about the game itself, not about the case.
_FILLER = r'(?:(?:мне|нам|тут|здесь|теперь|дальше|сейчас|вообще|же|надо|нужно|в|это|эту|игру)\s+){0,4}'
_LOST = re.compile(
    rf'\bкак\s+{_FILLER}(?:играть|играем|играют|ходить|действовать)\b|\bчто\s+{_FILLER}(?:делать|нажимать|жать)\b|\bкуда\s+{_FILLER}(?:нажимать|жать|тыкать)\b'
    r'|\bне\s+(?:понимаю|понимаем|понимает|понял|поняла|поняли|понятно|знаю|знаем)\b[^.!?]{0,40}\b(?:игр[аеуы]|играть|делать|правил\w*|нажимать|ходить)\b'
    r'|\b(?:объясни\w*|расскажи\w*|напомни\w*)\s[^.!?]{0,30}\b(?:правил\w*|играть|делать)\b')


def asks_how_to_play(text: str) -> bool:
    """Somebody at the table is lost: the host answers such a line even when it is said to nobody."""
    return bool(_LOST.search(_fold(text)))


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
    return ' '.join(premise(case_doc, renderer).values())


def _with_name(look) -> str:
    return f"{look['title']} ({look['name']})" if look.get('name') else look['title']


def household(renderer) -> list[str]:
    return [_with_name(look) for look in renderer.looks.values()]


_LAYS = re.compile(r'\b(?:по|вы)ложил\w*|\bпоказал\w*|\bклад[её]т\w*|\bвыкладывает\w*|\bпоказывает\w*', re.I)


def _wrong_owner(payload: dict[str, Any], text: str) -> bool:
    """The host gives the find just laid to somebody else: «Кирилл, вы положили на стол долг племянника», and it was the detective
    who laid it. Looked for where the reply first says that it was laid; who is only spoken of is not in the nominative there."""
    news = re.match(r'Показывает столу: (.+?)\. ', payload.get('news') or '')
    said = next((part for part in re.split(r'(?<=[.!?…])\s+|\n', text) if _LAYS.search(part)), None)
    if news is None or said is None:
        return False
    called: dict[str, set[str]] = {}
    for hero in payload['household']:
        title, _, name = hero.rstrip(')').partition(' (')
        noun = next((word for word in _WORD.findall(title) if not re.search(r'(?:ый|ий|ой|ая|яя)$', word)), title)
        for word in {noun, *noun.split('-'), *_WORD.findall(name)[:1]}:   # «Племянник-игрок» is called «племянник» too
            called.setdefault(_fold(word), set()).add(hero)
    named = [called[_fold(word)] for word in _WORD.findall(said[:_LAYS.search(said).start()]) if _fold(word) in called]
    return bool(named) and not any(news.group(1) in heroes for heroes in named)


def talk_note(who: str, text: str, to: str | None = None, about: str | None = None) -> str:
    """One line of the conversation as a model reads it. ``about`` — the find it was said of, see ``find_marks``."""
    marks = '; '.join([*([f'к кому: {to}'] if to else []), *([f'о находке {about}'] if about else [])])
    return f"{who}{f' ({marks})' if marks else ''}: {_short(text, MAX_REPLY)}"


def _title_of(row) -> str:
    return row.get('title') or 'Находка'


def find_marks(case_doc, doc, *, numbered: bool = True) -> dict[str, str]:
    """Find on the board → how a request calls it: «b03 «Письмо»». Numbers hold inside one request and join its board,
    the find shown now and the words said earlier about a find."""
    titles = {row['id']: _title_of(row) for row in case_doc['observations']}
    return {oid: (f'b{i:02d} ' if numbered else '') + f'«{titles[oid]}»' for i, oid in enumerate(on_board(doc), 1) if oid in titles}


def whose_words(row, renderer, hero=None) -> str | None:
    """A claim is somebody's words and may be false: the board on the screen shows it, so a model is told too. None for a proof."""
    if row['kind'] != 'claim':
        return None
    speaker = row.get('speaker')
    return 'твои собственные слова' if speaker and speaker == hero else f"слова, говорит {renderer.looks[speaker]['title']}" if speaker else 'чья-то версия'


def board_notes(case_doc, doc, renderer, ids=None, *, numbered: bool = False, hero=None) -> list[str]:
    observations = {row['id']: row for row in case_doc['observations']}
    marks = find_marks(case_doc, doc) if numbered else {}
    notes = []
    for oid in on_board(doc)[-BOARD_LINES:] if ids is None else ids:
        row = observations.get(oid)
        if row is not None:
            whose = whose_words(row, renderer, hero)
            notes.append(_short((marks[oid].split()[0] + ' ' if numbered else '') + _title_of(row) + ': ' + renderer.text(row['body']['text']))
                         + (f' [{whose}, это не доказательство]' if whose else ''))
    return notes


def news_of(case_doc, doc, renderer, oid) -> str | None:
    """The find just laid before everybody and who laid it: told only of the find, the host gave it to whoever it speaks of."""
    note = next(iter(board_notes(case_doc, doc, renderer, (oid,))), None) if oid in on_board(doc) else None
    row = next((row for row in reversed(board_in_order(doc)) if row['observation_id'] == oid), None)
    who = row and row.get('owner_account_id') and shown_by(doc, row['owner_account_id'])
    who = who and _with_name(renderer.looks[who])
    return note and (f'Показывает столу: {who}. {note}' if who else note)


# What a thing is made with or what has happened to it. A player takes such a detail for a clue, so a hero may say it of
# the find in front of him only when that very find has it. The words are of the language, not of any one case.
_WRITING = ('машинопись', 'почерк')
_TRAITS = {
    'машинопись': r'машинопис\w*|(?:пиш\w+\s+)?машинк\w*|(?:на|вы|пере|до|от)?печата[нлт]\w*|печатн\w*',
    'почерк': r'почерк\w*|рукопис\w*|от\s+руки|собственноручн\w*|(?:писан|написан)\w*\s+(?:\w+\s+)?рукой',
    'копирка': r'копирк\w*|копировальн\w*',
    'карандаш': r'карандаш\w*',
    'чернила': r'чернил\w*',
    'сургуч': r'сургуч\w*',
    'кровь': r'кров(?:ь|и|ью)|кровав\w*|окровавлен\w*',
    'следы огня': r'обгоре\w*|обгорел\w*|обожж\w*|опалён\w*|опален\w*|подпал\w*',
    'следы воды': r'(?:раз|про|под)мок\w*',
}
_TRAITS = {name: re.compile(rf'\b(?:{words})\b', re.I) for name, words in _TRAITS.items()}
_NEAR = re.compile(r'\bэт(?:о|а|у|от|ого|ой|ом|ому|им|и|их|ими)\b(?!\s+(?:дом|ноч|врем|вечер|утр))|\b(?:тут|здесь)\b', re.I)
_FAR = re.compile(r'\b(?:та|ту|те|тот|прошл\w+|прежн\w+|предыдущ\w+|перв\w+)\s+(?!же\b|сам)(\w+)', re.I)
_OPEN = re.compile(r'\b(?:ли|или|либо|сравн\w+|слич\w+)\b', re.I)
_UNSEEN = re.compile(r'\b(?:не\s+(?:видно|вижу|разобрать|разберу|указано|сказано|ясно|уверен\w*|знаю|берусь)|неясно|непонятно|неизвестно)\b', re.I)
_WHOSE = re.compile(r'\b(?:кто|кем|чей|чья|чьё|чье|чьи)\b', re.I)
_HANGS = re.compile(r'\s*(?:что|чтобы|будто)\b', re.I)   # a clause that goes on with the doubt before it
_SAYS_HOW = re.compile(r'\w*печат\w*|\w*писан\w*|\b(?:на|с|от)\s+машинк\w+|\bмашинкой\b|\b(?:же|опять|снова)\b', re.I)
_PAPER = re.compile(r'\b(?:лист\w*|бумаг\w*|письм\w*|запис\w*|конверт\w*|пятн\w*|кра[йяею]\w*|уг[оло]л\w*|букв\w*|строк\w*)\b', re.I)
# Words a player calls any paper by: they do not tell one find from another.
_ANY_PAPER = ('письм', 'запис', 'бумаг', 'листо', 'лист', 'копия', 'копи', 'журна', 'книга', 'книг', 'карто', 'конве', 'черно', 'образ')


def traits_of(text: str, *, found: bool = False) -> set[str]:
    """Marks named in words. ``found`` — in the text of a find: «рукой хозяина» there says how it was written."""
    named = {name for name, words in _TRAITS.items() if words.search(text)}
    return named | {'почерк'} if found and re.search(r'\b(?:рукой|рукою|исписан\w*)\b', text, re.I) else named


def shown_find(case_doc, doc, renderer, oid, talk=(), hero=None) -> dict[str, Any] | None:
    """The find a player holds out to a hero, by its number. ``not_seen`` — marks that other finds or the talk have and this
    one does not: the likeliest to be carried over to it by mistake."""
    row = next((row for row in case_doc['observations'] if row['id'] == oid), None)
    if row is None or oid not in on_board(doc):
        return None
    title, text = _title_of(row), _short(renderer.text(row['body']['text']), SHOWN_LIMIT)
    others = ' '.join([*board_notes(case_doc, doc, renderer, [other for other in on_board(doc) if other != oid]), *talk])
    return {'id': find_marks(case_doc, doc)[oid].split()[0], 'title': title, 'text': text, 'whose': whose_words(row, renderer, hero),
            'not_seen': sorted(traits_of(others, found=True) - traits_of(f'{title}: {text}', found=True))}


def _borrowed(payload: dict[str, Any], text: str) -> bool:
    """The hero gives the find in front of him a mark it does not have.

    Free to say: that it cannot be told, a comparison, the player's own word asked back, another find named as another,
    and what the hero himself knows as long as he does not say it of this find."""
    shown = payload.get('shown')
    if not shown:
        return False
    has, line = traits_of(f"{shown['title']}: {shown['text']}", found=True), (payload['line'] or {}).get('text', '')
    own = traits_of(' '.join(_said_in([payload['you'], payload['you_know'], payload['you_keep']])))
    here = {_stem(word) for said in (shown['title'], *payload['household']) for word in _WORD.findall(said)}
    others = {_stem(word) for note in payload['board'] if not note.startswith(shown['id']) for word in _WORD.findall(note.split(':')[0])
              if len(word) > 4 and not _fold(word).startswith(_ANY_PAPER) and not traits_of(word)} - here
    for sentence in re.findall(r'[^.!?…\n]+[.!?…]*', text):
        doubted = False
        for clause in re.split(r'[,;:]|\s[—–-]\s', sentence):
            doubt = bool(_OPEN.search(clause) or _UNSEEN.search(clause)) or doubted and bool(_HANGS.match(clause))
            doubted = doubt
            if doubt and not _WHOSE.search(clause):
                continue
            for trait in traits_of(clause) - has:
                if trait == 'почерк' and trait not in shown['not_seen']:
                    continue   # a hand is what any paper is expected to have
                if sentence.rstrip().endswith('?') and trait in traits_of(line) or _denied(clause, trait, has):
                    continue
                near, far, how = _NEAR.search(clause), _FAR.search(clause), _SAYS_HOW.search(clause)
                if near:
                    return True
                if any(_stem(said) in others for said in _WORD.findall(clause)) or far and not _TRAITS[trait].fullmatch(far.group(1)):
                    continue
                if trait in own and (not how or _retold(payload, sentence, trait)) or not _said_of_it(clause, trait, how):
                    continue
                return True
    return False


def _retold(payload, sentence: str, trait: str) -> bool:
    """The sentence tells what the hero knows of another thing: it shares more with that knowledge than the mark itself."""
    words = lambda text: {_stem(word) for word in _WORD.findall(_TRAITS[trait].sub(' ', text)) if len(word) > 4}
    return any(trait in traits_of(row['text']) and len(words(sentence) & words(row['text'])) >= 3 for row in payload['you_know'])


def _denied(clause: str, trait: str, has) -> bool:
    word = _TRAITS[trait].search(clause)
    before, after = clause[:word.start()], clause[word.end():]
    if trait in _WRITING:   # «not typed» is itself a mark, unless the find says how it was written
        return bool(has & set(_WRITING) and re.search(r'\b(?:не|без|ни)\s+(?:на\s+|от\s+|из-под\s+|в\s+)?$', before, re.I))
    return bool(re.search(r'\b(?:не|нет|без|ни)\s+(?:было\s+|вижу\s+|видно\s+)?$', before, re.I) or re.match(r'\s+(?:\w+\s+){0,2}нет\b', after, re.I))


def _said_of_it(clause: str, trait: str, how) -> bool:
    """A typewriter in the room or blood that runs cold are no marks of the paper; two words («Машинка, вижу») are."""
    if len(_WORD.findall(clause)) < 3:
        return True
    if trait in {'кровь', 'следы воды'}:
        return bool(_PAPER.search(clause))
    return bool(how or re.search(r'машинопис|печатн', clause, re.I)) if trait == 'машинопись' else True


# Said for the hero of a player who is away. Nothing of what only that player may tell is in the request: what the model has not
# been told it cannot let out. It also must not decide anything for a person.
_STANDS_IN = 'Сегодня ты больше слушаешь, чем говоришь: рассуждаешь о том, что лежит на столе, но сам ничего не обещаешь, никого не обвиняешь и ни с кем не договариваешься.'
_OWN_MATTER = ('Всё о тебе самом: где был той ночью, что видел, что нашёл, что скрываешь, делал ли то, в чём тебя подозревают, и твоё ли то, что лежит на столе. '
               'Ничего из этого не подтверждаешь и не отрицаешь, даже шуткой: ни «это я», ни «это не я». Говоришь, что расскажешь об этом сам и позже, и переводишь разговор на другое.')


def hero_request(*, token: str, case_doc, doc, hero, line, talk, shown=None, tasks=None, stands_in=False, call=None) -> dict[str, Any]:
    """Everything a model learns to speak for one hero. Nothing closed is here: see ``open_secrets``.

    ``shown`` — the id of the find held out to him, see ``shown_find``. ``stands_in`` — he is the hero of a player who is away.
    ``call`` — he has called the very person he answers aside (``night_case_heroes.calls_of``) and is still waiting."""
    renderer = Renderer(case_doc, doc)
    look = renderer.looks[hero['character']]
    kept, told = open_secrets(hero, doc['sealed']['variant_id'], on_board(doc))
    if stands_in:
        kept, told = [], []
    knows = [] if stands_in else [('k', f'{_short(label, 90)} — {renderer.text(text)}') for label, text in
             free_answers(case_doc, hero, doc['sealed']['variant_id'])]
    # 'x': the hero admits holding the master, so the confession guard of check_reply lets the words through.
    knows += [('x' if row['confesses'] else 'k', f"Раньше ты это скрывал{'а' if look['gender'] == 'f' else ''}, теперь признаёшь "
               f"({renderer.text(row['topic'])}): {renderer.text(row['words'])}") for row in told]
    waits = [f"Зачем ты зовёшь этого человека к себе. Ты сказал{'а' if look['gender'] == 'f' else ''} ему с глазу на глаз: «{call['text']}» При всех об этом не говоришь. "
             f"Отвечаешь, что ждёшь у себя ({call['place']}) и там всё расскажешь."] if call else []
    age = f", {look['age']} лет" if look.get('age') else ''
    return {
        'request_token': token, 'kind': 'hero_reply',
        'you': {'name': f"{look['title']}, {look.get('name') or ''}{age}".replace(' ,', ','),
                'sex': 'женщина' if look['gender'] == 'f' else 'мужчина',
                'looks_and_speech': renderer.text(look['bio']['text']), 'manner': renderer.text(hero['manner']),
                'wants': _STANDS_IN if stands_in else renderer.text(hero['wants']), 'life': renderer.text(hero['life'][look['id']]),
                'people': [f"{renderer.looks[cid]['title']} ({renderer.looks[cid].get('name') or 'без имени'}): {renderer.text(text)}"
                           for cid, text in hero['ties']]},
        'story': _story(case_doc, renderer), 'diary': diary(case_doc, doc, renderer, tasks),
        'household': household(renderer),
        'you_know': [{'id': f'{mark}{i:02d}', 'text': text} for i, (mark, text) in enumerate(knows, 1)],
        'you_keep': waits + ([renderer.text(f"{row['topic']}. {row['cover']}") for row in kept] or ([_OWN_MATTER] if stands_in else [])),
        'board': board_notes(case_doc, doc, renderer, numbered=True, hero=hero['character']),
        'shown': shown_find(case_doc, doc, renderer, shown, talk, hero['character']), 'talk': talk, 'line': line,
    }


# What the end of the case asks (the screen of the final hearing asks the same: night-case-ui.js FINAL_ASK).
_FINAL_ASK = {'missing': 'кто вывел и скрывал хозяина'}


def how_to_play(case_doc: dict[str, Any], rules: dict[str, Any], *, tasks: bool = False) -> list[str]:
    """The game in a few plain sentences, by the rules of this very party: the host explains from them."""
    ask = _FINAL_ASK.get(case_doc['meta'].get('crime_type'), 'кто виновен')
    return [
        f'Всё идёт к одному вопросу: {ask}. В конце стол ответит на него голосованием.',
        f"Новые дела приходят людям по часам: в {', '.join(rules['slots'])}. Каждый раз у человека дел: {rules['ap_per_window']}, неистраченные пропадают. Дело — это "
        'осмотреть вещь, сличить находки или расспросить героя. Ходить по дому можно сколько угодно, дел это не тратит. Всё это на вкладке «Место».',
        *(['Каждый раз у стола один общий вопрос, а у каждого человека своё задание к нему. Задание видит только он сам: '
           'в личных сообщениях от бота и здесь, над полем для слов. Чужих заданий ты не знаешь.'] if tasks else []),
        'Находку видит только тот, кто нашёл. Остальные узнают о ней, когда он покажет её столу: вкладка «Улики», кнопка «Показать столу». '
        'Дел это не тратит, показать можно и тогда, когда они кончились.',
        'Находки можно сличать между собой: одна бумага мало что говорит, а рядом с другой выдаёт руку, печать или время. Нужные находки должны лежать '
        'на столе или у тебя. Тогда в одной из комнат, на вкладке «Место», появится дело «Сличить находки». Сличить может любой, не только тот, кто нашёл.',
        'Говорить за столом можно сколько угодно, дел это не тратит. Герои, за которых отвечает игра, отвечают прямо здесь.',
        f"Обвинить можно, когда новые дела придут в {rules['first_accusation_window']}-й раз, не раньше. Нужны находки, которые уже показали столу, и согласие большинства.",
    ]


def table_now(case_doc, doc, rules, renderer, tasks=None) -> list[str]:
    """Where the party stands, as any player sees it. What one of them keeps to himself is not here."""
    clock, hearing, shown = doc['clock'], doc.get('hearing'), len(on_board(doc))
    last = clock['window_idx'] >= rules['window_count']
    closes = clock['closes_at'] and datetime.fromisoformat(clock['closes_at'].replace('Z', '+00:00')).astimezone(ZoneInfo(rules['timezone']))
    here, left = moments(doc).get(clock['window_idx']), rules['window_count'] - clock['window_idx']
    rows = [(f'Сейчас {moment_name(here)}.' if here else 'Дело идёт.')
            + (f" {'Дело закроется' if last else 'Новые дела у людей появятся'} в {closes:%H:%M} по часам живых людей." if closes else '')
            + (f' До развязки они придут ещё {left} раз.' if left > 1 else ' Это развязка.' if last else ' Следующий раз — развязка.'),
            f'Находок показали столу: {shown}.' if shown else 'Столу ещё не показали ни одной находки.']
    question = question_of(case_doc, doc, tasks)
    if question:
        rows.append(f'Вопрос, который сейчас выясняет весь стол: «{question}»')
    rooms = {row['location'] for row in matches(case_doc, doc, set(on_board(doc)))}
    if rooms:
        rows.append('Среди показанных находок есть те, что уже можно сличить между собой. Делают это в комнатах: '
                    + ', '.join(row['name'] for row in case_doc['locations'] if row['id'] in rooms) + '.')
    if hearing:
        rows.append(f"Идёт слушание, обвиняют героя: {renderer.looks[hearing['suspect']]['title']}. Каждый решает, поддержать ли обвинение.")
    elif clock['window_idx'] < rules['first_accusation_window']:
        rows.append('Обвинять ещё рано.')
    return rows


# A hearing that came to nothing sounds the same whatever the reason: the game does not tell the table that it was near the truth.
_VERDICTS = {'solved': 'обвинение доказано', 'wrong': 'обвинение оказалось неверным', 'cancelled': 'не состоялось'}


def diary(case_doc, doc, renderer, tasks=None) -> list[str]:
    """How the case has gone, one row for every window: the question of the table, what happened in the house, who laid what before
    everybody, whose guess it was, whom the table accused. Read from the public chronicle alone, so it holds nothing a player keeps
    to himself; the text of a find is on the board."""
    titles, laid = {row['id']: _title_of(row) for row in case_doc['observations']}, {row['id']: row for row in doc['public']['board']}
    windows: dict[int, list[str]] = {}
    finds: dict[int, dict[str, list[str]]] = {}
    for event in doc['public']['chronicle']:
        kind, said, rows = event['kind'], event['payload'], windows.setdefault(event['window_idx'], [])
        if kind == 'scene' and said.get('body'):
            rows.append(_short(renderer.text(said['body']['text']), 160).rstrip('.'))
        elif kind == 'board' and said['board_id'] in laid:
            row = laid.pop(said['board_id'])
            who = shown_by(doc, row['owner_account_id'])
            owner = renderer.looks[who]['title'] if who else 'Кто-то за столом'
            if row['observation_id'] is None:
                rows.append(f"догадка, {owner}: «{_short(row['text'] or '', 160)}»")
            else:
                finds.setdefault(event['window_idx'], {}).setdefault(owner, []).append(f"«{titles.get(row['observation_id'], 'Находка')}»")
        elif kind == 'hearing':
            suspect = renderer.looks[said['suspect']]['title']
            rows.append(f'слушание, обвиняют: {suspect}' if said['stage'] == 'opened'
                        else f"слушание закрыто, {suspect}: {_VERDICTS.get(said['resolution'], 'обвинение не прошло')}")
    result, when = [], moments(doc)
    for window, rows in sorted(windows.items()):
        rows += [f"показали столу: {'; '.join(f'{owner} — ' + ', '.join(shown) for owner, shown in finds[window].items())}"] if window in finds else []
        question = question_of(case_doc, {**doc, 'final': None, 'clock': {**doc['clock'], 'window_idx': window, 'phase': 'investigation'}}, tasks)
        if question or rows:
            name = moment_name(when[window]) if window in when else 'Раньше'
            result.append(f'{name[0].upper()}{name[1:]}. ' + (f'Вопрос стола: «{question}» ' if question else '') + '; '.join(rows))
    return result


def forgotten(case_doc, doc, renderer, talk, seed: str) -> str | None:
    """A find or a guess of an earlier window that the talk going on does not mention, for the host to start from: left to himself
    he goes on with his own last words. Another one every time; None when there is nothing to recall."""
    titles, laid = {row['id']: _title_of(row) for row in case_doc['observations']}, {row['id']: row for row in doc['public']['board']}
    heard, rows = {_stem(word) for line in talk for word in _WORD.findall(line)}, []
    for event in doc['public']['chronicle']:
        row = laid.pop(event['payload']['board_id'], None) if event['kind'] == 'board' else None
        who = row and shown_by(doc, row['owner_account_id'])
        if not who or event['window_idx'] >= doc['clock']['window_idx']:
            continue
        said = titles.get(row['observation_id']) if row['observation_id'] else row['text']
        words = {_stem(word) for word in _WORD.findall(said or '') if len(word) > 4}
        if words and len(words & heard) * 2 < len(words):
            rows.append(f"{renderer.looks[who]['title']} раньше " + (f'показывает столу находку «{said}»' if row['observation_id']
                        else f'высказывает догадку: «{_short(said, 160)}»') + '. Сейчас за столом о ней не вспоминают.')
    return shuffled(rows, seed, str)[0] if rows else None


def _can_be_done(case_doc, doc, traces) -> list[dict[str, Any]]:
    pocketed = in_pockets(case_doc, doc, traces)
    return [row for row in open_deeds(case_doc, doc) if row['action'] not in pocketed]


def leads(case_doc, doc, seed: str, traces=None) -> list[str]:
    """A few of the open deeds with their rooms, others every time."""
    return [f"{row['place']}: {row['label']}" for row in shuffled(_can_be_done(case_doc, doc, traces), seed, lambda row: row['action'])[:LEADS]]


def deal_offers(case_doc, doc, seed: str, *, heroes=(), dealt=(), traces=None) -> list[dict[str, str]]:
    """What the host lays before the table: two open deeds in different rooms and one hero to ask, not the ones ``dealt`` before.

    One of the deeds is in the room where most of the heroes begin: many can play it on the spot, without a walk."""
    homes = Counter(row['home'] for row in case_doc['characters'])
    common = max(sorted(homes), key=homes.get)
    deeds = sorted(shuffled(_can_be_done(case_doc, doc, traces), seed, lambda row: row['action']), key=lambda row: row['action'] in dealt)
    here, away = ([row for row in deeds if (row['location'] == common) is near] for near in (True, False))
    laid = here[:1] + away[:1]
    laid += [row for row in away if row['location'] not in {taken['location'] for taken in laid}][:2 - len(laid)]
    asked = sorted(shuffled(heroes, seed, str), key=lambda who: who in dealt)[:1]
    return [{'action': row['action']} for row in laid] + [{'hero': who} for who in asked]


def answering(looks, voices, heroes, here=None) -> list[dict[str, Any]]:
    """The heroes one may ask, numbered in the order of ``heroes`` (kept with the job); those who are not ``here`` any more
    are left out and the other numbers stay. ``called`` — words that mean this hero and nobody else in the house."""
    words = call_words(looks, voices['heroes'], heroes)
    return [{'id': f'h{i:02d}', 'name': looks[who]['title'], 'called': [word for word, owner in words.items() if owner == who]}
            for i, who in enumerate(heroes, 1) if here is None or who in here]


def told_offers(case_doc, doc, offers, answers=(), heroes=()) -> list[dict[str, str]]:
    """The same for the model: a deed has a number of its own, a hero the one he has in ``answers``."""
    deeds, names = {row['action']: f"{row['place']}: {row['label']}" for row in open_deeds(case_doc, doc)}, {row['id']: row['name'] for row in answers}
    numbers = {who: f'h{i:02d}' for i, who in enumerate(heroes, 1)}
    return [{'id': f'o{i:02d}', 'text': deeds[row['action']]} if 'action' in row else
            {'id': numbers[row['hero']], 'text': f"Расспросить за столом: {names[numbers[row['hero']]]}"}
            for i, row in enumerate(offers, 1) if row.get('action') in deeds or numbers.get(row.get('hero')) in names]


_BELIEVE = frozenset('верю верь верьте верит верят'.split())   # not a case of «Вера»


def _names_in(text: str, answers) -> tuple[set[str], set[str]]:
    """(whom of the heroes the words name, whom they speak to). «Сторож молчит» and «пастор, сторож» in one row name people
    and speak to nobody: only a single name cut off in its sentence does."""
    said = [word for word in _WORD.findall(text) if _fold(word) not in _BELIEVE]
    known = {word: row['id'] for row in answers for word in {*row['called'], _fold(row['name'])}}
    named = {owner for name, owner in known.items() if any(_case_of(word, name) or name == 'дочь' and _fold(word).startswith('дочер') for word in said)}
    spoken_to = set()
    for sentence in re.split(r'(?<=[.!?…])\s+|\n', text):
        parts = [_WORD.findall(_fold(part)) for part in re.split(r'[,!?.…:;—]', sentence)]
        called = {known[word] for words in parts if words and all(word in known or word in _POLITE for word in words) for word in words if word in known}
        if len(called) == 1 and addressed(sentence, known, opening=False):
            spoken_to |= called
    return named, spoken_to


def buttons_of(payload: dict[str, Any], answer: dict[str, Any]) -> list[str]:
    """Numbers of the deeds and of the one hero that the host has called to, as he marked them himself. A hero he speaks to gets his
    button even unmarked: heroes answer people and not the host, so without it the question hangs in the air.

    A hero's number stands only when his words do name that hero and speak to no other one: a button must do what is said
    above it. A wrong number is dropped and nobody is put in its place."""
    picked = list(dict.fromkeys(answer['buttons']))
    deeds = [row['id'] for row in payload['offers'] if row['id'].startswith('o') and row['id'] in picked]
    named, spoken_to = _names_in(answer['text'], payload['answers'])
    return deeds + ([number for number in picked if number in named and (not spoken_to or number in spoken_to)] or sorted(spoken_to))[:1]


def laid_offers(view: dict[str, Any], marks, text: str, answers=(), here=()) -> list[dict[str, str]]:
    """What stands under words of the host already said. ``marks`` — ``buttons_of`` kept with them, None for words that carry no
    marks (authored ones, or said before the marks): a hero then stays unless they call to somebody else.
    ``answers`` are the numbered heroes ``here``."""
    offers, heroes = view.get('offers') or [], view.get('heroes') or []
    if marks is not None:
        return ([row for i, row in enumerate(offers, 1) if 'action' in row and f'o{i:02d}' in marks]
                + [{'hero': who} for i, who in enumerate(heroes, 1) if f'h{i:02d}' in marks])
    named, spoken_to = _names_in(text, answers)
    numbers = {who: f'h{i:02d}' for i, who in enumerate(here, 1)}
    fits = lambda number: number in spoken_to if spoken_to else number in named or not named
    return [row for row in offers if 'action' in row or fits(numbers.get(row['hero']))]


def offers_for(case_doc, doc, offers, *, known, heroes) -> list[dict[str, str]]:
    """The same for one player's screen: without what this player has already found and without heroes that have left."""
    deeds = {row['action']: row for row in open_deeds(case_doc, doc) if not row['gives'] <= known}
    return [{'action_id': row['action'], 'label': deeds[row['action']]['label'], 'location': deeds[row['action']]['location']} if 'action' in row
            else {'character_id': row['hero']} for row in offers if row.get('action') in deeds or row.get('hero') in heroes]


def host_request(*, token: str, kind: str, case_doc, doc, voices, rules, line, talk, opener=None, news=None, heroes=(), here=None, silent=(), why=None, move=None, offers=()) -> dict[str, Any]:
    """The host sees what the whole table sees, so there is nothing for it to give away.

    ``heroes`` — whom the game spoke for when it gave him the word, ``here`` — who of them still answers;
    ``silent`` — titles of those whose players have not said a word yet;
    ``why`` — what made the game give him the word; ``move`` — an authored way to stir the table;
    ``offers`` — the deeds he may put as buttons under his words, see ``deal_offers`` and ``buttons_of``."""
    renderer = Renderer(case_doc, doc)
    players = [renderer.looks[row['character_id']]['title'] for row in doc['players'] if row['status'] in {'active', 'fog'}]
    if opener is None and kind in {'host_remark', 'host_call'}:
        opener = forgotten(case_doc, doc, renderer, talk, token)
    answers = answering(renderer.looks, voices, heroes, here)
    return {
        'request_token': token, 'kind': kind,
        'manner': voices['host']['manner'], 'how': how_to_play(case_doc, rules, tasks=bool(voices.get('tasks'))),
        'now': table_now(case_doc, doc, rules, renderer, voices.get('tasks')),
        'story': _story(case_doc, renderer), 'diary': diary(case_doc, doc, renderer, voices.get('tasks')),
        'board': board_notes(case_doc, doc, renderer), 'household': household(renderer), 'players': players,
        'silent': list(silent), 'answers': answers,
        'places': [row['name'] for row in case_doc['locations']], 'leads': leads(case_doc, doc, token, voices.get('traces')),
        'why': why, 'move': move, 'offers': told_offers(case_doc, doc, offers, answers, heroes), 'news': news, 'start_from': opener, 'talk': talk, 'line': line,
    }


def trim_request(payload: dict[str, Any], size, limit: int) -> dict[str, Any]:
    """Drop the oldest lines, then the oldest windows of the diary, then the rest until the request fits; the asked line always stays."""
    payload = dict(payload, talk=list(payload['talk']), board=list(payload['board']), diary=list(payload['diary']))
    for name, kept in (('talk', TALK_KEPT), ('diary', 1), ('talk', 0), ('board', 0), ('diary', 0)):
        while size(payload) > limit and len(payload[name]) > kept:
            payload[name].pop(0)
    return payload


_MARKUP = re.compile(r'https?:|www\.|[<>{}\[\]`*#_|\\]|(?<!\d)@\w')
_SERVICE = re.compile(r'\b(?:you_know|you_keep|not_seen|request_token|[bhkox]\d\d|json|промпт\w*|языков\w+ модел\w+|нейросет\w+|искусственн\w+ интеллект\w*)\b', re.I)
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
    """Numbers said, without the numbers of the rows of a request."""
    return {number for text in texts for number in re.findall(r'\d+', re.sub(r'\b[bhkox]\d\d\b', '', text))}


def check_reply(payload: dict[str, Any], answer: Any) -> tuple[str, tuple[str, ...], bool] | None:
    """(text, used facts, asks for an action) or None: the line is not shown and the hero stays silent."""
    return None if refusal_of(payload, answer) else (unicodedata.normalize('NFC', answer['text']).strip(), tuple(dict.fromkeys(answer['used'])),
        bool(payload['kind'] != 'hero_reply' and answer['wants_action'] and payload['line'] is not None))


def refusal_of(payload: dict[str, Any], answer: Any) -> str | None:
    """Why an answer cannot be shown, or None. The word goes to the log: it names the rule, never what was said.

    Refused: a foreign shape, markup, letters of another language, talk about the machine, a confession nobody gave
    the hero, a mark of another find given to the one shown, a find given to one who has not laid it, a number or a name that is not in the request (a player would
    take such a detail for a clue), and a long line said word for word before."""
    host = payload['kind'] != 'hero_reply'
    fields = {'request_token', 'kind', 'text', 'used'} | ({'wants_action', 'buttons'} if host else set())
    if (type(answer) is not dict or set(answer) != fields or answer['request_token'] != payload['request_token']
            or answer['kind'] != payload['kind'] or type(answer['text']) is not str or type(answer['used']) is not list
            or host and (type(answer['wants_action']) is not bool or type(answer['buttons']) is not list
                         or any(type(item) is not str for item in answer['buttons']))):
        return 'shape'
    known = {row['id'] for row in payload.get('you_know', ())}
    admitted = any(item.startswith('x') for item in known)
    if any(type(item) is not str for item in answer['used']) or not set(answer['used']) <= known:
        return 'used'
    text = unicodedata.normalize('NFC', answer['text']).strip()
    if not 1 <= len(text) <= MAX_REPLY or any(unicodedata.category(c) == 'Cc' and c != '\n' for c in text):
        return 'length'
    if _MARKUP.search(text):
        return 'markup'
    if len(text) >= REPEAT_FROM and any(line.endswith(': ' + _short(text, MAX_REPLY)) for line in payload.get('talk', ())):
        return 'repeat'
    if _speaks_of_machine(payload, text):
        return 'machine'
    if host and _wrong_owner(payload, text):
        return 'owner'
    if not host and not admitted and confesses(text):
        return 'confession'
    if not host and _borrowed(payload, text):
        return 'borrowed'
    asked = list(_said_in({k: v for k, v in payload.items() if k not in {'request_token', 'kind'}}))
    if foreign_letters(text, asked):
        return 'letters'
    if _numbers([text]) - _numbers(asked) or invented_hours(text, asked):
        return 'number'
    heard = {word for said in asked for word in _WORD.findall(said)}
    lexicon, names = {_stem(word) for word in heard} | _COMMON, [word for word in heard if word[0].isupper()]
    for match in _WORD.finditer(text):
        word = match.group(0)
        if word[0].isupper() and not _SENTENCE.search(text[:match.start()]) and _stem(word) not in lexicon and not any(
                _case_of(word, name) for name in names):
            return 'name'
    return None
