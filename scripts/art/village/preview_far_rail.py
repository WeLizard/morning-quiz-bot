"""Railways on the «Дальние земли» map (docs/tasks/FARM_KOMBINAT.md, «Железная дорога через всю игру»), preview only.

    python scripts/art/village/preview_far_rail.py

Renders far_lands.js as the game has it and with opts.rail, and writes .local/rail-route/far-rail/: the whole map side by
side (now | with the railways) and the same crops of both at full size. Nothing in the game changes.
"""
from __future__ import annotations

import collections
import io
import re

from PIL import Image

import harness

OUT = harness.ROOT / '.local' / 'rail-route' / 'far-rail'
CROPS = {   # canvas px of the 3200x2400 world
    'village': (1250, 1950, 2150, 2400),
    'east': (2150, 1350, 3200, 2400),
    'west': (0, 1150, 1000, 2400),
    'halt': (1500, 1900, 2400, 2400),
    'bridge_south': (700, 1700, 1250, 2100),
    'bridge_north': (1150, 650, 1650, 1050),
    'bridge_rail': (900, 2050, 1450, 2400),
}


def report(audit):
    near = collections.defaultdict(set)
    for n in audit['near']:
        who = re.search(r'at (\S+)', n['by'])
        who = who.group(1) if who else n['by']
        if who not in ('tree', 'bush', 'rock', 'pine'):
            near[n['rail']].add(f"{who} {tuple(n['px'])}")
    print('small props taken away:', len(audit['cut']))
    for rail, things in sorted(near.items()):
        print(f'{rail} passes within 2 tiles of:', ', '.join(sorted(things)))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    now = Image.open(io.BytesIO(harness.run('far_lands.js', {})['world'])).convert('RGB')
    run = harness.run('far_lands.js', {'rail': True, 'audit': True})
    rail = Image.open(io.BytesIO(run['world'])).convert('RGB')
    report(run['meta']['railAudit'])
    both = Image.new('RGB', (3200, 1200), 'white')
    both.paste(now.resize((1600, 1200)), (0, 0)); both.paste(rail.resize((1600, 1200)), (1600, 0))
    both.save(OUT / 'whole.png'); print(OUT / 'whole.png')
    for name, box in CROPS.items():
        w, h = box[2] - box[0], box[3] - box[1]
        pair = Image.new('RGB', (w * 2 + 20, h), 'white')
        pair.paste(now.crop(box), (0, 0)); pair.paste(rail.crop(box), (w + 20, 0))
        pair.save(OUT / f'{name}.png'); print(OUT / f'{name}.png')


if __name__ == '__main__':
    main()
