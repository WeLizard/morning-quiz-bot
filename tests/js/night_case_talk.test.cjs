'use strict';
// Live talk in «Гостиная» (NIGHT_CASE_OWNER_DIRECTION §11): people write anything, the host and the heroes of the game answer.
const test = require('node:test');
const assert = require('node:assert/strict');
const {find, settle, controller, VIEWER} = require('./night_case_harness.cjs');

const BOOT = {enabled: true, cases: [], viewer_account_id: VIEWER, capabilities: {free_intent: true, ai_narrator: true}};
const at = minute => `2026-11-16T09:${String(minute).padStart(2, '0')}:00Z`;
function state() {
    return {game_id: 'game', mode: 'night_case', server_now: at(50), runtime_status: 'running',
        public: {clock: {window_idx: 5, window_seq: 5, phase: 'investigation', timezone: 'UTC'}, locations: [{id: 'library', name: 'Библиотека', body: {text: 'Пахнет бумагой.'}}],
            players: [{account_id: VIEWER, character_id: 'gardener', name: 'Гость', status: 'active'}, {account_id: 'a1', character_id: 'maid', name: 'Кира', status: 'active'}],
            npcs: [], observations: [{observation_id: 'key', kind: 'proof', title: 'Ключ от будки'}], board: [{id: 'b1', owner_account_id: 'a1', kind: 'proof', observation_id: 'key'}],
            looks: {gardener: {title: 'Садовник'}, maid: {title: 'Горничная', gender: 'f'}, watchman: {title: 'Сторож', title_forms: {dat: 'сторожу'}}, priest: {title: 'Пастор'}}},
        self: {account_id: VIEWER, actor_seq: 0, status: 'active', location: 'library', character_id: 'gardener', ap: 3, role: {title: 'Садовник'}, observations: [], communication: {remaining: 4}},
        menu: [{kind: 'form', command_kind: 'say', channel: 'square', label: 'Всем'},
            {kind: 'choice', label: 'Осмотреть полки', quote: {kind: 'act', params: {action_id: 'shelves'}, selection_id: 'sel-shelves', cost: 1}}]};
}
const line = (id, minute, extra) => ({id, voice: 'player', character_id: 'gardener', to: 'all', reply_to: null, window_idx: 5, at: at(minute), mine: false, state: 'said', text: '', shown: null, act: false, ...extra});

// A table with a host: what the server holds, and what the page asked of it.
function table({lines = [], data = state(), hook = null, ai = {status: 'ai', epoch: 1, own_words: true}, options = {}, enabled = true, older = false, archive = []} = {}) {
    const room = {lines: [...lines], can_write: true, voices: ['watchman', 'priest'], people: undefined, older, posts: [], fail: null, reply: null, data};
    const page = () => ({enabled: true, changed: true, rev: JSON.stringify(room.lines.map(row => [row.id, row.state])), voices: room.voices, people: room.people, can_write: room.can_write, lines: room.lines.map(row => ({...row})), older: room.older});
    const fixture = controller(data, (url, init) => {
        const own = hook?.(url, init);
        if (own !== undefined) return own;
        if (url.endsWith('/ai')) return ai;
        if (!url.includes('/talk')) return undefined;
        if (!enabled) return {enabled: false};
        if (init.method === 'POST') {
            if (room.fail) { const error = Object.assign(new Error(), room.fail); room.fail = null; room.posts.push(init.body); throw error; }
            room.posts.push(init.body);
            if (!room.lines.some(row => row.command === init.body.command_id)) {
                const to = init.body.to || 'all', id = `p${room.lines.length}`;
                room.lines.push({...line(id, 20 + room.lines.length, {mine: true, to, text: init.body.text, shown: init.body.shown ? {id: init.body.shown, title: 'Ключ от будки'} : null}), command: init.body.command_id});
                if (to !== 'all' && !room.people?.includes(to)) room.lines.push(line(`r${room.lines.length}`, 21 + room.lines.length, {voice: to === 'host' ? 'host' : 'hero', character_id: to === 'host' ? null : to, reply_to: id, state: 'waits', text: null}));
            }
            return page();
        }
        if (url.includes('before=')) { room.older = false; return {...page(), lines: archive, older: false}; }
        const now = page();
        return url.includes(`seen=${encodeURIComponent(now.rev)}`) ? {enabled: true, rev: now.rev, changed: false} : now;
    }, {bootstrap: BOOT, ...options});
    const answer = extra => Object.assign(room.lines.findLast(row => row.state === 'waits'), {state: 'said', ...extra});
    const tick = async () => { for (const fn of [...fixture.intervals]) await fn(); await settle(); };
    return {...fixture, room, answer, tick};
}
const button = (host, label) => find(host, node => node.tagName === 'button' && node.textContent.trim() === label);
const chip = (host, label) => find(host, node => node.className === 'ncase-to-chip' && node.textContent.trim() === label);
const box = host => find(host, node => node.attrs?.['aria-label'] === 'Реплика за столом');
const bubble = (host, id) => find(host, node => node.dataset?.line === id);
const type = async (host, words) => { const input = box(host); input.value = words; await input.events.input(); };

test('a party with a host opens in the common room: first tab, who answers, a free box without a count of lines', async () => {
    const game = table({lines: [line('o', 1, {voice: 'host', character_id: null, text: 'Утро. Кто начнёт?'})]});
    await settle();
    const tabs = find(game.host, node => node.attrs?.['aria-label'] === 'Разделы дела');
    assert.deepEqual(tabs.children.map(node => node.textContent.replace(/\d+$/, '').trim()), ['Гостиная', 'Место', 'Улики', 'Досье']);
    assert.equal(tabs.children[0].attrs['aria-current'], 'page');
    assert.match(bubble(game.host, 'o').textContent, /Ведущий ИИ\s+Утро\. Кто начнёт\?/);
    assert.deepEqual(['Всем', 'Ведущий', 'Сторож', 'Пастор'].map(label => chip(game.host, label).attrs['aria-pressed']), ['true', 'false', 'false', 'false']);
    assert.ok(box(game.host));
    assert.doesNotMatch(game.host.textContent, /осталось \d+ реплик/);
    game.handle.close(); assert.equal(game.intervals.size, 0);
});

test('the case opens on the newest lines of the talk; a case without the talk opens on its first line', async () => {
    const opened = async enabled => {
        let at = 900, frames = [];   // the list of companies was scrolled down
        const page = {requestAnimationFrame: fn => frames.push(fn), scrollTo: (_x, y) => { at = y; }, document: {documentElement: {scrollHeight: 5000}}};
        const history = url => url.includes('/history?') ? {items: [{event_id: 'w5', kind: 'window_opened', window_idx: 5, at: '2026-11-16T09:00:00Z', payload: {window_idx: 5}}], next_cursor: null} : undefined;
        const game = table({enabled, lines: [line('o', 1, {voice: 'host', character_id: null, text: 'Утро.'})], hook: history, options: {page}});
        for (let i = 0; i < 6; i++) { await settle(); for (const fn of frames.splice(0)) fn(); }
        game.handle.close();
        return at;
    };
    assert.equal(await opened(true), 5000);
    assert.equal(await opened(false), 0);
});

test('a taller dock does not cover the newest line; whoever reads above stays there', async () => {
    const resized = async from => {
        let at = 0, frames = [], watch = null;
        const page = {innerHeight: 800, scrollY: from, requestAnimationFrame: fn => frames.push(fn), scrollTo: (_x, y) => { at = y; }, document: {documentElement: {scrollHeight: 5000}},
            ResizeObserver: class { constructor(fn) { watch = fn; } observe(node) { node.offsetHeight = 180; } disconnect() {} }};
        const game = table({options: {page}}); await settle();
        frames.splice(0); at = null; watch();
        for (const fn of frames.splice(0)) fn();
        game.handle.close();
        return at;
    };
    assert.equal(await resized(4200), 5000);
    assert.equal(await resized(1000), null);
});

test('the final hearing and a stopped table keep «Место» first: a decision waits there', async () => {
    for (const phase of ['final_hearing', 'frozen']) {
        const data = state(); data.public.clock.phase = phase;
        const game = table({data}); await settle();
        assert.equal(box(game.host), undefined, phase);
        game.handle.close();
    }
});

test('the room says what this player can do now and leads there: act, show a find, wait for the next window', async () => {
    let game = table(); await settle();
    const move = () => find(game.host, node => node.className === 'ncase-move').textContent;
    assert.match(move(), /У тебя 3 действия\s*На «Место»/);
    await button(game.host, 'На «Место»').click(); await settle();
    assert.match(game.host.textContent, /Осмотреть полки/);
    game.handle.close();

    const data = state();
    data.self.observations = [{observation_id: 'ash', kind: 'proof', title: 'Пепел', source: {kind: 'action', window_idx: 5, location: 'library'}}];
    data.menu.push({kind: 'choice', label: 'Опубликовать', quote: {kind: 'pin', params: {observation_id: 'ash'}, selection_id: 'sel-pin', cost: 0}});
    game = table({data}); await settle();
    assert.match(move(), /Стол не знает о твоей находке\s*Показать/, 'a find kept in the pocket comes before the actions left');
    await button(game.host, 'Показать').click(); await settle();
    assert.match(game.host.textContent, /Твои находки[\s\S]*Пепел/);
    await button(game.host, 'Гостиная').click(); await settle();
    assert.match(move(), /У тебя 3 действия/, 'who has looked the finds through has decided: no nagging');
    game.handle.close();

    const done = state(); done.self.ap = 0; done.public.clock.closes_at = at(59);
    game = table({data: done}); await settle();
    assert.match(move(), /^Новые действия придут (завтра )?в \d\d:\d\d\. Говорить можно сейчас$/);
    await chip(game.host, 'Сторож').click();
    assert.match(game.host.textContent, /Сторож ответит при всех/);
    game.handle.close();
});

test('an own find in the talk is shown to the table from there', async () => {
    const data = state();
    data.self.observations = [{observation_id: 'ash', kind: 'proof', title: 'Пепел', source: {kind: 'action', window_idx: 5, location: 'library'}}];
    data.menu.push({kind: 'choice', label: 'Опубликовать', quote: {kind: 'pin', params: {observation_id: 'ash'}, selection_id: 'sel-pin', cost: 0}});
    const game = table({data, hook: url => url.includes('/history?stream=self') ? {items: [{event_id: 'e1', kind: 'observation_granted', window_idx: 5, at: at(10), payload: {observation_id: 'ash'}}], next_cursor: null} : undefined});
    await settle();
    const own = find(game.host, node => node.className === 'ncase-own');
    await find(own, node => node.tagName === 'button' && node.attrs?.['aria-label'] === 'Показать столу: Пепел').click(); await settle();
    assert.deepEqual(game.calls.filter(call => call.url.endsWith('/intent')).map(call => call.body.selection_id), ['sel-pin']);
    game.handle.close();
});

test('in the first windows the box tells that one may ask how to play', async () => {
    const data = state(); data.public.clock.window_idx = 2;
    let game = table({data}); await settle();
    assert.match(box(game.host).placeholder, /как играть\?/);
    game.handle.close();
    game = table(); await settle();
    assert.equal(box(game.host).placeholder, 'Напиши что угодно');
    game.handle.close();
});

test('a party without a host keeps the old table, and the server is asked about the talk once', async () => {
    const game = table({enabled: false});
    await settle(); await game.tick(); await game.tick();
    assert.match(game.host.textContent, /Осмотреть полки/, 'lands on «Место»');
    assert.equal(game.calls.filter(call => call.url.includes('/talk')).length, 1);
    await button(game.host, 'Гостиная').click(); await settle();
    assert.match(game.host.textContent, /осталось 4 реплики/);
    game.handle.close();
});

test('a hero is asked in the player\'s own words, thinks, answers in place; the addressee stays chosen', async () => {
    const game = table(); await settle();
    await chip(game.host, 'Сторож').click();
    await type(game.host, 'Что ты видел ночью?');
    await button(game.host, 'Сказать').click(); await settle();
    assert.deepEqual({...game.room.posts[0], command_id: ''}, {command_id: '', text: 'Что ты видел ночью?', to: 'watchman', shown: null});
    assert.match(bubble(game.host, 'p0').textContent, /→ сторожу/);
    assert.match(bubble(game.host, 'r1').textContent, /Сторож ведёт игра\s+Думает…/);
    assert.equal(box(game.host).value, '', 'the box is free for the next line');
    game.answer({text: 'Снег видел. И фонарь у причала.'});
    await game.tick();
    assert.match(bubble(game.host, 'r1').textContent, /Снег видел\. И фонарь у причала\./);
    assert.equal(chip(game.host, 'Сторож').attrs['aria-pressed'], 'true');
    game.handle.close();
});

test('a call by name in a line to everyone goes without an addressee: the server hears whom it is for', async () => {
    const game = table(); await settle();
    await type(game.host, 'Сторож, ты спишь?'); await button(game.host, 'Сказать').click(); await settle();
    assert.equal(game.room.posts[0].to, null);
    game.handle.close();
});

test('a full house is chosen in a sheet; the strip keeps the chosen hero and the last ones asked', async () => {
    const names = {watchman: 'Сторож', priest: 'Пастор', butler: 'Дворецкий', cook: 'Повар', doctor: 'Врач', lawyer: 'Адвокат'};
    const data = state();
    for (const [id, title] of Object.entries(names)) data.public.looks[id] = {title, name: id === 'butler' ? 'Леонтий Гуляев' : undefined};
    const game = table({data}); game.room.voices = Object.keys(names); await settle();
    const strip = () => find(game.host, node => /(^| )ncase-to /.test(`${node.className} `)).children.map(node => node.textContent.trim());
    const pickHero = async title => {
        await chip(game.host, 'Герои · 6').click(); await settle();
        const tile = find(find(game.host, node => node.attrs?.role === 'dialog'), node => node.className === 'ncase-act' && node.textContent.includes(title));
        await tile.click(); await settle();
    };
    assert.deepEqual(strip(), ['Всем', 'Ведущий', 'Герои · 6']);
    assert.equal(chip(game.host, 'Герои · 6').attrs['aria-haspopup'], 'dialog');
    assert.match(game.host.textContent, /За столом\s*8\s+Садовник\s*ты\s+Горничная\s*Кира[\s\S]*Герои, которых ведёт игра · 6/, 'the player is at the table too, first and marked');
    await chip(game.host, 'Герои · 6').click(); await settle();
    assert.match(find(game.host, node => node.attrs?.role === 'dialog').textContent, /С кем поговорить[\s\S]*Адвокат[\s\S]*Врач[\s\S]*Дворецкий\s*Леонтий Гуляев[\s\S]*Сторож/);
    await button(game.host, 'Закрыть').click(); await settle();
    assert.equal(find(game.host, node => node.attrs?.role === 'dialog'), undefined);
    for (const [title, id] of [['Дворецкий', 'butler'], ['Повар', 'cook'], ['Врач', 'doctor'], ['Адвокат', 'lawyer']]) {
        await pickHero(title);
        assert.equal(chip(game.host, title).attrs['aria-pressed'], 'true', 'the chosen one is in sight');
        await type(game.host, `Скажи, ${title}`); await button(game.host, 'Сказать').click(); await settle();
        assert.equal(game.room.posts.at(-1).to, id);
        game.answer({text: 'Извольте.'}); await game.tick();
    }
    assert.deepEqual(strip(), ['Всем', 'Ведущий', 'Герои · 6', 'Адвокат', 'Врач', 'Повар']);
    await pickHero('Дворецкий');
    assert.deepEqual(strip(), ['Всем', 'Ведущий', 'Герои · 6', 'Дворецкий', 'Адвокат', 'Врач']);
    game.handle.close();
});

test('another player is spoken to like a hero, and nobody answers for him', async () => {
    const data = state(); data.public.players[1].seen_at = at(20);   // half an hour ago
    const game = table({data}); game.room.people = ['maid']; await settle();
    await chip(game.host, 'Горничная').click(); await settle();
    assert.match(game.host.textContent, /Горничная получит обращение, увидят все · была 30 мин назад/);
    assert.doesNotMatch(game.host.textContent, /Горничная ответит при всех/);
    assert.ok(button(game.host, 'Показать улику с доски'), 'a clue of the board can be shown to a person too');
    await type(game.host, 'Где ты была?'); await button(game.host, 'Сказать').click(); await settle();
    assert.equal(game.room.posts.at(-1).to, 'maid');
    assert.equal(game.room.lines.length, 1, 'no answer is waited for');
    assert.doesNotMatch(game.host.textContent, /Думает…/);
    game.handle.close();
});

test('in a full house the sheet parts people from the heroes of the game', async () => {
    const data = state(); Object.assign(data.public.looks, {butler: {title: 'Дворецкий'}, cook: {title: 'Повар'}});
    const game = table({data}); game.room.voices = ['watchman', 'priest', 'butler', 'cook']; game.room.people = ['maid']; await settle();
    await chip(game.host, 'Герои · 5').click(); await settle();
    assert.match(find(game.host, node => node.attrs?.role === 'dialog').textContent, /С кем поговорить[\s\S]*Игроки\s*Горничная\s*Кира\s*Герои, которых ведёт игра\s*Дворецкий[\s\S]*Сторож/);
    assert.doesNotMatch(find(game.host, node => node.attrs?.role === 'dialog').textContent, /Садовник/, 'nobody speaks to himself');
    game.handle.close();
});

test('words said to this player are marked and answered in one press', async () => {
    const game = table({lines: [line('q', 1, {character_id: 'maid', to: 'gardener', text: 'Это твой ключ?'})]}); game.room.people = ['maid']; await settle(); await game.tick();
    assert.match(bubble(game.host, 'q').textContent, /→ тебе/);
    await button(bubble(game.host, 'q'), 'Ответить').click(); await settle();
    assert.equal(chip(game.host, 'Горничная').attrs['aria-pressed'], 'true');
    await type(game.host, 'Не мой'); await button(game.host, 'Сказать').click(); await settle();
    assert.equal(game.room.posts.at(-1).to, 'maid');
    assert.equal(button(bubble(game.host, 'q'), 'Ответить'), undefined, 'answered');
    game.handle.close();
});

test('a portrait in the room opens the card of its hero: what everybody may know, and nothing of the dossier', async () => {
    const data = state();
    Object.assign(data.public.looks.maid, {name: 'Лиза Хонкала', age: 24, public: {text: 'Роняет подносы.'}});
    data.self.secrets = [{text: 'МОЯ ТАЙНА'}]; data.self.goal = {body: {text: 'МОЯ ЦЕЛЬ'}};
    const game = table({data, lines: [line('m', 1, {character_id: 'maid', text: 'Доброе утро'})]}); game.room.people = ['maid']; await settle(); await game.tick();
    const dialog = () => find(game.host, node => node.attrs?.role === 'dialog');
    await find(bubble(game.host, 'm'), node => node.attrs?.['aria-label'] === 'О герое: Горничная').click(); await settle();
    assert.match(dialog().textContent, /Горничная[\s\S]*Лиза Хонкала, 24 года[\s\S]*Кира[\s\S]*Роняет подносы\.[\s\S]*Показано столу[\s\S]*Ключ от будки/);
    assert.doesNotMatch(dialog().textContent, /МОЯ/);
    await find(dialog(), node => node.attrs?.['aria-label'] === 'Открыть: Ключ от будки').click(); await settle();
    assert.match(dialog().textContent, /Ключ от будки[\s\S]*Горничная · Кира/, 'from the card to the clue it has published');
    await button(game.host, 'Закрыть').click(); await settle();
    assert.equal(dialog(), undefined, 'one step back to the room');
    await find(game.host, node => node.attrs?.['aria-label'] === 'О герое: Горничная').click(); await settle();
    await button(dialog(), 'Обратиться').click(); await settle();
    assert.equal(chip(game.host, 'Горничная').attrs['aria-pressed'], 'true');
    game.handle.close();
});

test('words on the board wear the face of the speaker, a record without a drawing is not marked by the lens', async () => {
    const data = state();
    data.public.observations.push({observation_id: 'words', kind: 'claim', title: 'Слова сторожа', speaker: 'watchman', body: {text: 'Я спал.'}});
    data.public.board.push({id: 'b2', owner_account_id: 'a1', kind: 'claim', observation_id: 'words'});
    const game = table({data}); await settle();
    await chip(game.host, 'Сторож').click(); await settle();
    await button(game.host, 'Показать улику с доски').click(); await settle();
    const tiles = find(game.host, node => node.className === 'ncase-evi-grid').children;
    assert.deepEqual(tiles.map(node => [node.className, node.textContent.trim()]), [['ncase-evi-tile', 'Ключ от будки'], ['ncase-evi-tile claim', 'Слова сторожа']]);
    game.handle.close();
});

test('the game\'s own remark stands in a wrapper of its own, apart from the words of the hero', async () => {
    const note = 'Сторож до полуночи тебе больше не ответит. Другие герои ответят.';
    const game = table({lines: [line('n', 1, {voice: 'hero', character_id: 'watchman', text: 'Довольно на сегодня.', note}), line('m', 2, {voice: 'hero', character_id: 'watchman', text: 'Ну.', note: null})]}); await settle();
    const wrapper = id => find(bubble(game.host, id), node => node.className === 'ncase-tag game note');
    assert.equal(wrapper('n').textContent, note);
    assert.ok(find(bubble(game.host, 'n'), node => node.tagName === 'p' && node.textContent === 'Довольно на сегодня.'));
    assert.equal(wrapper('m'), undefined);
    game.handle.close();
});

test('a clue shown in a line opens in full, and one that is not on the board does not', async () => {
    const game = table({lines: [line('k', 1, {character_id: 'maid', text: 'Гляди', shown: {id: 'key', title: 'Ключ от будки'}}), line('x', 2, {character_id: 'maid', text: 'И это', shown: {id: 'gone', title: 'Нечто'}})]}); await settle();
    assert.equal(find(bubble(game.host, 'x'), node => node.attrs?.['aria-label'] === 'Открыть: Нечто'), undefined);
    await find(bubble(game.host, 'k'), node => node.attrs?.['aria-label'] === 'Открыть: Ключ от будки').click(); await settle();
    assert.match(find(game.host, node => node.attrs?.role === 'dialog').textContent, /Ключ от будки[\s\S]*Доказательство/);
    game.handle.close();
});

test('lines read while the player types leave the box and its draft alone', async () => {
    const game = table(); await settle();
    await type(game.host, 'Недописанная мы');
    const input = box(game.host);
    game.doc.activeElement = Object.assign(input, {tagName: 'TEXTAREA'});
    game.room.lines.push(line('k', 40, {character_id: 'maid', text: 'А я нашла ключ!'}));
    await game.tick();
    assert.match(game.host.textContent, /А я нашла ключ!/);
    assert.equal(box(game.host), input, 'the very same node: the keyboard does not close');
    assert.equal(input.value, 'Недописанная мы');
    // A new window redraws the page, and the draft is still there.
    game.room.data.public.clock = {...game.room.data.public.clock, window_seq: 6, window_idx: 6};
    const focused = []; input.selectionStart = input.selectionEnd = 4;
    Object.getPrototypeOf(input).focus = function () { focused.push(this); };
    await game.tick();
    assert.notEqual(box(game.host), input);
    assert.equal(box(game.host).value, 'Недописанная мы');
    assert.deepEqual(focused, [box(game.host)], 'and the player goes on typing');
    delete Object.getPrototypeOf(input).focus;
    game.handle.close();
});

test('a lost answer keeps the line and repeats the same command; a changed line is a new one', async () => {
    const game = table(); await settle();
    await type(game.host, 'Слышите?');
    game.room.fail = {network: true};
    await button(game.host, 'Сказать').click(); await settle();
    assert.match(game.host.textContent, /Не отправилось: нет связи/);
    assert.equal(box(game.host).value, 'Слышите?');
    await button(game.host, 'Сказать').click(); await settle();
    assert.equal(game.room.posts[0].command_id, game.room.posts[1].command_id);
    assert.doesNotMatch(game.host.textContent, /Не отправилось/);
    game.room.fail = {status: 429, code: 'rate_limited'};
    await type(game.host, 'Ещё'); await button(game.host, 'Сказать').click(); await settle();
    assert.match(game.host.textContent, /Не так быстро/);
    await type(game.host, 'Ещё раз'); await button(game.host, 'Сказать').click(); await settle();
    assert.notEqual(game.room.posts[2].command_id, game.room.posts[3].command_id);
    game.handle.close();
});

test('only a clue from the board is shown, and only to a hero', async () => {
    const game = table(); await settle();
    assert.equal(button(game.host, 'Показать улику с доски'), undefined, 'everyone has seen the board already');
    await chip(game.host, 'Пастор').click();
    await button(game.host, 'Показать улику с доски').click(); await settle();
    const tile = find(game.host, node => node.className === 'ncase-evi-tile' && /Ключ от будки/.test(node.textContent));
    await tile.click(); await settle();
    assert.match(game.host.textContent, /Показываешь: «Ключ от будки»/);
    await type(game.host, 'Узнаёте?'); await button(game.host, 'Сказать').click(); await settle();
    assert.equal(game.room.posts[0].shown, 'key');
    assert.match(bubble(game.host, 'p0').textContent, /Показывает: «Ключ от будки»/);
    assert.doesNotMatch(game.host.textContent, /Показываешь/, 'one clue goes with one line');
    game.handle.close();
});

test('a deed told to the host becomes the game\'s own action, spent only after «Подтвердить»', async () => {
    const intents = [];
    const game = table({hook: (url, init) => {
        if (url.endsWith('/intent')) { intents.push(init.body); return {kind: 'proposal', proposal: {proposal_id: 'prop', selection_id: 'sel-shelves', cost: 1}}; }
    }});
    await settle();
    await chip(game.host, 'Ведущий').click();
    await type(game.host, 'Хочу осмотреть полки'); await button(game.host, 'Сказать').click(); await settle();
    game.answer({text: 'Полки ждут.', act: true});
    await game.tick();
    // Whichever reading brings the answer — the page's own or the quick one of the room — the deed goes on by itself.
    assert.equal(intents.length, 1);
    assert.equal(intents[0].text, 'Хочу осмотреть полки');
    assert.match(game.host.textContent, /Предложенное действие: Осмотреть полки · 1 действие из 3/);
    assert.equal(game.calls.some(call => call.url.endsWith('/confirm')), false);
    await button(game.host, 'Подтвердить').click(); await settle();
    assert.equal(game.calls.filter(call => call.url.endsWith('/confirm')).length, 1);
    assert.ok(box(game.host), 'and the player is still in the room');
    await game.tick();
    assert.equal(button(game.host, 'Подобрать действие'), undefined, 'the deed is done: nothing more to find');
    assert.equal(intents.length, 1);
    game.handle.close();
});

test('a deed waits for a tap while the player is writing the next line', async () => {
    const intents = [];
    const game = table({hook: (url, init) => {
        if (url.endsWith('/intent')) { intents.push(init.body); return {kind: 'proposal', proposal: {proposal_id: 'prop', selection_id: 'sel-shelves', cost: 1}}; }
    }});
    await settle();
    await chip(game.host, 'Ведущий').click();
    await type(game.host, 'Хочу осмотреть полки'); await button(game.host, 'Сказать').click(); await settle();
    await type(game.host, 'И ещё скаж');
    game.answer({text: 'Полки ждут.', act: true});
    await game.tick();
    assert.equal(intents.length, 0);
    assert.equal(box(game.host).value, 'И ещё скаж');
    await button(game.host, 'Подобрать действие').click(); await settle();
    assert.equal(intents[0].text, 'Хочу осмотреть полки');
    assert.match(game.host.textContent, /Предложенное действие: Осмотреть полки/);
    game.handle.close();
});

test('a deed done before the page was opened is not asked for again', async () => {
    const talk = [line('q', 5, {mine: true, to: 'host', text: 'Осмотрю полки'}), line('w', 5, {voice: 'host', character_id: null, reply_to: 'q', text: 'Полки ждут.', act: true})];
    const own = [{event_id: 'r', kind: 'action_result', window_idx: 5, at: at(6), payload: {body: {text: 'За книгами пусто.'}}}];
    const done = table({lines: talk, hook: url => url.includes('stream=self') ? {items: own, next_cursor: null} : undefined}); await settle();
    assert.equal(button(done.host, 'Подобрать действие'), undefined);
    done.handle.close();
    const open = table({lines: talk}); await settle();
    assert.ok(button(open.host, 'Подобрать действие'));
    open.handle.close();
});

const errand = (data, extra = {}) => { data.self.task = {question: 'Где сейчас хозяин?', text: 'В саду лежит шарф. Чья это вещь?', action_id: 'scarf', label: 'Осмотреть шарф', location: 'garden', place: 'Зимний сад', state: 'open', ...extra}; return data; };
const stepLine = game => find(game.host, node => /^ncase-move/.test(node.className || ''))?.textContent || '';
const dialog = game => find(game.host, node => node.attrs?.role === 'dialog');

test('the errand of the window stands over the talk, opens in full and leads to its place', async () => {
    const intents = [], data = errand(garden(state()));
    const game = table({data, hook: (url, init) => {
        if (url.endsWith('/intent')) { intents.push(init.body); return {kind: 'proposal', proposal: {proposal_id: 'prop', selection_id: init.body.selection_id, cost: 1}}; }
    }});
    await settle();
    assert.match(stepLine(game), /Твоё задание, 3 действия\. В саду лежит шарф\. Чья это вещь\?\s*Открыть/);
    await button(game.host, 'Открыть').click(); await settle();
    assert.match(dialog(game).textContent, /Чья это вещь\?[\s\S]*Где: Зимний сад\.[\s\S]*«Где сейчас хозяин\?»[\s\S]*увидишь только ты/);
    await button(dialog(game), 'Осмотреть шарф идти: Зимний сад · 1 действие').click(); await settle();
    assert.equal(intents[0].selection_id, 'sel-garden');
    assert.equal(dialog(game), undefined, 'the sheet does not cover the question «Перейти»');
    assert.ok(button(game.host, 'Перейти'));
    game.handle.close();
});

test('an errand done while its sheet is open leaves neither the sheet nor its step of «Назад»', async () => {
    const data = errand(garden(state())), game = table({data}); await settle();
    await button(game.host, 'Открыть').click(); await settle();
    assert.ok(dialog(game));
    data.self.task.state = 'found';
    await game.handle.refresh(); await settle();
    assert.equal(dialog(game), undefined);
    data.self.task.state = 'open';       // the next window's one does not jump open by itself
    await game.handle.refresh(); await settle();
    assert.equal(dialog(game), undefined);
    game.handle.close();
});

test('the errand is walked to room by room, and only while the actions left reach it', async () => {
    const far = ap => {
        const data = errand(state()); data.self.ap = ap;
        data.public.locations = [{id: 'library', name: 'Библиотека', body: {text: ''}, connects: ['hall']}, {id: 'hall', name: 'Большой зал', body: {text: ''}, connects: ['garden', 'library']}, {id: 'garden', name: 'Зимний сад', body: {text: ''}, connects: ['hall']}];
        data.menu.push({kind: 'choice', label: 'Большой зал', quote: {kind: 'move', params: {location: 'hall'}, selection_id: 'sel-hall', cost: 1}});
        data.self.house = [room('library', []), room('hall', ['hall']), room('garden', ['hall', 'garden'], {look: ['Осмотреть шарф']})];
        return data;
    };
    let game = table({data: far(3)}); await settle();
    await button(game.host, 'Открыть').click(); await settle();
    assert.ok(button(dialog(game), 'Осмотреть шарф идти: Зимний сад · 2 действия'), 'the price is of the whole way');
    await button(dialog(game), 'Осмотреть шарф идти: Зимний сад · 2 действия').click(); await settle();
    assert.match(game.host.textContent, /Перейти: Большой зал · 1 действие из 3/, 'a paid walk is confirmed door by door');
    game.handle.close();
    game = table({data: far(2)}); await settle();
    assert.doesNotMatch(stepLine(game), /задание/, 'two walks and a look do not fit into two actions');
    await button(game.host, 'Место').click(); await settle();
    assert.match(game.host.textContent, /Твоё задание[\s\S]*Действий на это уже не хватит\. Новое задание придёт/);
    game.handle.close();
});

test('the place shows the errand first, then what came of it', async () => {
    const seen = async extra => {
        const data = errand(garden(state()), extra), game = table({data}); await settle();
        const line = stepLine(game);
        await button(game.host, 'Место').click(); await settle();
        const text = game.host.textContent; game.handle.close();
        return [line, text];
    };
    let [line, text] = await seen({});
    assert.match(text, /Твоё задание\s*видишь только ты[\s\S]*Осмотреть шарф/);
    [line, text] = await seen({state: 'found'});
    assert.doesNotMatch(line, /задание/); assert.match(text, /Задание выполнено[\s\S]*Находку видишь только ты/);
    [, text] = await seen({state: 'shown'});
    assert.match(text, /Задание выполнено[\s\S]*видит весь стол/);
    const none = table(); await settle(); await button(none.host, 'Место').click(); await settle();
    assert.doesNotMatch(none.host.textContent, /адание/, 'a case without errands does not speak of them');
    none.handle.close();
});

const LAID = [{action_id: 'shelves', label: 'Осмотреть полки', location: 'library'}, {action_id: 'tub', label: 'Осмотреть кадку', location: 'garden'}, {character_id: 'watchman'}];
const host = (id, minute, extra) => line(id, minute, {voice: 'host', character_id: null, text: 'Свет мигнул. Кто возьмётся?', ...extra});
const inBubble = (game, id) => { const found = []; const walk = node => { if (node.tagName === 'button') found.push(node.textContent.trim()); for (const child of node.children || []) walk(child); }; walk(bubble(game.host, id)); return found; };
const room = (id, way, extra = {}) => ({id, cell: null, way, look: [], goal: [], match: 0, ...extra});
const garden = data => { data.public.locations.push({id: 'garden', name: 'Зимний сад', body: {text: 'Сыро.'}}); data.self.house = [room('library', []), room('garden', ['garden'])]; data.menu.push({kind: 'choice', label: 'Зимний сад', quote: {kind: 'move', params: {location: 'garden'}, selection_id: 'sel-garden', cost: 1}}); return data; };

test('deeds the host lays are played right under his words: here, in the next room, with a hero', async () => {
    const intents = [], data = garden(state());
    const game = table({data, lines: [host('h', 5, {offers: LAID})], hook: (url, init) => {
        if (url.endsWith('/intent')) { intents.push(init.body); return {kind: 'proposal', proposal: {proposal_id: 'prop', selection_id: init.body.selection_id, cost: 1}}; }
    }});
    await settle();
    assert.deepEqual(inBubble(game, 'h'), ['Осмотреть полки · 1 действие', 'Осмотреть кадку идти: Зимний сад · 1 действие', 'Спросить: Сторож']);
    await button(game.host, 'Осмотреть полки · 1 действие').click(); await settle();
    assert.deepEqual([intents[0].selection_id, intents[0].text], ['sel-shelves', null]);
    assert.match(game.host.textContent, /Осмотреть полки · 1 действие из 3/, 'nothing is spent before «Подтвердить»');
    assert.deepEqual(inBubble(game, 'h'), [], 'one decision at a time');
    await button(game.host, 'Отмена').click(); await settle();
    await button(game.host, 'Осмотреть кадку идти: Зимний сад · 1 действие').click(); await settle();
    assert.equal(intents[1].selection_id, 'sel-garden');
    assert.match(game.host.textContent, /Перейти: Зимний сад · 1 действие из 3/);
    await button(game.host, 'Отмена').click(); await settle();
    await button(game.host, 'Спросить: Сторож').click();
    assert.equal(chip(game.host, 'Сторож').attrs['aria-pressed'], 'true');
    game.handle.close();
});

test('a deed just played cannot be pressed again while the fresh view is on its way', async () => {
    let arrive = null, late = false;
    const data = garden(state());
    const game = table({data, lines: [host('h', 5, {offers: LAID})], hook: url => {
        if (url.endsWith('/intent')) return {kind: 'proposal', proposal: {proposal_id: 'prop', selection_id: 'sel-shelves', cost: 1}};
        if (url.endsWith('/confirm')) { late = true; return {receipt: {accepted: true}}; }
        if (late && url.includes('/view')) return new Promise(done => { arrive = () => { const next = state(); next.menu = garden(next).menu.filter(row => row.quote?.kind !== 'act'); next.self.ap = 2; done(next); }; });
    }});
    await settle();
    await button(game.host, 'Осмотреть полки · 1 действие').click(); await settle();
    button(game.host, 'Подтвердить').click(); await settle();
    assert.equal(button(game.host, 'Осмотреть полки · 1 действие').disabled, true, 'the old choice is still drawn, and it is dead');
    arrive(); late = false; await settle();
    assert.equal(button(game.host, 'Осмотреть полки · 1 действие'), undefined);
    assert.ok(!button(game.host, 'Спросить: Сторож').disabled, 'and the table is live again');
    game.handle.close();
});

test('a laid deed is offered only while this player can do it', async () => {
    const shown = async (change, lines = [host('h', 5, {offers: LAID})]) => {
        const data = garden(state()); change(data);
        const game = table({data, lines}); await settle();
        const rows = Object.fromEntries(lines.map(row => [row.id, inBubble(game, row.id)])); game.handle.close();
        return rows;
    };
    const without = kind => data => { data.menu = data.menu.filter(row => row.quote?.kind !== kind); };
    assert.deepEqual((await shown(without('act'))).h, ['Осмотреть кадку идти: Зимний сад · 1 действие', 'Спросить: Сторож'], 'looked at already');
    assert.deepEqual((await shown(data => { data.self.ap = 1; })).h, ['Осмотреть полки · 1 действие', 'Спросить: Сторож'], 'the last one would be spent on the walk');
    assert.deepEqual((await shown(data => { data.self.ap = 0; data.menu = data.menu.filter(row => !row.quote); })).h, ['Спросить: Сторож'], 'talk is free');
    assert.deepEqual((await shown(without('move'))).h, ['Осмотреть полки · 1 действие', 'Спросить: Сторож'], 'no way there from here');
    assert.deepEqual((await shown(data => { data.self.house = [room('library', []), room('garden', null)]; })).h, ['Осмотреть полки · 1 действие', 'Спросить: Сторож'], 'the room is locked');
    assert.deepEqual((await shown(data => { data.self.status = 'ghost'; })).h, []);
    assert.deepEqual(await shown(() => {}, [host('old', 4, {offers: LAID}), host('h', 5, {offers: [LAID[2]]}), line('p', 6, {text: 'Ну, я пошёл'})]), {old: ['Осмотреть полки · 1 действие', 'Осмотреть кадку идти: Зимний сад · 1 действие'], h: ['Спросить: Сторож'], p: ['']}, 'the newest word (the empty label is the portrait that opens the card of a hero) is the one to answer; the deeds stay under the words that brought them');
    assert.deepEqual(await shown(() => {}, [host('old', 4, {offers: LAID}), host('h', 5, {offers: LAID})]).then(rows => rows.old), [], 'newer deeds take the place of the old ones');
});

test('finds that can be matched are told of: the rooms on the board, a card of their own in the room (owner, 2026-12-28)', async () => {
    const cards = async change => { const next = state(); next.self.matches = change; const other = table({data: next}); await settle(); const at = {};
        for (const name of ['Место', 'Улики']) { await find(other.host, node => node.tagName === 'button' && node.textContent.trim() === name).click(); await settle(); at[name] = other.host.textContent; }
        other.handle.close(); return at; };
    const has = await cards({rooms: ['library'], here: ['shelves']});
    assert.match(has['Место'], /Сличить находки/); assert.match(has['Улики'], /Есть что сличить[^]*Библиотека/);
    const none = await cards({rooms: [], here: []});
    assert.doesNotMatch(none['Место'] + none['Улики'], /Сличить находки|Есть что сличить/);
    // A closed case is only read: nothing to match, to show or to accuse with (robot, 2026-12-30).
    const over = state(); over.self.matches = {rooms: ['library'], here: ['shelves']}; over.public.final = {code: 'solved'};
    const last = table({data: over}); await settle();
    await find(last.host, node => node.tagName === 'button' && node.textContent.trim() === 'Улики').click(); await settle();
    assert.match(last.host.textContent, /Доска дела/); assert.doesNotMatch(last.host.textContent, /Есть что сличить|показать столу|Для обвинения/);
    last.handle.close();
});

test('a thing carried away leaves a trace in the room, one on the table is named instead (owner, 2026-12-28)', async () => {
    const data = state();
    data.self.traces = [{text: 'На полке щель между книгами.', observation_id: null}, {text: 'Крючок пуст.', observation_id: 'key'}];
    data.self.task = {state: 'gone', place: 'Библиотека', text: 'Найди план.', question: 'Как он вышел?', location: 'library', action_id: 'plan', label: 'Вынуть книгу'};
    const game = table({data}); await settle();
    await find(game.host, node => node.tagName === 'button' && node.textContent.trim() === 'Место').click(); await settle();
    assert.match(game.host.textContent, /Здесь уже кто-то был[^]*щель между книгами[^]*Ключ от будки/);
    assert.doesNotMatch(game.host.textContent, /Крючок пуст/);
    assert.match(game.host.textContent, /Тебя опередили/);
    game.handle.close();
});

test('a reading that brings nothing new leaves the page alone: an open list of heroes does not blink (2026-12-28)', async () => {
    const data = state(), game = table({data}); await settle();
    const tick = async () => { for (const poll of game.intervals) poll(); await settle(); };
    await tick();
    const main = () => find(game.host, node => node.tagName === 'main'), drawn = main();
    data.server_now = at(51); data.public.players[1].seen_at = at(50); await tick();
    const seen = main();   // «в сети» has appeared: that is news
    data.server_now = at(52); data.public.players[1].seen_at = at(51); await tick();
    assert.equal(main(), seen, 'a minute more, and nothing to draw');
    data.self.ap = 1; await tick();
    assert.notEqual(main(), seen, 'news are drawn');
    assert.notEqual(drawn, undefined);
    game.handle.close();
});

test('the name of a hero stands beside the title, a player\'s hero too (2026-12-28)', async () => {
    const data = state();
    data.public.looks.maid.name = 'Айно Кивеля'; data.public.looks.priest.name = 'Аристарх Фомич Пыжов';
    data.self.nearby = [{character_id: 'maid', controller: 'player', account_id: 'a1'}];
    const game = table({data, lines: [line('m', 5, {character_id: 'maid', text: 'Тихо.'}), line('p', 6, {voice: 'hero', character_id: 'priest', text: 'Аминь.'})]}); await settle();
    const names = [];
    (function walk(node) { if (String(node.className) === 'ncase-name') names.push(node.textContent); node.children?.forEach?.(child => child?.children && walk(child)); })(game.host);
    assert.equal(names.filter(name => name === 'Айно Кивеля').length, 2, 'at the table and in the talk, in full');
    assert.ok(names.includes('Аристарх Фомич Пыжов'));
    game.handle.close();
});

test('somebody else\'s deed is not offered to this player', async () => {
    const game = table({lines: [line('q', 1, {character_id: 'maid', to: 'host', text: 'Иду на кухню'}), line('a', 2, {voice: 'host', character_id: null, reply_to: 'q', text: 'Иди.', act: true})]});
    await settle();
    assert.equal(button(game.host, 'Подобрать действие'), undefined);
    game.handle.close();
});

test('the questions that count stand under the newest answer of a hero who is near', async () => {
    const data = state();
    data.menu.push({kind: 'choice', label: 'Спросить про лодку', npc_character_id: 'watchman', npc_title: 'Сторож', quote: {kind: 'talk', params: {}, selection_id: 'sel-boat', cost: 1}});
    const mine = extra => line('', 0, {mine: true, to: 'watchman', ...extra}), said = extra => line('', 0, {voice: 'hero', character_id: 'watchman', ...extra});
    const game = table({data, lines: [mine({id: 'q1', at: at(1), text: 'Эй'}), said({id: 'a1', at: at(2), reply_to: 'q1', text: 'Чего?'}), mine({id: 'q2', at: at(3), text: 'Лодка?'}), said({id: 'a2', at: at(4), reply_to: 'q2', text: 'Не знаю.'})]});
    await settle();
    assert.doesNotMatch(bubble(game.host, 'a1').textContent, /Расспросить/);
    await find(bubble(game.host, 'a2'), node => node.tagName === 'button' && /Расспросить по делу · 1 действие/.test(node.textContent)).click(); await settle();
    assert.match(game.host.textContent, /Спросить про лодку/);
    assert.ok(button(game.host, 'К месту'), 'the talk of the case has its own screen');
    game.handle.close();
});

test('an answer below other lines names its question; silence is told apart from words', async () => {
    const game = table({lines: [line('q', 1, {mine: true, to: 'priest', text: 'Где вы были?'}), line('x', 2, {character_id: 'maid', text: 'Тише!'}),
        line('a', 3, {voice: 'hero', character_id: 'priest', reply_to: 'q', state: 'silent', text: 'Пастор перебирает чётки.'})]});
    await settle();
    assert.match(bubble(game.host, 'a').textContent, /Тебе: «Где вы были\?»/);
    assert.ok(find(bubble(game.host, 'a'), node => /ncase-silent/.test(node.className)));
    game.handle.close();
});

test('own finds stand among the lines for this player only', async () => {
    const own = [{event_id: 'r', kind: 'action_result', window_idx: 5, at: at(5), payload: {body: {text: 'За книгами пусто.'}}}, {event_id: 'd', kind: 'afk_notice', window_idx: 5, at: at(6), payload: {window_idx: 4}}];
    const game = table({hook: url => url.includes('stream=self') ? {items: own, next_cursor: null} : undefined}); await settle();
    const node = find(game.host, item => item.className === 'ncase-own');
    assert.match(node.textContent, /Видишь только ты\s+За книгами пусто\./);
    assert.doesNotMatch(game.host.textContent, /прошло без тебя/);
    game.handle.close();
});

test('«Раньше» puts the older lines above, and the next reading keeps them', async () => {
    const game = table({lines: [line('n', 9, {text: 'Новое'})], older: true, archive: [line('o', 1, {text: 'Старое'})]}); await settle();
    await button(game.host, 'Раньше').click(); await settle();
    assert.ok(game.calls.some(call => call.url.endsWith('/talk?before=n')));
    game.room.lines.push(line('z', 10, {text: 'Свежее'})); await game.tick();
    const all = game.host.textContent;
    assert.ok(all.indexOf('Старое') > 0 && all.indexOf('Старое') < all.indexOf('Новое') && all.indexOf('Новое') < all.indexOf('Свежее'));
    assert.equal(button(game.host, 'Раньше'), undefined);
    game.handle.close();
});

test('«Назад» leads to the common room, and what was said meanwhile is counted on its tab', async () => {
    const stack = [];
    const nav = {push(entry) { if (!stack.some(item => item.id === entry.id)) stack.push(entry); }, pop(id) { const i = stack.findIndex(item => item.id === id); if (i >= 0) stack.splice(i); }};
    const game = table({options: {nav}}); await settle();
    await button(game.host, 'Место').click(); await settle();
    assert.equal(stack.at(-1).id, 'night-case-section');
    game.room.lines.push(line('k', 40, {character_id: 'maid', text: 'Идите сюда!'})); await game.tick();
    const tab = () => find(game.host, node => node.tagName === 'button' && /^Гостиная/.test(node.textContent) );
    assert.match(find(game.host, node => node.attrs?.['aria-label'] === 'Разделы дела').children[0].textContent, /1/);
    assert.ok(tab());
    stack.at(-1).onBack(); await settle();
    assert.match(game.host.textContent, /Идите сюда!/);
    game.handle.close();
});

test('who may not speak reads the room without a box', async () => {
    const data = state(); data.self.status = 'ghost'; data.menu = [];
    const game = table({data, lines: [line('k', 1, {character_id: 'maid', text: 'Бедный садовник.'})]});
    game.room.can_write = false; await settle();
    assert.match(game.host.textContent, /Бедный садовник\./);
    assert.equal(box(game.host), undefined);
    game.handle.close();
});

// A hero run by the game wants a word with this player (domain/night_case_heroes.py).
const called = (data, extra = {}) => { data.self.call = {character_id: 'watchman', option_id: 'ask_night', question: 'Что было ночью?', text: 'Зайди ко мне. Скажу про лишнюю тарелку.', location: 'garden', place: 'Зимний сад', at: at(12), state: 'open', ...extra}; return data; };
const asking = (npc, id) => ({kind: 'choice', label: 'Что было ночью?', npc_character_id: npc, npc_title: npc, quote: {kind: 'talk', params: {dialogue_id: npc, option_id: 'ask_night'}, selection_id: id, cost: 1}});

test('a hero of the game calls the player aside: a line of the room for his eyes, the way there, then the question itself', async () => {
    const intents = [], data = called(garden(state()));
    const game = table({data, lines: [line('early', 10, {voice: 'host', character_id: null, text: 'Доброе утро.'}), line('late', 14, {character_id: 'maid', text: 'Кто видел шарф?'})], hook: (url, init) => {
        if (url.endsWith('/intent')) { intents.push(init.body.selection_id); return {kind: 'proposal', proposal: {proposal_id: 'prop', selection_id: init.body.selection_id, cost: 1}}; }
    }});
    await settle();
    assert.match(stepLine(game), /Сторож зовёт тебя\. «Зайди ко мне\. Скажу про лишнюю тарелку\.»\s*Открыть/);
    const own = find(game.host, node => node.className === 'ncase-own');
    assert.match(own.textContent, /Видишь только ты[\s\S]*«Зайди ко мне\. Скажу про лишнюю тарелку\.»[\s\S]*Где: Зимний сад\. Ответ услышишь только ты/);
    const order = find(game.host, node => /ncase-feed/.test(node.className || '')).children.map(node => node === own ? 'call' : node.dataset?.line).filter(Boolean);
    assert.deepEqual(order, ['early', 'call', 'late'], 'it stands where it was said');
    await button(own, 'Что было ночью? идти: Зимний сад · 1 действие').click(); await settle();
    assert.deepEqual(intents, ['sel-garden']);
    game.handle.close();
    // Beside him: the same words lead to his question, not to the same question of somebody else.
    const near = called(garden(state())); near.self.location = 'garden'; near.menu.push(asking('priest', 'sel-priest'), asking('watchman', 'sel-watchman'));
    const beside = table({data: near, hook: (url, init) => {
        if (url.endsWith('/intent')) { intents.push(init.body.selection_id); return {kind: 'proposal', proposal: {proposal_id: 'prop', selection_id: init.body.selection_id, cost: 1}}; }
    }});
    await settle();
    await button(beside.host, 'Открыть').click(); await settle();
    await button(dialog(beside), 'Что было ночью? · 1 действие').click(); await settle();
    assert.equal(intents.at(-1), 'sel-watchman');
    beside.handle.close();
});

test('the errand goes before the call; a call that is answered or out of reach is not offered', async () => {
    const both = table({data: errand(called(garden(state())))}); await settle();
    assert.match(stepLine(both), /Твоё задание/);
    both.handle.close();
    const tired = called(garden(state())); tired.self.ap = 0;
    for (const data of [called(garden(state()), {state: 'heard'}), tired]) {
        const game = table({data}); await settle();
        assert.doesNotMatch(game.host.textContent, /зовёт|лишнюю тарелку/);
        game.handle.close();
    }
});

test('a find laid by a hero of the game: his words, no player beside his name', async () => {
    const data = state(), words = 'Вот, лежало за печкой.';
    data.public.board = [{id: 'b1', owner_account_id: 'hero:watchman', kind: 'proof', observation_id: 'key'}];
    data.hero_words = {b1: words};
    data.public.chronicle = [{event_id: 'p1', kind: 'board', window_idx: 5, payload: {board_id: 'b1'}}];
    const game = table({data, hook: url => url.includes('/history?') ? {items: url.includes('stream=public') ? [{event_id: 'p1', kind: 'board', window_idx: 5, at: at(9), payload: {board_id: 'b1'}}] : [], next_cursor: null} : undefined});
    await settle();
    const card = find(game.host, node => /ncase-pub$/.test(node.className || ''));
    assert.match(card.textContent, /Сторож[\s\S]*ведёт игра[\s\S]*показывает улику[\s\S]*Ключ от будки[\s\S]*«Вот, лежало за печкой\.»/);
    assert.match(card.attrs['aria-label'], /Сторож: Вот, лежало за печкой\./);
    await card.click(); await settle();
    assert.match(dialog(game).textContent, /Ключ от будки[\s\S]*Сторож[\s\S]*Сторож: «Вот, лежало за печкой\.»/);
    game.handle.close();
});
