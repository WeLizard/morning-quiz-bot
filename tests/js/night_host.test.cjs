'use strict';
// «Кто ведёт дело»: the game by default, an AI host bought for the party, the key of any player kept on their own device.
const test = require('node:test');
const assert = require('node:assert/strict');
const {find, settle, controller, VIEWER} = require('./night_case_harness.cjs');
const plain = value => JSON.parse(JSON.stringify(value));
const BOOT = {enabled: true, cases: [], viewer_account_id: VIEWER, capabilities: {ai_narrator: true}};
const LOBBY = {schema: 'night-lobby/2', case_ref: {id: 'case', version: 1}, revision: 3,
    lobby: {lobby_revision: 1, seats: [{seat: 'seat01', name: 'Вера', ready: true}], self_seat: 'seat01', can_start: true, self: {seat: 'seat01', ready: true, address_form: 'f'}},
    public: {clock: {window_idx: 0, window_seq: 0}}, self: null};
const RUNNING = {runtime_status: 'running', game_revision: 7, public: {clock: {window_idx: 1, window_seq: 1, opens_at: '2026-12-30T06:00:00Z', closes_at: '2026-12-30T16:00:00Z'}, players: [], board: [], chronicle: []},
    self: {account_id: VIEWER, character_id: 'maid', status: 'active', ap: 3, actor_seq: 1, observations: []}, menu: []};
const HOST = {status: 'authored', model_label: null, mode: 'authored', epoch: 2, host_ready: false, can_configure: true, own_key: false, staged_credential_id: null};
const OFFERS = {items: [{id: 'luna', title: 'GPT-6 Luna', about: 'Быстрая и живая.', stars: 100, answers: 700, sample: {asked: 'Скучно что-то. Может, чаю?', answer: 'Самовар ещё тёплый, садись.'}},
    {id: 'giga', title: 'GigaChat 4', about: '', stars: 150, answers: 600, sample: null}], terms: ['Платишь один раз.', 'Звёзды вернутся.']};
const PRESETS = {byok_ready: true, reason: null, items: [
    {id: 'cloudru', title: 'Cloud.ru', required_fields: [], optional_fields: [], models: ['openai/gpt-6-luna', 'raw'], manual_model_id: true,
        ready: [{label: 'GPT-6 Luna — партия ≈40 ₽', settings: {preset: 'cloudru', model_id: 'openai/gpt-6-luna', json_output: 'json_schema'}}]},
    {id: 'yandex', title: 'Yandex AI Studio', required_fields: ['folder_id'], optional_fields: [], models: [], manual_model_id: true, ready: []}]};
const button = (host, text) => find(host, node => node.tagName === 'button' && node.textContent.replace(/\s+/g, ' ').trim() === text);
const labelled = (host, label) => find(host, node => ['input', 'select'].includes(node.tagName) && node.attrs['aria-label'] === label);
const row = (host, title) => find(host, node => node.className === 'ncase-lead' && node.textContent.startsWith(title));
const device = (kept = {}) => ({kept, getItem: key => kept[key] ?? null, setItem(key, value) { kept[key] = value; }, removeItem(key) { delete kept[key]; }});

/* A party with a scripted server: ``state.ai`` is what the server says of the host. */
async function party({view = LOBBY, ai = HOST, offers = OFFERS, tg = null, storage = device(), answers = {}} = {}) {
    const state = {ai: {...ai}}, waits = [];
    const fixture = controller(view, (url, init) => {
        for (const [end, answer] of Object.entries(answers)) if (url.endsWith(end)) return answer(state, init);
        if (url === '/api/night-case/ai/offers') return offers;
        if (url === '/api/night-case/ai/presets') return PRESETS;
        if (url.endsWith('/ai')) return state.ai;
        if (url.endsWith('/start')) return {receipt: {accepted: true}};
        if (/\/ai\/|\/presence$/.test(url)) return {status: 'ok'};
        return undefined;
    }, {bootstrap: BOOT, telegram: () => tg, page: {localStorage: storage}, wait: fn => { waits.push(fn); return waits.length; }});
    await settle();
    const {host, calls} = fixture, press = async text => { const node = button(host, text) || row(host, text); assert.ok(node, `нет кнопки «${text}»: ${host.textContent}`); node.click(); await settle(); };
    return {...fixture, state, waits, press, storage, sent: end => calls.filter(call => call.url.endsWith(end)), text: () => host.textContent.replace(/\s+/g, ' ')};
}
const openTab = async game => { game.menu.items.find(item => item.id === 'night-case-narrator').onSelect(); await settle(); };

test('the game leads by default, even where the operator has a standing AI host: nobody spends money unasked', async () => {
    for (const host_ready of [false, true]) {
        const game = await party({ai: {...HOST, host_ready}});
        assert.equal(row(game.host, 'Ведёт игра').attrs['aria-pressed'], 'true');
        assert.equal(Boolean(row(game.host, 'ИИ-ведущий от автора игры')), host_ready);
        assert.match(game.text(), /На свои слова игра не отвечает/);
        await game.press('Начать дело');
        assert.deepEqual(plain(game.sent('/start')[0].body.params), {ai: {mode: 'authored', expected_epoch: 2, staged_credential_id: null}});
        game.handle.close();
    }
});

test('every AI host on sale shows its price; the chosen one shows how it answers and the terms', async () => {
    const game = await party();
    assert.match(row(game.host, 'GPT-6 Luna').textContent, /100 ★/); assert.match(row(game.host, 'GigaChat 4').textContent, /150 ★/);
    assert.doesNotMatch(game.text(), /Самовар/);
    await game.press('GPT-6 Luna 100 ★');
    assert.match(game.text(), /Скучно что-то. Может, чаю\? Самовар ещё тёплый/);
    assert.match(game.text(), /до 700 ответов/); assert.match(game.text(), /Условия покупки Платишь один раз/);
    await game.press('Начать дело');
    assert.equal(game.sent('/start').length, 0); assert.match(game.text(), /Сначала оплати ведущего/);
    game.handle.close();
});

test('inside Telegram the invoice opens over the game; a paid party starts with the bought host', async () => {
    const opened = [], tg = {openInvoice: (link, done) => opened.push({link, done})};
    const game = await party({tg, answers: {'/ai/purchase': () => ({purchase_id: 'p', link: 'https://t.me/$invoice'})}});
    await game.press('GPT-6 Luna 100 ★'); await game.press('Купить за 100 ★');
    assert.deepEqual(plain(game.sent('/ai/purchase')[0].body), {offer_id: 'luna', stars: 100});
    assert.equal(opened[0].link, 'https://t.me/$invoice');
    game.state.ai.purchase = {title: 'GPT-6 Luna', stars: 100, status: 'paid', reason: null, mine: true, answers_left: 700};
    opened[0].done('paid'); await settle();
    assert.match(game.text(), /Оплачено: ИИ-ведущий «GPT-6 Luna»/);
    assert.equal(row(game.host, 'Ведёт игра'), undefined, 'nothing more to choose');
    await game.press('Начать дело');
    assert.deepEqual(plain(game.sent('/start')[0].body.params), {ai: {mode: 'bought', expected_epoch: 2, staged_credential_id: null}});
    game.handle.close();
});

test('a closed invoice leaves the choice as it was', async () => {
    const tg = {openInvoice: (_link, done) => done('cancelled')};
    const game = await party({tg, answers: {'/ai/purchase': () => ({purchase_id: 'p', link: 'https://t.me/$invoice'})}});
    await game.press('GPT-6 Luna 100 ★'); await game.press('Купить за 100 ★');
    assert.ok(button(game.host, 'Купить за 100 ★')); assert.doesNotMatch(game.text(), /Счёт на/);
    game.handle.close();
});

test('in a browser the invoice is a link to Telegram and the page itself notices the payment', async () => {
    const game = await party({answers: {'/ai/purchase': () => ({purchase_id: 'p', link: 'https://t.me/$invoice'})}});
    await game.press('GPT-6 Luna 100 ★'); await game.press('Купить за 100 ★');
    const link = find(game.host, node => node.tagName === 'a' && node.href === 'https://t.me/$invoice');
    assert.equal(link.textContent, 'Открыть оплату в Telegram');
    await game.press('Проверить оплату'); assert.match(game.text(), /Оплата пока не пришла/);
    game.waits.at(-1)(); await settle();
    const before = game.waits.length; assert.ok(before >= 2, 'not paid yet: it asks again');
    game.state.ai.purchase = {title: 'GPT-6 Luna', stars: 100, status: 'paid', reason: null, mine: true, answers_left: 700};
    game.waits.at(-1)(); await settle();
    assert.match(game.text(), /Оплачено/); assert.equal(game.waits.length, before, 'paid: nothing more to wait for');
    game.handle.close();
});

test('a changed price is shown before anybody pays it', async () => {
    let read = 0;
    const game = await party({answers: {'/ai/offers': () => (read++, {...OFFERS, items: [{...OFFERS.items[0], stars: read > 1 ? 120 : 100}]}),
        '/ai/purchase': () => { throw Object.assign(new Error(), {code: 'price_changed', status: 409}); }}});
    await game.press('GPT-6 Luna 100 ★'); await game.press('Купить за 100 ★');
    assert.match(game.text(), /Цена изменилась/); assert.ok(button(game.host, 'Купить за 120 ★'));
    game.handle.close();
});

test('the buyer may take the money back before the start, after a second question', async () => {
    const purchase = {title: 'GPT-6 Luna', stars: 100, status: 'paid', reason: null, mine: true, answers_left: 700};
    const game = await party({ai: {...HOST, purchase}, answers: {'/ai/purchase/cancel': state => { state.ai.purchase = {...purchase, status: 'refund_due', reason: 'cancelled'}; return {status: 'cancelled'}; }}});
    await game.press('Отменить покупку'); assert.equal(game.sent('/ai/purchase/cancel').length, 0);
    assert.match(game.text(), /Вернуть 100 ★/);
    await game.press('Отменить покупку'); assert.equal(game.sent('/ai/purchase/cancel').length, 1);
    assert.match(game.text(), /возвращаются: покупка отменена/); assert.ok(row(game.host, 'Ведёт игра'));
    game.handle.close();
});

test('an own key: the model brings its settings, the key stays on this device and starts the case', async () => {
    const game = await party({answers: {'/ai/byok': state => { Object.assign(state.ai, {mode: 'byok', staged_credential_id: 'staged-1', expires_at: '2026-12-30T21:00:00Z'}); return {result: {}}; }}});
    await game.press('Свой ключ нейросети бесплатно');
    await game.press('Начать дело'); assert.equal(game.sent('/start').length, 0, 'no start without a key');
    assert.match(game.text(), /Где взять ключ Открой console\.cloud\.ru/);
    const secret = labelled(game.host, 'Ключ API');
    assert.deepEqual([secret.type, secret.autocomplete], ['password', 'new-password']);
    labelled(game.host, 'Нейросеть').value = 'openai/gpt-6-luna'; secret.value = 'BYOK_SECRET_CANARY';
    await game.press('Подключить ключ');
    assert.deepEqual(plain({...game.sent('/ai/byok')[0].body, client_request_id: 'id'}), {expected_epoch: 2, client_request_id: 'id', secret: 'BYOK_SECRET_CANARY',
        settings: {preset: 'cloudru', model_id: 'openai/gpt-6-luna', json_output: 'json_schema'}});
    assert.equal(secret.value, '');
    assert.deepEqual(Object.keys(game.storage.kept), ['qw-night-key:v1:' + VIEWER]);
    await game.press('Начать дело');
    assert.deepEqual(plain(game.sent('/start')[0].body.params), {ai: {mode: 'byok', expected_epoch: 2, staged_credential_id: 'staged-1'}});
    assert.equal(game.calls.filter(call => JSON.stringify(call.body || '').includes('BYOK_SECRET_CANARY')).length, 1, 'the key leaves the device once');
    game.handle.close();
});

test('without the tick nothing is remembered; a remembered key joins the next party in one press and can be forgotten', async () => {
    const first = await party({});
    await first.press('Свой ключ нейросети бесплатно');
    labelled(first.host, 'Нейросеть').value = 'openai/gpt-6-luna'; labelled(first.host, 'Ключ API').value = 'once';
    find(first.host, node => node.tagName === 'input' && node.type === 'checkbox').checked = false;
    await first.press('Подключить ключ');
    assert.deepEqual(first.storage.kept, {}); first.handle.close();

    const settings = {preset: 'cloudru', model_id: 'openai/gpt-6-luna', json_output: 'json_schema'};
    const storage = device({['qw-night-key:v1:' + VIEWER]: JSON.stringify({settings, secret: 'kept-key-9999'}), 'qw-night-key:v1:somebody': 'x'});
    const next = await party({storage});
    await next.press('Свой ключ нейросети бесплатно');
    assert.match(next.text(), /ключ …9999: Cloud\.ru, GPT-6 Luna\./); assert.doesNotMatch(next.text(), /kept-key/);
    await next.press('Подключить к партии');
    assert.deepEqual(plain(next.sent('/ai/byok')[0].body.settings), settings); assert.equal(next.sent('/ai/byok')[0].body.secret, 'kept-key-9999');
    await next.press('Забыть ключ на этом устройстве');
    assert.deepEqual(Object.keys(storage.kept), ['qw-night-key:v1:somebody']); assert.ok(labelled(next.host, 'Ключ API'));
    next.handle.close();
});

test('in a running case any player may bring a key or buy, and takes back only their own', async () => {
    const guest = {status: 'authored', model_label: null, epoch: 4, own_key: false, can_bring_key: true};
    const game = await party({view: RUNNING, ai: guest, answers: {'/ai/byok': state => { Object.assign(state.ai, {status: 'ai', model_label: 'gpt-6-luna', own_key: true, own_words: true, epoch: 5}); return {result: {}}; }}});
    await openTab(game);
    assert.ok(row(game.host, 'GPT-6 Luna')); assert.equal(row(game.host, 'ИИ-ведущий от автора игры'), undefined);
    await game.press('Свой ключ нейросети бесплатно');
    labelled(game.host, 'Нейросеть').value = 'openai/gpt-6-luna'; labelled(game.host, 'Ключ API').value = 'guest-key';
    await game.press('Подключить ключ');
    assert.equal(game.sent('/ai/byok')[0].body.expected_epoch, 4);
    assert.match(game.text(), /Работает твой ключ/); assert.equal(row(game.host, 'Ведёт игра'), undefined);
    await game.press('Забрать свой ключ');
    assert.equal(game.sent('/ai/off')[0].body.expected_epoch, 5);
    game.handle.close();
});

test('whoever may change nothing has no such page; a bought host that was switched off comes back', async () => {
    const watcher = await party({view: RUNNING, ai: {status: 'ai', model_label: 'GigaChat 4', own_words: true}});
    assert.equal(watcher.menu.items.some(item => item.id === 'night-case-narrator'), false);
    watcher.handle.close();
    const purchase = {title: 'GigaChat 4', stars: 150, status: 'active', reason: null, mine: true, answers_left: 412};
    const game = await party({view: RUNNING, ai: {...HOST, epoch: 6, purchase}});
    await openTab(game);
    assert.match(game.text(), /Осталось ответов: 412/); assert.equal(row(game.host, 'Ведёт игра'), undefined);
    await game.press('Вернуть купленного ведущего');
    assert.deepEqual(plain(game.sent('/ai/purchase/resume')[0].body), {expected_epoch: 6});
    game.handle.close();
});

test('a guest of the lobby learns that a key can be brought later', async () => {
    const game = await party({ai: {status: 'authored', model_label: null}});
    assert.match(game.text(), /свой ключ сможет подключить любой игрок/); assert.equal(game.sent('/ai/offers').length, 0);
    game.handle.close();
});
