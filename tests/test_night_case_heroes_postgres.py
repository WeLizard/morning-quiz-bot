"""The heroes run by the game in a stored party: the round of the worker, what the players see of it (application/night_case.py: hero_turn)."""
import json
import os
import unittest
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from sqlalchemy import func, select

from application.night_case_nudges import KIND, PREFERENCE, nudge_is_current
from application.night_case_runtime import NightHousehold
from domain.night_case_heroes import calls_of, find_moment
from domain.night_case_state import rules_snapshot
from storage.models import Account, AccountIdentity, GameCommand, NightEvent, NightGameSealed, NightPresence, NotificationOutbox, User
from tests import test_night_case_late_seat_postgres as late
from tests import test_night_case_nudges_postgres as reminders
from tests import test_night_case_seating as seating

CASE = json.loads((seating.ROOT / "tests/fixtures/night_city/runtime_case_v2.json").read_text(encoding="utf-8"))
HERO, CALLER = "person_05", "person_11"
VOICES = {"shows": [{"action": "inspect_key", "by": {HERO: "Лежал на полу. Забирайте."}}],
          "heroes": [{"character": CALLER, "talks": [], "calls": {"ask": "Зайди ко мне, есть разговор."}}]}


@unittest.skipUnless(os.environ.get("NIGHT_CASE_TEST_DATABASE_URL"), "needs the owned Night Case PostgreSQL")
class HeroesPostgresTests(unittest.IsolatedAsyncioTestCase):
    service, cmd, call, asyncTearDown = (getattr(seating.FreeSeatingLobbyTests, name) for name in ("service", "cmd", "call", "asyncTearDown"))
    start, view, move, kernel = (getattr(late.LateSeatPostgresTests, name) for name in ("start", "view", "move", "kernel"))
    tick = reminders.NightCaseNudgePostgresTests.tick

    async def asyncSetUp(self):
        await seating.FreeSeatingLobbyTests.asyncSetUp(self)
        self.games = []
        # Five things in the whole house of the fixture: none of them is kept for the players only.
        for target, value in (("application.night_case.voices_of", lambda case: VOICES), ("domain.night_case_heroes.LEFT_TO_PEOPLE", 0)):
            patched = patch(target, value)
            patched.start()
            self.addCleanup(patched.stop)

    async def round(self):
        """The round of the worker over the parties of this test: other tests keep theirs in the same base."""
        rounds = NightHousehold(self.db, self.service)
        tables = rounds.tables()
        rounds.tables = lambda: tables.where(NightGameSealed.game_id.in_(self.games))
        return await rounds.run_once()

    async def begin(self):
        self.games.append(await self.start())
        return self.games[-1]

    async def test_a_hero_lays_one_find_in_a_window_and_the_table_reads_his_words(self):
        game = await self.begin()
        rules = rules_snapshot("Europe/Berlin")
        moment = find_moment(await self.kernel(game), rules)
        self.now = moment - timedelta(seconds=1)
        self.assertEqual((await self.round(), (await self.view(self.owner, game))["public"]["board"]), (0, []), "not before his hour")
        self.now = moment
        self.assertEqual((await self.round(), await self.round()), (1, 0), "one move in a window")
        for account in self.accounts[:3]:
            view = await self.view(account, game)
            row, = view["public"]["board"]
            self.assertEqual((row["owner_account_id"], row["observation_id"], view["hero_words"]), (f"hero:{HERO}", "proof_common", {row["id"]: "Лежал на полу. Забирайте."}))
        async with self.db.transaction() as session:
            self.assertEqual(await session.scalar(select(func.count()).select_from(NightEvent).where(NightEvent.game_id == game, NightEvent.kind == "board", NightEvent.scope == "public")), 1)
            kept, = (await session.scalars(select(GameCommand).where(GameCommand.game_id == game, GameCommand.kind == "system.hero_act"))).all()
            self.assertEqual((kept.actor_account_id, kept.status), (None, "applied"))
        # The next window has its own hour, and the thing already on the table is not brought again.
        await self.tick(game, "tick-window-2")
        self.now = find_moment(await self.kernel(game), rules)
        self.assertEqual(await self.round(), 0)
        async with self.db.transaction() as session:
            self.assertEqual(await session.scalar(select(func.count()).select_from(GameCommand).where(GameCommand.game_id == game, GameCommand.kind == "system.hero_act")), 1)

    async def test_the_find_waits_while_the_thing_is_in_a_pocket(self):
        game = await self.begin()
        self.assertTrue((await self.move(self.owner, game, "act", {"action_id": "inspect_key"}))["accepted"])
        self.now = find_moment(await self.kernel(game), rules_snapshot("Europe/Berlin"))
        self.assertEqual((await self.round(), (await self.view(self.owner, game))["public"]["board"]), (0, []))

    async def test_a_broken_party_keeps_nobody_waiting(self):
        first = await self.begin()
        self.room = uuid4().hex
        async with self.db.transaction() as session:
            from storage.models import Room, RoomMembership
            session.add(Room(id=self.room, kind="standalone", owner_account_id=self.owner))
            await session.flush()
            session.add_all([RoomMembership(room_id=self.room, account_id=aid, role="owner" if aid == self.owner else "member") for aid in self.accounts])
        second = await self.begin()
        self.now = max([find_moment(await self.kernel(game), rules_snapshot("Europe/Berlin")) for game in (first, second)])
        async with self.db.transaction() as session:
            (await session.get(NightGameSealed, min(first, second))).snapshot_hash = "0" * 64
        self.assertEqual(await self.round(), 1)
        self.assertEqual(len((await self.view(self.owner, max(first, second)))["public"]["board"]), 1)

    async def test_a_call_is_seen_by_the_called_player_from_its_hour_till_the_answer(self):
        game = await self.begin()
        rules = rules_snapshot("Europe/Berlin")
        (called, call), = calls_of(CASE, await self.kernel(game), rules, VOICES["heroes"]).items()
        mine = next(account for account in self.accounts if str(account) == called)
        self.now = call["at"] - timedelta(seconds=1)
        self.assertIsNone((await self.view(mine, game))["self"]["call"])
        self.now = call["at"]
        shown = (await self.view(mine, game))["self"]["call"]
        self.assertEqual({key: shown[key] for key in ("character_id", "option_id", "text", "state")},
                         {"character_id": CALLER, "option_id": "ask", "text": "Зайди ко мне, есть разговор.", "state": "open"})
        for other in self.accounts[:3]:
            if other != mine:
                self.assertIsNone((await self.view(other, game))["self"]["call"], "nobody else knows")
        for room in {"foyer": (), "platform": ("platform",), "yard": ("yard",), "office": ("platform", "office")}[shown["location"]]:
            self.assertTrue((await self.move(mine, game, "move", {"location": room}))["accepted"])
        talk = next(row["quote"] for row in (await self.view(mine, game))["menu"] if row.get("quote", {}).get("kind") == "talk" and row["quote"]["params"]["option_id"] == "ask")
        self.assertTrue((await self.move(mine, game, "talk", talk["params"]))["accepted"])
        self.assertEqual((await self.view(mine, game))["self"]["call"]["state"], "heard")

    async def telegram(self):
        """Everybody at the table has opened the bot."""
        users = {account: 7_000_000_000 + uuid4().int % 1_000_000_000 for account in self.accounts[:3]}
        async with self.db.transaction() as session:
            session.add_all([User(id=uid, account_id=account, display_name="Synthetic") for account, uid in users.items()])
            await session.flush()
            session.add_all([AccountIdentity(account_id=account, provider="telegram", provider_subject=str(uid), verified_at=self.now, linked_at=self.now)
                             for account, uid in users.items()])
        return users

    async def looked_in(self, game, *accounts):
        async with self.db.transaction() as session:
            for account in accounts:
                await session.merge(NightPresence(game_id=game, account_id=account, seen_at=self.now))

    async def sent(self, game, event):
        async with self.db.transaction() as session:
            return list((await session.scalars(select(NotificationOutbox).where(NotificationOutbox.game_id == game, NotificationOutbox.kind == KIND,
                NotificationOutbox.payload["event"].as_string() == event))).all())

    async def current(self, row):
        async with self.db.transaction() as session:
            return await nudge_is_current(session, row.payload)

    async def choose(self, account, value):
        async with self.db.transaction() as session:
            (await session.get(Account, account)).game_preferences = {PREFERENCE: value} if value is not None else {}

    async def test_whom_a_hero_calls_is_told_once_in_private_and_not_if_he_has_seen_it(self):
        users = await self.telegram()
        game = await self.begin()
        rules = rules_snapshot("Europe/Berlin")
        (called, call), = calls_of(CASE, await self.kernel(game), rules, VOICES["heroes"]).items()
        mine = next(account for account in self.accounts if str(account) == called)
        self.now = call["at"] - timedelta(seconds=1)
        await self.round()
        self.assertEqual(await self.sent(game, "invite"), [])
        self.now = call["at"]
        await self.round()
        self.now += timedelta(seconds=30)
        await self.round()
        row, = await self.sent(game, "invite")
        self.assertEqual((row.user_id, row.payload["text"], row.payload["place"]), (users[mine], "Зайди ко мне, есть разговор.", call["place"]))
        self.assertEqual(set(row.payload), {"game_id", "room_id", "room_title", "case_title", "event", "account_id", "window_seq", "by", "text", "place", "at"})
        self.assertTrue(await self.current(row))
        for value, wanted in (("main", False), (False, False), (None, True)):
            await self.choose(mine, value)
            self.assertEqual(await self.current(row), wanted, value)
        await self.looked_in(game, mine)
        self.assertFalse(await self.current(row), "he has been in the case since and has seen the call")

    async def test_a_new_find_is_told_to_who_was_here_in_this_window_and_left(self):
        users = await self.telegram()
        game = await self.begin()
        was_here, never_came, publisher = self.accounts[0], self.accounts[1], self.accounts[2]
        self.now += timedelta(minutes=20)
        await self.looked_in(game, was_here, publisher)
        self.now = find_moment(await self.kernel(game), rules_snapshot("Europe/Berlin"))
        self.assertEqual(await self.round(), 1)
        rows = await self.sent(game, "find")
        self.assertEqual({row.user_id for row in rows}, {users[was_here], users[publisher]}, "who has not come yet has the window itself to come for")
        self.assertNotIn(users[never_came], {row.user_id for row in rows})
        for row in rows:
            self.assertEqual(set(row.payload), {"game_id", "room_id", "room_title", "case_title", "event", "account_id", "window_seq", "by", "at"}, "nothing of the find itself")
        # A player lays another one: no second message for the same absence, and none to himself.
        self.assertTrue((await self.move(publisher, game, "act", {"action_id": "inspect_mechanism"}))["accepted"])
        self.assertTrue((await self.move(publisher, game, "pin", {"observation_id": "proof_mechanism"}))["accepted"])
        self.assertEqual(len(await self.sent(game, "find")), 2)
        self.assertTrue(await self.current(rows[0]))
        await self.tick(game, "tick-window-2")
        self.assertFalse(await self.current(rows[0]), "the message about the new window has gone out")


if __name__ == "__main__":
    unittest.main()
