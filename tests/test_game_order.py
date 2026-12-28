"""The hub puts first what the player opens most (owner, 2026-12-28)."""
import unittest

from domain.account_game_preferences import (PLAYS_HALF_LIFE, PLAYS_PAUSE, game_order, merge_game_preferences, note_game_opened,
                                             parse_game_preferences_patch)


def played(*openings, start=None):
    prefs = start or {}
    for game, at in openings:
        prefs = note_game_opened(prefs, game, at)
    return prefs


class GameOrder(unittest.TestCase):
    def test_the_favourite_goes_first_and_the_unopened_are_not_named(self):
        prefs = played(('farm', 0), ('night', 10_000), ('night', 20_000), start={'music': False})
        self.assertEqual(game_order(prefs, 20_000), ['night', 'farm'])
        self.assertIs(prefs['music'], False)
        self.assertEqual(game_order(None, 0), [])

    def test_an_old_habit_gives_way_to_a_new_one(self):
        prefs = played(*(('farm', day * 86400) for day in range(5)))
        later = 5 * 86400 + 4 * PLAYS_HALF_LIFE
        self.assertEqual(game_order(played(('classic', later), start=prefs), later)[0], 'classic')

    def test_going_in_and_out_is_one_visit(self):
        self.assertEqual(played(('farm', 0), ('farm', PLAYS_PAUSE - 1))['game_plays'], {'farm': [1.0, 0]})

    def test_only_known_games_and_only_the_server_writes(self):
        with self.assertRaises(ValueError):
            note_game_opened({}, 'chess', 0)
        with self.assertRaises(ValueError):
            parse_game_preferences_patch({'game_plays': {}})

    def test_joined_accounts_add_up(self):
        both = merge_game_preferences(played(('farm', 0)), played(('night', 0), ('night', 10_000)))
        self.assertEqual(game_order(both, 10_000), ['night', 'farm'])


if __name__ == '__main__':
    unittest.main()
