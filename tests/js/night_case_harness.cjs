'use strict';
// Shared harness of the Night Case client tests: a tiny DOM, the shell's prefs and a live controller
// of web/mini_client/night-case-ui.js run in a vm with a stub NightCity kit and a scripted request().
const fs = require('node:fs');
const path = require('node:path');
const {runInNewContext} = require('node:vm');
const source = fs.readFileSync(path.resolve(__dirname, '../../web/mini_client/night-case-ui.js'), 'utf8');
const hostSource = fs.readFileSync(path.resolve(__dirname, '../../web/mini_client/night-host.js'), 'utf8');
const kitSource = fs.readFileSync(path.resolve(__dirname, '../../web/mini_client/night-city-kit.js'), 'utf8');
// The kit is a stub, but which link an owner sends is a rule: the real functions are run.
const inviteSource = kitSource.slice(kitSource.indexOf('kit.inviteUrl ='), kitSource.indexOf('const CODE ='));
const shellSource = fs.readFileSync(path.resolve(__dirname, '../../web/shell/qw-shell.js'), 'utf8');

class Node {
    constructor(tag) { this.tagName = tag; this.children = []; this.attrs = {}; this.events = {}; this.dataset = {}; this.value = ''; this._text = ''; this.className = ''; this.classList = {add() {}, remove() {}};
        this.style = {props: {}, setProperty(key, value) { this.props[key] = value; }}; }
    set textContent(value) { this._text = String(value); this.children = []; }
    get textContent() { return this._text + this.children.map(x => typeof x === 'string' ? x : x.textContent).join(' '); }
    set innerHTML(value) { throw new Error('HTML parsing is forbidden'); }
    append(...nodes) { this.children.push(...nodes.filter(x => x != null)); }
    prepend(...nodes) { this.children.unshift(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; this._text = ''; }
    setAttribute(key, value) { this.attrs[key] = String(value); }
    removeAttribute(key) { delete this.attrs[key]; }
    addEventListener(kind, fn) { this.events[kind] = fn; }
    click() { return this.events.click?.(); }
}
const find = (node, predicate) => predicate(node) ? node : node.children.map(x => x instanceof Node ? find(x, predicate) : null).find(Boolean);
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); };
// WebCrypto digest resolves from the thread pool, so a cold first call could outlast settle() (a flaky scene test,
// 2026-11-26). The same SHA-256 computed in place resolves at once.
const subtle = {async digest(_algorithm, bytes) { const hash = require('node:crypto').createHash('sha256').update(Buffer.from(bytes)).digest(); return hash.buffer.slice(hash.byteOffset, hash.byteOffset + hash.length); }};

function shellPrefs(IntlImpl = Intl, saved = {}) {
    const root = new Node('html'); root.style = {setProperty() {}};
    root.classList = {toggle() {}, add() {}, remove() {}};
    const document = {documentElement: root, head: new Node('head'), body: new Node('body'),
        createElement(tag) { return new Node(tag); }, querySelector() { return null; }, querySelectorAll() { return []; },
        addEventListener() {}, removeEventListener() {}};
    const win = {document, addEventListener() {}};
    runInNewContext(shellSource, {window: win, document, Intl: IntlImpl, localStorage: {getItem() { return null; }, setItem(_key, value) { saved.value = value; }},
        sessionStorage: {getItem() { return null; }}, location: {search: '', hash: '', pathname: '/app'},
        addEventListener() {}, matchMedia() { return {matches: false, addEventListener() {}}; },
        getComputedStyle() { return {getPropertyValue() { return ''; }}; }, setTimeout, clearTimeout});
    return {prefs: win.QW.prefs, QW: win.QW, saved};
}

const VIEWER = '70a7918e-00ad-40da-9ad8-136a4b2bbc0a';
function controller(view, requestHook, options = {}) {
    const calls = [], nodes = [], intervals = new Set(); let next = 0;
    const make = (tag, cls, text) => { const node = new Node(tag); node.className = cls || ''; if (text != null) node.textContent = text; nodes.push(node); return node; };
    const wrap = (cls, children) => { const node = make('section', cls); node.append(...children.flat(Infinity)); return node; };
    const kit = {
        button(label, click, opts) { const node = make('button', 'qw-btn ' + opts.kind); if (typeof label === 'object') node.append(label); else node.textContent = label; node.disabled = Boolean(opts.disabled); node.addEventListener('click', click); return node; },
        panel(opts, ...children) { return wrap('nc-card', [make('h2', '', opts.title), opts.count ? make('span', 'nc-count', opts.count) : null, ...children].filter(Boolean)); },
        evidence(opts) { return wrap(`nc-evidence ${opts.kind}`, [make('span', 'nc-evidence-kind', opts.kind === 'claim' ? 'Утверждение' : 'Доказательство'), make('strong', '', opts.title),
            opts.image ? Object.assign(make('img', 'pic'), {src: opts.image}) : null, make('span', 'meta', opts.meta), make('p', '', opts.text), ...(opts.children || [])].filter(Boolean)); },
        row(...items) { return wrap('qw-btn-row', items); }, stack(...items) { return wrap('qw-btn-stack', items); },
        scene(opts) { return wrap('nc-hero', [opts.eyebrow ? make('span', 'nc-eyebrow', opts.eyebrow) : null, make('h2', '', opts.title), make('p', '', opts.text || ''), ...(opts.body || []), opts.bar || null]); },
        alert(opts) { return make('p', '', opts.title); },
        netBanner(opts) { const node = wrap('nc-net', [make('span', '', opts.text)]); if (opts.onRetry) node.append(this.button('Повторить', opts.onRetry, {kind: 'secondary'})); return node; },
        roleBadge(opts) { return make('strong', '', opts.title); }, secret(value) { return make('p', '', value); },
        header() { return {node: make('header'), set() {}}; }, timer() { return {clock: make('span'), stop() {}}; },
        loadShell() {}, useWorld() {}, seats(rows) { return wrap('seats', rows.map(row => make('span', '', row.name))); },
        track(opts) { const node = make('div', 'nc-track'); node.setAttribute('aria-label', opts.label || ''); node.dataset.ready = String(opts.ready); node.dataset.total = String(opts.total); return node; },
        dock(opts) { return wrap('nc-dock', [opts.hint ? make('p', 'nc-dock-hint', opts.hint) : null, ...opts.buttons].filter(Boolean)); },
        tag(value) { return make('span', 'nc-tag', value); }, ticket(opts) { return wrap('nc-code', [make('span', 'nc-code-value', opts.code)]); },
        // World pack art as the kit gives it (frames, emblems, the card back) when a world is in use.
        art(name) { const file = {frame_hero: 'frame_hero', frame_evidence: 'frame_evidence', frame_dossier: 'frame_dossier', card_back_role: 'back_role',
            emblem_investigation: 'emblem_investigation', emblem_shadow: 'emblem_shadow', emblem_independent: 'emblem_independent'}[name]
                || (/^state_(clock|phone|bell|drawer|versions|salver|chair|pen|candle)$/.test(name) ? name : null);
            return options.worldArt && file ? `/app/night/worlds/manor_lake/${file}.webp` : ''; },
        roleCard(opts) { const node = make('div', 'nc-rolecard back'); const url = this.art('card_back_role');
            if (url) node.append(Object.assign(make('img'), {src: url})); node.addEventListener('click', () => opts.onOpen?.()); return node; },
        // The case tells the player where it is; the tests read the places it asked for.
        music: {places: [], follow(place) { this.places.push(place); }, stop() { this.places.push(null); }},
        toggle(opts) { const node = make('button', 'nc-toggle', opts.title); node.dataset.on = String(opts.on); node.addEventListener('click', () => opts.onChange(!opts.on)); node.append(make('span', '', opts.text)); return node; },
    };
    runInNewContext(inviteSource, {kit, encodeURIComponent});
    const zoneApi = shellPrefs(options.Intl || Intl).prefs;
    const menu = {items: [], register(items) { this.items = items; }};
    const win = {NightCity: {kit, parseLaunch: () => null}, QW: {prefs: zoneApi, configure() {}, menu, nav: options.nav || {push() {}, pop() {}}}, crypto: {randomUUID: () => `request-${++next}`, subtle},
        ...options.page};   // what the browser page can do beside that: frames, scrolling, its height
    const host = new Node('div');
    const listeners = new Map();
    const doc = {createElement: make, documentElement: new Node('html'), body: new Node('body'), hidden: false,
        addEventListener(kind, listener, {signal} = {}) { listeners.set(kind, listener); signal?.addEventListener('abort', () => listeners.delete(kind)); }};
    runInNewContext(hostSource, {window: win, document: doc, setTimeout: options.wait || setTimeout, clearTimeout});
    runInNewContext(source, {window: win, document: doc, AbortController, setTimeout, clearTimeout, TextEncoder, Intl: options.Intl || Intl,
        setInterval(fn) { intervals.add(fn); return fn; }, clearInterval(fn) { intervals.delete(fn); }});
    const request = async (url, init) => {
        calls.push({url, method: init.method, body: init.body, key: init.key, expectedViewer: init.expectedViewer, signal: init.signal});
        if (requestHook) { const answer = await requestHook(url, init); if (answer !== undefined) return answer; }
        if (url === '/api/guest/rooms/room') return {id: 'room', title: 'Комната', role: 'owner'};
        if (url.includes('/current')) return {game_id: 'game'};
        if (url.includes('/view')) return view;
        if (url.includes('/history?')) return {items: [], next_cursor: null};
        if (url.endsWith('/intent')) return {kind: 'proposal', proposal: {proposal_id: 'saved-proposal', cost: 1}};
        if (url.endsWith('/confirm')) return {receipt: {accepted: true}};
        throw new Error('Unexpected request: ' + url);
    };
    const handle = win.NightCase.open({host, target: {roomId: 'room'}, bootstrap: {enabled: true, cases: [], viewer_account_id: VIEWER}, identity: 'guest', request, isCurrent: () => true, revealRole: false, ...options});
    return {host, handle, calls, nodes, intervals, doc, listeners, zoneApi, menu, kit};
}

/* The days of a case as the server tells them (domain/night_case_time.py, calendar_of): twice a day, mornings and evenings, with
   window ``now`` open on 2026-11-16; the windows to come open at 09:00 and 19:00 in Moscow. */
function calendar(now, count = 14) {
    const day = idx => Math.ceil(idx / 2), part = idx => idx % 2 ? 'morning' : 'evening', all = Array.from({length: count}, (_, i) => i + 1);
    const at = idx => new Date(Date.UTC(2026, 10, 16 + day(idx) - day(now), idx % 2 ? 6 : 16)).toISOString();
    return {slots: ['09:00', '19:00'], count, accuse_from: 3, past: Object.fromEntries(all.filter(idx => idx <= now).map(idx => [idx, {day: day(idx), part: part(idx), again: false}])),
        ahead: Object.fromEntries(all.filter(idx => idx > now).map(idx => [idx, {at: at(idx), day: day(idx), part: part(idx)}]))};
}

module.exports = {calendar, Node, find, settle, shellPrefs, controller, VIEWER, source};
