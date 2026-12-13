// «Лавка Филиныча» (docs/tasks/FARM_GOLDEN_FEATHERS.md, stage 2): the first things sold for golden feathers, drawn for
// the owner's review before anything is wired. Preview: python scripts/art/village/preview_feather_shop.py
//
// Филиныч's outfits are OVERLAYS, like the New Year winter clothes (winter_residents.js): one drawing in the resident's
// viewBox (-18 -50 36 54, feet at 0,0) laid over the approved figure (VILLAGE_RESIDENT_FIGURES in app.js), and one in
// the hint avatar's viewBox (0 0 40 40, icons.svg #avatar_filinych). Only SvgCtx-safe calls (ellipse, poly, line,
// quadratic and bezier curves, translate, scale), so both become SVG. They differ from his winter clothes (red beanie,
// green scarf), so a bought outfit never repeats the festival one.
// The residents' statues stand on Филиныч's statue pedestal (owl_statue_art.js) and are cast in its bronze.
// The golden decor is the farm's own fountain (scene_expansion.js dc_fountain) and peacock (scene_expansion.js, helper
// figure) cast in the statue's gold, with a slow glint driven by s.time.
import {METAL, pedestal, slab} from '/static/owl_statue_art.js';

const P = (s, pts, fill) => s.poly(pts.map(([x, y]) => ({x, y})), fill);
function curve(s, d, fill) {                     // d: ['M', x, y, 'Q', cx, cy, x, y, 'L', x, y, ...], closed and filled
  const c = s.c; c.beginPath();
  for (let i = 0; i < d.length;) {
    const op = d[i++];
    if (op === 'M') c.moveTo(d[i++], d[i++]);
    else if (op === 'L') c.lineTo(d[i++], d[i++]);
    else if (op === 'Q') c.quadraticCurveTo(d[i++], d[i++], d[i++], d[i++]);
  }
  c.closePath(); c.fillStyle = fill; c.fill();
}
function bend(s, x0, y0, cx, cy, x1, y1, color, width) {   // a curved stroke
  const c = s.c; c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(cx, cy, x1, y1);
  c.strokeStyle = color; c.lineWidth = width; c.stroke();
}
function ring(s, x, y, r, color, width) {
  const c = s.c; c.beginPath(); c.ellipse(x, y, r, r, 0, 0, Math.PI * 2);
  c.strokeStyle = color; c.lineWidth = width; c.stroke();
}
function star(s, x, y, r, fill) {                // a four-pointed twinkle
  const k = r * .32;
  P(s, [[x, y - r], [x + k, y - k], [x + r, y], [x + k, y + k], [x, y + r], [x - k, y + k], [x - r, y], [x - k, y - k]], fill);
}

// The farm's fabrics (winter_residents.js F) and the trophies' gold.
const WOOL = {wool: '#e7c56c', shade: '#c9a54e', stripe: '#c9747c', fringe: '#d9b65a'};
const HAT = {crown: '#454a5c', lit: '#5e6478', brim: '#383c4b', band: '#c9747c'};
const STAR = {cone: '#4f6e95', lit: '#6585ad', brim: '#3f5a7c', gold: '#e7c56c'};
const GLASS = {rim: '#b88f2f', veil: '#ffffff3a', glint: '#ffffffd0'};
const FEATHER = ['#d8b360', '#fff2b8'];          // a golden feather: quill and its light vane

export const OUTFITS = ['scarf', 'glasses', 'top_hat', 'star_hat'];
export const OUTFIT_NAMES = {scarf: 'Вязаный шарф', glasses: 'Круглые очки', top_hat: 'Цилиндр с золотым пером',
  star_hat: 'Колпак звездочёта'};

// A golden feather tucked into a hat band: from the band (x, y) up and to the right.
function goldFeather(s, x, y, len, w) {
  const [gold, light] = FEATHER;
  curve(s, ['M', x, y, 'Q', x + len * .1, y - len * .62, x + len * .62, y - len, 'Q', x + len * .44, y - len * .4, x + w, y], gold);
  bend(s, x + w * .3, y - len * .1, x + len * .2, y - len * .55, x + len * .5, y - len * .86, light, w * .28);
}

// ---------- Филиныч in the village (resident viewBox -18 -50 36 54) ----------------------------------------------------
// Geometry of host-residents.js filinych: head (0.3,-24.9) 8.2x7.4, ear tufts to (-7.6,-33.8) and (7.7,-33.2),
// eye discs (-3,-25.2) and (4.1,-25.2), pupils (-2.2,-25.2) and (4.7,-25.2), beak tip (2.2,-18.7), body (0,-12) 8.4x10.7.
export const FIGURE = {
  scarf(s) {
    // the far tail first, then the wrap under the beak, the knot and the near tail with its fringe
    P(s, [[5.8, -15.8], [8.6, -15.4], [10.4, -8.4], [7.8, -8]], WOOL.shade);
    for (let k = 0; k < 4; k++) s.line(8 + k * .7, -8.1, 8.2 + k * .7, -6.9, WOOL.fringe, .5);
    curve(s, ['M', -8.1, -18.6, 'Q', .3, -16.2, 8.7, -18.6, 'L', 9.1, -14.8, 'Q', .3, -12.2, -8.5, -14.8], WOOL.wool);
    bend(s, -8.3, -16.6, .3, -14.1, 8.9, -16.6, WOOL.stripe, .9);
    for (const x of [-6, -3, 0, 3, 6]) s.line(x, -17.2 + Math.abs(x) * .1, x + .3, -15.1 + Math.abs(x) * .1, WOOL.shade, .45);
    s.ellipse(4.9, -15.2, 2.1, 1.7, WOOL.shade);
    P(s, [[3.1, -15.4], [6.3, -15.6], [7.3, -5.8], [4.1, -5.4]], WOOL.wool);
    for (const t of [.38, .72]) s.line(3.4 + t * 1, -15.5 + t * 9.9, 6.6 + t * 1, -15.7 + t * 9.9, WOOL.stripe, .9);
    for (let k = 0; k < 5; k++) s.line(4.3 + k * .72, -5.5, 4.5 + k * .72, -4, WOOL.fringe, .5);
  },
  glasses(s) {
    for (const [x, y] of [[-2.2, -25.2], [4.7, -25.2]]) s.ellipse(x, y, 3.1, 3.1, GLASS.veil);
    ring(s, -2.2, -25.2, 3.1, GLASS.rim, .75); ring(s, 4.7, -25.2, 3.1, GLASS.rim, .75);
    bend(s, .9, -25.6, 1.25, -26.7, 1.6, -25.6, GLASS.rim, .7);                     // the bridge
    s.line(-5.3, -25.5, -7.8, -26.4, GLASS.rim, .6); s.line(7.8, -25.5, 8.4, -26.2, GLASS.rim, .6);
    for (const x of [-2.2, 4.7]) s.line(x - 2, -26.4, x - 1, -27.4, GLASS.glint, .55);   // light from the upper left
  },
  top_hat(s) {
    s.ellipse(.3, -31.3, 6.9, 1.7, HAT.brim);
    P(s, [[-3.9, -31.5], [4.5, -31.5], [4.9, -41], [-4.3, -41]], HAT.crown);
    P(s, [[-3.9, -31.5], [-2.2, -31.5], [-2.5, -41], [-4.3, -41]], HAT.lit);        // lit left side
    s.ellipse(.3, -41, 4.6, 1.15, HAT.lit);
    P(s, [[-4, -34], [4.6, -34], [4.55, -32.1], [-3.95, -32.1]], HAT.band);
    goldFeather(s, 3.4, -33.2, 8.4, 1.8);
  },
  star_hat(s) {
    s.ellipse(.3, -31.2, 7.6, 2, STAR.brim);
    curve(s, ['M', -5.3, -31.6, 'Q', -2.6, -40.4, 4.4, -46.4, 'Q', 3.4, -38.8, 6.1, -31.6], STAR.cone);
    curve(s, ['M', -5.3, -31.6, 'Q', -2.6, -40.4, 4.4, -46.4, 'Q', -.6, -39.8, -2.4, -31.6], STAR.lit);
    s.ellipse(4.5, -46.4, 1.3, 1.3, STAR.gold);                                      // a bead on the tip
    star(s, -.8, -35.4, 1.5, STAR.gold); star(s, 3, -38.6, 1.1, STAR.gold); star(s, 2.6, -33.4, .9, STAR.gold);
    star(s, 2.4, -42.4, .8, STAR.gold);
  },
};

// ---------- Филиныч in the hint bubble (icons.svg #avatar_filinych, viewBox 0 0 40 40) --------------------------------
// The avatar: plate r19 at (20,20), head top y 11 between x 15..25, tufts to (8,7) and (32,7), eye discs (14,19) and
// (26,19) r7, pupils r3.4, beak (18..22, 23..28), chest ellipse (20,26) 11x9.
export const AVATAR = {
  scarf(s) {
    curve(s, ['M', 7.2, 29.6, 'Q', 20, 35.6, 32.8, 29.6, 'L', 33.4, 33.6, 'Q', 20, 40, 6.6, 33.6], WOOL.wool);
    bend(s, 6.9, 31.7, 20, 37.9, 33.1, 31.7, WOOL.stripe, 1.2);
    for (const x of [11, 15.5, 20, 24.5, 29]) s.line(x, 31.2 + (20 - Math.abs(x - 20)) * .08, x + .3, 34 + (20 - Math.abs(x - 20)) * .08, WOOL.shade, .6);
    P(s, [[24.6, 33.6], [29.4, 32.8], [30.6, 39.4], [25.8, 40]], WOOL.wool);          // the tail hanging from the knot
    for (const t of [.42, .74]) P(s, [[24.6 + t * 1.2, 33.6 + t * 6.2], [29.4 + t * 1.2, 32.8 + t * 6.4], [29.5 + t * 1.2, 34 + t * 6.4], [24.7 + t * 1.2, 34.8 + t * 6.2]], WOOL.stripe);
    s.ellipse(27, 33.6, 2.6, 2.1, WOOL.shade);
  },
  glasses(s) {
    for (const x of [14, 26]) s.ellipse(x, 19, 5, 5, GLASS.veil);
    ring(s, 14, 19, 5, GLASS.rim, 1.3); ring(s, 26, 19, 5, GLASS.rim, 1.3);
    bend(s, 19, 18.4, 20, 16.8, 21, 18.4, GLASS.rim, 1.2);
    s.line(9, 18.4, 6.4, 17.2, GLASS.rim, 1.1); s.line(31, 18.4, 33.6, 17.2, GLASS.rim, 1.1);
    for (const x of [14, 26]) s.line(x - 3, 16.6, x - 1.6, 15.2, GLASS.glint, 1);
  },
  top_hat(s) {
    s.ellipse(20, 11.2, 9.6, 2.1, HAT.brim);
    P(s, [[14.4, 11], [25.6, 11], [26.2, 1.6], [13.8, 1.6]], HAT.crown);
    P(s, [[14.4, 11], [16.6, 11], [16.3, 1.6], [13.8, 1.6]], HAT.lit);
    s.ellipse(20, 1.6, 6.2, 1.3, HAT.lit);
    P(s, [[14.3, 7.8], [25.7, 7.8], [25.65, 10.4], [14.35, 10.4]], HAT.band);
    goldFeather(s, 24, 9, 9.4, 2.4);
  },
  star_hat(s) {
    s.ellipse(20, 11.4, 10.6, 2.5, STAR.brim);
    curve(s, ['M', 12.6, 11, 'Q', 16.6, 3.4, 28.6, 1.2, 'Q', 25.2, 5.8, 27.6, 11], STAR.cone);
    curve(s, ['M', 12.6, 11, 'Q', 16.6, 3.4, 28.6, 1.2, 'Q', 19.6, 5, 15.6, 11], STAR.lit);
    s.ellipse(28.8, 1.4, 1.6, 1.6, STAR.gold);
    star(s, 19.4, 8, 2, STAR.gold); star(s, 23.6, 5.2, 1.4, STAR.gold); star(s, 24.4, 9.2, 1.1, STAR.gold);
  },
};

// ---------- residents' statues (cast bronze on Филиныч's statue pedestal) ----------------------------------------------
const TOP = -22;                                  // the bronze statue's pedestal height

// Пёс Дружок sitting up, three-quarters to the right: the farm's shepherd helper (scene_expansion.js, watchdog) —
// round head, long floppy ears, a collar — as a sitting dog.
function dog(s, [base, light, dark, shine, pupil]) {
  s.line(-6.6, -2.2, -10.6, -3.2, dark, 2.4); s.line(-10.6, -3.2, -12, -7.4, dark, 2.2);        // tail along the plinth
  s.ellipse(-3.4, -5.4, 6.6, 5.2, base);                                                      // haunch
  s.ellipse(-4.6, -1, 3.4, 1.4, dark);                                                        // hind paw
  s.ellipse(1, -12.6, 6.4, 9.6, base);                                                        // upright body
  s.ellipse(2.6, -11.4, 3.4, 6.6, light);                                                     // chest
  s.line(.8, -8, .8, -1.4, base, 2.8); s.line(5, -8, 5, -1.4, base, 2.8);                     // front legs
  s.ellipse(1.4, -.9, 2.1, 1.1, light); s.ellipse(5.6, -.9, 2.1, 1.1, light);                 // paws
  s.line(-3, -18.2, 6.4, -17.6, dark, 1.7); s.ellipse(3.6, -16.2, 1.2, 1.2, shine);           // collar and its tag
  s.ellipse(2.4, -24.4, 7.2, 6.6, base);                                                      // head
  s.ellipse(7.4, -22, 3.8, 2.9, light);                                                       // muzzle
  s.ellipse(10.2, -22.8, 1.3, 1.05, pupil);                                                   // nose
  s.line(8.6, -20.4, 6.6, -19.8, dark, .7);                                                   // mouth
  s.ellipse(-3.6, -22.6, 2.5, 5.6, dark);                                                     // far ear
  s.ellipse(5.4, -27.8, 1.8, 3.2, dark);                                                      // near ear, lifted
  s.ellipse(1, -25.6, .95, 1.05, pupil); s.ellipse(5.2, -25.8, .85, 1, pupil);
  // cast metal: a shade down the right, light streaks on the left (as on Филиныч's statue)
  s.ellipse(6.4, -12, 1.4, 6.4, dark);
  s.ellipse(-3.2, -14.4, 1.3, 4.6, shine); s.ellipse(-.6, -29.8, 2.6, .9, shine);
}

// Медведь Пух as the village knows him (crew.js pooh: body, belly, round ears, muzzle) with his honey pot
// (icons.svg #avatar_bear) held on the belly.
function bear(s, [base, light, dark, shine, pupil]) {
  s.ellipse(-3.4, -1.4, 3.6, 2.2, dark); s.ellipse(3.4, -1.4, 3.6, 2.2, dark);                 // feet
  s.ellipse(0, -12, 9, 10.4, base);                                                           // body
  s.ellipse(0, -10, 5.6, 6.6, light);                                                         // belly
  s.ellipse(-4.4, -31.4, 2.6, 2.6, base); s.ellipse(4.4, -31.4, 2.6, 2.6, base);              // ears
  s.ellipse(-4.4, -31.4, 1.3, 1.3, dark); s.ellipse(4.4, -31.4, 1.3, 1.3, dark);
  s.ellipse(0, -26, 7, 6.6, base);                                                            // head
  s.ellipse(1.8, -23.6, 3.4, 2.6, light); s.ellipse(2.4, -24.6, 1.2, .9, pupil);              // muzzle, nose
  s.ellipse(-1.6, -27.4, .8, .9, pupil); s.ellipse(3.6, -27.6, .8, .9, pupil);
  // the honey pot on the belly, both paws round it
  s.ellipse(1.2, -10.6, 4.4, 4, dark);
  s.ellipse(1.2, -11, 4, 3.6, base);
  s.ellipse(1.2, -14.4, 3.2, 1.1, dark); s.ellipse(1.2, -14.6, 2.6, .8, light);               // rim
  s.line(-2.4, -11.4, 4.8, -11.4, dark, .8);                                                  // cord under the rim
  s.line(-7, -17, -3.6, -11.4, base, 3.4); s.line(7, -17, 5.6, -11, base, 3.4);               // arms
  s.ellipse(-3.4, -11.2, 1.7, 1.5, base); s.ellipse(5.6, -10.8, 1.7, 1.5, base);              // paws on the pot
  s.ellipse(6.6, -12.4, 1.6, 6.4, dark);
  s.ellipse(-4.4, -14.6, 1.4, 4.8, shine); s.ellipse(-1, -31.2, 2.4, .8, shine);
}

export const STATUES = {dog_statue: ['Статуя Пса Дружка', dog], bear_statue: ['Статуя Медведя Пуха', bear]};

// One resident statue at the local origin (the tile centre), the caller translates.
export function residentStatue(s, id) {
  slab(s); pedestal(s, TOP);
  const c = s.c; c.save(); c.translate(0, TOP); STATUES[id][1](s, METAL.bronze); c.restore();
}

// ---------- golden decor ---------------------------------------------------------------------------------------------
function glint(s, x, y, phase = 0) {           // the gold statue's slow glint
  const g = .5 + .5 * Math.sin((s.time || 0) * 2.4 + phase);
  s.ellipse(x, y, 1 + .8 * g, 1 + .8 * g, '#fffbe0');
}

// The stone fountain (scene_expansion.js dc_fountain, 2x2) gilded: a gold basin with a scalloped rim, a second bowl on
// the column and a golden feather on top; the same water and the same spray.
export function goldenFountain(s, p) {
  const [base, light, dark, shine] = METAL.gold, {x, y} = p;
  s.shadow(x, y, 34, 14);
  s.ellipse(x, y - 3, 32, 14, dark);
  s.ellipse(x, y - 5, 31, 13, base);
  s.ellipse(x - 2, y - 6.4, 28, 11, light);
  for (let i = 0; i < 9; i++) {                                    // scallops along the near rim
    const a = Math.PI * (.12 + .76 * i / 8);
    s.ellipse(x + Math.cos(a) * 29.5, y - 4 + Math.sin(a) * 12.4, 2.4, 1.6, i % 2 ? base : dark);
  }
  s.ellipse(x, y - 7, 27, 11, '#a9cfd3'); s.ellipse(x, y - 9, 21, 8, '#bde0e0');
  s.c.fillStyle = base; s.c.beginPath(); s.c.roundRect(x - 4, y - 34, 8, 26, 3); s.c.fill();          // column
  s.c.fillStyle = light; s.c.beginPath(); s.c.roundRect(x - 4, y - 34, 3, 26, 2); s.c.fill();
  s.ellipse(x, y - 34, 12, 4.4, dark); s.ellipse(x, y - 35.2, 11, 3.6, base);                        // upper bowl
  s.ellipse(x, y - 35.8, 8.6, 2.4, '#bde0e0');
  s.ellipse(x, y - 38.6, 3, 2.4, dark); s.ellipse(x, y - 42.4, 3.4, 3.4, base);                      // the finial: a gold ball
  s.ellipse(x - 1, y - 43.4, 1.3, 1.3, light);
  P(s, [[x - 1.1, y - 45.4], [x + 1.1, y - 45.4], [x, y - 50]], base);
  for (let i = 0; i < 7; i++) {                                    // spray from the upper bowl, as dc_fountain
    const a = i / 7 * Math.PI * 2, k = (s.time * 1.4 + i * .31) % 1;
    s.ellipse(x + Math.cos(a) * k * 17, y - 36 + (k * (1 - k) * -30) + k * 28, 1.7, 2.2, '#e6f4f2');
  }
  s.ellipse(x - 20, y - 8, 4, 1.2, shine);
  glint(s, x + 1.2, y - 43.6);
}

// The peacock (scene_expansion.js helper figure 'peacock') cast in gold on a round plinth, the eyes of its fan in teal
// enamel so it still reads as a peacock.
export function goldenPeacock(s, p) {
  const [base, light, dark, shine] = METAL.gold, {x, y} = p, k = 1.25;
  s.shadow(x, y + 1, 20, 7);
  s.ellipse(x, y - 1, 15, 6, '#a6a38a'); s.ellipse(x, y - 4, 15, 6, '#c9c2a8'); s.ellipse(x - 2, y - 4.6, 11, 4, '#d8d2ba');
  const c = s.c; c.save(); c.translate(x, y - 5); c.scale(k, k);
  for (let i = -4; i <= 4; i++) {
    const a = -Math.PI / 2 + i * .27, rx = -4 + Math.cos(a) * 21, ry = -14 + Math.sin(a) * 21;
    s.line(-4, -12, rx, ry, dark, 1.2);
    s.ellipse(rx, ry, 3.4, 4.4, i < 0 ? light : base);
    s.ellipse(rx, ry, 1.8, 2.4, dark);
    s.ellipse(rx, ry, 1, 1.3, '#4f9a8f');
  }
  s.line(-2, -3, -2, 1, dark, 1.6); s.line(4, -3, 4, 1, dark, 1.6);
  s.ellipse(0, -9, 9, 6.5, base); s.ellipse(-1, -8, 5, 3.5, light);
  s.line(7, -11, 9, -21, dark, 5.2); s.ellipse(10, -24, 4.6, 4.4, dark);
  s.line(7, -11, 9, -21, light, 3.6); s.ellipse(10, -24, 3.6, 3.4, light);
  P(s, [[13, -24.4], [17, -22.5], [13, -21.4]], dark);
  s.ellipse(11.2, -24.8, .9, .9, dark);
  for (const dx of [-1, 1.5, 4]) { s.line(10 + dx * .5, -27.6, 10 + dx * .9, -31.4, dark, 1); s.ellipse(10 + dx * .9, -31.6, .9, .9, light); }
  s.ellipse(-3, -10.4, 2.6, 1, shine);
  c.restore();
  glint(s, x - 3 * k, y - 5 - 10.4 * k, 1.3);
}

export const GOLDEN = {golden_fountain: ['Золотой фонтан', goldenFountain, 2], golden_peacock: ['Золотой павлин', goldenPeacock, 1]};
