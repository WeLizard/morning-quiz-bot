// «Лавка Филиныча» decor (qw_farm/feather_shop.py, catalog FEATHER_SHOP): the residents' statues and the gold decor,
// bought for golden feathers. Approved by the owner 2026-12-13 (sheet: python scripts/art/village/preview_feather_shop.py).
// The residents' statues stand on Филиныч's statue pedestal (owl_statue_art.js) and are cast in its bronze.
// The gold decor is the farm's own fountain (scene_expansion.js dc_fountain) and peacock (smallAnimal 'peacock') cast in
// the statue's gold, with a slow glint driven by s.time. Филиныч's outfits are SVG overlays: feather_outfits.js.
import {METAL, pedestal, slab} from './owl_statue_art.js';

export const P = (s, pts, fill) => s.poly(pts.map(([x, y]) => ({x, y})), fill);
export function curve(s, d, fill) {                     // d: ['M', x, y, 'Q', cx, cy, x, y, 'L', x, y, ...], closed and filled
  const c = s.c; c.beginPath();
  for (let i = 0; i < d.length;) {
    const op = d[i++];
    if (op === 'M') c.moveTo(d[i++], d[i++]);
    else if (op === 'L') c.lineTo(d[i++], d[i++]);
    else if (op === 'Q') c.quadraticCurveTo(d[i++], d[i++], d[i++], d[i++]);
  }
  c.closePath(); c.fillStyle = fill; c.fill();
}
export function bend(s, x0, y0, cx, cy, x1, y1, color, width) {   // a curved stroke
  const c = s.c; c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(cx, cy, x1, y1);
  c.strokeStyle = color; c.lineWidth = width; c.stroke();
}
export function ring(s, x, y, r, color, width) {
  const c = s.c; c.beginPath(); c.ellipse(x, y, r, r, 0, 0, Math.PI * 2);
  c.strokeStyle = color; c.lineWidth = width; c.stroke();
}
export function star(s, x, y, r, fill) {                // a four-pointed twinkle
  const k = r * .32;
  P(s, [[x, y - r], [x + k, y - k], [x + r, y], [x + k, y + k], [x, y + r], [x - k, y + k], [x - r, y], [x - k, y - k]], fill);
}

const FEATHER = ['#d8b360', '#fff2b8'];          // a golden feather: quill and its light vane

// A golden feather tucked into a hat band: from the band (x, y) up and to the right.
export function goldFeather(s, x, y, len, w) {
  const [gold, light] = FEATHER;
  curve(s, ['M', x, y, 'Q', x + len * .1, y - len * .62, x + len * .62, y - len, 'Q', x + len * .44, y - len * .4, x + w, y], gold);
  bend(s, x + w * .3, y - len * .1, x + len * .2, y - len * .55, x + len * .5, y - len * .86, light, w * .28);
}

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

// catalog id -> draw(s, p) at the tile anchor, for specialDecor (scene_expansion.js) and the catalogue thumbnails
export const SHOP_DECOR = {
  dog_statue: (s, p) => {const c = s.c; c.save(); c.translate(p.x, p.y); try {residentStatue(s, 'dog_statue')} finally {c.restore()}},
  bear_statue: (s, p) => {const c = s.c; c.save(); c.translate(p.x, p.y); try {residentStatue(s, 'bear_statue')} finally {c.restore()}},
  golden_peacock: goldenPeacock,
  golden_fountain: goldenFountain,
};
