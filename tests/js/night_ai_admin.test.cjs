'use strict';
// The sale of AI hosts on the admin screen (web/static/js/night-ai-admin.js) with a DOM double; no browser and no server.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');
const {Node, settle} = require('./night_case_harness.cjs');
const source = readFileSync(join(__dirname, '../../web/static/js/night-ai-admin.js'), 'utf8');

class Admin extends Node {
    constructor(tag) { super(tag); this.elements = []; }
    append(...nodes) { super.append(...nodes.filter(node => node !== '')); this.children.forEach(node => { if (node instanceof Node) node.parent = this; }); }
    replaceChildren(...nodes) { super.replaceChildren(...nodes.filter(node => node !== '')); this.children.forEach(node => { if (node instanceof Node) node.parent = this; }); }
    before(node) { const list = this.parent.children; list.splice(list.indexOf(this), 0, node); node.parent = this.parent; }
    remove() { this.parent.children = this.parent.children.filter(node => node !== this); }
    replaceWith(node) { const list = this.parent.children; list[list.indexOf(this)] = node; node.parent = this.parent; }
    focus() { this.focused = true; }
    scrollIntoView() {}
}
const all = (node, match, found = []) => { if (match(node)) found.push(node); node.children.forEach(child => { if (child instanceof Node) all(child, match, found); }); return found; };
const buttons = (root, label) => all(root, node => node.tagName === 'button' && node.textContent === label);
const profile = {profile_id: 'p1', label: 'GPT-6 Luna', preset: 'cloudru', model_id: 'openai/gpt-6-luna', current_revision: 1, enabled: false, available: true, is_default: false,
    credential_configured: true, masked_key: '••••'};
const offer = {id: 'o1', profile_id: 'p1', profile_label: 'GPT-6 Luna', profile_enabled: true, title: 'GPT-6 Luna', about: 'Быстрая.', sample: null, stars: 100, max_requests: 1200, enabled: true};
const bought = {id: 'b1', game_id: 'g', buyer: 'Игрок <b>', title: 'GPT-6 Luna', stars: 100, status: 'active', reason: null, paid_at: '2026-12-30T18:00:00Z', requests: 12, answers: 11};

const LIST = ['GPT-6 Luna — Cloud.ru: 18 и 89 ₽ за миллион токенов, партия ≈40 ₽', 'GigaChat 4 — Cloud.ru: 45 и 185 ₽, партия ≈95 ₽', 'Claude Haiku 4.5 — Cloud.ru: 196 и 982 ₽, партия ≈420 ₽']
    .map((label, index) => ({label, asks: [], settings: {preset: 'cloudru', model_id: ['openai/gpt-6-luna', 'gigachat-4', 'claude-haiku-4.5'][index]}}));

async function screen({offers = [], purchases = [], sure = true, profiles = [profile], ready = LIST.slice(0, 1)} = {}) {
    const boxes = {nightAiContent: new Admin('div'), nightAiMessage: new Admin('div')}, posts = [], asked = [];
    const document = {createElement: tag => new Admin(tag), addEventListener() {}, querySelector: () => null,
        getElementById: id => boxes[id] || all(boxes.nightAiContent, node => node.id === id)[0] || null};
    const window = {};
    const answers = {
        '/catalog': {enabled: true, external_allowed: true, vault_ready: true, narration_ready: true, policies: [], known_models: [], ready_models: ready,
            presets: [{id: 'cloudru', adapters: ['openai_chat'], auth_modes: ['bearer'], required_fields: [], optional_fields: [], local: false, manual_model_id: false, routing_required: false}]},
        '/profiles?limit=100': {items: profiles}, '/offers': {items: offers}, '/purchases?limit=100': {items: purchases, stars_total: purchases.length * 100},
        '/requests?limit=100': {items: []}, '/bindings?limit=100': {items: []},
        '/profiles/p1/probe': {samples: [
            {title: 'Сторож', original: '', asked: 'Кто там?', text: null, error: 'timeout', seconds: null, usage: null},
            {title: 'Ведущий', original: '', asked: 'Скучно что-то. Может, чаю?', text: 'Чайник на плите. А кто-то шагнул в библиотеку.', error: null, seconds: 2.1, usage: null}]},
    };
    runInNewContext(source, {window, document, Node, location: {hash: ''}, setTimeout, crypto: {randomUUID: () => '00000000-0000-4000-8000-000000000001'},
        confirm: text => { asked.push(text); return sure; },
        fetch: async (path, options) => {
            const name = path.replace('/api/admin/night-case/ai', '');
            if (options.method === 'POST') posts.push({name, body: JSON.parse(options.body)});
            return {ok: true, status: 200, json: async () => answers[name] || {}};
        }});
    await window.loadNightAi();
    const root = boxes.nightAiContent;
    return {root, posts, asked, submit: async () => { const form = all(root, node => node.tagName === 'form')[0]; await form.events.submit({preventDefault() {}}); await settle(); }, message: () => boxes.nightAiMessage.textContent, press: async (label, number = 0) => { assert.ok(buttons(root, label)[number], label); await buttons(root, label)[number].click(); await settle(); },
        input: label => all(root, node => node.tagName === 'label' && node.children[0].textContent === label)[0].children[1]};
}

test('a profile goes on sale: it is switched on, the price and the sample reach the server', async () => {
    const ui = await screen();
    await ui.press('Продавать игрокам');
    assert.match(ui.root.textContent, /Расход: GPT-6 Luna — Cloud\.ru: 18 и 89 ₽ за миллион токенов, партия ≈40 ₽/);
    assert.match(ui.root.textContent, /Тебе придёт примерно 109 ₽, игрок потратит примерно 160–230 ₽/);
    ui.input('Цена за партию, звёзды').value = '150'; ui.input('Цена за партию, звёзды').events.input();
    assert.match(ui.root.textContent, /Тебе придёт примерно 164 ₽/);
    ui.input('Коротко о нейросети').value = 'Отвечает быстро.';
    await ui.press('Выставить на продажу');
    assert.deepEqual(ui.posts.map(post => post.name), ['/profiles/p1/enabled', '/offers']);
    assert.deepEqual(ui.posts[1].body, {profile_id: 'p1', title: 'GPT-6 Luna', about: 'Отвечает быстро.', sample: null, stars: 150, max_requests: 1200, enabled: true});
    assert.match(ui.message(), /продаётся/);
});

test('a wrong price or number of answers is not sent', async () => {
    const ui = await screen();
    await ui.press('Продавать игрокам');
    for (const [label, wrong, right] of [['Цена за партию, звёзды', '0', '100'], ['Цена за партию, звёзды', '10.5', '100'], ['Ответов на партию', '20', '700']]) {
        ui.input(label).value = wrong; await ui.press('Выставить на продажу');
        assert.ok(ui.input(label).focused, label); ui.input(label).value = right;
    }
    assert.deepEqual(ui.posts, []);
});

test('the sample is the real answer of the model, and only a good one', async () => {
    const ui = await screen({offers: [offer]});
    await ui.press('Проверить');
    assert.equal(buttons(ui.root, 'Взять в пример').length, 1);
    await ui.press('Взять в пример');
    await ui.press('Сохранить');
    const saved = ui.posts.at(-1);
    assert.equal(saved.name, '/offers/o1');
    assert.deepEqual(saved.body.sample, {asked: 'Скучно что-то. Может, чаю?', answer: 'Чайник на плите. А кто-то шагнул в библиотеку.'});
    assert.equal('id' in saved.body || 'profile_label' in saved.body, false);
});

test('taken off sale with one press, the rest of the offer stays', async () => {
    const ui = await screen({offers: [offer]});
    await ui.press('Снять с продажи');
    assert.deepEqual(ui.posts, [{name: '/offers/o1', body: {profile_id: 'p1', title: 'GPT-6 Luna', about: 'Быстрая.', sample: null, stars: 100, max_requests: 1200, enabled: false}}]);
});

test('the stars go back only after a yes', async () => {
    const no = await screen({purchases: [bought], sure: false});
    assert.match(no.root.textContent, /Покупки · 100 ★/);
    assert.match(no.root.textContent, /Игрок <b> .*ведёт дело .*11 из 12 запросов/);
    await no.press('Вернуть звёзды');
    assert.deepEqual(no.posts, []);
    assert.match(no.asked[0], /Вернуть 100 ★ игроку Игрок <b>\?[^]*остановится/);
    const yes = await screen({purchases: [bought, {...bought, id: 'b2', status: 'refunded', reason: 'never_spoke'}]});
    assert.equal(buttons(yes.root, 'Вернуть звёзды').length, 1);
    assert.match(yes.root.textContent, /звёзды возвращены: ни одного ответа/);
    await yes.press('Вернуть звёзды');
    assert.deepEqual(yes.posts.map(post => post.name), ['/purchases/b1/refund']);
});

test('one key opens every model of its provider: the owner types it once', async () => {
    const ui = await screen({ready: LIST, profiles: []});
    assert.match(ui.root.textContent, /Все нейросети Cloud\.ru одним ключом: 3/);
    assert.ok(all(ui.root, node => node.tagName === 'label' && node.children[0].textContent === 'Название')[0].hidden, 'every profile takes the name of its model');
    await ui.submit();
    assert.deepEqual(ui.posts, []);
    assert.match(ui.message(), /Нужен ключ/);
    ui.input('Ключ API').value = 'test-key-only';
    await ui.submit();
    assert.deepEqual(ui.posts.map(post => [post.name, post.body.label, post.body.settings.model_id, post.body.secret]), LIST.map(row => ['/profiles', row.label.split(' — ')[0], row.settings.model_id, 'test-key-only']));
    assert.match(ui.message(), /Готово, профилей: 3/);
    assert.equal(ui.input('Ключ API').value, '', 'the key does not stay on the screen');
});

test('the first price grows with what the party costs, and every offer opens its own form', async () => {
    const haiku = {...profile, profile_id: 'p2', label: 'Claude Haiku 4.5', model_id: 'claude-haiku-4.5'};
    const second = {...offer, id: 'o2', title: 'GPT-6 Luna для своих', stars: 50};
    const ui = await screen({ready: LIST, profiles: [profile, haiku], offers: [offer, second]});
    await ui.press('Продавать игрокам', 1);
    assert.equal(ui.input('Цена за партию, звёзды').value, 600);
    await ui.press('Изменить', 3);   // two profiles, then two offers of one profile
    assert.equal(ui.input('Название для игроков').value, 'GPT-6 Luna для своих');
    await ui.press('Сохранить');
    assert.equal(ui.posts.at(-1).name, '/offers/o2');
});

test('an answer from the comparison becomes the sample of the model that gave it', async () => {
    const giga = {...profile, profile_id: 'p2', label: 'GigaChat 4', model_id: 'gigachat-4'};
    const ui = await screen({ready: LIST, profiles: [profile, giga]});
    await ui.press('Проверить');
    await ui.press('Сравнить с другими моделями');
    assert.equal(buttons(ui.root, 'Взять в пример').length, 2, 'a model without a profile has nothing to sell');
    await ui.press('Взять в пример', 1);
    assert.match(ui.root.textContent, /Продажа: «GigaChat 4»/);
    assert.equal(ui.input('Цена за партию, звёзды').value, 150);
});
