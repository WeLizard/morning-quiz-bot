"""Pure UTC and civil-time calculations for the night case core rules."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

UTC = timezone.utc


def _utc(value: datetime) -> datetime:
    if not isinstance(value, datetime) or value.tzinfo is None or value.utcoffset() != timedelta(0):
        raise ValueError("expected aware UTC datetime")
    return value.astimezone(UTC)


def _parse(value: str) -> datetime:
    if not isinstance(value, str) or not value.endswith("Z"):
        raise ValueError("expected canonical UTC timestamp")
    result = datetime.fromisoformat(value[:-1] + "+00:00")
    if result.isoformat(timespec="microseconds").replace("+00:00", "Z") != value and result.isoformat().replace("+00:00", "Z") != value:
        raise ValueError("noncanonical UTC timestamp")
    return result


def _stamp(value: datetime) -> str:
    return _utc(value).isoformat().replace("+00:00", "Z")


def _civil_slot(day: date, hhmm: str, tz: ZoneInfo) -> datetime:
    hour, minute = map(int, hhmm.split(":"))
    naive = datetime.combine(day, time(hour, minute))
    valid = []
    for fold in (0, 1):
        local = naive.replace(tzinfo=tz, fold=fold)
        candidate = local.astimezone(UTC)
        if candidate.astimezone(tz).replace(tzinfo=None) == naive:
            valid.append(candidate)
    if valid:
        return max(valid)
    # A gap is short (civil DST transitions); locate its first valid minute.
    probe = naive
    for _ in range(24 * 60 + 1):
        probe += timedelta(minutes=1)
        for fold in (0, 1):
            local = probe.replace(tzinfo=tz, fold=fold)
            candidate = local.astimezone(UTC)
            if candidate.astimezone(tz).replace(tzinfo=None) == probe:
                return candidate
    raise ValueError("no valid local instant after gap")


def next_slot(after_utc: datetime, tz: str, rules) -> datetime:
    after = _utc(after_utc)
    if tz != rules.timezone:
        raise ValueError("timezone mismatch")
    zone = ZoneInfo(tz)
    day = after.astimezone(zone).date()
    for offset in range(0, 370):
        candidates = {_civil_slot(day + timedelta(days=offset), slot, zone) for slot in rules.slots}
        later = [value for value in candidates if value > after]
        if later:
            return min(later)
    raise ValueError("no next slot")


def after_quiet(at_utc: datetime, tz: str, rules) -> datetime:
    instant = _utc(at_utc)
    if tz != rules.timezone:
        raise ValueError("timezone mismatch")
    zone = ZoneInfo(tz)
    local = instant.astimezone(zone)
    hhmm = local.strftime("%H:%M")
    start, end = rules.quiet_start, rules.quiet_end
    if start < end:
        quiet = start <= hhmm < end
        end_day = local.date()
    else:
        quiet = hhmm >= start or hhmm < end
        end_day = local.date() + timedelta(days=1) if hhmm >= start else local.date()
    if not quiet:
        return instant
    return max(instant, _civil_slot(end_day, end, zone))


# The parts of a day as the table hears them: from which hour, the word for it, «when», and the picture of the house.
_DAY_BREAKS = 6
_PARTS = ((6, "morning", "утро", "утром"), (11, "noon", "полдень", "в полдень"), (14, "afternoon", "после полудня", "после полудня"),
          (17, "evening", "вечер", "вечером"), (21, "night", "ночь", "ночью"))
PART_WORDS = {part: (name, when) for _, part, name, when in _PARTS}


def _part_of(hour: int) -> str:
    return next((part for start, part, *_ in reversed(_PARTS) if hour >= start), "night")


def moment_at(first: str, opened: str, tz: str) -> dict:
    """The place of a window in the days of the case: ``{"day": 3, "part": "evening"}``; ``first`` — when the case began.

    Nobody at the table counts windows (survey, 2026-12-30), they say «вечером на третий день». The day is the civil one of the
    party's own time zone and breaks at six in the morning: a night talk after midnight still belongs to the evening before it."""
    began, local = (_parse(value).astimezone(ZoneInfo(tz)) for value in (first, opened))
    day = ((local - timedelta(hours=_DAY_BREAKS)).date() - (began - timedelta(hours=_DAY_BREAKS)).date()).days + 1
    return {"day": day, "part": _part_of(local.hour)}


def moments(doc) -> dict[int, dict]:
    """Every window that has opened -> ``moment_at``. ``again``: the one before opened in the same part of the same day, because
    everybody was done early."""
    opened = [e["payload"] for e in doc["public"]["chronicle"] if e["kind"] == "window" and e["payload"]["opened_at"]]
    result, last = {}, None
    for said in opened:
        moment = moment_at(opened[0]["opened_at"], said["opened_at"], doc["clock"]["timezone"])
        result[said["window_idx"]] = {**moment, "again": moment == last}
        last = moment
    return result


def moment_name(moment, *, when: bool = False) -> str:
    """«вечер 3-го дня», with ``when`` — «вечером 3-го дня»."""
    return f"{PART_WORDS[moment['part']][1 if when else 0]} {moment['day']}-го дня"


def timetable(clock, rules) -> dict[int, str]:
    """Windows still to come -> when each opens if nobody hurries the game: UTC stamps, the last one is the final hearing."""
    result, at = {}, clock["closes_at"]
    for window in range(clock["window_idx"] + 1, rules.window_count + 1):
        if at is None:
            break
        result[window] = at
        at = _stamp(after_quiet(next_slot(_parse(at), rules.timezone, rules), rules.timezone, rules))
    return result


def calendar_of(doc, rules) -> dict:
    """The days of the case for a screen, the same for everybody: when each window opened and when the next ones will."""
    past = moments(doc)
    began = next((e["payload"]["opened_at"] for e in doc["public"]["chronicle"] if e["kind"] == "window" and e["payload"]["opened_at"]), None)
    return {"slots": list(rules.slots), "count": rules.window_count, "accuse_from": rules.first_accusation_window,
            "past": {str(window): moment for window, moment in past.items()},
            "ahead": {str(window): {"at": at, **moment_at(began or at, at, rules.timezone)} for window, at in timetable(doc["clock"], rules).items()}}


def extend_deadline(clock, until: datetime, rules, now: datetime):
    """More time for the open window by an operator's decision: only later, at most a day more, never into the quiet hours."""
    from .night_case_state import Clock

    now, until = _utc(now), _utc(until)
    data = clock.document()
    if data["phase"] not in {"investigation", "final_hearing"}:
        raise ValueError("no open window")
    closes = _parse(data["closes_at"])
    if now >= closes:
        raise ValueError("the window is over")
    if not closes < until <= closes + timedelta(days=1):
        raise ValueError("the new end must be later, by a day at most")
    if after_quiet(until, data["timezone"], rules) != until:
        raise ValueError("the new end falls into the quiet hours")
    data["closes_at"] = _stamp(until)
    data["timer_seq"] += 1
    return Clock.from_document(data)


def resume_deadline(clock, outage: dict, rules, now: datetime):
    """Record a confirmed outage and, once, extend a deadline it covered."""
    from .night_case_state import Clock, canonical_hash

    now = _utc(now)
    if type(outage) is not dict or set(outage) != {"outage_id", "unavailable_from", "resumed_at"}:
        raise ValueError("invalid outage")
    outage_id = outage["outage_id"]
    if not isinstance(outage_id, str) or not 1 <= len(outage_id) <= 120:
        raise ValueError("invalid outage id")
    start, resumed = _parse(outage["unavailable_from"]), _parse(outage["resumed_at"])
    if start > resumed or resumed != now:
        raise ValueError("outage time mismatch")
    fingerprint = canonical_hash(outage)
    data = clock.document()
    for prior in data["resume_receipts"]:
        if prior["outage_id"] == outage_id:
            if prior["payload_hash"] != fingerprint:
                raise ValueError("outage id conflict")
            return clock
    data["resume_receipts"].append({"outage_id": outage_id, "payload_hash": fingerprint})
    deadline = _parse(data["closes_at"]) if data["closes_at"] is not None else None
    if deadline is not None and start <= deadline <= resumed:
        duration = resumed - start
        seconds = min(rules.outage_extension_max_seconds, max(rules.outage_extension_min_seconds, duration.total_seconds()))
        data["closes_at"] = _stamp(after_quiet(now + timedelta(seconds=seconds), data["timezone"], rules))
        data["timer_seq"] += 1
    return Clock.from_document(data)
