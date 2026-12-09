"""A readable PDF of one or more live games of bot.py: who played whom, what happened in each window, what each
player did and what the game answered, the table's lines in «Гостиная», the phone screens and the denouement.

    python tests/ui/night_case_live/report_pdf.py p3-solve p4-removed p8-letter --out .local/night-case-live/reports/manor.pdf

<run> is a folder of bot.py (.local/night-case-live/runs/<name>) played with the journal: report.json with "actions",
players/<pNN>.json and windows/*.png. The texts are the game's own (scene, answers, finds, hearings); the PDF only
puts them in order. Runs under the Python that has Playwright; the art comes from web/mini_client/night/.
"""
from __future__ import annotations

import argparse
import html
import json
import sys
import tempfile
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import stand  # noqa: E402
from driver import launch  # noqa: E402

NIGHT = stand.REPO / 'web' / 'mini_client' / 'night'
FINAL_WORDS = {'solved': 'Дело раскрыто.', 'unresolved': 'Дело не раскрыто: стол не набрал доказанного обвинения.',
               'shadow_framed': 'Победила Тень: стол отстранил невиновных.', 'no_investigators': 'Победила Тень: за столом не осталось сыщиков.'}
FACTION_WORDS = {'investigation': 'сыщики', 'shadow': 'Тень', 'independent': 'сам за себя'}
PART_WORDS = {'culprit': 'виновник', 'accomplice': 'сообщник'}
KIND_WORDS = {'act': 'Осмотр', 'talk': 'Разговор', 'move': 'Переход', 'pin': 'На доску', 'say': 'Гостиная',
              'archive_request': 'Запрос в архив', 'return_accept': 'Принять', 'story_reply': 'Ответ',
              'finish_window': 'Завершить окно', 'accuse': 'Обвинение', 'vote': 'Голос на слушании',
              'final_vote': 'Итоговый голос', 'claim': 'Заявление'}
# Bookkeeping a player's own stream also carries; the answers to their moves already show it.
PLAIN_KINDS = {'window', 'window_digest', 'observation_granted', 'action_result', 'board'}
HEARING_WORDS = {'solved': 'обвинение доказано, дело раскрыто', 'not_proven': 'большинство за, но ключевых улик не хватило — не доказано',
                 'not_supported': 'большинство не поддержало', 'wrong': 'обвинили невиновного', 'cancelled': 'слушание отменено'}
STATUS_WORDS = {'ghost': 'отстранён(а) — дальше только наблюдает', 'removed': 'выведен(а) из дела', 'fog': 'пропал(а) из виду',
                'active': 'снова в игре'}
CODE_WORDS = {'stale_context': 'вид устарел, повторено', 'not_available': 'недоступно', 'no_ap': 'нет действий'}


THUMBS = None  # the temporary folder of small JPEG copies for printing (set in main)


def thumb(path: Path, width=480, ratio=None):
    """A small JPEG of a shot for the PDF (the PNGs are full size); ratio crops a tall page from the top."""
    from PIL import Image
    out = THUMBS / f'{path.parent.parent.name}_{path.parent.name}_{path.stem}_{width}.jpg'
    if not out.exists():
        im = Image.open(path).convert('RGB')
        if ratio and im.height > im.width * ratio:
            im = im.crop((0, 0, im.width, int(im.width * ratio)))
        im = im.resize((width, int(im.height * width / im.width)), Image.Resampling.LANCZOS)
        im.save(out, quality=78, optimize=True)
    return out.as_uri()


def esc(value):
    return html.escape(str(value or ''))


def text_of(body):
    return (body or {}).get('text', '') if isinstance(body, dict) else str(body or '')


def window_name(idx):
    return f"Окно {idx} · день {(idx + 1) // 2}, {'утро' if idx % 2 else 'вечер'}"


class Run:
    def __init__(self, folder: Path, case):
        self.folder, self.case = folder, case
        self.report = json.loads((folder / 'report.json').read_text(encoding='utf-8'))
        self.players = [json.loads((folder / 'players' / f"{p['key']}.json").read_text(encoding='utf-8'))
                        for p in self.report['players']]
        view = self.players[0]['view']['public']
        self.public = view
        self.looks = view['looks']
        pack = (view.get('art') or {}).get('manifest_sha256')
        manifest = NIGHT / 'packs' / pack / 'assets.json' if pack else None
        self.pack_dir = manifest.parent if manifest else None
        self.assets = json.loads(manifest.read_text(encoding='utf-8'))['assets'] if manifest and manifest.exists() else {}
        self.observations = {o['observation_id']: o for p in self.players for o in p['view']['self'].get('observations', [])}
        self.observations.update({o['observation_id']: o for o in view.get('observations', [])})
        self.board = {b['id']: b for b in view.get('board', [])}
        self.places = {l['id']: l['name'] for l in self.case['locations']}
        # Every event a player saw, by id: the public chronicle and the player's own stream.
        self.events, self.public_ids, self.private = {}, set(), {}
        for p in self.players:
            for stream in ('public', 'self'):
                for e in p['history'].get(stream, []):
                    self.events.setdefault(e['event_id'], e)
                    if stream == 'public':
                        self.public_ids.add(e['event_id'])
                    else:
                        self.private.setdefault(p['key'], []).append(e)
        self.messages = []
        seen = set()
        for p in self.players:
            for m in p['history'].get('messages', []):
                key = m.get('id') or json.dumps(m, sort_keys=True)
                if key not in seen:
                    seen.add(key)
                    self.messages.append(m)

    def art(self, asset_id):
        a = self.assets.get(asset_id or '')
        return (self.pack_dir / a['url']).as_uri() if a and self.pack_dir else None

    def hero(self, character_id, case='nom'):
        look = self.looks.get(character_id) or {}
        title = (look.get('title_forms') or {}).get(case) if case != 'nom' else look.get('title')
        return title or character_id

    def who(self, character_id):
        look = self.looks.get(character_id) or {}
        player = next((p['name'] for p in self.players if p['hero'] == character_id), None)
        name = f"{look.get('title', character_id)} {look.get('name', '')}".strip()
        return f'{name} ({player})' if player else name

    def sender(self, message):
        p = next((p for p in self.players if p['view']['self'].get('account_id') == message.get('sender_account_id')), None)
        return f"{self.hero(p['hero'])} ({p['name']})" if p else 'игрок'

    def event_text(self, e):
        """The game's own words for an event; None for bookkeeping the reader does not need."""
        kind, pay = e['kind'], e.get('payload') or {}
        if kind in ('scene', 'action_result'):
            return text_of(pay.get('body'))
        if kind == 'observation_granted':
            o = self.observations.get(pay.get('observation_id'), {})
            label = 'Улика' if o.get('kind') == 'proof' else 'Сведения'
            return f"{label} «{o.get('title', pay.get('observation_id'))}»: {text_of(o.get('body'))}"
        if kind == 'board':
            b = self.board.get(pay.get('board_id'), {})
            o = self.observations.get(b.get('observation_id'), {})
            src = (b.get('source') or {}).get('actor_character')
            return f"На доске: «{o.get('title') or b.get('title') or pay.get('board_id')}»" + (f' — выложил(а) {self.who(src)}' if src else '')
        if kind == 'world_changed':
            locks = ', '.join((f"{self.places.get(l['location'], l['location'])} закрыт до окна {l['through_window']}" if l['through_window'] is not None
                              else f"{self.places.get(l['location'], l['location'])} снова открыт") for l in pay.get('locks', []))
            return locks or None
        if kind in ('window', 'window_digest'):
            return None
        if kind == 'hearing':
            suspect = self.who(pay.get('suspect'))
            if pay.get('stage') == 'opened':
                return f"Открыто слушание: подозреваемый — {suspect}, решение в конце окна {pay.get('resolve_window')}"
            return f"Слушание закрыто ({suspect}): {HEARING_WORDS.get(pay.get('resolution'), pay.get('resolution'))}"
        if kind == 'status':
            return f"{self.who(pay.get('character_id'))}: {STATUS_WORDS.get(pay.get('status'), pay.get('status'))}"
        if kind in ('story_offer', 'story_result'):
            return f"{'Предложение' if kind == 'story_offer' else 'Ответ игры'}: {text_of(pay.get('body'))}"
        if kind == 'story_return_closed':
            return {'accepted': 'Предложение принято', 'declined': 'От предложения отказались'}.get(pay.get('decision'), 'Предложение закрыто')
        if kind == 'npc_revealed':
            return f"Найден(а) {self.who(pay.get('character_id'))}: {self.places.get(pay.get('location'), pay.get('location'))}"
        if kind == 'final':
            return f"Партия окончена: {FINAL_WORDS.get(pay.get('code'), pay.get('code'))}"
        rest = {k: v for k, v in pay.items() if k not in ('event_ids',)}
        body = text_of(rest.pop('body', None)) if isinstance(rest.get('body'), dict) else ''
        return f"[{kind}] {body or json.dumps(rest, ensure_ascii=False)[:400]}"


def action_line(run, a):
    word = a.get('label') or KIND_WORDS.get(a['kind'], a['kind'])
    kind = KIND_WORDS.get(a['kind'], a['kind'])
    if a['kind'] == 'say':
        detail = f"«{esc(a['params'].get('text'))}»"
    elif a['kind'] in ('accuse', 'final_vote'):
        detail = f"подозреваемый — {esc(run.who(a['params'].get('suspect')))}, улик приложено: {len(a['params'].get('citations') or [])}"
    elif a['kind'] == 'vote':
        detail = {'support': 'поддерживаю', 'oppose': 'возражаю'}.get(a['params'].get('choice'), a['params'].get('choice'))
    else:
        detail = esc(word) if word != kind else ''
    status = '' if a['accepted'] else f" <span class=bad>не принято: {esc(CODE_WORDS.get(a['code'], a['code']))}</span>"
    answers = [t for t in (run.event_text(run.events[i]) for i in a.get('events', []) if i in run.events) if t]
    out = f"<li><b>{esc(kind)}</b> {detail}{status}"
    if answers:
        out += '<ul class=ans>' + ''.join(f'<li>{esc(t)}</li>' for t in answers) + '</ul>'
    return out + '</li>'


def shot_grid(run, title, shots):
    """The heading travels with the first row of phones: a lone heading at the foot of a page reads as an empty section."""
    figs = [f"<figure><img src={thumb(s, ratio=2.4)!r}><figcaption>{esc(player_name(run, s))}</figcaption></figure>" for s in shots]
    return (f"<div class=keep><h3>{esc(title)}</h3><div class=shots>{''.join(figs[:3])}</div></div>"
            + (f"<div class=shots>{''.join(figs[3:])}</div>" if figs[3:] else ''))


def render_run(run: Run):
    rep, case = run.report, run.case
    truth = next(v for v in case['variants'] if v['id'] == rep['variant'])
    final = rep.get('final') or {}
    parts = [f"<section class=cover><h1>{esc(case['meta'].get('title'))}</h1>"
             f"<p class=sub>Живая партия на {len(run.players)} игроков · прогон <code>{esc(rep['run'])}</code></p>"]
    parts.append('<h2>Кто кем играл</h2><div class=cast>')
    for p in run.players:
        look = run.looks.get(p['hero']) or {}
        img = run.art((look.get('art') or {}).get('asset_id'))
        me = p['view']['self']
        parts.append(f"<div class=seat>{f'<img src={img!r}>' if img else ''}<div><b>{esc(p['name'])}</b> — "
                     f"{esc(look.get('title'))}, {esc(look.get('name'))}, {esc(look.get('age'))}<br>"
                     f"<small>Цель: {esc(text_of((me.get('goal') or {}).get('body')))}</small><br>"
                     f"<small>Тайна: {esc('; '.join(text_of(s) for s in me.get('secrets') or []))}</small></div></div>")
    parts.append('</div>')
    accomplices = ', '.join(run.who(c) for c in truth.get('accomplices') or []) or 'нет'
    img = run.art((truth.get('art') or {}).get('asset_id'))
    parts.append(f"<h2>Правда этой партии (вариант {esc(truth['id'].removeprefix('variant_'))})</h2><p>Виновный — <b>{esc(run.who(truth['culprit']))}</b>, "
                 f"сообщники: {esc(accomplices)}.</p><p>Мотив: {esc(text_of(truth.get('motive')))}</p>"
                 f"<p>Как: {esc(text_of(truth.get('method')))}</p>")
    how = ('Игроки — боты стенда. Ходят через то же API и то же меню, что телефонный клиент, и помогают друг другу: '
           'осматривают, расспрашивают, выкладывают находки на доску, пишут в «Гостиную». ')
    how += ('В этой партии боты знают правду (режим --solve): обвиняют виновного, когда на доске хватает ключевых улик. '
            'Это проверка того, что игра доводит дело до развязки, а не того, что дело можно разгадать.' if rep.get('solve')
            else 'Правды боты не знают и голосуют по доске.')
    parts.append(f"<p class=note>{esc(how)}</p>")
    pm = run.players[0]['view']['self'].get('postmortem') or {}
    parts.append(f"<h2>Итог</h2><p>{esc(FINAL_WORDS.get(pm.get('code'), final_line(run, final)))}</p>")
    if img:
        parts.append(f"<img class=wide src={img!r}>")
    parts.append('</section>')

    windows = sorted({a['window'] for a in rep['actions']} | {e.get('window_idx') or 0 for e in run.events.values()} - {0})
    for w in windows:
        parts.append(f"<section class=window><h2>{esc(window_name(w))}</h2>")
        common = [run.event_text(e) for e in sorted(run.events.values(), key=lambda e: e.get('audience_seq', 0))
                  if e.get('window_idx') == w and e['event_id'] in run.public_ids
                  and e['kind'] not in ('observation_granted',)]
        common = [t for t in dict.fromkeys(common) if t]
        if common:
            parts.append('<h3>Для всех</h3><ul>' + ''.join(f'<li>{esc(t)}</li>' for t in common) + '</ul>')
        lines = [m for m in run.messages if m.get('window_idx') == w]
        if lines:
            parts.append('<h3>Гостиная</h3><ul class=chat>' + ''.join(
                f"<li><b>{esc(run.sender(m))}</b>{' (приватно)' if m.get('channel') == 'whisper' else ''}: {esc(m.get('text'))}</li>"
                for m in lines) + '</ul>')
        for p in run.players:
            acts = [a for a in rep['actions'] if a['window'] == w and a['player'] == p['key']]
            # What came to this player alone and not as the answer to a move of theirs: a letter offered, a note.
            answered = {i for a in acts for i in a.get('events', [])}
            personal = [t for t in dict.fromkeys(run.event_text(e) for e in run.private.get(p['key'], [])
                        if e.get('window_idx') == w and e['event_id'] not in answered and e['kind'] not in PLAIN_KINDS) if t]
            if not acts and not personal:
                continue
            place = next((a['location'] for a in reversed(acts) if a.get('location')), None)
            parts.append(f"<h3>{esc(p['name'])} — {esc(run.hero(p['hero']))}"
                         + (f" <small>· {esc(run.places.get(place, place))}</small>" if place else '') + '</h3><ul class=acts>'
                         + ''.join(f'<li><b>Лично</b> {esc(t)}</li>' for t in personal)
                         + ''.join(action_line(run, a) for a in acts) + '</ul>')
        shots = sorted((run.folder / 'windows').glob(f'w{w:02d}_p*.png'))
        if shots:
            parts.append(shot_grid(run, 'Телефоны в конце окна', shots))
        parts.append('</section>')

    parts.append('<section class=window><h2>Развязка</h2>')
    parts.append(denouement(run))
    shots = sorted((run.folder / 'windows').glob('end_p*.png'))
    if shots:
        parts.append(shot_grid(run, 'Телефоны после развязки', shots))
    parts.append('</section>')
    return '\n'.join(parts)


def denouement(run):
    """The postmortem the server opens to everyone after the final: verdict, key proofs, goals, who was who."""
    pm = run.players[0]['view']['self'].get('postmortem') or {}
    if not pm:
        return f'<p>{esc(final_line(run, run.report.get("final")))}</p>'
    out = [f"<p><b>{esc(FINAL_WORDS.get(pm.get('code'), pm.get('code')))}</b> {esc(text_of(pm.get('ending')))}</p>"]
    verdict = pm.get('verdict') or {}
    if verdict:
        how = {'final': 'итоговое слушание', 'hearing': 'слушание'}.get(verdict.get('via'), verdict.get('via'))
        found = next((e for e in run.events.values() if e['kind'] == 'npc_revealed'), None)
        if verdict.get('via') is None and found:
            # The turning point: the hidden one is found while the board already proves the truth — closed early.
            out.append(f"<p>Решение: без слушания. В окне {found['window_idx']} нашли "
                       f"{esc(run.who(found['payload'].get('character_id')))} "
                       f"({esc(run.places.get(found['payload'].get('location'), found['payload'].get('location')))}), "
                       "а улики на доске уже доказывали правду — по правилам дела это раскрытие.</p>")
        else:
            votes = f", голосов {verdict['votes']} из {verdict['voters']}" if verdict.get('votes') is not None else ''
            when = f" в окне {verdict['window_idx']}" if verdict.get('window_idx') else ''
            out.append(f"<p>Решение: {esc(how)}{esc(when)}, подозреваемый — "
                       f"{esc(run.who(verdict.get('suspect')))}{esc(votes)}.</p>")
        keys = verdict.get('key_proofs') or []
        if keys:
            out.append('<h3>Ключевые улики этого варианта</h3><ul>' + ''.join(
                f"<li>«{esc(k.get('title'))}» — {'на доске' if k.get('on_board') else '<span class=bad>не найдена или не выложена</span>'}</li>"
                for k in keys) + '</ul>')
    out.append(f"<p>Правда: {esc(text_of(pm.get('variant_final_text')))}</p>")
    art = (pm.get('variant_art') or {}).get('url', '')
    local = NIGHT / art[len('/app/night/'):] if art.startswith('/app/night/') else None
    if local and local.exists():
        out.append(f"<img class=wide src={local.as_uri()!r}>")
    goals = {g['account_id']: g['met'] for g in pm.get('goal_results') or []}
    out.append('<h3>Кто был кем</h3><ul>')
    for c in pm.get('cast') or []:
        p = next((p for p in run.players if p['view']['self'].get('account_id') == c.get('account_id')), None)
        who = f"{run.hero(c['character_id'])} {(run.looks.get(c['character_id']) or {}).get('name', '')}".strip()
        role = ', '.join(x for x in (FACTION_WORDS.get(c.get('faction'), c.get('faction')), PART_WORDS.get(c.get('part'))) if x)
        player = f"игрок {p['name']}" if p else 'ведёт игра'
        goal = '' if c.get('account_id') not in goals else (' · цель выполнена' if goals[c['account_id']] else ' · цель не выполнена')
        out.append(f"<li><b>{esc(who)}</b> — {esc(player)}, {esc(role)}{esc(goal)}</li>")
    out.append('</ul>')
    return ''.join(out)


def player_name(run, shot: Path):
    key = shot.stem.split('_')[-1]
    p = next((p for p in run.players if p['key'] == key), None)
    return f"{p['name']} — {run.hero(p['hero'])}" if p else key


def final_line(run, final):
    if not final:
        return 'Дело не дошло до развязки.'
    text = text_of(final.get('body')) or text_of(final.get('text')) or ''
    solved = final.get('solved') if 'solved' in final else final.get('outcome')
    head = {True: 'Дело раскрыто.', False: 'Дело не раскрыто.'}.get(solved, f'Итог: {solved}.' if solved else '')
    return f'{head} {text}'.strip() or json.dumps(final, ensure_ascii=False)[:600]


CSS = """
@page { size: A4; margin: 14mm 12mm; }
body { font: 10.5pt/1.45 'Segoe UI', Arial, sans-serif; color: #1d1d1f; }
h1 { font-size: 22pt; margin: 0 0 4pt; } h2 { font-size: 15pt; margin: 14pt 0 6pt; border-bottom: 1.5pt solid #b07a2a; }
h3 { font-size: 11.5pt; margin: 10pt 0 3pt; color: #5a3d12; } small { color: #555; }
.sub { color: #666; margin: 0 0 10pt; } .note { background: #f6f0e4; padding: 6pt 8pt; border-radius: 4pt; }
section { page-break-before: always; } section.cover:first-child { page-break-before: auto; }
.cast { display: grid; grid-template-columns: 1fr 1fr; gap: 6pt 10pt; }
.seat { display: flex; gap: 6pt; align-items: flex-start; break-inside: avoid; }
.seat img { width: 54pt; height: 72pt; object-fit: cover; border-radius: 3pt; }
img.wide { width: 100%; max-height: 120mm; object-fit: cover; border-radius: 4pt; }
ul { margin: 2pt 0 4pt 14pt; padding: 0; } li { margin: 1pt 0; }
ul.ans { color: #333; list-style: '— '; } ul.ans li { font-size: 9.5pt; }
ul.chat li { list-style: none; margin-left: -10pt; }
.bad { color: #b3261e; font-weight: 600; }
.keep { break-inside: avoid; } .keep h3 { break-after: avoid; }
.shots { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8pt; }
ul.notes li { margin: 3pt 0; }
.shots figure { margin: 0; break-inside: avoid; } .shots img { width: 100%;
  object-position: top; border: .5pt solid #999; border-radius: 3pt; } figcaption { font-size: 8pt; color: #555; }
"""


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('runs', nargs='+')
    parser.add_argument('--case', default=str(stand.REPO / 'content' / 'night_city' / 'manor_lake.case.json'))
    parser.add_argument('--notes', help='a text file: one finding per line, printed on the first page')
    parser.add_argument('--out', default=str(stand.HOME / 'reports' / f'night-case-{datetime.now():%Y-%m-%d}.pdf'))
    args = parser.parse_args(argv)
    case = json.loads(Path(args.case).read_text(encoding='utf-8'))
    runs = [Run((Path(r) if Path(r).is_dir() else stand.HOME / "runs" / r).resolve(), case) for r in args.runs]
    out = Path(args.out).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    notes = ''
    if args.notes:
        lines = [l.strip() for l in Path(args.notes).read_text(encoding='utf-8').splitlines() if l.strip()]
        head, items = lines[0], lines[1:]
        notes = (f"<section class=cover><h1>{esc(head)}</h1><ul class=notes>"
                 + ''.join(f'<li>{esc(l.lstrip("- "))}</li>' for l in items) + '</ul></section>')
    # The page and its small JPEG copies are only for printing: they live in a temporary folder that goes with the run.
    global THUMBS
    with tempfile.TemporaryDirectory(prefix='nc-report-') as work:
        THUMBS = Path(work) / 'img'
        THUMBS.mkdir()
        page_html = Path(work) / 'page.html'
        page_html.write_bytes(('<!doctype html><meta charset=utf-8><title>Партии</title><style>' + CSS + '</style>' + notes
                               + chr(10).join(render_run(r) for r in runs)).encode('utf-8'))
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            browser = launch(p)
            page = browser.new_page()
            page.goto(page_html.as_uri())
            page.wait_for_load_state('networkidle')
            page.pdf(path=str(out), format='A4', print_background=True, prefer_css_page_size=True)
            browser.close()
    print('pdf', out, f'{out.stat().st_size // 1024} KB')


if __name__ == '__main__':
    main()
