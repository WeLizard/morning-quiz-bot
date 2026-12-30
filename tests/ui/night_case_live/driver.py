"""Playwright side of the live stand (see stand.py): guests, the case API as the client calls it, the clock, shots.

Runs under a Python that has Playwright (the global one on this PC); it imports nothing of the app.
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import stand  # noqa: E402
from guest_api import GuestApi  # noqa: E402
from ui_check import MIN_GAP, MIN_TAP, SCANNER, ZONE_SCANNER  # noqa: E402

# NC_LIVE_SITE plays on a live site instead of the stand, by its real clock; its AI host costs the owner money there.
BASE = os.environ.get('NC_LIVE_SITE') or f'http://localhost:{stand.PORT}'
WIDTHS = ((360, 780), (390, 844), (768, 1024), (1280, 800))
# NC_LIVE_CLIENT=here: the browser takes the scripts and styles of the mini client from this worktree, not from the stand,
# so an edit is on the screen at the next page load.
CLIENT = stand.REPO / 'web' / 'mini_client' if os.environ.get('NC_LIVE_CLIENT') == 'here' else None
PHONE_AGENT = ('Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) '
               'Chrome/131.0.0.0 Mobile Safari/537.36')
# The Playwright build this PC has installed; another PC sets NC_LIVE_CHROMIUM or uses Playwright's own browser.
CHROMIUM = os.environ.get('NC_LIVE_CHROMIUM') or r'F:/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe'


def launch(p):
    return p.chromium.launch(executable_path=CHROMIUM) if Path(CHROMIUM).exists() else p.chromium.launch()


class Player(GuestApi):
    """One guest with its own browser context; the API calls carry the guest CSRF header the client sends."""

    def __init__(self, browser, key, home: Path, name: str, form: str):
        self.key, self.name, self.form, self.home = key, name, form, home
        saved = home / 'guests' / f'{key}.json'
        # Every guest is on a phone: a touch screen 390×844 and an Android browser, as players open the case from Telegram.
        self.ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='ru-RU',
                                       is_mobile=True, has_touch=True, user_agent=PHONE_AGENT,
                                       timezone_id='Europe/Berlin', service_workers='block',
                                       storage_state=str(saved) if saved.exists() else None)
        if CLIENT:
            self.ctx.route(re.compile(r'/app/[\w-]+\.(js|css)(\?|$)'), self._client_file)
        self.page = None
        self.account = None
        self.hero = None
        self.journal = None  # a shared list: each command with its menu label, receipt and caused events (bot.py)

    @staticmethod
    def _client_file(route):
        file = CLIENT / route.request.url.split('?')[0].rsplit('/', 1)[1]
        route.fulfill(path=str(file)) if file.is_file() else route.continue_()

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
        me = self.start_session()
        # The session stays on disk: after the run the same guest can open its game again (bot.py look).
        (self.home / 'guests').mkdir(parents=True, exist_ok=True)
        self.ctx.storage_state(path=str(self.home / 'guests' / f'{self.key}.json'))
        return me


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
