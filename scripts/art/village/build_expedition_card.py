"""«Экспедиции» review: the menu card and the new item icons, farm on the left, new on the right.

python scripts/art/village/build_expedition_card.py [--out F:/.../expedition-preview]
Writes the review PNGs/HTML and expedition-card-inner.svg (the markup app.js keeps as EXPEDITION_CARD_ART).
Nothing in qw_farm/static is changed: the card goes into app.js by hand after the owner's approval.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
from pathlib import Path
import xml.etree.ElementTree as ET

import harness

# Existing farm items the new ones continue (left) and the new ones (right).
OLD = [('dye_indigo', 'Индиго'), ('dye_madder', 'Марена'), ('dye_saffron', 'Шафран'), ('herbs', 'Травы'), ('hay', 'Сено'),
       ('yarn', 'Пряжа'), ('indigo_linen', 'Синий лён'), ('madder_linen', 'Красный лён'), ('saffron_linen', 'Жёлтый лён'),
       ('fest_mas_flag', 'Флажок праздника'), ('fest_flw_ribbons', 'Ленты праздника')]
NEW = [('woad', 'Вайда'), ('madder_root', 'Корень марены'), ('saffron_stigma', 'Рыльца шафрана'),
       ('river_pearl', 'Речной жемчуг'), ('kurgan_bead', 'Бусина из кургана'), ('silk_skein', 'Моток шёлка'),
       ('indigo_yarn', 'Синяя пряжа'), ('madder_yarn', 'Красная пряжа'), ('saffron_yarn', 'Жёлтая пряжа'),
       ('festive_flags', 'Праздничные флажки'), ('festive_ribbons', 'Праздничные ленты'), ('festive_costume', 'Праздничный наряд')]
CARDS = [('FOREST_CARD_ART', 'Лес'), ('FIELDS_CARD_ART', 'Поля')]


def card_svg(inner):
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 68" preserveAspectRatio="xMidYMid slice">'
            '<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#dcebd1"/><stop offset="1" stop-color="#f3eacb"/></linearGradient></defs>'
            '<rect width="160" height="68" fill="url(#sky)"/>' + inner + '</svg>')


def icons(sprite, ids):
    return ''.join(f'<div class="it"><svg viewBox="0 0 48 48"><use href="#{i}"/></svg><span>{label}</span></div>' for i, label in ids)


def page(sprite, cards, new_card, night):
    tone = 'filter:brightness(.62) saturate(.82)' if night else ''
    row = ''.join(f'<div class="card">{card_svg(inner)}<span>{label}</span></div>' for inner, label in cards)
    return f'''<!doctype html><html lang="ru"><meta charset="utf-8"><title>Экспедиции · превью</title>
<style>*{{box-sizing:border-box}}body{{margin:0;padding:20px;background:{'#17251f' if night else '#f3f1e5'};color:{'#f3f1e5' if night else '#294633'};font:15px system-ui}}
h1{{font-size:22px;margin:0 0 4px}}p{{margin:0 0 14px;line-height:1.45}}h2{{font-size:16px;margin:0 0 10px}}
.pair{{display:grid;grid-template-columns:1fr 1fr;gap:18px}}.cards{{display:flex;gap:8px;flex-wrap:wrap;{tone}}}
.card{{width:132px;border-radius:11px;overflow:hidden;border:1px solid #91a078;background:#fff9ec;display:flex;flex-direction:column}}.card svg{{width:100%;display:block;aspect-ratio:160/68}}
.card span{{font-weight:700;font-size:13px;padding:2px 6px 4px;color:#2d4934}}.big{{width:100%;max-width:520px;border-radius:14px;overflow:hidden;{tone}}}.big svg{{width:100%;display:block}}
.grid{{display:grid;grid-template-columns:repeat(auto-fill,minmax(78px,1fr));gap:8px;{tone}}}.it{{background:#fff9ec;border:1px solid #d9d2b6;border-radius:10px;padding:6px 4px;text-align:center;color:#2d4934}}
.it svg{{width:44px;height:44px;display:block;margin:0 auto 3px}}.it span{{font-size:11px;line-height:1.2;display:block}}
@media(max-width:700px){{body{{padding:12px}}.pair{{grid-template-columns:1fr}}.card{{width:104px}}}}</style>
<div hidden>{sprite}</div>
<h1>Экспедиции · превью арта</h1><p>{'ночь · тонировка превью' if night else 'день'}. Слева — то, что уже есть на ферме, справа — новое. В игру не подключено.</p>
<div class="pair"><section><h2>Ферма · карточки «За околицей»</h2><div class="cards">{row}</div></section>
<section><h2>Новое · карточка «Экспедиции»</h2><div class="cards">{row}<div class="card">{card_svg(new_card)}<span>Экспедиции</span></div></div></section></div>
<h2 style="margin-top:18px">Карточка крупно</h2><div class="big">{card_svg(new_card)}</div>
<div class="pair" style="margin-top:18px"><section><h2>Ферма · красители, ткани, праздник</h2><div class="grid">{icons(sprite, OLD)}</div></section>
<section><h2>Новое · сырьё, находки, пряжа, праздничное</h2><div class="grid">{icons(sprite, NEW)}</div></section></div></html>'''


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out', type=Path, default=harness.ROOT.resolve() / '.local' / 'expedition-preview')
    args = p.parse_args()
    out = args.out.resolve()
    if os.name == 'nt' and out.drive.upper() != 'F:':
        raise SystemExit('Preview output must be on F:')
    out.mkdir(parents=True, exist_ok=True)
    first, second = harness.run('expedition_card.js', {}), harness.run('expedition_card.js', {})
    if first != second:
        raise RuntimeError('Generator output is not deterministic')
    root = ET.fromstring(first['svg'])
    assert not root.findall('.//{http://www.w3.org/2000/svg}image') and 'data:image' not in first['svg']
    (out / 'expedition-card.svg').write_text(first['svg'], encoding='utf-8')
    (out / 'expedition-card-inner.svg').write_text(first['inner'], encoding='utf-8')
    source = (harness.STATIC / 'app.js').read_text(encoding='utf-8')
    cards = []
    for const, label in CARDS:
        m = re.search(r'const ' + const + r"""=(['"])(.+?)\1;""", source)
        if not m:
            raise RuntimeError(f'{const} declaration changed')
        cards.append((m[2].replace('\\"', '"'), label))
    sprite = (harness.STATIC / 'icons.svg').read_text(encoding='utf-8')
    ids = {n.attrib.get('id') for n in ET.fromstring(sprite).iter()}
    missing = [i for i, _ in OLD + NEW if i not in ids]
    if missing:
        raise RuntimeError(f'icons.svg has no {missing}')
    for w, h in [(375, 812), (390, 844), (1280, 800)]:
        for night in (False, True):
            name = f'comparison-{w}x{h}-' + ('night' if night else 'day')
            html = page(sprite, cards, first['inner'], night)
            (out / (name + '.html')).write_text(html, encoding='utf-8')
            harness.screenshot(html, out / (name + '.png'), (w, h), dpr=1)
    harness.screenshot('<html><body style="margin:0;background:#f3f1e5">' + card_svg(first['inner']) + '</body></html>',
                       out / 'expedition-closeup.png', (960, 408))
    manifest = {'status': 'preview_only_owner_review_required', 'viewBox': [0, 0, 160, 68],
                'svg_sha256': hashlib.sha256(first['svg'].encode()).hexdigest(), 'svg_bytes': len(first['svg'].encode()),
                'deterministic': True, 'source_functions': ['FarmScene.poly/line/ellipse/shadow'], 'icons_new': [i for i, _ in NEW]}
    (out / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(out)


if __name__ == '__main__':
    main()
