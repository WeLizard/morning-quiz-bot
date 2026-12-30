/* «Как играть» in «Ночной город» (owner, 2026-12-28): short chapters with pictures of the game itself and a video. It opens from the first screen
   of the game and from «?» in a party, at the chapter about the screen the player is on. It lies over the page, so nothing of the party is lost.
   Pictures and the video are made by scripts/night_guide/make.py from a training case: nothing of a real case is shown. */
(() => {
    'use strict';
    const root = window, el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; };
    // New pictures — a new mark, or phones keep the old ones; the film has its own: it is 9 MB.
    const file = (name, mark = '20261230-layout') => `/app/guide/${name}?v=${mark}`;
    const CHAPTERS = [
        {id: 'start', name: 'С чего начать', title: 'Детектив на несколько дней', video: true, points: [
            ['Что это.', 'Компания друзей расследует одно дело. В доме случилась беда, и в конце стол голосованием отвечает на главный вопрос.'],
            ['Когда играть.', 'Новые действия приходят несколько раз в день, как часто — решает хозяин стола. Заходи, когда удобно: ждать остальных не нужно, хватит нескольких минут.'],
            ['Что делать.', 'Осматривай дом, показывай находки столу, спорь и сличай улики. Каждый видит только часть картины.']]},
        {id: 'company', name: 'Компания', title: 'Собери компанию', picture: 'company', alt: 'Сбор игроков: выбор героя', points: [
            ['Выбери дело.', 'Кнопка «Новое дело» внизу первого экрана. Играть можно от трёх до двенадцати человек.'],
            ['Возьми героя.', 'Каждый выбирает своего. Остальных поведёт игра: они тоже приносят находки столу.'],
            ['Позови друзей.', 'Отправь ссылку из сбора. Когда все готовы, хозяин компании начинает дело.']]},
        {id: 'role', name: 'Герой', title: 'Твоя роль и тайна', picture: 'role', alt: 'Карта роли с тайной и целью', points: [
            ['Карту видишь только ты.', 'На ней твоя сторона, тайна и личная цель.'],
            ['Делиться или молчать, решаешь сам.', 'Тайна может навести на тебя подозрения, даже если ты ни при чём.'],
            ['Забыл?', 'Карта всегда лежит во вкладке «Досье».']]},
        {id: 'place', name: 'Карта', title: 'Задание и карта дома', picture: 'place', alt: 'Вкладка «Место»: задание и карта дома', points: [
            ['Начни с задания.', 'Оно у тебя своё: что проверить и где. Кнопка под ним ведёт прямо к делу. С новыми действиями придёт и новое задание.'],
            ['Нажми на комнату.', 'Узнаешь, что в ней есть, и дойдёшь одним нажатием. Ходить можно бесплатно, даже когда действия кончились.'],
            ['Смотри на значки.', 'Они ведут к заданию, к герою, который зовёт тебя поговорить, к находкам для сличения и к личной цели. Число говорит, сколько в комнате дел.']]},
        {id: 'acts', name: 'Действия', title: 'Осматривай и расспрашивай', picture: 'acts', alt: 'Вкладка «Место»: что сделать в комнате', points: [
            ['У тебя три действия.', 'Их тратят осмотр, сличение и расспросы: цена написана на кнопке. Когда придут новые три, неистраченные пропадут.'],
            ['«Здесь уже кто-то был».', 'Вещь у кого-то из игроков. Он может показать её столу или приберечь. Если он пропадёт из игры, она вернётся на место.'],
            ['Действия кончились?', 'Говорить за столом, показывать находки и ходить по дому можно и дальше.']]},
        {id: 'finds', name: 'Улики', title: 'Покажи находку столу', picture: 'finds', alt: 'Своя находка и кнопка «Показать столу»', points: [
            ['Сначала находку видишь только ты.', 'Унесённая вещь — твой козырь: никто больше её не найдёт, пока ты не покажешь.'],
            ['«Показать столу» — бесплатно.', 'Можно и когда действия кончились. Забрать назад нельзя.'],
            ['Смотри на пометку.', '«Доказательство» нашла игра, ему можно верить. «Утверждение» — чьи-то слова, они бывают ложью.']]},
        {id: 'match', name: 'Сличение', title: 'Сличай улики', picture: 'match', alt: 'Карточка «Есть что сличить»', points: [
            ['Одна находка мало что говорит.', 'Рядом с другой она выдаёт руку, печать или время.'],
            ['Где сличать, подскажут «Улики».', 'Карточка «Есть что сличить» называет комнаты. Нажми на комнату, и она откроется на карте.'],
            ['Приди туда и открой «Место».', 'Там будет «Сличить находки». Это стоит одного действия, сделать может любой.']]},
        {id: 'talk', name: 'Гостиная', title: 'Говори и спрашивай', picture: 'talk', alt: 'Общий разговор в «Гостиной»', points: [
            ['Здесь все: игроки, ведущий и герои дома.', 'Говорить можно сколько угодно, действий это не тратит.'],
            ['Выбери, кому говоришь.', 'Нажми на героя над полем и спроси прямо: «Где вы были ночью?»'],
            ['Герои зовут и сами.', 'Кто-то захочет поговорить с тобой: зов будет здесь и на карте. Но на слово не верь: слова героя — ещё не улика.'],
            ['Не знаешь, что дальше?', 'Напиши ведущему: «Что нам делать?»']]},
        {id: 'hearing', name: 'Слушание', title: 'Обвини и докажи', picture: 'hearing', alt: 'Слушание: голосование за обвинение', points: [
            ['Обвинить можно не сразу.', 'Только когда действия придут в третий раз. У каждого одно обвинение на всю игру, поэтому не спеши.'],
            ['Приложи доказательства.', 'Подойдут только находки, которые уже показали столу.'],
            ['Решает большинство.', 'Голос можно менять, пока слушание не закрылось.'],
            ['В конце — итоговое слушание.', 'Каждый называет виновного, и правда открывается.']]},
        {id: 'back', name: 'Если пропал', title: 'Если отвлёкся или запутался', picture: 'back', alt: 'Знак вопроса в ряду вкладок', points: [
            ['Знак «?» всегда рядом.', 'Он открывает подсказку про тот экран, где ты сейчас.'],
            ['Не заходил целый день?', 'Герой уйдёт в тень, и на вопросы за него ответит ИИ. Зайди в дело — и он снова твой.'],
            ['Бот напомнит.', 'Если входишь через Telegram, он напишет в личку, когда придут новые действия.']]},
    ];
    let shown = null;
    function close() {
        if (!shown) return;
        const {box, from, nav} = shown; shown = null;
        nav?.pop?.('night-guide'); box.querySelector?.('video')?.pause?.(); box.remove?.(); from?.focus?.({preventScroll: true});
    }
    /** ``chapter`` — an id from CHAPTERS; ``nav`` — the shell's back stack; ``look(url, title, from)`` — a picture over the whole screen. */
    function open(chapter = 'start', {nav = null, look = null, from = null} = {}) {
        close();
        const box = el('section', 'nc-guide'), head = el('header'), shut = el('button', 'qw-btn', 'Закрыть'), strip = el('nav', 'chapters'), page = el('div', 'page'), bar = el('footer');
        box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Как играть');
        strip.setAttribute('aria-label', 'Главы');
        shut.type = 'button'; shut.addEventListener('click', close);
        head.append(el('strong', null, 'Как играть'), shut);
        const chips = CHAPTERS.map(row => { const chip = el('button', null, row.name); chip.type = 'button'; chip.addEventListener('click', () => show(row.id)); strip.append(chip); return chip; });
        const back = el('button', 'qw-btn', 'Назад'), next = el('button', 'qw-btn primary');
        for (const node of [back, next]) node.type = 'button';
        const at = {index: 0};
        back.addEventListener('click', () => show(CHAPTERS[at.index - 1].id));
        next.addEventListener('click', () => at.index + 1 < CHAPTERS.length ? show(CHAPTERS[at.index + 1].id) : close());
        bar.append(back, el('span', 'count'), next);
        function show(id) {
            const index = Math.max(0, CHAPTERS.findIndex(row => row.id === id)), row = CHAPTERS[index]; at.index = index;
            const figure = el('figure');
            if (row.video) {
                const film = el('video'); film.controls = true; film.preload = 'none'; film.playsInline = true; film.setAttribute('playsinline', '');
                film.poster = file('video.webp'); film.src = file('guide.mp4', '20261230-voice'); film.setAttribute('aria-label', 'Видео: как играть, около минуты');
                figure.append(film); figure.className = 'film';
            } else {
                const image = el('img'); image.src = file(`${row.picture}.webp`); image.alt = row.alt;
                const open_ = el('button'); open_.type = 'button'; open_.setAttribute('aria-label', `Рассмотреть: ${row.alt}`); open_.append(image);
                open_.addEventListener('click', () => look?.(image.src, row.alt, open_)); figure.append(open_);
            }
            const list = el('ol');
            for (const [lead, words] of row.points) { const item = el('li'), copy = el('span'); copy.append(el('b', null, lead), ` ${words}`); item.append(copy); list.append(item); }
            const copy = el('div', 'copy'); copy.append(el('h2', null, row.title), list);
            page.replaceChildren(figure, copy); page.dataset.chapter = row.id; page.scrollTo?.(0, 0);
            chips.forEach((chip, place) => chip.setAttribute('aria-current', place === index ? 'true' : 'false'));
            const chip = chips[index]; if (strip.scrollTo && chip.offsetLeft != null) strip.scrollTo({left: chip.offsetLeft - (strip.clientWidth - chip.offsetWidth) / 2, behavior: 'smooth'});
            back.disabled = index === 0; bar.children[1].textContent = `${index + 1} из ${CHAPTERS.length}`;
            next.textContent = index + 1 < CHAPTERS.length ? 'Дальше' : 'Играть';
        }
        box.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } });
        box.append(head, strip, page, bar); shown = {box, from, nav}; document.body.append(box);
        nav?.push?.({id: 'night-guide', onBack: () => { close(); return true; }});
        show(chapter); box.tabIndex = -1; box.focus?.({preventScroll: true});
    }
    root.NightGuide = {open, close, CHAPTERS};
})();