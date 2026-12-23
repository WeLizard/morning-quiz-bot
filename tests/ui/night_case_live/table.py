"""How a cooperative table plays a Night Case: which move each player makes, what it says, whom it accuses and votes for.

Pure play over the case API: no browser, no clock. bot.py plays it on the stand's virtual clock with a phone per player, week.py
plays it on a live site by the real clock. A table that knows nothing plays by what it finds; ``culprit``/``variant``/``goal_ids``
(bot.py --solve) lead it to the sealed truth.
"""
from __future__ import annotations

import json
import random
from collections import deque

NAMES = (('Алиса', 'f'), ('Борис', 'm'), ('Вика', 'f'), ('Глеб', 'm'), ('Дина', 'f'), ('Егор', 'm'),
         ('Жанна', 'f'), ('Зоя', 'f'), ('Игнат', 'm'), ('Кира', 'f'), ('Лев', 'm'), ('Мира', 'f'))
# Moves a cooperative investigator does not make unless asked: burning the original destroys the case's evidence.
DESTRUCTIVE = {'destroy_original'}


class Table:
    wrong_accusation = False

    def __init__(self, case, players, *, burn=False, seed=7):
        self.case = case
        self.links = {l['id']: l['connects'] for l in case['locations']}
        self.actions = {a['id']: a for a in case['actions']}
        steps = {s['id']: s for s in (case.get('personal_tasks') or {}).get('steps', [])}
        self.unsafe = {a['id'] for a in case['actions'] if a.get('personal_step')
                       and steps[a['personal_step']]['operation']['kind'] in DESTRUCTIVE and not burn}
        # A personal step is someone's own: only its actors walk to it (the letter is the butler's to hand over).
        self.actors = {a['id']: set(steps[a['personal_step']]['actors']) for a in case['actions'] if a.get('personal_step')}
        self.players = players
        self.lead = players[0]
        self.rng = random.Random(seed)
        self.game = self.room = None
        self.done = {p.key: set() for p in players}  # actions a player has made or found closed
        self.culprit = self.variant = self.truth = None
        self.goal_ids = set()  # with --solve: actions on the way to the variant's key proofs, made first
        self.accused_wrong = False
        self.wrong_suspect = None  # the innocent the --wrong-accusation hearing is about; the table backs it

    def once(self, name, pl, tab=None, button=None):
        """A screen worth a shot the first time the game reaches it; a table without a browser has nothing to shoot."""

    def log(self, line):
        print(line, flush=True)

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

    def supports(self, pl, accused):
        """Whether the player backs the accusation; with --solve the table backs only the true one."""
        if self.culprit and accused != self.wrong_suspect:
            return accused == self.culprit
        # No truth to go by, or the scenario under test is a table that frames an innocent: everyone but the accused backs it,
        # even with --solve, so the removed screen (15) and the ghost's view come up.
        return accused != pl.hero

    def hearing(self, voters=None):
        """An open hearing: everyone votes (or only ``voters``)."""
        for pl in self.players if voters is None else voters:
            v = self.view(pl)
            hearing = v['public'].get('hearing')
            form = self.forms(v, 'vote')
            if not hearing or not form:
                continue
            accused = hearing.get('suspect') or hearing.get('accused') or hearing.get('character_id')
            support = self.supports(pl, accused)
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
        if self.wrong_accusation and not self.accused_wrong:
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

    def final_votes(self, voters=None):
        for pl in self.players if voters is None else voters:
            v = self.view(pl)
            form = self.forms(v, 'final_vote')
            if not form or v['self'].get('final_ballot'):
                continue
            subjects = [s for s in form[0]['subject_ids'] if s != pl.hero]
            suspect = self.culprit if self.culprit in subjects else self.rng.choice(subjects)
            cite = [b for b in self.key_rows(v) if b in form[0]['board_ids']] or list(form[0]['board_ids'])
            pl.command(self.game, v, 'final_vote', {'suspect': suspect, 'citations': cite[:5]})
