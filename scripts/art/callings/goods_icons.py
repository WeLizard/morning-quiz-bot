"""Icons of the calling goods, stage 2 of «Призвания» (docs/tasks/FARM_CALLINGS.md): symbols for qw_farm/static/icons.svg.

    python scripts/art/callings/goods_icons.py            # -> .local/callings-art/goods-sheet.png (sheet for the owner)
    python scripts/art/callings/goods_icons.py --install  # also add/refresh the symbols in icons.svg

Flat 48×48 symbols with a thin dark outline and a soft ground shadow, like the storehouse goods next to them (Сыр
высокогорный, Масло кедровое, Пряник). Values stay far apart (a dark detail on a light body and back), so each icon
reads at 24 px for weak eyesight. The sheet puts the neighbours from the same storehouse shelf beside them.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE.parent / 'village'))
import harness  # noqa: E402

OUT = ROOT / '.local' / 'callings-art'
SHADOW = '<ellipse cx="24" cy="43" rx="{rx}" ry="2.6" fill="#00000014"/>'
SHINE = 'stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" fill="none" opacity=".8"'

ICONS = {
    # a wheel of cheese with a red wax band and a prize medal on blue ribbons
    'medal_cheese': (
        SHADOW.format(rx=16)
        + '<path d="M8 22v11c0 3 7 5.5 16 5.5S40 36 40 33V22Z" fill="#d9a640" stroke="#8f6a22" stroke-width="1.4"/>'
        '<path d="M8 27c0 3 7 5.5 16 5.5S40 30 40 27v3.4c0 3-7 5.5-16 5.5S8 33.4 8 30.4Z" fill="#c9473a"/>'
        '<ellipse cx="24" cy="22" rx="16" ry="5.5" fill="#f2d37e" stroke="#8f6a22" stroke-width="1.4"/>'
        '<path d="M21 30l-3.2 10 3.6-1.5 2 3 1.4-9.5Z" fill="#4f7396" stroke="#2f4f6e" stroke-width="1" stroke-linejoin="round"/>'
        '<path d="M27 30l3.2 10-3.6-1.5-2 3-1.4-9.5Z" fill="#4f7396" stroke="#2f4f6e" stroke-width="1" stroke-linejoin="round"/>'
        '<circle cx="24" cy="28" r="5.6" fill="#e8c25a" stroke="#9a7a22" stroke-width="1.3"/>'
        '<circle cx="24" cy="28" r="3" fill="none" stroke="#fff3b0" stroke-width="1.2"/>'
        f'<path d="M12 20q6-3 13-3" {SHINE}/>'
    ),
    # a cream tablecloth with a madder border, a saffron rhombus in the middle and a fringe
    'pattern_cloth': (
        SHADOW.format(rx=17)
        + '<path d="M7 9h34l-2 28H9Z" fill="#f4ede0" stroke="#8a4a3a" stroke-width="1.4" stroke-linejoin="round"/>'
        '<path d="M10.4 12.4h27.2l-1.6 21.4H12Z" fill="none" stroke="#c9473a" stroke-width="2.4"/>'
        '<path d="M24 15.5l6.5 7.6-6.5 7.6-6.5-7.6Z" fill="#e8b33a" stroke="#a3402f" stroke-width="1.2" stroke-linejoin="round"/>'
        '<path d="M24 19.8l2.8 3.3-2.8 3.3-2.8-3.3Z" fill="#c9473a"/>'
        '<g fill="#e8b33a" stroke="#a3402f" stroke-width=".8"><circle cx="15" cy="16.6" r="1.8"/><circle cx="33" cy="16.6" r="1.8"/>'
        '<circle cx="15.6" cy="29.6" r="1.8"/><circle cx="32.4" cy="29.6" r="1.8"/></g>'
        '<path d="M11 37.6v4M15 37.6v4M19 37.6v4M23 37.6v4M27 37.6v4M31 37.6v4M35 37.6v4" stroke="#c9473a" stroke-width="1.5" stroke-linecap="round"/>'
    ),
    # a round loaf with a braided rim and a dough flower, on an embroidered towel
    'feast_loaf': (
        SHADOW.format(rx=19)
        + '<path d="M4 35h40l-3 7H7Z" fill="#f4ede0" stroke="#9a8a6a" stroke-width="1.2" stroke-linejoin="round"/>'
        '<path d="M6.5 38.6h35" stroke="#c9473a" stroke-width="1.6"/>'
        '<path d="M7 34c0-11 8-18 17-18s17 7 17 18Z" fill="#c98a3e" stroke="#8a5a24" stroke-width="1.4"/>'
        '<ellipse cx="24" cy="25" rx="11" ry="6" fill="#dba55a"/>'
        '<g fill="#b8762f" stroke="#8a5a24" stroke-width=".9">'
        + ''.join(f'<ellipse cx="{x}" cy="{33 - (2 if x in (11, 37) else 0)}" rx="3.2" ry="2.4"/>' for x in (11, 16, 21, 26, 31, 37))
        + '</g><path d="M19 22q-4-3-6 0 3 3 6 0ZM29 22q4-3 6 0-3 3-6 0Z" fill="#8fae6a" stroke="#5f7f48" stroke-width=".9"/>'
        '<g fill="#f0cf8a" stroke="#a8742f" stroke-width=".8"><circle cx="24" cy="19.6" r="1.8"/><circle cx="27" cy="21.8" r="1.8"/>'
        '<circle cx="25.8" cy="25.2" r="1.8"/><circle cx="22.2" cy="25.2" r="1.8"/><circle cx="21" cy="21.8" r="1.8"/></g>'
        '<circle cx="24" cy="22.6" r="1.6" fill="#8a5a24"/>'
        f'<path d="M12 28q2-6 7-9" {SHINE}/>'
    ),
    # a folded map: a hill, a red dashed shortcut from the blue start to the cross, a small compass
    'trail_map': (
        SHADOW.format(rx=18)
        + '<path d="M6 10l12-3 12 3 12-3v31l-12 3-12-3-12 3Z" fill="#f1e2b8" stroke="#8a6a3a" stroke-width="1.4" stroke-linejoin="round"/>'
        '<path d="M18 7v31M30 10v31" stroke="#c9b07a" stroke-width="1.1"/>'
        '<path d="M8.6 23l4.6-7 4.6 7Z" fill="#8fae86" stroke="#5f7f58" stroke-width="1" stroke-linejoin="round"/>'
        '<path d="M11 34q6-1 9-6t8-5 8 1 4-9" fill="none" stroke="#c9473a" stroke-width="2" stroke-dasharray="2.8 2.2" stroke-linecap="round"/>'
        '<path d="M37.4 10.6l4 4M41.4 10.6l-4 4" stroke="#c9473a" stroke-width="2" stroke-linecap="round"/>'
        '<circle cx="11" cy="34" r="2" fill="#4f7396" stroke="#2f4f6e" stroke-width=".8"/>'
        '<circle cx="35" cy="32.5" r="3.8" fill="#fff8e6" stroke="#8a6a3a" stroke-width="1"/>'
        '<path d="M35 29.4l1.1 3.1-1.1 3.1-1.1-3.1Z" fill="#c9473a"/>'
    ),
    # a window in a carved frame: a peaked кокошник with a sun, carved posts and a zigzag apron
    'carved_frame': (
        SHADOW.format(rx=15)
        + '<path d="M11 16h26v20H11Z" fill="#b07a45" stroke="#6e4a26" stroke-width="1.4"/>'
        '<rect x="15" y="19" width="18" height="15" fill="#a9c7c6" stroke="#6e4a26" stroke-width="1"/>'
        '<path d="M24 19v15M15 26.5h18" stroke="#f3ead2" stroke-width="1.6"/>'
        '<path d="M8 17h32l-3-4-13-8-13 8Z" fill="#b07a45" stroke="#6e4a26" stroke-width="1.4" stroke-linejoin="round"/>'
        '<path d="M14.5 14.6q9.5-8.4 19 0" fill="none" stroke="#f0cf8a" stroke-width="1.4"/>'
        '<circle cx="24" cy="11.4" r="1.9" fill="#f0cf8a"/>'
        '<g fill="#f0cf8a"><circle cx="13" cy="21" r="1"/><circle cx="13" cy="26.5" r="1"/><circle cx="13" cy="32" r="1"/>'
        '<circle cx="35" cy="21" r="1"/><circle cx="35" cy="26.5" r="1"/><circle cx="35" cy="32" r="1"/></g>'
        '<path d="M8 36h32v3H8Z" fill="#9a6a3c" stroke="#6e4a26" stroke-width="1.2"/>'
        '<path d="M12 39h24v1.6l-3 3-3-3-3 3-3-3-3 3-3-3-3 3-3-3Z" fill="#b07a45" stroke="#6e4a26" stroke-width="1.1" stroke-linejoin="round"/>'
    ),
    # an oil can with a long spout, a golden drop on its tip and a gear on the side
    'machine_grease': (
        SHADOW.format(rx=14)
        + '<path d="M10 25q-5 0-5 5t5 5" fill="none" stroke="#3e5446" stroke-width="2.4" stroke-linecap="round"/>'
        '<path d="M27 19l13.4-10.4" stroke="#5a6168" stroke-width="3.4" stroke-linecap="round"/>'
        '<path d="M27 19l13.4-10.4" stroke="#c9ced4" stroke-width="1.2" stroke-linecap="round"/>'
        '<path d="M14 21q0-4.6 7-4.6t7 4.6" fill="#9aa1a8" stroke="#5a6168" stroke-width="1.3"/>'
        '<path d="M10 24q0-4 4-4h14q4 0 4 4v14q0 3-3 3H13q-3 0-3-3Z" fill="#6f8f7a" stroke="#3e5446" stroke-width="1.4"/>'
        '<path d="M10.6 36.4h20.8" stroke="#3e5446" stroke-width="1.2"/>'
        '<circle cx="21" cy="29.6" r="5.4" fill="none" stroke="#e8c25a" stroke-width="2.6" stroke-dasharray="2.1 2.1"/>'
        '<circle cx="21" cy="29.6" r="4.2" fill="#e8c25a" stroke="#8f6a22" stroke-width=".9"/>'
        '<circle cx="21" cy="29.6" r="1.6" fill="#6f8f7a"/>'
        '<path d="M42 10.6c-1.6 2.6-2.1 3.8-2.1 4.6a2.1 2.1 0 0 0 4.2 0c0-.8-.5-2-2.1-4.6Z" fill="#d8b24a" stroke="#8f6a22" stroke-width=".9"/>'
        f'<path d="M13.4 24v11" {SHINE}/>'
    ),
    # a corked bottle of golden oil with a red tie and a sunflower label, one drop beside it
    'first_oil': (
        SHADOW.format(rx=12)
        + '<path d="M20 6h8v6q7 4 7 11v15q0 4-4 4H17q-4 0-4-4V23q0-7 7-11Z" fill="#f4f0e2" stroke="#7a6a4a" stroke-width="1.4" stroke-linejoin="round"/>'
        '<path d="M13.7 19.6h20.6v18.6q0 3-3 3H16.7q-3 0-3-3Z" fill="#e3a91f"/>'
        '<path d="M13.7 19.6h20.6" stroke="#a8761a" stroke-width="1.2"/>'
        '<rect x="19" y="2.6" width="10" height="5" rx="1.5" fill="#c9a57a" stroke="#7a5a3e" stroke-width="1.2"/>'
        '<path d="M19.6 9.4h8.8" stroke="#c9473a" stroke-width="1.8"/>'
        '<rect x="16.4" y="24" width="15.2" height="12" rx="2" fill="#f4ede0" stroke="#8a6a3a" stroke-width="1"/>'
        '<circle cx="24" cy="30" r="4.4" fill="none" stroke="#f2c21f" stroke-width="2.6" stroke-dasharray="1.8 1.6"/>'
        '<circle cx="24" cy="30" r="2.6" fill="#7a5a3e"/>'
        '<path d="M39.6 16c-1.6 2.6-2.1 3.8-2.1 4.6a2.1 2.1 0 0 0 4.2 0c0-.8-.5-2-2.1-4.6Z" fill="#e3a91f" stroke="#a8761a" stroke-width=".9"/>'
        f'<path d="M16 16q-2 4-1.6 8" {SHINE}/>'
    ),
    # a bast box with a painted band, a cheese wedge, a gingerbread and a blue scarf peeking out
    'fair_box': (
        SHADOW.format(rx=18)
        + '<path d="M10 22q14-20 28 0" fill="none" stroke="#7a5a3e" stroke-width="2" stroke-linecap="round"/>'
        '<path d="M11 22l8-7.4 6.4 7.4Z" fill="#f0d58c" stroke="#8f6a22" stroke-width="1.1" stroke-linejoin="round"/>'
        '<circle cx="28.4" cy="17.6" r="5" fill="#b9854f" stroke="#8a5f32" stroke-width="1.1"/>'
        '<g fill="#f6ecd2"><circle cx="27" cy="16.4" r=".9"/><circle cx="30" cy="17.4" r=".9"/><circle cx="28" cy="19.6" r=".9"/></g>'
        '<path d="M31.6 22q3-8.4 9-6.4l-1 6.4Z" fill="#7fa3c4" stroke="#4f7396" stroke-width="1.1" stroke-linejoin="round"/>'
        '<path d="M7 23h34l-3 17q0 2-2 2H12q-2 0-2-2Z" fill="#c9a57a" stroke="#7a5a3e" stroke-width="1.4" stroke-linejoin="round"/>'
        '<path d="M8.2 28h31.6l-.8 5H9Z" fill="#c9473a"/>'
        '<g fill="#f6d23a"><circle cx="14" cy="30.5" r="1.4"/><circle cx="20" cy="30.5" r="1.4"/><circle cx="26" cy="30.5" r="1.4"/>'
        '<circle cx="32" cy="30.5" r="1.4"/></g>'
        '<path d="M10.8 36.6h26.4M11.2 39.6h25.6" stroke="#a8844f" stroke-width=".9"/>'
        '<path d="M6 21.4h36v2.6H6Z" fill="#b48f66" stroke="#7a5a3e" stroke-width="1.2"/>'
    ),
    # a pumpkin twice as wide as the usual one, lying on a wooden pallet, with its stem and a leaf
    'giant_pumpkin': (
        SHADOW.format(rx=21)
        + '<path d="M3 37.6h42v4.4H3Z" fill="#b48f66" stroke="#7a5a3e" stroke-width="1.2"/>'
        '<path d="M13 37.6v4.4M24 37.6v4.4M35 37.6v4.4" stroke="#7a5a3e" stroke-width="1"/>'
        '<path d="M23 16q-1.4-5 2-8.4l3.2 1.2q-2.4 3-1.4 7.2Z" fill="#719156" stroke="#4f6a3a" stroke-width="1"/>'
        '<ellipse cx="24" cy="26.6" rx="20.5" ry="11.6" fill="#cf6f2a" stroke="#8f4518" stroke-width="1.4"/>'
        '<ellipse cx="24" cy="26.6" rx="13.4" ry="11.4" fill="#e0802e"/>'
        '<ellipse cx="24" cy="26.6" rx="6" ry="11.4" fill="#ec9a45"/>'
        '<path d="M10.6 18.6q-3 8 0 16M37.4 18.6q3 8 0 16" fill="none" stroke="#a9551f" stroke-width="1"/>'
        '<path d="M26.2 12.6q6.4-6.6 12-2.2-4.2 6.6-12 2.2Z" fill="#8fae86" stroke="#5f7f58" stroke-width="1"/>'
        f'<path d="M9 23q3-5.4 9-7.4" {SHINE}/>'
    ),
    # «Гобеленная» (rank 6 of the dyer): a cream cloth on a rod — madder bands, a saffron sun, flowers on green, a gold fringe
    'tapestry_meadow': (
        SHADOW.format(rx=15)
        + '<path d="M9 8h30v28H9Z" fill="#f4ead2" stroke="#8a4a3a" stroke-width="1.4" stroke-linejoin="round"/>'
        '<path d="M9.7 9h28.6v3.4H9.7ZM9.7 32h28.6v3.3H9.7Z" fill="#c24a5c"/>'
        '<path d="M9.7 22.6h28.6V32H9.7Z" fill="#7fa36a"/>'
        '<circle cx="31" cy="17.4" r="3.6" fill="#e3a83a" stroke="#a8742a" stroke-width="1"/>'
        '<path d="M14.6 17.4l2 1.4 2-1.4M20.4 15.2l1.6 1.1 1.6-1.1" fill="none" stroke="#c24a5c" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>'
        '<path d="M15 31.6v-5M21 31.6v-5M27 31.6v-5M33 31.6v-5" stroke="#4f7a46" stroke-width="1.2"/>'
        '<g stroke-width=".9" stroke-linejoin="round"><path d="M15 22.4l2.3 2.3-2.3 2.3-2.3-2.3Z" fill="#c24a5c" stroke="#8a2f3a"/>'
        '<path d="M21 22.4l2.3 2.3-2.3 2.3-2.3-2.3Z" fill="#e3a83a" stroke="#a8742a"/>'
        '<path d="M27 22.4l2.3 2.3-2.3 2.3-2.3-2.3Z" fill="#c24a5c" stroke="#8a2f3a"/>'
        '<path d="M33 22.4l2.3 2.3-2.3 2.3-2.3-2.3Z" fill="#e3a83a" stroke="#a8742a"/></g>'
        '<path d="M11 36v4.6M14.4 36v4.6M17.8 36v4.6M21.2 36v4.6M24.6 36v4.6M28 36v4.6M31.4 36v4.6M34.8 36v4.6" stroke="#e3a83a" stroke-width="1.4" stroke-linecap="round"/>'
        '<path d="M5.5 7.6h37" stroke="#6b4a2e" stroke-width="2.6" stroke-linecap="round"/>'
        '<circle cx="5.4" cy="7.6" r="2.2" fill="#5a3d24"/><circle cx="42.6" cy="7.6" r="2.2" fill="#5a3d24"/>'
    ),
    # a cloth of the far lands in the builder's carved frame: indigo, pale mountains, a gold road and stars, a rosette on top
    'tapestry_lands': (
        SHADOW.format(rx=16)
        + '<path d="M7 10h34v31H7Z" fill="#b07a44" stroke="#6e4a24" stroke-width="1.4" stroke-linejoin="round"/>'
        '<path d="M17 10q7-6.6 14 0Z" fill="#b07a44" stroke="#6e4a24" stroke-width="1.4" stroke-linejoin="round"/>'
        '<circle cx="24" cy="8" r="2" fill="#e0b070" stroke="#6e4a24" stroke-width=".9"/>'
        '<path d="M11 14h26v23H11Z" fill="#46609c" stroke="#6e4a24" stroke-width="1.1"/>'
        '<path d="M11 31l6.6-9.4 4.2 5.2 5.6-8.6L37 31Z" fill="#cdd6ef" stroke="#2f4677" stroke-width=".9" stroke-linejoin="round"/>'
        '<path d="M11 31h26v6H11Z" fill="#33497e"/>'
        '<path d="M14 36.4q5-4 9-2.2t11-2.6" fill="none" stroke="#e8b33a" stroke-width="1.6" stroke-linecap="round"/>'
        '<g fill="#f6f0d8"><path d="M15.4 16.4l1.3 1.3-1.3 1.3-1.3-1.3Z"/><path d="M31.6 16l1.6 1.6-1.6 1.6L30 17.6Z"/><path d="M24.4 17.6l.9.9-.9.9-.9-.9Z"/></g>'
        '<path d="M9 12.4v26.6M39 12.4v26.6" stroke="#e0b070" stroke-width="1" stroke-dasharray="2 2.4"/>'
    ),
    # «Питомник» (rank 6 of the breeder): a kraft pack of sort seeds — a sprout with two leaves of two crossed crops,
    # a green band with a gold rosette of the variety, three seeds spilled at the foot
    'sort_seeds': (
        SHADOW.format(rx=14)
        + '<path d="M11 9h26l-1.6 31H12.6Z" fill="#e2c99a" stroke="#8a6438" stroke-width="1.4" stroke-linejoin="round"/>'
        '<path d="M11 9h26v5.6H11Z" fill="#cfae74" stroke="#8a6438" stroke-width="1.4" stroke-linejoin="round"/>'
        '<path d="M14 11.8h20" stroke="#8a6438" stroke-width="1" stroke-dasharray="2 1.6"/>'
        '<path d="M12.2 31.4h23.6l-.3 5H12.5Z" fill="#6f9a5a"/>'
        '<path d="M24 31.4V22" stroke="#4f7a46" stroke-width="1.8" stroke-linecap="round"/>'
        '<path d="M24 25.6q-7.6 .6-9.4-6.4 7.4-1 9.4 6.4Z" fill="#8fbf6a" stroke="#4f7a46" stroke-width="1.1" stroke-linejoin="round"/>'
        '<path d="M24 23.2q6.8-1.4 8.6-7.6-7.2-.4-8.6 7.6Z" fill="#c24a5c" stroke="#8a2f3a" stroke-width="1.1" stroke-linejoin="round"/>'
        '<circle cx="33.4" cy="34" r="3.6" fill="#e3a83a" stroke="#a8742a" stroke-width="1"/>'
        '<path d="M31.8 37l-1 4 2.6-1.6M35 37l1 4-2.6-1.6" fill="#c24a5c" stroke="#8a2f3a" stroke-width=".8" stroke-linejoin="round"/>'
        '<g fill="#a8742a" stroke="#6b4a2e" stroke-width=".7"><ellipse cx="9" cy="40.6" rx="1.8" ry="1.2"/><ellipse cx="13.4" cy="42.4" rx="1.8" ry="1.2" transform="rotate(-24 13.4 42.4)"/><ellipse cx="39.8" cy="42.2" rx="1.8" ry="1.2" transform="rotate(20 39.8 42.2)"/></g>'
        f'<path d="M14 17.6v10" {SHINE}/>'
    ),
}
NAMES = {'sort_seeds': 'Сортовые семена', 'tapestry_meadow': 'Луговой гобелен', 'tapestry_lands': 'Гобелен «Дальние земли»', 'medal_cheese': 'Сыр-медальон', 'pattern_cloth': 'Узорная скатерть', 'feast_loaf': 'Праздничный каравай',
         'trail_map': 'Карта короткой тропы', 'carved_frame': 'Резной наличник', 'machine_grease': 'Смазка «Ход»',
         'first_oil': 'Масло первого отжима', 'fair_box': 'Ярмарочный короб', 'giant_pumpkin': 'Тыква-великан',
         'highland_cheese': 'сосед: Сыр высокогорный', 'cedar_oil': 'сосед: Масло кедровое', 'chintz': 'сосед: Ситец',
         'gingerbread': 'сосед: Пряник', 'pumpkin': 'сосед: Тыква', 'seed_honey_melon': 'сосед: Семена дыни'}
NEIGHBOURS = ['highland_cheese', 'cedar_oil', 'chintz', 'gingerbread', 'pumpkin', 'seed_honey_melon']


def symbols() -> dict:
    return {sid: f'<symbol id="{sid}" viewBox="0 0 48 48">{body}</symbol>' for sid, body in ICONS.items()}


def check(syms: dict) -> None:
    harness.check_icons(syms)


def sheet(syms: dict) -> str:
    return harness.icon_sheet(syms, NAMES, NEIGHBOURS, 'Изделия призваний: день (последние шесть — соседи по складу для сравнения)')


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--install', action='store_true', help='write the symbols into icons.svg (after the owner approved the sheet)')
    a = ap.parse_args()
    syms = symbols()
    check(syms)
    OUT.mkdir(parents=True, exist_ok=True)
    html = sheet(syms)
    harness.screenshot(html, OUT / 'goods-sheet.png', (1440, 1320))
    print('preview', OUT / 'goods-sheet.png')
    if a.install:
        print('installed icons.svg', harness.install_icons(syms))


if __name__ == '__main__':
    main()
