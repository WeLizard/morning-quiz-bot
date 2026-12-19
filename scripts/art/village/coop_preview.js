// «Кооператив», stage 1 preview (docs/tasks/FARM_COOPERATIVE.md): the coop land with the elevator, the flour mill and the
// garage with the truck, next to the farm's own barn, mill and garage for scale and style. Everything is drawn with the
// farm's own builders (scene_buildings.js through B, the scene's tile/shadow/lantern) and its palette; no game file changes.
// Run by preview_coop.py; the review PNGs go to .local/coop-preview/.
import {makeS, B, P} from './common.js';

const W = 1500, H = 820, SC = 1.15;
const ARCH = [[0, 0], [.08, .42], [.22, .76], [.5, 1], [.78, .76], [.92, .42], [1, 0]];
const NIGHT = 'rgba(12,24,43,.56)';     // FarmScene.paintLighting at full darkness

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

function frontRing(s, x, y, r, z, col, w = 1) {
  const c = s.c; c.beginPath(); c.ellipse(B.px(x, y), B.py(x, y, z), r * B.TW * 1.4142, r * B.TH * 1.4142, 0, 0, Math.PI);
  c.strokeStyle = col; c.lineWidth = w; c.stroke();
}

/* ---------- elevator: three silos, the work tower, the top gallery and the grain intake ---------- */
function silo(s, x, y, stage) {
  const r = .44, h = 96;
  if (stage === 1) {   // frame: the ring foundation, formwork posts and the lower rings
    B.cyl(s, x, y, r, 0, 6, '#bdb7a2', '#cfc9b4');
    for (const a of [.6, 1.6, 2.6, 3.6, 4.6, 5.6]) { const cx = x + r * Math.cos(a), cy = y + r * Math.sin(a); if (Math.cos(a) + Math.sin(a) < -.3) continue; B.L(s, cx, cy, 6, cx, cy, 58, '#a88a62', 2) }
    for (const z of [20, 38, 56]) frontRing(s, x, y, r, z, '#a88a62', 1.6);
    return;
  }
  B.cyl(s, x, y, r, 0, h, '#ddd9c8');
  for (let z = 16; z < h; z += 16) frontRing(s, x, y, r, z, 'rgba(110,105,85,.32)');
  B.T.cx = x; B.T.cy = y; B.T.n = 12; B.T.rot = 0; B.cone(s, '#a4ad9f', r + .03, h, h + 14, 1, 12);
  B.E(s, x, y, h + 14, 1.6, 1.6, '#7f8a7c');
}

function elevator(s, x0, y0, stage = 2) {
  const x1 = x0 + 3.9, y1 = y0 + 2.5;
  B.ground(s, x0, y0, x1, y1, stage ? 'rgba(205,198,170,.5)' : 'rgba(150,120,85,.55)');
  if (stage === 0) {   // pit: dug ground, earth heaps, stakes with a cord
    B.Q(s, '#8d6f4f', [x0 + .4, y0 + .5, 0, x0 + 3.5, y0 + .5, 0, x0 + 3.5, y0 + 2, 0, x0 + .4, y0 + 2, 0]);
    B.Q(s, '#6f563d', [x0 + .4, y0 + .5, 0, x0 + 3.5, y0 + .5, 0, x0 + 3.5, y0 + .62, -6, x0 + .52, y0 + .62, -6]);
    for (const [x, y, rx] of [[x0 + .3, y1 - .2, 16], [x0 + 1, y1 - .1, 12], [x1 - .3, y0 + .3, 14]]) { s.ellipse(B.px(x, y), B.py(x, y, 4), rx, rx * .5, '#a3835c'); s.ellipse(B.px(x, y) - 3, B.py(x, y, 6), rx * .55, rx * .28, '#b8986c') }
    for (const [x, y] of [[x0 + .3, y0 + .4], [x0 + 3.6, y0 + .4], [x0 + 3.6, y0 + 2.1], [x0 + .3, y0 + 2.1]]) B.L(s, x, y, 0, x, y, 12, '#a88a62', 2.4);
    B.L(s, x0 + .3, y0 + 2.1, 10, x0 + 3.6, y0 + 2.1, 10, '#d9c27a', 1); B.L(s, x0 + 3.6, y0 + .4, 10, x0 + 3.6, y0 + 2.1, 10, '#d9c27a', 1);
    return 40;
  }
  B.shadowAt(s, x0, y0, x1, y1, 96, 36);
  for (const i of [0, 1, 2]) silo(s, x0 + .62 + i * .92, y0 + 1.15, stage);
  const tx0 = x0 + 3.02, tx1 = x0 + 3.82, ty0 = y0 + .58, ty1 = y0 + 1.7;
  if (stage === 1) {   // tower frame: posts, beams and a ladder
    for (const [x, y] of [[tx0, ty1], [tx1, ty1], [tx1, ty0]]) B.L(s, x, y, 0, x, y, 96, '#a88a62', 2.6);
    for (const z of [24, 48, 72, 96]) { B.L(s, tx0, ty1, z, tx1, ty1, z, '#a88a62', 2); B.L(s, tx1, ty0, z, tx1, ty1, z, '#957852', 2) }
    B.L(s, tx0, ty1, 0, tx1, ty1, 48, '#bfa477', 1.2); B.L(s, tx1, ty1, 48, tx0, ty1, 96, '#bfa477', 1.2);
    B.crate(s, x1 - .3, y1 - .3, .34, 12); B.crate(s, x1 - .7, y1 - .25, .3, 10);
    return 110;
  }
  // gallery over the silo tops, on two struts
  B.L(s, x0 + .62, y0 + 1.1, 110, x0 + .62, y0 + 1.1, 116, '#8d927f', 2);
  B.fullBox(s, '#cfc8ad', x0 + .35, y0 + 1.02, tx0, y0 + 1.26, 112, 121, '#b9b298');
  for (let x = x0 + .6; x < tx0 - .1; x += .4) B.winY(s, y0 + 1.26, x, 114, .14, 4, '#a9c3bf', '#e8e0c6');
  // work tower
  B.fullBox(s, '#e3d7b5', tx0, ty0, tx1, ty1, 0, 140, '#efe5c8');
  B.plinth(s, '#a99a7c', tx0, ty0, tx1, ty1, 6);
  for (const z of [30, 62, 94, 120]) B.winY(s, ty1, (tx0 + tx1) / 2, z, .26, 10);
  for (const z of [46, 108]) B.winX(s, tx1, (ty0 + ty1) / 2, z, .3, 10);
  B.doorY(s, ty1, (tx0 + tx1) / 2, .38, 20, '#7f6a4d');
  B.hipRoof(s, tx0, ty0, tx1, ty1, 140, 18, '#8a6f5c', .08);
  B.L(s, (tx0 + tx1) / 2, (ty0 + ty1) / 2, 158, (tx0 + tx1) / 2, (ty0 + ty1) / 2, 168, '#7d7466', 1.6);
  B.L(s, (tx0 + tx1) / 2 - .1, (ty0 + ty1) / 2, 166, (tx0 + tx1) / 2 + .14, (ty0 + ty1) / 2, 166, '#c9a85f', 2);
  // intake: a canopy over the grain pit at the tower's foot, a grain heap under it
  const ix0 = x0 + 2.55, ix1 = x0 + 3.75, iy0 = y0 + 1.86, iy1 = y0 + 2.42;
  B.Q(s, '#9b8a6a', [ix0, iy0, 0, ix1, iy0, 0, ix1, iy1, 0, ix0, iy1, 0]);
  s.ellipse(B.px((ix0 + ix1) / 2, (iy0 + iy1) / 2), B.py((ix0 + ix1) / 2, (iy0 + iy1) / 2, 3), 20, 7, '#e2c66e');
  s.ellipse(B.px((ix0 + ix1) / 2, (iy0 + iy1) / 2) - 4, B.py((ix0 + ix1) / 2, (iy0 + iy1) / 2, 6), 11, 4, '#ecd383');
  for (const [x, y] of [[ix0, iy1], [ix1, iy1]]) B.L(s, x, y, 0, x, y, 26, '#8c7356', 2.4);
  B.shedRoof(s, ix0, iy0, ix1, iy1, 24, 30, '#7f8e8e', .08, 'y');
  return 170;
}

/* ---------- flour mill: a three-storey brick house, its gable to the yard ---------- */
function flourMill(s, x0, y0, stage = 2) {
  if (stage < 2) return site(s, x0 + .1, y0 + .1, x0 + 2.5, y0 + 1.9, stage, 46);
  const g = B.gparams({x0: x0 + .1, y0: y0 + .1, x1: x0 + 2.5, y1: y0 + 1.9, H: 50, col: '#cf9f7c', roof: '#7d6a5e', axis: 'y',
    prof: B.GABLE, R: 26, ov: .12, base: '#9b7f66', baseH: 6, trim: '#f2e8d2'}, {});
  B.ground(s, x0, y0, x0 + 2.6, y0 + 2.6, 'rgba(215,200,165,.45)');
  B.body(s, g);
  const Y = g.y1, xm = (g.x0 + g.x1) / 2;
  B.boards(s, 'y', Y, g.x0, g.x1, 6, g.H, 4, 'rgba(120,70,50,.16)'); B.boards(s, 'x', g.x1, g.y0, g.y1, 6, g.H, 4, 'rgba(90,50,40,.15)');
  B.L(s, g.x0, Y, 0, g.x0, Y, g.H, '#f2e8d2', 2.4); B.L(s, g.x1, Y, 0, g.x1, Y, g.H, '#f2e8d2', 2.4);
  for (const z of [17, 34]) B.L(s, g.x0, Y, z, g.x1, Y, z, 'rgba(242,232,210,.75)', 1.6);
  for (const x of [g.x0 + .45, g.x1 - .45]) { B.winY(s, Y, x, 21, .3, 9); B.winY(s, Y, x, 38, .3, 9) }
  B.winY(s, Y, xm, 38, .3, 9);
  B.winY(s, Y, xm, g.H + 6, .26, 8);
  B.doorY(s, Y, xm, .62, 15, '#8f7556', '#efe5cb', true);
  for (const y of [g.y0 + .45, g.y1 - .45]) for (const z of [8, 24, 40]) B.winX(s, g.x1, y, z, .28, 8);
  B.roofOf(s, g);
  B.chimney(s, g.x0 + .4, (g.y0 + g.y1) / 2, g.H + 10, g.H + 30, '#a8826a');
  // sign board over the door: a bread-ear mark
  B.Q(s, '#f0e5c0', [xm - .34, Y + .02, 19, xm + .34, Y + .02, 19, xm + .34, Y + .02, 28, xm - .34, Y + .02, 28], '#8c7356', 1);
  for (let i = 0; i < 3; i++) B.E(s, xm - .08 + i * .08, Y + .02, 23.5 + (i % 2), 2.4, 1.5, '#d7a64e');
  // pallet of flour sacks at the door, a hand cart
  B.fullBox(s, '#b79163', g.x0 + .1, Y + .2, g.x0 + .78, Y + .56, 0, 3, '#c9a672');
  B.sack(s, g.x0 + .28, Y + .36, '#f1ece0'); B.sack(s, g.x0 + .55, Y + .36, '#ece6d6'); B.sack(s, g.x0 + .42, Y + .3, '#f4efe4');
  B.barrel(s, g.x1 - .2, Y + .3, .15, 13, '#b79163');
  return g.H + g.R + 30;
}

/* ---------- garage: a long hangar with an arched roof and two gates ---------- */
function hangar(s, x0, y0, stage = 2) {
  if (stage < 2) return site(s, x0 + .1, y0 + .1, x0 + 3.3, y0 + 2.2, stage, 40);
  const g = B.gparams({x0: x0 + .1, y0: y0 + .1, x1: x0 + 3.3, y1: y0 + 2.2, H: 26, col: '#c4c7bb', roof: '#7f8e8e', axis: 'y',
    prof: ARCH, R: 34, ov: .1, base: '#9aa097', baseH: 4}, {});
  B.ground(s, x0, y0, x0 + 3.4, y0 + 2.8, 'rgba(190,195,175,.5)');
  B.body(s, g);
  const Y = g.y1;
  for (const [xc, open] of [[g.x0 + .85, true], [g.x1 - .85, false]]) {
    B.Q(s, '#f0eee2', [xc - .62, Y, 0, xc + .62, Y, 0, xc + .62, Y, 23, xc - .62, Y, 23]);
    if (open) { B.Q(s, '#4b5553', [xc - .56, Y, 0, xc + .56, Y, 0, xc + .56, Y, 21, xc - .56, Y, 21]); B.Q(s, '#8fa6a4', [xc - .56, Y, 16, xc + .56, Y, 16, xc + .56, Y, 21, xc - .56, Y, 21]) }
    else { B.Q(s, '#8fa6a4', [xc - .56, Y, 0, xc + .56, Y, 0, xc + .56, Y, 21, xc - .56, Y, 21]); for (let z = 3; z < 21; z += 3) B.L(s, xc - .56, Y, z, xc + .56, Y, z, '#788e8c', 1) }
  }
  B.winX(s, g.x1, g.y0 + .55, 12, .4, 8, '#a1bdbf', '#eceadc'); B.winX(s, g.x1, g.y1 - .55, 12, .4, 8, '#a1bdbf', '#eceadc');
  B.roofOf(s, g);
  // plaque with a truck mark in the arch
  const xm = (g.x0 + g.x1) / 2;
  B.Q(s, '#f0e5c0', [xm - .42, Y + .02, g.H + 6, xm + .42, Y + .02, g.H + 6, xm + .42, Y + .02, g.H + 18, xm - .42, Y + .02, g.H + 18], '#8c8571', 1);
  B.Q(s, '#c97f5d', [xm - .26, Y + .02, g.H + 9, xm + .04, Y + .02, g.H + 9, xm + .04, Y + .02, g.H + 15, xm - .26, Y + .02, g.H + 15]);
  B.Q(s, '#8fa6a4', [xm + .06, Y + .02, g.H + 9, xm + .24, Y + .02, g.H + 9, xm + .24, Y + .02, g.H + 14, xm + .06, Y + .02, g.H + 14]);
  // fuel tank and tyres
  B.cyl(s, g.x1 + .05, Y + .45, .2, 2, 20, '#c97f5d', '#d99a7b');
  for (const z of [0, 5]) B.cyl(s, g.x0 + .3, Y + .35, .15, z, z + 5, '#4d5a56', '#5f6c68');
  return g.H + g.R + 20;
}

/* ---------- truck: in the same isometric axes as the buildings, along x, the cab toward the road to the city ---------- */
export function wheel(s, x, y, z, r = 8) {   // a wheel standing in a Y-plane: a circle sheared onto the wall like the windows
  const c = s.c; c.save(); c.translate(B.px(x, y), B.py(x, y, z)); c.transform(1, .5, 0, 1, 0, 0);
  c.fillStyle = '#4d5a52'; c.beginPath(); c.ellipse(0, 0, r, r, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#d6d1ab'; c.beginPath(); c.ellipse(0, 0, r * .45, r * .45, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#8f9a86'; c.beginPath(); c.ellipse(0, 0, r * .18, r * .18, 0, 0, Math.PI * 2); c.fill();
  c.restore();
}
export function truck(s, x0, y0, load = 6, cargo = 'sacks') {   // cargo: 'sacks' (the coop) or 'boxes' (the factory outskirts)
  const y1 = y0 + .56, bx1 = x0 + 1.02, cx0 = x0 + 1.08, cx1 = x0 + 1.5, hx1 = x0 + 1.72, wood = '#b79163', cab = '#c97f5d';
  s.shadow(B.px(x0 + .86, y0 + .28), B.py(x0 + .86, y0 + .28, 0), 46, 14);
  for (const x of [x0 + .28, x0 + .62, x0 + 1.4]) wheel(s, x, y0 + .04, 8);   // far wheels peek under the chassis
  B.fullBox(s, '#6f6457', x0 + .02, y0 + .06, hx1 - .02, y1 - .06, 6, 10, '#7f7466');
  // bed: back walls, floor, the sacks, then the front walls over their lower half
  B.wallY(s, B.sh(wood, -.08), y0, x0, bx1, 10, 22, 22); B.wallX(s, B.sh(wood, -.22), x0, y0, y1, 10, 22, 22);
  B.top(s, '#9b7a52', x0, y0, bx1, y1, 11);
  for (let i = 0; i < load; i++) {
    const x = x0 + .2 + (i % 3) * .3, y = y0 + .17 + Math.floor(i / 3) * .24, X = B.px(x, y), Y = B.py(x, y, 17);
    if (cargo === 'boxes') { B.fullBox(s, '#c9a672', x - .12, y - .1, x + .12, y + .1, 11, 24, '#dcc08e'); continue }
    s.ellipse(X, Y, 7.5, 5.5, '#e9e2cf'); s.ellipse(X - 1.5, Y - 1.5, 4.5, 3, '#f7f3e8'); s.line(X - 3, Y - 4.5, X + 3, Y - 4.5, '#c9bfa6', 1.3);
  }
  B.wallY(s, wood, y1, x0, bx1, 10, 22, 22); B.wallX(s, B.sh(wood, -.16), bx1, y0, y1, 10, 22, 22);
  B.boards(s, 'y', y1, x0, bx1, 10, 22, 4, B.sh(wood, -.3)); B.boards(s, 'x', bx1, y0, y1, 10, 22, 4, B.sh(wood, -.38));
  B.L(s, x0, y1, 22, bx1, y1, 22, B.sh(wood, .18), 1.4); B.L(s, bx1, y0, 22, bx1, y1, 22, B.sh(wood, .1), 1.4);
  // cab with a windscreen toward the road and a side window, then the bonnet and its lamps
  B.fullBox(s, cab, cx0, y0 + .02, cx1, y1 - .02, 10, 36, B.sh(cab, .14));
  B.Q(s, '#8db5b1', [cx1, y0 + .1, 22, cx1, y1 - .1, 22, cx1, y1 - .1, 33, cx1, y0 + .1, 33], '#efe5cb', 1);
  B.Q(s, '#9fc0bc', [cx0 + .06, y1 - .02, 22, cx1 - .08, y1 - .02, 22, cx1 - .08, y1 - .02, 32, cx0 + .06, y1 - .02, 32], '#efe5cb', 1);
  B.L(s, cx0 + .04, y1 - .02, 12, cx0 + .04, y1 - .02, 33, B.sh(cab, -.25), 1);
  B.fullBox(s, cab, cx1, y0 + .08, hx1, y1 - .08, 10, 22, B.sh(cab, .14));
  B.Q(s, '#6f6457', [hx1, y0 + .14, 12, hx1, y1 - .14, 12, hx1, y1 - .14, 18, hx1, y0 + .14, 18]);
  for (const y of [y0 + .14, y1 - .14]) B.E(s, hx1, y, 15, 2, 2, '#f3e6b0');
  for (const x of [x0 + .28, x0 + .62, x0 + 1.4]) wheel(s, x, y1 - .02, 8);    // near wheels
}

// The same truck coming back from the city along the road (facing -x): bonnet and cab far, the bed and its tailgate near.
export function truckBack(s, x0, y0, load = 0) {
  const y1 = y0 + .56, cx0 = x0 + .22, cx1 = x0 + .64, bx0 = x0 + .7, bx1 = x0 + 1.72, wood = '#b79163', cab = '#c97f5d';
  s.shadow(B.px(x0 + .86, y0 + .28), B.py(x0 + .86, y0 + .28, 0), 46, 14);
  for (const x of [x0 + .32, x0 + 1.1, x0 + 1.44]) wheel(s, x, y0 + .04, 8);
  B.fullBox(s, '#6f6457', x0 + .02, y0 + .06, bx1 - .02, y1 - .06, 6, 10, '#7f7466');
  B.fullBox(s, cab, x0, y0 + .08, cx0, y1 - .08, 10, 22, B.sh(cab, .14));                     // bonnet
  B.fullBox(s, cab, cx0, y0 + .02, cx1, y1 - .02, 10, 36, B.sh(cab, .14));                    // cab
  B.Q(s, '#8db5b1', [cx1, y0 + .12, 24, cx1, y1 - .12, 24, cx1, y1 - .12, 32, cx1, y0 + .12, 32], '#efe5cb', 1);
  B.Q(s, '#9fc0bc', [cx0 + .08, y1 - .02, 22, cx1 - .06, y1 - .02, 22, cx1 - .06, y1 - .02, 32, cx0 + .08, y1 - .02, 32], '#efe5cb', 1);
  B.wallY(s, B.sh(wood, -.08), y0, bx0, bx1, 10, 22, 22); B.wallX(s, B.sh(wood, -.22), bx0, y0, y1, 10, 22, 22);
  B.top(s, '#9b7a52', bx0, y0, bx1, y1, 11);
  for (let i = 0; i < load; i++) {
    const x = bx0 + .2 + (i % 3) * .3, y = y0 + .17 + Math.floor(i / 3) * .24, X = B.px(x, y), Y = B.py(x, y, 17);
    s.ellipse(X, Y, 7.5, 5.5, '#e9e2cf'); s.ellipse(X - 1.5, Y - 1.5, 4.5, 3, '#f7f3e8'); s.line(X - 3, Y - 4.5, X + 3, Y - 4.5, '#c9bfa6', 1.3);
  }
  B.wallY(s, wood, y1, bx0, bx1, 10, 22, 22); B.wallX(s, B.sh(wood, -.16), bx1, y0, y1, 10, 22, 22);
  B.boards(s, 'y', y1, bx0, bx1, 10, 22, 4, B.sh(wood, -.3)); B.boards(s, 'x', bx1, y0, y1, 10, 22, 4, B.sh(wood, -.38));
  B.L(s, bx0, y1, 22, bx1, y1, 22, B.sh(wood, .18), 1.4); B.L(s, bx1, y0, 22, bx1, y1, 22, B.sh(wood, .1), 1.4);
  for (const y of [y0 + .16, y1 - .16]) B.E(s, bx1, y, 12, 2, 1.6, '#c9564a');                // tail lamps
  for (const x of [x0 + .32, x0 + 1.1, x0 + 1.44]) wheel(s, x, y1 - .02, 8);
}

/* ---------- the coop sign ---------- */
function coopSign(s, x, y, night) {
  const c = s.c, q = P(x, y), w = 176, top = q.y - 52;
  for (const k of [-1, 1]) { const px = q.x + k * (w / 2 - 10); s.line(px, q.y, px, top + 4, '#5f4630', 5); s.line(px - 1, q.y - 1, px - 1, top + 4, '#8c6c4a', 2.6) }
  c.fillStyle = '#7a5530'; rrect(c, q.x - w / 2 - 2, top - 2, w + 4, 36, 7); c.fill();
  c.fillStyle = '#ead6a6'; rrect(c, q.x - w / 2, top, w, 32, 6); c.fill();
  c.textAlign = 'center'; c.font = '700 14px "Segoe UI", sans-serif'; c.fillStyle = night ? '#5a3f22' : '#6b4a28'; c.fillText('Кооператив', q.x, top + 15);
  c.font = 'italic 600 9px "Segoe UI", sans-serif'; c.fillText('элеватор · мукомольня · гараж', q.x, top + 27);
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

// The land in three layers the game puts together by the state of the build (build_coop_art.py): the ground, the buildings
// (each by its stage, the truck when it is home) and the front (the sign and the lanterns). Fixed places on the land:
const AT = {elevator: [.2, .2], mill: [.3, 3.1], garage: [5.2, .3], truck: [5.5, 3.0], sign: [8.7, 5.6]};
export const DRAW = {
  land(s) {
    for (let y = 0; y < 7; y++) for (let x = 0; x < 9; x++) s.tile(x, y, (x + y) % 2 ? '#bfd39e' : '#c6d9a9');
    for (let y = 0; y < 6; y++) for (let x = 0; x < 9; x++) if (x < 4.5 || y > 2) s.tile(x, y, (x + y) % 2 ? '#d6ceb0' : '#dcd4b6');
    for (let x = 0; x < 12; x++) s.tile(x, 6, '#dbd3ae');     // the road goes on to the city
  },
  elevator: (s, st) => elevator(s, ...AT.elevator, st),
  mill: (s, st) => flourMill(s, ...AT.mill, st),
  garage: (s, st) => hangar(s, ...AT.garage, st),
  truck: s => truck(s, ...AT.truck, 6),
  // on the road to the city, drawn at x = 0 of the road (y = ROAD_Y); the game moves it along x (one tile = 36, 18 px)
  truckOut: s => truck(s, 0, ROAD_Y, 6),
  truckBack: s => truckBack(s, 0, ROAD_Y, 0),
  sign: (s, night = false) => coopSign(s, ...AT.sign, night),
  lamps: s => { for (const x of [.1, 3.8, 6.3]) s.lantern(P(x, 5.75)); },   // along the yard's edge, off the road
  front(s, night = false) { DRAW.sign(s, night); DRAW.lamps(s); },
};
export const ROAD_Y = 6.2;

function coopSide(s, night, stage = 2) {
  DRAW.land(s);
  DRAW.elevator(s, stage); DRAW.mill(s, stage); DRAW.garage(s, stage);
  if (stage === 2) DRAW.truck(s);
  DRAW.front(s, night);
}

function caption(c, x, y, text, night) {
  c.textAlign = 'center'; c.font = '700 20px "Segoe UI", sans-serif'; c.fillStyle = night ? '#eef2e6' : '#3d5a3f'; c.fillText(text, x, y);
}

function glows(c, wins) {   // lit windows at night, drawn like the village's (.vn-a/.vn-b in style.css): the pane on its wall, a soft halo
  wins.forEach(([kind, X, Y, w, h], i) => {
    if ((i * 7) % 10 >= 8) return;                                   // a few windows stay dark, as in the village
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
  s.lighting = night ? {darkness: 1, warmth: 0} : null;   // lanterns: lit glass and flame, as the farm at night
  const groups = [[300, 210, s2 => farmSide(s2)], [960, 170, s2 => coopSide(s2, night)]], lit = [];
  for (const [tx, ty, draw] of groups) {
    s.win = []; s.lanternLights = []; c.save(); c.translate(tx, ty); c.scale(SC, SC); draw(s); lit.push([tx, ty, s.win, s.lanternLights]); c.restore();
  }
  if (night) nightLayer(c, s, lit);
  c.strokeStyle = night ? '#4f6a86' : '#9fb88a'; c.setLineDash([6, 8]); c.beginPath(); c.moveTo(640, 40); c.lineTo(640, H - 60); c.stroke(); c.setLineDash([]);
  caption(c, 320, H - 24, 'Ферма — как сейчас', night);
  caption(c, 1060, H - 24, 'Земля кооператива — новое', night);
  return cv.toDataURL('image/png');
}

function stages() {   // the whole land as the shared build shows it: pit → frame → done (the truck comes with the garage)
  const cv = document.createElement('canvas'); cv.width = 1500; cv.height = 560;
  const c = cv.getContext('2d'), s = makeS(c);
  c.fillStyle = '#c1d5a3'; c.fillRect(0, 0, cv.width, cv.height);
  ['Котлован', 'Каркас', 'Готово'].forEach((name, i) => {
    c.save(); c.translate(i * 500 + 222, 110); c.scale(.8, .8); coopSide(s, false, i); c.restore();
    caption(c, 250 + i * 500, cv.height - 18, name, false);
  });
  return cv.toDataURL('image/png');
}

function closeup(night, region) {
  const src = document.createElement('canvas'); src.width = W * 2; src.height = H * 2;
  const c = src.getContext('2d'), s = makeS(c); c.scale(2, 2);
  c.fillStyle = '#c1d5a3'; c.fillRect(0, 0, W, H);
  s.lighting = night ? {darkness: 1, warmth: 0} : null; s.win = []; s.lanternLights = [];
  c.save(); c.translate(960, 170); c.scale(SC, SC); coopSide(s, night); c.restore();
  if (night) nightLayer(c, s, [[960, 170, s.win, s.lanternLights]]);
  const [x, y, w, h] = region, out = document.createElement('canvas'); out.width = w * 2; out.height = h * 2;
  out.getContext('2d').drawImage(src, x * 2, y * 2, w * 2, h * 2, 0, 0, w * 2, h * 2);
  return out.toDataURL('image/png');
}

export async function render() {
  return {day: sheet(false), night: sheet(true), stages: stages(),
    elevator_zoom: closeup(false, [660, 0, 420, 420]), garage_zoom: closeup(false, [1000, 210, 330, 260]),
    mill_zoom: closeup(false, [740, 150, 270, 210]), night_zoom: closeup(true, [660, 60, 840, 560])};
}
