'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runInNewContext} = require('node:vm');
const source = fs.readFileSync(path.resolve(__dirname, '../../web/mini_client/night-case-ui.js'), 'utf8');
const api = require('../../web/mini_client/night-case-ui.js');
const shellSource = fs.readFileSync(path.resolve(__dirname, '../../web/shell/qw-shell.js'), 'utf8');

test('immutable manifest requires the server pointer, exact canonical hash and known safe files', async () => {
    const crypto = require('node:crypto');
    const hash = value => crypto.createHash('sha256').update(JSON.stringify(sort(value))).digest('hex');
    const sort = value => Array.isArray(value) ? value.map(sort) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sort(value[key])])) : value;
    const manifest = {schema: 'nc-assets/2', world: 'manor_lake', files: {'assets/library_day.webp': 'a'.repeat(64), 'assets/library_night.webp': 'b'.repeat(64)}, assets: {
        manor_loc_library: {url: 'assets/library_day.webp', alt: 'Библиотека', variants: {night: 'assets/library_night.webp', day: 'https://foreign.invalid/image.webp'}},
        unsafe: {url: 'assets/unknown.webp'}, traversal: {url: '../secret.webp'}, query: {url: 'assets/library_day.webp?secret'},
    }};
    const digest = hash(manifest), binding = {manifest_sha256: digest, manifest_url: `/app/night/packs/${digest}/assets.json`};
    const parsed = await api.verifiedManifest(manifest, 'manor_lake', binding);
    assert.equal(parsed.size, 1);
    assert.equal(parsed.get('manor_loc_library').variants.night, `/app/night/packs/${digest}/assets/library_night.webp`);
    assert.equal(parsed.get('manor_loc_library').variants.day, undefined);
    assert.equal((await api.verifiedManifest({...manifest, world: 'changed'}, 'manor_lake', binding)).size, 0);
    assert.equal(api.assetManifest(manifest, 'another_world', binding).size, 0);
    for (const pointer of ['/app/night/worlds/manor_lake/assets.json', binding.manifest_url + '?q=1', binding.manifest_url.replace('/packs/', '/packs/%2e%2e/'), 'https://else.invalid/assets.json']) {
        assert.equal(api.artPointer({...binding, manifest_url: pointer}), null);
    }
    const unsafeFile = {...manifest, files: {'assets/%2fsecret.webp': 'a'.repeat(64)}};
    assert.equal(api.assetManifest(unsafeFile, 'manor_lake', binding).size, 0);
});

test('an uncertain write retries the identical command instead of generating another action', async () => {
    const calls = []; let fail = true;
    const outbox = api.createOutbox(async (url, body) => { calls.push({url, body: structuredClone(body)}); if (fail) { const error = new Error(); error.network = true; throw error; } return {receipt: {accepted: true}}; });
    const original = {command_id: 'stable-command', kind: 'act', params: {action_id: 'inspect'}};
    await assert.rejects(outbox.send('/commands', original));
    original.params.action_id = 'changed-after-send';
    assert.equal(outbox.pending.body.params.action_id, 'inspect');
    await assert.rejects(outbox.send('/commands', {command_id: 'new-command'}), /pending_write/);
    fail = false; await outbox.retry();
    assert.deepEqual(calls[0], calls[1]); assert.equal(outbox.pending, null);
});

test('a definitive conflict closes the attempt and never silently rebuilds fences', async () => {
    const outbox = api.createOutbox(async () => { const error = new Error(); error.status = 409; throw error; });
    await assert.rejects(outbox.send('/commands', {command_id: 'original'}));
    assert.equal(outbox.pending, null);
    const view = {public: {clock: {window_idx: 3, window_seq: 9, timer_seq: 'PRIVATE'}}, self: {actor_seq: 7, account_id: 'PRIVATE'}};
    assert.deepEqual(api.envelope(view, 'seen', {}, 'stable-command'), {command_id: 'stable-command', kind: 'seen', params: {}, window_idx: 3, window_seq: 9, actor_seq: 7});
    const selected = api.playerView({...view, sealed: 'PRIVATE', self: {...view.self, unknown_private: 'PRIVATE', receipts: [{result_ref: 'PRIVATE'}]}});
    assert.equal(selected.self.unknown_private, undefined);
    assert.equal(selected.self.receipts, undefined);
    assert.equal(selected.sealed, undefined);
});

const {Node, find, settle, shellPrefs, controller, calendar, VIEWER} = require('./night_case_harness.cjs');

test('shared shell timezone is account-scoped, formats personal dates and stays out of device preferences', () => {
    const shell = shellPrefs(), prefs = shell.prefs;
    prefs.applyAccount({timezone: 'Asia/Tokyo'});
    assert.equal(prefs.resolvedTimezone(), 'Asia/Tokyo');
    assert.equal(prefs.formatDate('2026-11-24T10:00:00Z', 'en', {hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}), '19:00');
    shell.QW.configure({identity: 'guest'});
    prefs.applyAccount({timezone: 'America/Argentina/Buenos_Aires'});
    shell.QW.configure({identity: 'telegram'});
    assert.equal(prefs.resolvedTimezone(), prefs.deviceTimezone(), 'switching profiles clears the previous account zone');
    prefs.applyAccount({timezone: 'Asia/Tokyo'});
    prefs.setTheme('dark');
    assert.deepEqual(JSON.parse(shell.saved.value), {haptics: true, theme: 'dark', contrast: false});
});


test('Case entry is the game root: no Mafia, no single-case hero, companies and invitation', async () => {
    let opened = 0;
    const fixture = controller(view(), url => url === '/api/guest/rooms' ? {items: []} : undefined,
        {target: null, bootstrap: {enabled: true, viewer_account_id: VIEWER, capabilities: {legacy_mafia: true}}, openLegacy: () => opened++});
    await settle();
    const textOf = node => [node.textContent || '', ...(node.children || []).map(textOf)].join(' ');
    const all = textOf(fixture.host);
    assert.ok(!find(fixture.host, node => node.tagName === 'button' && node.textContent === 'Классическая Мафия'));
    assert.doesNotMatch(all, /Хозяин исчез|Твои комнаты/);
    for (const label of ['Твои компании', 'Новое дело', 'Войти по приглашению']) assert.match(all, new RegExp(label));
    assert.equal(opened, 0);
    assert.doesNotMatch(all, /Быстрая партия/, 'no quick game unless the app offers it');
    fixture.handle.close();
    assert.equal(fixture.intervals.size, 0);
});

test('Case entry offers «Быстрая партия» beside the case: one button, the case stays the main action (В14)', async () => {
    let quick = 0;
    const fixture = controller(view(), url => url === '/api/guest/rooms' ? {items: []} : undefined,
        {target: null, bootstrap: {enabled: true, viewer_account_id: VIEWER}, quick: () => quick++});
    await settle();
    const textOf = node => [node.textContent || '', ...(node.children || []).map(textOf)].join(' ');
    assert.match(textOf(fixture.host), /Быстрая партия/);
    assert.doesNotMatch(textOf(fixture.host), /побаловаться/);
    const gather = find(fixture.host, node => node.tagName === 'button' && node.textContent === 'Собрать стол');
    assert.ok(gather);
    assert.doesNotMatch(gather.className, /primary/, 'the primary action of the entry is «Новое дело»');
    await gather.click(); await settle();
    assert.equal(quick, 1);
    fixture.handle.close();
});

test('a company with a quick-game table is listed as such, not «свободна»', async () => {
    const fixture = controller(view(), url => url === '/api/guest/rooms' ? {items: [{id: 'q', title: 'Быстрая партия', role: 'owner', game: 'mafia'}, {id: 'f', title: 'Пятничная', role: 'owner', game: null}]}
        : url === '/api/night-case/mine' ? {items: []} : undefined, {target: null, bootstrap: {enabled: true, viewer_account_id: VIEWER}});
    await settle();
    const textOf = node => [node.textContent || '', ...(node.children || []).map(textOf)].join(' ');
    const all = textOf(fixture.host);
    assert.match(all, /1 человек · идёт быстрая партия/);
    assert.match(all, /1 человек · свободна/);
    const opened = [];
    fixture.handle.close();
    const again = controller(view(), url => url === '/api/guest/rooms' ? {items: [{id: 'q', title: 'Быстрая партия', role: 'owner', game: 'mafia'}]}
        : url === '/api/night-case/mine' ? {items: []} : undefined, {target: null, bootstrap: {enabled: true, viewer_account_id: VIEWER}, quick: room => opened.push(room.id)});
    await settle();
    await find(again.host, node => node.tagName === 'button' && node.textContent === 'Открыть').click(); await settle();
    assert.deepEqual(opened, ['q'], '«Открыть» leads to the quick-game table of that company');
    again.handle.close();
});

test('a company is one step below the root: Back returns to the company list', async () => {
    const stack = [];
    const nav = {push(entry) { if (!stack.some(item => item.id === entry.id)) stack.push(entry); }, pop(id) { const i = stack.findIndex(item => item.id === id); if (i >= 0) stack.splice(i); }};
    const fixture = controller(view(), url => url === '/api/guest/rooms' ? {items: [{id: 'room', title: 'Пятничная компания'}]} : undefined, {nav});
    await settle();
    assert.deepEqual(stack.map(item => item.id), ['night-case-room']);
    assert.equal(stack[0].onBack(), true);
    await settle();
    assert.deepEqual(stack.map(item => item.id), []);
    assert.ok(fixture.calls.some(call => call.url === '/api/guest/rooms'));
    const row = find(fixture.host, node => node.tagName === 'li' && node.textContent.includes('Пятничная компания'));
    assert.ok(row && find(row, node => node.tagName === 'button' && node.textContent === 'Открыть'));
    fixture.handle.close();
});

// The owner's company without a case: «Новое дело» → the world → the case card with the zone (mockups 2–3).
async function openCaseCard(fixture) {
    await settle();
    await find(fixture.host, node => node.tagName === 'button' && node.textContent === 'Новое дело').click(); await settle();
    await find(fixture.host, node => node.tagName === 'button' && /^Дальше: /.test(node.textContent)).click(); await settle();
}

test('the host picks how often new actions come; the server gets the pace, and an older server without paces is not sent one', async () => {
    const paces = [{id: 'calm', slots: ['09:00', '19:00']}, {id: 'steady', slots: ['09:00', '13:00', '19:00']}, {id: 'brisk', slots: ['09:00', '13:00', '17:00', '21:00']}];
    const open = async more => {
        const bootstrap = {enabled: true, viewer_account_id: VIEWER, cases: [{id: 'manor_lake_missing', version: 1, title: 'Усадьба', timezones: ['UTC'], ...more}]};
        const fixture = controller(view(), url => url.endsWith('/night-case/current') ? {game_id: null} : undefined, {target: {roomId: 'room'}, bootstrap});
        await openCaseCard(fixture); return fixture;
    };
    const sent = async fixture => { await button(fixture.host, 'Начать сбор').click(); await settle(); return fixture.calls.find(call => call.url.endsWith('/lobby')).body.params; };
    const row = (fixture, name) => find(fixture.host, node => node.tagName === 'button' && node.textContent.includes(name));
    let fixture = await open({paces});
    assert.equal(row(fixture, 'Утром, днём и вечером').attrs['aria-pressed'], 'true', 'three times a day to begin with');
    assert.match(row(fixture, 'Утром, днём и вечером').textContent, /в 09:00, 13:00 и 19:00 · дело займёт около 5 дней/);
    assert.equal((await sent(fixture)).pace, 'steady');
    fixture.handle.close();
    fixture = await open({paces});
    await row(fixture, 'Четыре раза в день').click(); await settle();
    assert.deepEqual(['Утром и вечером', 'Утром, днём и вечером', 'Четыре раза в день'].map(name => row(fixture, name).attrs['aria-pressed']), ['false', 'false', 'true']);
    assert.match(fixture.host.textContent, /около 4 дней/, 'the length in the head of the page follows the choice');
    assert.equal((await sent(fixture)).pace, 'brisk');
    fixture.handle.close();
    fixture = await open({});
    assert.doesNotMatch(fixture.host.textContent, /Как часто приходят действия/);
    assert.ok(!('pace' in await sent(fixture)));
    fixture.handle.close();
});

test('time at the table: what has been is told by the days of the case, what is to come by the clock, and the last actions say so', async () => {
    const open = async (now, change = {}) => {
        const state = view(); state.menu = []; state.self.ap = 0; state.public.clock.window_idx = now; state.public.clock.closes_at = change.closes || '2026-11-16T16:00:00Z';
        const days = calendar(now); Object.assign(days, change.days);
        const fixture = controller({...state, calendar: days}); await settle(); return fixture;
    };
    let fixture = await open(5);
    assert.match(fixture.host.textContent, /новые действия придут (завтра )?в \d\d:\d\d/);
    fixture.handle.close();
    fixture = await open(5, {closes: '2026-11-19T10:00:00Z'});
    assert.match(fixture.host.textContent, /новые действия придут 19 ноября в \d\d:\d\d/, 'a farther day is named');
    fixture.handle.close();
    // Everybody was done early: the same evening gives actions twice, and the two are told apart.
    const twice = calendar(5); twice.past[5] = {...twice.past[4], again: true};
    const state = view(); state.public.clock.window_idx = 5;
    fixture = controller({...state, calendar: twice}, url => url.includes('stream=public') ? {items: [4, 5].map(idx => ({event_id: 'w' + idx, kind: 'window', window_idx: idx, at: `2026-11-16T0${idx}:00:00Z`,
        payload: {window_idx: idx, phase: 'investigation', opened_at: `2026-11-16T0${idx}:00:00Z`}})), next_cursor: null} : undefined); await settle();
    await button(fixture.host, 'Гостиная').click(); await settle();
    assert.match(fixture.host.textContent, /Вечер 2-го дня · у всех новые действия.*Вечер 2-го дня, позже · у всех новые действия/s);
    fixture.handle.close();
    // After the last actions comes the hearing, not new ones.
    fixture = await open(13);
    assert.match(fixture.host.textContent, /в \d\d:\d\d начнётся итоговое слушание, новых действий не будет/i);
    assert.doesNotMatch(fixture.host.textContent, /овые действия придут|Новое задание придёт/);
    fixture.handle.close();
});

test('new case defaults to the device IANA zone, filters all supplied zones and falls back to UTC', async () => {
    const zones = ['UTC', 'Europe/Berlin', 'Asia/Tokyo', 'America/New_York'];
    const bootstrap = {enabled: true, viewer_account_id: VIEWER, cases: [{id: 'manor_lake_missing', version: 1, title: 'Усадьба', timezones: zones}]};
    const deviceIntl = {DateTimeFormat: function (_locale, options = {}) { if (options.timeZone === 'Pacific/Unknown') throw new RangeError('bad IANA zone'); return {resolvedOptions: () => ({timeZone: 'Asia/Tokyo'})}; }};
    let fixture = controller(view(), url => url.endsWith('/night-case/current') ? {game_id: null} : undefined,
        {target: {roomId: 'room'}, bootstrap, Intl: deviceIntl});
    await openCaseCard(fixture);
    let zone = find(fixture.host, node => node.attrs?.['aria-label'] === 'Часовой пояс дела');
    let search = find(fixture.host, node => node.attrs?.['aria-label'] === 'Найти часовой пояс дела');
    assert.ok(zone); assert.ok(search); assert.equal(zone.value, 'Asia/Tokyo', JSON.stringify({device: fixture.zoneApi.deviceTimezone(), resolved: fixture.zoneApi.resolvedTimezone(), values: zone.children.map(option => option.value)}));
    assert.deepEqual(zone.children.map(option => option.value), ['America/New_York', 'Asia/Tokyo', 'Europe/Berlin', 'UTC']);
    search.value = 'America/New_York'; await search.events.input();
    assert.deepEqual(zone.children.map(option => option.value), ['Asia/Tokyo', 'America/New_York']);
    zone.value = 'America/New_York'; await zone.events.change();
    await find(fixture.host, node => node.tagName === 'button' && node.textContent === 'Начать сбор').click(); await settle();
    const create = fixture.calls.find(call => call.url.endsWith('/lobby'));
    assert.ok(create, JSON.stringify(fixture.calls.map(call => call.url)));
    assert.equal(create.body.params.timezone, 'America/New_York');
    fixture.handle.close();

    fixture = controller(view(), url => url.endsWith('/night-case/current') ? {game_id: null} : undefined, {target: {roomId: 'room'}, bootstrap,
        Intl: {DateTimeFormat: function (_locale, options = {}) { if (options.timeZone === 'Pacific/Unknown') throw new RangeError('bad IANA zone'); return {resolvedOptions: () => ({timeZone: 'Pacific/Unknown'})}; }}});
    await openCaseCard(fixture);
    zone = find(fixture.host, node => node.attrs?.['aria-label'] === 'Часовой пояс дела');
    assert.equal(zone.value, 'UTC');
    fixture.handle.close();

    const savedBootstrap = {...bootstrap, account_timezone: 'America/New_York'};
    fixture = controller(view(), url => url.endsWith('/night-case/current') ? {game_id: null} : undefined,
        {target: {roomId: 'room'}, bootstrap: savedBootstrap, Intl: deviceIntl});
    await openCaseCard(fixture);
    zone = find(fixture.host, node => node.attrs?.['aria-label'] === 'Часовой пояс дела');
    assert.equal(zone.value, 'America/New_York', 'the stored account zone beats the device zone');
    fixture.handle.close();

    fixture = controller(view(), url => url.endsWith('/night-case/current') ? {game_id: null} : undefined,
        {target: {roomId: 'room'}, bootstrap: {...bootstrap, account_timezone: null}, Intl: deviceIntl});
    fixture.zoneApi.setTimezone('America/New_York');
    await openCaseCard(fixture);
    zone = find(fixture.host, node => node.attrs?.['aria-label'] === 'Часовой пояс дела');
    assert.equal(zone.value, 'Asia/Tokyo', 'explicit automatic mode uses this device, not a stale shell account zone');
    fixture.handle.close();
});

// A case led by the AI host, on a server that can read free words.
const HOSTED = {status: 'ai', model_label: 'model', own_words: true};
const FREE_BOOT = {enabled: true, cases: [], viewer_account_id: VIEWER, capabilities: {free_intent: true, ai_narrator: true}};
function view() {
    return {game_id: 'game', mode: 'night_case', server_now: '2026-11-16T10:00:00Z', runtime_status: 'running', get calendar() { return calendar(this.public.clock.window_idx); },
        public: {clock: {window_idx: 1, window_seq: 1, phase: 'investigation'}, locations: [{id: 'library', name: 'Библиотека', body: {text: 'Пахнет старой бумагой.'}}], players: [], npcs: [], board: []},
        self: {actor_seq: 0, status: 'active', location: 'library', character_id: 'lawyer', ap: 3, role: {title: 'Адвокат'}, goal: {body: {text: 'Личная цель'}, criteria: {text: 'Проверяемый критерий'}}, observations: [], secrets: [], unknown_private_payload: 'NEVER_RENDER_THIS'},
        menu: [{kind: 'choice', label: 'Осмотреть стол', quote: {kind: 'act', params: {action_id: 'inspect_desk'}, selection_id: 'server-selection', cost: 1}}]};
}

test('the live controller uses server actions, confirms a saved proposal and never renders unknown private fields', async () => {
    const fixture = controller(view()); await settle();
    assert.match(fixture.host.textContent, /Библиотека/);
    assert.doesNotMatch(fixture.host.textContent, /NEVER_RENDER_THIS/);
    const action = find(fixture.host, node => node.tagName === 'button' && node.textContent.includes('Осмотреть стол'));
    assert.ok(action); await action.click(); await settle();
    const proposal = fixture.calls.find(row => row.url.endsWith('/intent'));
    assert.equal(proposal.body.selection_id, 'server-selection');
    assert.equal(fixture.calls.filter(row => row.url.endsWith('/commands')).length, 0);
    const confirm = find(fixture.host, node => node.tagName === 'button' && node.textContent === 'Подтвердить');
    assert.ok(confirm); await confirm.click(); await settle();
    assert.deepEqual({...fixture.calls.find(row => row.url.endsWith('/confirm')).body}, {proposal_id: 'saved-proposal'});
    fixture.handle.close(); assert.equal(fixture.intervals.size, 0);
});

test('server text stays plain text, controller closes its polling and makes no audio or persistent cache', async () => {
    const data = view(); data.public.locations[0].body.text = '<img src=x onerror=steal()>Не HTML';
    const fixture = controller(data); await settle();
    assert.match(fixture.host.textContent, /<img src=x onerror=steal\(\)>Не HTML/);
    assert.equal(fixture.nodes.some(node => node.tagName === 'img'), false);
    fixture.handle.close(); assert.equal(fixture.intervals.size, 0);
    for (const forbidden of ['innerHTML', 'localStorage', 'sessionStorage', 'Audio(', '.music.', 'dangerouslySetInnerHTML']) assert.equal(source.includes(forbidden), false, forbidden);
});

test('only terminal own-seat DTO enables selection and scopes subsequent view and history reads', async () => {
    const data = view();
    const original = 'b20cf8f1-d53a-4cfe-84d7-a018e32cded9';
    data.history_seats = [{original_account_id: original, display_name: 'Первый игрок', role_title: 'Адвокат'},
        {original_account_id: 'second-own-seat', display_name: 'Второй игрок', role_title: 'Экономка'}];
    let fixture = controller(data); await settle();
    assert.equal(find(fixture.host, node => node.attrs?.['aria-label'] === 'Твои завершённые роли'), undefined);
    fixture.handle.close();
    data.runtime_status = 'finished'; data.menu = [];
    fixture = controller(data); await settle();
    await find(fixture.host, node => node.tagName === 'button' && node.textContent === 'Гостиная').click(); await settle();
    const selection = find(fixture.host, node => node.attrs?.['aria-label'] === 'Твои завершённые роли');
    assert.ok(selection); selection.value = original;
    await selection.events.change(); await settle();
    assert.ok(fixture.calls.some(call => call.url === `/api/night-case/games/game/view?original_account_id=${original}`));
    const histories = fixture.calls.filter(call => call.url.includes('/history?')).slice(-2);
    assert.equal(histories.length, 2);
    assert.ok(histories.every(call => call.url.includes(`original_account_id=${original}`) && !call.url.includes('cursor=')));
    fixture.handle.close();
});

test('lost view access clears private canaries, aborts requests and stops the controller while 503 preserves the same viewer', async () => {
    for (const status of [401, 403, 404, 503]) {
        let armed = false;
        const data = view(); data.self.role.bio = {text: 'OLD_ACTOR_PRIVATE_CANARY'};
        const fixture = controller(data, async url => {
            if (armed && url.includes('/view')) { const error = new Error(); error.status = status; throw error; }
        });
        await settle();
        await find(fixture.host, node => node.tagName === 'button' && node.textContent === 'Досье').click();
        assert.match(fixture.host.textContent, /OLD_ACTOR_PRIVATE_CANARY/);
        armed = true; await fixture.handle.refresh(); await settle();
        if (status === 503) {
            assert.match(fixture.host.textContent, /OLD_ACTOR_PRIVATE_CANARY/);
            assert.equal(fixture.intervals.size, 1);
            assert.equal(fixture.calls.at(-1).signal.aborted, false);
        } else {
            assert.doesNotMatch(fixture.host.textContent, /OLD_ACTOR_PRIVATE_CANARY/);
            assert.match(fixture.host.textContent, /Открой дело заново/);
            assert.equal(fixture.intervals.size, 0);
            assert.ok(fixture.calls.every(call => call.signal.aborted));
            const count = fixture.calls.length; await fixture.handle.refresh();
            assert.equal(fixture.calls.length, count);
        }
        fixture.handle.close();
    }
});

test('profile change on a write clears pending actions without retry or repinning to a different viewer', async () => {
    const data = view(); data.public.locations[0].body.text = 'OLD_ACTOR_PRIVATE_CANARY';
    const fixture = controller(data, async url => {
        if (url.endsWith('/intent')) { const error = new Error(); error.status = 409; error.code = 'profile_changed'; throw error; }
    });
    await settle(); assert.match(fixture.host.textContent, /OLD_ACTOR_PRIVATE_CANARY/);
    await find(fixture.host, node => node.tagName === 'button' && node.textContent.includes('Осмотреть стол')).click(); await settle();
    assert.doesNotMatch(fixture.host.textContent, /OLD_ACTOR_PRIVATE_CANARY|Подтвердить|Повторить/);
    assert.equal(fixture.intervals.size, 0);
    assert.equal(fixture.calls.filter(call => call.url.endsWith('/intent')).length, 1);
    assert.ok(fixture.calls.every(call => call.expectedViewer === VIEWER));
    await fixture.handle.refresh(); assert.equal(fixture.calls.filter(call => call.url.endsWith('/intent')).length, 1);
    fixture.handle.close();
});

test('a late own-history response cannot restore private DOM after the profile fence closes', async () => {
    let release, armed = false;
    const fixture = controller(view(), async url => {
        if (url.includes('/history?')) return new Promise(resolve => { release = resolve; });
        if (armed && url.includes('/view')) { const error = new Error(); error.status = 409; error.code = 'profile_changed'; throw error; }
    });
    await settle();
    const pending = find(fixture.host, node => node.tagName === 'button' && node.textContent === 'Досье').click(); await settle();
    armed = true; await fixture.handle.refresh();
    release({items: [{event_id: 'old-private', text: 'LATE_PRIVATE_CANARY'}], next_cursor: 'old-cursor'});
    await pending; await settle();
    assert.match(fixture.host.textContent, /Открой дело заново/);
    assert.doesNotMatch(fixture.host.textContent, /LATE_PRIVATE_CANARY/);
    assert.equal(fixture.intervals.size, 0);
    fixture.handle.close();
});

test('profile change is detected while an old private form keeps focus', async () => {
    let changed = false;
    const data = view(); data.self.role.bio = {text: 'OLD_ACTOR_PRIVATE_CANARY'};
    const fixture = controller(data, async url => {
        if (changed && (url.includes('/view') || url === '/api/night-case/bootstrap')) {
            const error = new Error(); error.status = 409; error.code = 'profile_changed'; throw error;
        }
    });
    await settle();
    await find(fixture.host, node => node.tagName === 'button' && node.textContent === 'Досье').click();
    assert.match(fixture.host.textContent, /OLD_ACTOR_PRIVATE_CANARY/);
    fixture.doc.activeElement = {tagName: 'INPUT'};
    changed = true;
    for (const poll of [...fixture.intervals]) poll();
    await settle();
    assert.doesNotMatch(fixture.host.textContent, /OLD_ACTOR_PRIVATE_CANARY/);
    assert.equal(fixture.intervals.size, 0);
    fixture.handle.close();
});

test('focused same-view probes preserve exact draft nodes on success and 503 but still detect ACL loss on resume', async () => {
    let status = 200;
    const fixture = controller(view(), async url => {
        if (url.endsWith('/ai')) return HOSTED;
        if (url.includes('/view') && status !== 200) { const error = new Error(); error.status = status; throw error; }
    }, {bootstrap: FREE_BOOT});
    await settle();
    const input = find(fixture.host, node => node.attrs?.['aria-label'] === 'Что ты хочешь сделать?');
    input.value = 'UNSENT_PRIVATE_DRAFT'; fixture.doc.activeElement = {tagName: 'TEXTAREA'};
    for (const next of [200, 503]) {
        status = next;
        for (const poll of [...fixture.intervals]) poll(); await settle();
        assert.equal(find(fixture.host, node => node.attrs?.['aria-label'] === 'Что ты хочешь сделать?'), input);
        assert.equal(input.value, 'UNSENT_PRIVATE_DRAFT');
        assert.equal(fixture.intervals.size, 1);
    }
    status = 404;
    fixture.listeners.get('visibilitychange')(); await settle();
    assert.match(fixture.host.textContent, /Открой дело заново/);
    assert.equal(fixture.intervals.size, 0); assert.equal(fixture.listeners.size, 0);
    fixture.handle.close();
});

test('a displayed proposal remains intact on a safe probe and purges on profile change', async () => {
    let changed = false;
    const fixture = controller(view(), async url => {
        if (changed && url.includes('/view')) { const error = new Error(); error.status = 409; error.code = 'profile_changed'; throw error; }
    });
    await settle();
    await find(fixture.host, node => node.tagName === 'button' && node.textContent.includes('Осмотреть стол')).click(); await settle();
    const confirm = find(fixture.host, node => node.tagName === 'button' && node.textContent === 'Подтвердить');
    for (const poll of [...fixture.intervals]) poll(); await settle();
    assert.equal(find(fixture.host, node => node.tagName === 'button' && node.textContent === 'Подтвердить'), confirm);
    changed = true; for (const poll of [...fixture.intervals]) poll(); await settle();
    assert.match(fixture.host.textContent, /Открой дело заново/);
    assert.doesNotMatch(fixture.host.textContent, /Подтвердить/);
    assert.equal(fixture.intervals.size, 0);
    fixture.handle.close();
});

test('busy outbox does not suppress access probes and late write completion cannot revive a closed profile', async () => {
    for (const status of [409, 503]) {
        let release, pending = false;
        const fixture = controller(view(), async url => {
            if (url.endsWith('/intent')) { pending = true; return new Promise(resolve => { release = resolve; }); }
            if (pending && url.includes('/view')) { const error = new Error(); error.status = status; error.code = status === 409 ? 'profile_changed' : 'runtime_delayed'; throw error; }
        });
        await settle();
        const write = find(fixture.host, node => node.tagName === 'button' && node.textContent.includes('Осмотреть стол')).click(); await settle();
        for (const poll of [...fixture.intervals]) poll(); await settle();
        release({kind: 'proposal', proposal: {proposal_id: 'late-proposal', cost: 1}});
        await write; await settle();
        if (status === 409) {
            assert.match(fixture.host.textContent, /Открой дело заново/);
            assert.doesNotMatch(fixture.host.textContent, /Подтвердить/);
            assert.equal(fixture.intervals.size, 0);
        } else {
            assert.match(fixture.host.textContent, /Подтвердить/);
            assert.equal(fixture.intervals.size, 1);
        }
        fixture.handle.close();
    }
});

test('an overlapping normal view uses one cheap identity probe and rejects its late private completion after invalidation', async () => {
    let armed = false, release;
    const fixture = controller(view(), async url => {
        if (armed && url.includes('/view')) return new Promise(resolve => { release = resolve; });
        if (url === '/api/night-case/bootstrap') { const error = new Error(); error.status = 409; error.code = 'profile_changed'; throw error; }
    });
    await settle(); armed = true;
    const read = fixture.handle.refresh(); await settle();
    for (const poll of [...fixture.intervals]) poll(); await settle();
    const stale = view(); stale.public.locations[0].body.text = 'LATE_PRIVATE_CANARY'; release(stale);
    await read; await settle();
    assert.equal(fixture.calls.filter(call => call.url.includes('/view')).length, 2);
    assert.equal(fixture.calls.filter(call => call.url === '/api/night-case/bootstrap').length, 1);
    assert.doesNotMatch(fixture.host.textContent, /LATE_PRIVATE_CANARY/);
    assert.match(fixture.host.textContent, /Открой дело заново/);
    assert.equal(fixture.intervals.size, 0);
    fixture.handle.close();
});

const all = (node, predicate) => [...(predicate(node) ? [node] : []), ...node.children.filter(x => x instanceof Node).flatMap(x => all(x, predicate))];
const button = (host, label) => find(host, node => node.tagName === 'button' && node.textContent === label);
const choice = (kind, label, params = {}, cost = 0) => ({kind: 'choice', label, quote: {kind, params, selection_id: `sel-${kind}-${label}`, cost}});

test('zero-cost bookkeeping confirms without a cost dialog and the window bar follows every tab', async () => {
    const state = view();
    state.public.players = [{account_id: VIEWER, character_id: 'lawyer', name: 'Вера', status: 'active', finished_window: false},
        {account_id: 'other', character_id: 'maid', name: 'Нина', status: 'active', finished_window: false}];
    state.self.account_id = VIEWER;
    state.menu.push(choice('finish_window', 'Идём дальше'));
    let finished = false;
    const fixture = controller(state, url => {
        if (url.endsWith('/confirm')) { finished = true; return {receipt: {accepted: true}}; }
        if (url.includes('/view') && finished) return {...state, self: {...state.self, finished_window: true}, menu: state.menu.slice(0, 1)};
    });
    await settle();
    await button(fixture.host, 'Улики').click(); await settle();
    const finish = button(fixture.host, 'Идём дальше');
    assert.ok(finish, 'finish is offered outside the place tab');
    await finish.click(); await settle();
    assert.ok(fixture.calls.some(row => row.url.endsWith('/confirm')), 'confirmed without a second press');
    assert.equal(button(fixture.host, 'Подтвердить'), undefined);
    assert.match(fixture.host.textContent, /Ты готов идти дальше/);
    assert.match(fixture.host.textContent, /Ждём остальных/);
    fixture.handle.close();
});

test('the confirm dialog leaves at once and shows sending while the server answers', async () => {
    let release;
    const fixture = controller(view(), url => url.endsWith('/confirm') ? new Promise(resolve => { release = () => resolve({receipt: {accepted: true}}); }) : undefined);
    await settle();
    await find(fixture.host, node => node.tagName === 'button' && node.textContent.includes('Осмотреть стол')).click(); await settle();
    button(fixture.host, 'Подтвердить').click(); await settle();
    assert.match(fixture.host.textContent, /Отправляем…/);
    assert.equal(button(fixture.host, 'Подтвердить'), undefined, 'no second confirm while sending');
    release(); await settle();
    assert.doesNotMatch(fixture.host.textContent, /Отправляем…|Стоимость:/);
    fixture.handle.close();
});

test('screen 7: a choice is confirmed in the bottom dock with its price and verb, and «Отмена» drops it', async () => {
    const state = view();
    state.menu = [choice('act', 'Осмотреть: Ключ сервисной панели', {action_id: 'key'}, 1)];
    const fixture = controller(state);
    await settle();
    await find(fixture.host, node => node.tagName === 'button' && node.textContent.includes('Ключ сервисной панели')).click(); await settle();
    const dock = find(fixture.host, node => node.className === 'nc-dock');
    assert.ok(dock, 'the confirmation is the bottom dock, not a card in the page');
    assert.match(dock.textContent, /Осмотреть: Ключ сервисной панели · 1 действие из 3/);
    assert.ok(button(dock, 'Отмена')); assert.ok(button(dock, 'Осмотреть'));
    await button(dock, 'Отмена').click(); await settle();
    assert.equal(find(fixture.host, node => node.className === 'nc-dock'), undefined);
    assert.equal(fixture.calls.filter(row => row.url.endsWith('/confirm')).length, 0);
    fixture.handle.close();
});

test('screen 8: a confirmed talk opens the conversation with the answer and the finds; «К месту» goes back', async () => {
    const ask = (label, id) => ({...choice('talk', label, {dialogue_id: 'd', option_id: id}, 1), npc_character_id: 'butler', npc_title: 'Дворецкий'});
    const state = view();
    state.public.looks = {butler: {title: 'Дворецкий', public: 'Появляется бесшумно.'}};
    state.menu = [ask('Расспросить про ночь', 'night')];
    let talked = false;
    const after = () => ({...state, self: {...state.self, ap: 2,
        observations: [{observation_id: 'w', kind: 'claim', title: 'Слова дворецкого', body: {text: 'Письмо было не мне'}}],
        private_events: [{event_id: 'e1', kind: 'action_result', payload: {body: {text: 'Письмо было не мне. Я положил его обратно.'}, observation_ids: ['w']}},
            {event_id: 'e2', kind: 'story_offer', payload: {body: {text: 'SECRET_LETTER'}}}]},
        menu: [ask('Спросить о письме', 'letter')]});
    const fixture = controller(state, url => {
        if (url.endsWith('/confirm')) { talked = true; return {receipt: {accepted: true}, caused_event_ids: ['e1'], caused_message_ids: []}; }
        if (url.includes('/view') && talked) return after();
    });
    await settle();
    await find(fixture.host, node => node.tagName === 'button' && node.textContent.includes('Расспросить про ночь')).click(); await settle();
    await button(find(fixture.host, node => node.className === 'nc-dock'), 'Поговорить').click(); await settle();
    const page = fixture.host.textContent;
    assert.match(page, /Появляется бесшумно/);
    assert.match(page, /Расспросить про ночь.*Письмо было не мне\. Я положил его обратно\./);
    assert.match(page, /В твои находки: «Слова дворецкого» — утверждение/);
    assert.match(page, /Расспросить.*Спросить о письме/);
    assert.doesNotMatch(page, /SECRET_LETTER|Кто рядом|Идём дальше/);
    const dock = find(fixture.host, node => node.className === 'nc-dock');
    assert.match(dock.textContent, /Разговор стоил 1 действие · осталось 2 действия/);
    await button(dock, 'К месту').click(); await settle();
    assert.match(fixture.host.textContent, /Кто рядом/);
    assert.doesNotMatch(fixture.host.textContent, /Письмо было не мне\. Я положил/);
    fixture.handle.close();
});

test('«Поговорить» has one tile per person; a person with several questions opens on them without spending anything', async () => {
    const ask = (npc, title, label, id) => ({...choice('talk', label, {dialogue_id: npc, option_id: id}, 1), npc_character_id: npc, npc_title: title});
    const state = view();
    state.public.looks = {butler: {title: 'Дворецкий', public: 'Появляется бесшумно.'}, maid: {title: 'Горничная'}};
    state.menu = [ask('butler', 'Дворецкий', 'Расспросить про ночь', 'night'), ask('maid', 'Горничная', 'Спросить о ключах', 'keys'), ask('butler', 'Дворецкий', 'Спросить о письме', 'letter')];
    const fixture = controller(state);
    await settle();
    const talk = find(fixture.host, node => /nc-card/.test(node.className) && /^\S*Поговорить/.test(node.textContent));
    const tiles = all(talk, node => node.className === 'ncase-act').map(node => node.textContent.trim());
    assert.deepEqual(tiles, ['Дворецкий 2 вопроса', 'Горничная Спросить о ключах']);
    const sent = fixture.calls.filter(row => row.method === 'POST' && !row.url.endsWith('/presence')).length;
    await find(talk, node => node.className === 'ncase-act').click(); await settle();
    const page = fixture.host.textContent;
    assert.match(page, /Появляется бесшумно/);
    assert.match(page, /Расспросить.*Расспросить про ночь.*Спросить о письме/);
    assert.doesNotMatch(page, /Ответ ещё в пути|Спросить о ключах|Кто рядом/, 'no question is asked yet, so there is no answer to wait for');
    const dock = find(fixture.host, node => node.className === 'nc-dock');
    assert.match(dock.textContent, /^\s*осталось \d действи/);
    assert.equal(fixture.calls.filter(row => row.method === 'POST' && !row.url.endsWith('/presence')).length, sent);
    await button(dock, 'К месту').click(); await settle();
    assert.match(fixture.host.textContent, /Кто рядом/);
    fixture.handle.close();
});

test('the missed-windows rule is told in the feed, in the rules and in the lobby card', async () => {
    const {source} = require('./night_case_harness.cjs');
    const rules = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../domain/night_case_state.py'), 'utf8');
    // The words name the numbers of the rules: change both together.
    assert.match(rules, /"afk_fog_windows": 2, "afk_depart_windows": 0/);
    assert.match(source, /ABSENCE_RULE = '[^']*Не зайдёшь целый день[^']*Вернуться можно в любой день до развязки/);
    assert.doesNotMatch(source, /насовсем заберёт/, 'no window takes the hero away');
    assert.equal(source.match(/ABSENCE_RULE/g).length, 4, 'the constant and its three places');
});

test('presence: opening the case reports it once per window, the place has no «Я здесь», the table shows who was when', async () => {
    const state = view();
    state.self.account_id = VIEWER;
    state.menu.push(choice('seen', 'Я здесь'));
    state.public.looks = {maid: {title: 'Горничная', gender: 'f'}, cook: {title: 'Повар', gender: 'm'}, butler: {title: 'Дворецкий', gender: 'm'}};
    state.public.players = [{account_id: VIEWER, character_id: 'lawyer', name: 'Вера', status: 'active', seen_at: '2026-11-16T09:59:00Z'},
        {account_id: 'a1', character_id: 'maid', name: 'Нина', status: 'active', seen_at: '2026-11-16T09:57:00Z'},
        {account_id: 'a2', character_id: 'cook', name: 'Олег', status: 'active', seen_at: '2026-11-16T09:20:00Z'},
        {account_id: 'a3', character_id: 'butler', name: 'Пётр', status: 'active', seen_at: '2026-11-13T09:20:00Z'}];
    state.self.nearby = [{character_id: 'maid', name: 'Нина', controller: 'player'}, {character_id: 'cook', name: 'Олег', controller: 'player'}];
    const fixture = controller(state, url => url.endsWith('/presence') ? {marked: false} : undefined);
    await settle();
    assert.equal(fixture.calls.filter(row => row.url.endsWith('/presence') && row.method === 'POST').length, 1);
    for (const poll of [...fixture.intervals]) poll(); await settle();
    assert.equal(fixture.calls.filter(row => row.url.endsWith('/presence')).length, 1, 'not again in the same window within minutes');
    assert.equal(button(fixture.host, 'Я здесь'), undefined, 'opening the case is «Я здесь»');
    assert.match(fixture.host.textContent, /Горничная.*в сети/);
    assert.match(fixture.host.textContent, /Повар.*был 40 мин назад/);
    await button(fixture.host, 'Гостиная').click(); await settle();
    assert.match(fixture.host.textContent, /За столом.*Дворецкий.*был 3 дня назад/);
    const table = find(fixture.host, node => node.className === 'ncase-people').children;
    assert.deepEqual(table.map(node => /в сети|был/.test(node.textContent)), [false, true, true, true], 'no line about oneself');
    assert.match(table[0].textContent, /ты$/, 'the player is at the table too, first and marked');
    fixture.handle.close();
});

test('screen 7, findings 4, 5 and 7: a finished window closes the place, the find stays on it, a departed player has no actions', async () => {
    const state = view();
    state.self.finished_window = true;
    state.self.observations = [{observation_id: 'ash', kind: 'proof', title: 'Пепел в камине', body: {text: 'Обрывок письма'},
        source: {kind: 'action', window_idx: 1, location: 'library'}},
        {observation_id: 'old', kind: 'proof', title: 'Старая находка', body: {text: 'из первого окна'}, source: {kind: 'action', window_idx: 0, location: 'library'}}];
    let fixture = controller(state);
    await settle();
    assert.match(fixture.host.textContent, /Найдено здесь.*Пепел в камине/);
    assert.doesNotMatch(fixture.host.textContent, /Стол пока не знает/, 'nothing is offered to show: no reminder');
    assert.doesNotMatch(fixture.host.textContent, /Старая находка/, 'an earlier window\'s find is in «Улики», not on the place');
    assert.equal(button(fixture.host, 'Осмотреть стол'), undefined, 'a finished window offers no action tiles');
    assert.match(fixture.host.textContent, /Остальные твои действия закрыты\./);
    await button(fixture.host, 'Ещё действовать').click(); await settle();
    assert.ok(find(fixture.host, node => node.tagName === 'button' && node.textContent.includes('Осмотреть стол')), 'reopened on request');
    fixture.handle.close();

    const left = view();
    left.self = {...left.self, status: 'departed', ap: 0};
    left.menu = [];
    fixture = controller(left);
    await settle();
    assert.match(fixture.host.textContent, /Участие завершено/);
    assert.doesNotMatch(fixture.host.textContent, /Кто рядом|Здесь пока нет доступных действий|Можно перейти|из 3 действий/);
    fixture.handle.close();
});

test('a find is shown to the table from where it was found, and whoever leaves the window is reminded of it', async () => {
    const state = view();
    state.self.account_id = VIEWER; state.self.ap = 0;
    state.self.observations = [{observation_id: 'ash', kind: 'proof', title: 'Пепел в камине', body: {text: 'Обрывок письма'}, source: {kind: 'action', window_idx: 1, location: 'library'}}];
    state.menu.push(choice('pin', 'Опубликовать улику', {observation_id: 'ash'}), choice('finish_window', 'Идём дальше'));
    const fixture = controller(state, url => url.endsWith('/intent') ? {kind: 'proposal', proposal: {proposal_id: 'p1', cost: 0}} : undefined);
    await settle();
    assert.match(fixture.host.textContent, /Пепел в камине.*видишь только ты/);
    assert.match(fixture.host.textContent, /Стол пока не знает о твоей находке.*бесплатно/);
    const shows = all(fixture.host, node => node.tagName === 'button' && node.attrs?.['aria-label'] === 'Показать столу: Пепел в камине');
    assert.equal(shows.length, 2, 'on the find and before the end of the window');
    await shows[0].click(); await settle();
    const asked = fixture.calls.filter(row => row.url.endsWith('/intent')).map(row => row.body?.selection_id);
    assert.deepEqual(asked, ['sel-pin-Опубликовать улику']);
    state.public.board = [{id: 'b1', owner_account_id: VIEWER, kind: 'proof', observation_id: 'ash'}];
    const dock = find(fixture.host, node => node.className === 'nc-dock');
    assert.match(dock.textContent, /Показать столу: Пепел в камине · без траты действий/);
    await button(dock, 'Показать столу').click(); await settle();
    assert.match(fixture.host.textContent, /Пепел в камине.*видит весь стол/);
    assert.doesNotMatch(fixture.host.textContent, /Стол пока не знает/);
    fixture.handle.close();
    // Showing is a command like any other: it brings a player back into the window, and the page says so beforehand.
    state.public.board = []; state.self.finished_window = true;
    const left = controller(state); await settle();
    assert.match(left.host.textContent, /Ты готов идти дальше.*Стол пока не знает о твоей находке.*После этого нажми «Идём дальше» ещё раз/);
    left.handle.close();
});

test('publish buttons name the evidence in the sheet, a second publication is one tile and own chat lines are marked', async () => {
    const state = view();
    state.self.account_id = VIEWER;
    state.public.players = [{account_id: VIEWER, character_id: 'lawyer', name: 'Вера', status: 'active'}, {account_id: 'other', character_id: 'maid', name: 'Нина', status: 'active'}];
    const note = {observation_id: 'note', kind: 'proof', title: 'Записка у камина', body: {text: 'Текст записки'}};
    state.self.observations = [note, {observation_id: 'ash', kind: 'proof', title: 'Черновик', body: {text: 'лежит в библиотеке'}}];
    state.self.personal = {lost_observations: ['ash']};
    state.public.board = [{id: 'b1', owner_account_id: 'other', kind: 'proof', observation_id: 'note', observation: note}, {id: 'b2', owner_account_id: 'third', kind: 'proof', observation_id: 'note', observation: note}];
    state.menu.push(choice('pin', 'Опубликовать улику', {observation_id: 'note'}), choice('pin', 'Опубликовать улику', {observation_id: 'ash'}));
    const fixture = controller(state, url => url.includes('/history?stream=messages') ? {items: [{id: 'm1', sender_account_id: VIEWER, channel: 'square', text: 'Привет'}], next_cursor: null} : undefined);
    await settle();
    await button(fixture.host, 'Улики').click(); await settle();
    const named = label => find(fixture.host, node => node.tagName === 'button' && node.attrs?.['aria-label'] === label);
    const all = (node, test) => [...(test(node) ? [node] : []), ...(node.children || []).filter(child => child && child.children).flatMap(child => all(child, test))];
    // Tiles carry the title only; the record and its buttons are in the sheet a tile opens (owner decision 2026-12-10).
    assert.equal(all(fixture.host, node => node.attrs?.['aria-label'] === 'Открыть: Записка у камина').length, 1, 'published twice, one tile; not repeated among own finds');
    assert.doesNotMatch(fixture.host.textContent, /Текст записки/);
    await named('Открыть: Записка у камина').click(); await settle();
    assert.equal(fixture.host.textContent.split('Текст записки').length - 1, 1, 'the sheet shows the record once');
    assert.ok(named('Подтвердить от себя: Записка у камина'));
    assert.ok(button(fixture.host, 'Подтвердить от себя'), 'the sheet button is short');
    await button(fixture.host, 'Закрыть').click(); await settle();
    assert.doesNotMatch(fixture.host.textContent, /Текст записки/, 'the sheet closes');
    await named('Открыть: Черновик').click(); await settle();
    assert.ok(named('Показать столу: Черновик'));
    assert.ok(button(fixture.host, 'Показать столу'));
    assert.equal(button(fixture.host, 'Опубликовать улику'), undefined);
    assert.match(fixture.host.textContent, /Оригинала больше нет/);
    await button(fixture.host, 'Закрыть').click(); await settle();
    await button(fixture.host, 'Гостиная').click(); await settle();
    const mine = find(fixture.host, node => String(node.className).split(' ').includes('mine'));
    assert.ok(mine, 'own line is on the right');
    assert.match(mine.textContent, /ты/);
    assert.match(mine.textContent, /Привет/);
    fixture.handle.close();
});

test('own words are offered only in a case whose AI host answers this player', async () => {
    const shown = async status => {
        const fixture = controller(view(), url => url.endsWith('/ai') ? status : undefined, {bootstrap: FREE_BOOT}); await settle();
        const seen = Boolean(byText(fixture.host, 'Предложить действие')); fixture.handle.close(); return seen;
    };
    assert.equal(await shown(HOSTED), true);
    assert.equal(await shown({status: 'authored', model_label: null}), false, 'a case without AI promises no host');
    assert.equal(await shown({status: 'fallback', model_label: null}), false);
    assert.equal(await shown({...HOSTED, own_words: false}), false, 'the key of the starter does not work for the others');
});

test('a player without actions is told why he stays in the room and what he still can do (family test, 2026-12-25)', async () => {
    const state = view(); state.menu = [{kind: 'choice', label: 'Идём дальше', quote: {kind: 'finish_window', params: {}, selection_id: 'pick-finish', cost: 0}}];
    state.self.ap = 0; state.public.clock.closes_at = '2026-11-16T16:00:00Z';
    state.self.house = house().state.self.house;     // a case where walking costs an action: no room can be reached any more
    const fixture = controller(state, url => url.endsWith('/ai') ? HOSTED : undefined, {bootstrap: FREE_BOOT});
    await settle();
    const text = fixture.host.textContent;
    assert.match(text, /Действия кончились[\s\S]*пока ты остаёшься здесь: новые действия придут (завтра )?в \d\d:\d\d/);
    assert.doesNotMatch(text, /Можно перейти в другое место|Своими словами|Карта|Идти сюда/, 'nothing is promised that cannot be done');
    assert.match(text, /Это не выход из игры/);
    await byText(fixture.host, 'К находкам').click(); await settle();
    assert.match(fixture.host.textContent, /Доска дела/);
    fixture.handle.close();
});

test('the last action spent on a walk is named before it is spent', async () => {
    for (const [ap, warns] of [[1, true], [2, false]]) {
        const state = view(); state.public.locations.push({id: 'hall', name: 'Парадный зал'}); state.self.ap = ap; state.public.clock.closes_at = '2026-11-16T16:00:00Z';
        state.self.house = [{id: 'library', cell: null, way: [], look: [], goal: [], match: 0}, {id: 'hall', cell: null, way: ['hall'], look: [], goal: [], match: 0}];
        state.menu = [{kind: 'choice', label: 'Парадный зал', quote: {kind: 'move', params: {location: 'hall'}, selection_id: 'pick-hall', cost: 1}}];
        const fixture = controller(state, (url, init) => url.endsWith('/intent') ? {kind: 'proposal', proposal: {proposal_id: 'p', selection_id: 'pick-hall', cost: 1}} : undefined);
        await settle();
        await find(fixture.host, node => node.tagName === 'button' && /Парадный зал/.test(node.textContent) && node.events.click).click(); await settle();
        assert.match(fixture.host.textContent, /шаг: 1 действие/);
        await find(fixture.host, node => node.tagName === 'button' && node.textContent === 'Идти сюда').click(); await settle();
        const dock = find(fixture.host, node => node.className === 'nc-dock').textContent;
        assert.equal(/Это последнее действие: осмотреться там уже не получится, новые действия придут (завтра )?в \d\d:\d\d/.test(dock), warns, dock);
        fixture.handle.close();
    }
});

// A house of four rooms: the hall between the library and the garden, the tower behind a lock.
function house() {
    const state = view(), row = (id, cell, way, extra = {}) => ({id, cell, way, look: [], goal: [], match: 0, ...extra});
    state.public.locations = [{id: 'library', name: 'Библиотека', connects: ['hall']}, {id: 'hall', name: 'Большой зал', connects: ['library', 'garden', 'tower']},
        {id: 'garden', name: 'Зимний сад', connects: ['hall']}, {id: 'tower', name: 'Башня', connects: ['hall']}];
    state.self.task = {question: 'Где сейчас хозяин?', text: 'В саду лежит шарф.', action_id: 'scarf', label: 'Осмотреть шарф', location: 'garden', place: 'Зимний сад', state: 'open'};
    state.self.house = [row('library', [1, 1, 1, 1], [], {look: ['Осмотреть стол']}), row('hall', [2, 1, 1, 1], ['hall'], {match: 1}),
        row('garden', [3, 1, 1, 1], ['hall', 'garden'], {look: ['Осмотреть шарф', 'Осмотреть кадку'], goal: ['Забрать письмо']}), row('tower', [2, 2, 1, 1], null)];
    const move = id => ({kind: 'choice', label: id, quote: {kind: 'move', params: {location: id}, selection_id: `pick-${id}`, cost: 0}});
    state.menu.push(move('hall'));
    return {state, move};
}
const tile = (host, name) => find(host, node => /^ncase-room( |$)/.test(node.className || '') && node.attrs['aria-label'].startsWith(name));
const note = host => find(host, node => node.className === 'ncase-roomnote')?.textContent.replace(/\s+/g, ' ');

test('a hero who calls: his words over the map and his sign on his room, none when he has been heard', async () => {
    const {state} = house();
    state.public.looks = {...state.public.looks, cook: {title: 'Кухарка', gender: 'f'}};
    state.self.call = {character_id: 'cook', option_id: 'ask_night', question: 'Что было ночью?', text: 'Зайди, пока чайник не остыл.', location: 'hall', place: 'Большой зал', at: '2026-11-16T09:00:00Z', state: 'open'};
    const fixture = controller(state), host = fixture.host; await settle();
    assert.equal(tile(host, 'Большой зал').attrs['aria-label'], 'Большой зал, тебя зовут, есть что сличить, можно сделать: 1');
    assert.match(host.textContent.replace(/\s+/g, ' '), /Тебя зовут.*«Зайди, пока чайник не остыл\.» Где: Большой зал\. Ответ услышишь только ты/);
    await tile(host, 'Большой зал').click();
    assert.match(note(host), /Здесь ждёт Кухарка\./);
    state.self.call.state = 'heard';
    await fixture.handle.refresh(); await settle();
    assert.doesNotMatch(host.textContent, /Тебя зовут|чайник/);
    assert.doesNotMatch(tile(host, 'Большой зал').attrs['aria-label'], /зовут/);
    fixture.handle.close();
});

test('the map of the house: what waits in each room, the signs of the errand, the match and the goal, a locked door (survey, 2026-12-30)', async () => {
    const {state} = house(), fixture = controller(state), host = fixture.host; await settle();
    const told = Object.fromEntries(['Библиотека', 'Большой зал', 'Зимний сад', 'Башня'].map(name => [name, tile(host, name).attrs['aria-label']]));
    assert.deepEqual(told, {'Библиотека': 'Библиотека, ты здесь, можно сделать: 1', 'Большой зал': 'Большой зал, есть что сличить, можно сделать: 1',
        'Зимний сад': 'Зимний сад, твоё задание, твоя личная цель, можно сделать: 3', 'Башня': 'Башня, заперто'});
    assert.equal(tile(host, 'Башня').style.props['grid-area'], '2 / 2 / span 1 / span 1');
    assert.equal(find(host, node => /^ncase-plan/.test(node.className || '')).children.filter(node => /^door/.test(node.className)).length, 3, 'a door between rooms that are joined');
    await tile(host, 'Зимний сад').click();
    assert.match(note(host), /Зимний сад идти через: Большой зал .*Здесь твоё задание\. .*К твоей цели: Забрать письмо .*Осмотреть шарф · Осмотреть кадку .*Идти сюда/);
    await tile(host, 'Башня').click();
    assert.match(note(host), /заперто, сейчас туда не попасть/); assert.doesNotMatch(note(host), /Идти сюда/);
    await tile(host, 'Башня').click();
    assert.equal(note(host), undefined, 'the second press closes the note');
    fixture.handle.close();
});

test('one press walks through every room on the way, for free, and stops where the house has changed', async () => {
    for (const shut of [false, true]) {
        const {state, move} = house(), sent = [];
        const fixture = controller(state, (url, init) => {
            if (url.endsWith('/intent')) { sent.push(init.body.selection_id); return {kind: 'proposal', proposal: {proposal_id: init.body.selection_id, selection_id: init.body.selection_id, cost: 0}}; }
            if (url.endsWith('/confirm')) {
                state.self.location = init.body.proposal_id.replace('pick-', '');
                state.menu = shut ? [move('library')] : [move('library'), move('garden')];
                return {receipt: {accepted: true}};
            }
        });
        await settle();
        await tile(fixture.host, 'Зимний сад').click();
        await find(fixture.host, node => node.tagName === 'button' && node.textContent === 'Идти сюда').click(); await settle();
        assert.deepEqual(sent, shut ? ['pick-hall'] : ['pick-hall', 'pick-garden']);
        assert.match(tile(fixture.host, shut ? 'Большой зал' : 'Зимний сад').attrs['aria-label'], /ты здесь/);
        fixture.handle.close();
    }
});

test('with no actions left the map still leads through the house and says when the room can be searched', async () => {
    const {state} = house(); state.self.ap = 0; state.menu = state.menu.filter(row => row.quote.kind === 'move');
    state.public.clock.closes_at = '2026-11-16T16:00:00Z';
    const fixture = controller(state); await settle();
    await tile(fixture.host, 'Зимний сад').click();
    assert.match(note(fixture.host), /Действия кончились: дойти можно, а осмотреть пока нет, новые действия придут (завтра )?в \d\d:\d\d\. .*Идти сюда/);
    fixture.handle.close();
});

test('finds to be matched lead from the board to their room on the map', async () => {
    const {state} = house(); state.self.matches = {rooms: ['hall'], here: []};
    const fixture = controller(state); await settle();
    const press = name => find(fixture.host, node => node.tagName === 'button' && node.textContent.trim() === name).click();
    await press('Улики'); await settle();
    await press('Большой зал'); await settle();
    assert.match(note(fixture.host), /Большой зал соседняя комната .*Здесь можно сличить находки\. .*Идти сюда/);
    fixture.handle.close();
});

test('own words: the host names what it understood, whatever kind of action it is, or asks to clarify', async () => {
    const quote = (kind, params, cost) => ({kind, params, selection_id: `pick-${kind}`, cost});
    const state = view(); state.public.locations.push({id: 'hall', name: 'Парадный зал'});
    state.self.observations = [{observation_id: 'ash', title: 'Тёплый пепел', kind: 'proof'}];
    state.menu = [{kind: 'choice', label: 'Осмотреть стол', quote: quote('act', {action_id: 'inspect_desk'}, 1)},
        {kind: 'choice', label: 'Парадный зал', quote: quote('move', {location: 'hall'}, 1)},
        {kind: 'choice', label: 'Опубликовать улику', quote: quote('pin', {observation_id: 'ash'}, 0)},
        {kind: 'choice', label: 'Что было ночью?', npc_title: 'Дворецкий', npc_character_id: 'butler', quote: quote('talk', {dialogue_id: 'd'}, 1)}];
    let answer;
    const fixture = controller(state, (url, init) => url.endsWith('/ai') ? HOSTED : url.endsWith('/intent') && init.body.text ? answer : undefined, {bootstrap: FREE_BOOT});
    await settle();
    const say = async (words, reply) => {
        answer = reply;
        const box = find(fixture.host, node => node.attrs?.['aria-label'] === 'Что ты хочешь сделать?'); box.value = words; box.events.input();
        await byText(fixture.host, 'Предложить действие').click(); await settle();
        return fixture.host.textContent;
    };
    const proposal = kind => ({kind: 'proposal', proposal: {proposal_id: `saved-${kind}`, selection_id: `pick-${kind}`, cost: kind === 'pin' ? 0 : 1}});
    for (const [kind, name] of [['act', 'Осмотреть стол'], ['move', 'Перейти: Парадный зал'], ['pin', 'На доску: Тёплый пепел'], ['talk', 'Что было ночью? · Дворецкий']]) {
        const text = await say('хочу', proposal(kind));
        assert.match(text, /Ведущий понял так/, kind);
        assert.ok(text.includes(`Предложенное действие: ${name}`), `${kind}: ${name}`);
        await byText(fixture.host, 'Отмена').click(); await settle();
    }
    let text = await say('спеть', {kind: 'clarification', code: 'choose_available_action'});
    assert.match(text, /Ведущий не понял/); assert.doesNotMatch(text, /Ведущий понял так/);
    // The host is telling a story: the same request waits for it, and the player sees that it is being read.
    const asked = () => fixture.calls.filter(call => call.url.endsWith('/intent'));
    const before = asked().length;
    answer = {kind: 'clarification', code: 'intent_pending'};
    const waiting = byText(fixture.host, 'Предложить действие').click(); await settle();
    assert.match(fixture.host.textContent, /Ведущий читает/);
    assert.equal(byText(fixture.host, 'Предложить действие'), undefined, 'one question at a time');
    answer = proposal('act'); await waiting; await settle();
    assert.match(fixture.host.textContent, /Ведущий понял так/);
    assert.equal(asked().length, before + 2);
    assert.equal(new Set(asked().slice(before).map(call => call.body.request_id)).size, 1, 'the wait does not become a second request');
    fixture.handle.close();
});

test('after the final the place shows no actions and no free intent box without a host', async () => {
    const state = view();
    state.public.final = {code: 'solved', at: '2026-11-20T10:00:00Z'};
    state.self.postmortem = {ending: {text: 'Финал'}, goal_results: [{account_id: VIEWER, met: true}, {account_id: 'other', met: false}],
        reward_facts: [{account_id: VIEWER, faction_won: true}],
        cast: [{character_id: 'lawyer', account_id: VIEWER, controller: 'player', faction: 'investigation', part: null},
            {character_id: 'maid', account_id: 'other', controller: 'player', faction: 'shadow', part: 'accomplice'},
            {character_id: 'owner', account_id: null, controller: 'npc', faction: 'shadow', part: 'culprit'},
            {character_id: 'cook', account_id: 'third', controller: 'player', faction: 'shadow', part: null}]};
    state.public.players = [{account_id: VIEWER, character_id: 'lawyer', name: 'Вера', status: 'active'}, {account_id: 'other', character_id: 'maid', name: 'Нина', status: 'active'}];
    state.public.looks = {lawyer: {title: 'Адвокат'}, maid: {title: 'Горничная'}, owner: {title: 'Хозяин'}};
    state.self.account_id = VIEWER; // the server always sends the viewer's account with the own view
    const fixture = controller(state); await settle();
    assert.doesNotMatch(fixture.host.textContent, /Осталось действий|Предложить действие|Осмотреть стол/);
    const all = fixture.host.textContent;
    assert.match(all, /Дело закрыто/);
    assert.match(all, /Адвокат · цель выполнена/);
    assert.match(all, /Твоя сторона победила/);
    assert.match(all, /Кто был кем/);
    assert.match(all, /Горничная.*Нина.*сообщник Тени.*Тень.*не вышло/s);
    assert.match(all, /Хозяин.*ведёт игра.*виновный/s);
    assert.match(all, /на стороне Тени/, 'a shadow hero by the case, not by the variant');
    assert.ok(button(fixture.host, 'Новое дело'), 'the room owner can start the next case from the finale');
    await button(fixture.host, 'Улики').click(); await settle();
    assert.ok(button(fixture.host, 'К итогу'), 'other tabs point to the finale instead of repeating it');
    assert.equal(button(fixture.host, 'Новое дело'), undefined, 'the finale tab alone offers the next case');
    assert.doesNotMatch(fixture.host.textContent, /Кто был кем/);
    fixture.handle.close();
});

test('shared scenes come from the verified pack, the played finale only from its sealed address', async () => {
    const crypto = require('node:crypto');
    const sort = value => Array.isArray(value) ? value.map(sort) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sort(value[key])])) : value;
    const manifest = {schema: 'nc-assets/2', world: 'manor_lake', files: {'assets/scene_ev_blizzard.webp': 'a'.repeat(64)}, assets: {
        manor_scene_ev_blizzard: {url: 'assets/scene_ev_blizzard.webp', alt: 'Метель'},
    }};
    const sealedUrl = `/app/night/sealed/${'c'.repeat(64)}.webp`;
    const digest = crypto.createHash('sha256').update(JSON.stringify(sort(manifest))).digest('hex');
    const pointer = `/app/night/packs/${digest}/assets.json`;
    const state = view();
    Object.assign(state.public, {world: 'manor_lake', art: {manifest_sha256: digest, manifest_url: pointer}, clock: {window_idx: 2, window_seq: 1, phase: 'investigation'}, chronicle: [
        {event_id: 'evt_window', kind: 'window', window_idx: 2, payload: {window_idx: 2}},
        {event_id: 'evt_scene', kind: 'scene', window_idx: 2, payload: {content_event_id: 'ev_blizzard', body: {text: 'Метель отрезала лодочный сарай.'}}, art: {asset_id: 'manor_scene_ev_blizzard', alt: 'Метель над озером'}},
        {event_id: 'evt_secret', kind: 'observation_granted', window_idx: 2, payload: {observation_id: 'SECRET_CANARY'}},
    ]});
    assert.deepEqual(JSON.parse(JSON.stringify(api.playerView(state).public.scenes)), [{event_id: 'evt_scene', window_idx: 2, body: {text: 'Метель отрезала лодочный сарай.'}, art: {asset_id: 'manor_scene_ev_blizzard', alt: 'Метель над озером'}}]);
    const images = host => { const found = []; const walk = node => { if (node.tagName === 'img') found.push(node); for (const child of node.children || []) if (child && child.children) walk(child); }; walk(host); return found; };
    const hook = url => url === pointer ? manifest : undefined;
    const live = controller(state, hook); await settle();
    assert.match(live.host.textContent, /Сейчас в усадьбе/);
    assert.match(live.host.textContent, /Метель отрезала лодочный сарай/);
    assert.doesNotMatch(live.host.textContent, /SECRET_CANARY/);
    const scene = images(live.host).find(node => node.className === 'ncase-scene-art');
    assert.equal(scene.src, `/app/night/packs/${digest}/assets/scene_ev_blizzard.webp`);
    assert.equal(scene.alt, 'Метель над озером');
    // The small picture opens over the whole screen, comes nearer by one more tap and goes away with the case (owner, 2026-12-26).
    find(live.host, node => node.tagName === 'button' && node.attrs['aria-label'] === 'Рассмотреть: Метель над озером').click();
    const look = live.doc.body.children.at(-1), glass = look.children[0];
    assert.deepEqual([look.attrs.role, look.attrs['aria-label'], glass.children[0].src], ['dialog', 'Метель над озером', scene.src]);
    glass.click(); assert.equal(glass.attrs['aria-label'], 'Отдалить');
    glass.click(); assert.equal(glass.attrs['aria-label'], 'Приблизить');
    let gone = false; look.remove = () => { gone = true; };
    live.handle.close(); assert.ok(gone);

    const over = view();
    Object.assign(over.public, {world: 'manor_lake', art: {manifest_sha256: digest, manifest_url: pointer}, final: {code: 'unresolved', at: '2026-11-20T10:00:00Z'}});
    over.self.postmortem = {ending: {text: 'Финал'}, variant_final_text: {text: 'Разгадка'}, variant_art: {asset_id: 'manor_scene_variant_b', alt: 'След по льду', url: sealedUrl}, goal_results: []};
    const done = controller(over, hook); await settle();
    // Mockup 14: the played variant's sealed picture is the finale hero, its alt is the hero's label.
    const finale = find(done.host, node => String(node.className).split(' ').includes('nc-hero') && node.attrs?.role === 'img');
    assert.equal(finale.style.props['--img'], `url(${sealedUrl})`);
    assert.equal(finale.attrs['aria-label'], 'След по льду');
    done.handle.close();

    const unknown = view();
    Object.assign(unknown.public, {world: 'manor_lake', art: {manifest_sha256: digest, manifest_url: pointer}});
    unknown.public.final = {code: 'unresolved', at: '2026-11-20T10:00:00Z'};
    // No sealed address, a pack id or a foreign address: no finale picture.
    for (const art of [{asset_id: 'manor_scene_ev_blizzard', alt: 'Из пака'}, {asset_id: 'manor_scene_variant_c', alt: 'x', url: 'https://example.com/a.webp'},
                       {asset_id: 'manor_scene_variant_c', alt: 'x', url: `/app/night/packs/${digest}/assets/scene_ev_blizzard.webp`}]) {
        unknown.self.postmortem = {ending: {text: 'Финал'}, variant_art: art, goal_results: []};
        const missing = controller(unknown, hook); await settle();
        assert.equal(find(missing.host, node => String(node.className).split(' ').includes('nc-hero') && node.attrs?.role === 'img'), undefined);
        assert.doesNotMatch(JSON.stringify(find(missing.host, node => String(node.className).split(' ').includes('nc-hero'))?.style?.props || {}), /example\.com|scene_ev_blizzard/);
        missing.handle.close();
    }
});

/* AI narrator access (NIGHT_CASE_AI_ACCESS §7): the host's choice before the start. */
function lobbyView() {
    return {game_id: 'game', mode: 'night_case', server_now: '2026-11-16T10:00:00Z', runtime_status: 'lobby',
        lobby: {lobby_revision: 4, seats: [{seat: '1', name: 'Хозяин', ready: true}], self_seat: '1', can_start: true, case: {title: 'Дело'}, self: {address_form: 'n'}},
        public: {clock: {window_idx: 0, window_seq: 0}}, self: null};
}
const plain = value => JSON.parse(JSON.stringify(value));
const AI_BOOT = {enabled: true, cases: [], viewer_account_id: VIEWER, capabilities: {ai_narrator: true}};
const byText = (host, text) => find(host, node => node.tagName === 'button' && node.textContent.trim() === text);
const byLabel = (host, label) => find(host, node => ['input', 'select'].includes(node.tagName) && node.attrs['aria-label'] === label);

test('without a standing AI host the lobby starts authored and calls "with AI" a request', async () => {
    const status = {status: 'authored', model_label: null, mode: 'authored', epoch: 2, host_ready: false, can_configure: true, staged_credential_id: null};
    const fixture = controller(lobbyView(), url => url.endsWith('/ai') ? status : url.endsWith('/start') ? {receipt: {accepted: true}} : undefined, {bootstrap: AI_BOOT});
    await settle();
    assert.equal(byText(fixture.host, 'Без ИИ').attrs['aria-pressed'], 'true');
    byText(fixture.host, 'С ИИ').click(); await settle();
    assert.match(fixture.host.textContent, /ИИ-ведущий пока не подключён/);
    byText(fixture.host, 'Без ИИ').click(); await settle();
    byText(fixture.host, 'Начать дело').click(); await settle();
    const start = fixture.calls.find(call => call.url.endsWith('/start'));
    assert.deepEqual(plain(start.body.params), {ai: {mode: 'authored', expected_epoch: 2, staged_credential_id: null}});
    fixture.handle.close();
});

test('the host picks the narrator in the lobby: a standing AI host is the default start option', async () => {
    const status = {status: 'authored', model_label: null, mode: 'authored', epoch: 2, host_ready: true, can_configure: true, staged_credential_id: null};
    const fixture = controller(lobbyView(), url => url.endsWith('/ai') ? status : url.endsWith('/start') ? {receipt: {accepted: true}} : undefined, {bootstrap: AI_BOOT});
    await settle();
    const group = find(fixture.host, node => node.attrs?.['aria-label'] === 'Кто ведёт партию');
    assert.ok(group, 'narrator choice is shown to the host');
    assert.equal(byText(fixture.host, 'С ИИ').attrs['aria-pressed'], 'true');
    byText(fixture.host, 'Начать дело').click(); await settle();
    const start = fixture.calls.find(call => call.url.endsWith('/start'));
    assert.deepEqual(plain(start.body.params), {ai: {mode: 'admin', expected_epoch: 2, staged_credential_id: null}});
    fixture.handle.close();
});

test('own key: sent once to the byok route, cleared from the form, then the start names the staged key', async () => {
    let status = {status: 'authored', model_label: null, mode: 'authored', epoch: 0, can_configure: true, staged_credential_id: null};
    const presets = {items: [{id: 'openai', preset_version: 1, required_fields: [], optional_fields: ['project_id'], models: [], manual_model_id: true}], byok_ready: true, reason: null};
    const fixture = controller(lobbyView(), url => {
        if (url === '/api/night-case/ai/presets') return presets;
        if (url.endsWith('/ai/byok')) { status = {...status, mode: 'byok', credential_configured: true, staged_credential_id: 'staged-1', expires_at: '2026-11-16T11:00:00Z'}; return {result: {staged_credential_id: 'staged-1'}}; }
        if (url.endsWith('/ai')) return status;
        if (url.endsWith('/start')) return {receipt: {accepted: true}};
        return undefined;
    }, {bootstrap: AI_BOOT});
    await settle();
    byText(fixture.host, 'Свой ключ').click(); await settle();
    byText(fixture.host, 'Начать дело').click(); await settle();
    assert.equal(fixture.calls.filter(call => call.url.endsWith('/start')).length, 0, 'no start without a staged key');
    byLabel(fixture.host, 'Модель (ID у провайдера)').value = 'model-x';
    const secret = byLabel(fixture.host, 'Ключ API');
    assert.equal(secret.type, 'password'); assert.equal(secret.autocomplete, 'new-password');
    secret.value = 'BYOK_SECRET_CANARY';
    byText(fixture.host, 'Подключить ключ').click(); await settle();
    const sent = fixture.calls.filter(call => call.url.endsWith('/ai/byok'));
    assert.equal(sent.length, 1);
    assert.deepEqual(plain({...sent[0].body, client_request_id: 'id'}), {expected_epoch: 0, client_request_id: 'id', settings: {preset: 'openai', model_id: 'model-x'}, secret: 'BYOK_SECRET_CANARY'});
    assert.equal(secret.value, '', 'the key does not stay in the form');
    byText(fixture.host, 'Начать дело').click(); await settle();
    const start = fixture.calls.find(call => call.url.endsWith('/start'));
    assert.deepEqual(plain(start.body.params), {ai: {mode: 'byok', expected_epoch: 0, staged_credential_id: 'staged-1'}});
    assert.equal(fixture.calls.filter(call => JSON.stringify(call.body || '').includes('BYOK_SECRET_CANARY')).length, 1);
    fixture.handle.close();
});

test('without the narrator capability the lobby has no AI choice and the start carries no options', async () => {
    const fixture = controller(lobbyView(), url => url.endsWith('/start') ? {receipt: {accepted: true}} : undefined);
    await settle();
    assert.equal(find(fixture.host, node => node.attrs?.['aria-label'] === 'Кто ведёт партию'), undefined);
    byText(fixture.host, 'Начать дело').click(); await settle();
    assert.deepEqual(plain(fixture.calls.find(call => call.url.endsWith('/start')).body.params), {});
    assert.equal(fixture.calls.some(call => call.url.includes('/ai')), false);
    fixture.handle.close();
});

test('a running game shows the narrator status to everyone, controls only to the starter', async () => {
    const running = view();
    const fixture = controller(running, url => url.endsWith('/ai') ? {status: 'pending', model_label: null} : undefined, {bootstrap: AI_BOOT});
    await settle();
    assert.match(fixture.host.textContent, /Ведущий: авторский текст, ждём ответа администратора/);
    fixture.handle.close();
});

const pick = (kind, label, params, id) => ({kind: 'choice', label, quote: {kind, params, selection_id: id, cost: 0}});
function removedView() {
    const state = view(); state.public.clock.window_idx = 4;
    state.self.account_id = VIEWER; state.self.status = 'ghost'; state.self.ap = 0;
    state.public.players = [{account_id: VIEWER, character_id: 'lawyer', name: 'Вера', status: 'ghost'},
        {account_id: 'other', character_id: 'maid', name: 'Нина', status: 'active'}, {account_id: 'third', character_id: 'cook', name: 'Олег', status: 'active'}];
    state.self.observations = [{observation_id: 'ledger', kind: 'proof', title: 'Книга ключей', body: {text: 'Запись о ключе'}}];
    state.public.looks = {lawyer: {title: 'Адвокат', title_forms: {acc: 'Адвоката'}}};
    state.public.chronicle = [{event_id: 'h1', kind: 'hearing', window_idx: 4, payload: {hearing_id: 'h', stage: 'closed', resolution: 'wrong', suspect: 'lawyer', resolve_window: 4}}];
    state.public.modules = {ghost_testimony: {questions: [{question_event_id: 'q1', asker_character: 'maid', ghost_character: 'lawyer', text: 'Ключ был у дворецкого?', window_idx: 4, answer_by: 5, answer: null, status: 'open'}]}};
    state.menu = [pick('ghost_share', 'На доску', {observation_id: 'ledger'}, 'share'),
        pick('ghost_whisper', 'Передать лично', {observation_id: 'ledger', recipient: 'maid'}, 'to-maid'),
        pick('ghost_whisper', 'Передать лично', {observation_id: 'ledger', recipient: 'cook'}, 'to-cook'),
        pick('testimony_answer', 'Ответить «да»', {question_event_id: 'q1', answer: 'yes'}, 'q1-yes'),
        pick('testimony_answer', 'Ответить «нет»', {question_event_id: 'q1', answer: 'no'}, 'q1-no')];
    return state;
}

test('a removed player has one action per window: a memory to the board or to one chosen player, or a yes/no answer', async () => {
    const fixture = controller(removedView()); await settle();
    const all = fixture.host.textContent;
    // Mockup 15: the own portrait muted over the place, the closed hearing as the reason, what is left, one action, the removed players' chat.
    assert.match(all, /Слушание закрыто · вечер 2-го дня.*Стол отстранил Адвоката/s);
    assert.ok(find(fixture.host, node => String(node.className).split(' ').includes('ncase-out-face')), 'the own portrait, muted');
    assert.match(all, /Что тебе осталось.*Ходить, говорить, обвинять, голосовать/s);
    assert.doesNotMatch(all, /[Пп]ризрак/, 'a case without mysticism never speaks of ghosts');
    assert.doesNotMatch(all, /Осталось действий/, 'a removed player has one action, not action points');
    assert.match(all, /Ключ был у дворецкого\?/);
    assert.match(all, /Обвинение поддержали, но ты не виновен/, 'the removed player sees why');
    assert.match(all, /Отстранённые.*за столом этого не видят/s, 'the removed players have their own chat');
    assert.ok(button(fixture.host, 'К переписке'));
    assert.equal(find(fixture.host, node => node.tagName === 'button' && node.textContent.includes('Осмотреть стол')), undefined);
    const to = byLabel(fixture.host, 'Кому передать лично'); to.value = 'cook'; to.events.change();
    await button(fixture.host, 'Улики').click(); await settle();
    await button(fixture.host, 'Место').click(); await settle();
    assert.notEqual(byLabel(fixture.host, 'Кому передать лично'), to, 'the screen was rebuilt');
    assert.equal(byLabel(fixture.host, 'Кому передать лично').value, 'cook', 'the chosen recipient survives a re-render');
    await button(fixture.host, 'Передать лично').click(); await settle();
    assert.equal(fixture.calls.find(row => row.url.endsWith('/intent')).body.selection_id, 'to-cook');
    assert.match(fixture.host.textContent, /единственное действие/);
    assert.doesNotMatch(fixture.host.textContent, /Это потратит|Это бесплатно/);
    await button(fixture.host, 'Подтвердить').click(); await settle();
    await button(fixture.host, 'Да').click(); await settle();
    assert.equal(fixture.calls.filter(row => row.url.endsWith('/intent')).at(-1).body.selection_id, 'q1-yes');
    fixture.handle.close();
});

test('a living player asks a removed one from the board for 1 action; a case with mysticism speaks of ghosts and signs', async () => {
    const state = removedView();
    state.self = {...state.self, account_id: 'other', character_id: 'maid', status: 'active', ap: 2, observations: []};
    state.menu = [{kind: 'form', entry_id: 'testimony_ask', label: 'testimony_ask', command_kind: 'testimony_ask', cost: 1, subject_ids: ['lawyer'], board_ids: [], hearing_id: null}];
    state.public.modules.ghost_visions = {signs: [{event_id: 'e9', sign_id: 'cold', character_id: 'lawyer', location: 'library', window_idx: 4, body: {text: 'В библиотеке гаснет свеча.'}}]};
    const fixture = controller(state, url => url.endsWith('/quote') ? {} : url.endsWith('/commands') ? {receipt: {accepted: true}} : undefined);
    await settle();
    await button(fixture.host, 'Улики').click(); await settle();
    const all = fixture.host.textContent;
    assert.match(all, /Вопросы призракам/);
    assert.match(all, /Библиотека: В библиотеке гаснет свеча\./);
    assert.match(all, /слова, а не доказательство/);
    find(fixture.host, node => node.tagName === 'textarea' && node.attrs['aria-label'] === 'Вопрос, на который можно ответить «да» или «нет»').value = '  Вы видели свет в окне?  ';
    await button(fixture.host, 'Спросить · 1 действие').click(); await settle();
    const sent = fixture.calls.find(row => row.url.endsWith('/commands'));
    assert.equal(sent.body.kind, 'testimony_ask');
    assert.deepEqual({...sent.body.params}, {ghost: 'lawyer', text: 'Вы видели свет в окне?'});
    await button(fixture.host, 'Гостиная').click(); await settle();
    assert.match(fixture.host.textContent, /Призраки разговаривают отдельно/);
    fixture.handle.close();
});

/* Live run of 2026-11-21 against the mockups: findings 1, 8 and 9. */
test('a frozen table offers «Я здесь» once, in its own notice', async () => {
    const state = view();
    state.public.clock.phase = 'frozen';
    state.menu.push({kind: 'choice', label: 'Я здесь', quote: {kind: 'seen', params: {}, selection_id: 'seen-selection', cost: 0}});
    const fixture = controller(state); await settle();
    assert.match(fixture.host.textContent, /Стол ждёт возвращения.*Дело остановилось/s);
    const buttons = []; (function walk(node) { if (node.tagName === 'button' && /Я здесь/.test(node.textContent)) buttons.push(node); node.children?.forEach?.(child => child.children && walk(child)); })(fixture.host);
    assert.equal(buttons.length, 1, 'one «Я здесь», in the dock');
    assert.match(fixture.host.textContent, /Первый вернувшийся запускает дело дальше/);
    await buttons[0].click(); await settle();
    assert.ok(fixture.calls.some(row => row.url.endsWith('/intent') && row.body.selection_id === 'seen-selection'));
    fixture.handle.close();
});

/* MQB-012 screens 14, 17, 18, 21–23. */
const nodesBy = (host, cls) => { const out = []; (function walk(node) { if (String(node.className).split(' ').includes(cls)) out.push(node); node.children?.forEach?.(child => child.children && walk(child)); })(host); return out; };
const buttonsOf = host => { const out = []; (function walk(node) { if (node.tagName === 'button') out.push(node.textContent.trim()); node.children?.forEach?.(child => child.children && walk(child)); })(host); return out; };
const dockOf = host => nodesBy(host, 'nc-dock')[0];

test('screen 14: the ending heads the finale, the own result, how the table decided, the true story and the cast; the next step is in the dock', async () => {
    const state = view();
    state.self.account_id = VIEWER;
    state.public.looks = {butler: {title: 'Дворецкий', title_forms: {acc: 'Дворецкого'}}, lawyer: {title: 'Адвокат'}};
    state.public.final = {code: 'solved', at: '2026-11-20T10:00:00Z'};
    state.self.postmortem = {code: 'solved', ending: {text: 'Исчезновение объяснено. Хозяин жив, и дом услышал правду.'}, variant_final_text: {text: 'Хозяина держал дворецкий.'},
        goal_results: [{account_id: VIEWER, met: true}], cast: [{character_id: 'lawyer', account_id: VIEWER, faction: 'investigation'}, {character_id: 'butler', account_id: null, faction: 'shadow', part: 'culprit'}],
        verdict: {via: 'final', suspect: 'butler', votes: 2, voters: 3, ballots: 3, key_proofs: [{observation_id: 'keys', title: 'Журнал ключей', on_board: true}, {observation_id: 'draft', title: 'Копия черновика', on_board: false}]}};
    const fixture = controller(state); await settle();
    const all = fixture.host.textContent;
    const hero = nodesBy(fixture.host, 'nc-hero')[0];
    assert.match(hero.textContent, /Дело раскрыто.*Исчезновение объяснено\..*Хозяин жив, и дом услышал правду\./s);
    assert.match(all, /Твой итог.*цель выполнена/s);
    assert.match(all, /Итоговое слушание.*Стол назвал Дворецкого: 2 голоса из 3\..*На доске были: Журнал ключей\..*Не хватило: Копия черновика\./s);
    assert.match(all, /Что случилось на самом деле.*Хозяина держал дворецкий\./s);
    assert.match(all, /Кто был кем.*виновный/s);
    assert.deepEqual(buttonsOf(dockOf(fixture.host)), ['К компаниям', 'Новое дело'], 'the room owner starts the next case');
    fixture.handle.close();
});

// After the end the host asks how it was, on the closing screen (application/night_case_survey.py).
const ASKED = {moment: 'Какой момент запомнился больше всего?', suspect: 'Кто казался тебе виновным и что сбило с толку?'};
const askPage = (key, number) => ({status: key ? 'open' : 'done', number, total: 4, question: key ? {id: key, text: ASKED[key]} : null});
function closedCase() {
    const state = view();
    state.runtime_status = 'finished';
    state.public.final = {code: 'solved', at: '2026-11-20T10:00:00Z'};
    state.self.postmortem = {code: 'solved', ending: {text: 'Дом услышал правду.'}, variant_final_text: {text: 'Хозяина держал дворецкий.'}, goal_results: [],
        cast: [{character_id: 'lawyer', account_id: VIEWER, faction: 'investigation'}]};
    return state;
}
const answerBox = host => find(host, node => node.tagName === 'textarea');

test('the closed case asks one question at a time and keeps what is typed until it is written', async () => {
    let page = askPage('moment', 1), offline = true; const sent = [];
    const fixture = controller(closedCase(), (url, init) => {
        if (!url.endsWith('/survey')) return undefined;
        if (init.method !== 'POST') return page;
        sent.push(init.body);
        if (offline) { const error = new Error('offline'); error.network = true; throw error; }
        page = sent.length === 2 ? askPage('suspect', 2) : askPage(null, 4);
        return page;
    });
    await settle();
    let all = fixture.host.textContent;
    assert.match(all, /Хозяина держал дворецкий\..*Ведущий спрашивает.*1 из 4.*Какой момент запомнился.*прочитает только автор игры.*Кто был кем/s, 'after the true story, before the cast');
    assert.equal(byText(fixture.host, 'Ответить').disabled, true, 'nothing to send yet');
    answerBox(fixture.host).value = 'Часы в гостиной'; answerBox(fixture.host).events.input();
    assert.equal(byText(fixture.host, 'Ответить').disabled, false);
    await byText(fixture.host, 'Ответить').click(); await settle();
    assert.match(fixture.host.textContent, /ответ не отправлен/);
    assert.equal(answerBox(fixture.host).value, 'Часы в гостиной', 'a lost answer stays in the box');
    offline = false;
    await byText(fixture.host, 'Ответить').click(); await settle();
    assert.deepEqual(JSON.parse(JSON.stringify(sent.at(-1))), {question: 'moment', text: 'Часы в гостиной'});
    assert.match(fixture.host.textContent, /2 из 4.*Кто казался тебе виновным/s);
    assert.equal(answerBox(fixture.host).value, '', 'the next question starts with an empty box');
    assert.doesNotMatch(fixture.host.textContent, /не отправлен/);
    await byText(fixture.host, 'Пропустить').click(); await settle();
    assert.deepEqual(JSON.parse(JSON.stringify(sent.at(-1))), {question: 'suspect', text: null});
    assert.match(fixture.host.textContent, /Спасибо, ответы записаны/);
    assert.equal(answerBox(fixture.host), undefined);
    fixture.handle.close();
});

test('a question answered in Telegram meanwhile is gone with its draft; a refusal and an old server ask nothing', async () => {
    let page = askPage('moment', 1);
    const fixture = controller(closedCase(), url => url.endsWith('/survey') ? page : undefined);
    await settle();
    answerBox(fixture.host).value = 'Часы'; answerBox(fixture.host).events.input();
    await fixture.handle.refresh(); await settle();
    assert.equal(answerBox(fixture.host).value, 'Часы', 'the same question keeps the draft through a poll');
    page = askPage('suspect', 2);
    await fixture.handle.refresh(); await settle();
    assert.match(fixture.host.textContent, /Кто казался тебе виновным/);
    assert.equal(answerBox(fixture.host).value, '', 'words about the first question do not slip under the second');
    fixture.handle.close();
    for (const answer of [{status: 'refused', number: 1, total: 4, question: null}, null]) {
        const quiet = controller(closedCase(), url => {
            if (!url.endsWith('/survey')) return undefined;
            if (!answer) { const error = new Error('gone'); error.status = 404; throw error; }
            return answer;
        });
        await settle();
        assert.match(quiet.host.textContent, /Кто был кем/);
        assert.doesNotMatch(quiet.host.textContent, /Ведущий спрашивает/);
        await quiet.handle.refresh(); await settle();
        assert.equal(quiet.calls.filter(row => row.url.endsWith('/survey')).length, 1, 'and it is not asked about again');
        quiet.handle.close();
    }
});

test('a running case asks nothing about itself', async () => {
    const fixture = controller(view()); await settle();
    assert.equal(fixture.calls.filter(row => row.url.endsWith('/survey')).length, 0);
    fixture.handle.close();
});

test('screen 17: a lost answer is repeated from the dock, «Отмена» drops it; the banner has no second «Повторить»', async () => {
    let offline = true;
    const fixture = controller(view(), url => { if (url.endsWith('/intent') && offline) { const error = new Error('offline'); error.network = true; throw error; } });
    await settle();
    await byText(fixture.host, 'Осмотреть стол').click(); await settle();
    assert.match(dockOf(fixture.host).textContent, /Осмотреть стол — ответ не дошёл · повтор не применится дважды/);
    assert.equal(buttonsOf(fixture.host).filter(label => label === 'Повторить').length, 1, 'one «Повторить», in the dock');
    offline = false;
    await button(dockOf(fixture.host), 'Повторить').click(); await settle();
    assert.equal(fixture.calls.filter(row => row.url.endsWith('/intent')).length, 2, 'the same request again');
    assert.doesNotMatch(fixture.host.textContent, /ответ не дошёл|не подтверждён/);
    fixture.handle.close();
});

test('screen 18: a case that does not open shows the silent line and one «Повторить»', async () => {
    const fixture = controller(view(), url => { if (url.includes('/night-case/game/') || url.includes('/view')) { const error = new Error('offline'); error.network = true; throw error; } });
    await settle();
    const all = fixture.host.textContent;
    assert.match(all, /Нет связи со столом.*Линия молчит.*Что сохранено/s);
    assert.deepEqual(buttonsOf(dockOf(fixture.host)), ['Повторить']);
    fixture.handle.close();
});

test('screen 21: the place leads to the archive; requests in transit and the answer with its copy to publish', async () => {
    const state = view(); state.public.clock.window_idx = 5;
    state.menu.push(choice('archive_request', 'Копия реестра завещаний', {query_id: 'will_register'}, 1));
    state.self.observations = [{observation_id: 'duty_roster', kind: 'proof', title: 'Лист обхода', body: {text: 'Два прохода сторожа'}}];
    state.self.modules = {archive_requests: {requests: [
        {query_id: 'rounds_register', label: 'Копия журнала обходов', status: 'delivered', requested_window: 4, answered_window: 5, body: {text: 'Копия нашлась в ящике.'}, observation_ids: ['duty_roster']},
        {query_id: 'owner_correspondence', label: 'Копия переписки хозяина', status: 'pending', requested_window: 5, answered_window: null, observation_ids: []}]}};
    state.menu.push(choice('pin', 'Опубликовать', {observation_id: 'duty_roster'}, 0));
    const fixture = controller(state); await settle();
    assert.match(fixture.host.textContent, /Архив.*в пути: 1/s);
    assert.equal(byText(fixture.host, 'Копия реестра завещаний'), undefined, 'the requests are on the archive screen, not on the place');
    await byText(fixture.host, 'Открыть архив').click(); await settle();
    assert.equal(find(fixture.host, node => node.attrs?.['aria-current'] === 'page').textContent.replace(/\d+$/, ''), 'Место');
    const all = fixture.host.textContent;
    assert.match(all, /Архивный фонд.*Запросить копию/s);
    assert.match(all, /В пути · ответ (завтра )?в \d\d:\d\d.*Копия переписки хозяина/s);
    assert.match(all, /Получено · утро 3-го дня.*Копия журнала обходов/s);
    assert.match(all, /Ответ архива.*Копия нашлась в ящике\..*Лист обхода.*архив · утро 3-го дня · видишь только ты/s);
    await find(fixture.host, node => node.tagName === 'button' && node.textContent.includes('Копия реестра завещаний')).click(); await settle();
    assert.equal(fixture.calls.find(row => row.url.endsWith('/intent')).body.selection_id, 'sel-archive_request-Копия реестра завещаний');
    assert.match(dockOf(fixture.host).textContent, /Копия реестра завещаний · 1 действие из 3/);
    assert.ok(button(dockOf(fixture.host), 'Запросить'));
    fixture.handle.close();
});

test('screen 22: own revisions side by side; the table theories with published links and one mark each', async () => {
    const state = view();
    state.self.observations = [{observation_id: 'draft_copy', kind: 'proof', title: 'Копия черновика'}, {observation_id: 'official_will_copy', kind: 'proof', title: 'Официальная папка'}];
    state.self.modules = {version_archive: {documents: [{id: 'official_doc', family: 'will', revision: 2, observation_id: 'official_will_copy'}, {id: 'draft_doc', family: 'will', revision: 1, observation_id: 'draft_copy'}], comparisons: []}};
    state.public.observations = [{observation_id: 'ice_steps', kind: 'proof', title: 'Следы на льду'}];
    state.public.modules = {version_archive: {theories: [{id: 'lake', title: 'Уход через озеро', body: {text: 'Ушёл по льду.'}, state: 'archived', links: [{observation_id: 'ice_steps', relation: 'contradicts'}]},
        {id: 'inside', title: 'Укрытие внутри дома', body: {text: 'Служебный маршрут.'}, state: 'active', links: []}]}};
    state.menu.push(choice('version_mark', 'Вернуть', {version_id: 'lake', state: 'active'}), choice('version_mark', 'В архив', {version_id: 'inside', state: 'archived'}));
    const fixture = controller(state); await settle();
    await button(fixture.host, 'Улики').click(); await settle();
    const all = fixture.host.textContent;
    assert.match(all, /Редакции завещания.*Редакция 1.*Копия черновика.*Редакция 2.*Официальная папка/s);
    const theories = nodesBy(fixture.host, 'ncase-theory');
    assert.equal(theories.length, 2);
    assert.match(theories[0].textContent, /Уход через озеро.*в архиве.*противоречит: Следы на льду.*Вернуть версию/s);
    assert.ok(String(theories[0].className).includes('archived'));
    assert.match(theories[1].textContent, /Укрытие внутри дома.*активная.*В архив/s);
    fixture.handle.close();
});

test('screen 23: a closed letter is offered on the place; accept or refuse in the dock, at once and for free', async () => {
    const state = view();
    state.public.looks = {butler: {title: 'Дворецкий'}};
    state.self.personal = {offers: [{offer_event_id: 'offer1', from_character: 'butler', original_id: 'letter', body: null, window_idx: 3}]};
    state.menu.push(choice('story_reply', 'Принять письмо', {offer_event_id: 'offer1', accept: true}), choice('story_reply', 'Отклонить письмо', {offer_event_id: 'offer1', accept: false}));
    const fixture = controller(state, url => url.endsWith('/confirm') ? {receipt: {accepted: true}} : undefined); await settle();
    assert.match(fixture.host.textContent, /Письмо.*Дворецкий оставил тебе закрытое письмо/s);
    assert.match(dockOf(fixture.host).textContent, /Решение только твоё · действий не тратит/);
    assert.deepEqual(buttonsOf(dockOf(fixture.host)), ['Отклонить письмо', 'Принять письмо']);
    await button(dockOf(fixture.host), 'Принять письмо').click(); await settle();
    assert.equal(fixture.calls.find(row => row.url.endsWith('/intent')).body.selection_id, 'sel-story_reply-Принять письмо');
    assert.ok(fixture.calls.some(row => row.url.endsWith('/confirm')), 'no second confirmation step');
    fixture.handle.close();
});

test('an unconfirmed write shows one banner with retry and no second error alert', async () => {
    const fixture = controller(view(), url => { if (url.endsWith('/intent')) { const error = new Error('offline'); error.network = true; throw error; } });
    await settle();
    await byText(fixture.host, 'Осмотреть стол').click(); await settle();
    assert.match(fixture.host.textContent, /Запрос ещё не подтверждён сервером/);
    assert.doesNotMatch(fixture.host.textContent, /Нет связи/);
    fixture.handle.close();
});

test('a lobby seat stored as a service id is shown as a numbered player', async () => {
    const state = lobbyView();
    state.lobby.seats.push({seat: 'seat02', name: 'seat02', ready: false});
    const fixture = controller(state, undefined, {bootstrap: AI_BOOT}); await settle();
    assert.match(fixture.host.textContent, /Игрок 2/);
    assert.doesNotMatch(fixture.host.textContent, /seat02/);
    fixture.handle.close();
});

test('people nearby come by portrait with the player plate; a hero removed by the table is darkened', async () => {
    const crypto = require('node:crypto');
    const sort = value => Array.isArray(value) ? value.map(sort) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sort(value[key])])) : value;
    const manifest = {schema: 'nc-assets/2', world: 'manor_lake', files: {'assets/character_cook.webp': 'a'.repeat(64), 'assets/character_maid.webp': 'b'.repeat(64)}, assets: {
        manor_char_cook: {url: 'assets/character_cook.webp', alt: 'Повар'}, manor_char_maid: {url: 'assets/character_maid.webp', alt: 'Горничная'}}};
    const digest = crypto.createHash('sha256').update(JSON.stringify(sort(manifest))).digest('hex'), pointer = `/app/night/packs/${digest}/assets.json`;
    const state = view();
    Object.assign(state.public, {world: 'manor_lake', art: {manifest_sha256: digest, manifest_url: pointer},
        players: [{account_id: 'other', character_id: 'maid', name: 'Нина', status: 'ghost'}],
        looks: {cook: {id: 'base', title: 'Повар', art: {asset_id: 'manor_char_cook'}}, maid: {id: 'base', title: 'Горничная', art: {asset_id: 'manor_char_maid'}}}});
    state.self.nearby = [{character_id: 'cook', name: 'Пётр Ильич', controller: 'npc'}, {character_id: 'maid', name: 'Нина', controller: 'player'}];
    const live = controller(state, url => url === pointer ? manifest : undefined); await settle();
    const people = find(live.host, node => node.className === 'ncase-people');
    assert.ok(people, 'the people nearby are a list of portraits');
    assert.match(people.textContent, /Повар/); assert.match(people.textContent, /ведёт игра/); assert.match(people.textContent, /Нина/);
    const darkened = find(people, node => /ncase-out/.test(node.className));
    assert.equal(darkened?.children[0]?.src, `/app/night/packs/${digest}/assets/character_maid.webp`);
    live.handle.close();
});

/* MQB-012 screens 12–13: hearings by portrait on their own screen; claims are shown but cannot be cited; the vote is in the dock. */
function hearingState(phase) {
    const state = view(); state.public.clock.window_idx = 3;
    state.public.players = [{account_id: VIEWER, character_id: 'lawyer', name: 'Вера', status: 'active'}, {account_id: 'other', character_id: 'maid', name: 'Нина', status: 'active'}];
    state.public.looks = {lawyer: {title: 'Адвокат'}, maid: {title: 'Горничная'}, butler: {title: 'Дворецкий', title_forms: {acc: 'Дворецкого'}}};
    state.public.board = [{id: 'b1', owner_account_id: 'other', kind: 'proof', observation_id: 'note', observation: {observation_id: 'note', kind: 'proof', title: 'Журнал ключей', body: {text: 'Выдачи ключей'}}},
        {id: 'b2', owner_account_id: VIEWER, kind: 'claim', observation_id: null, text: 'Хозяин ушёл по льду'}];
    if (phase === 'final_hearing') {
        state.public.clock.phase = 'final_hearing';
        state.public.final_hearing = {voters: 2, ballots: 1};
        state.menu = [{kind: 'form', entry_id: 'final_vote', label: 'final_vote', command_kind: 'final_vote', cost: 0, subject_ids: ['maid', 'butler'], board_ids: ['b1', 'b2'], hearing_id: null}];
    } else {
        state.public.hearing = {id: 'h1', accuser: 'other', suspect: 'butler', opened_window: 3, resolve_window: 4, initial_citations: ['b1'], voters: 2, votes_cast: 1};
        state.menu = [{kind: 'form', entry_id: 'vote', label: 'vote', command_kind: 'vote', cost: 0, subject_ids: [], board_ids: ['b1', 'b2'], hearing_id: 'h1'}];
    }
    return state;
}
const citeRowsOf = host => { const rows = []; (function walk(node) { if (String(node.className).split(' ').includes('ncase-cite')) rows.push(node); node.children?.forEach?.(child => child.children && walk(child)); })(host); return rows; };
const accepting = url => url.endsWith('/quote') ? {} : url.endsWith('/commands') ? {receipt: {accepted: true}} : undefined;

test('screen 12: the hearing has its own screen — who accuses whom by portrait, the attached evidence, the vote in the dock', async () => {
    const fixture = controller(hearingState('hearing'), accepting);
    await settle();
    await button(fixture.host, 'Открыть слушание').click(); await settle();
    assert.equal(find(fixture.host, node => node.attrs?.['aria-current'] === 'page').textContent.replace(/\d+$/, ''), 'Улики', 'the hearing belongs to «Улики»');
    assert.match(fixture.host.textContent, /Слушание · решение (завтра )?в \d\d:\d\d/);
    assert.match(fixture.host.textContent, /Горничная обвиняет Дворецкого/);
    const accuse = find(fixture.host, node => String(node.className).split(' ').includes('ncase-accuse'));
    assert.ok(accuse, 'who accuses whom');
    assert.match(accuse.textContent, /Горничная.*Нина.*обвиняет.*Дворецкий.*ведёт игра.*обвиняемый/s);
    assert.match(fixture.host.textContent, /Приложенные улики.*Журнал ключей/s);
    assert.equal(citeRowsOf(fixture.host).filter(row => row.disabled).length, 1, 'the claim cannot be cited');
    assert.match(fixture.host.textContent, /Сдали голос 1 из 2 · кто как голосовал, не видно/);
    citeRowsOf(fixture.host).find(row => !row.disabled).click();
    assert.ok(button(fixture.host, 'Возражаю'));
    await button(fixture.host, 'Поддержать').click(); await settle();
    const sent = fixture.calls.find(row => row.url.endsWith('/commands'));
    assert.equal(sent.body.kind, 'vote');
    assert.deepEqual({...sent.body.params, citations: [...sent.body.params.citations]}, {hearing_id: 'h1', choice: 'support', citations: ['b1']});
    fixture.handle.close();
});

test('screen 13: the final hearing picks a hero tile, cites proofs only and votes from the dock', async () => {
    const fixture = controller(hearingState('final_hearing'), accepting);
    await settle();
    await button(fixture.host, 'Перейти к голосованию').click(); await settle();
    assert.match(fixture.host.textContent, /Итоговое слушание · сдали 1 из 2/);
    assert.equal(citeRowsOf(fixture.host).filter(row => row.disabled).length, 1, 'the claim row is disabled');
    const tile = find(fixture.host, node => node.attrs?.['aria-label'] === 'Выбрать: Дворецкий');
    assert.ok(tile); tile.click(); await settle();
    assert.equal(find(fixture.host, node => node.attrs?.['aria-label'] === 'Выбрать: Дворецкий').attrs['aria-pressed'], 'true');
    citeRowsOf(fixture.host).find(row => !row.disabled).click();
    await button(fixture.host, 'Отдать голос: Дворецкий').click(); await settle();
    const sent = fixture.calls.find(row => row.url.endsWith('/commands'));
    assert.equal(sent.body.kind, 'final_vote');
    assert.deepEqual({...sent.body.params, citations: [...sent.body.params.citations]}, {citations: ['b1'], suspect: 'butler'});
    fixture.handle.close();
});

test('the accused sees the charge and can only object (finding 3)', async () => {
    const state = view();
    state.public.players = [{account_id: VIEWER, character_id: 'lawyer', name: 'Вера', status: 'active'}, {account_id: 'other', character_id: 'maid', name: 'Нина', status: 'active'}];
    state.public.hearing = {id: 'h1', accuser: 'other', suspect: 'lawyer', resolve_window: 4, initial_citations: []};
    state.menu = [{kind: 'form', entry_id: 'vote', label: 'vote', command_kind: 'vote', cost: 0, subject_ids: [], board_ids: [], hearing_id: 'h1'}];
    const fixture = controller(state); await settle();
    await button(fixture.host, 'Открыть слушание').click(); await settle();
    assert.match(fixture.host.textContent, /Обвиняют тебя/);
    assert.ok(button(fixture.host, 'Возражаю'));
    assert.equal(button(fixture.host, 'Поддержать'), undefined);
    fixture.handle.close();
});

test('the chronicle declines by the character (owner B1): the hero in the case form, the own verb by the own hero', async () => {
    const state = view();
    state.self.account_id = VIEWER;
    state.self.role = {title: 'Экономка', gender: 'f'};
    state.public.players = [{account_id: VIEWER, character_id: 'housekeeper', name: 'Петя', status: 'active'}];
    state.public.looks = {housekeeper: {title: 'Экономка', gender: 'f', title_forms: {acc: 'Экономку', dat: 'Экономке', gen: 'Экономки'}},
        butler: {title: 'Дворецкий', gender: 'm', title_forms: {acc: 'Дворецкого', dat: 'Дворецкому', gen: 'Дворецкого'}}};
    const items = [{event_id: 'e1', kind: 'hearing', window_idx: 3, payload: {stage: 'opened', suspect: 'housekeeper'}},
        {event_id: 'e2', kind: 'ghost_whispered', window_idx: 4, payload: {recipient_character: 'butler', observation_id: 'x'}}];
    const fixture = controller(state, url => url.includes('/history?') ? {items, next_cursor: null} : undefined); await settle();
    await button(fixture.host, 'Досье').click(); await settle();
    const all = fixture.host.textContent;
    assert.match(all, /Открыто слушание: обвиняют Экономку\./);
    assert.match(all, /Ты передала Дворецкому лично/);
    assert.doesNotMatch(all, /Петя\./, 'the player name is not used as the hero');
    fixture.handle.close();
});

test('the ⚙ menu has glyphs and switches music through the account preference, not the player (mockup 19)', async () => {
    const fixture = controller(view(), url => url.startsWith('/api/account/game-preferences') ? {account_id: VIEWER, game_preferences: {music: false}} : undefined);
    let on = true;
    fixture.kit.musicOn = () => on;
    await settle();
    const ids = fixture.menu.items.map(item => item.id);
    assert.ok(ids.includes('night-case-rules') && ids.includes('night-case-contrast') && ids.includes('night-case-refresh'));
    assert.ok(fixture.menu.items.every(item => item.icon), 'every game item has a glyph');
    const music = fixture.menu.items.find(item => item.id === 'night-case-music');
    assert.ok(music, 'the music switch is in the menu once the kit can say whether music is on');
    assert.equal(music.toggle(), true);
    await music.onSelect(); await settle();
    const saved = fixture.calls.find(row => row.url.startsWith('/api/account/game-preferences'));
    assert.deepEqual(JSON.parse(JSON.stringify(saved.body)), {account_id: VIEWER, game_preferences: {music: false}});
    assert.equal(fixture.zoneApi.get().gamePreferences.music, false);
    fixture.handle.close();
});

test('the volume is moved in the ⚙ menu, heard at once and saved once to the profile value', async () => {
    let refuse = false;
    const fixture = controller(view(), (url, init) => { if (!url.startsWith('/api/account/game-preferences')) return undefined;
        if (refuse) throw Object.assign(new Error('no'), {status: 500});
        return {account_id: VIEWER, game_preferences: {music: true, ...init.body.game_preferences}}; });
    let on = true; fixture.kit.musicOn = () => on; fixture.kit.music.volume = 0.15;
    await settle();
    const item = () => fixture.menu.items.find(row => row.id === 'night-case-volume'), saved = () => fixture.calls.filter(row => row.url.startsWith('/api/account/game-preferences'));
    const heard = () => fixture.zoneApi.get().gamePreferences.music_volume;
    assert.deepEqual([item().range.min, item().range.max, item().range.get()], [0, 100, 15], 'starts from what is heard now');
    assert.equal(item().hidden(), false); on = false; assert.equal(item().hidden(), true, 'nothing to turn while music is off');
    for (const value of [20, 45, 70]) { item().range.set(value, false); assert.equal(heard(), value); }
    assert.equal(saved().length, 0, 'not a request for every step');
    await item().range.set(70, true); await settle();
    assert.deepEqual(JSON.parse(JSON.stringify(saved().map(row => row.body.game_preferences))), [{music_volume: 70}]);
    await item().range.set(0, true); await settle();
    assert.equal(heard(), 0); assert.equal(item().range.text(0), 'без звука');
    refuse = true; item().range.set(30, false); await item().range.set(35, true); await settle();
    assert.equal(heard(), 0, 'refused: back to what is saved');
    fixture.handle.close();
});

/* Mockup screens 4–5: the free-seating lobby draws seats as hero portraits and a hero with several characters opens its own pick. */
function openLobbyFixture() {
    const crypto = require('node:crypto');
    const sort = value => Array.isArray(value) ? value.map(sort) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sort(value[key])])) : value;
    const ids = ['housekeeper', 'housekeeper__f62', 'investigator', 'host'];
    const manifest = {schema: 'nc-assets/2', world: 'manor_lake', files: Object.fromEntries(ids.map((name, i) => [`assets/character_${name}.webp`, String(i + 1).repeat(64)])),
        assets: Object.fromEntries(ids.map(name => [`manor_char_${name}`, {url: `assets/character_${name}.webp`, alt: name}]))};
    const digest = crypto.createHash('sha256').update(JSON.stringify(sort(manifest))).digest('hex'), pointer = `/app/night/packs/${digest}/assets.json`;
    const state = {game_id: 'game', mode: 'night_case', server_now: '2026-11-26T10:00:00Z', runtime_status: 'ok',
        public: {world: 'manor_lake', style_pack: null, art: {manifest_sha256: digest, manifest_url: pointer}},
        lobby: {lobby_revision: 7, seating: 'open', case: {title: 'Усадьба'}, timezone: 'Europe/Moscow', windows: {slots: ['09:00', '19:00'], count: 14},
            allowed_counts: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12], can_start: false, self_seat: '1', self: {name: 'Вера', address_form: 'f', ready: false},
            seats: [{seat: '1', name: 'Вера', ready: false, character_id: null, look_id: null}, {seat: '2', name: 'Нина', ready: true, character_id: 'investigator', look_id: null}],
            heroes: [{id: 'housekeeper', title: 'Экономка', multiple: true, looks: [
                {id: 'base', gender: 'f', age: 47, title: 'Экономка', name: 'Агата Карловна Линд', art: {asset_id: 'manor_char_housekeeper', alt: 'Портрет: Экономка'}, public: {text: 'Ключи от всего дома носит на поясе.'}},
                {id: 'f62', gender: 'f', age: 62, title: 'Экономка', name: 'Марфа Савельевна Тюрина', art: {asset_id: 'manor_char_housekeeper__f62', alt: 'Портрет: Экономка'}}]},
                {id: 'investigator', title: 'Следователь', multiple: false, looks: [{id: 'base', gender: 'm', age: 40, title: 'Следователь', name: 'Карл Ээрола', art: {asset_id: 'manor_char_investigator'}}]}],
            npc_heroes: [{id: 'host', title: 'Хозяин усадьбы', art: {asset_id: 'manor_char_host'}}, {id: 'hunter', title: 'Охотник', art: null}]}};
    return {state, manifest, pointer};
}
const nodesOf = (host, test) => { const out = []; const walk = node => { if (node instanceof Node) { if (test(node)) out.push(node); node.children.forEach(walk); } }; walk(host); return out; };
const heroCards = host => nodesOf(host, node => /^ncase-hero\b/.test(node.className));

test('the lobby seats are hero portraits with the player plate, the ready bar and who the game always plays (mockup 4)', async () => {
    const {state, manifest, pointer} = openLobbyFixture();
    const fixture = controller(state, url => url === pointer ? manifest : undefined); await settle();
    const text = fixture.host.textContent;
    assert.match(text, /Сбор открыт · за столом 2/);
    assert.match(text, /Готовы 1 из 2/);
    assert.equal(find(fixture.host, node => node.className === 'nc-track')?.dataset.ready, '1');
    const [housekeeper, investigator] = heroCards(fixture.host);
    assert.match(housekeeper.textContent, /Экономка/);
    assert.match(housekeeper.textContent, /47 или 62 года · 2 персонажа/);
    assert.match(find(housekeeper, node => node.tagName === 'img').src, /character_housekeeper\.webp$/);
    assert.equal(housekeeper.disabled, false);
    // A seat another player took carries their plate and is closed.
    assert.equal(investigator.className, 'ncase-hero taken');
    assert.equal(investigator.disabled, true);
    assert.match(find(investigator, node => node.className === 'ncase-plate').textContent, /Нина/);
    assert.match(investigator.textContent, /Карл Ээрола, 40 лет/);
    assert.match(text, /Любое свободное место/);
    assert.match(text, /Здесь: ты\./);
    assert.match(text, /Этих двоих всегда ведёт игра: хозяин усадьбы и охотник\./);
    assert.match(text, /Каждый день в 09:00 и 19:00, по три за раз\..*Время по поясу Europe\/Moscow.*около 7 дней/);
    assert.match(text, /Неистраченные действия пропадают/);
    const dock = find(fixture.host, node => node.className === 'nc-dock');
    assert.match(dock.textContent, /Ты на любом свободном месте · ещё не готова · ты хозяин стола/);
    assert.ok(find(dock, node => node.tagName === 'button' && node.textContent === 'Начать дело'));
    assert.doesNotMatch(text, /облик/i);
    fixture.handle.close();
});

test('a hero with two characters opens the pick: two portraits, «Любой из двух» and «Сесть: имя» (mockup 5)', async () => {
    const {state, manifest, pointer} = openLobbyFixture(), stack = [];
    const nav = {push(entry) { stack.push(entry); }, pop(id) { const at = stack.findIndex(entry => entry.id === id); if (at >= 0) stack.splice(at, 1); }};
    const fixture = controller(state, url => url === pointer ? manifest : url.endsWith('/seat') ? {receipt: {accepted: true}} : undefined, {nav}); await settle();
    await heroCards(fixture.host)[0].click(); await settle();
    const text = fixture.host.textContent;
    assert.match(text, /Место «Экономка» · 2 персонажа/);
    assert.match(text, /Кого ты играешь\?/);
    assert.match(text, /Ключи от всего дома носит на поясе\./);
    assert.ok(stack.some(entry => entry.id === 'night-case-pick'));
    const looks = nodesOf(fixture.host, node => node.className === 'ncase-look');
    assert.equal(looks.length, 2);
    assert.match(looks[1].textContent, /Марфа Савельевна Тюрина, 62/);
    assert.match(looks[1].textContent, /она · экономка/);
    assert.equal(looks[0].attrs['aria-pressed'], 'true');
    assert.ok(find(fixture.host, node => node.tagName === 'button' && node.textContent === 'Любой из двух'));
    await looks[1].click(); await settle();
    const sit = find(fixture.host, node => node.tagName === 'button' && node.textContent === 'Сесть: Марфа Савельевна Тюрина');
    assert.ok(sit);
    await sit.click(); await settle();
    const seat = fixture.calls.find(call => call.url.endsWith('/seat'));
    assert.deepEqual(JSON.parse(JSON.stringify(seat.body.params)), {character_id: 'housekeeper', look_id: 'f62'});
    assert.equal(seat.body.expected_lobby_revision, 7);
    assert.ok(!stack.some(entry => entry.id === 'night-case-pick'));
    assert.doesNotMatch(text, /облик/i);
    fixture.handle.close();
});

test('the owner sees which chats the host writes to and links one more from the lobby and from the running case', async () => {
    const {state, manifest, pointer} = openLobbyFixture(), link = 'https://t.me/QuizzyBot?startgroup=delo-room', opened = [];
    const room = {id: 'room', title: 'Друзья', role: 'owner', telegram: {chats: [], known: true, link}};
    const answer = url => url === pointer ? manifest : url === '/api/guest/rooms/room' ? {...room} : undefined;
    const telegram = () => ({initData: 'signed', openTelegramLink: url => opened.push(url)});
    const cardOf = fixture => find(fixture.host, node => node.className === 'nc-card' && /Чаты в Telegram/.test(node.textContent));
    const press = (fixture, label) => find(fixture.host, node => node.tagName === 'button' && node.textContent === label).click();

    const lobby = controller(state, answer, {telegram}); await settle();
    assert.match(cardOf(lobby).textContent, /не пишет ни в один чат/);
    await press(lobby, 'Подключить чат');
    assert.deepEqual(opened, [link]);
    // Telegram has brought the bot there: the next poll finds the chat, says so and stops asking.
    room.telegram = {...room.telegram, chats: ['Наши']};
    [...lobby.intervals][0](); await settle();
    assert.match(lobby.host.textContent, /Чат «Наши» подключён/);
    assert.match(cardOf(lobby).textContent, /Подключить ещё чат/);
    const reads = () => lobby.calls.filter(call => call.url === '/api/guest/rooms/room').length, before = reads();
    [...lobby.intervals][0](); await settle();
    assert.equal(reads(), before);
    lobby.handle.close();

    const running = controller(view(), answer, {telegram}); await settle();
    const item = running.menu.items.find(entry => entry.id === 'night-case-chats');
    assert.equal(item.label, 'Чаты в Telegram');
    item.onSelect(); await settle();
    assert.match(cardOf(running).textContent, /Наши/);
    running.handle.close();

    // An owner Telegram does not know is told what to do; whoever is not the owner sees nothing of it.
    room.telegram = {chats: [], known: false, link: null};
    const guest = controller(state, answer, {telegram}); await settle();
    assert.match(cardOf(guest).textContent, /войди в игру через Telegram/);
    assert.equal(find(cardOf(guest), node => node.tagName === 'button'), undefined);
    guest.handle.close();
    delete room.telegram; room.role = 'member';
    const member = controller(view(), answer, {telegram}); await settle();
    assert.equal(member.menu.items.some(entry => entry.id === 'night-case-chats'), false);
    member.handle.close();
});

test('the ready toggle in the dock sends the name and address typed in the lobby', async () => {
    const {state, manifest, pointer} = openLobbyFixture();
    const fixture = controller(state, url => url === pointer ? manifest : url.endsWith('/ready') ? {receipt: {accepted: true}} : undefined); await settle();
    find(fixture.host, node => node.attrs?.['aria-label'] === 'Имя в этой партии').value = 'Вера К.';
    await find(fixture.host, node => node.tagName === 'button' && node.textContent === 'Я готова').click(); await settle();
    const ready = fixture.calls.find(call => call.url.endsWith('/ready'));
    assert.deepEqual(JSON.parse(JSON.stringify(ready.body.params)), {name: 'Вера К.', address_form: 'f', ready: true});
    fixture.handle.close();
});

test('the lobby talk shows the hero and the player plate, sends a line and keeps the draft for players only (mockup 4)', async () => {
    const {state, manifest, pointer} = openLobbyFixture();
    state.lobby.chat = [
        {id: 'm1', name: 'Нина', character_id: 'investigator', look_id: null, text: 'Беру следователя. Стартуем вечером?', at: '2026-11-26T09:58:00Z', mine: false},
        {id: 'm2', name: 'Вера', character_id: null, look_id: null, text: 'Да, в семь.', at: '2026-11-26T09:59:00Z', mine: true}];
    const fixture = controller(state, url => url === pointer ? manifest : url.endsWith('/lobby-chat') ? {message: {id: 'm3'}, chat: []} : undefined); await settle();
    const card = find(fixture.host, node => node.className === 'nc-card' && /Обсуждение/.test(node.textContent));
    assert.ok(card);
    const lines = nodesOf(card, node => /^nc-msg\b/.test(node.className));
    assert.equal(lines.length, 2);
    assert.match(lines[0].textContent, /Следователь\s+Нина\s+Беру следователя/);
    assert.match(find(lines[0], node => node.tagName === 'img').src, /character_investigator\.webp$/);
    assert.equal(lines[1].className, 'nc-msg mine');
    assert.match(lines[1].textContent, /Любое место\s+ты\s+Да, в семь\./);
    const input = find(card, node => node.attrs?.['aria-label'] === 'Сообщение в обсуждении');
    input.value = '  Я за экономку  '; await input.events.input();
    await input.events.keydown({key: 'Enter'}); await settle();
    const sent = fixture.calls.find(call => call.url.endsWith('/lobby-chat'));
    assert.ok(sent, 'Enter sends the line');
    assert.equal(sent.body.text, 'Я за экономку');
    assert.match(sent.body.command_id, /^request-/);
    assert.equal(sent.url, '/api/night-case/games/game/lobby-chat');
    fixture.handle.close();
});

test('a company member who has not joined reads the lobby talk but has no field to write', async () => {
    const {state, manifest, pointer} = openLobbyFixture();
    state.lobby.self_seat = null; state.lobby.self = null;
    state.lobby.chat = [{id: 'm1', name: 'Нина', character_id: 'investigator', look_id: null, text: 'Ждём ещё одного.', at: '2026-11-26T09:58:00Z', mine: false}];
    const fixture = controller(state, url => url === pointer ? manifest : undefined); await settle();
    assert.match(fixture.host.textContent, /Ждём ещё одного\./);
    assert.match(fixture.host.textContent, /Писать могут игроки за столом\./);
    assert.equal(find(fixture.host, node => node.attrs?.['aria-label'] === 'Сообщение в обсуждении'), undefined);
    fixture.handle.close();
});

test('«Открытые сборы» on the root: case tables of other companies, «Смотреть» enters without a code (mockup 1)', async () => {
    const fixture = controller(view(), url => {
        if (url === '/api/guest/rooms') return {items: []};
        if (url === '/api/guest/rooms/open') return {items: [
            {room_id: 'north', title: 'Северный клуб', game: 'night_case', case_title: 'Хозяин исчез', host_name: 'Вера', seated: 5, capacity: 12, world: 'manor_lake', world_age: 12, joined: false},
            {room_id: 'full', title: 'Полный стол', game: 'night_case', case_title: 'Хозяин исчез', host_name: 'Олег', seated: 12, capacity: 12, joined: false},
            {room_id: 'mafia', title: 'Стол мафии', host_name: 'Гость', seated: 2, capacity: 12, joined: false}]};
        if (url.endsWith('/join-open')) return {room: {id: 'north', title: 'Северный клуб', role: 'member'}, joined: true, seat: null};
        if (url === '/api/guest/rooms/north') return {id: 'north', title: 'Северный клуб', role: 'member'};
        if (url === '/api/rooms/north/night-case/current') return {game_id: null};
        return undefined;
    }, {target: null});
    await settle();
    const text = fixture.host.textContent;
    assert.match(text, /Открытые сборы/);
    assert.match(text, /Хозяин исчез · свободно 7 мест · хозяин Вера/);
    assert.match(text, /Полный стол.*стол полон/s);
    assert.doesNotMatch(text, /Стол мафии/, 'the case lists only case tables');
    await find(fixture.host, node => node.tagName === 'button' && node.textContent === 'Смотреть').click(); await settle();
    const join = fixture.calls.find(call => call.url === '/api/guest/rooms/north/join-open');
    assert.equal(join.method, 'POST');
    assert.ok(join.key, 'the entry is one command: the server de-duplicates it by Idempotency-Key');
    assert.match(fixture.host.textContent, /Хозяин компании ещё не начал сбор/);
    fixture.handle.close();
});

test('the owner opens the lobby to strangers in «Пригласить» (mockup 4 «Открытый сбор»)', async () => {
    const {state, manifest, pointer} = openLobbyFixture();
    const fixture = controller(state, url => url === pointer ? manifest
        : url === '/api/guest/rooms/room' ? {id: 'room', title: 'Комната', role: 'owner', open: false, open_expires_at: null}
            : url === '/api/guest/rooms/room/open' ? {id: 'room', title: 'Комната', role: 'owner', open: true, open_expires_at: '2026-11-26T10:30:00Z'} : undefined);
    await settle();
    const toggle = () => find(fixture.host, node => node.className === 'nc-toggle');
    assert.equal(toggle().dataset.on, 'false');
    assert.match(toggle().textContent, /Чужие игроки увидят стол в «Открытых сборах»/);
    await toggle().click(); await settle();
    assert.equal(JSON.stringify(fixture.calls.find(call => call.url === '/api/guest/rooms/room/open').body), '{"open":true}');
    assert.equal(toggle().dataset.on, 'true');
    assert.match(toggle().textContent, /Стол виден в «Открытых сборах»; без движения за столом уйдёт из списка в \d\d:\d\d\./);
    fixture.handle.close();
});

test('an invitation sent from Telegram opens the case in Telegram, a browser one in the browser', async () => {
    const invite = {short_code: 'K7Q4-MD2X', web_url: 'https://qw.example/app#room=TOKEN', telegram_url: 'https://t.me/QuizzyBot/play?startapp=room_TOKEN'};
    const open = async (telegram, invite) => {
        const {state, manifest, pointer} = openLobbyFixture();
        const fixture = controller(state, url => url === pointer ? manifest
            : url === '/api/guest/rooms/room' ? {id: 'room', title: 'Комната', role: 'owner', open: false, open_expires_at: null}
                : url === '/api/guest/rooms/room/invites' ? invite : undefined, {telegram: () => telegram});
        await settle();
        const press = name => find(fixture.host, node => node.tagName === 'button' && node.textContent === name).click();
        await press('Создать приглашение'); await settle();
        return {fixture, press, link: () => find(fixture.host, node => node.tagName === 'input' && node.readOnly === true).value};
    };
    const sent = [], tg = {initData: 'signed', openTelegramLink: url => sent.push(new URL(url))}, inside = await open(tg, invite);
    assert.equal(inside.link(), invite.telegram_url);
    assert.match(inside.fixture.host.textContent, /Ссылка откроет сбор в Telegram\. Дальше друг нажимает «Присоединиться к столу»/);
    await inside.press('Поделиться ссылкой'); await settle();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].origin + sent[0].pathname, 'https://t.me/share/url');
    assert.equal(sent[0].searchParams.get('url'), invite.telegram_url);
    assert.match(sent[0].searchParams.get('text'), /«Комната».*K7Q4-MD2X/);
    inside.fixture.handle.close();
    // Out of Telegram, or on a server without the bot's name, the link is the browser one, and the card says so.
    for (const [telegram, given] of [[null, invite], [tg, {...invite, telegram_url: null}]]) {
        const outside = await open(telegram, given);
        assert.equal(outside.link(), invite.web_url);
        assert.match(outside.fixture.host.textContent, /Ссылка откроет сбор в браузере/);
        outside.fixture.handle.close();
    }
});

test('the root lists my cases with my hero and every company with its state; «Новое дело» is the dock (mockup 1)', async () => {
    const mine = {items: [
        {room_id: 'r1', title: 'Пятничный стол', members: 6, game_id: 'g1', status: 'running', window: {idx: 5, count: 14, moment: {day: 3, part: 'morning', again: false}}, phase: 'investigation', seated: true, players: 6,
            hero: {character_id: 'gardener', look: {id: 'base', title: 'Садовник', art: {asset_id: 'manor_char_gardener'}}}, case_title: 'Хозяин исчез', world: 'manor_lake', art: null, self_status: 'active'},
        {room_id: 'r2', title: 'Дачники', members: 4, game_id: null, status: 'none'},
        {room_id: 'r3', title: 'Соседи', members: 3, game_id: 'g3', status: 'lobby', window: {idx: 0, count: 14}, seated: false, players: 2, hero: null, case_title: 'Хозяин исчез', world: 'manor_lake', art: null}]};
    const rooms = {items: [{id: 'r1', title: 'Пятничный стол', role: 'member'}, {id: 'r2', title: 'Дачники', role: 'owner'}, {id: 'r3', title: 'Соседи', role: 'member'}]};
    const fixture = controller(null, url => url === '/api/guest/rooms' ? rooms : url === '/api/night-case/mine' ? mine : url === '/api/guest/rooms/open' ? {items: []} : undefined, {target: null});
    await settle();
    const card = find(fixture.host, node => node.tagName === 'section' && node.children[0]?.textContent === 'Твои дела');
    assert.ok(card, 'a case I sit in is on the root');
    assert.match(card.textContent, /Хозяин исчез/);
    assert.match(card.textContent, /Садовник · Пятничный стол/);
    assert.match(card.textContent, /Утро 3-го дня/);
    assert.doesNotMatch(card.textContent, /Соседи/, 'a lobby I do not sit at is not my case');
    assert.ok(find(card, node => node.tagName === 'button' && node.textContent === 'Вернуться в дело'));
    const line = title => find(fixture.host, node => node.tagName === 'li' && node.textContent.includes(title))?.textContent || '';
    assert.match(line('Дачники'), /4 человека · свободна/);
    assert.match(line('Соседи'), /3 человека · сбор на дело, за столом 2/);
    assert.match(line('Пятничный стол'), /6 человек · идёт дело, утро 3-го дня/);
    const dock = find(fixture.host, node => node.className === 'nc-dock');
    assert.ok(dock && find(dock, node => node.tagName === 'button' && node.textContent === 'Новое дело'));
    fixture.handle.close();
});

test('«Новое дело» goes world → case card → company: the cast, the name check and one company on a retry (mockups 2–3)', async () => {
    const bootstrap = {enabled: true, viewer_account_id: VIEWER, cases: [{id: 'manor', version: 5, title: 'Хозяин исчез', world: 'manor_lake', timezones: ['UTC', 'Europe/Berlin'],
        summary: 'Зима, усадьба отрезана метелью.', players: {min: 3, max: 12}, art: null,
        heroes: [{id: 'gardener', title: 'Садовник', looks: [{id: 'base', art: null}], multiple: false}, {id: 'maid', title: 'Горничная', looks: [{id: 'base', art: null}], multiple: false}],
        npc_heroes: [{id: 'owner', title: 'Владелец усадьбы', art: null}]}]};
    let lobbyCalls = 0;
    const fixture = controller(null, (url, init) => {
        if (url === '/api/guest/rooms' && init.method === 'POST') return {id: 'new-room', title: init.body.title, role: 'owner'};
        if (url === '/api/guest/rooms' || url === '/api/guest/rooms/open' || url === '/api/night-case/mine') return {items: []};
        if (url === '/api/rooms/new-room/night-case/lobby' && ++lobbyCalls === 1) { const error = new Error('busy'); error.status = 409; error.code = 'rate_limited'; throw error; }
        if (url === '/api/rooms/new-room/night-case/lobby') return {view: {game_id: 'game'}};
        return undefined;
    }, {target: null, bootstrap});
    const calls = fixture.calls, posts = () => calls.filter(call => call.url === '/api/guest/rooms' && call.method === 'POST').length;
    await settle();
    const click = async label => { const node = find(fixture.host, row => row.tagName === 'button' && row.textContent === label); assert.ok(node, label); await node.click(); await settle(); };
    await click('Новое дело');
    const tile = find(fixture.host, node => node.tagName === 'button' && /nc-world/.test(node.className));
    assert.equal(tile.attrs['aria-pressed'], 'true', 'the only world with a case is picked');
    assert.match(tile.textContent, /1 дело/);
    await click('Дальше: Хозяин исчез');
    const all = fixture.host.textContent;
    for (const value of ['Действующие лица', 'Садовник', 'Горничная', '3–12 игроков', 'Зима, усадьба отрезана метелью.', 'Как идёт дело', 'Название компании']) assert.match(all, new RegExp(value));
    assert.match(all, /всегда ведёт игра: владелец усадьбы/);
    await click('Собрать компанию');
    assert.match(fixture.host.textContent, /Дай компании название/);
    assert.equal(posts(), 0, 'no company without a name');
    find(fixture.host, node => node.attrs?.['aria-label'] === 'Название компании').value = 'Пятничный стол';
    await click('Собрать компанию');
    assert.equal(posts(), 1);
    assert.match(fixture.host.textContent, /Слишком много запросов/, 'a failed lobby stays on the case card');
    await click('Начать сбор');
    assert.equal(posts(), 1, 'the retry reuses the created company');
    const create = calls.filter(call => call.url === '/api/rooms/new-room/night-case/lobby').at(-1);
    assert.equal(JSON.stringify([create.body.params.case_id, create.body.params.case_version]), '["manor",5]');
    assert.ok(calls.some(call => call.url.startsWith('/api/night-case/games/game/view')), 'the lobby opens after the start');
    fixture.handle.close();
});

test('the case asks for the shell themes outside, the world day or night by the window time, the finale after the outcome (stage 4)', async () => {
    const last = fixture => fixture.kit.music.places.filter(Boolean).at(-1);
    let fixture = controller(null, url => url === '/api/guest/rooms' || url === '/api/guest/rooms/open' || url === '/api/night-case/mine' ? {items: []} : undefined, {target: null});
    await settle();
    assert.deepEqual(JSON.parse(JSON.stringify(last(fixture))), {shell: true}, 'the root plays the shell themes');
    fixture.handle.close();
    const running = (hour, extra = {}) => { const value = view(); value.server_now = `2026-11-27T${hour}:00:00Z`;
        value.public = {...value.public, world: 'manor_lake', clock: {...value.public.clock, timezone: 'UTC'}, ...extra}; return value; };
    for (const [hour, status] of [['09', 'day'], ['19', 'night'], ['23', 'night']]) {
        fixture = controller(running(hour)); await settle();
        assert.deepEqual(JSON.parse(JSON.stringify(last(fixture))), {world: 'manor_lake', status}, `${hour}:00`);
        fixture.handle.close();
        assert.equal(fixture.kit.music.places.at(-1), null, 'closing the case stops the music');
    }
    fixture = controller(running('19', {final: {variant_id: 'a'}})); await settle();
    assert.deepEqual(JSON.parse(JSON.stringify(last(fixture))), {world: 'manor_lake', status: 'finished'});
    fixture.handle.close();
});

test('in the first window the role comes as a card back, turns over and leads to the place once (mockup 6)', async () => {
    const value = view();
    value.self = {...value.self, status: 'active', faction: 'investigation', role: {title: 'Садовник'}, goal: {body: {text: 'Выкопать'}, criteria: {text: 'Раньше других'}}};
    const fixture = controller(value, undefined, {revealRole: true});
    await settle();
    const button = label => find(fixture.host, node => node.tagName === 'button' && node.textContent === label);
    assert.ok(button('Перевернуть карту'), 'the back comes first');
    assert.doesNotMatch(fixture.host.textContent, /Садовник/, 'the role is hidden until the card turns');
    await button('Перевернуть карту').click(); await settle();
    assert.match(fixture.host.textContent, /Садовник/);
    const card = () => find(fixture.host, node => /(^| )ncase-rolecard( |$)/.test(node.className));
    assert.match(card().className, /turned/, 'the tap turns the card');
    for (const poll of [...fixture.intervals]) await poll(); await settle();
    assert.doesNotMatch(card().className, /turned/, 'a poll redraws the page and must not turn the card again');
    assert.match(fixture.host.textContent, /Досье всегда открыто во вкладке «Досье»/);
    await button('Понятно, в усадьбу').click(); await settle();
    assert.ok(!button('Понятно, в усадьбу') && !button('Перевернуть карту'));
    await fixture.handle.refresh(); await settle();
    assert.ok(!button('Перевернуть карту'), 'shown once in the session');
    fixture.handle.close();
});

test('the case opens with what has happened and what to do, before the role card (owner, 2026-12-24)', async () => {
    const value = view();
    value.premise = {title: 'Хозяин исчез', blurb: 'Декабрь, усадьба у озера.', crime: 'Утром дверь открыли, хозяина нет.', truth: 'NEVER_RENDER_THIS'};
    value.public.crime_type = 'missing';
    value.self = {...value.self, faction: 'investigation', role: {title: 'Садовник'}};
    const button = (fixture, label) => find(fixture.host, node => node.tagName === 'button' && node.textContent.trim() === label);
    let fixture = controller(value, undefined, {revealRole: true});
    await settle();
    const page = () => fixture.host.textContent;
    for (const words of [/Хозяин исчез/, /Декабрь, усадьба у озера\./, /Утром дверь открыли, хозяина нет\./, /Что делать/, /Кто вывел и скрывал хозяина\?/]) assert.match(page(), words);
    assert.doesNotMatch(page(), /NEVER_RENDER_THIS|Садовник|ведущий/, 'no role yet, and no host in a party without one');
    // The server marks the visit by a command of its own: the counter grows while the player only reads.
    value.self.actor_seq = 1;
    for (const poll of [...fixture.intervals]) await poll(); await settle();
    assert.ok(button(fixture, 'Взять карту роли'), 'a poll does not turn the page');
    await button(fixture, 'Взять карту роли').click(); await settle();
    assert.ok(button(fixture, 'Перевернуть карту'));
    assert.doesNotMatch(page(), /Декабрь, усадьба/);
    await button(fixture, 'Перевернуть карту').click(); await settle();
    await button(fixture, 'Понятно, в усадьбу').click(); await settle();
    await button(fixture, 'Гостиная').click(); await settle();
    assert.match(page(), /С чего всё началось.*Декабрь, усадьба у озера\..*Утром дверь открыли/, 'the feed starts with it');
    fixture.handle.close();

    // Whoever has made a move comes back to the game, not to its first page.
    for (const played of [{ap: 2}, {ap: 3, finished_window: true}]) {
        Object.assign(value.self, played);
        fixture = controller(value, undefined, {revealRole: true});
        await settle();
        assert.ok(!button(fixture, 'Взять карту роли') && !button(fixture, 'Перевернуть карту'));
        assert.ok(button(fixture, 'Место'));
        fixture.handle.close();
    }
});

test('an error of a background reading leaves with the next good reading', async () => {
    let broken = false;
    const fixture = controller(view(), url => { if (broken && url.includes('/view')) throw Object.assign(new Error(), {status: 503, code: ''}); return undefined; });
    await settle();
    const poll = async () => { for (const fn of [...fixture.intervals]) await fn(); await settle(); };
    broken = true; await poll();
    assert.match(fixture.host.textContent, /Действие сейчас недоступно/);
    broken = false; await poll();
    assert.doesNotMatch(fixture.host.textContent, /Действие сейчас недоступно/);
    fixture.handle.close();
});

/* Screen 9 «Гостиная у камина» (MQB-012): one feed of the table, the week, the reply box in the dock. */
function feedState() {
    const state = view();
    state.self.account_id = VIEWER;
    state.self.character_id = 'gardener';
    state.self.communication = {remaining: 4};
    state.public.clock = {window_idx: 5, window_seq: 5, phase: 'investigation', timezone: 'UTC'};
    state.public.players = [{account_id: VIEWER, character_id: 'gardener', name: 'Гость', status: 'active'},
        {account_id: 'a1', character_id: 'maid', name: 'Кира', status: 'active'},
        {account_id: 'a2', character_id: 'lawyer', name: 'Олег', status: 'active'},
        {account_id: 'a3', character_id: 'housekeeper', name: 'Вера', status: 'active'}];
    state.public.looks = {gardener: {title: 'Садовник'}, maid: {title: 'Горничная', gender: 'f'}, lawyer: {title: 'Адвокат'},
        housekeeper: {title: 'Экономка', gender: 'f', title_forms: {acc: 'Экономку'}}};
    state.public.observations = [{observation_id: 'scarf', kind: 'proof', title: 'Шарф врача', body: {text: 'Забыт в зимнем саду'}}];
    state.public.board = [{id: 'b1', owner_account_id: 'a1', kind: 'proof', observation_id: 'scarf'}];
    state.public.hearing = {id: 'h1', accuser: 'a2', suspect: 'housekeeper', resolve_window: 6, initial_citations: []};
    state.public.chronicle = [{event_id: 'sc4', kind: 'scene', window_idx: 4, payload: {body: {text: 'В зимнем саду найден шарф.'}}}];
    state.menu.push({kind: 'form', command_kind: 'say', channel: 'square', label: 'Всем'});
    return state;
}
const feedEvents = [
    {event_id: 'sc4', kind: 'scene', window_idx: 4, at: '2026-11-16T07:00:00Z', payload: {body: {text: 'В зимнем саду найден шарф.'}}},
    {event_id: 'pub', kind: 'board', window_idx: 4, at: '2026-11-16T07:30:00Z', payload: {board_id: 'b1'}},
    {event_id: 'w5', kind: 'window', window_idx: 5, at: '2026-11-16T08:00:00Z', payload: {window_idx: 5, phase: 'investigation', opened_at: '2026-11-16T18:00:00Z'}},
    {event_id: 'hr', kind: 'hearing', window_idx: 5, at: '2026-11-16T09:30:00Z', payload: {hearing_id: 'h1', suspect: 'housekeeper', stage: 'opened', resolve_window: 6}}];
const feedLines = [
    {id: 'm1', sender_account_id: 'a3', channel: 'square', window_idx: 5, at: '2026-11-16T08:10:00Z', text: 'Ключ оставался изнутри.'},
    {id: 'm2', sender_account_id: VIEWER, channel: 'square', window_idx: 5, at: '2026-11-16T09:00:00Z', text: 'Кто положил ключ на конторку?'}];

test('screen 9: four tabs, the week, one feed of events and lines in time order, the reply box in the dock', async () => {
    const fixture = controller(feedState(), url => url.includes('stream=public') ? {items: feedEvents, next_cursor: null}
        : url.includes('stream=messages') ? {items: feedLines, next_cursor: null} : undefined);
    await settle();
    const tabs = find(fixture.host, node => node.attrs?.['aria-label'] === 'Разделы дела');
    assert.deepEqual(tabs.children.map(node => node.textContent.replace(/\d+$/, '')), ['Место', 'Гостиная', 'Улики', 'Досье']);
    await button(fixture.host, 'Гостиная').click(); await settle();
    const reads = fixture.calls.filter(call => call.url.includes('/history?'));
    assert.ok(reads.some(call => call.url.includes('stream=public')) && reads.some(call => call.url.includes('stream=messages')));
    assert.ok(reads.every(call => call.url.includes('latest=true')), 'the feed is read from its end');
    const all = fixture.host.textContent;
    assert.match(all, /Дни дела день 3 из 7.*Итоговое слушание 20 ноября в \d\d:\d\d или раньше/s);
    assert.equal(find(fixture.host, node => node.className === 'day now').textContent.trim(), '3', 'window 5 is on day 3');
    const track = find(fixture.host, node => String(node.className).includes('ncase-track'));
    assert.equal(track.attrs['aria-label'], 'День 3 из 7');
    const order = ['В зимнем саду найден шарф', 'показывает улику', 'Утро 3-го дня · у всех новые действия', 'Ключ оставался изнутри', 'Кто положил ключ', 'Адвокат обвиняет Экономку'];
    const at = order.map(part => all.indexOf(part));
    assert.ok(at.every(value => value >= 0), JSON.stringify(at));
    assert.deepEqual([...at].sort((a, b) => a - b), at, 'by time, events and lines together');
    assert.match(all, /Горничная.*Кира.*показывает улику.*Шарф врача/);
    const mine = find(fixture.host, node => String(node.className).split(' ').includes('mine'));
    assert.match(mine.textContent, /Садовник.*ты.*Кто положил ключ/);
    assert.match(all, /Гостиную видят все за столом · осталось 4 реплики/);
    assert.ok(find(fixture.host, node => node.tagName === 'textarea' && node.attrs['aria-label'] === 'Реплика за столом'));
    assert.ok(button(fixture.host, 'Сказать'));
    assert.doesNotMatch(all, /Хроника|Беседа/);
    await button(fixture.host, 'К слушанию').click(); await settle();
    assert.equal(find(fixture.host, node => node.attrs?.['aria-current'] === 'page').textContent.replace(/\d+$/, ''), 'Улики');
    fixture.handle.close();
});

test('the giver of a letter reads that the answer is pending, not the question written to the one who receives it', async () => {
    const state = feedState();
    const events = [{event_id: 'evt_given', kind: 'story_result', window_idx: 3, at: '2026-11-16T07:30:00Z',
        payload: {step_id: 'return_letter', disposition: 'offered', observation_ids: [], body: {text: 'Дворецкий протягивает тебе запечатанное письмо. Взять его?', mentions: []}}}];
    const fixture = controller(state, url => url.includes('stream=self') ? {items: events, next_cursor: null} : undefined);
    await settle();
    await button(fixture.host, 'Досье').click(); await settle();
    assert.match(fixture.host.textContent, /предложила? отдать письмо\. Ответ придёт/);
    assert.doesNotMatch(fixture.host.textContent, /протягивает тебе/);
    fixture.handle.close();
});

test('the AI host tells an event in its place, signed as the host, with the exact text of the case beside it', async () => {
    const scene = narration => [{event_id: 'evt_scene', kind: 'scene', window_idx: 2, at: '2026-11-16T07:30:00Z', payload: {body: {text: 'Метель у лодочного.'}}, job_id: 'job-1', ...narration}];
    let events = scene({narration: [{kind: 'scene_narration', state: 'ready', text: 'Снег глушит шаги у сарая.'}]});
    const open = async () => {
        const fixture = controller(feedState(), url => url.includes('stream=public') ? {items: events, next_cursor: null} : undefined);
        await settle(); await button(fixture.host, 'Гостиная').click(); await settle();
        return fixture;
    };
    let fixture = await open();
    assert.match(fixture.host.textContent, /Рассказывает ведущий-ИИ.*Снег глушит шаги у сарая\..*Точный текст дела.*Метель у лодочного\./s);
    assert.equal(fixture.calls.filter(call => call.url.includes('/renderings/')).length, 0, 'reading never fixes the authored text over the host');
    fixture.handle.close();
    events = scene({narration: [{kind: 'scene_narration', state: 'pending'}]});
    fixture = await open();
    assert.match(fixture.host.textContent, /Метель у лодочного\..*Ведущий рассказывает…/s);
    fixture.handle.close();
    events = scene({});
    fixture = await open();
    assert.match(fixture.host.textContent, /Метель у лодочного\./);
    assert.doesNotMatch(fixture.host.textContent, /[Вв]едущий рассказывает|ведущий-ИИ|Точный текст/, 'a game without the AI host reads as before');
    fixture.handle.close();
});

test('the AI host\'s account of the window that has closed stands on «Место», only for the window now open and only when there is one', async () => {
    const digest = (window_idx, narration) => ({event_id: 'evt_digest_' + window_idx, kind: 'window_digest', window_idx, at: '2026-11-16T08:00:00Z',
        payload: {window_idx: window_idx - 1, event_ids: []}, ...(narration ? {narration} : {})});
    const ready = text => [{kind: 'window_digest', state: 'ready', text}, {kind: 'story_offer', state: 'ready', text: 'Можно заглянуть в библиотеку.'}];
    const open = async (items, status = 'ai') => {
        const fixture = controller(feedState(), url => url.endsWith('/ai') ? {status, model_label: 'Ведущий'} : url.includes('stream=self') ? {items, next_cursor: null} : undefined, {bootstrap: AI_BOOT});
        await settle();
        const text = fixture.host.textContent;
        return {fixture, text};
    };
    let {fixture, text} = await open([digest(4, ready('Старый рассказ.')), digest(5, ready('Ты нашёл шарф врача.'))]);
    assert.match(text, /Что было вечером 2-го дня.*видишь только ты.*Рассказывает ведущий-ИИ.*Ты нашёл шарф врача\..*Можно заглянуть в библиотеку\./s);
    assert.doesNotMatch(text, /Старый рассказ/);
    await button(fixture.host, 'Досье').click(); await settle();
    assert.match(fixture.host.textContent, /Что было вечером 2-го дня.*Ты нашёл шарф врача.*Что было утром 2-го дня.*Старый рассказ/s, '«Досье» keeps every account, named by the time it tells');
    fixture.handle.close();
    ({fixture, text} = await open([digest(5, [{kind: 'window_digest', state: 'pending'}])]));
    assert.match(text, /Что было вечером 2-го дня.*Ведущий рассказывает…/s);
    fixture.handle.close();
    ({fixture, text} = await open([digest(5)]));
    assert.doesNotMatch(text, /Что было/, 'authored text instead of the host leaves no empty card');
    fixture.handle.close();
    ({fixture, text} = await open([digest(5)], 'authored'));
    assert.equal(fixture.calls.some(call => call.url.includes('stream=self')), false, 'a game without the host reads nothing extra on «Место»');
    fixture.handle.close();
});

test('screen 9: finds one player publishes in one window are one line of the feed, not a card each', async () => {
    const state = feedState();
    state.public.observations.push({observation_id: 'log', kind: 'proof', title: 'Журнал ключей', body: {text: 'Выдачи'}},
        {observation_id: 'roster', kind: 'proof', title: 'Лист обхода', body: {text: 'Обходы'}});
    state.public.board.push({id: 'b2', owner_account_id: 'a1', kind: 'proof', observation_id: 'log'}, {id: 'b3', owner_account_id: 'a1', kind: 'proof', observation_id: 'roster'},
        {id: 'b4', owner_account_id: 'a2', kind: 'proof', observation_id: 'log'});
    const events = [{event_id: 'p1', kind: 'board', window_idx: 4, at: '2026-11-16T07:30:00Z', payload: {board_id: 'b1'}},
        {event_id: 'p2', kind: 'board', window_idx: 4, at: '2026-11-16T07:31:00Z', payload: {board_id: 'b2'}},
        {event_id: 'p3', kind: 'board', window_idx: 4, at: '2026-11-16T07:32:00Z', payload: {board_id: 'b3'}},
        {event_id: 'p4', kind: 'board', window_idx: 4, at: '2026-11-16T07:33:00Z', payload: {board_id: 'b4'}}];
    const fixture = controller(state, url => url.includes('stream=public') ? {items: events, next_cursor: null} : undefined);
    await settle();
    await button(fixture.host, 'Гостиная').click(); await settle();
    const all = (node, test) => [...(test(node) ? [node] : []), ...(node.children || []).filter(child => child && child.children).flatMap(child => all(child, test))];
    const pubs = all(fixture.host, node => String(node.className).split(' ').includes('ncase-pub'));
    assert.equal(pubs.length, 2, 'Кира’s three finds are one line, Олег’s one find is its own');
    assert.match(pubs[0].textContent, /Горничная.*Кира.*публикует улики · 3.*«Шарф врача»\s+«Журнал ключей»\s+«Лист обхода»/);
    assert.match(pubs[1].textContent, /Адвокат.*Олег.*показывает улику.*Журнал ключей/);
    await all(pubs[0], node => node.attrs?.['aria-label'] === 'Открыть: Лист обхода')[0].click(); await settle();
    assert.match(all(fixture.host, node => node.attrs?.role === 'dialog')[0].textContent, /Лист обхода[\s\S]*Обходы/, 'each title opens its own clue, without a host too');
    fixture.handle.close();
});

test('screen 12: a find published by two players is one source to tick', async () => {
    const state = hearingState('hearing');
    state.public.board.push({id: 'b3', owner_account_id: VIEWER, kind: 'proof', observation_id: 'note', observation: state.public.board[0].observation});
    state.menu[0].board_ids = ['b1', 'b2', 'b3'];
    const fixture = controller(state, accepting);
    await settle();
    await button(fixture.host, 'Открыть слушание').click(); await settle();
    const rows = citeRowsOf(fixture.host);
    assert.equal(rows.length, 2, 'the proof once and the claim');
    assert.equal(rows.filter(row => /Журнал ключей/.test(row.textContent)).length, 1);
    fixture.handle.close();
});

test('screen 9: a long table reads its end first, «Раньше» adds older lines above, a refresh keeps them', async () => {
    const line = (id, text, window, minute) => ({id, sender_account_id: 'a1', channel: 'square', window_idx: window, at: `2026-11-16T09:${minute}:00Z`, text});
    const newest = [line('n0', 'новая 0', 5, '00'), line('n1', 'новая 1', 5, '01'), line('n2', 'новая 2', 5, '02')];
    const oldest = [{...line('o0', 'старая реплика', 2, '00'), at: '2026-11-15T09:00:00Z'}];
    let latest = newest;
    const fixture = controller(feedState(), url => {
        if (!url.includes('stream=messages')) return undefined;
        return url.includes('cursor=older') ? {items: oldest, next_cursor: null} : {items: latest, next_cursor: 'older'};
    });
    await settle();
    await button(fixture.host, 'Гостиная').click(); await settle();
    assert.match(fixture.host.textContent, /новая 2/);
    assert.doesNotMatch(fixture.host.textContent, /старая реплика/);
    await button(fixture.host, 'Раньше').click(); await settle();
    const all = fixture.host.textContent;
    assert.ok(all.indexOf('старая реплика') >= 0 && all.indexOf('старая реплика') < all.indexOf('новая 0'), 'older lines go above');
    assert.equal(button(fixture.host, 'Раньше'), undefined, 'nothing older is left');
    latest = [...newest.slice(1), line('n3', 'новая 3', 5, '09')];
    await fixture.handle.refresh(); await settle();
    const after = fixture.host.textContent;
    assert.match(after, /старая реплика/, 'the past already read stays');
    assert.match(after, /новая 0.*новая 1.*новая 2.*новая 3/);
    fixture.handle.close();
});

test('screen 9: a line sent from the dock reaches the feed; new evidence shows a badge on «Улики»', async () => {
    const state = feedState();
    const lines = [];
    const fixture = controller(state, url => {
        if (url.endsWith('/quote')) return {};
        if (url.endsWith('/commands')) {
            lines.push({id: 'm9', sender_account_id: VIEWER, channel: 'square', window_idx: 5, at: '2026-11-16T09:59:00Z', text: 'Проверим следы'});
            return {receipt: {accepted: true}, caused_message_ids: ['m9']};
        }
        if (url.includes('stream=messages')) return {items: lines, next_cursor: null};
        return undefined;
    });
    await settle();
    await button(fixture.host, 'Гостиная').click(); await settle();
    const box = find(fixture.host, node => node.tagName === 'textarea' && node.attrs['aria-label'] === 'Реплика за столом');
    box.value = 'Проверим следы'; await box.events.input?.();
    await button(fixture.host, 'Сказать').click(); await settle();
    const sent = fixture.calls.find(call => call.url.endsWith('/commands'));
    assert.equal(sent.body.kind, 'say');
    assert.deepEqual({...sent.body.params, recipients: [...sent.body.params.recipients]}, {channel: 'square', recipients: [], text: 'Проверим следы'});
    assert.match(fixture.host.textContent, /Садовник.*ты.*Проверим следы/);
    state.public.board.push({id: 'b2', owner_account_id: 'a2', kind: 'claim', observation_id: null, text: 'Ушёл по льду'});
    await fixture.handle.refresh(); await settle();
    const tab = find(fixture.host, node => node.tagName === 'button' && node.textContent.startsWith('Улики'));
    assert.match(tab.textContent, /^Улики *1$/, 'one new record on the board');
    fixture.handle.close();
});

test('«Досье» keeps the personal events by window; the feed does not show them', async () => {
    const fixture = controller(feedState(), url => url.includes('stream=self') ? {items: [{event_id: 'p1', kind: 'observation_granted', window_idx: 3, payload: {observation_id: 'scarf'}}], next_cursor: null}
        : url.includes('stream=public') ? {items: feedEvents, next_cursor: null} : undefined);
    await settle();
    await button(fixture.host, 'Досье').click(); await settle();
    assert.match(fixture.host.textContent, /Твои события.*Утро 2-го дня.*Находка: «Шарф врача»/);
    await button(fixture.host, 'Гостиная').click(); await settle();
    assert.doesNotMatch(fixture.host.textContent, /Находка: «Шарф врача»/);
    fixture.handle.close();
});

test('screen 10: the board as tiles on the left, own finds not yet on it on the right; a tile opens the record signed «герой · игрок · вечер 2-го дня»', async () => {
    const state = feedState();
    state.public.board.push({id: 'b2', owner_account_id: 'a2', kind: 'claim', observation_id: null, text: 'Хозяин ушёл по льду'});
    state.public.board.push({...state.public.board[0], id: 'b3', owner_account_id: 'a2'});
    state.public.chronicle.push({event_id: 'e-b1', kind: 'board', window_idx: 4, payload: {board_id: 'b1'}}, {event_id: 'e-b2', kind: 'board', window_idx: 5, payload: {board_id: 'b2'}});
    state.self.observations = [{observation_id: 'key', kind: 'proof', title: 'Ключ сервисной панели', body: {text: 'Бирка старой мастерской'},
        source: {kind: 'action', location: 'library', window_idx: 3}}, {...state.public.observations[0], source: {kind: 'action', location: 'library', window_idx: 2}}];
    state.menu.push(choice('pin', 'Опубликовать улику', {observation_id: 'key'}, 1));
    state.menu.push({kind: 'form', command_kind: 'claim', label: 'Версия'});
    const fixture = controller(state);
    await settle();
    await button(fixture.host, 'Улики').click(); await settle();
    const walk = node => [node, ...(node.children || []).filter(child => child && child.children).flatMap(walk)];
    const columns = walk(fixture.host).filter(node => node.className === 'nc-col');
    assert.equal(columns.length, 2, 'two columns as on the mockup');
    assert.match(columns[0].textContent, /Доска дела.*Шарф врача.*вечер 2-го дня/);
    assert.match(columns[0].textContent, /Хозяин ушёл по льду.*версия · утро 3-го дня/);
    assert.match(columns[1].textContent, /Твои находки.*Ключ сервисной панели.*Библиотека · утро 2-го дня/);
    assert.doesNotMatch(columns[1].textContent, /Шарф врача/, 'a find already on the board is not repeated');
    assert.match(columns[1].textContent, /Ещё 1 твоя находка уже на доске/);
    assert.match(columns[1].textContent, /Добавить версию.*Опубликовать версию/);
    const tile = label => find(fixture.host, node => node.tagName === 'button' && node.attrs?.['aria-label'] === `Открыть: ${label}`);
    await tile('Шарф врача').click(); await settle();
    const sheet = () => find(fixture.host, node => String(node.className).split(' ').includes('nc-sheet'));
    assert.match(sheet().textContent, /Шарф врача.*Горничная · Кира; Адвокат · Олег · вечер 2-го дня/, 'two publishers, one tile, «;» between them');
    await button(fixture.host, 'Закрыть').click(); await settle();
    await tile('Хозяин ушёл по льду').click(); await settle();
    assert.match(sheet().textContent, /Утверждение.*Хозяин ушёл по льду.*Версия: Адвокат · Олег · утро 3-го дня/);
    await button(fixture.host, 'Закрыть').click(); await settle();
    await tile('Ключ сервисной панели').click(); await settle();
    const publish = find(fixture.host, node => node.tagName === 'button' && node.attrs?.['aria-label'] === 'Показать столу: Ключ сервисной панели');
    assert.match(publish.textContent, /^Показать столу · 1 действие$/);
    await publish.click(); await settle();
    assert.equal(sheet(), undefined, 'the sheet closes so the confirmation in the dock is in view');
    const dock = find(fixture.host, node => node.className === 'nc-dock');
    assert.match(dock.textContent, /Показать столу: Ключ сервисной панели · 1 действие из 3/);
    fixture.handle.close();
});

test('screen 11: «Досье» — who you are, the goal and the secret on the left; notes to you and your events, newest first, on the right', async () => {
    const state = feedState();
    state.self.faction = 'investigation';
    state.self.role = {title: 'Садовник', age: 35, bio: {text: 'Пахнет землёй даже в декабре.'}};
    state.self.goal = {body: {text: 'Дождаться конца метели и выкопать.'}, criteria: {text: 'Предмет у тебя к финалу.'}};
    state.self.secrets = [{text: 'В кадке зимнего сада ты закопал чужой предмет.'}];
    state.public.looks.housekeeper.title_forms.gen = 'Экономки';
    const lines = [...feedLines,
        {id: 'w1', sender_account_id: 'a3', channel: 'whisper', window_idx: 5, at: '2026-11-16T09:10:00Z', text: 'Ключ с биркой я видела у адвоката.'},
        {id: 'w2', sender_account_id: VIEWER, channel: 'whisper', window_idx: 5, at: '2026-11-16T09:20:00Z', text: 'Моя записка, её здесь нет.'}];
    const own = [{event_id: 'p1', kind: 'observation_granted', window_idx: 3, payload: {observation_id: 'scarf'}},
        {event_id: 'p2', kind: 'observation_granted', window_idx: 5, payload: {observation_id: 'scarf'}}];
    const fixture = controller(state, url => url.includes('stream=self') ? {items: own, next_cursor: null}
        : url.includes('stream=messages') ? {items: lines, next_cursor: null} : undefined, {worldArt: true});
    await settle();
    await button(fixture.host, 'Досье').click(); await settle();
    assert.ok(fixture.calls.some(call => call.url.includes('stream=messages')), 'the notes come with the dossier');
    const walk = node => [node, ...(node.children || []).filter(child => child && child.children).flatMap(walk)];
    const columns = walk(fixture.host).filter(node => node.className === 'nc-col');
    assert.equal(columns.length, 2, 'two columns as on the mockup');
    assert.match(columns[0].textContent, /Видишь только ты.*Садовник.*35 лет.*Знак Следствия.*Пахнет землёй/);
    assert.match(columns[0].textContent, /Цель.*Дождаться конца метели.*Как засчитывается: Предмет у тебя к финалу/);
    assert.match(columns[0].textContent, /Тайна.*В кадке зимнего сада/);
    assert.ok(walk(columns[0]).some(node => node.tagName === 'img' && /emblem_investigation/.test(node.src)), 'the side sign');
    assert.match(columns[1].textContent, /Записки.*от Экономки.*Вера.*утро 3-го дня.*Ключ с биркой.*Записку видишь только ты/);
    assert.doesNotMatch(columns[1].textContent, /Моя записка|Ключ оставался изнутри/, 'only private lines from others');
    assert.match(columns[1].textContent, /Твои события.*Утро 3-го дня.*Утро 2-го дня/, 'newest first');
    fixture.handle.close();
});

/* Whoever missed the start takes over a hero the game has played so far. */
function lateFixture(change = {}) {
    const {state, manifest, pointer} = openLobbyFixture(), heroes = state.lobby.heroes;
    const late = {game_id: 'game', mode: 'night_case', server_now: state.server_now, runtime_status: 'running', self: null, menu: [],
        premise: {title: 'Усадьба', blurb: 'Дом отрезан метелью.', crime: 'Хозяин исчез в сочельник.'},
        public: {...state.public, clock: {timezone: 'Europe/Moscow', window_idx: 2, window_seq: 2, phase: 'investigation', opened_at: '2026-11-26T06:00:00Z', closes_at: '2026-11-26T16:00:00Z', ...change.clock}},
        calendar: undefined, late: {calendar: calendar(change.clock?.window_idx || 2), case: {id: 'manor_lake', version: 7, title: 'Усадьба'}, window: {idx: 2, count: 14, last_entry: 4}, name: 'Вера',
            heroes: heroes.map(hero => ({id: hero.id, title: hero.title, look: hero.looks[0]})),
            players: [{name: 'Нина', title: 'Хозяин усадьбы', look: {id: 'base', art: {asset_id: 'manor_char_host'}}}], ...change.late}};
    return {late, manifest, pointer};
}
const pressed = host => heroCards(host).filter(node => node.attrs['aria-pressed'] === 'true').map(node => node.attrs['aria-label']);

test('who missed the start sees the free heroes, picks one, names themselves and sits down', async () => {
    const {late, manifest, pointer} = lateFixture();
    const seated = feedState(); seated.self.joined_window = 5;
    let sat = false;
    const fixture = controller(late, url => url === pointer ? manifest : url.endsWith('/late-seat') ? (sat = true, {receipt: {accepted: true}})
        : url.includes('/view') && sat ? seated : undefined);
    await settle();
    const text = fixture.host.textContent;
    assert.match(text, /Дело уже идёт · вечер 1-го дня.*Место за столом есть.*Выбери героя/);
    assert.match(text, /За столом.*Хозяин усадьбы.*Нина/);
    assert.match(text, /Дом отрезан метелью\..*Хозяин исчез в сочельник\./);
    assert.equal(heroCards(fixture.host).length, 2);
    assert.match(heroCards(fixture.host)[0].textContent, /Экономка.*Агата Карловна Линд, 47 лет/);
    assert.match(find(heroCards(fixture.host)[0], node => node.tagName === 'img').src, /character_housekeeper\.webp$/);
    // Nothing of the case is read for somebody without a seat.
    assert.ok(!fixture.calls.some(call => /history|talk|survey|\/ai/.test(call.url)), fixture.calls.map(call => call.url).join());
    assert.equal(button(fixture.host, 'Сесть за стол').disabled, true, 'a hero comes first');
    await heroCards(fixture.host)[0].click(); await settle();
    assert.deepEqual(pressed(fixture.host), ['Экономка · Агата Карловна Линд, 47 лет']);
    assert.match(fixture.host.textContent, /Ключи от всего дома носит на поясе\./);
    const name = find(fixture.host, node => node.attrs?.['aria-label'] === 'Имя в этой партии');
    assert.equal(name.value, 'Вера');
    name.value = ' Вера К. '; name.events.input();
    // The typed name outlives another choice.
    await heroCards(fixture.host)[1].click(); await heroCards(fixture.host)[0].click(); await settle();
    assert.equal(find(fixture.host, node => node.attrs?.['aria-label'] === 'Имя в этой партии').value, ' Вера К. ');
    await button(fixture.host, 'Сесть: Экономка').click(); await settle();
    const sent = fixture.calls.find(call => call.url.endsWith('/late-seat'));
    assert.deepEqual([sent.url, sent.method, sent.body.character_id, sent.body.name], ['/api/night-case/games/game/late-seat', 'POST', 'housekeeper', 'Вера К.']);
    assert.ok(sent.body.command_id.length >= 8);
    assert.doesNotMatch(fixture.host.textContent, /Свободные герои/, 'the case itself opens');
    assert.ok(button(fixture.host, 'Гостиная') && button(fixture.host, 'Место'), 'the tabs of the case are here');
    fixture.handle.close();
});

test('a hero taken a moment earlier: the page says so and shows who is free now; a lost answer repeats the same request', async () => {
    const {late, manifest, pointer} = lateFixture();
    let answer = () => { throw Object.assign(new Error('taken'), {status: 409, code: 'seat_taken'}); };
    const fixture = controller(late, url => url === pointer ? manifest : url.endsWith('/late-seat') ? answer() : undefined);
    await settle();
    await heroCards(fixture.host)[0].click(); await settle();
    late.late.heroes = late.late.heroes.slice(1);
    await button(fixture.host, 'Сесть: Экономка').click(); await settle();
    assert.match(fixture.host.textContent, /Этого героя уже занял другой игрок\./);
    assert.equal(heroCards(fixture.host).length, 1);
    assert.deepEqual(pressed(fixture.host), []);
    assert.equal(button(fixture.host, 'Сесть за стол').disabled, true);

    answer = () => { throw Object.assign(new Error('offline'), {network: true}); };
    await heroCards(fixture.host)[0].click(); await settle();
    await button(fixture.host, 'Сесть: Следователь').click(); await settle();
    assert.ok(button(fixture.host, 'Повторить'), fixture.host.textContent);
    answer = () => ({receipt: {accepted: true}});
    await button(fixture.host, 'Повторить').click(); await settle();
    const ids = fixture.calls.filter(call => call.url.endsWith('/late-seat')).map(call => call.body.command_id);
    assert.equal(ids.length, 3);
    assert.equal(ids[1], ids[2]); assert.notEqual(ids[0], ids[1]);
    fixture.handle.close();
});

test('no seat now: the page says why and offers to look again', async () => {
    for (const [phase, why] of [['investigation', /Свободных героев не осталось\./], ['frozen', /Стол остановился/]]) {
        const {late, manifest, pointer} = lateFixture({clock: {phase}, late: {heroes: []}});
        const fixture = controller(late, url => url === pointer ? manifest : undefined); await settle();
        assert.match(fixture.host.textContent, /Сесть сейчас нельзя/);
        assert.match(fixture.host.textContent, why);
        assert.equal(heroCards(fixture.host).length, 0);
        const reads = fixture.calls.filter(call => call.url.includes('/view')).length;
        await button(fixture.host, 'Проверить снова').click(); await settle();
        assert.equal(fixture.calls.filter(call => call.url.includes('/view')).length, reads + 1);
        fixture.handle.close();
    }
});

test('from the third day the table is closed: the page says why and leads back to the companies', async () => {
    const {late, manifest, pointer} = lateFixture({clock: {window_idx: 5}, late: {heroes: [], window: {idx: 5, count: 14, last_entry: 4}}});
    const fixture = controller(late, url => url === pointer ? manifest : url === '/api/guest/rooms' || url === '/api/guest/rooms/open' || url === '/api/night-case/mine' ? {items: []} : undefined); await settle();
    assert.match(fixture.host.textContent, /Стол уже закрыт.*только в самом начале, а сейчас уже утро 3-го дня/);
    assert.equal(button(fixture.host, 'Проверить снова'), undefined);
    await button(fixture.host, 'К моим компаниям').click(); await settle();
    assert.ok(fixture.calls.some(call => call.url === '/api/night-case/mine'));
    fixture.handle.close();
    // While there is still time, the page says until when.
    const last = lateFixture({clock: {window_idx: 4}, late: {window: {idx: 4, count: 14, last_entry: 4}}});
    const open = controller(last.late, url => url === last.pointer ? last.manifest : undefined); await settle();
    assert.match(open.host.textContent, /Сесть можно не позже чем (завтра )?в \d\d:\d\d\./);
    open.handle.close();
});

test('«Что было до тебя»: the newcomer is told what the table already knew, and only up to their own arrival', async () => {
    const state = feedState(); state.self.joined_window = 5; state.self.ap = 3; state.self.finished_window = false;
    state.premise = {title: 'Усадьба', blurb: 'Дом отрезан метелью.', crime: 'Хозяин исчез.'};
    state.public.board = [{id: 'b1', owner_account_id: 'a1', kind: 'proof', observation_id: 'scarf'}, {id: 'b2', owner_account_id: 'a2', kind: 'claim', text: 'Ключ подменили ночью.'},
        {id: 'b3', owner_account_id: 'a3', kind: 'claim', text: 'Это сказано уже при тебе.'}];
    state.public.chronicle = [{event_id: 'w3', kind: 'window', window_idx: 3, payload: {window_idx: 3, phase: 'investigation'}},
        {event_id: 'p1', kind: 'board', window_idx: 3, payload: {board_id: 'b1'}}, {event_id: 'p2', kind: 'board', window_idx: 3, payload: {board_id: 'b2'}},
        {event_id: 'sc4', kind: 'scene', window_idx: 4, payload: {body: {text: 'В зимнем саду найден шарф.'}}},
        {event_id: 'h1', kind: 'hearing', window_idx: 4, payload: {hearing_id: 'h1', suspect: 'housekeeper', stage: 'opened', resolve_window: 6}},
        {event_id: 'j1', kind: 'player_joined', window_idx: 5, payload: {character_id: 'gardener'}},
        {event_id: 'p3', kind: 'board', window_idx: 5, payload: {board_id: 'b3'}}];
    const brief = host => find(host, node => node.tagName === 'section' && node.children[0]?.textContent === 'Что было до тебя')?.textContent || '';
    let fixture = controller(state, undefined, {revealRole: true}); await settle();
    assert.ok(button(fixture.host, 'Взять карту роли'), 'it comes before the role card');
    const words = brief(fixture.host);
    assert.match(words, /Утро 2-го дня.*На доску легли улики: «Шарф врача» \(Горничная\)\..*Версия, Адвокат: «Ключ подменили ночью\.»/);
    assert.match(words, /Вечер 2-го дня.*В зимнем саду найден шарф\..*Открыто слушание: обвиняют Экономку\./);
    assert.match(words, /Это слушание решают те, кто сидел за столом/);
    assert.doesNotMatch(words, /при тебе|3-го дня|Пока тихо/);
    fixture.handle.close();
    // It stays in «Досье» for the whole case.
    fixture = controller(state); await settle();
    await button(fixture.host, 'Досье').click(); await settle();
    assert.match(brief(fixture.host), /Утро 2-го дня/);
    fixture.handle.close();
    // Nothing had happened yet; and whoever sits from the start has no such card.
    state.public.chronicle = [{event_id: 'j1', kind: 'player_joined', window_idx: 5, payload: {character_id: 'gardener'}}]; state.public.hearing = null;
    fixture = controller(state, undefined, {revealRole: true}); await settle();
    assert.match(brief(fixture.host), /Пока тихо: улик на доску никто не выкладывал, обвинений не было\./);
    fixture.handle.close();
    state.public.chronicle[0].payload.character_id = 'maid'; state.self.joined_window = 1;
    fixture = controller(state); await settle();
    await button(fixture.host, 'Досье').click(); await settle();
    assert.equal(brief(fixture.host), '');
    fixture.handle.close();
});

test('a late player gets the opening screens in the window they came in; the table hears of them', async () => {
    const told = {title: 'Усадьба', blurb: 'Дом отрезан метелью.', crime: 'Хозяин исчез.'};
    for (const [joined, shown] of [[5, true], [1, false], [undefined, false]]) {
        const state = feedState(); state.self.joined_window = joined; state.self.ap = 3; state.self.finished_window = false; state.premise = told;
        const fixture = controller(state, url => url.includes('stream=public') ? {items: [{event_id: 'j1', kind: 'player_joined', window_idx: 5, at: '2026-11-16T09:30:00Z', payload: {character_id: 'housekeeper'}}], next_cursor: null} : undefined,
            {revealRole: true});
        await settle();
        assert.equal(Boolean(button(fixture.host, 'Взять карту роли')), shown, `joined ${joined}`);
        if (!shown) {
            await button(fixture.host, 'Гостиная').click(); await settle();
            assert.match(fixture.host.textContent, /За столом новый игрок: Экономка\./);
        }
        fixture.handle.close();
    }
});

test('«Компании» say that one can still sit down', async () => {
    const row = (id, extra) => ({room_id: id, title: id, members: 8, game_id: 'g' + id, status: 'running', window: {idx: 1, count: 14, moment: {day: 1, part: 'morning', again: false}}, seated: false, players: 6, hero: null, case_title: 'Хозяин исчез', world: 'manor_lake', art: null, ...extra});
    const mine = {items: [row('открытая', {can_sit: true}), row('полная', {can_sit: false})]}, rooms = {items: mine.items.map(item => ({id: item.room_id, title: item.title, role: 'member'}))};
    const fixture = controller(null, url => url === '/api/guest/rooms' ? rooms : url === '/api/night-case/mine' ? mine : url === '/api/guest/rooms/open' ? {items: []} : undefined, {target: null});
    await settle();
    const line = title => find(fixture.host, node => node.tagName === 'li' && node.textContent.includes(title))?.textContent || '';
    assert.match(line('открытая'), /8 человек · идёт дело, утро 1-го дня · можно сесть/);
    assert.match(line('полная'), /8 человек · идёт дело, утро 1-го дня/);
    assert.doesNotMatch(line('полная'), /можно сесть/);
    fixture.handle.close();
});
