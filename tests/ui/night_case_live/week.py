"""A whole week of a Night Case played by robot guests: in minutes on the stand, or by the real clock on a live site.

    python week.py fast [--players 6]      # the stand (stand.py: app and worker running); every window at once
    python week.py start --site https://quiz.mr-lizard.ru --home <dir> [--players 4]
    python week.py tick --home <dir>       # cron, every ten minutes: whoever's hour has come makes a turn
    python week.py status --home <dir>     # where the week stands and what went wrong

``fast`` is the check before a rollout: everyone plays a window as soon as it opens and the stand clock jumps to its end. One player
is away for six windows in a row and comes back: a seat is never lost to absence. It ends with code 1 when anything went wrong.

``start``/``tick`` live through what a jumping clock (bot.py, ``fast``) cannot show, the week itself: windows that open
at 09:00 and 19:00 for real, nights, rollouts in the middle of a game, a player who is away for a day, a hearing that hangs over a
night. This table lives through them. Everyone plays each window once, at an hour of its own; the last player still in
play never closes a window early, so the week lasts its fourteen windows. Needs only httpx and guest_api.py, table.py beside it.

<dir>/week.json holds the game and the guests' sessions (keep it private), <dir>/windows.jsonl one row per window with how late it
opened, <dir>/issues.jsonl everything unexpected, <dir>/moves.jsonl each command with its answer, <dir>/players/*.json the end.
"""
from __future__ import annotations

import argparse
import json
import os
import random
import shutil
import sys
import time
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4
from zoneinfo import ZoneInfo

import httpx

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from guest_api import GuestApi  # noqa: E402
from table import NAMES, Table  # noqa: E402

CASE = HERE.parents[2] / 'content' / 'night_city' / 'manor_lake.case.json'
ZONE = ZoneInfo('Europe/Moscow')
AWAKE = (8.25, 22.75)           # players' day, hours of ZONE
LATE = timedelta(seconds=90)    # a window that stands this long past its end is an issue
AWAY = {5: 'p03', 6: 'p03'}     # one player is away for a day: the fog and the way back
AWAY_FAST = dict.fromkeys(range(4, 10), 'p03')  # three days away: longer than the old rule kept a seat
OPPOSED, BACKED = 4, 10         # windows of the two accusations: the table votes the first down and backs the second


def utc(value):
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


class HttpGuest(GuestApi):
    def __init__(self, site, key, name, form, cookies=None, account=None, hero=None):
        self.site, self.key, self.name, self.form, self.account, self.hero = site, key, name, form, account, hero
        self.http = httpx.Client(base_url=site, timeout=30, cookies=cookies or {}, headers={
            'origin': site, 'x-guest-csrf': '1', 'user-agent': 'Mozilla/5.0 (Linux; Android 14) night-week'})

    def req(self, method, path, body=None, viewer=True):
        headers = {'x-night-expected-viewer': self.account} if viewer and self.account else {}
        reply = self.http.request(method, path, json=body, headers=headers)
        if reply.status_code >= 400:
            raise RuntimeError(f'{self.key} {method} {path.split("?")[0]} -> {reply.status_code} {reply.text[:200]}')
        return reply.json()

    def saved(self):
        return dict(key=self.key, name=self.name, form=self.form, account=self.account, hero=self.hero,
                    cookies={cookie.name: cookie.value for cookie in self.http.cookies.jar})


class Week(Table):
    def __init__(self, home, doc, stand=None):
        self.home, self.doc, self.stand = home, doc, stand     # stand: its clock is ours to move (fast)
        self.moves = []
        players = [HttpGuest(doc['site'], **row) for row in doc['players']]
        super().__init__(json.loads(CASE.read_text(encoding='utf-8')), players, seed=int(time.time()))
        for pl in players:
            pl.journal = self.moves
        self.done.update({key: set(rows) for key, rows in doc['done'].items()})
        self.game, self.room = doc.get('game'), doc.get('room')

    def now(self):
        return self.stand.vnow() if self.stand else datetime.now(timezone.utc)

    # ---------- records ----------
    def row(self, name, **value):
        with (self.home / f'{name}.jsonl').open('a', encoding='utf-8') as out:
            out.write(json.dumps({'at': self.now().astimezone(ZONE).isoformat(timespec='seconds'), **value}, ensure_ascii=False) + '\n')

    def issue(self, what, **more):
        print('ISSUE', what, more, flush=True)
        self.row('issues', what=what, **more)

    def save(self):
        self.doc.update(game=self.game, room=self.room, players=[pl.saved() for pl in self.players],
                        done={key: sorted(rows) for key, rows in self.done.items()})
        for move in self.moves:
            self.row('moves', **move)
        self.moves.clear()
        draft = self.home / 'week.json.tmp'
        draft.write_text(json.dumps(self.doc, ensure_ascii=False, indent=1), encoding='utf-8')
        os.chmod(draft, 0o600)
        draft.replace(self.home / 'week.json')

    # ---------- the start ----------
    def start(self):
        for pl in self.players:
            pl.start_session()
        lead = self.lead
        cases = lead.req('GET', '/api/night-case/bootstrap?identity=guest')['cases']
        item = max((c for c in cases if c['id'] == self.case['meta']['id']), key=lambda c: c['version'])
        self.room = lead.req('POST', '/api/guest/rooms', {'request_id': uuid4().hex, 'title': 'Проверка недели'}, viewer=False)['id']
        self.game = lead.req('POST', f'/api/rooms/{self.room}/night-case/lobby?identity=guest', {
            'command_id': uuid4().hex, 'expected_lobby_revision': 0,
            'params': {'case_id': item['id'], 'case_version': item['version'], 'timezone': ZONE.key}})['view']['game_id']
        invite = lead.req('POST', f'/api/guest/rooms/{self.room}/invites', {'expires_in_seconds': 3600, 'max_uses': 12}, viewer=False)
        for pl in self.players[1:]:
            pl.req('POST', '/api/guest/rooms/join', {'short_code': invite['short_code']}, viewer=False)
            pl.lobby(self.game, 'join')
        for pl in self.players[1:] + [lead]:
            pl.lobby(self.game, 'ready', {'name': pl.name, 'address_form': pl.form, 'ready': True})
        params = {}
        if self.doc.get('ai'):
            host = lead.req('GET', f'/api/night-case/games/{self.game}/ai?identity=guest')
            if not host.get('host_ready'):
                raise SystemExit('this site has no AI host: is NC_LIVE_NARRATOR=1 set for the app and the worker?')
            params = {'ai': {'mode': 'admin', 'expected_epoch': host['epoch'], 'staged_credential_id': None}}
        lead.lobby(self.game, 'start', params)
        for pl in self.players:
            pl.hero = pl.view(self.game)['self']['character_id']
        self.doc['version'] = item['version']
        print('game', self.game, 'heroes', {pl.key: pl.hero for pl in self.players})

    # ---------- one tick ----------
    def hour(self, pl, clock):
        """When this player plays the window: a moment of its own inside the awake part, the same at every tick. None — away."""
        if (AWAY_FAST if self.stand else AWAY).get(clock['window_idx']) == pl.key:
            return None
        if self.stand:
            return utc(clock['opened_at'])
        opened, closes = utc(clock['opened_at']), utc(clock['closes_at'])
        spans, at = [], opened + timedelta(minutes=3)
        while at < closes - timedelta(minutes=15):
            local = at.astimezone(ZONE)
            if AWAKE[0] <= local.hour + local.minute / 60 < AWAKE[1]:
                spans.append(at)
            at += timedelta(minutes=5)
        return random.Random(f'{self.game}:{clock["window_seq"]}:{pl.key}').choice(spans) if spans else opened

    def supports(self, pl, accused):
        return accused != pl.hero and self.doc['window'].get('idx', 0) >= BACKED

    def watch(self, public, now):
        """The clock of the case against the clock on the wall."""
        clock, last = public['clock'], self.doc.setdefault('window', {})
        if clock['phase'] == 'frozen':
            return self.issue('стол встал на паузу', window=clock['window_idx'])
        if last.get('seq') != clock['window_seq'] and clock.get('opened_at'):
            late = (utc(clock['opened_at']) - utc(last['closes_at'])).total_seconds() if last.get('closes_at') else None
            self.row('windows', window=clock['window_idx'], phase=clock['phase'], opened_at=clock['opened_at'],
                     closes_at=clock['closes_at'], late_seconds=late)
            if late is not None and abs(late) > LATE.total_seconds():
                self.issue('окно открылось не вовремя', window=clock['window_idx'], late_seconds=late)
            last.update(seq=clock['window_seq'], idx=clock['window_idx'], closes_at=clock['closes_at'], played=[], stuck=False)
        if clock.get('closes_at') and now > utc(clock['closes_at']) + LATE and not last.get('stuck'):
            last['stuck'] = True
            self.issue('окно не закрылось вовремя', window=clock['window_idx'], closes_at=clock['closes_at'])

    def accuse_once(self, pl, v):
        idx, made = v['public']['clock']['window_idx'], self.doc.setdefault('accused', [])
        due = next((w for w in (OPPOSED, BACKED) if idx >= w and w not in made), None)
        board = self.key_rows(v)
        if due is None or not board or v['public'].get('hearing') or not self.forms(v, 'accuse'):
            return
        suspects = sorted(p.hero for p in self.players if p is not pl)
        ok, _ = pl.command(self.game, v, 'accuse', {'suspect': self.rng.choice(suspects), 'citations': board[:2]})
        if ok:
            made.append(due)

    def table_now(self):
        """The table as the players still in the case see it: whoever has left keeps the snapshot of their last window."""
        gone, newest, self.keeper = self.doc.setdefault('gone', []), None, None
        for pl in self.players:
            v = self.view(pl)
            if v['self']['status'] == 'active':      # the window ends when all of these are done: one of them has to stay
                self.keeper = pl
            if v['self']['status'] == 'departed' and pl.key not in gone:
                gone.append(pl.key)
                self.issue('игрок выбыл из дела', player=pl.key, window=v['public']['clock']['window_idx'])
            if newest is None or v['public'].get('final') or v['public']['clock']['window_seq'] > newest['clock']['window_seq']:
                newest = v['public']
        return newest

    def tick(self):
        now = self.now()
        local = now.astimezone(ZONE)
        public = self.table_now()
        if public.get('final'):
            return self.finish(public)
        self.watch(public, now)
        clock = public['clock']
        if clock['phase'] == 'frozen' or not self.stand and not AWAKE[0] <= local.hour + local.minute / 60 < 23:
            return
        played = self.doc['window']['played']
        for pl in self.players:
            when = None if pl.key in self.doc['gone'] else self.hour(pl, clock)
            if when is None or now < when:
                continue
            try:
                if clock['phase'] == 'final_hearing':
                    self.final_votes([pl])
                elif pl.key not in played:
                    v = self.view(pl)
                    here = self.quotes(v, 'seen') if v['self']['status'] == 'fog' else None
                    if here:    # «Я здесь»: a player back from the fog acts only after it
                        self.row('turns', window=clock['window_idx'], player=pl.key, back_from=v['self']['status'])
                        pl.command(self.game, v, 'seen', here[0]['params'], here[0]['label'])
                    self.turn(pl)
                    self.say(pl)
                    self.accuse_once(pl, self.view(pl))
                self.hearing([pl])
                if pl.key not in played:
                    v = self.view(pl)
                    if pl is not self.keeper and self.quotes(v, 'finish_window') and v['self']['status'] == 'active':
                        pl.command(self.game, v, 'finish_window', {})
                    played.append(pl.key)
                    status = v['self']['status']
                    self.row('turns', window=clock['window_idx'], player=pl.key, hero=pl.hero, status=status, ap=v['self'].get('ap'))
            except (RuntimeError, httpx.HTTPError) as error:    # the next tick tries again, as a player would
                self.issue('ход не прошёл', player=pl.key, window=clock['window_idx'], error=str(error)[:300])

    def fast(self):
        """The whole week at once: a tick per window, then the stand clock jumps past the end of that window."""
        began = time.time()
        self.start()
        self.watch(self.view(self.lead)['public'], self.now())
        for _ in range(40):
            self.tick()
            self.save()
            if self.doc.get('finished'):
                break
            self.hear()
            clock = self.view(self.lead)['public']['clock']
            print(f"окно {clock['window_idx']} {clock['phase']} · {time.time() - began:.0f} с", flush=True)
            if not clock.get('closes_at'):
                break
            self.stand.jump((utc(clock['closes_at']) + timedelta(seconds=5)).isoformat())
        if not self.doc.get('finished'):
            self.issue('неделя не дошла до развязки')
        if self.doc.get('ai') and not any(key.endswith('ready') for key in self.doc.get('heard', {})):
            self.issue('ведущий-ИИ не рассказал ничего')
        self.save()
        print(f'неделя сыграна за {(time.time() - began) / 60:.1f} мин')

    def hear(self):
        """With the AI host: what every player reads of it by now, by kind of event and state."""
        if not self.doc.get('ai'):
            return
        self.stand.settle(2)    # the worker has gone through what this window ordered
        heard = Counter()
        for pl in self.players:
            for stream in ('public', 'self') if pl is self.lead else ('self',):
                for item in pl.history(self.game, stream):
                    heard.update(f"{part['kind']} {part['state']}" for part in item.get('narration', []))
        self.doc['heard'] = dict(sorted(heard.items()))
        print('  ведущий', self.doc['heard'], flush=True)

    def finish(self, public):
        out = self.home / 'players'
        out.mkdir(exist_ok=True)
        for pl in self.players:
            data = {'key': pl.key, 'hero': pl.hero, 'view': pl.view(self.game),
                    'history': {s: pl.history(self.game, s) for s in ('public', 'self', 'messages')}}
            (out / f'{pl.key}.json').write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding='utf-8')
        self.doc['finished'] = self.now().astimezone(ZONE).isoformat(timespec='seconds')
        self.row('windows', final=public['final'])
        print('finished', json.dumps(public['final'], ensure_ascii=False)[:300])


def status(home):
    doc = json.loads((home / 'week.json').read_text(encoding='utf-8'))
    print('партия', doc['game'], 'версия дела', doc.get('version'), 'закончена', doc.get('finished') or 'нет')
    for name, tail in (('windows', 20), ('issues', 30), ('turns', 8)):
        path = home / f'{name}.jsonl'
        rows = path.read_text(encoding='utf-8').splitlines() if path.exists() else []
        print(f'{name}: {len(rows)}')
        print('\n'.join('  ' + row[:260] for row in rows[-tail:]))
    path = home / 'moves.jsonl'
    moves = [json.loads(row) for row in path.read_text(encoding='utf-8').splitlines()] if path.exists() else []
    print('ходов', len(moves), 'отказов', sum(not move['accepted'] for move in moves), sorted({move['code'] for move in moves if not move['accepted']}))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('command', choices=('fast', 'start', 'tick', 'status'))
    parser.add_argument('--home', type=Path, help='required, except for fast: .local/night-case-live/fast')
    parser.add_argument('--site')
    parser.add_argument('--players', type=int, default=4)
    parser.add_argument('--ai', action='store_true', help='fast only: start the game with the AI host (stand.py, NC_LIVE_NARRATOR=1)')
    args = parser.parse_args(argv)
    guests = [dict(key=f'p{i + 1:02d}', name=name, form=form) for i, (name, form) in enumerate(NAMES[:args.players])]
    if args.command == 'fast':
        import stand
        home = args.home or stand.HOME / 'fast'
        if (home / 'week.json').exists():
            if args.home:
                raise SystemExit(f'{home} already holds a week: give another --home')
            shutil.rmtree(home)     # the default folder keeps the last fast week only
        home.mkdir(parents=True, exist_ok=True)
        week = Week(home, {'site': f'http://localhost:{stand.PORT}', 'done': {}, 'window': {}, 'players': guests, 'ai': args.ai}, stand)
        week.fast()
        status(home)
        return int((home / 'issues.jsonl').exists())
    if args.home is None:
        parser.error('--home is required')
    if args.command == 'status':
        return status(args.home)
    args.home.mkdir(parents=True, exist_ok=True)
    os.chmod(args.home, 0o700)
    state = args.home / 'week.json'
    if args.command == 'start':
        if state.exists():
            raise SystemExit(f'{state} already holds a week: give another --home')
        week = Week(args.home, {'site': args.site.rstrip('/'), 'done': {}, 'window': {}, 'players': guests})
        week.start()
        week.watch(week.view(week.lead)['public'], week.now())
        return week.save()
    doc = json.loads(state.read_text(encoding='utf-8'))
    if doc.get('finished'):
        return None
    week = Week(args.home, doc)
    try:
        week.tick()
    except (RuntimeError, httpx.HTTPError) as error:
        week.issue('сайт не ответил', error=str(error)[:300])
    return week.save()


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.exit(main())
