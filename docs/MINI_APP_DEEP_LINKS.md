# Deep links Mini App

Ссылки открывают Mini App сразу на нужном экране. Формат — официальный механизм
Telegram:

```
https://t.me/<bot_username>?startapp=<param>
```

## Поддерживаемые параметры

| Параметр | Куда ведёт |
|---|---|
| `home` | главная (по умолчанию) |
| `chats` | список чатов |
| `rating` | рейтинг |
| `profile` | профиль |
| `achievements` | экран достижений |
| `history` | история игр и ответов |
| `chat_n<id>` | экран конкретного чата (`id` — модуль id группы) |
| `mafia_n<id>` | лобби мафии в группе (совместимость) |

Групповые ссылки несут модуль id: реальный id группы отрицательный, поэтому
`chat_n1002123346533` открывает чат `-1002123346533`.

## Как это работает в клиенте

`web/mini_client/app.js`:

- параметр берётся из `Telegram.WebApp.initDataUnsafe.start_param`, а если его
  нет — из `?tgWebAppStartParam=` в адресе страницы;
- список страниц ограничен белым списком `LAUNCH_PAGES`; неизвестный параметр
  молча приводит на главную, ошибок не возникает;
- если чат из ссылки недоступен (игрок вышел из чата или ссылка устарела),
  приложение **не подменяет чат молча**: показывает «Чат из ссылки недоступен» и
  работает с первым доступным чатом.

## Серверный помощник

```python
from modules.mini_app_launch import deep_link, direct_mafia_link, launch_button

deep_link('quizbot', 'achievements')            # https://t.me/quizbot?startapp=achievements
deep_link('quizbot', 'chat', -1002123346533)    # https://t.me/quizbot?startapp=chat_n1002123346533
direct_mafia_link('quizbot', -1002123346533)    # то же для мафии
launch_button('private')                        # inline-кнопка web_app, если задан MINI_APP_URL
```

`deep_link` возвращает `None`, если `MINI_APP_URL` не настроен, и поднимает
`ValueError` при неизвестной странице, неположительном id группы (ноль, плюс,
дробное, `bool`) или некорректном имени бота.

## Что нужно, чтобы ссылки работали

1. `MINI_APP_URL` — публичный HTTPS-адрес на порту 443 (проверяется
   `configured_url()`, локальные и приватные адреса отклоняются).
2. **Main Mini App, зарегистрированный в BotFather**: без него Telegram
   игнорирует `?startapp=` и просто открывает чат с ботом. Кнопка меню и
   inline-кнопки `web_app` работают и без регистрации Main Mini App.

## Зарегистрировано у пробного бота (2026-10-05)

Main Mini App оформлен в BotFather для `@Quizywizzy_bot`, поэтому `?startapp=`
теперь работает (до регистрации Telegram его игнорировал). Ссылки вида:

```
https://t.me/Quizywizzy_bot/play                      — главная
https://t.me/Quizywizzy_bot/play?startapp=achievements — экран достижений
https://t.me/Quizywizzy_bot/play?startapp=history      — история игр и ответов
https://t.me/Quizywizzy_bot/play?startapp=rating       — рейтинг
https://t.me/Quizywizzy_bot/play?startapp=profile      — профиль
https://t.me/Quizywizzy_bot/play?startapp=chats        — список чатов
https://t.me/Quizywizzy_bot/play?startapp=chat_n1002123346533  — конкретный чат (id группы без минуса)
https://t.me/Quizywizzy_bot/play?startapp=mafia_n1002123346533 — лобби мафии
```

Проверено снаружи: `https://t.me/Quizywizzy_bot/app` отдаёт страницу с кнопкой
**Open App** (`tg://resolve?domain=Quizywizzy_bot&appname=app`). Ссылка на чат
работает только у того, кто в этом чате состоит: иначе приложение честно скажет
«Чат из ссылки недоступен».

На боевом боте ту же регистрацию нужно сделать в момент выкладки.

Уточнение по короткому адресу: в BotFather у приложения имя `play`
(`WizzyPlayHub`), поэтому официальная ссылка — `t.me/Quizywizzy_bot/play`.
Вариант с `/app` Telegram тоже открывает, но правильнее использовать `/play`
(его же показывает BotFather в разделе Direct Links).

Адреса в BotFather (2026-12-09). У `@Quizywizzy_bot` в разделе Mini Apps три адреса:
кнопка меню, Main App и прямая ссылка `play`. Все три должны вести прямо на
`https://quiz.mr-lizard.ru/app`. До 2026-12-09 Main App и `play` вели на старый
`quizzywizzy.duckdns.org/app`, а тот перенаправляет на новый домен. С Bot API 10.2
у бота включено Same-Origin Restriction: страница с чужого домена не может вызывать
методы Telegram, поэтому Mini App открывался пустым (Telegram Web). Кнопку меню
можно прочитать через `getChatMenuButton`; Main App и `play` видны и меняются
только в BotFather.

Проверка всех настроек `@Quizywizzy_bot` в BotFather (2026-12-09), после правки адресов:

- Менять в BotFather бесполезно: список команд и подпись кнопки меню бот сам ставит
  при каждом запуске (`modules/bot_commands_setup.py`). С 2026-12-09 кнопка меню
  называется «Играть», а списков команд три: личка (с `/farm`, если ферма включена),
  участники группы (с `/mafia`) и админы группы (то же плюс служебные команды).
  Список личных чатов служит и списком по умолчанию. Тест — `tests/test_bot_command_menus.py`.
- В порядке: инлайн-режим и новые режимы (Guest, Guard, Secretary, Bot-to-bot,
  Threaded) выключены, группы разрешены, приватность в группах включена. Права
  администратора не запрашиваются (0/13): бот удаляет только свои сообщения, прав для
  этого не нужно. Same-Origin Restriction включено. Описание верно (63 темы, рецепт кофе);
  2026-12-09 в «Повадки» добавлена ферма: «🌾 Раздаёт фермы. Сам не пашет». Описание
  теперь ровно 512 знаков, это предел Telegram: новую строку можно добавить, только
  сократив старую. Описание бот не ставит, оно хранится только в Telegram.
- Экран загрузки Mini App (Main App → Launch Screen) пока по умолчанию. Цвета под хаб
  (`--qw-bg` из `web/shell/qw-tokens.css`): светлая тема — фон и шапка `#f3f4ef`, тёмная —
  `#101317`. Значок — SVG 512×512 с одним `<path>`; своего логотипа у хаба пока нет.
- Privacy Policy до 2026-12-09 была пустой, и действовала стандартная политика Telegram. Своя
  политика — `https://quiz.mr-lizard.ru/app/privacy` (настройка — `docs/DEPLOYMENT.md`, раздел
  «Политика конфиденциальности»). Ссылку в Bot Settings → Privacy Policy вписывает владелец проекта
  после того, как утвердит текст и на сервере заданы оператор и контакт. 2026-12-09 владелец отложил это
  до появления платных функций: пока поле пустое, страница доступна из меню ⚙ хаба.
- Login Widget (2026-12-09): переключён на OpenID Connect, старый виджет у бота выключен навсегда.
  Redirect URI — `https://quiz.mr-lizard.ru/app`, Trusted Origin — `https://quiz.mr-lizard.ru`,
  подпись RS256. Это вход через окно Telegram в обычном браузере:
  [MINI_APP_BROWSER_LOGIN](MINI_APP_BROWSER_LOGIN.md).
- Пусто: Payments и Stars, Serverless и Games не используются.
- `@MorningQuizBot` — нынешний боевой бот: классический квиз без Mini App, кнопка меню — команды.
  Боевым станет `@Quizywizzy_bot`, старый выключат позже (решение владельца 2026-12-09, переезд —
  [MQB-007](tasks/MQB-007-production-cutover-runbook.md)).