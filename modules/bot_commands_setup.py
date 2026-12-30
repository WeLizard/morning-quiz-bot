"""
Модуль для установки команд бота в Telegram Bot API.
Отвечает за регистрацию всех команд бота для различных скоупов.
"""

import logging
import asyncio
from typing import TYPE_CHECKING

from telegram import (
    BotCommand,
    BotCommandScopeAllPrivateChats,
    BotCommandScopeAllGroupChats,
    BotCommandScopeAllChatAdministrators,
)
from telegram.error import TimedOut, NetworkError, TelegramError

if TYPE_CHECKING:
    from telegram.ext import Application
    from app_config import AppConfig

logger = logging.getLogger(__name__)


MENU_BUTTON_TEXT = 'Играть'


def command_menus(app_config: "AppConfig", farm: bool = False) -> dict:
    """Command lists per scope: what a player sees in a private chat, in a group, and as a group admin.

    Telegram picks the narrowest scope, so the admin list repeats the group one. Commands left out of a list
    still work; the menu only shows what makes sense there. ``/mafia`` needs a group; ``/farm`` is private-only
    and registered only with the farm enabled. Admin commands check chat-admin rights themselves.
    """
    c = app_config.commands
    private = [
        BotCommand(c.start, "🚀 Открыть QuizzyWizzy"),
        *([BotCommand("farm", "🌾 Карточка моей фермы")] if farm else []),
        BotCommand(c.quiz, "🏁 Викторина"),
        BotCommand("photo_quiz", "🖼️ Фото-загадки"),
        BotCommand(c.mystats, "📊 Моя статистика"),
        BotCommand(c.global_top, "🏆 Глобальный рейтинг"),
        BotCommand(c.categories, "📚 Категории вопросов"),
        BotCommand(c.admin_settings, "⚙️ Настройки викторины"),
        BotCommand(c.stop_quiz, "🛑 Остановить викторину"),
        BotCommand("paysupport", "⭐ Покупки и вопрос об оплате"),
        BotCommand(c.help, "ℹ️ Помощь"),
        BotCommand(c.cancel, "↩️ Отменить действие"),
    ]
    group = [
        BotCommand(c.quiz, "🏁 Викторина"),
        BotCommand("photo_quiz", "🖼️ Фото-загадки"),
        BotCommand("mafia", "🌒 Собрать стол «Ночного города»"),
        BotCommand("geroi", "🗣 Поговорить с героями дела"),
        BotCommand("delo", "🌒 Играть дело этой группой"),
        BotCommand(c.top, "🏆 Рейтинг чата"),
        BotCommand(c.global_top, "🏆 Глобальный рейтинг"),
        BotCommand(c.mystats, "📊 Моя статистика"),
        BotCommand(c.categories, "📚 Категории вопросов"),
        BotCommand(c.category_stats, "📊 Статистика категорий"),
        BotCommand(c.stop_quiz, "🛑 Остановить викторину"),
        BotCommand("stop_photo_quiz", "🛑 Остановить фото-загадки"),
        BotCommand(c.help, "ℹ️ Помощь"),
        BotCommand(c.cancel, "↩️ Отменить действие"),
    ]
    admins = group + [
        BotCommand(c.admin_settings, "⚙️ Настройки бота в чате"),
        BotCommand(c.chatcategories, "🎲 Очередь категорий с весами"),
        BotCommand(c.chat_stats, "📊 Статистика викторин чата"),
        BotCommand(c.reset_categories_stats, "🔄 Сброс статистики категорий"),
        BotCommand("scheduler_status", "📅 Статус расписания"),
    ]
    return {"default": private, "private_chats": private, "group_chats": group, "chat_admins": admins}


async def setup_bot_commands(application: "Application", app_config: "AppConfig", farm: bool = False) -> None:
    """
    Устанавливает команды бота для лички, групп и админов групп и кнопку Mini App.
    Должна вызываться после регистрации всех обработчиков, но до запуска бота.
    """
    menus = command_menus(app_config, farm)

    # Функция для установки команд с retry
    async def set_commands_with_retry(scope=None, scope_name="default", max_retries=3):
        bot_commands = menus[scope_name]
        """Устанавливает команды с повторными попытками при таймаутах"""
        for attempt in range(max_retries):
            try:
                if scope:
                    await application.bot.set_my_commands(bot_commands, scope=scope)
                else:
                    await application.bot.set_my_commands(bot_commands)
                return True
            except (TimedOut, NetworkError) as e:
                if attempt < max_retries - 1:
                    wait_time = (attempt + 1) * 2  # 2, 4, 6 секунд
                    logger.warning(
                        "Сбой при установке команд для scope=%s (попытка %s/%s), повтор через %sс: %r",
                        scope_name,
                        attempt + 1,
                        max_retries,
                        wait_time,
                        e,
                    )
                    await asyncio.sleep(wait_time)
                else:
                    logger.error(
                        "Не удалось установить команды для scope=%s после %s попыток: %r",
                        scope_name,
                        max_retries,
                        e,
                        exc_info=True,
                    )
                    return False
            except Exception as e:
                logger.error(
                    "Ошибка при установке команд для scope=%s: %r",
                    scope_name,
                    e,
                    exc_info=True,
                )
                return False
        return False
    
    try:
        from modules.mini_app_launch import configured_url
        try:
            mini_url = configured_url()
            if mini_url:
                from telegram import MenuButtonWebApp, WebAppInfo
                await application.bot.set_chat_menu_button(menu_button=MenuButtonWebApp(MENU_BUTTON_TEXT, WebAppInfo(mini_url)))
        except (ValueError, TelegramError):
            logger.warning('Mini App menu was not configured; classic commands remain available')
        scope_results = [
            await set_commands_with_retry(scope_name="default"),
            await set_commands_with_retry(
                scope=BotCommandScopeAllPrivateChats(),
                scope_name="private_chats",
            ),
            await set_commands_with_retry(
                scope=BotCommandScopeAllGroupChats(),
                scope_name="group_chats",
            ),
            await set_commands_with_retry(
                scope=BotCommandScopeAllChatAdministrators(),
                scope_name="chat_admins",
            ),
        ]
        successful_scopes = sum(1 for success in scope_results if success)
        if successful_scopes == len(scope_results):
            logger.info(
                "✅ Команды бота установлены: личка %s, группы %s, админы %s.",
                len(menus["private_chats"]), len(menus["group_chats"]), len(menus["chat_admins"]),
            )
        else:
            logger.warning(
                "⚠️ Команды бота установлены не для всех скоупов: %s/%s.",
                successful_scopes,
                len(scope_results),
            )
    except Exception as e_set_cmd:
        logger.error(f"❌ Не удалось установить команды бота: {e_set_cmd}", exc_info=True)
