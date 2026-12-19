"""The halt «Деревня» on the village map (docs/tasks/FARM_KOMBINAT.md, «Железная дорога через всю игру»), preview only.

    python scripts/art/village/preview_village_rail.py

Renders village.js as the game has it and with opts.rail (a train standing at the platform), with the same inputs as
build_village.py, and writes .local/rail-route/village-rail/: the whole map side by side (now | with the railway) and the
halt's corner of both at full size. Prints what the generator's own checks found only with the railway. Nothing in the game
changes: the game's village.svg is written by build_village.py --install alone.
"""
from __future__ import annotations

import io

from PIL import Image

import build_village
import harness

OUT = harness.ROOT / '.local' / 'rail-route' / 'village-rail'
CROPS = {   # canvas px of the 3200x2400 world
    'halt': (1950, 1880, 2950, 2400),
    'corner': (1200, 1560, 3200, 2400),
}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    base = {'targets': build_village.walk_targets(), 'buttons': build_village.app_buttons(), 'badge': build_village.festival_badge()}
    now_run = harness.run('village.js', base)
    rail_run = harness.run('village.js', {**base, 'rail': {'train': True}})
    new = [p for p in rail_run['meta']['problems'] if p not in now_run['meta']['problems']]
    print('generator problems with the railway only:', new or 'none')
    now = Image.open(io.BytesIO(now_run['world'])).convert('RGB')
    rail = Image.open(io.BytesIO(rail_run['world'])).convert('RGB')
    both = Image.new('RGB', (3220, 1200), 'white')
    both.paste(now.resize((1600, 1200)), (0, 0)); both.paste(rail.resize((1600, 1200)), (1620, 0))
    both.save(OUT / 'whole.png'); print(OUT / 'whole.png')
    for name, box in CROPS.items():
        w, h = box[2] - box[0], box[3] - box[1]
        pair = Image.new('RGB', (w * 2 + 20, h), 'white')
        pair.paste(now.crop(box), (0, 0)); pair.paste(rail.crop(box), (w + 20, 0))
        pair.save(OUT / f'{name}.png'); print(OUT / f'{name}.png')


if __name__ == '__main__':
    main()
