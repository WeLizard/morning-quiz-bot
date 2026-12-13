"""Preview sheet of the redrawn farm crew (qw_farm/static/crew_art.js): each helper today, the new figure at rest and at
work, and a corner of the farm with the crew by the barn, today and redrawn.

    python scripts/art/village/preview_crew.py

    python scripts/art/village/preview_crew.py --zoom   # close-ups: zoom-<id>.png, rest left, work right, at 8x
    python scripts/art/village/preview_crew.py --icons [--install]   # catalogue icons: icons.png; --install writes icons.svg

Writes .local/crew-preview/sheet.png.
"""
from __future__ import annotations

import sys

import harness

OUT = harness.ROOT / '.local' / 'crew-preview'


def main(scale: int = 2):
    OUT.mkdir(parents=True, exist_ok=True)
    if '--icons' in sys.argv:
        res = harness.run('crew_icons.js', {}, viewport=(1600, 700))
        (OUT / 'icons.png').write_bytes(res['preview'])
        print(OUT / 'icons.png')
        if '--install' in sys.argv:
            harness.install_icons(res['symbols'])
            print(harness.STATIC / 'icons.svg')
        return
    if '--zoom' in sys.argv:
        for cid, png in harness.run('crew_sheet.js', {'zoom': 8}, viewport=(1200, 900)).items():
            (OUT / f'zoom-{cid}.png').write_bytes(png)
            print(OUT / f'zoom-{cid}.png')
        return
    sheet = harness.run('crew_sheet.js', {'scale': scale}, viewport=(1200, 900))
    (OUT / 'sheet.png').write_bytes(sheet['sheet'])
    print(OUT / 'sheet.png')


if __name__ == '__main__':
    main()
