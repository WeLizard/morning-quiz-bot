const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');

const root = join(__dirname, '../../minigames/alchemia-1.0');
const DATA = JSON.parse(readFileSync(join(root, 'data.json'), 'utf8'));
const game = readFileSync(join(root, 'game.js'), 'utf8');
const journey = readFileSync(join(root, 'journey.js'), 'utf8');
const revision = 'a'.repeat(64);
const first = DATA.campaigns[0], stage = first.stages[0];
const json = value => JSON.parse(JSON.stringify(value));

function engine() {
    const rendered = [], notices = [], nodes = new Map();
    const env = {
        DATA, E: new Map(DATA.elements.map(e => [e.id, e])), R: new Map(DATA.recipes.map(r => [r.key, r])),
        W: new Map(DATA.worlds.map(w => [w.id, w])), BASE: ['water', 'earth', 'fire', 'air'],
        CATALOG_REVISION: revision, MAX_TOKENS: 36, HISTORY_LIMIT: 160,
        matchMedia: () => ({matches: false}), uid: () => 'token',
        clamp: (n, a, b) => Math.max(a, Math.min(Math.max(a, b), n)),
        finite: (n, fallback = 0) => typeof n === 'number' && Number.isFinite(n) ? n : fallback,
        pairKey: (a, b) => [a, b].sort().join('+'),
        window: {}, document: {}, listen() {}, persist() {}, updateAchievements() {}, renderAll() {}, playSound() {},
        newThisSession: new Set(), modalPage: null, modalContext: null,
        hint: null, showHint() {}, currentChapter: () => DATA.chapters[0],
        serverJourney: {status: 'connecting', claims: [], points: 0, verifiedDiscovered: [], verifiedCrafted: []},
        $: id => { if (!nodes.has(id)) nodes.set(id, {}); return nodes.get(id); },
        icon: id => id, art: id => id, name: id => id, escapeHTML: value => value,
        openModal: (...args) => rendered.push(args), showToast: (...args) => notices.push(args),
    };
    runInNewContext(game.slice(game.indexOf('function freshState()'), game.indexOf('let storageOK=')), env);
    env.state = env.freshState();
    env.found = new Set(DATA.elements.map(e => e.id));
    env.knownRecipes = new Set(DATA.recipes.map(r => r.key));
    runInNewContext(journey, env);
    runInNewContext(game.slice(game.indexOf('function findHint(target='), game.indexOf('function showHint(')), env);
    runInNewContext(game.slice(game.indexOf('function applyRemoteState(remote)'), game.indexOf('Object.defineProperty(window,\'Alchemia\'')), env);
    return {env, rendered, notices};
}

test('старые локальные печати не засчитываются, а старые открытия засчитываются', () => {
    const {env} = engine();
    env.state = env.cleanSave({format: 'alchemia', version: 2,
        discovered: DATA.elements.map(e => e.id), recipeKeys: DATA.recipes.map(r => r.key),
        claims: first.stages.map(s => s.id)});
    assert.deepEqual(json(env.state.claims), first.stages.map(s => s.id));
    assert.equal(env.campaignCurrent(first).id, stage.id);
    assert.equal(env.stageEligible(stage), false);
    assert.equal(env.rewardPoints(), 0);
    env.serverJourney.status = 'ready';
    assert.equal(env.stageEligible(stage), true, 'открытое когда угодно считается для этапа');
    assert.deepEqual(json(env.journeyClaims()), [], 'локальная печать сервером не считается');
});

test('сохранение только серверных печатей проходит cleanSave без локальных рецептов', () => {
    const {env} = engine();
    const loaded = env.cleanSave({format: 'alchemia', version: 2, discovered: [], claims: [],
        serverClaims: [stage.id], expeditionPoints: stage.reward.points, catalogRevision: revision});
    assert.deepEqual(json(loaded.serverClaims), [stage.id]);
    assert.equal(loaded.expeditionPoints, stage.reward.points);
    env.state = loaded;
    assert.deepEqual(json(env.journeyClaims()), [], 'импортированный cache не становится live подтверждением');
});

test('claims-only ответ обновляет живую игру и сохраняет локальные старые печати', () => {
    const {env} = engine();
    env.state.claims = [first.stages[1].id];
    const result = env.applyRemoteState({claims: [stage.id], expedition_points: stage.reward.points,
        catalog_revision: revision, verified_discovered: [], verified_crafted: [], claim_receipts: []});
    assert.equal(result.accepted, true);
    assert.equal(result.claimsChanged, true);
    assert.deepEqual(json(env.journeyClaims()), [stage.id]);
    assert.deepEqual(json(env.state.claims), [first.stages[1].id]);
    assert.equal(env.rewardPoints(), stage.reward.points);
    assert.equal(env.campaignCurrent(first).id, first.stages[1].id);
});

test('запоздалый sync не отзывает печать из более нового claim ответа', () => {
    const {env} = engine();
    env.applyRemoteState({claims: [stage.id], expedition_points: stage.reward.points,
        catalog_revision: revision, verified_discovered: stage.goals, verified_crafted: []});
    env.applyRemoteState({claims: [], expedition_points: 0, catalog_revision: revision,
        verified_discovered: [], verified_crafted: []});
    assert.deepEqual(json(env.journeyClaims()), [stage.id]);
    assert.equal(env.rewardPoints(), stage.reward.points);
    assert.deepEqual(json(env.serverJourney.verifiedDiscovered), stage.goals);
});

test('локальная автономная игра продолжает получать локальные печати', async () => {
    const {env, rendered} = engine();
    env.serverJourney.status = 'local';
    await env.claimStage(stage.id);
    assert.deepEqual(json(env.state.claims), [stage.id]);
    assert.equal(env.rewardPoints(), stage.reward.points);
    assert.equal(rendered.at(-1)[1], 'Локальная печать получена');
});

test('offline или 401 claim не рисует печать и очки', async () => {
    const {env, rendered, notices} = engine();
    env.serverJourney.status = 'ready';
    env.serverJourney.verifiedDiscovered = DATA.elements.map(e => e.id);
    env.serverJourney.verifiedCrafted = DATA.recipes.map(r => r.key);
    env.window.MQBAlchemySync = {hasPendingClaim: () => false, claimStage: async () => ({ok: false, message: 'Сессия истекла'})};
    await env.claimStage(stage.id);
    assert.deepEqual(json(env.state.claims), []);
    assert.deepEqual(json(env.journeyClaims()), []);
    assert.equal(env.rewardPoints(), 0);
    assert.equal(rendered.length, 0);
    assert.equal(notices.at(-1)[0], 'Печать не подтверждена');
});

test('серверный успех отображает награду из ответа и не добавляет локальную печать', async () => {
    const {env, rendered} = engine();
    env.serverJourney.status = 'ready';
    env.serverJourney.verifiedDiscovered = DATA.elements.map(e => e.id);
    env.serverJourney.verifiedCrafted = DATA.recipes.map(r => r.key);
    env.window.MQBAlchemySync = {hasPendingClaim: () => false, claimStage: async () => {
        env.applyRemoteState({claims: [stage.id], expedition_points: stage.reward.points,
            catalog_revision: revision, verified_discovered: stage.goals, verified_crafted: []});
        return {ok: true, data: {awarded_expedition_points: 0}};
    }};
    await env.claimStage(stage.id);
    assert.deepEqual(json(env.state.claims), []);
    assert.equal(rendered.at(-1)[1], 'Печать подтверждена сервером');
    assert.match(rendered.at(-1)[2], /\+0 очков/, 'повтор не изображает новую награду из локального каталога');
});

test('несовпадение revision блокирует новое начисление', () => {
    const {env} = engine();
    env.applyRemoteState({claims: [], expedition_points: 0, catalog_revision: 'b'.repeat(64),
        verified_discovered: DATA.elements.map(e => e.id), verified_crafted: DATA.recipes.map(r => r.key)});
    assert.equal(env.serverJourney.status, 'catalog-mismatch');
    assert.equal(env.stageEligible(stage), false);
});

test('смена профиля инвалидирует все live печати и ингредиенты прежнего аккаунта', () => {
    const {env} = engine();
    env.applyRemoteState({claims: [stage.id], expedition_points: stage.reward.points, catalog_revision: revision,
        verified_discovered: stage.goals, verified_crafted: ['fire+water']});
    env.setServerStatus('profile-changed');
    assert.deepEqual(json(env.journeyClaims()), []);
    assert.deepEqual(json(env.serverJourney.verifiedDiscovered), []);
    assert.deepEqual(json(env.serverJourney.verifiedCrafted), []);
    assert.equal(env.rewardPoints(), 0);
    assert.equal(env.stageEligible(stage), false);
    assert.deepEqual(json(env.state.serverClaims), [stage.id], 'локальный cache прежнего аккаунта не стирается');
});

test('подсказка этапа строит путь от всей коллекции, а не только от подтверждённой сервером', () => {
    const {env} = engine();
    env.serverJourney.status = 'ready';
    env.serverJourney.verifiedDiscovered = [...env.BASE];
    env.found = new Set([...env.BASE, 'steam']);
    env.knownRecipes = new Set(['fire+water']);
    env.investigateCampaign(first.id);
    const target = env.stageTarget(stage);
    assert.ok(target && !env.found.has(target));
    assert.ok(env.hint, 'для недостающей цели есть подсказка');
    assert.ok(env.found.has(env.hint.recipe.a) && env.found.has(env.hint.recipe.b), 'из уже открытого');
});

const dyers = DATA.campaigns.find(c => c.id === 'paths_camp_dyers');
const glasshouse = DATA.campaigns.find(c => c.id === 'paths_camp_glasshouse');
const riddleAnswers = dyers.stages.flatMap(s => s.riddle);
const allRiddleAnswers = DATA.campaigns.flatMap(c => c.stages.flatMap(s => s.riddle || []));

test('записки красильщика и оранжерейщика: у каждой загадки есть стих и рецепт ответа, подсказок нет', () => {
    assert.deepEqual(riddleAnswers, ['mordant', 'indigo', 'madder', 'saffron']);
    assert.deepEqual(glasshouse.stages.flatMap(s => s.riddle), ['double_glazing', 'hotbed', 'heat_stone', 'winter_dome'],
        'листы чертежа купола: ферма ждёт именно эти этапы (qw_farm/winter_dome.py)');
    assert.deepEqual(glasshouse.stages.map(s => s.id), ['glasshouse_1', 'glasshouse_2', 'glasshouse_3', 'glasshouse_4']);
    for (const s of [...dyers.stages, ...glasshouse.stages]) {
        assert.equal(s.brief.split('\n').length, 4, `${s.id}: стих в четыре строки`);
        assert.equal(s.clue, undefined, `${s.id}: без подсказки`);
        assert.ok(s.brief.split('\n').every(line => line.length <= 38), `${s.id}: строки влезают в телефон`);
        for (const id of s.riddle) {
            assert.ok(s.goals.includes(id) && s.craft.includes(id), `${s.id}: ответ ${id} — цель и эксперимент`);
            assert.ok(DATA.recipes.some(r => r.result === id), `${id}: есть рецепт`);
        }
    }
});

test('записки красильщика: неразгаданный ответ не виден ни в текущем, ни в следующих этапах', () => {
    const {env, rendered} = engine();
    env.found = new Set(DATA.elements.map(e => e.id).filter(id => !riddleAnswers.includes(id)));
    env.serverJourney.verifiedDiscovered = [...env.found];
    env.showCampaignDetail(dyers);
    const html = rendered.at(-1)[2];
    for (const id of riddleAnswers) assert.ok(!html.includes(`data-goal="${id}"`), `${id} спрятан`);
    assert.ok(html.includes('stage-goal riddle'));
    assert.ok(html.includes('class="riddle-verse"'));
    assert.ok(html.includes('получить разгадку'));
    assert.ok(!html.includes('«mordant»'));
    assert.ok(!html.includes('Подсказка к этапу'), 'у загадки нет кнопки подсказки');
    env.found.add('mordant');
    env.serverJourney.verifiedDiscovered = [...env.found];
    env.showCampaignDetail(dyers);
    assert.ok(rendered.at(-1)[2].includes('data-goal="mordant"'), 'разгаданный ответ показывается как обычная цель');
});

function riddleEngine(left) {
    const made = engine(), confirms = [];
    made.env.requestConfirm = (...args) => confirms.push(args);
    runInNewContext(game.slice(game.indexOf('function showKeyHint('), game.indexOf('function loadPair(')), made.env);
    made.env.serverJourney.status = 'ready';
    made.env.serverJourney.verifiedDiscovered = [...made.env.BASE];
    made.env.serverJourney.keys = {left, limit: 3, renewsAt: '2026-12-14T00:00:00+03:00'};
    made.env.found = new Set([...made.env.BASE, 'fabric', 'acid', 'clay']);
    return {...made, confirms};
}

test('записки красильщика: бесплатная подсказка не раскрывает ответ, без ключей — только срок обновления', () => {
    const {env, notices, confirms} = riddleEngine(0);
    env.investigateCampaign(dyers.id);
    assert.equal(env.hint, null, 'рецепт ответа не подсказан');
    assert.equal(confirms.length, 0);
    assert.equal(notices.at(-1)[0], 'Ключи этой недели кончились');
    assert.match(notices.at(-1)[1], /не копятся/);
});

test('ключ к записке: спрашивает подтверждение, а подсказка не показывает ответ последнего шага', async () => {
    const {env, rendered, confirms} = riddleEngine(2);
    env.investigateCampaign(dyers.id);
    assert.equal(confirms.length, 1, 'ключ тратится только после подтверждения');
    assert.match(confirms[0][1], /осталось 2 из 3/);
    assert.ok(!confirms[0][1].includes('Протрава'));
    const last = DATA.recipes.find(r => r.result === 'mordant');
    env.window.MQBAlchemySync = {riddleKey: async id => ({ok: true, data: {stage_id: id, final: true,
        recipe: {key: last.key, a: last.a, b: last.b}}})};
    rendered.length = 0;
    await confirms[0][3]();
    assert.equal(env.hint.key, true);
    env.showKeyHint();
    const html = rendered.at(-1)[2];
    assert.ok(html.includes(last.a) && html.includes(last.b), 'оба ингредиента видны');
    assert.ok(!html.includes('mordant'), 'ответ записки не назван');
    assert.ok(!html.includes('hint-next'), 'последний шаг нельзя раскрыть до результата');
    env.window.MQBAlchemySync = {riddleKey: async () => ({ok: false, message: 'Ключи этой недели кончились'})};
    env.hint = null;
    await env.useRiddleKey(dyers.stages[0]);
    assert.equal(env.hint, null);
});

test('ключ открывает только текущую записку и только онлайн', () => {
    const {env, notices, confirms} = riddleEngine(3);
    env.offerRiddleKey(dyers.stages[2]);
    assert.equal(notices.at(-1)[0], 'Сначала прошлые записки');
    env.serverJourney.status = 'offline';
    env.offerRiddleKey(dyers.stages[0]);
    assert.equal(notices.at(-1)[0], 'Ключи работают онлайн');
    assert.equal(confirms.length, 0);
});

test('серверный счётчик ключей приходит в живое состояние', () => {
    const {env} = engine();
    env.applyRemoteState({claims: [], expedition_points: 0, catalog_revision: revision,
        verified_discovered: [], verified_crafted: [],
        riddle_keys: {left: 1, limit: 3, renews_at: '2026-12-14T00:00:00+03:00'}});
    assert.deepEqual(json(env.serverJourney.keys), {left: 1, limit: 3, renewsAt: '2026-12-14T00:00:00+03:00'});
});

test('случайная подсказка лаборатории не выдаёт ответы загадок', () => {
    const {env} = engine();
    env.found = new Set(DATA.elements.map(e => e.id).filter(id => !allRiddleAnswers.includes(id)));
    for (let i = 0; i < 20; i++) {
        const info = env.findHint(null, env.found, env.knownRecipes);
        assert.ok(!info || !allRiddleAnswers.includes(info.target));
    }
});
