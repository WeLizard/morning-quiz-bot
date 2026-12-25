"""When the host of the table speaks up by himself: the rule of ``domain/night_case_host.py`` and a whole day by it."""
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import unittest

from domain.night_case_host import FAILED_RESTS, IN_FLOW, PAUSE, RESTS, SILENCE, Said, next_turn

RULES = {'timezone': 'Europe/Moscow'}
OPENED = datetime(2026, 12, 25, 6, tzinfo=timezone.utc)      # 09:00 at the table, until 19:00
CLOSES = OPENED + timedelta(hours=10)
MINUTE = timedelta(minutes=1)


def party(*, board=(), events=(), hearing=None, players=('maid', 'cook')):
    stamp = lambda at: at.isoformat().replace('+00:00', 'Z')
    return {'clock': {'window_idx': 2, 'opened_at': stamp(OPENED), 'closes_at': stamp(CLOSES), 'phase': 'investigation'}, 'hearing': hearing,
            'players': [{'account_id': 'a-' + who, 'character_id': who} for who in players],
            'public': {'observations': [], 'board': list(board), 'chronicle': [{'window_idx': window, 'kind': kind, 'payload': payload} for window, kind, payload in events]}}


def find(key, board_id='b1', window=2):
    return ({'id': board_id, 'kind': 'proof', 'observation_id': key, 'owner_account_id': 'a-maid', 'text': None}, (window, 'board', {'board_id': board_id}))


def person(at, who='maid', **extra):
    return Said(at, 'player', character=who, **extra)


def own(at, **extra):
    view = {'opens': False, 'marks': list(extra.pop('marks', ())), 'aloud': extra.pop('aloud', False)}
    return Said(at, 'host', view=view, **extra)


OPENING = Said(OPENED, 'host', view={'opens': True})


class HostTurnTests(unittest.TestCase):
    def turn(self, said, at, doc=None, night=False):
        return next_turn(doc or party(), RULES, [OPENING, *said], at, title=lambda who: who.title(), night=night)

    def kind(self, *args, **kwargs):
        turn = self.turn(*args, **kwargs)
        return turn and turn.kind

    def test_words_nobody_answered_are_picked_up(self):
        at = OPENED + 20 * MINUTE
        self.assertIsNone(self.turn([person(at)], at), 'people have a moment to answer each other')
        self.assertEqual(self.kind([person(at)], at + PAUSE), 'host_remark')
        flow = [person(at + i * timedelta(seconds=10), 'maid' if i % 2 else 'cook') for i in range(IN_FLOW)]
        self.assertIsNone(self.turn(flow[:-1], flow[-2].at))
        self.assertEqual(self.kind(flow, flow[-1].at), 'host_remark', 'a lively talk is joined without a pause')

    def test_an_answer_that_came_is_enough_and_a_lost_one_is_not(self):
        at = OPENED + 20 * MINUTE
        hero = lambda **extra: Said(at, 'hero', asked=True, character='doctor', **extra)
        self.assertIsNone(self.turn([person(at), hero()], at + PAUSE))
        self.assertIsNone(self.turn([person(at), hero(waits=True, heard=False)], at + PAUSE), 'the hero is still thinking')
        self.assertEqual(self.kind([person(at), hero(heard=False)], at + PAUSE), 'host_remark', 'the hero had no words: the host has')

    def test_a_quiet_table_is_stirred_once_and_then_left_until_somebody_speaks(self):
        said, at, turns = [person(OPENED + MINUTE)], OPENED + MINUTE, []
        while at < CLOSES:
            at += MINUTE
            turn = self.turn(said, at)
            if turn:
                turns.append((turn.kind, turn.offers, at - OPENED))
                said.append(own(at, marks=turn.marks))
        self.assertEqual([row[:2] for row in turns], [('host_remark', True), ('host_event', True)], 'picked up once, then only the last hour of a whole day')
        at = OPENED + timedelta(hours=3)
        hero = Said(at, 'hero', asked=True, character='doctor')
        self.assertIsNone(self.turn([person(at), hero], at + SILENCE - MINUTE))
        self.assertEqual(self.kind([person(at), hero], at + SILENCE), 'host_call')
        self.assertIsNone(self.turn([person(at), hero, own(at + SILENCE)], at + 4 * SILENCE), 'no talk into the void')
        self.assertEqual(self.kind([person(at), hero, own(at + SILENCE, heard=False)], at + 2 * SILENCE), 'host_call', 'nobody has heard it')

    def test_the_opening_of_a_window_is_a_word_already(self):
        self.assertIsNone(self.turn([], OPENED + 5 * SILENCE))
        self.assertEqual(next_turn(party(), RULES, [], OPENED + SILENCE, title=str, night=False).kind, 'host_call')

    def test_a_find_is_told_at_once_and_once(self):
        at, (row, event) = OPENED + 20 * MINUTE, find('key')
        doc = party(board=[row], events=[event])
        turn = self.turn([], at, doc)
        self.assertEqual((turn.kind, turn.clue, turn.marks, turn.offers), ('host_clue', 'key', ('board:b1',), False))
        self.assertIsNone(self.turn([own(at, marks=turn.marks)], at + RESTS, doc))
        self.assertEqual(self.kind([own(at, marks=turn.marks, heard=False)], at + FAILED_RESTS, doc), 'host_clue', 'nobody has heard it')
        self.assertIsNone(self.turn([], at, party(board=[row], events=[find('key', window=1)[1]])), 'it was laid in another window')
        again, event_again = find('key', 'b2')
        self.assertIsNone(self.turn([own(at, marks=turn.marks)], at + RESTS, party(board=[row, again], events=[event, event_again])), 'the table knows it')

    def test_finds_laid_while_the_host_rests_are_not_lost(self):
        at = OPENED + 20 * MINUTE
        rows, events = zip(*(find(f'key{i}', f'b{i}') for i in range(3)))
        doc, first = party(board=rows, events=events), own(at, marks=['board:b0'])
        self.assertIsNone(self.turn([first], at + MINUTE, doc))
        turn = self.turn([first], at + RESTS, doc)
        self.assertEqual((turn.clue, turn.marks), ('key2', ('board:b1', 'board:b2')))

    def test_a_hearing_a_guess_and_a_newcomer_are_events(self):
        at = OPENED + 20 * MINUTE
        guess = {'id': 'c1', 'kind': 'claim', 'observation_id': None, 'owner_account_id': 'a-cook', 'text': 'Он ушёл по льду'}
        for doc, words in ((party(hearing={'id': 'h1', 'suspect': 'doctor'}), 'обвиняют героя Doctor'),
                           (party(board=[guess], events=[(2, 'board', {'board_id': 'c1'})]), 'Cook выкладывает на доску свою догадку: «Он ушёл по льду»'),
                           (party(events=[(2, 'player_joined', {'character_id': 'cook'})]), 'сел новый человек: Cook')):
            turn = self.turn([], at, doc)
            self.assertEqual(turn.kind, 'host_event')
            self.assertIn(words, turn.why)
            self.assertIsNone(self.turn([own(at, marks=turn.marks)], at + RESTS, doc))
        self.assertIsNone(self.turn([person(at, 'cook'), own(at)], at + RESTS, party(events=[(2, 'player_joined', {'character_id': 'cook'})])), 'they are already talking')

    def test_the_last_hour_is_told_once(self):
        at = CLOSES - timedelta(hours=1)
        turn = self.turn([own(at - 5 * MINUTE)], at)
        self.assertEqual((turn.kind, turn.aloud), ('host_event', True))
        self.assertIn('19:00', turn.why)
        self.assertIsNone(self.turn([own(at, marks=turn.marks)], at + 20 * MINUTE))
        self.assertIsNone(self.turn([person(CLOSES - 2 * MINUTE)], CLOSES - 2 * MINUTE + PAUSE), 'the window is all but over')

    def test_the_night_is_for_sleep_but_people_who_talk_are_heard(self):
        at = OPENED + timedelta(hours=5)
        self.assertIsNone(next_turn(party(), RULES, [], at, title=str, night=True))
        self.assertIsNone(self.turn([own(CLOSES - timedelta(hours=1, minutes=5))], CLOSES - timedelta(minutes=50), night=True))
        self.assertEqual(self.kind([person(at)], at + PAUSE, night=True), 'host_remark')

    def test_he_waits_for_his_own_word_and_backs_off_when_the_model_is_gone(self):
        at = OPENED + 20 * MINUTE
        self.assertIsNone(self.turn([own(at, waits=True, heard=False), person(at + MINUTE)], at + 10 * MINUTE))
        lost, failures = person(at), [own(at + timedelta(minutes=i), heard=False) for i in (2, 12)]
        self.assertIsNone(self.turn([lost, failures[0]], failures[0].at + FAILED_RESTS - MINUTE))
        self.assertIsNotNone(self.turn([lost, failures[0]], failures[0].at + FAILED_RESTS))
        self.assertIsNone(self.turn([lost, *failures], failures[1].at + FAILED_RESTS))
        self.assertIsNotNone(self.turn([lost, *failures], failures[1].at + 2 * FAILED_RESTS))


class VoicesTests(unittest.TestCase):
    def test_the_moves_of_the_host_are_written_for_the_case(self):
        host = json.loads((Path(__file__).resolve().parents[1] / 'content/night_city/manor_lake.voices.json').read_text(encoding='utf-8'))['host']
        self.assertGreaterEqual(len(set(host['moves'])), 8, 'the same move does not come back the same day')


if __name__ == '__main__':
    unittest.main()
