"""Preview of the far lands' keepsakes (qw_farm/static/keepsake_art.js) for the owner's approval.

    python scripts/art/village/preview_keepsakes.py

Writes .local/village-generator/keepsakes-preview/keepsakes-{day,night}.png: each keepsake large on farm grass and a strip at
the farm's scale next to farm decor. Nothing is written into qw_farm/static.
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harness  # noqa: E402
from harness import ROOT  # noqa: E402

OUT = ROOT / '.local' / 'village-generator' / 'keepsakes-preview'


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for night in (False, True):
        res = harness.run('keepsakes_sheet.js', {'night': night}, viewport=(1300, 900))
        path = OUT / f'keepsakes-{"night" if night else "day"}.png'
        path.write_bytes(res['sheet'])
        print(path)


if __name__ == '__main__':
    main()
