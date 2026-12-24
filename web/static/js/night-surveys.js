// Admin section "Отзывы о делах": what the players of a closed case answered, party by party.
// All server values are inserted with textContent.
(() => {
    const SIDE = {investigation: 'следствие', shadow: 'Тень', independent: 'сам за себя'};
    const ENDING = {solved: 'дело раскрыто', unresolved: 'дело не раскрыто', shadow_framed: 'обвинили не того', no_investigators: 'расследовать стало некому', forgotten: 'партию оставили'};
    const VIA = {app: 'в игре', telegram: 'в личке с ботом'};
    const STATE = {open: 'ответы не на все вопросы', refused: 'от остальных вопросов отказ'};
    const el = (tag, text, className) => {
        const node = document.createElement(tag);
        if (text !== undefined) node.textContent = text;
        if (className) node.className = className;
        return node;
    };
    const when = iso => iso ? new Date(iso).toLocaleString('ru-RU', {dateStyle: 'medium', timeStyle: 'short'}) : '—';

    function person(row) {
        const box = el('div', undefined, 'night-survey-person');
        box.append(el('h3', `${row.name} · ${row.hero}, ${SIDE[row.side] || row.side}`));
        const said = row.answers.filter(answer => answer.text !== null), passed = row.answers.length - said.length;
        for (const answer of said) box.append(el('p', answer.question, 'night-survey-question'), el('p', answer.text, 'night-survey-answer'));
        const ways = [...new Set(said.map(answer => VIA[answer.via] || answer.via))].join(' и ');
        box.append(el('p', [ways ? `Ответы ${ways}` : 'Все вопросы пропущены', when(row.updated_at), said.length && passed ? `пропущено вопросов: ${passed}` : '', STATE[row.status] || '']
            .filter(Boolean).join(' · '), 'night-ai-note'));
        return box;
    }

    async function load() {
        const list = document.getElementById('nightSurveysList');
        try {
            const response = await fetch('/api/admin/night-surveys');
            if (!response.ok) throw new Error((await response.json().catch(() => ({}))).detail || response.statusText);
            const {items} = await response.json();
            if (!items.length) { list.replaceChildren(el('p', 'Пока никто не ответил. Ответы появятся здесь после закрытия дела.')); return; }
            list.replaceChildren(...items.map(party => {
                const card = el('article', undefined, 'card night-survey-party');
                card.append(el('h2', [party.case, party.room].filter(Boolean).join(' · ')),
                    el('p', `Закрыто ${when(party.ended_at)} · ${ENDING[party.ending] || 'итог неизвестен'} · ответили ${party.people.filter(row => row.answers.some(answer => answer.text !== null)).length} из ${party.players}`, 'night-ai-note'),
                    ...party.people.map(person));
                return card;
            }));
        } catch (error) { list.replaceChildren(el('p', `Ответы не загрузились: ${error.message}`)); }
    }

    document.addEventListener('DOMContentLoaded', () => {
        document.getElementById('nightSurveysRefresh')?.addEventListener('click', load);
        const nav = document.querySelector('[data-section="night-surveys"]');
        nav?.addEventListener('click', load);
        if (location.hash === '#night-surveys') setTimeout(() => nav?.click());  // after the panel has wired its own menu
    });
})();
