"""Icons of the roastery drinks, «Кофе в Обжарочной» (docs/tasks/FARM_COFFEE.md): symbols for qw_farm/static/icons.svg.

    python scripts/art/coffee/drink_icons.py            # -> .local/coffee-art/drinks-sheet.png (sheet beside the espresso)
    python scripts/art/coffee/drink_icons.py --install  # also add/refresh the symbols in icons.svg

Drawn as the storehouse's espresso and latte next to them: a 64×64 cup on a cream saucer, flat fills, no outline. Each
drink keeps one mark that reads at 24 px: the cappuccino's foam heart, the r-rraf's tall glass with honey over the rim, a paw print and a honey dipper,
the two cherries, the ginger root.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE.parent / 'village'))
import harness  # noqa: E402

OUT = ROOT / '.local' / 'coffee-art'
SAUCER = ('<path d="M9 51A23 5 0 1 0 55 51A23 5 0 1 0 9 51Z" fill="#c8c3a4"/>'
          '<path d="M9 49A23 4.4 0 1 0 55 49A23 4.4 0 1 0 9 49Z" fill="#e7dac0"/>')


def cup(body, rim, surface, handle, top=25):
    """The espresso's cup: handle, body, rim and the drink's surface; ``top`` is the rim's height."""
    return (f'<path d="M42.5 {top + 7}A5.5 6.5 0 1 0 53.5 {top + 7}A5.5 6.5 0 1 0 42.5 {top + 7}Z" fill="none" stroke="{handle}" stroke-width="3"/>'
            f'<path d="M13 {top}L18 42Q21 49 31 47Q42 47 44 41L48 {top}Z" fill="{body}"/>'
            f'<path d="M13 {top}A17.5 5.7 0 1 0 48 {top}A17.5 5.7 0 1 0 13 {top}Z" fill="{rim}"/>'
            f'<path d="M16 {top}A14.5 3.8 0 1 0 45 {top}A14.5 3.8 0 1 0 16 {top}Z" fill="{surface}"/>')


ICONS = {
    # a wide cup of milky coffee with white foam and a cocoa heart on it
    'cappuccino': SAUCER + cup('#b97f52', '#f1e2c4', '#fbf3e2', '#a88a6a')
    + '<path d="M30.5 27.6C27 25.4 25.6 22.4 28.2 21.6C29.6 21.2 30.4 22.2 30.5 23C30.6 22.2 31.4 21.2 32.8 21.6C35.4 22.4 34 25.4 30.5 27.6Z" fill="#8a5432"/>'
    '<path d="M20 33L22 40" fill="none" stroke="#d6a67a" stroke-width="2" stroke-linecap="round"/>',
    # a tall glass: coffee at the bottom, milk above, a cap of foam and honey running over the rim
    'honey_raf': SAUCER
    + '<path d="M18 13L21 47Q31 50 41 47L44 13Z" fill="#f6ecd6"/>'
    '<path d="M19.9 36L21 47Q31 50 41 47L42.1 36Q31 38.5 19.9 36Z" fill="#9a6440"/>'
    '<path d="M18 13A13 4 0 1 0 44 13A13 4 0 1 0 18 13Z" fill="#fffaf0"/>'
    '<path d="M18.4 14.5Q22 18 24 15.5Q24.6 22 26.6 22Q28.6 22 28.4 16.8Q31 18.6 33.4 16.6Q33.8 26 36 26Q38.2 26 38 16.4Q41 17 43.6 14.5Q41 10.5 31 10.2Q21 10.5 18.4 14.5Z" fill="#e2a52a"/>'
    '<path d="M22 20L23.4 42" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" opacity=".7"/>'
    # a bear's paw print in honey on the milk (the owner's wish 2026-12-19)
    '<g fill="#b8761e"><ellipse cx="29" cy="32.4" rx="3.6" ry="2.9"/><circle cx="24.9" cy="28" r="1.45"/>'
    '<circle cx="27.6" cy="26.3" r="1.45"/><circle cx="30.6" cy="26.3" r="1.45"/><circle cx="33.2" cy="28" r="1.45"/></g>'
    # a honey dipper resting on the saucer: the ribbed head continues the handle's axis (61.6°), a little honey under it
    '<path d="M44 29L50.5 41" stroke="#8a5a2a" stroke-width="2.2" stroke-linecap="round"/>'
    '<ellipse cx="51.4" cy="50.6" rx="3" ry="1.1" fill="#e2a52a"/>'
    '<g transform="translate(52.6 45) rotate(61.6)"><rect x="-4.6" y="-3.6" width="9.2" height="7.2" rx="3.4" fill="#e2a52a"/>'
    '<path d="M-2.2 -3.4v6.8M0 -3.6v7.2M2.2 -3.4v6.8" stroke="#b8761e" stroke-width="1"/></g>',
    # the espresso's dark cup with the deep red of the cherry syrup and two cherries on a stalk
    'cherry_coffee': SAUCER + cup('#5d3a3a', '#ecdcc8', '#7a2430', '#8f6e6e')
    + '<path d="M30 14Q33 6 40 6M30 14Q27 9 23 9" fill="none" stroke="#4c6b3a" stroke-width="2" stroke-linecap="round"/>'
    '<path d="M38.5 8.5Q43 6 45 9Q41 10.8 38.5 8.5Z" fill="#6f9a52"/>'
    '<circle cx="26" cy="20" r="5.2" fill="#c42a3d"/><circle cx="35" cy="21" r="5.2" fill="#a51f33"/>'
    '<circle cx="24.4" cy="18.4" r="1.4" fill="#f6b6bd"/><circle cx="33.4" cy="19.4" r="1.4" fill="#f2a3ac"/>',
    # a spice-brown cup of coffee with a ginger root (the storehouse's own ginger) leaning on it
    'ginger_coffee': SAUCER + cup('#a8683a', '#f1e4c6', '#6e4128', '#9a7656')
    + '<path d="M22 32L24 40" fill="none" stroke="#c98d5c" stroke-width="2" stroke-linecap="round"/>'
    '<use href="#ginger" x="1" y="24" width="30" height="30"/>',
}
NAMES = {'cappuccino': 'Капучино', 'honey_raf': 'Медовый р-рраф', 'cherry_coffee': 'Вишнёвый кофе',
         'ginger_coffee': 'Имбирный кофе', 'espresso': 'сосед: Эспрессо', 'latte': 'сосед: Латте',
         'coffee_beans': 'сосед: Кофе в зёрнах', 'ginger_tea': 'сосед: Имбирный чай', 'cherry_syrup': 'сосед: Вишнёвый сироп'}
NEIGHBOURS = ['espresso', 'latte', 'coffee_beans', 'ginger_tea', 'cherry_syrup']


def symbols() -> dict:
    return {sid: f'<symbol id="{sid}" viewBox="0 0 64 64"><title>{sid}</title>{body}</symbol>' for sid, body in ICONS.items()}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--install', action='store_true', help='write the symbols into icons.svg (after the owner saw the sheet)')
    a = ap.parse_args()
    syms = symbols()
    harness.check_icons(syms)
    OUT.mkdir(parents=True, exist_ok=True)
    html = harness.icon_sheet(syms, NAMES, NEIGHBOURS, 'Напитки Обжарочной: день (последние пять — соседи по складу)')
    harness.screenshot(html, OUT / 'drinks-sheet.png', (1440, 1000))
    print('preview', OUT / 'drinks-sheet.png')
    if a.install:
        print('installed icons.svg', harness.install_icons(syms, after='latte'))


if __name__ == '__main__':
    main()
