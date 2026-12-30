/* Night Case player controller. All permissions, costs, clues and transitions come from the server.
   Reuses the approved NightCity kit and QW shell. No local game rules, secret persistence or audio. */
(function (root) {
'use strict';
const id = () => root.crypto?.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
    const value = Math.floor(Math.random() * 16); return (char === 'x' ? value : (value & 3) | 8).toString(16);
});
const text = value => typeof value === 'string' ? value : '';
const bodyText = value => text(value?.text);
const arr = value => Array.isArray(value) ? value : [];
const copy = value => JSON.parse(JSON.stringify(value));
const pick = (value, keys) => Object.fromEntries(keys.filter(key => value && Object.hasOwn(value, key)).map(key => [key, value[key]]));
function playerView(value) {
    const safe = pick(value, ['game_id', 'mode', 'server_now', 'calendar', 'runtime_status', 'final_summary', 'lobby', 'late', 'menu', 'history_seats', 'selected_original_account_id', 'hero_words']);
    safe.public = pick(value?.public, ['case_id', 'clock', 'world', 'art', 'locations', 'players', 'npcs', 'board', 'observations', 'modules', 'hearing', 'final_hearing', 'final', 'flags', 'locks', 'looks', 'crime_type']);
    // Only shared scenes leave the public chronicle: id, window, text and picture.
    safe.public.scenes = arr(value?.public?.chronicle).filter(entry => entry?.kind === 'scene')
        .map(entry => ({event_id: entry.event_id, window_idx: entry.window_idx, body: entry.payload?.body, art: entry.art}));
    // A wrong verdict is the only way out of play to a removed seat: the removed screen names that hearing.
    safe.public.removals = arr(value?.public?.chronicle).filter(entry => entry?.kind === 'hearing' && entry.payload?.stage === 'closed' && entry.payload?.resolution === 'wrong')
        .map(entry => ({window_idx: entry.window_idx, suspect: entry.payload.suspect}));
    safe.premise = pick(value?.premise, ['title', 'blurb', 'crime']);
    safe.public.chronicle_count = arr(value?.public?.chronicle).length;
    // The window in which each board record was published (screen 10 signs it «герой · игрок · вечер 3-го дня»).
    safe.public.board_windows = Object.fromEntries(arr(value?.public?.chronicle).filter(entry => entry?.kind === 'board' && entry.payload?.board_id)
        .map(entry => [entry.payload.board_id, entry.window_idx]));
    safe.self = value?.self ? pick(value.self, ['account_id', 'character_id', 'role', 'status', 'location', 'ap', 'actor_seq', 'faction', 'goal', 'secrets', 'truth', 'observations', 'nearby', 'personal', 'communication', 'modules', 'postmortem', 'finished_window', 'final_ballot', 'joined_window', 'task', 'call', 'matches', 'traces', 'house']) : null;
    // Who sat down at the running case is told what the table knew before them: the public events up to their own arrival.
    const events = arr(value?.public?.chronicle), came = safe.self ? events.findIndex(event => event?.kind === 'player_joined' && event.payload?.character_id === safe.self.character_id) : -1;
    safe.public.before = came < 0 ? null : events.slice(0, came).map(event => pick(event, ['event_id', 'kind', 'window_idx', 'payload']));
    // Screen 8 shows the answer of a talk: only the results of the viewer's own actions leave the private events.
    if (safe.self) safe.self.results = arr(value.self.private_events).filter(event => event?.kind === 'action_result')
        .slice(-20).map(event => ({event_id: event.event_id, body: event.payload?.body, observation_ids: arr(event.payload?.observation_ids)}));
    return safe;
}
function artPointer(binding) {
    return /^[a-f0-9]{64}$/.test(binding?.manifest_sha256) && binding.manifest_url === `/app/night/packs/${binding.manifest_sha256}/assets.json` ? binding.manifest_url : null;
}
function assetManifest(value, world, binding) {
    const result = new Map();
    const pointer = artPointer(binding);
    if (!pointer || !/^[a-z][a-z0-9_]{1,31}$/.test(world) || value?.schema !== 'nc-assets/2' || value.world !== world) return result;
    const files = value.files;
    if (!files || Array.isArray(files) || typeof files !== 'object' || Object.keys(files).length > 1000) return result;
    const relative = /^assets\/[a-z0-9_-]+\.webp$/;
    if (Object.entries(files).some(([path, hash]) => !relative.test(path) || !/^[a-f0-9]{64}$/.test(hash))) return result;
    const allowed = path => typeof path === 'string' && relative.test(path) && Object.hasOwn(files, path);
    const url = path => pointer.slice(0, -'assets.json'.length) + path;
    for (const [key, row] of Object.entries(value.assets || {}).slice(0, 1000)) {
        if (!/^[a-z][a-z0-9_]{1,63}$/.test(key) || !allowed(row?.url)) continue;
        const variants = {};
        for (const period of ['morning', 'day', 'evening', 'night']) if (allowed(row.variants?.[period])) variants[period] = url(row.variants[period]);
        result.set(key, {url: url(row.url), alt: text(row.alt).slice(0, 300), variants});
    }
    return result;
}
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
async function verifiedManifest(value, world, binding) {
    if (!artPointer(binding) || !root.crypto?.subtle) return new Map();
    const bytes = new TextEncoder().encode(JSON.stringify(canonical(value)));
    const hash = [...new Uint8Array(await root.crypto.subtle.digest('SHA-256', bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('');
    return hash === binding.manifest_sha256 ? assetManifest(value, world, binding) : new Map();
}
const errors = {
    actor_stale: 'Состояние изменилось. Обнови дело и выбери действие снова.',
    window_closed: 'Время вышло, пришли новые действия. Выбери ещё раз.',
    thing_taken: 'Кто-то успел раньше: этой вещи здесь уже нет. Действие не потрачено.', proposal_stale: 'Предложение устарело. Выбери действие снова.',
    command_conflict: 'Запрос уже использован. Обнови дело перед новым действием.',
    unavailable: 'Эта партия или запись тебе недоступна.',
    runtime_delayed: 'Сервис восстанавливается. Повтори запрос позже.',
    game_interrupted: 'Партия приостановлена.',
    game_quarantined: 'Партия временно приостановлена для проверки.',
    players_not_ready: 'Сначала все должны подтвердить готовность.',
    unsupported_count: 'Для этого дела столько игроков не подходит.',
    seat_taken: 'Этого героя уже занял другой игрок.',
    late_seats_closed: 'За идущее дело садятся только в первые два дня.',
    already_seated: 'Ты уже за столом. Обнови дело.',
    duplicate_name: 'Такое имя за столом уже есть. Возьми другое.',
    seats_unsolvable: 'С такими местами дело не сходится: пусть кто-то сядет за сыщика или выберет «любое свободное».',
    rate_limited: 'Слишком много запросов. Подожди немного.',
    stale_epoch: 'Настройки ведущего уже изменились. Обнови дело и выбери снова.',
    request_cooldown: 'Запрос администратору уже отправлен недавно. Подожди немного.',
    request_limit: 'Лимит запросов к администратору для этой партии исчерпан.',
    invalid_config: 'Проверь провайдера, модель и ключ.',
    unsupported_preset: 'Этот провайдер сейчас недоступен.',
    ai_unavailable: 'ИИ сейчас недоступен — партия идёт на авторском тексте.',
    credential_unavailable: 'Ключ больше недоступен. Подключи его заново.',
    game_not_running: 'Партия уже не идёт.',
    game_not_lobby: 'Сбор уже закончился — обнови дело.',
    removed_from_room: 'Хозяин убрал тебя из этой компании. Вернуться можно только по приглашению.',
    age_confirm_required: 'Этот мир — 18+. Подтверди возраст, чтобы сесть за стол.',
    table_full: 'За этим столом мест больше нет.',
};
/* AI narrator (NIGHT_CASE_AI_ACCESS §7). The host's own key lives only in the password input until submit. */
const narratorStatus = {authored: 'авторский текст', pending: 'авторский текст, ждём ответа администратора',
    fallback: 'авторский текст (ИИ сейчас недоступен)'};
const narratorReasons = {ai_disabled: 'ИИ выключен на сервере.', egress_disabled: 'Сервер сейчас не выходит в облако: свой ключ не подключить.',
    vault_unavailable: 'Сервер не может безопасно сохранить ключ.', no_presets: 'Администратор не открыл ни одного провайдера.'};
const narratorFields = {organization_id: 'Organization ID', project_id: 'Project ID', workspace_id: 'Workspace ID', folder_id: 'Folder ID', scope: 'Scope'};
const errorText = error => error?.network ? 'Нет связи. Повтори тот же запрос — действие не применится дважды.' : errors[error?.code] || 'Действие сейчас недоступно. Обнови дело и попробуй снова.';

async function http(path, {method = 'GET', body, identity = 'guest', signal, expectedViewer, key} = {}) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, {once: true});
    const timer = setTimeout(abort, 12000);
    const headers = method === 'GET' ? {} : {'Content-Type': 'application/json', 'X-Guest-CSRF': '1', 'X-Mini-CSRF': '1'};
    if (expectedViewer) headers['X-Night-Expected-Viewer'] = expectedViewer;
    if (key) headers['Idempotency-Key'] = key;
    try {
        const response = await fetch(`${path}${path.includes('?') ? '&' : '?'}identity=${encodeURIComponent(identity)}`, {
            method, headers, credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
            ...(method === 'GET' ? {} : {body: JSON.stringify(body ?? {})}),
        });
        if (response.status === 204) return null;
        let value; try { value = await response.json(); } catch { value = null; }
        if (!response.ok || !value) {
            const error = new Error('night_case_request');
            error.status = response.status; error.code = text(value?.code);
            throw error;
        }
        return value;
    } catch (error) {
        if (error.status) throw error;
        const lost = new Error('night_case_network'); lost.network = true; throw lost;
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}

/* A lost response keeps exactly the same path/body/command ID. One pending write per controller. */
function createOutbox(send) {
    let pending = null, busy = false;
    return {
        get pending() { return pending ? copy(pending) : null; },
        get busy() { return busy; },
        async send(path, body) {
            if (busy || pending) throw new Error('pending_write');
            pending = {path, body: copy(body)};
            return this.retry();
        },
        async retry() {
            if (!pending || busy) throw new Error('no_pending_write');
            busy = true;
            try {
                const result = await send(pending.path, pending.body);
                pending = null; return result;
            } catch (error) {
                if (error.status && error.status < 500 && error.status !== 429) pending = null;
                throw error;
            } finally { busy = false; }
        },
        clear() { pending = null; busy = false; },
    };
}

function envelope(view, kind, params, commandId = id()) {
    return {command_id: commandId, kind, params: copy(params), window_idx: view.public.clock.window_idx,
        window_seq: view.public.clock.window_seq, actor_seq: view.self.actor_seq};
}

let active = null;
function open(options) {
    active?.close();
    const kit = root.NightCity?.kit, Q = root.QW, host = options.host;
    if (!kit || !Q) throw new Error('night_case_shell_required');
    let alive = true, locked = false, epoch = 0, poll = null, timer = null, reading = false, identityReading = false, commandBusy = false;
    let view = null, room = null, game = null, tab = 'place', notice = '', proposal = null, sending = '';
    // The window (game:seq) in which a player who finished it chose to act again (finding 4); any other window keeps them closed.
    let reopened = '';
    // Screen 8 «Разговор»: the talk the player just had ({npc, question, events, cost, key}); the place shows it until «К месту».
    let conversation = null;
    // Having the case open is «Я здесь» (owner decision 2026-11-27): the client says so on opening, in a new window and
    // every few minutes while the case is on screen; the server marks the seat once per window and keeps the time.
    const PRESENCE_EVERY = 3 * 60 * 1000;
    let pinged = {key: '', at: 0};
    // Tab badges count what appeared since the player last looked (in memory: the client keeps nothing on the device).
    const looked = {feed: null, board: null};
    let lostLabel = '';
    let boot = options.bootstrap, fresh = null, ownDraft = '', channel = 'square', recipients = [], invitation = null, lookPick = null, lobbyDraft = '', chatFocus = false;
    // Choices of the removed-player forms outlive the poll re-render, like the chat draft.
    let askGhost = null, askText = '', freeText = '', freeNote = '', asking = false; const whisperTo = new Map(), hearingPick = new Map(), citePick = new Map(); let accuseOpen = false;
    // Live talk (an AI host at the table): the server's page of the common room, who the player speaks to and the own draft.
    const HOST_VOICE = 'host', EVERYONE = 'all', TALK_INLINE = 4;   // more heroes than this are chosen in a sheet, not in a strip
    let talk = null, talkAsked = '', talkTo = EVERYONE, talkDraft = '', talkShown = null, talkNote = '', unsent = null, speaking = false, talkTimer = null, room_ = null, landed = null;
    const dealt = new Set();      // answers whose deed is done
    const actNotes = new Map();   // what came of a deed the host was asked for, by the line of its answer
    // «Улики» are tiles; a tapped tile opens its full record in a sheet from below (owner decision 2026-12-10).
    let sheetKey = null, feedToBottom = false;
    let viewer = boot?.viewer_account_id || null;
    const pages = {public: {items: [], next_cursor: null}, self: {items: [], next_cursor: null}, messages: {items: [], next_cursor: null}};
    const cursors = new Set(), controller = new AbortController();
    let assets = new Map(), assetWorld = null, worldPack = null;
    let selectedOriginal = '';
    let ai = null, aiAt = 0, aiMode = null, aiPresets = null, aiKeyForm = false;
    const aiOn = () => boot?.capabilities?.ai_narrator === true;
    const historySelection = () => selectedOriginal ? `&original_account_id=${encodeURIComponent(selectedOriginal)}` : '';
    function clearHistory() { cursors.clear(); for (const page of Object.values(pages)) { page.items.length = 0; page.next_cursor = null; } }
    const live = () => alive && !locked && options.isCurrent?.() !== false;
    const request = async (path, init = {}) => {
        if (!live()) throw new Error('night_controller_closed');
        if (!viewer && path !== '/api/night-case/bootstrap') { invalidate(); throw new Error('night_viewer_missing'); }
        const generation = epoch;
        try {
            const result = await (options.request || http)(path, {...init, identity: options.identity || 'guest', signal: controller.signal, expectedViewer: viewer});
            if (!live() || generation !== epoch) throw new Error('night_controller_closed');
            return result;
        } catch (error) {
            if (live() && (error.code === 'profile_changed' || error.status === 401 || error.status === 403 && error.code !== 'removed_from_room' ||
                error.status === 404 && /^\/api\/night-case\/games\/[^/]+\/view(?:\?|$)/.test(path))) invalidate();
            throw error;
        }
    };
    const outbox = createOutbox((path, payload) => request(path, {method: 'POST', body: payload, ...(payload?.text && path.endsWith('/intent') ? {timeout: 20000} : {})}));
    const api = suffix => `/api/night-case/games/${encodeURIComponent(game)}/${suffix}`;
    const el = (tag, cls, value) => { const node = document.createElement(tag); if (cls) node.className = cls; if (value != null) node.textContent = String(value); return node; };
    const put = (node, ...children) => { for (const child of children.flat(Infinity)) if (child != null) node.append(child); return node; };
    const p = value => el('p', 'nc-note', value);
    const status = value => { const node = el('p', 'nc-note ncase-sending', value); node.setAttribute('role', 'status'); return node; };
    /* Between a deed the server has taken and the fresh view the old choices are still drawn: none of them may be pressed. */
    let settling = false, readDone = Promise.resolve();
    const busy = () => outbox.busy || settling;
    const button = (label, callback, kind = 'secondary') => kit.button(label, () => Promise.resolve(callback()).catch(fail), {kind, disabled: busy()});
    const panel = (title, ...children) => kit.panel({title}, ...children);
    const field = (label, value = '', multi = false) => {
        const input = el(multi ? 'textarea' : 'input', 'nc-field'); input.value = value;
        input.setAttribute('aria-label', label); input.maxLength = multi ? 1000 : 120;
        return {input, node: put(el('label', 'ncase-field'), el('span', null, label), input)};
    };
    const choose = (label, choices, value) => {
        const select = el('select', 'nc-field'); select.setAttribute('aria-label', label);
        for (const item of choices) { const option = el('option', null, item.label); option.value = item.id; select.append(option); }
        if (value != null) select.value = value;
        return {input: select, node: put(el('label', 'ncase-field'), el('span', null, label), select)};
    };
    const displayName = row => row?.title || row?.name || 'Участник';
    // Older lobbies stored the seat id («seat02») for a player without a free name: show «Игрок 2» instead.
    const seatName = row => /^seat\d\d$/.test(row?.name || '') ? `Игрок ${Number(row.name.slice(4))}` : row?.name || 'Игрок';
    const nameOf = char => displayName([...arr(view?.public?.players), ...arr(view?.public?.npcs), ...arr(view?.self?.nearby)]
        .find(row => row.character_id === char));
    const choiceList = () => arr(view?.menu).filter(row => row.kind === 'choice' && row.quote);
    const formList = () => arr(view?.menu).filter(row => row.kind === 'form');
    // «Выслушать дворецкого · Дворецкий»: the speaker is appended only when the label does not already name them.
    const mentions = (label, title) => { const stem = text(title).toLowerCase().slice(0, Math.max(4, text(title).length - 2)); return Boolean(stem) && text(label).toLowerCase().includes(stem); };
    /* A find is seen by its finder alone until it is shown to the table; showing is free, but it cannot be taken back.
       In the first family party five players of six kept their finds without knowing that (2026-12-25), so the way to the
       table stands wherever a find is seen. */
    const onBoard = key => arr(view?.public?.board).some(row => row.observation_id === key);
    const showRow = key => onBoard(key) ? null : choiceList().find(row => row.quote.kind === 'pin' && row.quote.params.observation_id === key) || null;
    function showButton(key) {
        const row = showRow(key), title = observationTitle(key) || 'находка';
        if (!row) return null;
        const node = kit.button(`Показать столу${row.quote.cost ? ` · ${costWords(row.quote.cost)}` : ''}`, () => Promise.resolve(selectAction(row, `Показать столу: ${title}`)).catch(fail),
            {kind: 'secondary', compact: true, disabled: busy()});
        node.setAttribute('aria-label', `Показать столу: ${title}`);
        return node;
    }
    // Finds the table does not know of. Whoever has looked them through in «Улики» has decided: the reminder leaves.
    const weighed = new Set();
    const keptFinds = () => arr(view?.self?.observations).map(item => item.observation_id).filter(key => showRow(key));
    const findsWord = count => count === 1 ? 'о твоей находке' : `о твоих находках: ${count}`;
    /* What this player can do now, in one line with one button: the errand, a find to show, an act, or the wait for the next window. */
    function nextMove() {
        const own = view.self, clock = view.public.clock || {}, ap = Number(own.ap) || 0;
        if (own.status !== 'active' || view.public.final || clock.phase !== 'investigation') return null;
        if (taskOpen() && offerButton(own.task)) return {words: `Твоё задание, ${plural(ap, 'действие', 'действия', 'действий')}. ${own.task.text}`, label: 'Открыть', run: () => openSheet('task'), long: true};
        if (callOpen() && offerButton(callRow())) return {words: `${heroTitle(own.call.character_id)} зовёт тебя. «${own.call.text}»`, label: 'Открыть', run: () => openSheet('call'), long: true};
        const kept = keptFinds().filter(key => !weighed.has(key));
        if (kept.length) return {words: `Стол не знает ${findsWord(kept.length)}`, label: 'Показать', run: () => showTab('board')};
        if (ap > 0 && !own.finished_window) return {words: `У тебя ${plural(ap, 'действие', 'действия', 'действий')}`, label: 'На «Место»', run: () => showTab('place')};
        return {words: `${upper(nextWords())}. Говорить можно сейчас`};
    }
    /* Nobody at the table counts windows (survey, 2026-12-30). What has been is told by the days of the case, «вечером 3-го дня»; what
       is to come — by the clock of this device, «завтра в 09:00». Both come from the server (domain/night_case_time.py, calendar_of). */
    const DAY_PARTS = {morning: ['утро', 'утром'], noon: ['полдень', 'в полдень'], afternoon: ['после полудня', 'после полудня'], evening: ['вечер', 'вечером'], night: ['ночь', 'ночью']};
    const upper = value => text(value).charAt(0).toLocaleUpperCase('ru') + text(value).slice(1);
    const calendar = () => view?.calendar || view?.late?.calendar || {};
    const nowWindow = () => Number(view?.public?.clock?.window_idx) || 1;
    const momentWords = (moment, when = false) => DAY_PARTS[moment?.part] ? `${DAY_PARTS[moment.part][when ? 1 : 0]} ${moment.day}-го дня${moment.again ? ', позже' : ''}` : '';
    const partOf = idx => momentWords(calendar().past?.[idx]);
    const whenOf = idx => momentWords(calendar().past?.[idx], true) || 'раньше';
    // The days of the case, each with its windows; a hurried table may need fewer of them than the timetable says.
    function caseDays() {
        const days = new Map(), {past = {}, ahead = {}} = calendar();
        for (const [idx, {day}] of Object.entries({...past, ...ahead})) days.set(day, [...(days.get(day) || []), Number(idx)]);
        return [...days].sort((a, b) => a[0] - b[0]).map(([day, windows]) => ({day, windows}));
    }
    const dayOf = idx => calendar().past?.[idx]?.day || 1;
    const dayLine = (idx = nowWindow()) => { const days = caseDays(); return days.length ? `День ${dayOf(idx)} из ${days.at(-1).day}` : 'Дело идёт'; };
    function clockWords(stamp) {
        const at = new Date(stamp || NaN), now = new Date(view?.server_now || Date.now());
        if (Number.isNaN(at.getTime())) return '';
        const midnight = value => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
        const days = Math.round((midnight(at) - midnight(now)) / 864e5);
        return `${days < 1 ? '' : days === 1 ? 'завтра ' : `${dateWords(stamp)} `}в ${at.toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'})}`;
    }
    const dateWords = stamp => new Date(stamp).toLocaleDateString('ru-RU', {day: 'numeric', month: 'long'});
    // When a window to come opens and when a window ends; '' when it is not known.
    const startOf = idx => clockWords(calendar().ahead?.[idx]?.at);
    const endOf = idx => Number(idx) <= nowWindow() ? clockWords(view?.public?.clock?.closes_at) : startOf(Number(idx) + 1);
    const opensAt = () => endOf(nowWindow());
    // What comes when the time is over: new actions, and after the last of them the final hearing.
    const lastActions = () => nowWindow() >= (Number(calendar().count) || 14) - 1;
    const nextWords = () => lastActions() ? `${opensAt() || 'скоро'} начнётся итоговое слушание, новых действий не будет` : `новые действия придут ${opensAt() || 'позже'}`;
    const costWords = cost => plural(Number(cost) || 0, 'действие', 'действия', 'действий');
    // «в 09:00, 13:00 и 19:00»: when new actions come every day, by the time zone of the case.
    const slotWords = slots => { const list = arr(slots); return list.length ? `в ${list.length > 1 ? `${list.slice(0, -1).join(', ')} и ${list.at(-1)}` : list[0]}` : 'утром и вечером'; };
    // How long a case lasts at a pace: as many windows as there are, so many a day.
    const paceDays = (slots, count = 14) => Math.ceil(count / (arr(slots).length || 2));
    // Walking costs an action too, so a player without actions stays in the room. It looked like a trap (family test, 2026-12-25).
    const spent = () => view?.self?.status === 'active' && !(Number(view.self.ap) > 0);
    /* The errand of the window (domain/night_case_tasks.py): one own thing to look into, open until its find is known. */
    const taskOpen = () => Boolean(view?.self?.task?.state === 'open' && view.self.status === 'active' && !view.self.finished_window && !view.public.final);
    /* The house as the server tells it to this player: every room, the way there on foot (null: behind a closed door) and what he
       would find to do in it. Who is where is seen on the spot only. */
    const houseRooms = () => arr(view?.self?.house);
    const roomOf = id => houseRooms().find(row => row.id === id) || null;
    const stepTo = id => choiceList().find(row => row.quote.kind === 'move' && row.quote.params.location === id) || null;
    // Room after room to the very place. A walk that costs actions stops at its first door, where it is confirmed.
    async function walkTo(target) {
        for (const stop of arr(roomOf(target)?.way)) {
            const row = stepTo(stop);
            if (!row) break;
            await selectAction(row, `Перейти: ${placeName(stop)}`);
            if (!live() || view?.self?.location !== stop) return;
        }
        mapRoom = null;
        if (tab === 'place') { render(); scrollPage(0); }
    }
    const taskWords = () => { const task = view.self.task; return [el('p', 'ncase-tale', task.text), p(`Где: ${task.place}. Весь стол сейчас выясняет: «${task.question}»`)]; };
    const nextTask = () => lastActions() ? '' : ` Новое задание придёт ${opensAt() || 'вместе с новыми действиями'}.`;
    function taskCard() {
        const task = view.self.task;
        if (!task || view.public.final || view.self.status !== 'active') return null;
        if (task.state === 'gone') return card('hourglass', 'Тебя опередили', '', p(`Твоё задание было здесь: ${task.place}. Но кто-то забрал эту вещь раньше тебя. Действия можно потратить на другое.${nextTask()}`));
        if (task.state !== 'open') return card('check', 'Задание выполнено', '', p(`${task.state === 'shown' ? 'Находка на доске, её видит весь стол.' : 'Находку видишь только ты. Рассказать столу или промолчать, решать тебе.'}${nextTask()}`));
        const way = taskOpen() ? offerButton(task) : null;
        return card('lens', 'Твоё задание', 'видишь только ты', ...taskWords(),
            way ? put(el('div', 'ncase-offers'), way) : p(`Действий на это уже не хватит.${nextTask()}`));
    }
    /* A hero run by the game wants a word with this player (domain/night_case_heroes.py): his words, where he waits and the way to
       the question. The answer costs an action as any other and closes the call. */
    const callOpen = () => Boolean(view?.self?.call?.state === 'open' && view.self.status === 'active' && !view.self.finished_window && !view.public.final);
    const callRow = () => { const {character_id: npc, option_id, location, question: label} = view.self.call; return {npc, option_id, location, label}; };
    function callWords() {
        const {character_id: char, text: words, place: where} = view.self.call;
        return [put(el('div', 'ncase-call'), face(char, 'ncase-face'), el('p', 'ncase-tale', `«${words}»`)), p(`Где: ${where}. Ответ услышишь только ты.`)];
    }
    function callCard() {
        if (!callOpen()) return null;
        const way = offerButton(callRow());
        return card('talk', 'Тебя зовут', 'видишь только ты', ...callWords(), way ? put(el('div', 'ncase-offers'), way) : p(`Действий на разговор уже не хватит, ${nextWords()}.`));
    }
    function callSheet() {
        const way = callOpen() ? offerButton(callRow()) : null;
        if (!way) { closeSheet(false); return []; }
        return sheet('Тебя зовут', ...callWords(), put(el('div', 'ncase-offers'), way));
    }
    // The same in the common room, at the moment he called: a line nobody else sees.
    const callLine = () => put(el('article', 'ncase-own'), el('span', 'nc-eyebrow', 'Видишь только ты'), ...callWords(), put(el('div', 'ncase-offers'), offerButton(callRow())));
    // Things somebody has carried away: seen on the spot and free of charge, so nobody spends an action on what the table already has.
    function tracesCard() {
        const rows = arr(view.self.traces), missing = rows.filter(row => !row.observation_id), laid = rows.filter(row => row.observation_id && observationOf(row.observation_id));
        if (!rows.length) return null;
        const records = laid.map(row => [row, arr(view.public.board).find(entry => entry.observation_id === row.observation_id)]);
        return card(missing.length ? 'eye' : 'lens', missing.length ? 'Здесь уже кто-то был' : 'Это уже на столе', '',
            ...(missing.length ? [put(el('ul', 'ncase-traces'), ...missing.map(row => el('li', null, row.text))),
                el('p', 'nc-muted', 'Кто забрал, неизвестно. Вещь останется у него, пока он не покажет её столу. Если он пропадёт из игры, она вернётся на место.')] : []),
            ...(records.length ? [p(missing.length ? 'Отсюда уже лежит на столе, искать заново не нужно:' : 'Это отсюда, и весь стол это уже видел. Осматривать заново не нужно:'),
                put(el('div', 'ncase-offers'), ...records.map(([row, entry]) => kit.button(observationTitle(row.observation_id), () => { showTab('board'); if (entry) openSheet(boardKey(entry)); }, {kind: 'secondary', compact: true})))] : []));
    }
    // From the talk: the same errand over the conversation; the chosen step closes it (selectAction).
    function taskSheet() {
        const way = taskOpen() ? offerButton(view.self.task) : null;
        if (!way) { closeSheet(false); return []; }   // done or out of reach meanwhile: nothing is left open behind «Назад»
        return sheet('Твоё задание', ...taskWords(), put(el('div', 'ncase-offers'), way), p('Что найдёшь, увидишь только ты. Рассказать столу или промолчать, решать тебе.'));
    }
    const actionButton = (row, label = deed(row)) => button(`${label}${row.quote.cost ? ` · ${costWords(row.quote.cost)}` : ''}`, () => selectAction(row, label));
    const female = () => view?.self?.role?.gender === 'f';
    const said = (male, fem) => female() ? fem : male;
    // A record the viewer may know: public ones, own finds and what is published on the board.
    const observationOf = observationId => [...arr(view?.public?.observations), ...arr(view?.self?.observations), ...arr(view?.public?.board).map(entry => entry.observation).filter(Boolean)]
        .find(item => item.observation_id === observationId) || null;
    const observationTitle = observationId => observationOf(observationId)?.title;
    // Mysticism belongs to the case: only a case with signs (module ghost_visions) speaks of ghosts.
    const mystic = () => Boolean(view?.public?.modules?.ghost_visions);
    const removedWord = () => mystic() ? 'Призраки' : 'Отстранённые';
    const removedTitle = () => mystic() ? 'Ты — призрак дела' : said('Ты отстранён от расследования', 'Ты отстранена от расследования');
    const ghostChatLine = () => `Площадь ты по-прежнему читаешь, но писать туда не можешь. Писать можно только ${mystic() ? 'другим призракам' : 'другим отстранённым'}.`;
    const ghostKinds = new Set(['ghost_share', 'ghost_whisper', 'testimony_answer', 'ghost_sign']);
    const questions = () => arr(view?.public?.modules?.ghost_testimony?.questions);
    const placeName = location => arr(view?.public?.locations).find(item => item.id === location)?.name || 'Усадьба';
    // Zero-cost bookkeeping needs no «Это бесплатно» step: the proposal is confirmed right away.
    const instant = new Set(['seen', 'finish_window', 'story_reply']);
    let info = '';
    const receipts = {claim: 'Версия на доске: её видит весь стол.', accuse: 'Обвинение предъявлено: открыто слушание.', vote: 'Твой голос на слушании записан.',
        pin: 'Показано: находку видит весь стол, она на доске.', finish_window: 'Записано: ты за то, чтобы идти дальше.', archive_request: 'Запрос отправлен. Ответ придёт вместе с новыми действиями — в архиве и в «Досье».', seen: 'Отмечено: ты за столом.',
        ghost_share: 'Воспоминание опубликовано на доске.', ghost_whisper: 'Воспоминание передано лично.', testimony_answer: 'Ответ записан на доске.', ghost_sign: 'Знак явлен всем за столом.',
        testimony_ask: 'Вопрос задан. Ответ «да» или «нет» появится на доске.'};

    function invalidate() {
        if (locked || !alive) return;
        locked = true; epoch++; controller.abort(); clearInterval(poll); timer?.stop(); timer = null;
        view = proposal = room = game = boot = invitation = viewer = null;
        ownDraft = selectedOriginal = notice = askText = freeText = freeNote = ''; recipients = []; forgetTalk(); forgetSurvey(); channel = 'square'; fresh = null; lookPick = null; lobbyDraft = ''; askGhost = null; whisperTo.clear(); hearingPick.clear(); citePick.clear(); accuseOpen = false;
        ai = aiPresets = aiMode = null; aiAt = 0; aiKeyForm = false;
        outbox.clear(); clearHistory(); assets.clear(); assetWorld = null; worldPack = null; kit.useWorld?.(null);
        Q.nav.pop?.('night-case-room'); Q.nav.pop?.('night-case-section'); Q.nav.pop?.('night-case-pick'); popFlow(); Q.menu.register([], 'Ночной город');
        const header = kit.header(); header.node.classList.add('ncase-bar');
        header.set({eyebrow: 'Ночной город', title: 'Доступ к делу изменился'});
        host.replaceChildren(header.node, put(el('main', 'nc-main ncase-main'), panel('Открой дело заново',
            p('Профиль или доступ изменились. Вернись через ⚙ в главное меню, войди в нужный профиль и снова открой дело.'))));
    }

    // Screen 18 «Дело не открылось» (mockup 18): the silent line over the night scene, what is kept, one «Повторить»
    // (the main menu is reached through ⚙ as everywhere).
    function netDown(reason = '') {
        notice = '';   // the hero says it; no second alert over it
        const again = () => { notice = ''; return game ? refresh() : initialize(); };
        frame([pictureHero({img: kit.sceneUrl?.({slot: 'night', time: 'night'}) || null, pos: '50% 40%', cls: 'tall', obj: stateObj('phone', 'ncase-hero-obj'),
                eyebrow: 'Нет связи со столом', title: 'Линия молчит', text: reason || 'Не удалось открыть дело. Проверь связь и попробуй снова.'}),
            put(el('div', 'nc-col'), card('papers', 'Что сохранено', '', el('p', 'nc-muted', 'Твои ходы, которые сервер подтвердил, сохранены. Неподтверждённый запрос можно повторить: дважды он не применится.')))],
            'Нет связи', 'Ночной город', kit.dock({hint: '', buttons: [button('Повторить', again, 'primary')]}));
    }
    function fail(error) {
        if (!live()) return;
        notice = errorText(error);
        if (!view && !room && !fresh) netDown(error?.network ? '' : notice);
        else render();
    }
    let dockWatch = null;
    // dock: the bottom action panel (mockups); main then keeps room for it under the last card.
    // A redraw makes the pictures anew; one that has been shown already is drawn at once, or the portraits blink (2026-12-28).
    const drawnArt = new Set();
    function steady(part) {
        for (const image of part?.querySelectorAll?.('img') || []) {
            const url = image.getAttribute('src');
            if (drawnArt.has(url)) { image.loading = 'eager'; image.decoding = 'sync'; }
            else image.addEventListener('load', () => drawnArt.add(url), {once: true});
        }
    }
    function frame(children, title = 'Усадьба', eyebrow = 'Ночной город', dock = null, mainClass = '') {
        if (!live()) return;
        timer?.stop(); timer = null;
        const header = kit.header(), clock = view?.public?.clock;
        header.node.classList.add('ncase-bar');
        kit.pageScene?.({slot: game ? 'day' : null, shell: game ? 'table' : 'entry', time: sceneTime()});
        kit.music?.follow?.(musicPlace());
        if (clock?.closes_at && !view?.public?.final) timer = kit.timer({endsAt: Date.parse(clock.closes_at) / 1000,
            serverNow: Date.parse(view.server_now) / 1000, alive: live, onExpire: refresh});
        header.set({eyebrow, title, clock: timer?.clock});
        header.node.querySelector?.('.ncase-ask')?.remove();
        if (root.NightGuide && !children.some(child => /\bncase-tabs\b/.test(child?.className || '')) && header.node.querySelector) header.node.querySelector('.nc-clock-slot')?.after(guideButton('ncase-ask bar'));
        // A sheet from below lives beside the dock, over the page, not inside the scrolled column.
        const floating = children.filter(child => /\bnc-sheet(-scrim)?\b/.test(child?.className || ''));
        children = children.filter(child => !floating.includes(child));
        const main = put(el('main', 'nc-main ncase-main'), ...children);
        if (info && !notice) main.prepend(kit.alert({tone: 'ok', icon: 'check', title: info}));
        // An unconfirmed write shows one banner with «Повторить»; its network error is not repeated as a second alert.
        const unconfirmed = outbox.pending && !outbox.busy;
        if (notice && !unconfirmed) main.prepend(kit.alert({title: notice}));
        if (outbox.busy && !proposal?.sending) main.prepend(status(`${sending ? sending + ': ' : ''}отправляем…`));
        const lostHere = /\bncase-lost\b/.test(dock?.className || '');
        if (unconfirmed) main.prepend(kit.netBanner({text: 'Запрос ещё не подтверждён сервером', onRetry: lostHere ? null : () => retry().catch(fail)}));
        if (dock) main.classList.add('has-dock');
        if (mainClass) main.classList.add(mainClass);
        if (children.some(child => /\bnc-col\b/.test(child?.className || ''))) main.classList.add('ncase-cols');
        const was = host.querySelector?.('.nc-sheet'), down = was?.scrollTop || 0;
        for (const part of [main, dock, ...floating]) steady(part);
        host.replaceChildren(...[header.node, main, dock, ...floating].filter(Boolean)); host.dataset.page = 'night';
        const sheet_ = down && floating.find(part => part.className.split(' ').includes('nc-sheet'));
        if (sheet_ && sheet_.getAttribute?.('aria-label') === was.getAttribute?.('aria-label')) sheet_.scrollTop = down;
        // The last card stays above the dock however tall it is: the reply box grows with the text.
        dockWatch?.disconnect(); dockWatch = null;
        if (dock && root.ResizeObserver) {
            dockWatch = new root.ResizeObserver(() => {
                // The room grows under the page: whoever stood at the newest line of the talk still stands there.
                const newest = roomOpen() && atEnd();
                if (dock.offsetHeight) main.style.setProperty('--nc-dock-h', `${Math.max(132, dock.offsetHeight)}px`);
                if (newest) scrollPage(root.document?.documentElement?.scrollHeight || 0);
                chosenInSight();
            });
            dockWatch.observe(dock);
        }
    }
    /* Music of the case (MQB-012 stage 4): the shell themes outside a case, the world's day track in the lobby and in a
       morning window, its night track in an evening window, its finale once after the outcome. The player picks the file
       from the loaded world pack; without a pack or a track it stays silent. */
    function musicPlace() {
        const world = view?.public?.world;
        if (world) {
            if (view.lobby || view.late) return {world, status: 'lobby'};
            if (view.public.final || view.final_summary) return {world, status: 'finished'};
            return {world, status: ['evening', 'night'].includes(sceneTime()) ? 'night' : 'day'};
        }
        if (fresh?.screen === 'case' && worldPack?.id) return {world: worldPack.id, status: 'lobby'};
        return {shell: true};
    }
    function timeOf(stamp) {
        if (!stamp) return 'day';
        try {
            const hour = Number(new Intl.DateTimeFormat('en', {timeZone: view?.public?.clock?.timezone || 'UTC', hourCycle: 'h23', hour: '2-digit'}).format(new Date(stamp)));
            return hour < 6 || hour >= 21 ? 'night' : hour < 11 ? 'morning' : hour < 17 ? 'day' : 'evening';
        } catch { return 'day'; }
    }
    const sceneTime = () => timeOf(view?.server_now);
    // Sound and contrast are account settings (the hub profile has the same switches): applied at once on this
    // device, saved to the account, rolled back if the server refuses.
    async function saveMusic(on) {
        // The player itself belongs to the kit: the case only changes the shared preference it follows.
        const before = {...(Q.prefs?.get?.().gamePreferences || {})};
        Q.prefs?.applyAccount?.({game_preferences: {...before, music: on}});
        try { Q.prefs?.applyAccount?.(await request('/api/account/game-preferences', {method: 'POST', body: {account_id: viewer, game_preferences: {music: on}}})); }
        catch { Q.prefs?.applyAccount?.({game_preferences: before}); }
    }
    // The volume is the same profile value as in «Профиль»: heard while the slider moves, saved when it is let go. An answer
    // that comes after a newer move is not applied over it.
    let volumeTurn = 0, volumeKept = null;
    const volumeNow = () => Math.round((kit.music?.volume ?? 0) * 100);
    async function setVolume(value, done) {
        const before = {...(Q.prefs?.get?.().gamePreferences || {})}, turn = ++volumeTurn;
        if (volumeKept == null) volumeKept = {value: before.music_volume};
        Q.prefs?.applyAccount?.({game_preferences: {...before, music_volume: value}});
        if (!done) return;
        const kept = volumeKept; volumeKept = null;
        try {
            const answer = await request('/api/account/game-preferences', {method: 'POST', body: {account_id: viewer, game_preferences: {music_volume: value}}});
            if (turn === volumeTurn) Q.prefs?.applyAccount?.(answer);
        } catch {
            if (turn !== volumeTurn) return;
            const {music_volume: _, ...rest} = Q.prefs?.get?.().gamePreferences || {};
            Q.prefs?.applyAccount?.({game_preferences: kept.value == null ? rest : {...rest, music_volume: kept.value}});
        }
    }
    async function saveContrast(on) {
        Q.prefs?.setContrast?.(on);
        try { Q.prefs?.applyAccount?.(await request('/api/account/contrast-mode', {method: 'POST', body: {enabled: on}})); }
        catch { Q.prefs?.setContrast?.(!on); }
    }
    // The ⚙ menu of the case (mockup screen 19): glyphs from the shell's sprite, the game block first.
    function menu() {
        const glyph = name => `<use href="/app/night/shell/icons.svg#nc-i-${name}"/>`;
        Q.menu.register([
            ...(root.NightGuide ? [{id: 'night-case-guide', label: 'Как играть', icon: glyph('eye'), onSelect: () => openGuide()}] : []),
            {id: 'night-case-rules', label: 'Правила дела', icon: glyph('story'), onSelect: () => showTab('rules')},
            ...(view?.self && !view.lobby && ai?.can_configure ? [{id: 'night-case-narrator', label: 'Ведущий партии', icon: glyph('vial'), onSelect: () => showTab('narrator')}] : []),
            ...(view?.self && !view.lobby && room?.telegram ? [{id: 'night-case-chats', label: 'Чаты в Telegram', icon: glyph('talk'), onSelect: () => showTab('chats')}] : []),
            ...(kit.musicOn ? [{id: 'night-case-music', label: 'Музыка', icon: glyph('music'), toggle: () => kit.musicOn(), onSelect: () => saveMusic(!kit.musicOn())},
                {id: 'night-case-volume', label: 'Громкость музыки', icon: glyph('music'), hidden: () => !kit.musicOn(),
                    range: {min: 0, max: 100, step: 1, get: volumeNow, set: setVolume, text: value => value ? `${value} %` : 'без звука'}}] : []),
            ...(Q.prefs?.setContrast ? [{id: 'night-case-contrast', label: 'Контрастный режим', icon: glyph('eye'), toggle: () => Boolean(Q.prefs.get?.().contrast), onSelect: () => saveContrast(!Q.prefs.get?.().contrast)}] : []),
            {id: 'night-case-refresh', label: 'Обновить связь', icon: glyph('repeat'), onSelect: () => refresh()},
            ...(view?.self && choiceList().some(row => row.quote.kind === 'forfeit') ? [{id: 'night-case-leave', label: 'Покинуть дело', hint: 'вернуться в партию будет нельзя', icon: glyph('door'), danger: true, onSelect: () => confirmForfeit()}] : []),
        ], 'Ночной город');
    }
    function showTab(next) {
        conversation = null; closeSheet(false);
        if (next === 'feed' && tab !== 'feed') feedToBottom = true;
        else if (next !== tab) scrollPage(0);   // the feed is left at its bottom: another tab still opens on its first line
        const home = homeTab();
        if (next !== home && tab === home) Q.nav.push?.({id: 'night-case-section', title: next, onBack: () => { tab = homeTab(); if (tab === 'feed') feedToBottom = true; render(); return true; }});
        else if (next === home && tab !== home) Q.nav.pop?.('night-case-section');
        tab = next; render();
    }
    const homeTab = () => hosted() ? 'feed' : 'place';
    async function mutate(path, payload) {
        if (outbox.pending || outbox.busy) return;
        notice = ''; info = ''; render();
        const label = sending;
        let result;
        try { result = await outbox.send(path, payload); }
        finally { lostLabel = outbox.pending ? label || lostLabel || 'Действие' : ''; }
        if (!live()) return result;
        if (result?.receipt?.accepted === false) notice = errors[result.receipt.code] || 'Сервер не применил действие. Выбери доступный вариант снова.';
        return result;
    }
    async function retry() {
        const pending = outbox.pending, label = lostLabel;
        let result;
        try { result = await outbox.retry(); }
        finally { if (!outbox.pending) lostLabel = ''; }
        if (!live()) return;
        notice = result?.receipt?.accepted === false ? 'Сервер не применил действие.' : '';
        // A repeated choice keeps its name in the confirmation dock (mockup 17).
        if (result?.kind === 'proposal') proposal = {...result.proposal, label: label && label !== 'Действие' ? label : 'Подтвердить выбранное действие'};
        if (pending?.path?.endsWith('/confirm') && result?.receipt) proposal = null;
        if (result?.view?.game_id) game = result.view.game_id;
        if (!game && result?.id && pending?.path?.startsWith('/api/guest/rooms')) return enterRoom(result);
        await refresh();
    }
    async function command(kind, params) {
        if (!view?.self || commandBusy || outbox.pending || outbox.busy) return null;
        commandBusy = true;
        try {
            await request(api('quote'), {method: 'POST', body: {kind, params}});
            const result = await mutate(api('commands'), envelope(view, kind, params));
            if (result?.receipt?.accepted === true && receipts[kind]) info = receipts[kind];
            await refresh();
            return result;
        } finally { commandBusy = false; }
    }
    async function selectAction(row, label = row.label) {
        if (row.quote.kind === 'forfeit') return confirmForfeit();
        if (['task', 'call'].includes(sheetKey)) closeSheet(false);
        sending = label; info = '';
        try {
            const value = await mutate(api('intent'), {request_id: id(), selection_id: row.quote.selection_id, text: null});
            if (value?.kind !== 'proposal') return;
            proposal = {...value.proposal, label, kind: row.quote.kind,
                talk: row.quote.kind === 'talk' ? {npc: row.npc_character_id, question: row.label} : null};
            // A free walk needs no second tap: one can walk back.
            if (instant.has(row.quote.kind) || row.quote.kind === 'move' && !Number(row.quote.cost)) return await confirmProposal();
        } finally { if (!proposal?.sending) sending = ''; }
        render();
    }
    async function confirmProposal() {
        if (!proposal || proposal.sending) return;
        const sent = proposal;
        proposal = {...sent, sending: true}; sending = sent.label || 'Действие';
        try {
            const result = await mutate(api('confirm'), {proposal_id: sent.proposal_id});
            if (result?.receipt?.accepted !== false && receipts[sent.kind]) info = receipts[sent.kind];
            if (sent.line && result?.receipt?.accepted !== false) dealt.add(sent.line);
            // The answer is the talk's own action_result among the events this command caused.
            if (sent.talk && result?.receipt?.accepted === true)
                openTalk({...sent.talk, events: arr(result.caused_event_ids), cost: Number(sent.cost) || 0});
        } finally {
            // The dialog leaves at once; the fresh view arrives after.
            proposal = null; sending = ''; if (sent.free) freeText = ''; settling = true; render();
        }
        try {
            await readDone;   // a reading that began before the deed knows nothing of it
            await refresh({settles: true});
        } finally { if (settling) { settling = false; if (live()) render(); } }
        if (sent.talk) hearHost();
    }
    // The host answers in a few seconds: ask for it sooner than the usual poll, and only while the talk is open.
    function hearHost(left = 5) {
        if (!left || !live() || !talking() || !hostWaits(hostedTalk())) return;
        root.setTimeout?.(async () => { if (live() && talking() && !proposal) await refresh(); hearHost(left - 1); }, 2500);
    }
    function confirmForfeit() {
        proposal = {forfeit: true, label: 'Покинуть дело?'}; render();
    }
    function confirmation() {
        if (!proposal) return null;
        if (proposal.sending) return panel(proposal.label || 'Подтвердить действие', status('Отправляем…'));
        return panel(proposal.label || 'Подтвердить действие',
            p(proposal.forfeit ? 'Ты прекратишь участие. Назад в эту партию вернуться нельзя; ранее разрешённая история сохранится.'
                : ghostKinds.has(proposal.kind) ? `Это твоё единственное действие${opensAt() ? `, новое придёт ${opensAt()}` : ''}. Пока ты не подтвердишь, ничего не произойдёт.`
                : `${Number(proposal.cost) ? `Это потратит ${costWords(proposal.cost)}.` : 'Это бесплатно.'} Пока ты не подтвердишь, ничего не произойдёт.`),
            kit.row(button('Отмена', () => { proposal = null; render(); }), button('Подтвердить', async () => {
                if (proposal.forfeit) { proposal = null; await command('forfeit', {}); }
                else await confirmProposal();
            }, proposal.forfeit ? 'danger' : 'primary')));
    }
    // In a case the choice is confirmed in the bottom dock (mockup 7): what and how much, «Отмена» and the verb.
    const CONFIRM_VERB = {move: 'Перейти', talk: 'Поговорить', archive_request: 'Запросить', story_reply: 'Ответить'};
    function confirmDock() {
        if (!proposal) return null;
        if (proposal.sending) return kit.dock({hint: `Отправляем… · ${proposal.label || 'Действие'}`, buttons: []});
        const cancel = button('Отмена', () => { proposal = null; render(); });
        if (proposal.forfeit) return kit.dock({layout: 'row', hint: 'Ты прекратишь участие. Вернуться в эту партию нельзя; твоя история до выхода сохранится.',
            buttons: [cancel, button('Покинуть дело', async () => { proposal = null; await command('forfeit', {}); }, 'danger')]});
        const cost = Number(proposal.cost) || 0, left = Number(view?.self?.ap) || 0;
        const price = ghostKinds.has(proposal.kind) ? `твоё единственное действие${opensAt() ? `, новое придёт ${opensAt()}` : ''}`
            : cost ? `${costWords(cost)} из ${left}` : 'без траты действий';
        const split = /^([^:]{2,24}):\s/.exec(proposal.label || '');
        // Own words (screen 20) are confirmed as such: the label names what the host understood, the verb stays plain.
        const verb = proposal.free ? 'Подтвердить' : CONFIRM_VERB[proposal.kind] || (split ? split[1] : 'Подтвердить');
        const lastWalk = proposal.kind === 'move' && cost > 0 && left - cost <= 0
            ? ` Это последнее действие: осмотреться там уже не получится, ${nextWords()}.` : '';
        return kit.dock({layout: 'row', hint: `${proposal.label || 'Действие'} · ${price}${lastWalk ? '.' : ''}${lastWalk}`,
            buttons: [cancel, button(verb, () => confirmProposal().catch(fail), 'primary')]});
    }
    // A stream is read from its end (newest 50); «Раньше» walks to older pages. A refresh reads the end again and keeps the
    // older pages already read when the new end overlaps them; after a gap it starts over from the end.
    async function loadHistory(stream, more = false) {
        if (!game) return;
        const generation = epoch;
        const state = pages[stream], cursor = more ? state.next_cursor : null;
        if (more && !cursor || cursor && cursors.has(stream + cursor)) return;
        const value = await request(api(`history?stream=${stream}&limit=50&latest=true${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}${historySelection()}`));
        if (!live() || generation !== epoch) return;
        const key = row => row.event_id || row.id, page = arr(value.items).filter(key), ids = new Set(page.map(key));
        const unique = rows => { const seen = new Set(); return rows.filter(row => !seen.has(key(row)) && seen.add(key(row))); };
        if (more) { state.items = unique([...page, ...state.items]); state.next_cursor = value.next_cursor || null; }
        else if (value.next_cursor && state.items.some(row => ids.has(key(row)))) state.items = unique([...state.items.filter(row => !ids.has(key(row))), ...page]);
        else { state.items = unique(page); state.next_cursor = value.next_cursor || null; if (!more) for (const old of [...cursors]) if (old.startsWith(stream)) cursors.delete(old); }
        if (cursor) cursors.add(stream + cursor);
    }
    const loadTab = async key => {
        if (key === 'feed') { await loadHistory('public'); await loadHistory('messages'); if (hosted()) await loadHistory('self'); }
        if (key === 'self') { await loadHistory('self'); await loadHistory('messages'); }
    };
    let readFailure = '';
    // What the page is drawn from. The clock runs by itself, and the lines of the open room are painted by paintRoom().
    let drawnFrom = '';
    const drawnState = () => JSON.stringify([view, sceneTime(), arr(view?.public?.players).map(row => seenText(row.character_id)), ai, roomOpen() ? [talk?.voices, talk?.people, talk?.can_write] : talk,
        pages, survey, tab, sheetKey, notice, info, readFailure, proposal], (key, value) => key === 'server_now' || key === 'seen_at' ? undefined : value);
    async function refresh({preserveUI = false, settles = false, background = false} = {}) {
        if (!live() || reading) return;
        const generation = epoch;
        let preserveRoom = false, spoken = [], done;
        reading = true; readDone = new Promise(resolve => { done = resolve; });
        try {
            if (game) {
                const value = await request(api(`view${selectedOriginal ? '?original_account_id=' + encodeURIComponent(selectedOriginal) : ''}`));
                if (!live() || generation !== epoch) return;
                present(value);
                // Focused drafts and pending confirmations retain their exact nodes.
                // This read still checks both the viewer fence and current game ACL.
                const inRoom = preserveUI && roomOpen() && !proposal && !outbox.busy && !outbox.pending;
                if (preserveUI && !inRoom) return;
                const before = turnOf(view);
                view = playerView(value);
                // «Гостиная» is repainted around the box the player types in; a new window or a verdict redraws the page.
                if (inRoom && before === turnOf(view)) preserveRoom = true;
                const world = view.public?.world, pointer = artPointer(view.public?.art);
                if (assetWorld !== pointer) {
                    assetWorld = pointer; assets = new Map();
                    try {
                        const manifest = pointer ? await request(pointer) : null;
                        if (!live() || generation !== epoch) return;
                        assets = manifest ? await verifiedManifest(manifest, world, view.public.art) : new Map();
                    } catch { /* Missing export is an image-free view, never a guessed file or hidden case lookup. */ }
                }
                // The world pack dresses the case: palette, title font, hero frame, side emblems, card backs, music.
                if (world && worldPack?.id !== world && kit.loadPack) {
                    const pack = await kit.loadPack(world);
                    if (!live() || generation !== epoch) return;
                    if (pack) { worldPack = pack; kit.useWorld(pack); }
                }
                const seated = !view.late;   // no seat yet: the case has nothing else to read for this viewer
                if (seated) await loadTab(tab);
                if (!live() || generation !== epoch) return;
                if (seated) await loadSurvey();
                if (!live() || generation !== epoch) return;
                if (seated && aiOn()) {
                    await loadAI();
                    if (!live() || generation !== epoch) return;
                    // The host tells the window's scene, the window before it and the answer in a talk: all come with their events.
                    if (ai?.status === 'ai' && tab === 'place') {
                        await loadHistory('public');
                        await loadHistory('self');
                        if (!live() || generation !== epoch) return;
                    }
                    spoken = await loadTalk();
                    if (!live() || generation !== epoch) return;
                }
            }
            // The line about a failed reading leaves with the next good one; the player's own notices stay.
            const healed = Boolean(readFailure) && notice === readFailure;
            if (healed) notice = '';
            readFailure = ''; if (settles) settling = false;
            if (preserveRoom && !healed || background && !healed && view && drawnFrom === drawnState()) { if (roomOpen()) paintRoom(); }
            else render();
        } catch (error) { if (!preserveUI) { fail(error); readFailure = notice; } }
        finally { reading = false; done(); }
        deedIn(spoken);
    }
    async function loadAI(force = false) {
        if (!aiOn() || !game) { ai = null; return; }
        if (!force && ai && Date.now() - aiAt < 20000) return;
        aiAt = Date.now();
        try { ai = await request(api('ai')); } catch { ai = null; /* Status is advisory: the game never waits for it. */ }
    }
    const aiBody = extra => ({expected_epoch: Number(ai?.epoch) || 0, client_request_id: id(), ...extra});
    async function aiCommand(path, label) {
        sending = label;
        try { const result = await mutate(api(path), aiBody()); if (result) info = label + '.'; }
        finally { sending = ''; }
        await loadAI(true); render();
    }
    async function sendKey(form) {
        if (outbox.busy || outbox.pending) return;
        const settings = {preset: form.preset.input.value, model_id: (form.manual?.input.value.trim() || form.model?.input.value || '').trim()};
        const project = {};
        for (const [name, item] of Object.entries(form.extra)) if (item.input.value.trim()) project[name] = item.input.value.trim();
        if (Object.keys(project).length) settings.project_fields = project;
        const secret = form.secret.input.value;
        // Not through the outbox: a lost response must not keep the key in memory for a retry.
        form.secret.input.value = '';
        if (!settings.model_id || !secret) { notice = 'Нужны модель и ключ.'; render(); return; }
        notice = ''; info = '';
        try {
            await request(api('ai/byok'), {method: 'POST', body: aiBody({settings, secret})});
            info = view?.lobby ? 'Ключ сохранён для этой партии. Он сотрётся, когда партия закончится.' : 'Ключ подключён: новые сцены пишет ИИ.';
            aiKeyForm = false; aiMode = 'byok';
        } catch (error) { notice = errorText(error); }
        await loadAI(true); render();
    }
    function keyForm() {
        if (!aiPresets || aiPresets === 'loading') {
            if (!aiPresets) {
                aiPresets = 'loading';
                request('/api/night-case/ai/presets').then(value => { aiPresets = value; render(); }).catch(error => { aiPresets = null; fail(error); });
            }
            return [p('Загружаем список провайдеров…')];
        }
        if (!aiPresets.byok_ready) return [p(narratorReasons[aiPresets.reason] || 'Свой ключ сейчас подключить нельзя.')];
        const items = arr(aiPresets.items);
        const preset = choose('Провайдер', items.map(row => ({id: row.id, label: row.id})), items[0]?.id);
        const form = {preset, extra: {}};
        const box = el('div', 'ncase-key-fields');
        const fill = () => {
            const row = items.find(item => item.id === preset.input.value) || {};
            form.model = arr(row.models).length ? choose('Модель', arr(row.models).map(name => ({id: name, label: name.replace('gpt://{folder_id}/', '')}))) : null;
            form.manual = row.manual_model_id ? field(form.model ? 'Или другая модель (ID у провайдера)' : 'Модель (ID у провайдера)') : null;
            form.extra = {};
            for (const name of [...arr(row.required_fields), ...arr(row.optional_fields)]) form.extra[name] = field(narratorFields[name] || name);
            box.replaceChildren(...[form.model?.node, form.manual?.node, ...Object.values(form.extra).map(item => item.node)].filter(Boolean));
        };
        preset.input.addEventListener('change', fill); fill();
        form.secret = field('Ключ API');
        Object.assign(form.secret.input, {type: 'password', autocomplete: 'new-password', spellcheck: false, maxLength: 8192});
        form.secret.input.setAttribute('data-lpignore', 'true'); form.secret.input.setAttribute('data-1p-ignore', '');
        return [preset.node, box, form.secret.node,
            p('Ключ видит только сервер, другие игроки его не видят. Оплату за запросы спишет сам провайдер с твоего аккаунта; приложение денег не берёт.'),
            p('ИИ пишет общие сцены и твои личные; чужие личные сцены идут по авторскому тексту. Когда партия закончится, ключ сотрётся.'),
            kit.row(...(aiKeyForm ? [button('Отмена', () => { aiKeyForm = false; render(); })] : []),
                button('Подключить ключ', () => sendKey(form), 'primary'))];
    }
    function narratorLine() {
        if (!aiOn() || !ai) return null;
        return p(`Ведущий: ${ai.status === 'ai' ? `ИИ${ai.model_label ? ' · ' + ai.model_label : ''}` : narratorStatus[ai.status] || narratorStatus.authored}.`);
    }
    // host_ready: the server has a standing AI host, so "with AI" works at once; otherwise it is only a request.
    const lobbyMode = () => aiMode || (ai?.mode === 'byok' ? 'byok' : ai?.host_ready ? 'admin' : 'authored');
    function narratorLobby() {
        if (!aiOn() || !ai?.can_configure) return null;
        const mode = lobbyMode();
        const options = [['authored', 'Без ИИ'], ['admin', 'С ИИ'], ['byok', 'Свой ключ']];
        const group = put(el('div', 'qw-btn-group ncase-narrator-pick'), ...options.map(([key, label]) => {
            // Plain segments: the core .qw-btn-group styles them, the noir .qw-btn frame would not glue.
            const control = el('button', null, label); control.type = 'button';
            control.addEventListener('click', () => { aiMode = key; aiKeyForm = false; render(); });
            control.setAttribute('aria-pressed', String(mode === key)); return control;
        }));
        group.setAttribute('role', 'group'); group.setAttribute('aria-label', 'Кто ведёт партию');
        const until = ai.expires_at ? ' до ' + (root.QW?.prefs?.formatDate?.(ai.expires_at, 'ru-RU', {hour: '2-digit', minute: '2-digit'}) || new Date(ai.expires_at).toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'})) : '';
        const body = mode === 'admin' ? [p(ai.host_ready ? 'Сцены и ответы жителей пересказывает ИИ. Сюжет, улики и правила те же: ИИ получает только то, что уже случилось в деле, и ничего не решает. Если он не ответит, покажем авторский текст.'
                : 'ИИ-ведущий пока не подключён. Партия начнётся на авторском тексте, а администратор увидит запрос и сможет включить ИИ по ходу дела.')]
            : mode === 'authored' ? [p('Дело идёт по авторскому тексту от начала до конца. ИИ не участвует.')]
            : ai.staged_credential_id && !aiKeyForm ? [p(`Ключ сохранён для этой партии${until}. Если не начать дело до этого времени, ключ придётся ввести снова.`),
                kit.row(button('Заменить ключ', () => { aiKeyForm = true; render(); }))]
            : keyForm();
        return panel('Ведущий партии', group, ...body);
    }
    function startParams() {
        if (!aiOn() || !ai?.can_configure) return {};
        const mode = lobbyMode();
        if (mode === 'byok' && !ai.staged_credential_id) return null;
        return {ai: {mode, expected_epoch: Number(ai.epoch) || 0, staged_credential_id: mode === 'byok' ? ai.staged_credential_id : null}};
    }
    function startGame() {
        const params = startParams();
        if (!params) { notice = 'Сначала подключи свой ключ или выбери другого ведущего.'; render(); return; }
        aiAt = 0; // the start changes the narrator: the next view reads its fresh status
        return lobbyCommand('start', params);
    }
    function narratorTab() {
        if (!ai) return [panel('Ведущий партии', p('Статус ведущего пока не загружен.'), kit.row(button('Обновить', async () => { await loadAI(true); render(); })))];
        const pending = ai.status === 'pending';
        const actions = ai.can_configure ? [
            ...(!pending && ai.mode !== 'admin' ? [ai.host_ready ? button('Включить ИИ-ведущего', () => aiCommand('ai/request', 'ИИ-ведущий включён'))
                : button('Запросить ИИ у администратора', () => aiCommand('ai/request', 'Запрос администратору отправлен'))] : []),
            button(ai.mode === 'byok' ? 'Заменить свой ключ' : 'Подключить свой ключ', () => { aiKeyForm = true; render(); }),
        ] : [];
        // Leaving AI is set apart from the main actions (UI_RULES §9: danger zone).
        const off = ai.can_configure && (ai.status !== 'authored' || ai.mode !== 'authored')
            ? put(el('div', 'qw-danger-zone'), button('Вернуть авторский текст', () => aiCommand('ai/off', 'Партия вернулась к авторскому тексту'), 'danger')) : null;
        return [panel('Ведущий партии', narratorLine(),
            pending && ai.expires_at ? p(`Запрос ждёт решения до ${new Date(ai.expires_at).toLocaleString('ru-RU')}. Играть можно уже сейчас.`) : null,
            ai.mode === 'byok' && ai.status === 'ai' ? p('Работает твой ключ. Чужие личные сцены идут по авторскому тексту.') : null,
            ...(aiKeyForm ? keyForm() : []), actions.length && !aiKeyForm ? kit.stack(...actions) : null, aiKeyForm ? null : off)];
    }
    async function identityProbe() {
        if (!live() || !viewer || identityReading) return;
        identityReading = true;
        try {
            const result = await request('/api/night-case/bootstrap');
            if (result.viewer_account_id !== viewer || result.enabled !== true) invalidate();
        }
        catch { /* The request fence already purges lost identity; transient failure keeps drafts. */ }
        finally { identityReading = false; }
    }
    function present(value) {
        if (selectedOriginal || document.hidden || value?.runtime_status !== 'running' || !['active', 'fog', 'ghost'].includes(value?.self?.status)) return;
        const key = `${game}:${value.public?.clock?.window_seq}`, now = Date.now();
        if (pinged.key === key && now - pinged.at < PRESENCE_EVERY) return;
        pinged = {key, at: now};
        const generation = epoch;
        // Best effort: a lost ping is repeated by the next poll; a mark that changed the case brings a fresh view.
        request(api('presence'), {method: 'POST', body: {}}).then(result => {
            if (result?.marked === true && live() && generation === epoch) refresh({preserveUI: Boolean(proposal || outbox.busy || outbox.pending)});
        }).catch(() => { if (generation === epoch) pinged = {key: '', at: 0}; });
    }
    function backgroundPoll() {
        if (!live()) { close(); return; }
        if (document.hidden || !viewer) return;
        // An in-flight view already checks game ACL. Probe identity cheaply without
        // starting another projection; otherwise one view per poll checks both.
        if (!game || reading) return identityProbe();
        const editing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
        const read = refresh({background: true, preserveUI: Boolean(editing || proposal || outbox.busy || outbox.pending)});
        return Date.now() < linkingUntil ? read.then(readChats) : read;
    }
    /* The chats the host writes to. The server names them to the owner of the company alone; Telegram itself asks which chat to
       bring the bot to, so after the button the company is read again until the new chat is there. */
    let linkingUntil = 0;
    const LINKING = 5 * 60_000;
    async function readChats() {
        const id = room?.id, before = arr(room?.telegram?.chats).length;
        const next = await request(`/api/guest/rooms/${encodeURIComponent(id)}`).catch(() => null);
        if (!live() || !next || room?.id !== id) return;
        room = {...room, telegram: next.telegram};
        const chats = arr(next.telegram?.chats);
        if (chats.length <= before || !linkingUntil) return;
        linkingUntil = 0; info = `Чат «${text(chats[chats.length - 1]) || 'без названия'}» подключён: ведущий пишет и туда.`;
        if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) render();
    }
    function linkChat(url) {
        linkingUntil = Date.now() + LINKING;
        const tg = options.telegram?.();
        try { if (tg?.openTelegramLink) { tg.openTelegramLink(url); return; } } catch { /* fall back */ }
        root.open?.(url, '_blank', 'noopener,noreferrer');
    }
    function chatsCard() {
        const about = room?.telegram, chats = arr(about?.chats);
        if (!about) return null;
        return kit.panel({icon: 'talk', title: 'Чаты в Telegram', count: chats.length ? String(chats.length) : null},
            p(chats.length ? 'Сюда ведущий пишет о новостях дела, слушаниях и развязке.'
                : 'Сейчас ведущий не пишет ни в один чат. Подключи чат друзей: туда придут новости дела, слушания и развязка. Роли, тайны и письма остаются в игре.'),
            chats.length ? put(el('ul', 'nc-list ncase-chats'), ...chats.map(name => put(el('li'), el('span', 'ttl', text(name) || 'Чат без названия')))) : null,
            about.link ? kit.row(button(chats.length ? 'Подключить ещё чат' : 'Подключить чат', () => linkChat(about.link)))
                : p('Чтобы подключить чат, войди в игру через Telegram: так бот узнает в тебе хозяина компании.'),
            about.link ? p('Telegram спросит, какой чат выбрать, и добавит туда бота. Если бот промолчал, напиши в чате /delo. Отключить чат: /delo стоп.') : null);
    }
    // A company and its case are one step below the root: BackButton / ‹ returns to the list.
    async function enterRoom(next) {
        epoch++; room = next; view = null; proposal = null; tab = 'place'; fresh = null; popFlow(); forgetTalk(); forgetSurvey();
        selectedOriginal = ''; clearHistory();
        Q.nav.pop?.('night-case-section');
        Q.nav.push?.({id: 'night-case-room', onBack: () => { entry().catch(fail); return true; }});
        room = await request(`/api/guest/rooms/${encodeURIComponent(room.id)}`);
        const current = await request(`/api/rooms/${encodeURIComponent(room.id)}/night-case/current`);
        if (!live()) return;
        game = current.game_id || null;
        if (game) await refresh(); else renderRoom();
        // Not where the list of companies was scrolled to; «Гостиная» has already gone to its newest lines by itself.
        if (live() && (tab !== 'feed' || feedToBottom)) scrollPage(0);
    }
    // Pictures of a case pack outside a game (portraits on the root and the case card): verified once per pack, like the game's.
    const artCache = new Map();
    function packArt(binding, world) {
        const pointer = artPointer(binding);
        if (!pointer || !/^[a-z][a-z0-9_]{1,31}$/.test(text(world))) return Promise.resolve(new Map());
        if (!artCache.has(pointer)) artCache.set(pointer, request(pointer).then(value => verifiedManifest(value, world, binding))
            .catch(() => { artCache.delete(pointer); return new Map(); }));
        return artCache.get(pointer);
    }
    function artImage(map, art, cls = 'ncase-face') {
        const hit = map?.get(art?.asset_id);
        if (!hit) return put(el('span', `${cls} blank`), icon('people'));
        return Object.assign(el('img', cls), {src: hit.url, alt: '', loading: 'lazy'});
    }
    const thumbImg = (world, cls = 'thumb') => {
        const entry = kit.worldEntry?.(world), url = entry ? kit.thumbUrl?.(entry) : '';
        return url ? Object.assign(el('img', cls), {src: url, alt: ''}) : el('span', `${cls} blank`);
    };
    const popFlow = () => { Q.nav.pop?.('night-case-case'); Q.nav.pop?.('night-case-new'); };
    // «6 человек · идёт дело, вечер 3-го дня» (mockup 1, «Твои компании»).
    function companyLine(row, item = null) {
        const people = plural(Number(row?.members) || 1, 'человек', 'человека', 'человек');
        const state = item?.game === 'mafia' ? 'идёт быстрая партия'
            : !row || ['none', 'stopped'].includes(row.status) ? 'свободна'
            : row.status === 'lobby' ? `сбор на дело, за столом ${row.players || 1}`
            : row.status === 'running' ? `идёт дело, ${momentWords(row.window?.moment) || 'первый день'}${row.can_sit ? ' · можно сесть' : ''}`
            : row.status === 'finished' ? 'дело закрыто' : row.status === 'interrupted' ? 'дело на паузе' : 'дело недоступно';
        return `${people} · ${state}`;
    }
    // A case I sit in (mockup 1, «Твои дела»): the world cover with my hero's portrait, where it stands, «Вернуться».
    function myCase(item, row, art) {
        const look = row.hero?.look, when = upper(momentWords(row.window?.moment)) || 'Первый день';
        const where = row.status === 'lobby' ? `Сбор · за столом ${row.players || 1}`
            : row.phase === 'frozen' ? `${when} · стол ждёт возвращения`
            : row.phase === 'final_hearing' ? `${when} · итоговое слушание` : when;
        const who = [look ? text(look.title) : row.status === 'lobby' ? 'персонаж не выбран' : null, item.title].filter(Boolean).join(' · ');
        return [put(el('div', 'ncase-mycase'), put(el('span', 'art'), thumbImg(row.world, 'cover'), look ? artImage(art, look.art, 'ncase-face sm') : null),
                put(el('div'), el('strong', null, row.case_title || 'Дело'), el('span', 'nc-muted', who),
                    put(el('span', 'ncase-news'), icon(row.status === 'lobby' ? 'people' : 'moon'), where))),
            kit.stack(button(row.status === 'lobby' ? 'Вернуться к сбору' : 'Вернуться в дело', () => enterRoom(item)))];
    }
    async function entry() {
        epoch++; game = null; room = null; view = null; proposal = null; tab = 'place'; fresh = null;
        selectedOriginal = ''; clearHistory();
        Q.nav.pop?.('night-case-room'); Q.nav.pop?.('night-case-section'); Q.nav.pop?.('night-case-pick'); popFlow(); lookPick = null;
        worldPack = null; kit.useWorld?.(null);
        const generation = epoch;
        const [result, open, mine] = await Promise.all([request('/api/guest/rooms'),
            request('/api/guest/rooms/open').catch(() => null), request('/api/night-case/mine').catch(() => null), kit.worldIndex?.()]);
        if (!live() || generation !== epoch) return;
        const rooms = arr(result.items), cases = new Map(arr(mine?.items).map(row => [row.room_id, row]));
        const playing = rooms.map(item => ({item, row: cases.get(item.id)})).filter(({row}) => row?.seated && ['lobby', 'running'].includes(row.status));
        const arts = new Map(await Promise.all(playing.filter(({row}) => row.hero).map(async ({row}) => [row.room_id, await packArt(row.art, row.world)])));
        if (!live() || generation !== epoch) return;
        const mineCard = playing.length ? kit.panel({icon: 'story', title: 'Твои дела', count: String(playing.length)},
            ...playing.flatMap(({item, row}) => myCase(item, row, arts.get(row.room_id)))) : null;
        const list = el('ul', 'nc-list ncase-rows');
        for (const item of rooms) {
            // A company at a quick-game table opens that table, not the case screens.
            const row = cases.get(item.id), quickTable = item.game === 'mafia' && typeof options.quick === 'function';
            const action = button('Открыть', () => quickTable ? options.quick(item) : enterRoom(item));
            action.classList.add('compact');
            list.append(put(el('li'), thumbImg(row?.world || item.world), put(el('div'), el('span', 'ttl', item.title || 'Компания'),
                el('span', 'meta', mine ? companyLine(row, item) : item.game === 'mafia' ? 'идёт быстрая партия' : item.role === 'owner' ? 'ты хозяин' : 'ты участник')), action));
        }
        if (!rooms.length) list.append(put(el('li', 'nc-empty'), el('span', 'nc-muted', 'Собери компанию и пригласи друзей: «Новое дело» внизу. Играть можно от 3 до 12 — сколько пришло, столько и играет, невзятых героев ведёт игра.')));
        const code = field('Код или ссылка приглашения');
        const join = kit.panel({icon: 'key', title: 'Войти по приглашению'}, code.node, kit.stack(button('Войти', async () => {
            const parsed = root.NightCity.parseInvite(code.input.value);
            if (parsed?.roomId) return enterRoom({id: parsed.roomId, title: 'Компания'});
            const token = parsed?.code || code.input.value.trim();
            const params = /^[A-Za-z0-9_-]{43}$/.test(token) ? {invite_code: token} : {short_code: token};
            const value = await mutate('/api/guest/rooms/join', params);
            if (value) await enterRoom(value);
        })));
        // The short game of the first version stays as its own mode (owner's answer В14, 2026-12-10): the week-long case
        // is the main thing here, the quick game is offered beside it and opens its own screens (night-city-ui.js).
        const quick = typeof options.quick === 'function' ? kit.panel({icon: 'moon', title: 'Быстрая партия', count: '4–12 игроков'},
            p('Партия на один вечер с тайными ролями: ночь, день, голосование, пока одна из сторон не победит. Ведёт приложение, около 20 минут.'),
            kit.stack(button('Собрать стол', () => options.quick()))) : null;
        frame([kit.scene({shell: 'entry', size: 'tall', eyebrow: 'Детективы для компании', title: 'Ночной город', text: 'Детективные истории в разных мирах. Компания берёт дело и живёт в нём несколько дней: заходи, когда удобно, игра сама напишет, что случилось.'}),
            put(el('div', 'nc-col'), root.NightGuide && !playing.length ? guideCard() : null, mineCard, join, root.NightGuide && playing.length ? guideCard() : null),
            put(el('div', 'nc-col'), open ? openTables(arr(open.items).filter(item => item.game === 'night_case')) : null,
                kit.panel({icon: 'table', title: 'Твои компании', count: rooms.length ? String(rooms.length) : ''}, list), quick)],
        'Ночной город', 'QuizzyWizzy', kit.dock({buttons: [button('Новое дело', () => showWorlds(null), 'primary')]}));
    }
    const guideCard = () => kit.panel({icon: 'story', title: 'Первый раз здесь?'}, p('Короткое видео и картинки: как осматривать дом, показывать улики и вычислить виновного.'),
        kit.stack(button('Как играть', event => openGuide(event?.currentTarget))));
    /* «Новое дело» (mockups 2–3): a world, then its case, then the company. `fresh.room` is set when an owner
       picks a case for a company that already exists; otherwise the company is created with the lobby. */
    const caseWorld = item => item.world || `case_${item.id}`;
    const casesOf = world => arr(boot?.cases).filter(item => caseWorld(item) === world);
    function showWorlds(target) {
        fresh = {room: target, world: fresh?.world || null, name: fresh?.name || '', zone: fresh?.zone || null, adult: false, screen: 'worlds'};
        popFlow();
        Q.nav.push?.({id: 'night-case-new', onBack: () => { const back = fresh?.room; fresh = null; popFlow(); (back ? enterRoom(back) : entry()).catch(fail); return true; }});
        return renderWorlds();
    }
    async function renderWorlds() {
        const generation = epoch, index = await kit.worldIndex?.();
        if (!live() || generation !== epoch || !fresh) return;
        fresh.screen = 'worlds'; worldPack = null; kit.useWorld?.(null);
        // Worlds of the index; a case whose world the index does not know still gets its own tile.
        const worlds = arr(index?.worlds).map(row => ({...row}));
        for (const item of arr(boot?.cases)) if (!worlds.some(row => row.id === caseWorld(item))) worlds.push({id: caseWorld(item), title: item.title, era: ''});
        if (!casesOf(fresh.world).length) fresh.world = worlds.find(row => casesOf(row.id).length)?.id || null;
        const grid = el('div', 'nc-worlds ncase-worlds');
        for (const world of worlds) {
            const count = casesOf(world.id).length, age = kit.worldAge?.(world.id, world.age) || 12, picked = world.id === fresh.world;
            const url = kit.thumbUrl?.(world) || '';
            const tile = put(el('button', `nc-world${count ? '' : ' soon'}`), url ? Object.assign(el('img'), {src: url, alt: ''}) : null,
                age >= 16 ? el('span', 'w-tag', `${age}+`) : null, picked ? tick() : null,
                put(el('span', 'w-copy'), el('span', 'w-name', world.title), world.era ? el('span', 'w-era', world.era) : null,
                    el('span', 'w-cases', count ? plural(count, 'дело', 'дела', 'дел') : 'дела пишутся')));
            tile.type = 'button';
            if (picked) tile.setAttribute('aria-pressed', 'true');
            if (count) tile.addEventListener('click', () => { if (fresh) { fresh.world = world.id; fresh.adult = false; renderWorlds(); } });
            else { tile.setAttribute('aria-disabled', 'true'); tile.setAttribute('aria-label', `${world.title}: дела пишутся`); }
            grid.append(tile);
        }
        const chosen = worlds.find(row => row.id === fresh.world), adultOnly = chosen && (kit.worldAge?.(chosen.id, chosen.age) || 12) >= 18;
        const next = !chosen ? null : adultOnly && !fresh.adult
            ? button('Мне есть 18', () => { fresh.adult = true; return showCase(); }, 'primary')
            : button(`Дальше: ${chosen.title}`, () => showCase(), 'primary');
        frame([kit.panel({cls: 'nc-span'}, el('p', 'nc-lead', 'Миры между собой не связаны: своё место, эпоха и правила о мистике. В каждом — свои дела на несколько дней.'), grid)],
            'Выбери мир', 'Ночной город · новое дело',
            kit.dock({hint: !chosen ? 'Дела пока недоступны' : adultOnly && !fresh.adult ? 'В этом мире есть сцены для взрослых' : '', buttons: next ? [next] : []}));
    }
    function showCase() {
        Q.nav.pop?.('night-case-case');
        Q.nav.push?.({id: 'night-case-case', onBack: () => { Q.nav.pop?.('night-case-case'); renderWorlds().catch(fail); return true; }});
        return renderCase();
    }
    // The device (or account) zone; the picker opens only on «Изменить пояс» (mockup 4).
    function zoneControl(zones) {
        let deviceZone = root.QW?.prefs?.deviceTimezone?.() || 'UTC';
        try { deviceZone = Intl.DateTimeFormat('en', {timeZone: deviceZone}).resolvedOptions().timeZone || deviceZone; } catch { deviceZone = 'UTC'; }
        const stored = Object.hasOwn(boot || {}, 'account_timezone');
        const preferredZone = stored ? (boot.account_timezone || deviceZone) : root.QW?.prefs?.resolvedTimezone?.() || deviceZone;
        const zone = root.QW?.prefs?.timezonePicker?.({zones, selected: fresh?.zone || preferredZone, label: 'Часовой пояс дела', searchLabel: 'Найти часовой пояс дела', fieldClass: 'ncase-field'});
        if (!zone) throw new Error('timezone_picker_unavailable');
        const line = p(`Время считаем по поясу ${zone.input.value || preferredZone}: он взят с твоего ${stored && boot.account_timezone ? 'аккаунта' : 'устройства'}.`);
        zone.node.hidden = !fresh?.zone;
        line.hidden = Boolean(fresh?.zone);
        zone.input.addEventListener?.('change', () => { if (fresh) fresh.zone = zone.input.value; });
        const change = kit.button('Изменить пояс', () => { zone.node.hidden = false; line.hidden = true; change.hidden = true; zone.search?.focus?.(); }, {kind: 'text', compact: true});
        change.hidden = Boolean(fresh?.zone);
        return {nodes: [line, put(el('div', 'qw-btn-row ncase-left'), change), zone.node], value: () => zone.input.value};
    }
    const PACE_NAMES = {calm: 'Утром и вечером', steady: 'Утром, днём и вечером', brisk: 'Четыре раза в день'};
    async function renderCase() {
        if (!fresh) return;
        const cases = casesOf(fresh.world), item = cases.find(row => `${row.id}:${row.version}` === fresh.key) || cases[0];
        if (!item) return renderWorlds();
        fresh.key = `${item.id}:${item.version}`; fresh.screen = 'case';
        const generation = epoch;
        const [pack, art] = await Promise.all([item.world && kit.loadPack ? kit.loadPack(item.world) : null, packArt(item.art, item.world)]);
        if (!live() || generation !== epoch || !fresh) return;
        if (pack) { worldPack = pack; kit.useWorld(pack); }
        const entry = kit.worldEntry?.(item.world);
        const paces = arr(item.paces), pace = paces.find(row => row.id === fresh.pace) || paces.find(row => row.id === 'steady') || paces[0] || null;
        const facts = put(el('div', 'ncase-facts'), item.players ? kit.tag(`${item.players.min}–${item.players.max} игроков`, {icon: 'people'}) : null,
            kit.tag(`около ${paceDays(pace?.slots)} дней`, {icon: 'calendar'}));
        const heroes = arr(item.heroes), npcs = arr(item.npc_heroes);
        const cast = heroes.length ? kit.panel({icon: 'people', title: 'Действующие лица', count: String(heroes.length)},
            p('Каждый выбирает себе персонажа. Кого не взяли, ведёт игра. Кто на чьей стороне, решит правда дела при старте.'),
            put(el('ul', 'ncase-castgrid'), ...heroes.map(hero => put(el('li'), artImage(art, arr(hero.looks)[0]?.art), el('span', 'nm', hero.title)))),
            npcRow({npc_heroes: npcs}, art)) : null;
        const step = (slot, title, body) => put(el('li'), Object.assign(el('img'), {src: kit.sceneUrl?.({slot, time: slot === 'night' ? 'night' : 'day', shell: 'table'}) || '', alt: ''}),
            put(el('div'), el('strong', null, title), el('span', null, body)));
        const how = kit.panel({icon: 'story', title: 'Как идёт дело'}, put(el('ol', 'ncase-how'),
            step('day', 'Ходи по местам дела', 'Каждый день приходят новые действия, по три за раз. Их тратят осмотры и расспросы, ходить можно бесплатно.'),
            step('night', 'Находи улики', 'Находки видишь только ты, пока не выложишь их на доску дела.'),
            step('vote', 'Докажи на слушании', 'В конце дела каждый называет виновного и прикладывает улики.')));
        const zone = zoneControl(arr(item.timezones));
        const tempo = paces.length > 1 ? kit.panel({icon: 'calendar', title: 'Как часто приходят действия'},
            p('Чем чаще, тем живее игра и тем короче дело. После начала сбора это не меняется.'),
            put(el('div', 'ncase-cites'), ...paces.map(row => {
                const on = row === pace, node = put(el('button', 'ncase-cite ncase-pace'),
                    put(el('span'), el('span', 'nm', PACE_NAMES[row.id] || plural(row.slots.length, 'раз в день', 'раза в день', 'раз в день')), el('span', 'sub', `${slotWords(row.slots)} · дело займёт около ${paceDays(row.slots)} дней`)),
                    put(el('span', 'box'), on ? tick() : null));
                node.type = 'button'; pressToggle(node, on);
                node.addEventListener('click', () => { if (fresh) { fresh.pace = row.id; render(); } });
                return node;
            }))) : null;
        const name = fresh.room ? null : field('Название компании', fresh.name);
        name?.input.addEventListener('input', () => { if (fresh) fresh.name = name.input.value; });
        const company = kit.panel({icon: 'table', title: fresh.room ? `Компания «${fresh.room.title || 'Компания'}»` : 'Твоя компания'},
            name ? name.node : null, name ? p('Компания — твои друзья по делу. Пригласишь их ссылкой из сбора.') : null, ...zone.nodes);
        const start = async () => {
            if (!fresh) return;
            if (!fresh.room && !name.input.value.trim()) { notice = 'Дай компании название.'; return renderCase(); }
            // A created company stays the target: a retry after a failed lobby does not create a second one.
            if (!fresh.room) fresh.room = await mutate('/api/guest/rooms', {request_id: id(), title: name.input.value}) || null;
            const target = fresh?.room;
            if (!target || !live()) return;
            const result = await mutate(`/api/rooms/${encodeURIComponent(target.id)}/night-case/lobby`, {command_id: id(), expected_lobby_revision: 0,
                params: {case_id: item.id, case_version: item.version, timezone: zone.value(), ...(pace ? {pace: pace.id} : {})}});
            if (!result?.view || !live()) return;
            fresh = null; popFlow(); room = target; game = result.view.game_id;
            Q.nav.push?.({id: 'night-case-room', onBack: () => { entry().catch(fail); return true; }});
            await readChats();
            await refresh();
        };
        frame([kit.scene({slot: 'cover', size: 'tall', eyebrow: [entry?.title, entry?.era].filter(Boolean).join(' · ') || 'Дело для компании', title: item.title, text: item.summary || '', body: [facts]}),
            put(el('div', 'nc-col'), cast), put(el('div', 'nc-col'), how, tempo, company)],
        item.title, `${entry?.title || 'Ночной город'} · дело`, kit.dock({buttons: [button(fresh.room ? 'Начать сбор' : 'Собрать компанию', start, 'primary')]}));
    }
    // Open lobbies of other companies: look at the table without a code; the hero is chosen in the lobby.
    function openTables(items) {
        const list = el('ul', 'nc-list ncase-rows');
        for (const table of items) {
            const seated = Number(table.seated) || 0, capacity = Number(table.capacity) || seated;
            const free = Math.max(0, capacity - seated), entry = kit.worldEntry?.(table.world), thumb = entry ? kit.thumbUrl?.(entry) : '';
            const meta = [table.case_title, free ? `свободно ${plural(free, 'место', 'места', 'мест')}` : 'мест нет',
                table.host_name ? `хозяин ${table.host_name}` : null].filter(Boolean).join(' · ');
            let action = null;
            action = table.joined ? button('Открыть', () => enterRoom({id: table.room_id, title: table.title}))
                : free ? button('Смотреть', () => joinOpen(table, action)) : el('span', 'nc-muted', 'стол полон');
            if (action.tagName === 'BUTTON') action.classList.add('compact');
            list.append(put(el('li'), thumb ? Object.assign(el('img', 'thumb'), {src: thumb, alt: ''}) : el('span'),
                put(el('div'), el('span', 'ttl', table.title || 'Компания'), el('span', 'meta', meta)), action));
        }
        if (!items.length) list.append(put(el('li', 'nc-empty'), el('span', 'nc-muted', 'Открытых сборов сейчас нет. Хозяин стола открывает сбор в карточке «Пригласить».')));
        return kit.panel({icon: 'people', title: 'Открытые сборы', count: items.length ? String(items.length) : ''}, list);
    }
    async function joinOpen(table, control, adult = false) {
        if (!adult && (Number(table.world_age) || 0) >= 18) {
            // An 18+ world: the newcomer confirms the age on the spot (the server does not store it).
            const confirm = button('Мне есть 18', () => joinOpen(table, confirm, true), 'primary'); confirm.classList.add('compact');
            control.replaceWith(confirm); return;
        }
        control.disabled = true; notice = '';
        try {
            const result = await request(`/api/guest/rooms/${encodeURIComponent(table.room_id)}/join-open`, {method: 'POST', body: adult ? {age_ok: true} : {}, key: id()});
            if (live()) await enterRoom(result?.room || {id: table.room_id, title: table.title});
        } catch (error) {
            if (!live()) return;
            control.disabled = false; notice = errorText(error);
            host.querySelector('.ncase-main')?.prepend(kit.alert({title: notice}));
        }
    }
    async function setOpen(on) {
        try {
            const next = await request(`/api/guest/rooms/${encodeURIComponent(room.id)}/open`, {method: 'POST', body: {open: on}});
            room = {...room, ...next};
        } catch (error) { notice = errorText(error); }
        render();
    }
    // The finished game stays readable from the history; the room screen offers the case list again.
    function newCase() {
        epoch++; game = null; view = null; proposal = null; tab = 'place'; worldPack = null; assetWorld = null; assets = new Map();
        kit.useWorld?.(null); clearHistory();
        renderRoom();
    }
    function renderRoom() {
        if (room?.role !== 'owner') return frame([panel(room?.title || 'Компания', p('Хозяин компании ещё не начал сбор на дело. Когда начнёт, здесь можно будет присоединиться.'), kit.row(button('Проверить', () => enterRoom(room))))], room?.title || 'Компания');
        if (!arr(boot?.cases).length) return frame([panel('Дело пока недоступно', p('Проверенные дела ещё не открыты для этой компании.'))], room?.title || 'Компания');
        frame([kit.scene({shell: 'rooms', title: room.title || 'Компания', text: 'У компании сейчас нет дела. Выбери мир и дело — каждый в компании потом сам присоединяется к сбору.'})],
            room.title || 'Компания', 'Ночной город', kit.dock({buttons: [button('Новое дело', () => showWorlds(room), 'primary')]}));
    }
    async function lobbyCommand(path, params = {}) {
        const result = await mutate(api(path), {command_id: id(), expected_lobby_revision: view.lobby.lobby_revision, params});
        if (path === 'leave') return entry();
        if (result) await refresh();
    }
    /* Free seating (lobby v2), mockup screens 4–5: every playable hero is a seat drawn as its portrait, the player is a plate on it;
       a hero with several characters opens its own pick screen. The owner's word on screen is «персонаж», not «облик». */
    const heroLook = (hero, lookId) => arr(hero?.looks).find(look => look.id === lookId) || arr(hero?.looks)[0] || {};
    const years = age => Number.isInteger(age) ? plural(age, 'год', 'года', 'лет') : '';
    const ownSeat = data => arr(data?.seats).find(row => row.seat === data.self_seat);
    const takeSeat = (heroId, lookId = null) => { lookPick = null; pickedLook = null; Q.nav.pop?.('night-case-pick'); return lobbyCommand('seat', {character_id: heroId, look_id: lookId}); };
    const openPick = hero => { lookPick = hero.id; pickedLook = null; Q.nav.push?.({id: 'night-case-pick', onBack: () => { lookPick = null; render(); return true; }}); render(); };
    const COLLECTIVE = {2: 'двоих', 3: 'троих', 4: 'четверых', 5: 'пятерых', 6: 'шестерых', 7: 'семерых', 8: 'восьмерых', 9: 'девятерых', 10: 'десятерых'};
    const FROM = {3: 'трёх', 4: 'четырёх', 5: 'пяти', 6: 'шести', 7: 'семи', 8: 'восьми', 9: 'девяти', 10: 'десяти', 11: 'одиннадцати', 12: 'двенадцати'};
    const lower = value => text(value).charAt(0).toLocaleLowerCase('ru') + text(value).slice(1);
    // The portrait of a look from the case pack; a neutral mark when the pack has none.
    function lookPortrait(look) {
        const art = assets.get(look?.art?.asset_id);
        if (!art) return put(el('span', 'blank'), icon('people'));
        const image = el('img'); image.src = art.url; image.alt = text(look.art?.alt).slice(0, 300) || art.alt || ''; image.loading = 'lazy';
        return image;
    }
    function heroCard(hero, data) {
        const sitter = arr(data.seats).find(row => row.character_id === hero.id), mine = Boolean(sitter) && sitter.seat === data.self_seat;
        const looks = arr(hero.looks), chosen = sitter && (sitter.look_id || !hero.multiple), look = chosen ? heroLook(hero, sitter.look_id) : looks[0] || {};
        const ages = [...new Set(looks.map(row => row.age).filter(Number.isInteger))];
        const sub = chosen ? [look.name, years(look.age)].filter(Boolean).join(', ')
            : [ages.length > 1 ? `${ages.slice(0, -1).join(', ')} или ${years(ages.at(-1))}` : years(ages[0]), looks.length > 1 ? plural(looks.length, 'персонаж', 'персонажа', 'персонажей') : ''].filter(Boolean).join(' · ');
        const pic = put(el('span', 'pic'), lookPortrait(look));
        if (sitter) {
            const plate = el('span', 'ncase-plate', mine ? 'ты' : seatName(sitter));
            if (sitter.ready) plate.prepend(icon('check'));
            pic.append(plate);
        }
        if (mine) pic.append(tick());
        const card = put(el('button', `ncase-hero${mine ? ' mine' : sitter ? ' taken' : ''}`), pic, put(el('span', 'cap'), el('span', 'nm', hero.title), sub ? el('span', 'sub', sub) : null));
        card.type = 'button';
        card.setAttribute('aria-label', [hero.title, sub, sitter ? `${mine ? 'твоё место' : 'занято: ' + seatName(sitter)}${sitter.ready ? ', готовность подтверждена' : ''}` : 'свободно'].filter(Boolean).join(' · '));
        if (mine) card.setAttribute('aria-pressed', 'true');
        // A free hero seats a joined player who is not yet ready; a taken one is closed; the own seat reopens the pick when the hero has several characters.
        const open = Boolean(data.self_seat) && !ownSeat(data)?.ready;
        const go = !open ? null : !sitter ? () => hero.multiple ? openPick(hero) : takeSeat(hero.id) : mine && hero.multiple ? () => openPick(hero) : null;
        card.disabled = !go && !mine || busy();
        if (go) card.addEventListener('click', () => Promise.resolve(go()).catch(fail));
        return card;
    }
    function anySeat(data) {
        const here = arr(data.seats).filter(row => !row.character_id), mine = here.some(row => row.seat === data.self_seat);
        const back = kit.art?.('card_back_role'), image = back ? el('img') : put(el('span', 'blank'), icon('people'));
        if (back) { image.src = back; image.alt = ''; }
        const who = here.length ? `Здесь: ${here.map(row => row.seat === data.self_seat ? 'ты' : seatName(row)).join(', ')}.` : '';
        const end = mine ? kit.tag('ты здесь', {tone: 'amber'}) : data.self_seat && !ownSeat(data)?.ready ? kit.button('Сесть', () => takeSeat(null).catch(fail), {compact: true, disabled: busy()}) : null;
        return put(el('div', 'ncase-anyseat'), image, put(el('div'), el('strong', null, 'Любое свободное место'), el('span', 'nc-muted', ['Персонажа выберет игра при старте.', who].filter(Boolean).join(' '))), end);
    }
    function npcRow(data, map = assets) {
        const npcs = arr(data.npc_heroes);
        if (!npcs.length) return null;
        const faces = put(el('span', 'faces'), ...npcs.map(row => {
            const art = map.get(row.art?.asset_id);
            if (!art) return put(el('span', 'ncase-face xs blank'), icon('people'));
            const image = el('img', 'ncase-face xs'); image.src = art.url; image.alt = ''; image.loading = 'lazy'; return image;
        }));
        const names = npcs.map(row => lower(row.title)), shown = names.length > 5 ? [...names.slice(0, 4), 'другие'] : names;
        const list = shown.length > 1 ? `${shown.slice(0, -1).join(', ')} и ${shown.at(-1)}` : shown[0];
        return put(el('div', 'ncase-never'), faces, el('span', 'nc-muted', `${npcs.length === 1 ? 'Этого персонажа' : `Этих ${COLLECTIVE[npcs.length] || npcs.length}`} всегда ведёт игра: ${list}.`));
    }
    // «GMT+3» of a zone, or nothing when the runtime cannot name it.
    function zoneOffset(zone) {
        try { return new Intl.DateTimeFormat('en', {timeZone: zone, timeZoneName: 'shortOffset'}).formatToParts(new Date()).find(part => part.type === 'timeZoneName')?.value || ''; }
        catch { return ''; }
    }
    // What missed windows cost (domain/night_case_state.py PACES: afk_fog_windows is one day at any pace; afk_depart_windows 0 — never).
    const ABSENCE_RULE = 'Заглядывай в дело хотя бы раз в сутки. Не зайдёшь целый день — твой герой уйдёт в тень: на вопросы за него ответит ИИ, но действовать и голосовать он не будет. Вернуться можно в любой день до развязки.';
    function windowsCard(data) {
        const slots = arr(data.windows?.slots), count = Number(data.windows?.count) || 14, zone = text(data.timezone) || 'UTC', offset = zoneOffset(zone);
        return kit.panel({icon: 'calendar', title: 'Когда приходят действия'}, el('p', 'nc-lead', `Каждый день ${slotWords(slots)}, по три за раз.`),
            p(`Время по поясу ${zone}${offset && offset !== 'GMT' ? ` (${offset})` : ''}. Всё дело займёт около ${paceDays(slots, count)} дней: так выбрал хозяин стола. Неистраченные действия пропадают.`), p(ABSENCE_RULE));
    }
    // Lobby talk (mockup 4, «Обсуждение»): the hero's portrait and title, the player as a plate; own lines on the right.
    // Everyone in the company reads it; only players at the table write. The draft outlives the poll re-render.
    function lobbyChat(data) {
        const lines = arr(data.chat), joined = Boolean(ownSeat(data));
        const rows = lines.map(line => {
            const hero = arr(data.heroes).find(row => row.id === line.character_id), look = hero ? heroLook(hero, line.look_id) : null;
            const who = put(el('span', 'ncase-who'), el('span', 'nm', hero ? hero.title : 'Любое место'),
                line.mine ? el('span', 'ncase-tag me', 'ты') : el('span', 'ncase-tag', seatName(line)));
            const art = assets.get(look?.art?.asset_id);
            const portrait = art ? Object.assign(el('img', 'ncase-face xs'), {src: art.url, alt: '', loading: 'lazy'}) : put(el('span', 'ncase-face xs blank'), icon('people'));
            return put(el('div', `nc-msg${line.mine ? ' mine' : ''}`), line.mine ? null : portrait, put(el('div', 'bub'), who, p(line.text)));
        });
        const feed = rows.length ? put(el('div', 'nc-chat ncase-lobbychat'), ...rows) : p('Пока тихо. Договоритесь, кто кого играет и когда начинаете.');
        if (rows.length) root.requestAnimationFrame?.(() => { feed.scrollTop = feed.scrollHeight; });
        if (!joined) return kit.panel({icon: 'talk', title: 'Обсуждение', count: lines.length ? String(lines.length) : ''}, feed, p('Писать могут игроки за столом.'));
        const input = el('input', 'nc-field'); input.type = 'text'; input.value = lobbyDraft; input.maxLength = 500;
        input.placeholder = 'Сообщение'; input.setAttribute('aria-label', 'Сообщение в обсуждении'); input.autocomplete = 'off';
        input.addEventListener('input', () => { lobbyDraft = input.value; });
        const send = button('Отправить', async () => {
            const value = lobbyDraft.trim();
            if (!value) return;
            sending = 'Сообщение';
            const result = await mutate(api('lobby-chat'), {command_id: id(), text: value});
            sending = '';
            if (result?.message) { lobbyDraft = ''; chatFocus = true; await refresh(); }
        });
        input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault?.(); send.click(); } });
        // After a sent line the field keeps the focus, so a conversation goes on without a tap.
        if (chatFocus) { chatFocus = false; root.requestAnimationFrame?.(() => input.focus?.()); }
        return kit.panel({icon: 'talk', title: 'Обсуждение', count: lines.length ? String(lines.length) : ''}, feed, put(el('div', 'nc-join'), input, send));
    }
    function openLobby() {
        const data = view.lobby, seats = arr(data.seats), mine = ownSeat(data), owner = room?.role === 'owner';
        const counts = arr(data.allowed_counts), lo = counts[0] || 3;
        const ready = seats.filter(row => row.ready).length, free = arr(data.heroes).filter(hero => !seats.some(row => row.character_id === hero.id)).length;
        const name = field('Имя в этой партии', mine?.name || '');
        const address = choose('Как обращаться в этой партии', [{id: 'n', label: 'Без рода'}, {id: 'm', label: 'Он'}, {id: 'f', label: 'Она'}], data.self?.address_form || 'n');
        if (mine?.ready) { name.input.disabled = true; address.input.disabled = true; }
        lobbyFields = {name: name.input, address: address.input};
        const scene = kit.scene({slot: 'lobby', size: 'short', eyebrow: `Сбор открыт · за столом ${seats.length}`, title: `Готовы ${ready} из ${seats.length}`,
            text: `Выбери персонажа или садись на любое свободное место. Начать можно с ${FROM[lo] || lo} игроков: невзятых персонажей поведёт игра.`,
            bar: kit.track({total: seats.length, ready, label: `Готовы ${ready} из ${seats.length}`})});
        const table = kit.panel({icon: 'people', title: 'Места за столом', count: `свободно ${free}`, cls: 'nc-span'},
            put(el('div', 'ncase-heroes'), ...arr(data.heroes).map(hero => heroCard(hero, data))), anySeat(data), npcRow(data));
        const place = mine ? kit.panel({icon: 'seal', title: 'Как тебя звать'}, p(mine.ready ? 'Готовность подтверждена. Чтобы сменить имя или место, сними её.' : 'Имя и обращение видят все за столом. Потом подтверди готовность внизу.'), name.node, address.node) : null;
        const leave = mine ? put(el('div', 'qw-danger-zone'), button('Покинуть сбор', () => { proposal = {leaveLobby: true, label: 'Покинуть сбор игроков?'}; render(); }, 'danger')) : null;
        return [scene, table, put(el('div', 'nc-col'), lobbyChat(data), place, narratorLobby()), put(el('div', 'nc-col'), owner ? invitePanel() : null, chatsCard(), windowsCard(data), leave)];
    }
    /* The case goes on and this member of the company has no seat: whoever missed the start takes over a hero the game has
       played so far. The page shows only what everybody in the house knows: what happened, who sits here, who is free. */
    let lateHero = null, lateName = null;
    const lookLine = look => [look?.name, years(look?.age)].filter(Boolean).join(', ');
    function lateScreen() {
        const data = view.late, heroes = arr(data.heroes), players = arr(data.players), phase = view.public.clock?.phase;
        const chosen = heroes.find(hero => hero.id === lateHero) || null;
        if (lateHero && !chosen) { lateHero = null; if (heroes.length) notice = errors.seat_taken; }   // taken while this player was deciding
        const now = Number(data.window?.idx) || 1, last = Number(data.window?.last_entry) || now, closed = now > last;
        const why = closed ? `За идущее дело садятся только в самом начале, а сейчас уже ${partOf(now) || 'поздно'}. Стол знает слишком много: догнать его было бы нечестно. Зови компанию на новое дело, когда это закроется.`
            : phase === 'frozen' ? 'Стол остановился: никто давно не заходил. Сесть можно будет, когда кто-то из игроков вернётся.'
            : 'Свободных героев не осталось.';
        const scene = kit.scene({slot: 'lobby', size: 'short', eyebrow: ['Дело уже идёт', partOf(now)].filter(Boolean).join(' · '),
            title: heroes.length ? 'Место за столом есть' : closed ? 'Стол уже закрыт' : 'Сесть сейчас нельзя',
            text: heroes.length ? `Выбери героя. До сих пор его вела игра, дальше поведёшь ты: у тебя те же три действия, что и у всех, и своя тайна. Что было до тебя, расскажем сразу.${endOf(last) ? ` Сесть можно не позже чем ${endOf(last)}.` : ''}` : why});
        const cards = heroes.map(hero => {
            const picked = hero.id === lateHero, sub = lookLine(hero.look);
            const node = put(el('button', 'ncase-hero'), put(el('span', 'pic'), lookPortrait(hero.look), picked ? tick() : null),
                put(el('span', 'cap'), el('span', 'nm', hero.title), sub ? el('span', 'sub', sub) : null));
            node.type = 'button'; node.disabled = busy();
            node.setAttribute('aria-pressed', String(picked)); node.setAttribute('aria-label', [hero.title, sub].filter(Boolean).join(' · '));
            node.addEventListener('click', () => { lateHero = hero.id; notice = ''; render(); });
            return node;
        });
        const table = heroes.length ? kit.panel({icon: 'people', title: 'Свободные герои', count: String(heroes.length), cls: 'nc-span'}, put(el('div', 'ncase-heroes'), ...cards)) : null;
        const about = bodyText(chosen?.look?.public), name = field('Имя в этой партии', lateName ?? text(data.name));
        name.input.addEventListener('input', () => { lateName = name.input.value; });
        const place = heroes.length ? kit.panel({icon: 'seal', title: 'Как тебя звать'}, p('Имя видят все за столом.'), name.node) : null;
        const seats = kit.panel({icon: 'table', title: 'За столом', count: String(players.length)}, put(el('ul', 'nc-list ncase-rows ncase-seated'), ...players.map(row =>
            put(el('li'), artImage(assets, row.look?.art, 'ncase-face sm'), put(el('div'), el('span', 'ttl', row.title), el('span', 'meta', seatName(row)))))));
        return [scene, table, put(el('div', 'nc-col'), about ? kit.panel({icon: 'story', title: chosen.title}, p(about)) : null, place, seats), put(el('div', 'nc-col'), ...premiseCards())];
    }
    function lateDock() {
        const heroes = arr(view.late.heroes), hero = heroes.find(row => row.id === lateHero);
        if (Number(view.late.window?.idx) > Number(view.late.window?.last_entry)) return kit.dock({hint: '', buttons: [button('К моим компаниям', () => entry(), 'primary')]});
        if (!heroes.length) return kit.dock({hint: '', buttons: [button('Проверить снова', () => refresh())]});
        const sit = button(hero ? `Сесть: ${hero.title}` : 'Сесть за стол', async () => {
            sending = 'Место за столом';
            let result = null;
            try { result = await mutate(api('late-seat'), {command_id: id(), character_id: hero.id, name: (lateName ?? text(view.late.name)).trim()}); }
            catch (error) { if (outbox.pending) throw error; notice = errorText(error); }   // refused: read who is free now
            finally { sending = ''; }
            if (result?.receipt?.accepted) lateHero = lateName = null;
            await refresh();
        }, 'primary');
        sit.disabled = sit.disabled || !hero;
        return kit.dock({hint: hero ? `Ты — ${[hero.title, lookLine(hero.look)].filter(Boolean).join(', ')}` : 'Сначала выбери героя', buttons: [sit]});
    }
    // The ready toggle sits in the dock and reads the fields of «Как тебя звать» from main.
    let lobbyFields = null;
    function lobbyDock() {
        const data = view.lobby, mine = ownSeat(data), owner = room?.role === 'owner';
        if (!mine) return kit.dock({hint: 'Ты ещё не за столом', buttons: [button('Присоединиться к столу', () => lobbyCommand('join'), 'primary')]});
        const hero = arr(data.heroes).find(row => row.id === mine.character_id), form = data.self?.address_form || 'n';
        const look = hero && (mine.look_id || !hero.multiple) ? heroLook(hero, mine.look_id) : null;
        const who = !hero ? 'Ты на любом свободном месте' : `Ты — ${hero.title}${look ? [look.name ? ', ' + look.name : '', Number.isInteger(look.age) ? ', ' + years(look.age) : ''].join('') : ' (персонажа выберет игра)'}`;
        const state = mine.ready ? (form === 'f' ? 'готова' : form === 'm' ? 'готов' : 'готовность подтверждена') : form === 'f' ? 'ещё не готова' : form === 'm' ? 'ещё не готов' : 'готовность не подтверждена';
        const readyLabel = mine.ready ? 'Снять готовность' : form === 'f' ? 'Я готова' : 'Я готов';
        const buttons = [button(readyLabel, () => lobbyCommand('ready', {name: lobbyFields?.name.value ?? mine.name ?? '', address_form: lobbyFields?.address.value || form, ready: !mine.ready}), owner ? 'secondary' : 'primary')];
        if (owner) { const start = button('Начать дело', () => startGame(), 'primary'); start.disabled = start.disabled || !data.can_start; buttons.push(start); }
        return kit.dock({layout: 'row', hint: [who, state, owner ? 'ты хозяин стола' : ''].filter(Boolean).join(' · '), buttons});
    }
    let pickedLook = null;
    function pickScreen(hero) {
        const looks = arr(hero.looks), mine = ownSeat(view.lobby), current = mine?.character_id === hero.id ? mine.look_id : null;
        if (!looks.some(look => look.id === pickedLook)) pickedLook = current || looks[0]?.id || null;
        const cards = looks.map(look => {
            const he = look.gender === 'f' ? 'она' : look.gender === 'm' ? 'он' : '';
            const card = put(el('button', 'ncase-look'), put(el('span', 'pic'), lookPortrait(look), look.id === pickedLook ? tick() : null),
                put(el('span', 'cap'), el('span', 'nm', [look.name || look.title, Number.isInteger(look.age) ? look.age : ''].filter(Boolean).join(', ')),
                    el('span', 'sub', [he, lower(look.title || hero.title)].filter(Boolean).join(' · '))));
            card.type = 'button'; card.setAttribute('aria-pressed', String(look.id === pickedLook));
            card.addEventListener('click', () => { pickedLook = look.id; render(); });
            return card;
        });
        const about = bodyText(heroLook(hero, pickedLook).public);
        return [kit.panel({cls: 'nc-span'}, el('span', 'nc-eyebrow', `Место «${hero.title}» · ${plural(looks.length, 'персонаж', 'персонажа', 'персонажей')}`), el('h2', 'nc-h3', 'Кого ты играешь?'),
            p(`Роль в деле одна, персонажи разные: своё имя, возраст, портрет и обращение.${about ? ' ' + about : ''}`), put(el('div', 'ncase-looks'), ...cards))];
    }
    function pickDock(hero) {
        const look = heroLook(hero, pickedLook), any = arr(hero.looks).length === 2 ? 'Любой из двух' : 'Любой из них';
        return kit.dock({layout: 'row', buttons: [button(any, () => takeSeat(hero.id)), button(`Сесть: ${look.name || look.title || hero.title}`, () => takeSeat(hero.id, look.id), 'primary')]});
    }
    function lobby() {
        if (view.lobby?.seating === 'open') return openLobby();
        const data = view.lobby, own = arr(data.seats).find(row => row.seat === data.self_seat);
        const name = field('Имя в этой партии', own?.name || '');
        const address = choose('Как обращаться в этой партии', [{id: 'n', label: 'Без рода'}, {id: 'm', label: 'Он'}, {id: 'f', label: 'Она'}], data.self?.address_form || 'n');
        const buttons = data.self_seat ? [button(own?.ready ? 'Изменить имя и готовность' : 'Я готов', () => lobbyCommand('ready', {name: name.input.value, address_form: address.input.value, ready: !own?.ready})),
            ...(data.can_start ? [button('Начать дело', () => startGame(), 'primary')] : [])] : [button('Присоединиться к столу', () => lobbyCommand('join'), 'primary')];
        return [kit.scene({slot: 'lobby', title: data.case?.title || 'Собираем стол', text: `${data.seats.length} из 12 игроков. Стартуют 4, 5, 8 или 12; каждый подтверждает готовность.`}),
            panel('Стол игроков', kit.seats(arr(data.seats).map(item => ({name: seatName(item), line: item.ready ? 'Готов' : 'Ещё не готов', me: item.seat === data.self_seat})))),
            narratorLobby(),
            panel('Твоё место', ...(data.self_seat ? [name.node, address.node] : []), kit.stack(...buttons)),
            ...(room?.role === 'owner' ? [invitePanel()] : []), chatsCard(),
            ...(data.self_seat ? [panel('Выход', kit.stack(button('Покинуть сбор', () => { proposal = {leaveLobby: true, label: 'Покинуть сбор игроков?'}; render(); }, 'danger')))] : [])];
    }
    function openToggle() {
        if (room?.role !== 'owner' || typeof room.open !== 'boolean' || !kit.toggle) return null;
        const until = room.open && room.open_expires_at ? new Date(room.open_expires_at) : null;
        const clock = until && !Number.isNaN(until.getTime()) ? `${String(until.getHours()).padStart(2, '0')}:${String(until.getMinutes()).padStart(2, '0')}` : '';
        return kit.toggle({title: 'Открытый сбор', on: room.open, onChange: on => setOpen(on),
            text: room.open ? `Стол виден в «Открытых сборах»${clock ? `; без движения за столом уйдёт из списка в ${clock}` : ''}.`
                : 'Чужие игроки увидят стол в «Открытых сборах» и смогут сесть на свободное место.'});
    }
    function invitePanel() {
        const create = button('Создать приглашение', async () => {
            create.disabled = true;
            try {
                invitation = await request(`/api/guest/rooms/${encodeURIComponent(room.id)}/invites`, {method: 'POST', body: {expires_in_seconds: 86400, max_uses: 12}});
                render();
            } finally { create.disabled = false; }
        });
        if (!invitation) return panel('Пригласить друзей', p('Ссылка добавляет в компанию. Каждый отдельно присоединится к сбору; в Telegram-чат она никого не добавляет.'), kit.row(create), openToggle());
        const tg = options.telegram?.(), link = field('Ссылка в компанию', kit.inviteUrl(invitation, tg)); link.input.readOnly = true;
        const copyLink = async () => { await navigator.clipboard.writeText(link.input.value); notice = 'Ссылка скопирована.'; render(); };
        const share = async () => { if (!await kit.shareInvite(invitation, tg, `Садись за стол «${room.title || 'Компания'}»: дело в Ночном городе. Код: ${invitation.short_code}`)) await copyLink(); };
        return panel('Пригласить друзей', kit.ticket({code: invitation.short_code, onCopy: async code => { await navigator.clipboard.writeText(code); notice = 'Код скопирован.'; render(); }}),
            link.node, kit.stack(button('Поделиться ссылкой', share), button('Скопировать ссылку', copyLink)),
            p(`Ссылка откроет сбор ${link.input.value === invitation.telegram_url ? 'в Telegram' : 'в браузере'}. Дальше друг нажимает «Присоединиться к столу», выбирает героя и жмёт «Я готов».`), openToggle());
    }
    // Section tabs as on the mockups: a sign over the label, a badge with what is new since the player last looked.
    // «Гостиная у камина» is the shared feed (talk and the case's shared events); the personal events are in «Досье».
    const TABS = [['place', 'house', 'Место'], ['feed', 'talk', 'Гостиная'], ['board', 'lens', 'Улики'], ['self', 'seal', 'Досье']];
    const tabCount = key => key === 'feed' ? (Number(view?.public?.chronicle_count) || 0) + arr(talk?.lines).filter(line => !line.mine && line.state !== 'waits').length : key === 'board' ? arr(view?.public?.board).length : 0;
    function badge(key) {
        if (!(key in looked)) return 0;
        const now = tabCount(key);
        if (looked[key] == null || tab === key || looked[key] > now) looked[key] = now;
        return now - looked[key];
    }
    /* «?» — how this very screen is played (night-guide.js). It takes the free cell beside the tabs; where there are no tabs it stands in the header. */
    const GUIDE = {place: 'place', archive: 'place', feed: 'talk', board: 'finds', self: 'role', rules: 'start', hearing: 'hearing', narrator: 'talk'};
    function guideChapter() {
        if (!view) return game ? 'start' : fresh || room ? 'company' : 'start';
        if (view.lobby || view.late) return 'company';
        if (!view.self || view.public.final || view.final_summary) return 'hearing';
        if (view.self.status === 'active' && !roleSeen()) return 'role';
        if (tab === 'board' && arr(view.self.matches?.rooms).length && !keptFinds().length) return 'match';
        return GUIDE[tab] || 'start';
    }
    function openGuide(from = null) { root.NightGuide?.open(guideChapter(), {nav: Q.nav, look: lookAt, from}); }
    function guideButton(cls) {
        const ask = el('button', cls, '?'); ask.type = 'button'; ask.setAttribute('aria-label', 'Как играть: про этот экран'); ask.setAttribute('aria-haspopup', 'dialog');
        ask.addEventListener('click', () => openGuide(ask)); return ask;
    }
    function navigation() {
        const nav = el('nav', 'ncase-nav ncase-tabs'); nav.setAttribute('aria-label', 'Разделы дела');
        const tabs = hosted() ? [TABS[1], TABS[0], ...TABS.slice(2)] : TABS;
        return put(nav, ...tabs.map(([key, sign, label]) => {
            const control = el('button', null, label); control.type = 'button';
            control.prepend(icon(sign));
            const fresh = badge(key);
            if (fresh > 0) { const mark = el('b', 'ncase-badge', fresh > 99 ? '99+' : fresh); mark.setAttribute('aria-label', `новых: ${fresh}`); control.append(mark); }
            control.addEventListener('click', () => Promise.resolve((async () => { showTab(key); await loadTab(key); render(); })()).catch(fail));
            control.setAttribute('aria-current', tab === key || tab === 'hearing' && key === 'board' || tab === 'archive' && key === 'place' ? 'page' : 'false'); return control;
        }), root.NightGuide ? guideButton('ncase-ask') : null);
    }
    // Screen 6/11: the role card in the world's hero frame (portrait of this party's look, side sign), then side, secret and goal.
    const SIDES = {investigation: ['Твоя сторона — следствие', 'Знак Следствия'], shadow: ['Твоя сторона — Тень', 'Знак Тени'], independent: ['Ты сам по себе', 'Независимые']};
    function roleCard(data, faction, turning = false) {
        const artwork = assets.get(data.art?.asset_id);
        const figure = el('figure', `ncase-rolecard${turning ? ' turned' : ''}`), frame = el('span', `face${view.self?.status === 'ghost' ? ' ncase-out' : ''}`);
        if (artwork) {
            const portrait = el('img', 'ncase-role-portrait'); portrait.src = artwork.url;
            portrait.alt = text(data.art?.alt).slice(0, 300) || artwork.alt || data.title || 'Портрет роли'; frame.append(portrait);
        }
        figure.append(frame);
        const frameUrl = kit.art?.('frame_hero');
        if (frameUrl) { const border = el('img', 'frame'); border.src = frameUrl; border.alt = ''; figure.append(border); }
        const emblemUrl = kit.art?.(`emblem_${faction}`), side = el('span', 'side', (SIDES[faction] || SIDES.investigation)[1]);
        if (emblemUrl) { const emblem = el('img'); emblem.src = emblemUrl; emblem.alt = ''; side.prepend(emblem); }
        figure.append(put(el('figcaption'), el('span', 'eyebrow', 'Видишь только ты'), el('strong', null, data.title || 'Твоя роль'), side));
        if (turning) { figure.style?.setProperty?.('--dir', String(kit.flip?.dir || 1)); if (kit.flip) kit.flip.dir = 1; }
        return figure;
    }
    function role(turning = false) {
        if (!turning) return dossier();
        const own = view.self, data = own.role || {}, faction = SIDES[own.faction] ? own.faction : 'investigation';
        const look = [data.name, data.age ? plural(Number(data.age), 'год', 'года', 'лет') : ''].filter(Boolean).join(', ');
        return [put(el('section', 'ncase-reveal'), put(el('div', 'ncase-rolewrap'), roleCard(data, faction, flipping), put(el('div', 'ncase-role-copy'),
            card('scales', faction === 'independent' ? said('Ты сам по себе', 'Ты сама по себе') : SIDES[faction][0], '', look ? p(look) : null, p(bodyText(data.bio))),
            arr(own.secrets).length ? card('seal', 'Твоя тайна', '', ...arr(own.secrets).map(item => kit.secret(bodyText(item)))) : null,
            card('laurel', 'Твоя цель', '', p(bodyText(own.goal?.body)), el('h3', 'nc-h3', 'Как засчитывается цель'), p(bodyText(own.goal?.criteria)),
                ...arr(own.personal?.work_progress).map(item => p(`Этапов работы завершено: ${item.completed_stages.length}`))),
            own.truth ? card('eye', 'Что ты знаешь о случившемся', '', kit.secret(bodyText(own.truth.motive)), kit.secret(bodyText(own.truth.method))) : null)))];
    }
    // Screen 11 «Досье» (mockup 11): who you are, the goal and the secret on the left; notes for you and your events on the right.
    function dossier() {
        const own = view.self, data = own.role || {}, faction = SIDES[own.faction] ? own.faction : 'investigation', char = own.character_id;
        const side = el('span', 'ncase-side', SIDES[faction][1]), emblem = kit.art?.(`emblem_${faction}`);
        if (emblem) { const image = el('img'); image.src = emblem; image.alt = ''; side.prepend(image); }
        const person = [data.name, data.age ? plural(Number(data.age), 'год', 'года', 'лет') : ''].filter(Boolean).join(', ');
        const me = card(null, '', '', put(el('div', 'ncase-me'), portraitFrame(char, face(char, 'ncase-face lg')),
            put(el('div'), el('span', 'nc-eyebrow', 'Видишь только ты'), el('strong', null, data.title || heroTitle(char) || 'Твоя роль'),
                person ? el('span', 'nc-muted', person) : null, side)),
            bodyText(data.bio) ? el('p', 'nc-muted', bodyText(data.bio)) : null);
        const goal = card('laurel', 'Цель', '', el('p', 'nc-lead', bodyText(own.goal?.body)),
            bodyText(own.goal?.criteria) ? el('p', 'nc-muted', `Как засчитывается: ${bodyText(own.goal.criteria)}`) : null,
            ...arr(own.personal?.work_progress).map(item => p(`Этапов работы завершено: ${item.completed_stages.length}`)));
        const secrets = arr(own.secrets).length ? card('seal', 'Тайна', '', put(el('div', 'ncase-secrets'), ...arr(own.secrets).map(item => kit.secret(bodyText(item))))) : null;
        const truth = own.truth ? card('eye', 'Что ты знаешь о случившемся', '', put(el('div', 'ncase-secrets'), kit.secret(bodyText(own.truth.motive)), kit.secret(bodyText(own.truth.method)))) : null;
        const archive = arr(own.modules?.archive_requests?.requests).length ? card('papers', 'Запросы в архив', '', ...arr(own.modules.archive_requests.requests)
            .map(item => p(item.status === 'pending' ? `Запрос отправлен. Ответ придёт ${opensAt() || 'вместе с новыми действиями'}.` : 'Архивный ответ — в твоих событиях.'))) : null;
        const column = (...children) => put(el('div', 'nc-col'), ...children.filter(Boolean));
        return [column(me, goal, secrets, truth), column(notes(), view.public.before ? beforeCard() : null, ownEvents(), archive)];
    }
    // «Записки»: private lines other players sent you (a private talk at one place); you answer them in «Гостиная» — «Приватно».
    function notes() {
        const own = view.self.account_id;
        const rows = pages.messages.items.filter(row => row.channel === 'whisper' && row.sender_account_id !== own).slice().reverse();
        if (!rows.length) return null;
        return card('envelope', 'Записки', plural(rows.length, 'записка', 'записки', 'записок'), ...rows.map(row => {
            const char = charOfAccount(row.sender_account_id), seat = arr(view.public.players).find(item => item.account_id === row.sender_account_id);
            return put(el('article', 'ncase-note'), put(el('div', 'from'), char ? portraitFrame(char, face(char, 'ncase-face xs')) : null,
                put(el('span', 'ncase-who'), el('span', 'nm', char ? `от ${heroAs(char, 'gen')}` : 'от участника'), seat ? el('span', 'ncase-tag', seatName(seat)) : null),
                partOf(row.window_idx) ? el('span', 'nc-muted', partOf(row.window_idx)) : null), p(row.text));
        }), el('p', 'nc-muted', 'Записку видишь только ты. Ответить можно в «Гостиной» — «Приватно», если вы в одном месте.'));
    }
    /* What the case opens with (the owner's note of 2026-12-24: the game began without a word of what had happened): where
       we are and what happened — the author's texts — then what to do. It stands before the role card of the first window,
       at the head of the feed and in «Правила дела». */
    const premiseTold = () => Boolean(text(view?.premise?.blurb) || text(view?.premise?.crime));
    function premiseCards() {
        const {blurb, crime} = view.premise;
        return [text(blurb) ? card('house', 'Где мы', '', el('p', 'ncase-tale', blurb)) : null, text(crime) ? card('lens', 'Что случилось', '', el('p', 'ncase-tale', crime)) : null].filter(Boolean);
    }
    /* For whoever sat down later (the owner's word of 2026-12-25): what the whole table already knows, window by window.
       Built from the public chronicle alone, so it says nothing the others would not. */
    function beforeCard() {
        const events = arr(view.public.before), windows = [...new Set(events.map(event => event.window_idx))];
        const of = (idx, kind) => events.filter(event => event.window_idx === idx && event.kind === kind);
        const rows = windows.map(idx => {
            const laid = of(idx, 'board').map(event => arr(view.public.board).find(row => row.id === event.payload.board_id)).filter(Boolean);
            const by = row => { const char = charOfAccount(row.owner_account_id); return char ? heroTitle(char) : 'Участник'; };
            const shown = new Set(arr(view.public.board).map(row => row.observation_id));
            const finds = of(idx, 'observation_granted').filter(event => !shown.has(event.payload.observation_id)).map(event => observationTitle(event.payload.observation_id)).filter(Boolean);
            const proofs = laid.filter(row => row.kind !== 'claim').map(row => `«${boardObservation(row)?.title || 'Улика'}» (${by(row)})`);
            const lines = [...of(idx, 'scene').map(eventText),
                finds.length ? `Стол узнал: ${finds.map(title => `«${title}»`).join(', ')}.` : '',
                proofs.length ? `На доску легли улики: ${proofs.join(', ')}.` : '',
                ...laid.filter(row => row.kind === 'claim').map(row => `Версия, ${by(row)}: «${text(row.text)}»`),
                ...events.filter(event => event.window_idx === idx && ['hearing', 'status', 'npc_revealed', 'player_joined'].includes(event.kind)).map(eventText)].filter(Boolean);
            return lines.length ? put(el('li'), el('span', 'nc-eyebrow', upper(partOf(idx)) || 'До тебя'), ...lines.map(line => el('p', 'ncase-tale', line))) : null;
        }).filter(Boolean);
        const quiet = !events.some(event => ['board', 'scene', 'hearing'].includes(event.kind));
        return card('calendar', 'Что было до тебя', '', rows.length ? put(el('ul', 'ncase-before'), ...rows) : null,
            quiet ? p('Пока тихо: улик на доску никто не выкладывал, обвинений не было.') : null,
            view.public.hearing && !view.public.final ? p('Это слушание решают те, кто сидел за столом, когда его открыли. В следующем голосуешь и ты.') : null,
            p(hosted() ? 'Разговор стола сохранился целиком: он в «Гостиной», листай вверх. Улики лежат во вкладке «Улики».' : 'Улики лежат во вкладке «Улики».'));
    }
    // The day of the final hearing, if nobody hurries the game.
    const finaleDay = () => { const at = calendar().ahead?.[calendar().count]?.at; return at ? dateWords(at) : ''; };
    function firstSteps() {
        const step = (lead, words) => put(el('li'), el('b', null, lead), ` ${words}`);
        return card('story', 'Что делать', '', put(el('ol', 'ncase-next'),
            view.self?.task ? step('Начни с задания.', 'Оно у тебя своё: что проверить и где. Другие его не видят. Вместе с новыми действиями придёт и новое задание.') : null,
            step('Ищи.', 'На вкладке «Место» переходи из комнаты в комнату, осматривай вещи, расспрашивай людей. На это уходят действия, их приходит по три. Ходить можно сколько угодно.'),
            step('Прислушивайся.', 'Героев, которых никто не взял, ведёт игра. Они сами приносят находки на стол, а иногда зовут тебя поговорить наедине.'),
            step('Говори.', hosted() ? 'В «Гостиной» сидят все игроки, ведущий и герои дома. Спрашивай и спорь сколько хочешь: действий это не тратит.' : 'В «Гостиной» собираются все игроки. Спрашивай, спорь, договаривайся.'),
            step('Показывай.', 'Находку видишь только ты, пока не нажмёшь «Показать столу». Это бесплатно, даже если действия кончились.'),
            step('Не спеши.', `Новые действия приходят каждый день ${slotWords(calendar().slots)}. Заходи, когда удобно. ${finaleDay() ? `Развязка ${finaleDay()}` : 'В конце дела'}: стол ответит на вопрос «${finalAsk()[0]}»`)));
    }
    function premiseScreen(eyebrow) {
        const hero = pictureHero({img: kit.sceneUrl?.({slot: 'lobby', time: 'evening'}) || placeUrl(view.self.location), pos: '50% 55%', cls: 'short',
            eyebrow: 'С чего всё началось', title: text(view.premise.title) || 'Дело'});
        const next = () => { premiseRead.add(game); render(); root.scrollTo?.(0, 0); };
        const late = view.public.before;
        return frame([hero, put(el('div', 'nc-col'), ...premiseCards()), put(el('div', 'nc-col'), late ? beforeCard() : null, firstSteps())], late ? 'Дело уже идёт' : 'Дело началось', eyebrow,
            kit.dock({hint: 'Дальше — твоя роль, её видишь только ты', buttons: [button('Взять карту роли', next, 'primary')]}));
    }
    const premiseNote = () => put(el('article', 'ncase-report ncase-premise'), put(el('div'), el('span', 'nc-eyebrow', 'С чего всё началось'),
        ...[view.premise.blurb, view.premise.crime].filter(text).map(words => p(words))));
    /* Screen 6: in the first window the role comes as a card back; a tap turns it over, «Понятно, в усадьбу» goes to the
       place. Remembered for this session only: the client keeps nothing of the case on the device. Whoever has spent an
       action or finished the window has read both, and a later visit opens on the game itself. The counter of commands does
       not tell that: the server marks «зашёл» by a command of its own as soon as the case is opened. */
    const seenRoles = new Set(), premiseRead = new Set();
    // flipping: only the first drawing after the tap plays the turn; every later one (a poll each 8 s) shows the card lying still.
    let turned = false, flipping = false;
    const hasPlayed = () => Number(view.self.ap) < 3 || view.self.finished_window === true;
    const roleSeen = () => options.revealRole === false || seenRoles.has(game) || hasPlayed();
    function revealRole(clock) {
        const eyebrow = dayLine(clock.window_idx || 1);
        if ((premiseTold() || view.public.before) && !premiseRead.has(game) && !turned) return premiseScreen(eyebrow);
        if (!turned) {
            const open = () => { turned = flipping = true; render(); flipping = false; };
            return frame([put(el('section', 'ncase-reveal ncase-turn'), kit.roleCard?.({face: false, onOpen: open}),
                p('Твоя роль — тайна дела. Переверни карту, когда никто не смотрит в твой экран.'))],
            'Твоя роль', eyebrow, kit.dock({hint: 'Нажми на карту или на кнопку', buttons: [button('Перевернуть карту', open, 'primary')]}));
        }
        const done = () => { seenRoles.add(game); turned = false; showTab(homeTab()); render(); };
        return frame(role(true), 'Твоя роль', eyebrow, kit.dock({hint: 'Досье всегда открыто во вкладке «Досье»', buttons: [button('Понятно, в усадьбу', done, 'primary')]}));
    }
    // Event and finale pictures: only assets of the verified pack, alt from the case.
    function sceneArt(art, fallback) {
        const artwork = assets.get(art?.asset_id);
        if (!artwork) return null;
        const title = text(art?.alt).slice(0, 300) || artwork.alt || fallback;
        return looks(sceneImage(artwork.url, title), artwork.url, title);
    }
    function sceneImage(url, alt) {
        const image = el('img', 'ncase-scene-art');
        image.src = url; image.alt = alt;
        image.loading = 'lazy';
        return image;
    }
    /* A picture to look at up close (owner, 2026-12-26): one tap opens it over the whole screen, one more brings it nearer, and it is moved
       by a finger. It lies outside the page of the case, so a fresh view redraws nothing under the player's eyes. */
    let looking = null;
    function stopLooking() {
        if (!looking) return;
        const {box, from} = looking; looking = null;
        Q.nav.pop?.('night-case-picture'); box.remove?.(); from?.focus?.({preventScroll: true});
    }
    function lookAt(url, title, from = null) {
        stopLooking();
        const box = el('section', 'ncase-picture'), image = Object.assign(el('img'), {src: url, alt: title}), glass = put(el('button', 'glass'), image);
        const shut = kit.button('Закрыть', stopLooking, {kind: 'secondary', compact: true});
        let near = false;
        glass.type = 'button'; glass.setAttribute('aria-label', 'Приблизить');
        glass.addEventListener('click', event => {
            const was = image.getBoundingClientRect?.();
            const at = was?.width && event?.detail ? [(event.clientX - was.left) / was.width, (event.clientY - was.top) / was.height] : [.5, .5];
            near = !near; glass.setAttribute('aria-label', near ? 'Отдалить' : 'Приблизить'); box.classList.toggle?.('near', near);
            if (near && glass.scrollTo) glass.scrollTo(image.offsetWidth * at[0] - glass.clientWidth / 2, image.offsetHeight * at[1] - glass.clientHeight / 2);
        });
        box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', title);
        box.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); stopLooking(); } });
        put(box, glass, put(el('div', 'bar'), el('strong', null, title), shut));
        looking = {box, from}; document.body.append(box);
        Q.nav.push?.({id: 'night-case-picture', onBack: () => { stopLooking(); return true; }});
        box.tabIndex = -1; box.focus?.({preventScroll: true});
    }
    // ``node`` — the small picture as it stands on the page; without a drawing it stays what it was.
    function looks(node, url, title, cls = '') {
        if (!node || !url) return node;
        const button_ = put(el('button', `ncase-open pic ${cls}`.trim()), node); button_.type = 'button';
        button_.setAttribute('aria-haspopup', 'dialog'); button_.setAttribute('aria-label', `Рассмотреть: ${title}`);
        button_.addEventListener('click', () => lookAt(url, title, button_));
        return button_;
    }
    const sceneOf = eventId => arr(view?.public?.scenes).find(entry => entry.event_id === eventId);
    // A picture hero as on mockups 12-23: a world scene or a place behind, a case-state object over it.
    function pictureHero({img = null, pos = '', cls = '', eyebrow = '', title = '', text = '', obj = null, extra = null, node = null} = {}) {
        const hero = put(el('section', ['nc-hero', obj ? 'ncase-objhero' : '', cls].filter(Boolean).join(' ')), obj, node,
            put(el('div', 'copy'), eyebrow ? el('span', 'nc-eyebrow', eyebrow) : null, el('h2', null, title), text ? el('p', null, text) : null, extra));
        hero.style?.setProperty?.('--img', img ? `url(${img})` : 'none');
        if (pos) hero.style?.setProperty?.('--pos', pos);
        return hero;
    }
    // The world pack's case-state object (clock, phone, bell, drawer, versions, salver, chair, pen, candle); a case item may stand in.
    function stateObj(key, cls = 'obj', stand = null) {
        const url = kit.art?.(`state_${key}`) || stand || '';
        if (!url) return null;
        const image = el('img', cls); image.src = url; image.alt = '';
        return image;
    }
    const placeUrl = (location, time = sceneTime()) => { const art = assets.get(arr(view?.public?.locations).find(item => item.id === location)?.art?.asset_id); return art ? art.variants?.[time] || art.url : null; };
    const voteUrl = () => kit.sceneUrl?.({slot: 'vote', time: sceneTime()}) || placeUrl(view?.self?.location);
    const itemUrl = observationId => assets.get(observationOf(observationId)?.art?.asset_id)?.url || null;

    /* ---- case components (mockups docs/design/mockups/night-case, styles in night-case.css; MQB-012 stage 1) ---- */
    const TIME_WORDS = {morning: 'Утро', day: 'День', evening: 'Вечер', night: 'Ночь'};
    const icon = name => (kit.icon ? kit.icon(name) : el('span', 'ic'));
    const card = (iconName, title, count, ...children) => kit.panel({icon: iconName, title, count}, ...children);
    const plural = (n, one, few, many) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? one : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? few : many}`;
    // «1 действие» over a group when every choice in it costs the same.
    const costLine = rows => { const costs = new Set(rows.map(row => Number(row.quote.cost) || 0)); const cost = costs.size === 1 ? [...costs][0] : 0; return cost ? plural(cost, 'действие', 'действия', 'действий') : ''; };
    // Action points as diamonds: lit — left in this window.
    function apMeter(left) {
        const total = Math.max(3, Number(left) || 0), node = el('span', 'ncase-ap');
        node.setAttribute('aria-label', `Действий осталось: ${left} из ${total}`);
        for (let i = 0; i < total; i++) node.append(el('i', i < left ? 'on' : ''));
        node.append(el('b', null, `${left} из ${plural(total, 'действия', 'действий', 'действий')}`));
        return node;
    }
    // The portrait of a hero in this party's look, cropped to the head; a neutral mark when the pack has none.
    const lookOf = char => { const looks = view?.public?.looks; return (looks && typeof looks === 'object' ? looks[char] : null) || null; };
    function face(char, cls = 'ncase-face') {
        const art = assets.get(lookOf(char)?.art?.asset_id);
        if (!art) return put(el('span', `${cls} blank`), icon('people'));
        const image = el('img', cls); image.src = art.url; image.alt = ''; image.loading = 'lazy';
        return image;
    }
    // The host and the heroes call one another by name, so the name stands beside the title everywhere (a player's complaint, 2026-12-28).
    const heroName = char => text(lookOf(char)?.name);
    const nameNode = char => heroName(char) ? el('span', 'ncase-name', heroName(char)) : null;
    const heroTitle = char => text(lookOf(char)?.title) || nameOf(char);
    // Owner's answer B1 (2026-11-26): texts decline by the character — its gender and its title in the case
    // (gen/dat/acc/ins/prep from the case's title_forms), not by the player's address form.
    const heroAs = (char, form) => text(lookOf(char)?.title_forms?.[form]) || heroTitle(char);
    // In pickers: the hero first, the player beside.
    const heroLabel = char => { const seat = arr(view?.public?.players).find(row => row.character_id === char); return seat ? `${heroTitle(char)} · ${seatName(seat)}` : heroTitle(char); };
    // The hero first, the player as a small plate beside (NIGHT_CITY_MENU_DESIGN §3.4).
    function plate(row) {
        if (row.controller === 'npc') return el('span', 'ncase-tag game', 'ведёт игра');
        return row.character_id === view.self?.character_id ? el('span', 'ncase-tag me', 'ты') : el('span', 'ncase-tag', seatName(row));
    }
    // Out of play: a removed hero is darkened (owner decision); «killed» waits for a case with deaths and the owner's pick (B7).
    const removed = char => arr(view?.public?.players).some(item => item.character_id === char && item.status === 'ghost');
    const portraitFrame = (char, node) => removed(char) ? put(el('span', 'ncase-faceframe ncase-out'), node) : node;
    // Like a messenger: «в сети» while the case is open (the client reports every 3 minutes), then how long ago, by the hero's gender.
    function seenText(char) {
        const seat = arr(view?.public?.players).find(item => item.character_id === char);
        if (!seat?.seen_at || seat.account_id === view.self?.account_id || seat.status === 'departed') return '';
        const at = new Date(seat.seen_at), now = Date.parse(view.server_now) || Date.now(), minutes = Math.floor((now - at.getTime()) / 60000);
        if (!Number.isFinite(minutes)) return '';
        const was = lookOf(char)?.gender === 'f' ? 'была' : 'был', hhmm = `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`;
        const day = date => new Date(date).setHours(0, 0, 0, 0), days = Math.round((day(now) - day(at)) / 86400000);
        if (minutes < 5) return 'в сети';
        if (minutes < 60) return `${was} ${minutes} мин назад`;
        if (days === 0) return `${was} сегодня в ${hhmm}`;
        if (days === 1) return `${was} вчера в ${hhmm}`;
        return days < 7 ? `${was} ${plural(days, 'день', 'дня', 'дней')} назад` : `${was} давно`;
    }
    const seenLine = char => { const value = seenText(char); return value ? el('span', `ncase-seen${value === 'в сети' ? ' on' : ''}`, value) : null; };
    // A portrait opens the card of its hero: only what the whole table may know, see heroSheet.
    function opens(node, key, label, cls = '') {
        const button_ = put(el('button', `ncase-open ${cls}`.trim()), node); button_.type = 'button';
        button_.setAttribute('aria-haspopup', 'dialog'); button_.setAttribute('aria-label', label);
        button_.addEventListener('click', () => openSheet(key));
        return button_;
    }
    const heroOpens = (char, node, cls) => char ? opens(node, `hero:${char}`, `О герое: ${heroTitle(char)}`, cls) : node;
    const person = row => put(el('li', `ncase-person${row.controller === 'npc' ? ' npc' : ''}`), heroOpens(row.character_id, portraitFrame(row.character_id, face(row.character_id))), el('span', 'nm', heroTitle(row.character_id)), nameNode(row.character_id), plate(row),
        row.controller === 'npc' ? null : seenLine(row.character_id));
    const pressed = row => proposal?.selection_id && proposal.selection_id === row.quote.selection_id;
    // An action as a tile: the item or the speaker's portrait, else the verb's sign; the confirmation names the full action.
    function actTile(row, label, {face: speaker = null, sub = '', sign = 'eye', full = label} = {}) {
        const tile = el('button', 'ncase-act'); tile.type = 'button';
        const art = assets.get(row.art?.asset_id);
        let pic;
        if (speaker) pic = face(speaker, 'face');
        else if (art) { pic = el('img', 'obj'); pic.src = art.url; pic.alt = ''; }
        else pic = put(el('span', 'obj sign'), icon(sign));
        put(tile, pic, put(el('span'), el('span', 'nm', label), sub ? el('span', 'sub', sub) : null));
        if (pressed(row)) tile.setAttribute('aria-pressed', 'true');
        if (busy()) tile.disabled = true;
        tile.addEventListener('click', () => Promise.resolve(selectAction(row, full)).catch(fail));
        return tile;
    }
    // A talk as a tile: the hero's portrait and title, the question under it (always: «Расспросить дворецкого про ночь»
    // names the butler, yet without it three tiles of one hero look the same); the confirmation names both.
    const talkTile = row => actTile(row, row.npc_title || row.label, {face: row.npc_character_id, sub: row.npc_title ? row.label : '',
        full: row.npc_title && !mentions(row.label, row.npc_title) ? `${row.label} · ${row.npc_title}` : row.label});
    // A talk opens at its top (the speaker, then the answer); «К месту» returns to where the place was left.
    let placeScroll = 0;
    const scrollPage = top => root.requestAnimationFrame?.(() => root.scrollTo?.(0, top));
    function openTalk(value) {
        if (tab !== 'place') { showTab('place'); placeScroll = 0; }   // asked from «Гостиная»: the talk screen stands on «Место»
        else if (!conversation) placeScroll = Number(root.scrollY) || 0;
        conversation = {...value, key: windowKey()};
        scrollPage(0);
    }
    // «Поговорить» (mockup 7): one tile per person. A hall of seven people offers twenty questions, so a person with
    // several opens on the talk screen, where the questions are; a single question stays a tile that asks it.
    function talkTiles(talks) {
        const people = new Map();
        for (const row of talks) { const key = row.npc_character_id || row.quote.selection_id; people.set(key, [...(people.get(key) || []), row]); }
        return [...people.values()].map(rows => {
            if (rows.length === 1) return talkTile(rows[0]);
            const npc = rows[0].npc_character_id, tile = el('button', 'ncase-act'); tile.type = 'button';
            put(tile, face(npc, 'face'), put(el('span'), el('span', 'nm', rows[0].npc_title || heroTitle(npc)), el('span', 'sub', plural(rows.length, 'вопрос', 'вопроса', 'вопросов'))));
            if (busy()) tile.disabled = true;
            tile.addEventListener('click', () => { openTalk({npc, question: '', events: [], cost: 0}); render(); });
            return tile;
        });
    }
    /* The map: the rooms stand as on the drawing of the author (`cell`), doors between them. Pressing a room tells what is there
       and leads to it. Without a drawing the rooms stand in two columns. */
    let mapRoom = null;
    const MAP_SIGNS = {task: ['lens', 'твоё задание'], call: ['talk', 'тебя зовут'], match: ['papers', 'есть что сличить'], goal: ['seal', 'твоя личная цель']};
    const signsOf = row => ['task', 'call', 'match', 'goal'].filter(key => key === 'task' ? taskOpen() && view.self.task.location === row.id : key === 'call' ? callOpen() && view.self.call.location === row.id : key === 'match' ? row.match : arr(row.goal).length);
    const waitsIn = row => arr(row.look).length + arr(row.goal).length + (Number(row.match) || 0);
    const sign = key => put(el('i', `sign ${key}`), icon(MAP_SIGNS[key][0]));
    // The deeds of the room one stands in are further down the same screen.
    function toDeeds() {
        const deeds = host.querySelector?.('.ncase-acts')?.closest?.('.nc-card');
        deeds?.scrollIntoView({behavior: 'smooth', block: 'start'});
        return Boolean(deeds);
    }
    function roomTile(row) {
        const place = arr(view.public.locations).find(item => item.id === row.id), art = assets.get(place?.art?.asset_id), here = row.id === view.self.location;
        const count = waitsIn(row), signs = signsOf(row), closed = !row.way, name = place?.name || 'Комната';
        const tile = el('button', ['ncase-room', here && 'here', signs.includes('task') && 'task', closed && 'closed', !count && !here && !signs.length && 'quiet'].filter(Boolean).join(' '));
        tile.type = 'button';
        if (row.cell) { const [x, y, w, h] = row.cell; tile.style?.setProperty('grid-area', `${y} / ${x} / span ${h} / span ${w}`); }
        if (art) tile.append(Object.assign(el('img'), {src: art.variants?.[sceneTime()] || art.url, alt: '', loading: 'lazy'}));
        put(tile, put(el('span', 'marks'), here ? face(view.self.character_id, 'ncase-face xs') : null, ...signs.map(sign), closed ? put(el('i', 'sign'), icon('lock')) : null),
            count ? el('span', 'count', String(count)) : null, el('span', 'nm', name));
        tile.setAttribute('aria-pressed', String(mapRoom === row.id));
        tile.setAttribute('aria-label', [name, here ? 'ты здесь' : closed ? 'заперто' : null, ...signs.map(key => MAP_SIGNS[key][1]), count ? `можно сделать: ${count}` : null].filter(Boolean).join(', '));
        tile.addEventListener('click', () => {
            mapRoom = mapRoom === row.id ? null : row.id;
            if (here && count && toDeeds()) mapRoom = null; else render();
        });
        return tile;
    }
    // A passage between two rooms side by side: it lies under both and is seen between their walls.
    function doors(rows) {
        const cells = new Map(rows.filter(row => row.cell).map(row => [row.id, row.cell])), drawn = [];
        for (const place of arr(view.public.locations)) for (const next of arr(place.connects)) {
            const a = cells.get(place.id), b = cells.get(next);
            if (!a || !b || place.id > next) continue;
            const across = Math.min(a[1] + a[3], b[1] + b[3]) > Math.max(a[1], b[1]), along = Math.min(a[0] + a[2], b[0] + b[2]) > Math.max(a[0], b[0]);
            if (across === along) continue;
            const x = across ? Math.min(a[0] + a[2], b[0] + b[2]) - 1 : Math.max(a[0], b[0]), y = across ? Math.max(a[1], b[1]) : Math.min(a[1] + a[3], b[1] + b[3]) - 1;
            const door = el('i', `door ${across ? 'across' : 'along'}`);
            door.style?.setProperty('grid-area', across ? `${y} / ${x} / span 1 / span 2` : `${y} / ${x} / span 2 / span 1`);
            drawn.push(door);
        }
        return drawn;
    }
    function roomNote(row) {
        const here = row.id === view.self.location, way = arr(row.way), signs = signsOf(row), things = arr(row.look), left = Number(view.self.ap) || 0;
        const where = here ? 'ты здесь' : !row.way ? 'заперто, сейчас туда не попасть' : way.length > 1 ? `идти через: ${way.slice(0, -1).map(placeName).join(', ')}` : 'соседняя комната';
        const list = [signs.includes('task') ? ['task', 'Здесь твоё задание.'] : null, signs.includes('call') ? ['call', `Здесь ждёт ${heroTitle(view.self.call.character_id)}.`] : null, row.match ? ['match', 'Здесь можно сличить находки.'] : null, ...arr(row.goal).map(label => ['goal', `К твоей цели: ${label}`])].filter(Boolean);
        const walk = here || !way.length ? null : kit.button('Идти сюда', () => walkTo(row.id).catch(fail), {kind: 'secondary', disabled: busy()});
        return put(el('div', 'ncase-roomnote'), put(el('div', 'head'), el('strong', null, placeName(row.id)), el('span', 'nc-muted', where)),
            list.length ? put(el('ul', 'ncase-traces'), ...list.map(([key, words]) => put(el('li'), sign(key), el('span', null, words)))) : null,
            here ? p('Осматривать здесь больше нечего.')
                : !row.way ? null : things.length ? p(`${things.slice(0, 5).join(' · ')}${things.length > 5 ? ` · и ещё ${things.length - 5}` : ''}`)
                : list.length ? null : p('Осматривать там больше нечего. Кто в комнате, увидишь на месте.'),
            !here && row.way && waitsIn(row) && !left ? el('p', 'nc-muted', `Действия кончились: дойти можно, а осмотреть пока нет, ${nextWords()}.`) : null,
            walk ? kit.row(walk) : null);
    }
    function mapCard(moves) {
        const rows = houseRooms(), asked = roomOf(mapRoom), planned = rows.every(row => row.cell), cost = costLine(moves);
        if (!rows.length || !moves.length) return null;
        const plan = put(el('div', `ncase-plan${planned ? '' : ' plain'}`), ...(planned ? doors(rows) : []), ...rows.map(roomTile));
        plan.dataset.qwPlan = '';
        const known = ['task', 'call', 'match', 'goal'].filter(key => rows.some(row => signsOf(row).includes(key)));
        return card('house', 'Карта', cost ? `шаг: ${cost}` : 'ходить бесплатно', plan, asked ? roomNote(asked)
            : put(el('div', 'ncase-legend'), el('p', 'nc-muted', 'Нажми на комнату: узнаешь, что в ней, и сможешь туда пойти. Своя комната ведёт к делам, которые ждут здесь.'),
                put(el('div', 'keys'), rows.some(waitsIn) ? put(el('span'), el('i', 'count', '3'), 'сколько там дел') : null, ...known.map(key => put(el('span'), sign(key), MAP_SIGNS[key][1])))));
    }
    // From another tab to a room on the map; to the deeds themselves when one stands in it.
    function showOnMap(id) {
        const here = id === view.self.location;
        mapRoom = here ? null : id; showTab('place');
        root.requestAnimationFrame?.(() => { if (!here || !toDeeds()) host.querySelector?.('.ncase-plan')?.scrollIntoView?.({block: 'center'}); });
    }
    const windowKey = () => `${game}:${view?.public?.clock?.window_seq}`;
    const actingAgain = () => reopened === windowKey();
    // Finding 5: what this window's inspection here turned up stays on the place, in the evidence frame; all finds are in «Улики».
    function foundHere(own, location) {
        const idx = view.public.clock?.window_idx;
        const items = arr(own.observations).filter(item => item.source?.kind === 'action' && item.source?.window_idx === idx && item.source?.location === location?.id);
        if (!items.length) return null;
        return card('lens', 'Найдено здесь', String(items.length), ...items.map(item => evidenceCard(item, onBoard(item.observation_id) ? 'Твоя находка · видит весь стол' : 'Твоя находка · видишь только ты', [showButton(item.observation_id)].filter(Boolean))),
            kit.stack(button('Все находки — в «Уликах»', () => showTab('board'))));
    }
    // Screen 8 «Разговор» (mockup 8): the speaker, the question and the answer, what went to the finds, the next questions.
    const talking = () => Boolean(conversation && conversation.key === windowKey() && tab === 'place' && view?.self?.status === 'active');
    const hostedTalk = () => pages.self.items.find(item => conversation?.events.includes(item.event_id));
    function talkScreen() {
        const own = view.self, npc = conversation.npc, location = arr(view.public.locations).find(item => item.id === own.location);
        const answer = arr(own.results).find(item => conversation.events.includes(item.event_id));
        const known = new Map(arr(own.observations).map(item => [item.observation_id, item]));
        const look = lookOf(npc), line = bodyText(look?.public) || text(look?.public);
        const speaker = put(el('section', 'nc-card nc-span'), put(el('div', 'ncase-npc'), face(npc, 'portrait'),
            put(el('div'), el('span', 'nc-eyebrow', `${location?.name || 'Усадьба'} · ${TIME_WORDS[sceneTime()].toLowerCase()}`),
                put(el('span', 'ncase-who'), el('span', 'nm', heroTitle(npc)), el('span', 'ncase-tag game', 'ведёт игра')),
                line ? el('p', 'nc-muted', line) : null)));
        const said_ = answer ? bodyText(answer.body) || text(answer.body) : '';
        const found = arr(answer?.observation_ids).map(id => known.get(id)).filter(Boolean);
        // Opened from «Поговорить» there is no question yet: only the speaker and what can be asked.
        const chat = !conversation.question ? null : card('talk', 'Разговор', '', put(el('div', 'nc-chat'),
            put(el('div', 'nc-msg mine'), put(el('div', 'bub'), p(conversation.question))),
            put(el('div', 'nc-msg'), face(npc, 'ncase-face xs'), put(el('div', 'bub ncase-npc-say'), el('span', 'who', heroTitle(npc)),
                ...told(hostedTalk(), said_ || 'Ответ ещё в пути: он появится здесь и в «Досье».'))),
            ...found.map(item => put(el('span', 'nc-sys'), icon(item.kind === 'claim' ? 'story' : 'lens'),
                `В твои находки: «${item.title}» — ${item.kind === 'claim' ? 'утверждение' : 'доказательство'}`)),
            ...found.map(item => showButton(item.observation_id)).filter(Boolean).map(node => kit.row(node))));
        const more = choiceList().filter(row => row.quote.kind === 'talk' && row.npc_character_id === npc);
        const ask = card('talk', 'Расспросить', costLine(more), more.length
            ? put(el('div', `ncase-acts${more.length === 1 ? ' one' : ''}`), ...more.map(row => actTile(row, row.label, {face: npc, full: `${row.label} · ${heroTitle(npc)}`})))
            : p(`${heroTitle(npc)} сейчас больше ничего не добавит.`));
        return [speaker, chat ? put(el('div', 'nc-col'), chat) : null, put(el('div', chat ? 'nc-col' : 'nc-col nc-span'), ask)];
    }
    function talkDock() {
        const left = Number(view.self.ap) || 0, cost = conversation.cost;
        return kit.dock({hint: `${cost ? `Разговор стоил ${plural(cost, 'действие', 'действия', 'действий')} · ` : ''}осталось ${plural(left, 'действие', 'действия', 'действий')}`,
            buttons: [button('К месту', () => { conversation = null; render(); scrollPage(placeScroll); }, 'primary')]});
    }
    // Screen 7 «Место» (mockups, MQB-012 stage 2): the place by time of day with the action points, the window's event,
    // the people nearby by portrait, where to go as place tiles and what to do as action tiles.
    function place() {
        const own = view.self, location = arr(view.public.locations).find(item => item.id === own.location);
        const over = Boolean(view.public.final || view.final_summary);
        const moves = choiceList().filter(row => row.quote.kind === 'move');
        const acts = choiceList().filter(row => ['act', 'archive_request', 'story_reply'].includes(row.quote.kind));
        const talks = choiceList().filter(row => row.quote.kind === 'talk');
        const nearby = arr(own.nearby).filter(row => row.character_id !== own.character_id);
        const time = sceneTime(), ghost = own.status === 'ghost', departed = own.status === 'departed';
        const scene = put(el('section', 'nc-hero ncase-place'), put(el('div', 'copy'),
            el('span', 'nc-eyebrow', departed ? TIME_WORDS[time] : `${TIME_WORDS[time]} · ты здесь`), el('h2', null, location?.name || 'Усадьба'), p(bodyText(location?.body)),
            over || ghost || departed ? null : put(el('div', 'ncase-hero-row'), apMeter(own.ap)), over || departed ? null : narratorLine()));
        const artwork = assets.get(location?.art?.asset_id);
        const placeArt = artwork && (artwork.variants?.[time] || artwork.url);
        scene.style?.setProperty('--img', placeArt ? `url(${placeArt})` : 'none');
        if (placeArt) scene.append(looks(icon('full'), placeArt, location?.name || 'Усадьба', 'corner'));
        if (over) return [scene];
        const window_ = view.public.clock?.window_idx;
        const current = arr(view.public.scenes).filter(entry => entry.window_idx === window_).at(-1);
        const shared = current ? put(el('section', 'nc-card'), put(el('div', 'ncase-event'), sceneArt(current.art, 'Сцена дела'),
            put(el('div'), el('span', 'nc-eyebrow', 'Сейчас в усадьбе'), ...told(pages.public.items.find(item => item.event_id === current.event_id), bodyText(current.body))))) : null;
        if (ghost) return removedScreen(shared, recap());
        // Finding 7: a player who left the case reads the place and the window's event, nothing to do or go to.
        if (departed) return [scene, shared];
        const found = foundHere(own, location);
        // Finding 4: a finished window closes the place; «Ещё действовать» in the window bar reopens it.
        const people = card('people', 'Кто рядом', nearby.length ? String(nearby.length) : '',
            nearby.length ? put(el('ul', 'ncase-people'), ...nearby.map(person)) : p(said('Сейчас ты здесь один.', 'Сейчас ты здесь одна.')));
        if (own.finished_window && !actingAgain()) return [scene, shared, recap(), found, people];
        const stuck = spent() && !moves.length && !acts.length && !talks.length;
        const free = hostListens() && !stuck ? field('Что ты хочешь сделать?', freeText, true) : null;
        free?.input.addEventListener('input', () => { freeText = free.input.value; freeNote = ''; });
        return [scene, taskCard(), callCard(), mapCard(moves), shared, recap(), found, letterCard(), people,
            ...actionGroups(acts.filter(row => !['archive_request', 'story_reply'].includes(row.quote.kind))),
            tracesCard(),
            archiveEntry(acts.filter(row => row.quote.kind === 'archive_request')),
            talks.length ? card('talk', 'Поговорить', costLine(talks), put(el('div', 'ncase-acts'), ...talkTiles(talks))) : null,
            acts.length || talks.length ? null : stuck ? card('hourglass', 'Действия кончились', '',
                    p(`Все действия потрачены, а переход тоже стоит действия. Поэтому пока ты остаёшься здесь: ${nextWords()}.`),
                    p('Сейчас можно бесплатно говорить за столом и показывать находки.'),
                    kit.row(...[hosted() ? button('В «Гостиную»', () => showTab('feed')) : null, button('К находкам', () => showTab('board'))].filter(Boolean)))
                : spent() ? card('hourglass', 'Действия кончились', '', p(`${upper(nextWords())}. Ходить по дому, говорить за столом и показывать находки можно и сейчас.`))
                : card('lens', 'Действия', '', p(moves.length ? 'Здесь больше нечего осмотреть. Где ещё есть дела, показывает карта.' : 'Здесь пока нечего делать.')),
            ...(free ? freeIntent(free) : [])];
    }
    // Free words need a server that can read them and an AI host in this very case that answers this very player.
    const hostListens = () => boot?.capabilities?.free_intent === true && ai?.own_words === true;
    // Any offered action by its full name, as its own button would confirm it.
    function deed(row) {
        const params = row.quote.params || {};
        if (row.quote.kind === 'move') return `Перейти: ${placeName(params.location)}`;
        if (row.quote.kind === 'pin') return `На доску: ${observationTitle(params.observation_id) || 'твоя находка'}`;
        return row.npc_title && !mentions(row.label, row.npc_title) ? `${row.label} · ${row.npc_title}` : row.label || 'действие';
    }
    // Screen 20 «Своими словами» (with the AI host): the host maps the words to one of the actions offered here;
    // nothing is spent until the player confirms, and words it cannot map are answered beside the field.
    // The party has one host: while it tells a story the words wait, and the same request is asked again until it is read.
    async function hearWords(words) {
        const body = {request_id: id(), text: words, selection_id: null}, at = windowKey();
        let result = await mutate(api('intent'), body);
        for (let left = 20; result?.code === 'intent_pending' && left > 0; left--) {
            await new Promise(resolve => setTimeout(resolve, 1000));
            if (!live() || at !== windowKey()) return null;
            if (!outbox.busy && !outbox.pending) result = await request(api('intent'), {method: 'POST', body, timeout: 20000});
        }
        return live() && at === windowKey() ? result : null;
    }
    async function askHost(words, note = value => { freeNote = value; }) {
        if (asking || outbox.busy || outbox.pending) return;
        if (!words.trim()) { note('Сначала напиши, что хочешь сделать.'); render(); return; }
        asking = true; note('Ведущий читает…'); let result = null;
        try { result = await hearWords(words.trim()); }
        finally {
            asking = false;
            note(result?.kind !== 'clarification' ? '' : spent() ? `Действия кончились, поэтому сделать это сейчас нельзя: ${nextWords()}.`
                : result.code === 'intent_pending' ? 'Ведущий сейчас занят. Попробуй ещё раз через минуту или выбери действие кнопкой. Ничего не потрачено.'
                : 'Ведущий не понял. Напиши точнее или выбери одну из доступных кнопок. Ничего не потрачено.');
        }
        if (result?.kind === 'proposal') {
            const row = choiceList().find(item => item.quote.selection_id === result.proposal.selection_id);
            proposal = {...result.proposal, free: true, kind: row?.quote.kind, label: `Предложенное действие: ${row ? deed(row) : 'действие'}`,
                talk: row?.quote.kind === 'talk' ? {npc: row.npc_character_id, question: row.label} : null};
        }
        render();
    }
    function freeIntent(free) {
        const intro = put(el('div', 'ncase-free'), stateObj('pen'), el('p', 'nc-muted',
            'Опиши, что хочешь сделать. Ведущий подберёт подходящее действие из доступных. Пока ты не подтвердишь, ничего не тратится.'));
        // The answer stands here, by the field: at the top of the page nobody would see it.
        const ask = card('story', 'Своими словами', '', intro, free.node, freeNote ? status(freeNote) : null,
            asking ? null : kit.row(button('Предложить действие', () => askHost(free.input.value))));
        const row = proposal?.free ? choiceList().find(item => item.quote.selection_id === proposal.selection_id) : null;
        const understood = row ? card('vial', 'Ведущий понял так', '', put(el('div', 'ncase-acts one'),
            actTile(row, row.npc_title || deed(row), {face: row.npc_character_id || null, full: deed(row), sign: {move: 'door', pin: 'papers'}[row.quote.kind] || GROUP_SIGN[row.quote.kind] || 'eye',
                sub: [row.npc_title ? row.label : '', Number(row.quote.cost) ? plural(Number(row.quote.cost), 'действие', 'действия', 'действий') : 'без траты действий'].filter(Boolean).join(' · ')})),
            el('p', 'nc-muted', 'Не то? Нажми «Отмена» и напиши точнее. Пока ты не подтвердишь, ничего не тратится.')) : null;
        return [ask, understood];
    }
    // A removed player: one free action per window (MANOR_MODULES_V2 §9). Everything offered comes from the menu.
    function removedActions() {
        const own = view.self, rows = choiceList().filter(row => ghostKinds.has(row.quote.kind));
        const can = [mystic() ? 'показать знак' : null, 'выложить воспоминание на доску', 'передать его одному игроку лично', 'ответить «да» или «нет» на вопрос'].filter(Boolean);
        const intro = el('p', 'nc-muted', rows.length ? `Выбери одно: ${can.join(', ')}. Ты отдаёшь только то, что знал твой персонаж.`
            : `Сейчас действовать нечем: ты уже ${said('сделал', 'сделала')} своё действие или в памяти пока нет того, что можно передать.${opensAt() ? ` Следующее придёт ${opensAt()}.` : ''}`);
        const asked = questions().filter(q => q.ghost_character === own.character_id && q.status === 'open').map(q => {
            const answers = rows.filter(row => row.quote.kind === 'testimony_answer' && row.quote.params.question_event_id === q.question_event_id);
            return panel(`Вопрос от ${heroAs(q.asker_character, 'gen')}`, p(`«${q.text}»`), p(`Ответ увидят все.${endOf(q.answer_by) ? ` Срок — ${endOf(q.answer_by)}.` : ''}`),
                answers.length ? kit.row(...answers.map(row => button(row.quote.params.answer === 'yes' ? 'Да' : 'Нет', () => selectAction(row, `Ответить «${row.quote.params.answer === 'yes' ? 'да' : 'нет'}»`)))) : null);
        });
        const memories = new Map();
        for (const row of rows.filter(item => ['ghost_share', 'ghost_whisper'].includes(item.quote.kind))) {
            const key = row.quote.params.observation_id;
            if (!memories.has(key)) memories.set(key, {share: null, whisper: []});
            if (row.quote.kind === 'ghost_share') memories.get(key).share = row; else memories.get(key).whisper.push(row);
        }
        const all = [...arr(own.observations), ...arr(view.public.observations)];
        const cards = [...memories].map(([key, item]) => {
            const observation = all.find(entry => entry.observation_id === key) || {title: 'Воспоминание'};
            const title = observation.title || 'воспоминание';
            const offered = item.whisper.map(row => row.quote.params.recipient);
            const to = offered.length ? choose('Кому передать лично', offered.map(char => ({id: char, label: heroLabel(char)})), offered.includes(whisperTo.get(key)) ? whisperTo.get(key) : offered[0]) : null;
            to?.input.addEventListener('change', () => whisperTo.set(key, to.input.value));
            const buttons = [...(item.share ? [button('На доску', () => selectAction(item.share, `На доску: ${title}`))] : []),
                ...(to ? [button('Передать лично', () => {
                    const row = item.whisper.find(entry => entry.quote.params.recipient === to.input.value);
                    return row ? selectAction(row, `Передать «${title}» ${heroAs(row.quote.params.recipient, 'dat')}`) : null;
                })] : [])];
            return evidenceCard(observation, 'Твоё воспоминание. На доске его увидят все, лично — только тот, кому передашь.', buttons, to?.node);
        });
        const signs = rows.filter(row => row.quote.kind === 'ghost_sign');
        const sent = arr(own.modules?.ghost_whisper?.sent).map(row => p(`${partOf(row.window_idx) ? `${upper(partOf(row.window_idx))}: ` : ''}«${observationTitle(row.observation_id) || 'воспоминание'}» — ${heroAs(row.recipient_character, 'dat')}`));
        return [intro, ...asked, cards.length ? card('papers', 'Твои воспоминания', plural(cards.length, 'запись', 'записи', 'записей'), ...cards) : null,
            signs.length ? panel('Явление', p('Знак увидят все за столом. Каждый знак — один раз за дело.'), kit.row(...signs.map(row => button(row.label, () => selectAction(row, `Явление: ${row.label}`))))) : null,
            sent.length ? panel(said('Ты уже передал лично', 'Ты уже передала лично'), ...sent) : null];
    }
    // Actions grouped by verb into cards of tiles: «Осмотреть · 1 действие» once, then the objects only.
    // The confirmation still names the full action.
    const GROUP_SIGN = {archive_request: 'papers', story_reply: 'envelope', act: 'eye'};
    function actionGroups(rows) {
        const groups = new Map(), VERB = /^([^:]{2,40}):\s*(.+)$/;
        // Labels without «Глагол: предмет» share one card; it is «Другие действия» only beside verb groups.
        const rest = rows.some(row => row.quote.kind === 'act' && VERB.test(row.label)) ? 'Другие действия' : 'Что сделать здесь';
        for (const row of rows) {
            const kind = row.quote.kind, split = VERB.exec(row.label);
            const [title, short] = kind === 'act' && arr(view.self.matches?.here).includes(row.quote.params.action_id) ? ['Сличить находки', row.label] : kind === 'archive_request' ? ['Запросить в архиве', row.label] : kind === 'story_reply' ? ['Письмо', row.label]
                : split ? [split[1], split[2]] : [rest, row.label];
            if (!groups.has(title)) groups.set(title, {kind, items: []});
            groups.get(title).items.push({row, full: row.label, short});
        }
        return [...groups].map(([title, {kind, items}]) => {
            const sign = title === 'Сличить находки' ? 'papers' : /осмотр/i.test(title) ? 'lens' : GROUP_SIGN[kind] || 'eye';
            const rowsOf = items.map(item => item.row), shared = costLine(rowsOf);
            return card(sign, title, shared, put(el('div', 'ncase-acts'), ...items.map(item => actTile(item.row, item.short, {sign, full: item.full,
                sub: !shared && item.row.quote.cost ? plural(Number(item.row.quote.cost), 'действие', 'действия', 'действий') : ''}))));
        });
    }
    // Before the window is left: a find kept in the pocket helps nobody, but keeping it is a move of its own.
    function keptNote(finished = false) {
        const kept = keptFinds();
        return kept.length ? [p(`Стол пока не знает ${findsWord(kept.length)}. Показать можно и сейчас, это бесплатно.${finished ? ' После этого нажми «Идём дальше» ещё раз.' : ''}`),   // any command reopens it
            kit.row(kept.length === 1 ? showButton(kept[0]) : kit.button('Выбрать, что показать', () => showTab('board'), {kind: 'secondary', compact: true}))] : [];
    }
    // Shown on every tab. Who else has finished stays private: the kernel keeps it out of the public view.
    function windowBar() {
        const own = view.self, pub = view.public, clock = pub.clock || {};
        if (pub.final || view.final_summary || own.status !== 'active' || !['investigation', 'final_hearing'].includes(clock.phase)) return null;
        // The server lets a finished player act again (that action un-finishes the window), so the place says so plainly.
        if (own.finished_window) return panel(said('Ты готов идти дальше', 'Ты готова идти дальше'),
            p(`Ждём остальных: ${nextWords()}. Если так скажут все, это случится раньше.`), ...keptNote(true),
            tab !== 'place' ? null : actingAgain() ? p('Действия снова открыты. Первое же из них отменит твоё «Идём дальше».')
                : put(el('div'), p('Остальные твои действия закрыты.'),
                    kit.stack(button('Ещё действовать', () => { reopened = windowKey(); render(); }))));
        const finish = choiceList().find(row => row.quote.kind === 'finish_window');
        return finish ? card('hourglass', 'Идём дальше?', '', p(`${upper(nextWords())}. ${said('Сделал', 'Сделала')} всё, что ${said('хотел', 'хотела')}? Нажми «Идём дальше»: если так скажут все, ждать не придётся. Это не выход из игры, говорить за столом можно и потом.`), ...keptNote(), kit.stack(actionButton(finish))) : null;
    }
    // One record in the world's evidence frame (mockup screen 10): proof — found by the game, claim — words, may be false.
    // The item's picture when the pack has it, otherwise a sign on the plate.
    function evidenceCard(item, source, actions = [], extra = null) {
        const claim = item.kind === 'claim', art = assets.get(item.art?.asset_id);
        const picture = art?.url || (claim ? assets.get(lookOf(item.speaker)?.art?.asset_id)?.url : null) || null;
        const record = kit.evidence({onPicture: picture ? from => lookAt(picture, item.title || (claim ? 'Утверждение' : 'Улика'), from) : null, kind: claim ? 'claim' : 'proof', title: item.title || (claim ? 'Утверждение' : 'Доказательство'),
            image: picture, icon: claim ? 'story' : 'papers', meta: source || '', text: bodyText(item.body) || text(item.text),
            children: [extra, actions.length ? kit.row(...actions) : null]});
        record.className += ` ncase-evi${claim ? ' claim-card' : ''}`;
        return record;
    }
    // The sheet from below with one record in full (owner decision 2026-12-10: tiles, the full text on tap). Its actions
    // close it first: their confirmation is in the dock, which the sheet would cover.
    function openSheet(key) {
        if (sheetKey == null) Q.nav.push?.({id: 'night-case-sheet', onBack: () => { closeSheet(); return true; }});   // from one sheet to another: one step back closes it
        sheetKey = key; render();
    }
    function closeSheet(redraw = true) {
        if (sheetKey == null) return;
        sheetKey = null; Q.nav.pop?.('night-case-sheet');
        if (redraw) render();
    }
    function sheet(title, ...children) {
        const scrim = el('div', 'nc-sheet-scrim');
        scrim.addEventListener('click', () => closeSheet());
        const shut = kit.button('Закрыть', () => closeSheet(), {kind: 'text', compact: true});
        const box = put(el('section', 'nc-sheet'), put(el('div', 'nc-sheet-head'), el('strong', null, title), shut), ...children);
        box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', title);
        box.tabIndex = -1;
        root.setTimeout?.(() => { if (box.isConnected && !box.contains?.(document.activeElement)) box.focus?.({preventScroll: true}); }, 0);
        return [scrim, box];
    }
    // The picture of a record: the item, the one whose words these are, or a sign of a record without a drawing. The lens is not
    // used for it: players read it as «still unknown» (owner, 2026-12-25). A room is never drawn: it may not be named in the record.
    function recordPic(item) {
        const claim = item?.kind === 'claim', art = assets.get(item?.art?.asset_id) || claim && assets.get(lookOf(item.speaker)?.art?.asset_id);
        return art ? Object.assign(el('img', item?.art ? '' : 'who'), {src: art.url, alt: '', loading: 'lazy'}) : put(el('span', 'sign'), icon(claim ? 'story' : 'papers'));
    }
    // A tile of «Улики»: the item's picture (or a sign), its title and one short line; the record itself is in the sheet.
    function evidenceTile(entry) {
        const {key, item, line, mark} = entry, claim = item.kind === 'claim', pic = recordPic(item);
        const title = item.title || (claim ? 'Утверждение' : 'Улика');
        const tile = put(el('button', `ncase-evi-tile${claim ? ' claim' : ''}`), put(el('span', 'pic'), pic, mark ? el('span', 'ncase-evi-flag', mark) : null),
            el('span', 'nm', title), line ? el('span', 'sub', line) : null);
        tile.type = 'button'; tile.setAttribute('aria-haspopup', 'dialog'); tile.setAttribute('aria-label', `Открыть: ${title}`);
        tile.addEventListener('click', () => openSheet(key));
        return tile;
    }
    const tileGrid = entries => put(el('div', 'ncase-evi-grid'), ...entries.map(evidenceTile));
    // Screen 10 «Улики»: the board of the case (what the table has published, signed «герой · игрок · вечер 3-го дня») and the own
    // finds that are not on the board yet, both as tiles; the accusation and a new version below.
    const boardKey = row => row.observation_id ? `obs:${row.observation_id}` : `row:${row.id}`;
    // Every record this player may read, by the key of its sheet: the board of the table and the own finds.
    function records() {
        const all = [...arr(view.public.observations), ...arr(view.self.observations)], observations = new Map(all.map(item => [item.observation_id, item]));
        const signed = account => {
            const char = charOfAccount(account), seat = arr(view.public.players).find(row => row.account_id === account);
            return [char ? heroTitle(char) : null, account === view.self.account_id ? 'ты' : seat ? seatName(seat) : null].filter(Boolean).join(' · ');
        };
        const windowOf = row => view.public.board_windows?.[row.id];
        const lost = new Set(arr(view.self.personal?.lost_observations));
        // A short button in the sheet names the find for screen readers and in the confirmation; it closes the sheet first.
        const publish = (row, short, full) => {
            const node = kit.button(`${short}${row.quote.cost ? ` · ${costWords(row.quote.cost)}` : ''}`, () => { closeSheet(false); return Promise.resolve(selectAction(row, full)).catch(fail); },
                {kind: 'secondary', compact: true, disabled: busy()});
            node.setAttribute('aria-label', full);
            return node;
        };
        const ownActions = item => {
            const title = item.title || 'улика';
            return choiceList().filter(row => ['pin', 'ghost_share'].includes(row.quote.kind) && row.quote.params.observation_id === item.observation_id)
                .map(row => row.quote.kind === 'pin'
                    ? publish(row, onBoard(item.observation_id) ? 'Подтвердить от себя' : 'Показать столу', `${onBoard(item.observation_id) ? 'Подтвердить от себя' : 'Показать столу'}: ${title}`)
                    : publish(row, row.label, `${row.label}: ${item.title || 'воспоминание'}`));
        };
        const ownWhere = item => {
            const source = item.source || {};
            return source.kind === 'ghost' ? `Передано лично от ${heroAs(source.actor_character, 'gen')} — ${mystic() ? 'призрака дела' : 'выбывшего из дела'}`
                : [source.location ? placeName(source.location) : null, partOf(source.window_idx)].filter(Boolean).join(' · ') || 'Твоя находка';
        };
        const mine = new Map(arr(view.self.observations).map(item => [item.observation_id, item]));
        // One tile per published observation: a second publisher is a name on it, not a second copy.
        const groups = new Map();
        for (const row of arr(view.public.board)) {
            const key = boardKey(row);
            if (!groups.has(key)) groups.set(key, {row, owners: []});
            const owner = signed(row.owner_account_id);
            if (owner && !groups.get(key).owners.includes(owner)) groups.get(key).owners.push(owner);
        }
        // The newest publications first: what the table found last is what a player opens the tab for.
        const newestFirst = [...groups].map((group, i) => ({group, i, w: Number(windowOf(group[1].row)) || 0})).sort((a, b) => b.w - a.w || a.i - b.i).map(item => item.group);
        const publicEntries = newestFirst.map(([key, {row, owners}]) => {
            const when = partOf(windowOf(row));
            if (row.kind === 'claim') return {key, item: {kind: 'claim', title: text(row.text) || 'Версия игрока'}, line: ['версия', when].filter(Boolean).join(' · '),
                source: ['Версия: ' + (owners.join('; ') || 'игрок'), when].filter(Boolean).join(' · '), actions: []};
            const observation = row.observation || observations.get(row.observation_id);
            const own = mine.get(row.observation_id);
            return {key, item: observation || {kind: row.kind, title: 'Улика', text: row.text}, line: when,
                // «герой · игрок» pairs: a comma inside «Дочь от первого брака, …» would blur where one ends, so «;» between them.
                source: [owners.join('; ') || 'Опубликовано на доске', when].filter(Boolean).join(' · '),
                said: arr(view.public.board).filter(item => boardKey(item) === key && wordsOn(item)).map(item => el('p', 'ncase-said', `${heroTitle(gameHero(item.owner_account_id))}: «${wordsOn(item)}»`))[0] || null,
                state: own && lost.has(own.observation_id) ? 'Оригинала больше нет: от него остался пепел.' : '', actions: own ? ownActions(own) : []};
        });
        const ownEntries = arr(view.self.observations).filter(item => !onBoard(item.observation_id)).map(item => {
            const burnt = lost.has(item.observation_id);
            return {key: `mine:${item.observation_id}`, item, line: burnt ? 'пепел' : ownWhere(item), mark: burnt ? null : 'не на доске',
                source: ownWhere(item), state: burnt ? 'Оригинала больше нет: от него остался пепел. Записанное тобой — всё, что от него осталось.' : '', actions: ownActions(item)};
        });
        return {publicEntries, ownEntries};
    }
    const recordSheet = open => sheet(open.item.title || 'Улика', evidenceCard(open.item, [open.source, open.state].filter(Boolean).join(' · '), open.actions, open.said));
    // The card of a hero: what everybody at the table may know. The sheet of the own hero sends to «Досье».
    function heroSheet(char) {
        const look = lookOf(char), seat = seatOf(char), own = char === view.self.character_id;
        if (!look && !seat) return [];
        const who = [text(look?.name), look?.age ? plural(Number(look.age), 'год', 'года', 'лет') : ''].filter(Boolean).join(', '), line = bodyText(look?.public) || text(look?.public);
        const laid = records().publicEntries.filter(entry => arr(view.public.board).some(row => boardKey(row) === entry.key && charOfAccount(row.owner_account_id) === char));
        const reachable = hosted() && talk.can_write && company().includes(char);
        return sheet(heroTitle(char), put(el('div', 'ncase-herocard'), put(el('div', 'ncase-me'), looks(portraitFrame(char, face(char, 'ncase-face lg')), assets.get(look?.art?.asset_id)?.url, heroTitle(char)),
                put(el('div'), who ? el('strong', null, who) : null, plateFor(char), seenLine(char), removed(char) ? el('span', 'nc-muted', 'Выбыл из дела') : null)),
            line ? p(line) : null,
            own ? p('Полное досье, цель и тайна — на вкладке «Досье». Их видишь только ты.') : null,
            laid.length ? el('p', 'nc-eyebrow ncase-who-head', 'Показано столу') : null, laid.length ? tileGrid(laid) : null,
            reachable ? kit.stack(kit.button(living(char) ? 'Обратиться' : 'Спросить', () => { channel = 'square'; talkTo = char; talkNote = ''; closeSheet(); room_?.input?.focus?.(); }, {kind: 'primary'})) : null));
    }
    // Screen 10 «Улики»: the tiles of the board and of the own finds; the accusation and a new version below.
    function board() {
        const {publicEntries, ownEntries} = records();
        const alsoOnBoard = arr(view.self.observations).length - ownEntries.length;
        keptFinds().forEach(key => weighed.add(key));
        const open = [...publicEntries, ...ownEntries].find(entry => entry.key === sheetKey);
        if (sheetKey && !open) closeSheet(false); // the record left the board or the finds (a new view): no empty sheet
        const claimForm = formList().find(row => row.command_kind === 'claim');
        const draft = field('Твоя версия для доски', '', true);
        draft.input.className = 'nc-field ncase-draft'; draft.input.rows = 3;
        draft.input.placeholder = 'Например: ключ панели выдавали по журналу — сверить с распиской';
        const left = kit.row(button('Опубликовать версию', () => command('claim', {text: draft.input.value})));
        left.classList?.add('ncase-left');
        const column = (...children) => put(el('div', 'nc-col'), ...children.flat().filter(Boolean));
        const rooms = arr(view.self.matches?.rooms);
        const match = rooms.length && view.self.status === 'active' ? card('papers', 'Есть что сличить', '',
            p('Одна находка мало что говорит. Рядом с другой она выдаёт руку, печать или время.'),
            p('Нажми на комнату, и она откроется на карте. Когда придёшь, на «Месте» будет «Сличить находки». Это стоит одного действия.'),
            put(el('div', 'ncase-offers'), ...rooms.map(id => kit.button(placeName(id), () => showOnMap(id), {kind: 'secondary', compact: true})))) : null;
        return [column(match, card('lens', 'Доска дела', publicEntries.length ? plural(publicEntries.length, 'запись', 'записи', 'записей') : '',
                el('p', 'nc-muted', 'Здесь то, что видит весь стол. Для обвинения нужны доказательства с этой доски. Слова игроков, версии и показания остаются утверждениями. Нажми на улику, чтобы прочитать её.'),
                publicEntries.length ? tileGrid(publicEntries) : p('Доска пока пуста: столу ещё ничего не показали. Нажми на свою находку и выбери «Показать столу».')),
                theoriesCard()),
            column(card('papers', 'Твои находки', 'видишь только ты',
                ownEntries.length ? el('p', 'nc-muted', 'Нажми на находку, чтобы прочитать её и показать столу. Показать ничего не стоит, но забрать назад нельзя. Унесённую вещь никто больше не найдёт, пока ты её не покажешь.') : null,
                ownEntries.length ? tileGrid(ownEntries) : p(alsoOnBoard ? 'Всё, что ты нашёл, уже на доске.'.replace('нашёл', said('нашёл', 'нашла')) : 'Пока нет. Находки появляются после осмотров и разговоров. Их не видит никто, пока ты не покажешь их столу.'),
                ownEntries.length && alsoOnBoard ? el('p', 'nc-muted', `Ещё ${plural(alsoOnBoard, 'твоя находка', 'твои находки', 'твоих находок')} уже на доске.`) : null),
                revisionsCard(),
                ...accuseCards(),
                claimForm ? card('story', 'Добавить версию', '', draft.input, left) : null,
                ...testimony(), ...signsSeen()),
            ...(open ? recordSheet(open) : [])];
    }
    // Questions to removed players: public, answered «да» or «нет»; the answer is a claim, never evidence.
    function testimony() {
        const form = formList().find(row => row.command_kind === 'testimony_ask');
        if (!questions().length && !form) return [];
        const rows = questions().slice().reverse().map(q => put(el('article', 'ncase-event'),
            el('strong', null, `${partOf(q.window_idx) ? `${upper(partOf(q.window_idx))} · вопрос` : 'Вопрос'} от ${heroAs(q.asker_character, 'gen')} — ${heroAs(q.ghost_character, 'dat')}`), p(`«${q.text}»`),
            p(q.status === 'answered' ? `Ответ: ${q.answer === 'yes' ? 'да' : 'нет'}.` : q.status === 'open' ? `Ждёт ответа${endOf(q.answer_by) ? `, срок — ${endOf(q.answer_by)}` : ''}.` : 'Ответа не было.')));
        let ask = [];
        if (form) {
            const ghosts = arr(form.subject_ids);
            const who = choose('Кого спросить', ghosts.map(char => ({id: char, label: heroLabel(char)})), ghosts.includes(askGhost) ? askGhost : ghosts[0]);
            const question = field('Вопрос, на который можно ответить «да» или «нет»', askText, true);
            question.input.maxLength = 200;
            who.input.addEventListener('change', () => { askGhost = who.input.value; });
            question.input.addEventListener('input', () => { askText = question.input.value; });
            ask = [who.node, question.node, kit.row(button(`Спросить · ${costWords(form.cost)}`, async () => {
                const result = await command('testimony_ask', {ghost: who.input.value, text: question.input.value.trim()});
                if (result?.receipt?.accepted === true) { askText = ''; render(); }
            }))];
        }
        return [panel(mystic() ? 'Вопросы призракам' : 'Вопросы отстранённым', p('Выбывший отвечает только «да» или «нет». Его ответ — слова, а не доказательство: улик он не добавляет.'), ...rows, ...ask)];
    }
    function signsSeen() {
        const signs = arr(view.public.modules?.ghost_visions?.signs);
        return signs.length ? [panel('Явления', ...signs.slice().reverse().map(sign => p(`${[upper(partOf(sign.window_idx)), placeName(sign.location)].filter(Boolean).join(' · ')}: ${bodyText(sign.body)}`)))] : [];
    }
    // Hearings (mockup screens 12–13): who accuses whom by portrait, the attached evidence in its frame,
    // the suspect as a portrait tile, sources as rows to tick. Claims are shown but do not count, so they cannot be ticked.
    const seatOf = char => arr(view.public.players).find(row => row.character_id === char);
    // A row of the board belongs to a player or to a hero run by the game («hero:maid», domain/night_case_heroes.py).
    const gameHero = owner => text(owner).startsWith('hero:') ? owner.slice(5) : null;
    const charOfAccount = account => gameHero(account) || arr(view.public.players).find(row => row.account_id === account)?.character_id || null;
    const wordsOn = row => gameHero(row?.owner_account_id) ? text(view.hero_words?.[row.id]) : '';
    function plateFor(char, byGame = false) {
        const seat = byGame ? null : seatOf(char);
        if (!seat) return el('span', 'ncase-tag game', 'ведёт игра');
        return char === view.self?.character_id ? el('span', 'ncase-tag me', 'ты') : el('span', 'ncase-tag', seatName(seat));
    }
    const heroWho = (char, byGame) => put(el('span', 'ncase-who'), el('span', 'nm', heroTitle(char)), nameNode(char), plateFor(char, byGame));
    const tick = () => put(el('span', 'tick'), icon('check'));
    const boardObservation = entry => entry.observation || [...arr(view.public.observations), ...arr(view.self.observations)].find(item => item.observation_id === entry.observation_id);
    const pressToggle = (node, on) => node.setAttribute('aria-pressed', on ? 'true' : 'false');
    // Who accuses whom, by portrait, and the evidence the accuser attached.
    function accusation(hearing) {
        const side = (char, role) => put(el('figure'), portraitFrame(char, face(char, 'ncase-face lg')), put(el('figcaption'), heroWho(char), el('span', 'nc-muted', role)));
        const accuser = charOfAccount(hearing.accuser);
        const attached = arr(view.public.board).filter(entry => arr(hearing.initial_citations).includes(entry.id)).map(entry => {
            const obs = boardObservation(entry);
            return evidenceCard(obs ? {...obs, kind: entry.kind} : {kind: entry.kind, title: entry.kind === 'claim' ? 'Версия игрока' : 'Улика', text: entry.text},
                entry.kind === 'claim' ? 'утверждение' : ['доказательство', partOf(windowOfBoard(entry))].filter(Boolean).join(' · '));
        });
        const suspectRole = lookOf(hearing.suspect)?.gender === 'f' ? 'обвиняемая' : 'обвиняемый';
        return {faces: put(el('div', 'ncase-accuse'), accuser ? side(accuser, 'обвиняет') : null, put(el('span', 'ncase-scales'), icon('scales')), side(hearing.suspect, suspectRole)), attached};
    }
    const windowOfBoard = entry => view.public.board_windows?.[entry.id];
    // Ticked sources outlive the poll re-render (one set per form: accuse, vote, final_vote).
    function citeRows(form, key) {
        if (!citePick.has(key)) citePick.set(key, new Set());
        const picked = citePick.get(key);
        // One row per observation: the same find published by several players is one source, and a hearing counts distinct proofs.
        const seen = new Set();
        return arr(view.public.board).filter(item => arr(form?.board_ids).includes(item.id))
            .filter(item => !item.observation_id || !seen.has(item.observation_id) && seen.add(item.observation_id)).map(entry => {
            const obs = boardObservation(entry), claim = entry.kind === 'claim', art = assets.get(obs?.art?.asset_id);
            const hero = gameHero(entry.owner_account_id), owner = hero ? heroTitle(hero) : entry.owner_account_id === view.self.account_id ? 'ты' : arr(view.public.players).find(row => row.account_id === entry.owner_account_id)?.name;
            const pic = art ? Object.assign(el('img'), {src: art.url, alt: ''}) : put(el('span', 'sign'), icon(claim ? 'story' : 'lens'));
            const on = picked.has(entry.id);
            const row = put(el('button', `ncase-cite${claim ? ' claim' : ''}`), pic,
                put(el('span'), el('span', 'nm', obs?.title || entry.text || 'Публичная улика'), el('span', 'sub', claim ? 'утверждение · не считается' : `доказательство${owner ? ` · ${owner}` : ''}`)), put(el('span', 'box'), on ? tick() : null));
            row.type = 'button'; pressToggle(row, on);
            if (claim) row.disabled = true;
            else row.addEventListener('click', () => {
                if (picked.has(entry.id)) picked.delete(entry.id); else if (picked.size < 5) picked.add(entry.id); else return;
                render();
            });
            return row;
        });
    }
    function citesCard(form, key) {
        const rows = citeRows(form, key), count = citePick.get(key).size;
        return card('lens', 'Приложи улики', count ? `выбрано ${count} из 5` : 'до пяти', el('p', 'nc-muted', 'Сервер проверит, хватает ли доказательств. Утверждения ключами не считаются.'),
            rows.length ? put(el('div', 'ncase-cites'), ...rows) : p('На доске пока нет записей, которые можно приложить.'));
    }
    // Suspects as portrait tiles; the pick outlives the poll and names the vote in the dock.
    function suspectTiles(form, key) {
        return put(el('div', 'ncase-suspects'), ...arr(form.subject_ids).map(char => {
            const tile = put(el('button', 'ncase-suspect'), put(el('span', 'pic'), face(char, 'ncase-suspect-face'), hearingPick.get(key) === char ? tick() : null), el('span', 'nm', heroTitle(char)), plateFor(char));
            tile.type = 'button'; tile.setAttribute('aria-label', `Выбрать: ${heroTitle(char)}`);
            pressToggle(tile, hearingPick.get(key) === char);
            tile.addEventListener('click', () => { hearingPick.set(key, char); render(); });
            return tile;
        }));
    }
    // The accusation: one per case, opened from its own card on «Улики».
    function accuseCards() {
        const form = formList().find(row => row.command_kind === 'accuse');
        if (!form) return [];
        const lead = el('p', 'nc-muted', 'Хватает доказательств против кого-то? Предъяви обвинение: стол решит на слушании, поддержать его или нет. Если стол поддержит обвинение невиновного, тот выбывает из дела.');
        if (!accuseOpen) return [card('scales', 'Обвинение', 'одно за дело', lead, kit.stack(button('Предъявить обвинение', () => { accuseOpen = true; render(); })))];
        const send = () => {
            if (!hearingPick.get('accuse')) { notice = 'Выбери участника.'; render(); return null; }
            return command('accuse', {suspect: hearingPick.get('accuse'), citations: [...(citePick.get('accuse') || [])]})
                .then(result => { if (result?.receipt?.accepted === true) { accuseOpen = false; hearingPick.delete('accuse'); citePick.delete('accuse'); showTab('hearing'); } return result; });
        };
        return [card('scales', 'Обвинение', 'одно за дело', lead), card('people', 'Кого обвинить', '', suspectTiles(form, 'accuse')), citesCard(form, 'accuse'),
            kit.row(button('Отмена', () => { accuseOpen = false; hearingPick.delete('accuse'); citePick.delete('accuse'); render(); }), button('Предъявить обвинение', send, 'primary'))];
    }
    // What the final hearing asks, by the kind of case; the manor's case is a disappearance.
    const FINAL_ASK = {missing: ['Кто вывел и скрывал хозяина?', 'Если хозяин всё сделал сам, без помощников, назови его самого. Голос можно изменить, пока слушание не закрылось.']};
    const finalAsk = () => FINAL_ASK[view.public.crime_type] || ['Кто виновен?', 'Назови виновного и приложи улики с доски. Голос можно изменить, пока слушание не закрылось.'];
    const finalPhase = () => view.public.clock?.phase === 'final_hearing' && !view.public.final;
    // Screen 12 «Слушание» (mockup 12): the vote scene, who accuses whom, the attached evidence; the vote is in the dock.
    function hearingScreen() {
        if (finalPhase()) return finalHearingScreen();
        const pub = view.public, h = pub.hearing, own = view.self;
        if (!h) return [card('scales', 'Слушание закрыто', '', p('Итог слушания — в «Гостиной у камина».'), kit.stack(button('В Гостиную', () => showTab('feed'))))];
        const accuser = charOfAccount(h.accuser), mine = h.suspect === own.character_id, form = formList().find(row => row.command_kind === 'vote');
        const {faces, attached} = accusation(h);
        const lead = !form ? 'На этом слушании ты не голосуешь. Итог объявят, когда слушание закроется.'
            : mine ? 'Обвиняют тебя. Возрази и приложи улики в свою защиту: поддержать обвинение против себя нельзя.'
            : 'Поддержи обвинение или возрази. Голос тайный; итог объявят, когда слушание закроется.';
        return [pictureHero({img: voteUrl(), pos: '50% 58%', cls: 'short', eyebrow: `Слушание${endOf(h.resolve_window) ? ` · решение ${endOf(h.resolve_window)}` : ''}`,
                title: accuser ? `${heroTitle(accuser)} обвиняет ${heroAs(h.suspect, 'acc')}` : `Обвиняют ${heroAs(h.suspect, 'acc')}`, text: lead}),
            put(el('div', 'nc-col'), card(null, '', '', faces)),
            put(el('div', 'nc-col'), card('lens', 'Приложенные улики', attached.length ? String(attached.length) : '', ...(attached.length ? attached : [p('Обвинение предъявили без улик с доски.')])),
                form ? citesCard(form, 'vote') : null)];
    }
    function hearingDock() {
        if (finalPhase()) return finalHearingDock();
        const h = view.public.hearing, form = formList().find(row => row.command_kind === 'vote');
        if (!h) return null;
        const hint = `${Number.isFinite(h.voters) ? `Сдали голос ${h.votes_cast || 0} из ${h.voters} · ` : ''}кто как голосовал, не видно`;
        if (!form) return kit.dock({hint, buttons: [button('К доске улик', () => showTab('board'))]});
        const send = choice => command('vote', {hearing_id: form.hearing_id, choice, citations: [...(citePick.get('vote') || [])]})
            .then(result => { if (result?.receipt?.accepted === true) { citePick.delete('vote'); render(); } return result; });
        return kit.dock({layout: 'row', hint, buttons: h.suspect === view.self.character_id ? [button('Возражаю', () => send('oppose'), 'primary')]
            : [button('Возражаю', () => send('oppose')), button('Поддержать', () => send('support'), 'primary')]});
    }
    // Screen 13 «Итоговое слушание» (mockup 13): the suspects by portrait and the sources; the ballot is in the dock.
    function finalHearingScreen() {
        const form = formList().find(row => row.command_kind === 'final_vote'), ballot = view.self.final_ballot, count = view.public.final_hearing;
        if (!hearingPick.has('final_vote')) hearingPick.set('final_vote', ballot ? (ballot.suspect || '') : '');
        const [title, text_] = finalAsk();
        return [pictureHero({img: voteUrl(), pos: '50% 58%', cls: 'short', eyebrow: count ? `Итоговое слушание · сдали ${count.ballots} из ${count.voters}` : 'Итоговое слушание', title, text: text_}),
            ballot ? kit.alert({tone: 'ok', icon: 'check', title: `Твой голос записан: ${ballot.suspect ? heroTitle(ballot.suspect) : 'без обвинения'}. Его можно изменить, пока слушание не закрылось.`}) : null,
            form ? card('people', 'Твой выбор', '', suspectTiles(form, 'final_vote')) : card('people', 'Итоговое слушание', '', p('На итоговом слушании ты не голосуешь. Итог объявят после закрытия.')),
            form ? citesCard(form, 'final_vote') : null].filter(Boolean);
    }
    function finalHearingDock() {
        const form = formList().find(row => row.command_kind === 'final_vote'), ballot = view.self.final_ballot;
        if (!form) return kit.dock({hint: 'Голос тайный до закрытия слушания', buttons: []});
        const pick = hearingPick.get('final_vote');
        const send = suspect => command('final_vote', {suspect, citations: [...(citePick.get('final_vote') || [])]});
        const vote = () => pick ? send(pick) : (notice = 'Выбери, кого назвать.', render(), null);
        return kit.dock({layout: 'row', hint: 'Голос тайный до закрытия · его можно изменить',
            buttons: [button('Воздержаться', () => send(null)), button(pick ? `${ballot ? 'Изменить голос' : 'Отдать голос'}: ${heroTitle(pick)}` : 'Отдать голос', vote, 'primary')]});
    }
    // Screen 9 «Гостиная у камина»: the week, then one feed of the table — what the case showed everyone (a new window,
    // a scene, a publication, a hearing) and what the players said, in time order; the reply box is the dock.
    function track() {
        const now = nowWindow(), node = el('div', 'ncase-track');
        node.setAttribute('role', 'img'); node.setAttribute('aria-label', dayLine());
        for (const {day, windows} of caseDays())
            node.append(put(el('span', `day${dayOf(now) === day ? ' now' : ''}`), put(el('span', 'parts'), ...windows.map(idx => el('i', idx < now ? 'done' : idx === now ? 'cur' : ''))), el('b', null, day)));
        return node;
    }
    function sayLine(row) {
        const own = row.sender_account_id === view.self.account_id;
        const seat = arr(view.public.players).find(item => item.account_id === row.sender_account_id);
        const char = seat?.character_id || (own ? view.self.character_id : null);
        const where = row.channel === 'whisper' ? 'приватно' : row.channel === 'ghost' ? removedWord().toLowerCase() : '';
        const who = put(el('span', 'ncase-who'), el('span', 'nm', char ? heroTitle(char) : 'Участник'),
            own ? el('span', 'ncase-tag me', 'ты') : seat ? el('span', 'ncase-tag', seatName(seat)) : null, where ? el('span', 'ncase-tag game', where) : null);
        return put(el('div', `nc-msg${own ? ' mine' : ''}`), own ? null : heroOpens(char, portraitFrame(char, face(char, 'ncase-face xs')), 'xs'), put(el('div', 'bub'), who, p(row.text)));
    }
    const sysLine = (sign, value) => put(el('span', 'nc-sys'), icon(sign), value);
    // What the AI host made of an event (contract §9). It is signed as the host's and never passed off as the authored
    // case: the exact words stay one tap away, because clues and testimony are judged by them.
    const hostReady = item => arr(item?.narration).filter(part => part.state === 'ready' && text(part.text));
    const hostWaits = item => !hostReady(item).length && arr(item?.narration).some(part => part.state === 'pending');
    function told(item, exact, {exactInside = true} = {}) {
        const ready = hostReady(item);
        if (!ready.length) return [exact ? p(exact) : null, hostWaits(item) ? el('span', 'nc-muted ncase-host-wait', 'Ведущий рассказывает…') : null];
        const lines = ready.flatMap(part => text(part.text).split(/\n+/).filter(Boolean)).map(line => p(line));
        const source = exact && exactInside ? put(el('details', 'ncase-exact'), el('summary', null, 'Точный текст дела'), p(exact)) : null;
        return [put(el('div', 'ncase-host'), el('span', 'nc-muted', 'Рассказывает ведущий-ИИ'), ...lines), source];
    }
    // What has been since the last actions is told to each player apart, and it is the first thing to read after coming back: it
    // stands on «Место», not only among the records of «Досье».
    const digestTitle = item => `Что было ${whenOf(Number(item.payload?.window_idx) || item.window_idx - 1)}`;
    function recap() {
        const item = pages.self.items.find(row => row.kind === 'window_digest' && row.window_idx === view.public.clock?.window_idx);
        return item && (hostReady(item).length || hostWaits(item)) ? card('calendar', digestTitle(item), 'видишь только ты', ...told(item, '')) : null;
    }
    function feedEvent(item) {
        const payload = item.payload || {}, pub = view.public;
        if (item.kind === 'window') {
            const words = payload.phase === 'final_hearing' ? 'Началось итоговое слушание' : payload.phase === 'frozen' ? 'Стол остановился: никто давно не заходил'
                : [upper(partOf(payload.window_idx || item.window_idx)), 'у всех новые действия'].filter(Boolean).join(' · ');
            return sysLine(timeOf(payload.opened_at) === 'night' || timeOf(payload.opened_at) === 'evening' ? 'moon' : 'sun', words);
        }
        if (item.kind === 'scene') {
            const art = sceneArt(sceneOf(item.event_id)?.art, 'Событие дела');
            return put(el('article', 'ncase-report'), art, put(el('div'), el('span', 'nc-eyebrow', ['Событие', partOf(item.window_idx)].filter(Boolean).join(' · ')), ...told(item, eventText(item))));
        }
        if (item.kind === 'board') {
            const entry = arr(pub.board).find(row => row.id === payload.board_id);
            if (entry) {
                const claim = entry.kind === 'claim', obs = claim ? null : boardObservation(entry), art = assets.get(obs?.art?.asset_id);
                const pic = art ? Object.assign(el('img'), {src: art.url, alt: '', loading: 'lazy'}) : put(el('span', 'ncase-pub-sign'), icon(claim ? 'story' : 'lens'));
                const char = charOfAccount(entry.owner_account_id), words = wordsOn(entry);
                const title = claim ? text(entry.text) || 'версия' : obs?.title || 'Улика';
                return put(opens(pic, boardKey(entry), `Открыть: ${title}${words ? `. ${heroTitle(char)}: ${words}` : ''}`, 'ncase-pub'), put(el('span', 'words'), char ? heroWho(char, Boolean(gameHero(entry.owner_account_id))) : el('span', 'ncase-who', 'Участник'),
                    el('span', 'nc-muted', claim ? 'выкладывает версию' : entry.kind === 'proof' ? 'показывает улику' : 'выкладывает показание'),
                    el('strong', null, claim ? text(entry.text) : obs?.title || 'Улика'), words ? el('span', 'ncase-said', `«${words}»`) : null));
            }
        }
        if (item.kind === 'hearing' && payload.stage === 'opened' && pub.hearing?.id === payload.hearing_id) {
            const accuser = charOfAccount(pub.hearing.accuser), suspect = payload.suspect;
            return put(el('article', 'ncase-hearing-note'), put(el('span', 'faces'), accuser ? portraitFrame(accuser, face(accuser, 'ncase-face sm')) : null, icon('scales'), portraitFrame(suspect, face(suspect, 'ncase-face sm'))),
                put(el('div'), el('strong', null, accuser ? `${heroTitle(accuser)} обвиняет ${heroAs(suspect, 'acc')}` : `Обвиняют ${heroAs(suspect, 'acc')}`),
                    el('span', 'nc-muted', `Идёт слушание · решение ${endOf(payload.resolve_window || item.window_idx + 1) || 'скоро'}`)),
                button('К слушанию', () => showTab('hearing')));
        }
        return sysLine(EVENT_SIGN[item.kind] || 'calendar', eventText(item));
    }
    // Publications one after another by the same player in one window are one line with their items, not a card each
    // (owner decision 2026-12-10: the feed is read like a messenger and must not grow by a screen per window).
    function feedNodes(rows) {
        const out = [];
        let run = null;
        const flush = () => { if (run) out.push(run.items.length > 1 ? pubGroup(run.items) : feedEvent(run.items[0])); run = null; };
        for (const row of rows) {
            const entry = row.node === feedEvent && row.item.kind === 'board' ? arr(view.public.board).find(item => item.id === row.item.payload?.board_id) : null;
            const key = entry && entry.kind !== 'claim' ? `${entry.owner_account_id}|${row.item.window_idx}` : null;
            if (key && run?.key === key) { run.items.push(row.item); continue; }
            flush();
            if (key) run = {key, items: [row.item]};
            else out.push(row.node(row.item));
        }
        flush();
        return out;
    }
    function pubGroup(items) {
        const entries = items.map(item => arr(view.public.board).find(row => row.id === item.payload?.board_id)).filter(Boolean);
        const char = charOfAccount(entries[0]?.owner_account_id);
        const titles = entries.map(entry => boardObservation(entry)?.title || 'Улика');
        const pics = entries.slice(0, 4).map(entry => assets.get(boardObservation(entry)?.art?.asset_id)).map(art => art
            ? Object.assign(el('img'), {src: art.url, alt: '', loading: 'lazy'}) : put(el('span', 'ncase-pub-sign'), icon('lens')));
        return put(el('article', 'ncase-pub group'), put(el('span', 'pics'), ...pics), put(el('div'), char ? heroWho(char) : el('span', 'ncase-who', 'Участник'),
            el('span', 'nc-muted', `публикует улики · ${titles.length}`),
            put(el('span', 'ncase-pub-list'), ...entries.map((entry, i) => opens(`«${titles[i]}»`, boardKey(entry), `Открыть: ${titles[i]}`, 'line')))));
    }
    function feed() {
        const clock = view.public.clock || {}, now = Number(clock.window_idx) || 1;
        const week = card('calendar', 'Дни дела', dayLine(now).toLowerCase(), track(), startOf(calendar().count) ? el('p', 'nc-muted', `Итоговое слушание ${startOf(calendar().count)} или раньше, если стол поторопится.`) : null);
        week.classList.add('ncase-week');
        const whisper = formList().some(row => row.command_kind === 'say' && row.channel === 'whisper');
        const intro = view.self.status === 'ghost' ? ghostChatLine()
            : hosted() ? 'Здесь все слышат всех. Говори своими словами: ведущий и герои, которых ведёт игра, отвечают. Слова героя — ещё не улика.'
            : `${whisper ? 'Приватная беседа — только 2–3 игрокам рядом, за 1 действие. ' : ''}${removedWord()} разговаривают отдельно.`;
        const list = put(el('div', 'nc-chat ncase-feed'), ...feedList());
        room_ = {list, top: null, input: null};
        // Who is at the table and when they last had the case open (owner decision 2026-11-27); the player comes first, marked «ты».
        const mine = row => row.account_id === view.self.account_id;
        const seated = arr(view.public.players).filter(row => row.status !== 'departed').sort((a, b) => mine(b) - mine(a))
            .map(row => ({character_id: row.character_id, name: row.name, controller: 'player'}));
        const heroes = hosted() ? arr(talk.voices) : [], crowd = heroes.length > TALK_INLINE;
        if (!crowd) seated.push(...heroes.map(char => ({character_id: char, controller: 'npc'})));
        return [week, seated.length || crowd ? card('people', 'За столом', String(seated.length + (crowd ? heroes.length : 0)), seated.length ? put(el('ul', 'ncase-people'), ...seated.map(person)) : null,
            crowd ? kit.row(button(`Герои, которых ведёт игра · ${heroes.length}`, () => openSheet('talk:who'))) : null) : null,
            kit.panel({cls: 'nc-span'}, intro ? el('p', 'nc-muted', intro) : null, list)];
    }
    function feedList() {
        // The shared events and the lines in one order: by time, then the window for an older server without times.
        const rows = [...pages.public.items.map((item, i) => ({item, i, at: item.at, window: item.window_idx, node: feedEvent})),
            ...pages.messages.items.map((item, i) => ({item, i: 1e6 + i, at: item.at, window: item.window_idx, node: sayLine})),
            ...(hosted() ? pages.self.items.filter(item => OWN_IN_FEED.has(item.kind)).map((item, i) => ({item, i: 2e6 + i, at: item.at, window: item.window_idx, node: ownLine})) : []),
            ...arr(hosted() ? talk.lines : []).map((item, i) => ({item, i: 3e6 + i, at: item.at, window: item.window_idx, node: talkLine})),
            ...(callOpen() && offerButton(callRow()) ? [{item: view.self.call, i: 4e6, at: view.self.call.at, window: nowWindow(), node: callLine}] : [])];
        // At one moment the opened window goes first: its scene and finds belong under it.
        const opens = row => row.node === feedEvent && row.item.kind === 'window' ? 0 : 1;
        rows.sort((a, b) => (a.at && b.at ? a.at.localeCompare(b.at) : (a.window || 0) - (b.window || 0)) || opens(a) - opens(b) || a.i - b.i);
        const older = pages.public.next_cursor || pages.messages.next_cursor || hosted() && talk.older;
        const earlier = async () => { await loadHistory('public', true); await loadHistory('messages', true); if (hosted()) await olderTalk(); render(); };
        return [older ? kit.row(button('Раньше', earlier)) : premiseTold() ? premiseNote() : null, ...(rows.length ? feedNodes(rows) : [p('Пока тихо. Первая реплика может быть твоей.')])].filter(Boolean);
    }
    /* Live talk (NIGHT_CASE_OWNER_DIRECTION §11): one common room where people write anything and the host and the heroes
       run by the game answer in their own words. What is said here is never a move or a proof: the server decides both. */
    const OWN_IN_FEED = new Set(['action_result', 'observation_granted']);
    const hosted = () => talk?.enabled === true;
    // Whom one may speak to: heroes the game answers for and the other people at the table. A person answers for himself.
    const people = () => arr(talk?.people), living = char => people().includes(char), company = () => [...people(), ...arr(talk?.voices)];
    const roomOpen = () => Boolean(hosted() && tab === 'feed' && room_ && view?.self && !view.lobby);
    const caseOver = value => Boolean(value?.public?.final || value?.final_summary);
    const turnOf = value => JSON.stringify([value?.public?.clock?.window_seq, value?.public?.clock?.phase, value?.self?.status, value?.runtime_status, value?.public?.hearing?.id || null, caseOver(value)]);
    function forgetTalk() {
        root.clearTimeout?.(talkTimer); talkTimer = null;
        talk = unsent = talkShown = room_ = landed = null; talkAsked = talkDraft = talkNote = ''; talkTo = EVERYONE; speaking = false; actNotes.clear(); dealt.clear();
    }
    const loadTalkPage = query => request(api(`talk${query}`));
    async function loadTalk() {
        if (!game || !view?.self || view.lobby || selectedOriginal) return [];
        // A party without a host is asked once more only when its host changes.
        const key = `${ai?.status}:${ai?.epoch}`;
        let lines = [];
        if (!talk && talkAsked === key) return lines;
        try { lines = hearTalk(await loadTalkPage(talk ? `?seen=${encodeURIComponent(talk.rev)}` : '')); }
        catch (error) { if (error.status === 404) talk = null; /* The game never waits for the talk. */ }
        if (!talk) talkAsked = key;
        // The first look at a party with a host lands in the common room: the talk is the game. A stopped table and the
        // final hearing want a decision first, and that stands on «Место».
        if (hosted() && landed !== game && view.public?.clock?.phase === 'investigation') {
            landed = game;
            if (tab === 'place' && !conversation && !caseOver(view)) { await loadTab('feed'); tab = 'feed'; feedToBottom = true; }
        }
        talkLater();
        return lines;
    }
    // The newest page over the lines already read. A gap of a whole page starts the list over, like the history does.
    function hearTalk(page) {
        if (page?.enabled !== true) { talk = null; return []; }
        if (page.changed === false) return [];
        const was = new Map(arr(talk?.lines).map(line => [line.id, line])), ids = new Set(arr(page.lines).map(line => line.id));
        const joined = [...ids].some(key => was.has(key)), kept = joined ? talk.lines.filter(line => !ids.has(line.id)) : [];
        const first = !talk;
        talk = {...page, lines: [...kept, ...arr(page.lines)], older: joined ? talk.older : page.older === true};
        if (talkTo !== EVERYONE && talkTo !== HOST_VOICE && !company().includes(talkTo)) talkTo = EVERYONE;
        return first ? [] : talk.lines.filter(line => line.state !== 'waits' && was.get(line.id)?.state !== line.state);
    }
    async function olderTalk() {
        if (!talk?.older || !talk.lines.length) return;
        const page = await loadTalkPage(`?before=${encodeURIComponent(talk.lines[0].id)}`);
        if (page?.enabled !== true || !hosted()) return;
        const ids = new Set(talk.lines.map(line => line.id));
        talk = {...talk, lines: [...arr(page.lines).filter(line => !ids.has(line.id)), ...talk.lines], older: page.older === true};
    }
    // While the room is on screen it is read often, and oftener while somebody thinks over an answer.
    function talkLater() {
        root.clearTimeout?.(talkTimer); talkTimer = null;
        if (!live() || !roomOpen() || caseOver(view)) return;
        talkTimer = root.setTimeout?.(async () => {
            if (live() && roomOpen() && !document.hidden && !reading && !speaking) {
                try { heard(hearTalk(await loadTalkPage(`?seen=${encodeURIComponent(talk.rev)}`))); }
                catch (error) { if (!live()) return; if (error.status === 404) { talk = null; render(); return; } }
            }
            talkLater();
        }, talk.lines.some(line => line.state === 'waits') ? 1500 : 3000) ?? null;
    }
    // New lines are painted in place; what the host took for a deed goes on to «Своими словами» at once, unless the player
    // is already writing the next line.
    function heard(lines) {
        if (!hosted()) { render(); return; }
        if (!lines.length && !talk.lines.some(line => line.state === 'waits')) return;
        paintRoom();
        deedIn(lines);
    }
    function deedIn(lines) {
        const line = roomOpen() && !talkDraft.trim() && !proposal && lines.find(wantsDeed);
        if (line) findDeed(line).catch(fail);
    }
    const lineOf = key => arr(talk?.lines).find(line => line.id === key);
    // A deed is asked for once: an own result that came after the answer closes it, also after the page is opened anew.
    const deedDone = line => dealt.has(line.id) || pages.self.items.some(item => OWN_IN_FEED.has(item.kind) && item.at && line.at && item.at.localeCompare(line.at) > 0);
    const wantsDeed = line => line.voice === HOST_VOICE && line.act === true && hostListens() && lineOf(line.reply_to)?.mine === true && view?.self?.status === 'active' && !deedDone(line);
    async function findDeed(line) {
        await askHost(lineOf(line.reply_to).text, value => { actNotes.set(line.id, value); paintRoom(); });
        if (proposal?.free) proposal = {...proposal, line: line.id};
    }
    const atEnd = () => { const page = root.document?.documentElement; return !page || (Number(root.scrollY) || 0) + (Number(root.innerHeight) || 0) >= (Number(page.scrollHeight) || 0) - 160; };
    function paintRoom({toEnd = false} = {}) {
        if (!roomOpen()) return;
        const stay = !toEnd && !atEnd();
        room_.list.replaceChildren(...feedList());
        if (channel !== 'whisper') paintTop();
        if (!stay) scrollPage(root.document?.documentElement?.scrollHeight || 0);
    }
    const voiceName = (char, form) => char === HOST_VOICE ? {dat: 'Ведущему'}[form] || 'Ведущий' : form ? heroAs(char, form) : heroTitle(char);
    const brief = value => { const words = text(value).replace(/\s+/g, ' ').trim(); return words.length > 70 ? `${words.slice(0, 68).trimEnd()}…` : words; };
    function talkLine(line) {
        const host = line.voice === HOST_VOICE, char = line.character_id, seat = arr(view.public.players).find(row => row.character_id === char);
        const who = put(el('span', 'ncase-who'), el('span', 'nm', host ? 'Ведущий' : heroTitle(char)), host ? null : nameNode(char),
            line.mine ? el('span', 'ncase-tag me', 'ты') : line.voice !== 'player' ? el('span', 'ncase-tag game', host ? 'ИИ' : seat ? `${seatName(seat)} · временно ИИ` : 'ведёт игра') : seat ? el('span', 'ncase-tag', seatName(seat)) : null,
            line.voice === 'player' && line.to && line.to !== EVERYONE ? el('span', toMe(line) ? 'ncase-tag me' : 'nc-muted', `→ ${toMe(line) ? 'тебе' : voiceName(line.to, 'dat')}`) : null);
        const at = talk.lines.indexOf(line), asked = lineOf(line.reply_to);
        // An answer names its question only when other lines stand between them.
        const quote = asked && talk.lines[at - 1] !== asked ? el('span', 'ncase-quote', `${asked.mine ? 'Тебе' : heroTitle(asked.character_id)}: «${brief(asked.text)}»`) : null;
        const title = line.shown ? text(line.shown.title) || observationTitle(line.shown.id) || 'улика' : '', sign = line.shown ? put(el('span', 'ncase-shown'), icon('lens'), `Показывает: «${title}»`) : null;
        const shown = sign && onBoard(line.shown.id) ? opens(sign, `obs:${line.shown.id}`, `Открыть: ${title}`, 'line') : sign;
        const words = line.state === 'waits' ? el('p', 'nc-muted ncase-thinks', host ? 'Ведущий отвечает…' : 'Думает…')
            : line.state === 'silent' ? el('p', 'nc-muted ncase-silent', text(line.text)) : p(text(line.text));
        const node = put(el('div', `nc-msg${line.mine ? ' mine' : ''}${host ? ' ncase-host-line' : ''}`),
            line.mine ? null : host ? put(el('span', 'ncase-face xs blank'), icon('story')) : heroOpens(char, portraitFrame(char, face(char, 'ncase-face xs')), 'xs'),
            put(el('div', `bub${line.voice === 'player' ? '' : ' ncase-npc-say'}`), who, quote, shown, words,
                line.note ? el('span', 'ncase-tag game note', text(line.note)) : null, ...talkNext(line), talkOffers(line)));
        node.dataset.line = line.id;
        return node;
    }
    const toMe = line => Boolean(line.voice === 'player' && !line.mine && line.to && line.to === view?.self?.character_id);
    // Under the newest answer to this player: the deed the host heard in the words, or the questions of the case that count.
    function talkNext(line) {
        // The last words a person has said to this player can be answered from here.
        if (toMe(line) && talk.can_write && living(line.character_id) && talkTo !== line.character_id && line === talk.lines.findLast(row => toMe(row) || row.mine))
            return [kit.row(kit.button('Ответить', () => { turnTo(line.character_id); paintRoom(); room_?.input?.focus?.(); }, {kind: 'text', compact: true}))];
        if (line.voice === 'player' || line.state === 'waits' || lineOf(line.reply_to)?.mine !== true || proposal) return [];
        if (talk.lines.some(row => row !== line && row.voice === line.voice && row.character_id === line.character_id && row.reply_to && lineOf(row.reply_to)?.mine && talk.lines.indexOf(row) > talk.lines.indexOf(line))) return [];
        if (wantsDeed(line)) {
            const note = actNotes.get(line.id);
            return [note ? status(note) : null, asking ? null : kit.row(button('Подобрать действие', () => findDeed(line)))].filter(Boolean);
        }
        const questions_ = line.voice === 'hero' ? choiceList().filter(row => row.quote.kind === 'talk' && row.npc_character_id === line.character_id) : [];
        const cost = costLine(questions_);
        return questions_.length ? [kit.row(button(`Расспросить по делу${cost ? ` · ${cost}` : ''}`, () => { openTalk({npc: line.character_id, question: '', events: [], cost: 0}); render(); }))] : [];
    }
    /* The host lays deeds before the table, and they are played from here: a thing in this room is examined, a thing in the
       next one is walked to, a hero is asked. What this player has already found the server leaves out. */
    function offerButton(row) {
        const own = view.self, ap = Number(own.ap) || 0;
        const make = (label, run) => kit.button(label, run, {kind: 'secondary', compact: true, disabled: busy()});
        if (row.character_id) return arr(talk.voices).includes(row.character_id) && talk.can_write ? make(`Спросить: ${heroTitle(row.character_id)}`, () => { turnTo(row.character_id); room_?.input?.focus?.(); }) : null;
        const go = (choice, label, about) => make(label, () => Promise.resolve(selectAction(choice, about)).catch(fail));
        const price = choice => choice.quote.cost ? ` · ${costWords(choice.quote.cost)}` : '';
        const act = choiceList().find(choice => row.option_id ? choice.quote.kind === 'talk' && choice.npc_character_id === row.npc && choice.quote.params.option_id === row.option_id
            : choice.quote.kind === 'act' && choice.quote.params.action_id === row.action_id);
        if (act) return go(act, `${row.label}${price(act)}`, row.label);
        const way = arr(roomOf(row.location)?.way), first = way.length ? stepTo(way[0]) : null, cost = Number(first?.quote.cost) || 0;
        if (!first || ap <= cost * way.length) return null;   // done already, too far, or nothing would be left to do it with
        return make(put(el('span', null, `${row.label} `), el('small', null, `идти: ${placeName(row.location)}${cost ? ` · ${costWords(cost * way.length)}` : ''}`)), () => walkTo(row.location).catch(fail));
    }
    function talkOffers(line) {
        if (!arr(line.offers).length || proposal || view.self?.status !== 'active') return null;
        // A newer question to a hero alone does not take the deeds away: they stay under the words that brought them.
        const newest = line === talk.lines.findLast(row => arr(row.offers).length);
        if (!newest && line !== talk.lines.findLast(row => arr(row.offers).some(offer => offer.action_id))) return null;
        const nodes = line.offers.filter(offer => newest || offer.action_id).map(offerButton).filter(Boolean);
        return nodes.length ? put(el('div', 'ncase-offers'), ...nodes) : null;
    }
    // The own result of a deed stands in the talk too, marked: nobody else at the table sees it.
    function ownLine(item) {
        return put(el('article', 'ncase-own'), el('span', 'nc-eyebrow', 'Видишь только ты'), ...told(item, eventText(item)),
            item.kind === 'observation_granted' ? kit.row(...[showButton(item.payload?.observation_id), kit.button('Открыть в «Уликах»', () => showTab('board'), {kind: 'text', compact: true})].filter(Boolean)) : null);
    }
    function turnTo(target) {
        const left = channel === 'whisper'; channel = 'square'; talkTo = target; talkNote = '';
        if (target === EVERYONE || target === HOST_VOICE) talkShown = null;
        if (left) render(); else paintTop();
    }
    function talkTargets() {
        const row = el('div', 'ncase-to qw-fade-x'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Кому говоришь');
        const secret = formList().some(form => form.command_kind === 'say' && form.channel === 'whisper'), aside = channel === 'whisper' && secret;
        const chip = (label, on, pick, picture = null) => {
            const node = el('button', 'ncase-to-chip'); node.type = 'button';
            put(node, picture, el('span', null, label)); node.setAttribute('aria-pressed', on ? 'true' : 'false');
            node.addEventListener('mousedown', event => event.preventDefault());   // the keyboard stays open
            node.addEventListener('click', pick);
            return node;
        };
        const speakTo = target => () => turnTo(target);
        const heroes = company(), crowd = heroes.length > TALK_INLINE;
        const pickHero = crowd ? chip(`Герои · ${heroes.length}`, false, () => openSheet('talk:who'), icon('talk')) : null;
        if (pickHero) { pickHero.removeAttribute('aria-pressed'); pickHero.setAttribute('aria-haspopup', 'dialog'); }
        put(row, chip('Всем', !aside && talkTo === EVERYONE, speakTo(EVERYONE), icon('people')), chip('Ведущий', !aside && talkTo === HOST_VOICE, speakTo(HOST_VOICE), icon('story')),
            pickHero, ...(crowd ? lately(heroes) : heroes).map(char => chip(heroTitle(char), !aside && talkTo === char, speakTo(char), face(char, 'ncase-face to'))),
            secret ? chip('Приватно', aside, () => { channel = 'whisper'; recipients = []; render(); }, icon('lock')) : null);
        Q.edgeFade?.(row); Q.dragStrip?.(row);
        row.addEventListener('scroll', () => { if (row.isConnected) stripAt = row.scrollLeft; }, {passive: true});
        if (room_) room_.targets = row;
        return row;
    }
    // In a full house the strip keeps the hero chosen now and those this player spoke to last; the rest are in the sheet.
    function lately(heroes) {
        const met = arr(talk.lines).filter(line => line.mine && heroes.includes(line.to)).map(line => line.to).reverse();
        const last = [...new Set(met)].slice(0, 3);
        return !heroes.includes(talkTo) || last.includes(talkTo) ? last : [talkTo, ...last].slice(0, 3);
    }
    function whoSheet() {
        const byName = chars => [...chars].sort((a, b) => heroTitle(a).localeCompare(heroTitle(b), 'ru'));
        const tiles = chars => put(el('div', 'ncase-acts'), ...byName(chars).map(char => {
            const seat = arr(view.public.players).find(row => row.character_id === char);
            // The hero's own name under the title; who plays him stands apart, in the plate used everywhere, with when he was here.
            const seen = seat && living(char) ? seenLine(char) : null;
            const sitter = seat ? put(el('span', 'ncase-sitter'), el('span', 'ncase-tag', seatName(seat)), living(char) ? seen : el('span', 'ncase-tag game', 'пока ИИ')) : null;
            const tile = put(el('button', 'ncase-act'), face(char, 'face'), put(el('span'), el('span', 'nm', heroTitle(char)), nameNode(char), sitter));
            tile.type = 'button'; tile.setAttribute('aria-pressed', talkTo === char ? 'true' : 'false');
            tile.addEventListener('click', () => { channel = 'square'; talkTo = char; talkNote = ''; closeSheet(); });
            return tile;
        }));
        if (!people().length) return sheet('С кем поговорить', tiles(arr(talk.voices)));
        return sheet('С кем поговорить', el('p', 'nc-eyebrow ncase-who-head', 'Игроки'), tiles(people()),
            ...(arr(talk.voices).length ? [el('p', 'nc-eyebrow ncase-who-head', 'Герои, которых ведёт игра'), tiles(arr(talk.voices))] : []));
    }
    // The strip is drawn anew with every reading: it stays where the player left it. The chosen one is brought in sight once, when chosen or when
    // the width changes (a phone is turned, a window is drawn narrower).
    let stripAt = 0, stripFor = null;
    function paintTop() {
        if (!room_?.top || room_.targets?.hasAttribute?.('data-dragging')) return;
        room_.top.replaceChildren(...roomTop());
        chosenInSight();
    }
    root.addEventListener?.('resize', () => chosenInSight(), {signal: controller.signal, passive: true});
    function chosenInSight() {
        if (!room_?.targets) return;
        room_.targets.scrollLeft = stripAt;
        const chosen = `${game}:${channel}:${talkTo}:${room_.targets.clientWidth}`;
        if (stripFor === chosen) return;
        stripFor = chosen;
        const row = room_.targets, chip = row && [...row.children].find(node => node.getAttribute?.('aria-pressed') === 'true');
        if (!chip?.getBoundingClientRect) return;
        const edge = 36, strip = row.getBoundingClientRect(), box = chip.getBoundingClientRect();   // the faded edge hides nothing chosen
        if (box.left - edge < strip.left) row.scrollLeft += box.left - edge - strip.left;
        else if (box.right + edge > strip.right) row.scrollLeft += box.right + edge - strip.right;
    }
    function roomTop() {
        const toHero = ![EVERYONE, HOST_VOICE].includes(talkTo), proofs = toHero ? arr(view.public.board).filter(row => row.observation_id) : [];
        const away = living(talkTo) ? seenText(talkTo) : '';
        const reads = living(talkTo) ? `${voiceName(talkTo)} получит обращение, увидят все${away && away !== 'в сети' ? ` · ${away}` : ''}` : toHero ? `${voiceName(talkTo)} ответит при всех` : talkTo === HOST_VOICE ? 'Ведущий ответит при всех'
            : 'Слышат все за столом';
        const move = talkNote || notice || toHero ? null : nextMove();
        const hint = move ? put(el('div', move.long ? 'ncase-move long' : 'ncase-move'), el('span', null, move.words), move.run ? kit.button(move.label, move.run, {kind: 'text', compact: true}) : null)
            : el('p', 'nc-dock-hint', talkNote || notice || reads);
        if (talkNote || notice) hint.setAttribute('role', 'status');
        const shown = talkShown ? put(el('div', 'ncase-showing'), icon('lens'), el('span', null, `Показываешь: «${observationTitle(talkShown) || 'улика'}»`),
            kit.button('Убрать', () => { talkShown = null; paintTop(); }, {kind: 'text', compact: true}))
            : proofs.length ? put(el('div', 'ncase-showing'), kit.button('Показать улику с доски', () => openSheet('talk:show'), {kind: 'text', compact: true})) : null;
        return [hint, talkTargets(), shown].filter(Boolean);
    }
    // Which published clue to lay before the hero: only the board, everyone at the table has seen it.
    function showSheet() {
        const rows = new Map(arr(view.public.board).filter(row => row.observation_id).map(row => [row.observation_id, boardObservation(row)]));
        return sheet(`Что показать: ${voiceName(talkTo)}`, put(el('div', 'ncase-evi-grid'), ...[...rows].map(([key, item]) => {
            const title = item?.title || 'Улика';
            const tile = put(el('button', `ncase-evi-tile${item?.kind === 'claim' ? ' claim' : ''}`), put(el('span', 'pic'), recordPic(item)), el('span', 'nm', title));
            tile.type = 'button'; tile.addEventListener('click', () => { talkShown = key; closeSheet(); });
            return tile;
        })));
    }
    function roomDock() {
        const name = 'Реплика за столом', input = el('textarea', 'nc-field'), send = button('Сказать', () => speak(), 'primary');
        input.value = talkDraft; input.rows = 1; input.maxLength = 500; input.placeholder = Number(view.public.clock?.window_idx) <= 3 ? 'Спроси: как играть?' : 'Напиши что угодно'; input.setAttribute('aria-label', name); input.setAttribute('enterkeyhint', 'send');
        const grow = () => { if (!input.scrollHeight) return; input.style.height = 'auto'; input.style.height = `${Math.min(132, input.scrollHeight + 2)}px`; };
        input.addEventListener('input', () => { talkDraft = input.value; grow(); });
        // A keyboard sends with Enter; a phone keeps Enter for the new line and has the button.
        input.addEventListener('keydown', event => {
            if (event.key !== 'Enter' || event.shiftKey || event.isComposing || !root.matchMedia?.('(hover:hover) and (pointer:fine)')?.matches) return;
            event.preventDefault(); speak().catch(fail);
        });
        send.addEventListener?.('mousedown', event => event.preventDefault());
        const top = el('div', 'ncase-room-top');
        room_ = {...room_, top, input, send, grow};
        top.append(...roomTop());
        root.requestAnimationFrame?.(grow);
        return put(el('div', 'nc-dock ncase-compose'), put(el('div'), top, put(el('div', 'nc-compose'), input, send)));
    }
    /* A line goes past the outbox of moves: talk waits for nothing. A lost answer keeps the same command for the repeat. */
    async function speak() {
        const words = talkDraft.trim();
        if (!words || speaking || !hosted()) return;
        const said_ = {text: words, to: talkTo === EVERYONE ? null : talkTo, shown: talkShown};
        const same = unsent && ['text', 'to', 'shown'].every(key => unsent[key] === said_[key]);
        const body = same ? unsent : {command_id: id(), ...said_};
        speaking = true; talkNote = ''; if (room_?.send) room_.send.disabled = true;
        try {
            const lines = hearTalk(await request(api('talk'), {method: 'POST', body}));
            unsent = null; talkShown = null;
            // What was typed while the line was on its way stays in the box.
            talkDraft = talkDraft.trim() === words ? '' : talkDraft;
            if (room_?.input) { room_.input.value = talkDraft; room_.grow?.(); }
            speaking = false; paintRoom({toEnd: true}); heard(lines);
        } catch (error) {
            if (!live()) return;
            unsent = error.network || error.status >= 500 ? body : null;
            talkNote = error.network ? 'Не отправилось: нет связи. Нажми «Сказать» ещё раз — реплика не повторится.'
                : error.code === 'rate_limited' ? 'Не так быстро: подожди немного и скажи снова.'
                : error.code === 'window_closed' ? 'Время вышло. Подожди минуту: сейчас придут новые действия.' : errorText(error);
            paintTop();
        } finally { speaking = false; if (room_?.send) room_.send.disabled = false; talkLater(); }
    }
    // The reply box of «Гостиная» (mockup 9): the hint says who reads it and how many lines are left; a private talk names
    // its 2–3 listeners right above the box.
    function composeDock() {
        const forms = formList().filter(row => row.command_kind === 'say' && !(hosted() && row.channel === 'square'));
        if (hosted() && talk.can_write && !selectedOriginal && !(channel === 'whisper' && forms.some(row => row.channel === 'whisper'))) return roomDock();
        if (!forms.length) return null;
        if (!forms.some(row => row.channel === channel)) channel = forms[0].channel;
        const form = forms.find(row => row.channel === channel), left = view.self.communication?.remaining;
        const reads = channel === 'whisper' ? 'Приватно — только тем, кого ты выбрал' : channel === 'ghost' ? `Видят только ${removedWord().toLowerCase()}` : 'Гостиную видят все за столом';
        const hint = el('p', 'nc-dock-hint', `${reads}${left == null ? '' : ` · осталось ${plural(Number(left), 'реплика', 'реплики', 'реплик')}${opensAt() ? `, новые ${opensAt()}` : ''}`}`);
        const channels = hosted() && talk.can_write ? talkTargets() : forms.length > 1 ? put(el('div', 'qw-btn-group ncase-channels'), ...forms.map(row => {
            const chip = el('button', 'qw-btn', {square: 'Всем', whisper: 'Приватно', ghost: removedWord()}[row.channel] || row.label); chip.type = 'button';
            chip.setAttribute('aria-pressed', row.channel === channel ? 'true' : 'false');
            chip.addEventListener('click', () => { channel = row.channel; recipients = []; render(); });
            return chip;
        })) : null;
        const targetRows = el('div', 'ncase-recipients');
        if (channel === 'whisper') for (const target of arr(form?.recipient_ids || form?.subject_ids)) {
            const check = el('input'); check.type = 'checkbox'; check.checked = recipients.includes(target);
            check.addEventListener('change', () => { recipients = recipients.filter(value => value !== target); if (check.checked && recipients.length < 2) recipients.push(target); else check.checked = false; });
            targetRows.append(put(el('label', 'ncase-checkbox'), check, el('span', null, heroLabel(target))));
        }
        const draftLabel = channel === 'whisper' ? 'Реплика для приватной беседы' : 'Реплика за столом', draft = field(draftLabel, ownDraft, true);
        draft.input.placeholder = draftLabel; draft.input.rows = 1;
        draft.input.addEventListener('input', () => { ownDraft = draft.input.value; });
        const send = button('Сказать', async () => {
            const result = await command('say', {channel, recipients: channel === 'whisper' ? recipients : [], text: ownDraft});
            if (result?.receipt?.accepted === true) { ownDraft = ''; await loadHistory('messages'); render(); }
        }, 'primary');
        return put(el('div', 'nc-dock ncase-compose'), put(el('div'), hint, channels, targetRows.children.length ? targetRows : null, put(el('div', 'nc-compose'), draft.input, send)));
    }
    function eventText(item) {
        const payload = item.payload || {}, own = view.self;
        const player = character => heroTitle(character), as = heroAs;
        const boardRow = arr(view.public.board).find(row => row.id === payload.board_id);
        const who = account => gameHero(account) ? player(gameHero(account)) : account === own.account_id ? 'Ты' : arr(view.public.players).find(row => row.account_id === account)?.name || 'Участник';
        // The giver's own receipt carries the offer text, which the case writes to the one who receives it
        // («…протягивает тебе… Взять его?»): the giver is told in their own words that the answer is pending.
        if (item.kind === 'story_result' && payload.disposition === 'offered')
            return said('Ты предложил отдать письмо. Ответ придёт, когда его примут или откажутся.', 'Ты предложила отдать письмо. Ответ придёт, когда его примут или откажутся.');
        if (bodyText(payload.body)) return bodyText(payload.body);
        switch (item.kind) {
        case 'window': return payload.phase === 'final_hearing' ? 'Началось итоговое слушание: каждый называет, кто скрывал хозяина.' : payload.phase === 'frozen' ? 'Стол остановился: никто давно не заходил.' : 'У всех новые действия.';
        case 'board': return boardRow ? `${who(boardRow.owner_account_id)}: на доске ${boardRow.observation_id ? `улика «${observationTitle(boardRow.observation_id) || 'без названия'}»` : 'новая версия'}.` : 'На доске появилась запись.';
        case 'observation_granted': return `Находка: «${observationTitle(payload.observation_id) || 'запись'}».`;
        case 'archive_requested': return `Архивный запрос отправлен.${startOf(payload.due_window) ? ` Ответ придёт ${startOf(payload.due_window)}.` : ''}`;
        case 'hearing': return payload.stage === 'opened' ? `Открыто слушание: обвиняют ${as(payload.suspect, 'acc')}.` : `Слушание закрыто${payload.resolution === 'cancelled' ? ' без решения' : ''}: обвиняли ${as(payload.suspect, 'acc')}.`;
        case 'status': return {ghost: `${player(payload.character_id)} теперь наблюдает за делом.`, fog: `${player(payload.character_id)} уходит в тень. Пока игрока нет, на вопросы за героя отвечает ИИ.`, removed: `${player(payload.character_id)} покидает дело.`, active: `${player(payload.character_id)} снова за столом.`}[payload.status] || 'Состав стола изменился.';
        case 'player_joined': return `За столом новый игрок: ${player(payload.character_id)}.`;
        case 'npc_revealed': return 'Хозяин найден.';
        case 'world_changed': return 'Обстановка в усадьбе изменилась.';
        case 'version_marked': return `${who(payload.by_account)}: версия ${payload.state === 'archived' ? 'отправлена в архив' : 'возвращена'}.`;
        case 'ghost_whispered': return `Ты ${said('передал', 'передала')} ${as(payload.recipient_character, 'dat')} лично «${observationTitle(payload.observation_id) || 'воспоминание'}».`;
        case 'ghost_whisper_received': return `${player(payload.from_character)} передаёт тебе лично: «${observationTitle(payload.observation_id) || 'воспоминание'}».`;
        case 'testimony_asked': return `Вопрос от ${as(payload.asker_character, 'gen')} — ${as(payload.ghost_character, 'dat')}: «${text(payload.text)}»`;
        case 'testimony_answered': { const q = questions().find(row => row.question_event_id === payload.question_event_id); return `${q ? player(q.ghost_character) : 'Выбывший'} отвечает: ${payload.answer === 'yes' ? 'да' : 'нет'}.`; }
        case 'final': return 'Дело закрыто.';
        case 'afk_notice': return `Тебя не было ${whenOf(payload.window_idx)}. ${ABSENCE_RULE}`;
        case 'window_digest': return 'Рассказ о том, что было, готов.';
        case 'story_return_closed': return payload.decision === 'accepted' ? 'Письмо передано.' : 'Письмо не передано.';
        default: return 'Событие дела.';
        }
    }
    const EVENT_SIGN = {window: 'moon', board: 'papers', observation_granted: 'lens', archive_requested: 'papers', hearing: 'scales', status: 'people', player_joined: 'people',
        npc_revealed: 'eye', world_changed: 'house', version_marked: 'story', ghost_whispered: 'envelope', ghost_whisper_received: 'envelope',
        testimony_asked: 'talk', testimony_answered: 'talk', action_result: 'lens', final: 'laurel', afk_notice: 'hourglass', window_digest: 'calendar', story_return_closed: 'envelope', scene: 'eye'};
    // «Досье» keeps the personal part of the old chronicle: own finds, moves and notes by window.
    function ownEvents() {
        const found = new Map([...arr(view.public.observations), ...arr(view.self.observations)].map(item => [item.observation_id, item]));
        const entry = item => {
            const payload = item.payload || {};
            const art = assets.get(found.get(payload.observation_id || arr(payload.observation_ids)[0])?.art?.asset_id);
            const pic = art ? Object.assign(el('img', 'obj'), {src: art.url, alt: '', loading: 'lazy'}) : put(el('span', 'sign'), icon(EVENT_SIGN[item.kind] || 'calendar'));
            return put(el('li'), pic, put(el('div'), el('span', 'when', item.kind === 'window_digest' ? digestTitle(item) : upper(partOf(item.window_idx)) || 'До начала'),
                // «Рассказ готов» says nothing beside the host's own account of that window.
                ...told(item, eventText(item), {exactInside: item.kind !== 'window_digest'})));
        };
        const items = pages.self.items.slice().reverse();
        return card('calendar', 'Твои события', items.length ? plural(items.length, 'запись', 'записи', 'записей') : '',
            items.length ? put(el('ul', 'ncase-chron'), ...items.map(entry)) : p('Пока ничего: твои находки, переходы и записки появятся здесь.'),
            pages.self.next_cursor ? kit.row(button('Раньше', async () => { await loadHistory('self', true); render(); })) : null);
    }
    // 14 «Дело закрыто»: the played variant's picture and text, the own result, and who was who (hero first, player as a plate).
    const PARTS = {culprit: 'виновный', accomplice: 'сообщник Тени'};
    const SIDE_SHORT = {shadow: 'Тень', investigation: 'Следствие', independent: 'Сам за себя'};
    function finaleCards(final) {
        const own = view.self, goals = new Map(arr(final?.goal_results).map(row => [row.account_id, row.met === true]));
        const facts = arr(final?.reward_facts).find(row => row.account_id === own.account_id);
        const met = goals.get(own.account_id);
        const sideTag = faction => {
            const node = el('span', `ncase-fac ${SIDE_SHORT[faction] ? faction : 'investigation'}`);
            const emblem = kit.art?.(`emblem_${faction}`);
            if (emblem) node.append(Object.assign(el('img'), {src: emblem, alt: ''}));
            node.append(SIDE_SHORT[faction] || SIDE_SHORT.investigation);
            return node;
        };
        const mine = card('laurel', 'Твой итог', '', put(el('div', 'ncase-me'), portraitFrame(own.character_id, face(own.character_id, 'ncase-face lg')),
            put(el('div'), el('strong', null, `${heroTitle(own.character_id)} · ${met ? 'цель выполнена' : 'цель не выполнена'}`),
                el('span', 'nc-muted', facts ? (facts.faction_won ? 'Твоя сторона победила.' : 'Твоя сторона в этот раз проиграла.') : 'Подробности своей цели смотри в «Досье».'))));
        const cast = arr(final?.cast);
        const who = cast.length ? card('people', 'Кто был кем', 'роли открыты', put(el('ul', 'ncase-cast'), ...cast.map(row => put(el('li'), face(row.character_id),
            put(el('div'), put(el('span', 'ncase-who'), el('span', 'nm', heroTitle(row.character_id)), plateFor(row.character_id)),
                el('span', 'sub', PARTS[row.part] || {shadow: 'на стороне Тени', independent: 'свой интерес'}[row.faction] || 'следствие')),
            sideTag(row.faction), row.account_id ? (goals.get(row.account_id) ? kit.tag?.('цель', {tone: 'ok', icon: 'check'}) || el('span', 'nc-tag ok', 'цель') : el('span', 'nc-tag', 'не вышло')) : null)))) : null;
        return [mine, who];
    }
    // Screen 14 «Дело закрыто» (mockup 14): the played variant's sealed picture first, the ending as its title; the own result,
    // how the table decided and the true story on the left, «кто был кем» on the right; the next step is in the dock.
    const ENDING_WORD = {solved: 'Дело раскрыто', unresolved: 'Дело не раскрыто', shadow_framed: 'Обвинили не того', no_investigators: 'Расследовать некому', forgotten: 'Партия оставлена'};
    // The played variant's finale is not in the public pack: after the final the server gives
    // its sealed address (named by the file's sha256). Nothing else is accepted.
    const sealedUrl = art => typeof art?.url === 'string' && /^\/app\/night\/sealed\/[a-f0-9]{64}\.webp$/.test(art.url) ? art.url : null;
    function verdictCard(verdict) {
        if (!verdict) return null;
        const proofs = arr(verdict.key_proofs), had = proofs.filter(item => item.on_board), missed = proofs.filter(item => !item.on_board);
        const lead = verdict.via === 'hearing' ? `Стол отстранил ${heroAs(verdict.suspect, 'acc')} на слушании ${whenOf(verdict.window_idx)}.`
            : verdict.via === 'final' ? (verdict.suspect ? `Стол назвал ${heroAs(verdict.suspect, 'acc')}: ${plural(verdict.votes, 'голос', 'голоса', 'голосов')} из ${verdict.voters}.`
                : verdict.ballots ? 'Стол никого не назвал: все сданные голоса — воздержались.' : 'На итоговом слушании голосов не было.')
            : 'До итогового слушания дело не дошло.';
        const names = list => list.map(item => item.title).join(', ');
        return card('scales', verdict.via === 'hearing' ? 'Решающее слушание' : 'Итоговое слушание', '', el('p', 'nc-lead', lead),
            had.length ? p(`${had.length === proofs.length ? 'Ключевые доказательства были на доске' : 'На доске были'}: ${names(had)}.`) : null,
            missed.length ? el('p', 'nc-muted', `${had.length ? 'Не хватило' : 'Ключевых доказательств на доске не было'}: ${names(missed)}.`) : null);
    }
    function finaleScreen(final) {
        const ending = bodyText(final?.ending), cut = /^(.+?[.!?…])\s+(.+)$/s.exec(ending || '');
        const sealed = sealedUrl(final?.variant_art), img = sealed || kit.sceneUrl?.({slot: 'finale'}) || null;
        const hero = pictureHero({img, pos: '50% 45%', cls: 'tall', eyebrow: ENDING_WORD[final?.code] || 'Дело закрыто',
            title: cut ? cut[1] : ending || 'Дело закрыто', text: cut ? cut[2] : ''});
        if (sealed) { hero.setAttribute('role', 'img'); hero.setAttribute('aria-label', text(final?.variant_art?.alt).slice(0, 300) || 'Развязка дела'); }
        const truth = bodyText(final?.variant_final_text) ? card('story', 'Что случилось на самом деле', '', p(bodyText(final.variant_final_text))) : null;
        const [mine, who] = final ? finaleCards(final) : [null, null];
        return [hero, put(el('div', 'nc-col'), ...[mine, verdictCard(final?.verdict), truth, surveyCard()].filter(Boolean)), who ? put(el('div', 'nc-col'), who) : null].filter(Boolean);
    }
    /* After the end the host asks how it was: one question at a time, in the player's own words. The answers go to the author of
       the game only; the same questions come from the bot in private, and what is answered there is not asked again here. */
    let survey = null, surveyFor = null, surveyDraft = '', surveyNote = '', surveying = false, surveyTurn = 0;
    function forgetSurvey() { survey = surveyFor = null; surveyDraft = surveyNote = ''; surveying = false; surveyTurn++; }
    // A draft belongs to its question: once that one is answered (here, in Telegram, or by a request whose reply was lost), it goes.
    function askedNow(page) {
        if (page?.question?.id !== survey?.question?.id) surveyDraft = surveyNote = '';
        survey = page; surveyFor = game;
    }
    async function loadSurvey() {
        if (view?.runtime_status !== 'finished' || surveyFor === game && survey?.status !== 'open') return;
        const turn = surveyTurn, current = () => live() && turn === surveyTurn;   // a page read before an own answer is old news
        try { const page = await request(api('survey')); if (current()) askedNow(page); }
        catch (error) { if (current() && !error.network && !(error.status >= 500)) askedNow(null); /* The ending never waits for the questions. */ }
    }
    async function answerSurvey(skip = false) {
        const words = surveyDraft.trim(), question = survey?.question;
        if (!question || surveying || !skip && !words) return;
        surveying = true; surveyTurn++; surveyNote = ''; render();
        try {
            askedNow(await request(api('survey'), {method: 'POST', body: {question: question.id, text: skip ? null : words}}));
        } catch (error) {
            if (!live()) return;
            surveyNote = error.network ? 'Нет связи: ответ не отправлен. Он остался в поле, попробуй ещё раз.' : errorText(error);
        }
        surveying = false; surveyTurn++; render();
    }
    function surveyCard() {
        if (!survey || surveyFor !== game || survey.status === 'refused') return null;
        const question = survey.question;
        if (!question) return card('talk', 'Ведущий спрашивает', '', p('Спасибо, ответы записаны. По ним решают, что менять в следующих делах.'));
        const input = el('textarea', 'nc-field ncase-draft'), send = button('Ответить', () => answerSurvey(), 'primary'), skip = button('Пропустить', () => answerSurvey(true));
        input.value = surveyDraft; input.rows = 3; input.maxLength = 4096; input.placeholder = 'Своими словами, можно подробно'; input.setAttribute('aria-label', question.text);
        input.disabled = skip.disabled = surveying;
        const ready = () => { send.disabled = surveying || !input.value.trim(); };
        input.addEventListener('input', () => { surveyDraft = input.value; ready(); });
        ready();
        const note = surveyNote ? el('p', 'nc-note', surveyNote) : null;
        note?.setAttribute('role', 'alert');
        return card('talk', 'Ведущий спрашивает', `${survey.number} из ${survey.total}`, el('p', 'nc-lead', question.text), input, note, kit.row(skip, send),
            el('p', 'nc-muted', 'Ответ прочитает только автор игры, другим игрокам он не виден.'));
    }
    // After the final the room can take a new case: only its owner starts one; the server allows it once the game is over.
    function finaleDock() {
        return room?.role === 'owner' ? kit.dock({layout: 'row', hint: '', buttons: [button('К компаниям', () => entry()), button('Новое дело', () => newCase(), 'primary')]})
            : kit.dock({hint: 'Новое дело начнёт хозяин компании: сбор появится здесь же', buttons: [button('К компаниям', () => entry())]});
    }
    // Screen 15 «Отстранён» (mockup 15): the own portrait muted over the place, what is left, the action of the window, the removed players' chat.
    function removedScreen(shared, hostTale) {
        const own = view.self, char = own.character_id;
        const closed = arr(view.public.removals).filter(row => row.suspect === char).at(-1);
        const hero = pictureHero({img: placeUrl(own.location, 'night') || placeUrl(own.location), pos: '50% 40%', cls: 'ncase-out', node: face(char, 'ncase-out-face'),
            eyebrow: closed ? ['Слушание закрыто', partOf(closed.window_idx)].filter(Boolean).join(' · ') : removedWord(),
            title: closed ? `Стол отстранил ${heroAs(char, 'acc')}` : removedTitle(),
            text: `${closed ? `Обвинение поддержали, но ${said('ты не виновен', 'ты не виновна')}. ` : ''}Ходить, говорить и голосовать ты больше не можешь. Дело ты видишь до развязки.`});
        const can = (on, line) => put(el('li', on ? 'on' : 'off'), icon(on ? 'check' : 'lock'), el('span', null, line));
        const left = card('eye', 'Что тебе осталось', '', put(el('ul', 'ncase-can'), can(true, 'Одно действие каждый раз, когда остальные получают новые'), can(true, 'Читать Гостиную у камина'),
            can(true, 'Смотреть доску улик'), can(true, 'Своё досье и находки'), can(true, `Переписка: ${removedWord().toLowerCase()}`), can(true, 'Развязка и итог дела'),
            can(false, 'Ходить, говорить, обвинять, голосовать')));
        const act = put(el('div', 'nc-col'), card('share', 'Твоё действие', choiceList().some(row => ghostKinds.has(row.quote.kind)) ? '1 из 1' : '', ...removedActions()));
        const chat = card('talk', removedWord(), '', put(el('div', 'ncase-free ncase-empty'), stateObj('chair'),
            el('p', 'nc-muted', `Сюда пишут те, кого стол отстранил; за столом этого не видят.`)),
            kit.row(button('К переписке', async () => { channel = 'ghost'; showTab('feed'); await loadTab('feed'); render(); })));
        return [hero, shared, hostTale, put(el('div', 'nc-col'), left, chat), act].filter(Boolean);
    }
    // Screen 16 «Стол на паузе» (mockup 16): nobody came for many windows; the first «Я здесь» opens the next one.
    function frozenScreen() {
        const hero = pictureHero({img: kit.sceneUrl?.({slot: 'lobby', time: 'evening'}) || placeUrl(view.self.location), pos: '50% 55%', cls: 'tall',
            obj: stateObj('clock', 'ncase-hero-obj'), eyebrow: 'Стол ждёт возвращения', title: 'Дело остановилось',
            text: 'Несколько дней никто не заходил. Всё сохранено: места, находки, записки. Дело пойдёт дальше, когда кто-нибудь вернётся.'});
        const next = card('calendar', 'Что будет дальше', '', put(el('div', 'ncase-free'), stateObj('bell'), el('p', 'nc-muted', 'Стол не потерял ничего. Чтобы продолжить, хватит одного человека.')),
            put(el('ol', 'ncase-next'), el('li', null, 'Первый, кто нажмёт «Я здесь», запустит дело дальше: у всех появятся новые действия.'),
                el('li', null, 'Остальные успеют вернуться следом. Кто не вернётся, того персонажа со временем поведёт игра.')));
        const seats = arr(view.public.players);
        const table = card('people', 'За столом', plural(seats.length, 'место', 'места', 'мест'), put(el('ul', 'ncase-people'), ...seats.map(seat => {
            const row = person({character_id: seat.character_id, name: seat.name, controller: 'player'});
            row.className += ' away'; return row;
        })));
        return [hero, put(el('div', 'nc-col'), next), put(el('div', 'nc-col'), table)];
    }
    function frozenDock() {
        const seen = choiceList().find(row => row.quote.kind === 'seen');
        return seen ? kit.dock({hint: 'Первый вернувшийся запускает дело дальше', buttons: [button('Я здесь', () => selectAction(seen, 'Я здесь'), 'primary')]})
            : kit.dock({hint: 'Ты здесь · сейчас придут новые действия', buttons: []});
    }
    // Screen 21 «Архив» (mockup 21): copies from the archive fund; paid now, the answer comes in the next window.
    function archiveRequests() { return arr(view.self.modules?.archive_requests?.requests); }
    function archiveEntry(rows) {
        if (!rows.length && !archiveRequests().length) return null;
        const waiting = archiveRequests().filter(item => item.status === 'pending').length;
        return card('papers', 'Архив', waiting ? `в пути: ${waiting}` : '', put(el('div', 'ncase-free'), stateObj('drawer'),
            el('p', 'nc-muted', rows.length ? 'Копии из архивного фонда усадьбы. Ответ приходит вместе с новыми действиями.' : 'Твои запросы и ответы архива.')),
            kit.row(button('Открыть архив', () => showTab('archive'))));
    }
    function archiveScreen() {
        const own = view.self, rows = choiceList().filter(row => row.quote.kind === 'archive_request'), requests = archiveRequests();
        const hero = pictureHero({img: placeUrl(own.location), pos: '50% 40%', cls: 'short', obj: stateObj('drawer', 'ncase-hero-obj'),
            eyebrow: 'Архивный фонд', title: 'Запросить копию', text: `Ответ придёт ${opensAt() || 'вместе с новыми действиями'} — сюда и в досье.`});
        const ask = rows.length ? card('papers', 'Запросить в архиве', costLine(rows), put(el('div', 'ncase-acts one'), ...rows.map(row => actTile(row, row.label, {sign: 'papers'}))),
            el('p', 'nc-muted', 'Каждую копию можно запросить один раз за дело.'))
            : card('papers', 'Запросить в архиве', '', p(own.status === 'active' ? 'Здесь запросить нечего: копии запрашивают в месте, где хранится архив, или все они уже запрошены.' : 'Запросы в архив тебе сейчас недоступны.'));
        const list = requests.length ? card('hourglass', 'Запросы', String(requests.length), put(el('ul', 'ncase-chron'), ...requests.slice().reverse().map(item => {
            const pic = itemUrl(arr(item.observation_ids)[0]) || kit.art?.('state_drawer');
            return put(el('li'), pic ? Object.assign(el('img', 'obj'), {src: pic, alt: ''}) : null, put(el('div'),
                el('span', 'when', item.status === 'pending' ? ['В пути', startOf(item.due_window || Number(item.requested_window) + 1)].filter(Boolean).join(' · ответ ') : ['Получено', partOf(item.answered_window)].filter(Boolean).join(' · ')),
                p(item.label || 'Архивный запрос')));
        }))) : null;
        const answered = requests.filter(item => item.status !== 'pending').at(-1);
        const answer = answered ? card('envelope', 'Ответ архива', partOf(answered.answered_window),
            bodyText(answered.body) ? el('p', 'nc-lead', bodyText(answered.body)) : null,
            ...arr(answered.observation_ids).map(oid => observationOf(oid)).filter(Boolean).map(obs => evidenceCard(obs,
                ['архив', partOf(answered.answered_window), 'видишь только ты'].filter(Boolean).join(' · '),
                choiceList().filter(row => row.quote.kind === 'pin' && row.quote.params.observation_id === obs.observation_id)
                    .map(row => kit.button('Показать столу', () => Promise.resolve(selectAction(row, `Показать столу: ${obs.title || 'копия'}`)).catch(fail), {compact: true, disabled: busy()}))))) : null;
        return [hero, put(el('div', 'nc-col'), ask, list), answer ? put(el('div', 'nc-col'), answer) : null].filter(Boolean);
    }
    // Screen 22 «Версии» (mockup 22): the revisions of one paper side by side (own), the table's theories with their published links.
    const FAMILY_TITLE = {will: 'Редакции завещания'};
    function revisionsCard() {
        const docs = arr(view.self.modules?.version_archive?.documents);
        if (!docs.length) return null;
        const families = [...new Set(docs.map(item => item.family))];
        return families.map(family => {
            const rows = docs.filter(item => item.family === family).sort((a, b) => a.revision - b.revision);
            return card('papers', FAMILY_TITLE[family] || 'Редакции документа', 'видишь только ты', put(el('div', 'ncase-revs'), stateObj('versions'),
                put(el('ul'), ...rows.map(item => put(el('li'), el('b', null, `Редакция ${item.revision}`), ` ${observationTitle(item.observation_id) || 'документ'}`)))),
                el('p', 'nc-muted', rows.length > 1 ? 'Обе бумаги у тебя. Сравнить их можно действием в месте, где лежат оригиналы.' : 'Другая редакция этой бумаги тебе пока не попадалась.'));
        });
    }
    function theoriesCard() {
        const theories = arr(view.public.modules?.version_archive?.theories);
        if (!theories.length) return null;
        return card('story', 'Версии стола', String(theories.length),
            el('p', 'nc-muted', 'Версия — общая догадка, не улика. Связь с уликой видна, когда улику опубликовали. Архив не значит «опровергнута»: версию можно вернуть.'),
            ...theories.map(item => {
                const archived = item.state === 'archived';
                const links = arr(item.links).map(link => {
                    const pic = itemUrl(link.observation_id);
                    return put(el('span', `ncase-link ${link.relation === 'supports' ? 'supports' : 'contradicts'}`), pic ? Object.assign(el('img'), {src: pic, alt: ''}) : null,
                        `${link.relation === 'supports' ? 'подтверждает' : 'противоречит'}: ${observationTitle(link.observation_id) || 'улика'}`);
                });
                const marks = choiceList().filter(row => row.quote.kind === 'version_mark' && row.quote.params.version_id === item.id)
                    .map(row => kit.button(archived ? 'Вернуть версию' : 'В архив', () => Promise.resolve(selectAction(row, archived ? `Вернуть версию: ${item.title}` : `В архив: ${item.title}`)).catch(fail), {compact: true, disabled: busy()}));
                const row = marks.length ? kit.row(...marks) : null;
                row?.classList?.add('ncase-left');
                return put(el('article', `ncase-theory${archived ? ' archived' : ''}`), put(el('div', 'top'), el('strong', null, item.title), el('span', 'nc-tag', archived ? 'в архиве' : 'активная')),
                    el('p', 'nc-muted', bodyText(item.body)), ...links, row);
            }));
    }
    // Screen 23 «Письмо» (mockup 23): a hero offers a closed letter; accepting or refusing costs nothing and is decided in the dock.
    function openOffer() {
        const offers = arr(view.self.personal?.offers);
        for (const offer of offers) {
            const replies = choiceList().filter(row => row.quote.kind === 'story_reply' && row.quote.params.offer_event_id === offer.offer_event_id);
            if (replies.length) return {offer, accept: replies.find(row => row.quote.params.accept === true), refuse: replies.find(row => row.quote.params.accept === false)};
        }
        return null;
    }
    function letterCard() {
        const open = openOffer();
        if (!open) return null;
        const {offer} = open, from = offer.from_character, art = assets.get(offer.art?.asset_id)?.url;
        const verb = lookOf(from)?.gender === 'f' ? 'оставила' : 'оставил';
        return card('envelope', 'Письмо', 'без траты действий', put(el('div', 'ncase-letter'), stateObj('salver', 'obj', art),
            put(el('div', 'from'), face(from, 'ncase-face sm'), heroWho(from)),
            el('p', 'nc-lead', bodyText(offer.body) || `${heroTitle(from)} ${verb} тебе закрытое письмо. Принять или отказаться?`)),
            el('p', 'nc-muted', 'Что в письме, узнаешь, только если примешь. Откажешься — письмо останется лежать, и больше его не предложат.'));
    }
    function letterDock() {
        const open = openOffer();
        if (!open) return null;
        return kit.dock({layout: 'row', hint: 'Решение только твоё · действий не тратит',
            buttons: [open.refuse ? button('Отклонить письмо', () => selectAction(open.refuse, 'Отклонить письмо')) : null,
                open.accept ? button('Принять письмо', () => selectAction(open.accept, 'Принять письмо'), 'primary') : null].filter(Boolean)});
    }
    // Screen 17 «Ответ не дошёл» (mockup 17): the same request is repeated from the dock, never applied twice.
    function lostDock() {
        if (!outbox.pending || outbox.busy) return null;
        const node = kit.dock({layout: 'row', hint: `${lostLabel || 'Действие'} — ответ не дошёл · повтор не применится дважды`,
            buttons: [button('Отмена', () => { outbox.clear(); lostLabel = ''; notice = ''; return refresh(); }), button('Повторить', () => retry(), 'primary')]});
        node.className += ' ncase-lost';
        return node;
    }
    function rules() {
        const zone = view.public.clock?.timezone || 'UTC';
        return [firstSteps(), ...(premiseTold() ? premiseCards() : []), panel('Как идёт дело', p(`Дело идёт ${plural(caseDays().at(-1)?.day || paceDays(calendar().slots), 'день', 'дня', 'дней')}. Новые действия приходят каждый день ${slotWords(calendar().slots)}${zoneOffset(zone) === zoneOffset(undefined) ? '' : ` по поясу ${zone}`}, по три за раз. Их тратят осмотры и расспросы; неистраченные пропадают. Ходить, говорить и показывать находки можно бесплатно.`),
            p(ABSENCE_RULE),
            p('Личные находки известны только тебе. Показывай доказательства столу, сравнивай документы и проверяй показания. Ответ архива приходит вместе с новыми действиями.'),
            p(`Обвинить можно ${calendar().past?.[calendar().accuse_from] ? 'уже сейчас' : startOf(calendar().accuse_from) || 'не сразу'}, одно обвинение на всю игру. Оно обсуждается на слушании. Найти хозяина — ещё не значит доказать, кто его вывел и скрывал. Личная цель указана в твоём досье и засчитывается сервером.`),
            p(`Кого стол отстранил по ошибке, тот остаётся в игре: каждый раз, когда приходят новые действия, он может одно из трёх — выложить воспоминание на доску, передать его одному игроку лично или ответить «да» или «нет» на вопрос. Вопрос выбывшему стоит 1 действие; его ответ — слова, а не доказательство.`))];
    }
    function render() {
        if (!live()) return;
        const typed = room_?.input && document.activeElement === room_.input ? room_.input : null;
        menu();
        if (!view) {
            // «Новое дело» redraws its own step (a notice, «отправляем…»); a failing step leaves the flow.
            if (fresh && !game) { (fresh.screen === 'case' ? renderCase() : renderWorlds()).catch(error => { fresh = null; fail(error); }); return; }
            if (game) netDown(notice && !/^Нет связи/.test(notice) ? notice : '');
            else if (room) renderRoom();
            return;
        }
        if (view.lobby) {
            const extra = proposal?.leaveLobby ? panel(proposal.label, kit.row(button('Остаться', () => { proposal = null; render(); }), button('Покинуть', () => lobbyCommand('leave'), 'danger'))) : confirmation();
            const open = view.lobby.seating === 'open', gathering = `Сбор · ${room?.title || 'компания'}`;
            const picking = open && view.lobby.self_seat && !ownSeat(view.lobby)?.ready ? arr(view.lobby.heroes).find(hero => hero.id === lookPick && hero.multiple) : null;
            if (!picking && lookPick) { lookPick = null; Q.nav.pop?.('night-case-pick'); }
            if (picking) return frame([...pickScreen(picking), extra].filter(Boolean), `${picking.title}: кого играешь`, gathering, pickDock(picking));
            if (open) return frame([...openLobby(), extra].filter(Boolean), view.lobby.case?.title || 'Сбор игроков', gathering, lobbyDock());
            frame([...lobby(), extra].filter(Boolean), view.lobby.case?.title || 'Сбор игроков'); return;
        }
        if (view.late) return frame(lateScreen().filter(Boolean), view.late.case?.title || 'Дело', room?.title || 'Ночной город', lostDock() || lateDock());
        if (!view.self) return frame([panel('Дело недоступно', p('Твоё участие не найдено. Вернись к списку компаний.'))]);
        const own = view.self, pub = view.public, clock = pub.clock || {};
        if (own.status === 'active' && (clock.window_idx || 1) <= (own.joined_window || 1) && !pub.final && !view.final_summary && !selectedOriginal && !roleSeen()) return revealRole(clock);
        const frozen = clock.phase === 'frozen' && !pub.final && !view.final_summary;
        const stateNotice = frozen ? (tab === 'place' ? null : panel('Стол ждёт возвращения', p('Дело остановилось. Отметь возвращение на вкладке «Место», чтобы продолжить.'),
            kit.row(button('К столу', () => showTab('place'))))) : own.status === 'departed' ? panel('Участие завершено', p('Тебе доступна собственная разрешённая история до выхода и итог дела.')) : own.status === 'ghost' && tab !== 'place' ? panel(removedTitle(), p('Твоё действие — во вкладке «Место».')) : null;
        const final = own.postmortem;
        const over = pub.final || view.final_summary;
        const finale = !over ? null : tab === 'place' ? finaleScreen(final)
            : card('laurel', 'Дело закрыто', '', p('Развязка, твой итог и «кто был кем» — на вкладке «Место».'), kit.row(button('К итогу', () => showTab('place'), 'primary')));
        const finalHearing = clock.phase === 'final_hearing' && !pub.final;
        // «Гостиная» shows an ordinary hearing in its own feed note (mockup 9); the final hearing keeps the card everywhere.
        const hearingNotice = (pub.hearing && !(tab === 'feed' && arr(pages.public.items).some(item => item.payload?.hearing_id === pub.hearing.id)) || finalHearing) && tab !== 'hearing' ? card('scales', finalHearing ? 'Итоговое слушание' : 'Идёт слушание', '',
            p(finalHearing ? `Дело подошло к концу. ${finalAsk()[0]} Назови и приложи улики с доски.${own.final_ballot ? ' Твой голос уже записан — его можно изменить.' : ''}` : 'Посмотри обвинение и опубликованные источники, затем сделай свой выбор.'),
            kit.row(button(finalHearing ? (own.final_ballot ? 'Изменить голос' : 'Перейти к голосованию') : 'Открыть слушание', () => showTab('hearing'), 'primary'))) : null;
        // Once the case is closed the place tab is the finale (mockup 14): no place picture or actions under it.
        if (conversation && !talking()) conversation = null;
        if (tab === 'hearing' && (over || !pub.hearing && !finalHearing)) tab = 'board';
        if (tab === 'archive' && (over || own.status === 'ghost')) tab = 'place';
        const current = over && tab === 'place' ? [] : tab === 'self' ? role() : tab === 'board' ? board() : tab === 'feed' ? feed() : tab === 'hearing' ? hearingScreen() : tab === 'archive' ? archiveScreen() : tab === 'rules' ? rules() : tab === 'chats' ? [chatsCard()] : tab === 'narrator' ? narratorTab() : talking() ? talkScreen() : frozen ? frozenScreen() : place();
        let selector = null;
        if (['finished', 'stopped'].includes(view.runtime_status) && arr(view.history_seats).length > 1) {
            const choice = choose('Твои завершённые роли', [{id: '', label: 'Все твои роли'}, ...view.history_seats.map(seat => ({id: seat.original_account_id, label: `${seat.display_name} · ${seat.role_title}`}))], selectedOriginal);
            choice.input.addEventListener('change', async () => {
                selectedOriginal = choice.input.value; epoch++; clearHistory(); view = null; render();
                await refresh();
                await loadTab(tab); render();
            });
            selector = panel('Твоя история', choice.node);
        }
        // A closed case is headed by its title (mockup 14), not by the last place.
        const caseTitle = arr(boot?.cases).find(item => item.id === pub.case_id)?.title;
        // Only once the lines have come: scrolling an empty feed would leave the reader at its top.
        if (tab === 'feed' && feedToBottom && (pages.public.items.length || pages.messages.items.length)) {
            feedToBottom = false;
            // «Гостиная» opens on the newest lines, like a messenger; older ones are above.
            root.requestAnimationFrame?.(() => root.scrollTo?.(0, root.document?.documentElement?.scrollHeight || 0));
        }
        const onFeed = tab === 'feed' ? sheetKey || '' : '', record = /^(obs|row):/.test(onFeed) ? records().publicEntries.find(entry => entry.key === onFeed) : null;
        if (/^(obs|row):/.test(onFeed) && !record) closeSheet(false);   // it has left the board
        const showing = record ? recordSheet(record) : onFeed.startsWith('hero:') ? heroSheet(onFeed.slice(5)) : tab !== 'feed' || !hosted() ? [] : sheetKey === 'talk:show' ? showSheet() : sheetKey === 'talk:who' ? whoSheet() : sheetKey === 'task' ? taskSheet() : sheetKey === 'call' ? callSheet() : [];
        frame([navigation(), selector, stateNotice, hearingNotice, ...[finale].flat(), ...current, ['rules', 'chats', 'feed', 'hearing'].includes(tab) || talking() || frozen || over ? null : windowBar(), ...showing].filter(Boolean),
            over ? caseTitle || 'Дело закрыто' : arr(pub.locations).find(item => item.id === own.location)?.name || 'Усадьба',
            over ? `Дело закрыто · день ${dayOf(clock.window_idx)}` : `${dayLine()} · ${frozen ? 'стол стоит' : TIME_WORDS[sceneTime()].toLowerCase()}`,
            lostDock() || confirmDock() || (over ? (tab === 'place' ? finaleDock() : null) : talking() ? talkDock() : tab === 'hearing' ? hearingDock()
                : frozen && tab === 'place' ? frozenDock() : tab === 'feed' ? composeDock() : tab === 'place' ? letterDock() : null), tab === 'feed' ? 'ncase-chatmain' : '');
        // The page was redrawn under a player who is writing: the caret returns to the same letter.
        if (typed && room_?.input && room_.input !== typed) { room_.input.focus?.({preventScroll: true}); room_.input.setSelectionRange?.(typed.selectionStart, typed.selectionEnd); }
        chosenInSight();
        drawnFrom = drawnState();
        if (!talkTimer) talkLater();
    }
    function close() {
        if (!alive) return;
        stopLooking(); root.NightGuide?.close(); kit.header?.().node.querySelector?.('.ncase-ask')?.remove(); alive = false; epoch++; controller.abort(); clearInterval(poll); timer?.stop();
        view = proposal = room = game = boot = invitation = fresh = null; ownDraft = ''; recipients = []; forgetTalk(); forgetSurvey();
        outbox.clear(); cursors.clear(); for (const page of Object.values(pages)) page.items.length = 0;
        assets.clear(); assetWorld = null; worldPack = null;
        Q.nav.pop?.('night-case-room'); Q.nav.pop?.('night-case-section'); Q.nav.pop?.('night-case-pick'); popFlow(); kit.music?.stop?.(); kit.useWorld(null); document.documentElement.classList.remove('nc');
    }
    active = {close, refresh};
    document.documentElement.classList.add('nc');
    kit.loadShell(); kit.useWorld(null);
    Q.configure({mode: 'game', screen: 'night-case', title: 'Ночной город', identity: options.identity});
    menu();
    frame([panel('Ночной город', p('Загружаем твой стол…'))], 'Ночной город');
    poll = setInterval(backgroundPoll, 8000);
    document.addEventListener?.('visibilitychange', backgroundPoll, {signal: controller.signal});
    async function initialize() {
        if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(viewer || '')) {
            viewer = null; boot = await request('/api/night-case/bootstrap'); viewer = boot?.viewer_account_id;
        }
        if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(viewer || '')) { invalidate(); return; }
        const target = typeof options.target === 'string' ? root.NightCity.parseLaunch(options.target) : options.target;
        if (target?.room?.id) await enterRoom(target.room);
        else if (target?.roomId) await enterRoom({id: target.roomId, title: 'Компания'});
        else if (target?.code) {
            const token = target.code, params = /^[A-Za-z0-9_-]{43}$/.test(token) ? {invite_code: token} : {short_code: token};
            const joined = await mutate('/api/guest/rooms/join', params); if (joined) await enterRoom(joined);
        } else await entry();
    }
    initialize().catch(fail);
    return active;
}
const api = {open, close() { active?.close(); active = null; }, http, createOutbox, envelope, playerView, artPointer, assetManifest, verifiedManifest, errorText};
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (root) root.NightCase = api;
})(typeof window !== 'undefined' ? window : globalThis);
