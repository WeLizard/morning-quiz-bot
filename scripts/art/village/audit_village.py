"""Village audit: where figures may stand and what covers them, drawn over the real map.

    python scripts/art/village/audit_village.py            # uses .local/village-generator/out (build_village.py first)
    python scripts/art/village/audit_village.py --out DIR  # default .local/village-audit

The village art is one flat picture; residents, guests, the crew, the peddler and the player are DOM figures drawn OVER it.
A figure whose body overlaps a house or a tree crown that stands IN FRONT of it (lower on screen) therefore looks as if it
stood on the roof or in the crown. This tool checks every place a figure can be:
  - the walk graph (manifest «walk»: the edges sampled every 12 units, the approach points) — the player and the strolls;
  - the residents' feet (app.js VILLAGE_RESIDENT_FIGURES), the guests' spots and the ends of their strolls
    (app.js villageGuestStroll, the same rule re-done here), the crew at the sites, the peddler, the player's start;
against what can stand in front of a figure as the generator exports it (manifest «cover»: silhouettes, tall boxes, crowns) and
against what a festival or the fund's last stage puts there (manifest «fest_pieces»: each piece is the game's own layer stacked
at its foot line, so a figure must be over it in front of it and under it behind it, and never inside it).

Figure size is the phone's (the village world is 1600 CSS px wide there, so a 60 px figure is 90 world units tall):
the body box is 32×62 world units above the feet. On a computer the world is twice as large and figures half as tall.

Outputs: walk.png (the whole map: walkable ground green, walk graph dark green, buildings red outlines, figure points,
conflicts magenta), crops/<n>.png (a close-up of every conflict cluster), report.md (what, where, covered by what).
"""
from __future__ import annotations

import argparse
import json
import math
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
GEN = ROOT / ".local" / "village-generator" / "out"
OX, OY, K, TW, TH, F = 1600, 300, 1.3, 36, 18, .75          # village.js / common.js projection, canvas px -> world units
BODY_W, BODY_H = 16, 62                                      # half width and height of a figure on a phone, world units
MIN_COLUMNS = 2                                              # a grazed corner (one 4-unit column) is not reported


def tile_to_world(x: float, y: float, z: float = 0) -> tuple[float, float]:
    return ((OX + K * (x - y) * TW) * F, (OY + K * ((x + y) * TH - z)) * F)


def stands_in(at, foot, edge: float = .05) -> bool:
    """Are the feet (world units) inside the ground a thing stands on (tiles)? Walking along its very edge is not."""
    a, b = (foot[0] / F - OX) / K / TW, (foot[1] / F - OY) / K / TH
    x, y = (a + b) / 2, (b - a) / 2
    return at[0] + edge < x < at[2] - edge and at[1] + edge < y < at[3] - edge


def app_consts() -> dict:
    src = (ROOT / "qw_farm" / "static" / "app.js").read_text(encoding="utf-8")
    names = ("VILLAGE_VISITOR_SPOTS", "VILLAGE_BUILD", "VILLAGE_MERCHANT", "VILLAGE_C", "VILLAGE_HOUSES", "VILLAGE_WALK")
    decl = [src[src.index(f"const {n}="):src.index(";\n", src.index(f"const {n}=")) + 1] for n in names]
    js = "\n".join(decl) + ("\nconsole.log(JSON.stringify({visitors:VILLAGE_VISITOR_SPOTS,crew:VILLAGE_BUILD.crew,"
                            "merchant:VILLAGE_MERCHANT.foot,start:VILLAGE_START,gate:VILLAGE_GATE,houses:VILLAGE_HOUSES,walk:VILLAGE_WALK}))")
    # through stdin: the walk graph alone is longer than a Windows command line (32 767 characters)
    out = json.loads(subprocess.run(["node", "-"], input=js, capture_output=True, text=True, encoding="utf-8", check=True).stdout)
    marker = "const VILLAGE_RESIDENT_FIGURES="
    i = src.index(marker) + len(marker)
    out["residents"], _ = json.JSONDecoder().raw_decode(src[i:])
    return out


def guest_stroll(walk: dict, spot: list, sign: int) -> list:
    """app.js villageGuestStroll: as far as 40 units along the nearest walk edge, the other way at an edge's end."""
    n, e, p = walk["n"], walk["e"], (spot[0] * 24, spot[1] * 18)
    best = None
    for i in range(0, len(e), 2):
        a, b = (n[2 * e[i]], n[2 * e[i] + 1]), (n[2 * e[i + 1]], n[2 * e[i + 1] + 1])
        dx, dy = b[0] - a[0], b[1] - a[1]
        l2 = dx * dx + dy * dy or 1
        t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
        d = math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1])
        if best is None or d < best[0]:
            best = (d, t, dx, dy, math.sqrt(l2))
    assert best, "the walk graph has no edges"
    _, t, dx, dy, length = best
    ahead, back = (1 - t) * length, t * length
    if (ahead if sign > 0 else back) < 15:
        sign = -sign
    k = min(40, ahead if sign > 0 else back) * sign / length
    return [p[0] + dx * k, p[1] + dy * k]


def inside(poly, pt) -> bool:
    x, y, c = pt[0], pt[1], False
    for i in range(len(poly)):
        (x1, y1), (x2, y2) = poly[i], poly[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def column(poly, x: float):
    """Top and bottom of the polygon on the vertical line x (None when the line misses it)."""
    ys = []
    for i in range(len(poly)):
        (x1, y1), (x2, y2) = poly[i - 1], poly[i]
        if x1 != x2 and min(x1, x2) <= x <= max(x1, x2):
            ys.append(y1 + (y2 - y1) * (x - x1) / (x2 - x1))
    return (min(ys), max(ys)) if ys else None


def z_of(y: float) -> int:
    """app.js villageDepth without its offset (JS Math.round)."""
    return math.floor(max(0, min(100, y / 18)) * 10 + .5)


def covered_columns(poly, base, foot, depth=None) -> int:
    """How many 4-unit columns of the figure's body are drawn wrong against the thing.

    A figure is a flat card standing at its feet; in this projection what is nearer to the viewer is lower on screen. In each
    column of the body the building (or the crown) is in front when its own ground there — the bottom of the house's outline
    in that column, the trunk's foot for a tree — is lower than the figure's feet. So a figure in front of a side wall near a
    corner is in front of the wall (its column's outline is above the feet), and only a figure behind the house is covered.
    A thing with `depth` is also the game's own layer stacked at that depth (the gate arch, walk.js covered with `layered`):
    wrong are the columns where it is in front but the figure is stacked over it, or behind but the figure is stacked under."""
    fx, fy = foot
    over = depth is not None and z_of(fy) >= z_of(depth)
    hit = front = 0
    for xx in range(int(fx - BODY_W), int(fx + BODY_W) + 1, 4):
        span = column(poly, xx)
        if not span or span[0] >= fy - 6 or span[1] <= fy - BODY_H:
            continue
        if isinstance(base, (list, tuple)):              # a gate beam: its ground is the line of the arch plane
            ground = base[1] + (base[3] - base[1]) * (xx - base[0]) / (base[2] - base[0])
        else:
            ground = span[1] if base is None else base
        if ground > fy + 4:
            if depth is None or over:
                hit += 1
        elif depth is not None and not over:
            front += 1
    return max(hit, front)


def occluders(man: dict):
    """What can stand in front of a figure, as the generator exports it (manifest «cover», village.js): buildings' silhouettes
    (their ground is the outline's bottom in each column, base None), boxes of other tall things, tree crowns as drawn (their
    ground is the trunk's foot)."""
    out = []
    for o in man["cover"]:
        kind = "дерево" if o["id"].startswith(("tree@", "pine@")) else "дом"
        out.append((o["id"], kind, [tuple(p) for p in o["poly"]], o.get("line") or o["base"], o.get("depth")))
    return out


def decor(man: dict):
    """The standing things of every decor layer: the condition key of the paths they close (walk.js mergeWalk), silhouette, ground,
    the line the game stacks them at, their ground in tiles."""
    return [(f"fest:{fid}", f"{fid} #{i}", [tuple(p) for p in piece["poly"]], piece["base"], piece["depth"], piece["at"])
            for fid, pieces in man["fest_pieces"].items() for i, piece in enumerate(pieces)]


def figure_points(man: dict, app: dict) -> list:
    pts = []
    w = man["walk"]
    nodes = [(w["nodes"][2 * i], w["nodes"][2 * i + 1]) for i in range(len(w["nodes"]) // 2)]
    for i in range(0, len(w["edges"]), 2):
        a, b = nodes[w["edges"][i]], nodes[w["edges"][i + 1]]
        # an edge with conditions (walk.js mergeWalk) is walked only while the sites it names are not built
        skip = frozenset(key for bit, key in enumerate(w.get("keys", [])) if w["cond"][i // 2] >> bit & 1)
        steps = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / 12))
        for k in range(steps + 1):
            pts.append(("дорожка", f"ребро {w['edges'][i]}–{w['edges'][i + 1]}", (a[0] + (b[0] - a[0]) * k / steps, a[1] + (b[1] - a[1]) * k / steps), skip))
    for name, idx in w["anchors"].items():
        pts.append(("подход", name, nodes[idx]))
    for name, fig in app["residents"].items():
        pts.append(("житель", name, tuple(fig[0])))
    for i, spot in enumerate(app["visitors"]):
        pts.append(("гость", f"место {i}", (spot[0] * 24, spot[1] * 18)))
        for sign in (1, -1):
            pts.append(("гость", f"место {i}, прогулка {'+' if sign > 0 else '−'}", tuple(guest_stroll(app["walk"], spot, sign))))
    for site, feet in app["crew"].items():
        for j, f in enumerate(feet):
            pts.append(("бригада", f"{site} #{j}", tuple(f)))
    pts.append(("коробейница", "Сорока", tuple(app["merchant"])))
    pts.append(("игрок", "старт", (app["start"][0] * 24, app["start"][1] * 18)))
    return pts


def decor_conflicts(man: dict, points: list) -> list:
    """Figures inside a standing thing of a decor layer or stacked on its wrong side, on the paths open in its season."""
    out = []
    for key, oid, poly, base, depth, at in decor(man):
        x0, y0, x1, y1 = (f(p[i] for p in poly) for f, i in ((min, 0), (min, 1), (max, 0), (max, 1)))
        for kind, name, foot, *skip in points:
            if skip and key in skip[0] or not (x0 - BODY_W <= foot[0] <= x1 + BODY_W and y0 <= foot[1] <= y1 + BODY_H):
                continue
            if covered_columns(poly, base, foot, depth) >= MIN_COLUMNS or at and stands_in(at, foot):
                out.append({"kind": kind, "name": name, "foot": [round(foot[0]), round(foot[1])], "by": oid, "by_kind": "праздник"})
    return out


def audit(gen: Path, out: Path) -> dict:
    man = json.loads((gen / "manifest.json").read_text(encoding="utf-8"))
    app = app_consts()
    occ, points = occluders(man), figure_points(man, app)
    conflicts = decor_conflicts(man, points)
    for kind, name, foot, *skip in points:
        for oid, okind, poly, base, depth in occ:
            if skip and oid in skip[0]:
                continue
            if covered_columns(poly, base, foot, depth) >= MIN_COLUMNS:
                conflicts.append({"kind": kind, "name": name, "foot": [round(foot[0]), round(foot[1])], "by": oid, "by_kind": okind})
    # the walk graph in app.js is the generated one, and the tap shapes are the generated silhouettes
    same_walk = app["walk"]["n"] == man["walk"]["nodes"] and app["walk"]["e"] == man["walk"]["edges"]
    same_houses = all(man["houses"].get(h[0]) == h[2] for h in app["houses"])
    out.mkdir(parents=True, exist_ok=True)
    draw_map(gen, out, man, occ, app, conflicts)
    report(out, man, conflicts, same_walk, same_houses)
    return {"conflicts": len(conflicts), "same_walk": same_walk, "same_houses": same_houses}


def draw_map(gen: Path, out: Path, man: dict, occ: list, app: dict, conflicts: list) -> None:
    world = Image.open(gen / "world.png").convert("RGB").resize((2400, 1800), Image.Resampling.LANCZOS)
    over = Image.new("RGBA", world.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(over)
    for q in man["walk"]["areas"]:                                   # walkable ground: roads, lanes, plaza, bridge
        d.polygon([(q[i], q[i + 1]) for i in range(0, 8, 2)], fill=(60, 200, 90, 70))
    w = man["walk"]
    nodes = [(w["nodes"][2 * i], w["nodes"][2 * i + 1]) for i in range(len(w["nodes"]) // 2)]
    for i in range(0, len(w["edges"]), 2):
        d.line([nodes[w["edges"][i]], nodes[w["edges"][i + 1]]], fill=(20, 110, 40, 230), width=5)
    for _oid, okind, poly, _, _ in occ:                              # what a figure cannot stand in or behind
        if okind == "дом":
            d.polygon([tuple(p) for p in poly], outline=(220, 40, 40, 255), fill=(220, 40, 40, 40))
    for x, y, _s in check_trees(gen):
        fx, fy = tile_to_world(x, y)
        d.ellipse([fx - 5, fy - 5, fx + 5, fy + 5], fill=(150, 30, 30, 160))
    marks = {"житель": (40, 90, 220), "гость": (230, 150, 20), "бригада": (120, 60, 160), "коробейница": (0, 150, 150), "игрок": (0, 0, 0)}
    for kind, _name, foot, *_ in figure_points(man, app):
        if kind in marks:
            d.ellipse([foot[0] - 9, foot[1] - 9, foot[0] + 9, foot[1] + 9], fill=marks[kind] + (255,), outline=(255, 255, 255, 255), width=2)
    for c in conflicts:
        x, y = c["foot"]
        d.line([x - 14, y - 14, x + 14, y + 14], fill=(255, 0, 200, 255), width=6)
        d.line([x - 14, y + 14, x + 14, y - 14], fill=(255, 0, 200, 255), width=6)
    img = Image.alpha_composite(world.convert("RGBA"), over).convert("RGB")
    legend(img)
    img.resize((1600, 1200), Image.Resampling.LANCZOS).save(out / "walk.png")
    crops = out / "crops"
    crops.mkdir(exist_ok=True)
    for f in crops.glob("*.png"):
        f.unlink()
    seen = []
    for c in conflicts:                                              # one close-up per cluster
        x, y = c["foot"]
        if any(abs(x - a) < 150 and abs(y - b) < 120 for a, b in seen):
            continue
        seen.append((x, y))
        box = (max(0, x - 260), max(0, y - 200), min(2400, x + 260), min(1800, y + 120))
        img.crop(box).resize(((box[2] - box[0]) * 2, (box[3] - box[1]) * 2), Image.Resampling.LANCZOS).save(crops / f"{len(seen):02d}.png")


def check_trees(gen: Path):
    return json.loads((gen / "walk_check.json").read_text(encoding="utf-8"))["blockers"]["trees"]


def legend(img: Image.Image) -> None:
    d = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("arial.ttf", 30)
    except OSError:
        font = ImageFont.load_default()
    rows = [((60, 200, 90), "можно ходить: дороги, тропинки, площадь, мост"), ((20, 110, 40), "граф ходьбы игрока и прогулок"),
            ((220, 40, 40), "здания: стоять внутри и за ними нельзя"), ((150, 30, 30), "стволы деревьев"),
            ((40, 90, 220), "жители"), ((230, 150, 20), "гости и концы их прогулок"), ((120, 60, 160), "бригада на стройке"),
            ((255, 0, 200), "X — фигурку закрывает то, что стоит перед ней")]
    d.rectangle([20, 1500, 900, 1500 + 36 * len(rows) + 20], fill=(255, 250, 235))
    for i, (col, text) in enumerate(rows):
        y = 1515 + 36 * i
        d.rectangle([35, y, 65, y + 26], fill=col)
        d.text((80, y - 2), text, fill=(40, 30, 20), font=font)


def report(out: Path, man: dict, conflicts: list, same_walk: bool, same_houses: bool) -> None:
    by = {}
    for c in conflicts:
        by.setdefault((c["kind"], c["name"]), []).append(c)
    lines = ["# Аудит деревни: где фигурки стоят за домами и деревьями", "",
             f"- Граф ходьбы в app.js совпадает с генератором: {'да' if same_walk else 'НЕТ'}",
             f"- Формы нажатия домов в app.js совпадают с генератором: {'да' if same_houses else 'НЕТ'}",
             f"- Ошибки самого генератора (manifest problems): {len(man.get('problems', []))}",
             f"- Точек, где фигурку закрывает стоящее впереди: {len(conflicts)}", ""]
    for (kind, name), cs in sorted(by.items()):
        lines.append(f"- **{kind} · {name}** — ноги {cs[0]['foot']}: перед ней " + ", ".join(sorted({f'{c['by_kind']} {c['by']}' for c in cs})))
    (out / "report.md").write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")


def main() -> None:
    ap = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    ap.add_argument("--gen", type=Path, default=GEN)
    ap.add_argument("--out", type=Path, default=ROOT / ".local" / "village-audit")
    a = ap.parse_args()
    print(json.dumps(audit(a.gen, a.out), ensure_ascii=False))


if __name__ == "__main__":
    main()
