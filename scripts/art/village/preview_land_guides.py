"""Preview of the far lands' residents (land_guides.js) for the owner's approval.

    python scripts/art/village/preview_land_guides.py

Writes into .local/village-generator/land-guides-preview/: a sheet with every resident ×5 next to two village residents and
a guest for scale, day and night, and a row at game scale. Checks two identical runs and that no figure carries raster or
style. Nothing is written into qw_farm/static (build_far_lands.py --install puts them into the far lands manifest).
"""
from __future__ import annotations

import html
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harness  # noqa: E402
from harness import ROOT  # noqa: E402

HERE = Path(__file__).resolve().parent
OUT = ROOT / '.local' / 'village-generator' / 'land-guides-preview'
UNIT = 40 / 36
SCALE_REF = ['Агата', 'Филиныч']


def render() -> tuple[dict, dict, dict, dict]:
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / 'probe.js').write_text(
        "import {landGuideSvgs,LAND_GUIDE_NAMES} from '/shared/land_guides.js';import {residentSvgs} from '/shared/residents.js';"
        "import {guestSvgs} from '/shared/guests.js';"
        "export function render(){return {guides:landGuideSvgs(),names:LAND_GUIDE_NAMES,residents:residentSvgs(),guests:guestSvgs()};}",
        encoding='utf-8')
    previous = harness.GEN
    try:
        harness.GEN = OUT
        a = harness.run('probe.js', {}, mounts={'/shared/': HERE})
        b = harness.run('probe.js', {}, mounts={'/shared/': HERE})
    finally:
        harness.GEN = previous
    assert a == b, 'figure generation must be deterministic'
    for gid, svg in a['guides'].items():
        doc = ET.fromstring(svg)
        assert not doc.findall('.//{http://www.w3.org/2000/svg}image'), gid
        assert 'style=' not in svg and '<style' not in svg, gid
    return a['guides'], a['names'], a['residents'], a['guests']


def sheet(guides, names, residents, guests, night: bool) -> str:
    bg, ink, ground = ('#26352e', '#e8e4d8', '#33463c') if night else ('#e9efd8', '#3b3a36', '#d9e4c0')
    big = 5
    fig = lambda svg: f'<div class="fig" style="width:{36 * big}px;height:{54 * big}px">{svg}</div>'
    cells = [f'<figure class="ref">{fig(residents[n])}<figcaption>{html.escape(n)}<br><small>житель деревни</small></figcaption></figure>'
             for n in SCALE_REF]
    cells.append(f'<figure class="ref">{fig(guests["egg_pushok"])}<figcaption>Барсук Пушок<br><small>гость деревни</small></figcaption></figure>')
    cells += [f'<figure>{fig(svg)}<figcaption>{html.escape(names[g])}</figcaption></figure>' for g, svg in guides.items()]
    small = ''.join(f'<span class="fig" style="width:{36 * UNIT:.1f}px;height:{54 * UNIT:.1f}px">{svg}</span>'
                    for svg in [*guides.values(), residents[SCALE_REF[0]], residents[SCALE_REF[1]]])
    return f'''<!doctype html><meta charset="utf-8"><style>
body{{margin:0;padding:18px 22px;background:{bg};color:{ink};font:14px/1.25 system-ui,sans-serif}}
h1{{font-size:18px;margin:0 0 10px}} h2{{font-size:14px;margin:16px 0 6px;opacity:.8}}
.grid{{display:grid;grid-template-columns:repeat(6,{36 * big}px);gap:8px 14px}}
figure{{margin:0;text-align:center}} figure.ref{{opacity:.8}}
.fig{{display:inline-block;background:radial-gradient(ellipse 60% 9% at 50% 92%,{ground},transparent)}} .fig svg{{width:100%;height:100%}}
figcaption{{font-size:13px}} small{{opacity:.7}}
.row{{display:flex;gap:18px;align-items:flex-end;padding:10px 14px;background:{ground};border-radius:12px}}
</style><h1>Жители дальних земель — {"ночь" if night else "день"}</h1><div class="grid">{"".join(cells)}</div>
<h2>В масштабе игры (телефон); в конце — жители деревни</h2><div class="row">{small}</div>'''


def main() -> None:
    guides, names, residents, guests = render()
    for night in (False, True):
        path = OUT / f'land-guides-{"night" if night else "day"}.png'
        harness.screenshot(sheet(guides, names, residents, guests, night), path, (1240, 760))
        print(path)


if __name__ == '__main__':
    main()
