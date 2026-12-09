"""Log In with Telegram (OpenID Connect): server check of the ``id_token`` from telegram-login.js.

The browser opens Telegram's login window through the official library
(https://core.telegram.org/bots/telegram-login). Telegram returns a signed OIDC ``id_token``;
the server trusts only its own check: the signature against Telegram's JWKS, ``iss``,
``aud`` = the bot id (the OIDC client id), expiry, a fresh ``iat`` and the ``nonce`` that binds
the token to the login request of this browser. No client secret is involved.

Only RS256 and ES256 are accepted: EdDSA and ES256K tokens carry no ``profile`` scope, so they
have no numeric Telegram ``id`` to map to the player's account.
"""
import asyncio
import base64
from dataclasses import dataclass
from hashlib import sha256
import hmac
import json
import logging
import re
import time

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
import httpx

from web.mini_auth import unique_object

log = logging.getLogger(__name__)

ISSUER = 'https://oauth.telegram.org'
JWKS_URL = ISSUER + '/.well-known/jwks.json'
# The hub serves a pinned copy of Telegram's library (web/mini_client/telegram-login.js); it talks to ISSUER.
# telegram-login.js injects one <style> for its own .tg-auth-button on load. The hub draws its own
# button, but without this hash the page CSP (style-src 'self') logs a violation on every login
# screen. Recompute when the pinned copy is updated: sha256 of the style text, base64 (2026-12-09).
LIBRARY_STYLE_HASH = "'sha256-wWU/dU8CreLlh2OcTlCbLUzZkxQ/Bdo2f9+XuzLyR/0='"
ALGORITHMS = {'RS256': 'RSA', 'ES256': 'EC'}
MAX_TOKEN = 8192
KEYS_TTL = 3600         # refresh Telegram's keys hourly
REFETCH_PAUSE = 60      # an unknown ``kid`` refetches the keys at most once a minute


class InvalidIdToken(ValueError):
    """``str()`` is the player-facing message; ``reason`` names the failed check for the log (no token data)."""

    def __init__(self, message, reason='format'):
        super().__init__(message)
        self.reason = reason


class KeysUnavailable(RuntimeError):
    pass


@dataclass(frozen=True)
class TelegramOidcUser:
    user_id: int
    display_name: str
    issued_at: int


def client_id_from_token(bot_token):
    """The OIDC client id of a bot is its numeric id: the part of the bot token before ':'."""
    head = (bot_token or '').partition(':')[0]
    return head if re.fullmatch(r'[0-9]{1,20}', head) else ''


def oidc_nonce(browser_secret):
    """Public nonce for one login request; it reveals nothing about the HttpOnly browser secret."""
    digest = sha256(b'mqb-telegram-oidc:' + browser_secret.encode('utf-8')).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b'=').decode('ascii')


def _b64(part):
    if not re.fullmatch(r'[A-Za-z0-9_-]*', part):
        raise ValueError()
    return base64.urlsafe_b64decode(part + '=' * (-len(part) % 4))


def _b64_int(value):
    if not isinstance(value, str) or not value:
        raise ValueError()
    return int.from_bytes(_b64(value), 'big')


def _public_key(jwk, alg):
    if not isinstance(jwk, dict) or jwk.get('kty') != ALGORITHMS[alg] or jwk.get('alg', alg) != alg:
        raise ValueError()
    if jwk.get('use', 'sig') != 'sig':
        raise ValueError()
    if alg == 'RS256':
        return rsa.RSAPublicNumbers(_b64_int(jwk.get('e')), _b64_int(jwk.get('n'))).public_key()
    if jwk.get('crv') != 'P-256':
        raise ValueError()
    return ec.EllipticCurvePublicNumbers(_b64_int(jwk.get('x')), _b64_int(jwk.get('y')),
                                         ec.SECP256R1()).public_key()


def token_header(token):
    """``(alg, kid)`` of a compact JWS, or InvalidIdToken."""
    try:
        if not isinstance(token, str) or not 0 < len(token) <= MAX_TOKEN or token.count('.') != 2:
            raise ValueError()
        header = json.loads(_b64(token.split('.')[0]), object_pairs_hook=unique_object)
        alg, kid = header['alg'], header['kid']
        if alg not in ALGORITHMS or not isinstance(kid, str) or not 0 < len(kid) <= 100:
            raise ValueError()
        if header.get('typ', 'JWT') != 'JWT' or 'crit' in header:
            raise ValueError()
        return alg, kid
    except (ValueError, KeyError, TypeError, UnicodeError, RecursionError):
        raise InvalidIdToken('Недействительный ответ Telegram') from None


def verify_id_token(token, keys, *, client_id, nonce, now, max_age=600, skew=60):
    """Checks a Telegram ``id_token`` against ``keys`` (kid -> JWK). Returns TelegramOidcUser.

    ``max_age`` bounds how old the login (``iat``) may be: the browser posts the token right after
    the Telegram window closes, and the login request it is bound to lives ten minutes anyway.
    """
    alg, kid = token_header(token)
    step, claims = 'key', None
    try:
        if not client_id or not isinstance(nonce, str) or not nonce:
            raise ValueError()
        key = _public_key(keys[kid], alg)
        step = 'signature'
        head, body, signature = token.split('.')
        signed, raw_signature = f'{head}.{body}'.encode('ascii'), _b64(signature)
        if alg == 'RS256':
            key.verify(raw_signature, signed, padding.PKCS1v15(), hashes.SHA256())
        else:
            if len(raw_signature) != 64:
                raise ValueError()
            der = encode_dss_signature(int.from_bytes(raw_signature[:32], 'big'),
                                       int.from_bytes(raw_signature[32:], 'big'))
            key.verify(der, signed, ec.ECDSA(hashes.SHA256()))
        step = 'iss'
        claims = json.loads(_b64(body), object_pairs_hook=unique_object)
        if not isinstance(claims, dict) or claims.get('iss') != ISSUER:
            raise ValueError()
        step = 'aud'
        audience = claims.get('aud')
        audiences = audience if isinstance(audience, list) else [audience]
        if not audiences or str(client_id) not in [str(item) for item in audiences
                                                    if isinstance(item, (str, int)) and not isinstance(item, bool)]:
            raise ValueError()
        step = 'time'
        exp, iat = claims.get('exp'), claims.get('iat')
        if any(type(value) is not int for value in (exp, iat)):
            raise ValueError()
        if exp <= now - skew or not now - max_age <= iat <= now + skew:
            raise ValueError()
        step = 'nonce'
        received = claims.get('nonce')
        if not isinstance(received, str) or not hmac.compare_digest(received, nonce):
            raise ValueError()
        step = 'id'
        uid = claims.get('id')
        # The docs show a number; real tokens carry the id as a decimal string (sandbox, 2026-12-09).
        if isinstance(uid, str) and re.fullmatch(r'[1-9][0-9]{0,15}', uid):
            uid = int(uid)
        if type(uid) is not int or not 0 < uid < 2**52:
            raise ValueError()
        name = claims.get('name')
        if not isinstance(name, str) or not name.strip():
            parts = [claims.get('given_name'), claims.get('family_name')]
            name = ' '.join(part for part in parts if isinstance(part, str) and part.strip())
        if not name:
            username = claims.get('preferred_username')
            name = username if isinstance(username, str) else ''
        return TelegramOidcUser(uid, name.strip()[:80], iat)
    except (ValueError, KeyError, TypeError, UnicodeError, RecursionError, InvalidSignature, OverflowError):
        raise InvalidIdToken('Недействительный или просроченный вход Telegram',
                             _rejection(step, claims, now)) from None


def _rejection(step, claims, now):
    """Which check failed, with claim names and offsets only: the log never gets the token's values."""
    if not isinstance(claims, dict):
        return step
    detail = {'claims': ','.join(sorted(str(name)[:20] for name in claims)[:30])}
    if step == 'time':
        for name in ('iat', 'exp'):
            value = claims.get(name)
            detail[name] = f'now{value - now:+d}s' if type(value) is int else type(value).__name__
    elif step == 'nonce':
        value = claims.get('nonce')
        detail['nonce'] = f'str[{len(value)}]' if isinstance(value, str) else type(value).__name__
    elif step == 'id':
        value = claims.get('id')
        detail['id'] = f'str[{len(value)}]' if isinstance(value, str) else type(value).__name__
    return step + ' ' + ' '.join(f'{key}={value}' for key, value in detail.items())


class TelegramOidc:
    """Verifier with a cached copy of Telegram's JWKS (fetched through the Telegram proxy)."""

    def __init__(self, client_id, *, proxy=None, keys=None, client=None, clock=time.time, jwks_url=JWKS_URL):
        if not client_id:
            raise ValueError('Telegram OIDC needs the bot id as client id')
        self.client_id, self.clock, self.jwks_url = str(client_id), clock, jwks_url
        self._keys = dict(keys) if keys is not None else {}
        self._static = keys is not None           # tests and the dev stand pass fixed keys
        self._fetched_at = None
        self._lock = asyncio.Lock()
        self._client = client
        self._owns_client = client is None and not self._static
        if self._owns_client:
            options = {'proxy': proxy} if proxy else {}
            self._client = httpx.AsyncClient(timeout=8, follow_redirects=False, trust_env=False, **options)

    async def close(self):
        if self._owns_client:
            await self._client.aclose()

    @staticmethod
    def parse_jwks(document):
        keys = {}
        for jwk in document.get('keys', []) if isinstance(document, dict) else []:
            if isinstance(jwk, dict) and isinstance(jwk.get('kid'), str) and jwk.get('alg') in ALGORITHMS:
                keys[jwk['kid']] = jwk
        return keys

    async def _refresh(self, *, force):
        now = self.clock()
        fresh = self._fetched_at is not None and now - self._fetched_at < (REFETCH_PAUSE if force else KEYS_TTL)
        if self._static or fresh:
            return
        try:
            response = await self._client.get(self.jwks_url)
            response.raise_for_status()
            keys = self.parse_jwks(response.json())
        except (httpx.HTTPError, ValueError) as error:
            log.warning('Telegram OIDC keys unavailable: %s', type(error).__name__)
            if not self._keys:
                raise KeysUnavailable() from None
            return  # keep serving the last good keys
        if keys:
            self._keys, self._fetched_at = keys, now

    async def verify(self, token, *, nonce):
        _alg, kid = token_header(token)
        async with self._lock:
            await self._refresh(force=False)
            if kid not in self._keys:
                await self._refresh(force=True)  # Telegram rotated its keys
            keys = dict(self._keys)
        return verify_id_token(token, keys, client_id=self.client_id, nonce=nonce, now=int(self.clock()))
