"""Contact sheets of the frames from tests/ui/farm_shots.py: one sheet per frame name, every size and theme side by side.

    python tests/ui/shots_sheet.py F:/Temp/farm-shots [--out F:/Temp/farm-shots/sheets] [--height 640] [name ...]

Frames are ``<name>-<w>x<h>-<day|night>.png``.  Each frame is scaled to ``--height`` and labelled with its tag, so the
overview of a screen at all sizes is one image; close-ups stay in the frames themselves.
"""
import argparse
import re
from collections import defaultdict
from pathlib import Path

from PIL import Image, ImageDraw

FRAME = re.compile(r'^(?P<name>.+)-(?P<w>\d+)x(?P<h>\d+)-(?P<theme>day|night)\.png$')


def sheets(src, out, height, names=()):
    groups = defaultdict(list)
    for f in sorted(Path(src).glob('*.png')):
        m = FRAME.match(f.name)
        if m and (not names or m['name'] in names):
            groups[m['name']].append((int(m['w']), m['theme'] != 'day', f))
    out.mkdir(parents=True, exist_ok=True)
    made = []
    for name, frames in sorted(groups.items()):
        frames.sort()
        tiles = []
        for _, _, f in frames:
            im = Image.open(f).convert('RGB')
            im = im.resize((max(1, round(im.width * height / im.height)), height), Image.LANCZOS)
            tiles.append((im, f.stem[len(name) + 1:]))
        pad, label = 8, 18
        sheet = Image.new('RGB', (sum(t.width for t, _ in tiles) + pad * (len(tiles) + 1), height + label + 2 * pad), '#ffffff')
        draw, x = ImageDraw.Draw(sheet), pad
        for im, tag in tiles:
            draw.text((x, pad), tag, fill='#222222')
            sheet.paste(im, (x, pad + label))
            x += im.width + pad
        path = out / f'{name}.png'
        sheet.save(path)
        made.append(path)
    return made


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('src')
    parser.add_argument('names', nargs='*')
    parser.add_argument('--out')
    parser.add_argument('--height', type=int, default=640)
    args = parser.parse_args()
    for path in sheets(args.src, Path(args.out or Path(args.src) / 'sheets'), args.height, args.names):
        print(path)


if __name__ == '__main__':
    main()
