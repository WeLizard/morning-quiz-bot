"""Preview of the far lands' festival dressing (FARM_DYEWORKS_AND_ENDGAME.md §4а.9 part 5 «События земель») for the owner's
approval: each land's built camp, its resident and the festival dressing beside them on the map, day and night.

    python scripts/art/village/build_far_lands.py --out F:/Temp/lands-out
    python scripts/art/village/preview_land_fests.py --lands F:/Temp/lands-out

Reads the build's world.png, camp-*-built.svg and fest-*.svg, and the residents from the installed manifest (qw_farm/static).
Writes .local/village-generator/land-fests-preview/map-{day,night}.png. Nothing is written into qw_farm/static.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harness  # noqa: E402
from harness import ROOT, STATIC  # noqa: E402

OUT = ROOT / '.local' / 'village-generator' / 'land-fests-preview'
K, BOX = 1.55, [-80, -100, 170, 130]          # far_lands.js: the camps' and the dressing's sprite box and scale
CROP = (520, 380)                              # canvas px around the camp and its dressing
FESTS = {'old_observatory': 'День космонавтики', 'stone_quarry': 'Весенний сев', 'flood_meadows': 'Иван Купала',
         'sea_coast': 'День рыбака', 'south_caravan': 'Спасы', 'mountain_pasture': 'Осенняя ярмарка',
         'steppe_kurgan': 'Посиделки', 'north_taiga': 'Новый год'}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--lands', required=True, help='the out dir of build_far_lands.py')
    a = ap.parse_args()
    src = Path(a.lands)
    man = json.loads((STATIC / 'far_lands_manifest.js').read_text(encoding='utf-8').split('export const FAR_LANDS = ', 1)[1].rstrip().rstrip(';'))
    gd = man['guides']
    gw, gh = gd['width'] / .75, gd['height'] / .75          # world units -> canvas px
    sw, sh = BOX[2] * K, BOX[3] * K
    ax, ay = -BOX[0] / BOX[2] * sw, -BOX[1] / BOX[3] * sh
    camps = {lid: [v / .75 for v in c['at']] for lid, c in man['camps']['sites'].items()}
    fests = json.loads((src / 'fests.json').read_text(encoding='utf-8'))   # the dressing's ground points, canvas px
    OUT.mkdir(parents=True, exist_ok=True)
    for night in (False, True):
        cells = []
        for lid, fest in FESTS.items():
            cx, cy = camps[lid]
            fx, fy = fests[lid]
            ox, oy = (cx + fx) / 2 - CROP[0] / 2 + 30, (cy + fy) / 2 - CROP[1] / 2 - 40
            ox, oy = min(max(0, ox), 3200 - CROP[0]), min(max(0, oy), 2400 - CROP[1])   # inside the world
            spr = lambda svg, x, y: (f'<div class="spr" style="left:{x - ax - ox:.1f}px;top:{y - ay - oy:.1f}px;width:{sw:.1f}px;'
                                     f'height:{sh:.1f}px">{svg}</div>')
            gx, gy = cx + man['camps']['width'] / .75 * .5, cy + 8
            guide = (f'<div class="spr" style="left:{gx - gd["anchor"][0] * gw - ox:.1f}px;top:{gy - gd["anchor"][1] * gh - oy:.1f}px;'
                     f'width:{gw:.1f}px;height:{gh:.1f}px">{gd["figures"][lid]}</div>')
            layers = [(cy, spr((src / f'camp-{lid}-built.svg').read_text(encoding='utf-8'), cx, cy)), (gy, guide),
                      (fy, spr((src / f'fest-{lid}.svg').read_text(encoding='utf-8'), fx, fy))]
            body = ''.join(h for _, h in sorted(layers, key=lambda t: t[0]))
            cells.append(f'<figure><div class="crop"><img src="/lands/world.png" style="left:{-ox:.0f}px;top:{-oy:.0f}px">{body}</div>'
                         f'<figcaption>{man["lands"][lid]["name"]} — {fest}</figcaption></figure>')
        page = f'''<!doctype html><meta charset="utf-8"><style>
body{{margin:0;padding:14px;background:{'#1d2622' if night else '#eef1e4'};color:{'#e8e4d8' if night else '#33402f'};font:600 15px system-ui}}
.grid{{display:grid;grid-template-columns:repeat(4,{CROP[0]}px);gap:12px}} figure{{margin:0}} figcaption{{padding:4px 2px}}
.crop{{position:relative;width:{CROP[0]}px;height:{CROP[1]}px;overflow:hidden;border-radius:10px;{'filter:brightness(.62) saturate(.8) hue-rotate(8deg);' if night else ''}}}
.crop img{{position:absolute;width:3200px;height:2400px}} .spr{{position:absolute}} .spr svg{{width:100%;height:100%;display:block}}
</style><div class="grid">{"".join(cells)}</div>'''
        path = OUT / f'map-{"night" if night else "day"}.png'
        harness.screenshot(page, path, (CROP[0] * 4 + 12 * 3 + 28, (CROP[1] + 30) * 2 + 12 + 28), mounts={'/lands/': src})
        print(path)


if __name__ == '__main__':
    main()
