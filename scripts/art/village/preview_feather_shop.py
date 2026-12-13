"""Preview sheet of «Лавка Филиныча» (docs/tasks/FARM_GOLDEN_FEATHERS.md, stage 2; art in feather_shop.js): Филиныч's
outfits in the hint bubble and in the village, the residents' statues and the gold decor, each next to what the game
has today.

    python scripts/art/village/preview_feather_shop.py

Writes .local/feather-shop-preview/sheet.png and one close-up per row (avatars, figures, statues, gold).
"""
from __future__ import annotations

import harness

OUT = harness.ROOT / '.local' / 'feather-shop-preview'
ROWS = ('avatars', 'figures', 'statues', 'gold')
HEIGHTS = (96, 118, 112, 118)   # feather_shop_sheet.js rows, each under a 14 px title
HEAD = 14


def main(scale: int = 4):
    OUT.mkdir(parents=True, exist_ok=True)
    sheet = harness.run('feather_shop_sheet.js', {'scale': scale})
    assert sheet == harness.run('feather_shop_sheet.js', {'scale': scale}), 'the sheet is not deterministic'
    (OUT / 'sheet.png').write_bytes(sheet['sheet'])
    from PIL import Image
    im = Image.open(OUT / 'sheet.png')
    y = 0
    for name, h in zip(ROWS, HEIGHTS):
        im.crop((0, y * scale, im.width, (y + HEAD + h) * scale)).save(OUT / f'{name}.png')
        y += HEAD + h
    print(OUT)


if __name__ == '__main__':
    main()
