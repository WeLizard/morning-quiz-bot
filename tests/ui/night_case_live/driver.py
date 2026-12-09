"""Playwright side of the live stand (see stand.py): guests, the case API as the client calls it, the clock, shots.

Runs under a Python that has Playwright (the global one on this PC); it imports nothing of the app.
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path
from uuid import uuid4

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import stand  # noqa: E402
from ui_check import MIN_GAP, MIN_TAP, SCANNER, ZONE_SCANNER  # noqa: E402

BASE = f'http://localhost:{stand.PORT}'
WIDTHS = ((360, 780), (390, 844), (768, 1024), (1280, 800))
PHONE_AGENT = ('Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) '
               'Chrome/131.0.0.0 Mobile Safari/537.36')
# The Playwright build this PC has installed; another PC sets NC_LIVE_CHROMIUM or uses Playwright's own browser.
CHROMIUM = os.environ.get('NC_LIVE_CHROMIUM') or r'F:/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe'


def launch(p):
    return p.chromium.launch(executable_path=CHROMIUM) if Path(CHROMIUM).exists() else p.chromium.launch()


def passes():
    try:
        return int(stand.PASSES_FILE.read_text())
    except (FileNotFoundError, ValueError):
        return 0


def settle(n=2, timeout=90):
    """Wait for n worker passes: everything due by the stand clock has been applied."""
    start, end = passes(), time.time() + timeout
    while passes() < start + n:
        if time.time() > end:
            raise TimeoutError('the stand worker runs no passes (tests/ui/night_case_live/worker.py)')
        time.sleep(0.3)


def jump(to):
    """Move the stand clock forward to an ISO time (served by worker.py) and let the worker apply the deadlines."""
    stand.JUMP_FILE.write_text(json.dumps({'to': to}), encoding='utf-8')
    end = time.time() + 90
    while stand.JUMP_FILE.exists():
        if time.time() > end:
            raise TimeoutError('jump not served: is worker.py running?')
        time.sleep(0.3)
    settle(2)


class Player:
    """One guest with its own browser context; the API calls carry the guest CSRF header the client sends."""

    def __init__(self, browser, key, home: Path, name: str, form: str):
        self.key, self.name, self.form, self.home = key, name, form, home
        saved = home / 'guests' / f'{key}.json'
        # Every guest is on a phone: a touch screen 390×844 and an Android browser, as players open the case from Telegram.
        self.ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='ru-RU',
                                       is_mobile=True, has_touch=True, user_agent=PHONE_AGENT,
                                       timezone_id='Europe/Berlin', service_workers='block',
                                       storage_state=str(saved) if saved.exists() else None)
        self.page = None
        self.account = None
        self.hero = None
        self.journal = None  # a shared list: each command with its menu label, receipt and caused events (bot.py)

    def me(self):
        me = self.req('GET', '/api/guest/me', viewer=False)
        self.account = me.get('account_id') or me.get('id') or (me.get('account') or {}).get('id')
        return me

    def req(self, method, path, body=None, viewer=True):
        headers = {'origin': BASE, 'x-guest-csrf': '1'}
        if viewer and self.account:
            headers['x-night-expected-viewer'] = self.account
        if body is not None:
            headers['content-type'] = 'application/json'
        r = self.ctx.request.fetch(BASE + path, method=method, headers=headers, data=None if body is None else json.dumps(body))
        try:
            value = r.json()
        except Exception:
            value = {'text': r.text()[:300]}
        if r.status >= 400:
            raise RuntimeError(f'{self.key} {method} {path} -> {r.status} {value}')
        return value

    def guest(self):
        # The sign-in bucket is tight on purpose (429 with Retry-After); runs one after another wait it out.
        for attempt in range(15):
            try:
                me = self.req('POST', '/api/guest/start', {}, viewer=False)
                break
            except RuntimeError as error:
                if ' 429 ' not in str(error) or attempt == 14:
                    raise
                print(f'  {self.key} guest start: too many requests, waiting 60 s', flush=True)
                time.sleep(60)
        self.account = me.get('account_id') or me.get('id') or (me.get('account') or {}).get('id')
        # The session stays on disk: after the run the same guest can open its game again (bot.py look).
        (self.home / 'guests').mkdir(parents=True, exist_ok=True)
        self.ctx.storage_state(path=str(self.home / 'guests' / f'{self.key}.json'))
        return me

    # The case API
    def view(self, game):
        return self.req('GET', f'/api/night-case/games/{game}/view?identity=guest')

    def history(self, game, stream):
        """A whole history stream (public, messages, …) from the first row, page by page as the client reads it."""
        rows, cursor = [], None
        for _ in range(200):
            page = self.req('GET', f'/api/night-case/games/{game}/history?identity=guest&stream={stream}&limit=50'
                            + (f'&cursor={cursor}' if cursor else ''))
            rows += page.get('items') or []
            cursor = page.get('next_cursor')
            if not cursor:
                break
        return rows

    def lobby(self, game, path, params=None):
        v = self.view(game)
        return self.req('POST', f'/api/night-case/games/{game}/{path}?identity=guest',
                        {'command_id': uuid4().hex, 'expected_lobby_revision': v['lobby']['lobby_revision'], 'params': params or {}})

    def command(self, game, v, kind, params, label=None):
        c = v['public']['clock']
        result = self.req('POST', f'/api/night-case/games/{game}/commands?identity=guest', {
            'command_id': uuid4().hex, 'kind': kind, 'window_idx': c['window_idx'], 'window_seq': c['window_seq'],
            'actor_seq': v['self']['actor_seq'], 'params': params})
        receipt = result.get('receipt', {})
        if self.journal is not None:
            self.journal.append({'window': c['window_idx'], 'phase': c['phase'], 'player': self.key, 'hero': self.hero,
                                 'location': v['self'].get('location'), 'kind': kind, 'params': params, 'label': label,
                                 'accepted': bool(receipt.get('accepted')), 'code': receipt.get('code'),
                                 'events': result.get('caused_event_ids') or [], 'messages': result.get('caused_message_ids') or []})
        print(f'  {self.key} {self.hero or "":<14} {kind:<16} {json.dumps(params, ensure_ascii=False)[:70]} '
              f'{"ok" if receipt.get("accepted") else receipt.get("code")}', flush=True)
        return receipt.get('accepted'), receipt

    # The browser
    def open(self, url='/app'):
        if self.page is None:
            self.page = self.ctx.new_page()
            self.page.on('response', self._watch_sign_in)
        # Every load of the app resumes the guest, and sign-in shares a tight bucket per address (10 a minute): eight
        # bots on 127.0.0.1 run it dry, and the app then shows only «Повторить». Wait it out like a player would.
        for attempt in range(10):
            self.sign_in_refused = False
            self.page.goto(BASE + url)
            self.page.wait_for_load_state('networkidle')
            if not self.sign_in_refused:
                return self.page
            print(f'  {self.key} sign-in: too many requests, waiting 60 s', flush=True)
            time.sleep(60)
        raise RuntimeError(f'{self.key}: sign-in refused ten times in a row')

    def _watch_sign_in(self, response):
        if response.status == 429 and '/api/guest/' in response.url:
            self.sign_in_refused = True

    def buttons(self):
        return [b.strip() for b in self.page.locator('button:visible').all_inner_texts()]

    def click(self, name, exact=True):
        loc = self.page.get_by_role('button', name=name, exact=exact)
        if loc.count() == 0:
            raise RuntimeError(f'{self.key}: no button {name!r}; have {self.buttons()}')
        loc.first.click()
        self.page.wait_for_timeout(500)
        self.page.wait_for_load_state('networkidle')


def snap(page, out: Path, name, contrast=True, full=True):
    """The screen at every width (full page, or one screen for a sheet pinned to the bottom), once in contrast mode;
    returns the button scanner's issues per width."""
    out.mkdir(parents=True, exist_ok=True)
    issues = {}
    for width, height in WIDTHS:
        page.set_viewport_size({'width': width, 'height': height})
        page.wait_for_timeout(700)
        found = page.evaluate(SCANNER, [MIN_GAP, MIN_TAP])['issues']
        if width < 768:
            found += page.evaluate(ZONE_SCANNER, [47, 48])
        issues[f'{name}@{width}'] = found
        tall = page.evaluate('Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)') if full else height
        page.set_viewport_size({'width': width, 'height': max(height, min(tall, 9000))})
        page.wait_for_timeout(400)
        page.screenshot(path=str(out / f'{name}_{width}.png'))
    page.set_viewport_size({'width': 390, 'height': 844})
    if contrast:
        page.evaluate("document.documentElement.setAttribute('data-qw-contrast', '1')")
        page.wait_for_timeout(500)
        tall = page.evaluate('Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)') if full else 844
        page.set_viewport_size({'width': 390, 'height': max(844, min(tall, 9000))})
        page.screenshot(path=str(out / f'{name}_390_contrast.png'))
        page.evaluate("document.documentElement.removeAttribute('data-qw-contrast')")
        page.set_viewport_size({'width': 390, 'height': 844})
    print(f'  shot {name}', 'issues:', sum(len(x) for x in issues.values()), flush=True)
    return issues
