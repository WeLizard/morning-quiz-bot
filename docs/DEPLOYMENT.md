# Развёртывание Morning Quiz Bot

Документ описывает реальную схему проекта: локальный dev-контур и production на
сервере. Боевая выкладка перехода на PostgreSQL — в
[tasks/MQB-007](tasks/MQB-007-production-cutover-runbook.md), здесь — общая
эксплуатация.

## Где что живёт

| | Dev-контур | Production |
|---|---|---|
| Каталог | `C:\Users\Lizard\Projects\morning-quiz-bot` | `/home/lizard/morning-quiz-bot` = `\\192.168.0.33\FullDisk\home\lizard\morning-quiz-bot` |
| Пользователь | Windows-сессия | `lizard` |
| Python | 3.13 | 3.13 (`venv/` в каталоге проекта) |
| Хранилище | PostgreSQL (`morning_quiz_dev`, порт 55433) + JSON как вход миграции | JSON (до cutover), PostgreSQL (после) |
| Запуск | вручную | systemd: `quiz-bot`, `quiz-bot-web`, `maintenance-fallback` |

Сервер: `ssh serverold` (192.168.0.33). Внешний адрес — 185.237.236.5 за NAT.

## Требования

- Python 3.13 (в проекте используются возможности f-string из 3.12+).
- PostgreSQL 17 — проще всего контейнером (`docker compose --profile postgres`).
- Docker 20.10+ (на сервере есть), nginx для веб-панели и Mini App.
- Для БД-тестов дополнительно `pg_dump`/`createdb`/`psql` на хосте (иначе часть
  тестов пропускается).

## Локальный запуск

```powershell
cd C:\Users\Lizard\Projects\morning-quiz-bot
python -m venv .venv-local
.\.venv-local\Scripts\pip install -r requirements.txt

# PostgreSQL
docker compose --profile postgres up -d postgres

# .env рядом с проектом: BOT_TOKEN, STORAGE_BACKEND, DATABASE_URL, ...
$env:STORAGE_BACKEND = 'postgres'
$env:DATABASE_URL = 'postgresql+asyncpg://morning_quiz:ПАРОЛЬ@127.0.0.1:5432/morning_quiz'
python -m alembic upgrade head
python -m alembic current          # ожидаем единственный head

# данные: либо импорт боевого снимка, либо дев-сид
python -m storage.json_importer --dry-run
python -m storage.json_importer --report migration-reports\postgres-import.json

python bot.py                      # бот (в PG-режиме JSON не пишется)
python web/run_web.py              # админка на 0.0.0.0:8000
```

Тесты:

```powershell
python -m pytest -q                                    # без БД: часть тестов пропускается
.\scripts\Test-LocalMilestone.ps1                      # полный гейт в тестовом контейнере
```

Полный гейт — `Test-LocalMilestone.ps1`: он пересоздаёт `morning_quiz_test` и задаёт
тестам все адреса БД. PG-тесты с хоста запускаются так же, как в CI
(`.github/workflows/ci.yml`): три адреса совпадают, иначе тесты Ночного дела
пропускаются или падают на защите.

```powershell
$url = 'postgresql+asyncpg://mqb_dev:local-development-only@127.0.0.1:55433/morning_quiz_test'
$env:TEST_DATABASE_URL = $url
$env:NIGHT_CASE_TEST_DATABASE_URL = $url
$env:MQB_CI_POSTGRES_SERVICE = '1'
$env:DATABASE_URL = $url; python -m alembic upgrade head   # БД тестов тоже нужно мигрировать
python -m pytest -q tests/test_night_case_ai_wiring_postgres.py
```

## Production

### Переменные окружения

`.env` в корне проекта, в git не попадает. Минимум для бота:

```
BOT_TOKEN=...
MODE=production
LOG_LEVEL=INFO
STORAGE_BACKEND=postgres
DATABASE_URL=postgresql+asyncpg://morning_quiz:ПАРОЛЬ@127.0.0.1:5432/morning_quiz
POSTGRES_DB=morning_quiz
POSTGRES_USER=morning_quiz
POSTGRES_PASSWORD=ПАРОЛЬ
POSTGRES_PORT=5432
TELEGRAM_PROXY_URL=socks5://127.0.0.1:9050     # на сервере Telegram доступен только через прокси
```

Для панели администратора дополнительно: `ADMIN_ACCESS_TOKEN` (32–512 символов,
иначе закрытые маршруты отдают 503), `ADMIN_ALLOWED_HOSTS`, `PHOTO_IMAGES_DIR`.
Для Mini App: `MINI_APP_DATABASE_URL`, `MINI_APP_BOT_TOKEN` (токен того же бота),
`MINI_APP_ORIGIN` (точный HTTPS-origin), `MINI_APP_URL`, `MINI_APP_BOT_USERNAME`.

### Хранилище и миграции

```bash
cd /home/lizard/morning-quiz-bot
docker compose --profile postgres up -d postgres
until docker inspect --format '{{.State.Health.Status}}' morning-quiz-postgres | grep -q healthy; do sleep 3; done
./venv/bin/python -m alembic upgrade head
./venv/bin/python -m alembic current
```

Порт публикуется только на `127.0.0.1` — база не торчит в сеть.

### Сервисы

```bash
sudo systemctl status quiz-bot quiz-bot-web
sudo systemctl restart quiz-bot quiz-bot-web
sudo journalctl -u quiz-bot -n 100 --no-pager
tail -f logs/bot.log                # файловый лог с суточной ротацией
systemctl show quiz-bot -p NRestarts
```

Юниты запускают `venv/bin/python bot.py` и `venv/bin/python web/run_web.py` из
`/home/lizard/morning-quiz-bot`; `maintenance-fallback.service` показывает
заглушку, пока бот перезапускается (переключение — через `bot_control.sh`).
Веб-панель слушает `0.0.0.0:8000`, наружу её отдаёт nginx на порту `8888`
(`nginx-quiz-web-8888.conf`).

### Обновление кода

Рабочая копия на сервере содержит локальные артефакты, которых нет в git:
`.env`, `data/`, `logs/`, `backups/`, `*.service`, `nginx*.conf`, `bot_control.sh`,
`menu.sh`, `run_bot.bat` и **симлинки** `bot_control.sh`, `menu.sh`,
`maintenance_fallback.py` → `sys/`. Поэтому обновление — чистый клон с переносом
локального, а не `git pull` на месте:

```bash
sudo systemctl stop quiz-bot quiz-bot-web
sudo -u lizard git clone https://github.com/WeLizard/morning-quiz-bot.git /home/lizard/mqb-new
cd /home/lizard/mqb-new
cp /home/lizard/morning-quiz-bot/.env .
cp -a /home/lizard/morning-quiz-bot/{data,logs,backups} .
for f in bot_control.sh menu.sh maintenance_fallback.py; do ln -sf "sys/$f" "$f"; done
cp -a /home/lizard/morning-quiz-bot/{nginx.conf,nginx-quiz-web-8888.conf,*.service} .
python3.13 -m venv venv && ./venv/bin/pip install -r requirements.txt
mv /home/lizard/morning-quiz-bot /home/lizard/morning-quiz-bot.before-update
mv /home/lizard/mqb-new /home/lizard/morning-quiz-bot
sudo systemctl start quiz-bot quiz-bot-web
```

Никогда не выполнять на сервере `git clean -xfd` или `git checkout .`: они
уничтожат `.env`, данные и системные файлы.

### Docker-путь

`docker-compose.yml` поднимает `postgres` (профиль `postgres`) и `quiz-bot`
(образ из `Dockerfile`, Python 3.11-slim, healthcheck по процессу бота).
Важно: **код копируется в образ при сборке**, bind-mount'ятся только `data/` и
`config/`, поэтому после правок кода нужен `docker compose build quiz-bot`;
простого обновления файлов в каталоге недостаточно.

## Mini App

Mini App — отдельный ASGI-сервис (`web/mini_app.py`), его нельзя монтировать в
админку. Публичный запуск:

```bash
MINI_APP_ORIGIN=https://<домен> MINI_APP_URL=https://<домен>/app \
MINI_APP_BOT_TOKEN=<токен бота> MINI_APP_BOT_USERNAME=<bot_username> \
MINI_APP_DATABASE_URL=postgresql+asyncpg://... \
./venv/bin/python -m uvicorn web.mini_app:create_app --factory --host 127.0.0.1 --port 8081
```

Требования Telegram:

- адрес только **HTTPS на 443** с валидным сертификатом; самоподписанный клиент
  не примет, нестандартный порт не поддерживается;
- `MINI_APP_ORIGIN` должен точно совпадать с адресом, по которому открывают
  страницу (схема + хост + порт), иначе сервис отвечает 400;
- вход только по подписанному `initData`; пользователь обязан существовать в БД;
- кнопка меню ставится либо в BotFather, либо через Bot API:
  `setChatMenuButton` с `{"type":"web_app","web_app":{"url":"https://<домен>/app"}}`;
- для тестового контура удобно `MINI_APP_OFFLINE=1`: отключается проверка
  членства в чате (групповые чаты при этом недоступны), криптографическая
  проверка `initData` остаётся.

### Отчёты о проблемах

Игроки отправляют отчёты из меню ⚙ (`POST /api/account/problem-reports`); они лежат в
`problem_reports` / `problem_report_images` (миграция 0033, скриншоты — JPEG в БД) и видны в
админке в разделе «Отчёты». Шаг выкатки должен выставлять для `mqb-mini-app`:

- версия сборки, которую клиент показывает в отчёте, — **штамп выкладки**: последним шагом каждой
  выкладки запусти `python scripts/stamp_build.py --remote <host>:<каталог приложения>`.
  Скрипт перечисляет рабочие файлы на сервере (код сервисов, статика, миграции, мини-игры,
  `requirements.txt`), сверяет их с текущим HEAD без учёта переводов строк и пишет `build_info.json`
  в корень приложения. `build` = короткий HEAD, с суффиксом `-dirty`, если сервер расходится с
  коммитом: файл изменён (`changed_files`), лишний и не игнорируется git (`extra_files`) или
  закоммиченного файла нет (`missing_files`). Игнорируемые git файлы (арт Ночного города, сборка
  Алхимии, локальные секреты) только считаются в `ignored_files`. Чистый штамп без `-dirty` —
  признак того, что песочница ровно равна коммиту.
  Сервис читает файл при каждом запросе (кэш по mtime), перезапуск не нужен. Переменная
  `MQB_BUILD_COMMIT` — только запасной вариант, когда файла нет (например, Docker); при наличии
  файла она не действует;
- `MQB_PROBLEM_REPORT_CHAT_ID=621817842` — чат владельца для уведомления (бот доставляет его
  через outbox, kinds `problem_report.text` и `problem_report.images`). Без переменной отчёты
  сохраняются, но уведомление не ставится.

Лимиты: 5 отчётов в час и 20 в сутки на аккаунт, 30 в сутки на IP (за nginx uvicorn должен
идти с `--proxy-headers --forwarded-allow-ips=127.0.0.1`, иначе все IP совпадут).

### Политика конфиденциальности

Страница `/app/privacy` (шаблон `web/mini_client/privacy.html`, стили `privacy.css`) отдаётся тем же
сервисом `mqb-mini-app` без базы данных. Путь лежит под `/app`, потому что nginx песочницы пропускает к
сервису только `/app`, `/api/...` и `/healthz`. Ссылка в хабе: ⚙ → «Политика конфиденциальности».
Оператора и контакт страница берёт из окружения сервиса (на песочнице — `/etc/mqb/mini-app.env`), в git
их нет:

- `MQB_PRIVACY_OPERATOR` — кто отвечает за данные;
- `MQB_PRIVACY_CONTACT` — Telegram `@имя`, e-mail или `https://`-ссылка, становится ссылкой.

Без оператора на странице виден заполнитель «будет указан»; без контакта вместо строки «Связаться»
стоит «Написать можно прямо из приложения: ⚙ → «Сообщить о проблеме»». На песочнице с 2026-12-09 задано `MQB_PRIVACY_OPERATOR=разработчик QuizzyWizzy`,
контакт не задан. После правки переменных перезапусти
`mqb-mini-app`. Текст политики меняется в шаблоне; дата редакции стоит в его начале. Сроки и потоки
данных в тексте сверены с кодом 2026-12-09 — при изменении хранения (новые таблицы с личными данными,
сроки сессий, отправка во внешние сервисы) поправь и политику.

Один IP может обслуживать несколько приложений: на 443 ставится nginx-прокси и
разводит запросы по именам (SNI). Бесплатные имена вида
`<любой-префикс>.185-237-236-5.sslip.io` резолвятся на этот IP без регистрации;
DuckDNS даёт имя поприятнее. Сертификаты — Let's Encrypt (`certbot --nginx`),
для проверки нужен проброшенный 80 (HTTP-01) либо TLS-ALPN на 443 (`acme.sh`).

Статическая мини-игра «Алхимия» отдаётся тем же сервисом по `/app/alchemy`
(ветка `feature/alchemy-worlds`, в `main` пока не влита). Одиночным играм нужна
отдельная CSP с `'unsafe-inline'` — см.
[minigames/alchemia-1.0/INTEGRATION.md](../minigames/alchemia-1.0/INTEGRATION.md).

## «Ночной город» (недельное дело)

Дело работает в трёх процессах с одной базой:

- **mini app** (`mqb-mini-app`, uvicorn на `127.0.0.1:8081`) — экраны и команды игроков;
- **игровой воркер** (`mqb-game-worker`, `python -m scripts.run_game_worker` из каталога приложения) —
  дедлайны окон, слушания, развязка и, при `NIGHT_AI_NARRATION_WORKER=true`, рассказ ведущего;
- **бот** — доставляет из очереди `notification_outbox` напоминания в личку (`night_case.nudge`, со стартовым
  досье) и сводки в группу компании (`night_case.group`, команда `/delo`). Там же игроки партии «С ИИ» говорят с
  ведущим и героями (`/geroi`, ответ на сообщение; обращение «Доктор, …» бот слышит, только если он админ группы). Слова из
  группы разбирает игровой воркер, поэтому без него бот молчит. После развязки бот по одному задаёт игрокам вопросы о деле
  (`night_case.survey`, миграция 0059) и сам записывает ответы; владелец читает их в админке, «Отзывы о делах».

Без Telegram дело продолжается: воркер закрывает окна сам, а напоминания остаются в очереди.

### Переменные

Mini app и воркер читают одно и то же окружение (на песочнице — `/etc/mqb/mini-app.env`). Образец с пояснениями —
блок «Ночной город» в `env.example`.

| Переменная | Где | Что |
|---|---|---|
| `MQB_NIGHT_CASE_ENABLED` | mini app, воркер | включает дело; по умолчанию выключено |
| `MQB_NIGHT_CASE_STARTS_ENABLED` | mini app | `0` — идущие дела доигрываются, новые не начинаются |
| `MQB_NIGHT_CASE_CURSOR_SECRET` | mini app, воркер | не короче 32 знаков, постоянный: подписывает курсоры истории и проверку готовности |
| `MQB_NIGHT_CASE_CASE_HASHES` | mini app, воркер | SHA-256 содержимого разрешённых версий дела через запятую; без переменной — встроенная версия «Усадьбы» |
| `MQB_NIGHT_CASE_READINESS_URL` | mini app, воркер | `/healthz` mini app, который воркер спрашивает перед дедлайнами; по умолчанию `http://127.0.0.1:8081/healthz` |
| `MQB_NIGHT_CASE_DELIVERY_ENABLED` | бот | `0` — бот не отправляет напоминания и сводки, они ждут в очереди |
| `MQB_ROOM_CODE_SECRET` | mini app, бот | ключ коротких кодов приглашения; у бота должен быть тот же, иначе `/delo` отвечает «Код не подходит» |
| `GAME_WORKER_INTERVAL_SECONDS` | воркер | пауза между проходами, 0,25–30 с |
| `NIGHT_NARRATOR_*`, `NIGHT_AI_*` | mini app, воркер, админка | ведущий-ИИ, по умолчанию выключен: «Ведущий-ИИ» ниже |

Обычный `curl /healthz` отвечает 400 «Недопустимый адрес сервиса». Это не сбой: проверка готовности подписана
секретом курсоров, её делает только воркер.

### Ведущий-ИИ

Переменные нужны трём службам — `mqb-mini-app`, `mqb-game-worker` и `mqb-rehearsal-admin` — и должны совпадать. Поэтому они лежат в
одном файле `/etc/mqb/night-ai.env` (`0640 root:lizard`), а каждая служба читает его через drop-in
`/etc/systemd/system/<служба>.service.d/night-ai.conf`:

```ini
[Service]
EnvironmentFile=-/etc/mqb/night-ai.env
```

| Переменная | Что |
|---|---|
| `NIGHT_NARRATOR_ENABLED`, `NIGHT_NARRATOR_EXTERNAL_ALLOWED` | `true`: ведущий включён, серверу можно обращаться в облако |
| `NIGHT_AI_NARRATION_WORKER` | `true`: партии ставят задания, воркер их выполняет |
| `NIGHT_TALK_ENABLED` | `true`: живой разговор в «Гостиной» партий «С ИИ»; нужны миграции 0057 и 0058. С ним же воркер слушает группы компаний |
| `NIGHT_AI_MANIFEST_PATH` | полный путь к `config/night_ai_manifest.json`: разрешённые модели и компании |
| `NIGHT_AI_ENVIRONMENT_ID` | `mqb-rehearsal`, как в манифесте |
| `NIGHT_AI_DEPLOYMENT_ID` | одно и то же слово во всех трёх службах |
| `NIGHT_AI_MASTER_KEYS`, `NIGHT_AI_MASTER_ACTIVE_KEY_ID` | JSON `{"id": "base64 от 32 байт"}` и id действующего: ими шифруются ключи провайдеров в базе |
| `NIGHT_AI_RECEIPT_HMAC_KEY`, `NIGHT_AI_RECEIPT_HMAC_ACTIVE_KEY_ID` | то же для подписи квитанций |
| `NIGHT_AI_MANUAL_PRESETS` | провайдеры, у которых можно взять модель вне списка манифеста. Действует только для тех, чьё подключение есть в манифесте |

Файл с ключами не удаляй и не создавай заново: без прежнего `NIGHT_AI_MASTER_KEYS` сохранённые в базе ключи провайдеров не
расшифровать. Выключить ведущего — `NIGHT_NARRATOR_ENABLED=false` и перезапуск трёх служб: партии продолжатся на авторском тексте.

Сам ключ провайдера в файлы не пишется. Владелец вводит его в админке, раздел «Ведущий «Ночного города»»
(на песочнице — `https://quiz.mr-lizard.ru:8443/#night-ai`, только из домашней сети).

### Выкладка в песочницу

1. **Код:** `python scripts/deploy_rehearsal.py` (сначала `--dry-run`). Скрипт везёт файлы дела
   (`content/night_city/`) и схему дела вместе с кодом. При изменении Python перезапускает `mqb-mini-app`,
   `mqb-game-worker` и админку. Ставит штамп сборки и печатает команду отката.
   Для обновления хаба без перезапуска во время партии сначала проверь совместимость новых JS и CSS
   с прежним HTML. Обнови версии ссылок в HTML и выполни `python scripts/deploy_rehearsal.py --client-only --dry-run`.
   Повтори без `--dry-run`, если в плане только нужные файлы и нет перезапуска. Режим обновляет лишь
   существующие JS, CSS и HTML непосредственно в `web/mini_client/` песочницы. Он проверяет исходные файлы,
   заменяет каждый целиком и публикует HTML последним. Изменения других компонентов, удаления и миграции
   останавливают эту выкладку. Для отката запусти из того же коммита напечатанную команду
   `python scripts/deploy_rehearsal.py --restore-client backups/<архив>.tar.gz`. Она вернёт прежний
   HTML, выждет 65 секунд для кэша и восстановит скрипты, стили и исходный штамп. Проверь страницу и штамп.
2. **Арт** (`web/mini_client/night/`, вне git): `python scripts/sync_night_assets.py` (сначала `--dry-run`).
   Скрипт сверяет md5, копирует новые и изменённые файлы с архивом для отката и перезапускает mini app: тот
   читает список файлов арта при старте, и без перезапуска новая картинка отвечает 404. Файлы, которые есть
   только на сервере, скрипт не удаляет: на них могут ссылаться зарегистрированные версии дела.
3. **Миграции:** `deploy_rehearsal.py` останавливается, если в выкладке есть новая миграция. Выкладывай её с
   `--migrate`: скрипт сам снимает дамп БД песочницы в `backups/<выкладка>-db/before.dump`, копирует файлы и
   запускает `alembic upgrade head` с окружением служб до перезапуска. Если дамп или миграция не прошли, службы
   не перезапускаются, а скрипт печатает, как откатить файлы и БД. Вручную то же самое — дамп
   (`docker exec morning-quiz-postgres sh -c 'pg_dump -U $POSTGRES_USER -Fc morning_quiz_rehearsal' > before.dump`),
   затем из каталога песочницы
   `sudo bash -c 'set -a; . /etc/mqb/mini-app.env; set +a; venv/bin/python -m alembic upgrade head'`.
4. **Бот** (Docker, рабочий токен): `python scripts/deploy_rehearsal_bot.py` — только с «да» владельца на эту
   выкладку. Скрипт берёт окружение работающего контейнера и `MQB_ROOM_CODE_SECRET` из
   `/etc/mqb/mini-app.env`.

**Новая версия дела.** Регистрация неизменна по паре (`meta.id`, `meta.version`), поэтому:

1. Повысь `meta.version` в `content/night_city/<дело>.case.json`.
2. Собери пакет арта: `python scripts/art/night_city/build_world_pack.py --immutable-only --report-out <отчёт>`.
   Скрипт пишет `night/sealed/case-<hash>.json`.
   Если в новой версии сменился только текст, а картинки и подписи к ним те же, пакет не пересобирают:
   `python scripts/art/night_city/build_world_pack.py --rebind-from <полный хеш прошлой версии>` сверит все файлы по
   хешам и привяжет к новой версии прежний набор. Закрытый отчёт для этого не нужен.
3. Допиши хеш в `MQB_NIGHT_CASE_CASE_HASHES` до выкладки файла дела: сервисы не стартуют, если файл дела не
   совпадает ни с одним разрешённым хешем.
4. Выложи код и арт (шаги 1–2 выше).
5. Зарегистрируй версию: `scripts/register_night_case.py`; как запускать с окружением сервиса — в его docstring.
   Когда владелец принял тексты, той же командой с `--admission registered` версия получает этот допуск. Обратно он не снимается.
6. Перезапусти `mqb-mini-app` и `mqb-game-worker`.

**Проверка после выкладки:** службы `active`; в журналах нет ошибок; в приложении открывается «Ночной город».
В очереди `notification_outbox` записи `night_case.*` переходят в `delivered`.

Первая обкатка 2026-11-16 и её откат — в [ранбуке обкатки](tasks/night_city/NIGHT_CASE_REHEARSAL_RUNBOOK.md).
На прод — только с разрешения владельца.

### Копии базы и сторож

База песочницы — настоящие данные игроков. С 2026-12-23 на `serverold` в cron пользователя `lizard` стоят две задачи:

- `scripts/sandbox_backup.sh`, каждый день в 04:20 — дамп в `backups/daily/`. Хранятся 14 последних и 8 понедельничных
  (`backups/daily/weekly/`). Ручные копии в соседних папках скрипт не трогает.
- `scripts/sandbox_watch.py`, каждые 5 минут — сайт, сертификаты, службы, бот, возраст копии, место на диске. Пишет владельцу
  в Telegram только об изменениях: о поломке со второй проверки подряд и потом раз в день, и о том, что она прошла. Бот и чат —
  из `/home/lizard/watchdog/watchdog.env`. Если сервер не может узнать адрес по имени (DNS), это отдельное сообщение и только
  после получаса подряд; про сайт и сертификаты сторож тогда не судит. Сторож стоит на том же сервере: если выключится сам сервер, он промолчит.

Адреса по именам сервер спрашивает сразу у роутера (`192.168.0.1`) и у запасных `1.1.1.1` и `77.88.8.8` и берёт первый удачный ответ:
роутер временами молчит. Настройка — `/etc/systemd/resolved.conf.d/10-spare-dns.conf` (2026-12-31), проверить — `resolvectl dns`.
Откат: удалить этот файл и выполнить `sudo systemctl restart systemd-resolved`.

Копия лежит на том же диске, что и база. От поломки диска она не спасает.

Проверить копию восстановлением (нужен Docker на ПК; из Git Bash — с `MSYS_NO_PATHCONV=1`):
`python scripts/verify_rehearsal_backup.py --backup /home/lizard/mqb-rehearsal/backups/daily/<файл>.dump --report .local/restore.json`.
Проверено 2026-12-23: 86 таблиц, схема совпала с кодом.

Эти два файла не входят в набор `deploy_rehearsal.py`: после правки добавляй `--also scripts/sandbox_backup.sh --also scripts/sandbox_watch.py`.

Сертификаты `quiz.mr-lizard.ru` и `quizzywizzy.duckdns.org` продлевает `certbot.timer` через `/home/lizard/duckdns.sh`
(источник — `scripts/duckdns.sh`). Проверять продление надо так, как его запускает systemd, без `HOME`:
`sudo systemd-run --wait --pipe --collect certbot renew --dry-run`. Старый адрес `quizzywizzy.duckdns.org` не выключать: через
него подтверждается продление `quiz.mr-lizard.ru` (`/home/lizard/duckdns_alias.sh`), и в nginx на нём же стоят Библия и Aetherfiles. `bb.mr-lizard.ru` выпущен вручную и сам не продлится.

## Диагностика

- **Бот не стартует, `RuntimeError: Morning Quiz runtime requires STORAGE_BACKEND=postgres`** —
  основной entrypoint работает только на PostgreSQL; JSON допустим лишь как вход
  миграции.
- **`PostgreSQL schema revision mismatch`** — не накатаны миграции: `alembic upgrade head`.
- **Веб-панель не стартует** — проверь `STORAGE_BACKEND=postgres`, `DATABASE_URL`
  и миграции. JSON-режим теперь fail-closed и не обслуживает старые файловые API.
- **Порт занят** — `web/run_web.py` жёстко слушает `0.0.0.0:8000`; при конфликте
  запускать `uvicorn web.main:app --port <другой>`.
- **Второй экземпляр бота на хосте** — до фикса он убивал все процессы с `bot.py`
  в командной строке. Сейчас дубли определяются по совпадению пути; для второго
  контура использовать `MQB_SKIP_DUPLICATE_KILL=1` и контейнер с отдельным PID
  namespace.
- **`UnicodeDecodeError` или лишние байты при сборке утилит на Windows** — запускать
  Python с `PYTHONUTF8=1`; запись переводов строк в Windows даёт CRLF.
- **Прокси** — Telegram доступен только через `socks5://127.0.0.1:9050`; при
  запуске сервисов без `TELEGRAM_PROXY_URL` сетевые вызовы к Telegram будут
  падать таймаутом.
