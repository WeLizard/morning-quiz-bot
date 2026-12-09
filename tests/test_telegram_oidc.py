"""Log In with Telegram (OpenID Connect) in an ordinary browser.

Unit part: the id_token check (web/telegram_oidc.py) with locally generated RSA/EC keys standing in
for Telegram's JWKS. HTTP + PostgreSQL part: /start -> /oidc -> /complete opens the same account
(and the same farm) as the Telegram Mini App. PG cases use tests.local_database's disposable schema.
"""
import asyncio
import base64
from contextlib import asynccontextmanager
import json
from types import SimpleNamespace
from uuid import uuid4

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
import httpx
import pytest
from sqlalchemy import func, select

from qw_farm.integration import register_models
from storage.models import Account, TelegramLoginRequest, User
from tests.local_database import isolated_database
from tests.test_mini_app import ORIGIN, TOKEN, signed
from tests.test_postgres_members import pg_env  # noqa: F401  (fixture)
from web.mini_app import MiniAppSettings, create_app
from web.telegram_oidc import (ISSUER, InvalidIdToken, KeysUnavailable, LIBRARY_STYLE_HASH, TelegramOidc,
                               client_id_from_token, oidc_nonce, verify_id_token)

CLIENT_ID = '123456'          # the bot id of TOKEN
UID = 981033000001
NOW = 1788120000
NONCE = oidc_nonce('browser-secret-for-tests-0123456789')
HEADERS = {'Origin': ORIGIN, 'X-Guest-CSRF': '1'}
BASE = '/api/account/telegram-login'


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode('ascii')


def b64_int(value):
    return b64(value.to_bytes((value.bit_length() + 7) // 8, 'big'))


RSA_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
EC_KEY = ec.generate_private_key(ec.SECP256R1())
OTHER_RSA = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def rsa_jwk(key, kid='oidc-1'):
    numbers = key.public_key().public_numbers()
    return {'kty': 'RSA', 'alg': 'RS256', 'kid': kid, 'e': b64_int(numbers.e), 'n': b64_int(numbers.n),
            'key_ops': ['verify'], 'ext': True}


def ec_jwk(key, kid='oidc-es256-1'):
    numbers = key.public_key().public_numbers()
    return {'kty': 'EC', 'alg': 'ES256', 'crv': 'P-256', 'kid': kid, 'use': 'sig',
            'x': b64(numbers.x.to_bytes(32, 'big')), 'y': b64(numbers.y.to_bytes(32, 'big'))}


KEYS = {'oidc-1': rsa_jwk(RSA_KEY), 'oidc-es256-1': ec_jwk(EC_KEY)}


def claims(**changes):
    body = {'iss': ISSUER, 'aud': CLIENT_ID, 'sub': '7845123', 'iat': NOW - 5, 'exp': NOW + 3600,
            'nonce': NONCE, 'id': UID, 'name': 'Тест Игрок', 'given_name': 'Тест',
            'preferred_username': 'tester', 'picture': 'https://t.me/i/userpic/320/x.jpg'}
    body.update(changes)
    return {key: value for key, value in body.items() if value is not ...}


def make_token(payload=None, *, alg='RS256', kid=None, key=None, header=None, raw_payload=None):
    head = header or {'alg': alg, 'kid': kid or ('oidc-1' if alg == 'RS256' else 'oidc-es256-1'), 'typ': 'JWT'}
    body = raw_payload if raw_payload is not None else json.dumps(payload or claims()).encode()
    signing_input = f'{b64(json.dumps(head).encode())}.{b64(body)}'.encode()
    if alg == 'RS256':
        signature = (key or RSA_KEY).sign(signing_input, padding.PKCS1v15(), hashes.SHA256())
    elif alg == 'ES256':
        r, s = decode_dss_signature((key or EC_KEY).sign(signing_input, ec.ECDSA(hashes.SHA256())))
        signature = r.to_bytes(32, 'big') + s.to_bytes(32, 'big')
    else:
        signature = b''
    return f'{signing_input.decode()}.{b64(signature)}'


def check(token, **options):
    return verify_id_token(token, KEYS, client_id=options.pop('client_id', CLIENT_ID),
                           nonce=options.pop('nonce', NONCE), now=options.pop('now', NOW), **options)


# ---- signature and claims --------------------------------------------------------------------------

def test_valid_rs256_and_es256_tokens_give_the_telegram_id():
    user = check(make_token())
    assert (user.user_id, user.display_name, user.issued_at) == (UID, 'Тест Игрок', NOW - 5)
    assert check(make_token(alg='ES256')).user_id == UID
    # Telegram sends the id as a decimal string, although its docs show a number.
    assert check(make_token(claims(id=str(UID)))).user_id == UID
    # aud may be a list; the name falls back to given/family name, then the username.
    assert check(make_token(claims(aud=['other', CLIENT_ID]))).user_id == UID
    assert check(make_token(claims(name=..., family_name='Игрок'))).display_name == 'Тест Игрок'
    assert check(make_token(claims(name=..., given_name=...))).display_name == 'tester'


def test_forged_tokens_are_rejected():
    good = make_token()
    head, body, sig = good.split('.')
    forged_body = b64(json.dumps(claims(id=UID + 1)).encode())
    cases = {
        'payload swapped under a valid signature': f'{head}.{forged_body}.{sig}',
        'signed by a foreign key with Telegram kid': make_token(key=OTHER_RSA),
        'unsigned alg=none': make_token(alg='none', header={'alg': 'none', 'kid': 'oidc-1'}),
        'HS256 with the public key as secret': make_token(header={'alg': 'HS256', 'kid': 'oidc-1'}, alg='HS256'),
        'RS256 header on the EC key': make_token(alg='RS256', kid='oidc-es256-1'),
        'unknown kid': make_token(kid='oidc-9'),
        'truncated signature': good[:-10],
        'not a JWS': 'abc.def',
        'duplicate claim': make_token(raw_payload=b'{"id": 1, "id": ' + str(UID).encode() + b'}'),
        'crit header': make_token(header={'alg': 'RS256', 'kid': 'oidc-1', 'crit': ['exp']}),
    }
    for name, token in cases.items():
        with pytest.raises(InvalidIdToken):
            check(token)
            pytest.fail(name)


def test_claims_bind_issuer_audience_nonce_and_user():
    bad = {
        'other issuer': claims(iss='https://evil.example'),
        'other bot': claims(aud='654321'),
        'no audience': claims(aud=...),
        'other nonce': claims(nonce=oidc_nonce('another-browser-secret-0123456789')),
        'no nonce': claims(nonce=...),
        'no Telegram id (openid scope only)': claims(id=...),
        'id as a non-decimal string': claims(id='12a'),
        'id with a sign or padding': claims(id='+' + str(UID)),
        'id with a leading zero': claims(id='0' + str(UID)),
        'id as an empty string': claims(id=''),
        'id as a float': claims(id=float(UID)),
        'id as bool': claims(id=True),
        'id out of range': claims(id=2**53),
    }
    for name, payload in bad.items():
        with pytest.raises(InvalidIdToken):
            check(make_token(payload))
            pytest.fail(name)


def test_expired_and_stale_tokens_are_rejected():
    with pytest.raises(InvalidIdToken):
        check(make_token(claims(exp=NOW - 61)))            # expired
    with pytest.raises(InvalidIdToken):
        check(make_token(claims(iat=NOW - 601)))           # login older than the 10-minute window
    with pytest.raises(InvalidIdToken):
        check(make_token(claims(iat=NOW + 120)))           # issued in the future
    with pytest.raises(InvalidIdToken):
        check(make_token(claims(exp=str(NOW + 60))))       # non-integer time
    assert check(make_token(claims(exp=NOW - 30))).user_id == UID   # 60 s clock skew


def test_rejection_names_the_failed_check_without_token_values():
    def reason(token):
        with pytest.raises(InvalidIdToken) as caught:
            check(token)
        assert str(caught.value) == 'Недействительный или просроченный вход Telegram'
        return caught.value.reason
    assert reason(make_token(key=OTHER_RSA)) == 'signature'
    assert reason(make_token(kid='oidc-9')) == 'key'
    assert reason(make_token(claims(aud='654321'))).startswith('aud claims=aud,exp,')
    assert reason(make_token(claims(iat=NOW - 700))).endswith('iat=now-700s exp=now+3600s')
    other = oidc_nonce('another-browser-secret-0123456789')
    nonce_reason = reason(make_token(claims(nonce=other)))
    assert nonce_reason.endswith('nonce=str[43]') and other not in nonce_reason and NONCE not in nonce_reason
    id_reason = reason(make_token(claims(id='12a' + str(UID))))
    assert id_reason.endswith('id=str[15]') and str(UID) not in id_reason


def test_nonce_and_client_id_helpers():
    assert oidc_nonce('a' * 40) == oidc_nonce('a' * 40) != oidc_nonce('b' * 40)
    assert 'a' * 40 not in oidc_nonce('a' * 40) and len(oidc_nonce('a' * 40)) == 43
    assert client_id_from_token(TOKEN) == CLIENT_ID
    assert client_id_from_token('') == client_id_from_token('abc:def') == ''
    assert LIBRARY_STYLE_HASH.startswith("'sha256-") and LIBRARY_STYLE_HASH.endswith("='")


# ---- JWKS fetching -------------------------------------------------------------------------------

def test_keys_are_fetched_cached_and_refetched_for_a_new_kid():
    async def run():
        clock = [NOW]
        published = {'keys': [rsa_jwk(RSA_KEY)]}
        calls = []

        def handler(request):
            calls.append(str(request.url))
            return httpx.Response(200, json=published)
        client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        oidc = TelegramOidc(CLIENT_ID, client=client, clock=lambda: clock[0])
        assert (await oidc.verify(make_token(), nonce=NONCE)).user_id == UID
        assert (await oidc.verify(make_token(), nonce=NONCE)).user_id == UID
        assert calls == ['https://oauth.telegram.org/.well-known/jwks.json']   # cached
        # Telegram rotates to an EC key: an unknown kid refetches, but at most once a minute.
        published['keys'].append(ec_jwk(EC_KEY))
        with pytest.raises(InvalidIdToken):
            await oidc.verify(make_token(alg='ES256'), nonce=NONCE)
        assert len(calls) == 1
        clock[0] += 61
        assert (await oidc.verify(make_token(alg='ES256', payload=claims(iat=NOW + 50)), nonce=NONCE)).user_id == UID
        assert len(calls) == 2
        await client.aclose()
    asyncio.run(run())


def test_unreachable_telegram_keeps_last_keys_or_reports_unavailable():
    async def run():
        clock = [NOW]
        state = {'up': False}

        def handler(request):
            if not state['up']:
                raise httpx.ConnectError('blocked')
            return httpx.Response(200, json={'keys': [rsa_jwk(RSA_KEY)]})
        client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        oidc = TelegramOidc(CLIENT_ID, client=client, clock=lambda: clock[0])
        with pytest.raises(KeysUnavailable):
            await oidc.verify(make_token(), nonce=NONCE)
        state['up'] = True
        assert (await oidc.verify(make_token(), nonce=NONCE)).user_id == UID
        state['up'] = False
        clock[0] += 3700                  # keys are stale and Telegram is down: the last good keys still work
        assert (await oidc.verify(make_token(claims(iat=clock[0] - 5, exp=clock[0] + 60)), nonce=NONCE)).user_id == UID
        await client.aclose()
    asyncio.run(run())


# ---- HTTP + PostgreSQL ---------------------------------------------------------------------------

@asynccontextmanager
async def environment(url, monkeypatch, *, oidc=True, bot_username='quiz_test_bot'):
    monkeypatch.setenv('QW_FARM_ENABLED', '1')
    register_models()
    async with isolated_database(url) as (db, _schema):
        import time
        clock = [int(time.time())]
        verifier = TelegramOidc(CLIENT_ID, keys=KEYS, clock=lambda: clock[0]) if oidc else None
        app = create_app(database=db, clock=lambda: clock[0], telegram_oidc=verifier,
                         settings=MiniAppSettings(TOKEN, ORIGIN, offline=True, bot_username=bot_username))
        transport = httpx.ASGITransport(app=app)
        clients = []

        def new_client():
            client = httpx.AsyncClient(transport=transport, base_url=ORIGIN, headers={'User-Agent': 'Mozilla/5.0 Chrome/124.0 Windows'})
            clients.append(client)
            return client
        try:
            yield SimpleNamespace(db=db, clock=clock, new_client=new_client)
        finally:
            for client in clients:
                await client.aclose()


async def start(client):
    response = await client.post(BASE + '/start', headers=HEADERS)
    assert response.status_code == 200, response.text
    return response.json()


def browser_token(env, started, **changes):
    now = env.clock[0]
    assert started['oidc']['client_id'] == CLIENT_ID
    return make_token(claims(**{'nonce': started['oidc']['nonce'], 'iat': now - 3, 'exp': now + 3600, **changes}))


async def post_token(client, token, headers=HEADERS):
    return await client.post(BASE + '/oidc', headers=headers, json={'id_token': token})


def test_window_login_opens_the_same_account_and_farm_as_the_mini_app(pg_env, monkeypatch):
    async def run():
        async with environment(pg_env, monkeypatch) as env:
            mini = env.new_client()
            config = (await mini.get('/api/mini/config')).json()
            assert config['telegram_oidc'] == {'client_id': CLIENT_ID}
            created = await mini.post('/api/mini/session', json={
                'init_data': signed(UID, date=env.clock[0], query_id=uuid4().hex)})
            assert created.status_code == 200, created.text
            farm_headers = {'Origin': ORIGIN, 'X-QW-Farm': '1', 'X-Mini-CSRF': '1'}
            tg_farm = await mini.post('/api/farm/v1/start?identity=telegram', headers=farm_headers)
            assert tg_farm.status_code == 200, tg_farm.text

            browser = env.new_client()
            started = await start(browser)
            assert started['link'].startswith('https://t.me/quiz_test_bot?start=login_')  # the bot stays a fallback
            approved = await post_token(browser, browser_token(env, started))
            assert approved.status_code == 200, approved.text
            assert approved.json() == {'status': 'approved'}
            done = await browser.post(BASE + '/complete', headers=HEADERS, json={})
            assert done.status_code == 200, done.text
            payload = done.json()
            assert payload['result'] == 'logged_in' and payload['profile']['telegram_user_id'] == str(UID)
            async with env.db.transaction() as session:
                assert payload['account_id'] == str((await session.get(User, UID)).account_id)
                assert await session.scalar(select(func.count()).select_from(Account)) == 1
            web_farm = await browser.post('/api/farm/v1/start?identity=guest', headers={'Origin': ORIGIN, 'X-QW-Farm': '1'})
            assert web_farm.status_code == 200, web_farm.text
            assert web_farm.json()['farm']['id'] == tg_farm.json()['farm']['id']
            # Logout ends the browser session only.
            assert (await browser.post('/api/guest/logout', headers=HEADERS)).status_code == 204
            assert (await browser.get('/api/guest/me')).status_code == 401
            assert (await mini.get('/api/mini/me')).status_code == 200
    asyncio.run(run())


def test_new_player_gets_an_account_from_the_window_login(pg_env, monkeypatch):
    async def run():
        async with environment(pg_env, monkeypatch, bot_username='') as env:
            browser = env.new_client()
            started = await start(browser)
            assert started['link'] is None            # no bot username: the window is the only way
            assert (await post_token(browser, browser_token(env, started, name='Новый Игрок'))).status_code == 200
            done = await browser.post(BASE + '/complete', headers=HEADERS, json={})
            assert done.status_code == 200, done.text
            assert done.json()['result'] == 'logged_in'
            async with env.db.transaction() as session:
                assert (await session.get(User, UID)).display_name == 'Новый Игрок'
    asyncio.run(run())


def test_forged_expired_and_foreign_tokens_never_approve(pg_env, monkeypatch):
    async def run():
        async with environment(pg_env, monkeypatch) as env:
            browser = env.new_client()
            started = await start(browser)
            other = env.new_client()
            other_started = await start(other)
            rejected = {
                'forged signature': make_token(claims(nonce=started['oidc']['nonce'], iat=env.clock[0], exp=env.clock[0] + 60),
                                               key=OTHER_RSA),
                'expired': browser_token(env, started, iat=env.clock[0] - 4000, exp=env.clock[0] - 400),
                'stale login': browser_token(env, started, iat=env.clock[0] - 900),
                'token of another browser': browser_token(env, other_started),
                'other bot': browser_token(env, started, aud='654321'),
            }
            for name, token in rejected.items():
                response = await post_token(browser, token)
                assert response.status_code == 401, (name, response.text)
                assert response.json()['code'] == 'telegram_token_invalid'
            async with env.db.transaction() as session:
                statuses = (await session.scalars(select(TelegramLoginRequest.status))).all()
                assert statuses == ['pending', 'pending']
            assert (await browser.post(BASE + '/complete', headers=HEADERS, json={})).json()['code'] == 'login_pending'
            # No cookie, no CSRF header, wrong body: refused before any check.
            assert (await post_token(env.new_client(), browser_token(env, started))).status_code == 401
            assert (await post_token(browser, browser_token(env, started), headers={'Origin': ORIGIN})).status_code == 403
            assert (await browser.post(BASE + '/oidc', headers=HEADERS, json={'id_token': 1})).status_code == 400
    asyncio.run(run())


def test_approved_and_expired_requests_refuse_another_token(pg_env, monkeypatch):
    async def run():
        async with environment(pg_env, monkeypatch) as env:
            browser, other = env.new_client(), env.new_client()
            started, other_started = await start(browser), await start(other)
            # An approved request cannot be approved again for someone else.
            assert (await post_token(browser, browser_token(env, started))).status_code == 200
            taken = await post_token(browser, browser_token(env, started, id=UID + 1))
            assert taken.status_code == 409 and taken.json()['code'] == 'login_used'
            # Expired request: the token is valid, the request is not.
            env.clock[0] += 601
            late = await post_token(other, browser_token(env, other_started))
            assert late.status_code == 410 and late.json()['code'] == 'login_expired'
    asyncio.run(run())


def test_disabled_window_login_keeps_the_bot_path(pg_env, monkeypatch):
    async def run():
        async with environment(pg_env, monkeypatch, oidc=False) as env:
            client = env.new_client()
            assert (await client.get('/api/mini/config')).json()['telegram_oidc'] is None
            started = await start(client)
            assert 'oidc' not in started and started['link']
            assert (await post_token(client, 'a.b.c')).status_code == 404
            page = await client.get('/app')
            policy = page.headers['content-security-policy']
            assert f"style-src 'self' {LIBRARY_STYLE_HASH};" in policy
            assert "connect-src 'self' https://oauth.telegram.org;" in policy and 'script-src \'self\' https://telegram.org;' in policy
            other_page = (await client.get('/app/privacy')).headers['content-security-policy']
            assert LIBRARY_STYLE_HASH not in other_page and 'oauth.telegram.org' not in other_page
            library = await client.get('/app/telegram-login.js')
            assert library.status_code == 200 and "var OIDC_ORIGIN = 'https://oauth.telegram.org';" in library.text
    asyncio.run(run())


def test_window_login_is_on_unless_the_flag_turns_it_off(monkeypatch):
    monkeypatch.setenv('MINI_APP_BOT_TOKEN', TOKEN)
    monkeypatch.setenv('MINI_APP_ORIGIN', 'https://quiz.example.org')
    monkeypatch.delenv('MINI_APP_TELEGRAM_OIDC', raising=False)
    assert MiniAppSettings.from_env().telegram_oidc is True
    monkeypatch.setenv('MINI_APP_TELEGRAM_OIDC', '1')
    assert MiniAppSettings.from_env().telegram_oidc is True
    monkeypatch.setenv('MINI_APP_TELEGRAM_OIDC', '0')
    assert MiniAppSettings.from_env().telegram_oidc is False



def test_private_test_farm_follows_the_hub_guest_switch(pg_env, monkeypatch):
    """The loopback stand opens guests explicitly (dev_guest_access): the farm then accepts the browser channel too."""
    async def run():
        monkeypatch.setenv('QW_FARM_ENABLED', '1')
        register_models()
        async with isolated_database(pg_env) as (db, _schema):
            for guests, expected in ((False, 403), (True, 401)):
                app = create_app(database=db, settings=MiniAppSettings(TOKEN, ORIGIN, offline=True),
                                 allowed_user_ids={UID}, dev_guest_access=guests)
                async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=ORIGIN) as client:
                    client.cookies.set('mqb_guest', 'A' * 43)
                    response = await client.post('/api/farm/v1/start?identity=guest',
                                                 headers={'Origin': ORIGIN, 'X-QW-Farm': '1'})
                    # closed: private_test; open: the gate passes and the fake session is refused as usual
                    assert response.status_code == expected, (guests, response.text)
    asyncio.run(run())
