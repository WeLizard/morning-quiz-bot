"""Command menus per scope: a private chat, a group and a group admin each see only the commands that work there."""
from pathlib import Path
import re
from types import SimpleNamespace

from app_config import CommandConfig
from modules.bot_commands_setup import MENU_BUTTON_TEXT, command_menus

ROOT = Path(__file__).resolve().parents[1]
CONFIG = SimpleNamespace(commands=CommandConfig({}))
ADMIN_ONLY = {'adminsettings', 'chatcategories', 'chat_stats', 'reset_categories_stats', 'scheduler_status'}


def names(menu):
    return [command.command for command in menu]


def registered_commands():
    """Every command name a handler is registered for: literal names and CommandConfig attributes."""
    found = set()
    for path in [ROOT / 'bot.py', *(ROOT / 'handlers').glob('*.py')]:
        text = path.read_text(encoding='utf-8')
        found |= set(re.findall(r"CommandHandler\(\s*['\"](\w+)['\"]", text))
        for attr in re.findall(r"CommandHandler\(\s*self\.app_config\.commands\.(\w+)", text):
            found.add(getattr(CONFIG.commands, attr))
    return found


def test_scopes_split_private_group_and_admin_commands():
    menus = command_menus(CONFIG, farm=True)
    private, group, admins = (names(menus[k]) for k in ('private_chats', 'group_chats', 'chat_admins'))
    assert menus['default'] == menus['private_chats']
    assert 'farm' in private and 'farm' not in group, '/farm работает только в личке'
    assert 'mafia' in group and 'mafia' not in private, 'стол «Ночного города» собирается в группе'
    assert not ADMIN_ONLY & set(group), 'служебные команды обычным участникам группы не показываются'
    assert ADMIN_ONLY <= set(admins)
    assert admins[:len(group)] == group, 'админ видит всё, что видят участники, и служебные команды'
    for menu in menus.values():
        assert len(names(menu)) == len(set(names(menu))) <= 100
        assert all(1 <= len(c.description) <= 256 for c in menu)


def test_farm_command_follows_the_farm_flag():
    assert 'farm' not in names(command_menus(CONFIG, farm=False)['private_chats'])


def test_every_menu_command_has_a_handler():
    registered = registered_commands()
    for scope, menu in command_menus(CONFIG, farm=True).items():
        missing = set(names(menu)) - registered
        assert not missing, f'{scope}: в меню есть команды без обработчика: {missing}'


def test_menu_button_is_named_for_playing():
    assert MENU_BUTTON_TEXT == 'Играть'
