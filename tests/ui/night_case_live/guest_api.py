"""One guest at the case API, as the client calls it. ``req`` is the transport: a browser context (driver.py) or plain HTTP (week.py)."""
from __future__ import annotations

import json
import time
from uuid import uuid4


class GuestApi:
    key = name = form = None
    account = None
    hero = None
    journal = None  # a shared list: each command with its menu label, receipt and caused events (bot.py)

    def req(self, method, path, body=None, viewer=True):
        raise NotImplementedError

    def start_session(self):
        """A new guest. The sign-in bucket is tight on purpose (429 with Retry-After); runs one after another wait it out."""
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
        return me

    def me(self):
        me = self.req('GET', '/api/guest/me', viewer=False)
        self.account = me.get('account_id') or me.get('id') or (me.get('account') or {}).get('id')
        return me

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
