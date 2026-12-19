// The world round a land of the farm (docs/design/UI_RULES.md §6.1: a game world is a map, решение 2026-12-19): the
// shared painter of the land maps, with the farm's own drawing code (common.js) like the village (village.js). A land's
// world script (kombinat_world.js, coop_world.js) gives its layout — the ground of each tile, what lies flat, what stands,
// where nothing tall may stand — and this module paints it once; the land's build script ships it as
// qw_farm/static/<land>-map.svg (WebP inside). The land's live part (its buildings by stage, the vehicles, the lamps) is
// not painted here: the game lays the land's vector layers over the picture with the land's tile (0, 0) at (OX, OY).
import {makeS, B, P} from './common.js';

export const K = 4 / 3;               // canvas px per world unit: a 1800 x 1350 map is a 2400 x 1800 picture
export const GRASS = ['#c6d9a9', '#bfd39e'], SAND = ['#dcd4b6', '#d6ceb0'], ROAD = '#dbd3ae', LANE = '#d8cfac';

export const hash = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n) };
export const mod2 = v => ((v % 2) + 2) % 2;

/** Screen helpers of a map {W, H, OX, OY}: where a tile point is on the picture, and whether it is on it. */
export function mapSpace(MAP) {
  const scr = (x, y, z = 0) => [MAP.OX + (x - y) * 36, MAP.OY + (x + y) * 18 - z];
  const onMap = (x, y, m = 40) => { const [sx, sy] = scr(x, y); return sx > -m && sx < MAP.W + m && sy > -m && sy < MAP.H + m };
  return {scr, onMap};
}

/** The village's pond, smaller: a sandy rim, the water with a lighter middle, reeds on the far bank. */
export function pond(s, {x: px, y: py, rx: prx}) {
  const c = s.c, p = P(px, py), rx = prx * 36 * 1.25, ry = rx * .5;
  const blob = (k, ox, oy) => { c.beginPath(); for (let i = 0; i <= 40; i++) { const a = i / 40 * Math.PI * 2, r = 1 + .07 * Math.sin(3 * a + 1) + .05 * Math.cos(5 * a); const x = p.x + ox + Math.cos(a) * rx * r * k, y = p.y + oy + Math.sin(a) * ry * r * k; i ? c.lineTo(x, y) : c.moveTo(x, y) } c.closePath() };
  blob(1.12, 5, 8); c.fillStyle = '#c3cfaa'; c.fill(); blob(1.06, 1, 3); c.fillStyle = '#ded9b4'; c.fill(); blob(1, 0, 0); c.fillStyle = '#a6cdbf'; c.fill();
  const g = c.createRadialGradient(p.x - 20, p.y - 8, 6, p.x, p.y, rx * .95); g.addColorStop(0, '#6aa09f'); g.addColorStop(.55, '#80b3ac'); g.addColorStop(1, '#9fcabc');
  blob(.84, -4, -2); c.fillStyle = g; c.fill();
  for (let i = 0; i < 7; i++) {   // reeds along the far rim
    const a = Math.PI * (1.05 + i * .13), x = p.x + Math.cos(a) * rx * .98, y = p.y + Math.sin(a) * ry * .98;
    for (let k = 0; k < 4; k++) { const bx = x + (k - 1.5) * 3.2, h = 14 + ((i * 3 + k * 5) % 7); s.line(bx, y, bx + (k % 2 ? 2 : -2), y - h, '#68925d', 1.6); if (k % 2) s.ellipse(bx + 2, y - h - 2, 1.7, 4, '#8b6a48') }
  }
}
export const inPond = ({x: px, y: py, rx}, x, y, m = 0) => Math.hypot((x - px) / (rx + m), (y - py) / (rx * .8 + m)) < 1;

export function bush(s, x, y, berry) {
  const p = P(x, y);
  s.ellipse(p.x + 3, p.y + 2, 12, 4.5, '#6f8e5a30'); s.ellipse(p.x - 5, p.y - 3, 7, 6, '#78a269'); s.ellipse(p.x + 4, p.y - 4, 6.5, 5.5, '#86b074'); s.ellipse(p.x - 1, p.y - 8, 5.5, 5, '#8fbb7c');
  if (berry) { s.ellipse(p.x + 5, p.y - 6, 1.3, 1.3, '#d46f6a'); s.ellipse(p.x - 3, p.y - 4, 1.2, 1.2, '#d46f6a') }
}

export function flowers(s, x, y, i) {
  const p = P(x, y), cols = ['#e7a8b5', '#f1dc8a', '#c3b0de', '#f4f1e6'];
  for (let k = 0; k < 6; k++) { const fx = p.x + (k - 2.5) * 4.3, fy = p.y + ((k * 5) % 4) - 1, h = 6 + ((k * 3) % 4); s.line(fx, fy, fx, fy - h, '#7ea468', 1); s.ellipse(fx, fy - h - 1, 2.1, 1.8, cols[(k + i) % 4]); s.ellipse(fx, fy - h - 1, .8, .7, '#d9a93d') }
}

export function shed(s, x, y, col = '#c9a672') {   // the village's garden shed
  B.shadowAt(s, x, y, x + 1, y + 1, 36, 14); B.shedBox(s, col, x, y, x + 1, y + 1, 0, 16, 22);
  B.boards(s, 'y', y + 1, x, x + 1, 0, 16, 4, 'rgba(80,55,30,.22)'); B.doorY(s, y + 1, x + .5, .34, 13, '#8f7556'); B.shedRoof(s, x, y, x + 1, y + 1, 16, 22, '#8f7a6a', .1);
}

export function beds(s, x0, y0, x1, y1) {   // a kitchen garden: dug earth with green rows
  s.poly([P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)], '#a88a66');
  for (let x = x0 + .25; x < x1; x += .5) { s.poly([P(x, y0 + .1), P(x + .3, y0 + .1), P(x + .3, y1 - .1), P(x, y1 - .1)], '#8f7354'); for (let y = y0 + .3; y < y1 - .1; y += .4) { const p = P(x + .15, y); s.ellipse(p.x, p.y - 3, 4, 3, '#86b074') } }
}

/**
 * Paint a land's world. layout: {
 *   ground(x, y) → the colour of the tile (x, y);
 *   flat(s) — what lies on the ground (roads crossing, rails, ponds, gardens), drawn over the tiles;
 *   stand(add, s) — what stands, as add(depth, draw); the woods are added after it;
 *   blocked(x, y) — where no tree may stand (the land, the vehicles' corridors, the houses);
 *   woods: {thick: [edge px, share], ...} (optional) }.
 * Returns {png, meta: {windows, smoke, lamps}, map}: the picture and the night's lit windows, chimneys and lamps.
 */
export function paintWorld(MAP, layout) {
  const W = Math.round(MAP.W * K), H = Math.round(MAP.H * K), {scr, onMap} = mapSpace(MAP);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d'), s = makeS(c);
  c.fillStyle = GRASS[0]; c.fillRect(0, 0, W, H);
  c.setTransform(K, 0, 0, K, K * MAP.OX, K * MAP.OY);
  s.win = []; s.smk = []; s.lanternLights = [];
  for (let x = -40; x < 70; x++) for (let y = -40; y < 60; y++) if (onMap(x + .5, y + .5, 80)) s.tile(x, y, layout.ground(x, y));
  layout.flat(s);
  // everything that stands is drawn back to front
  const items = [];
  const add = (d, fn) => items.push([d, fn]);
  layout.stand(add, s);
  // the woods: thick round the edges, a few trees and bushes on the meadows; seeded, so the picture never changes
  for (let x = -34; x < 60; x += .9) for (let y = -34; y < 56; y += .9) {
    const jx = x + (hash(x, y) - .5) * .7, jy = y + (hash(y, x) - .5) * .7;
    if (!onMap(jx, jy, 60) || layout.blocked(jx, jy)) continue;
    const [sx, sy] = scr(jx, jy), edge = Math.min(sx, MAP.W - sx, sy, MAP.H - sy), r = hash(jx * 3.1, jy * 1.7);
    const thick = edge < 150 ? .82 : edge < 260 ? .4 : .05;
    if (r < thick) { const k = .85 + hash(jy, jx * 2) * .4; add(jx + jy, () => s.treeSprite(jx, jy, k)); continue }
    if (edge >= 150 && r > .985) add(jx + jy, () => bush(s, jx, jy, r > .993));
    else if (edge >= 150 && r > .97 && r <= .985) add(jx + jy, () => flowers(s, jx, jy, Math.round(x)));
  }
  items.sort((a, b) => a[0] - b[0]);
  for (const [, fn] of items) fn();
  const meta = {windows: s.win.map(([k, x, y, w, h]) => [k, +x.toFixed(2), +y.toFixed(2), w, h]),
    smoke: s.smk.map(([x, y]) => [+x.toFixed(2), +y.toFixed(2)]),
    lamps: s.lanternLights.map(p => [+p.x.toFixed(2), +p.y.toFixed(2)])};
  return {png: cv.toDataURL('image/png'), meta, map: MAP};
}
