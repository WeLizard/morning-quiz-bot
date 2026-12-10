"""A whole Night Case game on the live stand, played by guests to the denouement, with every screen shot on the way.

    python tests/ui/night_case_live/bot.py play --players 4
    python tests/ui/night_case_live/bot.py play --heroes investigator,daughter,butler,doctor,maid,cook,gardener,lawyer --solve
    python tests/ui/night_case_live/bot.py play --players 3 --wrong-accusation --run p3-removed
    python tests/ui/night_case_live/bot.py play --players 4 --screens-only --run screens   # 4, 5, 6, 7, 20 only

Needs the stand app and worker running (stand.py). Each run makes fresh guests, a company and a lobby, seats the
players (named heroes, or "any seat"), starts the case and plays every window through the same API and menu the
client uses: players walk the manor, examine, question, ask the archive, publish their finds, answer letters, accuse
and vote; the stand clock jumps to the end of each window. The first player (p01, the company owner) is followed in
the browser: the lobby, the role card, the place after a move made through the interface, and then each screen the
first time the game reaches it. Players are cooperative investigators; --solve reads the sealed variant from the
stand database to accuse the right hero (like the witness planner, a test may know the truth), otherwise the table
votes on what it found. --wrong-accusation first sends one innocent seated hero off the table (screen 15).

Shots (360/390/768/1280 and contrast at 390) and report.json with the button scanner's issues go to
.local/night-case-live/runs/<run>/. The browser is a phone (Android Chrome, touch). After each window every player's
own phone is shot as it stands (windows/wNN_pNN.png, end_pNN.png), and at the end each player's view and history
(public, own, messages) are saved to players/pNN.json. report_pdf.py turns runs into a PDF to read the game by.

    python tests/ui/night_case_live/bot.py look p4-removed p01 10c_board_sheet --tab Улики --button "css=.ncase-evi-tile" --screen

shoots what one guest of an earlier run sees now, without moves (--screen: one screen per width, for sheets).
"""
from __future__ import annotations

import argparse
import json
import random
import re
import sys
import time
from collections import deque
from datetime import datetime, timedelta
from pathlib import Path
from uuid import uuid4

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import stand  # noqa: E402
from driver import Player, jump, launch, snap  # noqa: E402

NAMES = (('Алиса', 'f'), ('Борис', 'm'), ('Вика', 'f'), ('Глеб', 'm'), ('Дина', 'f'), ('Егор', 'm'),
         ('Жанна', 'f'), ('Зоя', 'f'), ('Игнат', 'm'), ('Кира', 'f'), ('Лев', 'm'), ('Мира', 'f'))
# Moves a cooperative investigator does not make unless asked: burning the original destroys the case's evidence.
DESTRUCTIVE = {'destroy_original'}


def iso(value):
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


class Game:
    def __init__(self, args, browser):
        self.args = args
        self.case = json.loads(Path(args.case).read_text(encoding='utf-8'))
        self.links = {l['id']: l['connects'] for l in self.case['locations']}
        self.actions = {a['id']: a for a in self.case['actions']}
        steps = {s['id']: s for s in (self.case.get('personal_tasks') or {}).get('steps', [])}
        self.unsafe = {a['id'] for a in self.case['actions'] if a.get('personal_step')
                       and steps[a['personal_step']]['operation']['kind'] in DESTRUCTIVE and not args.burn}
        # A personal step is someone's own: only its actors walk to it (the letter is the butler's to hand over).
        self.actors = {a['id']: set(steps[a['personal_step']]['actors']) for a in self.case['actions'] if a.get('personal_step')}
        self.run = stand.HOME / 'runs' / (args.run or f'p{args.players}-{datetime.now():%Y%m%d-%H%M%S}')
        self.shots = self.run / 'shots'
        self.report = {'run': self.run.name, 'case': self.case['meta']['id'], 'screens': {}, 'issues': {}, 'log': [], 'actions': []}
        names = list(NAMES)
        self.players = [Player(browser, f'p{i + 1:02d}', self.run, *names[i]) for i in range(args.players)]
        self.lead = self.players[0]
        for pl in self.players:
            pl.journal = self.report['actions']
        self.rng = random.Random(args.seed)
        self.game = self.room = None
        self.done = {p.key: set() for p in self.players}  # actions a player has made or found closed
        self.culprit = self.variant = self.truth = None
        self.goal_ids = set()  # with --solve: actions on the way to the variant's key proofs, made first
        self.accused_wrong = False
        self.wrong_suspect = None  # the innocent the --wrong-accusation hearing is about; the table backs it
        self.seen = set()

    # ---------- setup ----------
    def setup(self):
        for pl in self.players:
            pl.guest()
        lead = self.lead
        boot = lead.req('GET', '/api/night-case/bootstrap?identity=guest')
        cases = boot.get('cases') or boot.get('catalog') or []
        item = next(c for c in cases if (c.get('id') or c.get('case_id')) == self.case['meta']['id'])
        self.room = lead.req('POST', '/api/guest/rooms', {'request_id': uuid4().hex, 'title': f'Стол {self.run.name}'}, viewer=False)['id']
        made = lead.req('POST', f'/api/rooms/{self.room}/night-case/lobby?identity=guest', {
            'command_id': uuid4().hex, 'expected_lobby_revision': 0,
            'params': {'case_id': item.get('id') or item.get('case_id'), 'case_version': item['version'], 'timezone': 'Europe/Berlin'}})
        self.game = made['view']['game_id']
        invite = lead.req('POST', f'/api/guest/rooms/{self.room}/invites', {'expires_in_seconds': 86400, 'max_uses': 12}, viewer=False)
        for pl in self.players[1:]:
            pl.req('POST', '/api/guest/rooms/join', {'short_code': invite['short_code']}, viewer=False)
            pl.lobby(self.game, 'join')
        heroes = self.args.heroes.split(',') if self.args.heroes else [None] * len(self.players)
        for pl, hero in zip(self.players, heroes):
            if hero:
                pl.lobby(self.game, 'seat', {'character_id': hero, 'look_id': None})
            if pl is not lead:
                pl.lobby(self.game, 'ready', {'name': pl.name, 'address_form': pl.form, 'ready': True})
        self.report['game'] = self.game
        self.log(f'game {self.game} room {self.room} seats {heroes}')
        self.pick(lead)
        lead.lobby(self.game, 'ready', {'name': lead.name, 'address_form': lead.form, 'ready': True})
        self.open(lead)
        self.shot(lead, '04_lobby')
        lead.click('Начать дело')
        # The start lands when the view has the player's own hero; a slow start or a confirmation step is waited out.
        end = time.time() + 20
        while not lead.view(self.game).get('self'):
            if time.time() > end:
                raise RuntimeError(f'the case did not start after «Начать дело»; buttons {lead.buttons()}')
            lead.page.wait_for_timeout(700)
        for pl in self.players:
            pl.hero = pl.view(self.game)['self']['character_id']
        self.log('heroes ' + ', '.join(f'{p.key}={p.hero}' for p in self.players))
        # The sealed truth goes into the report for the reader; the players use it only with --solve.
        variant = stand.psql(f"select kernel->'sealed'->>'variant_id' from night_game_sealed where game_id = '{self.game}'")
        self.truth = next(v for v in self.case['variants'] if v['id'] == variant)
        self.log(f"sealed variant {variant}, culprit {self.truth['culprit']}")
        if self.args.solve:
            self.variant, self.culprit = self.truth, self.truth['culprit']
            self.goal_ids = self.goal_actions()
        if self.args.goals:
            self.goal_ids |= set(self.args.goals.split(','))
            self.log('goal actions ' + ', '.join(sorted(self.goal_ids)))

    # ---------- browser ----------
    def open(self, pl, tab=None, button=None):
        pl.open('/app')
        pl.click('Открыть дело')
        pl.page.wait_for_timeout(800)
        pl.page.locator('li').filter(has_text=f'Стол {self.run.name}').first.get_by_role('button', name='Открыть').click()
        # The case is drawn once its view has come: the tabs, or a screen of its own with a dock (role, lobby, pause).
        pl.page.locator('nav.ncase-tabs, .nc-dock').first.wait_for(timeout=15000)
        pl.page.wait_for_timeout(800)
        if tab:
            pl.page.locator('nav.ncase-tabs').get_by_role('button', name=tab, exact=True).click()
            pl.page.wait_for_timeout(900)
        if button and button.startswith('css='):  # a control without a fixed name, e.g. the first evidence tile
            pl.page.locator(button[4:]).first.click()
            pl.page.wait_for_timeout(900)
        elif button:
            pl.click(button)
            pl.page.wait_for_timeout(900)

    def shot(self, pl, name):
        self.report['screens'][name] = pl.key
        self.report['issues'].update(snap(pl.page, self.shots, name))
        self.save()

    def once(self, name, pl, tab=None, button=None):
        if name in self.seen:
            return
        self.seen.add(name)
        try:
            self.open(pl, tab, button)
            self.shot(pl, name)
        except Exception as error:  # a missing button is a finding, not a reason to stop the game
            self.log(f'{name}: {error}')
            self.shots.mkdir(parents=True, exist_ok=True)
            if pl.page is not None:
                pl.page.screenshot(path=str(self.shots / f'missed_{name}.png'), full_page=True)

    def pick(self, pl):
        """Screen 5: a hero with two characters opened before the player is ready (own seat, else a free hero)."""
        try:
            self.open(pl)
            heroes = pl.page.locator('button.ncase-hero:not([disabled])').filter(has_text='персонаж')
            own = heroes.and_(pl.page.locator('[aria-pressed="true"]'))
            (own if own.count() else heroes).first.click()
            pl.page.get_by_role('button', name=re.compile('^Любой из')).wait_for(timeout=8000)
            pl.page.wait_for_timeout(600)
            self.shot(pl, '05_pick')
        except Exception as error:  # a missing screen is a finding, not a reason to stop the game
            self.log(f'05_pick: {error}')

    def free_text(self):
        """Screen 20 «Своими словами» on the place. The stand has no AI host (no provider key), so the browser is told
        the host is on and the host's reading of the words is the stand's: the typed text goes to the server as the
        first examination offered here. The server's proposal, the card «Ведущий понял так» and the dock are real;
        the proposal is then cancelled, so nothing is spent."""
        lead = self.lead
        v = lead.view(self.game)
        row = next((m for m in v['menu'] if (m.get('quote') or {}).get('kind') == 'act'), None)
        if row is None:
            self.log('20_free: no action to map the words to')
            return

        def boot(route):
            response = route.fetch()
            body = response.json()
            body.setdefault('capabilities', {})['free_intent'] = True
            route.fulfill(response=response, json=body)

        def intent(route):
            sent = json.loads(route.request.post_data or '{}')
            if sent.get('text'):
                sent = {**sent, 'text': None, 'selection_id': row['quote']['selection_id']}
            route.continue_(post_data=json.dumps(sent))
        ctx = lead.ctx  # the page is made on the first open; routes on the context cover it
        ctx.route('**/api/night-case/bootstrap*', boot)
        ctx.route(f'**/api/night-case/games/{self.game}/intent*', intent)
        try:
            self.open(lead)
            page = lead.page
            self.past_role(lead)
            page.get_by_role('textbox', name='Что ты хочешь сделать?').fill(
                'Посмотреть, нет ли на подоконнике в библиотеке следов воска')
            lead.click('Предложить действие')
            page.get_by_text('Ведущий понял так').wait_for(timeout=10000)
            page.wait_for_timeout(600)
            self.shot(lead, '20b_free_page')
            # For the sheet: one phone screen from «Своими словами» down to the dock, as the player sees it there.
            page.set_viewport_size({'width': 390, 'height': 844})
            page.wait_for_timeout(400)
            page.get_by_text('Своими словами', exact=True).first.evaluate(
                "e => { e.closest('section, .qw-panel, .nc-card')?.scrollIntoView({block: 'start'});"
                " const bar = document.querySelector('nav.ncase-tabs'); scrollBy(0, -((bar?.getBoundingClientRect().bottom || 0) + 12)); }")
            page.wait_for_timeout(500)
            page.screenshot(path=str(self.shots / '20_free_390.png'))
            self.report['screens']['20_free'] = lead.key
            self.save()
            lead.click('Отмена')
        except Exception as error:
            self.log(f'20_free: {error}')
            self.shots.mkdir(parents=True, exist_ok=True)
            if lead.page is not None:
                lead.page.screenshot(path=str(self.shots / 'missed_20_free.png'), full_page=True)
        finally:
            ctx.unroute('**/api/night-case/bootstrap*')
            ctx.unroute(f'**/api/night-case/games/{self.game}/intent*')

    def role_and_place(self):
        lead = self.lead
        self.open(lead)
        # The first window opens on the role card back; until it is turned and read, the place stays behind it.
        lead.page.get_by_role('button', name='Перевернуть карту').wait_for(timeout=15000)
        self.shot(lead, '06a_role_back')
        lead.click('Перевернуть карту')
        understood = lead.page.get_by_role('button', name=re.compile('^Понятно'))
        understood.wait_for(timeout=10000)
        self.shot(lead, '06_role')
        understood.click()
        lead.page.locator('nav.ncase-tabs').wait_for(timeout=10000)
        lead.page.wait_for_timeout(800)
        self.shot(lead, '07_place')
        # One move through the interface: a talk tile if there is one (screen 8), else the first action.
        tiles = lead.page.locator('button.ncase-act')
        talk = tiles.filter(has=lead.page.locator('.face'))
        target = talk.first if talk.count() else tiles.first if tiles.count() else None
        if target is not None:
            target.click()
            lead.page.wait_for_timeout(600)
            lead.page.locator('.nc-dock').get_by_role('button').last.click()
            lead.page.wait_for_timeout(1500)
            self.shot(lead, '08_after_move')

    # ---------- play ----------
    def view(self, pl):
        return pl.view(self.game)

    def path(self, a, z):
        seen, q = {a: None}, deque([a])
        while q:
            x = q.popleft()
            for y in self.links[x]:
                if y not in seen:
                    seen[y] = x
                    q.append(y)
        if z not in seen:
            return None
        out = []
        while z != a:
            out.append(z)
            z = seen[z]
        return out[::-1]

    def quotes(self, v, kind):
        """The menu's offers of one kind, each with the label its button shows."""
        return [{**m['quote'], 'label': m.get('label')} for m in v['menu'] if (m.get('quote') or {}).get('kind') == kind]

    def forms(self, v, kind):
        return [m for m in v['menu'] if m.get('command_kind') == kind]

    def turn(self, pl):
        """A cooperative investigator's window: publish finds, examine here, question, ask the archive, then walk on."""
        for _ in range(10):
            v = self.view(pl)
            me = v['self']
            if me['status'] != 'active' or v['public'].get('final') or v['public']['clock']['phase'] != 'investigation':
                return
            for kind in ('return_accept', 'story_reply'):
                offer = self.quotes(v, kind)
                if offer:
                    if kind == 'return_accept' or 'offer_event_id' in offer[0]['params']:
                        self.once('23_letter', pl)  # the letter is shot while it is still offered, before the answer
                    pl.command(self.game, v, kind, offer[0]['params'], offer[0]['label'])
                    break
            else:
                pins = self.quotes(v, 'pin')
                if pins:
                    ok, _ = pl.command(self.game, v, 'pin', pins[0]['params'], pins[0]['label'])
                    continue
                if me['ap'] < 1:
                    return
                here = [q for q in self.quotes(v, 'act') if q['params']['action_id'] not in self.unsafe
                        and q['params']['action_id'] not in self.done[pl.key]]
                goals_here = [q for q in here if q['params']['action_id'] in self.goal_ids]
                # A line of talk or an archive request is asked once: the menu keeps offering it, and a player who
                # keeps asking never leaves the room.
                asks = [q for q in self.quotes(v, 'talk') + self.quotes(v, 'archive_request') if self.ask_key(q) not in self.done[pl.key]]
                # Knowing the truth (--solve), the way to a key proof comes before what this room offers.
                step = None if goals_here else self.walk(pl, v, goals_only=True)
                picks = [] if step else goals_here or here or asks
                if picks:
                    choice = picks[0]
                    ok, _ = pl.command(self.game, v, choice['kind'], choice['params'], choice['label'])
                    if choice['kind'] == 'act':
                        if not ok:
                            self.done[pl.key].add(choice['params']['action_id'])
                    else:
                        self.done[pl.key].add(self.ask_key(choice))
                    continue
                step = step or self.walk(pl, v)
                if step is None:
                    return
                ok, _ = pl.command(self.game, v, 'move', {'location': step}, f'Перейти: {self.place_name(step)}')
                if not ok:
                    return
                continue

    def goal_actions(self):
        """The actions that give the sealed variant's key proofs and, back along their «knows» conditions, the
        actions that open them. A table that knows the truth goes for these first; others still explore."""
        grants = {}
        for a in self.case['actions']:
            for o in a['outcomes']:
                variants = (o.get('guard') or {}).get('variants', 'all')
                if variants != 'all' and self.truth['id'] not in variants:
                    continue
                for e in o['effects']:
                    if e['kind'] == 'grant_observation':
                        grants.setdefault(e['observation'], []).append(a)
        wanted, todo, ids = set(), list(self.truth['key_proofs']), set()
        while todo:
            obs = todo.pop()
            if obs in wanted:
                continue
            wanted.add(obs)
            for a in grants.get(obs, []):
                ids.add(a['id'])
                todo += [c['observation'] for c in a.get('available_when', []) if c.get('kind') == 'knows']
        return ids

    def place_name(self, location):
        return next((l['name'] for l in self.case['locations'] if l['id'] == location), location)

    def say(self, pl):
        """One line in «Гостиная» about what the player found this window, as a cooperative table does."""
        v = self.view(pl)
        me, clock = v['self'], v['public']['clock']
        form = next((m for m in self.forms(v, 'say') if m.get('channel') == 'square'), None)
        if me['status'] != 'active' or not form:
            return
        titles = {o['observation_id']: o['title'] for o in me['observations']}
        found = [titles.get(k['observation_id'], k['observation_id']) for k in me['knowledge']
                 if (k.get('source') or {}).get('window_idx') == clock['window_idx']
                 and (k.get('source') or {}).get('actor_character') == pl.hero]
        female = (v['public']['looks'].get(pl.hero) or {}).get('gender') == 'f'
        place = self.place_name(me['location'])
        if found:
            text = (f"{place}: {'нашла' if female else 'нашёл'} " + ', '.join(f'«{t}»' for t in found[:3])
                    + f". {'Выложила' if female else 'Выложил'} на доску.")
        else:
            text = f"{place}: {'обошла' if female else 'обошёл'} всё, нового нет."
        pl.command(self.game, v, 'say', {'channel': 'square', 'recipients': [], 'text': text}, 'Сказать')

    @staticmethod
    def past_role(pl):
        """The first window opens on the role card for everyone: a player turns it and reads it first.
        The card is drawn a moment after the dock, so wait for either the tabs or the card's button."""
        page = pl.page
        card = page.get_by_role('button', name='Перевернуть карту')
        page.locator('nav.ncase-tabs').or_(card).first.wait_for(timeout=15000)
        if card.count():
            pl.click('Перевернуть карту')
            page.get_by_role('button', name=re.compile('^Понятно')).first.click()
            page.locator('nav.ncase-tabs').wait_for(timeout=10000)
            page.wait_for_timeout(800)

    def window_shots(self, name):
        """Each player's own screen on the phone at the end of a window: what they saw before it closed."""
        out = self.run / 'windows'
        out.mkdir(parents=True, exist_ok=True)
        for pl in self.players:
            try:
                self.open(pl)
                page = pl.page
                self.past_role(pl)
                full = page.evaluate('Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)')
                page.set_viewport_size({'width': 390, 'height': max(844, min(full, 5000))})
                page.wait_for_timeout(400)
                page.screenshot(path=str(out / f'{name}_{pl.key}.png'))
                page.set_viewport_size({'width': 390, 'height': 844})
            except Exception as error:  # a screen that did not open is a finding for the report, not a stop
                self.log(f'{name} shot of {pl.key}: {error}')

    def dump(self):
        """What each player has at the end: the view and the whole history streams (the PDF report reads them)."""
        out = self.run / 'players'
        out.mkdir(parents=True, exist_ok=True)
        for pl in self.players:
            data = {'key': pl.key, 'name': pl.name, 'form': pl.form, 'hero': pl.hero, 'view': pl.view(self.game),
                    'history': {s: pl.history(self.game, s) for s in ('public', 'self', 'messages')}}
            (out / f'{pl.key}.json').write_bytes(json.dumps(data, ensure_ascii=False, indent=1).encode('utf-8'))

    @staticmethod
    def ask_key(quote):
        return quote['kind'] + json.dumps(quote['params'], sort_keys=True, ensure_ascii=False)

    def walk(self, pl, v, goals_only=False):
        """The next room on the way to the nearest room with an action this player has not made yet."""
        here = v['self']['location']
        known = {k['observation_id'] for k in v['self']['observations']}
        moves = {q['params']['location'] for q in self.quotes(v, 'move')}
        best = None
        # The way to the key proofs first (--solve), then the nearest room with something not yet done.
        pools = [[a for a in self.case['actions'] if a['id'] in self.goal_ids]] + ([] if goals_only else [self.case['actions']])
        for pool in pools:
            for action in pool:
                if action['id'] in self.done[pl.key] or action['id'] in self.unsafe or action['location'] == here:
                    continue
                if action['id'] in self.actors and pl.hero not in self.actors[action['id']]:
                    continue
                if any(e['kind'] == 'grant_observation' and e['observation'] in known
                       for o in action['outcomes'] for e in o['effects']):
                    continue
                if not all(c.get('kind') != 'knows' or c['observation'] in known for c in action.get('available_when', [])):
                    continue
                route = self.path(here, action['location'])
                if route and route[0] in moves and (best is None or len(route) < len(best)):
                    best = route
            if best:
                break
        if best is None and moves and not goals_only:
            best = [self.rng.choice(sorted(moves))]
        return best[0] if best else None

    def hearing(self):
        """An open hearing: everyone votes; with --solve for the culprit only."""
        for pl in self.players:
            v = self.view(pl)
            hearing = v['public'].get('hearing')
            form = self.forms(v, 'vote')
            if not hearing or not form:
                continue
            accused = hearing.get('suspect') or hearing.get('accused') or hearing.get('character_id')
            support = accused == self.culprit if self.culprit else accused != pl.hero
            if accused == self.wrong_suspect:
                # The scenario under test is a table that frames an innocent: everyone but the accused backs it,
                # even with --solve, so the removed screen (15) and the ghost's view come up.
                support = accused != pl.hero
            cite = [b for b in self.key_rows(v) if b in form[0]['board_ids']] if support else []
            pl.command(self.game, v, 'vote', {'hearing_id': form[0]['hearing_id'], 'choice': 'support' if support else 'oppose',
                                              'citations': (cite or list(form[0]['board_ids']))[:5]})

    def key_rows(self, v):
        """Board proofs of the sealed variant's key observations (--solve), else every proof on the board."""
        # One row per observation: several players may publish the same find, and a hearing counts distinct proofs.
        proofs = list({b['observation_id']: b for b in v['public']['board'] if b.get('kind') == 'proof'}.values())
        if not self.culprit:
            return [b['id'] for b in proofs]
        keys = set(self.variant['key_proofs'])
        return [b['id'] for b in proofs if b.get('observation_id') in keys]

    def accuse(self):
        v = self.view(self.lead)
        if v['public'].get('hearing'):
            return
        seated = [p.hero for p in self.players if p is not self.lead]
        if self.args.wrong_accusation and not self.accused_wrong:
            board = self.key_rows(v)
            innocent = next((h for h in reversed(seated) if h != self.culprit), None)
            if innocent and board and self.forms(v, 'accuse'):
                ok, _ = self.lead.command(self.game, v, 'accuse', {'suspect': innocent, 'citations': board[:2]})
                self.accused_wrong = ok
                self.wrong_suspect = innocent if ok else None
                self.log(f'wrong accusation of {innocent}: {ok}')
            return
        if not self.culprit:
            return
        board = self.key_rows(v)
        if len(board) < self.variant['min_key']:
            return
        for pl in self.players:  # whoever still may accuse: one accusation per player
            pv = self.view(pl)
            if pl.hero != self.culprit and self.forms(pv, 'accuse'):
                ok, _ = pl.command(self.game, pv, 'accuse', {'suspect': self.culprit, 'citations': board[:5]})
                self.log(f'{pl.key} accuses {self.culprit} citing {len(board)} key proofs: {ok}')
                return

    def final_votes(self):
        for pl in self.players:
            v = self.view(pl)
            form = self.forms(v, 'final_vote')
            if not form or v['self'].get('final_ballot'):
                continue
            subjects = [s for s in form[0]['subject_ids'] if s != pl.hero]
            suspect = self.culprit if self.culprit in subjects else self.rng.choice(subjects)
            cite = [b for b in self.key_rows(v) if b in form[0]['board_ids']] or list(form[0]['board_ids'])
            pl.command(self.game, v, 'final_vote', {'suspect': suspect, 'citations': cite[:5]})

    def advance(self):
        """Everyone active finishes the window; the stand clock jumps past the earliest close."""
        public = self.view(self.lead)['public']
        before = public['clock']
        # A hearing the worker resolves after the last check can end the game inside the window: nothing to advance.
        if public.get('final') or before['phase'] == 'finished':
            return
        for pl in self.players:
            v = self.view(pl)
            if self.quotes(v, 'finish_window') and v['self']['status'] == 'active':
                pl.command(self.game, v, 'finish_window', {})
        opened = iso(before['opened_at'])
        for target in (opened + timedelta(seconds=1805), iso(before['closes_at']) + timedelta(seconds=5)):
            jump(target.isoformat())
            after = self.view(self.lead)['public']['clock']
            if after['window_seq'] != before['window_seq'] or self.view(self.lead)['public'].get('final'):
                break
        self.log(f"window {before['window_idx']} -> {after['window_idx']} {after['phase']}")

    def screens(self, window):
        """Each screen the first time the game reaches it, from the player it belongs to."""
        lead = self.lead
        v = self.view(lead)
        if window == 2:
            self.once('09_feed', lead, 'Гостиная')
            self.once('10_board', lead, 'Улики')
            self.once('11_dossier', lead, 'Досье')
        if v['public'].get('hearing'):
            hearing = v['public']['hearing']
            accused = hearing.get('suspect') or hearing.get('accused')
            voter = next((p for p in self.players if p.hero != accused), lead)
            self.once('12_hearing', voter, button='Открыть слушание')
            target = next((p for p in self.players if p.hero == accused), None)
            if target:
                self.once('12b_hearing_accused', target, button='Открыть слушание')
        for pl in self.players:
            me = self.view(pl)['self']
            if me['status'] == 'ghost':
                self.once('15_removed', pl)
            if (me.get('modules') or {}).get('archive_requests'):
                self.once('21_archive', pl, button='Открыть архив')
            if me.get('offers'):
                self.once('23_letter', pl)
        if (v['public'].get('modules') or {}).get('version_archive') and window >= 4:
            self.once('22_versions', lead, 'Улики')

    def play(self):
        self.setup()
        self.role_and_place()
        self.free_text()
        if self.args.screens_only:
            self.log('screens only: the game is left running after the first window opened')
            return
        for _ in range(40):
            v = self.view(self.lead)
            if v['public'].get('final'):
                break
            clock = v['public']['clock']
            if clock['phase'] == 'final_hearing':
                self.once('13_final_hearing', self.lead, button='Перейти к голосованию')
                self.final_votes()
            else:
                for pl in self.players:
                    self.turn(pl)
                    self.say(pl)
                self.accuse()
                self.hearing()
                self.screens(clock['window_idx'])
            self.window_shots(f"w{clock['window_idx']:02d}")
            self.advance()
        self.epilogue()

    @classmethod
    def resume(cls, args, browser):
        """A finished game of an earlier run, to shoot and save its end again (bot.py finish)."""
        game = cls.__new__(cls)
        game.args = args
        game.case = json.loads(Path(args.case).read_text(encoding='utf-8'))
        game.run = stand.HOME / 'runs' / args.run
        game.shots = game.run / 'shots'
        game.report = json.loads((game.run / 'report.json').read_text(encoding='utf-8'))
        game.game = game.report.get('game') or next(re.match(r'game (\S+)', line).group(1) for line in game.report['log'] if line.startswith('game '))
        keys = sorted(path.stem for path in (game.run / 'guests').glob('p*.json'))
        game.players = [Player(browser, key, game.run, *NAMES[i]) for i, key in enumerate(keys)]
        for pl in game.players:
            pl.me()
            pl.hero = pl.view(game.game)['self']['character_id']
            pl.journal = game.report['actions']
        game.lead = game.players[0]
        variant = stand.psql(f"select kernel->'sealed'->>'variant_id' from night_game_sealed where game_id = '{game.game}'")
        game.truth = next(v for v in game.case['variants'] if v['id'] == variant)
        game.seen = set(game.report['screens'])
        return game

    def hub(self, pl):
        """The screens around a case (1, 2, 3) and the case menu (19), shot by a guest of a finished run; nothing in the
        played game changes. «Выбор персонажа» (5) needs a lobby with free seats and is not shot here."""
        pl.open('/app')
        pl.click('Открыть дело')
        pl.page.wait_for_timeout(900)
        self.shot(pl, '01_city')
        pl.click('Новое дело')
        pl.page.wait_for_timeout(900)
        self.shot(pl, '02_worlds')
        pl.click('Дальше: Усадьба у озера')
        pl.page.wait_for_timeout(900)
        self.shot(pl, '03_world')
        self.open(pl)
        pl.page.get_by_role('button', name='Меню', exact=True).first.click()
        pl.page.wait_for_timeout(900)
        self.report['screens']['19_menu'] = pl.key
        self.report['issues'].update(snap(pl.page, self.shots, '19_menu', full=False))
        self.save()

    def epilogue(self):
        """After the final: the denouement screens, every phone, each player's view and history, the report."""
        final = self.view(self.lead)['public'].get('final')
        self.report['final'] = final
        self.log(f'final {json.dumps(final, ensure_ascii=False)[:200]}')
        self.once('14_finale', self.lead)
        loser = next((p for p in self.players if p.hero == self.truth['culprit']), None)
        if loser:
            self.once('14b_finale_culprit', loser)
        self.window_shots('end')
        self.dump()
        self.report['players'] = [{'key': p.key, 'name': p.name, 'form': p.form, 'hero': p.hero} for p in self.players]
        self.report['variant'] = self.truth['id']
        self.report['solve'] = bool(self.args.solve)
        self.save()

    def log(self, line):
        print(line, flush=True)
        self.report['log'].append(line)

    def save(self):
        self.run.mkdir(parents=True, exist_ok=True)
        (self.run / 'report.json').write_bytes(json.dumps(self.report, ensure_ascii=False, indent=1).encode('utf-8'))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    sub = parser.add_subparsers(dest='command', required=True)
    play = sub.add_parser('play')
    play.add_argument('--players', type=int, default=4)
    play.add_argument('--heroes', help='comma-separated heroes in player order; default: every player takes any seat')
    play.add_argument('--solve', action='store_true', help='read the sealed variant and accuse the culprit')
    play.add_argument('--wrong-accusation', action='store_true', help='first send an innocent seated hero off (screen 15)')
    play.add_argument('--goals', help='comma-separated action ids the table makes first, e.g. act_return_letter (screen 23)')
    play.add_argument('--burn', action='store_true', help='let players make destructive personal steps')
    play.add_argument('--case', default=str(stand.REPO / 'content' / 'night_city' / 'manor_lake.case.json'))
    play.add_argument('--seed', type=int, default=7)
    play.add_argument('--run')
    play.add_argument('--screens-only', action='store_true',
                      help='stop after the lobby, the pick (5), the role, the place and own words (20)')
    finish = sub.add_parser('finish', help='an earlier run whose game has ended: shoot and save its end (after a crash)')
    finish.add_argument('run')
    finish.add_argument('--solve', action='store_true', help='record the run as played with --solve')
    finish.add_argument('--case', default=str(stand.REPO / 'content' / 'night_city' / 'manor_lake.case.json'))
    hub = sub.add_parser('hub', help='shoot screens 1, 2, 3 and 19 with a guest of an earlier, finished run')
    hub.add_argument('run')
    hub.add_argument('--player', default='p01')
    hub.add_argument('--solve', action='store_true')
    hub.add_argument('--case', default=str(stand.REPO / 'content' / 'night_city' / 'manor_lake.case.json'))
    free = sub.add_parser('free', help='shoot screen 20 with the first guest of an earlier run whose game still runs')
    free.add_argument('run')
    free.add_argument('--case', default=str(stand.REPO / 'content' / 'night_city' / 'manor_lake.case.json'))
    look = sub.add_parser('look', help='shoot what one guest of an earlier run sees now (no moves in the game)')
    look.add_argument('run')
    look.add_argument('player', help='p01, p02, …')
    look.add_argument('name')
    look.add_argument('--tab')
    look.add_argument('--screen', action='store_true', help='one screen per width, not the full page (sheets, dialogs)')
    look.add_argument('--button', help="a button's name, or css=<selector> for the first match")
    args = parser.parse_args(argv)
    sys.stdout.reconfigure(encoding='utf-8')
    with sync_playwright() as p:
        browser = launch(p)
        try:
            if args.command == 'look':
                run = stand.HOME / 'runs' / args.run
                pl = Player(browser, args.player, run, '', '')
                pl.me()
                game = Game.__new__(Game)
                game.run, game.shots = run, run / 'shots'
                game.open(pl, args.tab, args.button)
                print(pl.buttons())
                snap(pl.page, game.shots, args.name, full=not args.screen)
                return
            if args.command == 'free':
                game = Game.resume(args, browser)
                game.free_text()
                return
            if args.command == 'hub':
                game = Game.resume(args, browser)
                game.hub(next(pl for pl in game.players if pl.key == args.player))
                return
            if args.command == 'finish':
                Game.resume(args, browser).epilogue()
                return
            if args.heroes:
                args.players = len(args.heroes.split(','))
            game = Game(args, browser)
            game.play()
            print('run', game.run)
        finally:
            browser.close()


if __name__ == '__main__':
    main()
