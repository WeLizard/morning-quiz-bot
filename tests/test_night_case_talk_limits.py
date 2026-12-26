"""The share of one player in the model's answers: pure rules."""
from datetime import datetime, timedelta, timezone
import unittest

from domain.night_case_talk_limits import FLOOD, FLOOD_WINDOW, PER_DAY, PER_VOICE, Closed, closed_to, closed_words, words_and_note

NOON, ZONE = datetime(2026, 12, 25, 12, tzinfo=timezone.utc), 'Europe/Moscow'


def had(*voices, start=NOON - timedelta(hours=8)):
    return [(start + timedelta(minutes=10 * i), voice) for i, voice in enumerate(voices)]


class Limits(unittest.TestCase):
    def test_one_talkative_hero_does_not_close_the_others(self):
        answers = had(*['cook'] * PER_VOICE)
        self.assertEqual(closed_to(answers, 'cook', NOON, ZONE), Closed('voice'))
        self.assertIsNone(closed_to(answers[:-1], 'cook', NOON, ZONE))
        for other in ('priest', 'host'):
            self.assertIsNone(closed_to(answers, other, NOON, ZONE))

    def test_a_spent_day_leaves_one_answer_of_everybody_not_asked_yet(self):
        answers = had(*[voice for voice in ('a', 'b', 'c', 'd', 'e') for _ in range(PER_DAY // 5)])
        self.assertEqual(closed_to(answers, 'a', NOON, ZONE), Closed('day'))
        self.assertIsNone(closed_to(answers, 'fresh', NOON, ZONE))
        self.assertEqual(closed_to(answers + [(NOON - timedelta(hours=1), 'fresh')], 'fresh', NOON, ZONE), Closed('day'))

    def test_a_flood_is_waited_out(self):
        answers = [(NOON - timedelta(minutes=i), voice) for i, voice in enumerate(('a', 'b', 'c'))]
        self.assertEqual((len(answers), closed_to(answers, 'd', NOON, ZONE)), (FLOOD, Closed('flood', 3)))
        self.assertIsNone(closed_to(answers, 'd', NOON - timedelta(minutes=2) + FLOOD_WINDOW, ZONE))

    def test_the_day_turns_at_midnight_of_the_party(self):
        answers = [(datetime(2026, 12, 25, 20, 30 + i, tzinfo=timezone.utc), 'cook') for i in range(PER_VOICE)]   # 23:30 in Moscow
        self.assertEqual(closed_to(answers, 'cook', datetime(2026, 12, 25, 20, 59, tzinfo=timezone.utc), ZONE), Closed('voice'))
        self.assertIsNone(closed_to(answers, 'cook', datetime(2026, 12, 25, 21, 1, tzinfo=timezone.utc), ZONE))

    def test_the_words_say_plainly_that_nobody_will_answer(self):
        for seed in range(3):
            self.assertIn('Повар до полуночи тебе больше не ответит', closed_words(Closed('voice'), 'Повар', seed, woman=False))
            self.assertIn('ещё не говорила', closed_words(Closed('day'), 'Повар', seed, woman=True))
            self.assertIn('через 3 мин', closed_words(Closed('flood', 3), 'Повар', seed, woman=False))
            self.assertNotIn('{', closed_words(Closed('day'), 'Повар', seed, woman=False))

    def test_the_truth_is_taken_apart_from_the_words_of_the_hero(self):
        for closed in (Closed('voice'), Closed('day'), Closed('flood', 3)):
            for seed in range(3):
                words, note = words_and_note(closed_words(closed, 'Повар', seed, woman=True))
                self.assertNotIn('(', words + note)
                self.assertTrue(words.endswith('.') and note.endswith('.'))
        self.assertEqual(words_and_note('Правила. Просто слова.'), ('Правила. Просто слова.', None))


if __name__ == '__main__':
    unittest.main()
