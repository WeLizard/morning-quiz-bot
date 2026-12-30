import unittest
from datetime import datetime, timezone

from domain.night_case_state import BRISK, CALM, PACES, STEADY, Clock, RulesSnapshot, rules_snapshot
from domain.night_case_time import (after_quiet, calendar_of, extend_deadline, moment_at, moment_name, moments, next_slot, resume_deadline,
                                    timetable)


def utc(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


class TimeTests(unittest.TestCase):
    def setUp(self):
        self.rules = rules_snapshot("Europe/Berlin")

    def test_slot_strict_and_minimum_is_callers_responsibility(self):
        self.assertEqual(next_slot(utc("2026-01-01T07:30:00Z"), "Europe/Berlin", self.rules), utc("2026-01-01T08:00:00Z"))
        self.assertEqual(next_slot(utc("2026-01-01T08:00:00Z"), "Europe/Berlin", self.rules), utc("2026-01-01T18:00:00Z"))

    def test_quiet_boundary(self):
        self.assertEqual(after_quiet(utc("2026-01-01T22:00:00Z"), "Europe/Berlin", self.rules), utc("2026-01-02T07:00:00Z"))
        self.assertEqual(after_quiet(utc("2026-01-01T21:59:59Z"), "Europe/Berlin", self.rules), utc("2026-01-01T21:59:59Z"))

    def test_fold_uses_later_utc(self):
        d = self.rules.document()
        d["slots"] = ["02:30"]
        from domain.night_case_state import RulesSnapshot
        custom = RulesSnapshot.from_document(d, allow_custom=True)
        self.assertEqual(next_slot(utc("2026-10-25T00:00:00Z"), "Europe/Berlin", custom), utc("2026-10-25T01:30:00Z"))

    def test_gap_uses_next_valid_instant(self):
        d = self.rules.document()
        d["slots"] = ["02:30"]
        from domain.night_case_state import RulesSnapshot
        custom = RulesSnapshot.from_document(d, allow_custom=True)
        self.assertEqual(next_slot(utc("2026-03-28T23:00:00Z"), "Europe/Berlin", custom), utc("2026-03-29T01:00:00Z"))

    def test_resume_one_extension_only_when_deadline_in_outage(self):
        clock = Clock.from_document({"timezone":"Europe/Berlin","window_idx":1,"window_seq":1,"timer_seq":1,"opened_at":"2026-01-01T08:00:00Z","closes_at":"2026-01-01T18:00:00Z","early_not_before":"2026-01-01T08:30:00Z","slot_cursor":None,"phase":"investigation","opening_pending":False,"freeze_at":None,"forget_at":None,"resume_receipts":[]})
        outage = {"outage_id":"outage1","unavailable_from":"2025-12-31T12:00:00Z","resumed_at":"2026-01-01T18:00:00Z"}
        changed = resume_deadline(clock,outage,self.rules,utc("2026-01-01T18:00:00Z"))
        self.assertEqual(changed.closes_at,"2026-01-02T07:00:00Z")
        self.assertEqual(changed.timer_seq,2)
        self.assertEqual(resume_deadline(changed,outage,self.rules,utc("2026-01-01T18:00:00Z")).document(),changed.document())
        conflicting = {**outage, "unavailable_from": "2025-12-31T13:00:00Z"}
        with self.assertRaises(ValueError):
            resume_deadline(changed, conflicting, self.rules, utc("2026-01-01T18:00:00Z"))

    def test_resume_outside_deadline_does_not_rewind_clock(self):
        clock = Clock.from_document({"timezone":"Europe/Berlin","window_idx":1,"window_seq":1,"timer_seq":1,"opened_at":"2026-01-01T08:00:00Z","closes_at":"2026-01-01T18:00:00Z","early_not_before":"2026-01-01T08:30:00Z","slot_cursor":None,"phase":"investigation","opening_pending":False,"freeze_at":None,"forget_at":None,"resume_receipts":[]})
        outage = {"outage_id":"outage2","unavailable_from":"2026-01-01T09:00:00Z","resumed_at":"2026-01-01T10:00:00Z"}
        changed = resume_deadline(clock, outage, self.rules, utc("2026-01-01T10:00:00Z"))
        self.assertEqual(changed.closes_at, clock.closes_at)
        self.assertEqual(changed.timer_seq, clock.timer_seq)
        self.assertEqual(len(changed.resume_receipts), 1)

    def test_operator_extends_only_an_open_window_and_only_to_a_waking_hour_within_a_day(self):
        doc = {"timezone":"Europe/Berlin","window_idx":1,"window_seq":1,"timer_seq":1,"opened_at":"2026-01-01T21:00:00Z","closes_at":"2026-01-02T08:00:00Z","early_not_before":"2026-01-01T21:30:00Z","slot_cursor":None,"phase":"investigation","opening_pending":False,"freeze_at":None,"forget_at":None,"resume_receipts":[]}
        clock, now = Clock.from_document(doc), utc("2026-01-01T22:00:00Z")
        changed = extend_deadline(clock, utc("2026-01-02T18:00:00Z"), self.rules, now)
        self.assertEqual(changed.document(), {**clock.document(), "closes_at": "2026-01-02T18:00:00Z", "timer_seq": 2})
        for until, at in (("2026-01-02T08:00:00Z", now), ("2026-01-02T07:30:00Z", now), ("2026-01-03T08:00:01Z", now),
                          ("2026-01-02T23:00:00Z", now), ("2026-01-02T18:00:00Z", utc("2026-01-02T08:00:00Z"))):
            with self.subTest(until=until, at=at), self.assertRaises(ValueError):
                extend_deadline(clock, utc(until), self.rules, at)

    def test_clock_rejects_short_open_window(self):
        document = {"timezone":"Europe/Berlin","window_idx":1,"window_seq":1,"timer_seq":1,"opened_at":"2026-01-01T08:00:00Z","closes_at":"2026-01-01T08:00:02Z","early_not_before":"2026-01-01T08:00:01Z","slot_cursor":None,"phase":"investigation","opening_pending":False,"freeze_at":None,"forget_at":None,"resume_receipts":[]}
        with self.assertRaises(ValueError):
            Clock.from_document(document)


def party(opened, closes, tz="Europe/Moscow"):
    """What the calendar reads of a kernel: the windows that have opened and the clock."""
    said = [{"kind": "window", "payload": {"window_idx": i + 1, "opened_at": at}} for i, at in enumerate(opened)]
    return {"clock": {"window_idx": len(opened), "closes_at": closes, "timezone": tz}, "public": {"chronicle": said}}


class CalendarTests(unittest.TestCase):
    """Nobody at the table counts windows (survey, 2026-12-30): the days of the case and the clock tell the time."""

    def test_a_window_is_a_part_of_a_day_of_the_party_and_the_night_belongs_to_its_evening(self):
        first = "2026-12-24T18:30:00Z"   # 21:30 in Moscow
        for at, day, part in ((first, 1, "night"), ("2026-12-24T22:30:00Z", 1, "night"), ("2026-12-25T02:59:00Z", 1, "night"), ("2026-12-25T03:00:00Z", 2, "morning"),
                              ("2026-12-25T06:00:00Z", 2, "morning"), ("2026-12-25T10:00:00Z", 2, "noon"), ("2026-12-25T11:00:00Z", 2, "afternoon"),
                              ("2026-12-25T16:00:00Z", 2, "evening"), ("2026-12-30T16:00:00Z", 7, "evening")):
            with self.subTest(at=at):
                self.assertEqual(moment_at(first, at, "Europe/Moscow"), {"day": day, "part": part})
        self.assertEqual(moment_name({"day": 3, "part": "evening"}), "вечер 3-го дня")
        self.assertEqual(moment_name({"day": 3, "part": "evening"}, when=True), "вечером 3-го дня")

    def test_a_window_opened_early_in_the_same_part_of_the_day_is_told_apart(self):
        doc = party(["2026-12-24T06:00:00Z", "2026-12-24T14:10:00Z", "2026-12-24T16:00:00Z", "2026-12-25T06:00:00Z"], "2026-12-25T16:00:00Z")
        self.assertEqual({key: (row["part"], row["again"]) for key, row in moments(doc).items()},
                         {1: ("morning", False), 2: ("evening", False), 3: ("evening", True), 4: ("morning", False)})

    def test_every_pace_plays_the_same_windows_in_fewer_days(self):
        for pace, slots, days in ((CALM, ["09:00", "19:00"], 7), (STEADY, ["09:00", "13:00", "19:00"], 5), (BRISK, ["09:00", "13:00", "17:00", "21:00"], 4)):
            with self.subTest(pace=pace):
                rules = rules_snapshot("Europe/Moscow", pace)
                self.assertEqual(rules.slots, tuple(slots) if type(rules.slots) is tuple else slots)
                calendar = calendar_of(party(["2026-12-24T06:00:00Z"], after_quiet(next_slot(utc("2026-12-24T06:00:00Z"), "Europe/Moscow", rules), "Europe/Moscow", rules).isoformat().replace("+00:00", "Z")), rules)
                self.assertEqual((calendar["slots"], calendar["count"], calendar["accuse_from"]), (slots, 14, 3))
                self.assertEqual(list(calendar["past"]), ["1"])
                self.assertEqual(list(calendar["ahead"]), [str(i) for i in range(2, 15)])
                self.assertEqual(calendar["ahead"]["14"]["day"], days)
                hours = {f"{(utc(row['at']).hour + 3) % 24:02d}:00" for row in calendar["ahead"].values()}
                self.assertEqual(hours, set(slots), "new actions come by the timetable and at no other hour")

    def test_a_stopped_table_promises_nothing(self):
        self.assertEqual(timetable({"window_idx": 5, "closes_at": None}, rules_snapshot("Europe/Moscow")), {})

    def test_a_party_is_sealed_with_one_whole_pace(self):
        for pace, own in PACES.items():
            rules = rules_snapshot("Europe/Moscow", pace)
            self.assertEqual(RulesSnapshot.from_document(rules.document()).rules_hash, rules.rules_hash)
            day = len(own["slots"])
            self.assertEqual((own["afk_fog_windows"], own["freeze_after_idle_windows"]), (day, day * 3), "a whole day away, three idle days")
        mixed = {**rules_snapshot("Europe/Moscow", STEADY).document(), "afk_fog_windows": 2}
        with self.assertRaises(ValueError):
            RulesSnapshot.from_document(mixed)


if __name__ == "__main__":
    unittest.main()
