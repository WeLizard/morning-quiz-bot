"""Icons of the «Заводская слобода» goods, stage 1 (docs/tasks/FARM_KOMBINAT.md): symbols for qw_farm/static/icons.svg.

    python scripts/art/village/kombinat_icons.py            # -> .local/kombinat-preview/goods-sheet.png (sheet for the owner)
    python scripts/art/village/kombinat_icons.py --install  # also add/refresh the symbols in icons.svg

Flat 48×48 symbols in the style of the calling goods (scripts/art/callings/goods_icons.py): a thin dark outline and a soft
ground shadow. The canning and the dairy goods stand in one wooden crate, so a box reads as a box of the factory; what is in
it differs by shape and colour (red tins, green jars, orange jars, blue tins, yellow wheels, white curd). The textile goods
are big rolls of cloth lying on their side, the cut end showing the wound layers. The colours are the ones of the catalog
(``KOMBINAT_BOX_ROWS``), so the goods read the same in the store and on the factory's sheets.
"""
from __future__ import annotations

import argparse
from pathlib import Path

import harness

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / '.local' / 'kombinat-preview'
SHADOW = '<ellipse cx="24" cy="43" rx="{rx}" ry="2.6" fill="#00000014"/>'
SHINE = 'stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" fill="none" opacity=".8"'
WOOD, WOOD_DARK, WOOD_LINE = '#d9b27a', '#8a5f34', '#b08450'


def crate(plate: str) -> str:
    """The front of the crate (over the contents): boards, the corner posts and the product's plate."""
    return ('<path d="M6 27h36v13H6Z" fill="%s" stroke="%s" stroke-width="1.4" stroke-linejoin="round"/>' % (WOOD, WOOD_DARK)
            + '<path d="M6.8 33.5h34.4" stroke="%s" stroke-width="1.1"/>' % WOOD_LINE
            + '<path d="M9.5 27.6v11.8M38.5 27.6v11.8" stroke="%s" stroke-width="1.6"/>' % WOOD_LINE
            + plate)


def plate(fill: str, mark: str) -> str:
    return f'<path d="M17 29.6h14v8.2H17Z" fill="{fill}" stroke="#5b4630" stroke-width=".9"/>{mark}'


def tins(body: str, band: str, edge: str) -> str:
    """Three tins standing in the crate: the body, a label band, the tin lid."""
    out = []
    for x in (8.5, 19, 29.5):
        out.append(f'<path d="M{x} 15.5h10v12h-10Z" fill="{body}" stroke="{edge}" stroke-width="1.2"/>'
                   f'<path d="M{x} 20h10v3.4h-10Z" fill="{band}"/>'
                   f'<ellipse cx="{x + 5}" cy="15.5" rx="5" ry="1.9" fill="#d3d9da" stroke="#6c7476" stroke-width="1"/>')
    return ''.join(out)


def jars(fruit: str, fruit_edge: str, lid: str, shape: str) -> str:
    """Three glass jars with the fruit inside and coloured lids."""
    out = []
    for x in (8.5, 19, 29.5):
        cx = x + 5
        inside = (f'<path d="M{cx - 2.2} 25.6c-1.2-3 .1-6.6 1.2-8.2 1 1.6 1.6 5.2 1 8.2Z M{cx + .6} 25.8c-.4-2.6.4-6 1.6-7.4 .8 1.8.8 5.2-.2 7.4Z" fill="{fruit}" stroke="{fruit_edge}" stroke-width=".7"/>'
                  if shape == 'cucumber' else
                  f'<path d="M{x + .8} 19.4h8.4v7.4h-8.4Z" fill="{fruit}" opacity=".55"/>'
                  f'<circle cx="{cx - 1.8}" cy="23.4" r="2" fill="{fruit}" stroke="{fruit_edge}" stroke-width=".7"/>'
                  f'<circle cx="{cx + 1.9}" cy="21.4" r="2" fill="{fruit}" stroke="{fruit_edge}" stroke-width=".7"/>')
        out.append(f'<path d="M{x} 17.5q0-1.6 1.6-1.6h6.8q1.6 0 1.6 1.6v10h-10Z" fill="#e4efe9" stroke="#5d7d72" stroke-width="1.1"/>'
                   + inside
                   + f'<path d="M{x - .4} 13.6h10.8v2.8h-10.8Z" fill="{lid}" stroke="#5b4630" stroke-width=".9"/>'
                   f'<path d="M{x + 1.6} 18.4v5" {SHINE}/>')
    return ''.join(out)


def roll(body: str, edge: str, end: str, pattern: str) -> str:
    """A roll of cloth on its side, lying on the ground: the body, the pattern, the cut end with the wound layers and the core."""
    return (SHADOW.format(rx=19) + '<g transform="translate(0 6)">'
            + f'<path d="M8 17h28a6 9 0 0 1 0 18H8a6 9 0 0 1 0-18Z" fill="{body}" stroke="{edge}" stroke-width="1.4"/>'
            + pattern
            + f'<ellipse cx="36" cy="26" rx="6" ry="9" fill="{end}" stroke="{edge}" stroke-width="1.4"/>'
            + f'<path d="M36 19.6a3.6 6.2 0 1 1 0 12.6a2.6 4.6 0 1 1 0-9.2a1.4 2.2 0 1 1 0 4.4" fill="none" stroke="{edge}" stroke-width=".9"/>'
            + '<ellipse cx="36" cy="26" rx="1.3" ry="2" fill="#8a5f34"/>'
            + f'<path d="M10 20.4h22" {SHINE}/></g>')


ICONS = {
    # the canning line: red tins of tomato paste, the plate with a tomato
    'tomato_paste_box': SHADOW.format(rx=19) + tins('#c8452f', '#f4ede0', '#7a2a1e') + crate(plate(
        '#f4ede0', '<circle cx="24" cy="34" r="2.6" fill="#c8452f" stroke="#7a2a1e" stroke-width=".7"/>'
                   '<path d="M22.6 31.4l1.4 1 1.4-1" fill="none" stroke="#4f7a46" stroke-width="1"/>')),
    # green cucumbers in glass jars under gold lids
    'cucumber_jar_box': SHADOW.format(rx=19) + jars('#5f9a48', '#36612a', '#c9a33a', 'cucumber') + crate(plate(
        '#f4ede0', '<path d="M20.4 34.8q3.6-3.6 7.2-2.2" fill="none" stroke="#5f9a48" stroke-width="2.2" stroke-linecap="round"/>')),
    # orange apricot compote in jars under red lids
    'apricot_compote_box': SHADOW.format(rx=19) + jars('#e59a3a', '#9a5a1a', '#c8452f', 'apricot') + crate(plate(
        '#f4ede0', '<circle cx="24" cy="33.8" r="2.6" fill="#e59a3a" stroke="#9a5a1a" stroke-width=".7"/>'
                   '<path d="M24 31.2v5.2" stroke="#9a5a1a" stroke-width=".6"/>')),
    # the dairy line: blue tins of condensed milk with the white band
    'condensed_milk_box': SHADOW.format(rx=19) + tins('#4f7fb0', '#f4f1e6', '#2f4f6e') + crate(plate(
        '#4f7fb0', '<path d="M17.6 32.4h12.8v2.6H17.6Z" fill="#f4f1e6"/>')),
    # two yellow cheese heads in the crate
    'cheese_head_box': SHADOW.format(rx=19)
    + '<path d="M9 18v6c0 2 4.2 3.4 9 3.4s9-1.4 9-3.4v-6Z" fill="#e2b347" stroke="#8f6a22" stroke-width="1.2"/>'
      '<ellipse cx="18" cy="18" rx="9" ry="3.2" fill="#f2d37e" stroke="#8f6a22" stroke-width="1.2"/>'
      '<path d="M21 15v6c0 2 4.2 3.4 9 3.4s9-1.4 9-3.4v-6Z" fill="#e2b347" stroke="#8f6a22" stroke-width="1.2"/>'
      '<ellipse cx="30" cy="15" rx="9" ry="3.2" fill="#f2d37e" stroke="#8f6a22" stroke-width="1.2"/>'
      + crate(plate('#f2d37e', '<circle cx="21.6" cy="33.2" r="1.1" fill="#c98f2a"/><circle cx="25.4" cy="34.8" r=".9" fill="#c98f2a"/>'
                                '<circle cx="26.6" cy="31.8" r=".8" fill="#c98f2a"/>')),
    # white curd in cheesecloth bundles tied at the top
    'cottage_cheese_box': SHADOW.format(rx=19)
    + ''.join(f'<path d="M{x} 27.5c-1.6-6 1.4-10 6-10.4 4.6.4 7.6 4.4 6 10.4Z" fill="#f4f1e6" stroke="#8f8a78" stroke-width="1.2"/>'
              f'<path d="M{x + 4.6} 17.6q1.4-1.8 2.8 0" fill="none" stroke="#8f8a78" stroke-width="1.1" stroke-linecap="round"/>'
              f'<g fill="#dcd5bf"><circle cx="{x + 3}" cy="23" r="1"/><circle cx="{x + 7.4}" cy="21.4" r="1"/><circle cx="{x + 8}" cy="25" r="1"/></g>'
              for x in (7.4, 23.6))
    + '<path d="M15.6 27.5c-1.6-7 1.6-11.6 8.4-12 6.8.4 10 5 8.4 12Z" fill="#fbf9f1" stroke="#8f8a78" stroke-width="1.2"/>'
      '<path d="M22.2 15.6q1.8-2.2 3.6 0" fill="none" stroke="#8f8a78" stroke-width="1.1" stroke-linecap="round"/>'
      '<g fill="#dcd5bf"><circle cx="20.6" cy="21.6" r="1.1"/><circle cx="26.8" cy="20.2" r="1.1"/><circle cx="25.6" cy="24.6" r="1.1"/></g>'
    + crate(plate('#e9e3d0', '<path d="M18 34.6h12" stroke="#4f7fb0" stroke-width="1.6"/>')),
    # the textile line: a pink chintz roll with white dots and small flowers
    'chintz_roll': roll('#d9667a', '#8a2f3a', '#e98a9a',
                        '<g fill="#fbeef0">' + ''.join(f'<circle cx="{x}" cy="{y}" r="1.2"/>' for x, y in
                                                      ((11, 21), (17, 25), (23, 20.6), (29, 24.6), (12, 30.4), (20, 31), (27, 30.4)))
                        + '</g><g fill="#f2d37e"><circle cx="14.4" cy="25.6" r="1"/><circle cx="25.8" cy="27.2" r="1"/></g>'),
    # a beige linen roll with the weave
    'linen_roll': roll('#c9b48a', '#7a6440', '#dccaa2',
                       '<path d="M8 21.4h28M8 25.6h28M8 29.8h28" stroke="#a8925e" stroke-width=".8"/>'
                       '<path d="M13 17.6v16.8M19 17.2v17.6M25 17.2v17.6M31 17.2v17.6" stroke="#b8a271" stroke-width=".6"/>'),
    # a purple wool roll with the knit
    'wool_roll': roll('#9a7bb0', '#563f6e', '#b39ac6',
                      '<path d="M8.6 20.4l2.4 3 2.4-3 2.4 3 2.4-3 2.4 3 2.4-3 2.4 3 2.4-3 2.4 3 2.4-3 2.4 3 2.4-3'
                      'M8.6 26.4l2.4 3 2.4-3 2.4 3 2.4-3 2.4 3 2.4-3 2.4 3 2.4-3 2.4 3 2.4-3 2.4 3 2.4-3" fill="none" stroke="#7a5c92" stroke-width="1"/>'),
}
NAMES = {'tomato_paste_box': 'Ящик томатной пасты', 'cucumber_jar_box': 'Ящик огурцов в банках',
         'apricot_compote_box': 'Ящик абрикосового компота', 'condensed_milk_box': 'Ящик сгущёнки',
         'cheese_head_box': 'Ящик сыра головами', 'cottage_cheese_box': 'Ящик творога', 'chintz_roll': 'Рулон ситца',
         'linen_roll': 'Рулон льна', 'wool_roll': 'Рулон шерсти',
         'tomato': 'сырьё: Томат', 'cucumber': 'сырьё: Огурец', 'apricot': 'сырьё: Абрикос', 'milk': 'сырьё: Молоко',
         'egg': 'сырьё: Яйцо', 'chintz': 'сырьё: Ситец', 'linen': 'сырьё: Льняное полотно', 'yarn': 'сырьё: Пряжа'}
NEIGHBOURS = ['tomato', 'cucumber', 'apricot', 'milk', 'egg', 'chintz', 'linen', 'yarn']


def symbols() -> dict:
    return {sid: f'<symbol id="{sid}" viewBox="0 0 48 48">{body}</symbol>' for sid, body in ICONS.items()}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--install', action='store_true', help='write the symbols into icons.svg')
    a = ap.parse_args()
    syms = symbols()
    harness.check_icons(syms)
    OUT.mkdir(parents=True, exist_ok=True)
    html = harness.icon_sheet(syms, NAMES, NEIGHBOURS, 'Товары Заводской слободы: день (последние восемь — их сырьё для сравнения)')
    harness.screenshot(html, OUT / 'goods-sheet.png', (1440, 1100))
    print('preview', OUT / 'goods-sheet.png')
    if a.install:
        print('installed icons.svg', harness.install_icons(syms))


if __name__ == '__main__':
    main()
