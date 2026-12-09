"""Browser login with Telegram: start -> approval -> completion in the same browser.

Two ways to approve a started request:
- the bot: the t.me link opens the bot, the player presses «Войти» (handlers/account_login_handlers.py);
- Log In with Telegram (OpenID Connect): the official telegram-login.js window returns a signed
  ``id_token`` whose nonce is bound to this browser's request; POST ``/oidc`` verifies it
  (web/telegram_oidc.py) and approves the request.
Either way ``/complete`` then opens the Telegram user's account (link and merge rules included).
"""
import json
import logging

from fastapi import Request
from fastapi.responses import JSONResponse

from storage.mini_app import MiniAppError
from storage.telegram_login import TTL_SECONDS, TelegramLogins
from web.client_hint import client_hint
from web.mini_auth import unique_object
from web.telegram_oidc import InvalidIdToken, KeysUnavailable, MAX_TOKEN, oidc_nonce

log = logging.getLogger(__name__)

LOGIN_COOKIE = 'mqb_tglogin'
LOGIN_PATH = '/api/account/telegram-login'


def install_telegram_login(app, ctx):
    """Registers /api/account/telegram-login/* routes. ``ctx`` is built in web.mini_app.create_app."""
    from application.telegram_login import TelegramLoginService
    logins = TelegramLogins(ctx.database, clock=ctx.clock)
    service = TelegramLoginService(ctx.database, ctx.guest_store, logins,
                                   allowed_user_ids=ctx.allowed_user_ids)
    oidc = getattr(ctx, 'telegram_oidc', None)

    def browser_secret(request):
        value = request.cookies.get(LOGIN_COOKIE)
        if not value:
            raise MiniAppError(401, 'Вход через Telegram не начат')
        return value

    @app.post(LOGIN_PATH + '/start')
    async def telegram_login_start(request: Request):
        username = ctx.settings.bot_username
        if not username and oidc is None:
            raise MiniAppError(503, 'Вход через Telegram не настроен')
        hint = client_hint(request.headers.get('user-agent'))
        _request_id, start_token, secret, expires = await logins.start(hint)
        body = {'link': f'https://t.me/{username}?start=login_{start_token}' if username else None,
                'expires_at': expires.isoformat()}
        if oidc is not None:
            body['oidc'] = {'client_id': oidc.client_id, 'nonce': oidc_nonce(secret)}
        response = JSONResponse(body)
        response.set_cookie(LOGIN_COOKIE, secret, max_age=TTL_SECONDS, httponly=True,
                            secure=ctx.guest_cookie_secure, samesite='strict', path=LOGIN_PATH)
        response.headers['Cache-Control'] = 'no-store'
        return response

    @app.post(LOGIN_PATH + '/oidc')
    async def telegram_login_oidc(request: Request):
        if oidc is None:
            raise MiniAppError(404, 'Вход через окно Telegram выключен')
        secret = browser_secret(request)
        if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
            raise MiniAppError(415, 'Ожидается JSON')
        from web.mini_app import bounded_request_body
        raw = await bounded_request_body(request, max_bytes=MAX_TOKEN + 200)
        try:
            value = json.loads(raw, object_pairs_hook=unique_object)
            if not isinstance(value, dict) or set(value) != {'id_token'} or not isinstance(value['id_token'], str):
                raise ValueError()
        except (ValueError, UnicodeError, RecursionError):
            raise MiniAppError(400, 'Некорректные параметры') from None
        try:
            user = await oidc.verify(value['id_token'], nonce=oidc_nonce(secret))
        except InvalidIdToken as error:
            log.warning('Telegram OIDC token rejected: %s', error.reason)
            raise MiniAppError(401, str(error), code='telegram_token_invalid') from None
        except KeysUnavailable:
            raise MiniAppError(503, 'Telegram не отвечает. Повтори вход чуть позже.') from None
        outcome = await logins.approve_by_secret(secret, user.user_id, user.display_name)
        if outcome in {'approved', 'already'}:
            return JSONResponse({'status': 'approved'}, headers={'Cache-Control': 'no-store'})
        if outcome == 'expired':
            raise MiniAppError(410, 'Время входа истекло. Начните вход заново.', code='login_expired')
        if outcome == 'cancelled':
            raise MiniAppError(410, 'Вход отменён. Начните вход заново.', code='login_cancelled')
        if outcome == 'taken':
            raise MiniAppError(409, 'Этот вход уже подтвердил другой Telegram. Начните вход заново.',
                               code='login_used')
        raise MiniAppError(404, 'Запрос входа не найден. Начните вход заново.')

    @app.get(LOGIN_PATH + '/status')
    async def telegram_login_status(request: Request):
        result = await logins.status(browser_secret(request))
        return JSONResponse(result, headers={'Cache-Control': 'no-store'})

    @app.post(LOGIN_PATH + '/complete')
    async def telegram_login_complete(request: Request):
        secret = browser_secret(request)
        if request.headers.get('content-type', '').split(';')[0].strip() == 'application/json':
            value = await ctx.account_json(request, {'mode'}, set())
        else:
            raise MiniAppError(415, 'Ожидается JSON')
        mode = value.get('mode', 'auto')
        if mode not in ('auto', 'switch', 'link'):
            raise MiniAppError(400, 'Некорректные параметры')
        payload, raw = await service.complete(
            secret, request.cookies.get(ctx.guest_cookie), mode=mode,
            user_agent=client_hint(request.headers.get('user-agent')))
        response = ctx.guest_response(payload, raw)
        response.headers['Cache-Control'] = 'no-store'
        return response
