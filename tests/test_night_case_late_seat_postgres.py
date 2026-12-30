"""A member of the company who missed the start sits down at the running case (application/night_case.py: take_late_seat)."""
import asyncio
import json
import os
import unittest
from datetime import timedelta
from uuid import uuid4

from sqlalchemy import select

from application.night_case import NightCaseError
from storage.models import Account, AccountIdentity, GamePlayer, NightEvent, NightGameSealed, NotificationOutbox, RoomMembership, User
from tests import test_night_case_nudges_postgres as reminders
from tests import test_night_case_seating as seating

HERO, OTHER = "person_05", "person_06"


@unittest.skipUnless(os.environ.get("NIGHT_CASE_TEST_DATABASE_URL"), "needs the owned Night Case PostgreSQL")
class LateSeatPostgresTests(unittest.IsolatedAsyncioTestCase):
    service, cmd, call, asyncTearDown = (getattr(seating.FreeSeatingLobbyTests, name) for name in ("service", "cmd", "call", "asyncTearDown"))
    tick = reminders.NightCaseNudgePostgresTests.tick

    async def asyncSetUp(self):
        await seating.FreeSeatingLobbyTests.asyncSetUp(self)
        self.late = self.accounts[3]                       # in the company, not at the table
        self.second, self.gone, self.stranger = (uuid4() for _ in range(3))
        async with self.db.transaction() as session:
            session.add_all([Account(id=aid, display_name=name) for aid, name in ((self.second, "Second"), (self.gone, "Gone"), (self.stranger, "Stranger"))])
            session.add(User(id=8_000_000_000 + self.late.int % 1_000_000_000, display_name="Late", account_id=self.late))
            await session.flush()
            session.add(AccountIdentity(account_id=self.late, provider="telegram", provider_subject=str(8_000_000_000 + self.late.int % 1_000_000_000), verified_at=self.now))
            session.add_all([RoomMembership(room_id=self.room, account_id=self.second, role="member"),
                             RoomMembership(room_id=self.room, account_id=self.gone, role="member", status="left")])

    async def start(self):
        async with self.db.transaction() as session:
            view = (await self.service(session).create_lobby(account_id=self.owner, room_id=self.room, command=self.cmd(
                0, {"case_id": self.ref.case_id, "case_version": self.ref.case_version, "timezone": "Europe/Berlin"})))["view"]
        game = view["game_id"]
        for account in self.accounts[1:3]:
            view = await self.call("join_lobby", account, game, view)
        for i, account in enumerate(self.accounts[:3]):
            view = await self.call("take_seat", account, game, view, {"character_id": f"person_0{i}", "look_id": None})
            view = await self.call("set_ready", account, game, view, {"name": f"Player {i}", "address_form": "n", "ready": True})
        await self.call("start_game", self.owner, game, view)
        return game

    async def view(self, account, game, **kwargs):
        async with self.db.transaction() as session:
            return await self.service(session).get_view(account_id=account, game_id=game, **kwargs)

    async def sit(self, account, game, hero=HERO, name="Опоздавший", command_id=None):
        async with self.db.transaction() as session:
            return await self.service(session).take_late_seat(account_id=account, game_id=game,
                                                              command={"command_id": command_id or uuid4().hex, "character_id": hero, "name": name})

    async def refused(self, code, call):
        with self.assertRaises(NightCaseError) as caught:
            await call
        self.assertEqual(caught.exception.code, code)

    async def move(self, account, game, kind, params=None):
        view = await self.view(account, game)
        clock = view["public"]["clock"]
        async with self.db.transaction() as session:
            return (await self.service(session).execute(account_id=account, game_id=game, command={
                "command_id": uuid4().hex, "kind": kind, "window_idx": clock["window_idx"], "window_seq": clock["window_seq"],
                "actor_seq": view["self"]["actor_seq"], "params": params or {}}))["receipt"]

    async def kernel(self, game):
        async with self.db.transaction() as session:
            return (await session.get(NightGameSealed, game)).kernel

    async def mine(self, account):
        async with self.db.transaction() as session:
            return next(row for row in (await self.service(session).my_cases(account_id=account))["items"] if row["room_id"] == self.room)

    async def test_the_way_in_shows_who_is_free_and_nothing_of_the_investigation(self):
        game = await self.start()
        self.assertTrue((await self.move(self.owner, game, "say", {"channel": "square", "recipients": [], "text": "Тайный разговор стола"}))["accepted"])
        view = await self.view(self.late, game)
        self.assertEqual(set(view), {"game_id", "mode", "late", "premise", "public", "self", "menu", "server_now", "runtime_status"})
        self.assertEqual(set(view["public"]), {"world", "style_pack", "art", "clock"})
        self.assertEqual((view["self"], view["menu"], view["public"]["clock"]["phase"]), (None, [], "investigation"))
        late = view["late"]
        self.assertEqual(set(late), {"case", "window", "calendar", "name", "heroes", "players"})
        self.assertEqual((late["window"], late["name"]), ({"idx": 1, "count": 14, "last_entry": 4}, "Player 3"))
        self.assertEqual([h["id"] for h in late["heroes"]], [f"person_{i:02d}" for i in range(3, 12)])
        self.assertEqual(sorted(p["name"] for p in late["players"]), ["Player 0", "Player 1", "Player 2"])
        self.assertTrue(all(set(row) == {"id", "title", "look"} for row in late["heroes"]) and all(set(row) == {"name", "title", "look"} for row in late["players"]))
        # Not a word of the table and no fact of the sealed state.
        kernel, text = await self.kernel(game), json.dumps(view, ensure_ascii=False)
        self.assertNotIn("Тайный разговор", text)
        for secret in [kernel["sealed"]["variant_id"], *(str(a) for a in self.accounts)]:
            self.assertNotIn(secret, text)
        # Nobody else gets in: a stranger, who left the company, and a request for somebody's history.
        await self.refused("unavailable", self.view(self.stranger, game))
        await self.refused("unavailable", self.view(self.gone, game))
        await self.refused("unavailable", self.view(self.late, game, original_account_id=self.owner))
        for account in (self.stranger, self.gone):
            await self.refused("unavailable", self.sit(account, game))
        async with self.db.transaction() as session:
            for stream in ("public", "self", "messages"):
                await self.refused("unavailable", self.service(session).history(account_id=self.late, game_id=game, stream=stream))
        self.assertTrue((await self.mine(self.late))["can_sit"])
        self.assertNotIn("can_sit", await self.mine(self.owner))

    async def test_the_newcomer_plays_on_with_the_table(self):
        game = await self.start()
        command = uuid4().hex
        result = await self.sit(self.late, game, command_id=command)
        self.assertEqual(result["receipt"], {"command_id": command, "accepted": True, "code": "accepted", "self_seat": "seat04", "character_id": HERO})
        self.assertEqual(await self.sit(self.late, game, command_id=command), result, "a lost answer is not a second seat")
        with self.assertRaises(NightCaseError):
            await self.sit(self.late, game, hero=OTHER, command_id=command)
        await self.refused("already_seated", self.sit(self.late, game, hero=OTHER, name="Другое имя"))

        view = await self.view(self.late, game)
        self.assertNotIn("late", view)
        self.assertEqual((view["self"]["character_id"], view["self"]["ap"], view["self"]["joined_window"]), (HERO, 3, 1))
        self.assertTrue(view["menu"] and view["self"]["goal"])
        table = await self.view(self.owner, game)
        self.assertIn("Опоздавший", [p["name"] for p in table["public"]["players"]])
        self.assertNotIn(HERO, [n["character_id"] for n in table["public"]["npcs"]])
        self.assertIn("player_joined", [e["kind"] for e in table["public"]["chronicle"]])
        self.assertEqual(table["self"]["joined_window"], 1)
        self.assertNotIn("can_sit", await self.mine(self.late))
        self.assertEqual((await self.mine(self.late))["hero"]["character_id"], HERO)
        async with self.db.transaction() as session:
            seat = await session.get(GamePlayer, (game, self.late))
            self.assertEqual((seat.seat, seat.status), ("seat04", "active"))
            letters = [r for r in (await session.scalars(select(NotificationOutbox).order_by(NotificationOutbox.available_at))).all() if str(game) in json.dumps(r.payload) and r.user_id]
            self.assertEqual([r.payload["event"] for r in letters], ["start", "moves"], "the dossier of the start comes to Telegram, later the reminder of the actions left")
            kinds = [e.kind for e in (await session.scalars(select(NightEvent).where(NightEvent.game_id == game))).all()]
            self.assertEqual(kinds.count("player_joined"), 1)

        # Both talk, the newcomer moves, and the next windows open for everybody.
        self.assertTrue((await self.move(self.late, game, "say", {"channel": "square", "recipients": [], "text": "Я здесь."}))["accepted"])
        self.assertTrue((await self.move(self.owner, game, "say", {"channel": "square", "recipients": [], "text": "Наконец-то."}))["accepted"])
        quote = next(c["quote"] for c in (await self.view(self.late, game))["menu"] if c["quote"]["kind"] in ("act", "move"))
        params = quote["params"] if isinstance(quote["params"], dict) else json.loads(quote["params"])
        self.assertTrue((await self.move(self.late, game, quote["kind"], params))["accepted"])
        await self.tick(game, "late-tick-1")
        self.assertEqual((await self.view(self.late, game))["public"]["clock"]["window_idx"], 2)
        async with self.db.transaction() as session:
            said = [row["text"] for row in (await self.service(session).history(account_id=self.late, game_id=game, stream="messages"))["items"]]
        self.assertEqual(sorted(said), sorted(["Я здесь.", "Наконец-то."]))

    async def test_a_word_said_before_is_not_shown_and_a_later_window_is_named(self):
        game = await self.start()
        self.assertTrue((await self.move(self.owner, game, "say", {"channel": "square", "recipients": [], "text": "Это было до тебя"}))["accepted"])
        await self.tick(game, "late-tick-2")
        self.assertEqual((await self.view(self.late, game))["late"]["window"]["idx"], 2)
        await self.sit(self.late, game)
        self.assertEqual((await self.view(self.late, game))["self"]["joined_window"], 2)
        async with self.db.transaction() as session:
            self.assertEqual((await self.service(session).history(account_id=self.late, game_id=game, stream="messages"))["items"], [])

    async def test_refusals_change_nothing(self):
        game = await self.start()
        before = await self.kernel(game)
        await self.refused("seat_taken", self.sit(self.late, game, hero="person_00"))
        await self.refused("seat_taken", self.sit(self.late, game, hero="nobody"))
        await self.refused("duplicate_name", self.sit(self.late, game, name="player 1"))
        await self.refused("already_seated", self.sit(self.owner, game))
        for command in ({"command_id": uuid4().hex, "character_id": HERO}, {"command_id": "short", "character_id": HERO, "name": "Имя"},
                        {"command_id": uuid4().hex, "character_id": HERO, "name": "   "}, {"command_id": uuid4().hex, "character_id": None, "name": "Имя"}):
            async with self.db.transaction() as session:
                await self.refused("invalid_command", self.service(session).take_late_seat(account_id=self.late, game_id=game, command=command))
        self.now = seating.START + timedelta(days=2)       # the window has ended, the worker has not opened the next one yet
        await self.refused("window_closed", self.sit(self.late, game))
        self.assertEqual(await self.kernel(game), before)
        async with self.db.transaction() as session:
            self.assertIsNone(await session.get(GamePlayer, (game, self.late)))

    async def test_the_third_day_is_closed(self):
        game = await self.start()
        for n in range(4):
            await self.tick(game, f"late-day-{n}")
            for account in self.accounts[:3]:
                self.assertTrue((await self.move(account, game, "seen"))["accepted"])
        late = (await self.view(self.late, game))["late"]
        self.assertEqual((late["window"], late["heroes"]), ({"idx": 5, "count": 14, "last_entry": 4}, []))
        self.assertFalse((await self.mine(self.late))["can_sit"])
        await self.refused("late_seats_closed", self.sit(self.late, game))

    async def test_two_people_and_one_hero(self):
        game = await self.start()
        answers = await asyncio.gather(self.sit(self.late, game, name="Первый"), self.sit(self.second, game, name="Второй"), return_exceptions=True)
        refused = [a for a in answers if isinstance(a, NightCaseError)]
        self.assertEqual(([a.code for a in refused], len(answers) - len(refused)), (["seat_taken"], 1), answers)
        loser = (self.late, self.second)[answers.index(refused[0])]
        self.assertNotIn(HERO, [h["id"] for h in (await self.view(loser, game))["late"]["heroes"]])
        self.assertEqual((await self.sit(loser, game, hero=OTHER, name="Третий"))["receipt"]["self_seat"], "seat05")

    async def test_who_left_before_still_reads_their_own_history(self):
        game = await self.start()
        self.assertTrue((await self.move(self.accounts[2], game, "forfeit"))["accepted"])
        frozen = await self.view(self.accounts[2], game)
        await self.sit(self.late, game)
        await self.tick(game, "late-tick-3")
        again = await self.view(self.accounts[2], game)
        self.assertEqual((again["public"], again["self"]), (frozen["public"], frozen["self"]))
        self.assertNotIn("Опоздавший", json.dumps(again, ensure_ascii=False))


if __name__ == "__main__":
    unittest.main()
