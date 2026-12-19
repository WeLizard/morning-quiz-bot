"""The train at the halt «Деревня» (docs/tasks/FARM_KOMBINAT.md, «Железная дорога через всю игру»): the game's layers
checked against the picture.

    python scripts/art/village/preview_village_train.py [--at 0 1.5 4 7 10]

The game draws the train (village-rail.svg #vr-train) over the painted village and the platform with the near lamp
(#vr-front) over the train (app.js villageRail). train_check.js renders village.js with the same inputs as build_village.py,
lays the layers the same way with the train that many tiles along the line toward the city, and compares that with
village.js painting the train into the picture by depth (opts.trainAt). Where they differ, something of the village stands in
front of the line and the game would draw the train over it. The edge band (the picture's edge shade; the game fades the train
out there with a mask) is not compared.

Writes .local/rail-route/village-train/at-<d>.png: reference | game | the differing pixels marked, around the train.
Exit code 1 if any position differs by more than antialiasing.
"""
from __future__ import annotations

import argparse
import base64
import io
import sys

from PIL import Image

import build_village
import harness

OUT = harness.ROOT / '.local' / 'rail-route' / 'village-train'
LIMIT = 150   # differing pixels per position allowed: antialiasing along the edges of the layers


def _img(data_url: str) -> Image.Image:
    return Image.open(io.BytesIO(base64.b64decode(data_url.split(',', 1)[1]))).convert('RGB')


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--at', type=float, nargs='+', default=[0, 1.5, 4, 7, 10], help='tiles along the line toward the city')
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob('at-*.png'):
        old.unlink()
    base = {'targets': build_village.walk_targets(), 'buttons': build_village.app_buttons(), 'badge': build_village.festival_badge()}
    res = harness.run('train_check.js', {'base': base, 'at': a.at})
    if res['problems']:
        print('generator problems:', *res['problems'], sep='\n  ')
    bad = []
    for shot in res['shots']:
        d = shot['d']
        parts = [_img(shot[k]) for k in ('reference', 'game', 'diff')]
        w, h = parts[0].size
        sheet = Image.new('RGB', (w * 3 + 40, h), 'white')
        for i, im in enumerate(parts):
            sheet.paste(im, (i * (w + 20), 0))
        path = OUT / f'at-{d:g}.png'
        sheet.save(path)
        print(f'train {d:g} tiles along: {shot["differing"]} differing px {shot["box"] or ""} -> {path}')
        if shot['differing'] > LIMIT:
            bad.append(d)
    if bad:
        print('the game draws the train over something in front of the line at', bad)
        return 1
    print('ok: the layers match the picture')
    return 0


if __name__ == '__main__':
    sys.exit(main())
