// Пёс Дружок's kennel (docs/tasks/FARM_FEEDBACK_2026-12-11.md: «пёс в будке»). Preview for the owner:
// python scripts/art/village/preview_kennel.py. Not wired into the scene yet (waits for the owner's approval).
//
// The kennel is a tiny farm building: the same isometric solids and the barn's palette (scene_buildings.js barn:
// walls #c18b70, roof #85685a, trim #f2e8d2), a gable roof with the door in its gable end. The door faces +x
// (screen down-right), and the dog sits in front of it: the same figure as his bronze statue (feather_shop_art.js dogFigure),
// so the statue and the live dog are one character.
// Everything is drawn at a local origin (the helper's anchor, a cell centre); the caller translates.

import {dogFigure, DOG_FUR, curve, bend} from './feather_shop_art.js';

const TW = 36, TH = 18;
const I = (x, y, z = 0) => ({x: (x - y) * TW, y: (x + y) * TH - z});            // tile space -> screen, like scene_buildings.js
const Q = (s, fill, ...pts) => s.poly(pts.map(([x, y, z]) => I(x, y, z)), fill);

export const KENNEL = {wall: '#c18b70', side: '#a2735d', roof: '#85685a', roofLit: '#977767', trim: '#f2e8d2',
  hole: '#4b3a32', plank: 'rgba(120,70,50,.25)', bowl: '#6f8fae', bowlLit: '#9fb8cf', food: '#b88a5a'};

// kennel footprint (tile units around the anchor) and heights (px)
const K = {x0: -.6, y0: -.4, x1: -.04, y1: .14, H: 19, R: 15, ov: .05};

function kennelBack(s) {
  const {x0, y0, x1, y1, H, R, ov} = K, ym = (y0 + y1) / 2, k = KENNEL;
  s.shadow(I((x0 + x1) / 2 + .04, ym + .04).x, I((x0 + x1) / 2 + .04, ym + .04).y, 22, 9);
  // the long lit wall (plane y=y1) and the gable end with the door (plane x=x1)
  Q(s, k.wall, [x0, y1, 0], [x1, y1, 0], [x1, y1, H], [x0, y1, H]);
  for (const z of [5, 10, 15]) s.line(I(x0, y1, z).x, I(x0, y1, z).y, I(x1, y1, z).x, I(x1, y1, z).y, k.plank, .8);
  Q(s, k.side, [x1, y0, 0], [x1, y1, 0], [x1, y1, H], [x1, ym, H + R], [x1, y0, H]);
  for (const z of [5, 10, 15]) s.line(I(x1, y0, z).x, I(x1, y0, z).y, I(x1, y1, z).x, I(x1, y1, z).y, k.plank, .8);
  // corner trim
  s.line(I(x0, y1, 0).x, I(x0, y1, 0).y, I(x0, y1, H).x, I(x0, y1, H).y, k.trim, 1.6);
  s.line(I(x1, y1, 0).x, I(x1, y1, 0).y, I(x1, y1, H).x, I(x1, y1, H).y, k.trim, 1.6);
  // the arched door in the gable end, with a light frame
  const a = ym - .13, b = ym + .13, arch = [[x1, a, 0], [x1, b, 0], [x1, b, 11], [x1, ym + .08, 15.2], [x1, ym, 16], [x1, ym - .08, 15.2], [x1, a, 11]];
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
  const peak = I(x1 + ov, ym, H + R + .6), eaveL = I(x1 + ov, y1 + ov, H - 1.5), eaveR = I(x1 + ov, y0 - ov * .3, H - .6);
  s.line(eaveL.x, eaveL.y, peak.x, peak.y, k.trim, 2); s.line(peak.x, peak.y, eaveR.x, eaveR.y, k.trim, 2);
  // a little name board over the door
  Q(s, k.trim, [x1 + .001, ym - .07, H + 3], [x1 + .001, ym + .07, H + 3], [x1 + .001, ym + .07, H + 6], [x1 + .001, ym - .07, H + 6]);
}

function bowl(s, x, y) {
  const p = I(x, y), k = KENNEL;
  s.ellipse(p.x, p.y, 5, 2.3, k.bowl); s.ellipse(p.x, p.y - 1.2, 4.4, 1.7, k.bowlLit); s.ellipse(p.x, p.y - 1.3, 3.2, 1.1, k.food);
}

// Asleep in the doorway: the head on the front paws, ears flat to the sides, eyes shut (the same face as dogFigure).
function sleepingDog(s, p = DOG_FUR) {
  const {x1, y0, y1} = K, ym = (y0 + y1) / 2, d = I(x1, ym);
  const c = s.c; c.save(); c.translate(d.x + 1.4, d.y + 1.2);
  for (const x of [-2, 3]) {
    s.ellipse(x, -1, 2.4, 1.3, p.light);
    s.line(x - .6, -1.5, x - .6, -.5, p.dark, .45); s.line(x + .6, -1.5, x + .6, -.5, p.dark, .45);
  }
  s.ellipse(.5, -5.4, 5.4, 4.3, p.base);                                                        // head
  for (const k of [-1, 1]) {                                                                    // ears lying flat
    const x = .5 + k * 3.4;
    curve(s, ['M', x, -8.4, 'Q', x + k * 5, -8.2, x + k * 4.6, -3.4, 'Q', x + k * 4.2, -1.2, x + k * 2.2, -1.8,
      'Q', x + k * 1.4, -4, x - k * .4, -6.2], p.dark);
  }
  curve(s, ['M', -.2, -9.4, 'Q', .5, -10, 1.2, -9.4, 'L', 1.6, -4.6, 'L', -.6, -4.6], p.light);  // blaze
  s.ellipse(-.6, -2.8, 2.1, 1.7, p.light); s.ellipse(1.6, -2.8, 2.1, 1.7, p.light);           // muzzle
  curve(s, ['M', -.8, -4.4, 'Q', .5, -5, 1.8, -4.4, 'Q', 1.5, -3.2, .5, -3.1, 'Q', -.5, -3.2, -.8, -4.4], p.nose);
  bend(s, -2.6, -6.4, -1.6, -5.6, -.6, -6.4, p.pupil, .6); bend(s, 1.6, -6.4, 2.6, -5.6, 3.6, -6.4, p.pupil, .6);   // shut eyes
  c.restore();
}

// The kennel with the dog: awake in front of the door by day, asleep in the doorway at night.
// s.time drives the tail only when s.motion is on, so the static layer stays still.
export function kennelWithDog(s, {night = false} = {}) {
  kennelBack(s);
  bowl(s, .2, .3);
  if (night) { sleepingDog(s); return; }
  const at = I(.36, .02), wag = s.motion ? Math.sin((s.time || 0) * 7) * .35 : 0;
  s.shadow(at.x, at.y, 9, 3.6);
  const c = s.c; c.save(); c.translate(at.x, at.y); c.scale(.9, .9); dogFigure(s, DOG_FUR, {tail: wag}); c.restore();
}
