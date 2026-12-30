"""The map of the house (domain/night_case_house.py): what it promises in a room is what the player is offered when he comes there."""
import json
import unittest

from application.night_case_menu import house_of, open_actions
from domain.night_case_house import check_plan, rooms_of, ways_from
from domain.night_case_projection import could_do
from domain.night_case_state import KernelState, PlayerActor
from domain.night_case_talk import VoicesError, check_voices
from domain.night_case_tasks import taken_things
from tests.test_night_case_engine import player_cmd
from tests.test_night_case_seating import CASE, RAW, ROOT, RULES, START, begin, seat
from domain.night_case_engine import step

ME = PlayerActor('a00')
ROOMS = [row['id'] for row in RAW['locations']]
VOICES = json.loads((ROOT / 'content/night_city/manor_lake.voices.json').read_text(encoding='utf-8'))
DEEDS = {'act', 'archive_request', 'story_reply'}
KNOWN = ('owner_letter', 'owner_hand_sample')       # what they say together is seen in the library


def party(hero='housekeeper'):
    return begin([seat(0, hero), seat(1, 'investigator'), seat(2, 'doctor')]).state


def changed(state, change):
    doc = state.document()
    change(doc, next(row for row in doc['players'] if row['account_id'] == ME.account_id))
    return KernelState.from_document(doc, CASE, RULES)


def knows(*clues):
    def change(doc, player):
        source = {'kind': 'action', 'source_id': 'inspect_postbook', 'actor_character': player['character_id'], 'location': 'main_hall', 'window_idx': 1}
        doc['knowledge'] += [{'account_id': ME.account_id, 'observation_id': clue, 'source': source} for clue in clues]
        doc['knowledge'].sort(key=lambda row: (row['account_id'], row['observation_id']))
    return change


def offered(state):
    """What the menu of the room gives: things and papers, not talk."""
    rows = [entry.quote for entry in open_actions(CASE, RULES, state, ME, now_utc=START) if getattr(entry, 'quote', None) and entry.quote.kind in DEEDS]
    return {next(iter(json.loads(row.params).values())) for row in rows}


def the_map(state):
    return {row['id']: row for row in house_of(CASE, RULES, state, ME, now_utc=START)}


class House(unittest.TestCase):
    def test_every_room_promises_what_is_offered_to_whoever_comes(self):
        for hero in ('housekeeper', 'lawyer', 'artist', 'companion'):
            if not any(row['id'] == hero and row['can_be_player'] for row in RAW['characters']):
                continue
            state = party(hero)
            promised, seen = could_do(CASE, RULES, state, ME, now_utc=START), set()
            told = set(taken_things(RAW, state.document(), VOICES['traces'], ME.account_id))   # the table knows it already
            for room, row in the_map(state).items():
                walker = state
                for number, stop in enumerate(row['way']):
                    walker = step(CASE, RULES, walker, ME, player_cmd(walker, ME.account_id, 'move', {'location': stop}, f'walk{room[:3]}{number:02d}'), now_utc=START).state
                self.assertEqual(next(p['location'] for p in walker.players if p['account_id'] == ME.account_id), room)
                self.assertEqual({deed['id'] for deed in promised[room]} - told, offered(walker), f'{hero}: {room}')
                seen.add(room)
            self.assertEqual(seen, set(ROOMS))

    def test_a_spent_window_still_shows_where_there_is_something_to_do(self):
        tired = changed(party(), lambda doc, player: player.update(ap=0))
        self.assertEqual({key: (row['look'], row['goal']) for key, row in the_map(tired).items()},
                         {key: (row['look'], row['goal']) for key, row in the_map(party()).items()})
        self.assertEqual(offered(tired), set())

    def test_talk_is_not_on_the_map(self):
        words = {option['label'] for dialogue in RAW['dialogues'] for node in dialogue['nodes'] for option in node['options']}
        shown = {label for row in the_map(party()).values() for label in (*row['look'], *row['goal'])}
        self.assertTrue(shown and not shown & words)
        self.assertEqual(set(the_map(party())['library']), {'id', 'cell', 'way', 'look', 'goal', 'match'}, 'and nobody is named in a room')

    def test_a_match_is_told_as_a_room_and_never_by_its_label(self):
        state = changed(party(), knows(*KNOWN))
        before, after = the_map(party())['library'], the_map(state)['library']
        self.assertEqual((before['match'], after['match']), (0, 1))
        label = next(row['label'] for row in RAW['actions'] if row['id'] == 'compare_c1')
        self.assertNotIn(label, json.dumps(after, ensure_ascii=False))

    def test_what_the_player_knows_already_does_not_call_him(self):
        clue = 'owner_letter'
        action = next(row for row in RAW['actions'] if row['kind'] == 'examine' and any(e.get('observation') == clue for o in row['outcomes'] for e in o['effects']))
        self.assertIn(action['label'], the_map(party())[action['location']]['look'])
        self.assertNotIn(action['label'], the_map(changed(party(), knows(clue)))[action['location']]['look'])

    def test_a_closed_door_shuts_the_rooms_behind_it_too(self):
        def lock(doc, player):
            doc['public']['locks'] = [{'location': 'winter_garden', 'through_window': 3}]
        rows = the_map(changed(party(), lock))
        for room in ('winter_garden', 'boathouse'):
            self.assertEqual((rows[room]['way'], rows[room]['look'], rows[room]['goal'], rows[room]['match']), (None, [], [], 0), room)
        self.assertIsNotNone(rows['library']['way'])

    def test_the_way_is_the_shortest_and_goes_through_open_doors(self):
        doc = party().document()
        self.assertEqual(ways_from(RAW, doc, 'cellar')['boathouse'], ['kitchen_wing', 'main_hall', 'winter_garden', 'boathouse'])
        self.assertEqual(ways_from(RAW, doc, 'cellar')['cellar'], [])
        self.assertEqual(set(ways_from(RAW, doc, 'library')), set(ROOMS))

    def test_a_case_without_a_plan_still_has_its_rooms(self):
        rows = rooms_of(RAW, party().document(), {}, ME.account_id)
        self.assertEqual(([row['id'] for row in rows], {row['cell'] for row in rows}), (ROOMS, {None}))


class Plan(unittest.TestCase):
    def test_doors_join_rooms_that_stand_side_by_side(self):
        """On the drawing a passage is a short line between two walls: rooms far apart would be joined across a third one."""
        for row in RAW['locations']:
            for other in row['connects']:
                (x, y, w, h), (u, v, p, q) = VOICES['plan'][row['id']], VOICES['plan'][other]
                over_x, over_y = min(x + w, u + p) - max(x, u), min(y + h, v + q) - max(y, v)
                self.assertTrue(over_x > 0 and over_y == 0 or over_y > 0 and over_x == 0, f"{row['id']} – {other}")

    def test_a_wrong_plan_is_refused(self):
        plan = VOICES['plan']
        for wrong in ({**plan, 'attic': [1, 1, 1, 1]}, {key: cell for key, cell in plan.items() if key != 'cellar'}, {**plan, 'cellar': plan['library']},
                      {**plan, 'cellar': [4, 1, 1, 1]}, {**plan, 'cellar': [1, 4, 1]}, {**plan, 'cellar': [1, 0, 1, 1]}, {**plan, 'cellar': [1, True, 1, 1]}, []):
            with self.assertRaises(VoicesError):
                check_voices({**VOICES, 'plan': wrong}, RAW)
        check_voices(VOICES, RAW)


if __name__ == '__main__':
    unittest.main()
