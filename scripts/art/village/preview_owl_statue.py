"""Close-up sheet of Филиныч's statue («Неделя Филиныча», qw_farm/login_week.py STATUE; art in
qw_farm/static/owl_statue_art.js), next to the farm trophies it is drawn after.

    python scripts/art/village/preview_owl_statue.py

Writes .local/owl-statue-preview/sheet.png (trophies above, the four tiers below) and statues-closeup.png (the
tiers only). The statue on a real farm: tests/ui/farm_shots.py, scenario «statue».
"""
from __future__ import annotations

import harness

OUT = harness.ROOT / '.local' / 'owl-statue-preview'


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    sheet = harness.run('owl_statue_sheet.js', {'scale': 5})
    assert sheet == harness.run('owl_statue_sheet.js', {'scale': 5}), 'the sheet is not deterministic'
    (OUT / 'sheet.png').write_bytes(sheet['sheet'])
    from PIL import Image
    im = Image.open(OUT / 'sheet.png')
    im.crop((0, im.height // 2, im.width, im.height)).save(OUT / 'statues-closeup.png')
    print(OUT)


if __name__ == '__main__':
    main()
