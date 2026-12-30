/* «Ночной город»: the client kit (window.NightCity). Design: approved preview v2 on the noir_print_a art.
   kit  — rule-agnostic components (scene strip by location and time of day, role card back → face, seats with portraits,
          two-step picker, evidence and dossier frames, case log, chat with kept drafts, server-time timer, dock, alerts),
          the world packs and the shell art. The weekly case (night-case-ui.js) is built on it; nothing here knows
          the rules of any game.
   Also the rooms transport and the invitation links, which the case and the room app share.
   ``lib`` hands the DOM and transport helpers to the room app (night-city-ui.js, the prototype: removed with stage 12
   of MQB-012); new code takes components from ``kit``.
   DOM is built with createElement only: names, messages and server text are never parsed as HTML. */
(() => {
'use strict';
const ART = '/app/night/';
const SHELL_ART = ART + 'shell/';           // neutral shell: shell.json, skyline.svg, icons.svg, the title font
const WORLD_ART = ART + 'worlds/';          // index.json + <world>/pack.json and its art
const DEFAULT_WORLD = 'manor_lake';         // the world of the test mafia
const SVG_NS = 'http://www.w3.org/2000/svg';
const STUB = {nav: {setRoot() {}}, menu: {register() {}}, header: {mountGear() {}, mountBack() {}}};
const shell = () => window.QW || STUB;
// Polls and clock ticks never keep a non-browser host alive (unit tests run in Node).
const later = (callback, delay) => { const handle = setTimeout(callback, delay); handle?.unref?.(); return handle; };

/* ================= DOM helpers ================= */
function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = String(text);
    return node;
}
const textNode = value => (document.createTextNode ? document.createTextNode(String(value)) : el('span', null, value));
function put(node, ...children) {
    for (const child of children.flat(Infinity)) {
        if (child == null || child === false || child === '') continue;
        node.append(typeof child === 'string' || typeof child === 'number' ? textNode(child) : child);
    }
    return node;
}
function attr(node, map) {
    for (const [key, value] of Object.entries(map)) if (value != null && value !== false) node.setAttribute(key, value === true ? '' : String(value));
    return node;
}
const withClass = (node, name) => { node.classList.add(name); return node; };
const setVar = (node, name, value) => { try { node.style?.setProperty?.(name, value); } catch { /* CSSOM only */ } };
/* rich text: ['Утром в библиотеке нашли ', {b: 'Олега'}, {cls: 'nc-role-town', text: 'свидетель'}] */
function rich(parts, tag = 'span', cls) {
    const node = el(tag, cls);
    for (const part of [].concat(parts ?? [])) {
        if (part == null || part === '') continue;
        if (typeof part === 'string' || typeof part === 'number') node.append(textNode(part));
        else if (part.b != null) node.append(el('b', part.cls, part.b));
        else if (part.text != null) node.append(el('span', part.cls, part.text));
        else node.append(part);
    }
    return node;
}

/* ================= kit ================= */
const kit = {};

/* --- shell and world packs (scripts/art/night_city/README.md) ---
   The shell is neutral and has no world: ink, ivory, one red stamp; the vector scene skyline.svg, one vector icon sprite.
   A world pack (/app/night/worlds/<id>/pack.json) brings what makes a story its own: scenes by SLOT and time of day,
   the 17 table portraits, faction emblems, card backs, frames and a palette (+ the contrast values).
   Screens never name a place: they ask for a slot (cover, title, lobby, night, day, vote, finale, out) and a time.
   A missing slot borrows a neighbour (vote → day → lobby, out → night → lobby, finale → cover → title); nothing left, or the pack
   failed to load → the shell's vector scene. The pack is loaded lazily when a room opens, never for the shell screens. */
const TIMES = ['morning', 'day', 'evening', 'night'];
const SLOTS = ['cover', 'title', 'lobby', 'night', 'day', 'vote', 'finale', 'out'];
const SLOT_CHAIN = {vote: ['day', 'lobby'], out: ['night', 'lobby'], finale: ['cover', 'title']};
const WORLD_ID = /^[a-z][a-z0-9_]{1,31}$/;
const ICON_ALIAS = {hands: 'plane'};
/* A pack that is missing or failed: the faction emblem is drawn from the shell sprite instead. */
const EMBLEM_ICON = {emblem_shadow: 'eye', emblem_investigation: 'seal', emblem_independent: 'laurel'};
/* pack.json palette key → CSS custom property on <html> (night-city.css maps them onto --qw-game-*) */
const PALETTE_VARS = {page: '--nc-page', page_rgb: '--nc-page-rgb', surface: '--nc-surface', surface_2: '--nc-surface-2', line: '--nc-line',
    edge: '--nc-edge', accent_soft: '--nc-edge-soft', rule: '--nc-rule', text: '--nc-text', muted: '--nc-muted', accent: '--nc-accent',
    accent_hi: '--nc-accent-hi', accent_lo: '--nc-accent-lo', accent_ink: '--nc-accent-ink', accent_text: '--nc-accent-text',
    tint: '--nc-tint', btn: '--nc-btn', btn_text: '--nc-btn-text', field: '--nc-field', field_line: '--nc-field-line', plate: '--nc-plate',
    shadow: '--nc-shadow', investigation: '--nc-invest', independent: '--nc-indep'};
const CONTRAST_VARS = {line: '--nc-line-hc', edge: '--nc-edge-hc', muted: '--nc-muted-hc', accent_text: '--nc-accent-text-hc',
    shadow: '--nc-shadow-hc', investigation: '--nc-invest-hc'};
const skin = {pack: null, v: ''};          // the pack applied to the screens (null = the shell)
const packCache = new Map();               // world id → {promise, failedAt}: a failed load is retried after 30 s
let indexPromise = null, indexData = null;

async function fetchJson(url, ms = 8000) {
    if (typeof fetch !== 'function') throw new Error('no fetch');
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), ms) : null;
    try {
        const response = await fetch(url, {credentials: 'same-origin', ...(controller ? {signal: controller.signal} : {})});
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return await response.json();
    } finally { if (timer) clearTimeout(timer); }
}
/** The promise's value, or undefined after `ms` (the promise keeps running). The timer never outlives the promise. */
const within = (promise, ms) => new Promise(resolve => {
    const timer = setTimeout(() => resolve(undefined), ms); timer?.unref?.();
    promise.then(value => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(undefined); });
});
const safeColor = value => (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : null);

/** worlds/index.json: [{id, title, era, thumb, accent, version, default}] — null when it cannot be loaded (nothing breaks, chips and the picker hide). */
kit.worldIndex = () => {
    if (indexPromise) return indexPromise;
    const promise = fetchJson(WORLD_ART + 'index.json').then(data => {
        const worlds = (Array.isArray(data?.worlds) ? data.worlds : []).filter(item => item && WORLD_ID.test(String(item.id)) && typeof item.title === 'string')
            .map(item => ({id: item.id, title: item.title, era: typeof item.era === 'string' ? item.era : '', accent: safeColor(item.accent),
                version: typeof item.version === 'string' && /^[0-9a-f]{4,64}$/.test(item.version) ? item.version : '',
                thumb: typeof item.thumb === 'string' && /^[a-z0-9_]+\/[a-z0-9_]+\.webp$/.test(item.thumb) ? item.thumb : null, default: item.default === true,
                age: asAge(item.age)}));
        return worlds.length ? {default: WORLD_ID.test(String(data.default)) ? data.default : DEFAULT_WORLD, worlds} : null;
    }).catch(() => null).then(index => { if (index) indexData = index; else if (indexPromise === promise) indexPromise = null; return index; });
    indexPromise = promise;
    return promise;
};
/** A world of the loaded index (null until it is loaded or when it cannot be). */
kit.worldEntry = id => indexData?.worlds.find(item => item.id === id) || null;
kit.thumbUrl = entry => (entry?.thumb ? `${WORLD_ART}${entry.thumb}${entry.version ? '?v=' + entry.version : ''}` : '');

const validPack = (data, id) => Boolean(data && typeof data === 'object' && data.schema === 'nc-world-pack/1' && data.id === id
    && data.palette && typeof data.palette === 'object' && data.scenes && typeof data.scenes === 'object'
    && Array.isArray(data.portraits) && data.factions && typeof data.factions === 'object' && data.backs && data.frames);
/** Loads (once) the pack of a world → pack | null (never rejects; null = the shell stays). Needs no screen. */
kit.loadPack = id => {
    if (!WORLD_ID.test(String(id))) return Promise.resolve(null);
    const hit = packCache.get(id);
    if (hit && (!hit.failedAt || Date.now() - hit.failedAt < 30000)) return hit.promise;
    const entry = {failedAt: 0, promise: null};
    entry.promise = (async () => {
        const index = await kit.worldIndex();
        const version = index?.worlds.find(item => item.id === id)?.version || '';
        const data = await fetchJson(`${WORLD_ART}${id}/pack.json${version ? '?v=' + version : ''}`);
        if (!validPack(data, id)) throw new Error('not a world pack');
        return Object.assign(data, {v: version || (typeof data.version === 'string' && /^[0-9a-f]{4,64}$/.test(data.version) ? data.version : '')});
    })().catch(() => { entry.failedAt = Date.now(); return null; });
    packCache.set(id, entry);
    return entry.promise;
};
/** Applies the pack to the screens: palette tokens on <html>, art by slot. null → the neutral shell. */
kit.useWorld = pack => {
    skin.pack = pack || null; skin.v = pack?.v || '';
    const root = document.documentElement;
    const style = root?.style;
    if (style?.removeProperty) for (const name of [...Object.values(PALETTE_VARS), ...Object.values(CONTRAST_VARS), '--nc-display']) style.removeProperty(name);
    if (pack && style?.setProperty) {
        for (const [key, name] of Object.entries(PALETTE_VARS)) if (typeof pack.palette[key] === 'string') style.setProperty(name, pack.palette[key]);
        for (const [key, name] of Object.entries(CONTRAST_VARS)) if (typeof pack.palette.contrast?.[key] === 'string') style.setProperty(name, pack.palette.contrast[key]);
        if (typeof pack.font?.display === 'string' && pack.font.display) style.setProperty('--nc-display', pack.font.display);
    }
    if (root?.dataset) { if (pack) root.dataset.ncWorld = pack.id; else delete root.dataset.ncWorld; }
};
Object.defineProperty(kit, 'world', {get: () => skin.pack?.id ?? null});
Object.defineProperty(kit, 'pack', {get: () => skin.pack});
const packUrl = file => (skin.pack && typeof file === 'string' && /^[a-z0-9_]+\.webp$/.test(file)
    ? `${WORLD_ART}${skin.pack.id}/${file}${skin.v ? '?v=' + skin.v : ''}` : '');

/* --- scenes: slot × time of day --- */
/** Pack file for a slot and time: the exact time, else the nearest time of the slot, else the neighbour slots; null → the shell's scene. */
function sceneHit(slot, time) {
    const scenes = skin.pack?.scenes;
    if (!scenes || !SLOTS.includes(slot)) return null;
    for (const name of [slot, ...(SLOT_CHAIN[slot] || [])]) {
        const entry = scenes[name];
        if (!entry || typeof entry !== 'object') continue;
        const times = entry.times && typeof entry.times === 'object' ? entry.times : {};
        let file = entry.file;
        // No time asked (a borrowed slot): the slot's own default time.
        const want = TIMES.includes(time) && !(SLOT_CHAIN[slot] && name !== slot) ? time : (TIMES.includes(entry.default) ? entry.default : time);
        if (!file && times[want]) file = times[want];
        if (!file) {
            const at = Math.max(0, TIMES.indexOf(want));
            const nearest = Object.keys(times).filter(key => TIMES.includes(key)).sort((a, b) => Math.abs(TIMES.indexOf(a) - at) - Math.abs(TIMES.indexOf(b) - at))[0];
            file = nearest ? times[nearest] : null;
        }
        const url = packUrl(file);
        if (url) return {url, focus: typeof entry.focus === 'string' && /^[\d.]+%? [\d.]+%?$/.test(entry.focus) ? entry.focus : null};
    }
    return null;
}
/* --- backgrounds of the shell: swappable by slot like a world's (shell/shell.json), the vector skyline.svg as the fallback.
   entry (sign-in), rooms (backdrop of the lists), invite, empty (no tables), loading. A missing file or slot → skyline.svg.
   nc-shell/2: a slot is {portrait, landscape} (720 / 1280 px, drawn for the UI: calm dark top ~15% and bottom ~40%);
   nc-shell/1: a slot is one file for every shape. The orientation follows the box the picture fills (scene strip, empty-state
   picture) or the viewport (page backdrop), and changes when the phone turns. --- */
const SHELL_SLOTS = ['entry', 'rooms', 'invite', 'empty', 'loading'];
const SHELL_FALLBACK = SHELL_ART + 'skyline.svg';
const SHELL_FILE = /^[a-z0-9_]+\.(svg|webp)$/;
const ORIENTS = ['portrait', 'landscape'];
let shellScenes = null, shellPromise = null, lastPage = null;
let shellMusic = null;                    // shell themes of shell.json (file names), null until it is loaded
const shellLate = [];                     // repaints waiting for shell.json
kit.loadShell = () => {
    if (shellPromise) return shellPromise;
    const promise = fetchJson(SHELL_ART + 'shell.json').then(data => {
        const scenes = {};
        for (const slot of SHELL_SLOTS) {
            const value = data?.scenes?.[slot];
            const files = {};
            if (typeof value === 'string') { if (SHELL_FILE.test(value)) files.portrait = files.landscape = value; }
            else if (value && typeof value === 'object') for (const orient of ORIENTS) if (typeof value[orient] === 'string' && SHELL_FILE.test(value[orient])) files[orient] = value[orient];
            if (files.portrait || files.landscape) scenes[slot] = {portrait: files.portrait || files.landscape, landscape: files.landscape || files.portrait};
        }
        shellScenes = scenes;
        shellMusic = (Array.isArray(data?.music) ? data.music : []).map(item => item?.file).filter(file => typeof file === 'string' && MUSIC_SHELL_FILE.test(file));
        // screens drawn before shell.json arrived showed skyline.svg: give them their pictures now
        for (const repaint of shellLate.splice(0)) repaint();
        if (lastPage) kit.pageScene(lastPage);
        return scenes;
    }).catch(() => { if (shellPromise === promise) shellPromise = null; return null; });
    shellPromise = promise;
    return promise;
};
/** Orientation of a box {width, height} (default: the viewport); unknown → portrait (the phone first). */
const orientOf = (width = globalThis.innerWidth, height = globalThis.innerHeight) =>
    (Number(width) > 0 && Number(height) > 0 && width / height >= 1 ? 'landscape' : 'portrait');
/** URL of a shell background slot in an orientation (default: the viewport's); skyline.svg when shell.json is not loaded,
    has no such slot or names an odd file. */
kit.shellUrl = (slot, orient = orientOf()) => {
    const files = shellScenes?.[slot];
    const file = files?.[ORIENTS.includes(orient) ? orient : 'portrait'];
    return file ? SHELL_ART + file : SHELL_FALLBACK;
};
/** {slot, time, shell} → URL of the scene picture: the world's, else the shell background `shell` (default entry). */
kit.sceneUrl = ({slot, time, shell = 'entry'} = {}) => sceneHit(slot, time)?.url || kit.shellUrl(shell);
/* One observer for every box that shows a shell background: the picture follows the box's shape (rotation, a wider column). */
const shellBoxes = new WeakMap();
let shellObserver = null;
function fitShell(node, slot, apply, guess = null) {
    let last = [];
    const pick = (width, height, force = false) => {
        last = [width, height];
        const orient = orientOf(width, height);
        if (node.dataset) { if (node.dataset.orient === orient && !force) return; node.dataset.orient = orient; }
        apply(kit.shellUrl(slot, orient));
    };
    if (!shellScenes) shellLate.push(() => pick(...last, true));
    if (guess) pick(guess === 'landscape' ? 2 : 1, 1); else pick();   // first paint: a known shape or the viewport's; the observer corrects it
    if (typeof ResizeObserver !== 'function') return;
    shellObserver ||= new ResizeObserver(entries => {
        for (const entry of entries) shellBoxes.get(entry.target)?.(entry.contentRect.width, entry.contentRect.height);
    });
    shellBoxes.set(node, pick);
    shellObserver.observe(node);
}
/** A picture of a shell slot for an empty state: falls back to skyline.svg when the file does not load. */
kit.shellPicture = slot => {
    const img = el('img', 'nc-empty-pic');
    img.alt = ''; img.dataset.shell = slot;
    img.addEventListener('error', () => { if (img.src && !img.src.endsWith(SHELL_FALLBACK)) img.src = SHELL_FALLBACK; });
    fitShell(img, slot, url => { img.src = url; }, 'landscape');   // a wide strip in a list row
    return img;
};
kit.art = name => {
    const pack = skin.pack, value = String(name);
    if (!pack) return '';
    if (value === 'card_back_role') return packUrl(pack.backs?.role);
    const frame = /^frame_(hero|evidence|dossier)$/.exec(value);
    if (frame) return packUrl(pack.frames?.[frame[1]]?.file);
    const emblem = /^emblem_(shadow|investigation|independent)$/.exec(value);
    if (emblem) return packUrl(pack.factions?.[emblem[1]]?.emblem);
    // Case-state objects of screens 15-23 (pause, no connection, archive, versions, letter, removed, own words).
    const state = /^state_(clock|phone|bell|drawer|versions|salver|chair|pen|candle)$/.exec(value);
    if (state) return packUrl(pack.states?.[state[1]]);
    return '';
};
/** Frame geometry of the pack as CSS custom properties: aspect (--fa) and the window's insets (--fl, --ft, --fr, --fb). */
function frameVars(node, name) {
    const frame = skin.pack?.frames?.[name];
    const [l, t, r, b] = Array.isArray(frame?.hole) ? frame.hole : [];
    if (![l, t, r, b].every(Number.isFinite) || !Array.isArray(frame.aspect)) return false;
    setVar(node, '--fa', `${frame.aspect[0]} / ${frame.aspect[1]}`);
    setVar(node, '--fl', `${l * 100}%`); setVar(node, '--ft', `${t * 100}%`); setVar(node, '--fr', `${(1 - r) * 100}%`); setVar(node, '--fb', `${(1 - b) * 100}%`);
    return true;
}

/** Icon from the shell's vector sprite (one for all worlds, currentColor); 'emblem_*' is the world's faction emblem (pack art; the sprite without a pack). */
kit.icon = (name, {size, alt = ''} = {}) => {
    let key = String(name);
    let node;
    const emblem = key.startsWith('emblem_') ? kit.art(key) : '';
    if (emblem) {
        node = el('img', 'ic emb-art'); node.src = emblem; node.alt = alt;
    } else {
        if (key.startsWith('emblem_')) key = EMBLEM_ICON[key] || 'seal';
        node = el('span', 'ic');
        const make = tag => (document.createElementNS ? document.createElementNS(SVG_NS, tag) : document.createElement(tag));
        const svg = make('svg'), use = make('use');
        svg.setAttribute('viewBox', '0 0 24 24'); use.setAttribute('href', `${SHELL_ART}icons.svg#nc-i-${ICON_ALIAS[key] || key}`);
        svg.append(use); node.append(svg);
    }
    if (alt) node.setAttribute('aria-label', alt); else node.setAttribute('aria-hidden', 'true');
    if (size) setVar(node, '--s', size + 'px');
    return node;
};

/** Age mark of a world: 12 (no badge), 16 or 18. The server's `world_age` of a room or table, else the index entry's `age`, else the known darker worlds. A mark only. */
const KNOWN_AGE = {deep_choir: 16, dead_air: 16, velvet_circle: 18, eternal_hotel: 18};
const AGES = [12, 16, 18];
const asAge = value => (AGES.includes(Number(value)) ? Number(value) : 12);
kit.worldAge = (id, age = null) => Math.max(asAge(age), asAge(kit.worldEntry(id)?.age), asAge(KNOWN_AGE[id]));
const ageBadge = age => Object.assign(el('b', `nc-age a${age}`, `${age}+`), {title: `Для игроков от ${age} лет`});
/** «Story» chip of a room or table: the cover thumbnail of the world and its name (needs the loaded index; null otherwise); «16+» for the darker worlds. */
kit.worldChip = (entry, age = null) => {
    if (!entry) return null;
    const chip = el('span', 'nc-world-chip');
    const url = kit.thumbUrl(entry);
    if (url) { const img = el('img'); img.src = url; img.alt = ''; chip.append(img); }
    chip.append(el('span', null, entry.title));
    if (kit.worldAge(entry.id, age) >= 16) chip.append(ageBadge(kit.worldAge(entry.id, age)));
    if (entry.accent) setVar(chip, '--w-accent', entry.accent);
    return chip;
};

/** Scene strip with the copy on its own scrim. slot: cover|title|lobby|night|day|vote|finale|out (omitted → the shell's scene);
    size: 'tall' (entry, finale) | 'short' (action screens) | ''. */
kit.scene = ({slot = null, time, shell = 'entry', eyebrow, title, text, body = [], steps = null, bar = null, size = ''} = {}) => {
    const hit = sceneHit(slot, time);
    const node = el('section', `nc-hero nc-span ${size}${hit ? '' : ' nc-shell-scene'}`.trim());
    node.dataset.slot = slot || 'shell';
    setVar(node, '--img-fb', `url(${SHELL_FALLBACK})`);
    if (hit) { setVar(node, '--img', `url(${hit.url})`); setVar(node, '--pos', hit.focus || '50% 40%'); }
    else { node.dataset.shell = shell; fitShell(node, shell, url => setVar(node, '--img', `url(${url})`)); }
    const copy = el('div', 'copy');
    put(copy, eyebrow ? (typeof eyebrow === 'object' ? eyebrow : el('span', 'nc-eyebrow', eyebrow)) : null, rich(title, 'h2'), text ? rich(text, 'p') : null, body, steps, bar);
    node.append(copy);
    return node;
};
/** Backdrop of the page on wide screens (night-city.css picks --page-img-l when the viewport is landscape). */
kit.pageScene = (spec = {}) => {
    lastPage = spec;
    const root = document.documentElement || {style: null};
    const world = sceneHit(spec.slot, spec.time)?.url;
    setVar(root, '--page-img', `url(${world || kit.shellUrl(spec.shell || 'entry', 'portrait')})`);
    setVar(root, '--page-img-l', `url(${world || kit.shellUrl(spec.shell || 'entry', 'landscape')})`);
};
/** Phase steps: [{id, label, icon}], current id. */
kit.steps = (list, current) => {
    const node = attr(el('div', 'nc-steps'), {'aria-label': 'Фаза'});
    for (const step of list) {
        const item = put(el('span', step.id === current ? 'on' : ''), step.icon ? kit.icon(step.icon) : null, step.label);
        if (step.id === current) attr(item, {'aria-current': 'step'});
        node.append(item);
    }
    return node;
};

/* --- timer: counts down to a server deadline (epoch seconds) using the server clock offset --- */
// A window of the weekly case runs for hours: «13 ч 52 м». Short phases keep minutes and seconds.
const clockText = seconds => seconds >= 3600 ? `${Math.floor(seconds / 3600)} ч ${Math.floor(seconds % 3600 / 60)} м`
    : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
kit.clockText = clockText;
/** {endsAt, serverNow, total, icon, alive(), onExpire} → {clock, bar, remaining(), stop()} */
kit.timer = ({endsAt, serverNow, total = 0, icon = 'hourglass', alive = () => true, onExpire = null} = {}) => {
    const offset = Number.isFinite(serverNow) ? serverNow - Date.now() / 1000 : 0;
    const remaining = () => Math.max(0, Math.ceil(endsAt - (Date.now() / 1000 + offset)));
    const label = el('span', 'nc-clock-text');
    const clock = put(attr(el('span', 'nc-clock'), {role: 'timer'}), kit.icon(icon), label);
    const fill = el('i'), bar = put(attr(el('div', 'nc-time'), {role: 'progressbar', 'aria-label': 'Осталось времени'}), fill);
    let stopped = false, fired = false;
    const tick = () => {
        if (stopped || !alive()) return;
        const left = remaining();
        label.textContent = clockText(left);
        attr(clock, {'aria-label': `До конца фазы ${clockText(left)}`});
        const share = total > 0 ? Math.min(100, Math.round(left / total * 100)) : 0;
        fill.style.width = share + '%'; attr(bar, {'aria-valuenow': share});
        if (left <= 0 && !fired) { fired = true; onExpire?.(); return; }
        later(tick, 1000);
    };
    tick();
    return {clock, bar, remaining, stop() { stopped = true; }};
};

/* --- people --- */
/** Table portraits of the world's pack (role-neutral heroes, 17); the number is the room's portrait number and survives a change of world. */
Object.defineProperty(kit, 'PORTRAITS', {get: () => skin.pack?.portraits?.length || 17});
kit.portraitUrl = portrait => {
    const list = skin.pack?.portraits;
    if (!Array.isArray(list) || !list.length) return '';
    const number = typeof portrait === 'string' && /^seat_\d\d$/.test(portrait) ? Number(portrait.slice(5)) : Number(portrait) || 1;
    const item = list.find(entry => entry.n === number) || list[((number - 1) % list.length + list.length) % list.length];
    return packUrl(item?.file);
};
/** Portrait in the ring of the world's edge colour: portrait = 1…kit.PORTRAITS or 'seat_07'. No pack → a neutral silhouette. */
kit.avatar = ({portrait = 1, size = '', me = false, out = false} = {}) => {
    const node = attr(el('span', ['nc-ava', size, me ? 'me' : ''].filter(Boolean).join(' ')), {'aria-hidden': 'true'});
    const url = kit.portraitUrl(portrait);
    if (url) setVar(node, '--p', `url(${url})`);
    else node.append(withClass(kit.icon('people'), 'ph'));
    if (out) { node.append(withClass(kit.icon('ghost'), 'gh')); }
    return node;
};
/** [{name, sub, portrait, me, out, end: [nodes]}] */
kit.seats = items => {
    const list = el('ul', 'nc-seats');
    for (const item of items) {
        const li = el('li', `nc-seat${item.out ? ' out' : ''}`);
        const who = put(el('div'), el('span', 'nm', item.name), item.sub ? rich(item.sub, 'span', 'sub') : null);
        put(li, kit.avatar({portrait: item.portrait, me: item.me, out: item.out}), who, put(el('div', 'end'), item.end || []));
        list.append(li);
    }
    return list;
};
/** ' low' for words without capitals and digits: a plate centres them by their own height (night-city.css, .words). */
kit.low = words => /[\p{Lu}\d]/u.test(String(words)) ? '' : ' low';
kit.words = words => el('span', `words${kit.low(words)}`, words);
kit.tag = (text, {tone = '', icon = null} = {}) => put(el('span', `nc-tag ${tone}`.trim()), icon ? kit.icon(icon) : null, kit.words(text));
/** Seat track: total places, taken, ready (ready ⊂ taken). */
kit.track = ({total = 12, taken = 0, ready = 0, label = null} = {}) => {
    const node = attr(el('div', 'nc-track'), label ? {'aria-label': label, role: 'img'} : {'aria-hidden': 'true'});
    for (let i = 0; i < total; i++) node.append(el('i', i < ready ? 'ready' : i < taken ? 'in' : ''));
    return node;
};

/* --- panels and controls --- */
kit.head = (icon, title, count = '') => put(el('div', 'nc-head'), icon ? kit.icon(icon) : null, el('h2', 'nc-h3', title), count ? el('span', 'nc-count', count) : null);
kit.panel = ({icon = null, title = '', count = '', cls = ''} = {}, ...children) =>
    put(el('section', `nc-card ${cls}`.trim()), title ? kit.head(icon, title, count) : null, children);
kit.note = (text, cls = 'nc-note') => rich(text, 'p', cls);
/** Core .qw-btn: kind primary | secondary | text | danger; compact for list rows. */
kit.button = (label, onClick, {kind = 'secondary', icon = null, disabled = false, compact = false, crumb = null} = {}) => {
    const node = put(el('button', `qw-btn ${kind}${compact ? ' compact' : ''}`), icon ? kit.icon(icon) : null, label);
    node.type = 'button'; node.disabled = Boolean(disabled);
    if (crumb) node.dataset.qwCrumb = crumb;
    node.addEventListener('click', event => { if (!node.disabled) onClick?.(event); });
    return node;
};
kit.stack = (...buttons) => put(el('div', 'qw-btn-stack'), buttons);
kit.row = (...buttons) => put(el('div', 'qw-btn-row'), buttons);
kit.alert = ({tone = 'warn', icon = 'alert', title, text = '', actions = []} = {}) => {
    const body = put(el('div'), rich(title, 'strong'), text ? rich(text, 'p') : null, actions.length ? kit.row(...actions) : null);
    return put(attr(el('div', `nc-alert ${tone}`), {role: 'status'}), kit.icon(icon), body);
};
kit.closed = (icon, text) => put(el('div', 'nc-closed'), kit.icon(icon), rich(text));
kit.secret = text => put(el('p', 'nc-secret'), kit.icon('lock'), text);
/** Bottom dock: hint over one button group; layout 'stack' | 'row' (primary last in a row). */
kit.dock = ({hint = '', buttons = [], layout = 'stack'} = {}) =>
    put(el('div', 'nc-dock'), put(el('div'), hint ? rich(hint, 'p', 'nc-dock-hint') : null, layout === 'row' ? kit.row(...buttons) : kit.stack(...buttons)));
kit.netBanner = ({text = 'Нет связи · повторяем сами', onRetry} = {}) =>
    put(attr(el('div', 'nc-net'), {role: 'status'}), kit.icon('alert'), el('span', null, text), onRetry ? kit.button('Повторить', onRetry, {compact: true}) : null);
/** Text field + action in one row (invitation code or link). */
kit.joinField = ({onSubmit, placeholder = 'Код или ссылка', label = 'Код или ссылка приглашения', value = ''} = {}) => {
    const input = attr(el('input', 'nc-field'), {placeholder, 'aria-label': label, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', maxlength: 400});
    input.type = 'text'; input.value = value;
    const go = kit.button('Войти', () => onSubmit?.(input.value, go, input));
    input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault?.(); go.click(); } });
    return put(el('div', 'nc-join'), input, go);
};
/** Sealed ticket with the invitation code and a copy button. */
kit.ticket = ({code, onCopy} = {}) => {
    const copy = attr(el('button', 'qw-icon-btn nc-copy'), {'aria-label': 'Скопировать код', title: 'Скопировать код'});
    copy.type = 'button'; copy.append(kit.icon('papers')); copy.addEventListener('click', () => onCopy?.(code));
    const value = attr(el('span', 'nc-code-value', code), {'aria-label': 'Код приглашения'});
    return put(el('div', `nc-code${String(code).length > 12 ? ' long' : ''}`), kit.icon('key'), value, copy);
};
kit.toggle = ({title, text = '', on = false, onChange} = {}) => {
    const knob = el('span', 'qw-switch'); knob.dataset.on = String(on);
    const control = attr(el('button'), {role: 'switch', 'aria-checked': String(on), 'aria-label': title}); control.type = 'button';
    control.append(knob); control.addEventListener('click', () => onChange?.(!on));
    return put(el('div', 'nc-toggle'), put(el('div'), el('strong', null, title), text ? el('span', null, text) : null), control);
};

/* --- role: collapsed badge, card back → face --- */
const FACTIONS = {shadow: {emblem: 'emblem_shadow', name: 'Знак Тени', cls: 'nc-role-mafia'},
                  investigation: {emblem: 'emblem_investigation', name: 'Знак Следствия', cls: 'nc-role-town'}};
/** {title, line, icon, faction, action: {label, onClick}} — «Ты — детектив · Показать». */
kit.roleBadge = ({title, line = '', icon = 'emblem_investigation', faction = 'investigation', action = null} = {}) => {
    const emb = kit.icon(icon); emb.classList.add('emb');
    return put(el('div', 'nc-mine'), emb, put(el('div'), el('strong', FACTIONS[faction]?.cls, title), line ? rich(line) : null),
        action ? kit.button(action.label, action.onClick, {kind: 'text', compact: true}) : el('span'));
};
/** face=false: the back (card_back_role); face=true: frame_hero + faction emblem + title + side. */
/** A horizontal swipe on a card: pointer events, ≥ 40 px and wider than tall (vertical movement stays page scroll, touch-action: pan-y).
    handler(direction): +1 to the right, -1 to the left. A swipe is no click: the tap path guards itself with `used`. */
const SWIPE_MIN = 40;
kit.flip = {dir: 1};      // direction of the last flip: the card face turns up from that side
function swipeable(node, handler) {
    let start = null;
    node.addEventListener('pointerdown', event => { start = {x: event.clientX, y: event.clientY}; });
    node.addEventListener('pointercancel', () => { start = null; });
    node.addEventListener('pointerup', event => {
        if (!start) return;
        const dx = event.clientX - start.x, dy = event.clientY - start.y;
        start = null;
        if (Math.abs(dx) >= SWIPE_MIN && Math.abs(dx) > Math.abs(dy)) handler(dx > 0 ? 1 : -1);
    });
}
kit.swipeable = swipeable;
kit.roleCard = ({face = false, eyebrow = 'Твоя роль', title = '', side = '', faction = 'investigation', onOpen = null, onClose = null} = {}) => {
    const wrap = el('div', 'nc-cardwrap');
    if (!face) {
        const url = kit.art('card_back_role');
        const card = el('div', `nc-rolecard back${url ? '' : ' plain'}`);
        if (url) { const back = el('img'); back.src = url; back.alt = 'Рубашка карты роли'; card.append(back); }
        else card.append(attr(el('span', 'plain-back'), {'aria-hidden': 'true'}), kit.icon('seal'));
        if (onOpen) {
            // The whole back is a button: a tap or click, Enter or Space turns the card (a swipe that scrolls the page is no click).
            attr(card, {role: 'button', tabindex: '0', 'aria-expanded': 'false', 'aria-label': 'Рубашка карты роли. Открыть свою роль'});
            card.classList.add('tappable');
            let used = false;
            const turn = (dir = 1) => { if (used) return; used = true; kit.flip.dir = dir; attr(card, {'aria-expanded': 'true'}); onOpen(); };
            card.addEventListener('click', () => turn(1));
            swipeable(card, dir => turn(dir));
            card.addEventListener('keydown', event => {
                if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') { event.preventDefault?.(); turn(1); }
            });
        }
        wrap.append(card);
        return wrap;
    }
    // The emblem and frame are the world's art; without a pack the card is drawn by CSS and the emblem comes from the sprite.
    const emb = kit.icon(FACTIONS[faction]?.emblem || 'emblem_investigation', {alt: FACTIONS[faction]?.name || ''});
    emb.classList.add('emb');
    const frameUrl = kit.art('frame_hero');
    const frame = frameUrl ? Object.assign(el('img', 'frame'), {src: frameUrl, alt: ''}) : null;
    const body = put(el('div', 'body'), el('span', 'eyebrow', eyebrow), emb, el('h2', FACTIONS[faction]?.cls, title), side ? el('span', 'side', side) : null);
    const card = put(attr(el('article', `nc-rolecard${frame ? '' : ' plain'}`), {'aria-label': eyebrow}), el('div', 'face'), body, frame);
    if (frame) frameVars(card, 'hero');
    setVar(card, '--dir', String(kit.flip.dir)); kit.flip.dir = 1;
    if (onClose) { card.classList.add('swipe'); swipeable(card, () => onClose()); }
    wrap.append(card);
    return wrap;
};
/** Abilities list: [{icon, term, text}] */
kit.abilities = rows => put(el('div', 'nc-abil'), rows.map(row => put(el('div'), kit.icon(row.icon), put(el('p'), el('span', 'dt', row.term), rich(row.text, 'span', 'dd')))));

/** Portrait choice: {count, selected, taken: [n], onSelect(n)} — portraits taken by others are disabled. */
kit.portraits = ({count = kit.PORTRAITS, selected = null, taken = [], disabled = false, onSelect} = {}) => {
    const node = attr(el('div', 'nc-portraits'), {role: 'group', 'aria-label': 'Портрет за столом'});
    for (let n = 1; n <= count; n++) {
        const on = n === selected, busy = taken.includes(n) && !on;
        const button = attr(el('button', 'nc-portrait'), {'aria-pressed': String(on), 'aria-label': busy ? `Портрет ${n}: занят` : `Портрет ${n}`});
        button.type = 'button'; button.disabled = Boolean(disabled || busy);
        put(button, kit.avatar({portrait: n, me: on}), on ? withClass(kit.icon('check'), 'tick') : null);
        button.addEventListener('click', () => { if (!button.disabled && !on) onSelect?.(n); });
        node.append(button);
    }
    return node;
};

/* --- choice in two steps: pick here, confirm in the dock --- */
/** {items: [{id, name, sub, portrait, disabled}], selected, disabled, onSelect(id)} */
kit.picker = ({items = [], selected = null, disabled = false, onSelect, label = 'Выбор'} = {}) => {
    const node = attr(el('div', 'nc-picks'), {role: 'group', 'aria-label': label});
    for (const item of items) {
        const on = item.id === selected;
        const button = attr(el('button', 'nc-pick'), {'aria-pressed': String(on)}); button.type = 'button';
        button.disabled = Boolean(disabled || item.disabled);
        button.dataset.pick = item.id;
        put(button, kit.avatar({portrait: item.portrait}), on ? withClass(kit.icon('check'), 'tick') : null,
            put(el('span'), el('span', 'nm', item.name), item.sub ? rich(item.sub, 'span', 'sub') : null));
        button.addEventListener('click', () => { if (!button.disabled) onSelect?.(on ? null : item.id); });
        node.append(button);
    }
    return node;
};

/* --- records of a case: evidence (proof vs claim) and dossier --- */
/** {kind: 'proof' | 'claim', title, image (url), icon (a sign on the plate when there is no picture), meta, text,
 *  children (extra nodes under the text: buttons, a picker), onPicture (the picture is a button: called with it)} — proof: found by the server; claim: words, may be false. */
kit.evidence = ({kind = 'proof', title, image = null, icon = null, meta = '', text = '', children = [], onPicture = null} = {}) => {
    const plate = el('div', `nc-evidence-plate${image ? '' : ' sign'}`);
    if (image) { const img = el('img', 'pic'); img.src = image; img.alt = ''; plate.append(img); }
    else if (icon) plate.append(kit.icon(icon));
    const frameUrl = kit.art('frame_evidence');
    const frame = frameUrl ? Object.assign(el('img', 'frame'), {src: frameUrl, alt: ''}) : null;
    const caption = put(el('figcaption'), el('span', `nc-evidence-kind ${kind}`, kind === 'claim' ? 'Утверждение' : 'Доказательство'),
        el('strong', null, title), meta ? rich(meta, 'span', 'meta') : null, text ? rich(text, 'p') : null, ...children);
    const art = put(el('div', `nc-evidence-art${frame ? '' : ' plain'}`), plate, frame);
    if (frame) frameVars(art, 'evidence');
    if (image && onPicture) {
        const open = attr(el('button', 'nc-evidence-open'), {type: 'button', 'aria-haspopup': 'dialog', 'aria-label': `Рассмотреть: ${title}`});
        open.addEventListener('click', () => onPicture(open)); art.append(open);
    }
    return put(el('figure', `nc-evidence ${kind}`), art, caption);
};
/** {eyebrow, title, portrait, facts: [[term, value]], text} */
kit.dossier = ({eyebrow = 'Досье', title, portrait = null, facts = [], text = ''} = {}) => {
    const frameUrl = kit.art('frame_dossier');
    const frame = frameUrl ? Object.assign(el('img', 'frame'), {src: frameUrl, alt: ''}) : null;
    const inner = put(el('div', 'nc-dossier-body'), el('span', 'nc-eyebrow', eyebrow), portrait != null ? kit.avatar({portrait}) : null,
        el('h2', 'nc-h3', title), facts.length ? put(el('dl'), facts.map(([term, value]) => [el('dt', null, term), rich(value, 'dd')])) : null,
        text ? rich(text, 'p', 'nc-note') : null);
    const card = put(attr(el('article', `nc-dossier${frame ? '' : ' plain'}`), {'aria-label': title}), inner, frame);
    if (frame) frameVars(card, 'dossier');
    return card;
};
/** «Ход дела»: [{icon, when, what}] */
kit.caseLog = (items, {title = 'Ход дела', note = 'роли скрыты до конца'} = {}) =>
    kit.panel({icon: 'papers', title, count: note}, put(el('ol', 'nc-log'), items.map(item =>
        put(el('li'), kit.icon(item.icon || 'papers'), put(el('div'), el('span', 'when', item.when), rich(item.what, 'span', 'what'))))));

/* --- discussion: messages are text; the composer keeps its draft across re-renders and reloads --- */
const draftMemory = new Map();
kit.drafts = {
    get(key) {
        if (draftMemory.has(key)) return draftMemory.get(key);
        try { return sessionStorage.getItem('nc-draft:' + key) || ''; } catch { return ''; }
    },
    set(key, value) {
        draftMemory.set(key, value);
        try { if (value) sessionStorage.setItem('nc-draft:' + key, value); else sessionStorage.removeItem('nc-draft:' + key); } catch { /* private mode */ }
    },
};
/** {messages: [{sys, icon} | {name, portrait, text, me}], composer: {key, enabled, onSend(text) → Promise<bool>, closed: [icon, text]}} */
kit.chat = ({title = 'Обсуждение', count = 'видят все за столом', messages = [], composer = null} = {}) => {
    const feed = el('div', 'nc-chat');
    for (const message of messages) {
        if (message.sys) { feed.append(put(el('div', 'nc-sys'), kit.icon(message.icon || 'sun'), kit.words(message.sys))); continue; }
        const bubble = put(el('div', 'bub'), message.me ? null : el('span', 'who', message.name), el('p', null, message.text));
        feed.append(put(el('div', `nc-msg${message.me ? ' mine' : ''}`), message.me ? null : kit.avatar({portrait: message.portrait, size: 'sm'}), bubble));
    }
    if (!messages.length) feed.append(el('p', 'nc-note', 'Пока тихо. Начни разговор.'));
    let tail = null;
    if (composer?.enabled) {
        const input = attr(el('textarea', 'nc-field'), {rows: 1, maxlength: 1000, placeholder: 'Сообщение столу…', 'aria-label': 'Сообщение столу'});
        input.value = kit.drafts.get(composer.key);
        input.addEventListener('input', () => kit.drafts.set(composer.key, input.value));
        const send = kit.button('Отправить', async () => {
            const value = String(input.value || '');
            if (!value.trim()) { input.focus?.(); return; }
            kit.drafts.set(composer.key, value);
            send.disabled = true;
            const ok = await composer.onSend(value);
            if (ok) { kit.drafts.set(composer.key, ''); input.value = ''; }
            send.disabled = false;
        });
        tail = put(el('div', 'nc-compose'), input, send);
    } else if (composer?.closed) tail = kit.closed(...composer.closed);
    return kit.panel({icon: 'talk', title, count, cls: 'nc-chat-card'}, feed, tail);
};

/* --- music (docs/tasks/night_city/MUSIC_BRIEF.md §4) ---
   On by default at 15 % (owner, MQB-012 B2); the ⚙ menu has «Музыка» (on / off) and «Громкость музыки»; both are kept in localStorage (try / catch: no storage → defaults).
   Sound starts only after a user action: the menu tap itself, or, while it is on, the first tap anywhere.
   Track by place: the shell → one of the shell themes (random per session); a table → the world pack's `music`:
   lobby, day, voting → day; night → night (no night → day); the final → finale once, then silence (no finale → day).
   A loop is crossfaded with itself (two <audio> elements, 2.5 s, equal power) so there is no audible seam; a change of
   track is a 1.5 s crossfade. Tracks are fetched lazily, only for the current place and only while music is on; a load error
   means silence, the game goes on. A hidden tab pauses the music, coming back resumes it. prefers-reduced-motion does not touch sound.
   Volume goes through a GainNode (iOS ignores audio.volume); without Web Audio the element's volume is used. */
const MUSIC_KEY = 'nc-music';
const MUSIC_FADE = 1.5, MUSIC_FADE_OFF = 0.5, MUSIC_LOOP_FADE = 2.5;
const MUSIC_FILE = /^music_(day|night|finale)\.m4a$/, MUSIC_SHELL_FILE = /^music_shell_\d{1,2}\.m4a$/;

/** Slot of a world pack's `music` for a table status → 'day' | 'night' | 'finale' | null (pure). */
kit.musicSlot = (music, status) => {
    if (!music || typeof music !== 'object') return null;
    const has = slot => typeof music[slot]?.file === 'string' && music[slot].file === `music_${slot}.m4a`;
    const order = status === 'night' ? ['night', 'day'] : status === 'finished' ? ['finale', 'day'] : ['day', 'night'];
    return order.find(has) || null;
};

/** The player; `env` carries the platform (tests give fakes). */
function createMusic(env) {
    const prefs = {on: true, vol: 0.15};                      // owner's call (MQB-012 B2): on, quiet; a gesture still unlocks it
    try {
        const saved = JSON.parse(env.storage()?.getItem(MUSIC_KEY) || 'null');
        if (saved && typeof saved === 'object') {
            prefs.on = saved.on === true;
            if (typeof saved.vol === 'number' && saved.vol >= 0.05 && saved.vol <= 1) prefs.vol = saved.vol;
        }
    } catch { /* no storage, broken value: defaults */ }
    const legacy = {...prefs};
    const gain = () => prefs.vol * prefs.vol;                 // perceived loudness steps
    let scope = null;                                          // null | {shell: true} | {world, status}
    let unlocked = false, hidden = false, armed = false, finaleDone = false, shellPick = null;
    let audio = null, master = null;                           // Web Audio context and the master gain
    let playing = null;                                        // {key, track, cur, pre, voices[]}
    const leaving = [];                                        // voices fading out
    const failed = new Map();                                  // url → time of the last load error (retried after 60 s)
    let ticker = null, last = 0;

    /* ----- voices: one <audio> element with its gain ----- */
    const apply = voice => {
        if (voice.node) voice.node.gain.value = voice.level;
        else { try { voice.el.volume = Math.max(0, Math.min(1, voice.level * gain())); } catch { /* read-only volume */ } }
    };
    function makeVoice(url) {
        const el = env.makeAudio(url);
        const voice = {el, node: null, level: 0, fade: null, url};
        if (audio && master) {
            try { const source = audio.createMediaElementSource(el); voice.node = audio.createGain(); source.connect(voice.node); voice.node.connect(master); } catch { voice.node = null; }
        }
        apply(voice);
        el.addEventListener?.('error', () => { failed.set(url, env.now()); drop(voice, true); });
        el.addEventListener?.('ended', () => {
            const finale = playing && !playing.track.loop && playing.voices.includes(voice);
            dispose(voice);
            if (finale) { finaleDone = true; playing = null; }
            else if (playing?.track.loop && !playing.voices.length) { playing = null; reconcile(); }   // a lap ended before the crossfade ran: start again
        });
        return voice;
    }
    function play(voice) {
        let result;
        try { result = voice.el.play(); } catch { result = null; }
        result?.catch?.(error => {
            if (error?.name === 'AbortError') return;          // paused or replaced before it started
            if (error?.name === 'NotAllowedError') {
                if (playing?.voices.includes(voice)) {
                    drop(voice, false);
                    unlocked = false;
                    if (scope && prefs.on) arm();
                }
                return;
            }
            failed.set(voice.url, env.now()); drop(voice, true);
        });
    }
    function dispose(voice) {
        voice.fade = null;
        for (const list of [leaving, playing?.voices]) { const at = list ? list.indexOf(voice) : -1; if (at >= 0) list.splice(at, 1); }
        if (playing?.pre === voice) playing.pre = null;
        try { voice.el.pause(); voice.el.removeAttribute?.('src'); voice.el.load?.(); } catch { /* element gone */ }
        try { voice.node?.disconnect(); } catch { /* ignored */ }
        if (playing && playing.cur === voice) playing.cur = playing.voices[playing.voices.length - 1] || null;
    }
    /** A voice failed: the whole track goes silent (a loop partner shares the url). */
    function drop(voice, error) {
        if (playing && (playing.voices.includes(voice) || playing.pre === voice)) { for (const item of [...playing.voices, playing.pre].filter(Boolean)) dispose(item); playing = null; }
        else dispose(voice);
        if (error) reconcile();
    }
    function fadeTo(voice, to, seconds, done = null) {
        if (seconds <= 0 || Math.abs(voice.level - to) < 0.001) { voice.level = to; voice.fade = null; apply(voice); done?.(); return; }
        voice.fade = {from: voice.level, to, dur: seconds, t: 0, done};
        run();
    }
    function release(seconds) {
        if (!playing) return;
        const old = playing;
        playing = null;
        if (old.pre) { const pre = old.pre; old.pre = null; try { pre.el.pause(); pre.el.removeAttribute?.('src'); pre.node?.disconnect(); } catch { /* ignored */ } }
        for (const voice of old.voices) { leaving.push(voice); fadeTo(voice, 0, seconds, () => dispose(voice)); }
        old.voices = [];
    }

    /* ----- the clock: fades and the loop watch; stops itself when nothing plays ----- */
    function run() {
        if (ticker != null) return;
        last = env.now();
        ticker = env.setInterval(tick, 50);
    }
    function tick() {
        const now = env.now();
        const dt = Math.min(0.2, Math.max(0, (now - last) / 1000));
        last = now;
        if (hidden) return;
        for (const voice of [...leaving, ...(playing?.voices || [])]) {
            const fade = voice.fade;
            if (!fade) continue;
            fade.t += dt;
            const k = Math.min(1, fade.t / fade.dur);
            voice.level = fade.to >= fade.from ? fade.from + (fade.to - fade.from) * Math.sin(k * Math.PI / 2) : fade.to + (fade.from - fade.to) * Math.cos(k * Math.PI / 2);
            apply(voice);
            if (k >= 1) { voice.fade = null; fade.done?.(); }
        }
        const here = playing;
        if (here?.track.loop && here.cur) {
            const el = here.cur.el, left = el.duration - el.currentTime;
            if (Number.isFinite(left) && left <= 12 && !here.pre && !here.cur.crossed) here.pre = makeVoice(here.track.url);   // fetch the next lap early
            if (Number.isFinite(left) && left <= MUSIC_LOOP_FADE && !here.cur.crossed) loopCrossfade(here, Math.max(0.5, left));
        }
        if (!leaving.length && !playing && ticker != null) { env.clearInterval(ticker); ticker = null; }
    }
    function loopCrossfade(here, seconds) {
        const old = here.cur;
        old.crossed = true;
        const next = here.pre || makeVoice(here.track.url);
        here.pre = null;
        here.voices.push(next);
        here.cur = next;
        try { next.el.currentTime = 0; } catch { /* not seekable yet */ }
        play(next);
        fadeTo(next, 1, seconds);
        fadeTo(old, 0, seconds, () => dispose(old));
    }

    /* ----- which track, and the follow-up ----- */
    function wanted() {
        if (!scope) return null;
        if (scope.shell) {
            const list = env.shellMusic();
            if (list === null) { env.loadShell()?.then?.(loaded => { if (loaded) reconcile(); }); return null; }
            if (!list.length) return null;
            if (shellPick == null) shellPick = Math.min(list.length - 1, Math.floor(env.random() * list.length));
            return {key: `shell/${list[shellPick]}`, url: env.shellBase + list[shellPick], loop: true};
        }
        const pack = scope.world ? env.packOf(scope.world) : null;
        const slot = kit.musicSlot(pack?.music, scope.status);
        if (!slot) return null;
        if (slot === 'finale' && finaleDone) return null;
        const version = typeof pack.v === 'string' && pack.v ? '?v=' + pack.v : '';
        return {key: `${pack.id}/${slot}`, url: `${env.worldBase}${pack.id}/${pack.music[slot].file}${version}`, loop: slot !== 'finale'};
    }
    function reconcile() {
        let track = prefs.on && unlocked ? wanted() : null;
        if (track && env.now() - (failed.get(track.url) || -1e9) < 60000) track = null;
        if (hidden) { if (!track || playing?.key !== track.key) { release(0); sweep(); } return; }
        if (!track) { release(prefs.on ? MUSIC_FADE : MUSIC_FADE_OFF); return; }
        if (playing?.key === track.key) return;
        release(MUSIC_FADE);
        let voice;
        try { voice = makeVoice(track.url); } catch { failed.set(track.url, env.now()); return; }
        playing = {key: track.key, track, cur: voice, pre: null, voices: [voice]};
        play(voice);
        fadeTo(voice, 1, MUSIC_FADE);
    }
    const sweep = () => { for (const voice of [...leaving]) dispose(voice); };

    /* ----- gestures, tab visibility ----- */
    const gestures = ['pointerdown', 'touchend', 'keydown', 'click'];
    function onGesture() { unlock(); }
    function arm() {
        if (armed || !env.doc?.addEventListener) return;
        armed = true;
        for (const type of gestures) env.doc.addEventListener(type, onGesture, true);
    }
    function disarm() {
        if (!armed) return;
        armed = false;
        for (const type of gestures) env.doc.removeEventListener?.(type, onGesture, true);
    }
    /** Called from a user action: creates the audio context (it must be born in a gesture) and lets the music start. */
    function unlock() {
        if (unlocked) return;
        const AC = env.AudioContext();
        if (!audio && AC) {
            try { audio = new AC(); master = audio.createGain(); master.gain.value = gain(); master.connect(audio.destination); } catch { audio = master = null; }
        }
        try { audio?.resume?.(); } catch { /* ignored */ }
        unlocked = true;
        disarm();
        reconcile();
    }
    function onVisibility() {
        const now = Boolean(env.doc?.hidden);
        if (now === hidden) return;
        hidden = now;
        const voices = [...leaving, ...(playing?.voices || [])];
        if (hidden) { for (const voice of voices) { try { voice.el.pause(); } catch { /* ignored */ } } try { audio?.suspend?.(); } catch { /* ignored */ } return; }
        last = env.now();
        try { audio?.resume?.(); } catch { /* ignored */ }
        for (const voice of voices) play(voice);
        reconcile();
        if (voices.length) run();
    }
    let started = false;
    function init() {
        if (started) return;
        started = true;
        env.doc?.addEventListener?.('visibilitychange', onVisibility);
        hidden = Boolean(env.doc?.hidden);
    }

    return {
        get enabled() { return prefs.on; },
        get volume() { return prefs.vol; },
        applyPreferences(settings = {}) {
            prefs.on = settings.music ?? legacy.on;
            const volume = settings.music_volume == null ? legacy.vol : settings.music_volume / 100;
            if (volume !== prefs.vol) {
                prefs.vol = volume;
                if (master) master.gain.value = gain();
                for (const voice of [...leaving, ...(playing?.voices || [])]) apply(voice);
            }
            if (prefs.on && scope && !unlocked) arm();
            else disarm();
            reconcile();
        },
        /** Where the player is: null = silence, {shell: true}, {world, status}. Cheap to call on every screen. */
        follow(place) {
            init();
            const next = !place ? null : place.shell ? {shell: true} : {world: place.world || null, status: place.status || 'lobby'};
            if (scope?.world !== next?.world || next?.status !== 'finished') finaleDone = false;   // a new world or a new game plays its final again
            scope = next;
            if (scope && prefs.on && !unlocked) arm();
            else disarm();
            reconcile();
        },
        stop() { this.follow(null); },
        state() { return {on: prefs.on, vol: prefs.vol, unlocked, hidden, key: playing?.key ?? null, voices: (playing?.voices.length || 0) + leaving.length, finaleDone}; },
    };
}
kit.music = createMusic({
    storage: () => { try { return globalThis.localStorage || null; } catch { return null; } },
    AudioContext: () => globalThis.AudioContext || globalThis.webkitAudioContext || null,
    makeAudio: url => { const el = new globalThis.Audio(); el.preload = 'auto'; el.src = url; return el; },
    now: () => Date.now(),
    random: () => Math.random(),
    setInterval: (callback, ms) => { const handle = setInterval(callback, ms); handle?.unref?.(); return handle; },
    clearInterval: handle => clearInterval(handle),
    get doc() { return typeof document === 'object' ? document : null; },
    shellMusic: () => shellMusic,
    loadShell: () => kit.loadShell(),
    shellBase: SHELL_ART,
    worldBase: WORLD_ART,
    packOf: id => (skin.pack?.id === id ? skin.pack : null),
});
kit.createMusic = createMusic;
/** Whether music is on (default or chosen): for a game's ⚙ switch, which changes it through QW.prefs, not the player. */
kit.musicOn = () => kit.music.enabled;
const syncMusicPreferences = () => kit.music.applyPreferences(window.QW?.prefs?.get?.().gamePreferences);
window.addEventListener?.('qw:game-preferences', syncMusicPreferences);
syncMusicPreferences();

/* --- the persistent game header: eyebrow + title, clock, ⚙ (one per page, the core owns ‹ and ⚙) --- */
let header = null;
kit.header = () => {
    if (header) return header;
    const node = el('header', 'nc-bar'), title = el('div', 'nc-title'), eyebrow = el('small'), name = el('h1');
    const slot = el('span', 'nc-clock-slot');
    title.append(eyebrow, name); node.append(title, slot);
    shell().header.mountBack?.(node); shell().header.mountGear?.(node);
    header = {node, set({eyebrow: small = 'Ночной город', title: text = 'Ночной город', clock = null} = {}) {
        // «Ночной город · Ночь 1»: the brand part may give way on a narrow phone when the clock needs the room (night-city.css)
        const brand = /^(Ночной город) · (.+)$/.exec(String(small));
        if (brand) eyebrow.replaceChildren(el('span', 'nc-brand', brand[1] + ' · '), el('span', null, brand[2])); else eyebrow.textContent = small;
        name.textContent = text; slot.replaceChildren(...(clock ? [clock] : []));
        node.classList.toggle?.('has-clock', Boolean(clock));
    }};
    return header;
};

/* ================= transport ================= */
class RequestError extends Error {}
async function http(path, {method = 'GET', body, key = null, channel = 'room', identity = null} = {}) {
    const url = channel === 'room' && identity ? `${path}${path.includes('?') ? '&' : '?'}identity=${identity}` : path;
    const headers = {};
    if (method !== 'GET') {
        headers['Content-Type'] = 'application/json';
        headers[channel === 'group' ? 'X-Mini-CSRF' : 'X-Guest-CSRF'] = '1';
        if (key) headers['Idempotency-Key'] = key;
    }
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 12000);
    try {
        const response = await fetch(url, {method, credentials: 'same-origin', headers, signal: controller.signal,
            ...(method === 'GET' ? {} : {body: JSON.stringify(body ?? {})})});
        if (response.status === 204) return null;
        let data = null; try { data = await response.json(); } catch { /* not JSON */ }
        if (!response.ok) {
            const error = new RequestError(typeof data?.detail === 'string' ? data.detail : 'Сервис временно недоступен. Повтори позже.');
            error.status = response.status; error.data = data || {}; if (typeof data?.code === 'string') error.code = data.code;
            throw error;
        }
        if (data == null) { const error = new RequestError('Сервис временно недоступен. Повтори позже.'); error.status = response.status; throw error; }
        return data;
    } catch (error) {
        if (error instanceof RequestError) throw error;
        const lost = new RequestError('Нет связи с приложением. Проверь подключение.'); lost.network = true; throw lost;
    } finally { clearTimeout(timer); }
}
const uuid = () => globalThis.crypto?.randomUUID?.() || `nc-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
const uncertain = error => error.network || !error.status || error.status >= 500;

/* ================= links and invitation codes ================= */
/** The link an owner sends. From Telegram it is the Telegram one: a browser link signs the friend in as a guest, and the
    company's group would not know them as a player. `tg` is the signed-in Telegram, or null. */
kit.inviteUrl = (invite, tg) => (tg?.initData && invite?.telegram_url) || invite?.web_url || invite?.telegram_url || '';
/** Sends it by the means at hand: the chat list of Telegram, the share sheet; false when only copying is left. */
kit.shareInvite = async (invite, tg, text) => {
    const url = kit.inviteUrl(invite, tg);
    if (!url) return false;
    if (tg?.initData && tg.openTelegramLink) {
        try { tg.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`); return true; } catch { /* fall back */ }
    }
    if (globalThis.navigator?.share) {
        try { await globalThis.navigator.share({title: 'Ночной город', text, url}); return true; } catch (error) { if (error?.name === 'AbortError') return true; }
    }
    return false;
};
const CODE = /^[A-Za-z0-9_-]{4,64}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
/** start_param / ?room / pasted text → {roomId} | {code} | null. roomid_ is checked before room_. */
function parseLaunch(raw) {
    const value = String(raw || '').trim();
    if (!value) return null;
    if (value.startsWith('roomid_')) return UUID.test(value.slice(7)) ? {roomId: value.slice(7).toLowerCase()} : null;
    if (value.startsWith('room_')) return CODE.test(value.slice(5)) ? {code: value.slice(5)} : null;
    return null;
}
/** What a player pastes into «Войти по приглашению»: a code, room_<code>, a t.me link or <origin>/app#room=<code> (the older ?room=<code> too). */
function parseInvite(text) {
    let value = String(text || '').trim();
    if (!value) return null;
    if (/^(https?:\/\/|t\.me\/)/i.test(value)) {
        try {
            const url = new URL(/^https?:/i.test(value) ? value : 'https://' + value);
            const room = (/(?:^#|&)room=([^&]*)/.exec(String(url.hash || '')) || [])[1] || url.searchParams.get('room');
            if (room && CODE.test(room)) return {code: room};
            const start = url.searchParams.get('startapp') || url.searchParams.get('tgWebAppStartParam') || url.searchParams.get('start');
            return parseLaunch(start);
        } catch { return null; }
    }
    const launched = parseLaunch(value);
    if (launched) return launched;
    value = value.replace(/\s+/g, '');
    if (TOKEN.test(value)) return {code: value};
    return CODE.test(value) ? {short: value} : null;
}

window.NightCity = {kit, parseLaunch, parseInvite,
    lib: {DEFAULT_WORLD, SHELL_ART, WORLD_ID, ageBadge, attr, clockText, el, http, later, packUrl, put, rich, setVar, shell, textNode, uncertain, uuid, withClass, within}};
})();
