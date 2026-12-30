"""Build the village map (qw_farm/static/village.svg) with the farm's own drawing code.

    python scripts/art/village/build_village.py                 # -> .local/village-generator/out/ (preview only)
    python scripts/art/village/build_village.py --install       # also writes qw_farm/static/village.svg (owner approval first)
    python scripts/art/village/build_village.py --sync-app      # only copies the last build's walk graph, crew points and house
                                                                # tap shapes into qw_farm/static/app.js (no art changes)

Outputs in --out:
    world.png      the 3200x2400 painted world (lossless, for previews and the pixel hash)
    village.svg    viewBox 2400x1800 with the world embedded once as WebP (same shape as the game asset)
    manifest.json  coordinates of the live layers in world units (night lights, chimney smoke, mill sails,
                   water wheel hub, gate posts, resident spots) — what app.js places over the art
    hashes.json    sha256 of the raw RGBA pixels, the WebP and the SVG, plus the tool versions that produced them
The render is deterministic: the scene uses a seeded generator and a fixed clock, no text is drawn on the canvas.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))

import harness  # noqa: E402

DEFAULT_OUT = ROOT / ".local" / "village-generator" / "out"
GAME_SVG = ROOT / "qw_farm" / "static" / "village.svg"
WEBP = {"quality": 88, "method": 6}          # the encoder settings of the 2026-10-15 asset
F = .75                                      # canvas px (3200x2400) -> world units (2400x1800)


def svg_document(webp: bytes) -> str:
    data = base64.b64encode(webp).decode()
    return ('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 2400 1800" '
            'preserveAspectRatio="xMidYMid meet"><title>Деревня</title>'
            f'<image width="2400" height="1800" xlink:href="data:image/webp;base64,{data}"/></svg>')


def _app_consts() -> dict:
    src = (ROOT / "qw_farm" / "static" / "app.js").read_text(encoding="utf-8")
    decl = [src[src.index(f"const {n}="):src.index(";\n", src.index(f"const {n}=")) + 1]
            for n in ("VILLAGE_SPOTS", "VILLAGE_PLACES", "VILLAGE_VISITOR_SPOTS", "VILLAGE_SITES", "VILLAGE_C")]   # VILLAGE_C line holds START/GATE/HALL
    js = "\n".join(decl) + ("\nconsole.log(JSON.stringify({spots:VILLAGE_SPOTS,places:VILLAGE_PLACES,visitors:VILLAGE_VISITOR_SPOTS,"
                            "sites:VILLAGE_SITES,gate:VILLAGE_GATE,hall:VILLAGE_HALL,start:VILLAGE_START}))")
    return json.loads(subprocess.run(["node", "-e", js], capture_output=True, text=True, encoding="utf-8", check=True).stdout)


def app_buttons() -> list:
    """Centres of the game's tap targets in the village (residents, guests, place signs, hall, gate), world units."""
    d = _app_consts()
    w = lambda x, y: [round(x * 24, 1), round(y * 18, 1)]  # noqa: E731
    return ([w(*v) for v in d["spots"].values()] + [w(p[3], p[4]) for p in d["places"]] + [w(*v) for v in d["visitors"]]
            + [w(*d["hall"]), w(*d["gate"])])


# Where the badge stood in the world until 2026-11-24 (a7dc241 moved it into the fixed .village-hud). The approved festival
# layers were placed clear of this rect; keeping it lets them rebuild byte-identical. Drop it when the layers are re-approved.
LEGACY_BADGE = [1070.0, 1067.8, 1330.0, 1131.8]


def festival_badge() -> list:
    """A world-unit rect the festival decor keeps clear of. The festival badge («Праздник 2/4») was a DOM plate under the
    plaza until 2026-11-24; it now lives in the screen-fixed .village-hud and covers no place of the world, and the CSS
    festival box it was measured from is gone (the stages are drawn by fest_stages.js). The old rect is kept so the
    approved festival layers rebuild byte-identical."""
    return LEGACY_BADGE


def walk_targets() -> dict:
    """Where the client sends the player (app.js villageGo targets), in world units: these become the graph's anchors."""
    d = _app_consts()
    w = lambda x, y: [round(x * 24, 1), round(y * 18, 1)]  # noqa: E731  (% of the world -> world units)
    t = {name: w(x, y + 1.6) for name, (x, y) in d["spots"].items()}
    t.update({f"place:{p[0]}": w(p[3], p[4] + 2.4) for p in d["places"]})
    t.update({f"visitor:{i}": w(x, y + 1.6) for i, (x, y) in enumerate(d["visitors"])})
    t["gate"] = w(d["gate"][0], d["gate"][1] - 1.2)
    t["hall"] = w(d["hall"][0], d["hall"][1] + 3.6)
    t["start"] = w(*d["start"])
    return t


def walk_sites() -> dict:
    """Approach points only the game's graph gets (village.js meta.walk; the festival layers were placed by the roads without
    them), world units: the construction sites' (app.js VILLAGE_SITES buttons walk to [x, y + 3.2] %) and the post's, at its
    door by the letter box. The post's yard is part of its plot, and from the button's point under the roof the nearest way in
    was the plot's back corner: a walk from the square went round the next house (2026-12-19)."""
    d = _app_consts()
    w = lambda x, y: [round(x * 24, 1), round(y * 18, 1)]  # noqa: E731
    post = next(p for p in d["places"] if p[0] == "post")
    return {**{f"site:{s[0]}": w(s[2], s[3] + 3.2) for s in d["sites"]}, "place:post": w(post[3] + 2.3, post[4] + 5.6)}


def manifest(meta: dict) -> dict:
    """Live-layer coordinates in village world units, built the way the 2026-10-15 export filled app.js."""
    u = lambda x, y: [round(x * F), round(y * F)]           # noqa: E731
    pc = lambda x, y: [round(x / 32, 1), round(y / 24, 1)]  # noqa: E731  (percent of the world)
    lights = [meta["gate_art"]["lantern"] + ["l"]]          # the lantern on the «Ферма» gate (gate.js)
    if meta.get("den"):                                      # the bear den's round window (added by hand then)
        lights.append(u(*meta["den"]["window"]) + ["r"])
    for i, (x, y, k) in enumerate(meta["windows"]):
        if k == "r" or (i * 7) % 10 < 8:                     # a few windows stay dark
            lights.append(u(x, y) + [k])
    for c in (meta["clock"], meta["clock2"]):
        lights.append(u(*c) + ["c"])
    for x, y in meta["lamps"]:
        lights.append(u(x, y) + ["l"])
    for x, y in meta["pools"]:
        lights.append(u(x, y) + ["p"])
    return {
        "world": [2400, 1800],
        "residents": {name: {"sha256": hashlib.sha256(svg.encode()).hexdigest()}
                      for name, svg in meta["residents"].items()},
        "guests": {gid: {"sha256": hashlib.sha256(svg.encode()).hexdigest()} for gid, svg in meta["guests"].items()},
        "lights": lights,
        "smoke": [u(x, y) for x, y in meta["smoke"]],
        "sails": [u(x, y) for x, y in meta["sails"]],
        "wheel_hub": u(*meta["wheel"]),
        # box of the live wheel (app.js villageWaterWheel, % of the world): VILLAGE_WHEEL_SVG viewBox -40 -50 80 95, hub at 0,0
        "wheel_box": [round((meta["wheel"][0] * F - 40) / 24, 2), round((meta["wheel"][1] * F - 50) / 18, 2), 3.33, 5.28],
        # the «Ферма» board = the DOM button (app.js VILLAGE_GATE_SIGN / VILLAGE_GATE_BOARD): its art and box come from here
        "gate_board": {"posts": [[round(x, 1), round(y, 1)] for x, y in meta["gate_art"]["posts"]],
                 "board_box": meta["gate_art"]["board"]["box"], "board_pct": meta["gate_art"]["board"]["pct"],
                 "lantern": meta["gate_art"]["lantern"],
                 # the whole arch once more as the game's layer at the arch plane's depth (app.js VILLAGE_GATE_ARCH, gate.js archSvg)
                 "arch_pct": meta["gate_art"]["arch"]["pct"], "arch_depth": meta["gate_art"]["arch"]["depth"]},
        "spots": {k: pc(x, y - 26) for k, (x, y) in meta["spots"].items()},
        "hall": pc(*meta["hall"]),
        "gate": pc(meta["gate"][0], meta["gate"][1] - 70),
        "plaza_corner": u(*meta["plaza"][0]),
        # construction (build.js, FARM_VILLAGE_CONSTRUCTION.md §6): sites by id — caption point (% of the world), boxes of the stage
        # pieces, the stalls' foot lines and the crew's foot points (world units); the stalls of the rows — owner, place (tiles) and boxes
        "sites": {s["id"]: {"label": s["label"], "sign": pc(*s["at"])} for s in meta["sites"]},
        # tap areas (app.js VILLAGE_HOUSES): each building's screen silhouette, world units
        "houses": {h["id"]: [u(x, y) for x, y in h["poly"]] for h in meta["houses"]},
        # what can stand in front of a figure (walk.js covered): silhouettes, tall boxes, tree crowns — world units
        "cover": meta["cover"],
        "build": {k: meta["build"][k] for k in ("boxes", "feet", "crew")},
        "stalls": meta["build"]["stalls"],
        # the peddler (merchant.js): cart layer box, the magpie's foot point and the cart's foot line, world units
        "merchant": {k: meta["merchant"][k] for k in ("cart", "foot", "stand")},
        # the train at the halt (village.js meta.rail, app.js VILLAGE_RAIL): the boxes of its two layers, where it runs, world units
        "rail": {k: v for k, v in meta["rail"].items() if k != "svg"},
        # walk graph (walk.js, README «Граф проходимости»): flat world-unit node pairs, flat index pairs, named anchors
        "walk": {k: meta["walk"][k] for k in ("nodes", "edges", "anchors", "areas", "cond", "keys")},
        # the New Year fir on the plaza and its empty loops for the players' named toys (fest_ny_toy), world units
        "new_year_fir": {k: meta["fest"]["new_year"][k] for k in ("fir", "hooks")},
        # what stands in the decor layers (fest_kit.js K.stand): the line each piece is stacked at and its silhouette (audit_village.py)
        "fest_pieces": {fid: f["pieces"] for fid, f in meta["fest"].items()},
        "problems": meta.get("problems", []) + meta["walk"]["problems"] + [p for f in meta["fest"].values() for p in f["problems"]],
    }


INPUTS = ("scripts/art/village/residents.js", "scripts/art/village/guests.js", "scripts/art/village/crew-residents.js",
          "scripts/art/village/host-residents.js", "scripts/art/village/trickster-residents.js", "scripts/art/village/gate.js", "scripts/art/village/svg_ctx.js", "scripts/art/village/walk.js", "scripts/art/village/player.js", "scripts/art/village/fest_posidelki.js", "scripts/art/village/fest_kit.js", "scripts/art/village/fest_snow.js", "scripts/art/village/fest_newyear.js", "scripts/art/village/fest_maslenitsa.js", "scripts/art/village/fest_flowers.js", "scripts/art/village/fest_fools.js", "scripts/art/village/fest_cosmos.js", "scripts/art/village/build.js", "scripts/art/village/crew.js", "scripts/art/village/merchant.js", "scripts/art/village/contrast_paths.js", "scripts/art/village/rail.js", "scripts/art/village/coop_preview.js", "qw_farm/static/scene_buildings.js", "qw_farm/static/scene.js", "qw_farm/static/scene_expansion.js",
          "qw_farm/static/scene_map.js", "scripts/art/village/village.js", "scripts/art/village/common.js")


def inputs() -> dict:
    """sha256 of everything the picture depends on: a changed hash here explains a changed picture."""
    out = {p: hashlib.sha256((ROOT / p).read_bytes()).hexdigest()[:16] for p in (*INPUTS, "scripts/art/village/fest_pumpkin.js", "scripts/art/village/pumpkin_jack.js", "scripts/art/village/santa_guests.js")}
    return out


def versions() -> dict:
    import PIL
    from PIL import features
    return {"chromium": Path(harness._chromium() or "playwright-default").parent.parent.name,
            "pillow": PIL.__version__, "libwebp": features.version("webp")}


def build(out: Path, install: bool = False) -> dict:
    from PIL import Image
    harness._env_browsers()
    res = harness.run("village.js", {"targets": walk_targets(), "sites": walk_sites(), "buttons": app_buttons(), "badge": festival_badge()})
    out.mkdir(parents=True, exist_ok=True)
    png = res["world"]
    im = Image.open(io.BytesIO(png)).convert("RGB")
    buf = io.BytesIO()
    im.save(buf, "WEBP", **WEBP)
    webp = buf.getvalue()
    svg = svg_document(webp)
    man = manifest(res["meta"])
    (out / "world.png").write_bytes(png)
    (out / "village.svg").write_text(svg, encoding="utf-8", newline="")
    (out / "walk_check.json").write_text(json.dumps({"graph": res["meta"]["walk"]["debug"], "blockers": res["meta"]["walk_blockers"],
                                                     "dropped": res["meta"]["walk"]["dropped"], "kept_covered": res["meta"]["walk"]["kept_covered"], "kept_at": res["meta"]["walk"]["kept_at"], "bent": res["meta"]["walk"]["bent"], "shortcuts": res["meta"]["walk"]["shortcuts"], "slipped": res["meta"]["walk"]["slipped"], "loose_dropped": res["meta"]["walk"]["loose_dropped"]}, ensure_ascii=False), encoding="utf-8")
    (out / "player.svg").write_text(res["meta"]["player"], encoding="utf-8", newline="")
    (out / "village-merchant.svg").write_text(res["meta"]["merchant"]["svg"], encoding="utf-8", newline="")
    (out / "village-rail.svg").write_text(res["meta"]["rail"]["svg"], encoding="utf-8", newline="")
    (out / "build").mkdir(exist_ok=True)   # construction pieces one by one (previews) and the sprite the game uses
    for pid, svg_text in res["meta"]["build"]["files"].items():
        (out / "build" / f"{pid}.svg").write_text(svg_text, encoding="utf-8", newline="")
    (out / "village-build.svg").write_text(res["meta"]["build"]["sprite"], encoding="utf-8", newline="")
    for name, svg_text in res["meta"]["build"]["figures"].items():   # the crew (crew.js): inline in app.js VILLAGE_CREW
        (out / "build" / f"crew-{name}.svg").write_text(svg_text, encoding="utf-8", newline="")
    (out / "merchant-figure.svg").write_text(res["meta"]["merchant"]["figure"], encoding="utf-8", newline="")
    (out / "pooh-roaming.svg").write_text(res["meta"]["pooh_roaming"], encoding="utf-8", newline="")
    (out / "resident-figures.json").write_text(
        json.dumps(res["meta"]["residents"], ensure_ascii=False, separators=(",", ":")), encoding="utf-8", newline="")
    (out / "guest-figures.json").write_text(   # the village guests (guests.js): inline in app.js VILLAGE_VISITOR_FIGURES
        json.dumps(res["meta"]["guests"], ensure_ascii=False, separators=(",", ":")), encoding="utf-8", newline="")
    for fid, layer in res["meta"]["fest"].items():   # festival layers: qw_farm/static/village-fest-<id>.svg
        (out / f"village-fest-{fid}.svg").write_text(layer["svg"], encoding="utf-8", newline="")
    jack = res["meta"]["fest"]["pumpkin_night"]["jack"]
    if jack:
        # Review artifact only: the live character is integrated separately after owner approval.
        (out / "pumpkin-jack.svg").write_text(jack["svg"], encoding="utf-8", newline="")
        (out / "pumpkin-jack.json").write_text(json.dumps({k: v for k, v in jack.items() if k != "svg"}, ensure_ascii=False, indent=2), encoding="utf-8")
    guests = res["meta"]["fest"]["new_year"].get("guests")
    if guests:
        # «Битва с Сантой» guests by the swan pond (santa_guests.js): a live button, installed with the battle (owner approval first)
        (out / "santa-guests.svg").write_text(guests["svg"], encoding="utf-8", newline="")
        (out / "santa-guests.json").write_text(json.dumps({k: v for k, v in guests.items() if k != "svg"}, ensure_ascii=False, indent=2), encoding="utf-8")
    (out / "gate_board.svg").write_text(res["meta"]["gate_art"]["board"]["svg"], encoding="utf-8", newline="")
    (out / "gate_arch.svg").write_text(res["meta"]["gate_art"]["arch"]["svg"], encoding="utf-8", newline="")
    # «Контрастный режим» path edges (contrast_paths.js): a vector layer of the game, qw_farm/static/village-contrast-paths.svg
    (out / "village-contrast-paths.svg").write_text(res["meta"]["contrast_paths"]["svg"], encoding="utf-8", newline="")
    (out / "manifest.json").write_text(json.dumps(man, ensure_ascii=False, indent=1), encoding="utf-8")
    hashes = {"rgba_sha256": hashlib.sha256(im.tobytes()).hexdigest(),
              "webp_sha256": hashlib.sha256(webp).hexdigest(),
              "svg_sha256": hashlib.sha256(svg.encode()).hexdigest(),
              "svg_bytes": len(svg.encode()), "versions": versions(), "inputs": inputs(),
              "fest_sha256": {fid: hashlib.sha256(f["svg"].encode()).hexdigest() for fid, f in res["meta"]["fest"].items()},
              "jack_sha256": hashlib.sha256(jack["svg"].encode()).hexdigest() if jack else None,
              "residents_sha256": man["residents"],
              "guests_sha256": man["guests"],
              "pooh_roaming_sha256": hashlib.sha256(res["meta"]["pooh_roaming"].encode()).hexdigest(),
              "merchant_sha256": hashlib.sha256((res["meta"]["merchant"]["svg"] + res["meta"]["merchant"]["figure"]).encode()).hexdigest(),
              "build_sha256": hashlib.sha256(res["meta"]["build"]["sprite"].encode()).hexdigest(),
              "rail_sha256": hashlib.sha256(res["meta"]["rail"]["svg"].encode()).hexdigest(),
              "contrast_paths_sha256": hashlib.sha256(res["meta"]["contrast_paths"]["svg"].encode()).hexdigest()}
    (out / "hashes.json").write_text(json.dumps(hashes, indent=1), encoding="utf-8")
    if man["problems"]:
        print("layout problems:", *man["problems"], sep="\n  ")
    if install:
        GAME_SVG.write_text(svg, encoding="utf-8", newline="")
        for fid, layer in res["meta"]["fest"].items():
            (GAME_SVG.parent / f"village-fest-{fid}.svg").write_text(layer["svg"], encoding="utf-8", newline="")
        (GAME_SVG.parent / "village-merchant.svg").write_text(res["meta"]["merchant"]["svg"], encoding="utf-8", newline="")
        (GAME_SVG.parent / "village-build.svg").write_text(res["meta"]["build"]["sprite"], encoding="utf-8", newline="")
        (GAME_SVG.parent / "village-rail.svg").write_text(res["meta"]["rail"]["svg"], encoding="utf-8", newline="")
        if guests:
            (GAME_SVG.parent / "santa-guests.svg").write_text(guests["svg"], encoding="utf-8", newline="")
        (GAME_SVG.parent / "village-contrast-paths.svg").write_text(res["meta"]["contrast_paths"]["svg"], encoding="utf-8", newline="")
        print("installed", GAME_SVG, "and festival layers", ", ".join(res["meta"]["fest"]))
    return hashes


APP_JS = ROOT / "qw_farm" / "static" / "app.js"


def sync_app(man: dict, out: Path = DEFAULT_OUT) -> list[str]:
    """Copy what app.js must hold verbatim from the generator (test_walk.py, test_reproducible.py, audit_village.py compare
    them): the walk graph, the construction boxes and crew foot points, the houses' tap silhouettes, the gate arch layer,
    the night lights, the chimney smoke and the train's layer boxes.
    Which house opens what (the second field of VILLAGE_HOUSES) is decided in app.js and stays. Returns the names of the
    constants it changed."""
    with open(APP_JS, encoding="utf-8", newline="") as f:
        src = f.read()
    j = lambda v: json.dumps(v, separators=(",", ":"), ensure_ascii=False)
    changed = []

    def span(name: str) -> tuple[int, int]:
        a = src.index(f"const {name}=")
        return a, src.index(";\n", a)

    def put(name: str, text: str) -> None:
        nonlocal src
        a, b = span(name)
        if src[a:b] != text:
            src = src[:a] + text + src[b:]
            changed.append(name)

    w = man["walk"]
    put("VILLAGE_WALK", f"const VILLAGE_WALK={{n:{j(w['nodes'])},e:{j(w['edges'])},a:{j(w['anchors'])},z:{j(w['areas'])},c:{j(w['cond'])},k:{j(w['keys'])}}}")
    a, b = span("VILLAGE_BUILD")
    build = json.loads(src[a + len("const VILLAGE_BUILD="):b])
    build.update(man["build"])
    put("VILLAGE_BUILD", "const VILLAGE_BUILD=" + j(build))
    a, b = span("VILLAGE_HOUSES")
    houses = re.findall(r"\['([^']+)','([^']+)',\[\[", src[a:b])
    missing = [hid for hid, _ in houses if hid not in man["houses"]]
    assert not missing, f"app.js VILLAGE_HOUSES names houses the generator no longer has: {missing}"
    put("VILLAGE_HOUSES", "const VILLAGE_HOUSES=[" + ",".join(f"['{hid}','{to}',{j(man['houses'][hid])}]" for hid, to in houses) + "]")
    g = man["gate_board"]
    put("VILLAGE_GATE_ARCH", "const VILLAGE_GATE_ARCH=" + j({"svg": (out / "gate_arch.svg").read_text(encoding="utf-8"),
                                                          "box": g["arch_pct"], "depth": g["arch_depth"]}))
    put("VILLAGE_LIGHTS", "const VILLAGE_LIGHTS=[" + ",".join(f"[{x},{y},'{k}']" for x, y, k in man["lights"]) + "]")
    put("VILLAGE_SMOKE", "const VILLAGE_SMOKE=" + j(man["smoke"]))
    r = man["rail"]
    put("VILLAGE_RAIL", "const VILLAGE_RAIL=" + j({"asset": "village-rail.svg", **{k: r[k] for k in ("clip", "train", "front", "away", "light", "fade", "order")}}))
    if changed:
        with open(APP_JS, "w", encoding="utf-8", newline="") as f:
            f.write(src)
    return changed


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    ap.add_argument("--install", action="store_true", help="write qw_farm/static/village.svg (only after the owner approved the preview)")
    ap.add_argument("--sync-app", action="store_true", help="copy the last build's walk graph, crew points and house shapes into app.js")
    a = ap.parse_args()
    if a.sync_app:
        man = json.loads((a.out / "manifest.json").read_text(encoding="utf-8"))
        print("app.js:", ", ".join(sync_app(man, a.out)) or "already in sync")
        return
    print(json.dumps(build(a.out, a.install), indent=1))


if __name__ == "__main__":
    main()
