"""Preview of the rank-6 calling buildings (FARM_CALLINGS.md stage 2, §2) on the farm's own scene.

The farm's FarmScene (qw_farm/static/scene.js) paints a farm snapshot in headless Chromium with the working tree's
scene_buildings.js: on the left the farm's existing workshops (garage, Бодрильня, oil press, bakery), on the right the new
buildings, so style and scale read side by side. Every building is busy (smoke, glow, the saw); frames at 375x812,
390x844 and 1280x800, day and night, regular and contrast mode, plus a close-up of each new building.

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
NEW = (("smithy", "Кузница"), ("joinery", "Столярный двор"), ("vigor_lab", "Лаборатория бодрости"))


def building(i, typ, x, y, busy=True):
    jobs = [dict(id=f"j{i}", recipe="preview", started_at=T0 - 300, ready_at=T0 + 900)] if busy else []
    return dict(id=f"b{i}", type=typ, x=x, y=y, w=2, h=2, revision=0, level=1, jobs=jobs, animal=None, animal_job=None)


def snapshot(busy=True) -> dict:
    """Old workshops in a column going left-down, the new ones in a row going right-down, a road between them."""
    objs = [building(k, t, 0, 3 + 3 * k, busy) for k, (t, _) in enumerate(OLD)]
    objs += [building(10 + k, t, 3 + 3 * k, 0, busy) for k, (t, _) in enumerate(NEW)]
    objs += [dict(id=f"r{k}", type="road", x=2, y=k, w=1, h=1, revision=0) for k in range(2, 14)]
    objs += [dict(id=f"q{k}", type="road", x=k, y=2, w=1, h=1, revision=0) for k in range(3, 12)]
    return dict(id="calling-buildings", name="Ферма", size=14, level=80, server_time=T0, is_owner=True, objects=objs,
                home_projects={"entries": {}}, coins=0, xp=0)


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
            cam = {"scale": .9 if w < 650 else 1.25, **farm.P(4, 3)}
            for tag, night, contrast in farm.MODES:
                r.shot(out / f"{w}x{h}_{tag}.png", (w, h), busy, night=night, contrast=contrast, cam=cam, motion=True, time=1.3)
        for k, (typ, _) in enumerate(NEW):
            for tag, night, contrast in farm.MODES[:2]:
                cam = {"scale": 3, **farm.P(4 + 3 * k, 1)}
                r.shot(out / "close" / f"{typ}_{tag}.png", (900, 700), busy, night=night, contrast=contrast, cam=cam, motion=True,
                       time=1.3)
            cam = {"scale": 3, **farm.P(4 + 3 * k, 1)}
            r.shot(out / "close" / f"{typ}_idle.png", (900, 700), snapshot(False), cam=cam)
    print("frames:", out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
