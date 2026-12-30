"""The screens of a case of «Ночной город» on a phone, a tablet and a PC, side by side, without a stand.

    py -3 tests/ui/night_screens.py [screen ...] [--out F:/Temp/night-screens] [--window]

The client is the one of this worktree, the party is invented (scripts/night_guide/scene.py), so a screen that a robot reaches
in ten minutes (a letter, the archive, the final hearing) is here at once. One sheet per screen: 390, 768 and 1280 px wide.
``--window`` shoots one window instead of the whole page: what sticks to its edges stands where the player sees it.
Needs Playwright with Edge and the network (the art pack is read from the running site). Buttons are checked by ui_check.
"""
from __future__ import annotations

import argparse
import copy
import io
import sys
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

sys.path[:0] = [str(Path(__file__).resolve().parents[2] / 'scripts' / 'night_guide'), str(Path(__file__).resolve().parent)]
import scene  # noqa: E402
from ui_check import MIN_GAP, MIN_TAP, SCANNER, ZONE_SCANNER  # noqa: E402

MAX_TILT, MIN_AIR = 1.2, 3      # px: how much more air a pill may have above its words than below them; the least air under them
SIZES = ((390, 844, 400), (768, 1024, 560), (1280, 800, 960))     # width, height, width on the sheet
STORY = ('Свет погас сразу во всём доме. Кто-то в темноте прошёл от лестницы к библиотеке и не отозвался. Когда зажгли свечи, на полу у камина '
         'лежала перчатка, а окно, которое утром сами запирали на два крючка, стояло приоткрытым.\n'
         'Снег на подоконнике ещё не растаял. Значит, открыли его только что.')
ITEMS = [scene.thing(f'i{i}', title, 'Бумага пожелтела, один угол оторван. Подпись внизу сделана другими чернилами: их в доме держат только в библиотеке.', f'manor_item_{art}')
         for i, (title, art) in enumerate((('Журнал корреспонденции', 'owner_calendar'), ('Лист обхода', 'owner_letter'), ('Перехваченный ответ', 'owner_letter'),
                                           ('Конверт с гербом', 'owner_letter'), ('Ключ сервисной панели', 'service_key'), ('Поднос для писем', 'none')))]


def event(key, kind, minute, payload, window=4, **more):
    return {'event_id': key, 'kind': kind, 'window_idx': window, 'at': f'2026-12-01T16:{minute:02d}:00Z', 'payload': payload, **more}


def busy(**changes):
    """A party in the middle of its week: an event with the host's story, finds on the board, people around."""
    art = {'asset_id': 'manor_scene_ev_generator', 'alt': 'Погас свет'}
    blackout = event('e1', 'scene', 1, {'body': {'text': 'В доме погас свет. У камина нашли перчатку.'}}, art=art)
    boarded = scene.board(scene.LETTER, scene.RUMOUR, scene.CALENDAR, *ITEMS)
    for row in boarded[3:6]:
        row['owner_account_id'] = 'a2'
    view = scene.party(**{'public__board': boarded, 'public__chronicle': [blackout], 'public__board_windows': {row['id']: 4 for row in boarded}, **changes})
    view['public']['observations'] = [row['observation'] for row in boarded]
    for row, name in zip(view['public']['players'][1:], ('Маша', 'Константин Сергеевич', 'Света')):     # a long name has to fit its plate
        row.update(name=name, seen_at=view.get('server_now') or '2026-12-01T16:00:00Z')
    view['self']['nearby'] += [{'character_id': 'cook', 'controller': 'player', 'account_id': 'a2'}, {'character_id': 'butler', 'controller': 'npc'}, {'character_id': 'watchman', 'controller': 'npc'}]
    view['history'] = {'public': [event('w4', 'window', 0, {'window_idx': 4, 'opened_at': '2026-12-01T16:00:00Z'}), {**blackout, 'narration': [{'state': 'ready', 'text': STORY}]},
                                  *(event(f'p{i}', 'board', 5 + i, {'board_id': row['id']}) for i, row in enumerate(boarded))],
                       'self': [event('d4', 'window_digest', 2, {'window_idx': 3}, narration=[{'state': 'ready', 'text': STORY}])], 'messages': []}
    return view


def theories(view):
    view['public']['modules'] = {'version_archive': {'theories': [
        {'id': 'lake', 'title': 'Уход через озеро', 'body': {'text': 'Хозяин ушёл по льду через озеро.'}, 'state': 'active', 'links': [{'observation_id': 'i1', 'relation': 'contradicts'}]},
        {'id': 'inside', 'title': 'Укрытие внутри дома', 'body': {'text': 'Хозяина прячут где-то в доме.'}, 'state': 'active', 'links': []}]}}
    view['self']['modules'] = {'version_archive': {'documents': [{'id': 'd1', 'family': 'will', 'revision': 1, 'observation_id': 'i1'}, {'id': 'd2', 'family': 'will', 'revision': 2, 'observation_id': 'i2'}]}}
    view['menu'] += [{'kind': 'choice', 'label': 'В архив', 'quote': {'kind': 'version_mark', 'params': {'version_id': key, 'state': 'archived'}, 'selection_id': f'v{key}', 'cost': 0}} for key in ('lake', 'inside')]
    view['menu'].append({'kind': 'form', 'command_kind': 'claim', 'label': 'Версия'})
    return view


def letter():
    view = scene.party(self__personal={'offers': [{'offer_event_id': 'o1', 'from_character': 'butler', 'art': {'asset_id': 'manor_item_owner_letter'},
                       'body': {'text': 'Дворецкий кладёт на поднос закрытый конверт и отворачивается к окну: прочтёшь ли ты, он не увидит. Принять или отказаться?'}}]})
    view['menu'] += [{'kind': 'choice', 'label': label, 'quote': {'kind': 'story_reply', 'params': {'offer_event_id': 'o1', 'accept': yes}, 'selection_id': f'o{yes}', 'cost': 0}}
                     for label, yes in (('Принять', True), ('Отклонить', False))]
    return view


def archive():
    view = scene.party(self__modules={'archive_requests': {'requests': [
        {'query_id': 'q1', 'label': 'Копия журнала обходов', 'status': 'delivered', 'requested_window': 3, 'answered_window': 4, 'body': {'text': 'Копия нашлась в ящике. Одна строка вписана позже остальных.'}, 'observation_ids': ['i1']},
        {'query_id': 'q2', 'label': 'Копия переписки хозяина', 'status': 'pending', 'requested_window': 4, 'answered_window': None, 'observation_ids': []}]}}, self__observations=ITEMS[1:2])
    view['menu'].append({'kind': 'choice', 'label': 'Копия реестра завещаний', 'quote': {'kind': 'archive_request', 'params': {'query_id': 'q3'}, 'selection_id': 'q3', 'cost': 1}})
    return view


def hearing(phase='investigation'):
    view = busy(public__hearing={'id': 'h1', 'accuser': 'a1', 'suspect': 'watchman', 'opened_window': 3, 'resolve_window': 5, 'initial_citations': ['b0', 'b3'], 'voters': 4, 'votes_cast': 2})
    view['menu'].append({**scene.VOTE, 'board_ids': [f'b{i}' for i in range(9)]})
    if phase == 'final_hearing':
        view['public'].update(hearing=None, final_hearing={'ballots': 1, 'voters': 4})
        view['public']['clock']['phase'] = phase
        view['menu'][-1] = {**scene.VOTE, 'command_kind': 'final_vote', 'subject_ids': list(scene.LOOKS), 'board_ids': [f'b{i}' for i in range(9)]}
    return view


def removed():
    return busy(self__status='ghost', self__ap=0, public__removals=[{'suspect': 'investigator', 'window_idx': 4}])


def talk():
    view = busy()
    view['menu'] += [{'kind': 'choice', 'label': label, 'npc_character_id': 'watchman', 'npc_title': 'Сторож', 'quote': {'kind': 'talk', 'params': {'action_id': f't{i}'}, 'selection_id': f't{i}', 'cost': 1}}
                     for i, label in enumerate(('Расспросить сторожа про ночь', 'Спросить сторожа о домашних', 'Спросить сторожа про расчёт'))]
    return view


def closed():
    view = theories(busy(public__final={'code': 'solved'}))
    view['self']['matches'] = {'rooms': ['library']}
    return view


def tab(name, press=None):
    def go(page):
        scene.tab(page, name)
        if press:
            page.locator('button', has_text=press).first.click()
            page.wait_for_timeout(500)
    return go


def press(words):
    return lambda page: (page.locator('button', has_text=words).first.click(), page.wait_for_timeout(500))


SCREENS = {
    'lobby': (scene.lobby, None),
    'place': (busy, tab('Место')),
    'letter': (letter, tab('Место')),
    'talk': (talk, tab('Место', 'Сторож')),
    'archive': (archive, tab('Место', 'Открыть архив')),
    'feed': (busy, tab('Гостиная')),
    'board': (lambda: theories(busy()), tab('Улики')),
    'closed': (closed, tab('Улики')),
    'record': (busy, tab('Улики', 'Журнал корреспонденции')),
    'dossier': (busy, tab('Досье')),
    'hearing': (hearing, press('слушани')),
    'final': (lambda: hearing('final_hearing'), press('голосовани')),
    'removed': (removed, tab('Место')),
}


PILLS = ('.ncase-tag, .ncase-plate, .nc-tag, .ncase-fac, .ncase-side, .side, .ncase-evi-flag, .nc-evidence-kind, .nc-sys, .nc-clock, .ncase-narr, .nc-age, .w-tag, .w-state, '
         '.nc-world-chip, .ncase-to-chip, .ncase-steps span')
# The eye centres the letters, not the line box with its room for tails: above and below a word there is the same air.
# A word in small letters is measured by «x», one with a capital by «H»; the baseline is read by an empty box on the line.
CENTRE = """selector => { const pen = document.createElement('canvas').getContext('2d'), rows = {};
  for (const pill of document.querySelectorAll(selector)) for (const words of [pill, ...pill.querySelectorAll('.words')].flatMap(node => [...node.childNodes]).filter(node => node.nodeType === 3 && node.data.trim())) {
    const text = words.data.trim(), box = pill.getBoundingClientRect(), style = getComputedStyle(pill); if (!box.width || pill.children.length > 2) continue;
    const line = document.createElement('span'), probe = document.createElement('i'); probe.style.cssText = 'display:inline-block;width:0;height:0';
    words.replaceWith(line); line.append(words, probe); const base = probe.getBoundingClientRect().bottom; line.replaceWith(words);
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const small = !/[\\p{Lu}\\d]/u.test(text) && style.textTransform !== 'uppercase', tall = pen.measureText(small ? 'x' : 'H').actualBoundingBoxAscent;
    if (base - box.top > style.lineHeight.replace('px', '') * 1.9) continue;   // several lines
    rows[`${pill.className} «${text.slice(0, 24)}»`] = [+(base - tall - box.top).toFixed(1), +(box.bottom - base).toFixed(1)]; }
  return Object.entries(rows).map(([name, [over, under]]) => ({name, over, under})); }"""


def shoot(page, name, full):
    """One screen at every size; returns the sheet and what the button scanner says."""
    pictures, issues = [], []
    for width, height, shown in SIZES:
        page.set_viewport_size({'width': width, 'height': height})
        page.wait_for_timeout(350)
        found = page.evaluate(SCANNER, [MIN_GAP, MIN_TAP])['issues'] + (page.evaluate(ZONE_SCANNER, [47, 48]) if width < 768 else [])
        wide = page.evaluate('document.documentElement.scrollWidth')
        issues += [f'{name}@{width}: the words are off the middle: {row}' for row in page.evaluate(CENTRE, PILLS) if abs(row['over'] - row['under']) > MAX_TILT or row['under'] < MIN_AIR]
        issues += [f'{name}@{width}: {row}' for row in found] + ([f'{name}@{width}: the page is {wide} px wide'] if wide > width else [])
        if full:
            tall = page.evaluate('document.documentElement.scrollHeight')
            page.set_viewport_size({'width': width, 'height': max(height, min(tall, 6000))})
            page.wait_for_timeout(250)
        picture = Image.open(io.BytesIO(page.screenshot())).convert('RGB')
        pictures.append(picture.resize((shown, round(picture.height * shown / picture.width)), Image.LANCZOS))
    sheet = Image.new('RGB', (sum(row.width + 14 for row in pictures), max(row.height for row in pictures)), 'white')
    at = 0
    for row in pictures:
        sheet.paste(row, (at, 0))
        at += row.width + 14
    return sheet, issues


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('screens', nargs='*', choices=[[], *SCREENS], help=', '.join(SCREENS))
    parser.add_argument('--out', type=Path, default=Path('F:/Temp/night-screens'))
    parser.add_argument('--window', action='store_true')
    parser.add_argument('--contrast', action='store_true')
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding='utf-8')
    args.out.mkdir(parents=True, exist_ok=True)
    bad = 0
    with sync_playwright() as driver:
        edge = driver.chromium.launch(channel='msedge')
        for name in args.screens or SCREENS:
            make, go = SCREENS[name]
            page = scene.start(edge, copy.deepcopy(make()), size=SIZES[0][:2], scale=1.5)
            if args.contrast:
                page.evaluate("document.documentElement.setAttribute('data-qw-contrast', '1')")
            if go:
                go(page)
            sheet, issues = shoot(page, name, not args.window)
            path = args.out / f'{name}{"-window" if args.window else ""}{"-contrast" if args.contrast else ""}.png'
            sheet.save(path)
            issues += [f'{name}: {error}' for error in page.errors]
            bad += len(issues)
            print(path, sheet.size, *issues, sep='\n  ' if issues else ' ')
            page.context.close()
        edge.close()
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
