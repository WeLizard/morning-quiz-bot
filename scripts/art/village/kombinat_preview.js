// «Комбинат», stage 1 preview (docs/tasks/FARM_KOMBINAT.md): the factory outskirts with three buildings named by purpose —
// the canning combine (разряд 1), the dairy combine (разряд 2) and the textile factory (разряд 3) — and the railway spur with
// the platform and the goods wagon, next to the farm's barn, mill and garage for scale and style. Everything is drawn with the
// farm's own builders (scene_buildings.js through B, the scene's tile/shadow/lantern) and its palette; no game file changes.
// Run by preview_kombinat.py; the review PNGs go to .local/kombinat-preview/.
import {makeS, B, P} from './common.js';
import {truck} from './coop_preview.js';
import {GAUGE, RAIL_Z, rails as track, crossingDeck as deck, semaphore, spot, frontRing, wagon as railWagon, tankWagon as railTank,
  locomotive as railLoco, bufferStop as railBuffer} from './rail.js';

const W = 1500, H = 820, SC = 1.15;
const NIGHT = 'rgba(12,24,43,.56)';     // FarmScene.paintLighting at full darkness
const BRICK = '#c98f72', MILK = '#e9e6da', MILK_TRIM = '#7fa7b8', TEXTILE = '#dcc08a', STEEL = '#d3d9da';

function rrect(c, x, y, w, h, r) {   // a rounded rectangle path the SVG recorder can keep (no roundRect there)
  c.beginPath(); c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r); c.lineTo(x + w, y + h - r);
  c.quadraticCurveTo(x + w, y + h, x + w - r, y + h); c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
  c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
}

/* ---------- a building site: 0 — the pit with stakes and a cord, 1 — the frame of posts and beams ---------- */
function site(s, x0, y0, x1, y1, stage, H) {
  B.ground(s, x0 - .05, y0 - .05, x1 + .05, y1 + .05, stage ? 'rgba(205,198,170,.5)' : 'rgba(150,120,85,.55)');
  if (stage === 0) {
    B.Q(s, '#8d6f4f', [x0 + .2, y0 + .2, 0, x1 - .2, y0 + .2, 0, x1 - .2, y1 - .2, 0, x0 + .2, y1 - .2, 0]);
    B.Q(s, '#6f563d', [x0 + .2, y0 + .2, 0, x1 - .2, y0 + .2, 0, x1 - .2, y0 + .32, -6, x0 + .32, y0 + .32, -6]);
    for (const [x, y, rx] of [[x0, y1 + .1, 13], [x1 + .05, y0 + .3, 11]]) { s.ellipse(B.px(x, y), B.py(x, y, 4), rx, rx * .5, '#a3835c'); s.ellipse(B.px(x, y) - 3, B.py(x, y, 6), rx * .55, rx * .28, '#b8986c') }
    for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) B.L(s, x, y, 0, x, y, 12, '#a88a62', 2.4);
    B.L(s, x0, y1, 10, x1, y1, 10, '#d9c27a', 1); B.L(s, x1, y0, 10, x1, y1, 10, '#d9c27a', 1);
    return;
  }
  B.plinth(s, '#bdb7a2', x0, y0, x1, y1, 5);
  const xs = [x0, (x0 + x1) / 2, x1], zs = [H / 2, H];
  for (const x of xs) B.L(s, x, y0, 5, x, y0, H, '#957852', 2.2);
  for (const y of [y0, (y0 + y1) / 2]) B.L(s, x0, y, 5, x0, y, H, '#957852', 2.2);
  for (const z of zs) { B.L(s, x0, y0, z, x1, y0, z, '#957852', 2); B.L(s, x0, y0, z, x0, y1, z, '#957852', 2) }
  for (const x of xs) B.L(s, x, y1, 5, x, y1, H, '#a88a62', 2.6);
  B.L(s, x1, (y0 + y1) / 2, 5, x1, (y0 + y1) / 2, H, '#a88a62', 2.6);
  for (const z of zs) { B.L(s, x0, y1, z, x1, y1, z, '#a88a62', 2); B.L(s, x1, y0, z, x1, y1, z, '#957852', 2) }
  B.L(s, x0, y1, 5, (x0 + x1) / 2, y1, H / 2, '#bfa477', 1.2); B.L(s, x1, y0, H / 2, x1, y1, H, '#bfa477', 1.2);
  B.crate(s, x1 + .25, y1 + .2, .32, 11); B.crate(s, x1 + .25, y1 - .25, .28, 9);
}

/* ---------- a plaque with the building's mark on its front wall (plane y = Y): a jar, a milk can or a spool ---------- */
function plaque(s, Y, xm, z, mark) {
  const y = Y + .02, w = .34, h = 15;
  B.Q(s, '#f0e5c0', [xm - w, y, z, xm + w, y, z, xm + w, y, z + h, xm - w, y, z + h], '#8c7356', 1);
  if (mark === 'jar') {
    B.Q(s, '#d4594a', [xm - .11, y, z + 3, xm + .11, y, z + 3, xm + .11, y, z + 10, xm - .11, y, z + 10]);   // tomato paste
    B.Q(s, '#a9c3bf', [xm - .12, y, z + 10, xm + .12, y, z + 10, xm + .12, y, z + 11.5, xm - .12, y, z + 11.5]);
    B.Q(s, '#8c8571', [xm - .1, y, z + 11.5, xm + .1, y, z + 11.5, xm + .1, y, z + 13, xm - .1, y, z + 13]);   // lid
    B.E(s, xm, y, z + 6.5, 2.4, 1.8, '#f3e6b0');
  } else if (mark === 'can') {
    B.Q(s, '#9fb3bd', [xm - .13, y, z + 3, xm + .13, y, z + 3, xm + .1, y, z + 9, xm - .1, y, z + 9]);        // milk can
    B.Q(s, '#b9cad2', [xm - .07, y, z + 9, xm + .07, y, z + 9, xm + .07, y, z + 12, xm - .07, y, z + 12]);
    B.Q(s, '#7f939c', [xm - .09, y, z + 12, xm + .09, y, z + 12, xm + .09, y, z + 13.2, xm - .09, y, z + 13.2]);
    B.L(s, xm - .13, y, z + 6, xm + .13, y, z + 6, '#f4f1e6', 1.2);
  } else {
    B.Q(s, '#8f7556', [xm - .15, y, z + 3, xm + .15, y, z + 3, xm + .15, y, z + 4.5, xm - .15, y, z + 4.5]);  // spool ends
    B.Q(s, '#8f7556', [xm - .15, y, z + 11.5, xm + .15, y, z + 11.5, xm + .15, y, z + 13, xm - .15, y, z + 13]);
    B.Q(s, '#c9564a', [xm - .1, y, z + 4.5, xm + .1, y, z + 4.5, xm + .1, y, z + 11.5, xm - .1, y, z + 11.5]);
    for (const k of [6.5, 9]) B.L(s, xm - .1, y, z + k, xm + .1, y, z + k + 1, '#e28a77', 1);
  }
}

/* ---------- the canning combine: a brick hall under a saw-tooth roof, the tall chimney ---------- */
function sawRoof(s, x0, y0, x1, y1, Hw, R, n, col, wall) {   // teeth along x; the glazed faces look to +x (toward the viewer)
  const step = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const a = x0 + i * step, b = a + step;
    B.Q(s, wall, [a, y1, Hw, b, y1, Hw + R, b, y1, Hw]);                                     // gable triangle on the front wall
    const p = [a, y0, Hw, b, y0, Hw + R, b, y1, Hw + R, a, y1, Hw];
    B.Q(s, B.sh(col, .06), p); B.courses(s, p, 3, B.sh(col, -.12));
    B.L(s, a, y1, Hw, b, y1, Hw + R, B.sh(col, -.25), 1.6);
    if (i < n - 1 || true) {                                                                   // the north light: glass on posts
      B.Q(s, '#9fbebc', [b, y0, Hw, b, y1, Hw, b, y1, Hw + R, b, y0, Hw + R], '#eadfc4', 1);
      for (let y = y0 + .4; y < y1 - .1; y += .4) B.L(s, b, y, Hw, b, y, Hw + R, '#eadfc4', 1);
    }
  }
}

function canning(s, x0, y0, stage = 2) {
  const x1 = x0 + 3.5, y1 = y0 + 2.2, Hw = 36;
  if (stage < 2) return site(s, x0, y0, x1, y1, stage, Hw);
  B.ground(s, x0 - .1, y0 - .1, x1 + .5, y1 + .4, 'rgba(205,190,160,.45)');
  B.shadowAt(s, x0, y0, x1, y1, 80, 30);
  B.box(s, BRICK, x0, y0, x1, y1, 0, Hw);
  B.plinth(s, '#9b7f66', x0, y0, x1, y1, 6);
  B.boards(s, 'y', y1, x0, x1, 6, Hw, 5, 'rgba(120,60,40,.14)'); B.boards(s, 'x', x1, y0, y1, 6, Hw, 5, 'rgba(90,40,30,.14)');
  B.L(s, x0, y1, Hw, x1, y1, Hw, '#f2e8d2', 2); B.L(s, x1, y0, Hw, x1, y1, Hw, '#e6dcc4', 2);
  for (const x of [x0 + .45, x0 + 1.05, x0 + 2.45, x0 + 3.05]) B.winY(s, y1, x, 13, .34, 15);
  B.doorY(s, y1, x0 + 1.75, .7, 22, '#7f6a4d', '#efe5cb');
  B.Q(s, '#8c7356', [x0 + 1.4, y1 + .02, 22, x0 + 2.1, y1 + .02, 22, x0 + 2.1, y1 + .02, 24, x0 + 1.4, y1 + .02, 24]);
  for (const y of [y0 + .5, y0 + 1.1, y0 + 1.7]) B.winX(s, x1, y, 14, .34, 14);
  plaque(s, y1, x0 + 1.75, Hw - 11, 'jar');
  sawRoof(s, x0, y0, x1, y1, Hw, 16, 4, '#8a7466', BRICK);
  // the chimney: brick with white bands, the smoke rises from it (a live layer in the game)
  const cx = x1 + .32, cy = y0 + .35;
  B.cyl(s, cx, cy, .2, 0, 150, '#b9775d', '#6f4a3a');
  for (const z of [118, 130]) frontRing(s, cx, cy, .2, z, '#f2e8d2', 2.2);
  frontRing(s, cx, cy, .21, 150, '#8f5a45', 1.6);
  const smk = s.smk; s.smk = s.showSmoke ? null : smk; B.smoke(s, cx, cy, 152, true, 1.3); s.smk = smk;
  // pallets of boxes at the gate
  B.crate(s, x0 + .5, y1 + .3, .3, 10, '#c9a672'); B.crate(s, x0 + .85, y1 + .3, .3, 10, '#c9a672'); B.crate(s, x0 + .67, y1 + .3, .26, 19, '#d4b27d');
  return 160;
}

/* ---------- the dairy combine: white tiles, a blue band, two steel milk tanks with a pipe ---------- */
function dairy(s, x0, y0, stage = 2) {
  const x1 = x0 + 2.7, y1 = y0 + 1.8, Hw = 30;
  if (stage < 2) return site(s, x0, y0, x1 + .9, y1, stage, Hw);
  B.ground(s, x0 - .1, y0 - .1, x1 + 1.1, y1 + .4, 'rgba(215,215,200,.5)');
  B.shadowAt(s, x0, y0, x1 + .9, y1, 70, 26);
  B.fullBox(s, MILK, x0, y0, x1, y1, 0, Hw, '#f4f2ea');
  B.plinth(s, '#a9b3b5', x0, y0, x1, y1, 5);
  for (const z of [Hw - 7, Hw - 4]) { B.L(s, x0, y1, z, x1, y1, z, MILK_TRIM, 2.2); B.L(s, x1, y0, z, x1, y1, z, B.sh(MILK_TRIM, -.12), 2.2) }
  for (const x of [x0 + .4, x0 + .95, x0 + 1.75, x0 + 2.3]) B.winY(s, y1, x, 9, .36, 10, '#a9c6cf', '#f6f4ec');
  B.doorY(s, y1, x0 + 1.35, .5, 18, '#7fa7b8', '#f6f4ec');
  // no windows on the right wall: the tanks stand in front of it (a lit pane would glow through them at night)
  // roof edge: a low parapet and a vent box
  B.Q(s, '#d9d6c9', [x0, y1, Hw, x1, y1, Hw, x1, y1, Hw + 3, x0, y1, Hw + 3]); B.Q(s, '#cbc8bb', [x1, y0, Hw, x1, y1, Hw, x1, y1, Hw + 3, x1, y0, Hw + 3]);
  B.fullBox(s, '#c4cccf', x0 + .5, y0 + .5, x0 + .95, y0 + .95, Hw, Hw + 9, '#d6dcde');
  // the tanks stand in front of the hall's right wall (larger x), so they come after it: the far tank, the pipe that runs
  // between the two into the hall, then the near tank over it
  const tank = (tx, ty) => {
    B.cyl(s, tx, ty, .3, 0, 64, STEEL);
    for (const z of [20, 42]) frontRing(s, tx, ty, .3, z, 'rgba(120,130,135,.45)');
    B.T.cx = tx; B.T.cy = ty; B.T.n = 12; B.T.rot = 0; B.cone(s, '#c4cccf', .31, 64, 74, 1, 12);
    for (const [lx, ly] of [[tx - .2, ty + .22], [tx + .22, ty + .2]]) B.L(s, lx, ly, 0, lx, ly, 8, '#8f9a9c', 2);
  };
  tank(x1 + .45, y0 + .35);
  B.L(s, x1, y0 + .75, 40, x1 + .45, y0 + .75, 40, '#a9b3b5', 3);
  B.L(s, x1 + .45, y0 + .75, 40, x1 + .45, y0 + .6, 50, '#a9b3b5', 3);
  tank(x1 + .45, y0 + 1.15);
  plaque(s, y1, x0 + 1.35, Hw - 7 - 17, 'can');
  // milk cans by the door
  for (const [x, k] of [[x0 + .25, 0], [x0 + .45, 1]]) { B.cyl(s, x, y1 + .25, .08, 0, 9, '#c9d3d8', '#e1e7ea'); B.cyl(s, x, y1 + .25, .045, 9, 12, '#b7c3c9', '#d0d8dc') }
  return 90;
}

/* ---------- the textile factory: two floors, tall arched windows, a long gable roof ---------- */
function textile(s, x0, y0, stage = 2) {
  const x1 = x0 + 3.3, y1 = y0 + 1.6;
  if (stage < 2) return site(s, x0, y0, x1, y1, stage, 34);
  const g = B.gparams({x0, y0, x1, y1, H: 36, col: TEXTILE, roof: '#7d6a5e', axis: 'x',
    prof: B.GABLE, R: 22, ov: .1, base: '#9b8a6a', baseH: 6, trim: '#f2e8d2'}, {});
  B.ground(s, x0 - .1, y0 - .1, x1 + .3, y1 + .35, 'rgba(215,200,165,.45)');
  B.body(s, g);
  B.L(s, x0, y1, 18, x1, y1, 18, 'rgba(242,232,210,.8)', 1.8);
  for (let x = x0 + .4; x < x1 - .2; x += .5) {
    if (Math.abs(x - (x0 + 1.65)) < .3) continue;
    B.doorY(s, y1, x, .26, 12, '#9fbebc', '#f3ead2', true); B.winY(s, y1, x, 22, .26, 10);
  }
  B.doorY(s, y1, x0 + 1.65, .48, 15, '#8f7556', '#efe5cb', true);
  for (const y of [y0 + .5, y0 + 1.1]) { B.winX(s, x1, y, 6, .26, 10); B.winX(s, x1, y, 22, .26, 10) }
  plaque(s, y1, x0 + 1.65, 20, 'spool');
  B.roofOf(s, g);
  B.chimney(s, x0 + .5, (y0 + y1) / 2, g.H + 8, g.H + 34, '#a8826a');
  const smk = s.smk; s.smk = s.showSmoke ? null : smk; B.smoke(s, x0 + .5, (y0 + y1) / 2, g.H + 36); s.smk = smk;   // the looms work: smoke
  // bales of cloth on a cart at the side
  for (const [k, col] of [[0, '#c9564a'], [1, '#7f9fc4'], [2, '#e2c66e']]) B.cyl(s, x1 + .25, y1 - .2 - k * .2, .08, 2, 14, col, B.sh(col, .2));
  return g.H + g.R + 30;
}

/* ---------- the railway: a passing loop (разъезд, docs/tasks/FARM_KOMBINAT.md «Железная дорога через всю игру»):
   the main line runs through along the road on to the cooperative and the village, the loading siding leaves it by a
   switch at the city end and runs along the platform to a buffer stop; a level crossing over both, a semaphore ---------- */
export const RAIL_Y = 5.35;   // the siding: the near rail at RAIL_Y + GAUGE; wheels stand on z = RAIL_Z (rail.js)
export {GAUGE, RAIL_Z};
export const MAIN_Y = RAIL_Y + .8, SWITCH = [9.0, 11.6];   // the main line's far rail; the siding leaves it between these x


export function crossingRoad(s) {   // the outskirts' own road crosses both tracks to the main road (drawn under the banks)
  B.ground(s, 3.5, 4.7, 4.15, 6.82, '#dbd3ae');
  B.L(s, 3.5, 4.7, .3, 3.5, 6.8, .3, 'rgba(150,130,95,.35)', 1); B.L(s, 4.15, 4.7, .3, 4.15, 6.8, .3, 'rgba(150,130,95,.35)', 1);
}

export const rails = (s, xa = -.4, xb = 12, y0 = RAIL_Y, o = {}) => track(s, xa, xb, y0, o);
const crossingDeck = (s, y0 = RAIL_Y) => deck(s, y0, 3.55, 4.1);   // the outskirts' road crosses both tracks here

function switchTrack(s) {   // the siding's diverging stretch: from the main line at SWITCH[1] to the siding's straight at SWITCH[0]
  const [xa, xb] = SWITCH, zt = 4, n = 14, at = t => [xa + (xb - xa) * t, RAIL_Y + (MAIN_Y - RAIL_Y) * (3 * t * t - 2 * t * t * t)];
  const pts = Array.from({length: n + 1}, (_, i) => at(i / n));
  const side = (d, z) => pts.map(([x, y], i) => { const [a, b] = pts[Math.max(0, i - 1)], [c, e] = pts[Math.min(n, i + 1)], L = Math.hypot(c - a, e - b); return [x - (e - b) / L * d, y + (c - a) / L * d, z]; });
  const strip = (d0, d1, z0, z1, col, upto = n) => { const A = side(d0, z0), Bq = side(d1, z1); for (let i = 0; i < upto; i++) B.Q(s, col, [...A[i], ...A[i + 1], ...Bq[i + 1], ...Bq[i]]); };
  const m = GAUGE / 2;   // offsets from the track's middle
  strip(-m - .3, -m - .16, 0, zt, '#aaa18c', n - 3); strip(-m - .16, m + .16, zt, zt, '#b5ac97');   // the near slope lies under the main bank
  for (let i = 1; i < n; i += 1) { const A = side(-m - .1, zt), Bq = side(m + .1, zt); B.L(s, ...A[i], ...Bq[i], '#7a5f44', 3); }
  for (const d of [-m, m]) { const r = side(d, RAIL_Z); for (let i = 0; i < n; i++) { B.L(s, ...r[i], ...r[i + 1], '#5a5f5c', 1.8); B.L(s, r[i][0], r[i][1] - .015, RAIL_Z, r[i + 1][0], r[i + 1][1] - .015, RAIL_Z, '#e1e4dd', 1.1); } }
}

function switchLever(s) {   // beside the main line at the switch: a stand with a weighted handle, painted like the barrier
  const lx = SWITCH[1] + .6, ly = MAIN_Y + GAUGE + .42;
  s.shadow(B.px(lx, ly), B.py(lx, ly, 0), 6, 2.5);
  B.fullBox(s, '#6f7472', lx - .05, ly - .05, lx + .05, ly + .05, 0, 6, '#8a8f8c');
  B.L(s, lx, ly, 6, lx - .18, ly, 16, '#2f3533', 1.8); B.E(s, lx - .18, ly, 16, 2.4, 2.4, '#c9564a');
}

function barrier(s) {   // drawn after the buildings: the St Andrew's cross on the far side, the raised barrier on the near side
  // the cross on the far side
  const cx = 3.45, cy = RAIL_Y - .45;
  B.L(s, cx, cy, 0, cx, cy, 30, '#6f7472', 2.2);
  for (const k of [-1, 1]) {
    B.L(s, cx - .14, cy, 34 - k * 8, cx + .14, cy, 34 + k * 8, '#c9564a', 4.2);
    B.L(s, cx - .12, cy, 34 - k * 7, cx + .12, cy, 34 + k * 7, '#f1ece0', 1.6);
  }
  const x = 4.25, y = MAIN_Y + GAUGE + .5;
  s.shadow(B.px(x, y), B.py(x, y, 0), 8, 3);
  B.fullBox(s, '#6f7472', x - .06, y - .06, x + .06, y + .06, 0, 14, '#8a8f8c');
  B.fullBox(s, '#55595a', x - .09, y - .05, x - .02, y + .05, 10, 18, '#6c7071');   // counterweight
  const z = 16;
  for (let k = 0; k < 6; k++) {
    const a = k / 6, b = (k + 1) / 6;
    B.L(s, x - a * .25, y, z + a * 38, x - b * .25, y, z + b * 38, k % 2 ? '#f1ece0' : '#c9564a', 3.4);
  }
  B.E(s, x, y + .065, 12, 1.8, 1.8, '#c9564a');
}

/* ---------- the rolling stock and the buffer stop live in rail.js (one look on every map); here on the siding ---------- */
export const wagon = (s, x0, open = true) => railWagon(s, x0, RAIL_Y, open);
export const tankWagon = (s, x0) => railTank(s, x0, RAIL_Y);
export const locomotive = (s, x0) => railLoco(s, x0, RAIL_Y);
const bufferStop = (s, x) => railBuffer(s, x, RAIL_Y);

function platform(s, x0, x1) {   // a goods platform level with the wagon floor; the canopy over its city half
  const y0 = RAIL_Y - 1.0, y1 = RAIL_Y - .2, zp = 15;
  B.fullBox(s, '#cbc4aa', x0, y0, x1, y1, 0, zp, '#d9d3bc');
  B.boards(s, 'y', y1, x0, x1, 0, zp, 4, 'rgba(120,110,90,.18)');
  B.L(s, x0, y1, zp, x1, y1, zp, '#efe7cf', 2); B.L(s, x0, y1 - .04, zp + .2, x1, y1 - .04, zp + .2, '#e2c66e', 1.4);   // the edge line
  B.Q(s, '#bdb59a', [x0 - .35, y0 + .1, 0, x0, y0 + .1, zp, x0, y1, zp, x0 - .35, y1, 0]);                     // the ramp
  const cx0 = x0 + (x1 - x0) * .45, cy0 = y0 + .1, cy1 = y1 - .1;
  for (const [x, y] of [[cx0 + .1, cy1], [x1 - .1, cy1], [x1 - .1, cy0], [cx0 + .1, cy0]]) B.L(s, x, y, zp, x, y, zp + 32, '#7d6a5e', 2.4);
  B.shedRoof(s, cx0, cy0, x1, cy1, zp + 30, zp + 40, '#7f8e8e', .08, 'y');
  B.crate(s, x0 + .4, y1 - .3, .3, 10); B.crate(s, x0 + .75, y1 - .3, .3, 10); B.crate(s, x0 + .57, y1 - .55, .3, 10);
  // crates stand on the deck: lift them by drawing on top of it
  for (const [k, col] of [[0, '#c9564a'], [1, '#7f9fc4']]) B.cyl(s, x0 + 1.25 + k * .2, y1 - .3, .08, zp, zp + 12, col, B.sh(col, .2));
  B.cyl(s, x0 + 1.75, y1 - .3, .09, zp, zp + 10, '#c9d3d8', '#e1e7ea');
}

/* ---------- the land's sign ---------- */
function kombinatSign(s, x, y, night) {
  const c = s.c, q = P(x, y), w = 196, top = q.y - 52;
  for (const k of [-1, 1]) { const px = q.x + k * (w / 2 - 10); s.line(px, q.y, px, top + 4, '#5f4630', 5); s.line(px - 1, q.y - 1, px - 1, top + 4, '#8c6c4a', 2.6) }
  c.fillStyle = '#7a5530'; rrect(c, q.x - w / 2 - 2, top - 2, w + 4, 36, 7); c.fill();
  c.fillStyle = '#ead6a6'; rrect(c, q.x - w / 2, top, w, 32, 6); c.fill();
  c.textAlign = 'center'; c.font = '700 14px "Segoe UI", sans-serif'; c.fillStyle = night ? '#5a3f22' : '#6b4a28'; c.fillText('Заводская слобода', q.x, top + 15);
  c.font = 'italic 600 9px "Segoe UI", sans-serif'; c.fillText('комбинаты · фабрика · станция', q.x, top + 27);
}

/* ---------- the two halves ---------- */
function farmSide(s) {
  for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) s.tile(x, y, (x + y) % 2 ? '#bfd39e' : '#c6d9a9');
  for (let i = 0; i < 7; i++) s.tile(i, 6.0, '#dbd3ae');
  const objs = [{id: 'mill', type: 'mill', x: 4, y: 0, w: 2, h: 2}, {id: 'barn', type: 'barn', x: 0, y: 1, w: 3, h: 3},
    {id: 'garage', type: 'garage', x: 4, y: 3, w: 2, h: 2}];
  objs.sort((a, b) => (a.x + a.w / 2 + a.y + a.h / 2) - (b.x + b.w / 2 + b.y + b.h / 2));
  for (const o of objs) B.drawBuilding(s, {...o, level: 1, jobs: []});
  for (const x of [1, 3.5, 6]) s.lantern(P(x, 6.9));
}

// Fixed places on the land; the game puts the layers together by разряд (each building by its build stage).
export const AT = {canning: [.2, .3], dairy: [4.4, .4], textile: [.3, 3.0], platform: [4.6, 8.6], tank: 4.45, wagon: 6.15, loco: 8.15,
  semaphore: [12.25, MAIN_Y - .4], sign: [11, 1.2]};
export const DRAW = {
  land(s) {
    for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) s.tile(x, y, (x + y) % 2 ? '#bfd39e' : '#c6d9a9');
    for (let y = 0; y < 5; y++) for (let x = 0; x < 9; x++) s.tile(x, y, (x + y) % 2 ? '#d6ceb0' : '#dcd4b6');
    for (let x = 0; x < 12; x++) s.tile(x, 7, '#dbd3ae');     // the road goes on to the city
  },
  canning: (s, st) => canning(s, ...AT.canning, st),
  dairy: (s, st) => dairy(s, ...AT.dairy, st),
  textile: (s, st) => textile(s, ...AT.textile, st),
  railway(s) { crossingRoad(s); rails(s, -.4, SWITCH[0] + .05); switchTrack(s); rails(s, -.4, 12.6, MAIN_Y); bufferStop(s, -.4); crossingDeck(s); crossingDeck(s, MAIN_Y); semaphore(s, ...AT.semaphore) },
  // on the map (kombinat_world.js) the crossing road and the main line run under the land: the main line goes on past both ends
  railwayMap(s) { rails(s, -.4, SWITCH[0] + .05); switchTrack(s); rails(s, -.4, 12.6, MAIN_Y, {cap: false}); bufferStop(s, -.4); crossingDeck(s); crossingDeck(s, MAIN_Y); semaphore(s, ...AT.semaphore) },
  platform: s => platform(s, ...AT.platform),
  train(s, razryad = 3) { if (razryad >= 2) tankWagon(s, AT.tank); wagon(s, AT.wagon, true); locomotive(s, AT.loco) },   // the milk tank comes with the dairy
  barrier: s => { barrier(s); switchLever(s) },
  truck: s => truck(s, 10.1, 7.2, 6, 'boxes'),   // the factory's truck on the road to the city
  sign: (s, night = false) => kombinatSign(s, ...AT.sign, night),
  lamps: s => { for (const x of [1, 3.8, 9.5]) s.lantern(P(x, 7.9)); },
};

// razryad: 0 — the canning combine as a pit, 1..3 — the buildings open one by one (the railway comes with разряд 1)
function kombinatSide(s, night, razryad = 3) {
  DRAW.land(s);
  if (razryad >= 1) DRAW.railway(s);
  DRAW.canning(s, razryad >= 1 ? 2 : 0);
  if (razryad >= 2) DRAW.dairy(s, 2);
  if (razryad >= 3) DRAW.textile(s, 2);
  if (razryad >= 1) { DRAW.platform(s); DRAW.train(s, razryad); DRAW.barrier(s) }
  DRAW.sign(s, night);
  if (razryad >= 1) DRAW.truck(s);
  DRAW.lamps(s);
}

function caption(c, x, y, text, night, size = 20) {
  c.textAlign = 'center'; c.font = `700 ${size}px "Segoe UI", sans-serif`; c.fillStyle = night ? '#eef2e6' : '#3d5a3f'; c.fillText(text, x, y);
}

function glows(c, wins) {   // lit windows at night, drawn like the village's (.vn-a/.vn-b in style.css): the pane on its wall, a soft halo
  wins.forEach(([kind, X, Y, w, h], i) => {
    if ((i * 7) % 10 >= 8) return;
    const hw = w * 36 / 2, hh = h / 2, k = kind === 'a' ? .5 : -.5;
    const g = c.createLinearGradient(X, Y - hh, X, Y + hh); g.addColorStop(0, '#ffe7a0'); g.addColorStop(1, '#f6b955');
    c.save(); c.shadowColor = '#ffc85f99'; c.shadowBlur = 12; c.fillStyle = g; c.beginPath();
    c.moveTo(X - hw, Y - hh - hw * k); c.lineTo(X + hw, Y - hh + hw * k); c.lineTo(X + hw, Y + hh + hw * k); c.lineTo(X - hw, Y + hh - hw * k);
    c.closePath(); c.fill(); c.restore();
  });
}

function spots(c, list) {   // coloured lights of the railway (the headlight, the signal): a soft halo around a bright core
  for (const [X, Y, col, r] of list) {
    const g = c.createRadialGradient(X, Y, 0, X, Y, r); g.addColorStop(0, col + 'cc'); g.addColorStop(.25, col + '55'); g.addColorStop(1, col + '00');
    c.fillStyle = g; c.beginPath(); c.arc(X, Y, r, 0, Math.PI * 2); c.fill();
  }
}

function nightLayer(c, s, lit) {   // the farm's night tint, then the lit windows, the railway lights and the lanterns' own glow
  c.fillStyle = NIGHT; c.fillRect(0, 0, W, H);
  for (const [tx, ty, wins, lamps, sp] of lit) {
    c.save(); c.translate(tx, ty); c.scale(SC, SC); glows(c, wins); spots(c, sp || []); s.lanternLights = lamps; s.paintLanternLights(); c.restore();
  }
}

function sheet(night) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d'), s = makeS(c);
  c.fillStyle = '#c1d5a3'; c.fillRect(0, 0, W, H);
  s.lighting = night ? {darkness: 1, warmth: 0} : null; s.showSmoke = true;
  const groups = [[300, 210, s2 => farmSide(s2)], [960, 190, s2 => kombinatSide(s2, night)]], lit = [];
  for (const [tx, ty, draw] of groups) {
    s.win = []; s.lanternLights = []; s.spots = []; c.save(); c.translate(tx, ty); c.scale(SC, SC); draw(s); lit.push([tx, ty, s.win, s.lanternLights, s.spots]); c.restore();
  }
  if (night) nightLayer(c, s, lit);
  c.strokeStyle = night ? '#4f6a86' : '#9fb88a'; c.setLineDash([6, 8]); c.beginPath(); c.moveTo(640, 40); c.lineTo(640, H - 60); c.stroke(); c.setLineDash([]);
  caption(c, 320, H - 24, 'Ферма — как сейчас', night);
  caption(c, 1060, H - 24, 'Заводская слобода — новое', night);
  return cv.toDataURL('image/png');
}

function stages() {   // the land by разряд: the pit of the canning combine, then one building per разряд
  const cv = document.createElement('canvas'); cv.width = 1600; cv.height = 520;
  const c = cv.getContext('2d'), s = makeS(c);
  c.fillStyle = '#c1d5a3'; c.fillRect(0, 0, cv.width, cv.height);
  s.showSmoke = true;
  [['Котлован', '71 уровень'], ['Разряд 1', 'Консервный комбинат'], ['Разряд 2', '+ Молочный комбинат'], ['Разряд 3', '+ Текстильная фабрика']].forEach(([name, sub], i) => {
    c.save(); c.translate(i * 400 + 118, 175); c.scale(.62, .62); kombinatSide(s, false, i); c.restore();
    caption(c, 200 + i * 400, cv.height - 34, name, false, 18); caption(c, 200 + i * 400, cv.height - 12, sub, false, 13);
  });
  return cv.toDataURL('image/png');
}

function closeup(night, region, k = 2) {
  const src = document.createElement('canvas'); src.width = W * k; src.height = H * k;
  const c = src.getContext('2d'), s = makeS(c); c.scale(k, k);
  c.fillStyle = '#c1d5a3'; c.fillRect(0, 0, W, H);
  s.lighting = night ? {darkness: 1, warmth: 0} : null; s.win = []; s.lanternLights = []; s.spots = []; s.showSmoke = true;
  c.save(); c.translate(960, 190); c.scale(SC, SC); kombinatSide(s, night); c.restore();
  if (night) nightLayer(c, s, [[960, 190, s.win, s.lanternLights, s.spots]]);
  const [x, y, w, h] = region, out = document.createElement('canvas'); out.width = w * k; out.height = h * k;
  out.getContext('2d').drawImage(src, x * k, y * k, w * k, h * k, 0, 0, w * k, h * k);
  return out.toDataURL('image/png');
}

export async function render() {
  return {day: sheet(false), night: sheet(true), stages: stages(),
    canning_zoom: closeup(false, [700, 0, 420, 360]), dairy_zoom: closeup(false, [1000, 120, 420, 300]),
    textile_zoom: closeup(false, [640, 230, 400, 300]), station_zoom: closeup(false, [900, 300, 600, 320]),
    train_zoom: closeup(false, [890, 330, 270, 170], 4), crossing_zoom: closeup(false, [680, 260, 230, 170], 4),
    train_night_zoom: closeup(true, [860, 280, 420, 260]),
    night_zoom: closeup(true, [640, 40, 860, 600])};
}
