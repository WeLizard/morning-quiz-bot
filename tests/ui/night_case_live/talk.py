"""Live talk in «Гостиная» through two real phones: a new party with the AI host, the heroes asked, a deed told to the host.

    python tests/ui/night_case_live/talk.py --run talk-a
    python tests/ui/night_case_live/talk.py --run talk-a --more --to Пастор "Отец, вы спали той ночью?"

Needs the stand app and worker with NC_LIVE_NARRATOR=1 and a provider: narrator_stub.py, or a real model chosen on the
stand's admin screen (admin.py). Checks on the way: the party opens in the common room, the second phone hears the first
without a reload, a hero answers in place, a clue from the board can be shown, the host's answer leads to the game's own
action that is spent only after «Подтвердить»; a newcomer asks how to play and gets from the walk to a find shown to the
table by the buttons under the host's words, never leaving the room; the errand of the window is walked to and done. Shots and issues.json go to .local/night-case-live/runs/<run>/talk/.
--more says one line in the party of an earlier run, prints the answer and takes the shots more_* (more_house: the sheet of heroes).
"""
from __future__ import annotations

import argparse
from datetime import datetime
import json
import re
import sys
import time
from pathlib import Path
from uuid import uuid4

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
import stand  # noqa: E402
from bot import Game  # noqa: E402
from driver import Player, launch, snap  # noqa: E402

BOX = 'textarea[aria-label="Реплика за столом"]'
CASE = stand.REPO / 'content' / 'night_city' / 'manor_lake.case.json'


class Room:
    """One phone in the common room."""

    def __init__(self, game, player):
        self.game, self.pl = game, player

    @property
    def page(self):
        return self.pl.page

    def enter(self):
        self.game.open(self.pl)
        self.game.past_role(self.pl)
        try:
            self.page.locator(BOX).wait_for(timeout=15000)
        except Exception:
            self.page.screenshot(path=str(self.game.run / f'no_room_{self.pl.key}.png'))
            raise

    def to(self, name):
        """Chooses whom to speak to: a face of the strip, or of the sheet «Герои» when the house is full."""
        chip = self.page.locator('.ncase-to-chip', has_text=name)
        if chip.count():
            chip.click()
        else:
            self.page.locator('.ncase-to-chip', has_text='Герои').click()
            self.page.locator('.nc-sheet .ncase-act', has_text=name).click()
        self.page.wait_for_timeout(200)
        hidden = self.page.evaluate('''() => {const chip = document.querySelector('.ncase-to-chip[aria-pressed="true"]'), row = chip.parentNode,
            a = chip.getBoundingClientRect(), b = row.getBoundingClientRect(); return Math.max(b.left - a.left, a.right - b.right)}''')
        assert hidden <= 1, f'the chosen «{name}» is {hidden:.0f}px behind the edge'

    def shoot_house(self, shots, name):
        """The sheet «С кем поговорить»: every hero the game runs, at every size; then it is closed again."""
        self.page.locator('.ncase-to-chip', has_text='Герои').click()
        self.page.locator('.nc-sheet .ncase-act').first.wait_for()
        issues = snap(self.page, shots, name, full=False)
        self.pl.click('Закрыть')
        return issues

    def say(self, words, wait=True):
        before = set(self.lines())
        self.page.locator(BOX).fill(words)
        self.page.get_by_role('button', name='Сказать').click()
        self.until(lambda: any(words in text for key, text in self.lines().items() if key not in before), f'the line «{words}»')
        return self.answer(before) if wait else None

    def lines(self):
        return dict(self.page.eval_on_selector_all('.ncase-feed [data-line]', 'nodes => nodes.map(n => [n.dataset.line, n.innerText])'))

    def answer(self, before=()):
        """The answers that came after ``before``, once nobody thinks any more."""
        self.until(lambda: not self.page.locator('.ncase-thinks').count(), 'an answer', timeout=60)
        return [text for key, text in self.lines().items() if key not in before]

    def until(self, check, what, timeout=20):
        end = time.time() + timeout
        while not check():
            if time.time() > end:
                raise RuntimeError(f'{self.pl.key}: no {what}; on screen: {list(self.lines().values())[-3:]}; {self.page.locator(".nc-dock-hint").all_inner_texts()}')
            self.page.wait_for_timeout(200)

    def at_end(self):
        return self.page.evaluate('document.documentElement.scrollHeight - innerHeight - scrollY < 4')


class Party(Game):
    def gather(self):
        """The company with its seats, everybody ready."""
        for pl in self.players:
            pl.guest()
        lead = self.lead
        item = next(c for c in lead.req('GET', '/api/night-case/bootstrap?identity=guest')['cases'] if c['id'] == self.case['meta']['id'])
        self.room = lead.req('POST', '/api/guest/rooms', {'request_id': uuid4().hex, 'title': f'Стол {self.run.name}'}, viewer=False)['id']
        self.game = lead.req('POST', f'/api/rooms/{self.room}/night-case/lobby?identity=guest', {
            'command_id': uuid4().hex, 'expected_lobby_revision': 0,
            'params': {'case_id': item['id'], 'case_version': item['version'], 'timezone': 'Europe/Berlin'}})['view']['game_id']
        invite = lead.req('POST', f'/api/guest/rooms/{self.room}/invites', {'expires_in_seconds': 86400, 'max_uses': 12}, viewer=False)
        for pl, hero in zip(self.players, self.args.heroes.split(',')):
            if pl is not lead:
                pl.req('POST', '/api/guest/rooms/join', {'short_code': invite['short_code']}, viewer=False)
                pl.lobby(self.game, 'join')
            pl.lobby(self.game, 'seat', {'character_id': hero, 'look_id': None})
            pl.lobby(self.game, 'ready', {'name': pl.name, 'address_form': pl.form, 'ready': True})

    def begin(self):
        """The start with the AI host; the browser comes in after that."""
        self.gather()
        lead = self.lead
        host = lead.req('GET', f'/api/night-case/games/{self.game}/ai?identity=guest')
        if not host.get('host_ready'):
            raise SystemExit('the stand has no AI host: start the app and the worker with NC_LIVE_NARRATOR=1')
        lead.lobby(self.game, 'start', {'ai': {'mode': 'admin', 'expected_epoch': host['epoch'], 'staged_credential_id': None}})
        for pl in self.players:
            pl.hero = pl.view(self.game)['self']['character_id']
        self.report['game'] = self.game
        self.save()
        self.log(f'game {self.game} heroes ' + ', '.join(f'{p.key}={p.hero}' for p in self.players))

    def find_and_pin(self, pl):
        """The player finds a proof nobody has seen yet and lays it on the board: the host makes a scene of such a one."""
        for _ in range(6):
            v = self.view(pl)
            seen = {row['observation_id'] for row in v['public']['observations']}
            pins = [row for row in self.quotes(v, 'pin') if row['params']['observation_id'] not in seen]
            if pins:
                pl.command(self.game, v, 'pin', pins[0]['params'])
                return True
            acts = self.quotes(v, 'act') or self.quotes(v, 'move')
            if not acts:
                return False
            pl.command(self.game, v, acts[0]['kind'], acts[0]['params'])
        return False


def newcomer(game, room, shot):
    """From «как тут играть?» to a find on the table by the buttons under the host's words."""
    page, laid = room.page, lambda: room.page.locator('.ncase-offers button').all_inner_texts()
    deed = lambda: page.locator('.ncase-offers button', has_text=re.compile('действи|идти:')).first

    def press(what):
        print('press:', deed().inner_text())
        deed().click()
        yes = page.locator('.nc-dock button', has_text='Подтвердить')
        try:
            yes.wait_for(timeout=15000)
        except Exception:
            page.screenshot(path=str(game.run / 'talk' / f't7_{what}_lost.png'))
            print('lost:', what, page.locator('.nc-dock').all_inner_texts(), page.locator('.nc-alert, .nc-net').all_inner_texts(), laid())
            raise
        page.screenshot(path=str(game.run / 'talk' / f't7_{what}_390.png'))
        assert not laid(), 'one decision at a time'
        yes.click()
        page.locator('.ncase-offers button:enabled').first.wait_for(timeout=15000)   # dead until the fresh view has come
    room.to('Ведущий')
    print('host:', room.say('Никто не понимает, как тут играть')[-1])
    print('laid:', laid())
    assert laid() and room.at_end(), 'the host lays deeds before the player, and they are on screen'
    shot(room, 't7_laid')
    if 'идти:' in deed().inner_text():     # free: nothing to confirm
        print('press:', deed().inner_text())
        deed().click()
        room.until(lambda: laid() and 'идти:' not in deed().inner_text(), 'the thing in the room it was walked to')
        print('there:', laid())
    name, left = deed().inner_text(), game.view(room.pl)['self']['ap']
    press('look')
    room.until(lambda: page.locator('.ncase-own').count(), 'the find among the lines')
    assert name not in laid() and game.view(room.pl)['self']['ap'] == left - 1, 'played once, for the price it named'
    page.locator('.ncase-own').get_by_role('button', name='Показать столу').last.wait_for(timeout=15000)
    shot(room, 't8_found')


def errand(game, room, shot):
    """The errand of the window, from the line over the text field to a find: every step by its own button."""
    page, task = room.page, lambda: game.view(room.pl)['self']['task']
    line = page.locator('.ncase-move')
    given = task()
    print('errand:', given['question'], '|', given['text'], '|', given['place'])
    assert given['state'] == 'open' and given['text'] in line.inner_text(), line.inner_text()
    shot(room, 'e1_line')
    for step in (1, 2):
        line.get_by_role('button', name='Открыть').click()
        page.locator('.nc-sheet').wait_for()
        assert given['text'] in page.locator('.nc-sheet').inner_text() and given['question'] in page.locator('.nc-sheet').inner_text()
        if step == 1:
            shot(room, 'e2_sheet', full=False)
        go, left = page.locator('.nc-sheet .ncase-offers button'), game.view(room.pl)['self']['ap']
        print('step:', go.inner_text())
        walk = 'идти:' in go.inner_text()
        go.click()
        if walk:         # free, through every room on the way
            room.until(lambda: game.view(room.pl)['self']['location'] == given['location'], 'the room of the errand')
        else:
            page.locator('.nc-dock button', has_text='Подтвердить').click(timeout=15000)
            room.until(lambda: game.view(room.pl)['self']['ap'] < left, 'the action paid for')
        if task()['state'] == 'found':
            break
        assert walk, 'the deed itself brings the find'
        assert given['text'] in line.inner_text(), 'the errand stays until it is done'
        page.wait_for_timeout(1500)      # the page reads the new place before the next step is asked for
        if step == 1:      # the other way to it: the card at the top of «Место»
            room.pl.click('Место')
            page.get_by_text('Твоё задание').first.wait_for()
            shot(room, 'e3_place')
            room.pl.click('Гостиная')
            line.wait_for()
    assert task()['state'] == 'found', task()
    room.until(lambda: 'Твоё задание' not in line.inner_text(), 'the line lets the errand go once its find is known')
    shot(room, 'e4_found')
    room.pl.click('Место')
    page.get_by_text('Задание выполнено').first.wait_for()
    shot(room, 'e5_done')


def household(game, rooms, shot):
    """What the heroes of the game do by themselves (survey of 2026-12-30): one lays a find with a word of his own, others call players aside.
    The call is seen in three places, leads to the hero, is asked for one action and then is over."""
    lead = game.players[0]
    public = lambda: game.view(lead)['public']
    laid = lambda: [row for row in public()['board'] if row['owner_account_id'].startswith('hero:')]
    clock = public()['clock']
    opened, closes = (datetime.fromisoformat(clock[key].replace('Z', '+00:00')) for key in ('opened_at', 'closes_at'))
    assert not laid() and not any(game.view(pl)['self'].get('call') for pl in game.players), 'nobody has done anything yet'
    for share in range(2, 9):     # not all at once: each hero has his own hour
        lead.req('POST', '/stand/jump', {'to': (opened + (closes - opened) * share / 10).isoformat()})
        called = [room for room in rooms if game.view(room.pl)['self'].get('call')]
        print(f'{share * 10}% of the window: finds {len(laid())}, called {[room.pl.hero for room in called]}')
        if laid() and len(called) == (len(rooms) + 1) // 2:
            break
    assert len(laid()) == 1 and called, 'one find and the calls'
    room, find = called[0], laid()[0]
    page, call = room.page, game.view(room.pl)['self']['call']
    print('find:', find['owner_account_id'], find['source'], '| call:', call['character_id'], call['question'], '|', call['text'])
    assert all(other in called or not game.view(other.pl)['self'].get('call') for other in rooms), 'the others know nothing of it'
    page.get_by_text(call['text']).first.wait_for(timeout=30000)
    said = page.locator('.ncase-said').first
    said.wait_for(timeout=30000)
    print('he said:', said.inner_text())
    shot(room, 'h1_room')
    page.locator('nav.ncase-tabs button', has_text='Улики').click()
    shot(room, 'h2_board')
    room.pl.click('Место')
    card = page.locator('.nc-card', has=page.get_by_text('Тебя зовут', exact=True)).first      # the map has the same words in its legend
    card.wait_for()
    assert call['text'] in card.inner_text()
    shot(room, 'h3_place')
    for step in range(2):
        go, before = card.locator('.ncase-offers button'), game.view(room.pl)['self']
        print('step:', go.inner_text())
        walk = 'идти:' in go.inner_text()
        go.click()
        if not walk:
            page.locator('.nc-dock button', has_text='Поговорить').click(timeout=15000)
            room.until(lambda: game.view(room.pl)['self']['ap'] == before['ap'] - 1, 'the question costs one action')
            break
        room.until(lambda: game.view(room.pl)['self']['location'] == call['location'], 'the room of the hero')
        page.wait_for_timeout(1500)
    assert game.view(room.pl)['self']['call']['state'] == 'heard', 'asked and answered'
    card.wait_for(state='detached', timeout=15000)
    shot(room, 'h4_heard')
    assert page.locator('.ncase-act', has_text=call['question']).count() == 0, 'the same words are not sold twice'
    room.pl.click('К месту')
    source = next(row for row in game.case['actions'] if row['id'] == find['source']['source_id'])
    there = game.view(room.pl)
    for step in game.path(there['self']['location'], source['location']):
        there = game.view(room.pl)
        room.pl.command(game.game, there, 'move', next(row for row in game.quotes(there, 'move') if row['params']['location'] == step)['params'])
    assert source['id'] not in {row['params'].get('action_id') for row in game.quotes(game.view(room.pl), 'act')}, 'nobody searches again for what the table has'
    page.get_by_text(re.compile('Это уже на столе|Здесь уже кто-то был')).first.wait_for(timeout=30000)
    shot(room, 'h5_taken')


def people(game, first, second, shot, shots):
    """One player speaks to another: chosen in the sheet, nobody answers for him, he sees it is said to him and answers in one press."""
    issues = first.shoot_house(shots, 'p1_house')
    first.to('Горничная')
    assert 'получит обращение, увидят все' in first.page.locator('.nc-dock-hint').inner_text()
    shot(first, 'p2_chosen')
    strip = first.page.locator('.ncase-to')
    left = lambda: strip.evaluate('node => node.scrollLeft')
    box, was = strip.bounding_box(), left()
    assert was > 0, 'the chosen one is past the edge: there is something to turn'
    x, y = box['x'] + 60, box['y'] + box['height'] / 2
    first.page.mouse.move(x, y)
    first.page.mouse.down()
    first.page.mouse.move(x + 90, y, steps=6)
    first.page.mouse.up()
    assert left() < was, 'a mouse drags the strip'
    assert first.page.locator('.ncase-to-chip[aria-pressed="true"]').inner_text().startswith('Горничная'), 'a drag is not a press'
    at = left()
    first.page.mouse.wheel(0, 60)
    first.page.wait_for_timeout(300)
    assert left() > at, 'the wheel turns it too'
    strip.evaluate('node => { node.scrollLeft = 0; }')
    first.page.wait_for_timeout(12000)   # the page reads the case and the talk anew several times
    assert left() == 0, 'the strip stays where the player has left it'
    first.say('Где ты была вечером?', wait=False)
    first.page.wait_for_timeout(2500)
    assert not first.page.locator('.ncase-thinks').count(), 'no model answers for a person'
    shot(first, 'p3_said')
    second.until(lambda: '→ тебе' in ' '.join(second.lines().values()), 'the words said to this player', timeout=10)
    shot(second, 'p4_heard')
    volume(second.page, shots)
    portrait, where = second.page.locator('.nc-msg .ncase-open.xs').last, lambda: second.page.evaluate('scrollY')
    portrait.scroll_into_view_if_needed()
    at = where()
    portrait.click()
    second.page.locator('.nc-sheet').wait_for()
    assert 'Садовник' in second.page.locator('.nc-sheet').inner_text()
    second.pl.click('Закрыть')
    second.page.wait_for_timeout(500)
    assert abs(where() - at) < 4, f'the room stays where it was read: {at} -> {where()}'
    portrait.click()
    second.page.locator('.nc-sheet').wait_for()
    shot(second, 'p6_hero', full=False)
    second.pl.click('Закрыть')
    second.page.get_by_role('button', name='Ответить').click()
    assert second.page.locator('.ncase-to-chip[aria-pressed="true"]').inner_text().startswith('Садовник')
    second.say('На кухне, с поваром.', wait=False)
    first.until(lambda: 'На кухне' in ' '.join(first.lines().values()), 'the answer on the first phone', timeout=10)
    assert not second.page.get_by_role('button', name='Ответить').count(), 'answered'
    shot(first, 'p5_answered')
    assert game.find_and_pin(game.players[2]), 'no proof to show'
    clue = first.page.locator('button.ncase-pub, .ncase-pub button').last
    clue.wait_for(timeout=30000)
    shot(first, 'p7_published')
    clue.click()
    first.page.locator('.nc-sheet .ncase-evi').wait_for()
    shot(first, 'p8_clue', full=False)
    first.pl.click('Закрыть')
    return issues


def stranded(game, room, shot):
    """All the actions of the window are spent: the map still leads through the house, one press for the whole way, and says when it can be searched."""
    pl, page = room.pl, room.page
    while (view := game.view(pl))['self']['ap']:
        deeds = game.quotes(view, 'act')
        if not deeds:
            door = next(row for row in view['self']['house'] if row['way'] and row['look'])['way'][0]
            deeds = [row for row in game.quotes(view, 'move') if row['params']['location'] == door]
        pl.command(game.game, view, deeds[0]['kind'], deeds[0]['params'])
    pl.click('Место')
    page.wait_for_timeout(9000)
    house, names = game.view(pl)['self']['house'], {row['id']: row['name'] for row in game.view(pl)['public']['locations']}
    far = max((row for row in house if row['way'] and row['look']), key=lambda row: len(row['way']))
    page.locator('.ncase-room', has_text=names[far['id']]).click()
    page.locator('.ncase-roomnote', has_text='Действия кончились').wait_for()
    shot(room, 's1_far_room')
    print('walk:', far['way'])
    page.get_by_role('button', name='Идти сюда').click()
    room.until(lambda: game.view(pl)['self']['location'] == far['id'], 'the far room is reached')
    page.get_by_text('Действия кончились').first.wait_for(timeout=20000)
    shot(room, 's2_stranded')
    pl.click('Гостиная')
    page.locator(BOX).wait_for()
    room.say('Я пока тут, подожду.', wait=False)


def volume(page, shots):
    """The slider in the ⚙ menu: dragged by a finger's width, kept while the page redraws the menu, read back from the profile."""
    page.locator('[data-qw-gear]:visible').first.click()
    slider = page.locator('.qw-menu input[type=range]')
    slider.wait_for()
    page.wait_for_timeout(400)
    box = slider.bounding_box()
    y = box['y'] + box['height'] / 2
    page.mouse.move(box['x'] + box['width'] * .2, y)
    page.mouse.down()
    page.mouse.move(box['x'] + box['width'] * .5, y, steps=5)
    page.evaluate('QW.menu.refresh()')   # a fresh view of the game comes while the slider is held
    page.mouse.move(box['x'] + box['width'] * .8, y, steps=5)
    with page.expect_response(lambda answer: 'game-preferences' in answer.url and answer.request.method == 'POST') as saved:
        page.mouse.up()
    kept = saved.value.json()['game_preferences']['music_volume']
    assert 70 <= kept <= 90, kept
    assert page.evaluate('NightCity.kit.music.volume') == kept / 100
    page.screenshot(path=str(shots / 'p9_volume_390.png'))
    page.keyboard.press('Escape')
    print('volume', kept)


def play(game):
    issues, shots = {}, game.run / 'talk'

    def shot(room, name, **kw):
        issues.update(snap(room.page, shots, name, **kw))
    game.begin()
    first, second = Room(game, game.players[0]), Room(game, game.players[1])
    if game.args.newcomer or game.args.errand:
        second.enter()
        (newcomer if game.args.newcomer else errand)(game, second, shot)
        print('issues', {name: rows for name, rows in issues.items() if rows})
        return
    first.enter()
    second.enter()
    if game.args.household:
        third = Room(game, game.players[2])
        third.enter()
        household(game, (first, second, third), shot)
        print('issues', {name: rows for name, rows in issues.items() if rows})
        return
    if game.args.stranded:
        stranded(game, first, shot)
        print('issues', {name: rows for name, rows in issues.items() if rows})
        return
    if game.args.people:
        issues.update(people(game, first, second, shot, shots))
        print('issues', {name: rows for name, rows in issues.items() if rows})
        return
    assert first.page.locator('nav.ncase-tabs button').first.get_attribute('aria-current') == 'page', 'the party opens in the common room'
    shot(first, 't1_room')
    first.say('Вечер добрый. Кто последним видел хозяина?', wait=False)
    second.until(lambda: 'Кто последним видел хозяина?' in ' '.join(second.lines().values()), 'the line of the other phone', timeout=10)
    issues.update(first.shoot_house(shots, 't2_house'))
    first.to('Сторож')
    first.say('Что ты видел той ночью у причала?', wait=False)
    first.page.screenshot(path=str(shots / 't2_thinks_390.png'))
    print('hero:', first.answer()[-1])
    assert first.at_end(), 'the newest line is on screen'
    shot(first, 't3_answer')
    assert game.find_and_pin(game.players[2]), 'no proof to show'
    first.until(lambda: first.page.locator('.ncase-host-line').count() > 1, 'the scene the host makes of the clue', timeout=30)
    first.page.wait_for_timeout(9000)   # the board comes with the page's own poll
    first.to('Пастор')
    first.pl.click('Показать улику с доски')
    first.page.screenshot(path=str(shots / 't4_sheet_390.png'))
    first.page.locator('.nc-sheet .ncase-evi-tile').first.click()
    print('shown:', first.say('Узнаёте эту вещь?')[-1])
    deed = game.quotes(game.view(game.players[0]), 'act')[0]['label']
    first.to('Ведущий')
    print('host:', first.say(f'Хочу сделать вот что: {deed.lower()}')[-1])
    first.page.get_by_role('button', name='Подтвердить').wait_for(timeout=30000)
    first.page.screenshot(path=str(shots / 't5_deed_390.png'))
    left = game.view(game.players[0])['self']['ap']
    first.pl.click('Подтвердить')
    first.until(lambda: first.page.locator('.ncase-own').count(), 'the own result among the lines')
    assert game.view(game.players[0])['self']['ap'] < left, 'the deed is spent once it is confirmed'
    shot(first, 't6_talk')
    newcomer(game, second, shot)
    third = Room(game, game.players[2])
    third.enter()
    errand(game, third, shot)
    (shots / 'issues.json').write_text(json.dumps(issues, ensure_ascii=False, indent=1), encoding='utf-8')
    print('issues', {name: rows for name, rows in issues.items() if rows})
    print('run', shots)


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('--run', required=True)
    parser.add_argument('--heroes', default='gardener,maid,investigator', help='everybody else stays with the game and answers')
    parser.add_argument('--newcomer', action='store_true', help='only the way of a newcomer by the buttons under the host\'s words')
    parser.add_argument('--errand', action='store_true', help='only the errand of the window: from its line over the text field to the find')
    parser.add_argument('--stranded', action='store_true', help='only a walk over the map with no actions left')
    parser.add_argument('--household', action='store_true', help='only what the heroes of the game do by themselves: a find on the table, a call aside')
    parser.add_argument('--people', action='store_true', help='only one player speaking to another')
    parser.add_argument('--more', help='one more line in the party of this run')
    parser.add_argument('--to', default='Всем')
    parser.add_argument('--player', default='p01')
    args = parser.parse_args()
    args.players, args.case = len(args.heroes.split(',')), str(CASE)
    args.wrong_accusation = args.burn = args.solve = False
    args.goals, args.seed = None, 7
    sys.stdout.reconfigure(encoding='utf-8')
    with sync_playwright() as p:
        browser = launch(p)
        try:
            if not args.more:
                play(Party(args, browser))
                return
            game = Party.__new__(Party)
            game.run = stand.HOME / 'runs' / args.run
            room = Room(game, Player(browser, args.player, game.run, '', ''))
            room.pl.me()
            room.enter()
            print('house', room.shoot_house(stand.HOME / 'runs' / args.run / 'talk', 'more_house'))
            room.to(args.to)
            print('\n'.join(room.say(args.more)))
            print('issues', snap(room.page, stand.HOME / 'runs' / args.run / 'talk', 'more'))
        finally:
            browser.close()


if __name__ == '__main__':
    main()
