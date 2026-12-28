// «Как играть» of «Ночной город» (owner, 2026-12-28): every chapter has its picture, «?» opens the chapter about the screen in view.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync, existsSync, statSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');
const {find, settle, controller, VIEWER} = require('./night_case_harness.cjs');

const CLIENT = join(__dirname, '../../web/mini_client');
const chapters = () => { const window = {}; runInNewContext(readFileSync(join(CLIENT, 'night-guide.js'), 'utf8'), {window, document: {}}); return window.NightGuide.CHAPTERS; };

test('every chapter is short, says something and has its picture', () => {
    const rows = chapters();
    assert.equal(new Set(rows.map(row => row.id)).size, rows.length);
    for (const row of rows) {
        assert.ok(row.points.length >= 3 && row.points.length <= 4, row.id);
        if (row.video) for (const file of ['guide.mp4', 'video.webp']) assert.ok(existsSync(join(CLIENT, 'guide', file)), file);
        else assert.ok(existsSync(join(CLIENT, 'guide', `${row.picture}.webp`)) && row.alt, row.id);
    }
    assert.ok(statSync(join(CLIENT, 'guide', 'guide.mp4')).size < 9 * 1024 * 1024, 'it is watched on a phone');
});

test('«?» opens the chapter about the screen the player is on', async () => {
    const opened = [], known = new Set(chapters().map(row => row.id));
    const data = {game_id: 'game', mode: 'night_case', server_now: '2026-11-20T10:00:00Z', runtime_status: 'running',
        public: {clock: {window_idx: 5, window_seq: 5, phase: 'investigation', timezone: 'UTC'}, locations: [{id: 'library', name: 'Библиотека', body: {text: ''}}],
            players: [{account_id: VIEWER, character_id: 'gardener', name: 'Гость', status: 'active'}], npcs: [], observations: [], board: [], looks: {}},
        self: {account_id: VIEWER, actor_seq: 0, status: 'active', location: 'library', character_id: 'gardener', ap: 3, role: {title: 'Садовник'}, observations: [], matches: {rooms: ['library'], here: []}}, menu: []};
    const game = controller(data, undefined, {page: {NightGuide: {open: chapter => opened.push(chapter), close() {}}}}); await settle();
    const press = async label => { await find(game.host, node => node.tagName === 'button' && node.textContent.trim() === label).click(); await settle(); };
    for (const label of ['Место', 'Досье', 'Улики']) { await press(label); await press('?'); }
    assert.deepEqual(opened, ['place', 'role', 'match']);
    assert.ok(opened.every(id => known.has(id)));
    game.handle.close();
});
