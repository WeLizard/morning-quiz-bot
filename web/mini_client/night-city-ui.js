/* «Ночной город» · «Быстрая партия»: the short mafia game over the kit of night-city-kit.js (loaded first).
   Its own entry (company, invitation, your rooms, open tables, Telegram group), rooms, invites and links (MQB-004).
   It stays beside the week-long case as a separate mode (owner's answer В14 in MQB-012, 2026-12-10): the case
   entry offers «Быстрая партия», and these screens say «Быстрая партия», never «дело».
   DOM is built with createElement only: names, messages and server text are never parsed as HTML. */
(() => {
'use strict';
const NightCity = window.NightCity;
const {kit, parseLaunch, parseInvite} = NightCity;
const {DEFAULT_WORLD, SHELL_ART, WORLD_ID, ageBadge, attr, clockText, el, http, later, packUrl, put, rich, setVar, shell, textNode, uncertain, uuid, withClass, within} = NightCity.lib;

// The quick game gathers its own company, apart from the companies that play a week-long case (one game per room).
const QUICK_ROOM = 'Быстрая партия';

/* ================= app ================= */
const ROLES = {
    mafia: {title: 'Мафия', you: 'Ты — мафия', faction: 'shadow', icon: 'emblem_shadow', side: 'Играешь за мафию', cls: 'nc-role-mafia',
        about: 'Ночью вместе с напарниками выбираешь, кого убрать из игры. Днём — не выдать себя.',
        rows: [['moon', 'Ночью', 'выбираешь цель вместе с мафией'], ['sun', 'Днём', 'обсуждаешь и голосуешь, не выдавая себя'], ['laurel', 'Победа', 'мафии за столом не меньше, чем мирных']]},
    detective: {title: 'Детектив', you: 'Ты — детектив', faction: 'investigation', icon: 'lens', side: 'Играешь за город', cls: 'nc-role-town',
        about: 'Каждую ночь проверяешь одного игрока. Утром узнаешь: мафия он или нет.',
        rows: [['moon', 'Ночью', 'выбираешь, кого проверить'], ['sun', 'Днём', 'обсуждаешь и голосуешь — можешь намекнуть, но тебя услышит и мафия'], ['laurel', 'Победа', 'город выводит всю мафию']]},
    doctor: {title: 'Доктор', you: 'Ты — доктор', faction: 'investigation', icon: 'vial', side: 'Играешь за город', cls: 'nc-role-town',
        about: 'Каждую ночь защищаешь одного игрока. Если мафия выберет его, он останется в игре.',
        rows: [['moon', 'Ночью', 'выбираешь, кого защитить'], ['sun', 'Днём', 'обсуждаешь и голосуешь'], ['laurel', 'Победа', 'город выводит всю мафию']]},
    citizen: {title: 'Мирный житель', you: 'Ты — мирный житель', faction: 'investigation', icon: 'house', side: 'Играешь за город', cls: 'nc-role-town',
        about: 'Ночью хода нет. Твоё оружие — обсуждение и голос.',
        rows: [['moon', 'Ночью', 'спишь — хода нет'], ['sun', 'Днём', 'обсуждаешь и голосуешь'], ['laurel', 'Победа', 'город выводит всю мафию']]},
};
const PHASE_SECONDS = {night: 90, day: 180, voting: 90};
const PHASES = [{id: 'night', label: 'Ночь', icon: 'moon'}, {id: 'day', label: 'День', icon: 'sun'}, {id: 'voting', label: 'Голосование', icon: 'scales'}];
const RULES = [
    ['people', 'Стол', 'От 4 до 12 игроков. Ведущий — приложение: роли раздаёт сервер, каждому тайно.'],
    ['moon', 'Ночь', 'Мафия выбирает цель, доктор защищает, детектив проверяет одного игрока.'],
    ['sun', 'День', 'Утром становится известно, кто выбыл. Стол обсуждает, кто мог это сделать.'],
    ['scales', 'Голосование', 'Голос тайный. Выбывает тот, у кого больше всех голосов; при ничьей — никто.'],
    ['laurel', 'Победа', 'Город — когда вся мафия выведена. Мафия — когда её не меньше, чем мирных.'],
];
const OPEN_ROOMS = '/api/guest/rooms/open';          // NIGHT_CITY_OPEN_ROOMS: the section hides while the route is absent
const pendingCommands = new Map();                    // table key → {path, body, key, label}: an answer lost on the way
const createdInvites = new Map();                     // room id → last created invitation (the code is shown only once)
const pickedTargets = new Map();                      // table key + phase revision → seat chosen but not confirmed
const confirmedTargets = new Map();                   // table key + phase revision → name chosen and accepted
const seenRole = new Set();                           // table key + first night revision → card turned face up

function open(options) {
    const Q = shell();
    const gm = options.gm || ((m, f, n) => n);
    const identity = options.identity || null;
    const token = {};
    let current = token;
    const ctx = {token, view: 'entry', room: null, group: null, data: null, overlay: null, notice: null, net: false, timer: null, poll: null, busy: false, fingerprint: '', worldWanted: null, worldPick: null, worldIndex: undefined, ageAsk: null};
    NightCity.close = () => { current = null; ctx.timer?.stop(); kit.music.stop(); kit.useWorld(null); document.documentElement?.classList?.remove?.('nc'); };
    const alive = () => current === token && options.isCurrent();
    const host = options.host;
    document.documentElement?.classList?.add?.('nc');
    const bar = kit.header();
    kit.loadShell();
    const request = (path, init = {}) => http(path, {...init, identity, channel: init.channel || 'room'});

    /* ---------- frame ---------- */
    function frame({eyebrow, title, clock = null, main = [], dock = null, scene = {}, net = false}) {
        if (!alive()) return;
        followMusic();
        bar.set({eyebrow, title, clock});
        kit.pageScene(scene);
        const body = put(el('div', `nc-main${dock ? ' has-dock' : ''}`), main);
        // A notice and an open confirmation (leave, remove) sit right under the scene, on every table screen.
        const notes = [ctx.notice ? kit.alert({tone: ctx.notice.tone || 'warn', icon: ctx.notice.icon || 'alert', title: ctx.notice.text}) : null,
            ctx.view === 'table' ? ctx.leaveConfirm : null].filter(Boolean);
        for (const note of notes.reverse()) body.insertBefore(note, body.children[1] || null);
        host.replaceChildren(...[bar.node, net ? kit.netBanner({onRetry: () => refresh(true)}) : null, body, dock].filter(Boolean));
        host.dataset.page = 'night';
    }
    /** The player follows the screen: the shell theme outside a table, the world's track by phase at one (silence while the world is unknown). */
    function followMusic() {
        const lobby = ctx.view === 'table' ? ctx.data?.lobby : null;
        kit.music.follow(lobby ? {world: kit.world, status: lobby.status} : {shell: true});
    }
    function menu(items) { Q.menu.register(items.filter(Boolean), 'Быстрая партия'); }
    // Menu glyphs come from the shell's vector sprite, never from a world's art.
    const menuIcon = name => `<use href="${SHELL_ART}icons.svg#nc-i-${name}"/>`;
    const rulesItem = () => ({id: 'nc-rules', label: 'Правила партии', hint: 'роли, фазы, кто побеждает', icon: menuIcon('papers'), onSelect: () => showOverlay('rules')});

    /* ---------- the world of the table: loaded lazily, applied when ready ---------- */
    /** Loads the pack of a world and applies it. Waits for the art only briefly: a slower pack re-skins the table when it arrives,
        a failed one leaves the shell's vector scene. The table works either way. */
    function ensureWorld(id) {
        const want = WORLD_ID.test(String(id)) ? id : DEFAULT_WORLD;
        if (kit.world === want) return Promise.resolve();
        ctx.worldWanted = want;
        const loading = kit.loadPack(want).then(pack => {
            if (!alive() || ctx.worldWanted !== want) return false;
            const changed = kit.world !== (pack?.id ?? null);
            kit.useWorld(pack);
            return changed;
        });
        return within(loading, 1500).then(done => {
            if (done !== undefined) return;
            loading.then(changed => {
                if (!changed || !alive() || ctx.view !== 'table') return;
                if (document.activeElement?.tagName === 'TEXTAREA' && host.contains?.(document.activeElement)) return;   // the next poll re-skins
                ctx.fingerprint = ''; render();
            });
        });
    }

    /* ---------- overlays (role card, rules): one entry in the back stack ---------- */
    function showOverlay(kind) {
        ctx.overlay = kind;
        Q.nav.push?.({id: 'nc-' + kind, onBack: () => { if (kind === 'age') ageBack(); else { ctx.overlay = null; render(); } return true; }});
        render();
    }
    /* ---------- 18+ worlds: one question before entering or choosing; the answer is remembered on this device only ---------- */
    const AGE_KEY = 'nc-age18-ok';
    const age18Known = () => { try { return globalThis.localStorage?.getItem(AGE_KEY) === '1'; } catch { return false; } };   // no storage: asked every time
    const age18Remember = () => { try { globalThis.localStorage?.setItem(AGE_KEY, '1'); } catch { /* private mode */ } };
    /** Asks «Тебе есть 18?»; onYes runs the action again with age_ok. «Назад» returns to where the player was (the list or the world picker). */
    function askAge18(onYes, world = null) {
        ctx.ageAsk = {onYes, world, returnTo: ctx.overlay === 'age' ? null : ctx.overlay};
        showOverlay('age');
    }
    function ageBack() { const ask = ctx.ageAsk; ctx.ageAsk = null; ctx.overlay = ask?.returnTo ?? null; render(); }
    function ageYes() {
        const ask = ctx.ageAsk; ctx.ageAsk = null; age18Remember();
        ctx.overlay = ask?.returnTo ?? null; Q.nav.pop?.('nc-age');
        ask?.onYes?.();
    }
    function renderAgeGate() {
        // The story in question, when it is known: its cover, name and the 18+ plaque, so the question is about something concrete.
        const entry = ctx.ageAsk?.world ? kit.worldEntry(ctx.ageAsk.world) : null;
        const thumb = entry ? kit.thumbUrl(entry) : '';
        const story = entry ? kit.panel({icon: 'story', title: 'Сюжет'}, put(el('div', `nc-story${thumb ? '' : ' nothumb'}`), thumb ? Object.assign(el('img'), {src: thumb, alt: ''}) : null,
            put(el('div'), put(el('strong'), entry.title, ageBadge(18)), entry.era ? el('span', null, entry.era) : null))) : null;
        frame({eyebrow: 'Быстрая партия · Для взрослых', title: ctx.view === 'table' ? tableTitle() : 'Быстрая партия', scene: {shell: 'invite'}, main: [
            kit.scene({shell: 'invite', size: 'tall', eyebrow: put(el('span', 'nc-age-plate'), ageBadge(18)), title: 'Только для взрослых', text: 'В этом сюжете есть сцены для взрослых. Тебе есть 18?'}),
            story ? put(el('div', 'nc-span nc-col'), story) : null],
            dock: kit.dock({layout: 'row', hint: 'Ответ запомнится на этом устройстве', buttons: [kit.button('Назад', () => { Q.nav.pop?.('nc-age'); ageBack(); }), kit.button('Мне есть 18', () => ageYes(), {kind: 'primary'})]})});
    }
    function dropOverlay() { const kind = ctx.overlay; ctx.overlay = null; if (kind) Q.nav.pop?.('nc-' + kind); }
    function closeOverlay() { dropOverlay(); render(); }

    /* ================= entry ================= */
    async function showEntry(message = null) {
        stopTable(); ctx.view = 'entry'; ctx.room = ctx.group = ctx.data = null; ctx.notice = message;
        kit.useWorld(null); ctx.worldWanted = null;     // the shell has no world
        Q.nav.setRoot(typeof options.exit === 'function' ? () => options.exit() : null);   // opened from the case entry: ‹ leads back there
        menu([rulesItem()]);
        const rooms = kit.panel({icon: 'calendar', title: 'Твои комнаты'}, kit.note('Загружаем…'));
        const tables = el('div', 'nc-open-slot');
        const join = kit.panel({icon: 'key', title: 'Войти по приглашению'},
            kit.joinField({onSubmit: (text, button) => joinByText(text, button)}),
            kit.note('Код или ссылку присылает хозяин комнаты.'));
        frame({eyebrow: 'Ночной город', title: 'Быстрая партия', scene: {shell: 'rooms'}, main: [
            kit.scene({shell: 'entry', size: 'tall', eyebrow: 'Мафия · 4–12 игроков', title: 'Город засыпает',
                text: 'Роли тайные, ведущий — приложение. Партия около 20 минут.',
                body: kit.stack(kit.button('Собрать компанию', gatherCompany, {kind: 'primary', icon: 'people', crumb: 'nc-gather'}))}),
            put(el('div', 'nc-col'), join, rooms),
            put(el('div', 'nc-col'), tables, groupPanel()),
        ]});
        const [mine, open, index] = await Promise.allSettled([request('/api/guest/rooms'), request(OPEN_ROOMS), kit.worldIndex()]);
        if (!alive() || ctx.view !== 'entry') return;
        const chip = (id, age) => kit.worldChip(index.status === 'fulfilled' ? kit.worldEntry(id) : null, age);   // chips only when the index is known
        rooms.replaceChildren(...roomsPanel(mine, chip).children);
        if (open.status === 'fulfilled' && Array.isArray(open.value?.items)) tables.replaceChildren(openTablesPanel(open.value.items, chip));
    }
    function roomsPanel(result, chip = () => null) {
        if (result.status === 'rejected') return kit.panel({icon: 'calendar', title: 'Твои комнаты'}, kit.note(result.reason.message, 'nc-note error'),
            kit.row(kit.button('Повторить', () => showEntry(), {compact: true})));
        const items = result.value?.items || [];
        const list = el('ul', 'nc-list');
        for (const room of items) {
            const state = room.mafia_status || room.game_status || null;   // optional summary; shown only when the server sends it
            const meta = [room.role === 'owner' ? 'ты хозяин комнаты' : room.owner_name ? `хозяин ${room.owner_name}` : 'ты в комнате',
                Number.isFinite(room.players) ? `${room.players} за столом` : null].filter(Boolean).join(' · ');
            const badge = chip(room.world, room.world_age);
            const copy = put(el('div'), el('span', 'ttl', room.title || 'Комната'), el('span', 'meta', meta),
                state || badge ? put(el('div', 'tags'), badge, state ? kit.tag(state === 'lobby' ? 'собирается' : 'идёт партия', {tone: state === 'lobby' ? '' : 'amber', icon: state === 'lobby' ? null : 'moon'}) : null) : null);
            list.append(put(el('li', 'qw-action-row'), copy, kit.button(state && state !== 'lobby' ? 'Вернуться' : 'Открыть', () => openRoom(room), {compact: true})));
        }
        if (!items.length) list.append(put(el('li', 'nc-empty'), kit.shellPicture('empty'), el('span', null, 'Комнат пока нет. Собери компанию или войди по приглашению.')));
        return kit.panel({icon: 'calendar', title: 'Твои комнаты', count: items.length ? String(items.length) : ''}, list);
    }
    /** Open tables: [{room_id, title, host_name, seated, waiting, needs_from, capacity, status: gathering|playing|full, joined}] */
    function openTablesPanel(items, chip = () => null) {
        const list = el('ul', 'nc-list');
        for (const table of items) {
            const seated = Number(table.seated) || 0, capacity = Number(table.capacity) || 12;
            const full = table.status === 'full', playing = table.status === 'playing';
            const meta = [table.host_name ? `хозяин ${table.host_name}` : null,
                full || seated >= capacity ? `сидит ${seated} из ${capacity}` : `сидит ${seated} · нужно от ${table.needs_from || 4}`,
                Number(table.waiting) ? `ждут ${table.waiting}` : null].filter(Boolean).join(' · ');
            const copy = put(el('div'), el('span', 'ttl', table.title || 'Стол'), el('span', 'meta', meta),
                put(el('div', 'tags'), chip(table.world, table.world_age), kit.tag(full ? 'стол полон' : playing ? 'идёт партия' : 'собирается', {tone: full ? '' : playing ? 'amber' : 'ok', icon: playing ? 'moon' : null})));
            const action = table.joined ? kit.button('Открыть', () => openRoom({id: table.room_id, title: table.title, role: 'member', world: table.world}), {compact: true})
                : full ? el('span', 'end-note', 'мест нет')
                    : kit.button(playing ? 'Ждать следующую' : 'Сесть за стол', event => joinOpenTable(table, event.currentTarget), {compact: true});
            list.append(put(el('li', 'qw-action-row'), copy, action));
        }
        if (!items.length) list.append(put(el('li', 'nc-empty'), kit.shellPicture('empty'), el('span', null, 'Открытых столов сейчас нет.')));
        return kit.panel({icon: 'table', title: 'Открытые столы', count: 'сесть может любой'}, list);
    }
    /** Sits at the table of an open room without a code, or waits for the next game while one is running. */
    async function joinOpenTable(table, button, confirmed = false) {
        const adult = kit.worldAge(table.world, table.world_age) >= 18;
        if (adult && !confirmed && !age18Known()) { askAge18(() => joinOpenTable(table, null, true), table.world); return; }
        if (button) button.disabled = true;
        try {
            const result = await request(`/api/guest/rooms/${encodeURIComponent(table.room_id)}/join-open`, {method: 'POST', body: adult || confirmed ? {age_ok: true} : {}, key: uuid()});
            if (alive()) openRoom(result?.room || {id: table.room_id, title: table.title, role: 'member', world: table.world});
        } catch (error) {
            if (!alive()) return;
            if (error.code === 'age_confirm_required' && !confirmed) { if (age18Known()) joinOpenTable(table, null, true); else askAge18(() => joinOpenTable(table, null, true), table.world); return; }
            showEntry({text: error.message});
        }
    }
    function groupPanel() {
        const groups = options.groups || [];
        const steps = put(el('ol', 'nc-steps-list'), put(el('li'), el('span', null, 'Добавь бота в группу друзей.')),
            put(el('li'), rich(['Напиши в группе ', put(el('code'), '/mafia'), ' — стол соберётся прямо в чате, роли придут в личку.'])));
        const GROUP_STATE = {gathering: ['стол собирается', 'ok', null], playing: ['идёт партия', 'amber', 'moon'], full: ['стол полон', '', null], finished: ['партия закончилась', '', null]};
        const list = groups.length ? put(el('ul', 'nc-list'), groups.map(group => {
            const table = group.mafia || {}, state = GROUP_STATE[table.status];
            const meta = ['группа · бот уже там', Number(table.seated) ? `за столом ${table.seated}` : null, table.joined ? 'ты за столом' : null].filter(Boolean).join(' · ');
            return put(el('li', 'qw-action-row'),
                put(el('div'), el('span', 'ttl', group.title || 'Группа'), el('span', 'meta', meta), state ? put(el('div', 'tags'), kit.tag(state[0], {tone: state[1], icon: state[2]})) : null),
                kit.button(table.joined ? 'Вернуться' : 'Открыть стол', () => openGroup(group), {compact: true}));
        })) : null;
        const add = options.botUsername ? kit.row(kit.button('Добавить бота в группу', () => openLink(`https://t.me/${options.botUsername}?startgroup=mafia`))) : null;
        return kit.panel({icon: 'hands', title: 'Играть в Telegram-группе'}, steps, list, add);
    }
    function openLink(url) {
        const tg = options.telegram?.();
        try { if (tg?.openTelegramLink && /^https:\/\/t\.me\//.test(url)) { tg.openTelegramLink(url); return; } } catch { /* fall back */ }
        window.open?.(url, '_blank', 'noopener,noreferrer');
    }
    let gathering = false;
    async function gatherCompany() {
        if (gathering) return;
        gathering = true; ctx.notice = null;
        try {
            const data = await request('/api/guest/rooms');
            let room = (data.items || []).find(item => item.role === 'owner' && item.title === QUICK_ROOM);
            if (!room) room = await request('/api/guest/rooms', {method: 'POST', body: {request_id: uuid(), title: QUICK_ROOM}});
            if (alive()) await openRoom({...room, role: 'owner'});
        } catch (error) { if (alive()) showEntry({text: error.message}); }
        finally { gathering = false; }
    }
    async function joinByText(text, button) {
        const parsed = parseInvite(text);
        if (!parsed) { ctx.notice = {text: 'Не похоже на код приглашения. Вставь код или ссылку целиком.'}; return showEntry(ctx.notice); }
        if (button) button.disabled = true;
        await launch(parsed);
    }

    /* ================= launch: room_<code>, roomid_<uuid>, #room=<code> / ?room=<code>, mafia_n<chat> ================= */
    async function launch(target, ageOk = false) {
        if (target?.room) return openRoom(target.room);
        if (target?.code || target?.short) {
            try {
                const room = await request('/api/guest/rooms/join', {method: 'POST', body: {...(target.code ? {invite_code: target.code} : {short_code: target.short}), ...(ageOk ? {age_ok: true} : {})}});
                if (alive()) await openRoom(room, {sit: true});
            } catch (error) {
                if (!alive()) return;
                if (error.code === 'age_confirm_required' && !ageOk) {      // the room is an 18+ story: ask once, then enter
                    if (age18Known()) launch(target, true); else askAge18(() => launch(target, true));
                    return;
                }
                // A typed code that matches nothing is a typo; a dead link or a known-but-spent code gets the expired screen.
                if (error.status === 410 || (error.status === 404 && target.code)) showExpired(error);
                else showEntry({text: error.message});
            }
            return;
        }
        if (target?.roomId) {
            try { const room = await request(`/api/guest/rooms/${encodeURIComponent(target.roomId)}`); if (alive()) await openRoom(room); }
            catch (error) { if (alive()) showEntry({text: error.status === 404 ? 'Эта комната недоступна: тебя нет среди её участников.' : error.message}); }
            return;
        }
        if (target?.chatId) {
            const group = (options.groups || []).find(item => String(item.chat_id) === String(target.chatId));
            if (group) return openGroup(group);
            return showEntry({text: 'Стол этой группы недоступен: бот или ты больше не в ней.'});
        }
        return showEntry();
    }
    function showExpired(error) {
        const title = error?.data?.room_title, reason = error?.data?.reason;
        const detail = title ? {expired: `Срок приглашения в «${title}» истёк.`, used: `Приглашение в «${title}» уже использовали все, кому оно было.`,
            revoked: `Хозяин «${title}» отозвал это приглашение.`, exhausted: `Приглашение в «${title}» уже использовали все, кому оно было.`}[reason] || `Приглашение в «${title}» больше не действует.` : error?.message;
        stopTable(); ctx.view = 'expired'; ctx.notice = null; Q.nav.setRoot(() => showEntry());
        kit.useWorld(null); ctx.worldWanted = null;
        menu([rulesItem()]);
        frame({eyebrow: 'Быстрая партия · Приглашение', title: 'Быстрая партия', scene: {shell: 'invite'}, main: [
            kit.scene({shell: 'invite', eyebrow: 'Приглашение', title: 'Ссылка больше не работает',
                text: `${detail || 'Приглашение больше не действует.'} Попроси у хозяина комнаты новую ссылку — или садись за другой стол.`}),
            put(el('div', 'nc-col'),
                kit.panel({icon: 'key', title: 'Есть новый код?'}, kit.joinField({onSubmit: (text, button) => joinByText(text, button)})),
                kit.panel({icon: 'people', title: 'Или своя компания'}, kit.note('Создадим комнату и дадим ссылку, которую можно отправить друзьям.', 'nc-muted'),
                    kit.stack(kit.button('Собрать компанию', gatherCompany, {kind: 'primary'})))),
        ]});
    }

    /* ================= a table: room (account-owned) or Telegram group ================= */
    function tableKey() { return ctx.room ? 'room:' + ctx.room.id : 'group:' + ctx.group.chat_id; }
    function base() { return ctx.room ? `/api/guest/rooms/${encodeURIComponent(ctx.room.id)}/mafia` : `/api/mini/mafia/chats/${ctx.group.chat_id}`; }
    const channel = () => (ctx.room ? 'room' : 'group');
    function stopTable() { ctx.timer?.stop(); ctx.timer = null; ctx.poll = null; ctx.overlay = null; ctx.fingerprint = ''; ctx.leaveConfirm = null; }
    async function openRoom(room, {sit = false} = {}) {
        stopTable(); ctx.view = 'table'; ctx.room = room; ctx.group = null; ctx.notice = null; ctx.sit = sit;
        Q.nav.setRoot(() => showEntry());
        ensureWorld(room.world);
        frame({eyebrow: 'Быстрая партия · Комната', title: room.title || 'Комната', scene: {shell: 'loading'}, main: [loadingScene('Комната')]});
        await refresh(true);
    }
    async function openGroup(group) {
        stopTable(); ctx.view = 'table'; ctx.group = group; ctx.room = null; ctx.notice = null; ctx.sit = false;
        Q.nav.setRoot(() => showEntry());
        ensureWorld(DEFAULT_WORLD);
        frame({eyebrow: 'Быстрая партия · Telegram-группа', title: group.title || 'Группа', scene: {shell: 'loading'}, main: [loadingScene('Telegram-группа')]});
        await refresh(true);
    }
    /** The shell's «loading» picture while the table and its world arrive (the street lamp), not an empty page. */
    function loadingScene(eyebrow) {
        return attr(kit.scene({shell: 'loading', size: 'tall nc-loading-scene', eyebrow, title: 'Открываем стол…'}), {'aria-busy': 'true'});
    }
    /** Loads the table; a lost command is retried first with the same Idempotency-Key. */
    async function refresh(force = false) {
        if (!alive() || ctx.view !== 'table') return;
        const key = tableKey(), lost = pendingCommands.get(key), here = () => alive() && ctx.view === 'table' && tableKey() === key;
        const recovering = ctx.net;
        if (lost) {
            try { await request(lost.path, {method: 'POST', body: lost.body, key: lost.key, channel: channel()}); pendingCommands.delete(key); ctx.net = false; lost.onAccepted?.(); }
            catch (error) {
                if (!here()) return;
                if (uncertain(error)) { ctx.net = true; render(); schedule(); return; }
                pendingCommands.delete(key); ctx.notice = {text: error.message};
            }
        }
        try {
            let lobby = (await request(`${base()}/lobby`, {channel: channel()})).lobby;
            if (!here()) return;
            if (!lobby && ctx.room?.role === 'owner') lobby = (await request(`${base()}/lobby`, {method: 'POST', body: {}, key: uuid()})).lobby;
            if (lobby && !lobby.joined && lobby.status === 'lobby' && ctx.sit) { ctx.sit = false; lobby = (await request(`${base()}/lobby/join`, {method: 'POST', body: {}, key: uuid(), channel: channel()})).lobby; }
            const [role, talk] = await Promise.all([
                lobby?.joined && lobby.status !== 'lobby' ? request(`${base()}/role`, {channel: channel()}).catch(error => (error.status === 409 ? null : Promise.reject(error))) : null,
                lobby?.joined ? request(`${base()}/discussion`, {channel: channel()}).catch(() => null) : null,
            ]);
            if (!here()) return;
            await ensureWorld(lobby?.world || ctx.room?.world);
            if (!here()) return;
            ctx.net = false;
            const next = {lobby, role, talk};
            const print = JSON.stringify([lobby && {...lobby, server_now: 0}, role, talk?.items?.length, talk?.enabled, ctx.notice?.text, ctx.overlay, kit.world]);
            ctx.data = next;
            if (force || recovering || print !== ctx.fingerprint) {
                // Never pull the field from under a player who is typing; the draft is kept anyway.
                if (!force && !recovering && document.activeElement?.tagName === 'TEXTAREA' && host.contains?.(document.activeElement)) { schedule(); return; }
                ctx.fingerprint = print; render();
            }
        } catch (error) {
            if (!here()) return;
            if (uncertain(error)) { ctx.net = true; render(); }
            else if (error.status === 404 || error.status === 403) { showEntry({text: error.message}); return; }
            else { ctx.notice = {text: error.message}; render(); }
        }
        schedule();
    }
    function schedule() {
        if (!alive() || ctx.view !== 'table') return;
        const handle = {};
        ctx.poll = handle;
        later(() => { if (ctx.poll === handle) refresh(); }, ctx.net ? 3000 : 4000);
    }
    /** Every table command: one at a time, an uncertain one is kept and retried with the same key. */
    async function command(suffix, body, label, button = null, {onAccepted = null, room = false} = {}) {
        const key = tableKey(), path = `${room && ctx.room ? `/api/guest/rooms/${encodeURIComponent(ctx.room.id)}` : base()}${suffix}`;
        const lost = pendingCommands.get(key);
        if (lost && (lost.path !== path || JSON.stringify(lost.body) !== JSON.stringify(body))) {
            ctx.notice = {text: 'Сначала дождись результата прошлого действия: проверяем его.'}; render(); return false;
        }
        const entry = lost || {path, body, key: uuid(), label, onAccepted};
        pendingCommands.set(key, entry);
        if (button) button.disabled = true;
        try {
            await request(path, {method: 'POST', body, key: entry.key, channel: channel()});
            pendingCommands.delete(key); ctx.notice = null; ctx.net = false;
            onAccepted?.();
            if (alive()) await refresh(true);
            return true;
        } catch (error) {
            if (!alive() || ctx.view !== 'table') return false;
            if (uncertain(error)) { ctx.net = true; render(); schedule(); }
            else { pendingCommands.delete(key); ctx.notice = {text: error.message}; await refresh(true); }
            if (button) button.disabled = false;
            return false;
        }
    }

    /* ================= render: mafia test game as a thin layer over the kit ================= */
    function render() {
        if (!alive()) return;
        if (ctx.overlay === 'age') return renderAgeGate();
        if (ctx.overlay === 'rules') return renderRules();
        if (ctx.view === 'entry') return showEntry(ctx.notice);
        if (ctx.view !== 'table') return;
        if (!ctx.data) {
            const lost = pendingCommands.get(tableKey());
            return frame({eyebrow: 'Быстрая партия', title: tableTitle(), scene: {slot: 'vote'}, net: ctx.net, main: [
                kit.alert({icon: 'hourglass', title: lost ? `${lost.label} — ответ не дошёл` : 'Нет связи со столом',
                    text: 'Когда связь вернётся, проверим сами — второй раз действие не засчитается.',
                    actions: [kit.button('Проверить сейчас', () => refresh(true), {compact: true})]})]});
        }
        const {lobby, role} = ctx.data;
        if (ctx.overlay === 'role' && role) return renderRoleFace(role);
        if (ctx.overlay === 'portrait' && lobby?.status === 'lobby') return renderPortrait(lobby);
        if (ctx.overlay === 'world' && lobby?.status === 'lobby' && lobby.is_host && ctx.room) return renderWorldPicker(lobby);
        if (!lobby) return renderNoTable();
        menu(tableMenu(lobby));
        if (lobby.status === 'lobby' || !lobby.joined) return renderLobby(lobby);
        if (role && lobby.status === 'night' && lobby.round === 1 && role.alive && !seenRole.has(`${tableKey()}:${lobby.phase_revision}`)) return renderRoleBack(lobby);
        if (lobby.status === 'finished') return renderFinal(lobby, role);
        if (role && !role.alive) return renderOut(lobby, role);
        if (lobby.status === 'night') return renderNight(lobby, role);
        if (lobby.status === 'day') return renderDay(lobby, role);
        return renderVote(lobby, role);
    }
    const tableTitle = () => ctx.room?.title || ctx.group?.title || 'Стол';
    const seatName = (lobby, seat) => lobby.players.find(player => player.seat === seat)?.name || 'игрок';
    const portraitOf = player => player.portrait ?? (Number(String(player.seat || 'p1').slice(1)) || 1);
    const me = lobby => lobby.players.find(player => player.is_me) || null;
    function tableMenu(lobby) {
        const owner = ctx.room?.role === 'owner';
        return [
            canPickWorld(lobby) ? {id: 'nc-world', label: 'Сюжет комнаты', hint: `${worldTitle(lobby.world || DEFAULT_WORLD) || 'выбрать'} · сменить до партии`, icon: menuIcon('story'), onSelect: () => openWorldPicker()} : null,
            owner ? {id: 'nc-invite', label: 'Пригласить', hint: 'код и ссылка на этот стол', icon: menuIcon('envelope'), onSelect: () => issueInvite()} : null,
            rulesItem(),
            ctx.room && !lobby.is_host && ((lobby.status === 'lobby' && lobby.joined) || lobby.is_waiting)
                ? {id: 'nc-unseat', label: 'Покинуть стол', hint: 'место освободится', icon: menuIcon('table'), onSelect: () => confirmLeave(lobby, 'seat')} : null,
            ctx.room && !owner ? {id: 'nc-leave', label: 'Покинуть комнату', hint: 'с подтверждением', icon: menuIcon('door'), danger: true, onSelect: () => confirmLeave(lobby, 'room')} : null,
        ];
    }
    function clockFor(lobby) {
        ctx.timer?.stop(); ctx.timer = null;
        if (!lobby.ends_at || !['night', 'day', 'voting'].includes(lobby.status)) return null;
        ctx.timer = kit.timer({endsAt: Number(lobby.ends_at), serverNow: Number(lobby.server_now), total: Number(lobby.phase_seconds) || PHASE_SECONDS[lobby.status],
            icon: {night: 'moon', day: 'sun', voting: 'scales'}[lobby.status], alive, onExpire: () => later(() => refresh(), 1500)});
        return ctx.timer;
    }
    function historyItems(lobby) {
        const items = [];
        for (const event of lobby.history || []) {
            const name = event.eliminated ? event.eliminated_name || seatName(lobby, event.eliminated) : null;
            const revealed = name && lobby.status === 'finished' ? lobby.players.find(player => player.seat === event.eliminated)?.role : null;
            const suffix = revealed ? [' — ', {cls: ROLES[revealed]?.cls, text: ROLES[revealed]?.title.toLowerCase()}] : [];
            if (event.type === 'started') items.push({icon: 'table', when: 'Начало партии', what: 'Роли розданы, город засыпает'});
            else if (event.type === 'night_result') items.push({icon: 'moon', when: `Ночь ${event.round} → утро`,
                what: name ? ['Ночью мафия вывела из игры: ', {b: name}, ...suffix] : event.saved ? 'Доктор спас цель мафии' : 'Ночь прошла без потерь'});
            else items.push({icon: 'scales', when: `День ${event.round} · голосование`,
                what: name ? ['Город вывел из игры: ', {b: name}, ...suffix] : 'Голоса разделились — никто не выбыл'});
        }
        return items;
    }
    const caseLog = lobby => {
        const items = historyItems(lobby);
        return items.length ? kit.caseLog(items, {note: lobby.status === 'finished' ? 'с ролями' : 'роли скрыты до конца'}) : null;
    };
    function badge(lobby, role, line) {
        const info = ROLES[role.role] || ROLES.citizen;
        return kit.roleBadge({title: info.you, line, icon: info.icon, faction: info.faction, action: {label: 'Показать', onClick: () => showOverlay('role')}});
    }
    function investigationLine(lobby, role) {
        const check = role.investigation;
        if (!check) return null;
        return [`проверка ночи ${check.round}: ${seatName(lobby, check.seat)} — `, {cls: check.is_mafia ? 'nc-role-mafia' : '', b: check.is_mafia ? 'мафия' : 'не мафия'}];
    }
    function chatPanel(lobby, role, {readOnly = false} = {}) {
        const talk = ctx.data.talk;
        if (!talk) return null;
        const byName = new Map(lobby.players.map(player => [player.name, player]));
        const feed = (talk.items || []).map(item => ({me: item.is_me, name: item.author, text: item.message, portrait: portraitOf(byName.get(item.author) || {seat: 'p1'})}));
        const messages = lobby.status === 'lobby' ? [{sys: 'Стол открыт', icon: 'table'}, ...feed]
            : [...feed, {sys: lobby.status === 'day' ? `День ${lobby.round} · обсуждение открыто` : lobby.status === 'voting' ? `День ${lobby.round} · голосование` : `Ночь ${lobby.round}`,
                icon: {day: 'sun', voting: 'scales'}[lobby.status] || 'moon'}];
        const out = role && role.alive === false;
        const writable = (typeof talk.can_post === 'boolean' ? talk.can_post : talk.enabled) && !readOnly && !out;
        return kit.chat({messages, composer: {key: `${tableKey()}`, enabled: writable,
            closed: out || (talk.enabled && talk.can_post === false) ? ['eye', 'Выбывшие читают обсуждение, но не пишут и не голосуют']
                : ['lock', lobby.status === 'night' ? 'Обсуждение откроется днём' : 'Обсуждение сейчас закрыто'],
            onSend: text => command('/discussion', {message: text}, 'Сообщение', null, {onAccepted: () => kit.drafts.set(tableKey(), '')})}});
    }

    /* --- room screens --- */
    function renderNoTable() {
        menu([rulesItem()]);
        frame({eyebrow: 'Быстрая партия · Комната', title: tableTitle(), scene: {slot: 'lobby', time: 'evening'}, main: [
            kit.scene({slot: 'lobby', time: 'evening', eyebrow: 'Комната', title: 'Стол ещё не накрыт',
                text: ctx.group ? 'Сядь за стол первым — остальные присоединятся из группы.' : 'Хозяин комнаты откроет стол, и здесь появятся места.'}),
        ], dock: ctx.group ? kit.dock({buttons: [kit.button('Сесть за стол', event => command('/lobby/join', {}, 'Место за столом', event.currentTarget), {kind: 'primary'})]}) : null});
    }
    function invitePanel() {
        if (ctx.room?.role !== 'owner') return null;
        const invite = createdInvites.get(ctx.room.id);
        const until = ctx.room.open && ctx.room.open_expires_at ? new Date(ctx.room.open_expires_at) : null;
        const openToggle = () => typeof ctx.room.open === 'boolean' ? kit.toggle({title: 'Открытая комната', on: ctx.room.open,
            text: until && !Number.isNaN(until.getTime())
                ? `Стол в «Открытых столах». Без активности уйдёт из списка в ${String(until.getHours()).padStart(2, '0')}:${String(until.getMinutes()).padStart(2, '0')}.`
                : 'Стол появится в «Открытых столах»: сесть сможет любой, пока партия не началась.', onChange: on => setOpen(on)}) : null;
        if (!invite) return kit.panel({icon: 'seal', title: 'Пригласить', count: '24 ч · до 10 входов'},
            kit.note('Создай приглашение: получишь код и ссылку, которые можно отправить друзьям.'),
            kit.stack(kit.button('Создать приглашение', event => issueInvite(event.currentTarget), {icon: 'envelope'})), openToggle());
        return kit.panel({icon: 'seal', title: 'Пригласить', count: '24 ч · до 10 входов'},
            kit.ticket({code: invite.short_code || invite.invite_code, onCopy: code => copyText(code, 'Код скопирован.')}),
            kit.stack(kit.button('Поделиться ссылкой', () => shareInvite(invite), {icon: 'envelope'})),
            kit.note(options.telegram?.() ? 'Ссылка откроет стол в Telegram. Код вводят в «Войти по приглашению».'
                : 'Ссылка откроет стол в браузере. Код вводят в «Войти по приглашению».'), openToggle());
    }
    async function issueInvite(button = null) {
        if (!ctx.room || ctx.room.role !== 'owner') return;
        if (button) button.disabled = true;
        try {
            const invite = await request(`/api/guest/rooms/${encodeURIComponent(ctx.room.id)}/invites`, {method: 'POST', body: {expires_in_seconds: 86400, max_uses: 10}});
            createdInvites.set(ctx.room.id, invite); ctx.notice = null;
        } catch (error) { ctx.notice = {text: error.message}; }
        if (alive()) { ctx.fingerprint = ''; render(); }
    }
    async function setOpen(on) {
        try { const room = await request(`/api/guest/rooms/${encodeURIComponent(ctx.room.id)}/open`, {method: 'POST', body: {open: on}, key: uuid()}); ctx.room = {...ctx.room, ...room, open: room?.open ?? on}; }
        catch (error) { ctx.notice = {text: error.message}; }
        if (alive()) render();
    }
    async function copyText(text, done) {
        try { await globalThis.navigator.clipboard.writeText(text); ctx.notice = {text: done, tone: 'warn', icon: 'check'}; }
        catch { ctx.notice = {text: `Скопируй вручную: ${text}`}; }
        render();
    }
    async function shareInvite(invite) {
        const tg = options.telegram?.();
        const text = `Садись за стол «${ctx.room.title || QUICK_ROOM}»: быстрая партия в Ночном городе.${invite.short_code ? ` Код: ${invite.short_code}` : ''}`;
        const url = (tg?.initData && invite.telegram_url) || invite.web_url || invite.telegram_url;
        if (tg?.initData && tg.openTelegramLink && url) {
            try { tg.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`); return; } catch { /* fall back */ }
        }
        if (globalThis.navigator?.share && url) {
            try { await globalThis.navigator.share({title: 'Ночной город', text, url}); return; } catch (error) { if (error?.name === 'AbortError') return; }
        }
        await copyText(url ? `${text}\n${url}` : text, 'Ссылка скопирована — отправь её друзьям.');
    }
    function confirmLeave(lobby, what = 'room') {
        ctx.notice = null;
        const seated = what === 'seat';
        const inGame = !seated && lobby?.joined && ['night', 'day', 'voting'].includes(lobby.status) && me(lobby)?.alive !== false;
        const leave = kit.button(seated ? 'Покинуть стол' : 'Покинуть комнату', async () => {
            leave.disabled = true;
            if (seated) { ctx.leaveConfirm = null; await command('/lobby/unseat', {}, 'Уход из-за стола', leave); return; }
            try {
                await request(`/api/guest/rooms/${encodeURIComponent(ctx.room.id)}/leave`, {method: 'POST', body: {membership_version: ctx.room.membership_version}});
                if (alive()) showEntry({text: gm('Ты вышел из комнаты.', 'Ты вышла из комнаты.', 'Комната покинута.') + ' Вернуться можно по новому приглашению.', icon: 'door'});
            } catch (error) { ctx.leaveConfirm = null; ctx.notice = {text: error.message}; render(); }
        }, {kind: 'danger'});
        ctx.leaveConfirm = kit.alert({icon: 'door', title: seated ? 'Покинуть стол?' : 'Покинуть комнату?',
            text: seated ? 'Место освободится. Сесть снова можно, пока партия не началась.'
                : inGame ? 'Идёт партия: твой герой выбудет из партии. Вернуться в комнату можно только по новому приглашению.'
                    : 'Вернуться в комнату можно только по новому приглашению.',
            actions: [kit.button('Остаться', () => { ctx.leaveConfirm = null; render(); }), leave]});
        render();
    }
    /* ---------- the story (world) of the room: the host chooses before the night, everybody sees it ---------- */
    const canPickWorld = lobby => Boolean(ctx.room && lobby?.is_host && lobby.status === 'lobby');
    /** Name of a world from the index or from the applied pack (null when neither is known). */
    function worldTitle(id) { return kit.worldEntry(id)?.title || (kit.pack?.id === id ? kit.pack.title : null) || null; }
    function storyPanel(lobby) {
        if (!ctx.room) return null;                      // a Telegram group table plays the default story
        const id = lobby.world || DEFAULT_WORLD;
        const entry = kit.worldEntry(id), pack = kit.pack?.id === id ? kit.pack : null;
        const title = entry?.title || pack?.title;
        if (!title) return null;                         // neither the index nor the pack is known: no panel, the table still works
        const thumb = entry ? kit.thumbUrl(entry) : packUrl(pack.thumb);
        const era = entry?.era ?? pack?.era ?? '';
        const change = canPickWorld(lobby) ? kit.button('Сменить', () => openWorldPicker(), {kind: 'text', compact: true, crumb: 'nc-world'}) : null;
        const copy = put(el('div'), put(el('strong'), title, kit.worldAge(id, lobby.world_age) >= 16 ? ageBadge(kit.worldAge(id, lobby.world_age)) : null), el('span', null, [era, change ? null : lobby.status === 'lobby' ? 'выбирает ведущий' : null].filter(Boolean).join(' · ')));
        const node = put(el('div', `nc-story${thumb ? '' : ' nothumb'}`), thumb ? Object.assign(el('img'), {src: thumb, alt: ''}) : null, copy, change);
        return kit.panel({icon: 'story', title: 'Сюжет'}, node);
    }
    function loadWorldIndex() {
        ctx.worldIndex = undefined;
        kit.worldIndex().then(index => { if (!alive()) return; ctx.worldIndex = index; if (ctx.overlay === 'world') render(); });
    }
    function openWorldPicker() {
        ctx.worldPick = null; ctx.worldScroll = true;      // the first render brings the chosen story into view
        showOverlay('world');
        loadWorldIndex();
    }
    function renderWorldPicker(lobby) {
        const now = lobby.world || DEFAULT_WORLD, picked = ctx.worldPick || now, index = ctx.worldIndex;
        let content;
        if (index === undefined) content = kit.note('Загружаем сюжеты…', 'nc-note nc-loading');
        else if (!index) content = [kit.note('Список сюжетов не загрузился. Стол работает как раньше.', 'nc-note error'), kit.row(kit.button('Повторить', () => { loadWorldIndex(); render(); }, {compact: true}))];
        else content = put(el('div', 'nc-worlds'), index.worlds.map(world => {
            const on = world.id === picked, current = world.id === now;
            // The choice reads without colour: a thick rim, a filled tick and the word «выбран» / «сейчас за столом».
            const button = attr(el('button', `nc-world${current ? ' current' : ''}`), {'aria-pressed': String(on)}); button.type = 'button';
            button.dataset.world = world.id;
            const thumb = kit.thumbUrl(world);
            const state = on ? el('span', 'w-state', current ? 'сейчас' : 'выбран') : current ? el('span', 'w-state now', 'сейчас') : null;
            put(button, put(el('span', 'w-pic'), thumb ? Object.assign(el('img'), {src: thumb, alt: ''}) : null,
                world.default ? el('span', 'w-tag', 'тестовая партия') : null, on ? withClass(kit.icon('check'), 'tick') : null),
                put(el('span', 'w-copy'), put(el('span', 'w-name'), world.title, kit.worldAge(world.id, world.age) >= 16 ? ageBadge(kit.worldAge(world.id, world.age)) : null),
                    world.era ? el('span', 'w-era', world.era) : null, state));
            if (world.accent) setVar(button, '--w-accent', world.accent);
            button.addEventListener('click', () => { ctx.worldPick = world.id; render(); });
            return button;
        }));
        const pickedTitle = index ? index.worlds.find(world => world.id === picked)?.title : null;
        const adult = kit.worldAge(picked, index?.worlds.find(world => world.id === picked)?.age) >= 18;
        const choose = button => command('/world', {world: picked, expected_revision: lobby.revision, ...(adult ? {age_ok: true} : {})}, 'Смена сюжета', button,
            {room: true, onAccepted: () => { ctx.room = {...ctx.room, world: picked}; ctx.worldPick = null; dropOverlay(); }});
        const confirm = kit.button(pickedTitle && picked !== now ? `Выбрать: ${pickedTitle}` : 'Выбрать', event => { if (adult && !age18Known()) askAge18(() => choose(null), picked); else choose(event.currentTarget); },
            {kind: 'primary', disabled: !index || picked === now || ctx.net});
        frame({eyebrow: 'Быстрая партия · Сюжет', title: tableTitle(), scene: {slot: 'cover'}, net: ctx.net, main: [
            put(el('div', 'nc-span nc-col'), kit.panel({icon: 'story', title: 'Сюжет комнаты', count: index ? `${index.worlds.length} миров` : ''},
                kit.note('Сюжет меняет вид стола: места, портреты, карты и цвет. Правила партии те же. Менять можно до начала партии.'), content))],
            dock: kit.dock({layout: 'row', hint: picked === now ? 'Выбери другой сюжет — его увидят все за столом' : 'Сюжет увидят все за столом', buttons: [kit.button('Назад', closeOverlay), confirm]})});
        if (index && ctx.worldScroll) {
            ctx.worldScroll = false;
            const chosen = host.querySelector?.(`.nc-world[data-world="${picked}"]`);
            const dockTop = host.querySelector?.('.nc-dock')?.getBoundingClientRect?.().top ?? globalThis.innerHeight;
            try { if (chosen && chosen.getBoundingClientRect().bottom > dockTop - 8) chosen.scrollIntoView({block: 'center'}); } catch { /* old engines */ }
        }
    }
    function lobbySeats(lobby) {
        const remover = ctx.room && lobby.is_host && lobby.status === 'lobby';
        const removeButton = (ref, name) => kit.button('Убрать', () => confirmRemove(lobby, ref, name), {kind: 'danger', compact: true});
        const seats = lobby.players.map(player => ({name: player.name, portrait: portraitOf(player), me: player.is_me,
            sub: [player.is_me ? 'ты' : null, player.is_me && lobby.is_host ? 'ведущий' : null].filter(Boolean).join(' · '),
            end: [player.ready ? kit.tag('готов', {tone: 'ok', icon: 'check'}) : kit.tag('думает', {icon: 'hourglass'}),
                player.is_me && ctx.room && lobby.status === 'lobby' ? kit.button('Портрет', () => showOverlay('portrait'), {kind: 'text', compact: true}) : null,
                remover && !player.is_me ? removeButton(player.seat, player.name) : null]}));
        const waiting = (lobby.waiting || []).map((item, index) => ({name: item.name, portrait: item.portrait ?? kit.PORTRAITS - (index % kit.PORTRAITS), out: false,
            sub: item.is_me ? 'ты · ждёшь следующую партию' : 'ждёт следующую партию',
            end: [kit.tag('в очереди', {icon: 'hourglass'}), ctx.room && lobby.is_host && !item.is_me ? removeButton(item.ref, item.name) : null]}));
        return kit.seats([...seats, ...waiting]);
    }
    function confirmRemove(lobby, ref, name) {
        ctx.leaveConfirm = kit.alert({icon: 'door', title: `Убрать ${name} из-за стола?`, text: 'Вернуться в эту комнату можно будет только по новому приглашению.',
            actions: [kit.button('Оставить', () => { ctx.leaveConfirm = null; render(); }),
                kit.button('Убрать', event => { ctx.leaveConfirm = null; command('/lobby/remove', {target: ref, expected_revision: lobby.revision}, 'Убрать игрока', event.currentTarget); }, {kind: 'danger'})]});
        render();
    }
    function renderPortrait(lobby) {
        const mine = me(lobby);
        const taken = lobby.players.filter(player => !player.is_me).map(player => player.portrait).filter(Number.isFinite);
        frame({eyebrow: 'Быстрая партия · Комната', title: tableTitle(), scene: {slot: 'lobby', time: 'evening'}, net: ctx.net, main: [
            put(el('div', 'nc-span nc-col'), kit.panel({icon: 'people', title: 'Твой портрет за столом', count: 'видят все'},
                kit.note('Портрет — только лицо за столом: роль он не выдаёт. Занятые другими недоступны.'),
                kit.portraits({count: Math.min(Number(lobby.portrait_count) || kit.PORTRAITS, kit.PORTRAITS), selected: mine?.portrait ?? null, taken, disabled: ctx.net,
                    onSelect: n => command('/lobby/portrait', {expected_revision: lobby.revision, portrait: n}, 'Портрет')})))],
            dock: kit.dock({buttons: [kit.button('Готово', closeOverlay, {kind: 'primary'})]})});
    }
    function renderLobby(lobby) {
        const ready = Number.isFinite(lobby.ready_count) ? lobby.ready_count : lobby.players.filter(player => player.ready).length, total = lobby.players.length;
        const mine = me(lobby), joined = lobby.joined, playing = lobby.status !== 'lobby';
        const min = Number(lobby.min_players) || 4, allReady = lobby.start_requires_all_ready !== false;
        const title = playing ? 'Партия уже идёт' : lobby.is_host ? `Готовы ${ready} из ${total}` : 'Ждём готовности';
        const startRule = allReady ? `Начать можно, когда за столом от ${min} и все отметили готовность.`
            : `Начать можно, когда готовы хотя бы ${min}. Кто не успел — сядет в следующую партию.`;
        const text = playing ? (lobby.is_waiting ? 'Ты в очереди: сядешь за стол в следующей партии.' : 'Сесть можно, когда начнётся следующая партия.')
            : lobby.is_host ? (lobby.can_start ? (ready < total ? `Готовых хватает — можно начинать. Не готовые (${total - ready}) сыграют в следующей партии.` : 'Все готовы — можно начинать ночь.') : startRule)
                : joined ? 'Отметь готовность, когда сможешь играть ~20 минут. Начнёт ведущий.' : 'Сядь за стол, чтобы играть в следующей партии.';
        const left = put(el('div', 'nc-col'), storyPanel(lobby), invitePanel(),
            kit.panel({icon: 'people', title: 'За столом', count: `${total} из 12 · готовы ${ready}`}, lobbySeats(lobby)));
        const right = put(el('div', 'nc-col'), joined ? chatPanel(lobby, null) : null);
        let dock;
        if (playing) dock = !ctx.room || joined ? null
            : lobby.is_waiting ? kit.dock({hint: 'Ты в очереди на следующую партию', buttons: [kit.button('Не ждать', event => command('/lobby/unseat', {}, 'Выход из очереди', event.currentTarget))]})
                : kit.dock({hint: 'Сядешь за стол, когда начнётся новая партия', buttons: [kit.button('Ждать следующую', event => command('/lobby/wait', {}, 'Место в следующей партии', event.currentTarget), {kind: 'primary', icon: 'hourglass'})]});
        else if (!joined) dock = kit.dock({buttons: [kit.button('Сесть за стол', event => command('/lobby/join', {}, 'Место за столом', event.currentTarget), {kind: 'primary', icon: 'table'})]});
        else {
            const readyButton = kit.button(mine?.ready ? gm('Я не готов', 'Я не готова', 'Снять готовность') : gm('Я готов', 'Я готова', 'Отметить готовность'),
                event => command('/lobby/ready', {ready: !mine?.ready, expected_revision: lobby.revision}, 'Готовность', event.currentTarget),
                {kind: lobby.is_host || mine?.ready ? 'secondary' : 'primary', icon: mine?.ready ? null : 'check'});
            dock = lobby.is_host
                ? kit.dock({layout: 'row', hint: lobby.can_start ? 'Роли раздаст приложение — каждому тайно'
                    : !mine?.ready ? 'Отметь и свою готовность — без неё начать нельзя' : `Нужно от ${min} готовых игроков`,
                    buttons: [readyButton, kit.button('Начать ночь', event => command('/lobby/start', {expected_revision: lobby.revision}, 'Начало ночи', event.currentTarget), {kind: 'primary', disabled: !lobby.can_start})]})
                : kit.dock({hint: ctx.room?.role === 'owner' ? '' : 'Начнёт ведущий, когда все будут готовы', buttons: [readyButton]});
        }
        frame({eyebrow: 'Быстрая партия · Комната', title: tableTitle(), scene: {slot: 'lobby', time: 'evening'}, net: ctx.net, dock, main: [
            kit.scene({slot: 'lobby', time: 'evening', eyebrow: playing ? 'Идёт партия' : 'Собираем стол', title, text,
                body: kit.track({total: 12, taken: total, ready, label: `${total} из 12 мест занято, ${ready} готовы`})}),
            left, right]});
    }
    function renderRoleBack(lobby) {
        menu(tableMenu(lobby));
        const turn = () => { seenRole.add(`${tableKey()}:${lobby.phase_revision}`); showOverlay('role'); };
        frame({eyebrow: `Быстрая партия · Ночь ${lobby.round}`, title: tableTitle(), clock: clockFor(lobby)?.clock, scene: {slot: 'night', time: 'night'}, net: ctx.net,
            main: [put(el('div', 'nc-span nc-col nc-reveal'), el('span', 'nc-eyebrow', `Роли розданы · ночь ${lobby.round}`), kit.roleCard({face: false, onOpen: turn}),
                kit.secret('Роль увидишь только ты. Убедись, что экран никто не видит.'))],
            dock: kit.dock({buttons: [kit.button('Открыть свою роль', turn, {kind: 'primary', crumb: 'nc-role-open'})]})});
    }
    function renderRoleFace(role) {
        const info = ROLES[role.role] || ROLES.citizen, lobby = ctx.data.lobby;
        seenRole.add(`${tableKey()}:${lobby.phase_revision}`);
        const team = role.teammates?.length ? kit.note(['Напарники: ', ...role.teammates.flatMap((mate, i) => [i ? ', ' : '', {b: mate.name}])]) : null;
        frame({eyebrow: `Быстрая партия · ${lobby.status === 'night' ? 'Ночь' : 'День'} ${lobby.round || 1}`, title: tableTitle(), clock: clockFor(lobby)?.clock,
            scene: {slot: 'night', time: 'night'}, net: ctx.net,
            main: [put(el('div', 'nc-span nc-role-pair'), kit.roleCard({face: true, title: info.title, side: info.side, faction: info.faction, onClose: closeOverlay}),
                kit.panel({}, kit.note(info.about, 'nc-lead'), team, kit.abilities(info.rows.map(([icon, term, text]) => ({icon, term, text}))), kit.secret('Не показывай экран соседям')))],
            dock: kit.dock({hint: `Карточку можно открыть снова: «${info.you} · Показать»`, buttons: [kit.button(lobby.status === 'night' ? 'Понятно, к ночи' : 'Понятно', closeOverlay, {kind: 'primary'})]})});
    }
    function renderRules() {
        frame({eyebrow: 'Быстрая партия · Правила', title: 'Правила партии', scene: {slot: 'vote'}, main: [
            kit.scene({slot: 'vote', size: 'short', eyebrow: 'Правила', title: 'Как идёт партия', text: 'Короткая партия: ночь, день, голосование — пока одна из сторон не победит.'}),
            put(el('div', 'nc-col'), kit.panel({icon: 'papers', title: 'Ход партии'}, kit.abilities(RULES.map(([icon, term, text]) => ({icon, term, text}))))),
            put(el('div', 'nc-col'), kit.panel({icon: 'seal', title: 'Роли'}, kit.abilities(Object.values(ROLES).map(info => ({icon: info.icon, term: info.title, text: info.about}))))),
        ], dock: kit.dock({buttons: [kit.button('Понятно', closeOverlay, {kind: 'primary'})]})});
    }
    function targetPicker(lobby, role, {verb, voting = false}) {
        const pickKey = `${tableKey()}:${lobby.phase_revision}`;
        const done = voting ? role.voted : role.acted;
        const selected = pickedTargets.get(pickKey) || null;
        const check = role.investigation;
        const items = (role.targets || []).map(target => {
            const player = lobby.players.find(item => item.seat === target.seat) || {seat: target.seat};
            const sub = voting && typeof player.voted === 'boolean' ? (player.voted ? 'голос сдан' : 'думает')
                : check && check.seat === target.seat ? {cls: check.is_mafia ? 'mark-team' : 'mark-check', text: check.is_mafia ? 'мафия' : 'не мафия'} : null;
            return {id: target.seat, name: target.name, portrait: portraitOf(player), sub};
        });
        const picker = kit.picker({items, selected, disabled: done || ctx.net, label: verb, onSelect: seat => { if (seat) pickedTargets.set(pickKey, seat); else pickedTargets.delete(pickKey); render(); }});
        const chosen = items.find(item => item.id === selected);
        const confirm = done ? null : kit.button(chosen ? `${verb.button}: ${chosen.name}` : verb.empty, async event => {
            await command(voting ? '/vote' : '/action', {target: chosen.id, expected_revision: lobby.phase_revision}, voting ? `Голос против: ${chosen.name}` : 'Ночной ход',
                event.currentTarget, {onAccepted: () => { confirmedTargets.set(pickKey, chosen.name); pickedTargets.delete(pickKey); }});
        }, {kind: 'primary', disabled: !chosen || ctx.net});
        if (ctx.net && !done) confirm.replaceChildren(textNode('Ждём связь…'));
        return {picker, confirm};
    }
    function hostAdvance(lobby, label, hint) {
        return lobby.is_host && lobby.can_advance ? {button: kit.button(label, event => command('/advance', {expected_revision: lobby.revision}, label, event.currentTarget), {icon: 'scales'}), hint} : null;
    }
    function lostCommandAlert() {
        const lost = pendingCommands.get(tableKey());
        return lost && ctx.net ? kit.alert({icon: 'hourglass', title: `${lost.label} — ответ не дошёл`,
            text: 'Связь пропала во время отправки. Когда она вернётся, проверим — второй раз не засчитается.',
            actions: [kit.button('Проверить сейчас', () => refresh(true), {compact: true})]}) : null;
    }
    function renderNight(lobby, role) {
        const timer = clockFor(lobby), info = ROLES[role?.role] || ROLES.citizen;
        const key = `${tableKey()}:${lobby.phase_revision}`, chosen = confirmedTargets.get(key);
        const steps = kit.steps(PHASES, 'night');
        let main, dock = null;
        if (role?.role === 'citizen' || !role) {
            main = [kit.scene({slot: 'night', time: 'night', eyebrow: `Ночь ${lobby.round}`, title: 'Город спит', text: 'У мирных ночью хода нет. Утром — обсуждение и голосование.', steps, bar: timer?.bar}),
                put(el('div', 'nc-col'), role ? badge(lobby, role, 'твоё оружие — обсуждение и голос') : null,
                    kit.panel({icon: 'eye', title: 'Пока город спит'}, kit.note('Вспомни, кто вчера голосовал против кого и кто молчал. Экран сам перейдёт к утру.', 'nc-muted'), kit.closed('lock', 'Обсуждение откроется днём')))];
        } else if (role.acted) {
            const line = {mafia: 'цель — по большинству голосов мафии', detective: 'проверяешь одного игрока за ночь', doctor: 'защищаешь одного игрока за ночь'}[role.role];
            const done = chosen ? {mafia: `Твой выбор этой ночью — ${chosen}`, detective: `Этой ночью ты проверяешь: ${chosen}`, doctor: `Этой ночью ты защищаешь: ${chosen}`}[role.role] : 'Твой ход принят';
            const tally = Number.isFinite(lobby.night_acted) && Number.isFinite(lobby.night_needed)
                ? kit.panel({icon: 'hourglass', title: 'Ночные роли', count: `сделали ход ${lobby.night_acted} из ${lobby.night_needed}`},
                    kit.track({total: lobby.night_needed, taken: lobby.night_needed, ready: lobby.night_acted}), kit.note('Кто именно ещё думает — тайна.')) : null;
            main = [kit.scene({slot: 'night', time: 'night', eyebrow: `Ночь ${lobby.round}`, title: 'Твой ход сделан',
                    text: timer ? `Утро наступит, когда все ночные роли сделают ход, или через ${clockText(timer.remaining())}.` : 'Утро наступит, когда все ночные роли сделают ход.', steps, bar: timer?.bar}),
                put(el('div', 'nc-col'), badge(lobby, role, line), kit.alert({icon: 'check', title: done, text: role.role === 'detective' ? 'Ответ придёт утром — только тебе.' : 'Выбор не меняется до утра.'}), tally)];
        } else {
            const verbs = {mafia: {title: 'Кого убрать из игры этой ночью?', button: 'Выбрать', empty: 'Выбери цель'},
                detective: {title: 'Кого проверить?', button: 'Проверить', empty: 'Выбери, кого проверить'},
                doctor: {title: 'Кого защитить этой ночью?', button: 'Защитить', empty: 'Выбери, кого защитить'}}[role.role];
            const {picker, confirm} = targetPicker(lobby, role, {verb: verbs});
            const team = role.role === 'mafia' && role.teammates?.length ? put(el('div', 'nc-team'), kit.avatar({portrait: portraitOf(lobby.players.find(p => p.seat === role.teammates[0].seat) || {}), size: 'sm'}),
                rich([role.teammates.length > 1 ? 'Напарники: ' : 'Напарник: ', ...role.teammates.flatMap((mate, i) => [i ? ', ' : '', {b: mate.name}]),
                    ...(role.teammates[0].target_name ? [' · выбрал ', {b: role.teammates[0].target_name}] : [])])) : null;
            const lead = {mafia: 'Мафия выбирает цель. Доктор и детектив тоже делают ход.', detective: 'Выбери, кого проверить. Ответ придёт утром — только тебе.', doctor: 'Выбери, кого защитить. Если мафия выберет его, он останется в игре.'}[role.role];
            const check = role.role === 'detective' && role.investigation ? kit.alert({icon: 'lens',
                title: [`Проверка ночи ${role.investigation.round}: ${seatName(lobby, role.investigation.seat)} — `, {b: role.investigation.is_mafia ? 'мафия' : 'не мафия'}], text: 'Это знаешь только ты.'}) : null;
            main = [kit.scene({slot: 'night', time: 'night', size: 'short', eyebrow: `Ночь ${lobby.round}`, title: 'Город спит', text: lead, steps, bar: timer?.bar}),
                put(el('div', 'nc-col'), badge(lobby, role, {mafia: 'цель — по большинству голосов мафии', detective: 'проверяешь одного игрока за ночь', doctor: 'защищаешь одного игрока за ночь'}[role.role]),
                    team, check, lostCommandAlert(), kit.panel({}, el('h2', 'nc-h3', verbs.title), picker,
                        role.role === 'mafia' ? kit.note('Напарников в списке нет. Выбывших — тоже.') : null))];
            dock = kit.dock({hint: 'После подтверждения выбор не меняется', buttons: [confirm]});
        }
        const advance = hostAdvance(lobby, 'Объявить утро', 'Все ночные роли сделали ход');
        if (advance && !dock) dock = kit.dock({hint: advance.hint, buttons: [advance.button]});
        main.push(put(el('div', 'nc-col'), caseLog(lobby)));
        frame({eyebrow: `Быстрая партия · Ночь ${lobby.round}`, title: tableTitle(), clock: timer?.clock, scene: {slot: 'night', time: 'night'}, net: ctx.net, main, dock});
    }
    function nightHeadline(lobby) {
        const last = [...(lobby.history || [])].reverse().find(event => event.type === 'night_result' && event.round === lobby.round);
        if (!last) return {title: 'Город просыпается', text: 'Обсудите, кого подозреваете.'};
        if (last.eliminated) return {title: `${last.eliminated_name || seatName(lobby, last.eliminated)} выбывает`, text: 'Роль откроется в конце партии. Обсудите, кто мог это сделать.'};
        return last.saved ? {title: 'Все живы', text: 'Доктор спас цель мафии. Обсудите, кто на кого охотился.'} : {title: 'Ночь прошла тихо', text: 'Никто не выбыл. Обсудите, кого подозреваете.'};
    }
    function seatsAtTable(lobby) {
        const alive = lobby.players.filter(player => player.alive !== false), out = lobby.players.filter(player => player.alive === false);
        const history = lobby.history || [];
        const when = seat => { const event = history.find(item => item.eliminated === seat); return event ? (event.type === 'night_result' ? `вне игры · ночь ${event.round}` : `вне игры · голосование дня ${event.round}`) : 'вне игры'; };
        return kit.panel({icon: 'people', title: 'За столом', count: `в игре ${alive.length} из ${lobby.players.length}`},
            kit.seats([...alive.map(player => ({name: player.name, portrait: portraitOf(player), me: player.is_me, sub: player.is_me ? 'ты' : ''})),
                ...out.map(player => ({name: player.name, portrait: portraitOf(player), out: true, sub: when(player.seat)}))]));
    }
    function renderDay(lobby, role) {
        const timer = clockFor(lobby), head = nightHeadline(lobby);
        const advance = hostAdvance(lobby, 'Открыть голосование сейчас', 'Ты ведущий: можно не ждать, если все договорились');
        frame({eyebrow: `Быстрая партия · День ${lobby.round}`, title: tableTitle(), clock: timer?.clock, scene: {slot: 'day', time: 'morning'}, net: ctx.net,
            main: [kit.scene({slot: 'day', time: 'morning', eyebrow: `Утро после ночи ${lobby.round}`, title: head.title, text: head.text, steps: kit.steps(PHASES, 'day'), bar: timer?.bar}),
                put(el('div', 'nc-col'), role ? badge(lobby, role, investigationLine(lobby, role) || {mafia: 'не выдай себя', doctor: 'защищаешь одного игрока за ночь', citizen: 'твоё оружие — обсуждение и голос'}[role.role] || '') : null,
                    lostCommandAlert(), chatPanel(lobby, role)),
                put(el('div', 'nc-col'), seatsAtTable(lobby), caseLog(lobby))],
            dock: advance ? kit.dock({hint: advance.hint, buttons: [advance.button]}) : null});
    }
    function renderVote(lobby, role) {
        const timer = clockFor(lobby);
        const {picker, confirm} = targetPicker(lobby, role || {targets: []}, {verb: {button: 'Голосовать против', empty: 'Выбери, против кого'}, voting: true});
        const cast = Number.isFinite(lobby.votes_cast) ? `сдали ${lobby.votes_cast} из ${lobby.votes_needed}` : '';
        const advance = hostAdvance(lobby, 'Подвести итоги', 'Все голоса сданы');
        const voted = role?.voted;
        const chosen = confirmedTargets.get(`${tableKey()}:${lobby.phase_revision}`);
        frame({eyebrow: `Быстрая партия · День ${lobby.round}`, title: tableTitle(), clock: timer?.clock, scene: {slot: 'vote'}, net: ctx.net,
            main: [kit.scene({slot: 'vote', size: 'short', eyebrow: `Голосование · день ${lobby.round}`, title: 'Кого вывести из игры?',
                    text: 'Голос тайный. Выбывает тот, у кого больше всех голосов; при ничьей никто.', steps: kit.steps(PHASES, 'voting'), bar: timer?.bar}),
                put(el('div', 'nc-col'), lostCommandAlert(), voted ? kit.alert({icon: 'check', title: chosen ? `Твой голос — против: ${chosen}` : 'Голос принят', text: 'Ждём остальных. Голос нельзя изменить.'}) : null,
                    kit.panel({icon: 'scales', title: 'Твой голос', count: cast}, picker, kit.note('Видно только, сдан ли голос, — не за кого.'))),
                put(el('div', 'nc-col'), caseLog(lobby))],
            dock: !voted && confirm ? kit.dock({hint: 'Голос нельзя изменить', buttons: [confirm]}) : advance ? kit.dock({hint: advance.hint, buttons: [advance.button]}) : null});
    }
    function renderOut(lobby, role) {
        const timer = clockFor(lobby), info = ROLES[role.role] || ROLES.citizen;
        const event = (lobby.history || []).find(item => item.eliminated === role.seat);
        const how = event ? (event.type === 'night_result' ? `Мафия выбрала тебя ночью ${event.round}.` : `Город вывел тебя днём ${event.round}.`) : '';
        frame({eyebrow: `Быстрая партия · ${lobby.status === 'night' ? 'Ночь' : 'День'} ${lobby.round}`, title: tableTitle(), clock: timer?.clock, scene: {slot: 'out', time: 'evening'}, net: ctx.net,
            main: [kit.scene({slot: 'out', time: 'evening', eyebrow: 'Ты вне игры', title: 'Смотришь партию',
                    text: `${how} Можно следить за ходом партии до финала — роли откроются всем в конце.`.trim(), steps: kit.steps(PHASES, lobby.status), bar: timer?.bar}),
                put(el('div', 'nc-col'), kit.roleBadge({title: info.you, line: 'вне игры · для других роль пока тайна', icon: info.icon, faction: info.faction}), chatPanel(lobby, role, {readOnly: true})),
                put(el('div', 'nc-col'), seatsAtTable(lobby), caseLog(lobby))]});
    }
    function renderFinal(lobby, role) {
        ctx.timer?.stop();
        const town = lobby.winner === 'citizens';
        const abandoned = lobby.abandoned === true;
        const history = lobby.history || [];
        const fate = player => { const event = history.find(item => item.eliminated === player.seat);
            return event ? (event.type === 'night_result' ? `вне игры · ночь ${event.round}` : `вне игры · голосование дня ${event.round}`) : 'в игре до конца'; };
        const ordered = [...lobby.players.filter(player => player.role === 'mafia'), ...lobby.players.filter(player => player.role !== 'mafia')];
        const seats = ordered.map(player => {
            const info = ROLES[player.role] || null;
            return {name: player.name, portrait: portraitOf(player), me: player.is_me, out: player.alive === false,
                sub: [player.is_me ? 'ты' : null, fate(player)].filter(Boolean).join(' · '),
                end: info ? [put(el('span', `nc-role-chip ${info.cls}`), kit.icon(info.icon), info.title)] : []};
        });
        const exit = kit.button('Выйти', () => showEntry(), {icon: 'door'});
        const again = lobby.is_host ? kit.button('Сыграть ещё', event => command('/restart', {expected_revision: lobby.revision}, 'Новая партия', event.currentTarget), {kind: 'primary', icon: 'repeat'}) : null;
        frame({eyebrow: 'Быстрая партия · Партия окончена', title: tableTitle(), scene: {slot: 'finale'}, net: ctx.net,
            main: [kit.scene({slot: 'finale', size: 'tall', eyebrow: `Итог · ${lobby.round || 1} дн.`, title: abandoned ? 'Стол опустел' : town ? 'Город победил' : 'Мафия взяла город',
                    text: abandoned ? 'Несколько раундов подряд никто не играл, партия закрыта без победителя.' : town ? 'Вся мафия выведена из игры.' : 'Мафии за столом стало не меньше, чем мирных.'}),
                put(el('div', 'nc-col'), role ? kit.roleBadge({title: (ROLES[role.role] || ROLES.citizen).you, line: abandoned ? 'партия закрыта без победителя' : (town ? role.role !== 'mafia' : role.role === 'mafia') ? 'твоя сторона победила' : 'твоя сторона проиграла',
                    icon: (ROLES[role.role] || ROLES.citizen).icon, faction: (ROLES[role.role] || ROLES.citizen).faction}) : null,
                    kit.panel({icon: 'seal', title: 'Кто был кем', count: 'роли открыты'}, kit.seats(seats))),
                put(el('div', 'nc-col'), caseLog(lobby))],
            dock: kit.dock({layout: 'row', hint: lobby.is_host ? 'Новая партия тем же столом: роли раздадут заново' : 'Новую партию начинает ведущий', buttons: [exit, again].filter(Boolean)})});
    }

    launch(options.target);
    return {kit, refresh: () => refresh(true), showEntry};
}

NightCity.open = open;
NightCity.close = () => {};
})();
