"""Owner's review of Филиныч's statue («Неделя Филиныча», qw_farm/login_week.py STATUE) before it enters the game.

    python scripts/art/village/preview_owl_statue.py [--base http://127.0.0.1:4188]

Needs the review stand (scripts/review_stand.py up). Writes .local/owl-statue-preview/:
  sheet.png, statues-closeup.png  — the farm trophies of today above, the four statues below (owl_statue_sheet.js);
  compare-<W>x<H>-<day|night>.png — the real farm page of the stand: on the left as it is, with four trophies on the
                                    spots, on the right the same farm where those spots carry the four statues;
  closeup-<day|night>.png         — the changed area of both, enlarged.
The statue is not wired into the game: the right-hand page gets owl_statue.js through a request route that patches
FarmScene.drawObject for these four spots only (nothing is written into qw_farm/static, the stand's code is untouched).
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys
from pathlib import Path

import harness

OUT = harness.ROOT / '.local' / 'owl-statue-preview'
SPOTS = {'tr_bronze_ear': 'plaque', 'tr_gold_sickle': 'bronze', 'tr_gold_sheaf': 'silver', 'dc_weathervane': 'gold'}
SIZES = ((375, 812), (390, 844), (1280, 800))
# Appended to scene.js of the right-hand page: imports are hoisted, P and FarmScene are that module's own.
PATCH = ("\nimport {owlStatue as __owlStatue} from '/owl-preview/owl_statue.js';\n"
         "{const MAP=%s,draw=FarmScene.prototype.drawObject;FarmScene.prototype.drawObject=function(o){const t=MAP[o.type];"
         "if(!t)return draw.call(this,o);const p=P(o.x+o.w/2,o.y+o.h/2);this.c.save();this.c.translate(p.x,p.y);"
         "(window.__owl||(window.__owl={}))[t]=[p.x,p.y];window.__owlScene=this;__owlStatue(this,t);this.c.restore();};}\n")


# Four free 1x1 cells in a row as near the viewer as the land allows (largest x+y), then the game's own ``move``
# command brings the four spots there: the first free cells of the build helper are behind the house.
MOVE = """async types => {
  const api = '/api/farm/v1', h = {'X-QW-Farm': '1'}, who = 'telegram';
  const me = async () => { const r = await (await fetch(api + '/me?identity=' + who, {headers: h})).json(); return r.farm || r; };
  let farm = await me();
  const mine = new Set(types), busy = new Set();
  for (const o of farm.objects) if (!mine.has(o.type)) for (let x = o.x; x < o.x + o.w; x++) for (let y = o.y; y < o.y + o.h; y++) busy.add(x + ',' + y);
  let best = null;
  for (let y = 0; y < farm.size; y++) for (let x = 0; x + 3 < farm.size; x++) {
    if ([0, 1, 2, 3].every(i => !busy.has((x + i) + ',' + y)) && (!best || x + y > best[0] + best[1])) best = [x, y];
  }
  if (!best) return 'no free row';
  for (const [i, t] of types.entries()) {
    const o = farm.objects.find(o => o.type === t);
    const body = {command_id: crypto.randomUUID(), kind: 'move', data: {object: o.id, x: best[0] + i, y: best[1], revision: o.revision},
                  target: farm.id, actor: farm.id};
    const r = await fetch(api + '/commands?identity=' + who, {method: 'POST', headers: {...h, 'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    if (!r.ok) return 'move failed: ' + (await r.text()).slice(0, 200);
    farm = await me();
  }
  return best;
}"""


def stand_state():
    """The demo farm with the four 1x1 spots built (level 50 opens the trophies)."""
    subprocess.run([sys.executable, str(harness.ROOT / 'scripts' / 'review_stand.py'), 'state', '--level', '50', '--coins', '5000000',
                    '--build', ','.join(SPOTS)], check=True, cwd=harness.ROOT)


def shots(base: str) -> None:
    harness._env_browsers()
    from playwright.sync_api import sync_playwright
    import json
    patch = PATCH % json.dumps(SPOTS)
    statue = (Path(__file__).resolve().parent / 'owl_statue.js').read_text(encoding='utf-8')
    exe = os.environ.get('FARM_SHOTS_CHROMIUM') or harness._chromium()
    spots = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=exe)
        login = browser.new_context(viewport={'width': 390, 'height': 844})
        page = login.new_page()
        page.goto(base + '/app', wait_until='load')
        page.wait_for_timeout(1500)
        button = page.get_by_role('button', name='Войти как dev-игрок')
        if button.count():
            button.first.click()
            page.wait_for_timeout(2500)
        page.goto(base + '/app/farm?identity=telegram', wait_until='load')   # creates the farm on a fresh stand
        page.wait_for_timeout(2500)
        state = login.storage_state()
        stand_state()
        print('spots:', page.evaluate(MOVE, list(SPOTS)))
        login.close()
        for after in (False, True):
            ctx = browser.new_context(storage_state=state, device_scale_factor=2)
            if after:
                def scene(route):
                    resp = route.fetch()
                    route.fulfill(response=resp, body=resp.text() + patch, headers={**resp.headers, 'content-type': 'text/javascript'})
                ctx.route('**/app/farm/assets/scene.js*', scene)
                ctx.route('**/owl-preview/owl_statue.js', lambda r: r.fulfill(body=statue, content_type='text/javascript'))
            page = ctx.new_page()
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            for w, h in SIZES:
                for theme in ('day', 'night'):
                    page.set_viewport_size({'width': w, 'height': h})
                    page.goto(base + '/app/farm?identity=telegram', wait_until='load')
                    page.evaluate("m => { localStorage.setItem('qw-farm.lighting', m); localStorage.setItem('qw-farm.finds-seen', '1');"
                                  " localStorage.setItem('qw-farm.week-hint', '99999'); }", theme)
                    page.reload(wait_until='load')
                    page.wait_for_timeout(3000)
                    page.evaluate("() => document.querySelectorAll('#owl-hints .toast-item, #toasts .toast-item').forEach(n => n.remove())")
                    page.screenshot(path=str(OUT / f"{'after' if after else 'before'}-{w}x{h}-{theme}.png"))
                    if after:   # where the statues stand, in page px, through the scene's own camera (worldToScreen)
                        spots[f'{w}x{h}-{theme}'] = page.evaluate("""() => { const r = document.getElementById('farm-canvas').getBoundingClientRect(), s = window.__owlScene;
                            return Object.values(window.__owl || {}).map(([x, y]) => { const q = s.worldToScreen(x, y); return [r.left + q.x, r.top + q.y, s.scale]; }); }""")
            if errors:
                raise RuntimeError('page errors: ' + '; '.join(errors))
            ctx.close()
        browser.close()
    (OUT / 'spots.json').write_text(json.dumps(spots), encoding='utf-8')


def compose() -> None:
    from PIL import Image, ImageDraw, ImageFont
    font = ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', 30) if os.name == 'nt' else ImageFont.load_default()
    for w, h in SIZES:
        for theme in ('day', 'night'):
            a = Image.open(OUT / f'before-{w}x{h}-{theme}.png').convert('RGB')
            b = Image.open(OUT / f'after-{w}x{h}-{theme}.png').convert('RGB')
            pad, head = 24, 60
            sheet = Image.new('RGB', (a.width * 2 + pad * 3, a.height + head + pad), '#f4f1e6' if theme == 'day' else '#172c39')
            d = ImageDraw.Draw(sheet)
            ink = '#36523c' if theme == 'day' else '#f4ead0'
            d.text((pad, 14), 'Ферма сейчас (на местах — трофеи)', fill=ink, font=font)
            d.text((a.width + pad * 2, 14), 'Со статуей Филиныча · предложение', fill=ink, font=font)
            sheet.paste(a, (pad, head)); sheet.paste(b, (a.width + pad * 2, head))
            sheet.save(OUT / f'compare-{w}x{h}-{theme}.png')
            if (w, h) == (390, 844):
                import json
                pts = json.loads((OUT / 'spots.json').read_text(encoding='utf-8'))[f'{w}x{h}-{theme}']
                if len(pts) != len(SPOTS):
                    raise RuntimeError(f'drawn statues: {len(pts)} of {len(SPOTS)}')
                dpr = a.width / w   # screenshots are at device scale 2; statues are ~90 css px tall
                xs, ys = [p[0] for p in pts], [p[1] for p in pts]
                z = pts[0][2]   # scene scale: a statue is ~70 world px tall
                box = tuple(round(v * dpr) for v in (min(xs) - 45 * z, min(ys) - 95 * z, max(xs) + 45 * z, max(ys) + 30 * z))
                ca, cb = a.crop(box), b.crop(box)
                k = max(1, 700 // max(1, ca.width))
                ca, cb = (im.resize((im.width * k, im.height * k), Image.Resampling.LANCZOS) for im in (ca, cb))
                pair = Image.new('RGB', (ca.width * 2 + pad * 3, ca.height + head + pad), '#f4f1e6' if theme == 'day' else '#172c39')
                d = ImageDraw.Draw(pair)
                d.text((pad, 14), 'Сейчас', fill=ink, font=font)
                d.text((ca.width + pad * 2, 14), 'Табличка · бронза · серебро · золото', fill=ink, font=font)
                pair.paste(ca, (pad, head)); pair.paste(cb, (ca.width + pad * 2, head))
                pair.save(OUT / f'closeup-{theme}.png')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--base', default='http://127.0.0.1:4188')
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    sheet = harness.run('owl_statue_sheet.js', {'scale': 5})
    assert sheet == harness.run('owl_statue_sheet.js', {'scale': 5}), 'the sheet is not deterministic'
    (OUT / 'sheet.png').write_bytes(sheet['sheet'])
    from PIL import Image
    im = Image.open(OUT / 'sheet.png')
    im.crop((0, im.height // 2, im.width, im.height)).save(OUT / 'statues-closeup.png')
    shots(args.base)
    compose()
    print(OUT)


if __name__ == '__main__':
    main()
