#bot.py
import logging
import logging.handlers
import asyncio
import os
import sys
import subprocess
import time
from typing import Optional
from pathlib import Path
from datetime import datetime
from urllib.parse import urlsplit, urlunsplit

from telegram import Update
from telegram.ext import (
    Application, CommandHandler, MessageHandler,
    CallbackQueryHandler, ContextTypes, ConversationHandler,
    Defaults, filters
)
from telegram.constants import ParseMode
from telegram.error import BadRequest

# Модули приложения
from app_config import AppConfig
from state import BotState
from data_manager import DataManager
from handlers.poll_answer_handler import CustomPollAnswerHandler
from utils import escape_markdown_v2

# Менеджеры логики
from modules.category_manager import CategoryManager
from modules.score_manager import ScoreManager
from modules.photo_quiz_manager import PhotoQuizManager
from modules.bot_commands_setup import setup_bot_commands
from backup_manager import BackupManager

# Обработчики команд и колбэков
from handlers.quiz_manager import QuizManager
from handlers.rating_handlers import RatingHandlers
from handlers.config_handlers import ConfigHandlers
from handlers.daily_quiz_scheduler import DailyQuizScheduler
from handlers.wisdom_scheduler import WisdomScheduler
from handlers.common_handlers import CommonHandlers
from handlers.cleanup_handler import schedule_cleanup_job
from handlers.backup_handlers import BackupHandlers
from handlers.photo_quiz_handlers import PhotoQuizHandlers
from handlers.mafia_handlers import MafiaHandlers
from handlers.chat_availability_handlers import ChatAvailabilityHandlers
from datetime import timedelta

# Настройка логирования
# Сначала создаем временный уровень для инициализации
TEMP_LOG_LEVEL_STR = os.getenv("LOG_LEVEL", "INFO").upper()
LOG_LEVEL_MAP = {
    "DEBUG": logging.DEBUG, "INFO": logging.INFO,
    "WARNING": logging.WARNING, "ERROR": logging.ERROR,
    "CRITICAL": logging.CRITICAL
}
TEMP_LOG_LEVEL_DEFAULT = LOG_LEVEL_MAP.get(TEMP_LOG_LEVEL_STR, logging.INFO)

# Создаем папку logs если её нет
logs_dir = Path("logs")
logs_dir.mkdir(exist_ok=True)

# Создаем logger ДО его использования
logger = logging.getLogger(__name__)

# Используем простое имя файла для ежедневной ротации
log_filename = "bot.log"
log_filepath = logs_dir / log_filename

# Выводим информацию о файле лога
logger.info(f"📝 Логи сохраняются в: {log_filepath} (ежедневная ротация, хранение 7 дней)")
logging.basicConfig(
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
    level=TEMP_LOG_LEVEL_DEFAULT,
    handlers=[
        logging.handlers.TimedRotatingFileHandler(
            log_filepath,
            when='midnight',         # Ротация в полночь
            interval=1,              # Каждый день
            backupCount=7,           # Хранить последние 7 дней
            encoding='utf-8',
            utc=False                # Использовать локальное время
        ),
        logging.StreamHandler(sys.stdout)
    ]
)
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)
# On DEBUG the library writes every update whole: the words people say in a group must not stay in the log.
logging.getLogger("telegram").setLevel(logging.INFO)
logging.getLogger("apscheduler").setLevel(logging.INFO)


def mask_proxy_url(proxy_url: str) -> str:
    """Скрывает креды в URL прокси, чтобы не светить их в логах."""
    try:
        parts = urlsplit(proxy_url)
        if not parts.netloc:
            return proxy_url

        if "@" not in parts.netloc:
            return urlunsplit(parts)

        credentials, host = parts.netloc.rsplit("@", 1)
        masked_credentials = "***:***" if ":" in credentials else "***"
        return urlunsplit(parts._replace(netloc=f"{masked_credentials}@{host}"))
    except Exception:
        return "***"


def prepare_telegram_proxy(proxy_url: Optional[str]) -> Optional[str]:
    """Проверяет, что для выбранного типа прокси доступны нужные зависимости."""
    normalized_proxy_url = (proxy_url or "").strip()
    if not normalized_proxy_url:
        return None

    if normalized_proxy_url.lower().startswith("socks"):
        try:
            import socksio  # noqa: F401
        except ImportError as exc:
            raise RuntimeError(
                "TELEGRAM_PROXY_URL указывает на SOCKS-прокси, но пакет socksio не установлен. "
                "Установите зависимость `python-telegram-bot[socks]`."
            ) from exc

    return normalized_proxy_url


def update_logging_level(app_config):
    """Обновляет уровень логирования на основе конфигурации приложения"""
    new_level = LOG_LEVEL_MAP.get(app_config.log_level_str, logging.INFO)
    
    # Обновляем корневой логгер
    logging.getLogger().setLevel(new_level)
    
    # Обновляем основные логгеры приложения
    logging.getLogger("__main__").setLevel(new_level)
    logging.getLogger("app_config").setLevel(new_level)
    logging.getLogger("state").setLevel(new_level)
    logging.getLogger("data_manager").setLevel(new_level)
    logging.getLogger("handlers").setLevel(new_level)
    logging.getLogger("modules").setLevel(new_level)
    
    logger.info(f"🔧 Уровень логирования обновлен: {app_config.log_level_str} (режим: {app_config.debug_mode and 'TESTING' or 'PRODUCTION'})")

def _duplicate_check_disabled() -> bool:
    """Позволяет явно отключить проверку дублей (второй контур на том же хосте)."""
    return os.getenv("MQB_SKIP_DUPLICATE_KILL", "").strip().lower() in {"1", "true", "yes", "on"}


def _looks_like_bot(cmdline) -> bool:
    return any(str(arg).endswith("bot.py") for arg in (cmdline or []))


def _is_same_bot_script(cmdline) -> bool:
    """True только для процесса, запускающего ЭТОТ же файл bot.py.

    Сравниваются только абсолютные пути: относительный `bot.py` может указывать
    на другую копию проекта, поэтому такой процесс не завершается.
    """
    own_script = Path(__file__).resolve()
    for arg in cmdline or []:
        text = str(arg)
        if not text.endswith("bot.py"):
            continue
        candidate = Path(text)
        if not candidate.is_absolute():
            continue
        try:
            if candidate.resolve() == own_script:
                return True
        except OSError:
            continue
    return False


def _read_cmdline(pid: str) -> list:
    """Командная строка процесса из /proc (Linux) без внешних зависимостей."""
    try:
        raw = Path(f"/proc/{int(pid)}/cmdline").read_bytes()
    except (OSError, ValueError):
        return []
    return [part.decode("utf-8", "replace") for part in raw.split(b"\0") if part]


def check_and_kill_duplicate_bots() -> None:
    """Завершает дубли ЭТОГО же бота, не трогая другие копии проекта.

    Раньше завершались все процессы с `bot.py` в командной строке, поэтому
    dev-копия, песочница или чужой бот на том же хосте уничтожали друг друга.
    Теперь дубль — только процесс с тем же абсолютным путём к bot.py.
    Проверку можно отключить переменной окружения MQB_SKIP_DUPLICATE_KILL=1.
    """
    if _duplicate_check_disabled():
        logger.info("Проверка дублирующих процессов отключена (MQB_SKIP_DUPLICATE_KILL)")
        return

    try:
        current_pid = os.getpid()
        logger.info(f"Текущий PID бота: {current_pid}")
        duplicates: list = []
        foreign: list = []
        scanned_with_psutil = False

        try:
            import psutil
        except ImportError:
            logger.debug("psutil не установлен, используем системные команды")
        else:
            scanned_with_psutil = True
            for proc in psutil.process_iter(['pid', 'name', 'cmdline']):
                try:
                    cmdline = proc.info.get('cmdline') or []
                    pid = int(proc.info['pid'])
                    if pid == current_pid:
                        continue
                    if _is_same_bot_script(cmdline):
                        duplicates.append(str(pid))
                    elif _looks_like_bot(cmdline):
                        foreign.append(f"{pid} ({' '.join(str(a) for a in cmdline)})")
                except (psutil.NoSuchProcess, psutil.AccessDenied, TypeError, ValueError):
                    continue

            for pid in duplicates:
                try:
                    logger.info(f"Завершение дублирующего процесса: {pid}")
                    proc = psutil.Process(int(pid))
                    proc.terminate()
                    proc.wait(timeout=5)
                    logger.info(f"Процесс {pid} завершен")
                except psutil.TimeoutExpired:
                    logger.warning(f"Не удалось завершить процесс {pid} за отведенное время, принудительное завершение")
                    try:
                        proc.kill()
                    except Exception:
                        pass
                except (psutil.NoSuchProcess, psutil.AccessDenied) as e:
                    logger.warning(f"Не удалось завершить процесс {pid}: {e}")

        if not scanned_with_psutil and os.name != 'nt':
            try:
                subprocess.run(['which', 'pgrep'], capture_output=True, check=True, timeout=5)
                result = subprocess.run(
                    ['pgrep', '-f', 'python.*bot.py'],
                    capture_output=True,
                    text=True,
                    timeout=10
                )
                if result.returncode == 0:
                    for pid in [item for item in result.stdout.strip().split('\n') if item]:
                        if pid == str(current_pid):
                            continue
                        cmdline = _read_cmdline(pid)
                        if _is_same_bot_script(cmdline):
                            duplicates.append(pid)
                        elif _looks_like_bot(cmdline):
                            foreign.append(f"{pid} ({' '.join(cmdline)})")
            except (subprocess.CalledProcessError, FileNotFoundError):
                logger.warning("Команда 'pgrep' недоступна. Пропускаем проверку дублирующих процессов.")
                return

            for pid in duplicates:
                try:
                    logger.info(f"Завершение дублирующего процесса: {pid}")
                    subprocess.run(['kill', '-TERM', pid], timeout=5, capture_output=True)
                    time.sleep(2)
                    logger.info(f"Процесс {pid} завершен")
                except subprocess.TimeoutExpired:
                    logger.warning(f"Не удалось завершить процесс {pid} за отведенное время")
                except Exception as e:
                    logger.error(f"Ошибка при завершении процесса {pid}: {e}")

        if foreign:
            logger.warning(
                "Найдены другие экземпляры bot.py — они НЕ завершаются: " + "; ".join(foreign)
            )
        if duplicates:
            logger.warning(f"Завершено дублирующих процессов: {len(duplicates)}")
        else:
            logger.info("Дублирующие процессы бота не найдены")

    except subprocess.TimeoutExpired:
        logger.warning("Таймаут при проверке дублирующих процессов")
    except Exception as e:
        logger.error(f"Ошибка при проверке дублирующих процессов: {e}")


async def autosave_messages_callback(context: ContextTypes.DEFAULT_TYPE) -> None:
    """Периодическое автосохранение сообщений для удаления"""
    try:
        data_manager = context.bot_data.get('data_manager')
        if data_manager:
            data_manager.save_messages_to_delete()
            logger.info("💾 Периодическое автосохранение сообщений для удаления выполнено")
        else:
            logger.warning("⚠️ data_manager не найден в bot_data для автосохранения")
    except Exception as e:
        logger.error(f"❌ Ошибка периодического автосохранения: {e}")


def schedule_autosave_job(job_queue, data_manager) -> None:
    """Планирует периодическое автосохранение сообщений для удаления"""
    try:
        job_name = "autosave_messages_to_delete"

        # Удаляем старую задачу если есть
        existing_jobs = job_queue.get_jobs_by_name(job_name)
        for job in existing_jobs:
            job.schedule_removal()

        # Создаем новую задачу
        job_queue.run_repeating(
            autosave_messages_callback,
            interval=timedelta(minutes=15),
            first=timedelta(minutes=15),
            name=job_name
        )
        logger.info("📅 Запланировано периодическое автосохранение сообщений (каждые 15 минут)")
    except Exception as e:
        logger.error(f"❌ Ошибка планирования автосохранения: {e}")


async def save_state_on_shutdown(application: Application) -> None:
    """Сохранение состояния при остановке бота"""
    try:
        data_manager = application.bot_data.get('data_manager')
        if data_manager:
            data_manager.save_messages_to_delete()
            logger.info("💾 Сообщения для удаления сохранены при shutdown")
        else:
            logger.warning("⚠️ data_manager не найден в bot_data при shutdown")
    except Exception as e:
        logger.error(f"❌ Ошибка сохранения при shutdown: {e}")


def configure_room_code_secret(bot_token: str) -> None:
    """Key invite codes as the Mini App does, so /delo finds a code issued in the app.

    The app keys a short code with MQB_ROOM_CODE_SECRET, or else with its MINI_APP_BOT_TOKEN. The bot must
    carry the same secret; without it every code from the app is «Код не подходит».
    """
    from application import room_limits

    room_limits.configure_code_secret(os.getenv('MINI_APP_BOT_TOKEN') or bot_token)
    if len((os.getenv('MQB_ROOM_CODE_SECRET') or '').strip()) < 32:
        logger.warning('MQB_ROOM_CODE_SECRET не задан: /delo найдёт код из приложения, только если и приложение '
                       'работает без него на том же токене бота')


async def main() -> None:
    """Main entry point for the Morning Quiz Bot"""
    logger.info("Запуск бота...")
    
    # Создаем PID файл для мониторинга статуса бота
    pid_file = Path("bot.pid")
    try:
        with open(pid_file, 'w') as f:
            f.write(str(os.getpid()))
        logger.info(f"📝 PID файл создан: {pid_file.absolute()} (PID: {os.getpid()})")
    except Exception as e:
        logger.warning(f"Не удалось создать PID файл: {e}")
    
    application_instance: Optional[Application] = None # Переименовано для ясности
    data_manager_instance: Optional[DataManager] = None
    postgres_database_instance = None
    photo_quiz_manager = None

    try:
        logger.debug("Загрузка конфигурации из AppConfig...")
        app_config = AppConfig()
        from storage.startup import require_postgres_backend
        require_postgres_backend(app_config.storage_backend)
        if not app_config.bot_token:
            logger.critical("Токен бота не найден. Укажите BOT_TOKEN в .env или конфигурации.")
            return
        configure_room_code_secret(app_config.bot_token)
        # Конфигурация валидна: только теперь разбираемся с дублирующими процессами
        check_and_kill_duplicate_bots()
        logger.debug(f"AppConfig инициализирован. Режим отладки: {app_config.debug_mode}")
        
        # Обновляем уровень логирования на основе конфигурации
        update_logging_level(app_config)

        bot_state = BotState(app_config=app_config)
        data_manager = DataManager(state=bot_state, app_config=app_config)
        if app_config.storage_backend == "postgres":
            from storage.database import Database, DatabaseSettings
            from storage.runtime import PostgresRuntimeStorage

            postgres_database_instance = Database(DatabaseSettings.from_env())
            await postgres_database_instance.check_connection()
            from storage.startup import require_current_schema
            await require_current_schema(postgres_database_instance)
            postgres_storage = PostgresRuntimeStorage(postgres_database_instance)
            data_manager.attach_postgres_storage(postgres_storage)

            await data_manager.load_questions_async()
            active_quizzes = await postgres_storage.load_into_state(bot_state)
            data_manager.set_postgres_active_quizzes_cache(active_quizzes)
            logger.info(
                "PostgreSQL state загружен: %s чатов, %s участников, %s активных игр",
                len(bot_state.chat_settings),
                sum(len(users) for users in bot_state.user_scores.values()),
                len(active_quizzes),
            )
        else:
            data_manager.load_all_data()
        data_manager_instance = data_manager
        
        # Передаем data_manager в BotState для автоматического сохранения
        bot_state.data_manager = data_manager

        category_manager = CategoryManager(state=bot_state, app_config=app_config, data_manager=data_manager)
        # Добавляем category_manager в data_manager для доступа при завершении работы
        data_manager.category_manager = category_manager
        score_manager = ScoreManager(app_config=app_config, state=bot_state, data_manager=data_manager)
        
        # Инициализируем PhotoQuizManager
        photo_quiz_manager = PhotoQuizManager(data_manager=data_manager, score_manager=score_manager)
        
        # Инициализируем BackupManager
        backup_manager = BackupManager(project_root=Path.cwd())

        persistence_path = os.path.join(app_config.data_dir, app_config.persistence_file_name)
        from modules.telegram_persistence import build_telegram_persistence
        persistence = build_telegram_persistence(persistence_path, postgres=bool(data_manager.postgres_storage))
        defaults = Defaults(parse_mode=ParseMode.MARKDOWN_V2)

        # HTTPXRequest с таймаутами под RU→EU маршруты (СПб → Amsterdam Telegram DC)
        # С 30.12.2025 маршрутизация стала критически медленной для send_poll()
        # send_poll() обработка: +8-15с + Peak нагрузка: +3-7с = нужны 60с таймауты
        from telegram.request import HTTPXRequest

        request_kwargs = dict(
            read_timeout=60.0,       # Восстановлено: критично для send_poll() при RU→EU маршрутизации
            write_timeout=45.0,      # Восстановлено: для больших запросов (polls с опциями)
            connect_timeout=20.0,    # Восстановлено: подключение через VPN/прокси может быть медленным
            pool_timeout=30.0,       # Восстановлено: ожидание свободного соединения из пула
            media_write_timeout=60.0,  # Для отправки медиа файлов (фото-викторины)
            connection_pool_size=256   # v22.6 default - большой пул для параллельных запросов и фоновых задач
        )

        telegram_proxy_url = prepare_telegram_proxy(app_config.telegram_proxy_url)
        if telegram_proxy_url:
            request_kwargs["proxy"] = telegram_proxy_url
            logger.info(
                "🌐 Для Telegram Bot API включен proxy: %s",
                mask_proxy_url(telegram_proxy_url),
            )

        request = HTTPXRequest(**request_kwargs)
        # PTB использует отдельный request-клиент для getUpdates. Если не задать его явно,
        # polling может ходить в Telegram в обход прокси и "молчать", пока обычные API-вызовы работают.
        get_updates_request = HTTPXRequest(**request_kwargs)
        
        application_builder = (
            Application.builder()
            .token(app_config.bot_token)
            .persistence(persistence)
            .defaults(defaults)
            .concurrent_updates(True)
            .request(request)
            .get_updates_request(get_updates_request)
        )
        application_instance = application_builder.build() # Присваиваем созданный application
        logger.info("Объект Application создан.")

        # Передаем application в BotState для автоматического сохранения
        bot_state.application = application_instance

        application_instance.bot_data['bot_state'] = bot_state
        application_instance.bot_data['app_config'] = app_config
        application_instance.bot_data['data_manager'] = data_manager
        from modules.telegram_menu import navigation_guard
        application_instance.add_handler(navigation_guard(), group=-90)
        if data_manager.postgres_storage:
            from handlers.moderation import moderation_handler
            application_instance.add_handler(moderation_handler(data_manager.postgres_storage.database), group=-100)
            # Groups the old bot still serves until the switch day: stay quiet there (storage/bot_handover.py).
            from handlers.handover_handlers import HandoverHandlers
            application_instance.add_handler(
                HandoverHandlers(data_manager.postgres_storage.database).get_handler(), group=-95)
        logger.debug(f"🔧 data_manager добавлен в application.bot_data: {data_manager}")
        logger.debug(f"🔧 Доступные ключи в bot_data: {list(application_instance.bot_data.keys())}")

        common_handlers_instance = CommonHandlers(app_config=app_config, category_manager=category_manager, bot_state=bot_state)
        quiz_manager = QuizManager(
            app_config=app_config, state=bot_state, category_manager=category_manager,
            score_manager=score_manager, data_manager=data_manager, application=application_instance
        )
        rating_handlers = RatingHandlers(app_config=app_config, score_manager=score_manager)
        config_handlers = ConfigHandlers(
            app_config=app_config, data_manager=data_manager,
            category_manager=category_manager, application=application_instance
        )
        poll_answer_handler_instance = CustomPollAnswerHandler(
            app_config=app_config, state=bot_state, score_manager=score_manager,
            data_manager=data_manager, quiz_manager=quiz_manager
        )
        daily_quiz_scheduler = DailyQuizScheduler(
            app_config=app_config, state=bot_state, data_manager=data_manager,
            quiz_manager=quiz_manager, application=application_instance
        )
        if hasattr(config_handlers, 'set_daily_quiz_scheduler'):
            config_handlers.set_daily_quiz_scheduler(daily_quiz_scheduler)

        # Инициализируем WisdomScheduler
        wisdom_scheduler = WisdomScheduler(
            app_config=app_config, data_manager=data_manager, bot_state=bot_state, 
            application=application_instance, category_manager=category_manager
        )
        if hasattr(config_handlers, 'set_wisdom_scheduler'):
            config_handlers.set_wisdom_scheduler(wisdom_scheduler)

        # Инициализируем BackupHandlers
        backup_handlers = BackupHandlers(app_config=app_config, backup_manager=backup_manager)
        
        # Инициализируем PhotoQuizHandlers
        photo_quiz_handlers = PhotoQuizHandlers(photo_quiz_manager=photo_quiz_manager)
        mafia_handlers = MafiaHandlers(data_manager.postgres_storage.database) if data_manager.postgres_storage else None
        if mafia_handlers:
            application_instance.bot_data['game_runtime'] = mafia_handlers

        # ===== ПРОВЕРКА РЕЖИМА ТЕХНИЧЕСКОГО ОБСЛУЖИВАНИЯ =====
        if not data_manager.postgres_storage and data_manager.is_maintenance_mode():
            logger.info("🔧 Обнаружен режим технического обслуживания. Добавляем обработчики обслуживания.")
            # Добавляем обработчики обслуживания с высоким приоритетом
            maintenance_handlers = common_handlers_instance.get_maintenance_handlers()
            for handler in maintenance_handlers:
                application_instance.add_handler(handler)
            logger.info(f"✅ Добавлено {len(maintenance_handlers)} обработчиков режима обслуживания")
        else:
            logger.info("✅ Режим технического обслуживания не активен")

        logger.debug("Регистрация обработчиков PTB...")
        if data_manager.postgres_storage:
            # Before common handlers: '/start login_<token>' must not open the main menu.
            from handlers.account_login_handlers import AccountLoginHandlers
            application_instance.add_handlers(
                AccountLoginHandlers(data_manager.postgres_storage.database).get_handlers())
        application_instance.add_handlers(quiz_manager.get_handlers())
        application_instance.add_handlers(rating_handlers.get_handlers())
        application_instance.add_handlers(common_handlers_instance.get_handlers())
        application_instance.add_handlers(config_handlers.get_handlers())
        application_instance.add_handlers(backup_handlers.get_handlers())
        application_instance.add_handler(poll_answer_handler_instance.get_handler())
        
        # Добавляем обработчики фото-викторины
        application_instance.add_handlers(photo_quiz_handlers.get_handlers())
        if mafia_handlers:
            application_instance.add_handlers(mafia_handlers.get_handlers())
            from handlers.night_group_handlers import LISTENER_GROUP, NightGroupHandlers
            night_group = NightGroupHandlers(data_manager.postgres_storage.database)
            application_instance.add_handlers(night_group.get_handlers())
            application_instance.add_handler(night_group.get_listener(), group=LISTENER_GROUP)
            application_instance.add_handler(night_group.get_errand_link(), group=LISTENER_GROUP)
            application_instance.add_handler(night_group.get_group_link(), group=LISTENER_GROUP)
            from handlers.night_survey_handlers import NightSurveyHandlers
            night_survey = NightSurveyHandlers(data_manager.postgres_storage.database)
            application_instance.add_handlers(night_survey.get_handlers())
            application_instance.add_handler(night_survey.get_listener(), group=LISTENER_GROUP)
            from handlers.night_purchase_handlers import NightPurchaseHandlers
            night_purchase = NightPurchaseHandlers(data_manager.postgres_storage.database)
            application_instance.add_handlers(night_purchase.get_handlers())
        from handlers.farm_widget_handlers import FarmWidgetHandlers, farm_enabled
        farm_card = bool(data_manager.postgres_storage and farm_enabled())
        if farm_card:
            # /farm в личке: живая карточка фермы (виджет Bot API 10.4) поверх того же FarmService.
            application_instance.add_handlers(
                FarmWidgetHandlers(data_manager.postgres_storage.database).get_handlers())
        if data_manager.postgres_storage:
            # Group -1: служебные события чата не должны зависеть от остальных обработчиков.
            availability_handlers = ChatAvailabilityHandlers(data_manager.postgres_storage.database)
            application_instance.add_handlers(availability_handlers.get_handlers(), group=-1)

        # ===== ВОССТАНОВЛЕНИЕ АКТИВНЫХ ВИКТОРИН =====
        logger.info("🔄 Восстановление активных викторин после перезапуска...")
        try:
            # Очищаем устаревшие викторины
            data_manager.cleanup_stale_quizzes()

            # Восстанавливаем актуальные викторины
            if not data_manager.postgres_storage:
                await quiz_manager.restore_all_active_quizzes()

            # Настраиваем автоматическое сохранение викторин
            quiz_manager.schedule_quiz_auto_save()

            logger.info("✅ Система восстановления викторин инициализирована")

        except Exception as e:
            logger.error(f"❌ Ошибка при инициализации системы восстановления викторин: {e}", exc_info=True)

        # ===== ОЧИСТКА УВЕДОМЛЕНИЙ ОБ ОБСЛУЖИВАНИИ =====
        logger.info("🧹 Проверка необходимости очистки уведомлений об обслуживании...")
        try:
            # Создаем временный контекст для очистки
            temp_context = type('TempContext', (), {
                'bot_data': application_instance.bot_data,
                'application': application_instance
            })()

            await common_handlers_instance.cleanup_maintenance_notifications(temp_context)
            logger.info("✅ Проверка очистки уведомлений об обслуживании завершена")

        except Exception as e:
            logger.error(f"❌ Ошибка при очистке уведомлений об обслуживании: {e}", exc_info=True)

        async def error_handler(update: object, context: ContextTypes.DEFAULT_TYPE) -> None:
            from storage.admin_actions import BotAccessBlocked, AdminActions
            if isinstance(context.error, BotAccessBlocked):
                return
            logger.error("Исключение при обработке обновления:", exc_info=context.error)
            if isinstance(update, Update) and update.effective_chat:
                if data_manager.postgres_storage:
                    try:
                        if not await AdminActions(data_manager.postgres_storage.database).allowed(
                            update.effective_chat.id, update.effective_user.id if update.effective_user else None):
                            return
                    except Exception:
                        return
                from storage.settings import SettingsConflict
                error_message_user = escape_markdown_v2(
                    str(context.error) if isinstance(context.error, SettingsConflict) else
                    "Произошла внутренняя ошибка. Пожалуйста, сообщите разработчику, если проблема повторится."
                )
                try:
                    await context.bot.send_message(
                        chat_id=update.effective_chat.id, text=error_message_user,
                        parse_mode=ParseMode.MARKDOWN_V2, disable_web_page_preview=True
                    )
                except Exception as e_send_err_notify:
                    logger.error(f"Не удалось отправить уведомление об ошибке пользователю: {e_send_err_notify}")

        application_instance.add_error_handler(error_handler)
        logger.debug("Все обработчики PTB зарегистрированы.")

        application_instance.bot_data['daily_quiz_scheduler'] = daily_quiz_scheduler
        logger.info("Планировщик ежедневных викторин добавлен в bot_data")

        application_instance.bot_data['wisdom_scheduler'] = wisdom_scheduler
        logger.info("Планировщик мудрости дня добавлен в bot_data")

        from modules.telegram_api_ext import allowed_updates as telegram_allowed_updates, api_support
        logger.info("python-telegram-bot %(ptb)s: нативно Bot API %(ptb_bot_api)s, адаптер до %(target_bot_api)s", api_support())
        # Устанавливаем команды бота ДО запуска
        await setup_bot_commands(application_instance, app_config, farm=farm_card)

        # Инициализируем Application перед запуском
        await application_instance.initialize()
        if data_manager.postgres_storage:
            from telegram.ext import CallbackContext
            await quiz_manager.restore_all_active_quizzes()
            if mafia_handlers:
                mafia_handlers.install_notification_delivery(application_instance.job_queue)
                night_purchase.install(application_instance.job_queue)
        
        # Запускаем планировщики после инициализации
        if data_manager.postgres_storage:
            from modules.schedule_sync import ScheduleSync
            schedule_sync = ScheduleSync(data_manager.postgres_storage.database, app_config,
                                         daily_quiz_scheduler, wisdom_scheduler)
            data_manager.schedule_sync = schedule_sync
            application_instance.bot_data['schedule_sync'] = schedule_sync
            # Failed DB reads abort startup; individual bad schedules are retried.
            await schedule_sync.run_once()
            schedule_sync.install(application_instance.job_queue)
        else:
            await daily_quiz_scheduler.schedule_all_daily_quizzes_from_startup()
            wisdom_scheduler.schedule_all_wisdoms_from_startup()
        wisdom_scheduler.start()

        if application_instance.updater:
            logger.info(f"Запуск бота (polling) с уровнем логирования: {logging.getLevelName(logger.getEffectiveLevel())}")
            await application_instance.updater.start_polling(
                allowed_updates=telegram_allowed_updates(),  # PTB 10.0 types + Bot API 10.4 widget queries
                poll_interval=1.0,  # 1 секунда между запросами (снижает нагрузку на CPU)
                timeout=30,  # Long polling таймаут (30 секунд)
                drop_pending_updates=False  # Не пропускаем накопленные обновления
            )
            await application_instance.start()
            
            # Добавляем data_manager в bot_data после start() (на случай, если bot_data очищается)
            application_instance.bot_data['data_manager'] = data_manager
            logger.debug(f"🔧 data_manager добавлен в bot_data после start(): {data_manager}")
            logger.debug(f"🔧 Доступные ключи в bot_data после start(): {list(application_instance.bot_data.keys())}")
            
            schedule_cleanup_job(application_instance.job_queue, bot_state)
            schedule_autosave_job(application_instance.job_queue, data_manager)
            logger.info("Бот запущен и готов принимать обновления.")
            while application_instance.updater.running:
                await asyncio.sleep(1)
            logger.info("Updater остановлен (внутри main).")
        else:
            logger.error("Updater не был создан. Бот не может быть запущен.")
            return

    except (KeyboardInterrupt, SystemExit):
        logger.info("Программа прервана (KeyboardInterrupt/SystemExit в main).")
    except Exception as e:
        logger.critical(f"Критическая ошибка в функции main: {e}", exc_info=True)
    finally:
        logger.info("Блок finally в main() начал выполнение.")
        if photo_quiz_manager is not None:
            await photo_quiz_manager.shutdown()

        # Сохраняем состояние перед остановкой
        if application_instance:
            await save_state_on_shutdown(application_instance)

        if application_instance: # Используем application_instance
            if application_instance.updater and application_instance.updater.running:
                logger.info("Остановка Updater в main().finally...")
                await application_instance.updater.stop()
                logger.info("Updater остановлен в main().finally.")

            # Проверяем, запущен ли диспетчер более безопасным способом
            try:
                if hasattr(application_instance, 'running') and application_instance.running:
                    logger.info("Остановка Application в main().finally...")
                    await application_instance.stop()
                    logger.info("Application остановлен в main().finally.")
            except Exception as e:
                logger.warning(f"Ошибка при остановке Application: {e}")

            logger.info("Запуск Application.shutdown() в main().finally...")
            try:
                await application_instance.shutdown()
                logger.info("Application.shutdown() завершен в main().finally.")
            except Exception as e:
                logger.warning(f"Ошибка при shutdown Application: {e}")

            # Останавливаем планировщик мудрости дня
            if 'wisdom_scheduler' in application_instance.bot_data:
                try:
                    wisdom_scheduler = application_instance.bot_data['wisdom_scheduler']
                    wisdom_scheduler.shutdown()
                    logger.info("✅ Планировщик мудрости дня остановлен")
                except Exception as e:
                    logger.warning(f"❌ Ошибка при остановке планировщика мудрости дня: {e}")
        else:
            logger.warning("Экземпляр Application не был создан, пропуск шагов остановки PTB в main().finally.")

        if data_manager_instance:
            # Сохраняем активные викторины перед завершением работы
            logger.info("💾 Сохранение активных викторин перед завершением...")
            try:
                if hasattr(data_manager_instance, 'save_active_quizzes'):
                    data_manager_instance.save_active_quizzes()
                    logger.info("✅ Активные викторины сохранены перед завершением")
                else:
                    logger.warning("Метод save_active_quizzes не найден в data_manager")
            except Exception as e:
                logger.warning(f"❌ Ошибка при сохранении активных викторин: {e}")

            # Включаем режим обслуживания при остановке бота
            logger.info("🔧 Включение режима обслуживания при остановке бота...")
            try:
                if data_manager_instance.postgres_storage:
                    logger.info('PG shutdown preserves the explicit maintenance switch')
                elif hasattr(data_manager_instance, 'enable_maintenance_mode'):
                    data_manager_instance.enable_maintenance_mode("Остановка бота")
                    logger.info("✅ Режим обслуживания включен при остановке бота")
                else:
                    logger.warning("Метод enable_maintenance_mode не найден в data_manager")
            except Exception as e:
                logger.warning(f"❌ Ошибка при включении режима обслуживания: {e}")

            logger.info("Сохранение данных DataManager в main().finally...")
            data_manager_instance.save_all_data()
            await data_manager_instance.flush_postgres_writes()
            logger.info("Данные DataManager сохранены в main().finally.")
            
            # Сохраняем статистику категорий
            try:
                if hasattr(data_manager_instance, 'category_manager'):
                    logger.info("Сохранение статистики категорий в main().finally...")
                    data_manager_instance.category_manager.force_save_all_stats()
                    logger.info("Статистика категорий сохранена в main().finally.")
                else:
                    logger.debug("category_manager не доступен в data_manager")
            except Exception as e:
                logger.warning(f"Не удалось сохранить статистику категорий: {e}")

            await data_manager_instance.flush_postgres_writes()
        else:
            logger.warning("Экземпляр DataManager не был создан, пропуск сохранения данных в main().finally.")

        if postgres_database_instance:
            try:
                await postgres_database_instance.dispose()
                logger.info("PostgreSQL connection pool закрыт")
            except Exception as e:
                logger.warning(f"Ошибка закрытия PostgreSQL pool: {e}")
        
        # Удаляем PID файл при завершении
        pid_file = Path("bot.pid")
        try:
            if pid_file.exists():
                pid_file.unlink()
                logger.info(f"🗑️ PID файл удален: {pid_file.absolute()}")
        except Exception as e:
            logger.warning(f"Не удалось удалить PID файл: {e}")
        
        logger.info("Блок finally в main() завершил выполнение.")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except RuntimeError as e:
        if "Event loop is closed" in str(e): # Эта ошибка может возникать, если цикл закрывается где-то еще
            logger.info(f"Цикл событий asyncio уже закрыт: {e}")
        else: # Другие RuntimeErrors
            logger.critical(f"Необработанная RuntimeError на самом верхнем уровне: {e}", exc_info=True)
    except (KeyboardInterrupt, SystemExit):
        logger.info("Программа прервана (KeyboardInterrupt/SystemExit на уровне __main__).")
    finally:
        logger.info("Программа завершена (блок finally в __main__).")
