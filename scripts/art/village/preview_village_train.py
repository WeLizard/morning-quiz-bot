"""The train at the halt «Деревня» (docs/tasks/FARM_KOMBINAT.md, «Железная дорога через всю игру»): the game's layers
checked against the picture.

    python scripts/art/village/preview_village_train.py [--at 0 1.5 4 7 10]
    python scripts/art/village/preview_village_train.py --order crates:#c8452f    # the train with the player's order

The game draws the train (village-rail.svg #vr-train) over the painted village and the platform with the near lamp
(#vr-front) over the train (app.js villageRail). train_check.js renders village.js with the same inputs as build_village.py,
lays the layers the same way with the train that many tiles along the line toward the city, and compares that with
village.js painting the train into the picture by depth (opts.trainAt). Where they differ, something of the village stands in
front of the line and the game would draw the train over it. The edge band (the picture's edge shade; the game fades the train
out there with a mask) is not compared.

With --order the longer train is checked: the flat wagon of the player's order of the factory land behind the diesel
(#vr-train-crates / #vr-train-rolls, the load in the box's colour).

Writes .local/rail-route/village-train/at-<d>[-<cargo>].png: reference | game | the differing pixels marked, around the train.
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
    ap.add_argument('--order', help="the order's flat wagon, cargo:colour (rail.js CARGO), e.g. rolls:#d9667a")
    a = ap.parse_args()
    order = dict(zip(('cargo', 'col'), a.order.split(':', 1))) if a.order else None
    tail = f'-{order["cargo"]}' if order else ''
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob(f'at-*{tail}.png' if tail else 'at-*[0-9].png'):
        old.unlink()
    base = {'targets': build_village.walk_targets(), 'buttons': build_village.app_buttons(), 'badge': build_village.festival_badge()}
    res = harness.run('train_check.js', {'base': base, 'at': a.at, 'order': order})
    if res['problems']:
        print('generator problems:', *res['problems'], sep='\n  ')
    bad = []
    for shot in res['shots']:
        d = shot["d"] + 0   # -0 from the page reads as 0
        parts = [_img(shot[k]) for k in ('reference', 'game', 'diff')]
        w, h = parts[0].size
        sheet = Image.new('RGB', (w * 3 + 40, h), 'white')
        for i, im in enumerate(parts):
            sheet.paste(im, (i * (w + 20), 0))
        path = OUT / f'at-{d:g}{tail}.png'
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
