"""Browser check of «Войти через Telegram» through the Telegram window (OpenID Connect) on the loopback stand.

    python tests/ui/telegram_window_login.py keys
        writes test keys into .local/telegram-oidc-dev/ (key.pem stays local, jwks.json is read by the stand)
    restart the stand with them (PowerShell, from the project root):
        $env:MQB_DEV_TELEGRAM_OIDC_JWKS='/app/.local/telegram-oidc-dev/jwks.json'; $env:MQB_DEV_GUEST_ENABLED='1'
        docker compose -f compose.dev.yml up -d mini-app
    python tests/ui/telegram_window_login.py run --base http://127.0.0.1:4185 [--shots DIR]

Everything is real except Telegram's own page: the hub button, the window, the pinned telegram-login.js and its
postMessage, the server signature check, /complete, the hub and the farm. The page of oauth.telegram.org is
replaced by one that returns an id_token signed with the test key for the nonce the hub asked for.
Checks: the browser login lands on the same account and farm as the stand's Telegram (dev) session, the hub and
the farm render, logout returns to the login screen. One window login costs three of the ten login requests
an address may make per minute (/start, /oidc, /complete): the run waits a minute between sizes, and a new run
should start a minute after the previous one. Restore the stand afterwards: run the compose command
without the two variables. Docs: docs/MINI_APP_BROWSER_LOGIN.md.
"""
import argparse
import base64
import json
from pathlib import Path
import sys
import time
from urllib.parse import parse_qs, urlsplit

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

ROOT = Path(__file__).resolve().parents[2]
KEY_DIR = ROOT / '.local' / 'telegram-oidc-dev'
DEV_PLAYER = 900000000091          # web/dev_mini_app.py DEMO_USER
KID = 'dev-oidc-1'
sys.path.insert(0, str(Path(__file__).resolve().parent))


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode('ascii')


def write_keys():
    KEY_DIR.mkdir(parents=True, exist_ok=True)
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    numbers = key.public_key().public_numbers()
    as_b64 = lambda value: b64(value.to_bytes((value.bit_length() + 7) // 8, 'big'))
    (KEY_DIR / 'key.pem').write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                                        serialization.NoEncryption()))
    jwks = {'keys': [{'kty': 'RSA', 'alg': 'RS256', 'kid': KID, 'use': 'sig', 'e': as_b64(numbers.e), 'n': as_b64(numbers.n)}]}
    (KEY_DIR / 'jwks.json').write_text(json.dumps(jwks), encoding='utf-8')
    print(f'keys written to {KEY_DIR}')


def sign(claims):
    key = serialization.load_pem_private_key((KEY_DIR / 'key.pem').read_bytes(), password=None)
    signing_input = f"{b64(json.dumps({'alg': 'RS256', 'kid': KID, 'typ': 'JWT'}).encode())}.{b64(json.dumps(claims).encode())}"
    return signing_input + '.' + b64(key.sign(signing_input.encode(), padding.PKCS1v15(), hashes.SHA256()))


def telegram_page(route):
    """Stands in for oauth.telegram.org/auth: posts a signed id_token back to the opener like Telegram does."""
    query = {key: values[0] for key, values in parse_qs(urlsplit(route.request.url).query).items()}
    now = int(time.time())
    token = sign({'iss': 'https://oauth.telegram.org', 'aud': query['client_id'], 'sub': 'dev-sub', 'iat': now,
                  'exp': now + 3600, 'nonce': query.get('nonce', ''), 'id': DEV_PLAYER, 'name': 'Тестовый игрок'})
    origin = '{0.scheme}://{0.netloc}'.format(urlsplit(query['redirect_uri']))
    message = json.dumps({'event': 'auth_result', 'result': token})
    html = (f'<!doctype html><meta charset="utf-8"><p>Telegram (тестовая страница входа)</p>'
            f'<script>setTimeout(() => {{ window.opener.postMessage({json.dumps(message)}, {json.dumps(origin)}); window.close(); }}, 400)</script>')
    route.fulfill(status=200, body=html, headers={'Content-Type': 'text/html; charset=utf-8'})


def run(base, shots, sizes):
    from playwright.sync_api import sync_playwright
    from ui_check import browser
    failures = []

    def ok(condition, message):
        print(('ok   ' if condition else 'FAIL ') + message)
        if not condition:
            failures.append(message)
    with sync_playwright() as playwright:
        chromium = browser(playwright)
        if chromium is None:
            print('SKIP: no Chromium for Playwright')
            return 0
        # The Telegram path of the stand: the dev session is the stand's «Mini App» player.
        telegram = chromium.new_context()
        api = telegram.request
        assert api.post(base + '/api/dev/session', data='{}', headers={'Content-Type': 'application/json'}).ok
        farm_headers = {'Origin': base, 'X-QW-Farm': '1', 'X-Mini-CSRF': '1'}
        tg_farm = api.post(base + '/api/farm/v1/start?identity=telegram', headers=farm_headers)
        ok(tg_farm.ok, f'Telegram (dev) session opens its farm: {tg_farm.status}')
        tg_farm_id = tg_farm.json()['farm']['id'] if tg_farm.ok else None
        tg_account = api.get(base + '/api/mini/me').json().get('account_id')
        telegram.close()

        for number, (width, height, scheme) in enumerate(sizes):
            label = f'{width}x{height}-{scheme}'
            if number:
                time.sleep(61)   # the per-address login limit (10 a minute) would refuse the next login
            context = chromium.new_context(viewport={'width': width, 'height': height}, color_scheme=scheme)
            context.route('https://oauth.telegram.org/**', telegram_page)
            page = context.new_page()
            errors = []
            # The hub probes its sessions on start; an anonymous 401 there is expected, not an error of the page.
            page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error'
                    and not msg.text.startswith('Failed to load resource: the server responded with a status of 401') else None)
            page.goto(base + '/app')
            login = page.get_by_role('button', name='Войти через Telegram')
            login.wait_for(timeout=10000)
            page.wait_for_function('() => window.Telegram && window.Telegram.Login', timeout=10000)
            if shots:
                page.screenshot(path=str(Path(shots) / f'login-{label}.png'), full_page=True)
            with page.expect_popup() as popup_info:
                login.click()
            popup = popup_info.value
            ok(popup is not None, f'{label}: the Telegram window opens from the click')
            try:
                page.wait_for_function("() => document.querySelector('#content')?.dataset.page !== 'login'", timeout=15000)
            except Exception:  # noqa: BLE001 - report what the player sees instead of a bare timeout
                if shots:
                    page.screenshot(path=str(Path(shots) / f'stuck-{label}.png'), full_page=True)
                ok(False, f"{label}: login finished; the screen says: {page.inner_text('.telegram-login')!r}")
                context.close()
                continue
            page.wait_for_timeout(800)
            me = context.request.get(base + '/api/guest/me')
            profile = me.json() if me.ok else {}
            ok(profile.get('telegram_user_id') == str(DEV_PLAYER), f'{label}: browser session is the Telegram player')
            ok(profile.get('account_id') == tg_account, f'{label}: same account as the Telegram session')
            web_farm = context.request.post(base + '/api/farm/v1/start?identity=guest',
                                            headers={'Origin': base, 'X-QW-Farm': '1'})
            ok(web_farm.ok and web_farm.json()['farm']['id'] == tg_farm_id, f'{label}: same farm as in Telegram')
            if shots:
                page.screenshot(path=str(Path(shots) / f'hub-{label}.png'), full_page=True)
                farm = context.new_page()
                farm.goto(base + '/app/farm?identity=guest')
                farm.wait_for_timeout(3500)
                farm.screenshot(path=str(Path(shots) / f'farm-{label}.png'))
                farm.close()
            page.goto('about:blank')  # a hash change alone does not reload the hub
            page.goto(base + '/app#settings')
            leave = page.locator('.qw-danger-zone').get_by_role('button', name='Выйти', exact=True)
            leave.wait_for(timeout=10000)
            leave.click()
            page.get_by_role('button', name='Да, выйти', exact=True).click()
            page.get_by_role('button', name='Войти через Telegram').wait_for(timeout=10000)
            ok(context.request.get(base + '/api/guest/me').status == 401, f'{label}: logout ends the browser session')
            if shots:
                page.screenshot(path=str(Path(shots) / f'logout-{label}.png'), full_page=True)
            ok(not errors, f'{label}: no console errors {errors[:3]}')
            context.close()
        chromium.close()
    print('FAILED' if failures else 'PASSED', f'({len(failures)} failures)')
    return 1 if failures else 0


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest='command', required=True)
    sub.add_parser('keys')
    check = sub.add_parser('run')
    check.add_argument('--base', default='http://127.0.0.1:4185')
    check.add_argument('--shots', help='folder for screenshots (login, hub, farm, logout)')
    check.add_argument('--only', help='one size, e.g. 1280x800')
    args = parser.parse_args(argv)
    if args.command == 'keys':
        write_keys()
        return 0
    if args.shots:
        Path(args.shots).mkdir(parents=True, exist_ok=True)
    sizes = [(375, 812, 'light'), (390, 844, 'dark'), (1280, 800, 'light')]
    if args.only:
        sizes = [size for size in sizes if f'{size[0]}x{size[1]}' == args.only]
    return run(args.base.rstrip('/'), args.shots, sizes)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
