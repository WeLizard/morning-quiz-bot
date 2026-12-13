"""Preview of «Призвания» for the owner's review (docs/tasks/FARM_CALLINGS.md): the nine emblems (qw_farm/static/calling_art.js)
and two panel screens drawn with the farm's real stylesheets — the choice at level 50 and «Твоё призвание» at rank 4.
The screens are a mock-up of the proposal: texts and numbers come from the document, not from game code.

    python scripts/art/village/preview_callings.py

Writes .local/callings-preview/: emblems.png and choose / choose-end (scrolled) / mine-<width>-<day|night>.png.
"""
from __future__ import annotations

import json

import harness

OUT = harness.ROOT / '.local' / 'callings-preview'
MOUNTS = {'/app/shell/': harness.ROOT / 'web' / 'shell'}
SIZES = ((390, 844), (360, 780))

# id, name, what feeds the rank, the bonus per rank, the four titles (ranks 1–3, 4–6, 7–9, 10)
CALLINGS = [
    ('breeder', 'Селекционер', 'урожай грядок, сада и плантаций', 'урожай грядок, сада и плантаций',
     ('Юный селекционер', 'Селекционер', 'Мастер сортов', 'Академик полей')),
    ('rancher', 'Заводчик', 'животные, сыроварня, колбасный цех, коптильня', 'продукция животных',
     ('Юный заводчик', 'Заводчик', 'Мастер пород', 'Хозяин выставки')),
    ('dyer', 'Красильщик-ткач', 'Красильня, прядильня, ткацкая, швейная', 'выход Красильни и ткачества',
     ('Подмастерье-красильщик', 'Красильщик-ткач', 'Мастер узоров', 'Хранитель красок')),
    ('innkeeper', 'Трактирщик', 'кухня, пекарня, чайная, погребок', 'выход кухни и пекарни',
     ('Поварёнок', 'Трактирщик', 'Мастер застолий', 'Душа праздника')),
    ('cartographer', 'Картограф', 'поездки, экспедиции, Дальние земли', 'время поездок и экспедиций',
     ('Следопыт', 'Путешественник', 'Картограф', 'Открыватель земель')),
    ('builder', 'Мастер-строитель', 'постройки, улучшения, стройки деревни', 'цена построек и улучшений',
     ('Подмастерье', 'Плотник', 'Мастер-строитель', 'Зодчий')),
    ('mechanic', 'Механизатор', 'поле и техника', 'урожай поля',
     ('Юный механик', 'Механизатор', 'Мастер машин', 'Главный механик')),
    ('energy', 'Энергетик', 'мельница, маслобойня, Бодрильня', 'выход мельниц и Бодрильни',
     ('Мельник', 'Энергетик', 'Мастер ветра и воды', 'Хозяин мельниц')),
    ('trader', 'Торговец', 'заказы жителей, обозы, контракты, ряды', 'монеты за заказы жителей',
     ('Коробейник', 'Торговец', 'Купец', 'Купец первой гильдии')),
]

PAGE = '''<!doctype html><html lang="ru" data-farm-theme="%(theme)s"><head><meta charset="utf-8">
<link rel="stylesheet" href="/app/shell/qw-tokens.css"><link rel="stylesheet" href="/app/shell/qw-shell.css">
<link rel="stylesheet" href="/static/style.css">
<style>
html,body{margin:0;height:100%%}body{background:#b7cf98}:root[data-farm-theme=night] body{background:#2b3d33}
.calling-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:4px 0 12px}
.calling-tile{display:flex;flex-direction:column;align-items:center;gap:4px;min-height:44px;padding:8px 4px 6px;border:1px solid var(--line);border-radius:12px;background:var(--surface,#fff);font-size:12px;font-weight:650;line-height:1.2;text-align:center;color:var(--ink)}
.calling-tile svg{width:44px;height:44px}
.calling-tile[aria-pressed=true]{border-color:var(--green);box-shadow:0 0 0 2px var(--green) inset}
.calling-facts{margin:6px 0 10px;padding-left:18px;font-size:12.5px;line-height:1.55}
.calling-facts li{margin:2px 0}
.calling-ranks{list-style:none;margin:0;padding:0;font-size:12.5px;line-height:1.5}
.calling-ranks li{display:flex;gap:8px;padding:6px 0;border-top:1px dashed var(--line)}.calling-ranks li:first-child{border-top:0}
.calling-ranks b{flex:0 0 58px;color:var(--muted);font-weight:650}
.calling-ranks .is-done{color:var(--muted)}
.calling-sub{display:flex;align-items:center;gap:10px;padding:10px;border:1px dashed var(--line);border-radius:12px;font-size:12.5px;color:var(--muted)}
.calling-sub svg{width:36px;height:36px;opacity:.45;flex:none}
:root[data-farm-theme=night] .calling-tile{background:var(--surface)}
</style></head><body class="panel-open"><aside class="side-panel"><div class="panel-title"><div><div class="eyebrow">%(eyebrow)s</div><h2>%(title)s</h2></div>
<button class="panel-close">×</button></div><div class="panel-content" id="c"></div></aside>
<script type="module">
import {emblemSvg} from '/static/calling_art.js';
const C=%(callings)s, mode='%(mode)s', c=document.getElementById('c');
const el=(t,h,cls)=>{const n=document.createElement(t);if(h!=null)n.innerHTML=h;if(cls)n.className=cls;return n;};
const card=(title,sub,ico)=>{const s=el('section',null,'card'),h=el('div',null,'card-header');h.append(el('span',ico),el('div',`<strong>${title}</strong>${sub?`<small>${sub}</small>`:''}`));h.firstChild.style.display='flex';h.firstChild.querySelector('svg').style.cssText='width:40px;height:40px';s.append(h);return s;};
if(mode.startsWith('choose')){
 const intro=el('section',null,'card');
 intro.append(el('p','<strong>50 уровень — потолок фермы позади.</strong> Выбери призвание: ремесло, в котором ферма растёт дальше. Опыт своей ветки поднимает ранг призвания от 1 до 10, а уровни идут дальше, до 100.','note'));
 const g=el('div',null,'calling-grid');
 for(const [id,name] of C){const b=el('button',emblemSvg(id,44)+`<span>${name}</span>`,'calling-tile');b.setAttribute('aria-pressed',String(id==='breeder'));g.append(b);}
 intro.append(g);c.append(intro);
 const [id,name,feeds,bonus,titles]=C[0];
 const d=card(name,'грядки, сад и плантации',emblemSvg(id,40));
 d.append(el('ul',`<li>Ранг растёт от опыта: ${feeds}.</li><li>За каждый ранг: +1 %% — ${bonus} (до +10 %% на 10-м).</li><li>Титул над фермой: ${titles.join(' → ')}.</li><li>С 5-го ранга — второе призвание, вдвое медленнее.</li>`,'calling-facts'));
 const b=el('button','Выбрать: Селекционер','qw-btn primary wide');d.append(b);
 d.append(el('p','Сменить призвание можно раз в сезон. Очки прежнего не пропадают.','qw-btn-hint'));
 c.append(d);
 if(mode==='choose-end')c.scrollTop=c.scrollHeight;
}else{
 const [id,name,feeds,bonus,titles]=C[0];
 const m=card(titles[1],'ранг 4 из 10 · этот титул виден над фермой',emblemSvg(id,40));
 const bar=el('div',null,'progress-bar'),i=el('i');i.style.width='66%%';bar.append(i);
 m.append(bar,el('p','Очки ранга: 184 000 из 280 000 — опыт за урожай грядок, сада и плантаций.','note'));
 m.append(el('p','Сейчас: <strong>+4 %%</strong> к урожаю грядок, сада и плантаций.','note'));
 m.append(el('h3','Следующие ранги','subheading'));
 m.append(el('ol',`<li><b>Ранг 5</b><span>второе призвание, 5 золотых перьев</span></li><li><b>Ранг 6</b><span>+6 %%, 5 перьев</span></li><li><b>Ранг 7</b><span>титул «${titles[2]}»</span></li><li><b>Ранг 10</b><span>титул «${titles[3]}», затем звёзды мастерства</span></li>`,'calling-ranks'));
 c.append(m);
 const s=el('section',null,'card');s.append(el('h3','Второе призвание','subheading'));
 const sub=el('div',emblemSvg('rancher',36)+'<span>Откроется на 5-м ранге: вдвое медленнее и половина бонуса.</span>','calling-sub');s.append(sub);c.append(s);
}
</script></body></html>'''


def page(mode: str, theme: str) -> str:
    eyebrow, title = ('50 УРОВЕНЬ', 'Выбери призвание') if mode.startswith('choose') else ('УРОВЕНЬ 61', 'Твоё призвание')
    return PAGE % dict(theme=theme, mode=mode, eyebrow=eyebrow, title=title,
                       callings=json.dumps(CALLINGS, ensure_ascii=False))


EMBLEMS = '''<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;font:13px sans-serif">
<div id=g style="display:grid;grid-template-columns:repeat(3,200px);gap:16px;padding:16px;background:#fffaf0"></div>
<div id=n style="display:grid;grid-template-columns:repeat(9,64px);gap:8px;padding:16px;background:#26352e"></div>
<script type=module>
import {CALLING_ORDER,emblemSvg} from '/static/calling_art.js';
const names=%s;
for(const id of CALLING_ORDER){const d=document.createElement('div');d.innerHTML=emblemSvg(id,200)+`<div style="text-align:center">${names[id]}</div>`;g.append(d);
const s=document.createElement('div');s.innerHTML=emblemSvg(id,64);n.append(s);}
</script></body></html>'''


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    names = {c[0]: c[1] for c in CALLINGS}
    harness.screenshot(EMBLEMS % json.dumps(names, ensure_ascii=False), OUT / 'emblems.png', (680, 860))
    for mode in ('choose', 'choose-end', 'mine'):
        for w, h in SIZES:
            for theme in ('day', 'night'):
                harness.screenshot(page(mode, theme), OUT / f'{mode}-{w}-{theme}.png', (w, h), MOUNTS)
    print(OUT)


if __name__ == '__main__':
    main()
