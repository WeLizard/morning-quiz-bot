"""Preview of the field machines (qw_farm/static/field_art.js) for the owner's approval.

    python scripts/art/village/preview_machines.py [--tag new] [--compare old]

Writes .local/field-machines/<tag>-{day,night}.png (machines_sheet.js: each machine at widths 1-3, at the game's scale,
turned, the side-list thumbnail, the truck and the tanker). --compare <tag> also writes <compare>-vs-<tag>-{day,night}.png:
the two sheets one above the other, to show «было → стало». Nothing is written into qw_farm/static.
"""
from __future__ import annotations

import argparse
import io
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harness  # noqa: E402
from harness import ROOT  # noqa: E402

OUT = ROOT / '.local' / 'field-machines'


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--tag', default='new', help='name of this render (e.g. old before a redraw, new after it)')
    ap.add_argument('--compare', help='an earlier tag to stack above this one')
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    for theme in ('day', 'night'):
        res = harness.run('machines_sheet.js', {'night': theme == 'night'}, viewport=(1600, 1500))
        path = OUT / f'{a.tag}-{theme}.png'
        path.write_bytes(res['sheet'])
        print(path)
        if a.compare:
            from PIL import Image
            old, new = Image.open(OUT / f'{a.compare}-{theme}.png'), Image.open(io.BytesIO(res['sheet']))
            both = Image.new('RGB', (max(old.width, new.width), old.height + new.height + 12), '#7a7a7a')
            both.paste(old, (0, 0))
            both.paste(new, (0, old.height + 12))
            cmp = OUT / f'{a.compare}-vs-{a.tag}-{theme}.png'
            both.save(cmp)
            print(cmp)


if __name__ == '__main__':
    main()
