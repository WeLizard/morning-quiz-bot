// Филиныч's statue (catalog BUILDINGS.owl_statue, qw_farm/login_week.py STATUE): it grows with the claimed days of
// «Неделя Филиныча» — 30 a stone plaque, 100 bronze, 200 silver, 365 gold; the projection puts the tier on the object.
// Drawn in the manner of the farm trophies (scene_expansion.js lateDecor: the same stone plinth #b1ae94/#d0c8aa and
// metal colours); the owl is the resident figure of Филиныч (host-residents.js filinych) cast in metal.
// Approved by the owner 2026-12-12. Close-up sheet: python scripts/art/village/preview_owl_statue.py

export const TIERS = ['plaque', 'bronze', 'silver', 'gold'];
// base, light, dark, shine, pupil — bronze, silver and gold as the trophies have them
export const METAL = {
  bronze: ['#a8743f', '#c4925a', '#7c542e', '#f0c88a', '#5a3d22'],   // darker than the live owl (#a58b65), so it reads as cast
  silver: ['#b6c5bf', '#d5dfd4', '#899d94', '#f2f7f0', '#5f7169'],
  gold: ['#d8b360', '#f0d878', '#b88f2f', '#fff6cc', '#8f6c22'],
};
const BRASS = '#c9a54e';

function rect(s, x, y, w, h, color, r = 3) {const c = s.c; c.fillStyle = color; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill();}
const poly = (s, pts, fill) => s.poly(pts.map(([x, y]) => ({x, y})), fill);

// The resident figure of Филиныч (feet at 0,0, head top near -34), every part in one metal.
function owl(s, [base, light, dark, shine, pupil]) {
  s.line(-3, -4, -3, -1.1, dark, 1.9); s.line(3, -4, 3, -1.1, dark, 1.9);
  s.line(-5, -.8, -1, -.8, dark, 1.3); s.line(1, -.8, 5, -.8, dark, 1.3);
  s.ellipse(0, -12, 8.4, 10.7, base);
  s.ellipse(1, -11.4, 5.7, 8.5, light);
  s.ellipse(-6.5, -13.7, 2.7, 7, dark);
  s.ellipse(6.5, -13.7, 2.1, 6.8, base);
  s.line(-7.2, -13, -6.1, -8, light, .8); s.line(-5.8, -14, -4.9, -9, light, .8);
  for (const [x, y] of [[-.9, -15], [2.5, -14], [-.2, -10], [2.6, -9], [1, -6]]) poly(s, [[x - .8, y - .5], [x + .8, y - .5], [x, y + 1]], dark);
  s.ellipse(.3, -24.9, 8.2, 7.4, base);
  poly(s, [[-7.3, -27], [-7.6, -33.8], [-1.8, -30.2]], base);
  poly(s, [[3, -30.4], [7.7, -33.2], [7.9, -26.7]], base);
  s.ellipse(-3, -25.2, 4.5, 5, light); s.ellipse(4.1, -25.2, 4.1, 4.8, light);
  s.ellipse(-2.2, -25.2, 2.1, 2.6, pupil); s.ellipse(4.7, -25.2, 2, 2.6, pupil);
  poly(s, [[.3, -22.2], [3.7, -22.2], [2.2, -18.7]], dark);
  // cast metal: no glint in the eyes (that made it look alive), a shade on the right, light streaks on the left
  s.ellipse(6.4, -10.5, 1.6, 6.5, dark);
  s.ellipse(-3.9, -14.5, 1.5, 5.2, shine); s.ellipse(-.6, -30.9, 2.6, .9, shine);
}

// The trophies' stone slab with its shadow, at the tile centre.
function slab(s) {
  s.shadow(0, 2, 24, 8);
  rect(s, -18, -5, 36, 9, '#b1ae94', 2);
}
// A cast statue's pedestal on the slab, its top at ``top`` (the figure stands there), with the brass name plate.
// Shared with the residents' statues of «Лавка Филиныча».
export function pedestal(s, top) {
  rect(s, -12, top + 2, 24, -top - 4, '#d0c8aa', 2);       // pedestal
  rect(s, -13, top, 26, 4, '#ddd6bd', 2);                   // its cap
  rect(s, -12, top + 2, 5, -top - 4, '#dcd5bb', 2);         // lit left edge
  rect(s, -6.5, top + 7, 13, 7, BRASS, 1.5);                // the name plate
  for (const y of [top + 9, top + 11.5]) s.line(-4, y, 4, y, '#9c7d34', .9);
}
export {slab};

// One statue at the local origin (the tile centre), the caller translates. ``time`` drives the gold glint only.
export function owlStatue(s, tier) {
  slab(s);
  if (tier === 'plaque') {                                  // 30 days: a stone stele with Филиныч carved in it
    rect(s, -12, -12, 24, 8, '#d0c8aa', 2);
    const c = s.c; c.save(); c.beginPath(); c.roundRect(-10, -40, 20, 30, 9); c.fillStyle = '#c9c2a8'; c.fill();
    c.clip(); c.fillStyle = '#d8d2ba'; c.fillRect(-10, -40, 5, 30); c.restore();   // lit left edge inside the stele
    const carve = '#a49c84';
    poly(s, [[-6.5, -33], [-7, -38], [-2.6, -35]], carve); poly(s, [[2.6, -35], [7, -38], [6.5, -33]], carve);
    s.ellipse(-3.2, -30.5, 3.4, 3.6, carve); s.ellipse(3.2, -30.5, 3.4, 3.6, carve);
    s.ellipse(-3.2, -30.5, 2, 2.2, '#c9c2a8'); s.ellipse(3.2, -30.5, 2, 2.2, '#c9c2a8');
    poly(s, [[-1.2, -27.6], [1.2, -27.6], [0, -25.4]], carve);
    rect(s, -7, -21, 14, 7, BRASS, 1.5);
    for (const y of [-19, -16.5]) s.line(-4.5, y, 4.5, y, '#9c7d34', .9);
    return;
  }
  const m = METAL[tier], k = tier === 'bronze' ? 1.05 : tier === 'silver' ? 1.12 : 1.2;
  const top = tier === 'bronze' ? -22 : -25;
  pedestal(s, top);
  const c = s.c; c.save(); c.translate(0, top); c.scale(k, k); owl(s, m); c.restore();
  if (tier === 'gold') {                                     // a slow glint on the head, like the cup's
    const g = .5 + .5 * Math.sin((s.time || 0) * 2.4);
    s.ellipse(2.2 * k, top - 30.6 * k, 1 + .8 * g, 1 + .8 * g, '#fffbe0');
  }
}
