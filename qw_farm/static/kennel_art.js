// Пёс Дружок's kennel (docs/tasks/FARM_FEEDBACK_2026-12-11.md: «пёс в будке»). Preview for the owner:
// python scripts/art/village/preview_kennel.py. Not wired into the scene yet (waits for the owner's approval).
//
// The kennel is a tiny farm building: the same isometric solids and the barn's palette (scene_buildings.js barn:
// walls #c18b70, roof #85685a, trim #f2e8d2), a gable roof with the door in its gable end. The door faces +x
// (screen down-right), and the dog sits in front of it the way his bronze statue sits (feather_shop_art.js dog_statue),
// in fur instead of bronze: same round head, floppy ears and collar, so the statue and the live dog are one character.
// Everything is drawn at a local origin (the helper's anchor, a cell centre); the caller translates.

const TW = 36, TH = 18;
const I = (x, y, z = 0) => ({x: (x - y) * TW, y: (x + y) * TH - z});            // tile space -> screen, like scene_buildings.js
const Q = (s, fill, ...pts) => s.poly(pts.map(([x, y, z]) => I(x, y, z)), fill);

export const KENNEL = {wall: '#c18b70', side: '#a2735d', roof: '#85685a', roofLit: '#977767', trim: '#f2e8d2',
  hole: '#4b3a32', plank: 'rgba(120,70,50,.25)', bowl: '#6f8fae', bowlLit: '#9fb8cf', food: '#b88a5a'};
export const FUR = {base: '#bb9d72', light: '#e8d8b6', dark: '#8d775c', tag: '#e7c56c', pupil: '#3a352f', collar: '#c9747c',
  nose: '#4a3f38', tongue: '#d98a8a'};

// kennel footprint (tile units around the anchor) and heights (px)
const K = {x0: -.5, y0: -.32, x1: -.06, y1: .1, H: 15, R: 13, ov: .05};

function kennelBack(s) {
  const {x0, y0, x1, y1, H, R, ov} = K, ym = (y0 + y1) / 2, k = KENNEL;
  s.shadow(I((x0 + x1) / 2 + .04, ym + .04).x, I((x0 + x1) / 2 + .04, ym + .04).y, 22, 9);
  // the long lit wall (plane y=y1) and the gable end with the door (plane x=x1)
  Q(s, k.wall, [x0, y1, 0], [x1, y1, 0], [x1, y1, H], [x0, y1, H]);
  for (const z of [5, 10]) s.line(I(x0, y1, z).x, I(x0, y1, z).y, I(x1, y1, z).x, I(x1, y1, z).y, k.plank, .8);
  Q(s, k.side, [x1, y0, 0], [x1, y1, 0], [x1, y1, H], [x1, ym, H + R], [x1, y0, H]);
  for (const z of [5, 10]) s.line(I(x1, y0, z).x, I(x1, y0, z).y, I(x1, y1, z).x, I(x1, y1, z).y, k.plank, .8);
  // corner trim
  s.line(I(x0, y1, 0).x, I(x0, y1, 0).y, I(x0, y1, H).x, I(x0, y1, H).y, k.trim, 1.6);
  s.line(I(x1, y1, 0).x, I(x1, y1, 0).y, I(x1, y1, H).x, I(x1, y1, H).y, k.trim, 1.6);
  // the arched door in the gable end, with a light frame
  const a = ym - .1, b = ym + .1, arch = [[x1, a, 0], [x1, b, 0], [x1, b, 9], [x1, ym + .06, 12.4], [x1, ym, 13], [x1, ym - .06, 12.4], [x1, a, 9]];
  Q(s, k.trim, ...arch.map(([x, y, z], i) => [x, y + (i === 0 || i === 6 ? -.022 : i === 1 || i === 2 ? .022 : 0), z + (z ? 1.4 : 0)]));
  Q(s, k.hole, ...arch);
  // the visible roof slope (over the lit wall) and the edge of the gable
  Q(s, k.roof, [x0 - ov, y1 + ov, H - 1.5], [x1 + ov, y1 + ov, H - 1.5], [x1 + ov, ym, H + R + .6], [x0 - ov, ym, H + R + .6]);
  for (const t of [.33, .66]) {
    const xa = x0 - ov, xb = x1 + ov, y = y1 + ov - (y1 + ov - ym) * t, z = H - 1.5 + (R + 2.1) * t;
    s.line(I(xa, y, z).x, I(xa, y, z).y, I(xb, y, z).x, I(xb, y, z).y, 'rgba(70,52,44,.35)', .8);
  }
  s.line(I(x0 - ov, ym, H + R + .6).x, I(x0 - ov, ym, H + R + .6).y, I(x1 + ov, ym, H + R + .6).x, I(x1 + ov, ym, H + R + .6).y, k.roofLit, 2);
  // light bargeboards along both edges of the gable, like the barn's white trim
  const peak = I(x1 + ov, ym, H + R + .6), eaveL = I(x1 + ov, y1 + ov, H - 1.5), eaveR = I(x1 + ov, y0 - ov, H - 1.5);
  s.line(eaveL.x, eaveL.y, peak.x, peak.y, k.trim, 2); s.line(peak.x, peak.y, eaveR.x, eaveR.y, k.trim, 2);
  // a little name board over the door
  Q(s, k.trim, [x1 + .001, ym - .07, H + 3], [x1 + .001, ym + .07, H + 3], [x1 + .001, ym + .07, H + 6], [x1 + .001, ym - .07, H + 6]);
}

function bowl(s, x, y) {
  const p = I(x, y), k = KENNEL;
  s.ellipse(p.x, p.y, 5, 2.3, k.bowl); s.ellipse(p.x, p.y - 1.2, 4.4, 1.7, k.bowlLit); s.ellipse(p.x, p.y - 1.3, 3.2, 1.1, k.food);
}

// Пёс Дружок sitting up, three-quarters to the right (the statue's pose), in fur. tail: wag angle in radians.
export function sittingDog(s, f = FUR, tail = 0) {
  const c = s.c;
  c.save(); c.translate(-6.6, -2.2); c.rotate(tail);
  s.line(0, 0, -4, -1, f.dark, 2.4); s.line(-4, -1, -5.4, -5.2, f.dark, 2.2); s.ellipse(-5.4, -5.6, 1.3, 1.5, f.light);
  c.restore();
  s.ellipse(-3.4, -5.4, 6.6, 5.2, f.base);                                                     // haunch
  s.ellipse(-1.8, -7, 3.2, 2.4, f.light);
  s.ellipse(-4.6, -1, 3.4, 1.4, f.dark);                                                       // hind paw
  s.ellipse(1, -12.6, 6.4, 9.6, f.base);                                                       // upright body
  s.ellipse(2.6, -11.4, 3.4, 6.6, f.light);                                                    // chest
  s.line(.8, -8, .8, -1.4, f.base, 2.8); s.line(5, -8, 5, -1.4, f.base, 2.8);                  // front legs
  s.ellipse(1.4, -.9, 2.1, 1.1, f.light); s.ellipse(5.6, -.9, 2.1, 1.1, f.light);              // paws
  s.line(-3, -18.2, 6.4, -17.6, f.collar, 1.9); s.ellipse(3.6, -16.2, 1.25, 1.25, f.tag);     // collar and its tag
  s.ellipse(-3.6, -22.6, 2.5, 5.6, f.dark);                                                    // far ear
  s.ellipse(2.4, -24.4, 7.2, 6.6, f.base);                                                     // head
  s.ellipse(8, -19.4, 1.1, 1.4, f.tongue);                                                     // tongue out, a happy dog
  s.ellipse(7.4, -22, 3.8, 2.9, f.light);                                                      // muzzle
  s.ellipse(10.2, -22.8, 1.35, 1.1, f.nose);
  s.ellipse(5.4, -27.8, 1.9, 3.3, f.dark);                                                     // near ear, lifted
  s.ellipse(1, -25.6, .95, 1.05, f.pupil); s.ellipse(5.2, -25.8, .85, 1, f.pupil);
  s.ellipse(1.3, -25.9, .3, .3, '#ffffff'); s.ellipse(5.45, -26.1, .28, .28, '#ffffff');
}

// Asleep in the doorway: the head on the front paws, eyes shut, looking out of the arch.
function sleepingDog(s, f = FUR) {
  const {x1, y0, y1} = K, ym = (y0 + y1) / 2, d = I(x1, ym);
  const c = s.c; c.save(); c.translate(d.x + 1.5, d.y + 1);
  s.ellipse(1.5, -1.2, 5.6, 2.2, f.light);                                                     // paws on the threshold
  s.ellipse(-2.4, -4.6, 2.4, 4.4, f.dark);                                                     // far ear, flat
  s.ellipse(1, -5, 6.2, 4.6, f.base);                                                          // head
  s.ellipse(5.2, -3.4, 3.2, 2.3, f.light);                                                     // muzzle
  s.ellipse(7.6, -4, 1.2, 1, f.nose);
  s.ellipse(3.4, -7.6, 1.7, 2.8, f.dark);                                                      // near ear
  s.line(-.8, -6.2, .9, -5.8, f.pupil, .8); s.line(3.4, -6.2, 4.8, -6, f.pupil, .8);           // shut eyes
  c.restore();
}

// The kennel with the dog: awake in front of the door by day, asleep in the doorway at night.
// s.time drives the tail only when s.motion is on, so the static layer stays still.
export function kennelWithDog(s, {night = false} = {}) {
  kennelBack(s);
  bowl(s, .2, .3);
  if (night) { sleepingDog(s); return; }
  const at = I(.24, -.08), wag = s.motion ? Math.sin((s.time || 0) * 7) * .35 : 0;
  s.shadow(at.x, at.y, 9, 3.6);
  const c = s.c; c.save(); c.translate(at.x, at.y); sittingDog(s, FUR, wag); c.restore();
}
