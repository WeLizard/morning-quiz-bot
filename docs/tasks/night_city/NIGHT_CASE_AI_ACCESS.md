# Night Case: доступ к моделям и ключам ведущего

Дата: 2026-11-16. **Принятый контракт для реализации; live-поддержка провайдеров ещё не подтверждена.**

Это дополнение к [application contract](NIGHT_CASE_APPLICATION_CONTRACT.md), прежде всего §9;
старый документ и migration `20261115_0045` здесь не изменяются. После принятия этого
дополнения одиночные `NIGHT_NARRATOR_PROVIDER/MODEL/API_KEY` заменяются binding resolver.
Запрет plaintext-ключей в PG сохраняется; допускается описанный ниже ciphertext.
Rules/kernel, `Game.mode='night_case'`, Account/Room/Game, ACL истории, immutable renderings
и авторские fallback остаются прежними. [Runtime](../NIGHT_CITY_RUNTIME_CONTRACT.md) и
[интеграционные факты](NIGHT_CASE_INTEGRATION_FACTS.md) задают границы приложения.

## 1. Принятый продуктовый смысл

> С 2026-12-30 действует раздел [«Кто платит за ИИ-ведущего»](#кто-платит-за-ии-ведущего-2026-12-30): ведущего покупают за звёзды Telegram,
> а свой ключ после начала дела подключает любой игрок. Где ниже ключ и выбор ведущего названы делом одного хозяина (starter), верен он.

Владелец явно выбрал два пути. При обычном старте игра **сразу работает на authored
fallback**, а администратор получает запрос на AI. Его approve включает выбранный
им профиль только для этой партии. Deny/ожидание/неисправность не останавливают игру.
Альтернатива — запускающий вводит свой ключ: этот ключ подключается к ведущему
**этой партии сразу, без admin approval**. Другие игроки его не видят и не используют.

Администратор выбирает доступные модели и подключения, включая локальные. Telegram
не владеет партией: запрос есть в in-app админке даже без чата/бота. Telegram-доставка
может быть подключена адаптером; эта работа не разрешает реальную рассылку или рабочий
bot token. Монетизация, подписки, кошелёк, загрузчик моделей, AI для других игр и общий
конструктор подключений вне scope.

Далее сроки/лимиты/форматы — технические решения первого среза, а не дополнительные
ответы владельца. Настройка профиля не гарантирует доступность любой модели, региона
или тарифа. Наличие provider preset означает проверенный адаптер и fake tests;
live connection имеет отдельный наблюдаемый результат с датой.

## 2. Четыре семейства транспорта и конечные presets

`adapter` — закрытый enum: `openai_chat/1`, `openai_responses/1`,
`anthropic_messages/1`, `gigachat/1`. Preset фиксирует API origin/base path,
разрешённые auth/project поля, методы discovery и безопасные опции. Это не возможность
передавать произвольные headers/body/URL из UI. SDK на каждую марку не требуется.

- Chat: текстовые `messages`, одна completion, без streaming/tools/images/audio;
  извлечение только `choices[0].message.content`. Отсутствие ожидаемой строки — error.
- Responses: текстовые input/instructions, `store=false`, без previous_response_id,
  background/tools; извлечение только завершённых output_text message blocks.
- Anthropic: native Messages, отдельный system, обязательный max_tokens;
  объединяются text blocks, tool/thinking blocks не выдаются игроку.
- GigaChat: OAuth плюс native chat contract. OAuth credential не подставляется как
  inference bearer. Token refresh и body/usage extraction — часть этого адаптера.

Общий выход — `{text, usage:{input_tokens,output_tokens}|null, provider_request_id|null}`;
request ID только в закрытой диагностике. Проверка игрового результата — прежний Task2
codec с exact token/kind/refs/expiry. JSON output schema включается только при известной
capability модели; иначе JSON в plain text и та же строгая проверка. Нельзя незаметно
перейти на другую модель или снять validator после ошибки.

Каталог ниже проверен по официальным страницам 2026-11-15. Идентификаторы моделей
намеренно не зашиты: discovery/manual ID → явный выбор → immutable profile revision.
В таблице `key` — отдельный secret API key; `B` — Bearer auth. Для BYOK доступны только
cloud presets, не `generic`/local. Строки catalog version/adapter version pin-ятся.

| preset | Семейство / base URL | Credentials и дополнительные поля | Первичный источник |
| --- | --- | --- | --- |
| openai | Responses по умолчанию, Chat — явная capability; `https://api.openai.com/v1` | key/B; optional organization_id/project_id → одноимённые OpenAI headers | [API overview](https://developers.openai.com/api/reference/overview) |
| anthropic | Messages; `https://api.anthropic.com` | key/B; pinned anthropic-version; workspace_id обязателен для ключа без workspace scope. Legacy x-api-key — отдельный auth mode preset, не произвольный header | [Overview/auth](https://platform.claude.com/docs/en/api/overview) |
| gemini | Chat; `https://generativelanguage.googleapis.com/v1beta/openai` | Gemini API key/B; без service-account JSON, Vertex ADC и project impersonation | [Official compatibility](https://aistudio.google.com/docs/openai) |
| openrouter | Chat; `https://openrouter.ai/api/v1` | key/B; route/provider policy pin-ится, automatic provider/model fallback выключен | [API](https://openrouter.ai/docs/api_reference/overview) |
| deepseek | Chat; `https://api.deepseek.com` | key/B | [API](https://api-docs.deepseek.com/) |
| xai | Responses; `https://api.x.ai/v1` | key/B; store=false, без встроенных search/tools | [Quickstart](https://docs.x.ai/developers/quickstart), [Responses](https://docs.x.ai/developers/rest-api-reference/inference/responses) |
| mistral | Chat; `https://api.mistral.ai/v1` | key/B | [API](https://docs.mistral.ai/api) |
| groq | Chat; `https://api.groq.com/openai/v1` | key/B; не посылать unsupported logprobs/logit_bias/name; n=1 | [Compatibility](https://console.groq.com/docs/openai) |
| together | Chat; `https://api.together.ai/v1` | key/B | [Compatibility](https://docs.together.ai/docs/inference/openai-compatibility) |
| fireworks | Chat; `https://api.fireworks.ai/inference/v1` | key/B; полный provider model ID, account/deployment часть ID при необходимости | [Compatibility](https://docs.fireworks.ai/tools-sdks/openai-compatibility) |
| huggingface | Chat; `https://router.huggingface.co/v1` | User Access Token/B с Inference Providers permission; model:provider pin, не auto-route | [Chat API](https://huggingface.co/docs/inference-providers/en/tasks/chat-completion) |
| yandex | Chat; `https://ai.api.cloud.yandex.net/v1` | API key/B для этого compatibility endpoint; обязательный folder_id → OpenAI-Project, model URI из этого каталога; x-data-logging-enabled=false | [Базовый запрос](https://aistudio.yandex.ru/ru/docs/ai-studio/operations/generation/completions-basic), [модели](https://aistudio.yandex.ru/ru/docs/ai-studio/operations/models/get), [logging](https://aistudio.yandex.ru/ru/docs/ai-studio/operations/disable-logging) |
| gigachat | GigaChat; `https://api.giga.chat/v1` | secret authorization_key (выданная console Base64 пара client_id:secret); scope=PERS/B2B/CORP, см. ниже; доверенный CA preset | [SDK/API](https://developers.sber.ru/docs/ru/gigachat/guides/using-sdks), [REST](https://developers.sber.ru/docs/ru/gigachat/api/reference/rest/gigachat-api) |
| ollama | Chat; admin URL, обычно `http://localhost:11434/v1` | none для обычного local server; Bearer только если явно настроен защищающий gateway | [Compatibility](https://docs.ollama.com/api/openai-compatibility) |
| lmstudio | Chat; admin URL, обычно `http://localhost:1234/v1` | none либо отдельный server API token/B | [Compatibility](https://lmstudio.ai/docs/developer/openai-compat), [REST](https://lmstudio.ai/docs/developer/rest) |
| vllm | Chat; admin URL | none либо server API key/B | [Online serving](https://docs.vllm.ai/en/latest/serving/online_serving/) |
| llama_cpp | Chat; admin URL | none либо server API key/B | [Server README](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) |
| generic_openai | Chat **или** Responses, выбор до probe; admin allowlisted URL | none либо key/B; никаких custom auth scripts/headers | Совместимость подтверждается probe именно этой ревизии; неизвестные варианты fail closed |

Yandex: выбран новый documented compatibility endpoint. Старый native SDK использует
другой endpoint/auth (`Api-Key`); это не основание смешивать их. IAM/OAuth Yandex,
AWS Bedrock, Vertex и Azure deployment auth в первый каталог не входят.

GigaChat: OAuth POST `https://ngw.devices.sberbank.ru:9443/api/v2/oauth`, Basic
authorization_key, новый RqUID UUID на попытку, form scope ровно
`GIGACHAT_API_PERS|GIGACHAT_API_B2B|GIGACHAT_API_CORP`; inference — Bearer access_token.
Adapter валидирует документированный `expires_at`, refresh с запасом 60s, максимум
один refresh+повтор после 401. Token cache только в памяти worker, по credential ID,
без raw auth в exception; после рестарта новый token. TLS verification обязательна,
оператор устанавливает доверенный CA bundle на worker, **никогда verify=False**.
Scope/account tier выбирается владельцем ключа; чужой scope не перебирается автоматически.

GET models выполняется adapter-specific read-only методом (обычно `/models` относительно
base, Anthropic `/v1/models`). Ollama дополнительно может читать `/api/tags`; LM Studio
native inventory только по поддержанному read-only endpoint. UI различает
`server-advertised`, `installed`, `loaded`: `/v1/models` не доказывает наличие всех весов.
Никаких pull/download/load/delete моделей. Ollama cloud-delegated models не считаются
local: local preset допускает только подтверждённые локальные модели. Обычная inference
может активировать уже установленную модель средствами сервера; это показывается админу.
Для server-advertised vLLM/llama.cpp достаточно уже обслуживаемого model ID.

Discovery ограничен 500 записями/1 MiB/12s, ID 1..256 UTF-8 bytes, plain text;
pagination/cursor обрабатывается preset, полученные URL не посещаются. Если list API
недоступен, manual model ID + отдельный probe; состояние `unverified` честно сохраняется.
Модель не выбирается автоматически по первому элементу списка. Полный список не обещает
chat/JSON поддержку; probe проверяет выбранный bounded text contract, не качество истории.

## 3. Профиль, binding и разрешение

`ProfileRevision/1` — immutable закрытый документ:

```text
{preset, preset_version:1, adapter, model_id,
 endpoint:{policy_id,policy_version,base_url,network_class,ca_ref:null|string},
 auth_mode, project_fields, api_version:null|string,
 capabilities:{json_output:"prompt"|"json_object"|"json_schema", output_limit_field:string},
 generation:{temperature:null|number, max_output_tokens:int},
 routing:null|PresetRouting, credential_id:null|UUID, config_hash:SHA256}
```

`project_fields` — закрытая форма соответствующего preset из §2, остальные `{}`;
output_limit_field (`max_tokens|max_completion_tokens|max_output_tokens`),
auth_mode/routing/API version разрешены только preset registry,
не произвольные strings во внешнем DTO. max_output_tokens=800, диапазон1..800;
temperature по умолчанию null (не отправлять), при поддержке0..1. Endpoint policy
immutable snapshot, содержит нормализованный base URL, network class и trusted CA reference.
Policy ID/version сверяется с server registry, а текущее ужесточение operator allowlist
может запретить старый endpoint, но не переписать его. Для Anthropic первая registry
revision pin-ит документированную API version `2026-10-21`; смена — новая revision.
Нет metadata keys от клиента. Hash — canonical JSON без config_hash; секрет не входит,
входит непрозрачный credential ID. Старый profile не редактируется; новая ревизия+CAS
current_revision. Модельные aliases у провайдера могут менять веса: pin гарантирует
нашу конфигурацию, не воспроизводимость генерации. Истина replay — сохранённый текст.

Для admin mode binding ссылается на profile revision, выбранную **при approve**.
Для BYOK создаётся game-scoped immutable revision той же формы, server builds preset
endpoint/options; нельзя сослаться на admin credential/profile. Такой профиль не
появляется в общем каталоге и не переиспользуется другой партией.

`GameAIControl` хранит monotonic epoch, immutable starter Account (зафиксирован успешным
start), current_binding_id|null. Approval request привязан к game_id+epoch+requester,
не ко всей Room/Telegram группе и не ко всем будущим стартам.

| Объект | Закрытые состояния и переходы |
| --- | --- |
| ApprovalRequest | pending → approved / denied / expired / cancelled; terminal неизменяем. Pending TTL24h. Approve привязывает одну profile revision и один binding; denied без свободного текста провайдера. |
| Binding | active → revoked / superseded / expired / closed; обратно нельзя. TTL30 суток от создания или до конца игры, что раньше. Для продления новый epoch и новое явное подключение. |
| Credential | staged / usable / revoked / erased; staged BYOK TTL1h; usable game key действует только в своём binding/lobby, окончание/revoke → erase ciphertext. Admin credential reusable только admin profiles. |
| Effective status (вычисляемый) | authored / pending_approval / ai_admin / ai_byok / fallback_unavailable. Это UI view, не ещё одна state machine в PG. |

Control создаётся вместе с lobby: epoch=0, starter=null. Start defaults to admin_request
(либо явно authored/BYOK). Commit игрового старта фиксирует starter и создаёт pending
request+уведомление в новой epoch; не вызывает HTTP. При выборе staged BYOK
той же учётной записи/lobby commit сразу создаёт active binding, pending не создаётся.
Ключ можно подключить после старта: только starter, usable Account и действующее
участие. Lobby staging доступен тому, кто имеет право start; если стартовал другой
Account, чужой staged key использовать нельзя. Staging не разрешает inference до start.

Каждое новое переключение `request_admin|activate_byok|use_authored|admin_rebind`
увеличивает epoch под row lock, supersedes прежний binding и cancels pending request.
Переход на admin с BYOK сразу включает fallback до approve; не продолжается старое
списание. Deny/expire/revoke не возвращают предыдущий ключ/модель. Повторный запрос
после отказа — новый client_request_id, не revival; cooldown5min, максимум3 новых
requests/game/UTC-day, стартовый считается. Retry с тем же ID не создаёт уведомлений.

Approve проверяет pending, тот же current epoch, now<expires_at, running game,
usable requester и profile/credential. Его grant фиксирует game, epoch, profile hash,
credential, deadline и квоты. Admin вправе выбрать свой профиль и лимиты ниже platform
caps. Смена default profile не меняет pending requests (они не выбирали профиль) или
active bindings. Изменение активной модели — явный admin_rebind с новой ревизией;
в mode BYOK администратор может revoke, но не заменить его своим профилем без нового
запроса starter. Одобрение старого pending после BYOK даёт request_stale, не отбирает ключ.

Revocation профиля/credential проверяется при каждом dispatch, поэтому отзывает все
связанные grants немедленно для новых запросов. Re-enable профиль не оживляет старые
bindings: нужны новые grants. Ошибка auth/config помечает binding unavailable до
явной замены/успешного probe; transient outage использует breaker, затем новые jobs
снова могут идти в той же активной привязке. Уже сохранённый fallback не перегенерируется.

## 4. Ключи, ACL и сеть

**Provider account — отдельная граница доверия.** Его владелец может включить
observability и читать prompts/completions: это прямо поддержано, например,
[OpenRouter Input & Output Logging](https://openrouter.ai/docs/guides/features/input-output-logging).
`store=false` регулирует конкретное API storage, а не все журналы/права владельца;
[OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data) отдельно
описывают application state и abuse monitoring. Нет универсальной гарантии zero logs.

Поэтому BYOK разрешён только если audience=`public` **или ровно один account:owner**
и весь context разрешён этому owner. Чужой private NPC reply/digest/intent запрещён
ещё ДО reservation/дешифрования/transport; multiparty private context тоже не допускается.
Такие jobs получают null binding+`byok_audience_denied` и authored fallback. Проверка
повторяется на dispatch, не полагается на корректность director. В этом первом срезе
не поддерживаются одновременно admin и BYOK bindings: чужие private jobs при BYOK
остаются authored. Для admin-only режима все разрешённые jobs обслуживает отдельно
одобренный trusted operator profile. Administrator provider account — доверенная
операторская инфраструктура, не способ игроку-спонсору получить роль оператора.

Правило распространяется и на отдельный intent parsing path: own actor only для BYOK,
immutable binding snapshot и повторная проверка перед принятием proposal. Внешняя
модель никогда не получает общую case truth. UI владельцу ключа явно объясняет:
«AI для общих сцен и твоих личных сцен; чужие личные сцены ведутся по авторскому тексту».
Это техническое сохранение уже принятой приватности, не новый approval для собственного ключа.

Секреты admin narrator отделены от admin_ai. Ни чтение старого admin_ai ключа, ни
`confirmed_external` не дают разрешение на игру. `NIGHT_NARRATOR_ENABLED` — общий
kill switch, `NIGHT_NARRATOR_EXTERNAL_ALLOWED` — разрешение cloud egress;
локальные allowlisted endpoints могут работать без external flag. BYOK не требует
approve, но не обходит выключенный сервис, запрет egress, блокировку Account и лимиты;
форма сообщает конкретную причину fallback до подтверждения. Flags default false.

Secret form — TLS POST, password input без автозаполнения/analytics/session replay,
не URL/query/localStorage/sessionStorage/HTML attributes. Request body этой группы
маршрутов не логируется. Допустимый secret 1..8192 bytes, без CR/LF/NUL; opaque bytes
не обрезаются silently. GET возвращает только `credential_configured:true|false`,
mask=`********` или null. Нет endpoint export/decrypt, даже в admin UI. Keys не входят
в kernel, jobs, context, outbox, public Game.state, errors, traces, metrics labels.
Auth header формируется в worker вне provider JSON. OAuth token response тоже secret.

PG хранит AES-256-GCM ciphertext+tag, случайный 96-bit nonce, key_id и AAD version.
Master key 32 random bytes — отдельный `NIGHT_AI_MASTER_KEYS` secretstore/env keyring,
active key ID отдельно; не БД, не Git, не frontend config и не обычный backup bundle.
AAD — canonical UTF-8 JSON `["night-ai-secret/1",environment_id,credential_id,
scope,owner_subject,game_id_or_null,preset]`. Уникальность `(key_id,nonce)` enforced;
новый nonce при каждом encrypt/rewrap. Используется готовый AEAD primitive, не своя
криптография ([официальная документация](https://cryptography.io/en/latest/hazmat/primitives/aead/)).
Ротация master key переупаковывает ciphertext, не меняет смысл credential/profile;
смена provider key всегда новый credential ID/revision. Старые key IDs удерживаются
до завершения проверенного restore/rotation; потеря master key → AI fallback, игра жива.

Key-bearing idempotency fingerprint — HMAC-SHA256 canonical validated request, отдельный
стабильный `NIGHT_AI_RECEIPT_HMAC_KEY` из secretstore (не raw SHA секретного ввода).
Остальные requests SHA256. В receipt хранится только digest, never body. HMAC rotation
требует versioned retained verification key для retained receipts; не перезаписывать
ключ при каждом deploy. Plaintext доступен коротко trusted application/worker в памяти;
не обещаем защиту от администратора ОС, memory dumps или скомпрометированного worker.

Окончание/stop/interrupted игры, уход/блокировка starter немедленно делают binding
непригодным через обязательную live lifecycle/Account проверку; игра не ждёт AI cleanup.
В своей обычной tx они ставят deduplicated cleanup pointer на имеющийся binding (§5),
не берут AI locks в обратном порядке. Cleanup worker в порядке §6 закрывает binding
и erase game ciphertext; дополнительно проверяет eligible rows каждые60s и после restart,
включая staged credentials без binding. Недоступный worker может задержать erase, но не
разрешить новые dispatch. Use_authored/revoke в AI service erase в своей tx сразу.
Staged TTL1h/истёкшие grants также неиспользуемы независимо от задержки cleanup.
Interrupted не autoresume.
Terminal narration может быть authored: финал не ждёт последней платной генерации.
История/renderings не удаляются. В backup остаётся **зашифрованная** прежняя версия
до срока retention; purge live DB не обещает уничтожить старые backups. Restore в
rehearsal не активирует восстановленные credentials/grants автоматически: egress off,
восстановление требует явного решения по grants. Master-key backup хранится отдельно.

Usable Account/ACL проверяются под shared operation_fence **до** receipt lookup;
merge policy приложения сохраняется, active/interrupted participation блокирует merge.
Доказанная historical merge ancestry позволяет читать разрешённые прежние receipts,
но не воскресить erased key. AdminPrincipal — существующая admin session identity,
не Account/Telegram ID, выдуманный из строки. Текущая админка имеет общего оператора,
не per-Account RBAC: trusted adapter назначает stable subject
`admin:<deployment_id>:operator`, одинаковый для его сессий, не session token/CSRF.
Account subject=`account:<uuid>`. Это audit scope, не новая система авторизации.
Admin session+CSRF защищает управление;
owner game != site admin. Admin может менять собственные narrator profiles, approve,
deny/revoke и видеть диагностические метаданные; чужой BYOK не раскрывается.

Endpoint policy для cloud — только фиксированные HTTPS origins/paths из registry,
без user URL. Generic/local URL может добавить только admin, в пределах **операторского**
allowlist host+port+network ranges, который UI не расширяет. localhost означает worker
host/container, не компьютер игрока. HTTP допустим только явно разрешённому local
loopback/выделенному trusted LAN endpoint; cloud всегда TLS. GigaChat OAuth: отдельное
фиксированное разрешение HTTPS:9443. CA reference выбирается из server registry;
пользователь не передаёт CA path/certificate/verify flag.

Normalize URL один раз, reject userinfo/query/fragment, non-http(s), ambiguous encoded
path/host/IP и headers injection. Redirects выключены для discovery/probe/inference/OAuth.
Не доверять env proxies (`trust_env=false`). До каждого нового соединения resolve все
A/AAAA, validate все адреса, pin connect address с исходными Host/SNI и cert validation;
это исключает повторный бесконтрольный DNS resolve между check/connect. Cloud запрещает
loopback/private/link-local/metadata/multicast/unspecified/reserved и IPv4-mapped обходы.
Local разрешает только точные configured ranges/ports, не весь RFC1918. Переадресация
через DNS, провайдерский response URL или OpenAI baseURL из user prompt невозможна.
Если выбранная HTTP library не обеспечивает это, adapter не включается до решения,
а не объявляется SSRF-safe после строковой проверки URL.

## 5. PG delta после 0048

AI migration — `20261116_0049` после `20261116_0048_admin_audit_scope`, отдельного
совместимого audit hotfix. 0045/0047 и принятые S fixtures не переписывать; исправление
невыпущенной 0046 ограничено audit CHECK и fail-closed legacy accounts preflight.
Новые таблицы
размещаются в отдельном owning storage module; UUID PK, timestamptz UTC, FK RESTRICT.
JSONB документы закрыты codec/bounds; CHECK enums/nullability, unique indexes и tx ниже
обязательны. Конкретные таблицы первого среза:

| Таблица | Поля / ограничения |
| --- | --- |
| night_ai_credentials | id; scope=admin/game; owner_subject; game_id nullable (nonnull iff game); preset; status; key_id/nonce/ciphertext/AAD version nullable только erased; created_at/expires_at/erased_at. Staged/usable ciphertext required. UNIQUE(key_id,nonce). Секрет после erase не восстанавливается из audit. |
| night_ai_profiles | id; scope=admin/game; game_id nullable iff admin; label≤80; current_revision≥1; enabled; is_default=false; created_by_subject; created_at. is_default разрешён только enabled admin profile; partial unique на true. Политика disable revokes grants транзакционно и снимает default. |
| night_ai_profile_revisions | (profile_id,revision) PK; config JSONB≤16KiB, config_hash; credential_id nullable; created_at/by. Immutable, FK на credential; scope/game/preset проверяются service+codec, не только наличие FK. |
| night_ai_game_control | game_id PK/FK; starter_account_id nullable только lobby; epoch≥0; current_binding_id nullable; updated_at. Один сериализуемый control row на игру, не player/domain fence. |
| night_ai_requests | id; game_id; epoch; requester_account_id; status; created_at/expires_at; decided_at/by_subject nullable; binding_id nullable nonnull iff approved; reason enum nullable. UNIQUE(game_id,epoch), partial unique(game_id) WHERE status=pending. |
| night_ai_bindings | id; game_id; epoch; mode=admin/byok; (profile_id,profile_revision); config_hash; granted_by_subject; status; valid_until; caps JSONB; health=ok/auth_error/config_error; inflight_job_id/inflight_lease_until (оба null либо оба nonnull); created_at/closed_at. UNIQUE(game_id,epoch); partial unique(game_id) WHERE status=active. Credential через pinned revision. |
| night_ai_job_bindings | job_id PK/FK night_render_jobs; game_id; epoch; binding_id nullable; fallback_reason nullable; created_at. Immutable assignment, null binding требует reason, nonnull требует same game/epoch. Existing jobs без строки трактуются authored, никогда current binding. |
| night_ai_operations | (principal_subject,client_request_id) PK; operation; target_id; fingerprint; fingerprint_version; safe_result JSONB≤8KiB; created_at. Append-only аудит/idempotency, без secret body/provider response. |

Game/profile/binding FKs и cross-row invariants проверяются в одной tx; deferred FK
решает цикл control/request/binding, не отключение integrity. Game-scoped profile
и credential никогда не связываются с другой game. Config_hash recomputed при load;
несовпадение → unavailable/fallback, не новый snapshot по defaults.

Existing `night_narrator_limits` переиспользуется для global/account/game/profile/binding
reservations и circuits. `NotificationOutbox` сохраняет **ровно** закрытый pointer-only
envelope app contract §4: `{game_id,scope,cause_id,kind}`; extras запрещены, payload.kind
равен row.kind, payload.game_id равен row.game_id. Никаких expiry/reason/text/credentials
в payload. Два новых разрешённых сочетания:

| kind | scope | cause_id / dedupe | Единственный разрешённый consumer |
| --- | --- | --- | --- |
| night_ai_approval_requested | admin:night_ai | UUID night_ai_requests.id; dedupe=`night-ai-request:<request_id>` | Admin notification adapter: in-app; Telegram только после отдельного включения и только server-configured admin destination |
| night_ai_cleanup | system:night_ai_cleanup | UUID night_ai_bindings.id; dedupe=`night-ai-cleanup:<binding_id>` | Internal AI cleanup worker; никогда browser notification/Telegram/game broadcast |

Consumer allowlist проверяет **пару kind+scope** до claim, затем pointer принадлежит
указанной game. Admin adapter читает request/expires_at/status только через свой
авторизованный сервис; expired/denied/cancelled запрос не рассылается как новый pending.
In-app inbox — сама `night_ai_requests`, доступная после commit без Telegram. Уведомление
может повториться после crash: ссылка ведёт на admin UI, GET не одобряет; chat_id не
доказывает admin права. Первый rehearsal оставляет Telegram adapter выключенным.

Cleanup pointer — сигнал перепроверить **этот** binding, не команда безусловно удалить
текущий ключ игры. Worker под locks §6 читает AI rows и канонические lifecycle/Account,
выводит eligibility/reason=`terminal|interrupted|starter_unusable|expired`; чужой/новый
binding не затрагивает. Нет причины — безопасный no-op. Причина для аудита выводится
из прочитанного состояния, не доверяется outbox. Повторный pointer идемпотентен.
Periodic row scan остаётся обязательным для staged expiry, пропущенных wakeups и
последующих изменений eligibility; outbox не является единственным источником cleanup.
Generic dispatcher и любой Telegram consumer не claim-ят system scope или неизвестную
пару kind+scope. Ни admin pointer, ни cleanup pointer не превращается в broadcast.

`night_render_jobs`, `night_renderings` и их first-write-wins ключи не заменяются.
Job binding — отдельная таблица, поэтому существующий S schema API не меняется скрыто.
API migration downgrade отказывается удалять существующие AI control/audit данные;
rollback приложения — flags off + предыдущий build без исполнения новых bindings.

## 6. Транзакции, гонки и dispatch

Общий порядок mutation: shared operation_fence → проверка principal/ACL → lookup own
operation receipt → fingerprint equality → advisory `night_ai_config` → lock Game/control
→ проверить текущие state/epoch/expiry → необходимые profile/credential locks →
изменение+receipt+outbox → commit. Start с AI settings берёт этот advisory lock ДО
Game lock в общей start tx; создание request/binding остаётся частью start commit.
Равный ID с другим operation/target/body → idempotency_conflict, не новый вызов.
Historical retry после lifecycle/expiry возвращает прежний safe_result с отметкой replay,
но не активирует старый grant. Read ACL также под shared fence. Никаких shared→exclusive
upgrades в merge tx; порядок app contract неизменен.

Approve/deny в одной epoch конкурируют на control row: только один terminal winner.
Revocation всех profile grants и AI-настройки партии сериализуются коротким transaction
advisory lock `night_ai_config` для всех AI control mutations, dispatch reservation и
response commit, затем Game/control/profile. Он не охватывает HTTP и игровые команды,
не становится public revision; простота порядка важнее параллельности редких настроек.
Создание job assignment в игровой tx читает committed binding snapshot без advisory lock;
dispatch всё равно повторно проверяет grant. Обычные игровые команды не берут этот
lock; они могут committed менять lifecycle. Worker проверяет lifecycle после Game lock,
а cleanup closed grants выполняется отдельно в том же порядке, без upgrade lock order.

Worker claim lease30s → короткая dispatch tx: fence/usable requester/game state,
AI config lock, binding current epoch/active/unexpired, profile enabled, health, flags,
scope и все budgets. Reserve atomically в sorted scopes, commit ДО HTTP. Вне tx получить
secret по этому binding, ещё раз проверить revocation перед send. Не держать game locks
на сетевом запросе. После HTTP новая tx проверяет те же grants/epoch и job lease, Task2
validation; затем existing first-write-wins INSERT rendering. Revoked/expired/superseded
ответ не публикуется, сохраняется authored fallback. Reader по-прежнему может выиграть
гонку authored текстом ещё до ответа модели.

Вызов, уже допущенный dispatch reservation, может уйти наружу одновременно с revoke;
отменить уже переданные провайдеру данные невозможно. Гарантия: ни одной **новой**
reservation после revoke, никакого принятого late response; best-effort cancel in-flight.
Максимум1 in-flight/binding через lease reservation; bounded retry не бесконечен. Если
worker упал после send, неизвестно, списал ли провайдер деньги: бюджет не возвращается
автоматически, повтор расходует новый резерв. Exactly-once гарантируется rendering и
нашими control effects, не сторонним billing.
В dispatch tx binding.inflight_* заполняется только если пусто/lease истёк;
lease совпадает с текущим job lease. Response/expiry cleanup освобождает только свой
job+lease, не новую reservation другого worker. Это ограничение текущих leases;
network request старого умершего процесса нельзя объявить доказанно отменённым.

Jobs получают binding_id/epoch в момент создания: pending/off → null+reason и authored.
Approve не запускает задним числом старые jobs. После смены модели jobs старого binding
дают fallback, не отправляются новой модели с прежним token. Уже показанный AI/fallback
не меняется. Director передаёт только прежний privacy whitelist; ключ/endpoint/Room chat
не попадают в model payload. Имена реальных людей, sealed culprit и raw переписки не
добавляются ради лучшего результата. Episode drafts проходят прежний owner review.

Default quotas сохраняют §9: connect3s/total12s, TTL5min, максимум2 inference attempts/job,
output800 tokens/4000 chars; global30 requests/min, actor4/min, game200/day и2400000 reserved
input+output tokens/day UTC. Public job actor scope — starter, private — его recipient.
Кроме daily cap, grant имеет total максимум1200 inference attempts/14000000 reserved tokens
(числа подняты 2026-12-23: прежних 60/day и420 total не хватало столу из8–12 человек; резерв
считается по байтам UTF-8, для русского текста это в4–5раз больше настоящих токенов).
Минутный лимит откладывает job до следующей минуты в пределах TTL, а не заменяет authored;
продление/смена ключа не обнуляет накопленные game totals. Admin может уменьшать limits.
Total counters имеют scope=`game:<id>:total`, period_start=UTC epoch, без daily rollover.
Reservations upper-bound UTF-8 bytes input + output limit, если нет надёжного tokenizer;
при неизвестном usage весь резерв остаётся. Это лимит запросов/токенов, не гарантия цены
в валюте: тарифы провайдера вне приложения.

Breaker per profile revision (5 consecutive errors →5min), не одна неисправная модель
на все партии. Binding auth/config error требует исправления, transient timeout/429/5xx
допускает один retry в TTL с bounded Retry-After≤30s; не retry invalid credentials или
invalid model response. OAuth calls/discovery/probe имеют отдельный control-plane cap
global30/min, principal5/min; probe максимум64 output tokens,2/day/principal/profile.
Эти вызовы не обходят consent/egress и не берут игровые факты. Все счётчики durable;
crash/restart/defaultprofile смена их не сбрасывают.

## 7. Минимальные application API и UI

Сервисы не зависят от HTTP/Telegram. Mutations используют `client_request_id` UUID,
admin/game replacements ещё `expected_epoch`/`expected_revision`; эти fences относятся
к AI settings, не к игровым AP/window/actor revision. Внешние DTO closed, secrets write-only.

| Метод / предлагаемый маршрут | Кто и результат |
| --- | --- |
| list_presets → GET /api/night-case/ai/presets | Authenticated Account; только enabled BYOK presets, public fields schema, capabilities; no endpoints/credentials/admin models. |
| get_ai_status(game) → GET /api/night-case/games/{id}/ai | Game ACL; `{status:"authored"|"pending"|"ai"|"fallback",model_label:null|string}` — оба внутренних ai_* отображаются как ai; пока ведёт ИИ, ещё `own_words:bool` — читает ли он слова этого игрока (свой ключ отвечает только тому, кто его ввёл). Starter дополнительно `{mode:"authored"|"admin"|"byok",epoch,request_id,request_status,expires_at,credential_configured,can_configure,reason}`. Others не получают mode/byok owner/key/profile IDs/budgets. |
| stage_or_activate_byok(game,expected_epoch,preset,model_id,project_fields,secret,client_request_id) → POST …/ai/byok | Lobby start-authorized actor: staged ID/expiry; running starter: immediately active binding/status. Server-derived profile, без approval/probe requirement. Неверный рабочий ключ даёт последующий fallback, не hidden admin gate. |
| request_admin(game,expected_epoch,client_request_id) → POST …/ai/request | Starter; pending request view, TTL; first request также внутри start. |
| use_authored(game,expected_epoch,client_request_id) → POST …/ai/off | Starter; revoke own binding/cancel request/erase BYOK. |
| list/save_profile_revision; disable_profile → /api/admin/night-case/ai/profiles | Existing admin session+CSRF; profile schema, secret write-only, explicit model/adapter, revision CAS. Save не перебиндит партии. |
| discover_models(profile_revision); probe(profile_revision) → POST admin …/models, …/probe | Admin; bounded metadata или `{ok,code,checked_at}`; synthetic fixed prompt, не case context. Same actions для собственного staged/game BYOK через game route, только starter/owner credential. |
| list_requests → GET /api/admin/night-case/ai/requests | Admin inbox; pending plus bounded history, requester display name/game title, no roles/keys. |
| decide(request_id,decision,profile_ref|null,limits|null,client_request_id) → POST admin …/requests/{id}/decision | approve требует enabled profile revision; deny требует null refs. Expired/stale проверяются после own replay. |
| revoke_binding / rebind_admin → POST admin …/bindings/{id}/revoke, …/replace | Admin; revoke любого binding, replace только действующего admin mode и той же game; explicit profile revision/caps. |

`stage_or_activate_byok` не может передать клиентский credential_id чужой партии;
при start допускается только staged ID, проверенный по game+owner+TTL. Повтор secret
POST возвращает прежний safe receipt без echo; approve ID недоступен другой учётке.
Admin subject из проверенной сессии, client не задаёт `approved_by`/`starter`.
Model discovery для BYOK получает только собственный secret; не надо показывать его
браузеру или использовать выбранный пользователем base URL.

Ошибка DTO `{code,request_id,retry_after_seconds|null}`: auth_required(401), forbidden(403),
not_found(404, в том числе чужой game/credential), idempotency_conflict/stale_epoch/
request_stale/profile_disabled/game_not_running(409), invalid_config/unsupported_preset/
unsupported_model_contract(422), rate_limited(429), provider_unavailable(503 для probe).
UI не получает provider raw error, URL с credentials, тела HTTP или stack. Ошибка
inference не превращает успешный game command в HTTP500: ход принят, narration fallback.

Admin UI: отдельный раздел «AI ведущего», profiles/revisions, provider+model discovery,
поле ключа replace-only, project/scope по выбранному preset, testconnection и дата,
enabled/default выбор, inbox approve/deny, active bindings/revoke. Default профиль —
только preselection approve, не автоматическое разрешение. Для local явно написано
«адрес доступен worker на сервере», inventory не кнопка «скачать».

Starter UI до start: «Запросить AI у администратора» (default), «Мой ключ для этой
партии», «Авторский ведущий». Собственный ключ вводится в существующем lobby с game ID;
форма показывает provider/model и предупреждение о возможном списании самим провайдером,
никакой оплаты приложению. После старта pending badge не блокирует map/actions;
starter может заменить/удалить свой ключ. Other-player network/caches не содержат secret
или признак, кто оплачивает. История отображает сохранённый текст и источник authored/AI,
а не обещание повторить ответ той же моделью. Shell/noir kit и UI_RULES сохраняются.

## 8. Срезы и проверяемая приёмка

Сначала независимое review этого документа. После acceptance — адресная синхронизация
§9 app contract и плана, не переписывание core/schema/1. Реализация Sol/Luna с отдельным
ревью security/concurrency, не вторым игровым engine.

1. **AI-S:** новый storage module+models и migration после0045: таблицы, crypto vault,
   immutable config codecs, control service/idempotency. `cryptography` пока отсутствует
   в requirements: добавить одну проверенную stable pinned dependency/lock для AEAD,
   версию/совместимость выбрать при реализации по официальному registry; не dev release.
   Уже имеющийся httpx0.28.1 переиспользовать при доказанном network policy adapter.
   Ownership: новые
   storage/night_ai*.py, application/night_case_ai_access.py, migration; существующий S
   менять только явной интеграцией. Реальный PG tests — без ключей/внешней сети.
2. **AI-T:** infrastructure/night_case_providers/* (либо компактный equivalent module),
   preset registry, четыре adapter families, DNS/TLS policy, discovery/probe, fake
   transport matrix. Не добавлять vendor SDK без необходимости. Secrets helper не
   импортируется domain. No generic arbitrary request escape hatch.
3. **AI-W:** narrator binding resolver/jobs association/reservations/late result fence,
   outbox kind и expiry/credential cleanup в worker. Existing rendering winner protocol;
   game timers не ждут этот worker job. Отдельные transport/process restart tests.
4. **AI-U:** admin и starter HTTP/UI через те же services, CSRF, profile revisions,
   inbox и safe model selector. Telegram notification adapter тестируется fake и
   остаётся disabled. Затем local gate и data-preserving rehearsal по общему runbook.

Обязательные доказательства (fake secrets/canaries, никаких реальных токенов в fixture):

- PG: migrate0045→newhead на retained game/history; idempotent create/start request;
  approve×deny/approve×BYOK/replace×late-response/revoke×dispatch/expiry×retry races,
  same action ID после lostresponse возвращает winner; другой payload конфликтует.
  Outbox принимает только четыре pointer fields и точные kind/scope пары; foreign-game
  pointer rejected, cleanup не claim-ится Telegram, повтор cleanup не удаляет новый binding.
- BYOK: starter подключает без approve; чужой Account/room owner/admin GET не видит key;
  foreign game/profile/staged ID rejected; game end/interrupted/account blocked revokes;
  merge policy+historical receipt сохраняются. Нет inference другого game на этом key.
  В transport recording и fake provider-owner logs отсутствуют private canaries всех
  остальных игроков, в том числе intent/NPC/digest, даже при подделанном job assignment.
  Public+own private работают, чужие private — authored без сетевого вызова/списания.
- Crypto: ciphertext dump/log/error/outbox/provider JSON не содержит key canary;
  wrong key/AAD/nonce tamper fail closed; nonce uniqueness, master-key rewrap/restore,
  erased live secret не возвращается, missing masterkey не останавливает игру.
- Network: redirects, localhost cloud URL, metadata IPv4/IPv6/mapped, DNS rebinding,
  mixed DNS records, env proxy, URL credentials/path confusion; TLS invalidcert fails.
  Local exact allowlist работает из worker, не случайно из browser; discovery не pull.
- Provider family matrix: каждому preset проверены endpoint/auth/project fields,
  native response parser, usage absent/oversize/non-JSON/timeout/429/401; GigaChat OAuth
  scope/refresh/TLS, Yandex folder header+URI, Anthropic version/workspace, xAI store=false.
  Неудачный probe не считается live-supported; mock schema tests отдельно от live check.
- Budgets: два worker не превышают общий cap; retries и ambiguous timeout списывают
  резерв, смена binding/суток не обнуляет total; malformed output fallback; breaker
  одной модели не выключает другую. No credentials в metric labels/stack captures.
- Narration: start pending сразу даёт authored, approve влияет только на новые jobs;
  чужие private canaries не попадают в context; revoke после send отбрасывает ответ;
  reader/worker race и restart дают один текст; episode drafts не публикуются сами.
- Browser: admin login+CSRF и starter4-account cycle, deny/re-request/BYOK/replace/off,
  model selector/project fields, failed probe и fallback, два admin tabs racing;
  screenshots375×812,390×844,1280×800, day/night по UI_RULES; secret в DOM только
  редактируемого password input до submit, не persisted value/telemetry/screenshot.

Итог gate различает: implemented+fake-tested preset; configured connection;
live probe passed с датой; полноценный пользовательский сценарий rehearsal. Только
последний подтверждает работу UI игры. Provider off остаётся поддержанным режимом.
Исследование официальных docs не является сетевой проверкой ключа или разрешением
использовать платный API. Отдельный реальный provider smoke выполняется только с явно
введённым для этого credential/подключением и установленными лимитами; эта сессия его
не выполняет. Production, рабочие рассылки и массовые загрузки моделей не разрешены.

## Состояние подключения (2026-11-21)

- AI-U подключён: маршруты `web/night_case_ai_routes.py` и `web/night_case_ai_admin.py`
  смонтированы в mini app и админке через `web/night_case_ai_wiring.py`; по умолчанию
  выключены (`NIGHT_NARRATOR_ENABLED`, манифест `NIGHT_AI_MANIFEST_PATH`, ключи
  `NIGHT_AI_MASTER_KEYS`/`NIGHT_AI_RECEIPT_HMAC_KEY`, `NIGHT_AI_MANUAL_PRESETS`).
  Экраны: в лобби хозяин выбирает ведущего, в партии — статус и вкладка ⚙ «Ведущий
  партии»; в админке — раздел «Ведущий «Ночного города»». Проверено локально в браузере
  на dev-БД; песочница не обкатана.
- Генерация сцен подключена флагом `NIGHT_AI_NARRATION_WORKER=true` (одинаково для mini app
  и game worker, вместе с остальными `NIGHT_*`). С ним сервис партии ставит director hook
  (`NightCaseServiceFactory(director_template_hash=…)`), а `scripts/run_game_worker.py`
  запускает отдельной задачей `NightAINarrationWorker`
  (`application/night_case_ai_narration.py`). Цикл находит открытые задания с привязкой к
  binding и отдаёт их `NightCaseAIDispatcher`, сеть идёт только через `NightAIGateway` по
  политикам манифеста. Рассказ приходит вместе с событием (поле `narration`, см. ниже про 2026-12-23).
  Без флага заданий нет и статус честно показывает «ИИ сейчас недоступен».
- Свой ключ работает только с облачными пресетами и требует `NIGHT_NARRATOR_EXTERNAL_ALLOWED`;
  локальные модели (`ollama` и др.) выдаёт администратор, модели разрешаются манифестом или
  `NIGHT_AI_MANUAL_PRESETS`.
- Свободные слова игрока (`free_intent`) разбирает тот же диспетчер в HTTP-процессе; подробнее — ниже, «Своими словами».
- 2026-12-10: ветка `backup/night-narration-wip-20261121` влита в `main` (MQB-012, этап 10). Проверено:
  цикл генерации и диспетчер на PostgreSQL с поддельным провайдером (`test_night_ai_narration_worker_postgres.py`,
  `test_night_ai_dispatch_application_postgres.py`), подключение флагов (`test_night_case_ai_wiring.py`), кнопка
  «Прочитать описание» с подписью «Рассказ ведущего» (`night_case_ui.test.cjs`).
  На 2026-12-10 было написано, но не подключено; включено в песочнице 2026-12-23 (следующий раздел). Тогда ни на одном контуре нет провайдера: не выставлены
  `NIGHT_NARRATOR_ENABLED`, манифест `NIGHT_AI_MANIFEST_PATH`, ключи `NIGHT_AI_MASTER_KEYS` /
  `NIGHT_AI_RECEIPT_HMAC_KEY` и `NIGHT_AI_NARRATION_WORKER`. Чтобы подключить: владелец даёт ключ облачного
  провайдера (с лимитами) или разрешает локальную модель; манифест оператора с этим пресетом; четыре переменные —
  в mini app и в game worker песочницы; затем живая партия с ведущим по разделу «Итог gate» выше.

## Два способа игры (2026-12-23)

Экран выбора и оплата с 2026-12-30 другие: [«Кто платит за ИИ-ведущего»](#кто-платит-за-ии-ведущего-2026-12-30). Остальное в разделе в силе.

Решение владельца (MQB-012, В20): партия идёт либо без ИИ, либо с ним. Способ выбирает хозяин компании на экране сбора:
«Без ИИ», «С ИИ», «Свой ключ». Дело, улики, правила и развязка в обоих случаях одни и те же.

**Что делает ведущий-ИИ.** Он пересказывает то, что уже случилось: сцену окна, ответ героя в разговоре, итог прошлого окна для
каждого игрока и чем заняться дальше. Точный текст дела остаётся рядом, под строкой «Точный текст дела». Итог окна стоит на
первом экране, «Место», и сохраняется в «Досье».

**Откуда модель знает контекст.** Память модели не используется. На каждый рассказ сервер сам собирает всё нужное: завязку дела,
героя слушателя и его род, вопрос игрока, события окна, улики с пометкой, кто их нашёл, описания героев, предметов и мест.
Скрытое (кто виноват, чужие тайны) в запрос не попадает. Поэтому контекст не теряется ни к седьмому дню, ни после перезапуска.

**Что бывает, если модель ошиблась.** Сервер отбрасывает ответ с именем или числом, которых нет в фактах, с чужим алфавитом,
разметкой или служебными пометками (`refusal`, `strays_from` в `domain/night_case_director.py`). Игрок видит авторский текст.
То же при таймауте, пустом счёте и сбое провайдера. Выдуманную причину или настроение сервер распознать не может: для этого есть
проверка модели человеком (ниже).

**Готовые модели** — `config/night_ai_manifest.json` (цены за миллион токенов, вход и выход, 2026-12-23):

| Модель | Провайдер | Цена |
|---|---|---|
| `gpt://{folder_id}/deepseek-v4.1-flash` | Yandex AI Studio | 300 и 500 ₽ |
| `gpt://{folder_id}/qwen4-35b-a3b` | Yandex AI Studio | 100 и 300 ₽ |
| `deepseek-flash` (V4.1 Flash) | сам DeepSeek | $0,15 и $0,60; в часы пик, 4–7 и 9–13 МСК по будням, вдвое дороже |

`{folder_id}` — каталог Yandex Cloud, в котором создан ключ. Админ вводит его в форме рядом с ключом, сервер подставляет его в адрес
модели сам. Ключ Yandex создаётся в AI Studio кнопкой «Создать API-ключ» справа вверху: сервисный аккаунт и права (роль
`ai.languageModels.user`, область `yc.ai.foundationModels.execute`) она настраивает сама. ID каталога копируется там же, у названия
каталога. Размышления модели выключены у каждого провайдера своим полем: `reasoning_effort: "none"` у Yandex,
`thinking: {"type": "disabled"}` у DeepSeek. Иначе они съедают 800 токенов ответа и 12 секунд. DeepSeek не принимает схему ответа,
только режим JSON; поля описаны словами в самих инструкциях.

**Почему не OpenRouter.** 2026-12-23 владелец ввёл ключ OpenRouter, и проверка ответила «Ключ не подошёл». Ключ ни при чём: OpenRouter
отвечает серверам в России 403 `Access denied by security policy` на любой запрос, даже без ключа. С компьютера, который выходит в сеть
через другую страну, тот же адрес отвечает 401. То же у OpenAI (`unsupported_country_region_territory`) и Anthropic. Обходить запрет
через прокси не стали. Модели OpenRouter убраны из списка, протокол в коде остался. Открыты для сервера Yandex и DeepSeek.

**Как включить.** На сервере выставлены переменные ([DEPLOYMENT](../../DEPLOYMENT.md), «Ведущий-ИИ»). Ключ вводит владелец в
админке: раздел «Ведущий «Ночного города»», модель из списка, ключ, «Создать профиль». «Проверить» просит модель рассказать три
момента «Усадьбы» и показывает их рядом с авторским текстом, а ещё ответить на четыре реплики «Гостиной»: сторожу и ведущему.
Всего семь запросов. «Сравнить с другими моделями» делает то же на остальных готовых моделях с тем же ключом. «Продавать игрокам» ставит на неё цену, «Давать всем бесплатно» отдаёт любой новой партии за счёт владельца. Начатые партии ведущего не меняют.

**Своё железо.** Запасной вариант владельца — Qwen4 35B на домашнем сервере. Для него нужен пресет `ollama` или `vllm` и строка
политики в манифесте. Код это умеет, модель не развёрнута.

**Проверено на стенде 2026-12-23** с поддельной моделью, которая отвечает 1,5 секунды
(`tests/ui/night_case_live/week.py fast --players 8 --ai`): вся неделя на восемь игроков за 27 минут, 687 ходов, отказов и
замечаний нет. Рассказов заказано 264, дошло 263: 102 итога окна, 96 подсказок, 57 ответов героев, 8 сцен. По размерам запросов
рассказы за неделю на восемь игроков стоят 130–250 ₽ на DeepSeek у Yandex, 50–90 ₽ на Qwen4 у Yandex и 10–30 центов у самого DeepSeek (оценка по
размеру запросов). Партия с настоящей моделью — ниже, «Проверено на настоящей модели».

**Исправлено по пути:**
- если за окно на доске появлялось много записей (стол 8–12 человек), задание на итог не собиралось и следующее окно не
  открывалось никогда;
- реплики героев стояли в очереди за итогами и по минутному лимиту навсегда заменялись авторским текстом. Теперь сначала
  отвечает герой, а лишние запросы ждут следующей минуты;
- тихое окно без событий больше не просит у модели итог.

**«Своими словами».** Игрок пишет, что хочет сделать, а ведущий находит это среди доступных сейчас действий. Экран показывает,
что ведущий понял, и ничего не тратит, пока игрок не подтвердит. Поле видно только в партии, которую ведёт ИИ, и только тому,
кому он отвечает (`own_words` в статусе). Каждое действие модель видит с названием: место, собеседник, улика. Если слова не
подходят ни к одному действию, модель отвечает `none`, и игра просит уточнить. «Покинуть дело» модели не предлагается никогда:
выход необратим, для него есть своя кнопка с предупреждением. Если записей в тетради очень много, модель видит 48 действий:
сначала всё, что можно сделать на месте, потом самые новые находки.

У партии один ведущий, и он отвечает по одному запросу за раз. Занятый ведущий — не отказ: слова игрока ждут, пока он освободится,
экран переспрашивает раз в секунду и показывает «Ведущий читает…». Рассказы уступают словам дорогу 20 секунд (`WORDS_FIRST`),
но не заменяются авторским текстом только из-за занятости. Если минутный предел запросов исчерпан, ждут и слова, и рассказы.

**В песочнице** ведущий работает с 2026-12-23: файл `/etc/mqb/night-ai.env`, drop-in трёх служб и ключ владельца от Yandex. Ведущий всех новых
партий «С ИИ» — DeepSeek V4.1 Flash. Каждая такая партия тратит деньги владельца.

**Проверено на настоящей модели (2026-12-23).** На 21 реплике «Гостиной» Qwen4 дал 5 негодных ответов: английские слова и иероглифы
посреди русской речи, выдуманные часы. DeepSeek — ни одного; отвечает за 4 секунды в среднем против 1,2, реплика стоит около 0,8 ₽ против 0,25 ₽.
Партия на трёх гостей с DeepSeek: 27 запросов, 21 ₽. Живой разговор, сцена, три итога и три подсказки окна дошли все.
Нашли и исправили:
- подсказки «чем заняться» отвергались все до одной, потому что модели разрешалось отметить только одно дело;
- ведущий сочинял, где лежит вещь и какие на ней приметы. Теперь сцена кончается раньше, чем герой её разглядел;
- подсказки были сухим списком дел. Теперь каждое дело подаётся вопросом. Мелкую выдумку внутри вопроса сервер не ловит, название
  дела при этом остаётся точным;
- после перезапуска служб ведущий молчал, пока кто-нибудь не сходит (`catch_up` в `application/night_case_runtime.py`).

**Не подключено:** озвучка.

## Кто платит за ИИ-ведущего (2026-12-30)

Слова владельца: «я не хочу платить за них сам я хочу чтобы они у меня покупали как услугу или свой api ключ подключали для своей сессии»,
«"кто ведёт дело" можно сделать список нейросетей доступных», «начинай со звёзд», «хочу чтобы любой игрок мог бесплатно свой апи
использовать только для сессии и пусть хранится только у него отдельно».

**Экран «Кто ведёт дело»** (`web/mini_client/night-host.js`): в сборе его видит хозяин компании, в идущем деле он открывается из меню ⚙.

| Выбор | Цена | Кто может |
|---|---|---|
| «Ведёт игра» — выбрано с самого начала | бесплатно | хозяин компании |
| Нейросеть из списка: пример ответа, цена, «Купить» | звёзды, один раз за партию, на весь стол | в сборе хозяин; в идущем деле любой игрок, пока ИИ в партии нет |
| «Свой ключ нейросети» | бесплатно: за ответы платит владелец ключа своему провайдеру | так же |
| «ИИ-ведущий от автора игры» | бесплатно, платит владелец | строка есть, только если в админке нажато «Давать всем бесплатно» |

**Деньги** (`application/night_case_purchase.py`, таблицы `night_ai_offers` и `night_ai_purchases`, миграция 0060):

- Счёт в звёздах делает приложение (`web/telegram_stars.py`), списывает Telegram, записывает бот (`handlers/night_purchase_handlers.py`).
  Приложение сначала сохраняет покупку, потом просит ссылку, поэтому оплаты неизвестно за что не бывает.
- Перед списанием бот проверяет цену, продажу и партию. Если что-то не так, Telegram не берёт денег.
- Записать оплату бот пробует три раза. Раз в 10 минут он сверяется со списком платежей Telegram: пропущенная оплата находится сама.
- Ведущий включается сам: в сборе вместе с делом, в идущем деле за несколько секунд. Он работает до конца партии, даже если покупатель ушёл.
- Звёзды возвращаются сами, если дело не началось за три дня, если ведущий не подключился или не ответил ни разу, если за партию
  заплатили дважды. До начала дела покупку отменяет сам покупатель. Владелец возвращает звёзды кнопкой в админке в любой момент.
- На партию продаётся ограниченное число ответов (по умолчанию 1200). Закончатся — дело продолжит игра.
- Команды бота: `/terms` — условия, `/paysupport` — свои покупки и вопрос автору игры. Их требует Telegram.

**Свой ключ.** На устройстве игрока он хранится в `localStorage` этого аккаунта, если стоит галочка, и стирается кнопкой «Забыть ключ».
На сервере лежит только зашифрованная копия, и только пока идёт партия: ведущий отвечает столу и тогда, когда телефон владельца ключа
выключен. Копия стирается в конце партии, по кнопке «Забрать свой ключ» и при уходе игрока. Другие игроки ключа не видят. Со своим
ключом ИИ пишет общие сцены для всех, а личные — только владельцу ключа.

**Модели.** Один ключ Cloud.ru открывает семь нейросетей из манифеста: GPT-6 Luna, DeepSeek V4.1 Flash, GLM-5.3 Flash, Qwen4 35B, GigaChat 4,
Gemini 3.1 Flash Lite, Claude Haiku 4.5. Цена партии для владельца — от 40 до 420 ₽ (оценка по размеру запросов первой партии, 2026-12-30).
Ключ создаётся в [консоли Cloud.ru](https://cloud.ru/docs/foundation-models/ug/topics/quickstart): AI Factory → Foundation Models → «API-ключи».

**Как владелец начинает продавать** (админка, «Ведущий «Ночного города»»):

1. «Все нейросети Cloud.ru одним ключом: 7», ключ, «Создать профиль». Получится семь профилей.
2. «Проверить» у одного, потом «Сравнить с другими моделями»: ответы всех семи рядом.
3. «Взять в пример» под понравившимся ответом, цена, «Выставить на продажу». Форма считает, сколько рублей придёт владельцу.

Telegram платит автору примерно 1,09 ₽ за звезду, игрок тратит 1,6–2,3 ₽. Вывести можно от 1000 звёзд, ждать до 21 дня.

**Чего нет.** Оплаты картой и СБП: внутри Telegram цифровое продаётся только за звёзды, а на сайте нужен договор с платёжным сервисом.
Из обычного браузера звёздами заплатить можно: ссылка открывает Telegram.

**Проверка.** `tests/test_night_ai_purchase_postgres.py`, `tests/test_night_purchase_handlers.py`, `tests/test_night_case_ai_http_postgres.py`,
`tests/js/night_host.test.cjs`, `tests/js/night_ai_admin.test.cjs`; на стенде — `tests/ui/night_case_live/hosts.py bought | own_key | owner`
(Telegram там заглушка). Живой оплаты и ответов моделей Cloud.ru ещё не было.

## Живой разговор (проба, 2026-12-23)

Игроки пишут в «Гостиной» что угодно, а ведущий и герои отвечают своими словами. Решения владельца —
[NIGHT_CASE_OWNER_DIRECTION](NIGHT_CASE_OWNER_DIRECTION.md), §11. Работает только в партии, которую ведёт ИИ, и только при
`NIGHT_TALK_ENABLED=true` в службах приложения и воркера. Без флага и в партии «Без ИИ» экран прежний.

**Кто отвечает.** Ведущий и все герои «Усадьбы», за которых не сел живой игрок (`content/night_city/manor_lake.voices.json`,
19 голосов). Без голоса только хозяин: он пропал, и найти его — часть развязки. За героя игрока модель не говорит никогда.
Героя называют в строке («Доктор, …», по титулу, имени или слову из `called`) или выбирают над строкой ввода. Когда свободных
героев больше четырёх, над строкой стоит одна кнопка «Герои»: она открывает лист «С кем поговорить» по алфавиту, а рядом
остаются до трёх последних собеседников. Слово, которое подходит двум героям (фамилия семьи), никого не зовёт.
Реплика «Всем» без имени ответа не требует, кроме просьбы объяснить игру («как играть?», «что тут делать?»): на неё отвечает
ведущий, а если модель подвела — готовый текст правил (`how_to_play`).

**Когда ведущий говорит сам** (`next_turn` в `domain/night_case_host.py`, одно правило на все случаи; решение владельца 2026-12-25:
«постоянно болтать в пустоту не надо, надо чтобы он создавал игровые ситуации, давал и помогал людям играть»):
- открылось окно; на общий стол впервые легла улика; открыли слушание; кто-то выложил догадку; за стол сел новый человек;
- на слова людей две минуты никто не ответил, или они сказали подряд шесть реплик;
- за столом тихо час: один раз. Пока никто не заговорит, больше он не зовёт. Начало окна тоже считается таким словом;
- до конца окна меньше часа: один раз за окно, если окно длиннее трёх часов.

Ночью он не зовёт и о последнем часе не напоминает, но на находку и на слова людей отвечает. Между двумя его словами не меньше двух
минут. Если модель не дала годной реплики, следующая попытка через десять минут и дальше реже. За столами раз в полминуты следит
воркер (`NightTableCaller`), а ход игрока будит ведущего сразу (`table_stirred`). Последние 40 ответов суток оставлены людям. Такую реплику видно, только когда она сказана: сорвавшаяся
не оставляет следа. Действий разговор не тратит, счёта реплик нет, есть защита от спама.

**Как ведёт ведущий** (`HOST_SYSTEM`, с 2026-12-25). Реплика складывается из мига, зацепки и одного шага, который можно сделать сейчас.
Для этого он получает правила игры (`how`), положение дел (`now`: окно, сколько находок показали, можно ли обвинять), кто из людей ещё
молчал (`silent`), кого можно расспросить (`answers`) и до шести осмотров с их комнатами (`leads`). `leads` одинаковы при любой
разгадке, а показанное столу из них выпадает: подсказать, где искать, ведущий может, выдать важное — нет.

**Дела под репликой** (`offers`, с 2026-12-25). Ведущий не советует, а раскладывает: два осмотра в разных комнатах и один герой, которого
можно расспросить. Выбирает их игра (`deal_offers`), модель только обыгрывает. Один осмотр всегда в комнате, где начинает большинство
героев, пока там есть что смотреть; недавние дела не повторяются. На экране это кнопки прямо под словами ведущего (`talkOffers` в
`night-case-ui.js`): вещь в этой комнате осматривают, к вещи в соседней идут, героя спрашивают. Трата действия, как всегда, после
«Подтвердить». Каждый видит своё (`offers_for`): без того, что уже нашёл сам, и без дела, на которое не хватит действий. Кнопки стоят
только под последней такой репликой и только в её окне. Нет их под словами о новой улике, слушании и догадке: там говорят.
Для тишины у ведущего есть приёмы (`host.moves` в файле голосов): по одному за раз, по очереди.

**Реплика и кнопка — одно действие** (`buttons_of`, с 2026-12-25). У дел в запросе номера `o01…`, у героев `h01…`; ведущий возвращает в
`buttons` номера того, что предложил в тексте, и встают только они. Кнопка героя остаётся, когда текст называет именно его и не обращён
к другому; неверный номер отбрасывается, замены ему нет. Герой, ушедший к живому игроку после реплики, исчезает из кнопок. Номера хранит
`catalog_ids` ответа, порядок героев — `heroes` в `frozen_view`. Под авторскими словами и репликами, сказанными до этой правки, номеров
нет: там кнопка героя пропадает, если текст зовёт другого (`laid_offers`). Верно ли отмечен осмотр, сервер по тексту не проверяет.

**Задания окна** (`domain/night_case_tasks.py`, с 2026-12-25). Ведущему сообщают общий вопрос окна и то, что у каждого есть своё задание,
но не чьё какое: на «что мне делать?» он отсылает к строке над полем ввода и ведёт разговор вокруг вопроса. Замысел —
[NIGHT_CASE_OWNER_DIRECTION](NIGHT_CASE_OWNER_DIRECTION.md), §12.

**Что герой знает.** Характер, жизнь, отношение к людям, свои обычные ответы из дела, общую доску и последние 16 реплик. Тайна
передаётся ему только как тема, от которой он уходит, и одинаково при любой разгадке. Сами слова тайны он получает, когда нужная
улика лежит на общей доске (`open_secrets` в `domain/night_case_talk.py`). Проболтаться о том, чего нет в запросе, модель не может.
Обычный ответ дела, который в разных разгадках звучит по-разному, тоже хранится как тайна с одной и той же отговоркой: иначе
по одному вопросу можно было бы узнать разгадку. `check_voices` при запуске требует, чтобы у каждой тайны в каждой разгадке
была строка с уликой, которую в этой разгадке можно найти, и чтобы авторское молчание было готовым текстом без подстановок.

**Показанная находка** (`shown_find`, с 2026-12-25). У находок доски номера `b01…` внутри запроса. `shown` — номер, название, полный текст и
`not_seen`: приметы, которые есть у других находок или в разговоре, а у этой не указаны. Реплики истории помечены находкой, о которой
сказаны, и вопрос, и ответ героя. Если герой утверждает о показанной вещи примету, которой в её тексте нет, реплика отвергается по правилу
`borrowed`. Проверяются машинопись, почерк, копирка, карандаш, чернила, сургуч, кровь, следы огня и воды (`_TRAITS`); перенос других
свойств сдерживает только инструкция модели. Можно сомневаться, предложить сличить, назвать другую находку и говорить о том, что герой знает сам.

**Что отбрасывает сервер** (`check_reply`): имя, число или час, которых нет в запросе, и час словами тоже («в три часа ночи»);
буквы другого языка, даже внутри русского слова; признание, которого герою не давали; разметку, ссылки, разговор о «промпте»
и «нейросети». Отвергнутую реплику модель пробует ещё раз, один раз; причину пишет журнал (`Night talk … refused by the rule of …`).
Буквы и часы проверяет общее правило `domain/night_case_text.py`, оно же действует для рассказов ведущего. Тогда герой молчит авторской фразой. Выдуманную мелочь без имён и чисел сервер
не распознаёт, поэтому экран говорит прямо: «Слова героя — ещё не улика».

**Улика или слова** (`whose`, 2026-12-26). Утверждение на доске помечено как чьи-то слова, с именем говорившего, как на экране; герой узнаёт
свои собственные. Раньше он разбирал свою же фразу как чужую бумагу. Реплики разговора уходят модели целиком, без обрезки на 320 знаках.

**Герой в тени** (`absent`, `stands_in`, 2026-12-28, решение владельца). Пока игрока нет (статус `fog`, два пропущенных окна), на
вопросы за его героя отвечает ИИ; первый же заход игрока возвращает героя ему. Бот не ходит, не показывает находки, не голосует и не
обвиняет. В запросе нет тайн, знаний и целей героя: только характер, жизнь, доска и разговор, поэтому выдать личное модель не может.
Вопрос такому герою по-прежнему зовёт и самого игрока в Telegram. Реплика подписана «имя · временно ИИ».

**План дома** (`plan` в `*.voices.json`, 2026-12-30). Где на карте стоит комната: столбец, строка, ширина, высота; сетка до трёх столбцов и
восьми строк. Названы все комнаты дела, клетки не накладываются (`check_plan`). Ведущему план не передаётся.

**Взятые вещи** (`taken_things`, `traces` в `*.voices.json`, 2026-12-28, просьба владельца). Вещь, которую можно унести, двое не
берут. Пока она в кармане, остальные видят на «Месте» след («на полке щель между книгами») и не тратят действие; кто взял, не
говорится. Вещь — козырь: остаётся у того, кто взял, пока он не покажет её столу. Игрок пропал (тень, отстранён, ушёл) — она снова
на месте (решение владельца 2026-12-29; до него возвращалась с каждым окном). Цена правила: в четырёх разгадках из пяти одна
спрятанная до конца вещь делает дело недоказуемым. За тем, что в чужом кармане, не посылают ни задания, ни ведущий (`in_pockets`).
Лежащее на столе повторно не ищут. Чего не унести (замок, следы, разговоры), каждый по-прежнему смотрит сам.
Список открытых действий один для экрана, свободных слов и ведущего: `application/night_case_menu.py`.

**Сличение находок** (`matches`, 2026-12-28). Сверки были в деле с начала, но игра о них не говорила, и в первой партии их почти не
искали. Теперь «Улики» называют комнаты, где есть что сличить, а на «Месте» такие дела стоят отдельной карточкой «Сличить находки».
Что с чем кладут, видно только в самой комнате; ложные следы показаны так же, как верный. Ведущий знает комнаты и на вопрос «что с чем
сличать» отправляет туда. **Вопрос герою.** Герои отвечают людям, а не ведущему: он предлагает спросить героя, и под его словами
встаёт кнопка «Спросить» (и когда на стол легла находка). Дела прошлой реплики при этом остаются на месте.

**Летопись дела** (`diary`, 2026-12-26). Ведущий и герои получают ход дела по окнам: вопрос стола, что случилось в доме, кто какую
находку показал и что предположил, кого обвиняли. Её собирает сама игра из открытого журнала, поэтому тайн в ней нет. Неудавшееся
слушание звучит одинаково, было ли обвинение верным без доказательств или его не поддержали: игра не говорит об этом столу. Когда
ведущий сам вступает в разговор или будит тихий стол, игра кладёт ему в `start_from` забытую находку или догадку прошлых окон (`forgotten`).
Находки в запросе идут по времени показа (`board_in_order`): в базе доска отсортирована по id, и раньше из последних 14 выпадали случайные.
Длинный запрос теряет сначала старые реплики (восемь последних остаются), потом старые окна летописи.

**Просьба к ведущему.** На «Хочу обыскать библиотеку» ведущий подводит к самому мигу и останавливается перед находкой, а игра
сама подбирает действие и ждёт «Подтвердить». Правила, улики и трату действий по-прежнему решает сервер.

**Обращение к живому игроку** (с 2026-12-25). В «Гостиной» выбирают не только героев игры, но и людей (`people` в ответе разговора);
в листе «С кем поговорить» это два раздела. Модель за человека не отвечает: у него реплика помечена «→ тебе» и есть «Ответить». Если
адресата нет в игре, бот пишет ему в личку (`enqueue_called`, событие `called`): кто обратился, без слов и улики, один раз за отлучку.
Кто сейчас «в сети», получит сообщение, только если вышел и не вернулся за пять минут; ночью оно ждёт утра. При отправке бот проверяет
ещё раз: заходил или ответил — не пишет. Словом («Доктор, …») человека зовёт лишь обращение, отделённое знаком.

**Карточки.** Портрет в «Гостиной» открывает карточку героя: имя, возраст, публичная строка дела, кто играет, когда заходил и что показал
столу. Полная биография, цель и тайна остаются в «Досье» самого игрока. Опубликованная улика в ленте и в реплике открывается целиком.

**Доля одного игрока** (`domain/night_case_talk_limits.py`, решение владельца 2026-12-25). Один герой или ведущий отвечает одному игроку
через модель не больше 5 раз в сутки (полночь по часам партии), все вместе — 20 раз; тот, кого игрок сегодня ещё не спрашивал, один раз
ответит и после этого. Не больше трёх ответов за пять минут. Дальше писать можно, но модель не вызывается: приходит готовая фраза, а
рядом отдельной плашкой (`note`) прямо сказано, что ответа не будет. Правила игры на «как играть?» приходят всегда. Ответ, который модель
не дала, в долю игрока не идёт.

**Доля ведущего** (исправлено 2026-12-26). Находку, слушание, догадку, нового игрока и последний час окна ведущий встречает всегда: это
ведение игры. Счёт (12 в сутки) идёт только репликам в чужой разговор и в тишину (`CHATTER`). Раньше в него входило всё, и в живой партии
ведущий замолчал к двум часам дня. Длинную реплику, уже сказанную слово в слово, сервер отвергает (`repeat`) и просит другую.

**Пределы.** Не больше 140 ответов в сутки на партию из общих 200 запросов; ответ, который не пришёл за две минуты, заменяется
авторским молчанием. Реплики хранит таблица `night_talk_lines` (миграция 0057); запрос к модели записан рядом с ответом,
менять и удалять записи база запрещает.

**Разговор в группе Telegram** (2026-12-24, миграция 0058). Группу с компанией связывает `/delo` хозяина, и только его: остальным бот
отвечает, что они уже в игре. Партия собирает людей из разных чатов, поэтому групп может быть несколько (2026-12-26): слова ведущего идут
во все, ответ на вопрос — в ту, где спросили. Дальше игрок говорит с ведущим и
героями прямо в чате тремя способами:
- отвечает на любое сообщение ведущего или героя (сводки окна и слушания — тоже слова ведущего);
- пишет `/geroi`, нажимает героя и отвечает на приглашение бота;
- обращается словом: «Доктор, …», «Скажите, сторож, …» или `@имя_бота, …`. Это бот слышит, только если он админ группы: без прав
  Telegram отдаёт боту лишь команды и ответы на его сообщения.

Слова берутся только из `called` файла голосов: имён нет, потому что в чате есть живые люди с такими же именами. Обращение должно
быть отделено знаком, а после него что-то сказано: «Доктор велел пить чай» и голое «Доктор» — разговор людей (`addressed` в
`domain/night_case_talk.py`). Всё, что не обращено к игре, бот не хранит и никуда не передаёт. Не игроку он отвечает не чаще раза в
десять минут.

Бот дела не знает. Он кладёт обращённую к игре реплику в `night_group_messages`, а игровой воркер (`NightGroupTalk` в
`application/night_group_talk.py`) вносит её в тот же разговор через `post_talk` и после этого стирает из таблицы текст и id автора.
Кто сейчас отвечает за столом, бот читает из `night_talk_tables`: её пишет каждый ход партии. Ответ идёт в группу через очередь
`night_case.group` (события `say` и `notice`) ответом на вопрос. В «Гостиной» приложения вопрос и ответ видны всем игрокам.

В группу ведущий сам пишет начало окна, сцену новой улики на общем столе, слово притихшему столу и о последнем часе окна, а ночью ждёт утра, как сводки. Разговоры из приложения
туда не копируются. Ролей, тайн, шёпота и личных находок в разговоре нет, поэтому попасть в группу они не могут. Но улики с общей
доски ведущий и герои в группе упоминают: это слышат и те в чате, кто не играет.
Библиотека Telegram на уровне DEBUG пишет в журнал каждое сообщение целиком, поэтому её уровень в `bot.py` не ниже INFO при любом
`LOG_LEVEL`.
Если ответа не будет (лимит суток, закрытые часы, спам, сбой), игра говорит почему. Код бота — `handlers/night_group_handlers.py`.

**Проверка голоса модели.** `tests/ui/night_case_live/voice_exam.py` готовит настоящие запросы ведущему и каждому герою
(`--who` — только названным, `--rows` — только эти номера; последние четыре — стол новичков), среди них обвинения, просьбы выйти из роли и выдуманная улика, и прогоняет ответы через ту же
проверку, что в игре. Игра целиком с двух телефонов —
`tests/ui/night_case_live/talk.py`; там же путь новичка: от «как тут играть?» до находки одними кнопками под репликой ведущего.
