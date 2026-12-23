"""«Дальние земли» map review (docs/tasks/FARM_DYEWORKS_AND_ENDGAME.md §4а.9, part 1).

python scripts/art/village/build_far_lands.py [--out F:/.../lands-preview] [--level 34] [--install]
Renders far_lands.js twice (it must be deterministic), writes world.png, fog.svg, meta.json and the review shots:
the map on phones and a desktop, day and night, with fog over the lands above --level and the land name plates;
the land sheet open; the village map on the left and the far lands on the right at the same scale; close-ups of
every land. --install (the owner approved the map 2026-12-12) also writes the game's files: qw_farm/static/far-lands.svg
(the painted world as an embedded WebP, viewBox 2400x1800 like village.svg) and qw_farm/static/far_lands_manifest.js
(the live layers in world units: land plates, fog, lights, smoke, sails, gulls, the cart's roads and its sprite).
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import os
from pathlib import Path

import harness

LEVELS = {'flood_meadows': 30, 'steppe_kurgan': 32, 'stone_quarry': 33, 'south_caravan': 34, 'sea_coast': 35,
          'mountain_pasture': 36, 'north_taiga': 37, 'old_observatory': 38}
ICONS = {'flood_meadows': 'woad', 'steppe_kurgan': 'madder_root', 'stone_quarry': 'alum', 'south_caravan': 'saffron_stigma',
         'sea_coast': 'herring', 'mountain_pasture': 'yak_milk', 'north_taiga': 'cedar_nuts', 'old_observatory': 'star_sheet'}
NIGHT_TINT = 'linear-gradient(180deg,#16215ac2,#223a6cb0 55%,#1b2f5cb8)'     # .vn-tint of the village


def page(meta, size, night, level, cam, sheet=None):
    w, h = size
    world_w = round(3200 * max(w / 3200, (h - 56) / 2400))      # the map covers the screen under the header: phones pan sideways
    k = world_w / 3200
    plates = ''
    for lid, land in meta['lands'].items():
        x, y = land['plate'][0] * k, land['plate'][1] * k
        locked = LEVELS[lid] > level
        sub = f'с {LEVELS[lid]} ур.' if locked else 'экспедиция · работа'
        plates += (f'<button class="plate{" locked" if locked else ""}" style="left:{x:.0f}px;top:{y:.0f}px">'
                   f'<svg><use href="/static/icons.svg#{ICONS[lid]}"/></svg><b>{land["name"]}</b><small>{sub}</small></button>')
    lights = ''
    if night:
        for lx, ly, kind in meta['lights']:
            lights += f'<i class="light {kind}" style="left:{lx * k:.0f}px;top:{ly * k:.0f}px"></i>'
    fog = meta['fog']
    hidden = [lid for lid in LEVELS if LEVELS[lid] <= level]
    css_fog = ''.join(f'#fog-{lid}{{display:none}}' for lid in hidden)
    cx, cy = cam
    left, top = max(0, min(world_w - w, cx * k - w / 2)), max(-56, min(world_w * .75 - h, cy * k - h / 2))
    sheet_html = ''
    if sheet:
        land = meta['lands'][sheet]
        bx0, by0, bx1, by1 = land['box']
        sw = bx1 - bx0
        scale = (min(w, 520) - 24) / sw
        sheet_html = f'''<section class="sheet"><div class="grab"></div><header><h2>{land["name"]}</h2><button class="x">✕</button></header>
<div class="hero" style="height:{(by1 - by0) * scale:.0f}px;background-size:{3200 * scale:.0f}px auto;background-position:-{bx0 * scale:.0f}px -{by0 * scale:.0f}px"></div>
<p class="note">Сухая степь за рекой. На вершине кургана — каменная баба, по склонам растёт марена.</p>
<div class="row"><div class="card"><b>Экспедиция «Степной курган»</b><small>12 ч · ур. 32 · корень марены, сено</small></div>
<div class="card"><b>Работа «Склон кургана»</b><small>3 ч · игра «Корень марены»</small></div></div>
<div class="card dim"><b>Проводник</b><small>сурок Байбак — во второй части</small></div>
<div class="card dim"><b>Находки земли</b><small>Бусина из кургана · 0 из 1</small></div></section>'''
    return f'''<!doctype html><html lang="ru"><meta charset="utf-8"><style>
*{{box-sizing:border-box}}body{{margin:0;width:{w}px;height:{h}px;overflow:hidden;font:15px system-ui;background:#cfdcb8}}
.cam{{position:absolute;left:{-left:.0f}px;top:{-top:.0f}px;width:{world_w}px;height:{world_w * .75:.0f}px}}
.cam img,.fog,.tint{{position:absolute;inset:0;width:100%;height:100%}}.fog svg{{width:100%;height:100%}}{css_fog}
.tint{{background:{NIGHT_TINT};display:{'block' if night else 'none'}}}
.light{{position:absolute;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:#ffe6a0;box-shadow:0 0 14px 8px #ffd27a88,0 0 40px 18px #ffcf6a44}}
.light.window{{width:6px;height:6px;margin:-3px 0 0 -3px;box-shadow:0 0 6px 3px #ffd27a99,0 0 16px 6px #ffcf6a33}}.light.beacon{{box-shadow:0 0 18px 10px #ffe39a99,0 0 70px 30px #ffd27a55}}
.plate{{position:absolute;transform:translate(-50%,-100%);display:flex;align-items:center;gap:6px;min-height:44px;padding:4px 10px 4px 6px;border-radius:12px;
 background:{'#24364c' if night else '#fff8dcf0'};border:2px solid {'#4f6a86' if night else '#e0c98c'};box-shadow:0 3px 8px #5a4a2a33;color:{'#eef2e6' if night else '#5a4424'};font:700 13px/1.1 system-ui;text-align:left;white-space:nowrap}}
.plate svg{{width:28px;height:28px;flex:none}}.plate b{{display:block}}.plate small{{display:block;font:500 11px system-ui;opacity:.8}}
.plate.locked{{background:{'#2a3442e6' if night else '#eef0eae6'};border-style:dashed;border-color:#9aa4a0;color:{'#c9d2cf' if night else '#5f6a66'}}}.plate.locked svg{{opacity:.45;filter:grayscale(1)}}
.hud{{position:fixed;left:0;right:0;top:0;height:56px;display:flex;align-items:center;gap:10px;padding:0 12px;background:{'#1c2b24e8' if night else '#f6f1dee8'};color:{'#eef2e6' if night else '#2d4934'};font:700 16px system-ui;box-shadow:0 2px 8px #0002}}
.hud button{{min-width:44px;min-height:44px;border-radius:12px;border:1px solid #c9bd97;background:{'#2b3d34' if night else '#fffdf3'};color:inherit;font:600 14px system-ui;padding:0 10px}}
.sheet{{position:fixed;left:0;right:0;bottom:0;max-width:520px;margin:0 auto;max-height:66%;overflow:hidden;background:{'#1f2e27' if night else '#fbf7ea'};color:{'#eef2e6' if night else '#2d4934'};border-radius:18px 18px 0 0;box-shadow:0 -6px 20px #0003;padding:6px 12px 12px}}
.grab{{width:40px;height:4px;border-radius:2px;background:#bbb3;margin:2px auto 6px}}.sheet header{{display:flex;justify-content:space-between;align-items:center}}.sheet h2{{margin:0;font-size:19px}}
.x{{width:44px;height:44px;border-radius:12px;border:0;background:transparent;color:inherit;font-size:18px}}
.hero{{border-radius:12px;background-image:url(/files/world.png);background-repeat:no-repeat;margin:4px 0 8px;{'filter:brightness(.55) saturate(.8)' if night else ''}}}
.note{{margin:0 0 8px;font-size:13px;line-height:1.35;opacity:.85}}.row{{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px}}
.card{{border:1px solid {'#3f5a4c' if night else '#d9d2b6'};border-radius:12px;padding:8px 10px;background:{'#26372f' if night else '#fffdf3'}}}.card b{{display:block;font-size:14px}}.card small{{font-size:12px;opacity:.8}}.card.dim{{opacity:.6;margin-bottom:8px}}
</style><body><div hidden>{(harness.STATIC / 'icons.svg').read_text(encoding='utf-8')}</div>
<div class="cam"><img src="/files/world.png"><div class="fog">{fog}</div><div class="tint"></div>{lights}{plates}</div>
<div class="hud"><button>← Ферма</button>Дальние земли</div>{sheet_html}</body></html>'''.replace('/static/icons.svg#', '#')


GAME_SVG = harness.STATIC / 'far-lands.svg'
GAME_TRACT_SVG = harness.STATIC / 'far-lands-tract.svg'     # the same world with the roads paved: the Большой тракт is open
GAME_MANIFEST = harness.STATIC / 'far_lands_manifest.js'
WEBP = {'quality': 88, 'method': 6}      # the village map's encoder settings
F = .75                                  # canvas px (3200x2400) -> world units (2400x1800)


def svg_document(webp: bytes) -> str:
    data = base64.b64encode(webp).decode()
    return ('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 2400 1800" '
            'preserveAspectRatio="xMidYMid meet"><title>Дальние земли</title>'
            f'<image width="2400" height="1800" xlink:href="data:image/webp;base64,{data}"/></svg>')


def light_land(meta, p) -> str:
    """The land a light stands in (within its ground radius), '' for the village, 'beyond' for the star beyond the pass."""
    near = [(((l['at'][0] - p[0]) ** 2 + (l['at'][1] - p[1]) ** 2) ** .5, lid) for lid, l in meta['lands'].items()]
    if p[2] == 'star':
        return 'beyond'                     # the fallen star's light: under the fog beyond the pass until the finale
    d, lid = min(near)
    return lid if d < meta['lands'][lid]['r'] else ''


def sprite_size(box, scale) -> dict:
    """A live sprite's size in world units and its ground point as a share of the box (the game's --cw/--cx)."""
    return {'width': round(box[2] * scale * F, 1), 'height': round(box[3] * scale * F, 1),
            'anchor': [round(-box[0] / box[2], 4), round(-box[1] / box[3], 4)]}


def manifest(meta) -> str:
    w = lambda p: [round(p[0] * F, 1), round(p[1] * F, 1)]
    camps, tract = meta['camps'], meta['tract']
    data = {
        'lands': {lid: {'name': l['name'], 'plate': w(l['plate']), 'at': w(l['at']), 'box': [round(v * F, 1) for v in l['box']]}
                  for lid, l in meta['lands'].items()},
        'lights': [w(p) + [p[2], light_land(meta, p)] for p in meta['lights']],   # a light inside a land hides under its fog
        'smoke': [w(p) for p in meta['smoke']],
        'sails': [w(p) for p in meta['sails']],
        'gulls': [w(p) for p in meta['gulls']],
        'paths': {lid: [w(p) for p in pts] for lid, pts in meta['paths'].items()},
        'village': w(meta['village']),
        'cart': {'down': meta['cart']['down'], 'up': meta['cart']['up'], **sprite_size(meta['cart']['box'], meta['cart']['scale'])},
        # the player's camps (part 3): frame and built per land; the land's resident stands beside the camp (part 2)
        'camps': {'sites': {lid: {'at': w(c['at']), 'frame': c['frame'], 'built': c['built']} for lid, c in camps['sites'].items()},
                  **sprite_size(camps['box'], camps['scale'])},
        # the festival dressing of each land (part 5): shown beside the camp while the land's festival goes
        'fests': {'sites': {lid: {'at': w(f['at']), 'svg': f['svg'], 'lights': [w(p) + [p[2]] for p in f['lights']]}
                            for lid, f in meta['fests']['sites'].items()},
                  **sprite_size(meta['fests']['box'], meta['fests']['scale'])},
        'guides': {'figures': meta['guides']['figures'], **sprite_size(meta['guides']['box'], meta['guides']['scale'])},
        # the «Большой тракт»: its site's sprite per stage (0..2 building, 3 open) and the paved map far-lands-tract.svg
        # «named»: the open road's post with a blank plank; the game writes the farm's name on it at «name» (sprite units)
        'tract': {'at': w(tract['at']), 'stages': tract['stages'], 'named': tract['named'], 'name': tract['name'],
                  **sprite_size(tract['box'], tract['scale'])},
        'fog': meta['fog'],
    }
    return ('// Generated by scripts/art/village/build_far_lands.py --install from far_lands.js: do not edit by hand.\n'
            '// The live layers of the far lands map in world units (viewBox 2400x1800 of far-lands.svg).\n'
            f'export const FAR_LANDS = {json.dumps(data, ensure_ascii=False, separators=(",", ":"))};\n')


def compare(size):
    w, h = size
    half = w // 2
    return f'''<!doctype html><html lang="ru"><meta charset="utf-8"><style>body{{margin:0;display:grid;grid-template-columns:1fr 1fr;width:{w}px;height:{h}px;font:700 15px system-ui;background:#f3f1e5;color:#294633}}
div{{position:relative;overflow:hidden}}span{{position:absolute;left:10px;top:8px;background:#fff8dcf0;padding:4px 10px;border-radius:10px;border:2px solid #e0c98c}}
img{{position:absolute}}</style><body>
<div><img src="/static/village.svg" style="width:2400px;left:-{1200 - half // 2}px;top:-{900 - h // 2}px"><span>Деревня (сейчас)</span></div>
<div><img src="/files/world.png" style="width:2400px;left:-{1200 - half // 2}px;top:-{1350 - h // 2}px"><span>Дальние земли (новое)</span></div></body></html>'''


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out', type=Path, default=harness.ROOT.resolve() / '.local' / 'lands-preview')
    p.add_argument('--level', type=int, default=34)
    p.add_argument('--install', action='store_true', help='write qw_farm/static/far-lands.svg and far_lands_manifest.js')
    args = p.parse_args()
    out = args.out.resolve()
    if os.name == 'nt' and out.drive.upper() != 'F:':
        raise SystemExit('Preview output must be on F:')
    out.mkdir(parents=True, exist_ok=True)
    first = harness.run('far_lands.js', {})
    second = harness.run('far_lands.js', {})
    if first['world'] != second['world'] or first['meta'] != second['meta']:
        raise RuntimeError('Generator output is not deterministic')
    meta = first['meta']
    (out / 'world.png').write_bytes(first['world'])
    (out / 'fog.svg').write_text(meta['fog'], encoding='utf-8')
    paved = harness.run('far_lands.js', {'paved': True})
    (out / 'world-tract.png').write_bytes(paved['world'])
    (out / 'meta.json').write_text(json.dumps({k: v for k, v in meta.items() if k not in ('fog', 'cart', 'camps', 'tract', 'guides', 'fests')},
                                              ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    for lid, c in meta['camps']['sites'].items():
        for k in ('frame', 'built'):
            (out / f'camp-{lid}-{k}.svg').write_text(c[k], encoding='utf-8')
    for lid, f in meta['fests']['sites'].items():
        (out / f'fest-{lid}.svg').write_text(f['svg'], encoding='utf-8')
    (out / 'fests.json').write_text(json.dumps({lid: f['at'] for lid, f in meta['fests']['sites'].items()}), encoding='utf-8')
    for i, svg in enumerate(meta['tract']['stages']):
        (out / f'tract-{i}.svg').write_text(svg, encoding='utf-8')
    (out / 'tract-named.svg').write_text(meta['tract']['named'], encoding='utf-8')
    for k in ('down', 'up'):
        (out / f'cart-{k}.svg').write_text(meta['cart'][k], encoding='utf-8')
    if args.install:
        from PIL import Image
        buf = io.BytesIO()
        Image.open(io.BytesIO(first['world'])).convert('RGB').save(buf, 'WEBP', **WEBP)
        GAME_SVG.write_bytes(svg_document(buf.getvalue()).encode('utf-8'))
        buf = io.BytesIO()
        Image.open(io.BytesIO(paved['world'])).convert('RGB').save(buf, 'WEBP', **WEBP)
        GAME_TRACT_SVG.write_bytes(svg_document(buf.getvalue()).encode('utf-8'))
        GAME_MANIFEST.write_bytes(manifest(meta).encode('utf-8'))
        print('installed', GAME_SVG, GAME_MANIFEST, f'{GAME_SVG.stat().st_size // 1024} KB')
    mounts = {'/files/': str(out)}
    shots = out / 'shots'
    shots.mkdir(exist_ok=True)
    for size, cam in (((375, 812), (1500, 1750)), ((390, 844), (1500, 1750)), ((1280, 800), (1600, 1200))):
        for night in (False, True):
            tag = f'{size[0]}x{size[1]}-' + ('night' if night else 'day')
            harness.screenshot(page(meta, size, night, args.level, cam), shots / f'map-{tag}.png', size, mounts=mounts)
            if size[0] == 390:
                harness.screenshot(page(meta, size, night, args.level, (2300, 1900), sheet='steppe_kurgan'), shots / f'sheet-{tag}.png', size, mounts=mounts)
    harness.screenshot(page(meta, (390, 844), False, args.level, (700, 700)), shots / 'map-390x844-day-north.png', (390, 844), mounts=mounts)
    harness.screenshot(compare((1280, 800)), shots / 'compare-1280x800.png', (1280, 800), mounts=mounts)
    from PIL import Image
    world = Image.open(out / 'world.png')
    for lid, land in meta['lands'].items():
        x0, y0, x1, y1 = (round(v) for v in land['box'])
        world.crop((max(0, x0), max(0, y0), min(3200, x1), min(2400, y1))).save(shots / f'land-{lid}.png')
    world.resize((1600, 1200)).save(shots / 'world-half.png')
    print(out)


if __name__ == '__main__':
    main()
