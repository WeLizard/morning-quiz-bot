// Admin section "Ведущий «Ночного города»": narrator profiles, their sale to players, incoming requests, active bindings.
// The provider key is write-only: it lives in a password input until submit and is never read back.
// Every server value is inserted with textContent.
(() => {
    const BASE = '/api/admin/night-case/ai';
    const ERRORS = {
        invalid_config: 'Проверь поля профиля: модель, адаптер, ключ и поля проекта.',
        stale_revision: 'Профиль уже изменили в другой вкладке. Обнови список.',
        stale_epoch: 'Состояние партии изменилось. Обнови список.',
        request_stale: 'Запрос уже решён или истёк.',
        profile_disabled: 'Профиль выключен — сначала включи его.',
        credential_unavailable: 'Ключ профиля недоступен. Сохрани новый ключ.',
        idempotency_conflict: 'Повтор с другими данными. Обнови страницу.',
        ai_unavailable: 'Сервис ведущего сейчас недоступен (ключи шифрования не настроены?).',
        not_found: 'Не найдено.', forbidden: 'Нет доступа.', rate_limited: 'Слишком часто. Подожди.',
        unsupported_preset: 'Этот провайдер не разрешён оператором.',
        unsupported_model_contract: 'Модель не разрешена для этого провайдера.',
    };
    const REQUEST = {pending: 'ждёт решения', approved: 'одобрен', denied: 'отказ', expired: 'истёк', cancelled: 'отменён', superseded: 'заменён'};
    const BINDING = {active: 'активна', revoked: 'отозвана', expired: 'истекла', closed: 'закрыта', superseded: 'заменена'};
    const PURCHASE = {paid: 'оплачено, ждёт начала дела', active: 'ведёт дело', done: 'дело закончено', refund_due: 'звёзды возвращаются', refunded: 'звёзды возвращены'};
    const MODES = {byok: 'свой ключ игрока', admin: 'твой профиль, бесплатно', bought: 'куплен игроком'};
    const REFUND = {twice: 'за партию заплатили дважды', not_started: 'дело не началось', taken: 'в партии уже работал другой ИИ', unavailable: 'ведущий не подключился',
        never_spoke: 'ни одного ответа', cancelled: 'отменил игрок', operator: 'вернул ты'};
    // Roughly, on 2026-12-30: Telegram pays the author about 1.09 ₽ for a star; a player pays from 1.6 ₽ (Fragment, large packs) to 2.3 ₽ (small packs in the app).
    const STAR = {author: 1.09, player: [1.6, 2.3]};
    const ANSWERS = {min: 50, max: 1200};
    const FIELD = {organization_id: 'Organization ID', project_id: 'Project ID', workspace_id: 'Workspace ID', folder_id: 'ID каталога (Folder ID)', scope: 'Scope'};
    // Why a trial answer would not be shown in a party; the key is the server code or the HTTP status of the provider.
    const TRIAL = {
        402: 'На счёте провайдера нет денег.', 401: 'Ключ не подошёл.',
        403: 'Провайдер закрыл доступ: ключу не хватает прав, или серверам из нашей страны он отказывает с любым ключом.',
        400: 'Провайдер не принял запрос к этой модели.', 404: 'Модель или поставщик сейчас недоступны.', 429: 'Провайдер просит подождать.',
        timeout: 'Не ответила за 12 секунд.', invented: 'Есть имя, число или час, которых нет в деле, либо чужие буквы.',
        reply: 'Такую реплику игра не покажет: чужие буквы, имя, число или час не из дела, признание или слова о нейросети.',
        contract: 'Ответ не по форме.', not_json: 'Ответ не по форме.', markup: 'В тексте разметка или ссылка.',
        characters: 'В тексте недопустимые символы.', disabled: 'Выход в облако запрещён на этом сервере.',
        unsupported_preset: 'Этого провайдера проверить нельзя.', invalid_response: 'Провайдер прислал ошибку вместо ответа.',
    };
    const NO_RIGHTS = {yandex: 'Ключ принят, но прав на модель нет: сервисному аккаунту нужна роль ai.languageModels.user.'};
    const HINT = {folder_id: 'В AI Studio наведи на название каталога вверху экрана и нажми значок рядом: ID скопируется. Ключ должен быть из этого же каталога.'};
    // A Yandex model address begins with the customer's folder; the ready list has a placeholder there.
    const FOLDER = /^gpt:\/\/([^/]+)\//;
    const listed = (model) => (model || '').replace(FOLDER, 'gpt://{folder_id}/');
    const shortName = (row) => row.label.split(' — ')[0];
    const maker = (row) => (row.label.split(' — ')[1] || row.settings.preset).split(':')[0];
    const state = {catalog: null, profiles: [], offers: [], editing: null};

    const el = (tag, text, className) => {
        const node = document.createElement(tag);
        if (text !== undefined && text !== null) node.textContent = text;
        if (className) node.className = className;
        return node;
    };
    const when = (iso) => iso ? new Date(iso).toLocaleString('ru-RU') : '—';
    const requestId = () => crypto.randomUUID().replaceAll('-', '');
    async function api(path, body) {
        const options = body === undefined ? {cache: 'no-store'} : {method: 'POST', cache: 'no-store',
            headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)};
        const response = await fetch(BASE + path, options);
        let data = null;
        try { data = await response.json(); } catch (_) { /* empty body */ }
        if (!response.ok) throw new Error((data && ERRORS[data.code]) || (data && data.detail) || `Ошибка ${response.status}`);
        return data;
    }
    const button = (label, kind, onClick) => {
        const node = el('button', label, `btn ${kind}`);
        node.type = 'button';
        node.addEventListener('click', async () => {
            node.disabled = true;
            try { await onClick(); } catch (error) { say(error.message, true); } finally { node.disabled = false; }
        });
        return node;
    };
    function say(text, error = false) {
        const box = document.getElementById('nightAiMessage');
        if (!box) return;
        box.replaceChildren(text ? el('p', text, error ? 'night-ai-error' : 'night-ai-note') : '');
        if (text) box.setAttribute('role', error ? 'alert' : 'status');
    }
    function table(headers, rows) {
        if (!rows.length) return el('p', 'Пока пусто.', 'night-ai-note');
        const wrap = el('div', undefined, 'night-ai-table');
        const node = el('table', undefined, 'data-table');
        const head = el('tr');
        headers.forEach((name) => head.append(el('th', name)));
        // On a phone a row turns into a card, and each value keeps its column's name.
        rows.forEach((row) => [...row.children].forEach((cell, index) => { if (headers[index]) cell.dataset.label = headers[index]; }));
        node.append(head, ...rows);
        wrap.append(node);
        return wrap;
    }
    const cells = (values) => {
        const row = el('tr');
        for (const value of values) {
            const cell = el('td');
            if (value instanceof Node) cell.append(value); else cell.textContent = value ?? '—';
            row.append(cell);
        }
        return row;
    };
    const actions = (...nodes) => { const box = el('div', undefined, 'night-ai-actions'); box.append(...nodes); return box; };

    function field(label, control, hint) {
        const group = el('label', undefined, 'form-group');
        group.append(el('span', label, 'form-label'), control);
        if (hint) group.append(el('span', hint, 'form-hint'));
        return group;
    }
    function select(options, value) {
        const node = el('select', undefined, 'form-select');
        for (const [key, label] of options) {
            const option = el('option', label);
            option.value = key;
            node.append(option);
        }
        if (value !== undefined) node.value = value;
        return node;
    }
    const area = (value = '', limit = 900) => {
        const node = el('textarea', undefined, 'form-input');
        node.rows = 3;
        node.maxLength = limit;
        node.value = value;
        return node;
    };
    const input = (value = '', type = 'text') => {
        const node = el('input', undefined, 'form-input');
        node.type = type;
        node.value = value;
        return node;
    };

    function profileForm(box) {
        const catalog = state.catalog;
        const editing = state.editing;
        const form = el('form', undefined, 'card night-ai-form');
        form.noValidate = true;
        form.append(el('h3', editing ? `Профиль «${editing.label}» — новая ревизия` : 'Новый профиль ведущего'));
        const label = input(editing ? editing.label : '');
        label.maxLength = 80;
        label.required = true;
        const presets = catalog.presets.map((row) => [row.id, row.local ? `${row.id} (локальный)` : row.id]);
        const preset = select(presets, editing ? editing.preset : presets[0]?.[0]);
        const policy = el('select', undefined, 'form-select');
        const adapter = el('select', undefined, 'form-select');
        const auth = el('select', undefined, 'form-select');
        // A ready model fills everything but the key; the rest of the form is for a model nobody has described yet.
        const ready = catalog.ready_models || [];
        const same = (row) => editing && row.settings.preset === editing.preset && row.settings.model_id === listed(editing.model_id);
        // One key of Cloud.ru opens every model of its list: the owner types it once and gets a profile for each.
        const alike = (row) => ready.filter((item) => item.settings.preset === row.settings.preset);
        const whole = editing ? [] : ready.filter((row, index) => alike(row).length > 2 && alike(row)[0] === row).map((row) => [`all:${ready.indexOf(row)}`,
            `Все нейросети ${maker(row)} одним ключом: ${alike(row).length}`]);
        const choice = select([...whole, ...ready.map((row, index) => [String(index), row.label]), ['', 'Настроить вручную']],
            editing?.available ? String(ready.findIndex(same)).replace('-1', '') : whole[0]?.[0] || (ready.length ? '0' : ''));
        const many = () => choice.value.startsWith('all:') ? alike(ready[Number(choice.value.slice(4))]) : null;
        const picked = () => many()?.[0] || (choice.value === '' ? null : ready[Number(choice.value)]);
        const asked = el('div', undefined, 'night-ai-extra');
        const askedInputs = {};
        const manual = el('div', undefined, 'night-ai-extra');
        const route = input();
        route.placeholder = 'название компании';
        const routeField = field('Поставщик модели', route, 'Какая компания выполняет запрос. Без него OpenRouter выбирал бы её сам.');
        const model = input(editing ? editing.model_id : '');
        model.setAttribute('list', 'nightAiModels');
        model.autocomplete = 'off';
        model.spellcheck = false;
        const models = el('datalist');
        models.id = 'nightAiModels';
        const extra = el('div', undefined, 'night-ai-extra');
        const extraInputs = {};
        // Secret: write-only, never prefilled, not remembered by the browser.
        const secret = input('', 'password');
        secret.autocomplete = 'new-password';
        secret.spellcheck = false;
        secret.setAttribute('data-1p-ignore', '');
        secret.setAttribute('data-lpignore', 'true');
        const localNote = el('p', 'Адрес этой модели доступен воркеру на сервере, а не компьютеру игрока.', 'form-hint');
        const sync = () => {
            const row = catalog.presets.find((item) => item.id === preset.value);
            if (!row) return;
            const allowed = catalog.policies.filter((item) => item.presets.includes(row.id));
            policy.replaceChildren(...allowed.map((item) => { const o = el('option', item.label); o.value = JSON.stringify([item.policy_id, item.version]); return o; }));
            adapter.replaceChildren(...row.adapters.map((name) => { const o = el('option', name); o.value = name; return o; }));
            auth.replaceChildren(...row.auth_modes.map((name) => { const o = el('option', name === 'none' ? 'без ключа' : name); o.value = name; return o; }));
            models.replaceChildren(...catalog.known_models.filter(([id]) => id === row.id).map(([, name]) => { const o = el('option'); o.value = name; return o; }));
            extra.replaceChildren();
            for (const key of Object.keys(extraInputs)) delete extraInputs[key];
            for (const name of [...row.required_fields, ...row.optional_fields]) {
                extraInputs[name] = input();
                extra.append(field(FIELD[name] || name, extraInputs[name], row.required_fields.includes(name) ? 'обязательно' : 'необязательно'));
            }
            localNote.hidden = !row.local;
            routeField.hidden = !row.routing_required;
            model.placeholder = row.manual_model_id ? 'ID модели у провайдера' : 'выбери из разрешённых';
        };
        preset.addEventListener('change', sync);
        sync();
        let named = editing ? label.value : '';
        const labelField = field('Название', label);
        const pick = () => {
            const row = picked();
            manual.hidden = Boolean(row);
            for (const key of Object.keys(askedInputs)) delete askedInputs[key];
            asked.replaceChildren(...(row?.asks || []).map((name) => {
                askedInputs[name] = input(name === 'folder_id' ? FOLDER.exec(editing?.model_id || '')?.[1] || '' : '');
                askedInputs[name].spellcheck = false;
                return field(FIELD[name] || name, askedInputs[name], HINT[name] || 'обязательно');
            }));
            if (row && (!label.value.trim() || label.value === named)) label.value = named = shortName(row);
            labelField.hidden = Boolean(many());
        };
        choice.addEventListener('change', pick);
        pick();
        manual.append(field('Провайдер', preset), field('Подключение', policy), localNote,
            field('Адаптер', adapter), field('Авторизация', auth), field('Модель', model), models, routeField, extra);
        form.append(...(ready.length ? [field('Модель', choice)] : []), labelField, asked, manual,
            field('Ключ API', secret, editing ? (editing.credential_configured ? 'Ключ сохранён (••••). Оставь пустым, чтобы не менять.' : 'Ключа нет.') : 'Сохраняется зашифрованным, обратно не показывается.'));
        const save = el('button', editing ? 'Сохранить ревизию' : 'Создать профиль', 'btn btn-primary');
        save.type = 'submit';
        const cancel = button('Отмена', 'btn-secondary', async () => { state.editing = null; renderForm(box); });
        form.append(actions(save, ...(editing ? [cancel] : [])));
        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            let settings = picked()?.settings;
            if (settings && Object.keys(askedInputs).length) {
                const project = Object.fromEntries(Object.entries(askedInputs).map(([name, node]) => [name, node.value.trim()]));
                const empty = Object.keys(project).find((name) => !project[name]);
                if (empty) { say(`Заполни поле «${FIELD[empty] || empty}».`, true); askedInputs[empty].focus(); return; }
                settings = {...settings, project_fields: project};
            }
            if (!settings) {
                settings = {preset: preset.value, model_id: model.value.trim(), adapter: adapter.value, auth_mode: auth.value};
                if (policy.value) settings.endpoint_policy = JSON.parse(policy.value);
                const project = {};
                for (const [name, node] of Object.entries(extraInputs)) if (node.value.trim()) project[name] = node.value.trim();
                if (Object.keys(project).length) settings.project_fields = project;
                if (!routeField.hidden) {
                    if (!route.value.trim()) { say('Укажи поставщика модели.', true); return; }
                    settings.routing = {provider: route.value.trim(), allow_fallback: false};
                }
            }
            if (!label.value.trim() || !settings.model_id) { say('Нужны название и модель.', true); return; }
            if (many()) {
                if (!secret.value) { say('Нужен ключ.', true); secret.focus(); return; }
                save.disabled = true;
                const names = [];
                try {
                    for (const row of many()) {
                        const own = settings.project_fields ? {...row.settings, project_fields: settings.project_fields} : row.settings;
                        await api('/profiles', {expected_revision: 0, label: shortName(row), settings: own, secret: secret.value, client_request_id: requestId()});
                        names.push(shortName(row));
                    }
                    say(`Готово, профилей: ${names.length}. Нажми «Проверить» у любого, потом «Сравнить с другими моделями»: увидишь ответы всех сразу.`);
                } catch (error) { say(`${error.message}${names.length ? ` Сохранены: ${names.join(', ')}.` : ''}`, true); }
                finally { save.disabled = false; secret.value = ''; }
                await load();
                return;
            }
            const body = {expected_revision: editing ? editing.current_revision : 0, label: label.value.trim(), settings, client_request_id: requestId()};
            if (secret.value) body.secret = secret.value;
            save.disabled = true;
            try {
                await api(editing ? `/profiles/${editing.profile_id}/revisions` : '/profiles', body);
                secret.value = '';
                state.editing = null;
                say('Профиль сохранён. Нажми «Проверить», а потом «Продавать игрокам».');
                await load();
            } catch (error) { say(error.message, true); } finally { save.disabled = false; secret.value = ''; }
        });
        return form;
    }
    function renderForm(box) {
        box.replaceChildren(state.catalog.presets.length ? profileForm(box)
            : el('p', 'Оператор не разрешил ни одного провайдера (манифест пуст).', 'night-ai-note'));
    }

    const MODE = (item) => !item.available ? 'модели больше нет в списке: нажми «Изменить» и выбери другую' : !item.enabled ? 'выключен' : item.is_default ? 'бесплатный ведущий для всех, платишь ты' : 'включён';
    async function lead(item, on) {
        if (on && !item.enabled) await api(`/profiles/${item.profile_id}/enabled`, {enabled: true, client_request_id: requestId()});
        await api('/profiles/default', {profile_id: on ? item.profile_id : null, client_request_id: requestId()});
        say(on ? 'Готово: любая компания может бесплатно взять «ИИ-ведущего от автора игры». За его ответы платишь ты.' : 'Бесплатного ИИ-ведущего больше нет. Игроки покупают ведущего, подключают свой ключ или играют с самой игрой.');
        await load();
    }
    function profilesTable() {
        const named = (item) => {
            const box = el('div');
            box.append(el('strong', item.label), el('div', item.available ? `${item.preset} · ${item.model_id}` : '—', 'form-hint'));
            return box;
        };
        return table(['Модель', 'Ключ', 'Состояние', ''], state.profiles.map((item) => cells([
            named(item), item.available ? item.masked_key || 'нет' : '—', MODE(item),
            actions(
                ...(item.available ? [button('Проверить', 'btn-secondary', () => trial(item))] : []),
                ...(item.is_default ? [button('Больше не давать бесплатно', 'btn-secondary', () => lead(item, false))]
                    : item.available ? [button('Продавать игрокам', 'btn-primary', () => sell(item)), button('Давать всем бесплатно', 'btn-secondary', () => lead(item, true))] : []),
                ...(item.available || item.enabled ? [button(item.enabled ? 'Выключить' : 'Включить', 'btn-secondary', async () => {
                    await api(`/profiles/${item.profile_id}/enabled`, {enabled: !item.enabled, client_request_id: requestId()});
                    await load();
                })] : []),
                button('Изменить', 'btn-secondary', async () => {
                    state.editing = item;
                    const box = document.getElementById('nightAiForm');
                    renderForm(box);
                    box.scrollIntoView({block: 'nearest'});
                })),
        ])));
    }

    // Sale: a player pays with Telegram Stars for one party, the key of this profile does the work.
    const roubles = (stars, rate) => Math.round(stars * rate).toLocaleString('ru-RU');
    const offerOf = (profile) => state.offers.find((row) => row.profile_id === profile.profile_id);
    // The first price on the form: half as much again as the party costs the owner, by steps of 50 stars.
    const advised = (ready) => Math.max(100, Math.ceil((Number(ready?.label.match(/партия ≈(\d+)/)?.[1]) || 0) * 1.5 / STAR.author / 50) * 50);
    const readyOf = (profile) => (state.catalog.ready_models || []).find((row) => row.settings.preset === profile.preset && row.settings.model_id === listed(profile.model_id));
    async function saveOffer(offer, change) {
        const body = {...offer, ...change};
        const fields = ['profile_id', 'title', 'about', 'sample', 'stars', 'max_requests', 'enabled'];
        await api(offer.id ? `/offers/${offer.id}` : '/offers', Object.fromEntries(fields.map((name) => [name, body[name]])));
        await load();
    }
    function sell(profile, sample, known = offerOf(profile)) {
        const ready = readyOf(profile);
        const offer = known || {profile_id: profile.profile_id, title: profile.label, about: '', sample: null, stars: advised(ready), max_requests: ANSWERS.max, enabled: false};
        const box = document.getElementById('nightAiForm');
        const form = el('form', undefined, 'card night-ai-form');
        form.noValidate = true;
        const title = input(offer.title), about = area(offer.about, 200), stars = input(offer.stars, 'number'), answers = input(offer.max_requests, 'number');
        const asked = input((sample || offer.sample)?.asked || ''), answer = area((sample || offer.sample)?.answer || '');
        title.maxLength = 60;
        asked.maxLength = 300;
        Object.assign(stars, {min: 1, max: 10000, step: 1});
        Object.assign(answers, {...ANSWERS, step: 1});
        const worth = el('span', undefined, 'form-hint');
        const count = () => {
            const value = Number(stars.value) || 0;
            worth.textContent = `Тебе придёт примерно ${roubles(value, STAR.author)} ₽, игрок потратит примерно ${roubles(value, STAR.player[0])}–${roubles(value, STAR.player[1])} ₽.`;
        };
        stars.addEventListener('input', count);
        count();
        const price = field('Цена за партию, звёзды', stars);
        price.append(worth);
        form.append(el('h3', `Продажа: «${profile.label}»`), ...(ready ? [el('p', `Расход: ${ready.label}.`, 'night-ai-note')] : []),
            field('Название для игроков', title), field('Коротко о нейросети', about, 'Одна-две фразы: чем она отличается от других.'), price,
            field('Ответов на партию', answers, `От ${ANSWERS.min} до ${ANSWERS.max}. Закончатся — дело продолжит сама игра.`),
            field('Пример: слова игрока', asked), field('Пример: ответ нейросети', answer, 'Возьми настоящий ответ: нажми у модели «Проверить», потом «Взять в пример».'));
        const send = (enabled) => async () => {
            const row = {title: title.value.trim(), about: about.value.trim(), stars: Number(stars.value), max_requests: Number(answers.value), enabled,
                sample: answer.value.trim() ? {asked: asked.value.trim(), answer: answer.value.trim()} : null};
            if (!row.title) { say('Нужно название для игроков.', true); title.focus(); return; }
            if (!Number.isInteger(row.stars) || row.stars < 1 || row.stars > 10000) { say('Цена — целое число звёзд от 1 до 10000.', true); stars.focus(); return; }
            if (!Number.isInteger(row.max_requests) || row.max_requests < ANSWERS.min || row.max_requests > ANSWERS.max) { say(`Ответов на партию — от ${ANSWERS.min} до ${ANSWERS.max}.`, true); answers.focus(); return; }
            if (enabled && !profile.enabled) await api(`/profiles/${profile.profile_id}/enabled`, {enabled: true, client_request_id: requestId()});
            await saveOffer(offer, row);
            say(enabled ? `«${row.title}» продаётся: игроки видят его на экране «Кто ведёт дело».` : `Сохранено. Игроки «${row.title}» не видят.`);
        };
        form.addEventListener('submit', (event) => event.preventDefault());
        form.append(actions(button(offer.enabled ? 'Сохранить' : 'Выставить на продажу', 'btn-primary', send(true)), button(offer.enabled ? 'Снять с продажи' : 'Сохранить, не продавать', 'btn-secondary', send(false)),
            button('Отмена', 'btn-secondary', async () => renderForm(box))));
        state.editing = null;
        box.replaceChildren(form);
        form.scrollIntoView({block: 'nearest'});
    }
    function offersTable() {
        return table(['Нейросеть', 'Цена', 'Ответов', 'Состояние', ''], state.offers.map((row) => {
            const name = el('div'), profile = state.profiles.find((item) => item.profile_id === row.profile_id);
            name.append(el('strong', row.title), el('div', row.about || `профиль «${row.profile_label}»`, 'form-hint'));
            const sold = row.enabled && row.profile_enabled;
            return cells([name, `${row.stars} ★ ≈ ${roubles(row.stars, STAR.author)} ₽ тебе`, `до ${row.max_requests}`,
                sold ? 'продаётся' : row.enabled ? 'не продаётся: профиль выключен' : 'снята с продажи',
                actions(...(profile?.available ? [button('Изменить', 'btn-secondary', () => sell(profile, null, row))] : []),
                    ...(row.enabled ? [button('Снять с продажи', 'btn-secondary', async () => { await saveOffer(row, {enabled: false}); say(`«${row.title}» снята с продажи. Уже купленные партии доиграют.`); })] : []))]);
        }));
    }
    function purchasesTable(sales) {
        return table(['Когда', 'Кто купил', 'Нейросеть', 'Состояние', 'Ответов', ''], sales.items.map((row) => {
            const back = ['paid', 'active', 'done'].includes(row.status) ? button('Вернуть звёзды', 'btn-secondary', async () => {
                if (!confirm(`Вернуть ${row.stars} ★ игроку ${row.buyer}?\n\n${row.status === 'active' ? 'ИИ-ведущий в этой партии остановится, дальше её ведёт игра. ' : ''}Отменить возврат нельзя.`)) return;
                await api(`/purchases/${row.id}/refund`, {});
                say(`${row.stars} ★ вернутся игроку ${row.buyer} в течение минуты: возврат отправит бот.`);
                await load();
            }) : '';
            const status = (PURCHASE[row.status] || row.status) + (REFUND[row.reason] ? `: ${REFUND[row.reason]}` : '');
            return cells([when(row.paid_at), row.buyer, `${row.title}, ${row.stars} ★`, status, `${row.answers} из ${row.requests} запросов`, back]);
        }));
    }

    // Trial: moments of the case told by the model next to the authored text, and its answers to lines of the common room.
    function trialResult(name, result, preset, take) {
        const block = el('section', undefined, 'night-ai-trial');
        block.append(el('h4', name));
        for (const row of result.samples) {
            const failed = row.error && ((row.http_status === 403 && NO_RIGHTS[preset]) || TRIAL[row.http_status] || TRIAL[row.error] || 'Провайдер не ответил.');
            const spent = [row.seconds !== null ? `${String(row.seconds).replace('.', ',')} с` : '',
                row.usage ? `${row.usage.input_tokens} + ${row.usage.output_tokens} токенов` : ''].filter(Boolean).join(' · ');
            const told = el('div'), written = el('div');
            told.append(el('span', 'Модель', 'form-label'), el('p', row.text || '—'));
            written.append(el('span', row.asked ? 'Игрок написал' : 'В деле написано', 'form-label'), el('p', row.asked || row.original));
            const pair = el('div', undefined, 'night-ai-pair');
            pair.append(...(row.asked ? [written, told] : [told, written]));
            block.append(el('h5', row.title), el('p', failed ? `${failed} В партии игрок увидел бы авторский текст.` : `Подходит${spent ? ' · ' + spent : ''}`,
                failed ? 'night-ai-error' : 'night-ai-note'), pair);
            if (take && row.asked && row.text && !failed) block.append(actions(button('Взять в пример', 'btn-secondary', () => take({asked: row.asked, answer: row.text}))));
        }
        return block;
    }
    async function trial(item) {
        const box = document.getElementById('nightAiTrial');
        const wait = el('p', 'Спрашиваю модель, до 12 секунд…', 'night-ai-note');
        const card = el('div', undefined, 'card night-ai-form night-ai-wide');
        card.append(el('h3', `Проверка «${item.label}»`), wait);
        box.replaceChildren(card);
        card.scrollIntoView({block: 'nearest'});
        const ask = (number) => api(`/profiles/${item.profile_id}/probe`, {ready_model: number});
        try { wait.replaceWith(trialResult(item.model_id, await ask(null), item.preset, (sample) => sell(item, sample))); } catch (error) { wait.replaceWith(el('p', error.message, 'night-ai-error')); return; }
        const others = (state.catalog.ready_models || []).map((row, number) => ({...row, number}))
            .filter((row) => row.settings.preset === item.preset && row.settings.model_id !== listed(item.model_id));
        if (!others.length) return;
        const takeFor = (row) => {   // the sample goes to the offer of that very model, once it has a profile
            const other = state.profiles.find((profile) => profile.available && readyOf(profile) === (state.catalog.ready_models || [])[row.number]);
            return other && ((sample) => sell(other, sample));
        };
        const compare = button('Сравнить с другими моделями', 'btn-secondary', async () => {
            for (const row of others) {
                compare.before(wait);
                const block = await ask(row.number).then((result) => trialResult(row.label, result, item.preset, takeFor(row)), (error) => el('p', `${row.label}: ${error.message}`, 'night-ai-error'));
                wait.replaceWith(block);
            }
            compare.remove();
        });
        card.append(compare);
    }

    function requestsTable(items) {
        const usable = state.profiles.filter((item) => item.enabled && item.available);
        return table(['Когда', 'Комната', 'Кто просит', 'Статус', 'Решение'], items.map((item) => {
            let decision = el('span', item.reason || '—');
            if (item.status === 'pending') {
                if (!usable.length) decision = el('span', 'Нет включённых профилей', 'night-ai-note');
                const chosen = select(usable.map((p) => [p.profile_id, `${p.label} · ${p.model_id}`]),
                    (usable.find((p) => p.is_default) || usable[0] || {}).profile_id);
                const approve = button('Одобрить', 'btn-primary', async () => {
                    const profile = usable.find((p) => p.profile_id === chosen.value);
                    await api(`/requests/${item.request_id}/decision`, {decision: 'approve', profile_id: profile.profile_id,
                        profile_revision: profile.current_revision, caps: null, client_request_id: requestId()});
                    say(state.catalog.narration_ready ? 'Одобрено: новые сцены этой партии пишет ведущий-ИИ.'
                        : 'Одобрено. Генерация сцен на сервере ещё не подключена — партия пока идёт на авторском тексте.');
                    await load();
                });
                const deny = button('Отказать', 'btn-secondary', async () => {
                    await api(`/requests/${item.request_id}/decision`, {decision: 'deny', profile_id: null,
                        profile_revision: null, caps: null, client_request_id: requestId()});
                    say('Отказ отправлен. Партия продолжается на авторском тексте.');
                    await load();
                });
                decision = usable.length ? actions(chosen, approve, deny) : actions(decision, deny);
            }
            return cells([when(item.created_at), item.room_title, item.requester_display_name,
                `${REQUEST[item.status] || item.status}${item.status === 'pending' ? ' до ' + when(item.expires_at) : ''}`, decision]);
        }));
    }

    function bindingsTable(items) {
        return table(['С', 'Партия', 'Режим', 'Статус', 'До', ''], items.map((item) => cells([
            when(item.created_at), item.game_id, MODES[item.mode] || item.mode,
            `${BINDING[item.status] || item.status}${item.health && item.health !== 'ok' ? ' · ' + item.health : ''}`,
            when(item.valid_until),
            item.status === 'active' ? button('Отозвать', 'btn-secondary', async () => {
                await api(`/bindings/${item.binding_id}/revoke`, {client_request_id: requestId()});
                say('Отозвано: партия вернулась к авторскому тексту.');
                await load();
            }) : '',
        ])));
    }

    async function load() {
        const root = document.getElementById('nightAiContent');
        if (!root) return;
        try {
            state.catalog = await api('/catalog');
            if (!state.catalog.enabled) {
                root.replaceChildren(el('p', 'Ведущий-ИИ выключен на этом сервере (NIGHT_NARRATOR_ENABLED). Партии идут на авторском тексте.', 'night-ai-note'));
                return;
            }
            const [profiles, offers, sales, requests, bindings] = await Promise.all(['/profiles?limit=100', '/offers', '/purchases?limit=100', '/requests?limit=100', '/bindings?limit=100'].map((path) => api(path)));
            Object.assign(state, {profiles: profiles.items, offers: offers.items});
            const status = el('p', [
                state.catalog.external_allowed ? 'Облачные провайдеры разрешены.' : 'Выход в облако запрещён: работают только локальные подключения.',
                state.catalog.vault_ready ? 'Ключи шифруются.' : 'Ключи шифрования не настроены — профили с ключом сохранить нельзя.',
                state.catalog.narration_ready ? '' : 'Генерация сцен ещё не подключена на этом сервере: одобренные партии пока идут на авторском тексте.',
            ].filter(Boolean).join(' '), 'night-ai-note');
            const formBox = el('div'), trialBox = el('div');
            formBox.id = 'nightAiForm';
            trialBox.id = 'nightAiTrial';
            const pending = requests.items.filter((item) => item.status === 'pending').length;
            root.replaceChildren(status,
                el('h2', 'Профили'), profilesTable(), trialBox, formBox,
                el('h2', 'Продажа игрокам'),
                el('p', 'Игрок покупает ведущего на одну партию за звёзды Telegram. Ведущий включается сам, твой ключ тратится только в оплаченной партии.', 'night-ai-note'),
                offersTable(), el('h2', `Покупки${sales.stars_total ? ` · ${sales.stars_total} ★` : ''}`), purchasesTable(sales),
                el('h2', `Запросы${pending ? ` · ${pending} ждут` : ''}`), requestsTable(requests.items),
                el('h2', 'Привязки к партиям'), bindingsTable(bindings.items));
            renderForm(formBox);
        } catch (error) { root.replaceChildren(el('p', error.message, 'night-ai-error')); }
    }

    window.loadNightAi = load;
    document.addEventListener('DOMContentLoaded', () => {
        document.getElementById('nightAiRefresh')?.addEventListener('click', () => { say(''); load(); });
        const nav = document.querySelector('[data-section="night-ai"]');
        nav?.addEventListener('click', load);
        if (location.hash === '#night-ai') setTimeout(() => nav?.click());  // after the panel has wired its own menu
    });
})();
