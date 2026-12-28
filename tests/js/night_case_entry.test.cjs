'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');

// Exercise the owning app entry with both controllers present. No game rules,
// server state, Telegram SDK or audio are substituted into the routing decision.
function entry({authenticated = false, enabled = true} = {}) {
    const text = readFileSync(join(__dirname, '../../web/mini_client/app.js'), 'utf8');
    const start = text.indexOf('    const nightDownloads =');
    const end = text.indexOf('    // Chat page:', start);
    assert.ok(start >= 0 && end > start);
    const calls = [], requests = [], nodes = [];
    const content = {dataset: {}, replaceChildren(...children) { nodes.splice(0, nodes.length, ...children); }, append(...children) { nodes.push(...children); }};
    const node = (label, children = []) => ({label, children});
    const scope = {content, nav: {}, feedback: {}, generation: 0, tg: null, gm() {}, setTimeout, clearTimeout,
        document: {getElementById() { return null; }, documentElement: {classList: {add() {}}}},
        state: {authenticated, chats: [{chat_id: '-123', type: 'supergroup', title: 'Старый стол'}]},
        stopRoomClassic() {}, consumeNightLaunch() {}, shell() {}, navigate() {}, guestHome() {}, saveContrast() {}, noteGameOpened() {},
        note(host, label) { host.append({label}); },
        el(tag, label, cls) { return {tag, label, cls, children: [], append(...children) { this.children.push(...children); }}; },
        button(label, click, kind) { return {label, click, kind}; },
        guestRequest: async url => { requests.push(url); return {enabled, viewer_account_id: 'viewer', capabilities: {legacy_mafia: true}, cases: []}; },
        window: {QuizPlay: {stop() {}}, NightCity: {close() {}, kit: {
            header: () => ({node: node('header'), set() {}}), loadShell() {}, useWorld() {},
            panel: (options, ...children) => node(options.title, children), note: text => node(text),
            stack: (...children) => node('', children), button: (label, click) => ({label, click}),
        }, open(options) { calls.push({mode: 'legacy_mafia', options}); }},
            NightCase: {close() { calls.push({closed: 'night_case'}); }, open(options) { calls.push({mode: 'night_case', options}); }}},
    };
    runInNewContext(text.slice(start, end) + '\nthis.open = openNightCity;', scope);
    return Object.assign(scope, {calls, requests, nodes});
}
function buttons(nodes) { return nodes.flatMap(node => [node, ...buttons(node.children || [])]).filter(node => node.click); }

function lazyEntry(append) {
    const app = entry();
    const asset = (tagName, url) => ({tagName, getAttribute: () => url});
    const scripts = ['kit','quick','case'].map(url => asset('SCRIPT', url));
    app.document = {
        getElementById: () => ({content: {querySelectorAll: tag => tag === 'link' ? [asset('LINK', 'style')] : scripts}}),
        createElement: () => ({remove() {}}),
        head: {append(node) { queueMicrotask(() => append(node.src || node.href, node)); }},
    };
    return app;
}

test('failed download preserves invitation, retries only the missing file and opens the right table once', async () => {
    const files = [];
    const app = lazyEntry((url, node) => {
        if (url === 'case' && !files.includes(url)) node.onerror();
        else node.onload();
        files.push(url);
    });
    const target = app.state.nightTarget = {roomId: 'invited-room'};
    await app.open(target);
    assert.equal(app.state.nightTarget, target);
    assert.deepEqual(app.requests, []);
    assert.deepEqual(app.calls, []);
    const retry = buttons(app.nodes)[0];
    assert.equal(retry.label, 'Повторить');
    retry.click(); retry.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(files, ['kit', 'style', 'quick', 'case', 'case']);
    assert.equal(app.calls.length, 1);
    assert.equal(app.calls[0].options.target, target);
    assert.equal(app.state.nightTarget, null);
});

test('a late download cannot enter the game after leaving the screen', async () => {
    let finish;
    const app = lazyEntry((url, node) => { if (url === 'case') finish = node.onload; else node.onload(); });
    const target = app.state.nightTarget = {roomId: 'invited-room'};
    let home;
    app.shell = options => { home = options.onHome; };
    app.guestHome = () => { app.generation++; };
    const pending = app.open(target);
    await new Promise(resolve => setImmediate(resolve));
    home();
    assert.equal(app.state.nightTarget, null);
    finish();
    await pending;
    assert.deepEqual(app.calls, []);
    assert.deepEqual(app.requests, []);
});

test('a broken game controller never consumes an invitation or opens a substitute game', async () => {
    for (const enabled of [true, false]) {
        const app = entry({enabled});
        const target = app.state.nightTarget = {code: 'ABCD-EFGH'};
        (enabled ? app.window.NightCase : app.window.NightCity).open = () => { throw new Error('startup failed'); };
        await app.open(target);
        assert.equal(app.state.nightTarget, target);
        assert.ok(!app.calls.some(call => call.mode));
        assert.equal(buttons(app.nodes)[0].label, 'Перезагрузить приложение');
    }
});

test('enabled Case preserves direct Telegram legacy table target without a Case bootstrap', async () => {
    const app = entry({authenticated: true});
    await app.open({chatId: '-123'});
    assert.equal(app.calls.length, 2);
    assert.equal(app.calls[0].closed, 'night_case');
    assert.equal(app.calls[1].mode, 'legacy_mafia');
    assert.equal(app.calls[1].options.target.chatId, '-123');
    assert.equal(app.requests.length, 0);
});

test('main entry opens Case with no classic Mafia callback even when the server allows it', async () => {
    const app = entry(); await app.open();
    assert.equal(app.calls[0].mode, 'night_case');
    assert.equal(app.calls[0].options.openLegacy, undefined);
    assert.ok(!buttons(app.nodes).some(node => node.label === 'Классическая Мафия'));
});

for (const target of [{roomId: 'old-room'}, {room: {id: 'old-room'}}, {code: 'old-invite'}]) {
    test('Room target opens the case directly, no mode choice: ' + JSON.stringify(target), async () => {
        const app = entry(); await app.open(target);
        assert.equal(app.calls.filter(call => call.mode).length, 1);
        assert.equal(app.calls.at(-1).mode, 'night_case');
        assert.equal(JSON.stringify(app.calls.at(-1).options.target), JSON.stringify(target));
    });
}

test('explicit Case room target opens the case', async () => {
    const app = entry(); await app.open({roomId: 'case-room', mode: 'night_case'});
    assert.equal(app.calls[0].mode, 'night_case');
    assert.equal(app.calls[0].options.target.roomId, 'case-room');
});

test('legacy normalization preserves long tokens and applies to explicit classic routing', async () => {
    const long = 'A'.repeat(43), app = entry();
    await app.open({code: long, mode: 'legacy_mafia'});
    assert.equal(app.calls.at(-1).options.target.code, long);
    assert.equal(app.calls.at(-1).options.target.short, undefined);
    for (const code of ['abcdefgh', 'ABCD-EFGH']) {
        await app.open({code, mode: 'legacy_mafia'});
        assert.equal(app.calls.at(-1).options.target.short, code);
        assert.equal(app.calls.at(-1).options.target.code, undefined);
        assert.equal(app.calls.at(-2).closed, 'night_case');
    }
});

test('eight-symbol room code goes to the case as its own code', async () => {
    const app = entry(); await app.open({code: 'ABCDEFGH'});
    assert.equal(app.calls.at(-1).mode, 'night_case');
    assert.equal(app.calls.at(-1).options.target.code, 'ABCDEFGH');
});
