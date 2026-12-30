"""Optional Telegram entry point, deliberately absent until a public HTTPS URL is configured."""
import ipaddress
import os
import re
from urllib.parse import urlsplit


def configured_url():
    raw = os.getenv('MINI_APP_URL', '').strip()
    if not raw:
        return None
    url = urlsplit(raw)
    if url.scheme != 'https' or not url.hostname or url.username or url.password or url.query or url.fragment:
        raise ValueError('MINI_APP_URL must be an HTTPS page without credentials, query or fragment')
    host = url.hostname.lower()
    if host in {'localhost', 'localhost.localdomain'} or host.endswith(('.local', '.localhost')):
        raise ValueError('Telegram Mini App requires a public HTTPS host')
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        address = None
    if address is not None and not address.is_global:
        raise ValueError('Telegram Mini App requires a public HTTPS host')
    if url.port not in {None, 443}:
        raise ValueError('Telegram Mini App URL must use the default HTTPS port')
    return raw


def launch_button(chat_type):
    if chat_type != 'private':
        return None
    url = configured_url()
    if url:
        from telegram import InlineKeyboardButton, WebAppInfo
        return InlineKeyboardButton('🦉 Открыть Mini App', web_app=WebAppInfo(url), style='success')


def direct_mafia_link(bot_username, chat_id):
    """Build an official Main Mini App deep link for a group lobby."""
    return deep_link(bot_username, 'mafia', chat_id)


def direct_photo_link(bot_username, chat_id, round_id):
    """Open the private answer form for one group Photo round, never grant access."""
    if not configured_url():
        return None
    if type(chat_id) is not int or not -(2**52) < chat_id < 0:
        raise ValueError('Фото-ссылка требует отрицательный id группы')
    if not isinstance(round_id, str) or not re.fullmatch(r'[0-9a-f]{32}', round_id):
        raise ValueError('Некорректный фото-раунд')
    return startapp_url(bot_username, f'photo_n{abs(chat_id)}_{round_id}', short_name_from_env())


# Страницы Mini App, на которые можно вести ссылкой (?startapp=<страница>).
LAUNCH_PAGES = ('home', 'chats', 'rating', 'profile', 'achievements', 'history')


def _bot_username(value):
    if not isinstance(value, str) or not re.fullmatch(r'[A-Za-z0-9_]{5,32}', value):
        raise ValueError('Telegram bot username is unavailable')
    return value


def deep_link(bot_username, target, chat_id=None):
    """Официальная ссылка на Mini App с параметром запуска.

    `target` — страница из белого списка либо 'chat' / 'mafia' вместе с id группы
    (у групп он отрицательный, в ссылку уходит модуль). Требует настроенного
    MINI_APP_URL и зарегистрированного Main Mini App в BotFather.
    """
    if not configured_url():
        return None
    username = _bot_username(bot_username)
    if target in {'chat', 'mafia'}:
        if not isinstance(chat_id, int) or isinstance(chat_id, bool) or not -(2**52) < chat_id < 0:
            raise ValueError('Групповые ссылки Mini App требуют отрицательный id группы')
        return f'https://t.me/{username}?startapp={target}_n{abs(chat_id)}'
    if target not in LAUNCH_PAGES:
        raise ValueError('Неизвестная страница Mini App')
    return f'https://t.me/{username}?startapp={target}'


STARTAPP_PARAM = re.compile(r'[A-Za-z0-9_-]{1,64}')
DEFAULT_SHORT_NAME = 'play'


def short_name_from_env():
    """Registered Main Mini App short name ('' selects the bot-level link form)."""
    return os.getenv('MINI_APP_SHORT_NAME', DEFAULT_SHORT_NAME).strip()


def startapp_url(bot_username, param, short_name=DEFAULT_SHORT_NAME):
    """``https://t.me/<bot>/<short>?startapp=<param>``; None without a bot username.

    Telegram limits the parameter to 64 characters of ``A-Za-z0-9_-``. Room links use the
    ``room_<invite code>`` (48 chars) and ``roomid_<room id>`` (43 chars) forms.
    """
    bot = (bot_username or '').lstrip('@')
    if not bot:
        return None
    username = _bot_username(bot)
    if not isinstance(param, str) or not STARTAPP_PARAM.fullmatch(param):
        raise ValueError('Некорректный параметр запуска Mini App')
    if short_name and not re.fullmatch(r'[A-Za-z0-9_]{3,30}', short_name):
        raise ValueError('Некорректное имя Mini App')
    path = f'{username}/{short_name}' if short_name else username
    return f'https://t.me/{path}?startapp={param}'


def room_invite_param(invite_code):
    return f'room_{invite_code}'


def room_open_param(room_id):
    return f'roomid_{room_id}'


GROUP_LINK = 'delo'          # t.me/<bot>?startgroup=delo-<room id>: the picked group is linked to this company
GROUP_LINK_PARAM = re.compile(rf'{GROUP_LINK}-([0-9a-f]{{8}}(?:-[0-9a-f]{{4}}){{3}}-[0-9a-f]{{12}})')


def group_link_url(bot_username, room_id):
    """Telegram asks for a group, brings the bot there and says ``/start delo-<room id>`` in it; None without a bot.

    The id only names the company: who may link it decides ``application/room_group.py``."""
    param, bot = f'{GROUP_LINK}-{room_id}', (bot_username or '').lstrip('@')
    if not bot or not GROUP_LINK_PARAM.fullmatch(param):
        return None
    try:
        return f'https://t.me/{_bot_username(bot)}?startgroup={param}'
    except ValueError:
        return None


def room_url(bot_username, room_id):
    """Mini App link that opens one room (``startapp=roomid_<room id>``), or None."""
    try:
        return startapp_url(bot_username, room_open_param(room_id), short_name_from_env())
    except ValueError:
        return None
