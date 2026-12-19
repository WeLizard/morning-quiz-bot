// The game's one railway (docs/tasks/FARM_KOMBINAT.md «Железная дорога через всю игру», «Единый вид»): the main line is
// drawn everywhere by these functions — the ballast bank, the sleepers and the rails, the crossing planks, the semaphore —
// on the map of «Заводская слобода» (kombinat_preview.js, kombinat_world.js), the cooperative's (coop_world.js) and, next,
// the village's halt. A track runs along x; y0 is its far rail, the near one is GAUGE further. The rolling stock (a shunting
// diesel, a goods wagon, a milk tank wagon) and the buffer stop stand on such a track: Y is its y0.
import {B} from './common.js';
import {wheel} from './coop_preview.js';

export const GAUGE = .32, RAIL_Z = 7.5;   // wheels stand on z = RAIL_Z
const rnd = i => { const v = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return v - Math.floor(v) };

export function spot(s, x, y, z, col, r = 16) { (s.spots ||= []).push([B.px(x, y), B.py(x, y, z), col, r]) }   // a coloured night light

// cap: the bank's end face toward the city (off where the line goes on, as on the map); gravel: dots on the bank
export function rails(s, xa, xb, y0, {cap = true, gravel = 260} = {}) {   // a straight track along x
  const y1 = y0 + GAUGE, bt0 = y0 - .16, bt1 = y1 + .16, bb0 = y0 - .3, bb1 = y1 + .3, zt = 4;
  // the ballast bank: the near slope, the crest, the end toward the city
  B.Q(s, '#a39a86', [xa, bt1, zt, xb, bt1, zt, xb, bb1, 0, xa, bb1, 0]);
  B.Q(s, '#b5ac97', [xa, bt0, zt, xb, bt0, zt, xb, bt1, zt, xa, bt1, zt]);
  if (cap) B.Q(s, '#978e7a', [xb, bb0, 0, xb, bt0, zt, xb, bt1, zt, xb, bb1, 0]);
  B.Q(s, '#aaa18c', [xa, bb0, 0, xb, bb0, 0, xb, bt0, zt, xa, bt0, zt]);
  for (let i = 0; i < gravel; i++) {   // gravel
    const x = xa + rnd(i + y0 * 97) * (xb - xa), u = rnd(i + 500 + y0 * 97), onTop = u < .55;
    const y = onTop ? bt0 + u / .55 * (bt1 - bt0) : bt1 + (u - .55) / .45 * (bb1 - bt1), z = onTop ? zt : zt * (1 - (y - bt1) / (bb1 - bt1));
    s.ellipse(B.px(x, y), B.py(x, y, z), 1.1, .7, rnd(i + 900) < .5 ? '#8d8573' : '#cbc3ae');
  }
  // sleepers: low timber boxes across the crest
  for (let x = xa + .08; x < xb - .05; x += .21) B.fullBox(s, '#7a5f44', x, y0 - .1, x + .085, y1 + .1, zt, zt + 1.6, '#937556');
  // rails: the web and the polished head; the far rail first
  for (const y of [y0, y1]) {
    B.Q(s, '#5a5f5c', [xa, y, zt + 1.6, xb, y, zt + 1.6, xb, y, RAIL_Z, xa, y, RAIL_Z]);
    B.L(s, xa, y - .015, RAIL_Z, xb, y - .015, RAIL_Z, '#e1e4dd', 1.2);
    B.L(s, xa, y + .012, zt + 1.7, xb, y + .012, zt + 1.7, '#474b49', 1.1);   // the foot and its rail plates
  }
}

export function crossingDeck(s, y0, xa, xb) {   // planks between and beside the rails of one track, from xa to xb
  const y1 = y0 + GAUGE;
  for (const [a, b] of [[y0 - .2, y0 - .03], [y0 + .03, y1 - .03], [y1 + .03, y1 + .2]]) {
    B.Q(s, '#a88a62', [xa, a, RAIL_Z, xb, a, RAIL_Z, xb, b, RAIL_Z, xa, b, RAIL_Z]);
    for (let x = xa + .11; x < xb; x += .11) B.L(s, x, a, RAIL_Z, x, b, RAIL_Z, '#8c7356', .8);
  }
}

export function semaphore(s, x, y) {   // a signal mast beside the track with its arm raised: "the line is clear"
  s.shadow(B.px(x, y), B.py(x, y, 0), 6, 3);
  B.fullBox(s, '#6f7472', x - .05, y - .05, x + .05, y + .05, 0, 4, '#8a8f8c');
  for (let z = 4; z < 62; z += 8) B.L(s, x, y, z, x, y, Math.min(z + 8, 62), (z / 8) % 2 ? '#2f3533' : '#eef0ea', 2.6);
  B.E(s, x, y, 63, 1.8, 1.4, '#2f3533');
  // the arm in the plane across the track (x = const), raised 40 degrees, red with a white band
  const z = 58, L = .5, up = 16;
  B.Q(s, '#c9564a', [x + .02, y, z - 1.6, x + .02, y - L, z + up - 1.6, x + .02, y - L, z + up + 1.6, x + .02, y, z + 1.6], '#7a2f28', .8);
  B.Q(s, '#f1ece0', [x + .021, y - L * .62, z + up * .62 - 1.4, x + .021, y - L * .8, z + up * .8 - 1.4, x + .021, y - L * .8, z + up * .8 + 1.4, x + .021, y - L * .62, z + up * .62 + 1.4]);
  B.E(s, x + .02, y + .05, z - 4, 2.4, 2.4, '#2f3533'); B.E(s, x + .025, y + .05, z - 4, 1.4, 1.4, '#7fd39a');   // the green lamp
  spot(s, x + .02, y + .05, z - 4, '#7fe0a0', 12);
  B.L(s, x, y, 30, x, y + .12, 30, '#2f3533', 1.4); B.L(s, x, y + .12, 30, x, y + .12, 6, '#2f3533', 1.2);   // the ladder rail
}

export function frontRing(s, x, y, r, z, col, w = 1) {
  const c = s.c; c.beginPath(); c.ellipse(B.px(x, y), B.py(x, y, z), r * B.TW * 1.4142, r * B.TH * 1.4142, 0, 0, Math.PI);
  c.strokeStyle = col; c.lineWidth = w; c.stroke();
}


export function bufferStop(s, x, Y) {   // a track ends: a timber stop braced from behind, a striped board facing the track
  const y0 = Y - .1, y1 = Y + GAUGE + .1, z0 = RAIL_Z - 1, z1 = RAIL_Z + 9;
  for (const y of [y0 + .06, y1 - .06]) B.L(s, x - .32, y, 4, x - .06, y, z1 - 2, '#5d4733', 2.4);    // the braces
  B.fullBox(s, '#7a5f44', x - .1, y0, x, y1, 4, z1, '#937556');
  const n = 5, w = (y1 - y0) / n;
  for (let k = 0; k < n; k++) B.Q(s, k % 2 ? '#f1ece0' : '#c9564a', [x + .004, y0 + k * w, z0 + 2, x + .004, y0 + (k + 1) * w, z0 + 2, x + .004, y0 + (k + 1) * w, z1 - 1, x + .004, y0 + k * w, z1 - 1]);
  B.Q(s, null, [x + .004, y0, z0 + 2, x + .004, y1, z0 + 2, x + .004, y1, z1 - 1, x + .004, y0, z1 - 1], '#5d4733', 1);
}


/* ---------- the rolling stock: bogies, a goods wagon, a milk tank wagon and a shunting locomotive; Y is the far rail of the
   track they stand on (rails() y0) ---------- */
const Z0 = RAIL_Z, WR = 4.6;   // wheel centres stand WR above the rail heads
function bogies(s, xs, y, near) {   // two-axle bogies at xs on one side of the car: wheels, then the side frame over them
  for (const x of xs) {
    for (const d of [-.17, .17]) wheel(s, x + d, y, Z0 + WR, WR);
    B.Q(s, near ? '#3f4440' : '#353a37', [x - .3, y + .005, Z0 + 3, x + .3, y + .005, Z0 + 3, x + .26, y + .005, Z0 + 8, x - .26, y + .005, Z0 + 8]);
    B.E(s, x, y + .006, Z0 + 5.4, 1.6, 1.6, '#6f7472');
  }
}
function underframe(s, x0, x1, y0, y1, col = '#4b4842') {
  B.fullBox(s, col, x0, y0 + .04, x1, y1 - .04, Z0 + 9, Z0 + 12.5, B.sh(col, .12));
  for (const yb of [y0 + .08, y1 - .08]) for (const xb of [x0 - .05, x1 + .05]) B.E(s, xb, yb, Z0 + 10.8, 1.5, 1.5, '#2f3533');   // buffers
}
function carShadow(s, x0, x1, Y) { const xm = (x0 + x1) / 2, ym = Y + GAUGE / 2; s.shadow(B.px(xm, ym), B.py(xm, ym, RAIL_Z), (x1 - x0) * 26, 9) }

function ladder(s, x, y, z0, z1) {
  for (const d of [-.035, .035]) B.L(s, x + d, y + .006, z0, x + d, y + .006, z1, '#2f3533', 1);
  for (let z = z0 + 3; z < z1; z += 4) B.L(s, x - .035, y + .006, z, x + .035, y + .006, z, '#2f3533', 1);
}

function yText(s, x, y, z, text, col, size = 7) {   // stencil lettering lying on a wall that faces +y
  const c = s.c; c.save(); c.translate(B.px(x, y), B.py(x, y, z)); c.transform(1, .5, 0, 1, 0, 0);
  c.font = `800 ${size}px "Segoe UI", sans-serif`; c.textAlign = 'center'; c.fillStyle = col; c.fillText(text, 0, size / 3); c.restore();
}

export function wagon(s, x0, Y, open = true) {   // a covered goods wagon; its sliding door on the near side stands open
  const y0 = Y - .05, y1 = Y + GAUGE + .05, x1 = x0 + 1.9, body = '#a65a43', zb = Z0 + 12.5, zt = Z0 + 36;
  carShadow(s, x0, x1, Y); bogies(s, [x0 + .4, x1 - .4], Y, false); underframe(s, x0, x1, y0, y1);
  B.box(s, body, x0, y0, x1, y1, zb, zt);
  B.boards(s, 'y', y1, x0, x1, zb, zt, 5.5, B.sh(body, -.2)); B.boards(s, 'x', x1, y0, y1, zb, zt, 5.5, B.sh(body, -.3));
  for (const x of [x0 + .04, x0 + .5, x1 - .5, x1 - .04]) B.L(s, x, y1 + .004, zb, x, y1 + .004, zt, '#5b2f24', 1.6);   // the steel posts
  B.L(s, x0, y1 + .004, zb + .6, x1, y1 + .004, zb + .6, '#5b2f24', 1.8); B.L(s, x0, y1 + .004, zt - .6, x1, y1 + .004, zt - .6, '#5b2f24', 1.8);
  for (const [a, b] of [[x0 + .04, x0 + .5], [x1 - .5, x1 - .04]]) B.L(s, a, y1 + .004, zb + 1, b, y1 + .004, zt - 1, '#6b382b', 1.2);   // braces
  // the roof: a shallow arch, two pitches meeting over the middle
  const ym = (y0 + y1) / 2;
  B.Q(s, '#8a857a', [x0 - .03, y0 - .03, zt, x1 + .03, y0 - .03, zt, x1 + .03, ym, zt + 4, x0 - .03, ym, zt + 4]);
  B.Q(s, '#a29d90', [x0 - .03, ym, zt + 4, x1 + .03, ym, zt + 4, x1 + .03, y1 + .03, zt, x0 - .03, y1 + .03, zt]);
  B.Q(s, '#77736a', [x1 + .03, y0 - .03, zt, x1 + .03, ym, zt + 4, x1 + .03, y1 + .03, zt]);
  B.L(s, x0 - .03, y1 + .03, zt, x1 + .03, y1 + .03, zt, '#6c685f', 1);
  // the door: an open dark doorway with crates, the slid-back leaf, its top rail
  const dx = x0 + .7, dw = .5;
  if (open) {
    B.Q(s, '#3a342e', [dx, y1 + .006, zb + 1, dx + dw, y1 + .006, zb + 1, dx + dw, y1 + .006, zt - 3, dx, y1 + .006, zt - 3]);
    for (const [cx, cz] of [[dx + .13, zb + 1], [dx + .37, zb + 1], [dx + .25, zb + 9]]) B.Q(s, '#c9a672', [cx - .11, y1 + .008, cz, cx + .11, y1 + .008, cz, cx + .11, y1 + .008, cz + 8, cx - .11, y1 + .008, cz + 8], '#8c7356', .8);
  }
  const lx = open ? dx + dw : dx;
  B.Q(s, B.sh(body, -.06), [lx, y1 + .012, zb + 1, lx + dw, y1 + .012, zb + 1, lx + dw, y1 + .012, zt - 2, lx, y1 + .012, zt - 2], '#5b2f24', 1);
  B.L(s, lx + .04, y1 + .014, zb + 3, lx + dw - .04, y1 + .014, zt - 4, '#7f4434', 1); B.L(s, lx + dw - .04, y1 + .014, zb + 3, lx + .04, y1 + .014, zt - 4, '#7f4434', 1);
  B.L(s, dx - .03, y1 + .014, zt - 1.5, dx + dw * 2 + .03, y1 + .014, zt - 1.5, '#2f3533', 1.6);
  B.Q(s, '#f1ece0', [x0 + .12, y1 + .006, zb + 14, x0 + .5, y1 + .006, zb + 14, x0 + .5, y1 + .006, zb + 19, x0 + .12, y1 + .006, zb + 19]);   // the number plate
  ladder(s, x1 - .2, y1, zb, zt);
  bogies(s, [x0 + .4, x1 - .4], Y + GAUGE, true);
}

function hull(points) {   // the convex outline of screen points ({x, y}), the lower chain then the upper
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x), lo = [], hi = [];
  for (const p of pts) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p) }
  for (const p of [...pts].reverse()) { while (hi.length > 1 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p) }
  return [...lo, ...hi];
}

function hcyl(s, xa, xb, yc, zc, ry, rz, body, cap) {   // a cylinder lying along x: its hull, a shaded belly and a bright crest, the near end cap
  const ring = (x, t0, t1, n = 24) => Array.from({length: n + 1}, (_, i) => { const t = t0 + (t1 - t0) * i / n, y = yc + ry * Math.cos(t), z = zc + rz * Math.sin(t); return {x: B.px(x, y), y: B.py(x, y, z)} });
  const fill = (poly, col) => s.poly(poly, col);
  fill(hull([...ring(xa, 0, Math.PI * 2, 48), ...ring(xb, 0, Math.PI * 2, 48)]), body);
  fill([...ring(xa, -.2, -1.35), ...ring(xb, -1.35, -.2)], B.sh(body, -.1));                // the near belly in shade
  fill([...ring(xa, .95, 1.75), ...ring(xb, 1.75, .95)], B.sh(body, .08));                  // the crest catches the light
  fill(ring(xb, 0, Math.PI * 2, 48), cap);
  return ring;
}

export function tankWagon(s, x0, Y) {   // the milk tank wagon of the dairy combine: white, a blue band, the dome and the walkway
  const y0 = Y - .05, y1 = Y + GAUGE + .05, x1 = x0 + 1.6, yc = Y + GAUGE / 2, zc = Z0 + 24;
  carShadow(s, x0, x1, Y); bogies(s, [x0 + .35, x1 - .35], Y, false); underframe(s, x0, x1, y0, y1, '#4b4842');
  for (const x of [x0 + .3, x1 - .3]) B.fullBox(s, '#5a5650', x - .05, y0 + .08, x + .05, y1 - .08, Z0 + 12.5, Z0 + 16, '#6a665f');   // cradles
  B.Q(s, '#4b4842', [x0, y1 - .02, Z0 + 15, x1, y1 - .02, Z0 + 15, x1, y1 - .02, Z0 + 16.5, x0, y1 - .02, Z0 + 16.5]);
  const ring = hcyl(s, x0 + .06, x1 - .06, yc, zc, .2, 11, '#eef0ea', '#dfe3dc');
  s.poly([...ring(x0 + .06, -.15, -.55, 8), ...ring(x1 - .06, -.55, -.15, 8)], '#7fa7b8');      // the blue band on the near side
  yText(s, (x0 + x1) / 2, yc + .2, zc + 2, 'МОЛОКО', '#4f7d93', 7);
  const xm = (x0 + x1) / 2; B.cyl(s, xm, yc, .08, zc + 9, zc + 15, '#dfe3dc', '#f4f5f1'); frontRing(s, xm, yc, .08, zc + 15, '#9aa3a0', 1);
  B.L(s, x0 + .1, y1 + .02, zc + 13, x1 - .1, y1 + .02, zc + 13, '#6f7472', 1);                   // the walkway rail
  ladder(s, x1 - .12, y1 + .02, Z0 + 12, zc + 12);
  bogies(s, [x0 + .35, x1 - .35], Y + GAUGE, true);
}

/* ---------- the order of the city on an open flat wagon (FARM_KOMBINAT.md «Сбыт»: the wagon leaves the factory land when the
   player hands an order over, and the train at the village's halt takes it to the city). The cargo's own colour is `col`:
   a colour to paint, or 'currentColor' for the game's layer, where the page sets it to the box's colour (ITEMS[box].color);
   its shade and light are see-through layers over it, so one drawing serves every box. ---------- */
const CARGO_SHADE = 'rgba(46,34,22,.2)', CARGO_LIGHT = 'rgba(255,250,235,.24)', CRATE_STENCIL = '#6a4f38';
function crates(s, x0, x1, y0, y1, z, col) {   // two rows of four slatted crates, two high, each with a painted label
  const n = 4, gx = .03, w = (x1 - x0 - gx * (n - 1)) / n, ym = (y0 + y1) / 2, h = 9, wood = '#c9a672';
  for (const [ya, yb] of [[y0, ym - .015], [ym + .015, y1]]) for (let k = 0; k < n; k++) for (let l = 0; l < 2; l++) {
    const xa = x0 + k * (w + gx), xb = xa + w, za = z + l * (h + .4), zb = za + h;
    B.fullBox(s, wood, xa, ya, xb, yb, za, zb, B.sh(wood, .15));
    B.boards(s, 'y', yb, xa, xb, za, zb, h / 2.2, B.sh(wood, -.3));
    // the label in a dark stencilled frame, so that a pale box colour (cheese, cottage cheese) still shows on the wood
    const near = (m, dz, f) => B.Q(s, f, [xa + m, yb + .002, za + dz, xb - m, yb + .002, za + dz, xb - m, yb + .002, zb - dz, xa + m, yb + .002, zb - dz]);
    const end = (m, dz, f) => B.Q(s, f, [xb + .002, ya + m, za + dz, xb + .002, yb - m, za + dz, xb + .002, yb - m, zb - dz, xb + .002, ya + m, zb - dz]);
    if (ya > ym) { near(.035, 1.7, CRATE_STENCIL); near(.07, 2.6, col) }
    if (k === n - 1) { end(.02, 1.7, CRATE_STENCIL); end(.045, 2.6, col); end(.045, 2.6, CARGO_SHADE) }
  }
  const zt = z + 2 * h + .4;   // the rope over the load, across it at both ends
  for (const x of [x0 + w * .5, x1 - w * .5]) { B.L(s, x, y0, zt, x, y1, zt, '#7a5f44', 1.1); B.L(s, x, y1, zt, x, y1 + .01, z + 2, '#7a5f44', 1.1) }
}
function roll(s, xc, ya, yb, zc, rx, rz, col) {   // a roll of cloth lying across the deck (along y); its near end shows the wound cloth
  const ring = (y, t0, t1, m = 24) => Array.from({length: m + 1}, (_, i) => { const t = t0 + (t1 - t0) * i / m, x = xc + rx * Math.cos(t); return {x: B.px(x, y), y: B.py(x, y, zc + rz * Math.sin(t))} });
  s.poly(hull([...ring(ya, 0, Math.PI * 2), ...ring(yb, 0, Math.PI * 2)]), col);
  s.poly([...ring(ya, -Math.PI / 2, Math.PI / 2, 12), ...ring(yb, Math.PI / 2, -Math.PI / 2, 12)], CARGO_SHADE);   // the side away from the light
  s.poly([...ring(ya, Math.PI * .38, Math.PI * .62, 6), ...ring(yb, Math.PI * .62, Math.PI * .38, 6)], CARGO_LIGHT);   // the crest
  s.poly(ring(yb, 0, Math.PI * 2), col); s.poly(ring(yb, 0, Math.PI * 2), CARGO_LIGHT);
  const c = s.c, X = B.px(xc, yb), Y = B.py(xc, yb, zc);   // the wound layers and the cardboard core on the end
  c.beginPath(); c.ellipse(X, Y, rx * B.TW * .62, rz * .62, 0, 0, Math.PI * 2); c.strokeStyle = CARGO_SHADE; c.lineWidth = .8; c.stroke();
  B.E(s, xc, yb, zc, rx * B.TW * .26, rz * .26, '#e6d8b8');
}
function rolls(s, x0, x1, y0, y1, z, col) {   // rolls of cloth: a row on the deck and a row nested on it
  const rx = .085, rz = 5.4, n = Math.floor((x1 - x0) / (2 * rx)), x = x0 + (x1 - x0 - n * 2 * rx) / 2 + rx, ya = y0 + .02, yb = y1 - .02;
  for (let k = 0; k < n; k++) roll(s, x + k * 2 * rx, ya, yb, z + rz, rx, rz, col);
  for (let k = 0; k < n - 1; k++) roll(s, x + rx + k * 2 * rx, ya, yb, z + rz + rz * 1.7, rx, rz, col);
  const zt = z + rz * 3.7;   // the twine round the load at both ends
  for (const xt of [x0 + .2, x1 - .2]) B.L(s, xt, y1 - .01, z + 2, xt, y1 - .01, zt - 1, '#6b5a44', 1);
}
export const CARGO = {crates, rolls};

export function flatWagon(s, x0, Y, cargo, col) {   // an open flat wagon (платформа) with the order: CARGO[cargo] in col
  const y0 = Y - .05, y1 = Y + GAUGE + .05, x1 = x0 + 1.5, zb = Z0 + 12.5, zd = zb + 3, deck = '#7a5f44';
  const stakes = (y, near) => { for (const x of [x0 + .1, x0 + .55, x1 - .55, x1 - .1]) B.L(s, x, y, zb, x, y, zd + 9, near ? '#2f3533' : '#3f4440', 1.8) };
  carShadow(s, x0, x1, Y); bogies(s, [x0 + .35, x1 - .35], Y, false); underframe(s, x0, x1, y0, y1);
  B.fullBox(s, deck, x0, y0, x1, y1, zb, zd, '#937556');   // the timber deck on the steel frame
  for (let y = y0 + .07; y < y1 - .03; y += .07) B.L(s, x0, y, zd, x1, y, zd, '#7f6448', .7);
  B.Q(s, '#4b4842', [x0, y1 + .003, zb, x1, y1 + .003, zb, x1, y1 + .003, zb + 1.6, x0, y1 + .003, zb + 1.6]);   // the side sill
  stakes(y0 + .02, false);
  B.Q(s, '#86684b', [x0 + .02, y0, zd, x0 + .02, y1, zd, x0 + .02, y1, zd + 6, x0 + .02, y0, zd + 6]);   // the end boards
  CARGO[cargo](s, x0 + .1, x1 - .1, y0 + .04, y1 - .04, zd, col);
  B.Q(s, '#86684b', [x1 - .02, y0, zd, x1 - .02, y1, zd, x1 - .02, y1, zd + 6, x1 - .02, y0, zd + 6]);
  B.Q(s, 'rgba(46,34,22,.18)', [x1 - .02, y0, zd, x1 - .02, y1, zd, x1 - .02, y1, zd + 6, x1 - .02, y0, zd + 6]);
  stakes(y1 - .02, true);
  bogies(s, [x0 + .35, x1 - .35], Y + GAUGE, true);
}

export function locomotive(s, x0, Y) {   // a small shunting diesel: a long hood, the cab at the city end, a headlight
  const y0 = Y - .05, y1 = Y + GAUGE + .05, x1 = x0 + 1.5, g = '#5f8f6a', zb = Z0 + 12.5;
  const hx1 = x0 + 1.0, hy0 = y0 + .07, hy1 = y1 - .07;
  carShadow(s, x0, x1, Y); bogies(s, [x0 + .38, x1 - .38], Y, false); underframe(s, x0, x1, y0, y1, '#3f4440');
  B.Q(s, '#e8cf7a', [x0, y1 - .02, zb - 1.5, x1, y1 - .02, zb - 1.5, x1, y1 - .02, zb, x0, y1 - .02, zb]);   // the yellow sole stripe
  B.fullBox(s, '#c9564a', x1 - .02, y0 + .04, x1 + .04, y1 - .04, Z0 + 9, Z0 + 13, '#d8746a');           // the buffer beam
  // the hood with louvres and the exhaust
  B.fullBox(s, g, x0 + .05, hy0, hx1, hy1, zb, zb + 18, B.sh(g, .14));
  for (let x = x0 + .14; x < hx1 - .1; x += .09) B.L(s, x, hy1 + .003, zb + 4, x, hy1 + .003, zb + 14, B.sh(g, -.22), 1.1);
  B.Q(s, '#e8cf7a', [x0 + .05, hy1 + .003, zb + 1, hx1, hy1 + .003, zb + 1, hx1, hy1 + .003, zb + 2.6, x0 + .05, hy1 + .003, zb + 2.6]);
  B.cyl(s, x0 + .35, (hy0 + hy1) / 2, .045, zb + 18, zb + 25, '#3f4440', '#2f3533');
  // the cab: windows all round, a roof that overhangs
  B.fullBox(s, g, hx1, y0 + .02, x1, y1 - .02, zb, zb + 30, B.sh(g, .14));
  B.Q(s, '#e8cf7a', [hx1, y1 - .017, zb + 1, x1, y1 - .017, zb + 1, x1, y1 - .017, zb + 2.6, hx1, y1 - .017, zb + 2.6]);
  B.Q(s, '#9fc0bc', [hx1 + .07, y1 - .016, zb + 16, x1 - .07, y1 - .016, zb + 16, x1 - .07, y1 - .016, zb + 26, hx1 + .07, y1 - .016, zb + 26], '#efe5cb', 1);
  B.Q(s, '#3e4a45', [hx1 + .1, y1 - .015, zb + 2, hx1 + .26, y1 - .015, zb + 2, hx1 + .26, y1 - .015, zb + 14, hx1 + .1, y1 - .015, zb + 14]);   // the cab door
  B.Q(s, '#8db5b1', [x1 + .002, y0 + .1, zb + 16, x1 + .002, y1 - .1, zb + 16, x1 + .002, y1 - .1, zb + 26, x1 + .002, y0 + .1, zb + 26], '#efe5cb', 1);
  B.Q(s, '#8db5b1', [hx1 - .002, y0 + .1, zb + 16, hx1 - .002, y1 - .1, zb + 16, hx1 - .002, y1 - .1, zb + 26, hx1 - .002, y0 + .1, zb + 26]);   // over the hood
  B.fullBox(s, '#4e5a55', hx1 - .05, y0 - .02, x1 + .05, y1 + .02, zb + 30, zb + 32.5, '#6b7772');
  ladder(s, hx1 + .03, y1 - .016, Z0 + 8, zb + 2);
  // headlight on the cab front and the hood's nose
  B.E(s, x1 + .003, (y0 + y1) / 2, zb + 28.5, 2.2, 2, '#fff1c2'); spot(s, x1, (y0 + y1) / 2, zb + 28.5, '#ffe7a0', 20);
  bogies(s, [x0 + .38, x1 - .38], Y + GAUGE, true);
}
