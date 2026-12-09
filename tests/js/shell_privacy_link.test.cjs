// UI_RULES §5: the hub ⚙ menu links the privacy policy (/app/privacy) in the core block, right before
// «Сообщить о проблеме», which stays last. Games keep their menus as they were.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runInNewContext} = require('node:vm');
const shellSource = fs.readFileSync(path.resolve(__dirname, '../../web/shell/qw-shell.js'), 'utf8');

class Node {
    constructor(tag) { this.tagName = tag; this.children = []; this.attrs = {}; this.events = {}; this.dataset = {}; this.style = {setProperty() {}}; this.innerHTML = ''; this.hidden = false;
        const set = new Set(); this.classList = {add: c => set.add(c), remove: c => set.delete(c), toggle: (c, on) => (on ?? !set.has(c)) ? set.add(c) : set.delete(c), contains: c => set.has(c)}; }
    append(...nodes) { this.children.push(...nodes); }
    prepend(...nodes) { this.children.unshift(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    remove() {}
    insertAdjacentHTML() {}
    setAttribute(key, value) { this.attrs[key] = String(value); }
    removeAttribute(key) { delete this.attrs[key]; }
    addEventListener(kind, fn) { this.events[kind] = fn; }
    removeEventListener() {}
    querySelector() { return null; }
    querySelectorAll() { return []; }
    focus() {}
}

function shell({mode, telegram = null, popup = true}) {
    const root = new Node('html'), body = new Node('body');
    const document = {documentElement: root, head: new Node('head'), body, activeElement: null, createElement: tag => new Node(tag),
        querySelector() { return null; }, querySelectorAll() { return []; }, addEventListener() {}, removeEventListener() {}};
    const calls = {openLink: [], open: [], assign: []};
    const win = {document, addEventListener() {}, open: (url, target) => { calls.open.push([url, target]); return popup ? {opener: 'hub'} : null; }};
    if (telegram) win.Telegram = {WebApp: {initData: 'query_id=1', version: '8.0', platform: 'android', themeParams: {}, colorScheme: 'dark', ...telegram,
        isVersionAtLeast: v => Number(v) <= 8, ready() {}, expand() {}, disableVerticalSwipes() {}, setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {},
        BackButton: {show() {}, hide() {}, onClick() {}}, SettingsButton: {show() {}, onClick() {}}, HapticFeedback: {selectionChanged() {}},
        onEvent() {}, openLink: url => calls.openLink.push(url)}};
    runInNewContext(shellSource, {window: win, document, localStorage: {getItem() { return null; }, setItem() {}},
        sessionStorage: {getItem() { return null; }}, history: {pushState() {}, replaceState() {}, back() {}, state: null},
        location: {href: 'https://quiz.example/app#games', search: '', hash: '#games', pathname: '/app', assign: url => calls.assign.push(url)},
        URL, addEventListener() {}, matchMedia() { return {matches: false, addEventListener() {}}; }, getComputedStyle() { return {getPropertyValue() { return ''; }}; },
        setTimeout, clearTimeout, requestAnimationFrame: fn => fn(), Intl, Promise, CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } }, dispatchEvent() {}});
    const QW = win.QW;
    QW.boot({mode, history: false, ...(mode === 'game' ? {gameId: 'farm', title: 'Весёлый фермер'} : {})});
    QW.menu.open();
    const menu = body.children.find(node => node.className === 'qw-menu');
    const items = menu.children.filter(node => node.dataset?.qwItem).map(node => node.dataset.qwItem);
    const press = id => menu.children.find(node => node.dataset?.qwItem === id).events.click();
    return {QW, items, press, calls, menu};
}

test('hub menu: the policy sits in the core block right before «Сообщить о проблеме»', () => {
    const {items} = shell({mode: 'hub'});
    assert.deepEqual(items.slice(-2), ['qw-privacy', 'qw-report']);
    assert.equal(items.filter(id => id === 'qw-privacy').length, 1);
});

test('game menus do not get the policy item', () => {
    const {items} = shell({mode: 'game'});
    assert.ok(!items.includes('qw-privacy'));
    assert.equal(items.at(-1), 'qw-report');
});

test('inside Telegram the policy opens through openLink with an absolute URL', () => {
    const {press, calls, QW} = shell({mode: 'hub', telegram: {}});
    press('qw-privacy');
    assert.deepEqual(calls.openLink, ['https://quiz.example/app/privacy']);
    assert.equal(calls.open.length + calls.assign.length, 0);
    assert.equal(QW.menu.isOpen(), false, 'the menu closes');
});

test('in a browser the policy opens in a new tab, and falls back to the same tab when popups are blocked', () => {
    const opened = shell({mode: 'hub'});
    opened.press('qw-privacy');
    assert.deepEqual(opened.calls.open, [['https://quiz.example/app/privacy', '_blank']]);
    assert.equal(opened.calls.assign.length, 0, 'one page, not two');
    const blocked = shell({mode: 'hub', popup: false});
    blocked.press('qw-privacy');
    assert.deepEqual(blocked.calls.assign, ['https://quiz.example/app/privacy']);
});
