"""Owner sheet «макет | игра»: each mockup screen next to the same screen shot in a live game on the stand.

    python docs/design/mockups/night-case/compare.py <run> [<run> …] [--frames F:/Temp/mqb-nc-mock/frames]

<run> is a folder of tests/ui/night_case_live/bot.py (.local/night-case-live/runs/<name>) or a flat folder of
shots named <NN>_<name>_390.png; for each screen the first run that has it is used. Mockup frames come from shoot.py (tg390-full); render them first if they are missing.
Writes compare_phone_390.webp next to this file and prints which screens have no game shot yet.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from shoot import LABELS, SCREENS, font  # noqa: E402

REPO = HERE.parents[3]


def game_shot(runs, screen):
    """The run's shot of a mockup screen: same number, the plain name before lettered variants (12_ before 12b_)."""
    number = screen.split('_')[0]
    for run in runs:
        folder = run / 'shots' if (run / 'shots').is_dir() else run  # a bot run, or a flat folder of shots
        shots = sorted(folder.glob(f'{number}*_390.png'), key=lambda p: (not p.stem[2] == '_', p.stem))
        if shots:
            return shots[0], run.name
    return None, None


def column(im, width, max_h):
    if im.width != width:
        im = im.resize((width, int(im.height * width / im.width)), Image.Resampling.LANCZOS)
    return im.crop((0, 0, width, min(im.height, max_h)))


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument('runs', nargs='+')
    parser.add_argument('--frames', default='F:/Temp/mqb-nc-mock/frames')
    parser.add_argument('--width', type=int, default=250)
    parser.add_argument('--max-height', type=int, default=1300)
    args = parser.parse_args(argv)
    runs = [Path(r) if Path(r).is_dir() else REPO / '.local' / 'night-case-live' / 'runs' / r for r in args.runs]
    frames = Path(args.frames) / 'tg390-full'
    pairs, missing = [], []
    for screen in SCREENS:
        mock = frames / f'{screen}.png'
        shot, run = game_shot(runs, screen)
        if not mock.exists() or shot is None:
            missing.append(LABELS[screen] + ('' if mock.exists() else ' (нет кадра макета)'))
            continue
        w, h = args.width, args.max_height
        pairs.append((screen, run, column(Image.open(mock).convert('RGB'), w, h), column(Image.open(shot).convert('RGB'), w, h)))
    if not pairs:
        raise SystemExit('no pairs: render the mockups (shoot.py) and play a run (bot.py) first')
    cols, pad, lab, gap = 4, 28, 58, 10
    pair_w = 2 * args.width + gap
    rows = [pairs[k:k + cols] for k in range(0, len(pairs), cols)]
    heights = [max(max(a.height, b.height) for _, _, a, b in row) for row in rows]
    sheet = Image.new('RGB', (pad + cols * (pair_w + pad), 80 + sum(h + lab + pad for h in heights)), (24, 26, 30))
    d = ImageDraw.Draw(sheet)
    d.text((pad, 22), 'Дело недели · макет слева, живая игра справа · телефон 390', fill=(242, 194, 122), font=font(28))
    y = 80
    for r, row in enumerate(rows):
        for c, (screen, run, mock, shot) in enumerate(row):
            x = pad + c * (pair_w + pad)
            d.text((x, y + 2), LABELS[screen], fill=(240, 234, 224), font=font(20))
            d.text((x, y + 28), f'макет  ·  игра: {run}', fill=(150, 156, 166), font=font(15))
            for k, im in enumerate((mock, shot)):
                px = x + k * (args.width + gap)
                sheet.paste(im, (px, y + lab))
                d.rectangle([px - 1, y + lab - 1, px + im.width, y + lab + im.height], outline=(70, 74, 82))
        y += heights[r] + lab + pad
    out = HERE / 'compare_phone_390.webp'
    sheet.save(out, quality=80, method=6)
    print('sheet', out.name, sheet.size, f'{out.stat().st_size // 1024} KB')
    print('no game shot yet:', ', '.join(missing) or '—')


if __name__ == '__main__':
    main()
