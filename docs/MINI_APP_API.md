# Mini App: отдельный пользовательский API

Исходный read-only этап MQB-001 проверен 2026-08-30. На 2026-09-01 подключены
экраны, временный HTTPS, прямые игровые проекции/ответы классики и фото, нативные
личные настройки и DB-backed лобби/действия мафии. Полный асинхронный цикл Mafia
ещё не готов. Основной путь Classic/Photo использует прямые игровые API и отдельный
экран подготовки: настройки Classic читаются из общей проекции чата, параметры Photo
выдаёт backend. Classic и Photo работают через прямые application API; MiniBridge,
синтетические PTB Updates и API транскрипта удалены.
[Игровые функции и оставшиеся сценарии](MINI_APP_GAMEPLAY.md).

## Граница сервисов

- `web.main` — прежняя локальная админка на 4184.
- `web.mini_app:create_app` — отдельное ASGI-приложение на 4185 в локальном тесте.
  Оно не импортирует админку, не монтирует её маршруты/статику и не читает `.env`.
- Общая PostgreSQL, отдельный `MINI_APP_DATABASE_URL`. В production нужны отдельные
  учётные данные БД и отдельный HTTPS origin. Этот перенос не выполнялся.
- По умолчанию игровые API фабрики read-only; вход пишет короткую сессию и
  при первом Telegram-входе создаёт User/Account/AccountIdentity. Явный
  `runtime_enabled=True` включает защищённые игровые команды Classic/Photo и Mafia;
  только dev/test фабрики пока включают игровые записи. Правка банка/системное
  администрирование не добавлены.

`GET /api/mini/config` отдаёт канонический каталог режимов `game_modes`:
стабильный `id`, название, состояние (`available`, `development` или
`coming_soon`), поддерживаемые интерфейсы и подтверждённые возможности. Главная
Mini App строит список режимов по этому manifest; `coming_soon` не имеет команды
запуска.

`GET /api/mini/photo/chats/{chat_id}/current` — read-only projection;
`POST .../sync` — авторизованное выполнение просроченных переходов и получение
обновлённой проекции. Чтение само по себе не меняет состояние игры.

Farm 0.2.0 подключается отдельно через `QW_FARM_ENABLED=1` только после
`qw_farm_010` и dev-приёмки. При выключенном флаге каталог оставляет Farm
незапускаемой. При включённом `/app/farm` и `/api/mini/farm/...` используют
существующие guest/Telegram cookie, общую PostgreSQL и moderation fence;
`identity=guest|telegram` обязателен при наличии обеих cookie. Монеты Farm
не связаны с баллами квиза. Состояние проверки и невыполненные ворота —
[MQB-007](tasks/MQB-007-farm-020-integration.md); наличие маршрутов само по себе
не означает принятую PG/Telegram-интеграцию.

### Игровые маршруты

- `/api/mini/classic/chats/{chat_id}/...`: защищённые start/sync/answer/stop;
  команды применяют общие Classic application services и idempotency `command_id`.
- `/api/mini/photo/chats/{chat_id}/...`: защищённые setup/start/sync/answer/stop
  и выдача изображения текущей сессии; переходы дедлайнов выполняются через POST
  `/sync`, а изображение не раскрывает путь или ответ до проверки.
- `/api/mini/mafia/...`: состояние и команды проходят через общий Mafia application
  service; роли и действия проецируются с учётом участника.
- Legacy `/api/mini/runtime`, `/actions` и `/media` больше не существуют. Bot и Mini App
  не обмениваются фальшивыми Telegram-сообщениями; оба используют общее состояние PG.

Повтор команды с тем же `command_id` возвращает её сохранённый результат; клиент
сохраняет ID при сетевой неопределённости. Telegram-уведомления о переходах доставляет
durable outbox, а не HTTP-запрос Mini App.
[Целевая архитектура приложения и адаптеров](decisions/ADR-010-application-core-and-adapters.md).

«Ночной город» использует тот же принцип: `MafiaApplicationService` выполняет команды,
дедлайны и безопасные проекции, а HTTP и Telegram только проверяют вход и
отображают результат. Тайные действия Telegram выполняются в личной карточке.

## Dev-срез: Classic в самостоятельной комнате

`GET /api/guest/rooms/{room_id}/classic/current` возвращает `{current: ...}`:
текущий вопрос, собственный принятый ответ и очки участников этой партии.
Только активные участники комнаты имеют доступ; будущие ответы не раскрываются.
Сервер применяет истёкшие переходы при чтении и независимым game-worker по `game_id`.

Команды требуют гостевую HttpOnly cookie, Origin, `X-Guest-CSRF: 1` и
`Idempotency-Key` (8–64 разрешённых символов):

- `POST .../classic/start`: `{count, open_seconds, interval_seconds}`, только владелец;
  1–50 вопросов, 5–600 секунд ответа, 0–600 секунд интервала. Вопросы выбирает сервер
  из PostgreSQL. Повтор привязан к исходным параметрам до случайного выбора и к партии.
- `POST .../classic/answer`: `{game_id, round_id, selected_option}`, один неизменяемый
  ответ Account на вопрос. Общая revision не препятствует ответу другого игрока.
  `accepted_answer` в ответе показывает именно отправленный вопрос и собственный
  результат даже если другой участник или worker уже открыли следующий вопрос.
- `POST .../classic/stop`: `{game_id, expected_revision}`, только владелец.

Правила переходов и арифметика совпадают с Telegram Classic. Очки этого среза
хранятся в `GamePlayer` и `classic_account_answers`; они не начисляются в исторические
Telegram `ChatMember`/global scores и не объединяются с ними без решения о связывании.
Room-команды и дедлайны не создают Telegram Users/Chats или notification outbox.

Новые старты по умолчанию отключены (`create_app(room_classic_enabled=False)`);
чтение, ответы, остановка и worker существующих партий продолжают работать.
Защищённая loopback dev-factory допускает гостевой вход только при отдельном явном
`MQB_DEV_GUEST_ENABLED=1` для синтетического dev-игрока; Telegram whitelist сохраняется.
В этом контуре `MQB_ROOM_CLASSIC_ENABLED=1` разрешает новые старты. Реальный dev-player
остаётся private test при любых значениях этих флагов. Persistent dev ещё требует
аддитивной миграции `20261009_0024`; она применена к постоянной dev-БД 2026-10-09
после backup, чей список успешно проверен (`pg_restore -l`), но восстановление этого
архива не репетировалось. Это не является разрешением применять миграцию в production.
UI/браузер и настоящие Telegram WebView пока не прошли ручную приёмку.

## Dev-срез: личный Photo в самостоятельной комнате

`GET /api/guest/rooms/{room_id}/photo/setup` выдаёт серверные настройки и число
доступных проверенных изображений. `GET .../photo/current` возвращает
`{current, occupied}` и применяет просроченные переходы. Владелец комнаты может
начать свою личную серию; только её creator Account получает вопрос, feedback,
результаты, изображение и отвечает. Другой активный участник получает
`{current: null, occupied: true}` во время серии. Участник вне комнаты получает 404.
Это ограниченный личный сценарий; групповая политика Photo (`AUD-019`) не выбрана.

Команды используют ту же гостевую cookie, Origin, `X-Guest-CSRF: 1` и
`Idempotency-Key`, что Room Classic:

- `POST .../photo/start`: `{question_count, open_seconds, hints_enabled}`,
  только owner; 1–10 картинок, 5–600 секунд, bool подсказок. Сервер по умолчанию
  предлагает 3 картинки/60 секунд/подсказки. Если доступных картинок меньше числа
  вопросов, действующие Photo-правила допускают повтор изображения.
- `POST .../photo/answer`: `{game_id, round_id, answer}`, только creator;
  неправильные попытки, почти правильный ответ, подсказки и начисление используют
  те же доменные правила и арифметику, что Telegram Photo.
- `POST .../photo/stop`: `{game_id, expected_revision}`, только owner своей серии.
- `GET .../photo/current/image?game_id=...&round_id=...`: cookie-авторизация,
  активная комната/creator/точная текущая партия и вопрос, проверка SHA-256 при
  наличии подписи в каталоге (legacy-совместимость общих Photo-правил);
  закрытый, чужой или заменённый вопрос — 404. Ответ `no-store` с нейтральным
  `filename="photo.webp"`, без ответа или имени файла каталога в URL/headers.

Квитанция start проверяется до случайного выбора и замещения серии; ответ/stop
привязаны к actor/room/game и откатываются вместе с квитанцией при отказе.
Очки личной серии сохраняются в `Game.state`, без Telegram Users/Chats,
`PollAnswer`, исторических/global баллов или notification outbox. Миграция этого
среза не нужна. Независимый worker выбирает Room Photo по `game_id`, а Telegram
Photo due/delivery исключают партии с `chat_id IS NULL`.

`create_app(room_photo_enabled=False)` по умолчанию запрещает новые старты;
продолжение существующих серий работает при выключенном флаге start. В защищённой
loopback dev-factory нужны отдельные `MQB_DEV_GUEST_ENABLED=1` и
`MQB_ROOM_PHOTO_ENABLED=1`; реальный dev-player сохраняет private test whitelist.
Эти флаги добавлены в Compose с default `0`, постоянная конфигурация не включалась.
Все guest application boundaries берут shared moderation fence до чтения/locks
Session/Account; Classic/Photo дополнительно проверяют Account после fence.
PG-проверка обоих порядков guest/admin подтверждает отсутствие прежней инверсии
locks и отказ 401 после блокировки/revision change до игровых мутаций.

Экран комнаты сохраняет черновик и фокус при подсказках, повторяет неопределённую
команду с тем же ID, предлагает retry каталога/изображения и отменяет polling и
ожидающие запросы при выходе. Ручная браузерная/Telegram WebView приёмка этого
среза ещё не выполнена; автоматические PG/ASGI/DOM-сценарии не заменяют её.

## Вход и сессия

Клиент отправляет `POST /api/mini/session`, JSON `{ "init_data": "..." }`, где
строка взята из `Telegram.WebApp.initData`. Отдельные `user_id`, `initDataUnsafe`,
cookie админки и query-параметр с токеном не принимаются.

Проверяется Telegram HMAC-SHA256: отсортированные декодированные поля, кроме
`hash`; если присутствует `signature`, она тоже входит в HMAC. Это не отдельный
алгоритм Ed25519 для третьих сторон. Время `auth_date` — не старше 5 минут,
допустимое опережение часов — 30 секунд. Нужна синхронизация серверных часов.
Дубликаты полей/JSON-ключей, повреждённое кодирование и неверный ID отклоняются.
Алгоритм сверён с [документацией Telegram](https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app).

После проверки подписи первый вход атомарно создаёт отсутствующий `User`, отдельный
`Account` и активную подтверждённую Telegram `AccountIdentity`. Предварительный
`/start` боту не требуется; Chat, Room и игровые данные этим входом не создаются.
В закрытом тестовом контуре allowlist проверяется до записей. Для существующего
игрока сохраняются Account ID, имя, профиль, очки и прогресс; вход дополняет только
отсутствующую связь. Гостевой аккаунт не объединяется и не перепривязывается.
Заблокированные/архивные User или Account, отозванная либо неподтверждённая identity
и несовпадение identity с `User.account_id` отклоняются. Та же связь проверяется
при каждом запросе и renew; её отзыв закрывает Mini App и Farm доступ. Параллельные
первые входы создают один профиль/аккаунт/identity; повтор initData остаётся 409.
Ответ содержит время истечения;
секрет выдаётся только в cookie:

```json
{
  "expires_in": 900,
  "expires_at": "<UTC ISO-8601>"
}
```

Сервер ставит same-origin cookie `mqb_mini` с флагами `HttpOnly`, `SameSite=Strict`,
`Path=/` и `Secure` при HTTPS. Клиент не может прочитать её и не хранит секрет в
URL, `localStorage` или `sessionStorage`. Cookie автоматически отправляется на
same-origin API; для изменяющих запросов клиент добавляет `X-Mini-CSRF: 1`, а сервер
сверяет точный `Origin`. Для совместимости внешние интеграции пока могут использовать
`Authorization: Bearer …`; этот путь не применяется приложением в браузере.
Сессия действует 30 дней, как у гостя, продлевается явной командой renew и сохраняется при рестарте (до 2026-12-26 — 15 минут:
телефон останавливает страницу свёрнутого приложения, и продлить её вовремя было некому).
В БД находятся только SHA-256 токена и fingerprint подписанного входа, не сырой
`initData`, не bot token и не plaintext bearer. Ответы имеют `Cache-Control: no-store`.
В PostgreSQL хранится только digest токена; сырой credential не попадает в тело ответа.
Bearer-путь оставлен для переходной совместимости, его отключение требует отдельной
миграции API-клиентов.

Один подписанный вход обменивается только один раз, в том числе при конкурентных
запросах. Повтор — 409, необходимо заново открыть Mini App и получить свежий
`initData`. Если ответ login потерян в сети, повтор не раскрывает прежний bearer.
До пяти входов за 15 минут на игрока, считая по времени входа; после достижения — 429. Отозванный вход
остаётся в БД до истечения срока для защиты от replay.

`DELETE /api/mini/session` отзывает текущую сессию. Каждый запрос перепроверяет
бан и revision пользователя; ban → unban не оживляет старую сессию. Смена
`MINI_APP_BOT_TOKEN` также инвалидирует прежние сессии этого сервиса.

## Явное связывание текущего аккаунта с Telegram

В dev и песочнице `mqb-rehearsal` из гостевого/парольного профиля внутри Telegram WebView можно запросить
серверную сводку связывания и отдельно подтвердить согласие. Нужны текущая cookie
`mqb_guest` и свежая подписанная `initData` в одном окне; перенос через одноразовую
ссылку между браузерами не реализован. После подтверждения `Account.id`, ферма,
комнаты, пароль, прогресс и гостевая сессия сохраняются. Следующий Telegram login
откроет тот же Account; само связывание не создаёт `mqb_mini` и не переключает UI.
Гостевой профиль дополнительно возвращает `telegram_user_id` либо `null`.
Первый запуск WebView без действующей сессии показывает явный выбор входа: до
Telegram provisioning клиент предлагает компактный первый старт с явной кнопкой
«Начать играть» и отдельным вариантом входа по существующему логину. При выборе
«Начать играть» `POST /api/mini/session` создаёт Telegram User/Account/identity
лишь если их ещё нет. Для уже известного Telegram игрока клиент сначала пробует
`POST /api/mini/session/resume` с его подписанной `init_data`: endpoint возобновляет
только уже существующую Telegram identity и не создаёт User или Account. Действующая
guest/password или Telegram cookie-сессия возобновляется как прежде.

При двух одновременных запусках Telegram второй `resume` может вернуть 409.
Клиент заново читает `GET /api/mini/me` без кэша. Если cookie ещё не пришла (401),
он повторяет чтение один раз через 120 мс. Восстановление после 409 требует совпадения
серверного `user_id` с ID текущего запуска. Права даёт только серверная сессия.
Повторного автоматического POST нет. При несовпадении профилей игрок видит экран входа.

Явный logout записывает клиентский marker, подавляющий автоматический bootstrap
новой Mini App и Farm-сессии; повторное открытие или Farm invite не авторизует
пользователя автоматически. Marker снимается только при ручном выборе входа
(например, «Начать играть» или вход по логину). После входа в гостевой/парольный
профиль с уже привязанной к тому же Account Telegram identity Farm invite не
показывает chooser профиля.

Preview не делает записей. Confirm перепроверяет ID из сводки, cookie ownership,
срок сессии, moderation revision, User и identity под operation fence,
`mini-login:<uid>` advisory lock и row locks. Повтор той же пары идемпотентен.
Чужой `User.account_id` или identity, отозванная/неподтверждённая identity,
другая Telegram связь текущего Account и несовместимый Alchemy progress дают
409 с `code=telegram_link_conflict`: нужна отдельная функция слияния, которая
пока не реализована. Даже пустой второй Account автоматически не переносится.
Все изменения откатываются при конфликте. Недоступный User/Account и закрытый
allowlist отклоняются; изменившаяся пара из preview даёт 409 `profile_changed`.

Alchemy остаётся одной строкой по Account; связывание дополняет только transitional
`user_id`. Offline discoveries не становятся verified, очки и receipts сохраняются,
старые открытия не получают повторные награды. Гостевой канал по-прежнему не
начисляет Telegram рейтинг; Telegram канал использует тот же прогресс. Для этого
пути новой миграции не требуется. Сброс пароля через Telegram ещё не реализован.
Telegram чтение и рейтинг соединяют прогресс через canonical `User.account_id`,
в том числе если строка создана гостем уже после связывания без transitional `user_id`.
Свежие тесты и пользовательская приёмка связывания в Telegram не проводились.

## Маршруты и разрешённые данные

| Маршрут | Результат и ограничение |
| --- | --- |
| `GET /`, `GET /healthz` | Описание API и проверка БД, без пользовательских данных |
| `POST /api/guest/start`, `GET /api/guest/me`, `POST /api/guest/resume`, `POST /api/guest/logout` | Гостевая identity с HttpOnly cookie и хэшированным session token |
| `POST /api/account/display-name?identity=guest\|telegram` | JSON `{display_name}`: имя Account, которое видят другие игроки (рейтинг, «Ночной город», комнаты), 1–40 символов после удаления управляющих символов и схлопывания пробелов. Origin + `X-Guest-CSRF: 1`, канал — `identity`. Возвращает `{account_id, display_name}`. Имя в чатах Telegram не меняется, следующий вход через Telegram выбранное имя не затирает. Заменил `POST /api/guest/profile` (2026-12-30) |
| `POST /api/guest/telegram-name` | JSON `{init_data}`: first_name + last_name только после HMAC и проверки срока 300 секунд; меняет имя лишь при текущем значении `Гость`, обрезает до 40 символов, возвращает гостевой профиль. Не создаёт Telegram identity/session и не меняет cookie или прогресс. UI ожидает импорт до открытия приглашённой фермы. Название существующей фермы — отдельное поле, меняется её настройками |
| `POST /api/account/address-form?identity=guest\|telegram` | JSON `{address_form: 'm'\|'f'\|'n'}`: форма обращения к игроку («он», «она», «не указывать»), одна настройка Account для всех игр и каналов (`accounts.address_form`, NULL = ещё не спрашивали, читается как `n`; пол из Telegram не угадывается). Канал выбирает `identity` (обязателен, если есть обе cookie), Origin + `X-Guest-CSRF: 1`. Возвращает `{account_id, address_form, address_form_chosen: true}`. Значение приходит в `/api/guest/me`, `/api/mini/me` и ответах фермы (`address_form`, `address_form_chosen`); `POST /api/account/register` принимает необязательный `address_form`. Формулировки выбирает `domain.address.g(form, м, ж, нейтр)` (Python) и `QWAddress.g` (`web/mini_client/address.js`, копия для фермы `qw_farm/static/address.js`; идентичность файлов проверяет `tests/test_address_form.py`). Бот: кнопка «Как к тебе обращаться» в главном меню |
| `POST /api/account/contrast-mode?identity=guest\|telegram` | JSON `{enabled: bool}`: «Контрастный режим» (доступность), одна настройка Account для хаба и всех игр (`accounts.contrast_mode`, по умолчанию `false`, миграция `20261023_0040`). Origin + `X-Guest-CSRF: 1`, канал — `identity`. Возвращает `{contrast_mode}`. Значение приходит в `/api/guest/me` (и других проекциях гостевого профиля) и `/api/mini/me` как `contrast_mode`; при слиянии аккаунтов сохраняется, если включено хотя бы у одного. Клиент: `QW.prefs.applyAccount(profile)` ставит `<html data-qw-contrast="1">`, контракт — `docs/design/UI_RULES.md` §16 |
| `GET /api/account/timezones` | Поддерживаемые сервером часовые пояса IANA в `{timezones}`. |
| `POST /api/account/timezone?identity=guest\|telegram` | JSON `{account_id, timezone: string\|null}`, `null` означает «Как на устройстве». Использует тот же вход и CSRF, что и форма обращения. ID открытого профиля защищает от сохранения после смены аккаунта. Возвращает `{account_id, timezone}`. Поле приходит в профиле и ответах фермы. При слиянии берётся зона основного аккаунта, а при её отсутствии — зона второго аккаунта. |
| `GET /api/account/problem-reports/meta` | Без авторизации: `{build, text_max: 2000, images_max: 3, image_bytes_max, image_side_max}`; `build` = штамп выкладки `build_info.json` (`scripts/stamp_build.py`), иначе `MQB_BUILD_COMMIT`, иначе `unknown` |
| `POST /api/account/problem-reports?identity=guest\|telegram` | JSON `{request_id (uuid), text (1..2000), context?, images?: [base64 JPEG/PNG/WebP, до 3]}`, тело до 6,5 МБ, Origin + `X-Guest-CSRF: 1`. Контекст — белый список ключей (path без query/hash), картинки пересобираются в JPEG ≤1600 px без EXIF и лежат в БД (`problem_report_images`). 201 `{report_id, number}`; повтор того же `request_id` — 200 с тем же id. Лимиты: 5/час и 20/сутки на аккаунт, 30/сутки на IP (HMAC-хеш) → 429 + `Retry-After`. 400 текст/JSON/base64, 413 размер/число картинок, 415 не картинка/анимация. Уведомление владельцу уходит через outbox, если задан `MQB_PROBLEM_REPORT_CHAT_ID`; просмотр — раздел «Отчёты» админки |
| `POST /api/account/problem-reports/errors?identity=guest|telegram` | Автоошибка клиента: JSON `{request_id, error: {type: error|unhandledrejection, message, source, line, column, stack}, breadcrumbs?: [{t, kind: tap|nav|tab|visibility|menu, target}], context?}`, тело до 16 КБ, Origin + `X-Guest-CSRF: 1`. Сервер повторно вычищает query/hash URL, поля initData, токены, e-mail, телефоны; шум (ResizeObserver, `Script error.` без источника, расширения браузера) — 202 без записи. Одинаковые ошибки (отпечаток sha256 от сообщения без длинных чисел, пути и строки) сливаются в одну строку `problem_reports` (`kind=auto_error`, `occurrences`, `affected_accounts`). 202 `{accepted, report_id, new}`. Лимиты по принятым вызовам (`problem_error_hits`): 30/час на аккаунт, 120/час на IP, 600/час всего → 429. Владельцу: сообщение о новой ошибке, «вернулась» (после `done`, не чаще раза в 6 ч) и вехи 10/100/1000 повторов. В контекст ручного отчёта можно положить `last_error` |
| `POST /api/account/telegram-link/preview` | JSON `{init_data}`; текущая guest/password cookie + HMAC Telegram, TTL 300 секунд, Origin + `X-Guest-CSRF: 1`. Без записей возвращает `{account_id, display_name, telegram_user_id, telegram_display_name, already_linked}`; проверяет возможность связать текущий Account |
| `POST /api/account/telegram-login/start` | Начинает вход через Telegram в браузере (Origin + `X-Guest-CSRF: 1`). Ставит HttpOnly cookie `mqb_tglogin` (путь `/api/account/telegram-login`, 10 мин). Возвращает `{link, expires_at, oidc?}`: `link` — `t.me/<бот>?start=login_…` для подтверждения в боте (`null`, если имя бота не задано), `oidc: {client_id, nonce}` — для окна Telegram, когда оно включено (по умолчанию; `MINI_APP_TELEGRAM_OIDC=0` выключает). [MINI_APP_BROWSER_LOGIN](MINI_APP_BROWSER_LOGIN.md) |
| `POST /api/account/telegram-login/oidc` | JSON `{id_token}` из окна Telegram (OpenID Connect), cookie `mqb_tglogin`, Origin + `X-Guest-CSRF: 1`. Сервер проверяет подпись по JWKS Telegram, `iss`, `aud` = ID бота, срок, `iat` ≤ 10 мин и `nonce` этого запроса, затем одобряет запрос. 200 `{status: 'approved'}`; 401 `telegram_token_invalid`; 409 `login_used` (запрос уже подтвердил другой Telegram); 410 `login_expired`/`login_cancelled`; 404, если окно выключено; 503, если ключи Telegram недоступны |
| `GET /api/account/telegram-login/status`, `POST …/complete` | Статус запроса (`pending`, `approved`, `cancelled`, `expired`, `consumed`) и завершение входа: JSON `{mode?: auto\|switch\|link}` открывает аккаунт этого Telegram (cookie `mqb_guest`) или возвращает `link_required`/`merge_required`. Правила — [ACCOUNT_LINKING_PLAN](tasks/ACCOUNT_LINKING_PLAN.md) |
| `POST /api/account/telegram-link/confirm` | JSON `{init_data, confirm: true, account_id, telegram_user_id}` из явного согласия с preview. Повторно проверяет владение и ID, атомарно добавляет verified Telegram identity и `User.account_id`, сохраняет текущий Account и данные. Возвращает `{linked: true, already_linked: true, profile, ...preview}`; одинаковая пара идемпотентна, Mini App session не создаётся |
| `POST /api/guest/rooms` | Создание приватной account-owned комнаты; owner берётся из сессии, UUID повтора возвращает ту же комнату |
| `GET /api/guest/rooms` | Только standalone-комнаты текущего Account |
| `GET /api/guest/rooms/{id}` | Своя комната; чужая комната скрывается ответом 404 |
| `POST /api/guest/rooms/{id}/leave` | Выход активного участника, кроме owner; JSON `{membership_version}` из проекции комнаты. Origin и guest CSRF обязательны. Чужая/неизвестная комната — 404, owner — 403, незавершённая Classic/Photo/Mafia (включая lobby) или устаревшая версия участия — 409. Повтор после выхода — `{left: false}` |
| `POST /api/guest/rooms/{id}/invites` | Только владелец задаёт срок 5 минут–30 дней и лимит 1–100; случайный код возвращается один раз, в PostgreSQL хранится только SHA-256 |
| `GET /api/guest/rooms/{id}/invites` | Только владелец; метаданные без кода, включая срок, использование и отзыв |
| `DELETE /api/guest/rooms/{id}/invites/{invite_id}` | Отзыв кода владельцем; повторный отзыв идемпотентен |
| `POST /api/guest/rooms/join` | Гостевой Account вступает по коду; квота блокируется транзакционно, повтор уже состоявшегося вступления не расходует использование |
| `POST /api/mini/session` | Обмен проверенного `initData` на короткую сессию |
| `POST /api/mini/session/resume` | Возобновление по подписанному `init_data` только для уже существующей Telegram identity; не создаёт User/Account/identity |
| `DELETE /api/mini/session` | Выход; никакие игровые записи не удаляются |
| `GET /api/mini/me` | Только свой ID, имя Account, точный счёт и число ответов. Как и гостевой профиль, отдаёт `rating_hidden` (игрок скрыл себя в рейтинге) и `bot_can_write`: `true` — последнее личное сообщение бота дошло, `false` — Telegram отказал (бот не открыт или остановлен), `null` — ещё не известно |
| `GET /api/mini/chats` | Своя история участия и собственные счётчики по чатам |
| `GET /api/account/rating` | Единое ядро рейтинга по аккаунтам для гостя, пароля и Telegram: `scope` (`global`, `room`, `chat`, `friends`, `farm`, `alchemy`), `period` (`all`, `month`, `week` — скользящие 30 и 7 суток), `game` (`all`, `classic`, `photo`), `room_id`/`chat_id`, `limit`≤50, `offset`. Строка — `{rank, display_name, score, is_me}`: ни Telegram username/ID, ни account_id. `me` — своё место даже у скрытого или безымянного гостя. Гость попадает в публичные разрезы только после выбора ника; `chat` требует членства в чате, `room` — членства в комнате |
| `POST /api/account/rating-visibility` | `{hidden: bool}`: «не показывать меня в рейтинге» (флаг аккаунта, действует во всех разрезах) |
| `GET /api/mini/chats/{id}/leaderboard` | Рейтинг доступного чата: место, имя, счёт и `is_me`, без чужих Telegram ID/профилей |
| `GET /api/mini/chats/{id}/games` | Тип игры, фаза, номер/число вопросов |
| `GET /api/mini/chats/{id}/details` | Общая проекция чата и настроек Classic; подготовка не читает Telegram callbacks |
| `POST /api/mini/classic/chats/{id}/start` | Старт с параметрами `SettingsService` выбранного чата |
| `GET /api/mini/classic/chats/{id}/current` | Текущий вопрос без спойлера из общего checkpoint |
| `POST /api/mini/classic/chats/{id}/sync` | Авторизованный переход просроченного вопроса и текущая проекция |
| `POST /api/mini/classic/chats/{id}/answer` | Идемпотентный ответ по общему ledger; очки клиент не задаёт |
| `GET /api/mini/photo/chats/{id}/setup` | Серверные параметры серии и число доступных загадок |
| `POST /api/mini/photo/chats/{id}/start` | Старт серии с параметрами, полученными из setup projection |
| `POST /api/mini/photo/chats/{id}/sync` | Авторизованный переход просроченной фото-загадки и текущая проекция |
| `GET /api/mini/photo/chats/{id}/current` | Текущий фото-вопрос и маска без ответа/пути файла |
| `GET /api/mini/photo/chats/{id}/current/image` | Защищённое изображение только владельца серии |
| `GET /api/mini/categories` | Имена доступных статических категорий без содержимого банка |
| `PUT /api/mini/chats/{id}/classic-settings` | Краткая форма личной классики через `SettingsService` |
| `PUT /api/mini/chats/{id}/preferences` | Полная форма настроек чата: классика, темы, ежедневный квиз, мудрость и автоудаление; revision обязателен. Личный чат — его владелец, группа — только подтверждённый администратор/создатель Telegram |
| `GET /api/mini/mafia/chats/{id}/lobby` | Общий стол без Telegram ID и скрытых ролей |
| `POST .../lobby/join`, `POST .../lobby/ready` | Вход и готовность с блокировкой строки/revision |
| `POST .../lobby/start` | Старт только ведущим после готовности минимум четырёх игроков |
| `GET /api/mini/mafia/chats/{id}/role` | Только собственная роль участника после старта |
| `GET /api/mini/mafia/chats/{id}/discussion` | До 50 последних сообщений участникам текущего стола; в закрытой фазе переписка только для чтения |
| `POST /api/mini/mafia/chats/{id}/discussion` | Сообщение участника в лобби/дневной фазе; обязательный `Idempotency-Key`, максимум 1000 символов |
| `POST .../action`, `POST .../vote` | Тайный ход/голос проверяется по `phase_revision`; независимые действия одной фазы не инвалидируют друг друга |
| `POST .../advance` | Переход ведущего проверяется по общей `revision`; смена фазы увеличивает также `phase_revision` |
| `POST .../restart` | Реванш тем же составом после завершения, только ведущим |

Для Mafia `lobby.revision` меняется при любом изменении состояния; `phase_revision`
служит fence только для тайного действия или голоса и меняется при переходе фазы.
Переходный API пока принимает поле `expected_revision` и для действий трактует его
как `phase_revision`; клиент должен отправлять соответствующее поле из проекции.
Повтор `command_id` возвращает результат только при полном совпадении игры,
участника, вида команды, версии и payload.
Обсуждение хранится как публичные события игры, не меняя фазу или ревизию;
Mini App выводит текст без интерпретации HTML.

Пагинация списков: `limit=1..50`, `offset=0..10000`, результат `items/has_more`.
Равные баллы дают одинаковое место, порядок стабилизирован ID. Заблокированные
профили исключаются из рейтинга API, поэтому он может отличаться от legacy-вывода.
ID и баллы передаются строками без потери точности.

`/chats` — **история**, а не доказательство текущего членства. Для группы поле
`membership_verified=false`. При выборе группового рейтинга/игры требуется:

1. Своя запись участия, известный group/supergroup, активный и незаблокированный чат.
2. Свежая проверка `getChatMember`: бот — администратор, пользователь — текущий
   участник (restricted разрешён только с `is_member=true`). Положительного кеша нет.
3. Повторная проверка пользовательской сессии и доступа к чату после сетевого ожидания.

Старая запись `ChatMember`, переданный клиентом ID или даже подписанное поле `chat`
не заменяют проверку. Метод Telegram гарантирован для чужих участников только
при админских правах бота. [Контракт Telegram](https://core.telegram.org/bots/api#getchatmember).
Ошибка/429/timeout проверки — 503, не разрешение доступа. Бюджет проверки — до
8 секунд, автоматических сетевых повторов нет. Личный чат доступен только владельцу.

Чужая персональная фото-серия скрыта даже от другого участника той же группы.
В ответ игры никогда не включаются вопросы, верные варианты, пояснения, подсказки,
пути медиа, чужие результаты и сырой checkpoint. Просмотр состояния сам по себе
не запускает jobs и не изменяет очки. Историческая неполная фаза помечается unavailable.

`GET /api/mini/chats/{id}/details` возвращает `can_edit=true` только владельцу личного
чата или подтверждённому Telegram-создателю/администратору группы. Групповые настройки
сохраняются через тот же revisioned `SettingsService`, что и настройки бота; обычные
участники видят только доступную им статистику и не могут менять параметры чата.

## Alchemy: подтверждённые экспедиции

После миграции `20261009_0025` доступны
`POST /api/{guest|mini}/alchemy/claim-stage` и гостевой `/alchemy/craft`.
Команда этапа принимает только `{command_id, stage_id, catalog_revision}`;
команда опыта — только `{command_id, ingredient_a, ingredient_b}`. JSON до 512
байт, неизвестные и дублирующиеся поля отклоняются. Cookie-записи требуют точный
Origin и `X-Guest-CSRF: 1` / `X-Mini-CSRF: 1`; гостевые craft/claim/sync также
требуют `X-Guest-Account` текущего аккаунта.
Telegram sync/craft/claim также требуют `X-Mini-User` — десятичную строку
`user_id` из исходного `/api/mini/me`. Сервер сверяет её с текущим User в той же
транзакции до записи: смена cookie в другой вкладке даёт 409 `profile_changed`,
а отсутствие заголовка — 422. GET `/api/mini/alchemy` тоже сверяет этот заголовок,
если он передан; старые карточки без заголовка сохраняют совместимость.
`POST /api/{guest|mini}/alchemy/riddle-key` (2026-12-10) принимает те же три поля,
что и команда этапа, и тратит один из трёх недельных ключей к текущей записке-загадке.
Ответ: `recipe: {key, a, b}` — один опыт из коллекции игрока на кратчайшем пути к
ответу, `final` — даёт ли он сам ответ, и `riddle_keys: {left, limit, renews_at}`.
Отказы без траты ключа: 409 `stage_not_current`, `riddle_solved`, `no_keys`,
`riddle_unreachable`, `catalog_changed`; 422 — у этапа нет загадки. Повтор того же
`command_id` возвращает ту же квитанцию. Пока показанный шаг не сделан, новый ключ
повторяет его без траты (`repeated: true`). Ключи обновляются в понедельник 00:00 по Москве
и не копятся; `riddle_keys` есть во всех ответах sync/craft/claim.
Авторизация, блокировка прогресса,
проверка условий и запись квитанции выполняются одной транзакцией под moderation
fence. Telegram `User` для гостя не создаётся.

Сервер проверяет все `goals` по `verified_discovered`, результаты `craft` по
каталожным рецептам из `verified_crafted` и наличие всех предыдущих этапов той же
кампании. Локальные `claims`, импортированные открытия, рецепты и счётчики не
подтверждают право на печать. `catalog_revision` — SHA-256 UTF-8 канонического
JSON всего `data.json`: сортировка ключей, разделители `,` и `:`, без ASCII escape.
Revision выдаёт сервер; клиент не должен подставлять старый хэш отчёта сборки.

Sync/craft/claim возвращают `catalog_revision`, `claims` (ID подтверждённых
этапов), `expedition_points` и `claim_receipts`. Квитанция содержит `stage_id`,
`campaign_id`, revision принятого каталога, snapshot `reward: {points, seal}` и
`claimed_at`. Очки экспедиций — сумма сохранённых snapshot; они не меняют
`User.global_score`, дневной лимит или исторический `points_total` Alchemy.
Claim также возвращает `command_id`, `stage_id`, `reward` и
`awarded_expedition_points`. Повтор того же ID и payload возвращает точный
сохранённый ответ, даже после изменения каталога; новая команда уже полученного
этапа возвращает нулевое начисление. Уникальность `(account_id, stage_id)` и
блокировка прогресса защищают параллельные запросы. ID команды глобален в своей
таблице; чужой аккаунт или иной payload с тем же ID получает конфликт.

Sync/craft/claim содержат массивы `verified_discovered` и `verified_crafted`.
Sync/craft также возвращают `crafted` и `attempts`, позволяя восстановить рецепты
после очистки локального cache. Пустой sync монотонно читает сохранённую коллекцию.
Гостевой GET `/api/guest/alchemy` возвращает ту же подробную проекцию. Исторический
GET `/api/mini/alchemy` сохраняет числовые `discovered`/`verified_discovered` для
карточки рейтинга; подробные поля проверки там — `verified_discovered_ids` и
`verified_crafted`. Гостевой craft подтверждает цепочку для экспедиций, но
`awarded=0`, без общего score и `AchievementGrant`; Telegram craft сохраняет
прежние проверенные рейтинговые награды.

Ошибки: 401 — сессия завершена/отозвана или профиль заблокирован; 403 — CSRF;
400 — структура команды; 413 — тело слишком большое; 415 — не JSON; 422 —
неизвестный рецепт/этап или отсутствие actor header. Конфликты 409 имеют `code`:
`profile_changed` (вкладка принадлежит другому игроку), `catalog_changed`, `stage_ineligible` или
`command_reused` (claim ID использован иначе). Не следует считать любой 409
сменой аккаунта. Ошибки транзакции не сохраняют частичную печать или квитанцию.

Миграция не повышает legacy/local claims до подтверждённых. Старый неподтверждённый
craft остаётся неизменяемой квитанцией; после законного получения ингредиентов
новый ID той же пары может подтвердить рецепт. Ограничение UNIQUE пары удалено;
повторы наград предотвращают серверные verified-наборы. Гостевой аккаунт после
утраты cookie всё ещё нельзя восстановить на другом устройстве без отдельного
linking/recovery flow. Миграция не применена к dev/production автоматически.

## HTTP и эксплуатационные ограничения

- Единственный явный origin; межсайтовые запросы запрещены, CORS не включён.
  Cookie админки и bearer Mini App не взаимозаменяемы.
- HTTPS обязателен; HTTP разрешён только при offline=true и loopback-клиенте.
  Offline не ослабляет подпись/сессию и **не** разрешает групповой доступ.
- Login: JSON до 20 КБ, initData до 16 КБ/32 полей. Ошибки не отражают credentials.
- На процесс: до 600 запросов/мин, на IP до 120 обычных запросов или 10 запросов
  к session/мин. Память ограничена общим лимитом. Это не распределённая защита:
  перед публикацией нужны ingress-лимиты, таймауты и согласованный proxy trust.
- Чтения используют согласованный read-only PostgreSQL snapshot. Запрос,
  начавшийся до блокировки, может успеть завершиться; новый запрос её увидит.
- Таблица сессий очищается от истёкших строк при последующих входах. Баллы,
  ответы, игры и журнал администратора этой очисткой не затрагиваются.

Для отдельной роли Mini App нужны CONNECT/USAGE соответствующей БД/схемы,
SELECT на `users`, `chats`, `chat_members`, `quiz_sessions`, а также
SELECT/INSERT/UPDATE/DELETE на `mini_app_sessions`. Первый Telegram-вход также требует
INSERT и UPDATE `account_id` на `users`, SELECT/INSERT на `accounts` и
`account_identities`, USAGE на sequence `account_identities.id`; row locks требуют
соответствующие UPDATE-права. Гостевой вход и сохранение
«Алхимии» дополнительно требуют SELECT/INSERT/UPDATE на `accounts`,
`guest_sessions`, `alchemy_progress`, `alchemy_craft_commands`,
`alchemy_stage_claims`, `alchemy_claim_commands`; выход отзывает строку
в `guest_sessions`. Импортная Telegram-синхронизация «Алхимии» не меняет рейтинг.
Только проверенная craft-команда обновляет `users.global_score` и пишет достижения,
поэтому ей нужны соответствующие права на `users` и `achievement_grants`.
Конкретные GRANT для production-роли нужно проверить
перед запуском: отдельной роли в репозитории пока нет. Миграции запускает
владелец схемы, не публичный сервис. В dev используется роль `mqb_dev` на
55433. Pytest работает в отдельной базе `morning_quiz_test` того же контейнера.

После восстановления production backup нужно отозвать восстановленные Mini App
сессии (`revoked=true`), чтобы не оживить ранее завершённый вход. Это отдельный
шаг будущего runbook, не удаление истории игроков. Не включать транспортный debug
и логирование request body/Authorization без удаления секретов.

## Локальный запуск (PowerShell)

```powershell
Set-Location 'C:\Users\Lizard\Projects\morning-quiz-bot'
# .venv-local уже подготовлена через Initialize-LocalEnvironment.ps1
pwsh -NoProfile -File .\scripts\Start-LocalMiniApp.ps1
```

Открыть `http://127.0.0.1:4185/app`: подключённый интерфейс с профилем,
достижениями, чатами, рейтингами, расписаниями и состояниями обоих игровых режимов.
Отдельная `web.dev_mini_app:create_dev_app` добавляет явный вход фиксированного
synthetic-игрока, только при dev-БД на 55433 и synthetic signing key. Публичная
`web.mini_app:create_app` этого входа не содержит. Скрипт создаёт демо-участника
без сброса уже накопленного прогресса. Настоящие Telegram-запросы отсутствуют.

Параметр `Start-LocalMiniApp.ps1 -PlayerId <ID>` выбирает существующего игрока
в dev-БД; UI явно обозначает локальный просмотр. Это не доказательство Telegram
идентичности. Параметр задаётся оператором, а не браузером; synthetic membership
по-прежнему действует только для фиксированного демо-игрока/чата.

Общий `Test-LocalMilestone.ps1` пересоздаёт только логическую БД тестов;
постоянная `morning_quiz_dev` отделена. Полная проверка и обычный pytest работают отдельно,
не затрагивая dev-прогресс; два UI можно оставить открытыми.

## Telegram-интерфейс и ограниченный HTTPS-тест

При открытии `/app` оболочка сообщает Telegram о готовности до запуска основного
скрипта. Если через 9 секунд загрузка ещё не дошла до проверки профиля, игрок
может повторить запуск вручную. Файлы «Ночного города» загружаются при входе
в игру. Если файл не скачался, повторная попытка использует уже загруженные
файлы и сохраняет приглашение. Возврат в Telegram не переоткрывает текущий стол.

Проверка 2026-12-26 на локальном стенде включала пропавший `app.js`, повторный
вход после 409, сбой загрузки сценария дела и возврат из фона. Telegram WebView
имитировали в Chromium. Связь конкретного iPhone по LTE эта проверка не охватывает.

`GET /api/mini/config` возвращает только публичные параметры интерфейса:
`bot_username`, `game_location=telegram-chat`, `offline`, `private_test`.
Username задаётся серверной настройкой `MiniAppSettings.bot_username`;
test launcher получает его проверенным `getMe`. Секретов в этом ответе нет.

`/app/telegram-ui.js` обрабатывает тему, viewport, safe areas, BackButton,
SettingsButton, HapticFeedback и явный запрос fullscreen. LocalStorage содержит
только тему/выбор виброотклика; токен авторизации хранится в HttpOnly cookie.
При наличии
Telegram initData вход выполняется автоматически с прежними HMAC/TTL-проверками.

`create_app(..., allowed_user_ids={...})` дополнительно ограничивает вход и
каждый авторизованный запрос. По умолчанию дополнительного списка нет;
ограниченный test launcher всегда задаёт одного пользователя и запрещает группы.
Это не заменяет подпись или проверки доступа к данным.

`scripts/Start-LocalTelegramMiniApp.ps1` подготовлен для отдельного HTTPS теста
с разрешённым test bot. Upstream слушает 127.0.0.1:4187, доверяет forwarded headers
только loopback; содержит публичную фабрику, а не dev-login/админку. Сам launcher
не публикует ingress. После разрешения 2026-08-31 отдельный Quick Tunnel подключён
только на 4187, proxy/Host/origin проверены внешними запросами.
[Текущая ссылка и остановка](TELEGRAM_MINI_APP_TEST.md). Preview 4185 публиковать нельзя.

Новые контрактные проверки: [test_telegram_menu.py](../tests/test_telegram_menu.py).
Регрессия 2026-09-01: **420 passed, 1 skipped, 0 failed**; JS **11/11**.
Локальная компоновка проверена на 390 px, но Telegram-device приёмка не проводилась.
Остаток работ: [MQB-003](tasks/MQB-003-telegram-experience.md).

## Проверка и следующие этапы

**318 passed** (306 regression + 12 acceptance), 0 failed/0 skipped, 2026-08-30.
JUnit: `.local/acceptance/mini-regression.xml`, `mini-acceptance.xml`.

- [65 новых контрактных проверок](../tests/test_mini_app.py): HMAC, повреждённый
  ввод, TTL/replay/конкуренция, logout/restart, ban/unban, чужие чаты, отсутствие
  админки/спойлеров, ошибки Telegram/БД и лимиты.
- [Заполненная миграция и dump/restore](../tests/test_local_acceptance.py):
  revision `20260830_0006` создаёт только новую таблицу; все прежние строки
  сравниваются целиком. Dump/restore включает и новую сессию.
- Реальный HTTP loopback smoke: login → профиль со счётом 12.000 → собственная
  история → запрет offline-группы/админских маршрутов → logout → 401.
- До/после миграции и HTTP-проверки совпал SHA-256 снимка всех прежних
  операционных таблиц. Production, исходные JSON и резервный архив не использовались.

Экраны подключены 2026-08-31, см. [DEV_FEATURES.md](DEV_FEATURES.md).
Остаются live-проверка отдельного тестового бота,
HTTPS/domain, реальные роли БД/ingress и Telegram Desktop/Android/iOS.
`MINI_APP_URL` добавляет приватную WebApp-кнопку только после явной настройки
публичного HTTPS URL; по умолчанию пуст. Ни публикация, ни меню рабочего бота,
ни самостоятельная игра не включались скрыто.
