// «Комбинат», stage 1 preview (docs/tasks/FARM_KOMBINAT.md): the factory outskirts with three buildings named by purpose —
// the canning combine (разряд 1), the dairy combine (разряд 2) and the textile factory (разряд 3) — and the railway spur with
// the platform and the goods wagon, next to the farm's barn, mill and garage for scale and style. Everything is drawn with the
// farm's own builders (scene_buildings.js through B, the scene's tile/shadow/lantern) and its palette; no game file changes.
// Run by preview_kombinat.py; the review PNGs go to .local/kombinat-preview/.
import {makeS, B, P} from './common.js';
import {wheel, truck} from './coop_preview.js';

const W = 1500, H = 820, SC = 1.15;
const NIGHT = 'rgba(12,24,43,.56)';     // FarmScene.paintLighting at full darkness
const BRICK = '#c98f72', MILK = '#e9e6da', MILK_TRIM = '#7fa7b8', TEXTILE = '#dcc08a', STEEL = '#d3d9da';

function rrect(c, x, y, w, h, r) {   // a rounded rectangle path the SVG recorder can keep (no roundRect there)
  c.beginPath(); c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r); c.lineTo(x + w, y + h - r);
  c.quadraticCurveTo(x + w, y + h, x + w - r, y + h); c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
  c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
}

function frontRing(s, x, y, r, z, col, w = 1) {
  const c = s.c; c.beginPath(); c.ellipse(B.px(x, y), B.py(x, y, z), r * B.TW * 1.4142, r * B.TH * 1.4142, 0, 0, Math.PI);
  c.strokeStyle = col; c.lineWidth = w; c.stroke();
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
  // bales of cloth on a cart at the side
  for (const [k, col] of [[0, '#c9564a'], [1, '#7f9fc4'], [2, '#e2c66e']]) B.cyl(s, x1 + .25, y1 - .2 - k * .2, .08, 2, 14, col, B.sh(col, .2));
  return g.H + g.R + 30;
}

/* ---------- the railway spur along the road, the platform with its canopy and the goods wagon ---------- */
export const RAIL_Y = 5.35;
function rails(s, xa = -.5, xb = 12) {
  const y0 = RAIL_Y, y1 = RAIL_Y + .32;
  B.ground(s, xa, y0 - .14, xb, y1 + .14, 'rgba(170,160,135,.6)');
  for (let x = xa + .1; x < xb; x += .26) B.Q(s, '#8c7356', [x, y0 - .1, 1, x + .09, y0 - .1, 1, x + .09, y1 + .1, 1, x, y1 + .1, 1]);
  for (const y of [y0, y1]) { B.L(s, xa, y, 2.4, xb, y, 2.4, '#6f7472', 2.4); B.L(s, xa, y, 3.2, xb, y, 3.2, '#c4c8c4', 1) }
}

export function wagon(s, x0, open = true) {   // a goods wagon on the rails, along x; its sliding door faces the viewer
  const y0 = RAIL_Y - .02, y1 = RAIL_Y + .34, x1 = x0 + 1.9, body = '#a65a43';
  s.shadow(B.px(x0 + .95, y0 + .18), B.py(x0 + .95, y0 + .18, 0), 52, 12);
  for (const x of [x0 + .3, x0 + .55, x0 + 1.35, x0 + 1.6]) wheel(s, x, y0, 6, 6);
  B.fullBox(s, '#5f5850', x0 + .05, y0 + .04, x1 - .05, y1 - .04, 5, 9, '#6f675e');
  B.box(s, body, x0, y0, x1, y1, 9, 34);
  B.Q(s, '#8a8478', [x0 - .04, y0 - .04, 34, x1 + .04, y0 - .04, 34, x1 + .04, y1 + .04, 37, x0 - .04, y1 + .04, 37]);   // roof, slightly bowed
  B.Q(s, '#9c968a', [x0 - .04, y1 + .04, 37, x1 + .04, y1 + .04, 37, x1 + .04, y1 + .04, 35, x0 - .04, y1 + .04, 35]);
  B.boards(s, 'y', y1, x0, x1, 9, 34, 5, B.sh(body, -.22)); B.boards(s, 'x', x1, y0, y1, 9, 34, 5, B.sh(body, -.32));
  for (const x of [x0 + .05, x1 - .05]) B.L(s, x, y1, 9, x, y1, 34, B.sh(body, -.3), 1.6);
  const dx = x0 + .7, dw = .5;
  if (open) {
    B.Q(s, '#3f3a34', [dx, y1, 10, dx + dw, y1, 10, dx + dw, y1, 31, dx, y1, 31]);
    for (const [cx, cz] of [[dx + .13, 10], [dx + .37, 10], [dx + .25, 19]]) B.Q(s, '#c9a672', [cx - .11, y1, cz, cx + .11, y1, cz, cx + .11, y1, cz + 8, cx - .11, y1, cz + 8], '#8c7356', .8);
    B.Q(s, B.sh(body, -.08), [dx + dw, y1 + .01, 10, dx + dw * 2, y1 + .01, 10, dx + dw * 2, y1 + .01, 31, dx + dw, y1 + .01, 31], B.sh(body, -.3), 1);
  } else B.Q(s, B.sh(body, -.08), [dx, y1 + .01, 10, dx + dw, y1 + .01, 10, dx + dw, y1 + .01, 31, dx, y1 + .01, 31], B.sh(body, -.3), 1);
  B.L(s, dx, y1 + .01, 32, dx + dw * 2, y1 + .01, 32, '#4f4a40', 1.4);                                   // the door rail
  for (const x of [x0 + .3, x0 + .55, x0 + 1.35, x0 + 1.6]) wheel(s, x, y1, 6, 6);
  for (const x of [x0 - .06, x1 + .06]) B.E(s, x, (y0 + y1) / 2, 13, 2.2, 2.2, '#4f4a40');               // couplers
}

function platform(s, x0, x1) {
  const y0 = RAIL_Y - 1.0, y1 = RAIL_Y - .18;
  B.fullBox(s, '#cbc4aa', x0, y0, x1, y1, 0, 7, '#d9d3bc');
  B.L(s, x0, y1, 7, x1, y1, 7, '#efe7cf', 2);
  // canopy on four posts over the right half
  const cx0 = x0 + (x1 - x0) * .45, cy0 = y0 + .1, cy1 = y1 - .1;
  for (const [x, y] of [[cx0 + .1, cy1], [x1 - .1, cy1], [x1 - .1, cy0], [cx0 + .1, cy0]]) B.L(s, x, y, 7, x, y, 36, '#7d6a5e', 2.4);
  B.shedRoof(s, cx0, cy0, x1, cy1, 34, 44, '#7f8e8e', .08, 'y');
  // crates waiting for the wagon and a hand truck
  B.crate(s, x0 + .4, y1 - .3, .3, 10); B.crate(s, x0 + .75, y1 - .3, .3, 10); B.crate(s, x0 + .57, y1 - .55, .3, 10);
  for (const [k, col] of [[0, '#c9564a'], [1, '#7f9fc4']]) B.cyl(s, x0 + 1.25 + k * .2, y1 - .3, .08, 7, 19, col, B.sh(col, .2));
  B.cyl(s, x0 + 1.75, y1 - .3, .09, 7, 17, '#c9d3d8', '#e1e7ea');
}

/* ---------- the land's sign ---------- */
function kombinatSign(s, x, y, night) {
  const c = s.c, q = P(x, y), w = 196, top = q.y - 52;
  for (const k of [-1, 1]) { const px = q.x + k * (w / 2 - 10); s.line(px, q.y, px, top + 4, '#5f4630', 5); s.line(px - 1, q.y - 1, px - 1, top + 4, '#8c6c4a', 2.6) }
  c.fillStyle = '#7a5530'; rrect(c, q.x - w / 2 - 2, top - 2, w + 4, 36, 7); c.fill();
  c.fillStyle = '#ead6a6'; rrect(c, q.x - w / 2, top, w, 32, 6); c.fill();
  c.textAlign = 'center'; c.font = '700 14px "Segoe UI", sans-serif'; c.fillStyle = night ? '#5a3f22' : '#6b4a28'; c.fillText('Заводская окраина', q.x, top + 15);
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
const AT = {canning: [.2, .3], dairy: [4.4, .4], textile: [.3, 3.0], platform: [4.3, 8.6], wagon: 4.6, sign: [10.5, 2.7]};
export const DRAW = {
  land(s) {
    for (let y = 0; y < 7; y++) for (let x = 0; x < 9; x++) s.tile(x, y, (x + y) % 2 ? '#bfd39e' : '#c6d9a9');
    for (let y = 0; y < 5; y++) for (let x = 0; x < 9; x++) s.tile(x, y, (x + y) % 2 ? '#d6ceb0' : '#dcd4b6');
    for (let x = 0; x < 12; x++) s.tile(x, 6, '#dbd3ae');     // the road goes on to the city
  },
  canning: (s, st) => canning(s, ...AT.canning, st),
  dairy: (s, st) => dairy(s, ...AT.dairy, st),
  textile: (s, st) => textile(s, ...AT.textile, st),
  rails: s => rails(s),
  platform: s => platform(s, ...AT.platform),
  wagon: (s, open = true) => wagon(s, AT.wagon, open),
  truck: s => truck(s, 10.1, 6.2, 6, 'boxes'),   // the factory's truck on the road to the city
  sign: (s, night = false) => kombinatSign(s, ...AT.sign, night),
  lamps: s => { for (const x of [1, 3.8, 9.5]) s.lantern(P(x, 6.9)); },
};

// razryad: 0 — the canning combine as a pit, 1..3 — the buildings open one by one (the railway comes with разряд 1)
function kombinatSide(s, night, razryad = 3) {
  DRAW.land(s);
  if (razryad >= 1) DRAW.rails(s);
  DRAW.canning(s, razryad >= 1 ? 2 : 0);
  if (razryad >= 2) DRAW.dairy(s, 2);
  if (razryad >= 3) DRAW.textile(s, 2);
  if (razryad >= 1) { DRAW.platform(s); DRAW.wagon(s, true) }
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

function nightLayer(c, s, lit) {   // the farm's night tint, then the lit windows and the lanterns' own glow (paintLanternLights)
  c.fillStyle = NIGHT; c.fillRect(0, 0, W, H);
  for (const [tx, ty, wins, lamps] of lit) {
    c.save(); c.translate(tx, ty); c.scale(SC, SC); glows(c, wins); s.lanternLights = lamps; s.paintLanternLights(); c.restore();
  }
}

function sheet(night) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d'), s = makeS(c);
  c.fillStyle = '#c1d5a3'; c.fillRect(0, 0, W, H);
  s.lighting = night ? {darkness: 1, warmth: 0} : null; s.showSmoke = true;
  const groups = [[300, 210, s2 => farmSide(s2)], [960, 190, s2 => kombinatSide(s2, night)]], lit = [];
  for (const [tx, ty, draw] of groups) {
    s.win = []; s.lanternLights = []; c.save(); c.translate(tx, ty); c.scale(SC, SC); draw(s); lit.push([tx, ty, s.win, s.lanternLights]); c.restore();
  }
  if (night) nightLayer(c, s, lit);
  c.strokeStyle = night ? '#4f6a86' : '#9fb88a'; c.setLineDash([6, 8]); c.beginPath(); c.moveTo(640, 40); c.lineTo(640, H - 60); c.stroke(); c.setLineDash([]);
  caption(c, 320, H - 24, 'Ферма — как сейчас', night);
  caption(c, 1060, H - 24, 'Заводская окраина — новое', night);
  return cv.toDataURL('image/png');
}

function stages() {   // the land by разряд: the pit of the canning combine, then one building per разряд
  const cv = document.createElement('canvas'); cv.width = 1600; cv.height = 520;
  const c = cv.getContext('2d'), s = makeS(c);
  c.fillStyle = '#c1d5a3'; c.fillRect(0, 0, cv.width, cv.height);
  s.showSmoke = true;
  [['Котлован', '71 уровень'], ['Разряд 1', 'Консервный комбинат'], ['Разряд 2', '+ Молочный комбинат'], ['Разряд 3', '+ Текстильная фабрика']].forEach(([name, sub], i) => {
    c.save(); c.translate(i * 400 + 140, 175); c.scale(.62, .62); kombinatSide(s, false, i); c.restore();
    caption(c, 200 + i * 400, cv.height - 34, name, false, 18); caption(c, 200 + i * 400, cv.height - 12, sub, false, 13);
  });
  return cv.toDataURL('image/png');
}

function closeup(night, region) {
  const src = document.createElement('canvas'); src.width = W * 2; src.height = H * 2;
  const c = src.getContext('2d'), s = makeS(c); c.scale(2, 2);
  c.fillStyle = '#c1d5a3'; c.fillRect(0, 0, W, H);
  s.lighting = night ? {darkness: 1, warmth: 0} : null; s.win = []; s.lanternLights = []; s.showSmoke = true;
  c.save(); c.translate(960, 190); c.scale(SC, SC); kombinatSide(s, night); c.restore();
  if (night) nightLayer(c, s, [[960, 190, s.win, s.lanternLights]]);
  const [x, y, w, h] = region, out = document.createElement('canvas'); out.width = w * 2; out.height = h * 2;
  out.getContext('2d').drawImage(src, x * 2, y * 2, w * 2, h * 2, 0, 0, w * 2, h * 2);
  return out.toDataURL('image/png');
}

export async function render() {
  return {day: sheet(false), night: sheet(true), stages: stages(),
    canning_zoom: closeup(false, [700, 0, 420, 360]), dairy_zoom: closeup(false, [1000, 120, 420, 300]),
    textile_zoom: closeup(false, [640, 230, 400, 300]), station_zoom: closeup(false, [900, 300, 600, 320]),
    night_zoom: closeup(true, [640, 40, 860, 600])};
}
