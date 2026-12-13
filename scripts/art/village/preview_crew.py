"""Preview sheet of the redrawn farm crew (qw_farm/static/crew_art.js): each helper today, the new figure at rest and at
work, and a corner of the farm with the crew by the barn, today and redrawn.

    python scripts/art/village/preview_crew.py

Writes .local/crew-preview/sheet.png and a night version (the farm's dusk tint) sheet-night.png.
"""
from __future__ import annotations

import harness

OUT = harness.ROOT / '.local' / 'crew-preview'


def main(scale: int = 2):
    OUT.mkdir(parents=True, exist_ok=True)
    sheet = harness.run('crew_sheet.js', {'scale': scale}, viewport=(1200, 900))
    (OUT / 'sheet.png').write_bytes(sheet['sheet'])
    print(OUT / 'sheet.png')


if __name__ == '__main__':
    main()
