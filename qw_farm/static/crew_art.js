// The farm crew (catalog HELPERS), redrawn 2026-12-13 and drawn by scene_expansion.js helper(); close-ups on a dark ground:
// python scripts/art/village/preview_crew.py --zoom, catalogue icons: --icons [--install].
// Drawn the way Пёс Дружок is (feather_shop_art.js dogFigure): facing the viewer like the village residents, silhouettes
// built from curves, a light belly and muzzle, eyes with a glint, feet with toes. Every crew member wears the team's
// green neckerchief instead of the old shared apron, and holds the tool of its job; while it works, the tool moves.
// Each one differs from the village resident of the same kind (Лиса Даша, Механик Крот, Почтальон Ёж, the cats).
// Poses: at work the tool is in use at chest height; a paw never rises above the shoulder (a raised straight arm
// reads as a salute). Units: farm px, feet at 0,0, about 34 px tall (rabbit ears to -44); the caller translates and draws the contact shadow.
import {curve, bend, tippedTail} from './feather_shop_art.js?v=20261213-crew';

const TEAM = {cloth: '#6f9a64', lit: '#8ab57c', knot: '#5b8452'};
const INK = '#2f2a26';
const P = (s, pts, fill) => s.poly(pts.map(([x, y]) => ({x, y})), fill);

// ---------- shared parts -----------------------------------------------------------------------------------------------
function feet(s, col, toe, w = 3, gap = 3.6) {
  for (const k of [-1, 1]) {
    s.ellipse(k * gap, -1.2, w, 1.6, col);
    s.line(k * gap - .6, -1.8, k * gap - .6, -.6, toe, .45); s.line(k * gap + .6, -1.8, k * gap + .6, -.6, toe, .45);
  }
}
// pear-shaped body from the neck (top) to the hips; w: half width at the hips
function body(s, top, w, col, belly) {
  curve(s, ['M', -w * .62, top, 'Q', -w * 1.18, top + 9, -w * .9, -2.2, 'Q', 0, -.6, w * .9, -2.2, 'Q', w * 1.18, top + 9, w * .62, top], col);
  if (belly) curve(s, ['M', -w * .36, top + 2, 'Q', -w * .78, top + 9, -w * .54, -3, 'Q', 0, -2, w * .54, -3, 'Q', w * .78, top + 9, w * .36, top + 2], belly);
}
// At work the eyes look at the tool (to the right and down) under raised, attentive brows.
let FOCUS = false;
function eyes(s, x, y, size = 1, brows = true) {
  const dx = FOCUS ? .45 * size : 0, dy = FOCUS ? .25 * size : 0;
  for (const k of [-1, 1]) {
    s.ellipse(k * x + dx, y + dy, 1.1 * size, 1.35 * size, INK);
    s.ellipse(k * x + dx + .35 * size, y + dy - .5 * size, .4 * size, .45 * size, '#ffffff');
    if (FOCUS && brows) bend(s, k * (x + 1.3 * size), y - 2 * size, k * x, y - 2.6 * size, k * (x - 1.1 * size), y - 2.2 * size, '#4a3e36', .5 * size);
  }
}
function nose(s, x, y, w, col) {
  curve(s, ['M', x - w, y - .6, 'Q', x, y - 1.2, x + w, y - .6, 'Q', x + w * .7, y + .8, x, y + 1, 'Q', x - w * .7, y + .8, x - w, y - .6], col);
}
function smile(s, x, y, col) { bend(s, x, y, x - .5, y + 1.2, x - 1.6, y + 1, col, .5); bend(s, x, y, x + .5, y + 1.2, x + 1.6, y + 1, col, .5); }
// the team neckerchief: a band round the neck and a point hanging over the chest
function scarf(s, y, w = 4.8) {
  bend(s, -w, y - .4, 0, y + 2.2, w, y - .4, TEAM.cloth, 2.2);
  curve(s, ['M', -2.4, y + .9, 'Q', 0, y + 1.6, 2.4, y + .9, 'L', .2, y + 5], TEAM.cloth);
  s.line(-1.6, y + 1.3, 1.6, y + 1.3, TEAM.lit, .6);
  s.ellipse(w * .62, y + .4, 1, .9, TEAM.knot);
}
function arm(s, x0, y0, x1, y1, col, hand, w = 2.8) { s.line(x0, y0, x1, y1, col, w); s.ellipse(x1, y1, w * .62, w * .6, hand || col); }
const sway = (s, k = 2.6) => s.motion ? Math.sin((s.time || 0) * k) : 0;

// ---------- the crew ---------------------------------------------------------------------------------------------------
const C = {
  rabbit: {base: '#d9c09a', light: '#f5ecdb', dark: '#b39a76', pink: '#eeb2ae'},
  mole: {base: '#6e625c', light: '#8d817a', dark: '#544a45', pink: '#eaa4b0', hat: '#e2c26f', band: '#b9574d'},
  raccoon: {base: '#a7ada4', light: '#eef0ea', dark: '#5b615a', mask: '#454b46'},
  collie: {base: '#c99555', light: '#f7efdf', dark: '#8e6335'},
  hedgehog: {base: '#d8bd96', light: '#f1e2c6', spine: '#7e6a55', spineLit: '#9b8670'},
  squirrel: {base: '#cc8448', light: '#f4dfbf', dark: '#a9652f'},
  fox: {base: '#e08a4a', light: '#fbf1df', dark: '#4e3a32', shawl: '#d9677a', dots: '#f6d8de'},
  hamster: {base: '#e7c08d', light: '#fbf3e4', dark: '#c79a62', pink: '#f0b3a8', hat: '#e7cf7d', band: '#c9747c'},
  cat: {base: '#f3ead8', patch: '#e39b55', dark: '#6e6157', pink: '#eeaab0', shawl: '#7d9fd0', dots: '#e9eef8'},
  beaver: {base: '#a77a52', light: '#d9b58b', dark: '#6c4c33', tail: '#5e4636', apron: '#8b6a4c'},
  badger: {base: '#8d9089', light: '#f2f1ea', dark: '#3e423d', cap: '#5f7fa6'},
};

const WATER = {can: '#7fa6b8', lit: '#a9c8d4', dark: '#5f8597'};
const WOOD = {base: '#b98d5a', lit: '#d4ad78', dark: '#8a6640'};
const IRON = {base: '#9aa3a6', lit: '#d5dbdc'};

function rabbit(s, working) {
  const c = C.rabbit, t = working ? sway(s, 3) : 0;
  feet(s, c.light, c.dark, 3.6, 3.2);
  body(s, -17, 7, c.base, c.light);
  arm(s, -4.6, -15.4, -6.4, -10.4, c.base, c.light);
  scarf(s, -17.6, 4.4);
  // the long ears: the left one upright, the right one bent over at the tip
  curve(s, ['M', -4.2, -28.4, 'Q', -7.2, -38, -4.6, -44, 'Q', -2.2, -45, -1.8, -40, 'Q', -1.6, -33, -1.2, -29], c.base);
  curve(s, ['M', -3.7, -30, 'Q', -5.4, -37, -4, -41.6, 'Q', -2.8, -42, -2.6, -38.6, 'Q', -2.6, -33, -2.2, -30], c.pink);
  curve(s, ['M', 1.2, -29, 'Q', 2.6, -37, 5.6, -39.4, 'Q', 9.8, -40.4, 9.8, -37.2, 'Q', 9.6, -35.6, 8.2, -35.8, 'Q', 6.4, -36.2, 4.6, -35, 'Q', 3.8, -32, 4.2, -28.4], c.base);
  curve(s, ['M', 2.4, -30.2, 'Q', 3.6, -36, 5.8, -37.8, 'Q', 7.6, -38.4, 7.6, -37.2, 'Q', 5.4, -36, 3.6, -30], c.pink);
  s.ellipse(0, -23.6, 6.6, 6.2, c.base);                                                         // head
  s.ellipse(-2.6, -20.6, 2.8, 2.2, c.light); s.ellipse(2.6, -20.6, 2.8, 2.2, c.light);           // cheeks
  eyes(s, 2.8, -24.6);
  P(s, [[-1, -22.6], [1, -22.6], [0, -21.3]], '#d98b8f');                                        // nose
  s.poly([{x: -.9, y: -20.6}, {x: .9, y: -20.6}, {x: .9, y: -18.9}, {x: -.9, y: -18.9}], '#ffffff');   // teeth
  s.line(0, -20.6, 0, -19, '#e0d6c6', .35);
  // the watering can in the right paw; while working it tips spout-down and the water falls straight to the ground
  const tx = working ? 9.4 : 8.4, ty = working ? -9.6 : -9.6, a = working ? 1.15 + t * .06 : 0;
  const at = (x, y) => [tx + x * Math.cos(a) - y * Math.sin(a), ty + x * Math.sin(a) + y * Math.cos(a)];
  const c2 = s.c; c2.save(); c2.translate(tx, ty); c2.rotate(a);
  s.poly([{x: -3.6, y: -3.4}, {x: 3.4, y: -3.4}, {x: 3, y: 3.2}, {x: -3.2, y: 3.2}], WATER.can);
  s.line(-3.2, -2.6, -3.2, 2.6, WATER.lit, .9);
  bend(s, -2.4, -3.4, 0, -7, 2.4, -3.4, WATER.dark, .9);                                         // handle
  s.line(3.2, 1.6, 7.4, -2.6, WATER.can, 1.4); s.ellipse(7.6, -2.8, 1.2, .9, WATER.dark);       // spout and rose
  c2.restore();
  if (working) {
    const [rx, ry] = at(7.9, -2.4), fall = s.motion ? ((s.time || 0) * 6) % 1 : .5;
    for (const [dx, d, r] of [[-.8, .6, .7], [.4, 2.6, .62], [-.2, 4.6, .55], [.9, 1.8, .5]]) {
      const x = rx + dx, y = ry + 1.6 + (d + fall * 2) % 6;
      curve(s, ['M', x, y - r * 2.2, 'Q', x + r * 1.3, y, x, y + r, 'Q', x - r * 1.3, y, x, y - r * 2.2], '#8ec6e0');
    }
  }
  const [hx, hy] = working ? at(-3, -3) : [6.8, -10.6];                                         // the paw on the can's back rim
  arm(s, 4.6, -15.4, hx, hy, c.base, c.light);
}

function mole(s, working) {
  const c = C.mole, t = working ? sway(s, 4) : 0;
  feet(s, c.pink, '#c9808d', 3.2, 3.6);
  body(s, -16.4, 8, c.base, c.light);
  if (!working) { arm(s, -5.4, -14.6, -8.4, -9, c.base, c.pink, 3.2); s.ellipse(-8.6, -8.6, 2.4, 2, c.pink); }   // big digging paw
  scarf(s, -16.8, 5);
  s.ellipse(0, -23, 6.8, 6.2, c.base);                                                           // head
  curve(s, ['M', -2.8, -23, 'Q', 0, -24.2, 2.8, -23, 'Q', 2, -19.6, 0, -19, 'Q', -2, -19.6, -2.8, -23], c.light);   // velvet snout
  curve(s, ['M', -1.7, -19.9, 'Q', 0, -20.6, 1.7, -19.9, 'Q', 1.4, -18, 0, -17.8, 'Q', -1.4, -18, -1.7, -19.9], c.pink);   // pink nose tip
  s.ellipse(-.6, -18.9, .35, .4, '#b0606e'); s.ellipse(.6, -18.9, .35, .4, '#b0606e');
  for (const k of [-1, 1]) s.ellipse(k * 2.6, -24.6, .7, .55, INK);                              // tiny eyes
  for (const k of [-1, 1]) for (const d of [-.6, .6]) s.line(k * 2.2, -19.6 + d, k * 5.2, -20.2 + d * 1.8, '#d8ccc4', .35);   // whiskers
  // straw hat with a red band
  s.ellipse(0, -28.2, 9.4, 2.2, c.hat);
  curve(s, ['M', -5, -28.6, 'Q', -5, -33.8, 0, -34, 'Q', 5, -33.8, 5, -28.6], c.hat);
  s.line(-5, -29.6, 5, -29.6, c.band, 1.3);
  bend(s, -8.4, -28.2, 0, -27, 8.4, -28.2, '#c9a957', .5);
  // a bunch of carrots: in the right paw at rest, pulled up and held at the chest in both paws at work
  if (working) { s.ellipse(9.6, -.8, 3.6, 1.4, '#8a6a4a'); s.ellipse(8.6, -1.6, 1.6, .9, '#a1805c'); s.ellipse(12.4, -2.6, .7, .6, '#8a6a4a'); s.ellipse(13.4, -4.2, .5, .45, '#8a6a4a'); }
  const x0 = working ? 1.6 : 8.6, y = working ? -13 + t * .4 : -9.6;
  for (const [dx, a] of [[-1.2, -.2], [0, 0], [1.2, .2]]) {
    const c2 = s.c; c2.save(); c2.translate(x0 + dx, y); c2.rotate(a);
    curve(s, ['M', -.9, 0, 'Q', 0, 6.4, .2, 6.6, 'Q', .4, 6.4, .9, 0], '#e8873e');
    s.line(0, 0, -.8, -2.6, '#6f9a64', .8); s.line(0, 0, .8, -2.8, '#7fae6a', .8);
    c2.restore();
  }
  if (working) for (const k of [-1, 1]) { arm(s, k * 5.4, -14.6, x0 + k * 2.4, y + 1.4, c.base, c.pink, 3.2); s.ellipse(x0 + k * 2.4, y + 1.6, 2.2, 1.8, c.pink); }
  else arm(s, 5.4, -14.6, 8.4, y + 1, c.base, c.pink, 3.2);
}

// a striped tail between two quadratic edges (root first), split into n bands of alternating colour
function ringedTail(s, outer, inner, n, col, ring) {
  const q = ([a, b, c], u) => [(1 - u) ** 2 * a[0] + 2 * u * (1 - u) * b[0] + u * u * c[0], (1 - u) ** 2 * a[1] + 2 * u * (1 - u) * b[1] + u * u * c[1]];
  for (let i = 0; i < n; i++) {
    const us = [0, 1, 2, 3, 4].map(k => (i + k / 4) / n), pts = [];
    for (const u of us) pts.push(q(outer, u));
    for (const u of us.reverse()) pts.push(q(inner, u));
    P(s, pts, i % 2 ? ring : col);
  }
}

function raccoon(s, working) {
  const c = C.raccoon, t = working ? sway(s, 3.4) : 0;
  // a ringed tail curling up behind the left hip: one tapering shape cut into bands that follow its curve, the tip dark
  ringedTail(s, [[-4.2, -3.4], [-15.4, -4], [-12.6, -18.8]], [[-4.4, -7.8], [-10.2, -7.8], [-10.2, -18.4]], 6, c.base, c.mask);
  s.ellipse(-11.4, -18.6, 1.25, 1.2, c.mask);                                                    // the rounded dark tip
  feet(s, c.dark, '#3c403b', 3, 3.6);
  body(s, -17, 7.4, c.base, c.light);
  scarf(s, -17.6, 4.6);
  for (const k of [-1, 1]) { s.ellipse(k * 5, -29, 2.4, 2.6, c.base); s.ellipse(k * 5, -29, 1.2, 1.4, c.light); }
  s.ellipse(0, -24, 7.2, 6.2, c.base);
  s.ellipse(0, -20.8, 4.6, 3, c.light);                                                          // light muzzle
  curve(s, ['M', -7, -25.8, 'Q', -3.6, -28.4, 0, -25.6, 'Q', 3.6, -28.4, 7, -25.8, 'Q', 5.4, -21.6, 0, -23.8, 'Q', -5.4, -21.6, -7, -25.8], c.mask);   // the mask
  eyes(s, 3, -25.2);
  nose(s, 0, -21.6, 1.4, INK); smile(s, 0, -20.6, c.dark);
  // a crate of finished goods: on the ground by his side at rest, carried at the chest at work
  const [x, y] = working ? [0, -9.6 + t * .5] : [11, -3.6];
  s.poly([{x: x - 6, y: y - 3.4}, {x: x + 6, y: y - 3.4}, {x: x + 5.6, y: y + 4}, {x: x - 5.6, y: y + 4}], WOOD.base);
  s.line(x - 5.8, y - .2, x + 5.8, y - .2, WOOD.dark, .6); s.line(x - 5.7, y + 2, x + 5.7, y + 2, WOOD.dark, .6);
  s.ellipse(x - 2.4, y - 3.6, 2, 1.4, '#e7c56c'); s.ellipse(x + 1.6, y - 3.8, 2.2, 1.5, '#d98a6a');      // goods on top
  if (working) for (const k of [-1, 1]) arm(s, k * 5, -15.4, k * 6.2, y - .6, c.base, c.dark, 2.6);
  else { arm(s, -5, -15.4, -6.6, -9.6, c.base, c.dark, 2.6); arm(s, 5, -15.4, 7, -9.6, c.base, c.dark, 2.6); }
}

function collie(s, working) {
  const c = C.collie, t = working ? sway(s, 2.4) : 0;
  const crook = () => {
    s.line(0, -1, 0, -30, WOOD.dark, 1.5);
    bend(s, 0, -30, .4, -35.6, 3.6, -34.6, WOOD.dark, 1.5); bend(s, 3.6, -34.6, 5.4, -33.4, 4.2, -31.8, WOOD.dark, 1.5);
  };
  const c2 = s.c;
  if (!working) { c2.save(); c2.translate(8.6, 0); crook(); c2.restore(); }                       // upright at his side
  feet(s, c.light, c.dark, 3, 3.6);
  // fluffy tail to the left, a white tip
  tippedTail(s, [[-4, -4], [-12.6, -3.4], [-12.2, -11.6], [-10.8, -15.4], [-8.6, -12], [-8.6, -6.8], [-3.6, -6.6]], c.base, c.light, .8, .25);
  body(s, -17, 7, c.base);
  curve(s, ['M', -4.2, -16.8, 'Q', -5.8, -12, -2.6, -6, 'Q', 0, -4.4, 2.6, -6, 'Q', 5.8, -12, 4.2, -16.8], c.light);   // the white ruff, inside the body
  for (let k = 0; k < 4; k++) s.line(-2.4 + k * 1.6, -12 + (k % 2), -2 + k * 1.6, -9.6 + (k % 2), '#e7dcc6', .5);
  if (!working) arm(s, -4.8, -15.6, -6.8, -9.6, c.base, c.light);
  scarf(s, -18.2, 4.6);
  // half-pricked ears with folded tips
  for (const k of [-1, 1]) {
    curve(s, ['M', k * 2, -29, 'Q', k * 5.4, -35.8, k * 7.6, -32.4, 'Q', k * 8, -28.4, k * 6.2, -26.2], c.dark);
    curve(s, ['M', k * 5.2, -33.6, 'Q', k * 7.4, -34, k * 8.6, -31, 'Q', k * 7.2, -31.4, k * 6.4, -30.6], c.base);
  }
  s.ellipse(0, -24.6, 6.4, 6, c.base);
  curve(s, ['M', -1, -30.4, 'Q', 0, -31, 1, -30.4, 'L', 2, -22, 'L', -2, -22], c.light);         // white blaze
  curve(s, ['M', -3.2, -22.6, 'Q', 0, -23.6, 3.2, -22.6, 'Q', 3.4, -18.8, 0, -18, 'Q', -3.4, -18.8, -3.2, -22.6], c.light);   // long muzzle
  eyes(s, 2.8, -25.4);
  nose(s, 0, -21.8, 1.4, INK);
  if (working) {
    // herding: the crook held across the body in both paws, a bark
    s.ellipse(0, -19.4, 1.5, 1.2, '#5a3a30'); s.ellipse(0, -18.8, .9, .6, '#e48c8f');
    c2.save(); c2.translate(-8, -2); c2.rotate(.62 + t * .05); crook(); c2.restore();
    arm(s, -4.8, -15.6, -3.2, -9.4, c.base, c.light); arm(s, 4.8, -15.6, 3.4, -13.6, c.base, c.light);
  } else { smile(s, 0, -20.6, c.dark); arm(s, 4.8, -15.6, 8.6, -14, c.base, c.light); }
}

function hedgehog(s, working) {
  const c = C.hedgehog, t = working ? sway(s, 2.8) : 0;
  // the spiny coat behind the body, a mushroom stuck on the spines
  const spikes = [[-8, -4], [-11, -9], [-9.4, -12], [-12, -17], [-9.6, -18.4], [-11, -24], [-7.6, -23.4], [-7.8, -30],
    [-4, -27.6], [-2, -33], [1.4, -28.4], [4.8, -32.4], [5.6, -27], [9.6, -28.6], [8.4, -23], [11.6, -21], [9, -16.4], [11.4, -12],
    [8.6, -9.6], [10, -5], [7.4, -4]];
  P(s, spikes, c.spine);
  for (let k = 1; k < spikes.length - 1; k += 2) s.line(spikes[k][0] * .55, spikes[k][1] * .8 - 3, spikes[k][0] * .9, spikes[k][1] * .96, c.spineLit, .7);
  s.line(-6.4, -26.8, -6.6, -30, '#f1e2c6', 1.4);                                               // a fly agaric stuck on the spines
  curve(s, ['M', -9.6, -29.6, 'Q', -6.6, -35, -3.6, -29.6, 'Q', -6.6, -30.4, -9.6, -29.6], '#d9534c');
  s.ellipse(-7.9, -30.6, .55, .45, '#ffffff'); s.ellipse(-5.4, -30.7, .5, .4, '#ffffff'); s.ellipse(-6.6, -31.7, .45, .35, '#ffffff');   // dots inside the cap
  feet(s, '#8b7961', '#6c5c49', 3, 3.6);
  body(s, -17, 6.8, c.base, c.light);
  scarf(s, -17.6, 4.4);
  s.ellipse(0, -23.6, 6, 5.6, c.base);
  curve(s, ['M', -2.6, -22.4, 'Q', 0, -23.6, 2.6, -22.4, 'Q', 1.6, -18.4, 0, -18, 'Q', -1.6, -18.4, -2.6, -22.4], c.light);   // pointed snout
  s.ellipse(0, -18.4, 1.2, 1, INK);
  eyes(s, 2.6, -24.6, .9);
  for (const k of [-1, 1]) s.ellipse(k * 4.2, -21.8, 1.3, .8, '#efb3a6');                         // rosy cheeks
  const basket = (x, y, full) => {
    curve(s, ['M', x - 3.6, y - 2, 'L', x + 3.6, y - 2, 'Q', x + 3.4, y + 4, x, y + 4.4, 'Q', x - 3.4, y + 4, x - 3.6, y - 2], WOOD.base);
    bend(s, x - 3.4, y - 2, x, y - 8, x + 3.4, y - 2, WOOD.dark, .8);
    s.ellipse(x - 1.6, y - 2.6, 1.8, 1.2, '#b0703f'); s.ellipse(x + 1.4, y - 2.8, 1.9, 1.2, '#c9884f');
    if (full) { s.ellipse(x, y - 4.2, 2, 1.3, '#d9534c'); s.ellipse(x - .6, y - 4.6, .4, .3, '#ffffff'); s.line(x, y - 4, x, y - 2.6, '#f1e2c6', .9); }
  };
  if (working) {
    // on the trail: the stick planted ahead at a slant, the basket on the other arm
    basket(-8.4, -8.4 + t * .4, true);
    arm(s, -4.6, -15.6, -8, -10.6 + t * .4, c.base, c.base);
    s.line(13.6, -.6, 6.6, -16.6, WOOD.dark, 1.3);
    arm(s, 4.6, -15.6, 8, -13.4, c.base, c.base);
  } else {
    s.line(-8.6, -1, -8, -19, WOOD.dark, 1.3); arm(s, -4.6, -15.6, -8.2, -12, c.base, c.base);
    basket(8, -9, false);
    arm(s, 4.6, -15.6, 6.4, -10.2, c.base, c.base);
  }
}

function squirrel(s, working) {
  const c = C.squirrel, t = working ? sway(s, 3.2) : 0;
  // the big bushy tail rises behind and its tip curls outward, away from the ears; a lighter stripe follows it
  curve(s, ['M', -3, -4, 'Q', -15.4, -4, -14.4, -18, 'Q', -13.8, -27, -16.4, -32.6, 'Q', -17.8, -36.6, -14.4, -36.8,
    'Q', -10.6, -36.2, -10.2, -30, 'Q', -9.6, -25, -9.4, -18.6, 'Q', -9, -9.6, -1.6, -7.6], c.dark);
  curve(s, ['M', -12.1, -12.4, 'Q', -12.7, -24, -14.6, -32.4, 'Q', -15, -34.8, -13.6, -34.6, 'Q', -11.8, -33, -11.8, -27, 'Q', -11.5, -20, -12.1, -12.4], c.base);   // tapers at both ends
  feet(s, c.dark, '#80491f', 2.8, 3.4);
  body(s, -16.6, 6.6, c.base, c.light);
  scarf(s, -17.2, 4.2);
  for (const k of [-1, 1]) {                                                                     // solid ears, their roots inside the head
    curve(s, ['M', k * 1, -27.4, 'Q', k * 1.8, -33.6, k * 5.2, -36.2, 'Q', k * 7, -31.6, k * 4.4, -27], c.base);
    curve(s, ['M', k * 2.4, -28.8, 'Q', k * 3, -32.8, k * 4.9, -34.2, 'Q', k * 5.6, -31.2, k * 4, -28.6], c.light);
    curve(s, ['M', k * 4.1, -35, 'Q', k * 4.3, -38.6, k * 6.2, -40.8, 'Q', k * 6.9, -37.6, k * 5.8, -35, 'Q', k * 5, -34.5, k * 4.1, -35], c.dark);   // ear tufts, rooted inside the ear tips
  }
  s.ellipse(0, -23.4, 6, 5.6, c.base);
  s.ellipse(-2.3, -20.6, 2.6, 2.1, c.light); s.ellipse(2.3, -20.6, 2.6, 2.1, c.light);
  eyes(s, 2.5, -24.4, 1.05);
  nose(s, 0, -21.8, 1, INK); smile(s, 0, -21, c.dark);
  if (working) {
    // back from the woods with a basket of berries, carried at the chest
    const y = -8.6 + t * .4;
    curve(s, ['M', -4.4, y - 2, 'L', 4.4, y - 2, 'Q', 4.2, y + 4, 0, y + 4.4, 'Q', -4.2, y + 4, -4.4, y - 2], WOOD.base);
    for (const x of [-2.2, 0, 2.2]) s.line(x, y - 1.6, x * .9, y + 3.8, WOOD.dark, .45);
    for (const [x, dy, col] of [[-2.6, 0, '#7a4a8c'], [-.8, -.6, '#c43c4c'], [1, 0, '#7a4a8c'], [2.8, -.2, '#c43c4c'], [0, -1.6, '#c43c4c'], [-1.8, -1.4, '#7a4a8c']])
      s.ellipse(x, y - 2.4 + dy, .95, .95, col);
    s.ellipse(1.8, y - 3.6, 1.4, .6, '#6f9a64');
    for (const k of [-1, 1]) arm(s, k * 4.4, -15.4, k * 4.6, y - 1.6, c.base, c.light, 2.4);
    return;
  }
  // an acorn held in both paws
  const y = -9.6;
  s.ellipse(0, y, 2.2, 2.4, '#c08a4a'); s.ellipse(0, y - 1.9, 2.5, 1.2, '#6e4a2c'); s.line(0, y - 3, .4, y - 3.9, '#6e4a2c', .6);
  s.ellipse(-.7, y + .4, .6, .9, '#c9925a');
  for (const k of [-1, 1]) arm(s, k * 4.4, -15.4, k * 2.2, y + 1, c.base, c.light, 2.4);
}

// the fox's forearm is dark like her legs, so the paw belongs to a sleeve and is no loose dark dot
function foxArm(s, x0, y0, x1, y1, c) {
  s.line(x0, y0, x1, y1, c.base, 2.8);
  const mx = x0 + (x1 - x0) * .5, my = y0 + (y1 - y0) * .5;
  s.line(mx, my, x1, y1, c.dark, 2.6); s.ellipse(x1, y1, 1.7, 1.65, c.dark);
}

function fox(s, working) {
  const c = C.fox, t = working ? sway(s, 3) : 0;
  tippedTail(s, [[-3.6, -4], [-14.4, -3], [-12.6, -14], [-10.4, -18.4], [-8, -15], [-9.4, -8], [-3, -7.4]], c.base, c.light);   // brush, white tip
  feet(s, c.dark, '#2e2420', 2.8, 3.4);
  body(s, -17, 6.8, c.base, c.light);
  if (!working) foxArm(s, -4.6, -15.4, -6.6, -9.6, c);
  scarf(s, -17.6, 4.4);
  for (const k of [-1, 1]) {
    P(s, [[k * 2, -28.6], [k * 6.8, -37], [k * 6.4, -28.4]], c.base);                            // the ear roots hide under the headscarf
    P(s, [[k * 3.4, -29.4], [k * 6.1, -34.6], [k * 5.8, -29.4]], c.light);
    P(s, [[k * 5.8, -35.2], [k * 6.8, -37], [k * 7.1, -33.8]], c.dark);
  }
  s.ellipse(0, -24.2, 7, 6, c.base);
  curve(s, ['M', -7, -24.4, 'Q', -3, -23.6, 0, -18.4, 'Q', 3, -23.6, 7, -24.4, 'Q', 6.6, -19, 0, -17.6, 'Q', -6.6, -19, -7, -24.4], c.light);   // white cheeks
  eyes(s, 3, -25.4);
  nose(s, 0, -20.4, 1.2, INK);
  // a headscarf of the harvest girls, knotted under the chin
  curve(s, ['M', -6.8, -25, 'Q', -7.6, -32.8, 0, -32.9, 'Q', 7.6, -32.8, 6.8, -25, 'Q', 6.2, -24.5, 5.8, -25.4,
    'Q', 3.8, -29.4, 0, -29.6, 'Q', -3.8, -29.4, -5.8, -25.4, 'Q', -6.2, -24.5, -6.8, -25], c.shawl);              // ends round at the head's edge
  for (const [x, y] of [[-3.6, -30.4], [0, -31.6], [3.6, -30.4]]) s.ellipse(x, y, .6, .6, c.dots);
  // a basket of vegetables on the right arm; at work the left paw lays an apple into it
  const y = -8.4 + (working ? t * .5 : 0);
  curve(s, ['M', 4, y - 2, 'L', 12.4, y - 2, 'Q', 12, y + 4.6, 8.2, y + 5, 'Q', 4.4, y + 4.6, 4, y - 2], WOOD.base);
  for (const x of [5.6, 8.2, 10.8]) s.line(x, y - 1.6, x - .2, y + 4.2, WOOD.dark, .5);
  bend(s, 4.4, y - 2, 8.2, y - 9.4, 12, y - 2, WOOD.dark, .9);
  s.ellipse(6, y - 2.8, 2, 1.6, '#d9534c'); s.ellipse(9, y - 3, 1.9, 1.6, '#e8873e'); s.ellipse(11, y - 2.4, 1.5, 1.3, '#9cc26a');
  foxArm(s, 4.6, -15.4, 7.6, y - 4, c);
  if (working) {
    foxArm(s, -4.6, -15.4, 3.4, y - 4.4, c);
    s.ellipse(4.6, y - 5.8, 2.1, 2, '#d9534c'); s.line(4.8, y - 7.6, 5.4, y - 8.8, WOOD.dark, .6);
    s.ellipse(6, y - 8.4, .9, .45, '#7fae6a'); s.ellipse(3.9, y - 6.4, .5, .6, '#f29a8c');
  }
}

function hamster(s, working) {
  const c = C.hamster, t = working ? sway(s, 3.6) : 0;
  feet(s, c.pink, '#d18f86', 2.8, 3.6);
  body(s, -16, 8.4, c.base, c.light);                                                            // a round, chubby body
  s.ellipse(0, -23.4, 7.6, 6.6, c.base);
  s.ellipse(-4, -20.8, 3.6, 3, c.light); s.ellipse(4, -20.8, 3.6, 3, c.light);                    // stuffed cheeks
  eyes(s, 3, -25, 1, false);                                                                     // brows would peek from under the brim
  s.ellipse(0, -22.6, .9, .7, '#d98b8f'); smile(s, 0, -22, c.dark);
  scarf(s, -16.6, 5);
  // a straw hat and a sheaf of wheat; at work the sickle sweeps sideways low over the stubble
  s.ellipse(0, -28.6, 8.6, 2, c.hat);
  curve(s, ['M', -4.6, -29, 'Q', -4.4, -33.4, 0, -33.6, 'Q', 4.4, -33.4, 4.6, -29], c.hat);
  s.line(-4.6, -30, 4.6, -30, c.band, 1.2);
  for (let k = 0; k < 4; k++) { s.line(-7.6 + k * .7, -5, -9.4 + k * 1.2, -16.6, '#d9b45a', .7); s.ellipse(-9.4 + k * 1.2, -17.2, .8, 1.6, '#e7c56c'); }
  arm(s, -5.4, -13.6, -7.4, -9, c.base, c.pink);
  const hx = working ? 9.4 : 8, hy = working ? -9 : -10;
  if (working) for (const [x, y, a] of [[15.6, -6.4, .5], [17, -3.6, -.2], [14.6, -2, .9], [16.4, -8.6, 1.3]])
    s.line(x, y, x + Math.cos(a) * 2.4, y - Math.sin(a) * 2.4, '#d9b45a', .7);
  const c2 = s.c; c2.save(); c2.translate(hx, hy); c2.rotate(working ? 1.25 + t * .25 : 0);
  s.line(0, 0, 0, -5, WOOD.dark, 1.4);
  curve(s, ['M', 0, -5, 'Q', 6.6, -9.4, 7, -2.4, 'Q', 5, -6.2, .2, -4], IRON.base);
  bend(s, 1.4, -6, 5, -7.6, 6.4, -3.4, IRON.lit, .45);
  c2.restore();
  arm(s, 5.4, -13.6, hx, hy, c.base, c.pink);
}

function cat(s, working) {
  const c = C.cat, t = working ? sway(s, 2.6) : 0;
  curve(s, ['M', -4, -4, 'Q', -11.6, -4.4, -10.6, -12, 'Q', -10, -16.6, -7.4, -16.4, 'Q', -8.4, -11, -3.6, -7], c.patch);   // tail up
  feet(s, c.base, '#cbbda5', 2.8, 3.4);
  body(s, -17, 6.6, c.base);
  s.ellipse(-3.4, -8.4, 3, 3.6, c.patch);                                                       // a ginger patch
  scarf(s, -17.6, 4.4);
  for (const k of [-1, 1]) { P(s, [[k * 1.8, -28.6], [k * 4.8, -34.4], [k * 6.6, -26.6]], k < 0 ? c.patch : c.base); P(s, [[k * 3, -28.4], [k * 4.6, -32.2], [k * 5.6, -27.6]], c.pink); }
  s.ellipse(0, -24, 6.6, 5.8, c.base);
  curve(s, ['M', -6.4, -26, 'Q', -5.6, -30.2, -1.4, -29.6, 'Q', -2.6, -26.6, -1.4, -24.2, 'Q', -4.6, -23.4, -6.4, -26], c.patch);   // patch over one eye
  eyes(s, 2.6, -24.8);
  P(s, [[-.9, -22.4], [.9, -22.4], [0, -21.4]], '#d98b8f'); smile(s, 0, -21.4, '#a79788');
  for (const k of [-1, 1]) for (const d of [-.5, .6]) s.line(k * 2, -21.6 + d, k * 6.4, -22.2 + d * 2, '#c9bcaa', .35);
  // a headscarf and a milk pail; at work the other paw scatters grain low to the side
  curve(s, ['M', -6.1, -26, 'Q', -6.9, -31.6, 0, -31.7, 'Q', 6.9, -31.6, 6.1, -26, 'Q', 5.5, -25.6, 5.1, -26.5,
    'Q', 3.4, -29.4, 0, -29.6, 'Q', -3.4, -29.4, -5.1, -26.5, 'Q', -5.5, -25.6, -6.1, -26], c.shawl);              // ends round at the head's edge
  for (const [x, y] of [[-3.4, -29.6], [0, -30.6], [3.4, -29.6]]) s.ellipse(x, y, .55, .55, c.dots);
  if (working) {
    arm(s, -4.4, -15.6, -9.4, -12.2 + t * .4, c.base, c.base);
    for (const [x, y] of [[-11.4, -12.6], [-12.8, -11], [-13.6, -8.6], [-14.2, -6], [-12.4, -7.4], [-14.6, -3.2], [-13, -1.2]]) s.ellipse(x, y + t * .3, .5, .42, '#e7c56c');
  } else arm(s, -4.4, -15.6, -6.4, -9.8, c.base, c.base);
  const y = -3;                                                                                  // the pail hangs low from the paw
  s.poly([{x: 4.4, y: y - 4}, {x: 11, y: y - 4}, {x: 10.2, y: y + 3.4}, {x: 5.2, y: y + 3.4}], IRON.base);
  s.ellipse(7.7, y - 4, 3.3, 1.1, working ? '#e7c56c' : '#fbf8f0');                             // milk at rest, grain at work
  s.line(5, y - 3, 5.4, y + 2.6, IRON.lit, .8);
  bend(s, 4.6, y - 4, 7.7, y - 9, 10.8, y - 4, '#6f7a7e', .7);
  arm(s, 4.4, -15.6, 7.7, y - 6.8, c.base, c.base);                                              // the paw grips the handle's top
}

function beaver(s, working) {
  const c = C.beaver, t = working ? sway(s, 5) : 0;
  // the flat tail lies behind, cross-hatched
  curve(s, ['M', -3, -2.6, 'Q', -9, -1, -13, -4, 'Q', -14.4, -7.6, -10.6, -8.4, 'Q', -6.6, -7.4, -3, -5.4], c.tail);
  for (const k of [0, 1, 2]) s.line(-11.8 + k * 2.4, -7.4, -10.6 + k * 2.4, -3, '#4a372b', .4);
  feet(s, c.dark, '#4e3626', 3.2, 3.6);
  body(s, -17, 7.6, c.base);                                                                     // the apron covers the belly
  // a leather tool apron with a pocket
  s.poly([{x: -5.2, y: -14.6}, {x: 5.2, y: -14.6}, {x: 5.8, y: -3.6}, {x: -5.8, y: -3.6}], c.apron);
  s.poly([{x: -2.6, y: -9}, {x: 2.6, y: -9}, {x: 2.6, y: -5.6}, {x: -2.6, y: -5.6}], '#a5825f');
  s.line(-1.6, -10.6, -1.6, -8.4, IRON.base, .7); s.line(.8, -11, .8, -8.4, '#d4ad78', .9);
  scarf(s, -17.6, 4.8);
  for (const k of [-1, 1]) { s.ellipse(k * 5.4, -28.6, 1.8, 1.8, c.base); s.ellipse(k * 5.4, -28.6, .9, .9, c.dark); }
  s.ellipse(0, -23.8, 7, 6.2, c.base);
  s.ellipse(0, -20.8, 4.2, 2.8, c.light);
  eyes(s, 3, -25.2);
  nose(s, 0, -22.4, 1.4, INK);
  s.poly([{x: -1.3, y: -20.4}, {x: 1.3, y: -20.4}, {x: 1.3, y: -17.6}, {x: -1.3, y: -17.6}], '#f2e2b8');   // the big teeth
  s.line(0, -20.4, 0, -17.8, '#d4c08e', .4);
  arm(s, -5.2, -15.2, -7.2, -9.4, c.base, c.dark);
  // the hammer: hanging at rest; at work it knocks a nail into a board on a trestle at his side, the paw at chest height
  if (working) {
    s.line(9.4, -.4, 10.2, -7.6, WOOD.dark, 1.2); s.line(16.4, -.4, 15.6, -7.6, WOOD.dark, 1.2);
    s.poly([{x: 7.6, y: -9}, {x: 18, y: -9}, {x: 18, y: -7.2}, {x: 7.6, y: -7.2}], WOOD.lit);
    s.line(13, -10.8, 13, -9, IRON.base, .7);
  }
  const hx = working ? 8.6 : 7.4, hy = working ? -12.4 : -11;
  const c2 = s.c; c2.save(); c2.translate(hx, hy); c2.rotate(working ? .5 + t * .45 : 2.7);
  s.line(0, 0, 0, -7.4, WOOD.base, 1.3);
  s.poly([{x: -2.4, y: -9.6}, {x: 2.6, y: -9.6}, {x: 2.6, y: -7.2}, {x: -2.4, y: -7.2}], IRON.base);
  s.line(-2.2, -9.2, 2.4, -9.2, IRON.lit, .5);
  c2.restore();
  arm(s, 5.2, -15.2, hx, hy, c.base, c.dark);
}

function badger(s, working) {
  const c = C.badger, t = working ? sway(s, 4.4) : 0;
  if (working) {
    // a pipe with a valve beside him; the wrench turns its bolt and a spark flies
    s.poly([{x: 12.4, y: 0}, {x: 14.6, y: 0}, {x: 14.6, y: -17}, {x: 12.4, y: -17}], '#8c979b');
    s.line(12.9, -.4, 12.9, -16.6, '#b9c3c6', .6);
    P(s, [[13.5, -13.6], [15.2, -12.8], [15.2, -11], [13.5, -10.2], [11.8, -11], [11.8, -12.8]], '#6f787b');
    s.ellipse(13.5, -11.9, .7, .7, '#4f5658');
    for (const [dx, dy] of [[0, -2.6], [2.2, -1.4], [-1.4, -2.2]]) s.line(15.6, -14, 15.6 + dx, -14 + dy, '#f6d26a', .6);
  }
  feet(s, c.dark, '#272a26', 3.2, 3.6);
  body(s, -17, 8, c.base, '#a9aca4');
  for (const y of [-11.6, -8]) s.ellipse(0, y, .6, .6, c.dark);                                // shirt buttons
  scarf(s, -17.6, 5);
  s.ellipse(0, -24, 6.6, 6, '#c9cbc4');                                                         // grey cheeks
  curve(s, ['M', -2.4, -30.4, 'Q', 0, -31.4, 2.4, -30.4, 'L', 1.4, -20.6, 'Q', 0, -19.6, -1.4, -20.6], c.light);   // white middle stripe
  for (const k of [-1, 1]) curve(s, ['M', k * 2.4, -30.4, 'Q', k * 5.6, -30.2, k * 5.6, -25.6, 'Q', k * 4.6, -22.6, k * 1.9, -20.6,
    'L', k * 1.4, -20.6, 'Q', k * 2, -26, k * 2.4, -30.4], c.dark);                             // the black stripes through the eyes
  curve(s, ['M', -2.2, -21.6, 'Q', 0, -22.4, 2.2, -21.6, 'Q', 1.8, -18.4, 0, -18, 'Q', -1.8, -18.4, -2.2, -21.6], c.light);   // pointed muzzle
  const lx = working ? .4 : 0;
  for (const k of [-1, 1]) {
    s.ellipse(k * 3.6, -25, 1.25, 1.4, '#ffffff'); s.ellipse(k * 3.6 + lx, -25, .85, 1.05, INK);
    s.ellipse(k * 3.6 + lx + .3, -25.4, .3, .32, '#ffffff');
  }
  nose(s, 0, -18.8, 1.1, INK);
  // a flat cap
  curve(s, ['M', -6.2, -27.8, 'Q', -6, -32.6, 0, -32.8, 'Q', 6, -32.6, 6.6, -27.8], c.cap);
  curve(s, ['M', 1, -28.4, 'Q', 6, -29.4, 8.8, -27.6, 'Q', 6, -27, 1, -27.4], '#4c6c92');
  arm(s, -5.4, -15.2, -7.6, -9.6, c.dark, c.dark);
  const hx = working ? 7.8 : 7.6, hy = working ? -12 : -10.6;
  const c2 = s.c; c2.save(); c2.translate(hx, hy); c2.rotate(working ? 1.45 + t * .2 : .3);
  s.line(0, 2.6, 0, -6.4, IRON.base, 1.5);
  curve(s, ['M', -2, -6, 'Q', -2.4, -9.6, 0, -9.8, 'Q', 2.4, -9.6, 2, -6, 'L', .8, -6.4, 'L', .8, -8.6, 'L', -.8, -8.6, 'L', -.8, -6.4], IRON.base);
  s.line(-.5, 2, -.5, -5.4, IRON.lit, .45);
  c2.restore();
  arm(s, 5.4, -15.2, hx, hy, c.dark, c.dark);
}

export const CREW_ART = {rabbit_gardener: rabbit, mole_gardener: mole, raccoon, shepherd: collie, hedgehog, squirrel,
  fox_picker: fox, hamster_reaper: hamster, cat_keeper: cat, beaver_artisan: beaver, badger_artisan: badger,
  beaver_artisan_2: beaver, badger_artisan_2: badger};

// One crew member at the local origin; false when the id has no drawing here (the caller keeps its own).
export function crewFigure(s, id, working = false) {
  const draw = CREW_ART[id];
  if (!draw) return false;
  FOCUS = working;
  try { draw(s, working); } finally { FOCUS = false; }
  return true;
}
