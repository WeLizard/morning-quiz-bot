"""Walk graph checks (needs a build; runs one if out/ is missing):

    python scripts/art/village/test_walk.py        # or: python -m pytest scripts/art/village/test_walk.py

- every node is reachable from every other (one connected network) and every walk target of app.js has an anchor;
- no edge crosses a building or prop footprint, a tree trunk, a fence or water (the bridge deck excepted) — checked here
  independently of walk.js, on the obstacle list the same render exported (out/walk_check.json, tile coordinates);
- nearest_point (the reference snap of README.md) puts taps on houses and grass onto an edge;
- app.js VILLAGE_WALK is exactly the generated graph;
- no long way round: from the start, the hall and the gate every approach point is reached by a way at most 2.6 times the
  straight line, and most node pairs a few tiles apart are joined about as directly (testers 2026-12-19: the walk to the
  greenhouse went out to the forest at the east edge and back, seven times the straight way);
- the «Контрастный режим» path edges (village-contrast-paths.svg) run along the walked roads, not across the grass;
- nowhere on the walk would the game draw the walker over a house or a crown in front of it (the audit's test,
  audit_village.py), but on the edges walk_check.json lists as kept.
"""
from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE))
import build_village  # noqa: E402

OUT = ROOT / ".local" / "village-generator" / "out"


def _load():
    if not (OUT / "walk_check.json").exists():
        build_village.build(OUT)
    man = json.loads((OUT / "manifest.json").read_text(encoding="utf-8"))
    chk = json.loads((OUT / "walk_check.json").read_text(encoding="utf-8"))
    return man["walk"], chk


def nearest_point(walk: dict, x: float, y: float):
    """Reference snap (README): the closest point of any edge to (x, y), world units -> (edge index, t, qx, qy, dist)."""
    n, e, best = walk["nodes"], walk["edges"], None
    for k in range(0, len(e), 2):
        ax, ay, bx, by = n[2 * e[k]], n[2 * e[k] + 1], n[2 * e[k + 1]], n[2 * e[k + 1] + 1]
        dx, dy = bx - ax, by - ay
        t = max(0.0, min(1.0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy or 1)))
        qx, qy = ax + t * dx, ay + t * dy
        d = math.hypot(x - qx, y - qy)
        if best is None or d < best[4]:
            best = (k // 2, t, qx, qy, d)
    return best


def test_connected_and_anchored():
    walk, _ = _load()
    nodes, edges = len(walk["nodes"]) // 2, walk["edges"]
    adj = [[] for _ in range(nodes)]
    for k in range(0, len(edges), 2):
        adj[edges[k]].append(edges[k + 1])
        adj[edges[k + 1]].append(edges[k])
    seen, todo = {0}, [0]
    while todo:
        for m in adj[todo.pop()]:
            if m not in seen:
                seen.add(m)
                todo.append(m)
    assert len(seen) == nodes, f"{nodes - len(seen)} nodes are cut off"
    assert all(isinstance(v, int) for v in walk["nodes"] + walk["edges"]), "compact integer format"
    assert all(0 <= walk["nodes"][i] <= 2400 and 0 <= walk["nodes"][i + 1] <= 1800 for i in range(0, len(walk["nodes"]), 2))
    targets = {**build_village.walk_targets(), **build_village.walk_sites()}
    # + the peddler's approach point, placed by the generator itself (merchant.js / village.js)
    assert sorted(walk["anchors"]) == sorted([*targets, "merchant"]), "every app.js walk target has an anchor"


def test_edges_avoid_houses_water_trees():
    _, chk = _load()
    g, b = chk["graph"], chk["blockers"]
    river, half = b["river"], b["river_width"] / 2
    pond = b["pond"]

    def seg(px, py, x1, y1, x2, y2):
        dx, dy = x2 - x1, y2 - y1
        t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy or 1)))
        return math.hypot(px - x1 - t * dx, py - y1 - t * dy)

    def hit(x, y):
        for r in b["occupied"]:
            if r[0] - .1 < x < r[2] + .1 and r[1] - .1 < y < r[3] + .1:
                return f"object {r}"
        for tx, ty, k in b["trees"]:
            if math.hypot(x - tx, y - ty) < .28 * k:
                return f"tree {tx:.1f},{ty:.1f}"
        for f in b["fences"]:
            if seg(x, y, *f) < .12:
                return f"fence {f}"
        on_bridge = any(r[0] - .05 < x < r[2] + .05 and r[1] - .05 < y < r[3] + .05 for r in b["bridges"])
        if not on_bridge:
            if min(math.hypot(x - a, y - c) for a, c in river) < half - .02:
                return "river"
            if ((x - pond["x"]) / pond["rx"]) ** 2 + ((y - pond["y"]) / pond["ry"]) ** 2 < 1:
                return "pond"
        return None

    bad = []
    for i, j in g["edges"]:
        (ax, ay), (bx, by) = g["nodes"][i], g["nodes"][j]
        steps = max(1, math.ceil(math.hypot(bx - ax, by - ay) / .05))
        for s in range(steps + 1):
            x, y = ax + (bx - ax) * s / steps, ay + (by - ay) * s / steps
            why = hit(x, y)
            if why:
                bad.append(f"edge {i}-{j} at {x:.2f},{y:.2f}: {why}")
                break
    assert not bad, "\n".join(bad[:20])


def test_taps_snap_to_paths():
    walk, _ = _load()
    # taps on a house, the grass by the river, the pond and the forest edge land on the network
    for x, y in ((1590, 820), (380, 900), (1240, 1250), (300, 1650), (1200, 1440)):
        k, t, qx, qy, d = nearest_point(walk, x, y)
        assert 0 <= t <= 1 and 0 <= qx <= 2400 and 0 <= qy <= 1800 and d < 400, (x, y, d)


def test_app_uses_generated_graph():
    walk, _ = _load()
    src = (ROOT / "qw_farm" / "static" / "app.js").read_text(encoding="utf-8")
    line = src[src.index("const VILLAGE_WALK="):src.index(";\n", src.index("const VILLAGE_WALK="))]
    j = lambda v: json.dumps(v, separators=(",", ":"), ensure_ascii=False)  # noqa: E731
    assert line == f"const VILLAGE_WALK={{n:{j(walk['nodes'])},e:{j(walk['edges'])},a:{j(walk['anchors'])},z:{j(walk['areas'])},c:{j(walk['cond'])},k:{j(walk['keys'])}}}"


def _distances(walk: dict, start: int) -> list:
    """Network distances (world units) from node `start` to every node: Dijkstra over the edge lengths."""
    import heapq
    n, e = walk["nodes"], walk["edges"]
    count = len(n) // 2
    adj = [[] for _ in range(count)]
    for k in range(0, len(e), 2):
        a, b = e[k], e[k + 1]
        length = math.hypot(n[2 * a] - n[2 * b], n[2 * a + 1] - n[2 * b + 1])
        adj[a].append((b, length))
        adj[b].append((a, length))
    dist, heap = [math.inf] * count, [(0.0, start)]
    dist[start] = 0.0
    while heap:
        d, u = heapq.heappop(heap)
        if d > dist[u]:
            continue
        for v, length in adj[u]:
            if d + length < dist[v]:
                dist[v] = d + length
                heapq.heappush(heap, (d + length, v))
    return dist


def test_no_long_way_round():
    walk, _ = _load()
    n, anchors, tile = walk["nodes"], walk["anchors"], math.hypot(35.1, 17.55)
    at = lambda i: (n[2 * i], n[2 * i + 1])  # noqa: E731
    for hub in ("start", "hall", "gate"):
        dist = _distances(walk, anchors[hub])
        for name, i in anchors.items():
            straight = math.dist(at(anchors[hub]), at(i))
            if straight > tile:
                assert dist[i] <= 2.6 * straight, (hub, name, round(dist[i] / straight, 2))
    ratios = []
    for i in range(len(n) // 2):
        dist = _distances(walk, i)
        for j in range(i + 1, len(n) // 2):
            straight = math.dist(at(i), at(j))
            if 2 * tile <= straight <= 10 * tile:
                ratios.append(dist[j] / straight)
    ratios.sort()
    assert ratios[int(.9 * len(ratios))] <= 2.6, ("most nearby nodes are joined directly", round(ratios[int(.9 * len(ratios))], 2))


def test_contrast_edges_follow_the_paths():
    import audit_village
    walk, _ = _load()
    occ = audit_village.occluders(json.loads((OUT / "manifest.json").read_text(encoding="utf-8")))
    svg = (OUT / "village-contrast-paths.svg").read_text(encoding="utf-8")
    a, _, _, d, e, f = map(float, re.search(r"matrix\(([^)]*)\)", svg).group(1).split())
    segs = [tuple(map(float, m)) for m in re.findall(r"M(-?[\d.]+) (-?[\d.]+)L(-?[\d.]+) (-?[\d.]+)", svg)]
    assert len(segs) > 100, "the layer has path edges"
    hidden = 0
    for x0, y0, x1, y1 in segs:
        mx, my = a * (x0 + x1) / 2 + e, d * (y0 + y1) / 2 + f
        if mx < 80 or mx > 2320 or my > 1700:   # roads leave the world past the last node of the graph
            continue
        # a stretch of road behind tree crowns or a house is painted (and outlined) but not walked: a figure there would be
        # drawn over what stands in front of it (walk.js covered)
        if any(audit_village.covered_columns(poly, base, (mx, my)) >= audit_village.MIN_COLUMNS for _, _, poly, base, _ in occ):
            hidden += 1
            continue
        # 50: a road junction behind a crown is walked round on the open grass beside it (walk.js bends)
        assert nearest_point(walk, mx, my)[4] < 50, ("path edge away from the walked roads", round(mx), round(my))
    assert hidden < len(segs) / 10, ("most outlined road is walked", hidden, len(segs))



def test_walker_never_drawn_behind_things():
    """The audit's test (audit_village.py) on every edge as exported, every 12 world units: a figure there is not covered by a
    house or a crown standing in front of it, and the gate arch's one layer is not drawn over a figure in front of a post
    (audit 2026-12-19: a shortcut past the gate's near post, a meadow path along a pine's top, the tavern's plot linked
    behind a tree). Only the edges the village needs and walk_check.json counts as kept may break it, and an edge with
    conditions (walk.js mergeWalk) only behind the building of a site it names: the game leaves it out once that stands."""
    import audit_village
    walk, chk = _load()
    occ = audit_village.occluders(json.loads((OUT / "manifest.json").read_text(encoding="utf-8")))
    boxes = [(min(p[0] for p in poly), min(p[1] for p in poly), max(p[0] for p in poly), max(p[1] for p in poly)) for _, _, poly, _, _ in occ]
    kept = {tuple(sorted(tuple(q) for q in pq)) for pq in chk["kept_at"]}
    n, e, bad = walk["nodes"], walk["edges"], []
    for k in range(0, len(e), 2):
        a, b = (n[2 * e[k]], n[2 * e[k] + 1]), (n[2 * e[k + 1]], n[2 * e[k + 1] + 1])
        if tuple(sorted([a, b])) in kept:
            continue
        cond = {key for bit, key in enumerate(walk["keys"]) if walk["cond"][k // 2] >> bit & 1}
        steps = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / 12))
        for s in range(steps + 1):
            x, y = a[0] + (b[0] - a[0]) * s / steps, a[1] + (b[1] - a[1]) * s / steps
            by = next((oid for (oid, _, poly, base, depth), (x0, y0, x1, y1) in zip(occ, boxes)
                       if oid not in cond and x + audit_village.BODY_W >= x0 and x - audit_village.BODY_W <= x1 and y - 6 >= y0 and y - audit_village.BODY_H <= y1
                       and audit_village.covered_columns(poly, base, (x, y), depth) >= audit_village.MIN_COLUMNS), None)
            if by:
                bad.append(f"edge {e[k]}-{e[k + 1]} at {round(x)},{round(y)}: behind {by}")
                break
    assert not bad, "\n".join(bad[:20])


def test_nobody_walks_into_the_decor():
    """What stands in a festival's layer (fest_kit.js K.stand) is a layer of its own among the figures: on the paths open in its
    season nobody is inside it or stacked on its wrong side (2026-12-30: the path to Соня's door led through her basket, a stub
    of the plaza ended inside the pancake table)."""
    import audit_village
    man = json.loads((OUT / "manifest.json").read_text(encoding="utf-8"))
    assert all(man["fest_pieces"].values()), "every layer has what stands in it"
    bad = audit_village.decor_conflicts(man, audit_village.figure_points(man, audit_village.app_consts()))
    assert not bad, "\n".join(f"{c['kind']} {c['name']} at {c['foot']}: {c['by']}" for c in bad[:20])


if __name__ == "__main__":
    test_connected_and_anchored()
    test_edges_avoid_houses_water_trees()
    test_taps_snap_to_paths()
    test_app_uses_generated_graph()
    test_no_long_way_round()
    test_contrast_edges_follow_the_paths()
    test_walker_never_drawn_behind_things()
    test_nobody_walks_into_the_decor()
    print("ok")
