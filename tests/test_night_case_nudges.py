"""«Ночной город» Telegram nudges: what is said about a transition, when, and that no secret is in it."""
from datetime import datetime, timezone

import pytest

from application.night_case_nudges import EVENTS, absence, after_quiet_hours, case_nudges, dossier_card
from handlers.mafia_handlers import NIGHT_ABSENCE_LINES, NIGHT_NUDGE_LINES, render_night_dossier, render_night_nudge

HERO = {'gender': 'm', 'title_forms': {}, 'bio': ''}
CASE = {'meta': {'title': 'Тайна усадьбы'}, 'characters': [
    {**HERO, 'id': 'butler', 'title': 'Дворецкий', 'looks': [{'id': 'a', 'title': 'Дворецкий', 'name': 'Арчибальд',
                                                               'gender': 'm', 'age': 60, 'title_forms': {}, 'art': None}]},
    {**HERO, 'id': 'maid', 'title': 'Горничная', 'gender': 'f'},
]}
RULES = {'timezone': 'Europe/Berlin', 'quiet_start': '23:00', 'quiet_end': '08:00', 'window_count': 14}


def state(*, window_seq=1, phase='investigation', opened: str | None = '2026-11-15T08:00:00Z', hearing=None, final=None,
          statuses=('active', 'active', 'fog', 'departed')):
    players = [{'account_id': f'a{i}', 'character_id': ['butler', 'maid', 'maid', 'maid'][i], 'status': s}
               for i, s in enumerate(statuses)]
    return {'clock': {'window_idx': window_seq, 'window_seq': window_seq, 'phase': phase, 'opened_at': opened},
            'players': players, 'hearing': hearing, 'final': final, 'sealed': {}}


def events_of(result):
    return sorted((account, event) for account, event, *_ in result)


def test_start_tells_every_seated_player_the_one_who_started_included():
    # The start nudge carries the player's own dossier, so the owner who pressed «Начать» gets it too.
    result = case_nudges(CASE, None, state(), [], [], actor_account='a0')
    assert events_of(result) == [('a0', 'start'), ('a1', 'start'), ('a2', 'start')]


OWN = {'role': {'title': 'Дворецкий', 'gender': 'm', 'age': 60, 'bio': {'text': 'Служит  двадцать\nлет.'}},
       'faction': 'investigation', 'secrets': [{'variants': {}, 'body': {'text': 'Видел <лодку> ночью.'}}],
       'goal': {'id': 'g', 'body': {'text': 'Найди виновного.'}, 'criteria': {'text': 'Слушание назовёт его.'}},
       'truth': {'text': 'TRUTH_OF_THE_CASE'}, 'knowledge': ['CLUE'], 'private_events': ['WHISPER']}


def test_the_dossier_card_holds_only_the_players_own_role_secret_and_goal():
    card = dossier_card(OWN)
    assert card == {'title': 'Дворецкий', 'age': 60, 'side': 'Твоя сторона — следствие', 'bio': 'Служит двадцать лет.',
                    'secrets': ['Видел <лодку> ночью.'], 'goal': 'Найди виновного.', 'criteria': 'Слушание назовёт его.',
                    'shadow': False}
    assert 'TRUTH' not in repr(card) and 'CLUE' not in repr(card) and 'WHISPER' not in repr(card)
    shadow = dossier_card({**OWN, 'faction': 'shadow'})
    assert shadow['side'] == 'Твоя сторона — Тень' and shadow['shadow'] and 'TRUTH' not in repr(shadow)
    alone = {**OWN, 'faction': 'independent', 'role': {**OWN['role'], 'gender': 'f'}}
    assert dossier_card(alone)['side'] == 'Ты сама по себе'
    assert dossier_card({**OWN, 'faction': 'independent'})['side'] == 'Ты сам по себе'
    assert len(dossier_card({**OWN, 'role': {'bio': {'text': 'а' * 5000}}})['bio']) == 1200


def test_the_dossier_pages_are_escaped_and_paged_by_buttons():
    payload = {'case_title': 'Тайна усадьбы', 'room_title': 'Наши', 'event': 'start', 'dossier': dossier_card(OWN)}
    url = 'https://t.me/bot/app?startapp=roomid_x'
    text, rows = render_night_nudge(payload, url=url, item_id='0e3b5a52-6a51-4a59-9a39-6c1e0e0e0e0e')
    assert '<b>Роль: Дворецкий</b>, 60' in text and 'Твоя сторона — следствие' in text and 'Видел' not in text
    assert [b.text for b in rows[0]] == ['· Роль ·', 'Тайна', 'Цель'] and rows[1][0].url == url
    assert all(len(b.callback_data.encode()) <= 64 for b in rows[0])
    secret, rows = render_night_dossier(payload, 's', url=url, item_id='i')
    assert 'Видел &lt;лодку&gt; ночью.' in secret and [b.text for b in rows[0]][1] == '· Тайна ·'
    goal, _ = render_night_dossier(payload, 'g', url=url, item_id='i')
    assert 'Найди виновного.' in goal and 'Засчитают, если: Слушание назовёт его.' in goal
    shadow = {**payload, 'dossier': dossier_card({**OWN, 'faction': 'shadow'})}
    assert 'Как всё было на самом деле' in render_night_dossier(shadow, 's', url=url, item_id='i')[0]
    # Without the outbox id (no way to page it) the start nudge stays the short public line.
    assert 'Переверни карту' in render_night_nudge(payload, url=url)[0]


def test_only_the_addressee_can_page_the_dossier(monkeypatch):
    import asyncio
    from contextlib import asynccontextmanager
    from types import SimpleNamespace
    from unittest.mock import AsyncMock

    from handlers.mafia_handlers import MafiaHandlers
    import handlers.mafia_handlers as handlers

    row = SimpleNamespace(id='n1', kind='night_case.nudge', user_id=42,
                          payload={'event': 'start', 'case_title': 'Тайна', 'dossier': dossier_card(OWN)})

    class Session:
        async def get(self, model, key):
            return row if key == 'n1' else None

    class Database:
        @asynccontextmanager
        async def transaction(self):
            yield Session()

    answers = []
    monkeypatch.setattr(handlers, 'acknowledge', AsyncMock(side_effect=lambda q, text=None, **kw: answers.append(text)))
    for user, data, edited in ((42, 'ncd:n1:g', True), (43, 'ncd:n1:g', False), (42, 'ncd:n2:g', False),
                               (42, 'ncd:n1:x', False)):
        query = SimpleNamespace(data=data, edit_message_text=AsyncMock())
        update = SimpleNamespace(callback_query=query, effective_user=SimpleNamespace(id=user))
        asyncio.run(MafiaHandlers(Database()).night_dossier(update, SimpleNamespace(bot=SimpleNamespace(username='Bot'))))
        assert query.edit_message_text.await_count == int(edited), (user, data)
        if edited:
            assert 'Найди виновного.' in query.edit_message_text.await_args.args[0]
        else:
            assert answers[-1] == 'Досье — в деле, во вкладке «Досье».'


def test_a_new_window_is_one_nudge_per_playing_seat_and_a_frozen_table_is_silent():
    result = case_nudges(CASE, state(), state(window_seq=2), [], [])
    assert events_of(result) == [('a0', 'window'), ('a1', 'window'), ('a2', 'window')]
    assert {part for _, _, part, _ in result} == {'window:2'}
    assert result[0][3] == {'window_idx': 2, 'window_seq': 2, 'final_hearing': False}
    assert case_nudges(CASE, state(), state(window_seq=2, phase='frozen', opened=None), [], []) == []
    final_hearing = case_nudges(CASE, state(window_seq=13), state(window_seq=14, phase='final_hearing'), [], [])
    assert final_hearing[0][3]['final_hearing'] is True


ABSENCE_RULES = {**RULES, 'afk_fog_windows': 2, 'afk_depart_windows': 0}
EARLIER_ABSENCE_RULES = {**ABSENCE_RULES, 'afk_depart_windows': 4}   # parties started before 2026-12-23


@pytest.mark.parametrize('status, missed, final_hearing, risk, earlier', [
    ('active', 0, False, None, None), ('active', 1, False, 'fog', 'fog'), ('fog', 2, False, 'hidden', 'hidden'),
    ('fog', 3, False, 'hidden', 'last'),    # nobody is put out any more: the hero waits
    ('fog', 9, False, 'hidden', 'last'),    # by the earlier rule: the table was idle, nobody left, still the last chance
    ('fog', 3, True, None, None),           # the final hearing is the last window
    ('ghost', 3, False, None, None), ('departed', 4, False, None, None),
])
def test_the_next_miss_is_named_by_what_it_costs(status, missed, final_hearing, risk, earlier):
    player = {'status': status, 'missed_windows': missed}
    assert absence(player, ABSENCE_RULES, final_hearing=final_hearing) == risk
    assert absence(player, EARLIER_ABSENCE_RULES, final_hearing=final_hearing) == earlier


def test_a_new_window_warns_only_the_player_who_missed_the_last_one():
    after = state(window_seq=5)
    after['players'][1]['missed_windows'], after['players'][2]['missed_windows'] = 1, 3
    for rules, waiting in ((ABSENCE_RULES, 'hidden'), (EARLIER_ABSENCE_RULES, 'last')):
        result = case_nudges(CASE, state(window_seq=4), after, [], [], rules_doc=rules)
        assert {a: extra.get('absence') for a, _, _, extra in result} == {'a0': None, 'a1': 'fog', 'a2': waiting}
    payload = {'case_title': 'Тайна усадьбы', 'event': 'window', 'window_idx': 5, 'window_count': 14}
    plain = render_night_nudge(payload)[0]
    for risk, line in NIGHT_ABSENCE_LINES.items():
        assert render_night_nudge({**payload, 'absence': risk})[0] == f'{plain}\n\n{line}'
    # Only a window carries the warning, and the group summary never says who was away.
    assert render_night_nudge({**payload, 'event': 'letter', 'absence': 'last'})[0].count('\n') == 1
    from application.night_case_nudges import group_summaries
    assert 'absence' not in repr(group_summaries(CASE, state(window_seq=4), after))


def test_a_hearing_names_the_public_suspect_to_the_eligible_voters_except_the_accuser():
    hearing = {'id': 'hearing:1', 'suspect': 'butler', 'eligible_accounts': ['a0', 'a1', 'a2']}
    result = case_nudges(CASE, state(), state(hearing=hearing), [], [], actor_account='a1')
    assert events_of(result) == [('a0', 'hearing'), ('a2', 'hearing')]
    assert result[0][3] == {'hearing_id': 'hearing:1', 'suspect': 'Арчибальд'}
    # The same hearing on the next move is not news.
    assert case_nudges(CASE, state(hearing=hearing), state(hearing=hearing), [], []) == []


def test_the_last_window_of_a_hearing_calls_those_who_have_not_voted():
    """Four votes of six were missing on 2026-12-28, and the message of the new window said nothing of it."""
    hearing = {'id': 'h', 'suspect': 'maid', 'accuser': 'a0', 'eligible_accounts': ['a0', 'a1'], 'resolve_window': 2,
               'votes': [{'account_id': 'a0', 'choice': 'support', 'citations': []}]}
    told = {account: extra for account, event, _, extra in case_nudges(CASE, state(hearing=hearing), state(window_seq=2, hearing=hearing), [], []) if event == 'window'}
    assert {account: extra.get('vote') for account, extra in told.items()} == {'a0': None, 'a1': 'Горничная', 'a2': None}
    assert 'choice' not in repr(told) and 'support' not in repr(told)
    later = case_nudges(CASE, state(hearing={**hearing, 'resolve_window': 3}), state(window_seq=2, hearing={**hearing, 'resolve_window': 3}), [], [])
    assert not any('vote' in extra for *_, extra in later), 'there is a window more'
    text, _ = render_night_nudge({'event': 'window', 'window_idx': 2, 'window_count': 14, 'case_title': 'Т', **told['a1']})
    assert 'обвиняют: Горничная. Твоего голоса пока нет' in text
    assert 'Слушание' not in render_night_nudge({'event': 'window', 'window_idx': 2, 'window_count': 14, 'case_title': 'Т'})[0]


def test_whispers_and_letters_go_to_their_recipients_only_without_text():
    whisper = {'id': 'm1', 'channel': 'whisper', 'sender_account_id': 'a0', 'recipient_account_ids': ['a0', 'a2'],
               'text': 'SECRET_TEXT'}
    square = {'id': 'm2', 'channel': 'square', 'sender_account_id': 'a0', 'recipient_account_ids': ['a1', 'a2'],
              'text': 'hello'}
    letter = {'kind': 'story_offer', 'event_id': 'e1', 'audience': {'kind': 'accounts', 'ids': ['a1']},
              'payload': {'body': 'SECRET_BODY'}}
    public = {'kind': 'scene', 'event_id': 'e2', 'audience': {'kind': 'public'}, 'payload': {}}
    result = case_nudges(CASE, state(), state(), [whisper, square], [letter, public], actor_account='a0')
    assert events_of(result) == [('a1', 'letter'), ('a2', 'whisper')]
    assert 'SECRET' not in repr(result)


def test_the_end_of_the_case_reaches_everyone_seated_once():
    result = case_nudges(CASE, state(), state(phase='finished', final={'code': 'solved'}), [], [])
    assert events_of(result) == [('a0', 'final'), ('a1', 'final'), ('a2', 'final'), ('a3', 'final')]
    finished = state(phase='finished', final={'code': 'solved'})
    assert case_nudges(CASE, finished, finished, [], []) == []


@pytest.mark.parametrize('utc, expected', [
    ('2026-11-15T10:00:00+00:00', '2026-11-15T10:00:00+00:00'),   # 11:00 in Berlin: now
    ('2026-11-15T22:30:00+00:00', '2026-11-16T07:00:00+00:00'),   # 23:30: tomorrow 08:00
    ('2026-11-16T03:00:00+00:00', '2026-11-16T07:00:00+00:00'),   # 04:00: today 08:00
    ('2026-11-16T07:00:00+00:00', '2026-11-16T07:00:00+00:00'),   # 08:00 sharp: awake
])
def test_quiet_hours_of_the_case_time_zone_hold_a_nudge_until_morning(utc, expected):
    assert after_quiet_hours(datetime.fromisoformat(utc), RULES) == datetime.fromisoformat(expected)
    assert after_quiet_hours(datetime.fromisoformat(utc), RULES).tzinfo is not None


def test_every_event_renders_with_the_open_button_and_unknown_ones_are_dropped():
    base = {'case_title': 'Тайна <усадьбы>', 'room_title': 'Наши', 'window_idx': 3, 'window_count': 14, 'moment': {'day': 2, 'part': 'morning', 'again': False},
            'suspect': 'Арчибальд', 'by': 'Врач <b>', 'text': 'Зайди, скажу про <лодку>.', 'place': 'Кухня', 'closes_at': '2026-12-25T16:00:00Z', 'timezone': 'Europe/Moscow'}
    for event in EVENTS:
        text, rows = render_night_nudge({**base, 'event': event}, url='https://t.me/bot/app?startapp=roomid_x')
        assert text.startswith('🌒 <b>Тайна &lt;усадьбы&gt;</b> · Наши\n')
        assert rows[0][0].text == 'Открыть дело'
    assert 'Утро 2-го дня. ' in render_night_nudge({**base, 'event': 'window'})[0]
    assert 'Утро 2-го дня. Это развязка: назови виновного.' in render_night_nudge({**base, 'event': 'window', 'final_hearing': True})[0]
    assert 'Арчибальд' in render_night_nudge({**base, 'event': 'hearing'})[0]
    assert 'обратились в «Гостиной»: Врач &lt;b&gt;.' in render_night_nudge({**base, 'event': 'called'})[0]
    assert 'Врач &lt;b&gt; зовёт тебя. «Зайди, скажу про &lt;лодку&gt;.»\nГде: Кухня. Разговор стоит одно действие.' in render_night_nudge({**base, 'event': 'invite'})[0]
    assert 'на столе новая находка, её показывает Врач &lt;b&gt;.' in render_night_nudge({**base, 'event': 'find'})[0]
    assert 'Если их не потратить, в 19:00 по Москве они пропадут.' in render_night_nudge({**base, 'event': 'moves'})[0]
    assert render_night_nudge({**base, 'event': 'role'}) is None
    # The lines only use public placeholders.
    assert all(set(__import__('re').findall(r'{(\w+)}', line)) <= {'moment', 'suspect', 'count', 'next', 'by', 'ends', 'votes', 'text', 'place', 'closing'}
               for line in NIGHT_NUDGE_LINES.values())


def test_how_a_hearing_ended_comes_with_the_next_window_and_does_not_say_why():
    from application.night_case_nudges import verdict_of
    from handlers.mafia_handlers import render_night_group
    said = {}
    for resolution in ('wrong', 'not_supported', 'not_proven', 'cancelled'):
        closed = {'kind': 'hearing', 'payload': {'hearing_id': 'h', 'suspect': 'butler', 'stage': 'closed', 'resolution': resolution, 'resolve_window': 4}}
        verdict = verdict_of(CASE, state(window_seq=5), [{'kind': 'window', 'payload': {}}, closed])
        payload = {'case_title': 'Тайна', 'event': 'window', 'window_idx': 5, 'window_count': 14, 'verdict': verdict}
        said[resolution] = render_night_nudge(payload)[0].split('\n\n')[1]
        assert said[resolution] in render_night_group(payload)[0]
    assert said['wrong'] == '⚖️ Слушание закончилось, обвиняли: Арчибальд. Стол ошибся, этот герой выбывает из дела.'
    assert said['cancelled'] == '⚖️ Слушание не состоялось, обвиняли: Арчибальд.'
    # The culprit accused with too little proof reads like anybody else who got away: otherwise the message solves the case.
    assert said['not_proven'] == said['not_supported'] == '⚖️ Слушание закончилось, обвиняли: Арчибальд. Обвинение не подтвердилось.'
    assert verdict_of(CASE, state(), []) is None


def test_a_nudge_is_dated_in_utc_aware_time():
    assert after_quiet_hours(datetime(2026, 11, 15, 12, tzinfo=timezone.utc), RULES).utcoffset().total_seconds() == 0


def test_the_bot_sends_a_current_nudge_with_the_open_button_and_skips_a_stale_one(monkeypatch):
    import asyncio
    from contextlib import asynccontextmanager
    from types import SimpleNamespace
    from unittest.mock import AsyncMock

    import application.night_case_nudges as nudges
    from handlers.mafia_handlers import MafiaHandlers

    class Database:
        @asynccontextmanager
        async def transaction(self):
            yield object()

    room = '0e3b5a52-6a51-4a59-9a39-6c1e0e0e0e0e'
    item = {'id': 'n1', 'kind': nudges.KIND, 'game_id': 'g', 'chat_id': 42, 'user_id': 42, 'claim_version': 1,
            'payload': {'event': 'window', 'window_idx': 2, 'window_count': 14, 'moment': {'day': 1, 'part': 'night', 'again': False}, 'room_id': room,
                        'case_title': 'Тайна усадьбы', 'room_title': 'Наши'}}
    for current in (True, False):
        monkeypatch.setattr(nudges, 'nudge_is_current', AsyncMock(return_value=current))
        queue = SimpleNamespace(delivered=AsyncMock(), skipped=AsyncMock(), uncertain=AsyncMock(), retry_after=AsyncMock())
        bot = SimpleNamespace(username='QuizzyBot', send_message=AsyncMock())
        asyncio.run(MafiaHandlers(Database())._deliver_night_nudge(SimpleNamespace(bot=bot), queue, 'w', item))
        if current:
            args, kwargs = bot.send_message.await_args
            assert args[0] == 42 and 'Ночь 1-го дня. ' in args[1] and kwargs['parse_mode'] == 'HTML'
            button = kwargs['reply_markup'].inline_keyboard[0][0]
            assert button.text == 'Открыть дело' and button.url.endswith('startapp=roomid_' + room)
            queue.delivered.assert_awaited_once()
        else:
            bot.send_message.assert_not_awaited()
            queue.skipped.assert_awaited_once()


def test_the_group_hears_the_start_windows_hearings_and_the_end_but_no_private_mail():
    from application.night_case_nudges import group_summaries
    assert group_summaries(CASE, None, state()) == [('start', 'start', {'window_idx': 1, 'window_seq': 1})], 'and nothing of who is who'
    letter = {'event_id': 'e1', 'kind': 'story_offer', 'audience': {'kind': 'accounts', 'ids': ['a1']}}
    assert case_nudges(CASE, state(), state(), [], [letter]) and group_summaries(CASE, state(), state()) == []
    window = group_summaries(CASE, state(window_seq=1), state(window_seq=2))
    assert window == [('window', 'window:2', {'window_idx': 2, 'window_seq': 2, 'final_hearing': False})]
    hearing = {'id': 'h1', 'suspect': 'butler', 'eligible_accounts': ['a1', 'a2']}
    assert [e for e, *_ in group_summaries(CASE, state(), state(hearing=hearing))] == ['hearing']
    assert group_summaries(CASE, state(), state(hearing=hearing))[0][2]['suspect'] == 'Арчибальд'
    final = group_summaries(CASE, state(), state(phase='finished', final={'code': 'solved'}))
    assert final == [('final', 'final', {'final_code': 'solved'})]
    # The final code is for the group line only; a player's final nudge stays as it was.
    assert all('final_code' not in extra for *_, extra in case_nudges(
        CASE, state(), state(phase='finished', final={'code': 'solved'}), [], []))


def test_group_lines_are_public_and_the_end_never_quotes_the_ending():
    import re
    from handlers.mafia_handlers import NIGHT_GROUP_LINES, NIGHT_GROUP_RESULTS, render_night_group
    base = {'case_title': 'Тайна <усадьбы>', 'room_title': 'Наши', 'window_idx': 3, 'window_count': 14, 'moment': {'day': 2, 'part': 'noon', 'again': False},
            'suspect': 'Арчибальд'}
    url = 'https://t.me/bot/app?startapp=roomid_x'
    for event in ('start', 'window', 'reminder', 'hearing', 'final'):
        text, rows = render_night_group({**base, 'event': event, 'final_code': 'solved'}, url=url)
        assert text.startswith('🌒 <b>Тайна &lt;усадьбы&gt;</b> · Наши\n') and rows[0][0].url == url
    assert 'Полдень 2-го дня. У каждого ' in render_night_group({**base, 'event': 'window'})[0]
    assert 'Это развязка: пора назвать виновного.' in render_night_group({**base, 'event': 'window', 'final_hearing': True})[0]
    assert 'обвиняют: Арчибальд' in render_night_group({**base, 'event': 'hearing'})[0]
    assert 'дело раскрыто' in render_night_group({**base, 'event': 'final', 'final_code': 'solved'})[0]
    assert 'итог — в деле' in render_night_group({**base, 'event': 'final', 'final_code': 'new_code'})[0]
    assert render_night_group({**base, 'event': 'whisper'}) is None
    assert all(set(re.findall(r'{(\w+)}', line)) <= {'moment', 'suspect', 'result', 'count', 'next', 'ends', 'votes'}
               for line in NIGHT_GROUP_LINES.values())
    import json
    from pathlib import Path
    endings = json.loads(Path('content/night_city/manor_lake.case.json').read_text(encoding='utf-8'))['endings']
    assert set(endings) <= set(NIGHT_GROUP_RESULTS), 'every ending of the case has its own short group line'
    assert not {e['text'] for e in endings.values()} & set(NIGHT_GROUP_RESULTS.values())


TASK = {'question': 'Где <хозяин>?', 'text': 'Чей это <шарф>?', 'place': 'Зимний сад'}


def test_a_new_window_says_how_much_it_gives_and_when_the_next_one_comes():
    from handlers.mafia_handlers import render_night_group
    payload = {'event': 'window', 'window_idx': 2, 'window_count': 14, 'actions': 3, 'closes_at': '2026-12-26T06:00:00Z', 'timezone': 'Europe/Moscow',
               'moment': {'day': 1, 'part': 'evening', 'again': False}}
    assert 'Вечер 1-го дня. У тебя снова 3 действия. Новые придут в 09:00 по Москве.' in render_night_nudge(payload)[0]
    assert 'Вечер 1-го дня. У каждого снова 3 действия. Новые придут в 09:00 по Москве.' in render_night_group(payload)[0]
    early = render_night_group({**payload, 'moment': {'day': 1, 'part': 'evening', 'again': True}})[0]
    assert 'Вечер 1-го дня. Все управились раньше, идём дальше. У каждого' in early
    assert 'Новые' not in render_night_nudge({**payload, 'window_idx': 14})[0], 'there are none after the last'
    assert 'назови виновного. Дело закроется в 09:00 по Москве.' in render_night_nudge({**payload, 'window_idx': 14, 'final_hearing': True})[0]
    hearing = {'event': 'hearing', 'suspect': 'Врач', 'votes_until': '2026-12-31T06:00:00Z', 'timezone': 'Europe/Moscow'}
    assert 'Голосовать можно до 09:00 31 декабря по Москве' in render_night_nudge(hearing)[0] and '09:00 31 декабря' in render_night_group(hearing)[0]
    old = {key: payload[key] for key in ('event', 'window_idx', 'window_count')}      # queued before the texts knew it
    assert render_night_nudge(old)[0].endswith('Дело идёт дальше. У тебя снова есть действия.')
    start = {**payload, 'event': 'start', 'window_idx': 1, 'dossier': dossier_card(OWN)}
    assert 'Действий у тебя сейчас: 3. Новые придут в 09:00 по Москве, я напишу сюда.' in render_night_nudge(start, item_id='i')[0]


def test_the_errand_is_read_in_private_and_the_group_hears_only_where_it_is():
    from handlers.mafia_handlers import render_night_group
    base = {'case_title': 'Тайна', 'room_title': 'Наши', 'window_idx': 2, 'window_count': 14}
    text, _ = render_night_nudge({**base, 'event': 'window', 'task': TASK, 'absence': 'fog'})
    assert 'Чей это &lt;шарф&gt;?' in text and '📍 Зимний сад' in text and 'Где &lt;хозяин&gt;?' in text
    assert text.endswith(NIGHT_ABSENCE_LINES['fog']), 'the warning stays the last word'
    dossier = {**base, 'event': 'start', 'task': TASK, 'dossier': dossier_card(OWN)}
    assert 'Чей это &lt;шарф&gt;?' in render_night_nudge(dossier, item_id='i')[0]
    assert 'шарф' not in render_night_dossier(dossier, 's', url=None, item_id='i')[0]
    url, private = 'https://t.me/bot/app?startapp=roomid_x', 'https://t.me/bot?start=delo'
    for event in ('start', 'window'):
        text, rows = render_night_group({**base, 'event': event, 'question': TASK['question']}, url=url, errands=private)
        assert 'Выясняем: <b>Где &lt;хозяин&gt;?</b>' in text and 'в личные сообщения' in text and '«Моё задание»' in text
        assert [(row[0].text, row[0].url) for row in rows] == [('Моё задание', private), ('Открыть дело', url)]
    closes = {'closes_at': '2026-12-25T16:00:00Z', 'timezone': 'Europe/Moscow'}
    text, rows = render_night_group({**base, 'event': 'reminder', 'question': TASK['question'], **closes}, url=url, errands=private)
    assert 'Напоминаю' in text and 'в личных сообщениях' in text and 'пропадут в 19:00' in text and rows[0][0].url == private
    # A case without errands promises none, and neither does the final hearing.
    for payload in ({**base, 'event': 'window'}, {**base, 'event': 'window', 'final_hearing': True}):
        text, rows = render_night_group(payload, url=url, errands=private)
        assert 'задание' not in text and len(rows) == 1


@pytest.mark.parametrize('opened, closes, expected', [
    ('09:00', '19:00', '16:00'),        # three hours before the end of the day window
    ('19:00', '09:00+1', '21:30'),      # the night window: before people go to bed
    ('16:00', '19:00', '18:00'),        # the table was early and the rest of the window is short
    ('17:40', '19:00', None),           # given late: no second message right after the first
    ('22:00', '09:00+1', None),
    ('09:00', '13:00', '11:40'),        # a short window: when a third of it is left
    ('17:00', '21:00', '19:40'),
])
def test_the_group_is_reminded_of_the_errands_before_the_window_closes_and_before_the_night(opened, closes, expected):
    from datetime import timedelta
    from zoneinfo import ZoneInfo
    from application.night_case_nudges import reminder_at
    moscow = ZoneInfo('Europe/Moscow')

    def at(text):
        clock, _, days = text.partition('+')
        return datetime.fromisoformat(f'2026-12-25T{clock}:00').replace(tzinfo=moscow) + timedelta(days=int(days or 0))
    remind = reminder_at(at(opened).astimezone(timezone.utc), at(closes).astimezone(timezone.utc).isoformat().replace('+00:00', 'Z'),
                         {**RULES, 'timezone': 'Europe/Moscow'})
    assert remind == (at(expected) if expected else None)
    assert reminder_at(at(opened), None, RULES) is None, 'a window without an end'


def test_a_group_the_bot_was_removed_from_is_unlinked_and_the_summary_skipped(monkeypatch):
    import asyncio
    from contextlib import asynccontextmanager
    from types import SimpleNamespace
    from unittest.mock import AsyncMock

    from telegram.error import Forbidden

    import application.night_case_nudges as nudges
    import application.room_group as room_group
    from handlers.mafia_handlers import MafiaHandlers

    class Database:
        @asynccontextmanager
        async def transaction(self):
            yield object()

    forgotten = AsyncMock()
    monkeypatch.setattr(nudges, 'summary_is_current', AsyncMock(return_value=True))
    monkeypatch.setattr(room_group, 'forget_group', forgotten)
    item = {'id': 'n1', 'kind': nudges.GROUP_KIND, 'game_id': 'g', 'chat_id': -100, 'user_id': None, 'claim_version': 1,
            'payload': {'event': 'window', 'window_idx': 2, 'window_count': 14, 'room_id': 'r', 'case_title': 'Тайна'}}
    queue = SimpleNamespace(delivered=AsyncMock(), skipped=AsyncMock(), uncertain=AsyncMock(), retry_after=AsyncMock())
    bot = SimpleNamespace(username='Bot', send_message=AsyncMock(side_effect=Forbidden('bot was kicked')))
    asyncio.run(MafiaHandlers(Database())._deliver_night_group(SimpleNamespace(bot=bot), queue, 'w', item))
    assert forgotten.await_args.args[1] == -100
    queue.skipped.assert_awaited_once()
