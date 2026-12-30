"""Player ASGI service for browser guests and Telegram Mini App."""
import asyncio
from collections import deque
from hashlib import sha256
from contextlib import asynccontextmanager, AsyncExitStack
from dataclasses import dataclass, field
from datetime import datetime, timezone
import ipaddress
import json
import hashlib
import hmac
import html
import logging
import os
import re
import time
from pathlib import Path
from urllib.parse import urlsplit
from uuid import UUID

from fastapi import FastAPI, Query, Request, Response
from fastapi.responses import JSONResponse, FileResponse, HTMLResponse
import httpx
from sqlalchemy.exc import SQLAlchemyError

from storage.database import Database, DatabaseSettings, normalize_database_url
from storage.mini_app import MiniAppError, MiniAppStore
from storage.account_passwords import PasswordAccounts
from storage.guest_accounts import GuestAccounts, SESSION_SECONDS
from storage.alchemy import AlchemyService
from web.mini_auth import InvalidInitData, unique_object, validate_init_data
from web.telegram_oidc import ISSUER as OIDC_ISSUER, LIBRARY_STYLE_HASH


@dataclass(frozen=True)
class MiniAppSettings:
    bot_token: str = field(repr=False)
    origin: str
    offline: bool = False
    bot_username: str = ''
    telegram_proxy: str = field(default='', repr=False)
    # Registered Main Mini App short name for t.me/<bot>/<short>?startapp=...; '' = bot-level link.
    mini_app_short_name: str = 'play'
    # Log In with Telegram (OpenID Connect) in an ordinary browser; on by default (it needs the bot token
    # and an online process). The bot's BotFather → Login Widget must list <origin>/app in Redirect URIs;
    # MINI_APP_TELEGRAM_OIDC=0 turns it off for a bot without that setup (docs/MINI_APP_BROWSER_LOGIN.md).
    telegram_oidc: bool = True

    def __post_init__(self):
        if self.mini_app_short_name and not re.fullmatch(r'[A-Za-z0-9_]{3,30}', self.mini_app_short_name):
            raise ValueError('Invalid Telegram Mini App short name')
        if self.bot_username and not re.fullmatch(r'[A-Za-z0-9_]{5,32}', self.bot_username):
            raise ValueError('Invalid Telegram bot username')
        if self.bot_token and not re.fullmatch(r'[0-9]+:[A-Za-z0-9_-]{30,}', self.bot_token):
            raise ValueError('Set a dedicated MINI_APP_BOT_TOKEN for the same Telegram bot')
        parsed = urlsplit(self.origin)
        if (parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path
                or not parsed.hostname or parsed.hostname == '*'):
            raise ValueError('MINI_APP_ORIGIN must be an exact origin without a path')
        if parsed.scheme != 'https' and not (self.offline and parsed.scheme == 'http'
                and parsed.hostname in {'127.0.0.1', 'localhost', '::1'}):
            raise ValueError('Mini App requires HTTPS; HTTP is allowed only for offline loopback tests')
        if self.telegram_proxy:
            parsed_proxy = urlsplit(self.telegram_proxy)
            if parsed_proxy.scheme not in {'socks5', 'socks5h', 'http', 'https'} or not parsed_proxy.hostname:
                raise ValueError('TELEGRAM_PROXY_URL must be a socks5://, socks5h://, http:// or https:// URL')

    @classmethod
    def from_env(cls):
        # No .env loading and no reuse of ADMIN_ACCESS_TOKEN/BOT_TOKEN.
        return cls(
            os.getenv('MINI_APP_BOT_TOKEN', ''),
            os.getenv('MINI_APP_ORIGIN', ''),
            os.getenv('MINI_APP_OFFLINE', '') == '1',
            os.getenv('MINI_APP_BOT_USERNAME', ''),
            os.getenv('TELEGRAM_PROXY_URL', '').strip(),
            os.getenv('MINI_APP_SHORT_NAME', 'play').strip(),
            os.getenv('MINI_APP_TELEGRAM_OIDC', '').strip() != '0',
        )


class ChatUnavailable(MiniAppError):
    """Telegram gave a permanent answer: the bot can no longer serve this chat."""
    def __init__(self, reason, *, migrate_to=None, deactivate=True, status=410,
                 detail='Чат больше недоступен боту'):
        super().__init__(status, detail, code='chat_unavailable' if status == 410 else reason)
        self.reason, self.migrate_to, self.deactivate = reason, migrate_to, deactivate


# Bot API descriptions that mean "this chat is gone for the bot" (stable, permanent).
_GONE_MARKERS = ('chat not found', 'peer_id_invalid', 'bot was kicked', 'bot is not a member',
                 'bot was blocked', 'chat was deleted', 'chat was deactivated', 'not enough rights to get')


def classify_telegram_error(status_code, body):
    """Return ChatUnavailable for a permanent Bot API answer, None for a transient one.

    Only 400/403 can be permanent. 429, 5xx, 401 (bad token), garbage and network
    failures stay transient so a Telegram hiccup never retires a healthy chat.
    """
    if status_code not in {400, 403} or not isinstance(body, dict) or body.get('ok') is not False:
        return None
    parameters = body.get('parameters')
    migrate_to = parameters.get('migrate_to_chat_id') if isinstance(parameters, dict) else None
    if type(migrate_to) is int:
        return ChatUnavailable('migrated', migrate_to=migrate_to)
    description = str(body.get('description') or '').lower()
    if 'upgraded to a supergroup' in description:
        return ChatUnavailable('migrated')
    if any(marker in description for marker in _GONE_MARKERS):
        return ChatUnavailable('gone')
    return None


class TelegramMembership:
    def __init__(self, token, *, client=None, proxy=None):
        self._token = token
        self.bot_id = int(token.split(':', 1)[0])
        if client is not None:
            self.client = client
        else:
            # Bot API доступен не из каждой сети: там, где Telegram блокируют,
            # задаётся тот же SOCKS-прокси, что и для бота.
            options = {'proxy': proxy} if proxy else {}
            self.client = httpx.AsyncClient(timeout=5, follow_redirects=False, trust_env=False, **options)

    async def close(self):
        await self.client.aclose()

    async def status(self, chat_id, user_id):
        async def member(uid):
            response = await self.client.post(f'https://api.telegram.org/bot{self._token}/getChatMember',
                                              json={'chat_id': chat_id, 'user_id': uid})
            try:
                body = response.json()
            except ValueError:
                body = None
            permanent = classify_telegram_error(response.status_code, body)
            if permanent is not None:
                raise permanent
            response.raise_for_status()
            result = body.get('result', {})
            if body.get('ok') is not True or result.get('user', {}).get('id') != uid:
                raise ValueError()
            return result
        try:
            async with asyncio.timeout(8):
                # Telegram only guarantees querying other members for bot admins.
                bot_status = (await member(self.bot_id)).get('status')
                if bot_status in {'left', 'kicked'}:
                    raise ChatUnavailable('gone')
                if bot_status not in {'creator', 'administrator'}:
                    # Bot is still in the chat but cannot verify members: not a reason to retire it.
                    raise ChatUnavailable('bot_not_admin', deactivate=False, status=409,
                                          detail='Боту нужны права администратора в этом чате')
                return await member(user_id)
        except (httpx.HTTPError, ValueError, TypeError, AttributeError, TimeoutError):
            # Never log exception strings containing the secret-bearing Telegram URL.
            raise MiniAppError(503, 'Не удалось подтвердить членство в Telegram') from None

    async def allowed(self, chat_id, user_id, *, administrators_only=False):
        result = await self.status(chat_id, user_id)
        status = result.get('status')
        if administrators_only:
            return status in {'creator', 'administrator'}
        return status in {'creator', 'administrator', 'member'} or (
            status == 'restricted' and result.get('is_member') is True)


class RequestLimits:
    """Bounded, single-process ingress limits; edge limits still required at deployment.

    Farm traffic has its own buckets. One farm action is two requests (the command and the state refresh) and a quick
    player taps several beds per second, so farm reads join the frequent-read bucket and farm commands get a wider
    write bucket instead of sharing the general 120/min that is meant for the other games' writes."""
    def __init__(self, clock=time.monotonic):
        self.clock, self.global_requests, self.frequent_reads, self.farm_writes, self.clients = clock, deque(), deque(), deque(), {}
        self.room_requests, self.accounts, self.auth_failures, self.trusted = deque(), {}, {}, {}
        self._accounts_swept = 0.0

    ROOM_ACCOUNT_LIMIT = 300  # per account and minute: a table polls lobby, role and chat about once a second each
    ROOM_CLIENT_LIMIT = 1500  # per address with a session cookie: several players behind one NAT
    ROOM_GLOBAL_LIMIT = 4000

    ROOM_AUTH_FAIL_LIMIT = 20  # 401 answers per address and minute before unknown cookies lose the wide bucket
    TRUSTED_TTL = 600
    MAX_TRACKED = 20000

    def allow_account(self, account_id):
        """Per-account bucket for room/Mafia traffic, charged after authentication."""
        now = self.clock()
        if now - self._accounts_swept > 30:  # sweep idle accounts now and then, not on every call
            self._accounts_swept = now
            self.accounts = {key: values for key, values in self.accounts.items() if values and values[-1] > now - 60}
        bucket = self.accounts.setdefault(account_id, deque())
        while bucket and bucket[0] <= now - 60:
            bucket.popleft()
        if len(bucket) >= self.ROOM_ACCOUNT_LIMIT:
            return False
        bucket.append(now)
        return True

    @staticmethod
    def cookie_shape(value):
        """Both session cookies are 43 URL-safe characters; anything else cannot be a session."""
        return isinstance(value, str) and re.fullmatch(r'[A-Za-z0-9_-]{43}', value) is not None

    @staticmethod
    def _cookie_key(client, cookie):
        return client, sha256(cookie.encode('ascii')).digest()[:12]

    def note_auth_failure(self, client):
        now = self.clock()
        bucket = self.auth_failures.setdefault(client, deque())
        while bucket and bucket[0] <= now - 60:
            bucket.popleft()
        bucket.append(now)
        if len(self.auth_failures) > self.MAX_TRACKED:
            self.auth_failures = {key: values for key, values in self.auth_failures.items()
                                  if values and values[-1] > now - 60}

    def note_authenticated(self, client, cookie):
        """Remember a cookie that a room route accepted, so a noisy neighbour cannot demote it."""
        now = self.clock()
        if len(self.trusted) > self.MAX_TRACKED:
            self.trusted = {key: at for key, at in self.trusted.items() if at > now - self.TRUSTED_TTL}
        if len(self.trusted) <= self.MAX_TRACKED:
            self.trusted[self._cookie_key(client, cookie)] = now

    def room_bucket_for(self, client, cookies):
        """Wide room bucket only for a well-formed cookie and, once this address keeps failing
        authentication, only for a cookie that was accepted here recently. Others use the strict bucket."""
        shaped = [value for value in cookies if self.cookie_shape(value)]
        if not shaped:
            return False
        now = self.clock()
        failures = self.auth_failures.get(client)
        while failures and failures[0] <= now - 60:
            failures.popleft()
        if failures and len(failures) >= self.ROOM_AUTH_FAIL_LIMIT:
            seen = [self.trusted.get(self._cookie_key(client, value)) for value in shaped]
            return any(at is not None and at > now - self.TRUSTED_TTL for at in seen)
        return True

    def allow(self, client, auth=False, frequent_read=False, farm_write=False, room=False):
        now = self.clock()
        global_bucket = (self.farm_writes if farm_write else self.frequent_reads if frequent_read
                         else self.room_requests if room else self.global_requests)
        global_limit = 3000 if farm_write else 5000 if frequent_read else self.ROOM_GLOBAL_LIMIT if room else 600
        while global_bucket and global_bucket[0] <= now - 60:
            global_bucket.popleft()
        if len(global_bucket) >= global_limit:
            return False
        global_bucket.append(now)
        self.clients = {key: values for key, values in self.clients.items() if values[-1] > now - 60}
        # A frequent, read-only game refresh must not consume the much smaller
        # bucket for login or write operations from the same Telegram client.
        key = (client, auth, frequent_read, farm_write, room)
        recent = [value for value in self.clients.get(key, ()) if value > now - 60]
        per_client_limit = (10 if auth else 300 if farm_write else 600 if frequent_read
                            else self.ROOM_CLIENT_LIMIT if room else 120)
        if len(recent) >= per_client_limit:
            return False
        self.clients[key] = recent + [now]
        return True


async def bounded_request_body(
    request: Request, *, max_bytes: int, too_large_message: str = 'Запрос слишком большой',
) -> bytes:
    """Read a bounded body without making Starlette buffer an untrusted payload first."""
    content_length = request.headers.get('content-length')
    if content_length is not None:
        try:
            declared_size = int(content_length)
        except ValueError:
            raise MiniAppError(400, 'Некорректная длина запроса') from None
        if declared_size < 0:
            raise MiniAppError(400, 'Некорректная длина запроса')
        if declared_size > max_bytes:
            raise MiniAppError(413, too_large_message)

    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > max_bytes:
            raise MiniAppError(413, too_large_message)
        body.extend(chunk)
    return bytes(body)


PRIVACY_PAGE = Path(__file__).parent / 'mini_client' / 'privacy.html'


def _privacy_contact(value):
    """A Telegram @name, an e-mail or an https link becomes a link; anything else stays plain text."""
    text = html.escape(value)
    if re.fullmatch(r'@[A-Za-z0-9_]{5,32}', value):
        return f'<a href="https://t.me/{value[1:]}">{text}</a>'
    if re.fullmatch(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', value):
        return f'<a href="mailto:{text}">{text}</a>'
    if re.fullmatch(r'https://\S+', value):
        return f'<a href="{text}">{text}</a>'
    return text


def render_privacy_page(operator, contact):
    """The policy names the operator and the contact from the server environment, so personal data stays out of git."""
    todo = '<mark class="privacy-todo">{}</mark>'.format
    operator, contact = (operator or '').strip(), (contact or '').strip()
    page = PRIVACY_PAGE.read_text(encoding='utf-8')
    page = page.replace('{{OPERATOR}}', html.escape(operator) if operator else todo('будет указан'), 1)
    report = 'прямо из приложения: ⚙ → «Сообщить о проблеме».'
    line = (f'Связаться: {_privacy_contact(contact)}. Ещё можно написать {report}' if contact
            else f'Написать можно {report}')  # the in-app report is a working channel without a contact
    return page.replace('{{CONTACT}}', line, 1)


def static_cache_control(path):
    if path in {'/app', '/app/alchemy'}:
        return 'public, max-age=60, must-revalidate'
    if path.endswith(('.webp', '.m4a', '.mp4')):
        return 'public, max-age=3600'
    return 'public, max-age=300, must-revalidate'


def _etag_matches(request, response):
    etag = response.headers.get('etag')
    sent = request.headers.get('if-none-match')
    if not etag or not sent:
        return False
    candidates = {item.strip().removeprefix('W/') for item in sent.split(',')}
    return '*' in candidates or etag.removeprefix('W/') in candidates


SHELL_DIR = Path(__file__).parent / 'shell'
# vendor/telegram-web-app.js: pinned Telegram SDK, loaded by qw-shell.js only for Telegram launches (UI_RULES §7).
SHELL_ASSETS = frozenset({'qw-tokens.css', 'qw-shell.css', 'qw-shell.js', 'vendor/telegram-web-app.js'})
SHELL_ASSET_PATHS = frozenset('/app/shell/' + name for name in SHELL_ASSETS)
# «Ночной город»: art of the client kit (web/mini_client/night), served at /app/night/<path>.
#   night/*.webp                      older style-A art (nothing in the client points at it any more)
#   night/shell/*                     the neutral shell: shell.json (background slots), skyline.svg, icons.svg, grain.webp, WeLizardNoir-Regular.woff2
#   night/worlds/index.json           the list of world packs
#   night/worlds/<id>/pack.json, *.webp, music_*.m4a   one world pack (the music: AAC in MP4, audio/mp4)
#   night/shell/music_shell_<n>.m4a   the shell themes
#   night/sealed/<sha256>.webp        pictures withheld until a game's final (a case's per-variant finales);
#                                     named by their own hash, listed nowhere public, only bytes that match
# Only files that exist at start-up are served, and only from this fixed list of folders and suffixes.
NIGHT_DIR = Path(__file__).parent / 'mini_client' / 'night'
NIGHT_FOLDERS = {'shell': frozenset({'.svg', '.webp', '.woff2', '.json', '.m4a'}), 'worlds': frozenset({'.json', '.webp', '.m4a'})}
NIGHT_MEDIA_TYPES = {'.woff2': 'font/woff2', '.m4a': 'audio/mp4'}


def _night_assets():
    found = {path.name for path in NIGHT_DIR.glob('*.webp')}
    for folder, suffixes in NIGHT_FOLDERS.items():
        for path in (NIGHT_DIR / folder).rglob('*'):
            parts = path.relative_to(NIGHT_DIR / folder).parts
            public_depth = len(parts) <= 2 or (folder == 'worlds' and len(parts) == 3
                                              and parts[1] == 'assets' and path.suffix == '.webp')
            if path.is_file() and path.suffix in suffixes and public_depth \
                    and all(re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]*', part) for part in parts):
                found.add(f'{folder}/' + '/'.join(parts))
    for pack in (NIGHT_DIR / 'packs').glob('*'):
        if not pack.is_dir() or not re.fullmatch('[a-f0-9]{64}', pack.name):
            continue
        try:
            manifest = json.loads((pack / 'assets.json').read_bytes())
            encoded = json.dumps(manifest, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf8')
            files = manifest['files']
            if manifest.get('schema') != 'nc-assets/2' or hashlib.sha256(encoded).hexdigest() != pack.name or not isinstance(files, dict):
                continue
            if not all(re.fullmatch(r'assets/[a-z0-9_-]+\.webp', name) and re.fullmatch('[a-f0-9]{64}', digest)
                       and hashlib.sha256((pack / name).read_bytes()).hexdigest() == digest for name, digest in files.items()):
                continue
        except (OSError, ValueError, KeyError, TypeError):
            continue
        found.add(f'packs/{pack.name}/assets.json')
        found.update(f'packs/{pack.name}/{name}' for name in files)
    for path in (NIGHT_DIR / 'sealed').glob('*.webp'):
        try:
            if re.fullmatch('[a-f0-9]{64}', path.stem) and path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == path.stem:
                found.add('sealed/' + path.name)
        except OSError:
            continue
    return frozenset(found)


NIGHT_ASSETS = _night_assets()
# «Как играть» of «Ночной город»: pictures and the video of scripts/night_guide, served at /app/guide/<name>.
GUIDE_DIR = Path(__file__).parent / 'mini_client' / 'guide'
GUIDE_ASSETS = frozenset(path.name for path in GUIDE_DIR.glob('*') if path.suffix in {'.webp', '.mp4'})
GUIDE_ASSET_PATHS = frozenset('/app/guide/' + name for name in GUIDE_ASSETS)
NIGHT_ASSET_PATHS = frozenset('/app/night/' + name for name in NIGHT_ASSETS)
CLIENT_ASSETS = frozenset({'app.js', 'address.js', 'telegram-ui.js', 'play-ui.js', 'rating-ui.js', 'styles.css',
                           'privacy.css', 'privacy.js',
                           'night-city-kit.js', 'night-city-ui.js', 'night-city.css', 'night-case-ui.js', 'night-case.css', 'night-guide.js', 'night-host.js', 'host-card.webp', 'mafia-card.webp', 'farm-card-v2.webp',
                           'telegram-login.js', 'app.webmanifest', 'app-icon-180.png', 'app-icon-192.png', 'app-icon-512.png'})


def create_app(*, database=None, settings=None, membership=None, clock=time.time, allowed_user_ids=None,
               runtime_enabled=None, scoring_rules=None, room_classic_enabled=None,
               room_photo_enabled=None, dev_guest_access=False,
               night_case_enabled=None, night_case_service_factory=None, night_case_settings=None, night_case_orchestrator=None,
               night_ai_wiring=None, telegram_oidc=None):
    settings = settings or MiniAppSettings.from_env()
    # Production factory (uvicorn --factory) has no arguments: game switches come from env.
    flag = lambda name: os.getenv(name, '').strip() == '1'
    if night_case_settings is None and night_case_service_factory is None:
        from config.night_case import NightCaseSettings
        night_case_settings = NightCaseSettings.from_env()
    if night_case_enabled is None:
        night_case_enabled = night_case_settings.enabled if night_case_settings is not None else flag('MQB_NIGHT_CASE_ENABLED')
    if runtime_enabled is None:
        runtime_enabled = flag('MINI_APP_RUNTIME_ENABLED')
    if room_classic_enabled is None:
        room_classic_enabled = flag('MQB_ROOM_CLASSIC_ENABLED')
    if room_photo_enabled is None:
        room_photo_enabled = flag('MQB_ROOM_PHOTO_ENABLED')
    owned_db = database is None
    database = database or Database(DatabaseSettings(url=normalize_database_url(os.getenv('MINI_APP_DATABASE_URL', ''))))
    night_case_health = None
    # AI narrator access (NIGHT_CASE_AI_ACCESS §4/§7): default off; False forces it off in tests.
    builds_night_factory = (night_case_enabled and night_case_service_factory is None
                            and night_case_settings is not None and night_case_settings.enabled)
    if night_ai_wiring is None and night_case_enabled and (builds_night_factory or night_case_service_factory is not None):
        from web.night_case_ai_wiring import load_night_ai_wiring
        night_ai_wiring = load_night_ai_wiring(os.environ)
    if builds_night_factory:
        from application.night_case_runtime import NightCaseServiceFactory, NightRuntimeHealthMonitor
        utc_clock = lambda: datetime.fromtimestamp(clock(), tz=timezone.utc)
        # With the narration worker on, player commands also enqueue the director's render jobs.
        director = night_ai_wiring.director_template_hash if night_ai_wiring else None
        night_case_service_factory = NightCaseServiceFactory(night_case_settings, clock=utc_clock,
                                                             director_template_hash=director,
                                                             talk=getattr(night_ai_wiring, 'talk_enabled', False))
        night_case_health = NightRuntimeHealthMonitor(database, night_case_settings, clock=utc_clock)
    night_ai = night_ai_wiring if night_ai_wiring and night_case_enabled and night_case_service_factory is not None else None

    def night_ai_factory(session):
        resolver = night_case_service_factory(session).prove_original_starter
        return night_ai.control(session, original_starter_resolver=resolver)

    def night_ai_views_factory(session):
        return night_ai.views(session, night_case_service_factory(session))

    def night_talk_factory(session):
        from application.night_case_talk import NightCaseTalk
        return NightCaseTalk(session, night_case_service_factory(session))

    def night_survey_factory(session):
        from application.night_case_survey import NightCaseSurvey
        return NightCaseSurvey(session, night_case_service_factory(session))

    if night_ai is not None and night_case_orchestrator is None:
        # The orchestrator carries the starter's AI choice into the start transaction. Free text («Своими словами»,
        # screen 20) needs the durable dispatcher; it is given only where the host is configured to speak
        # (NIGHT_AI_NARRATION_WORKER, the same gate as narration), otherwise the field stays hidden.
        from application.night_case_orchestrator import NightCaseOrchestrator
        dispatcher = (night_ai.dispatcher(database, night_case_service_factory)
                      if getattr(night_ai, 'narration_ready', False) else None)
        night_case_orchestrator = NightCaseOrchestrator(database, night_case_service_factory, night_ai_factory,
                                                        dispatcher=dispatcher)
    # Offline is fail-closed for groups; it never substitutes a permissive verifier.
    verifier = membership if membership is not None else (
        None if settings.offline or not settings.bot_token else TelegramMembership(settings.bot_token, proxy=settings.telegram_proxy))
    limits = RequestLimits()
    config_path = Path(__file__).resolve().parents[1] / 'config' / 'quiz_config.json'
    try:
        quiz_config = json.loads(config_path.read_text(encoding='utf-8'))
    except (OSError, ValueError, TypeError, json.JSONDecodeError):
        quiz_config = {}
    # Operational texts (data/system, never committed) win; the committed defaults in config/ keep a
    # clean checkout and the tests working.
    root_path = Path(__file__).resolve().parents[1]
    streak_path = next((path for path in (root_path / 'data' / 'system' / 'streak_achievements.json',
                                          root_path / 'config' / 'streak_achievements.json')
                        if path.is_file()), root_path / 'config' / 'streak_achievements.json')
    try:
        streak_raw = json.loads(streak_path.read_text(encoding='utf-8')).get('streak_achievements') or {} \
            if streak_path.is_file() else {}
    except (OSError, ValueError, TypeError, json.JSONDecodeError, AttributeError):
        streak_raw = {}
    # Каталоги достижений для экрана мини-аппа: порог -> текст поздравления.
    chat_achievements: dict = {}
    for key, message in ((quiz_config.get('global_settings') or {}).get('chat_achievements') or {}).items():
        try:
            chat_achievements[int(key)] = str(message)
        except (TypeError, ValueError):
            continue
    streak_achievements: dict = {}
    for key, messages in streak_raw.items():
        try:
            threshold = int(key)
        except (TypeError, ValueError):
            continue
        if isinstance(messages, list) and messages:
            streak_achievements[threshold] = [str(item) for item in messages]
    if scoring_rules is None:
        from domain.scoring import ClassicScoringRules
        scoring_rules = ClassicScoringRules.from_settings(
            quiz_config.get('global_settings'), streak_milestones=tuple(sorted(streak_achievements)))
    store = MiniAppStore(database, settings.bot_token, clock=clock, allowed_user_ids=allowed_user_ids,
                         chat_achievements=chat_achievements, streak_achievements=streak_achievements)

    guest_store = GuestAccounts(database, clock=clock)
    password_store = PasswordAccounts(guest_store)
    if telegram_oidc is None and settings.telegram_oidc and settings.bot_token and not settings.offline:
        from web.telegram_oidc import TelegramOidc, client_id_from_token
        telegram_oidc = TelegramOidc(client_id_from_token(settings.bot_token), proxy=settings.telegram_proxy or None)
    guest_alchemy = AlchemyService(database)

    @asynccontextmanager
    async def lifespan(app):
        try:
            async with AsyncExitStack() as lifecycle:
                await database.check_connection()
                if owned_db:
                    from storage.startup import require_current_schema
                    await require_current_schema(database)
                if getattr(app.state, 'farm_shared_rate', None) is not None:
                    await app.state.farm_shared_rate.check_schema()
                if night_case_health is not None:
                    await lifecycle.enter_async_context(night_case_health.api_lifecycle())
                yield
        finally:
            if membership is None and verifier is not None:
                await verifier.close()
            if getattr(app.state, 'telegram_share', None) is not None:
                await app.state.telegram_share.close()
            if telegram_oidc is not None:
                await telegram_oidc.close()
            if owned_db:
                await database.dispose()

    app = FastAPI(title='Morning Quiz Mini App API', docs_url=None, redoc_url=None,
                  openapi_url=None, lifespan=lifespan, redirect_slashes=False)
    app.state.guest_store = guest_store
    app.state.password_store = password_store
    app.state.mini_store = store
    app.state.mini_runtime_enabled = runtime_enabled
    app.state.night_case_service_factory = night_case_service_factory
    app.state.night_case_health = night_case_health
    app.state.night_case_settings = night_case_settings
    app.state.night_ai_wiring = night_ai
    # Native Telegram chat picker for any game (shareMessage); None offline or without a bot token.
    from web.telegram_share import TelegramShare
    app.state.telegram_share = (None if settings.offline or not settings.bot_token
                                else TelegramShare(settings.bot_token, proxy=settings.telegram_proxy))
    from web.telegram_stars import TelegramStars
    app.state.telegram_stars = app.state.telegram_share and TelegramStars(settings.bot_token, client=app.state.telegram_share.client)
    from application import room_limits as _room_limits
    _room_limits.configure_code_secret(settings.bot_token)  # persistent HMAC key for short invite codes
    mini_cookie = 'mqb_mini'
    mini_cookie_secure = urlsplit(settings.origin).scheme == 'https'

    def mini_session_response(payload):
        token = payload['access_token']
        response = JSONResponse({key: value for key, value in payload.items() if key != 'access_token'})
        response.set_cookie(mini_cookie, token, max_age=payload.get('expires_in', 900),
            httponly=True, secure=mini_cookie_secure, samesite='strict', path='/')
        return response

    app.state.mini_session_response = mini_session_response

    @app.exception_handler(MiniAppError)
    async def expected_error(request, error):
        return JSONResponse({'detail': error.detail, **({'code': error.code} if error.code else {})}, error.status,
                            headers={'Retry-After': '60'} if error.status == 429 else None)

    @app.exception_handler(SQLAlchemyError)
    async def database_error(request, error):
        return JSONResponse({'detail': 'Хранилище временно недоступно'}, 503)

    def internal_night_readiness(request):
        if not (night_case_enabled and night_case_settings is not None and night_case_settings.enabled
                and request.method == 'GET' and request.scope.get('raw_path') == b'/healthz'
                and not request.scope.get('query_string') and request.scope.get('scheme') == 'http'):
            return False
        try:
            if not ipaddress.ip_address(request.client.host).is_loopback:
                return False
        except (ValueError, AttributeError):
            return False
        raw_headers = [(key.lower(), value) for key, value in request.scope.get('headers', ())]
        if any(key == b'forwarded' or key.startswith(b'x-forwarded-') or key == b'x-real-ip'
               for key, _ in raw_headers):
            return False
        hosts = [value.lower() for key, value in raw_headers if key == b'host']
        tokens = [value for key, value in raw_headers if key == b'x-night-readiness']
        expected_host = urlsplit(night_case_settings.readiness_url).netloc.encode('ascii').lower()
        if (len(hosts) != 1 or hosts[0] != expected_host or len(tokens) != 1
                or re.fullmatch(rb'[0-9a-f]{64}', tokens[0]) is None):
            return False
        from infrastructure.night_case_readiness import readiness_token
        return hmac.compare_digest(tokens[0], readiness_token(night_case_settings.cursor_secret).encode('ascii'))

    @app.middleware('http')
    async def boundary(request, call_next):
        static_game_page = request.method in {'GET', 'HEAD'} and request.url.path in {'/app/alchemy'}
        public_page = request.method in {'GET', 'HEAD'} and request.url.path in {'/app', '/app/alchemy', '/app/privacy', '/app/privacy.css', '/app/privacy.js', '/app/app.js', '/app/address.js', '/app/telegram-ui.js', '/app/play-ui.js', '/app/rating-ui.js', '/app/telegram-login.js', '/app/styles.css', '/app/host.webp', '/app/photo.webp', '/app/mafia.webp', '/app/alchemy.webp', '/app/host-card.webp', '/app/mafia-card.webp', '/app/farm-card-v2.webp'}
        public_page = public_page or (request.method in {'GET', 'HEAD'} and
            (request.url.path == '/app/farm' or request.url.path.startswith('/app/farm/assets/')
             or request.url.path in SHELL_ASSET_PATHS or request.url.path in NIGHT_ASSET_PATHS or request.url.path in GUIDE_ASSET_PATHS
             or request.url.path in {'/app/night-city-kit.js', '/app/night-city-ui.js', '/app/night-city.css', '/app/night-case-ui.js', '/app/night-case.css', '/app/night-guide.js', '/app/night-host.js',
                                     '/app/app.webmanifest', '/app/app-icon-180.png', '/app/app-icon-192.png', '/app/app-icon-512.png'}))
        # Файлы интерфейса — не API: их качает каждый клиент при каждом открытии, и за общим
        # NAT/VPN они съедали лимит API. Персональный /app/alchemy (с гостевым cookie) ходит в БД,
        # его оставляем под лимитом и без кэша.
        static_request = public_page and not (request.url.path == '/app/alchemy' and request.cookies.get('mqb_guest'))
        farm_rate = getattr(app.state, 'farm_shared_rate', None)
        shared_farm_api = farm_rate is not None and request.url.path.startswith('/api/farm/v1/')
        room_route = request.url.path.startswith(('/api/guest/rooms', '/api/rooms/', '/api/night-case/'))
        internal_readiness = internal_night_readiness(request)
        origin = f'{request.url.scheme}://{request.url.netloc}'
        allowed = internal_readiness or origin == settings.origin
        if request.url.scheme != 'https' and not internal_readiness:
            try:
                loopback = ipaddress.ip_address(request.client.host).is_loopback
            except (ValueError, AttributeError):
                loopback = False
            container_proxy = (os.getenv('MQB_DEV_CONTAINER') == '1' and Path('/.dockerenv').is_file()
                               and request.url.hostname in {'127.0.0.1', 'localhost', '::1'})
            allowed = allowed and settings.offline and (loopback or container_proxy)
        if not allowed:
            response = JSONResponse({'detail': 'Недопустимый адрес сервиса'}, 400)
        elif (request.headers.get('origin') not in (None, settings.origin)
              or (request.headers.get('sec-fetch-site') == 'cross-site' and not public_page)):
            response = JSONResponse({'detail': 'Межсайтовый запрос запрещён'}, 403)
        elif (request.url.path.startswith(('/api/guest/', '/api/account/')) and request.method not in {'GET', 'HEAD'}
              and (request.headers.get('origin') != settings.origin
                   or request.headers.get('x-guest-csrf') != '1')):
            response = JSONResponse({'detail': 'Подтверждение origin обязательно'}, 403)
        elif (request.url.path.startswith('/api/mini/') and request.url.path not in {'/api/mini/session', '/api/mini/session/resume'}
              and request.method not in {'GET', 'HEAD'}
              and request.cookies.get(mini_cookie) and not request.headers.get('authorization')
              and (request.headers.get('origin') != settings.origin
                   or request.headers.get('x-mini-csrf') != '1')):
            response = JSONResponse({'detail': 'Подтверждение origin обязательно'}, 403)
        # Login needs a deliberately tight bucket. Every gameplay read/write is
        # bounded normally; clients poll shared state at a modest interval.
        elif not internal_readiness and not static_request and not shared_farm_api and not (settings.offline and request.url.path == '/api/dev/session') and not limits.allow(
                request.client.host if request.client else '', request.url.path in {'/api/mini/session', '/api/mini/session/resume', '/api/guest/start', '/api/guest/resume', '/api/account/register', '/api/account/login', '/api/account/telegram-login/start', '/api/account/telegram-login/oidc', '/api/account/telegram-login/complete', '/api/account/password', '/api/account/credentials', '/api/account/telegram-login/merge', '/api/account/telegram-link/merge'},
                frequent_read=request.url.path.startswith('/api/farm/') and request.method in {'GET', 'HEAD'},
                farm_write=request.url.path.startswith('/api/farm/') and request.method not in {'GET', 'HEAD'},
                # Authenticated room/Mafia traffic: wide address bucket (players share an address);
                # the real per-account limit is charged in room_principal. A request without any session
                # cookie stays in the strict general bucket.
                room=room_route and limits.room_bucket_for(
                    request.client.host if request.client else '',
                    (request.cookies.get(guest_cookie), request.cookies.get(mini_cookie)))):
            response = JSONResponse({'detail': 'Слишком много запросов'}, 429, headers={'Retry-After': '60'})
        else:
            if shared_farm_api:
                from qw_farm.domain import FarmError
                try:
                    await farm_rate.ingress(request)
                except FarmError as error:
                    response = JSONResponse({'code': error.code, 'message': error.message}, error.status,
                        headers={'Retry-After': str(error.retry_after)} if hasattr(error, 'retry_after') else None)
                else:
                    response = await call_next(request)
            else:
                response = await call_next(request)
                if room_route:
                    # Feeds room_bucket_for: a garbage cookie that keeps failing loses the wide bucket.
                    client = request.client.host if request.client else ''
                    cookies = [value for value in (request.cookies.get(guest_cookie), request.cookies.get(mini_cookie))
                               if limits.cookie_shape(value)]
                    if response.status_code == 401 and cookies:
                        limits.note_auth_failure(client)
                    elif cookies and response.status_code < 400:
                        for value in cookies:
                            limits.note_authenticated(client, value)
        # Страницу фермы кэшировать нельзя: она сама отдаёт no-store (ссылки-приглашения).
        cacheable = static_request and response.status_code in {200, 206} and request.url.path != '/app/farm'
        if cacheable and _etag_matches(request, response):
            if hasattr(response, 'body_iterator'):
                await response.body_iterator.aclose()
            response = Response(status_code=304, headers={key: value for key, value in response.headers.items()
                                                          if key.lower() in {'etag', 'last-modified'}})
        response.headers.update({'Cache-Control': 'no-store', 'Pragma': 'no-cache',
            'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
            'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'"})
        if cacheable or (static_request and response.status_code == 304 and request.url.path != '/app/farm'):
            # Имена файлов без версии, поэтому не immutable: короткий max-age + проверка по ETag (304).
            del response.headers['Pragma']
            response.headers['Cache-Control'] = static_cache_control(request.url.path)
        if public_page:
            # Only the hub page loads the pinned telegram-login.js (browser login, web/telegram_oidc.py): it
            # gets the hash of the one <style> the library injects and oauth.telegram.org for its in-app
            # mode inside Telegram's own browser. Other public pages keep the strict policy.
            hub = request.url.path == '/app'
            response.headers['Content-Security-Policy'] = ("default-src 'none'; script-src 'self' https://telegram.org; "
                f"style-src 'self'{' ' + LIBRARY_STYLE_HASH if hub else ''}; img-src 'self' blob:; font-src 'self'; media-src 'self'; "
                f"connect-src 'self'{' ' + OIDC_ISSUER if hub else ''}; base-uri 'none'; form-action 'self'; "
                f"{"manifest-src 'self'; " if hub else ''}"
                "frame-ancestors https://web.telegram.org https://*.telegram.org")
        if static_game_page:
            # Одиночная игра собирается в один HTML: стили, скрипты и графика лежат
            # внутри документа. Политика мини-аппа со `default-src 'none'` такие
            # страницы ломает, поэтому inline разрешён явно. Сеть ограничена своим
            # origin: игре разрешена только синхронизация прогресса с сервером.
            # Общая оболочка (/app/shell) и Telegram SDK подключаются отдельными файлами.
            response.headers['Content-Security-Policy'] = ("default-src 'none'; script-src 'self' 'unsafe-inline' https://telegram.org; "
                "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; "
                "connect-src 'self'; base-uri 'none'; form-action 'none'; "
                "frame-ancestors https://web.telegram.org https://*.telegram.org")
        return response

    def credential(request):
        header = request.headers.get('authorization', '')
        token = header[7:] if header.startswith('Bearer ') else request.cookies.get(mini_cookie)
        if not token:
            raise MiniAppError(401, 'Требуется вход через Telegram')
        return token

    async def retire_chat(chat_id, migrate_to=None):
        """Best effort: a failed bookkeeping write must not hide the real answer."""
        from storage.chat_availability import migrate_chat, set_chat_active
        try:
            if migrate_to:
                await migrate_chat(database, chat_id, migrate_to)
            else:
                await set_chat_active(database, chat_id, False)
        except Exception:
            logging.getLogger(__name__).warning('Could not mark chat %s unavailable', chat_id, exc_info=True)

    async def chat_access(request, chat_id, *, include_role=False):
        token = credential(request)
        uid = await store.chat_identity(token, chat_id)
        role = None
        if chat_id != uid:
            if verifier is None:
                raise MiniAppError(503, 'Проверка Telegram отключена в локальном offline-режиме')
            try:
                if include_role and hasattr(verifier, 'status'):
                    identity = await verifier.status(chat_id, uid)
                    role = identity.get('status')
                    member = role in {'creator', 'administrator', 'member'}
                    # Telegram's restricted status is still a member when is_member=true.
                    member = member or (role == 'restricted' and identity.get('is_member') is True)
                else:
                    member = await verifier.allowed(chat_id, uid)
            except ChatUnavailable as gone:
                if gone.deactivate:
                    await retire_chat(chat_id, gone.migrate_to)
                raise
            if not member:
                raise MiniAppError(403, 'Членство в чате не подтверждено')
        # Projection rechecks session/chat after the external await.
        return (token, role, uid) if include_role else token

    @app.get('/')
    async def index():
        return {'service': 'morning-quiz-mini-api', 'api_version': 1,
                'authentication': 'telegram-init-data', 'offline': settings.offline,
                'game_writes_enabled': runtime_enabled}

    @app.get('/healthz')
    async def health():
        await database.check_connection()
        return {'status': 'ok'}

    @app.get('/api/mini/config')
    async def client_config():
        from application.game_catalog import game_modes
        return {'bot_username': settings.bot_username, 'game_location': 'shared-bot-and-app' if runtime_enabled else 'telegram-chat', 'offline': settings.offline,
                'runtime_enabled': runtime_enabled,
                'room_classic_enabled': room_classic_enabled,
                'room_photo_enabled': room_photo_enabled,
                'private_test': allowed_user_ids is not None,
                'guest_enabled': allowed_user_ids is None or dev_guest_access,
                'telegram_oidc': {'client_id': telegram_oidc.client_id} if telegram_oidc is not None else None,
                'game_modes': game_modes()}

    @app.get('/app')
    async def frontend():
        return FileResponse(Path(__file__).parent / 'mini_client' / 'index.html')

    @app.get('/app/alchemy')
    async def alchemy_frontend(request: Request):
        game_path = Path(__file__).parent / 'mini_client' / 'alchemy.html'
        mode = request.query_params.get('mode')
        if mode not in {None, 'guest', 'telegram'}:
            raise MiniAppError(400, 'Неизвестный режим игры')
        if mode == 'guest' or (mode is None and request.cookies.get('mqb_guest')):
            guest_access()
            profile = await guest_store.profile(request.cookies.get('mqb_guest'))
            marker = '<script id="mqb-runtime">window.MQB_ALCHEMY_GUEST_ID=null;</script>'
            content = game_path.read_text(encoding='utf-8')
            if content.count(marker) != 1:
                raise RuntimeError('Alchemy runtime marker missing from built game')
            scoped = marker.replace('=null;', '=' + json.dumps(profile['account_id']) + ';')
            return HTMLResponse(content.replace(marker, scoped), headers={'Cache-Control': 'no-store'})
        return FileResponse(game_path)

    @app.get('/app/shell/{asset:path}')
    async def shell_asset(asset: str):
        # Общая оболочка QuizzyWizzy: токены, меню ⚙, навигация, Telegram-мост (docs/design/UI_RULES.md).
        if asset not in SHELL_ASSETS:
            raise MiniAppError(404, 'Файл не найден')
        return FileResponse(SHELL_DIR / asset)

    @app.get('/app/night/{asset:path}')
    async def night_asset(asset: str):
        if asset not in NIGHT_ASSETS:
            raise MiniAppError(404, 'Файл не найден')
        return FileResponse(NIGHT_DIR / asset, media_type=NIGHT_MEDIA_TYPES.get(Path(asset).suffix))

    @app.get('/app/guide/{asset}')
    async def guide_asset(asset: str):
        if asset not in GUIDE_ASSETS:
            raise MiniAppError(404, 'Файл не найден')
        return FileResponse(GUIDE_DIR / asset, media_type='video/mp4' if asset.endswith('.mp4') else None)

    @app.get('/app/privacy')
    async def privacy_policy():
        # Политика конфиденциальности; ссылка для BotFather → Bot Settings → Privacy Policy.
        # nginx песочницы пропускает к сервису только /app и /api, поэтому страница живёт под /app.
        return HTMLResponse(render_privacy_page(os.getenv('MQB_PRIVACY_OPERATOR', ''), os.getenv('MQB_PRIVACY_CONTACT', '')))

    @app.get('/app/{asset}')
    async def frontend_asset(asset: str):
        if asset == 'host.webp':
            return FileResponse(Path(__file__).parent / 'prototypes' / 'mini-app' / 'assets' / 'host-daily.webp')
        if asset == 'photo.webp':
            return FileResponse(Path(__file__).parent / 'prototypes' / 'mini-app' / 'assets' / 'host-photo-table-v3.webp')
        if asset == 'mafia.webp':
            return FileResponse(Path(__file__).parent / 'prototypes' / 'mini-app' / 'assets' / 'host-mafia.webp')
        if asset == 'alchemy.webp':
            return FileResponse(Path(__file__).parent / 'prototypes' / 'mini-app' / 'assets' / 'host-atlas.webp')
        if asset not in CLIENT_ASSETS:
            raise MiniAppError(404, 'Файл не найден')
        return FileResponse(Path(__file__).parent / 'mini_client' / asset,
                            media_type='application/manifest+json' if asset.endswith('.webmanifest') else None)

    # Guest authentication owns an independent Account; existing multiplayer
    # games keep Telegram authorization until their account migration.
    guest_cookie = 'mqb_guest'
    guest_cookie_secure = urlsplit(settings.origin).scheme == 'https'

    def guest_access():
        if allowed_user_ids is not None and not dev_guest_access:
            raise MiniAppError(403, 'Гостевой вход закрыт в Telegram private test')

    def guest_response(profile, raw=None):
        response = JSONResponse(profile)
        if raw is not None:
            response.set_cookie(guest_cookie, raw, max_age=SESSION_SECONDS,
                httponly=True, secure=guest_cookie_secure, samesite='strict', path='/')
        return response

    @app.post('/api/guest/start')
    async def guest_start(request: Request):
        guest_access()
        from web.client_hint import client_hint
        profile, raw = await guest_store.start(
            request.cookies.get(guest_cookie), user_agent=client_hint(request.headers.get('user-agent')))
        return guest_response(profile, raw)

    @app.get('/api/guest/me')
    async def guest_me(request: Request):
        guest_access()
        return await guest_store.profile(request.cookies.get(guest_cookie))

    @app.post('/api/guest/resume')
    async def guest_resume(request: Request):
        guest_access()
        profile, raw = await guest_store.resume(request.cookies.get(guest_cookie))
        return guest_response(profile, raw)

    @app.post('/api/guest/logout')
    async def guest_logout(request: Request):
        await guest_store.logout(request.cookies.get(guest_cookie))
        response = Response(status_code=204)
        response.delete_cookie(guest_cookie, path='/', httponly=True,
            secure=guest_cookie_secure, samesite='strict')
        return response

    async def account_json(request, keys, required):
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(request, max_bytes=2000)
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if not isinstance(value, dict) or not required <= set(value) <= keys:
                raise ValueError()
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректные параметры') from None
        return value

    @app.post('/api/account/display-name')
    async def account_display_name(request: Request, identity: str | None = Query(None)):
        """The name other players see: the rating, «Ночной город», rooms. The names in Telegram chats stay Telegram's own."""
        from uuid import UUID
        from storage.guest_accounts import normalize_display_name
        from storage.models import Account
        from web.principal import PrincipalError, resolve_principal
        value = await account_json(request, {'display_name'}, {'display_name'})
        name = normalize_display_name(value['display_name'])
        if not 1 <= len(name) <= 40:
            raise MiniAppError(400, 'Имя: от 1 до 40 символов')
        if identity == 'guest' or (identity is None and not request.cookies.get(mini_cookie)):
            guest_access()
        try:
            async with resolve_principal(request, database=database, guest_store=guest_store,
                                         mini_store=store, lock=True, identity=identity) as (session, who):
                account = await session.get(Account, UUID(who.account_id))
                account.display_name = name
                return {'account_id': who.account_id, 'display_name': name}
        except PrincipalError as error:
            raise MiniAppError(error.status, error.message, code=error.code) from None

    @app.post('/api/guest/telegram-name')
    async def guest_telegram_name(request: Request):
        guest_access()
        if not settings.bot_token:
            raise MiniAppError(503, 'Вход через Telegram не настроен')
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(request, max_bytes=20000)
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if not isinstance(value, dict) or set(value) != {'init_data'}:
                raise ValueError()
            identity = validate_init_data(value['init_data'], settings.bot_token, now=clock())
        except (ValueError, TypeError, UnicodeError, RecursionError):
            raise MiniAppError(401, 'Недействительные или просроченные данные Telegram') from None
        return await guest_store.import_telegram_name(
            request.cookies.get(guest_cookie), f'{identity.first_name} {identity.last_name}')

    async def telegram_link_json(request, *, confirm=False):
        guest_access()
        if not settings.bot_token:
            raise MiniAppError(503, 'Вход через Telegram не настроен')
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(request, max_bytes=20000)
        required = ({'init_data', 'confirm', 'account_id', 'telegram_user_id'}
                    if confirm else {'init_data'})
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if not isinstance(value, dict) or set(value) != required:
                raise ValueError()
            if confirm and (value['confirm'] is not True
                            or not isinstance(value['account_id'], str)
                            or not isinstance(value['telegram_user_id'], str)):
                raise ValueError()
        except (ValueError, TypeError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректные параметры подтверждения') from None
        try:
            identity = validate_init_data(value['init_data'], settings.bot_token, now=clock())
        except InvalidInitData:
            raise MiniAppError(401, 'Недействительные или просроченные данные Telegram') from None
        from application.account_linking import AccountLinkingService
        service = AccountLinkingService(database, guest_store, allowed_user_ids=allowed_user_ids)
        return await service.telegram(request.cookies.get(guest_cookie), identity, confirm=confirm,
            expected_account_id=value.get('account_id'),
            expected_telegram_user_id=value.get('telegram_user_id'))

    @app.post('/api/account/telegram-link/preview')
    async def telegram_link_preview(request: Request):
        return await telegram_link_json(request)

    @app.post('/api/account/telegram-link/confirm')
    async def telegram_link_confirm(request: Request):
        return await telegram_link_json(request, confirm=True)

    @app.post('/api/account/register')
    async def account_register(request: Request):
        guest_access()
        from web.client_hint import client_hint
        value = await account_json(request, {'login', 'password', 'display_name', 'address_form'}, {'login', 'password'})
        profile, raw = await password_store.register(
            value['login'], value['password'], value.get('display_name'), request.cookies.get(guest_cookie),
            address_form=value.get('address_form'),
            user_agent=client_hint(request.headers.get('user-agent')))
        return guest_response(profile, raw)

    @app.post('/api/account/login')
    async def account_login(request: Request):
        guest_access()
        from web.client_hint import client_hint
        value = await account_json(request, {'login', 'password'}, {'login', 'password'})
        profile, raw = await password_store.login(
            value['login'], value['password'], request.client.host if request.client else '',
            user_agent=client_hint(request.headers.get('user-agent')))
        return guest_response(profile, raw)

    @app.post('/api/account/logout')
    async def account_logout(request: Request):
        return await guest_logout(request)

    @app.post('/api/account/address-form')
    async def account_address_form(request: Request, identity: str | None = Query(None)):
        """One setting on the Account for every channel (guest cookie or Telegram session)."""
        from uuid import UUID
        from domain.address import effective_address_form, parse_address_form
        from storage.models import Account
        from web.principal import PrincipalError, resolve_principal
        value = await account_json(request, {'address_form'}, {'address_form'})
        try:
            form = parse_address_form(value['address_form'])
        except ValueError:
            raise MiniAppError(400, 'Некорректная форма обращения') from None
        if identity == 'guest':
            guest_access()
        try:
            async with resolve_principal(request, database=database, guest_store=guest_store,
                                         mini_store=store, lock=True, identity=identity) as (session, who):
                # The principal boundary already holds the Account row lock (lock=True).
                account = await session.get(Account, UUID(who.account_id))
                account.address_form = form
                return {'account_id': who.account_id, 'address_form': effective_address_form(form),
                        'address_form_chosen': True}
        except PrincipalError as error:
            raise MiniAppError(error.status, error.message, code=error.code) from None

    @app.post('/api/account/rating-visibility')
    async def account_rating_visibility(request: Request, identity: str | None = Query(None)):
        """Hide or show the account in every rating (the owner still sees their own place)."""
        from uuid import UUID
        from storage.models import Account
        from web.principal import PrincipalError, resolve_principal
        value = await account_json(request, {'hidden'}, {'hidden'})
        if not isinstance(value['hidden'], bool):
            raise MiniAppError(400, 'Некорректные параметры')
        if identity == 'guest':
            guest_access()
        try:
            async with resolve_principal(request, database=database, guest_store=guest_store,
                                         mini_store=store, lock=True, identity=identity) as (session, who):
                account = await session.get(Account, UUID(who.account_id))
                account.rating_hidden = value['hidden']
                return {'hidden': account.rating_hidden}
        except PrincipalError as error:
            raise MiniAppError(error.status, error.message, code=error.code) from None

    @app.post('/api/account/contrast-mode')
    async def account_contrast_mode(request: Request, identity: str | None = Query(None)):
        """Accessibility «Контрастный режим»: one Account setting, applied by the shell in the hub and every game."""
        from uuid import UUID
        from storage.models import Account
        from web.principal import PrincipalError, resolve_principal
        value = await account_json(request, {'enabled'}, {'enabled'})
        if not isinstance(value['enabled'], bool):
            raise MiniAppError(400, 'Некорректные параметры')
        if identity == 'guest':
            guest_access()
        try:
            async with resolve_principal(request, database=database, guest_store=guest_store,
                                         mini_store=store, lock=True, identity=identity) as (session, who):
                account = await session.get(Account, UUID(who.account_id))
                account.contrast_mode = value['enabled']
                return {'contrast_mode': account.contrast_mode}
        except PrincipalError as error:
            raise MiniAppError(error.status, error.message, code=error.code) from None

    @app.get('/api/account/timezones')
    async def account_timezones():
        """Public read-only catalogue used by the account timezone selector."""
        from domain.account_timezone import timezones
        return {'timezones': sorted(timezones())}

    @app.post('/api/account/timezone')
    async def account_timezone(request: Request, identity: str | None = Query(None)):
        """Set or clear the account-wide IANA timezone preference."""
        from uuid import UUID
        from domain.account_timezone import parse_timezone
        from storage.models import Account
        from web.principal import PrincipalError, resolve_principal
        value = await account_json(request, {'account_id', 'timezone'}, {'account_id', 'timezone'})
        try:
            selected = parse_timezone(value['timezone'])
            expected = UUID(value['account_id'])
        except (ValueError, TypeError, AttributeError):
            raise MiniAppError(400, 'Некорректные параметры часового пояса') from None
        if identity == 'guest' or (identity is None and not request.cookies.get(mini_cookie)):
            guest_access()
        try:
            async with resolve_principal(request, database=database, guest_store=guest_store,
                                         mini_store=store, lock=True, identity=identity) as (session, who):
                if expected != UUID(who.account_id):
                    raise MiniAppError(409, 'Аккаунт изменился. Открой настройки заново.', code='profile_changed')
                account = await session.get(Account, expected)
                account.timezone = selected
                return {'account_id': who.account_id, 'timezone': account.timezone}
        except PrincipalError as error:
            raise MiniAppError(error.status, error.message, code=error.code) from None

    @app.post('/api/account/game-preferences')
    async def account_game_preferences(request: Request, identity: str | None = Query(None)):
        """Patch sparse cross-game sound and motion preferences on the authenticated account."""
        from uuid import UUID
        from domain.account_game_preferences import apply_game_preferences_patch, parse_game_preferences_patch
        from storage.models import Account
        from web.principal import PrincipalError, resolve_principal
        value = await account_json(request, {'account_id', 'game_preferences'}, {'account_id', 'game_preferences'})
        try:
            expected = UUID(value['account_id'])
            patch = parse_game_preferences_patch(value['game_preferences'])
        except (ValueError, TypeError, AttributeError):
            raise MiniAppError(400, 'Некорректные игровые настройки') from None
        if identity == 'guest' or (identity is None and not request.cookies.get(mini_cookie)):
            guest_access()
        try:
            async with resolve_principal(request, database=database, guest_store=guest_store,
                                         mini_store=store, lock=True, identity=identity) as (session, who):
                if expected != UUID(who.account_id):
                    raise MiniAppError(409, 'Аккаунт изменился. Открой настройки заново.', code='profile_changed')
                account = await session.get(Account, expected)
                account.game_preferences = apply_game_preferences_patch(account.game_preferences, patch)
                return {'account_id': who.account_id, 'game_preferences': dict(account.game_preferences)}
        except PrincipalError as error:
            raise MiniAppError(error.status, error.message, code=error.code) from None

    @app.post('/api/account/game-opened')
    async def account_game_opened(request: Request, identity: str | None = Query(None)):
        """The player has opened a game: the hub puts first what they play most (domain/account_game_preferences.py)."""
        from uuid import UUID
        from domain.account_game_preferences import game_order, note_game_opened
        from storage.models import Account
        from web.principal import PrincipalError, resolve_principal
        value = await account_json(request, {'game'}, {'game'})
        if identity == 'guest' or (identity is None and not request.cookies.get(mini_cookie)):
            guest_access()
        try:
            async with resolve_principal(request, database=database, guest_store=guest_store,
                                         mini_store=store, lock=True, identity=identity) as (session, who):
                account = await session.get(Account, UUID(who.account_id))
                account.game_preferences = note_game_opened(account.game_preferences, value['game'], clock())
                return {'game_order': game_order(account.game_preferences, clock())}
        except ValueError:
            raise MiniAppError(400, 'Неизвестная игра') from None
        except PrincipalError as error:
            raise MiniAppError(error.status, error.message, code=error.code) from None

    @app.get('/api/account/problem-reports/meta')
    async def problem_report_meta():
        from storage import problem_reports
        return problem_reports.meta()

    @app.post('/api/account/problem-reports')
    async def account_problem_report(request: Request, identity: str | None = Query(None)):
        """Player problem report with sanitised screenshots; delivered to the owner via the outbox."""
        from storage import problem_reports
        from web.principal import PrincipalError, resolve_principal
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(request, max_bytes=problem_reports.BODY_BYTES_MAX)
        request_id, body, context, images = problem_reports.parse_body(raw)
        if identity == 'guest':
            guest_access()
        images = await problem_reports.prepare_images(images)  # before any DB connection is taken
        client_ip = problem_reports.ip_hash(settings.bot_token, request.client.host if request.client else '')
        try:
            # lock=True: the Telegram channel opens a READ ONLY transaction otherwise.
            async with resolve_principal(request, database=database, guest_store=guest_store,
                                         mini_store=store, lock=True, identity=identity) as (session, who):
                report_id, created = await problem_reports.create_report(
                    session, who, request_id=request_id, body=body, context=context,
                    images=images, client_ip_hash=client_ip)
        except PrincipalError as error:
            raise MiniAppError(error.status, error.message, code=error.code) from None
        return JSONResponse({'report_id': report_id, 'number': report_id}, 201 if created else 200)

    @app.post('/api/account/problem-reports/errors')
    async def account_problem_error(request: Request, identity: str | None = Query(None)):
        """Automatic client error: scrubbed, deduplicated by fingerprint, announced to the owner once."""
        from storage import problem_errors, problem_reports
        from web.principal import PrincipalError, resolve_principal
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(request, max_bytes=problem_errors.BODY_BYTES_MAX)
        request_id, error, breadcrumbs, context = problem_errors.parse_body(raw, urlsplit(settings.origin).netloc)
        if error is None:  # browser/extension noise: nothing is stored
            return JSONResponse({'accepted': True, 'report_id': None, 'new': False}, 202)
        if identity == 'guest':
            guest_access()
        client_ip = problem_reports.ip_hash(settings.bot_token, request.client.host if request.client else '')
        try:
            async with resolve_principal(request, database=database, guest_store=guest_store,
                                         mini_store=store, lock=True, identity=identity) as (session, who):
                report_id, is_new = await problem_errors.ingest(
                    session, who, request_id=request_id, error=error, breadcrumbs=breadcrumbs,
                    context=context, client_ip_hash=client_ip)
        except PrincipalError as exc:
            raise MiniAppError(exc.status, exc.message, code=exc.code) from None
        return JSONResponse({'accepted': True, 'report_id': report_id, 'new': is_new}, 202)

    def room_identity(request: Request, identity):
        """Pick the channel for a room route; the guest switch applies to the guest channel only.

        With both cookies and no explicit ``identity`` the choice stays open (None) and
        ``resolve_principal`` answers ``identity_required`` instead of guessing.
        """
        if identity is None:
            guest, telegram = request.cookies.get(guest_cookie), request.cookies.get(mini_cookie)
            if guest and telegram:
                return None
            identity = 'telegram' if telegram else 'guest'
        if identity == 'guest':
            guest_access()
        return identity

    @asynccontextmanager
    async def room_principal(request: Request, identity, *, lock=False, write=False):
        """``(session, Principal)`` for room routes: Telegram Mini App and guest/password alike."""
        from web.principal import PrincipalError, resolve_principal
        try:
            async with resolve_principal(request, database=database, guest_store=guest_store,
                                         mini_store=store, lock=lock, write=write,
                                         identity=identity) as pair:
                from web.night_case_routes import night_viewer_matches
                if not night_viewer_matches(request.headers.get('x-night-expected-viewer'), pair[1].account_id, required=False):
                    raise MiniAppError(409, 'Профиль изменился. Открой дело заново из главного меню.', code='profile_changed')
                if not limits.allow_account(pair[1].account_id):
                    raise MiniAppError(429, 'Слишком много запросов')
                yield pair
        except PrincipalError as error:
            raise MiniAppError(error.status, error.message, code=error.code) from None

    def room_invite_links(invite_code: str) -> dict:
        from modules.mini_app_launch import room_invite_param, startapp_url
        param = room_invite_param(invite_code)
        try:
            telegram_url = startapp_url(settings.bot_username, param, settings.mini_app_short_name)
        except ValueError:
            telegram_url = None
        return {'telegram_url': telegram_url, 'startapp_param': param,
                'web_url': f'{settings.origin}/app#room={invite_code}'}  # fragment: never reaches logs or Referer

    from web.night_case_routes import register_night_case_routes
    register_night_case_routes(app, principal=room_principal, identity_for=room_identity,
                               read_body=bounded_request_body, enabled=night_case_enabled,
                               service_factory=night_case_service_factory,orchestrator=night_case_orchestrator,
                               ai_enabled=night_ai is not None,
                               talk_factory=night_talk_factory if getattr(night_ai, 'talk_enabled', False) else None,
                               survey_factory=night_survey_factory)
    from web.night_case_ai_routes import register_night_case_ai_routes

    async def night_invoice(**asked):
        stars = app.state.telegram_stars
        return await stars.link(**asked) if stars is not None else None
    register_night_case_ai_routes(app, principal=room_principal, identity_for=room_identity,
                                  read_body=bounded_request_body, enabled=night_ai is not None,
                                  service_factory=night_ai_factory if night_ai is not None else None,
                                  views_factory=night_ai_views_factory if night_ai is not None else None,
                                  invoice=night_invoice)

    @app.post('/api/guest/rooms')
    async def guest_create_room(request: Request, identity: str | None = Query(None)):
        from application.rooms import RoomApplicationService
        identity = room_identity(request, identity)
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(request, max_bytes=2000)
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if not isinstance(value, dict) or set(value) != {'request_id', 'title'}:
                raise ValueError()
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректные параметры комнаты') from None
        async with room_principal(request, identity, write=True) as (session, who):
            try:
                return await RoomApplicationService(session).create(
                    account_id=UUID(who.account_id), request_id=value['request_id'], title=value['title'])
            except RuntimeError as error:
                raise MiniAppError(409, str(error)) from None
            except ValueError as error:
                raise MiniAppError(400, str(error)) from None

    @app.post('/api/guest/rooms/{room_id}/invites')
    async def guest_create_room_invite(request: Request, room_id: str, identity: str | None = Query(None)):
        from application.rooms import RoomApplicationService
        identity = room_identity(request, identity)
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(request, max_bytes=2000)
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if (not isinstance(value, dict)
                    or set(value) != {'expires_in_seconds', 'max_uses'}):
                raise ValueError()
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректные параметры приглашения') from None
        async with room_principal(request, identity, lock=True) as (session, who):
            try:
                invite = await RoomApplicationService(session).create_invite(
                    account_id=UUID(who.account_id), room_id=room_id,
                    expires_in_seconds=value['expires_in_seconds'], max_uses=value['max_uses'],
                )
                # The bearer code exists only in this response, so the ready links are built here.
                return {**invite, **room_invite_links(invite['invite_code'])}
            except ValueError as error:
                raise MiniAppError(400, str(error)) from None
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except RuntimeError as error:  # no free short code after several tries: retry shortly
                raise MiniAppError(503, str(error)) from None

    @app.get('/api/guest/rooms/{room_id}/invites')
    async def guest_list_room_invites(request: Request, room_id: str, identity: str | None = Query(None)):
        from application.rooms import RoomApplicationService
        identity = room_identity(request, identity)
        async with room_principal(request, identity) as (session, who):
            try:
                return {'items': await RoomApplicationService(session).list_invites(
                    account_id=UUID(who.account_id), room_id=room_id)}
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None

    @app.delete('/api/guest/rooms/{room_id}/invites/{invite_id}')
    async def guest_revoke_room_invite(request: Request, room_id: str, invite_id: str, identity: str | None = Query(None)):
        from application.rooms import RoomApplicationService
        identity = room_identity(request, identity)
        async with room_principal(request, identity, lock=True) as (session, who):
            try:
                await RoomApplicationService(session).revoke_invite(
                    account_id=UUID(who.account_id), room_id=room_id, invite_id=invite_id)
                return Response(status_code=204)
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None

    def rate_limited(error) -> JSONResponse:
        return JSONResponse({'detail': str(error), 'code': 'rate_limited'}, 429,
                            headers={'Retry-After': str(error.retry_after)})

    @app.post('/api/guest/rooms/join')
    async def guest_join_room(request: Request, identity: str | None = Query(None)):
        """Join by the long link token (``invite_code``) or the typed short code (``short_code``)."""
        from application.rooms import InviteRejected, RoomApplicationService, RoomRateLimited
        from domain.night_worlds import AgeConfirmRequired
        identity = room_identity(request, identity)
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(request, max_bytes=2000)
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if (not isinstance(value, dict) or set(value) - {'invite_code', 'short_code', 'age_ok'}
                    or len(set(value) & {'invite_code', 'short_code'}) != 1 or type(value.get('age_ok', False)) is not bool):
                raise ValueError()
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректный код приглашения') from None
        from storage import problem_reports
        client = problem_reports.ip_hash(settings.bot_token, request.client.host if request.client else '')
        async with room_principal(request, identity, lock=True) as (session, who):
            service = RoomApplicationService(session)
            try:
                if 'short_code' in value:
                    return await service.join_by_short_code(
                        account_id=UUID(who.account_id), code=value['short_code'], client=client, age_ok=value.get('age_ok', False))
                return await service.join_by_invite(
                    account_id=UUID(who.account_id), invite_code=value['invite_code'], age_ok=value.get('age_ok', False))
            except InviteRejected as error:
                # Answered INSIDE the transaction so that the failed attempt stays counted.
                return JSONResponse({'detail': str(error), 'code': 'invite_' + error.reason,
                                     'reason': error.reason, 'room_title': error.room_title},
                                    404 if error.reason == 'unknown' else 410)
            except RoomRateLimited as error:
                return rate_limited(error)
            except AgeConfirmRequired as error:
                raise MiniAppError(422, str(error), code=error.code) from None
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None

    @app.get('/api/guest/rooms/open')
    async def guest_list_open_rooms(request: Request, identity: str | None = Query(None)):
        from application.rooms import RoomApplicationService
        identity = room_identity(request, identity)
        async with room_principal(request, identity) as (session, who):
            return {'items': await RoomApplicationService(session).list_open(account_id=UUID(who.account_id))}

    @app.post('/api/guest/rooms/{room_id}/open')
    async def guest_set_room_open(request: Request, room_id: str, identity: str | None = Query(None)):
        from application.rooms import RoomApplicationService
        identity = room_identity(request, identity)
        value = await guest_mafia_json(request, keys={'open'}, error_message='Некорректная команда комнаты')
        async with room_principal(request, identity, lock=True) as (session, who):
            try:
                return await RoomApplicationService(session).set_open(
                    account_id=UUID(who.account_id), room_id=room_id, open=value['open'])
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except ValueError as error:
                raise MiniAppError(400, str(error)) from None

    @app.post('/api/guest/rooms/{room_id}/join-open')
    async def guest_join_open_room(request: Request, room_id: str, identity: str | None = Query(None)):
        """Sit at (or wait for) the table of an open room without a code."""
        from application.mafia import MafiaApplicationService
        from application.rooms import RoomApplicationService, RoomRateLimited
        from domain.night_worlds import AgeConfirmRequired
        identity = room_identity(request, identity)
        value = await guest_mafia_json(request, keys=set(), optional=frozenset({'age_ok'}))
        if type(value.get('age_ok', False)) is not bool:
            raise MiniAppError(400, 'Некорректная команда комнаты')
        command_id = guest_mafia_command_id(request, identity)
        try:
            async with room_principal(request, identity, lock=True) as (session, who):
                try:
                    # A Night Case lobby takes the newcomer into the company; the hero is chosen in the lobby.
                    night = await RoomApplicationService(session).join_open_night_case(
                        room_id=room_id, account_id=UUID(who.account_id), age_ok=value.get('age_ok', False))
                    if night is not None:
                        return night
                    return await MafiaApplicationService(session).room_join_open(
                        room_id=room_id, account_id=UUID(who.account_id),
                        name=who.display_name or 'Игрок', command_id=command_id, age_ok=value.get('age_ok', False))
                except AgeConfirmRequired as error:
                    raise MiniAppError(422, str(error), code=error.code) from None
                except LookupError as error:
                    raise MiniAppError(404, str(error)) from None
                except PermissionError as error:
                    raise MiniAppError(403, str(error), code='removed_from_room') from None
                except (RuntimeError, ValueError) as error:
                    raise MiniAppError(409, str(error), code='table_full' if 'полон' in str(error) or '12' in str(error) else None) from None
        except RoomRateLimited as error:  # raised before any change: the transaction is rolled back
            return rate_limited(error)

    @app.get('/api/guest/rooms')
    async def guest_list_rooms(request: Request, identity: str | None = Query(None)):
        from application.rooms import RoomApplicationService
        identity = room_identity(request, identity)
        async with room_principal(request, identity) as (session, who):
            return {'items': await RoomApplicationService(session).list_mine(account_id=UUID(who.account_id))}

    @app.post('/api/guest/rooms/{room_id}/leave')
    async def guest_leave_room(request: Request, room_id: str, identity: str | None = Query(None)):
        from application.rooms import RoomApplicationService, RoomRateLimited
        identity = room_identity(request, identity)
        value = await guest_mafia_json(request, keys={'membership_version'},
                                      error_message='Некорректная команда выхода')
        # Shared moderation fence is acquired by authorized. Avoid an Account
        # FOR UPDATE before game locks (game writes may need Account FK locks).
        try:
            async with room_principal(request, identity, write=True) as (session, who):
                try:
                    return await RoomApplicationService(session).leave(
                        account_id=UUID(who.account_id), room_id=room_id,
                        membership_version=value['membership_version'])
                except LookupError as error:
                    raise MiniAppError(404, str(error)) from None
                except PermissionError as error:
                    raise MiniAppError(403, str(error)) from None
                except ValueError as error:
                    raise MiniAppError(400, str(error)) from None
                except RuntimeError as error:
                    raise MiniAppError(409, str(error)) from None
        except RoomRateLimited as error:  # raised before any change: the transaction is rolled back
            return rate_limited(error)

    @app.get('/api/guest/rooms/{room_id}')
    async def guest_get_room(request: Request, room_id: str, identity: str | None = Query(None)):
        from application.rooms import RoomApplicationService
        identity = room_identity(request, identity)
        async with room_principal(request, identity) as (session, who):
            try:
                room = await RoomApplicationService(session).get_mine(
                    account_id=UUID(who.account_id), room_id=room_id)
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            if room['role'] == 'owner':     # nobody else learns the names of the chats
                from application.room_group import chats_of
                from modules.mini_app_launch import group_link_url
                about = await chats_of(session, UUID(who.account_id), room_id)
                room['telegram'] = {**about, 'link': group_link_url(settings.bot_username, room_id) if about['known'] else None}
            return room

    def guest_mafia_command_id(request: Request, identity=None) -> str:
        value = request.headers.get('idempotency-key')
        if value is None or not re.fullmatch(r'[A-Za-z0-9._:-]{8,64}', value):
            raise MiniAppError(400, 'Не указан корректный идентификатор команды')
        # Each channel keeps its own key space; the guest prefix is unchanged for old clients.
        prefix = 'mini:' if identity == 'telegram' else 'guest:'
        return prefix + value if len(prefix + value) <= 64 else value

    async def guest_mafia_json(request: Request, *, keys: set[str], max_bytes: int = 500,
                               error_message: str = 'Некорректная команда Mafia', optional: frozenset = frozenset()):
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(request, max_bytes=max_bytes)
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if not isinstance(value, dict) or not keys <= set(value) <= keys | optional:
                raise ValueError()
            return value
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, error_message) from None

    async def guest_classic_call(request, room_id, action, identity=None):
        from application.room_classic import RoomClassicApplicationService
        identity = room_identity(request, identity)
        values = {}
        command_id = None
        if action not in {'current', 'setup'}:
            keys = {'count', 'open_seconds', 'interval_seconds'} if action == 'start' else {'game_id', 'round_id', 'selected_option'} if action == 'answer' else {'game_id', 'expected_revision'}
            values = await guest_mafia_json(request, keys=keys, **(
                {'optional': frozenset({'category_mode', 'categories', 'random_categories'}), 'max_bytes': 4000}
                if action == 'start' else {}))
            command_id = guest_mafia_command_id(request, identity)
            if action != 'start' and (not isinstance(values.get('game_id'), str) or not 1 <= len(values['game_id']) <= 64):
                raise MiniAppError(400, 'Некорректная викторина')
            if action == 'answer' and (not isinstance(values['round_id'], str) or not 1 <= len(values['round_id']) <= 64 or type(values['selected_option']) is not int):
                raise MiniAppError(400, 'Некорректный ответ')
        try:
            # Translate failures outside the transaction so receipts, scores and
            # random selection are rolled back together on rejected commands.
            async with room_principal(request, identity, write=True) as (session, who):
                service = RoomClassicApplicationService(session, rules=scoring_rules)
                if action == 'current':
                    return {'current': await service.current(room_id=room_id, account_id=UUID(who.account_id), now=clock())}
                if action == 'setup':
                    return await service.setup(room_id=room_id, account_id=UUID(who.account_id))
                if action == 'start':
                    return await service.start(room_id=room_id, account_id=UUID(who.account_id), command_id=command_id,
                        enabled=room_classic_enabled, now=clock(), **values)
                return await service.command(room_id=room_id, account_id=UUID(who.account_id), command_id=command_id,
                                             kind=action, now=clock(), **values)
        except LookupError as error:
            raise MiniAppError(404, str(error)) from None
        except PermissionError as error:
            raise MiniAppError(403, str(error)) from None
        except RuntimeError as error:
            raise MiniAppError(409, str(error)) from None
        except ValueError as error:
            raise MiniAppError(400, str(error)) from None

    @app.get('/api/guest/rooms/{room_id}/classic/current')
    async def guest_classic_current(request: Request, room_id: str, identity: str | None = Query(None)):
        return await guest_classic_call(request, room_id, 'current', identity)

    @app.get('/api/guest/rooms/{room_id}/classic/setup')
    async def guest_classic_setup(request: Request, room_id: str, identity: str | None = Query(None)):
        return await guest_classic_call(request, room_id, 'setup', identity)

    @app.post('/api/guest/rooms/{room_id}/classic/start')
    async def guest_classic_start(request: Request, room_id: str, identity: str | None = Query(None)):
        return await guest_classic_call(request, room_id, 'start', identity)

    @app.post('/api/guest/rooms/{room_id}/classic/answer')
    async def guest_classic_answer(request: Request, room_id: str, identity: str | None = Query(None)):
        return await guest_classic_call(request, room_id, 'answer', identity)

    @app.post('/api/guest/rooms/{room_id}/classic/stop')
    async def guest_classic_stop(request: Request, room_id: str, identity: str | None = Query(None)):
        return await guest_classic_call(request, room_id, 'stop', identity)

    async def guest_photo_call(request, room_id, action, identity=None):
        from application.room_photo import RoomPhotoApplicationService
        identity = room_identity(request, identity)
        values = {}
        command_id = None
        if action not in {'current', 'setup', 'image'}:
            keys = ({'question_count', 'open_seconds', 'hints_enabled'} if action == 'start'
                    else {'game_id', 'round_id', 'answer'} if action == 'answer'
                    else {'game_id', 'expected_revision'})
            values = await guest_mafia_json(request, keys=keys,
                optional=frozenset({'answer_policy'}) if action == 'start' else frozenset())
            command_id = guest_mafia_command_id(request, identity)
            if action != 'start' and (not isinstance(values.get('game_id'), str) or not 1 <= len(values['game_id']) <= 64):
                raise MiniAppError(400, 'Некорректная фото-серия')
            if action == 'answer' and (not isinstance(values['round_id'], str)
                    or not 1 <= len(values['round_id']) <= 64 or not isinstance(values['answer'], str)):
                raise MiniAppError(400, 'Некорректный ответ')
        try:
            async with room_principal(request, identity, write=True, lock=False) as (session, who):
                service = RoomPhotoApplicationService(session)
                scope = {'room_id': room_id, 'account_id': UUID(who.account_id)}
                if action == 'current':
                    result = await service.current(**scope, now=clock())
                    occupied = bool(result and result.get('occupied'))
                    return {'current': None if result and 'occupied' in result else result, 'occupied': occupied}
                if action == 'setup':
                    return await service.setup(**scope)
                if action == 'image':
                    path = await service.image(**scope, game_id=request.query_params.get('game_id'),
                                               round_id=request.query_params.get('round_id'), now=clock())
                    return FileResponse(path, media_type='image/webp', headers={
                        'Cache-Control': 'no-store', 'Content-Disposition': 'inline; filename="photo.webp"'})
                if action == 'start':
                    return await service.start(**scope, command_id=command_id,
                                               enabled=room_photo_enabled, now=clock(), **values)
                return await service.command(**scope, command_id=command_id, kind=action, now=clock(), **values)
        except LookupError as error:
            raise MiniAppError(404, str(error)) from None
        except PermissionError as error:
            raise MiniAppError(403, str(error)) from None
        except RuntimeError as error:
            raise MiniAppError(409, str(error)) from None
        except ValueError as error:
            raise MiniAppError(400, str(error)) from None

    @app.get('/api/guest/rooms/{room_id}/photo/setup')
    async def guest_photo_setup(request: Request, room_id: str, identity: str | None = Query(None)):
        return await guest_photo_call(request, room_id, 'setup', identity)

    @app.get('/api/guest/rooms/{room_id}/photo/current')
    async def guest_photo_current(request: Request, room_id: str, identity: str | None = Query(None)):
        return await guest_photo_call(request, room_id, 'current', identity)

    @app.get('/api/guest/rooms/{room_id}/photo/current/image')
    async def guest_photo_image(request: Request, room_id: str, identity: str | None = Query(None)):
        return await guest_photo_call(request, room_id, 'image', identity)

    @app.post('/api/guest/rooms/{room_id}/photo/start')
    async def guest_photo_start(request: Request, room_id: str, identity: str | None = Query(None)):
        return await guest_photo_call(request, room_id, 'start', identity)

    @app.post('/api/guest/rooms/{room_id}/photo/answer')
    async def guest_photo_answer(request: Request, room_id: str, identity: str | None = Query(None)):
        return await guest_photo_call(request, room_id, 'answer', identity)

    @app.post('/api/guest/rooms/{room_id}/photo/stop')
    async def guest_photo_stop(request: Request, room_id: str, identity: str | None = Query(None)):
        return await guest_photo_call(request, room_id, 'stop', identity)

    @app.get('/api/guest/rooms/{room_id}/mafia/lobby')
    async def guest_mafia_lobby(request: Request, room_id: str, identity: str | None = Query(None)):
        from application.mafia import MafiaApplicationService
        identity = room_identity(request, identity)
        async with room_principal(request, identity, write=True) as (session, who):
            try:
                return {'lobby': await MafiaApplicationService(session).room_lobby(
                    room_id=room_id, account_id=UUID(who.account_id))}
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except PermissionError as error:
                raise MiniAppError(404, 'Игровая комната не найдена.') from None

    @app.post('/api/guest/rooms/{room_id}/mafia/lobby')
    async def guest_mafia_create_lobby(request: Request, room_id: str, identity: str | None = Query(None)):
        from application.mafia import MafiaApplicationService
        identity = room_identity(request, identity)
        await guest_mafia_json(request, keys=set())
        command_id = guest_mafia_command_id(request, identity)
        async with room_principal(request, identity, lock=True) as (session, who):
            try:
                lobby = await MafiaApplicationService(session).create_room_lobby(
                    room_id=room_id, account_id=UUID(who.account_id),
                    name=who.display_name or 'Игрок', command_id=command_id,
                )
                return {'lobby': lobby}
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except PermissionError as error:
                raise MiniAppError(403, str(error)) from None
            except RuntimeError as error:
                raise MiniAppError(409, str(error)) from None
            except ValueError as error:
                raise MiniAppError(409, str(error)) from None

    @app.post('/api/guest/rooms/{room_id}/mafia/lobby/join')
    async def guest_mafia_join(request: Request, room_id: str, identity: str | None = Query(None)):
        from application.mafia import MafiaApplicationService
        identity = room_identity(request, identity)
        await guest_mafia_json(request, keys=set())
        command_id = guest_mafia_command_id(request, identity)
        async with room_principal(request, identity, lock=True) as (session, who):
            try:
                lobby = await MafiaApplicationService(session).room_join(
                    room_id=room_id, account_id=UUID(who.account_id),
                    name=who.display_name or 'Игрок', command_id=command_id,
                )
                return {'lobby': lobby}
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except (PermissionError, ValueError) as error:
                raise MiniAppError(409, str(error)) from None
            except RuntimeError as error:
                raise MiniAppError(409, str(error)) from None

    @app.post('/api/guest/rooms/{room_id}/mafia/lobby/ready')
    async def guest_mafia_ready(request: Request, room_id: str, identity: str | None = Query(None)):
        from application.mafia import MafiaApplicationService
        identity = room_identity(request, identity)
        value = await guest_mafia_json(request, keys={'ready', 'expected_revision'})
        if type(value['ready']) is not bool or type(value['expected_revision']) is not int or value['expected_revision'] < 0:
            raise MiniAppError(400, 'Некорректная готовность')
        command_id = guest_mafia_command_id(request, identity)
        async with room_principal(request, identity, lock=True) as (session, who):
            try:
                lobby = await MafiaApplicationService(session).room_ready(
                    room_id=room_id, account_id=UUID(who.account_id), ready=value['ready'],
                    expected_revision=value['expected_revision'], command_id=command_id,
                )
                return {'lobby': lobby}
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except PermissionError as error:
                raise MiniAppError(403, str(error)) from None
            except RuntimeError as error:
                raise MiniAppError(409, str(error)) from None
            except ValueError as error:
                raise MiniAppError(409, str(error)) from None

    @app.post('/api/guest/rooms/{room_id}/mafia/lobby/start')
    async def guest_mafia_start(request: Request, room_id: str, identity: str | None = Query(None)):
        from application.mafia import MafiaApplicationService
        identity = room_identity(request, identity)
        value = await guest_mafia_json(request, keys={'expected_revision'})
        if type(value['expected_revision']) is not int or value['expected_revision'] < 0:
            raise MiniAppError(400, 'Некорректная ревизия стола')
        command_id = guest_mafia_command_id(request, identity)
        async with room_principal(request, identity, lock=True) as (session, who):
            try:
                lobby = await MafiaApplicationService(session).room_start(
                    room_id=room_id, account_id=UUID(who.account_id),
                    expected_revision=value['expected_revision'], command_id=command_id,
                )
                return {'lobby': lobby}
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except PermissionError as error:
                raise MiniAppError(403, str(error)) from None
            except RuntimeError as error:
                raise MiniAppError(409, str(error)) from None
            except ValueError as error:
                raise MiniAppError(409, str(error)) from None

    @app.get('/api/guest/rooms/{room_id}/mafia/role')
    async def guest_mafia_role(request: Request, room_id: str, identity: str | None = Query(None)):
        from application.mafia import MafiaApplicationService
        identity = room_identity(request, identity)
        async with room_principal(request, identity, write=True) as (session, who):
            try:
                role = await MafiaApplicationService(session).room_role(
                    room_id=room_id, account_id=UUID(who.account_id))
            except (LookupError, PermissionError) as error:
                raise MiniAppError(404, 'Игровая комната не найдена.') from None
            if role is None:
                raise MiniAppError(409, 'Роль появится после начала партии.')
            return role

    @app.get('/api/guest/rooms/{room_id}/mafia/discussion')
    async def guest_mafia_discussion(request: Request, room_id: str, identity: str | None = Query(None)):
        from application.mafia import MafiaApplicationService
        identity = room_identity(request, identity)
        async with room_principal(request, identity, write=True) as (session, who):
            try:
                return await MafiaApplicationService(session).room_discussion(
                    room_id=room_id, account_id=UUID(who.account_id))
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except PermissionError as error:
                raise MiniAppError(403, str(error)) from None

    @app.post('/api/guest/rooms/{room_id}/mafia/discussion')
    async def guest_mafia_post_discussion(request: Request, room_id: str, identity: str | None = Query(None)):
        from application.mafia import MafiaApplicationService
        identity = room_identity(request, identity)
        value = await guest_mafia_json(request, keys={'message'}, max_bytes=5000)
        if not isinstance(value['message'], str):
            raise MiniAppError(400, 'Некорректное сообщение')
        command_id = guest_mafia_command_id(request, identity)
        async with room_principal(request, identity, lock=True) as (session, who):
            try:
                return await MafiaApplicationService(session).room_post_discussion(
                    room_id=room_id, account_id=UUID(who.account_id),
                    message=value['message'], command_id=command_id,
                )
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except PermissionError as error:
                raise MiniAppError(403, str(error)) from None
            except RuntimeError as error:
                raise MiniAppError(409, str(error)) from None
            except ValueError as error:
                raise MiniAppError(409, str(error)) from None

    async def guest_table_call(request: Request, room_id: str, method: str, identity, *, keys=frozenset(),
                                validate=None, with_name=False, as_is=False, optional=frozenset(), drop=()):
        from application.mafia import MafiaApplicationService
        identity = room_identity(request, identity)
        value = await guest_mafia_json(request, keys=set(keys), optional=optional)
        if validate is not None and not validate(value):
            raise MiniAppError(400, 'Некорректное действие стола')
        for name in drop:
            value.pop(name, None)
        command_id = guest_mafia_command_id(request, identity)
        async with room_principal(request, identity, lock=True) as (session, who):
            try:
                kwargs = {'room_id': room_id, 'account_id': UUID(who.account_id), 'command_id': command_id, **value}
                if with_name:
                    kwargs['name'] = who.display_name or 'Игрок'
                result = await getattr(MafiaApplicationService(session), method)(**kwargs)
                return result if as_is else {'lobby': result}
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except PermissionError as error:
                raise MiniAppError(403, str(error)) from None
            except (RuntimeError, ValueError) as error:
                raise MiniAppError(409, str(error)) from None

    @app.post('/api/guest/rooms/{room_id}/mafia/lobby/wait')
    async def guest_mafia_wait(request: Request, room_id: str, identity: str | None = Query(None)):
        return await guest_table_call(request, room_id, 'room_wait', identity, with_name=True)

    @app.post('/api/guest/rooms/{room_id}/mafia/lobby/unseat')
    async def guest_mafia_unseat(request: Request, room_id: str, identity: str | None = Query(None)):
        return await guest_table_call(request, room_id, 'room_unseat', identity)

    @app.post('/api/guest/rooms/{room_id}/mafia/lobby/remove')
    async def guest_mafia_remove(request: Request, room_id: str, identity: str | None = Query(None)):
        def valid(value):
            return (type(value['expected_revision']) is int and value['expected_revision'] >= 0
                    and isinstance(value['target'], str) and re.fullmatch(r'[pw](?:[1-9]|1[0-2])', value['target']))
        return await guest_table_call(request, room_id, 'room_remove_player', identity,
                                      keys={'expected_revision', 'target'}, validate=valid)

    @app.post('/api/guest/rooms/{room_id}/mafia/lobby/portrait')
    async def guest_mafia_portrait(request: Request, room_id: str, identity: str | None = Query(None)):
        def valid(value):
            return (type(value['expected_revision']) is int and value['expected_revision'] >= 0
                    and type(value['portrait']) is int and 1 <= value['portrait'] <= 99)
        return await guest_table_call(request, room_id, 'room_portrait', identity,
                                      keys={'expected_revision', 'portrait'}, validate=valid)

    def age_required(world, age_ok):
        """18+ worlds need the player's own confirmation in the body; 12 and 16 never ask. Nothing is stored."""
        from domain.night_worlds import AgeConfirmRequired, require_age_ok
        try:
            require_age_ok(world, age_ok)
        except AgeConfirmRequired as error:
            raise MiniAppError(422, str(error), code=error.code) from None

    @app.post('/api/guest/rooms/{room_id}/world')
    async def guest_mafia_world(request: Request, room_id: str, identity: str | None = Query(None)):
        """The host picks the story of the room while the table is still a lobby (Night City world packs)."""
        from domain.night_worlds import is_world

        def valid(value):
            if not (type(value['expected_revision']) is int and value['expected_revision'] >= 0):
                return False
            if not is_world(value['world']):  # the server's own list, never the files on disk
                raise MiniAppError(400, 'Неизвестный сюжет.')
            if 'age_ok' in value and type(value['age_ok']) is not bool:
                return False
            age_required(value['world'], value.get('age_ok'))   # 18+: the host confirms it (not stored)
            return True
        return await guest_table_call(request, room_id, 'room_set_world', identity, keys={'expected_revision', 'world'},
                                      optional=frozenset({'age_ok'}), drop=('age_ok',), validate=valid, as_is=True)

    async def guest_mafia_command(request: Request, room_id: str, method: str, *, target=False, identity=None):
        from application.mafia import MafiaApplicationService
        keys = {'expected_revision', 'target'} if target else {'expected_revision'}
        value = await guest_mafia_json(request, keys=keys)
        if (type(value['expected_revision']) is not int or value['expected_revision'] < 0
                or (target and (not isinstance(value['target'], str)
                                or not re.fullmatch(r'p(?:[1-9]|1[0-2])', value['target'])))):
            raise MiniAppError(400, 'Некорректное действие партии')
        command_id = guest_mafia_command_id(request, identity)
        async with room_principal(request, identity, lock=True) as (session, who):
            try:
                kwargs = {'room_id': room_id, 'account_id': UUID(who.account_id),
                          'expected_revision': value['expected_revision'],
                          'command_id': command_id}
                if target:
                    kwargs['target_seat'] = value['target']
                return await getattr(MafiaApplicationService(session), method)(**kwargs)
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except PermissionError as error:
                raise MiniAppError(403, str(error)) from None
            except RuntimeError as error:
                raise MiniAppError(409, str(error)) from None
            except ValueError as error:
                raise MiniAppError(409, str(error)) from None

    @app.post('/api/guest/rooms/{room_id}/mafia/action')
    async def guest_mafia_action(request: Request, room_id: str, identity: str | None = Query(None)):
        return await guest_mafia_command(request, room_id, 'room_action', target=True, identity=identity)

    @app.post('/api/guest/rooms/{room_id}/mafia/vote')
    async def guest_mafia_vote(request: Request, room_id: str, identity: str | None = Query(None)):
        return await guest_mafia_command(request, room_id, 'room_vote', target=True, identity=identity)

    @app.post('/api/guest/rooms/{room_id}/mafia/advance')
    async def guest_mafia_advance(request: Request, room_id: str, identity: str | None = Query(None)):
        return await guest_mafia_command(request, room_id, 'room_advance', identity=identity)

    @app.post('/api/guest/rooms/{room_id}/mafia/restart')
    async def guest_mafia_restart(request: Request, room_id: str, identity: str | None = Query(None)):
        return await guest_mafia_command(request, room_id, 'room_restart', identity=identity)

    async def login(request: Request, *, provision=True):
        if not settings.bot_token:
            raise MiniAppError(503, 'Вход через Telegram не настроен')
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        body = await bounded_request_body(request, max_bytes=20000)
        try:
            value = json.loads(body, object_pairs_hook=unique_object)
            if not isinstance(value, dict) or set(value) != {'init_data'}:
                raise ValueError()
            identity = validate_init_data(value['init_data'], settings.bot_token, now=clock())
        except (ValueError, TypeError, UnicodeError, InvalidInitData, RecursionError):
            raise MiniAppError(401, 'Недействительные или просроченные данные Telegram') from None
        return mini_session_response(await store.create_session(identity, provision=provision))

    @app.post('/api/mini/session')
    async def create_login(request: Request):
        return await login(request)

    @app.post('/api/mini/session/resume')
    async def resume_login(request: Request):
        return await login(request, provision=False)

    @app.post('/api/mini/session/renew')
    async def renew(request: Request):
        # Продление тем же токеном: активная сессия не упирается в лимит входов.
        token = credential(request)
        result = await store.renew_session(token)
        response = JSONResponse(result)
        response.set_cookie(mini_cookie, token, max_age=result['expires_in'],
            httponly=True, secure=mini_cookie_secure, samesite='strict', path='/')
        return response

    @app.delete('/api/mini/session')
    async def logout(request: Request):
        await store.logout(credential(request))
        response = Response(status_code=204)
        response.delete_cookie(mini_cookie, path='/', httponly=True,
            secure=mini_cookie_secure, samesite='strict')
        return response

    @app.get('/api/mini/me')
    async def profile(request: Request):
        return await store.profile(credential(request))

    @app.get('/api/mini/chats')
    async def chats(request: Request, limit: int = Query(20, ge=1, le=50), offset: int = Query(0, ge=0, le=10000)):
        return await store.chats(credential(request), limit=limit, offset=offset)

    @app.get('/api/mini/progress')
    async def progress(request: Request):
        return await store.progress(credential(request))

    @app.get('/api/mini/achievements')
    async def achievements(request: Request):
        # Экран достижений: свои полученные и ближайшие впереди, без чужих данных.
        return await store.achievements(credential(request))

    @app.get('/api/mini/alchemy')
    async def alchemy_progress(request: Request):
        # Сводка игрока в «Алхимии»: открытия, очки и место.
        return await store.alchemy_progress(credential(request),
            expected_user_id=alchemy_mini_user(request, required=False))

    @app.get('/api/mini/alchemy/leaderboard')
    async def alchemy_leaderboard(request: Request, limit: int = Query(20, ge=1, le=100),
                                  offset: int = Query(0, ge=0, le=10000)):
        # Рейтинг по числу открытых элементов — очки квиза в нём не участвуют.
        return await store.alchemy_leaderboard(credential(request), limit=limit, offset=offset)

    async def alchemy_body(request: Request):
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(request, max_bytes=128 * 1024)
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if not isinstance(value, dict) or set(value) - {'discovered', 'crafted', 'attempts'}:
                raise ValueError()
            discovered = value.get('discovered', [])
            crafted = value.get('crafted', [])
            attempts = value.get('attempts', 0)
            if (not isinstance(discovered, list) or len(discovered) > 4000
                    or not all(isinstance(item, str) and len(item) <= 64 for item in discovered)
                    or not isinstance(crafted, list) or len(crafted) > 8000
                    or not all(isinstance(item, str) and len(item) <= 128 for item in crafted)
                    or type(attempts) is not int or not 0 <= attempts <= 100000):
                raise ValueError()
        except (ValueError, TypeError, UnicodeError, RecursionError):
            raise MiniAppError(422, 'Некорректная сводка прогресса') from None
        return discovered, crafted, attempts

    @app.get('/api/guest/alchemy')
    async def guest_alchemy_progress(request: Request):
        guest_access()
        return await guest_alchemy.guest_progress(request.cookies.get(guest_cookie))

    @app.post('/api/guest/alchemy/sync')
    async def guest_alchemy_sync(request: Request):
        guest_access()
        expected_account_id = request.headers.get('x-guest-account', '')
        if not re.fullmatch(r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}', expected_account_id):
            raise MiniAppError(422, 'Не указан гостевой профиль игры')
        discovered, crafted, attempts = await alchemy_body(request)
        return await guest_alchemy.guest_sync(request.cookies.get(guest_cookie),
            expected_account_id=expected_account_id, discovered=discovered,
            crafted=crafted, attempts=attempts)

    @app.post('/api/mini/alchemy/sync')
    async def alchemy_sync(request: Request):
        # Локальный save сохраняем для удобства, но он не подтверждает награды.
        discovered, crafted, attempts = await alchemy_body(request)
        return await store.alchemy_sync(credential(request), discovered=discovered,
            crafted=crafted, attempts=attempts, expected_user_id=alchemy_mini_user(request))

    def alchemy_mini_user(request, *, required=True):
        value = request.headers.get('x-mini-user')
        if value is None and not required:
            return None
        if (not isinstance(value, str) or not re.fullmatch(r'[1-9][0-9]{0,15}', value)
                or int(value) >= 2**52):
            raise MiniAppError(422, 'Не указан профиль игры')
        return value

    async def alchemy_craft_body(request: Request):
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(request, max_bytes=512)
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if (not isinstance(value, dict)
                    or set(value) != {'command_id', 'ingredient_a', 'ingredient_b'}
                    or not isinstance(value['command_id'], str)
                    or not re.fullmatch(r'[A-Za-z0-9_-]{8,64}', value['command_id'])
                    or not isinstance(value['ingredient_a'], str)
                    or not isinstance(value['ingredient_b'], str)
                    or len(value['ingredient_a']) > 64 or len(value['ingredient_b']) > 64):
                raise ValueError()
        except (ValueError, TypeError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректная команда опыта') from None
        return value

    def alchemy_guest_account(request):
        value = request.headers.get('x-guest-account', '')
        if not re.fullmatch(r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}', value):
            raise MiniAppError(422, 'Не указан гостевой профиль игры')
        return value

    @app.post('/api/mini/alchemy/craft')
    async def alchemy_craft(request: Request):
        value = await alchemy_craft_body(request)
        return await store.alchemy_craft(
            credential(request), command_id=value['command_id'],
            expected_user_id=alchemy_mini_user(request),
            ingredient_a=value['ingredient_a'], ingredient_b=value['ingredient_b'])

    @app.post('/api/guest/alchemy/craft')
    async def guest_alchemy_craft(request: Request):
        guest_access()
        value = await alchemy_craft_body(request)
        return await guest_alchemy.guest_craft(request.cookies.get(guest_cookie),
            expected_account_id=alchemy_guest_account(request), **value)

    async def alchemy_claim_body(request):
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(request, max_bytes=512)
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if (not isinstance(value, dict)
                    or set(value) != {'command_id', 'stage_id', 'catalog_revision'}
                    or not isinstance(value['command_id'], str)
                    or not re.fullmatch(r'[A-Za-z0-9_-]{8,64}', value['command_id'])
                    or not isinstance(value['stage_id'], str)
                    or not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', value['stage_id'])
                    or not isinstance(value['catalog_revision'], str)
                    or not re.fullmatch(r'[a-f0-9]{64}', value['catalog_revision'])):
                raise ValueError()
        except (ValueError, TypeError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректная команда этапа') from None
        return value

    @app.post('/api/mini/alchemy/claim-stage')
    async def alchemy_claim_stage(request: Request):
        return await store.alchemy_claim_stage(credential(request),
            expected_user_id=alchemy_mini_user(request),
            **await alchemy_claim_body(request))

    @app.post('/api/guest/alchemy/claim-stage')
    async def guest_alchemy_claim_stage(request: Request):
        guest_access()
        return await guest_alchemy.guest_claim_stage(request.cookies.get(guest_cookie),
            expected_account_id=alchemy_guest_account(request),
            **await alchemy_claim_body(request))

    # A riddle key takes the same three fields as a stage claim.
    @app.post('/api/mini/alchemy/riddle-key')
    async def alchemy_riddle_key(request: Request):
        return await store.alchemy_riddle_key(credential(request),
            expected_user_id=alchemy_mini_user(request),
            **await alchemy_claim_body(request))

    @app.post('/api/guest/alchemy/riddle-key')
    async def guest_alchemy_riddle_key(request: Request):
        guest_access()
        return await guest_alchemy.guest_riddle_key(request.cookies.get(guest_cookie),
            expected_account_id=alchemy_guest_account(request),
            **await alchemy_claim_body(request))

    @app.get('/api/mini/history')
    async def history(request: Request, limit: int = Query(20, ge=1, le=50)):
        # Личная история: последние игры, ответы и агрегаты по чатам.
        return await store.history(credential(request), limit=limit)

    @app.get('/api/account/game-history')
    async def account_game_history_route(
        request: Request, limit: int = Query(20, ge=1, le=50), identity: str | None = Query(None),
    ):
        """Account-wide Classic/Photo history for standalone browser rooms."""
        identity = room_identity(request, identity)
        async with room_principal(request, identity) as (session, who):
            from application.game_history import account_game_history
            return {'games': await account_game_history(session, who.account_id, limit=limit)}

    @app.get('/api/mini/leaderboard')
    async def global_leaderboard(request: Request, limit: int = Query(20, ge=1, le=50), offset: int = Query(0, ge=0, le=10000)):
        return await store.global_leaderboard(credential(request), limit=limit, offset=offset)

    @app.get('/api/account/rating')
    async def account_rating(
        request: Request, scope: str = Query('global'), period: str = Query('all'), game: str = Query('all'),
        room_id: str | None = Query(None, max_length=64), chat_id: int | None = Query(None),
        limit: int = Query(20, ge=1, le=50), offset: int = Query(0, ge=0, le=10000),
        identity: str | None = Query(None),
    ):
        """Account rating for every channel (guest, password or Telegram session); rows carry no identifiers."""
        from uuid import UUID
        from sqlalchemy import select
        from application.rating import RatingError, rank
        from storage.models import Chat, ChatMember, Room, RoomMembership
        from web.principal import PrincipalError, resolve_principal
        if identity == 'guest':
            guest_access()
        if scope == 'chat':
            if chat_id is None or not -(2**52) < chat_id < 2**52 or chat_id == 0:
                raise MiniAppError(404, 'Чат недоступен')
            await chat_access(request, chat_id)
        try:
            async with resolve_principal(request, database=database, guest_store=guest_store,
                                         mini_store=store, identity=identity) as (session, who):
                viewer = UUID(who.account_id)
                if scope == 'room':
                    member = await session.scalar(select(RoomMembership.account_id).where(
                        RoomMembership.room_id == room_id, RoomMembership.account_id == viewer,
                        RoomMembership.status == 'active')) if room_id else None
                    if member is None:
                        raise MiniAppError(404, 'Комната недоступна')
                try:
                    result = await rank(session, viewer=viewer, scope=scope, period=period, game=game,
                                        room_id=room_id, chat_id=chat_id, limit=limit, offset=offset)
                except RatingError as error:
                    raise MiniAppError(422, str(error)) from None
                if offset == 0:
                    rooms = (await session.execute(
                        select(Room.id, Room.title).join(RoomMembership, RoomMembership.room_id == Room.id)
                        .where(RoomMembership.account_id == viewer, RoomMembership.status == 'active')
                        .order_by(Room.title, Room.id).limit(50))).all()
                    chats = []
                    if who.telegram_user_id is not None:
                        chats = (await session.execute(
                            select(Chat.id, Chat.title).join(ChatMember, ChatMember.chat_id == Chat.id)
                            .where(ChatMember.user_id == who.telegram_user_id, Chat.id < 0, Chat.archived.is_(False))
                            .order_by(Chat.title, Chat.id).limit(50))).all()
                    result['options'] = {
                        'rooms': [{'room_id': rid, 'title': title or 'Комната'} for rid, title in rooms],
                        'chats': [{'chat_id': cid, 'title': title or 'Чат'} for cid, title in chats],
                        'telegram': who.telegram_user_id is not None}
                return result
        except PrincipalError as error:
            raise MiniAppError(error.status, error.message, code=error.code) from None

    @app.get('/api/mini/chats/{chat_id}/details')
    async def chat_details(request: Request, chat_id: int):
        if not -(2**52) < chat_id < 2**52 or chat_id == 0:
            raise MiniAppError(404, 'Чат недоступен')
        token, role, uid = await chat_access(request, chat_id, include_role=True)
        result = await store.chat_details(token, chat_id)
        result['can_edit'] = chat_id == uid or role in {'creator', 'administrator'}
        return result

    @app.get('/api/mini/chats/{chat_id}/leaderboard')
    async def leaderboard(request: Request, chat_id: int, limit: int = Query(20, ge=1, le=50), offset: int = Query(0, ge=0, le=10000)):
        if not -(2**52) < chat_id < 2**52 or chat_id == 0:
            raise MiniAppError(404, 'Чат недоступен')
        return await store.leaderboard(await chat_access(request, chat_id), chat_id, limit=limit, offset=offset)

    @app.get('/api/mini/chats/{chat_id}/games')
    async def games(request: Request, chat_id: int):
        if not -(2**52) < chat_id < 2**52 or chat_id == 0:
            raise MiniAppError(404, 'Чат недоступен')
        return await store.games(await chat_access(request, chat_id), chat_id)

    @app.put('/api/mini/chats/{chat_id}/classic-settings')
    async def classic_settings(request: Request, chat_id: int):
        from storage.settings import SettingsConflict, SettingsService
        if not runtime_enabled:
            raise MiniAppError(409, 'Редактирование настроек сейчас отключено')
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(
            request, max_bytes=1000, too_large_message='Настройки слишком большие')
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            expected = {'questions', 'seconds', 'interval', 'announce', 'announce_delay', 'expected_revision'}
            if not isinstance(value, dict) or set(value) != expected:
                raise ValueError()
            if (type(value['questions']) is not int or not 1 <= value['questions'] <= 50
                    or type(value['seconds']) is not int or not 5 <= value['seconds'] <= 600
                    or type(value['interval']) is not int or not 0 <= value['interval'] <= 600
                    or type(value['announce']) is not bool
                    or type(value['announce_delay']) is not int or not 0 <= value['announce_delay'] <= 300
                    or type(value['expected_revision']) is not int or value['expected_revision'] < 0):
                raise ValueError()
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректные параметры викторины') from None
        token, role, _uid = await chat_access(request, chat_id, include_role=True)
        async with store.authorized(token) as (session, user):
            await store.require_chat(session, user.id, chat_id)
            if chat_id != user.id and role not in {'creator', 'administrator'}:
                raise MiniAppError(403, 'Групповые настройки меняет администратор в Telegram')
            user_id = user.id
        try:
            saved = await SettingsService(database).patch_paths(chat_id, [
                (('quiz', 'num_questions'), value['questions']),
                (('quiz', 'open_period_seconds'), value['seconds']),
                (('quiz', 'interval_seconds'), value['interval']),
                (('quiz', 'announce'), value['announce']),
                (('quiz', 'announce_delay_seconds'), value['announce_delay']),
            ], defaults=quiz_config.get('default_chat_settings') or {},
               expected_revision=value['expected_revision'], actor_user_id=user_id)
        except SettingsConflict as error:
            raise MiniAppError(409, str(error)) from None
        return {'revision': saved.revision, 'classic': {
            'questions': saved.values.get('quiz', {}).get('num_questions'),
            'seconds': saved.values.get('quiz', {}).get('open_period_seconds'),
            'interval': saved.values.get('quiz', {}).get('interval_seconds'),
            'announce': bool(saved.values.get('quiz', {}).get('announce')),
            'announce_delay': saved.values.get('quiz', {}).get('announce_delay_seconds'),
        }}

    async def available_categories():
        from storage.question_bank import PostgresQuestionBank
        return [item['name'] for item in await PostgresQuestionBank(database).categories()]

    @app.get('/api/mini/categories')
    async def mini_categories(request: Request):
        async with store.authorized(credential(request)):
            return {'items': await available_categories()}

    @app.put('/api/mini/chats/{chat_id}/preferences')
    async def save_mini_preferences(request: Request, chat_id: int):
        """Save the complete personal game/schedule form through shared settings."""
        from storage.settings import SettingsConflict, SettingsService
        import pytz
        if not runtime_enabled:
            raise MiniAppError(409, 'Изменение настроек сейчас отключено')
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(
            request, max_bytes=12000, too_large_message='Настройки слишком большие')
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if not isinstance(value, dict) or set(value) != {'classic', 'daily', 'wisdom', 'auto_delete', 'expected_revision'}:
                raise ValueError()
            classic, daily, wisdom = value['classic'], value['daily'], value['wisdom']
            if (not isinstance(classic, dict) or set(classic) != {
                    'questions', 'seconds', 'interval', 'announce', 'announce_delay',
                    'category_mode', 'categories', 'random_categories'}
                    or not isinstance(daily, dict) or set(daily) != {
                    'enabled', 'times', 'timezone', 'questions', 'interval', 'seconds',
                    'category_mode', 'categories', 'random_categories'}
                    or not isinstance(wisdom, dict) or set(wisdom) != {'enabled', 'time'}
                    or type(value['auto_delete']) is not bool
                    or type(value['expected_revision']) is not int or value['expected_revision'] < 0):
                raise ValueError()
            modes = {'all', 'specific', 'exclude', 'random'}
            known = set(await available_categories())
            def category_values(item):
                categories = item['categories']
                if (item['category_mode'] not in modes or not isinstance(categories, list)
                        or len(categories) > len(known) or any(not isinstance(name, str) or name not in known for name in categories)
                        or len(categories) != len(set(categories))
                        or type(item['random_categories']) is not int or not 1 <= item['random_categories'] <= 10
                        or (item['category_mode'] == 'specific' and not categories)):
                    raise ValueError()
                return categories
            classic_categories = category_values(classic)
            daily_categories = category_values(daily)
            if (type(classic['questions']) is not int or not 1 <= classic['questions'] <= 50
                    or type(classic['seconds']) is not int or not 5 <= classic['seconds'] <= 600
                    or type(classic['interval']) is not int or not 0 <= classic['interval'] <= 600
                    or type(classic['announce']) is not bool
                    or type(classic['announce_delay']) is not int or not 0 <= classic['announce_delay'] <= 300
                    or type(daily['enabled']) is not bool or not isinstance(daily['times'], list)
                    or not 0 <= len(daily['times']) <= 5
                    or not isinstance(daily['timezone'], str) or daily['timezone'] not in pytz.all_timezones_set
                    or type(daily['questions']) is not int or not 1 <= daily['questions'] <= 50
                    or type(daily['interval']) is not int or not 10 <= daily['interval'] <= 3600
                    or type(daily['seconds']) is not int or not 30 <= daily['seconds'] <= 7200
                    or type(wisdom['enabled']) is not bool or not isinstance(wisdom['time'], str)
                    or not re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d', wisdom['time'])):
                raise ValueError()
            times = []
            for item in daily['times']:
                if not isinstance(item, str) or not re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d', item):
                    raise ValueError()
                hour, minute = map(int, item.split(':'))
                times.append({'hour': hour, 'minute': minute})
            if len(daily['times']) != len(set(daily['times'])) or (daily['enabled'] and not times):
                raise ValueError()
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректные настройки') from None
        token, role, _uid = await chat_access(request, chat_id, include_role=True)
        async with store.authorized(token) as (session, user):
            await store.require_chat(session, user.id, chat_id)
            if chat_id != user.id and role not in {'creator', 'administrator'}:
                raise MiniAppError(403, 'Групповые настройки меняет администратор в Telegram')
            actor = user.id
        changes = [
            (('quiz', 'num_questions'), classic['questions']),
            (('quiz', 'open_period_seconds'), classic['seconds']),
            (('quiz', 'interval_seconds'), classic['interval']),
            (('quiz', 'announce'), classic['announce']),
            (('quiz', 'announce_delay_seconds'), classic['announce_delay']),
            (('quiz', 'categories_mode'), classic['category_mode']),
            (('quiz', 'specific_categories'), classic_categories),
            (('quiz', 'num_random_categories'), classic['random_categories']),
            (('daily_quiz', 'enabled'), daily['enabled']),
            (('daily_quiz', 'times_msk'), times),
            (('daily_quiz', 'timezone'), daily['timezone']),
            (('daily_quiz', 'num_questions'), daily['questions']),
            (('daily_quiz', 'interval_seconds'), daily['interval']),
            (('daily_quiz', 'poll_open_seconds'), daily['seconds']),
            (('daily_quiz', 'categories_mode'), daily['category_mode']),
            (('daily_quiz', 'specific_categories'), daily_categories),
            (('daily_quiz', 'num_random_categories'), daily['random_categories']),
            (('daily_wisdom', 'enabled'), wisdom['enabled']),
            (('daily_wisdom', 'time'), wisdom['time']),
            (('auto_delete_bot_messages',), value['auto_delete']),
        ]
        try:
            saved = await SettingsService(database).patch_paths(
                chat_id, changes, defaults=quiz_config.get('default_chat_settings') or {},
                expected_revision=value['expected_revision'], actor_user_id=actor,
            )
        except SettingsConflict as error:
            raise MiniAppError(409, str(error)) from None
        except ValueError as error:
            raise MiniAppError(400, str(error)) from None
        return {'revision': saved.revision}

    @app.get('/api/mini/classic/chats/{chat_id}/current')
    async def classic_current(request: Request, chat_id: int):
        from application.classic import ClassicApplicationService
        if not -(2**52) < chat_id < 2**52 or chat_id == 0:
            raise MiniAppError(404, 'Чат недоступен')
        token = await chat_access(request, chat_id)
        async with store.authorized(token) as (session, user):
            await store.require_chat(session, user.id, chat_id)
            current = await ClassicApplicationService(
                database, session, rules=scoring_rules).current(chat_id=chat_id, user_id=user.id)
            if current is None:
                raise MiniAppError(404, 'Активная викторина не найдена')
            return current

    @app.post('/api/mini/classic/chats/{chat_id}/start')
    async def classic_start(request: Request, chat_id: int):
        from application.classic import ClassicApplicationService
        from application.classic_selection import select_classic_questions
        from storage.classic_sessions import ClassicSessionConflict
        if not runtime_enabled:
            raise MiniAppError(409, 'Запуск игр в Mini App сейчас отключён')
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(
            request, max_bytes=300, too_large_message='Команда слишком большая')
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if (not isinstance(value, dict) or set(value) != {'command_id'}
                    or not isinstance(value['command_id'], str)
                    or not 8 <= len(value['command_id']) <= 64):
                raise ValueError()
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректная команда') from None
        token = await chat_access(request, chat_id)
        async with store.authorized(token, write=True) as (session, user):
            chat, _ = await store.require_chat(session, user.id, chat_id)
            defaults = quiz_config.get('default_chat_settings') or {}
            settings_value = {**defaults, **(chat.settings or {})}
            classic = settings_value.get('quiz') or {}
            count = classic.get('num_questions', settings_value.get('default_num_questions', 5))
            seconds = classic.get('open_period_seconds', settings_value.get('default_open_period_seconds', 30))
            interval = classic.get('interval_seconds', settings_value.get('default_interval_seconds', 0))
            try:
                questions = await select_classic_questions(
                    session, chat_id=chat_id, count=count, defaults=defaults
                )
                if not questions:
                    raise ValueError('Не удалось подобрать вопросы. Проверьте настройки категорий.')
                return await ClassicApplicationService(
                    database, session, rules=scoring_rules
                ).start(
                    chat_id=chat_id, user_id=user.id,
                    display_name=user.display_name, questions=questions,
                    quiz_type='single' if len(questions) == 1 else 'session',
                    open_seconds=seconds, interval_seconds=interval,
                    command_id=value['command_id'],
                )
            except ClassicSessionConflict as error:
                raise MiniAppError(409, str(error)) from None
            except ValueError as error:
                raise MiniAppError(400, str(error)) from None

    @app.post('/api/mini/classic/chats/{chat_id}/sync')
    async def classic_sync(request: Request, chat_id: int):
        from application.classic import ClassicApplicationService
        if not runtime_enabled:
            raise MiniAppError(409, 'Игры в Mini App сейчас отключены')
        token = await chat_access(request, chat_id)
        async with store.authorized(token, write=True) as (session, user):
            await store.require_chat(session, user.id, chat_id)
            service = ClassicApplicationService(database, session, rules=scoring_rules)
            current = await service.settle_due(chat_id=chat_id, user_id=user.id)
            if current is None:
                current = await service.current(chat_id=chat_id, user_id=user.id)
            if current is None:
                raise MiniAppError(404, 'Активная викторина не найдена')
            return current

    @app.post('/api/mini/classic/chats/{chat_id}/stop')
    async def classic_stop(request: Request, chat_id: int):
        from application.classic import ClassicApplicationService
        if not runtime_enabled:
            raise MiniAppError(409, 'Игры в Mini App сейчас отключены')
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(
            request, max_bytes=300, too_large_message='Команда слишком большая')
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if (not isinstance(value, dict)
                    or set(value) != {'command_id', 'expected_revision'}
                    or not isinstance(value['command_id'], str)
                    or not 8 <= len(value['command_id']) <= 64
                    or type(value['expected_revision']) is not int):
                raise ValueError()
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректная команда') from None
        token = await chat_access(request, chat_id)
        async with store.authorized(token, write=True) as (session, user):
            await store.require_chat(session, user.id, chat_id)
            try:
                return await ClassicApplicationService(
                    database, session, rules=scoring_rules
                ).stop(
                    chat_id=chat_id, user_id=user.id,
                    expected_revision=value['expected_revision'],
                    command_id=value['command_id'],
                )
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except PermissionError as error:
                raise MiniAppError(403, str(error)) from None
            except RuntimeError as error:
                raise MiniAppError(409, str(error)) from None
            except ValueError as error:
                raise MiniAppError(400, str(error)) from None

    @app.post('/api/mini/classic/chats/{chat_id}/answer')
    async def classic_answer(request: Request, chat_id: int):
        from application.classic import ClassicApplicationService
        from storage.classic_sessions import ClassicSessionConflict
        if not runtime_enabled:
            raise MiniAppError(409, 'Ответы в Mini App сейчас отключены')
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(
            request, max_bytes=500, too_large_message='Ответ слишком большой')
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            keys = set(value) if isinstance(value, dict) else set()
            id_keys = keys & {'poll_id', 'round_id'}
            if (not isinstance(value, dict)
                    or keys - {'poll_id', 'round_id', 'selected_option', 'command_id'}
                    or id_keys not in ({'poll_id'}, {'round_id'})
                    or 'selected_option' not in value
                    or not isinstance(value[next(iter(id_keys))], str)
                    or not 1 <= len(value[next(iter(id_keys))]) <= 255
                    or ('command_id' in value and (
                        not isinstance(value['command_id'], str)
                        or not 8 <= len(value['command_id']) <= 64
                    ))
                    or type(value['selected_option']) is not int):
                raise ValueError()
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректный ответ') from None
        token = await chat_access(request, chat_id)
        async with store.authorized(token, write=True) as (session, user):
            await store.require_chat(session, user.id, chat_id)
            try:
                return await ClassicApplicationService(database, session, rules=scoring_rules).answer(
                    chat_id=chat_id, user_id=user.id, display_name=user.display_name,
                    poll_id=value.get('poll_id'), round_id=value.get('round_id'),
                    selected_option=value['selected_option'],
                    command_id=value.get('command_id'))
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except ClassicSessionConflict as error:
                raise MiniAppError(409, str(error)) from None
            except ValueError as error:
                raise MiniAppError(400, str(error)) from None

    async def photo_chat_available(session, user_id, chat_id):
        # A verified group participant need not have played here before. The
        # Telegram membership check below grants access, never a launch hint.
        if chat_id > 0:
            await store.require_chat(session, user_id, chat_id)
            return
        from sqlalchemy import select
        from storage.models import Chat
        chat = await session.scalar(select(Chat).where(
            Chat.id == chat_id, Chat.type.in_(['group', 'supergroup']),
            Chat.is_active.is_(True), Chat.bot_blocked.is_(False)))
        if chat is None:
            raise MiniAppError(404, 'Чат недоступен')

    async def photo_chat_access(request, chat_id):
        if not -(2**52) < chat_id < 2**52 or chat_id == 0:
            raise MiniAppError(404, 'Чат недоступен')
        token = credential(request)
        async with store.authorized(token) as (session, user):
            await photo_chat_available(session, user.id, chat_id)
            uid = user.id
        if chat_id != uid:
            if verifier is None:
                raise MiniAppError(503, 'Проверка Telegram отключена в локальном offline-режиме')
            try:
                member = await verifier.allowed(chat_id, uid)
            except ChatUnavailable as gone:
                if gone.deactivate:
                    await retire_chat(chat_id, gone.migrate_to)
                raise
            if not member:
                raise MiniAppError(403, 'Членство в чате не подтверждено')
        return token

    @app.get('/api/mini/photo/chats/{chat_id}/setup')
    async def photo_setup(request: Request, chat_id: int):
        from application.photo import PhotoApplicationService
        if not runtime_enabled:
            raise MiniAppError(409, 'Игры в Mini App сейчас отключены')
        if not -(2**52) < chat_id < 2**52 or chat_id == 0:
            raise MiniAppError(404, 'Чат недоступен')
        token = await photo_chat_access(request, chat_id)
        async with store.authorized(token) as (session, user):
            await photo_chat_available(session, user.id, chat_id)
            return await PhotoApplicationService(database, session).setup()

    @app.post('/api/mini/photo/chats/{chat_id}/start')
    async def photo_start(request: Request, chat_id: int):
        from application.photo import (DEFAULT_PHOTO_HINTS_ENABLED, DEFAULT_PHOTO_OPEN_SECONDS,
                                       DEFAULT_PHOTO_QUESTION_COUNT, PhotoApplicationService,
                                       PhotoGameConflict)
        if not runtime_enabled:
            raise MiniAppError(409, 'Запуск игр в Mini App сейчас отключён')
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(
            request, max_bytes=500, too_large_message='Команда слишком большая')
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if (not isinstance(value, dict) or set(value) - {
                    'command_id', 'question_count', 'open_seconds', 'hints_enabled', 'answer_policy'}
                    or set(value) < {'command_id'}
                    or not isinstance(value['command_id'], str)
                    or not 8 <= len(value['command_id']) <= 64
                    or type(value.get('question_count', DEFAULT_PHOTO_QUESTION_COUNT)) is not int
                    or type(value.get('open_seconds', DEFAULT_PHOTO_OPEN_SECONDS)) is not int
                    or type(value.get('hints_enabled', DEFAULT_PHOTO_HINTS_ENABLED)) is not bool):
                raise ValueError()
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректные параметры фото-игры') from None
        token = await photo_chat_access(request, chat_id)
        async with store.authorized(token, write=True) as (session, user):
            await photo_chat_available(session, user.id, chat_id)
            try:
                return await PhotoApplicationService(database, session).start(
                    chat_id=chat_id, user_id=user.id, display_name=user.display_name,
                    question_count=value.get('question_count', DEFAULT_PHOTO_QUESTION_COUNT),
                    open_seconds=value.get('open_seconds', DEFAULT_PHOTO_OPEN_SECONDS),
                    hints_enabled=value.get('hints_enabled', DEFAULT_PHOTO_HINTS_ENABLED),
                    answer_policy=value.get('answer_policy', 'group_private_deadline' if chat_id < 0 else 'personal'),
                    command_id=value['command_id'],
                )
            except PhotoGameConflict as error:
                raise MiniAppError(409, str(error)) from None
            except LookupError as error:
                raise MiniAppError(409, str(error)) from None
            except ValueError as error:
                raise MiniAppError(400, str(error)) from None

    @app.get('/api/mini/photo/chats/{chat_id}/current')
    async def photo_current(request: Request, chat_id: int):
        from application.photo import PhotoApplicationService
        if not -(2**52) < chat_id < 2**52 or chat_id == 0:
            raise MiniAppError(404, 'Чат недоступен')
        token = await photo_chat_access(request, chat_id)
        async with store.authorized(token) as (session, user):
            await photo_chat_available(session, user.id, chat_id)
            service = PhotoApplicationService(database, session)
            current = await service.current(chat_id=chat_id, user_id=user.id)
            if current is None:
                raise MiniAppError(404, 'Активная фото-викторина не найдена')
            return current

    @app.post('/api/mini/photo/chats/{chat_id}/sync')
    async def photo_sync(request: Request, chat_id: int):
        from application.photo import PhotoApplicationService
        if not runtime_enabled:
            raise MiniAppError(409, 'Игры в Mini App сейчас отключены')
        if not -(2**52) < chat_id < 2**52 or chat_id == 0:
            raise MiniAppError(404, 'Чат недоступен')
        token = await photo_chat_access(request, chat_id)
        async with store.authorized(token, write=True) as (session, user):
            await photo_chat_available(session, user.id, chat_id)
            service = PhotoApplicationService(database, session)
            current = await service.settle_due(chat_id=chat_id, user_id=user.id)
            if current is None:
                current = await service.current(chat_id=chat_id, user_id=user.id)
            if current is None:
                raise MiniAppError(404, 'Активная фото-викторина не найдена')
            return current

    @app.post('/api/mini/photo/chats/{chat_id}/answer')
    async def photo_answer(request: Request, chat_id: int):
        from application.photo import PhotoApplicationService, PhotoGameConflict
        if not runtime_enabled:
            raise MiniAppError(409, 'Ответы в Mini App сейчас отключены')
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(
            request, max_bytes=1000, too_large_message='Ответ слишком большой')
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if (not isinstance(value, dict)
                    or set(value) != {'round_id', 'answer', 'command_id'}
                    or not isinstance(value['round_id'], str)
                    or not 1 <= len(value['round_id']) <= 64
                    or not isinstance(value['answer'], str)
                    or not 1 <= len(value['answer'].strip()) <= 300
                    or not isinstance(value['command_id'], str)
                    or not 8 <= len(value['command_id']) <= 64):
                raise ValueError()
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректный ответ') from None
        token = await photo_chat_access(request, chat_id)
        async with store.authorized(token, write=True) as (session, user):
            await photo_chat_available(session, user.id, chat_id)
            try:
                return await PhotoApplicationService(database, session).answer(
                    chat_id=chat_id, user_id=user.id, display_name=user.display_name,
                    round_id=value['round_id'], answer=value['answer'],
                    command_id=value['command_id'],
                )
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except PermissionError as error:
                raise MiniAppError(403, str(error)) from None
            except PhotoGameConflict as error:
                raise MiniAppError(409, str(error)) from None
            except RuntimeError as error:
                raise MiniAppError(409, str(error)) from None
            except ValueError as error:
                raise MiniAppError(400, str(error)) from None

    @app.post('/api/mini/photo/chats/{chat_id}/stop')
    async def photo_stop(request: Request, chat_id: int):
        from application.photo import PhotoApplicationService
        if not runtime_enabled:
            raise MiniAppError(409, 'Игры в Mini App сейчас отключены')
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(
            request, max_bytes=300, too_large_message='Команда слишком большая')
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if (not isinstance(value, dict) or set(value) != {'command_id', 'expected_revision'}
                    or not isinstance(value['command_id'], str)
                    or not 8 <= len(value['command_id']) <= 64
                    or type(value['expected_revision']) is not int):
                raise ValueError()
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректная команда') from None
        token = await photo_chat_access(request, chat_id)
        async with store.authorized(token, write=True) as (session, user):
            await photo_chat_available(session, user.id, chat_id)
            try:
                return await PhotoApplicationService(database, session).stop(
                    chat_id=chat_id, user_id=user.id,
                    expected_revision=value['expected_revision'],
                    command_id=value['command_id'],
                )
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except PermissionError as error:
                raise MiniAppError(403, str(error)) from None
            except RuntimeError as error:
                raise MiniAppError(409, str(error)) from None
            except ValueError as error:
                raise MiniAppError(400, str(error)) from None

    @app.get('/api/mini/photo/chats/{chat_id}/current/image')
    async def photo_current_image(request: Request, chat_id: int):
        from application.photo import PhotoApplicationService
        if not -(2**52) < chat_id < 2**52 or chat_id == 0:
            raise MiniAppError(404, 'Чат недоступен')
        token = await photo_chat_access(request, chat_id)
        async with store.authorized(token) as (session, user):
            await photo_chat_available(session, user.id, chat_id)
            try:
                path = await PhotoApplicationService(database, session).image(
                    chat_id=chat_id, user_id=user.id, round_id=request.query_params.get('round_id'), now=clock())
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
        return FileResponse(path, media_type='image/webp')

    mafia_prefix = 'mini_mafia_lobby:'

    def mafia_command_id(request: Request):
        value = request.headers.get('idempotency-key')
        if value is None:
            return None  # Compatibility for clients deployed before game_commands.
        if not re.fullmatch(r'[A-Za-z0-9._:-]{8,64}', value):
            raise MiniAppError(400, 'Некорректный идентификатор команды')
        return 'mini:' + value if len(value) <= 59 else value

    @app.get('/api/mini/mafia/draft')
    async def mafia_draft(request: Request):
        from domain.mafia import normalized_draft
        from storage.models import SystemState
        async with store.authorized(credential(request)) as (session, user):
            row = await session.get(SystemState, mafia_prefix + str(user.id))
            return normalized_draft(row.payload if row else None)

    @app.put('/api/mini/mafia/draft')
    async def save_mafia_draft(request: Request):
        from domain.mafia import update_draft
        from storage.models import SystemState
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(
            request, max_bytes=1000, too_large_message='Черновик слишком большой')
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if not isinstance(value, dict) or set(value) != {'players', 'expected_revision'}:
                raise ValueError()
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректные параметры стола') from None
        async with store.authorized(credential(request), write=True) as (session, user):
            key = mafia_prefix + str(user.id)
            row = await session.get(SystemState, key, with_for_update=True)
            try:
                draft = update_draft(row.payload if row else None, players=value['players'],
                                     expected_revision=value['expected_revision'])
            except RuntimeError as error:
                raise MiniAppError(409, str(error)) from None
            except ValueError as error:
                raise MiniAppError(400, str(error)) from None
            if row is None:
                session.add(SystemState(key=key, payload=draft))
            else:
                row.payload = draft
            return draft

    async def mafia_chat_token(request: Request, chat_id: int):
        if not -(2**52) < chat_id < 0:
            raise MiniAppError(404, 'Для мафии нужен групповой чат.')
        return await chat_access(request, chat_id)

    @app.get('/api/mini/mafia/chats/{chat_id}/lobby')
    async def mafia_lobby(request: Request, chat_id: int):
        from application.mafia import MafiaApplicationService
        token = await mafia_chat_token(request, chat_id)
        async with store.authorized(token) as (session, user):
            return {'lobby': await MafiaApplicationService(session).lobby(
                chat_id=chat_id, viewer_id=user.id)}

    @app.get('/api/mini/mafia/chats/{chat_id}/discussion')
    async def mafia_discussion(request: Request, chat_id: int):
        from application.mafia import MafiaApplicationService
        token = await mafia_chat_token(request, chat_id)
        async with store.authorized(token) as (session, user):
            try:
                return await MafiaApplicationService(session).discussion(
                    chat_id=chat_id, viewer_id=user.id)
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except PermissionError as error:
                raise MiniAppError(403, str(error)) from None

    @app.post('/api/mini/mafia/chats/{chat_id}/discussion')
    async def post_mafia_discussion(request: Request, chat_id: int):
        from application.mafia import MafiaApplicationService
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(request, max_bytes=5000)
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if not isinstance(value, dict) or set(value) != {'message'} or not isinstance(value['message'], str):
                raise ValueError()
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректное сообщение') from None
        command_id = mafia_command_id(request)
        if command_id is None:
            raise MiniAppError(400, 'Не указан идентификатор команды')
        token = await mafia_chat_token(request, chat_id)
        async with store.authorized(token, write=True) as (session, user):
            try:
                return await MafiaApplicationService(session).post_discussion(
                    chat_id=chat_id, user_id=user.id, message=value['message'],
                    command_id=command_id)
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except PermissionError as error:
                raise MiniAppError(403, str(error)) from None
            except RuntimeError as error:
                raise MiniAppError(409, str(error)) from None
            except ValueError as error:
                raise MiniAppError(400, str(error)) from None

    @app.post('/api/mini/mafia/chats/{chat_id}/lobby/join')
    async def join_mafia_lobby(request: Request, chat_id: int):
        from application.mafia import MafiaApplicationService
        token = await mafia_chat_token(request, chat_id)
        async with store.authorized(token, write=True) as (session, user):
            try:
                return await MafiaApplicationService(session).join(
                    chat_id=chat_id, user_id=user.id, name=user.display_name,
                    command_id=mafia_command_id(request))
            except ValueError as error:
                raise MiniAppError(409, str(error)) from None

    @app.post('/api/mini/mafia/chats/{chat_id}/lobby/ready')
    async def set_mafia_ready(request: Request, chat_id: int):
        from application.mafia import MafiaApplicationService
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(
            request, max_bytes=200, too_large_message='Действие слишком большое')
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if not isinstance(value, dict) or set(value) != {'ready', 'expected_revision'}:
                raise ValueError()
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректная готовность') from None
        token = await mafia_chat_token(request, chat_id)
        async with store.authorized(token, write=True) as (session, user):
            try:
                lobby = await MafiaApplicationService(session).ready(
                    chat_id=chat_id, user_id=user.id, ready=value['ready'],
                    expected_revision=value['expected_revision'],
                    command_id=mafia_command_id(request))
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except PermissionError as error:
                raise MiniAppError(403, str(error)) from None
            except RuntimeError as error:
                raise MiniAppError(409, str(error)) from None
            except ValueError as error:
                raise MiniAppError(400, str(error)) from None
            return {'lobby': lobby}

    @app.post('/api/mini/mafia/chats/{chat_id}/lobby/start')
    async def start_mafia_lobby(request: Request, chat_id: int):
        from application.mafia import MafiaApplicationService
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(
            request, max_bytes=160, too_large_message='Действие слишком большое')
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if not isinstance(value, dict) or set(value) != {'expected_revision'}:
                raise ValueError()
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректный запуск партии') from None
        token = await mafia_chat_token(request, chat_id)
        async with store.authorized(token, write=True) as (session, user):
            try:
                lobby = await MafiaApplicationService(session).start(
                    chat_id=chat_id, user_id=user.id,
                    expected_revision=value['expected_revision'],
                    command_id=mafia_command_id(request))
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except PermissionError as error:
                raise MiniAppError(403, str(error)) from None
            except RuntimeError as error:
                raise MiniAppError(409, str(error)) from None
            except ValueError as error:
                raise MiniAppError(400, str(error)) from None
            return {'lobby': lobby}

    @app.get('/api/mini/mafia/chats/{chat_id}/role')
    async def mafia_role(request: Request, chat_id: int):
        from application.mafia import MafiaApplicationService
        token = await mafia_chat_token(request, chat_id)
        async with store.authorized(token) as (session, user):
            try:
                role = await MafiaApplicationService(session).role(
                    chat_id=chat_id, user_id=user.id)
            except PermissionError as error:
                raise MiniAppError(403, str(error)) from None
            if role is None:
                raise MiniAppError(409, 'Роль появится после начала ночи.')
            return role

    async def mafia_game_body(request, *, target=False):
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        raw = await bounded_request_body(
            request, max_bytes=240, too_large_message='Действие слишком большое')
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            keys = {'expected_revision', 'target'} if target else {'expected_revision'}
            if (not isinstance(value, dict) or set(value) != keys
                    or type(value['expected_revision']) is not int or value['expected_revision'] < 0
                    or (target and (not isinstance(value['target'], str)
                                    or not re.fullmatch(r'p(?:[1-9]|1[0-2])', value['target'])))):
                raise ValueError()
            return value
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректное действие партии') from None

    async def mafia_game_command(request, chat_id, method, *, target=False):
        from application.mafia import MafiaApplicationService
        value = await mafia_game_body(request, target=target)
        token = await mafia_chat_token(request, chat_id)
        async with store.authorized(token, write=True) as (session, user):
            try:
                arguments = dict(chat_id=chat_id, user_id=user.id,
                                 expected_revision=value['expected_revision'],
                                 command_id=mafia_command_id(request))
                if target:
                    arguments['target_seat'] = value['target']
                return await getattr(MafiaApplicationService(session), method)(**arguments)
            except LookupError as error:
                raise MiniAppError(404, str(error)) from None
            except PermissionError as error:
                raise MiniAppError(403, str(error)) from None
            except RuntimeError as error:
                raise MiniAppError(409, str(error)) from None
            except ValueError as error:
                raise MiniAppError(400, str(error)) from None

    @app.post('/api/mini/mafia/chats/{chat_id}/action')
    async def mafia_action(request: Request, chat_id: int):
        return await mafia_game_command(request, chat_id, 'action', target=True)

    @app.post('/api/mini/mafia/chats/{chat_id}/vote')
    async def mafia_vote(request: Request, chat_id: int):
        return await mafia_game_command(request, chat_id, 'vote', target=True)

    @app.post('/api/mini/mafia/chats/{chat_id}/advance')
    async def mafia_advance(request: Request, chat_id: int):
        return await mafia_game_command(request, chat_id, 'advance')

    @app.post('/api/mini/mafia/chats/{chat_id}/restart')
    async def mafia_restart(request: Request, chat_id: int):
        return await mafia_game_command(request, chat_id, 'restart')

    # Account cycle (login with Telegram in the browser, credentials, devices, merge): one
    # context object so the route modules do not reach into this factory's locals.
    from types import SimpleNamespace
    from web.account_security_routes import install_account_security
    from web.telegram_login_routes import install_telegram_login
    account_context = SimpleNamespace(
        database=database, settings=settings, clock=clock, guest_store=guest_store,
        password_store=password_store, mini_store=store, allowed_user_ids=allowed_user_ids,
        guest_access=guest_access, guest_response=guest_response, account_json=account_json,
        guest_cookie=guest_cookie, guest_cookie_secure=guest_cookie_secure, telegram_oidc=telegram_oidc)
    install_telegram_login(app, account_context)
    install_account_security(app, account_context)
    from web.account_merge_routes import install_account_merge
    install_account_merge(app, account_context)

    from qw_farm.integration import install_farm
    install_farm(app, database, settings, allowed_user_ids=allowed_user_ids, clock=clock, guest_access=dev_guest_access)
    return app
