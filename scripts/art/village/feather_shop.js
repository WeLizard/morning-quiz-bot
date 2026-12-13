// «Лавка Филиныча» (docs/tasks/FARM_GOLDEN_FEATHERS.md, stage 2): Филиныч's outfits sold for golden feathers, approved
// by the owner 2026-12-13. Preview: python scripts/art/village/preview_feather_shop.py;
// into the game: python scripts/art/village/build_feather_shop.py (writes qw_farm/static/feather_outfits.js).
//
// Филиныч's outfits are OVERLAYS, like the New Year winter clothes (winter_residents.js): one drawing in the resident's
// viewBox (-18 -50 36 54, feet at 0,0) laid over the approved figure (VILLAGE_RESIDENT_FIGURES in app.js), and one in
// the hint avatar's viewBox (0 0 40 40, icons.svg #avatar_filinych). Only SvgCtx-safe calls (ellipse, poly, line,
// quadratic and bezier curves, translate, scale), so both become SVG. They differ from his winter clothes (red beanie,
// green scarf), so a bought outfit never repeats the festival one.
// The decor of the shop (statues, gold fountain and peacock) is in the game: qw_farm/static/feather_shop_art.js.
// build_feather_shop.py turns these overlays into SVG for the game (qw_farm/static/feather_outfits.js).
import {FarmScene} from '/static/scene.js';
import {SvgCtx} from './svg_ctx.js';
import {P, curve, bend, ring, star, goldFeather} from '/static/feather_shop_art.js';

// The farm's fabrics (winter_residents.js F) and the trophies' gold.
const WOOL = {wool: '#e7c56c', shade: '#c9a54e', stripe: '#c9747c', fringe: '#d9b65a'};
const HAT = {crown: '#454a5c', lit: '#5e6478', brim: '#383c4b', band: '#c9747c'};
const STAR = {cone: '#4f6e95', lit: '#6585ad', brim: '#3f5a7c', gold: '#e7c56c'};
const GLASS = {rim: '#b88f2f', veil: '#ffffff3a', glint: '#ffffffd0'};

export const OUTFITS = ['scarf', 'glasses', 'top_hat', 'star_hat'];
export const OUTFIT_NAMES = {scarf: 'Вязаный шарф', glasses: 'Круглые очки', top_hat: 'Цилиндр с золотым пером',
  star_hat: 'Колпак звездочёта'};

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

// The overlays as SVG markup (the inside of an <svg>), for the game: {figure: {look: markup}, avatar: {look: markup}}.
export function overlaySvg(prefix, draw) {
  const c = new SvgCtx(prefix), s = Object.create(FarmScene.prototype);
  s.c = c; s.time = 0; s.motion = false; s.inStatic = true; s.shadowLevel = 0;
  draw(s, c);
  return c.svg();
}
export function render() {
  const out = {figure: {}, avatar: {}};
  for (const look of OUTFITS) {
    out.figure[look] = overlaySvg(`ff${look}`, FIGURE[look]);
    out.avatar[look] = overlaySvg(`fa${look}`, AVATAR[look]);
  }
  return out;
}
