"""Appearance looks of roles and the pure renderer of authored text templates.

The kernel keeps raw templates ({c:id}, {t:id|case}, {g:id|m|f}); only projections render them for the
party's sealed looks. A look changes portrait, title and grammar, never the role, secrets, goals or proofs.
"""

from __future__ import annotations

import copy
import random
import re
import unicodedata
from typing import Any

TITLE_CASES = ("gen", "dat", "acc", "ins", "prep")
SELF = "@self"
_TOKEN = re.compile(r"\{([^{}]*)\}")
_LETTERS = re.compile(r"[^\W\d_]+")
_RUSSIAN = re.compile(r"[А-Яа-яЁё]+")
_SENTENCE_START = re.compile(r"(^\s*|[.!?…]\s+|\n\s*|[«„]\s*)$")


def foreign_letters(text: str, known) -> bool:
    """A model slips into another language, sometimes inside a word: «не dobrаться». Such a line is never shown.

    A whole word of another alphabet may only repeat one that the request already has; a mixed word never may."""
    slips = {run.casefold() for run in _LETTERS.findall(unicodedata.normalize("NFC", text)) if not _RUSSIAN.fullmatch(run)}
    if any(_RUSSIAN.search(run) for run in slips):
        return True
    return bool(slips) and not slips <= {run.casefold() for said in known for run in _LETTERS.findall(said)}


_CARDINAL = {form: hour % 12 for hour, forms in enumerate((
    "два двух двум", "три трех трем", "четыре четырех четырем", "пять пяти", "шесть шести", "семь семи", "восемь восьми",
    "девять девяти", "десять десяти", "одиннадцать одиннадцати", "двенадцать двенадцати"), 2) for form in forms.split()}
_ORDINAL = {root + end: hour % 12 for hour, root in enumerate((
    "перв", "втор", "третье", "четверт", "пят", "шест", "седьм", "восьм", "девят", "десят", "одиннадцат", "двенадцат"), 1)
    for end in (("го", "м") if root == "третье" else ("ого", "ом"))}
_HOUR = {**_CARDINAL, **_ORDINAL}
_ANY, _CARD, _ORD = ("|".join(sorted(words, key=len, reverse=True)) for words in (_HOUR, _CARDINAL, _ORDINAL))
_AT = r"\b(?:в|во|к|ко|с|со|до|около|после)\s+"
_TOLD = (rf"{_AT}(?:({_ANY})\s+(?:час(?:а|ов|у|ам)?|ночи|утра|вечера)\b|({_CARD})(?=\s*(?:[.,;:!?…»)—–]|$)))"
         rf"|\bчас(?:а|ов|ам)\s+{_AT}({_CARD})\b|\b(?:начал|половин)[аеу]\s+({_ORD})\b")
_HOUR_TOLD = re.compile(_TOLD)
# A request may name an hour more loosely: «в десять запираю кухню», «в полночь и три часа», «23:40».
_HOUR_KNOWN = re.compile(rf"{_TOLD}|\bв\s+({_CARD})\b(?!\s+(?:дн|дом|раз|прием))|\b({_CARD})\s+час(?:а|ов)\b")
_NOON = re.compile(r"\b(?:полноч|полдень|полудн)")
_DIGITS = re.compile(rf"(?:{_AT}|\bмежду\s+)([01]?[0-9]|2[0-4])\b|\b([01]?[0-9]|2[0-4])(?=:[0-5][0-9]|\s+час)")
_ONE_O_CLOCK = re.compile(_AT + r"час[ау]?\b")


def invented_hours(text: str, known) -> bool:
    """An hour told in words that the request does not have: «в три часа ночи» is a false clue, like «в 3 часа».

    Hours are compared on a twelve-hour dial, so «в одиннадцать вечера» repeats «23:00»."""
    fold = lambda value: value.casefold().replace("ё", "е")
    hours = lambda rule, value: {_HOUR[word] for match in rule.finditer(value) for word in match.groups() if word}
    text = fold(text)
    told = hours(_HOUR_TOLD, text) | ({1} if _ONE_O_CLOCK.search(text) else set())
    for said in map(fold, known if told else ()):
        told -= hours(_HOUR_KNOWN, said) | {int(a or b) % 12 for a, b in _DIGITS.findall(said)}
        told -= ({0} if _NOON.search(said) else set()) | ({1} if _ONE_O_CLOCK.search(said) else set())
    return bool(told)


def looks_of(character: dict[str, Any]) -> list[dict[str, Any]]:
    """Materialized looks; a character without looks has one implicit look from its top-level fields."""
    base = {"id": "base", "gender": character["gender"], "age": None, "title": character["title"],
            "title_forms": character["title_forms"], "bio": character["bio"], "art": character.get("art")}
    for key in ("name", "public"):   # optional: present only when the case authored them
        if key in character:
            base[key] = character[key]
    authored = character.get("looks")
    if not authored:
        return [copy.deepcopy(base)]
    result = []
    for look in authored:
        row = copy.deepcopy(base)
        row.update(copy.deepcopy(look))
        result.append(row)
    return result


def pick_looks(case_doc: dict[str, Any], rng: random.Random) -> dict[str, str]:
    """Seeded choice for every character with authored looks, in character-id order."""
    picked = {}
    for character in sorted(case_doc["characters"], key=lambda c: c["id"]):
        looks = character.get("looks")
        if looks:
            picked[character["id"]] = looks[rng.randrange(len(looks))]["id"]
    return picked


def chosen_looks(case_doc: dict[str, Any], doc: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    """The look of every character for this party; states without sealed.looks use the default look."""
    sealed = (doc or {}).get("sealed", {}).get("looks", {})
    result = {}
    for character in case_doc["characters"]:
        looks = looks_of(character)
        wanted = sealed.get(character["id"])
        result[character["id"]] = next((look for look in looks if look["id"] == wanted), looks[0])
    return result


def public_look(look: dict[str, Any]) -> dict[str, Any]:
    """What everyone sees of a hero; name and public line only when the case authored them."""
    result = {key: copy.deepcopy(look[key]) for key in ("id", "gender", "age", "title", "title_forms", "art")}
    for key in ("name", "public"):
        if look.get(key) is not None:
            result[key] = copy.deepcopy(look[key])
    return result


class Renderer:
    """Renders template bodies for one party and one reader (viewer_character for {g:@self|..})."""

    def __init__(self, case_doc: dict[str, Any], doc: dict[str, Any] | None = None, viewer_character: str | None = None):
        self.looks = chosen_looks(case_doc, doc)
        self.viewer = viewer_character
        self.names = {}
        for row in (doc or {}).get("players", []) + (doc or {}).get("npcs", []):
            self.names[row["character_id"]] = row["name"]

    def _gender(self, target: str) -> str:
        key = self.viewer if target == SELF else target
        look = self.looks.get(key) if key else None
        return look["gender"] if look else "m"

    def text(self, text: str) -> str:
        if "{" not in text:
            return text
        out, last = [], 0
        for match in _TOKEN.finditer(text):
            out.append(text[last:match.start()])
            head = "".join(out)
            kind, _, rest = match.group(1).partition(":")
            if kind == "g":
                target, male, female = (rest.split("|") + ["", ""])[:3]
                value = female if self._gender(target) == "f" else male
            elif kind == "c":
                # The hero's own name from its look; a player's label never enters case text.
                look = self.looks.get(rest)
                value = (look or {}).get("name") or self.names.get(rest)
                if value is None:   # no party name (e.g. a case preview): the role title, cased like {t:}
                    value = look["title"] if look else rest
                    if value and not _SENTENCE_START.search(head):
                        value = value[0].lower() + value[1:]
            elif kind == "t":
                target, _, form = rest.partition("|")
                look = self.looks.get(target)
                if look is None:
                    value = target
                else:
                    value = look["title_forms"][form] if form in TITLE_CASES else look["title"]
                    if value and not _SENTENCE_START.search(head):
                        value = value[0].lower() + value[1:]
            else:
                value = match.group(0)
            out.append(value)
            last = match.end()
        out.append(text[last:])
        return "".join(out)

    def body(self, body: dict[str, Any] | None) -> dict[str, Any] | None:
        if body is None:
            return None
        result = copy.deepcopy(body)
        result["text"] = self.text(body["text"])
        return result

    def tree(self, value: Any) -> Any:
        """Copy of value with every authored Body ({"text", "mentions"}) rendered."""
        if isinstance(value, dict):
            if set(value) == {"text", "mentions"} and isinstance(value["text"], str):
                return self.body(value)
            return {key: self.tree(child) for key, child in value.items()}
        if isinstance(value, list):
            return [self.tree(child) for child in value]
        return value


def premise(case_doc: dict[str, Any], renderer: Renderer) -> dict[str, str]:
    """What the case opens with, in the author's words: where we are and what happened. Known to the whole table."""
    setting = case_doc.get("setting") or {}
    return {key: renderer.text(setting[key]["text"]) for key in ("blurb", "crime") if setting.get(key)}


def render_text(text: str, case_doc: dict[str, Any], doc: dict[str, Any] | None = None,
                viewer_character: str | None = None) -> str:
    return Renderer(case_doc, doc, viewer_character).text(text)


def render(body: dict[str, Any], case_doc: dict[str, Any], doc: dict[str, Any] | None = None,
           viewer_character: str | None = None) -> dict[str, Any]:
    return Renderer(case_doc, doc, viewer_character).tree(body)
