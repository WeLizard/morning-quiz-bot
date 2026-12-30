/* «Кто ведёт дело» of «Ночной город» (owner, 2026-12-30): the game itself, an AI host bought for one party with Telegram Stars, or an
   AI host on the key of any player. Rules and money are the server's (application/night_case_purchase.py, night_case_ai.py); here is only
   the choice. night-case-ui.js gives the controller its helpers through ``create``.

   The key of a player is kept on this very device, for this very account, and only when they ask for it. The server gets a copy for one
   party (docs/tasks/night_city/NIGHT_CASE_AI_ACCESS.md §4): the host answers the table while the phone of the owner sleeps. */
(root => {
'use strict';
const STORE = 'qw-night-key:v1:', POLL = 3000, INVOICE_LIFE = 15 * 60_000, OTHER = '…';
const states = {authored: 'сама игра', pending: 'сама игра, ждём ответа автора игры', fallback: 'сама игра (ИИ сейчас недоступен)'};
const reasons = {ai_disabled: 'ИИ выключен на сервере.', egress_disabled: 'Сервер сейчас не выходит в облако: свой ключ не подключить.',
    vault_unavailable: 'Сервер не может безопасно сохранить ключ.', no_presets: 'Администратор не открыл ни одного провайдера.'};
const refunds = {twice: 'за партию заплатили дважды', not_started: 'дело так и не началось', taken: 'в партии уже заработал другой ИИ-ведущий',
    unavailable: 'ведущий не смог подключиться', never_spoke: 'ведущий не дал ни одного ответа', cancelled: 'покупка отменена', operator: 'возврат от автора игры'};
const fields = {organization_id: 'Organization ID', project_id: 'Project ID', workspace_id: 'Workspace ID', folder_id: 'Идентификатор каталога (Folder ID)', scope: 'Scope'};
// Where a player takes the key: the names of the buttons as the sites had them on 2026-12-30.
const help = {
    cloudru: ['Открой console.cloud.ru, войди и пополни баланс.', 'AI Factory → Foundation Models → «API-ключи» → «Создать ключ».',
        'Скопируй Key Secret: его покажут один раз. Он открывает все нейросети из списка.'],
    yandex: ['Открой aistudio.yandex.ru, войди и привяжи карту.', 'Нажми «Создать API-ключ» справа вверху и скопируй секретный ключ: его покажут один раз.',
        'Идентификатор каталога начинается с b1g. Он виден в адресе страницы и в списке каталогов.'],
    deepseek: ['Открой platform.deepseek.com, войди и пополни баланс в разделе Top up.', 'API keys → Create new API key. Скопируй ключ: его покажут один раз.'],
};
const ASKED = 'Скучно что-то. Может, чаю?';   // the same words the operator's check asks every model (application/night_case_ai_probe.py)
const AUTHORED = {asked: ASKED, silent: 'На свои слова игра не отвечает. Она ведёт дело готовыми сценами:',
    answer: 'Третий день метель отрезает дом от дороги, телефон молчит, генератор работает через раз.'};

function create(ctx) {
    const {kit, el, put, p, button, panel, field, choose, arr, request, api} = ctx;
    let draft = {}, mode = null, presets = null, offers = null, editing = false, invoice = null, paying = false, giving = false, timer = null;
    const ai = () => ctx.ai();
    const line = () => ctx.on() && ai() ? p(`Ведущий: ${ai().status === 'ai' ? `ИИ${ai().model_label ? ' · ' + ai().model_label : ''}` : states[ai().status] || states.authored}.`) : null;
    const stars = count => `${count} ★`;

    /* ---- the key on this device ---- */
    const store = {
        name: () => STORE + ctx.viewer(),
        read() { try { const kept = JSON.parse(root.localStorage.getItem(this.name())); return kept?.secret && kept.settings?.preset && kept.settings?.model_id ? kept : null; } catch { return null; } },
        write(kept) { try { root.localStorage.setItem(this.name(), JSON.stringify(kept)); return true; } catch { return false; } },
        forget() { try { root.localStorage.removeItem(this.name()); } catch { /* nothing is kept where nothing can be kept */ } },
    };

    async function load(path, set) {
        set('loading');
        try { set(await request(path)); } catch (error) { set(null); ctx.fail(error); return; }
        ctx.render();
    }
    const catalog = () => { if (!presets) load('/api/night-case/ai/presets', value => { presets = value; }); return presets && presets !== 'loading' ? presets : null; };
    const sale = () => { if (!offers) load('/api/night-case/ai/offers', value => { offers = value || {items: [], terms: []}; }); return offers && offers !== 'loading' ? offers : null; };

    async function command(path, body, done) {
        try { await request(api(path), {method: 'POST', body}); if (done) ctx.say(done); }
        catch (error) { ctx.warn(error); }
        await ctx.reload(); ctx.render();
    }
    const fenced = extra => ({expected_epoch: Number(ai()?.epoch) || 0, client_request_id: ctx.id(), ...extra});

    /* ---- a purchase ---- */
    const live = () => ['paid', 'active'].includes(ai()?.purchase?.status) ? ai().purchase : null;
    async function buy(offer) {
        if (paying) return;
        paying = true;
        try {
            const made = await request(api('ai/purchase'), {method: 'POST', body: {offer_id: offer.id, stars: offer.stars}, timeout: 28000});   // Telegram makes the invoice, now and then slowly
            invoice = {link: made.link, title: offer.title, stars: offer.stars, offer: offer.id, game: ctx.game(), until: Date.now() + INVOICE_LIFE};
            const tg = ctx.telegram();
            if (tg?.openInvoice) {
                invoice.inside = true;
                tg.openInvoice(made.link, status => {
                    if (status === 'cancelled') invoice = null;
                    if (status === 'failed') { invoice = null; ctx.warn('Оплата не прошла. Звёзды не списаны, попробуй ещё раз.'); }
                    if (invoice) check(); else ctx.render();
                });
            }
            watch();
        } catch (error) {
            if (['price_changed', 'off_sale'].includes(error?.code)) offers = null;   // the list is read again with the new price
            ctx.warn(error); await ctx.reload();
        } finally { paying = false; ctx.render(); }
    }
    async function check() {
        if (!invoice || !ctx.live() || invoice.game !== ctx.game()) return true;
        await ctx.reload();
        if (!live()) return false;
        ctx.say(`Оплачено: ИИ-ведущий «${live().title}». ${ctx.lobby() ? 'Он включится сам, когда дело начнётся.' : 'Он подключится через несколько секунд.'}`);
        invoice = null; ctx.render(); return true;
    }
    // The payment ends in Telegram, not here: the party is asked until the bot has written it down.
    function watch() {
        clearTimeout(timer);
        timer = setTimeout(async () => {
            if (!invoice || !ctx.live()) return;
            if (Date.now() > invoice.until) { invoice = null; ctx.render(); return; }
            if (document.hidden || !await check()) watch();
        }, POLL);
    }
    function terms(rows) {
        const box = el('details', 'ncase-more'); put(box, el('summary', null, 'Условия покупки'), ...arr(rows).map(p)); return box;
    }
    function invoiceBox() {
        const go = el('a', 'qw-btn secondary', 'Открыть оплату в Telegram'); go.href = invoice.link; go.target = '_blank'; go.rel = 'noopener noreferrer';
        return [p(`Счёт на ${stars(invoice.stars)} готов. ${invoice.inside ? 'Жду ответа Telegram.' : 'Звёзды списывает Telegram. Когда вернёшься сюда, ведущий уже будет за столом.'}`),
            kit.row(button('Проверить оплату', async () => { if (!await check()) { ctx.say('Оплата пока не пришла.'); ctx.render(); } }), ...(invoice.inside ? [] : [go]))];
    }
    /* What was bought for this party and what became of the money. */
    function purchase() {
        const row = ai()?.purchase;
        if (!row) return [];
        if (row.status === 'refund_due' || row.status === 'refunded') return [p(`Звёзды за «${row.title}» ${row.status === 'refunded' ? 'возвращены' : 'возвращаются'}: ${refunds[row.reason] || 'возврат'}.`)];
        if (row.status === 'active') return [p(`«${row.title}» куплен до конца партии. Осталось ответов: ${row.answers_left}.`),
            ...(ai().status !== 'ai' ? [kit.row(button('Вернуть купленного ведущего', () => command('ai/purchase/resume', {expected_epoch: Number(ai().epoch) || 0}, 'Купленный ведущий снова ведёт дело.')))] : [])];
        if (!ctx.lobby()) return [p(`«${row.title}» оплачен. Он подключается, это займёт несколько секунд.`)];
        const back = !row.mine ? null : giving
            ? put(el('div', 'qw-danger-zone'), p(`Вернуть ${stars(row.stars)} и отменить покупку?`), kit.row(button('Оставить', () => { giving = false; ctx.render(); }),
                button('Отменить покупку', () => { giving = false; return command('ai/purchase/cancel', {}, 'Покупка отменена, звёзды вернутся в течение минуты.'); }, 'danger')))
            : put(el('div', 'qw-danger-zone'), button('Отменить покупку', () => { giving = true; ctx.render(); }, 'danger'));
        return [p(`«${row.title}» оплачен на всю партию. Он включится сам, когда дело начнётся.`), back];
    }

    /* ---- the choice ---- */
    function sample({asked, answer, silent}) {
        return put(el('figure', 'ncase-sample'), el('figcaption', null, 'Пример'), asked ? el('p', 'me', asked) : null, silent ? el('p', 'none', silent) : null, el('p', 'them', answer));
    }
    async function sendKey(settings, secret, keep) {
        try {
            await request(api('ai/byok'), {method: 'POST', body: fenced({settings, secret})});
            const kept = keep && store.write({settings, secret});
            ctx.say((ctx.lobby() ? 'Ключ подключён к этой партии: ИИ начнёт вместе с делом.' : 'Ключ подключён: новые сцены пишет ИИ.') + (kept ? ' На этом устройстве он сохранён.' : ''));
            editing = false; mode = 'byok';
        } catch (error) { ctx.warn(error); }
        await ctx.reload(); ctx.render();
    }
    // «GPT-6 Luna — Cloud.ru: 18 и 89 ₽ за миллион токенов, партия ≈40 ₽» is a line for the operator; a player needs the name and what a party costs.
    const nameOf = label => label.split(' — ')[0], priced = label => [nameOf(label), label.match(/партия ≈[\d ]+₽/)?.[0] || label.split(': ')[1]].filter(Boolean).join(', ');
    const modelName = (row, model) => nameOf(arr(row?.ready).find(item => item.settings.model_id === model)?.label || '') || model.replace(/^gpt:\/\/[^/]+\//, '');
    function keyForm() {
        const list = catalog();
        if (!list) return [p('Загружаем список провайдеров…')];
        if (!list.byok_ready) return [p(reasons[list.reason] || 'Свой ключ сейчас подключить нельзя.')];
        const items = arr(list.items), kept = store.read();
        const about = [p('Игра за это денег не берёт: за ответы платит владелец ключа своему провайдеру. ИИ пишет общие сцены для всех и личные только для владельца ключа.')];
        if (kept && !editing) {
            const row = items.find(item => item.id === kept.settings.preset);
            return [...about, p(`На этом устройстве сохранён ключ …${kept.secret.slice(-4)}: ${row?.title || kept.settings.preset}, ${modelName(row, kept.settings.model_id)}.`),
                kit.row(button('Другой ключ', () => { editing = true; ctx.render(); }), button('Подключить к партии', () => sendKey(kept.settings, kept.secret, true))),
                button('Забыть ключ на этом устройстве', () => { store.forget(); ctx.say('Ключ стёрт с этого устройства.'); ctx.render(); }, 'text')];
        }
        // A redraw must not empty a half-filled form: what is typed lives in ``draft`` until it is sent.
        const drafted = (item, name) => { if (draft[name] != null) item.input.value = draft[name]; for (const kind of ['input', 'change']) item.input.addEventListener(kind, () => { draft[name] = item.input.value; }); return item; };
        const preset = choose('Провайдер', items.map(row => ({id: row.id, label: row.title || row.id})), items.some(row => row.id === draft.preset) ? draft.preset : items[0]?.id);
        const box = el('div', 'ncase-key-fields'), form = {extra: {}};
        const fill = () => {
            const row = items.find(item => item.id === preset.input.value) || {};
            const ready = arr(row.ready), known = ready.length ? ready.map(item => ({id: item.settings.model_id, label: priced(item.label)})) : arr(row.models).map(name => ({id: name, label: name.replace('gpt://{folder_id}/', '')}));
            form.ready = ready;
            form.manual = row.manual_model_id ? drafted(field('Модель (ID у провайдера)'), 'manual') : null;
            form.model = known.length ? choose('Нейросеть', [...known, ...(form.manual ? [{id: OTHER, label: 'Другая модель'}] : [])]) : null;
            if (form.model && form.manual) {
                const other = () => { form.manual.node.hidden = form.model.input.value !== OTHER; };
                form.model.input.value = known.some(item => item.id === draft.model) || draft.model === OTHER ? draft.model : known[0].id; other();
                form.model.input.addEventListener('change', () => { draft.model = form.model.input.value; other(); });
            }
            form.extra = {};
            for (const name of [...arr(row.required_fields), ...arr(row.optional_fields)]) form.extra[name] = drafted(field(fields[name] || name), 'extra:' + name);
            const steps = help[row.id] ? put(el('details', 'ncase-more'), el('summary', null, 'Где взять ключ'), put(el('ol'), ...help[row.id].map(step => el('li', null, step)))) : null;
            box.replaceChildren(...[form.model?.node, form.manual?.node, ...Object.values(form.extra).map(item => item.node), steps].filter(Boolean));
        };
        preset.input.addEventListener('change', () => { draft = {preset: preset.input.value, secret: draft.secret, forget: draft.forget}; fill(); }); fill();
        const secret = drafted(field('Ключ API'), 'secret');
        Object.assign(secret.input, {type: 'password', autocomplete: 'new-password', spellcheck: false, maxLength: 8192});
        secret.input.setAttribute('data-lpignore', 'true'); secret.input.setAttribute('data-1p-ignore', '');
        const keep = el('input'); keep.type = 'checkbox'; keep.checked = !draft.forget; keep.addEventListener('change', () => { draft.forget = !keep.checked; });
        const send = () => {
            const model = (form.model && form.model.input.value !== OTHER ? form.model.input.value : form.manual?.input.value || '').trim(), key = secret.input.value.trim();
            if (!model || !key) { ctx.warn('Нужны нейросеть и ключ.'); ctx.render(); return; }
            const settings = {...form.ready.find(item => item.settings.model_id === model)?.settings, preset: preset.input.value, model_id: model}, project = {};
            for (const [name, item] of Object.entries(form.extra)) if (item.input.value.trim()) project[name] = item.input.value.trim();
            if (Object.keys(project).length) settings.project_fields = project;
            secret.input.value = ''; draft = {preset: draft.preset, model: draft.model};   // the form keeps no key; what is remembered lies in the store of this device
            return sendKey(settings, key, keep.checked);
        };
        return [...about, preset.node, box, secret.node, put(el('label', 'ncase-keep'), keep, el('span', null, 'Запомнить ключ на этом устройстве')),
            p('Другие игроки ключ не увидят. Сервер держит его зашифрованным, пока идёт партия, и потом стирает.'),
            kit.row(...(editing ? [button('Отмена', () => { editing = false; ctx.render(); })] : []), button('Подключить ключ', send))];
    }
    function details(row) {
        const state = ai(), lobby = ctx.lobby();
        if (row.id === 'authored') return [p('Сцены, улики и ответы написаны заранее. Разговора своими словами нет: герои отвечают, когда ты выбираешь действие.'), sample(AUTHORED),
            !lobby && state.can_configure && !state.host_ready && offers?.items && !offers.items.length && state.status !== 'pending'
                ? kit.row(button('Попросить автора игры включить ИИ', () => command('ai/request', fenced(), 'Запрос отправлен автору игры.'))) : null];
        if (row.id === 'admin') return [p('Сцены и ответы жителей пересказывает ИИ. Сюжет, улики и правила те же: ИИ получает только то, что уже случилось в деле, и ничего не решает. Если он не ответит, покажем авторский текст.'),
            lobby ? null : kit.row(button('Включить ИИ-ведущего', () => command('ai/request', fenced(), 'ИИ-ведущий включён.')))];
        if (row.id === 'byok') return lobby && state.staged_credential_id && !editing
            ? [p(`Ключ подключён к этой партии${ctx.until(state.expires_at)}. Если не начать дело до этого времени, подключи его снова.`), kit.row(button('Заменить ключ', () => { editing = true; ctx.render(); }))]
            : keyForm();
        const offer = row.offer;
        return [offer.about ? p(offer.about) : null, offer.sample ? sample(offer.sample) : null,
            p(`Платит один, ведущий работает для всего стола до конца партии: до ${offer.answers} ответов. Дело не началось или ведущий промолчал — звёзды вернутся.`),
            ...(invoice?.offer === offer.id ? invoiceBox() : [kit.row(button(`Купить за ${stars(offer.stars)}`, () => buy(offer))), el('p', 'nc-note ncase-fine', 'Нажимая «Купить», ты принимаешь условия покупки.')]),
            terms(offers.terms)];
    }
    const chosen = () => mode || (ai()?.staged_credential_id ? 'byok' : 'authored');
    function picker() {
        const shop = sale(), state = ai();
        const rows = [{id: 'authored', title: 'Ведёт игра', price: 'бесплатно'}, ...(state.host_ready && state.can_configure ? [{id: 'admin', title: 'ИИ-ведущий от автора игры', price: 'бесплатно'}] : []),
            ...arr(shop?.items).map(offer => ({id: 'offer:' + offer.id, title: offer.title, price: stars(offer.stars), offer})), {id: 'byok', title: 'Свой ключ нейросети', price: 'бесплатно'}];
        const current = rows.some(row => row.id === chosen()) ? chosen() : 'authored';
        const group = put(el('div', 'ncase-leads'), ...rows.map(row => {
            const on = row.id === current, control = put(el('button', 'ncase-lead'), el('b', null, row.title), el('span', null, row.price)); control.type = 'button';
            control.setAttribute('aria-pressed', String(on));
            control.addEventListener('click', () => { mode = row.id; editing = false; ctx.render(); });
            return on ? put(el('section', 'ncase-lead-open'), control, put(el('div', 'ncase-lead-more'), ...details(row))) : control;
        }));
        group.setAttribute('role', 'group'); group.setAttribute('aria-label', 'Кто ведёт дело');
        return group;
    }

    /* The lobby: the owner of the company chooses, the others learn what they may do later. */
    function lobby() {
        const state = ai();
        if (!ctx.on() || !state) return null;
        if (!state.can_configure) return panel('Кто ведёт дело', p('До начала ведущего выбирает хозяин компании. Когда дело пойдёт, свой ключ сможет подключить любой игрок: ⚙ → «Кто ведёт дело».'));
        return panel('Кто ведёт дело', ...purchase(), live() ? null : picker());
    }
    /* The running party: who tells it now and what this player may change. */
    function tab() {
        const state = ai();
        if (!state) return [panel('Кто ведёт дело', p('Статус ведущего пока не загружен.'), kit.row(button('Обновить', async () => { await ctx.reload(); ctx.render(); })))];
        const works = state.status === 'ai', may = state.can_configure || state.can_bring_key;
        const off = state.own_key || works && state.can_configure
            ? put(el('div', 'qw-danger-zone'), button(state.own_key ? 'Забрать свой ключ' : 'Пусть ведёт игра', () => command('ai/off', fenced(), state.own_key ? 'Ключ отключён и стёрт с сервера. Дело ведёт игра.' : 'Дело ведёт игра.'), 'danger')) : null;
        return [panel('Кто ведёт дело', line(),
            state.status === 'pending' && state.expires_at ? p(`Запрос ждёт решения до ${new Date(state.expires_at).toLocaleString('ru-RU')}. Играть можно уже сейчас.`) : null,
            state.own_key ? p(works ? 'Работает твой ключ. Личные сцены других игроков пишет игра.' : 'Твой ключ сейчас не отвечает. Проверь его и баланс у провайдера, потом подключи снова.') : null,
            ...purchase(), !works && may && !live() ? picker() : null, off)];
    }
    function startParams() {
        const state = ai();
        if (!ctx.on() || !state?.can_configure) return {};
        const pick = live() ? 'bought' : chosen(), key = state.staged_credential_id || null;
        if (pick.startsWith('offer:')) return {error: 'Сначала оплати ведущего или выбери «Ведёт игра».'};
        if (pick === 'byok' && !key) return {error: 'Сначала подключи свой ключ или выбери «Ведёт игра».'};
        return {ai: {mode: pick, expected_epoch: Number(state.epoch) || 0, staged_credential_id: pick === 'byok' ? key : null}};
    }
    function reset() { draft = {}; mode = presets = offers = invoice = null; editing = paying = giving = false; clearTimeout(timer); }
    const reachable = () => Boolean(ai() && (ai().can_configure || ai().can_bring_key || ai().purchase));
    return {line, lobby, tab, startParams, reset, reachable};
}
const api = {create, STORE};
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (root) root.NightHost = api;
})(typeof window !== 'undefined' ? window : globalThis);
