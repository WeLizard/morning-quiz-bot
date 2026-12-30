"""What the heroes run by the game do by themselves: a find on the board and a call to a talk (domain/night_case_heroes.py)."""
import copy
import json
import unittest
from datetime import timedelta
from unittest.mock import patch
from zoneinfo import ZoneInfo

from domain.night_case_engine import step
from domain.night_case_heroes import (acted, call_of, calls_of, check_calls, check_shows, find_moment, find_of, hero_of, hero_owner, household,
    may_show, plain_find, shown_by, words_of)
from domain.night_case_projection import MenuChoice, available_actions
from domain.night_case_state import PlayerActor, SystemActor, decode_state, encode_state
from domain.night_case_talk import check_voices
from domain.night_case_tasks import _pockets, open_deeds, tasks_of
from tests.test_night_case_late_seat import CASE, PLAYABLE, RAW, ROOT, RULES, Table, at

VOICES = json.loads((ROOT / "content/night_city/manor_lake.voices.json").read_text(encoding="utf-8"))
SHOWS, HEROES = VOICES["shows"], VOICES["heroes"]
KEYS = {key for variant in RAW["variants"] for key in variant["key_proofs"]}
ACTIONS = {row["id"]: row for row in RAW["actions"]}
TABLE = ["investigator", "cook", "gardener", "doctor"]


class Party(Table):
    """A table where the heroes of the game are given their word."""

    def plan(self):
        busy = {task["action_id"] for task in tasks_of(RAW, self.doc, VOICES["tasks"]).values()}
        return find_of(RAW, self.doc, SHOWS, busy=busy)

    def lay(self, move, when=None):
        self.n += 1
        clock = self.doc["clock"]
        self.now = max(self.now, when or find_moment(self.doc, RULES) or self.now)
        self.last = step(CASE, RULES, self.last.state, SystemActor(), {"command_id": f"command-{self.n}", "kind": "system.hero_act",
            "window_seq": clock["window_seq"], "timer_seq": clock["timer_seq"], "params": move}, now_utc=self.now)
        return self.last.receipt["code"]

    def menu(self, account, kind, naming=""):
        """A move of the kind the player's menu offers now, about this thing or question."""
        entries = available_actions(CASE, RULES, self.last.state, PlayerActor(account), now_utc=self.now)
        return next((entry.quote for entry in entries if isinstance(entry, MenuChoice) and entry.quote.kind == kind and f'"{naming}"' in entry.quote.params), None)

    def walk(self, account, room):
        """Room after room by open doors; walking is free."""
        rooms, locked = {row["id"]: row["connects"] for row in RAW["locations"]}, {lock["location"] for lock in self.doc["public"]["locks"]}
        ways, seen = [[self.player(account)["location"]]], {self.player(account)["location"]}
        while ways[0][-1] != room:
            way = ways.pop(0)
            ways += [[*way, step_] for step_ in rooms[way[-1]] if step_ not in seen | locked]
            seen |= set(rooms[way[-1]])
        for stop in ways[0][1:]:
            assert self.do(account, "move", {"location": stop}) == "accepted"

    def look_in(self):
        for player in self.doc["players"]:
            self.do(player["account_id"], "seen")

    def calls(self):
        return calls_of(RAW, self.doc, RULES, HEROES)


class FindTests(unittest.TestCase):
    def setUp(self):
        self.party = Party(TABLE)
        self.party.look_in()

    def test_a_hero_lays_a_find_which_everybody_reads_and_may_cite(self):
        move = self.party.plan()
        self.assertEqual(self.party.lay(move), "accepted")
        row, = self.party.doc["public"]["board"]
        found = plain_find(ACTIONS[move["action_id"]])
        self.assertEqual((row["owner_account_id"], row["observation_id"], row["source"]["actor_character"], row["source"]["location"]),
                         (hero_owner(move["character_id"]), found, move["character_id"], ACTIONS[move["action_id"]]["location"]))
        self.assertEqual((hero_of(row["owner_account_id"]), shown_by(self.party.doc, row["owner_account_id"])), (move["character_id"],) * 2)
        self.assertEqual(words_of(RAW, self.party.doc, SHOWS), {row["id"]: next(show["by"][move["character_id"]] for show in SHOWS if show["action"] == move["action_id"])})
        self.assertIn("board", [event["kind"] for event in self.party.last.events])
        # Kept and read back like any other state.
        self.assertEqual(decode_state(encode_state(self.party.last.state), CASE, RULES).document(), self.party.doc)
        while self.party.doc["clock"]["window_idx"] < 3:
            self.party.tick()
        self.party.look_in()
        self.assertEqual(self.party.do("a00", "accuse", {"suspect": "lawyer", "citations": [row["id"]]}), "accepted")

    def test_one_find_in_a_window(self):
        self.assertEqual(self.party.lay(self.party.plan()), "accepted")
        self.assertIsNone(self.party.plan())
        another = next({"character_id": who, "action_id": show["action"]} for show in SHOWS for who in show["by"]
                       if who in household(RAW, self.party.doc) and plain_find(ACTIONS[show["action"]]) != self.party.doc["public"]["board"][0]["observation_id"])
        self.assertEqual(self.party.lay(another), "action_unavailable")
        self.assertEqual(len(self.party.doc["public"]["board"]), 1)
        self.party.tick()
        self.party.look_in()
        self.assertEqual(self.party.lay(self.party.plan()), "accepted")
        self.assertEqual(list(acted(self.party.doc)), [1, 2])

    def test_what_a_hero_may_not_lay(self):
        move, doc = self.party.plan(), self.party.doc
        hidden = RAW["module_data"]["turning_point"]["concealed_npcs"][0]["character"]
        for who, action in (("cook", move["action_id"]), (hidden, move["action_id"]), ("nobody", move["action_id"]), (move["character_id"], "nothing"),
                            (move["character_id"], next(row["id"] for row in RAW["actions"] if plain_find(row) is None))):
            self.assertIsNone(may_show(RAW, doc, who, action), (who, action))
            self.assertEqual(self.party.lay({"character_id": who, "action_id": action}, self.party.now), "action_unavailable", (who, action))
        self.assertEqual(self.party.doc["public"]["board"], [])

    def test_a_thing_in_somebodys_pocket_stays_there(self):
        action, who = next((ACTIONS[show["action"]], who) for show in SHOWS for who in show["by"] if may_show(RAW, self.party.doc, who, show["action"]))
        self.party.walk("a00", action["location"])
        quote = self.party.menu("a00", "act", action["id"])
        self.assertEqual(self.party.do("a00", quote.kind, json.loads(quote.params)), "accepted")
        self.assertIn(plain_find(action), _pockets(self.party.doc))
        self.assertIsNone(may_show(RAW, self.party.doc, who, action["id"]))

    def test_the_hour_is_inside_the_waking_window_and_always_the_same(self):
        zone = ZoneInfo(RULES.timezone)
        while self.party.doc["final"] is None and self.party.doc["clock"]["phase"] == "investigation":
            clock, moment = self.party.doc["clock"], find_moment(self.party.doc, RULES)
            self.assertEqual(moment, find_moment(self.party.doc, RULES))
            opened, closes = at(clock["opened_at"]), at(clock["closes_at"])
            self.assertTrue(opened + (closes - opened) * .05 < moment < closes, (opened, moment, closes))
            self.assertTrue(8 <= moment.astimezone(zone).hour < 23, moment)
            self.party.tick()

    def test_an_empty_house_waits_for_its_people(self):
        self.party.tick()                                   # they were here before
        self.assertIsNotNone(self.party.plan())
        self.party.tick()                                   # nobody has looked in for a whole window
        self.assertEqual((self.party.doc["idle_windows"], self.party.plan()), (1, None))

    def test_the_last_things_to_find_are_left_to_the_players(self):
        self.assertIsNotNone(self.party.plan())
        with patch("domain.night_case_heroes.LEFT_TO_PEOPLE", len(open_deeds(RAW, self.party.doc)) // len(TABLE) + 1):
            self.assertIsNone(self.party.plan())

    def test_a_whole_case(self):
        """Every window somebody of the house brings something, never what decides the case and never the errand of a player."""
        for size in (3, 11):
            party, windows = Party(["investigator", *sorted(PLAYABLE - {"investigator"})][:size], seed=size), []
            while party.doc["final"] is None:
                party.look_in()
                doc = party.doc
                if (move := party.plan()) is not None:
                    self.assertNotIn(move["action_id"], {task["action_id"] for task in tasks_of(RAW, doc, VOICES["tasks"]).values()})
                    self.assertNotIn(plain_find(ACTIONS[move["action_id"]]), KEYS)
                    self.assertEqual(party.lay(move), "accepted")
                    windows.append(doc["clock"]["window_idx"])
                party.tick()
            with self.subTest(size=size):
                self.assertEqual(windows, list(range(1, len(windows) + 1)), "no window is skipped while a hero of the game has something to show")
                self.assertGreaterEqual(len(windows), 10)
                board = [row["observation_id"] for row in party.doc["public"]["board"]]
                self.assertEqual(len(board), len(set(board)))


class CallTests(unittest.TestCase):
    def setUp(self):
        self.party = Party(TABLE)
        self.party.look_in()

    def test_every_second_player_is_called_in_turn_and_never_twice_for_the_same(self):
        called, seen = {account: [] for account in ("a00", "a01", "a02", "a03")}, set()
        while self.party.doc["clock"]["phase"] == "investigation":
            self.party.look_in()
            calls = self.party.calls()
            self.assertEqual(len(calls), 2)
            self.assertEqual(len({call["character_id"] for call in calls.values()}), 2, "a hero waits for one person at a time")
            for account, call in calls.items():
                self.assertNotIn((account, call["character_id"], call["option_id"]), seen)
                seen.add((account, call["character_id"], call["option_id"]))
                called[account].append(self.party.doc["clock"]["window_idx"])
                self.assertEqual((call["state"], call["location"]), ("open", household(RAW, self.party.doc)[call["character_id"]]["location"]))
            self.party.tick()
        turns = [len(windows) for windows in called.values()]
        self.assertLessEqual(max(turns) - min(turns), 1, called)     # 13 windows cannot be shared out evenly

    def test_nobody_knows_of_a_call_before_its_hour(self):
        account, call = next(iter(self.party.calls().items()))
        self.assertIsNone(call_of(RAW, self.party.doc, RULES, HEROES, account, call["at"] - timedelta(seconds=1)))
        shown = call_of(RAW, self.party.doc, RULES, HEROES, account, call["at"])
        self.assertEqual((at(shown["at"]), "aloud" in shown), (call["at"], False))
        self.assertEqual({**shown, "at": None}, {**{key: value for key, value in call.items() if key != "aloud"}, "at": None})
        idle = next(row["account_id"] for row in self.party.doc["players"] if row["account_id"] not in self.party.calls())
        self.assertIsNone(call_of(RAW, self.party.doc, RULES, HEROES, idle, call["at"] + timedelta(hours=9)))

    def test_the_call_leads_to_a_question_of_the_menu_and_closes_with_the_answer(self):
        account, call = next(iter(self.party.calls().items()))
        others = {key: value for key, value in self.party.calls().items() if key != account}
        self.party.walk(account, call["location"])
        talk = self.party.menu(account, "talk", call["option_id"])
        self.assertIsNotNone(talk, "the hero stands where the call says and is ready to answer")
        self.assertEqual(self.party.do(account, talk.kind, json.loads(talk.params)), "accepted")
        after = self.party.calls()
        self.assertEqual(after[account]["state"], "heard")
        self.assertEqual({key: value for key, value in after.items() if key != account}, others, "nobody else's call has moved")

    def test_a_hero_who_got_a_player_calls_nobody(self):
        while (call := next((call for call in self.party.calls().values() if call["character_id"] in PLAYABLE), None)) is None:
            self.party.tick()
            self.party.look_in()
        self.party.sit("late", call["character_id"])
        self.assertNotIn(call["character_id"], {row["character_id"] for row in self.party.calls().values()})
        self.assertNotIn("late", self.party.calls(), "whoever has just come reads the case first")

    def test_the_words_carry_no_marks_of_the_author(self):
        for hero in HEROES:
            for option, text in (hero.get("calls") or {}).items():
                self.assertNotRegex(text.replace("{", "").replace("}", ""), r"[<>\[\]]", (hero["character"], option))
        while self.party.doc["clock"]["phase"] == "investigation":
            self.party.look_in()
            for call in self.party.calls().values():
                self.assertNotRegex(call["text"], r"[{}|]")
            self.party.tick()


class VoicesTests(unittest.TestCase):
    def refused(self, change):
        doc = copy.deepcopy(VOICES)
        change(doc)
        with self.assertRaises((ValueError, KeyError)):
            check_voices(doc, RAW)

    def test_the_file_is_checked(self):
        check_voices(copy.deepcopy(VOICES), RAW)
        concealed = RAW["module_data"]["turning_point"]["concealed_npcs"][0]["character"]
        deciding = next(row["id"] for row in RAW["actions"] if KEYS & {effect.get("observation") for outcome in row["outcomes"] for effect in outcome["effects"]})
        speaker = next(i for i, hero in enumerate(HEROES) if hero.get("calls"))
        for change in (lambda doc: doc["shows"][0].update(action=deciding), lambda doc: doc["shows"][0].update(action="nothing"),
                       lambda doc: doc["shows"].append(doc["shows"][0]), lambda doc: doc["shows"][0].update(by={concealed: "Вот."}),
                       lambda doc: doc["shows"][0].update(by={}), lambda doc: doc["shows"][0]["by"].update({next(iter(doc["shows"][0]["by"])): " "}),
                       lambda doc: doc["heroes"][speaker].update(calls={"nothing": "Зайди."}), lambda doc: doc["heroes"][speaker].update(calls={})):
            self.refused(change)

    def test_the_gates_say_what_is_wrong(self):
        def need(condition, what):
            if not condition:
                raise ValueError(what)
        with self.assertRaisesRegex(ValueError, "shows"):
            check_shows([], RAW, need)
        with self.assertRaisesRegex(ValueError, "calls"):
            check_calls("cook", {"nothing": "Зайди."}, RAW, need)


if __name__ == "__main__":
    unittest.main()
