"""Preview of the rank-6 calling buildings (FARM_CALLINGS.md stage 2, §2) on the farm's own scene.

The farm's FarmScene (qw_farm/static/scene.js) paints a farm snapshot in headless Chromium with the working tree's
scene_buildings.js: on the left the farm's existing workshops (garage, Бодрильня, oil press, bakery), on the right the new
buildings, so style and scale read side by side. Every building is busy (smoke, glow, the saw); frames at 375x812,
390x844 and 1280x800, day and night, regular and contrast mode, a close-up of each new building (busy day and night,
idle) compare_day/night.png — the farm's workshops left, the new nine right — and thumbs.png — the catalog miniatures at 200x150, 120x90 and 72x54, drawn the way app.js thumbCanvas does.

    python scripts/art/callings/buildings_preview.py [--out DIR]

Everything is written under .local/callings-buildings/ (F:), nothing goes into qw_farm/static or the catalogue.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
STATIC = ROOT / "qw_farm" / "static"
sys.path.insert(0, str(ROOT / "scripts" / "art" / "orchard_colors"))
sys.path.insert(0, str(ROOT))
import preview as farm  # noqa: E402  (the orchard preview's FarmScene renderer, reused)

T0 = farm.T0
OLD = (("garage", "Гараж"), ("energy_shop", "Бодрильня"), ("oil_press", "Маслобойня"), ("bakery", "Пекарня"))
NEW = (("nursery", "Питомник"), ("show_yard", "Выставочный двор"), ("tapestry_house", "Гобеленная"), ("inn", "Трактир"),
       ("map_tower", "Башня картографа"), ("joinery", "Столярный двор"), ("smithy", "Кузница"),
       ("vigor_lab", "Лаборатория бодрости"), ("trade_house", "Торговый дом"))
NEW_AT = [(3 * (k % 5), 3 + 3 * (k // 5)) for k in range(len(NEW))]   # two rows under the old workshops
# the farm's own workshops of the same weight (levels 2-38) for the side-by-side sheet
PEERS = (("mill", "Мельница"), ("bakery", "Пекарня"), ("dairy", "Молочная"), ("oil_press", "Маслобойня"),
         ("smokehouse", "Коптильня"), ("confectionery", "Кондитерская"), ("creamery", "Сыроварня"),
         ("tea_factory", "Чайная фабрика"), ("coffee_roastery", "Обжарочная"))
THUMBS = ((200, 150), (120, 90), (72, 54))   # catalog card, entry info, seed bar / recent (app.js thumbCanvas)


def building(i, typ, x, y, busy=True):
    jobs = [dict(id=f"j{i}", recipe="preview", started_at=T0 - 300, ready_at=T0 + 900)] if busy else []
    return dict(id=f"b{i}", type=typ, x=x, y=y, w=2, h=2, revision=0, level=1, jobs=jobs, animal=None, animal_job=None)


def snapshot(busy=True) -> dict:
    """Old workshops in the back row, the nine new ones in two rows in front of them, a road along every row."""
    objs = [building(k, t, 3 * k, 0, busy) for k, (t, _) in enumerate(OLD)]
    objs += [building(10 + k, t, x, y, busy) for k, ((t, _), (x, y)) in enumerate(zip(NEW, NEW_AT))]
    objs += [dict(id=f"r{y}-{x}", type="road", x=x, y=y, w=1, h=1, revision=0) for y in (2, 5) for x in range(0, 15)]
    return dict(id="calling-buildings", name="Ферма", size=15, level=80, server_time=T0, is_owner=True, objects=objs,
                home_projects={"entries": {}}, coins=0, xp=0)


THUMB_PAGE = """<!doctype html><meta charset="utf-8">
<style>body{margin:0;padding:12px;background:#f4efe2;font:600 13px system-ui;color:#4a4136}
.row{display:flex;gap:14px;align-items:flex-end;margin-bottom:10px}.cell{display:flex;flex-direction:column;align-items:center;gap:4px}
canvas{background:#fffaf0;border-radius:10px;box-shadow:0 1px 3px #0002}.name{width:150px}</style>
<div id="list"></div>
<script>window.CATALOG=%(catalog)s;window.KINDS=%(kinds)s;window.SIZES=%(sizes)s;</script>
<script type="module">
import {FarmScene} from '/static/scene.js';
const scene=new FarmScene(document.createElement('canvas'),{iconSheet:'/static/icons.svg'});
scene.set({id:'t',name:'t',size:4,level:80,server_time:0,is_owner:true,objects:[],home_projects:{entries:{}},coins:0,xp:0},window.CATALOG);
const list=document.getElementById('list');
for(const [type,name] of window.KINDS){const row=document.createElement('div');row.className='row';
  const label=document.createElement('div');label.className='name';label.textContent=name;row.append(label);
  const img=scene.thumb({type,w:2,h:2});
  for(const [w,h] of window.SIZES){const c=document.createElement('canvas');c.width=w;c.height=h;   // app.js thumbCanvas
    const g=c.getContext('2d'),k=Math.min(w/img.width,h/img.height),dw=img.width*k,dh=img.height*k;g.drawImage(img,(w-dw)/2,h-dh,dw,dh);
    const cell=document.createElement('div');cell.className='cell';cell.append(c);row.append(cell)}
  list.append(row)}
window.__done=true;
</script>"""


def thumbs(r, path: Path, catalog: dict) -> None:
    """The catalog miniatures: scene.thumb() fitted the way app.js thumbCanvas does it, old workshops first for scale."""
    kinds = list(OLD) + list(NEW)
    html = THUMB_PAGE % dict(catalog=json.dumps(catalog, ensure_ascii=False), kinds=json.dumps(kinds, ensure_ascii=False),
                             sizes=json.dumps(THUMBS))
    page = r.browser.new_page(viewport={"width": 640, "height": 40 + 164 * len(kinds)}, device_scale_factor=1)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def handle(route):
        url = route.request.url[len(farm.ORIGIN):].split("?")[0]
        if url == "/thumbs.html":
            return route.fulfill(body=html, content_type="text/html")
        p = STATIC / url[len("/static/"):] if url.startswith("/static/") else None
        if p and p.is_file():
            return route.fulfill(body=p.read_bytes(), content_type=farm.harness.TYPES.get(p.suffix, "application/octet-stream"))
        return route.fulfill(status=404, body="")

    page.route(farm.ORIGIN + "/**", handle)
    page.goto(farm.ORIGIN + "/thumbs.html")
    page.wait_for_function("window.__done === true", timeout=30000)
    page.screenshot(path=str(path), full_page=True)
    page.close()
    if errors:
        raise RuntimeError("thumbs: " + "\n".join(errors))


def compare(r, out: Path) -> None:
    """compare_day.png / compare_night.png: the farm's workshops on the left, the nine new buildings on the right, one scene,
    one scale, everything at work, a label over each half."""
    from PIL import Image, ImageDraw
    objs = [building(k, t, 3 * (k % 3), 9 + 3 * (k // 3)) for k, (t, _) in enumerate(PEERS)]
    objs += [building(20 + k, t, 9 + 3 * (k % 3), 3 * (k // 3)) for k, (t, _) in enumerate(NEW)]
    snap = dict(id="calling-compare", name="Ферма", size=18, level=80, server_time=T0, is_owner=True, objects=objs,
                home_projects={"entries": {}}, coins=0, xp=0)
    for tag, night, _ in farm.MODES[:2]:
        path = out / f"compare_{tag}.png"
        r.shot(path, (1600, 900), snap, night=night, cam={"scale": 1.2, **farm.P(8.5, 8.5)}, motion=True, time=1.3)
        im = Image.open(path).convert("RGB")
        d = ImageDraw.Draw(im)
        for x, text in ((40, "Сейчас в игре: мастерские фермы"), (1000, "Новое: здания 6-го ранга")):
            d.rounded_rectangle((x - 14, 20, x + 16 + d.textlength(text, font=farm.font(26)), 66), 12, fill=(255, 250, 238))
            d.text((x, 28), text, fill=(74, 65, 54), font=farm.font(26))
        im.save(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(ROOT / ".local" / "callings-buildings"))
    out = Path(ap.parse_args().out)
    for d in (out, out / "close"):
        d.mkdir(parents=True, exist_ok=True)
    from qw_farm.catalog import public_catalog  # noqa: E402
    catalog = json.loads(json.dumps(public_catalog(), ensure_ascii=False))
    with farm.Renderer(STATIC, catalog) as r:
        busy = snapshot()
        for w, h in farm.VIEWPORTS:
            cam = {"scale": .62 if w < 650 else 1.0, **farm.P(7.5, 4.5)}
            for tag, night, contrast in farm.MODES:
                r.shot(out / f"{w}x{h}_{tag}.png", (w, h), busy, night=night, contrast=contrast, cam=cam, motion=True, time=1.3)
        for (typ, _), (x, y) in zip(NEW, NEW_AT):
            cam = {"scale": 3, **farm.P(x + 1, y + 1)}
            for tag, night, contrast in farm.MODES[:2]:
                r.shot(out / "close" / f"{typ}_{tag}.png", (900, 700), busy, night=night, contrast=contrast, cam=cam, motion=True,
                       time=1.3)
            r.shot(out / "close" / f"{typ}_idle.png", (900, 700), snapshot(False), cam=cam)
        thumbs(r, out / "thumbs.png", catalog)
        compare(r, out)
    print("frames:", out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
