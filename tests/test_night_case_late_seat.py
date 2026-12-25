"""A player who came after the start sits down as a hero the game has played: what they get and what stays as it was."""
import copy
import json
import os
import random
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from domain.night_case_engine import _due, free_heroes, seat_late, start_open, step
from domain.night_case_projection import MenuChoice, available_actions, project
from domain.night_case_state import KernelState, PlayerActor, SystemActor, decode_state, encode_state, rules_snapshot
from domain.night_case_v2_format import compile_v2, load_v2

ROOT = Path(__file__).resolve().parents[1]
SOURCE = (ROOT / "content/night_city/manor_lake.case.json").read_bytes()
RAW = json.loads(SOURCE)
CASE = compile_v2(load_v2(SOURCE))
RULES = rules_snapshot("Europe/Berlin")
START = datetime(2026, 11, 15, 10, tzinfo=timezone.utc)
PLAYABLE = {c["id"] for c in RAW["characters"] if c["can_be_player"]}
SEEDS = int(os.environ.get("NIGHT_LATE_SEEDS", "3"))


def at(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


class Table:
    """One party driven through the public transitions, every one of which revalidates the whole state."""

    def __init__(self, heroes, seed=7):
        players = [{"account_id": f"a{i:02d}", "display_name": f"Игрок {i}", "character_id": hero, "look_id": None} for i, hero in enumerate(heroes)]
        self.last = start_open(CASE, RULES, {"players": players, "npc_name_pool": [f"Житель {i}" for i in range(1, 33)]}, game_id="g", seed=seed, now_utc=START)
        self.now, self.n = START, 0

    @property
    def doc(self):
        return self.last.state.document()

    def player(self, account):
        return next(p for p in self.doc["players"] if p["account_id"] == account)

    def do(self, account, kind, params=None):
        self.n += 1
        clock, me = self.doc["clock"], self.player(account)
        self.last = step(CASE, RULES, self.last.state, PlayerActor(account), {"command_id": f"command-{self.n}", "kind": kind, "params": params or {},
            "window_idx": clock["window_idx"], "window_seq": clock["window_seq"], "actor_seq": me["actor_seq"]}, now_utc=self.now)
        return self.last.receipt["code"]

    def tick(self):
        self.n += 1
        due, clock = _due(self.doc), self.doc["clock"]
        self.now = max(self.now, at(due["at"]))
        self.last = step(CASE, RULES, self.last.state, SystemActor(), {"command_id": f"command-{self.n}", "kind": "system.tick", "window_seq": clock["window_seq"],
            "timer_seq": clock["timer_seq"], "params": {"expected_due_at": due["at"]}}, now_utc=self.now)
        assert self.last.receipt["accepted"], self.last.receipt

    def sit(self, account, hero, name=None):
        self.last = seat_late(CASE, RULES, self.last.state, account_id=account, display_name=name or f"Гость {account}", character_id=hero, now_utc=self.now)
        return self.last


class LateSeatTests(unittest.TestCase):
    def setUp(self):
        self.table = Table(["investigator", "cook", "gardener"])

    def test_the_hero_goes_on_from_where_the_game_left_it(self):
        before = self.table.doc
        npc = next(n for n in before["npcs"] if n["character_id"] == "housekeeper")
        transition = self.table.sit("late", "housekeeper", "Опоздавший")
        after = transition.state.document()
        me = self.table.player("late")
        self.assertEqual((me["character_id"], me["name"], me["location"], me["ap"], me["status"]), ("housekeeper", "Опоздавший", npc["location"], 3, "active"))
        self.assertNotIn("housekeeper", {n["character_id"] for n in after["npcs"]})
        self.assertEqual(after["sealed"]["looks"], before["sealed"]["looks"])
        self.assertEqual((after["sealed"]["variant_id"], after["clock"]), (before["sealed"]["variant_id"], before["clock"]))
        for key in ("knowledge", "receipts", "hearing", "event_uses"):
            self.assertEqual([row for row in after[key] if row.get("account_id") != "late"] if after[key] else after[key], before[key])
        # Everybody hears that a player came; the recap of the start is only the newcomer's.
        self.assertEqual([(e["kind"], e["audience"]) for e in transition.events], [("player_joined", {"kind": "public"}), ("window_digest", {"kind": "accounts", "ids": ["late"]})])
        others = [e for e in after["private_events"] if e["kind"] == "window_digest" and e["audience"]["ids"] == ["a00"]]
        self.assertEqual(transition.events[1]["payload"], others[0]["payload"])
        self.assertEqual(decode_state(encode_state(transition.state), CASE, RULES).document(), after)

    def test_the_newcomer_sees_and_does_what_the_others_do(self):
        self.table.sit("late", "housekeeper")
        own = project(CASE, RULES, self.table.last.state, PlayerActor("late"))["self"]
        self.assertTrue(own["goal"] and own["role"]["title"] and own["secrets"])
        kinds = {e.quote.kind for e in available_actions(CASE, RULES, self.table.last.state, PlayerActor("late"), now_utc=self.table.now) if isinstance(e, MenuChoice)}
        self.assertLessEqual({"move", "act", "finish_window"}, kinds)
        # The hero no longer answers the others from the script.
        for account in ("a00", "a01", "a02", "late"):
            for entry in available_actions(CASE, RULES, self.table.last.state, PlayerActor(account), now_utc=self.table.now):
                if isinstance(entry, MenuChoice) and entry.quote.kind == "talk":
                    asked = json.loads(entry.quote.params)["dialogue_id"]
                    self.assertNotEqual(next(d["character"] for d in RAW["dialogues"] if d["id"] == asked), "housekeeper")
        self.assertEqual(self.table.do("late", "finish_window"), "accepted")

    def test_free_heroes_are_all_the_game_plays_and_say_nothing_about_the_truth(self):
        taken = {"investigator", "cook", "gardener"}
        self.assertEqual(set(free_heroes(RAW, self.table.doc)), PLAYABLE - taken)
        lists = {tuple(free_heroes(RAW, Table(["investigator", "cook", "gardener"], seed).doc)) for seed in range(25)}
        self.assertEqual(len(lists), 1)

    def test_refusals(self):
        state = self.table.last.state
        for message, args in {"already at the table": ("a00", "housekeeper", "Новое имя"), "hero is not free": ("late", "cook", "Гость"),
                              "duplicate name": ("late", "housekeeper", "игрок 1"), "invalid late player": ("late", "housekeeper", "")}.items():
            with self.assertRaisesRegex(ValueError, message):
                seat_late(CASE, RULES, state, account_id=args[0], display_name=args[2], character_id=args[1], now_utc=self.table.now)
        always_npc = next(c["id"] for c in RAW["characters"] if not c["can_be_player"])
        with self.assertRaisesRegex(ValueError, "hero is not free"):
            self.table.sit("late", always_npc)
        self.table.now = at(self.table.doc["clock"]["closes_at"])
        with self.assertRaisesRegex(ValueError, "no open window"):
            self.table.sit("late", "housekeeper")

    def test_a_ready_table_waits_for_the_newcomer(self):
        for account in ("a00", "a01", "a02"):
            self.assertEqual(self.table.do(account, "finish_window"), "accepted")
        before = self.table.doc["clock"]["timer_seq"]
        self.assertEqual(_due(self.table.doc)["reason"], "early")
        self.table.sit("late", "housekeeper")
        self.assertEqual(_due(self.table.doc)["reason"], "deadline")
        self.assertEqual(self.table.doc["clock"]["timer_seq"], before + 1)

    def test_a_later_window_opens_with_the_recap_of_the_previous_one(self):
        self.assertEqual(self.table.do("a00", "claim", {"text": "Я видел свет в окне."}), "accepted")
        self.table.tick()
        transition = self.table.sit("late", "housekeeper")
        digest = next(e for e in transition.events if e["kind"] == "window_digest")
        self.assertEqual((digest["window_idx"], digest["payload"]["window_idx"]), (2, 1))
        told = {e["event_id"]: e["kind"] for e in self.table.doc["public"]["chronicle"]}
        self.assertIn("board", {told[x] for x in digest["payload"]["event_ids"]})
        self.table.tick()
        self.assertEqual(self.table.doc["clock"]["window_idx"], 3)

    def test_only_the_first_two_days_are_open(self):
        for window in (2, 3, 4):
            self.table.tick()
            self.assertEqual(self.table.doc["clock"]["window_idx"], window)
            for account in ("a00", "a01", "a02"):       # somebody is at the table, so it does not freeze
                self.assertEqual(self.table.do(account, "seen"), "accepted")
        self.table.sit("late", "housekeeper")
        self.table.tick()
        self.assertEqual((self.table.doc["clock"]["window_idx"], free_heroes(RAW, self.table.doc)), (5, []))
        with self.assertRaisesRegex(ValueError, "late seats are closed"):
            self.table.sit("later", "gardener")

    def test_an_open_hearing_is_decided_by_those_who_were_there(self):
        for _ in range(2):
            self.table.tick()
            for account in ("a00", "a01", "a02"):
                self.assertEqual(self.table.do(account, "seen"), "accepted")
        form = next(e for e in available_actions(CASE, RULES, self.table.last.state, PlayerActor("a00"), now_utc=self.table.now)
                    if not isinstance(e, MenuChoice) and e.command_kind == "accuse")
        suspect = next(s for s in form.subject_ids if s in PLAYABLE - {"housekeeper", "investigator", "cook", "gardener"})
        self.assertEqual(self.table.do("a00", "accuse", {"suspect": suspect, "citations": []}), "accepted")
        self.assertNotIn(suspect, free_heroes(RAW, self.table.doc))
        self.table.sit("late", "housekeeper")
        vote = {"hearing_id": self.table.doc["hearing"]["id"], "choice": "oppose", "citations": []}
        self.assertEqual(self.table.do("late", "vote", vote), "action_unavailable")
        self.assertEqual(self.table.do("a01", "vote", vote), "accepted")
        for _ in range(2):                              # the vote of the next window is the last one
            self.table.tick()
        self.assertIsNone(self.table.doc["hearing"])

    def test_twelve_at_most(self):
        for i, hero in enumerate(free_heroes(RAW, self.table.doc)):
            self.table.sit(f"late{i}", hero)
        self.assertEqual(len(self.table.doc["players"]), 12)
        self.assertEqual(free_heroes(RAW, self.table.doc), [])

    def test_a_square_word_said_before_was_not_for_the_newcomer(self):
        self.assertEqual(self.table.do("a00", "say", {"channel": "square", "recipients": [], "text": "Кто где был?"}), "accepted")
        self.table.sit("late", "housekeeper")
        self.assertEqual(self.table.do("a01", "say", {"channel": "square", "recipients": [], "text": "На кухне."}), "accepted")
        self.assertIn("late", self.table.last.messages[0]["recipient_account_ids"])
        # A word said to everybody later must name the newcomer too.
        self.table.tick()
        self.assertEqual(self.table.do("a01", "say", {"channel": "square", "recipients": [], "text": "И вчера тоже."}), "accepted")
        doc = self.table.doc
        ref = next(r["result_ref"] for r in doc["receipts"] if r["result_ref"] and r["result_ref"].get("window_idx") == 2)
        ref["recipient_account_ids"].remove("late")
        with self.assertRaises(ValueError):
            KernelState.from_document(doc, CASE, RULES)

    def test_a_forged_late_seat_is_refused(self):
        self.table.sit("late", "housekeeper")
        good = self.table.doc

        def forged(change):
            doc = copy.deepcopy(good); change(doc)
            with self.assertRaises(ValueError):
                KernelState.from_document(doc, CASE, RULES)
        joined = next(i for i, e in enumerate(good["public"]["chronicle"]) if e["kind"] == "player_joined")
        forged(lambda d: d["public"]["chronicle"].pop(joined))
        forged(lambda d: d["public"]["chronicle"][joined]["payload"].update(character_id="lawyer"))
        forged(lambda d: d["personal_story"]["journal"].pop())
        forged(lambda d: d["personal_story"]["journal"][-1]["cause"].update(transition_key="join_9"))
        forged(lambda d: d["personal_story"]["journal"][-1]["entries"][0].update(account_id="a00"))


class LateSeatPlayTests(unittest.TestCase):
    """Parties of random legal moves to the end, with people sitting down in the middle of letters, talks and hearings."""

    FAVOURED = {"story_reply": 9, "act": 5, "talk": 4, "pin": 3, "archive_request": 3, "move": 2, "ghost_share": 3, "ghost_whisper": 3}

    def play(self, seed):
        rng, heroes = random.Random(seed), sorted(PLAYABLE - {"investigator"})
        table = Table(["investigator", *rng.sample(heroes, 3)], seed)
        joined = []
        while table.doc["final"] is None:
            doc = table.doc
            idx = doc["clock"]["window_idx"]
            for player in rng.sample(doc["players"], len(doc["players"])):
                account = player["account_id"]
                for _ in range(rng.randint(1, 4)):
                    entries = available_actions(CASE, RULES, table.last.state, PlayerActor(account), now_utc=table.now)
                    choices = [e.quote for e in entries if isinstance(e, MenuChoice) and e.quote.kind in self.FAVOURED]
                    forms = {e.command_kind: e for e in entries if not isinstance(e, MenuChoice)}
                    if "accuse" in forms and rng.random() < .15:
                        table.do(account, "accuse", {"suspect": rng.choice(forms["accuse"].subject_ids), "citations": []})
                    elif "vote" in forms and rng.random() < .8:
                        table.do(account, "vote", {"hearing_id": forms["vote"].hearing_id, "choice": rng.choice(["support", "support", "oppose"]), "citations": []})
                    elif rng.random() < .15:
                        table.do(account, "say", {"channel": "square", "recipients": [], "text": f"Слово {table.n}"})
                    elif choices:
                        quote = rng.choices(choices, [self.FAVOURED[q.kind] for q in choices])[0]
                        table.do(account, quote.kind, json.loads(quote.params))
                    if table.doc["final"] is not None: return table, joined
                free = free_heroes(RAW, table.doc)
                if free and rng.random() < .2:
                    hero = rng.choice(free)
                    table.sit(f"late{len(joined)}", hero)
                    joined.append((idx, hero))
            table.tick()
        return table, joined

    def test_random_parties_stay_whole(self):
        seated = 0
        for seed in range(SEEDS):
            with self.subTest(seed=seed):
                table, joined = self.play(seed)
                doc = table.doc
                seated += len(joined)
                self.assertEqual(len(doc["players"]), 4 + len(joined))
                self.assertEqual({r["account_id"] for r in doc["final"]["reward_facts"]}, {p["account_id"] for p in doc["players"]})
                self.assertEqual(decode_state(encode_state(table.last.state), CASE, RULES).document(), doc)
        self.assertGreater(seated, 0)


if __name__ == "__main__":
    unittest.main()
