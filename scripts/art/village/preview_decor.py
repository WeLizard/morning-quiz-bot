"""Preview of the far lands' awarded decor for the owner's approval: keepsakes (qw_farm/static/keepsake_art.js, part 4) or
festival decor (qw_farm/static/land_fest_art.js, part 5), the tapestries of the «Гобеленная» (tapestry_art.js), or the
festival fairs' decor (festival_art.js).

    python scripts/art/village/preview_decor.py [--set keepsakes|land_fests|tapestries|festivals]

Writes .local/village-generator/<set>-preview/<set>-{day,night}.png: each item large on farm grass and a strip at the farm's
scale next to farm decor. Nothing is written into qw_farm/static.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harness  # noqa: E402
from harness import ROOT  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--set', default='keepsakes', choices=['keepsakes', 'land_fests', 'tapestries', 'festivals'])
    a = ap.parse_args()
    out = ROOT / '.local' / 'village-generator' / f'{a.set.replace("_", "-")}-preview'
    out.mkdir(parents=True, exist_ok=True)
    for night in (False, True):
        res = harness.run('decor_sheet.js', {'night': night, 'set': a.set}, viewport=(1300, 900))
        path = out / f'{a.set}-{"night" if night else "day"}.png'
        path.write_bytes(res['sheet'])
        print(path)


if __name__ == '__main__':
    main()
