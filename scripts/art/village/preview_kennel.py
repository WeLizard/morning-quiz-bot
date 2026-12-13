"""Preview sheet of Пёс Дружок's kennel (qw_farm/static/kennel_art.js): a farm corner with the barn and the resting
crew as it is today next to the same corner with the kennel, by day and at night, plus close-ups.

    python scripts/art/village/preview_kennel.py

Writes .local/kennel-preview/sheet.png.
"""
from __future__ import annotations

import harness

OUT = harness.ROOT / '.local' / 'kennel-preview'


def main(scale: int = 2):
    OUT.mkdir(parents=True, exist_ok=True)
    sheet = harness.run('kennel_sheet.js', {'scale': scale}, viewport=(980, 900))
    (OUT / 'sheet.png').write_bytes(sheet['sheet'])
    print(OUT / 'sheet.png')


if __name__ == '__main__':
    main()
