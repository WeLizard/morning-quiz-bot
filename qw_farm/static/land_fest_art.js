/* Festival decor of the far lands (FARM_DYEWORKS_AND_ENDGAME.md §4а.9, part 5 «События земель»): the decor a resident gives for
   the festival chain of his land, and the bunting that dresses the land on the map. Drawn with the farm scene's own primitives
   (s.shadow, s.ellipse, s.line, s.poly) at the size of the farm's 1x1 decor; p is the ground centre of the tile.
   Motion only when s.motion. */
const pt = (x, y) => ({x, y});
const T = (s, k = 1, ph = 0) => s.motion ? Math.sin((s.time || 0) * k + ph) : 0;
function rect(s, x, y, w, h, color, r = 3) { const c = s.c; c.fillStyle = color; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); }
function arc(s, x, y, rx, ry, a0, a1, color, width) {
  const c = s.c; c.beginPath(); c.ellipse(x, y, rx, ry, 0, a0, a1); c.strokeStyle = color; c.lineWidth = width; c.lineCap = 'round'; c.stroke();
}
function curve(s, x0, y0, cx, cy, x1, y1, color, width) {
  const c = s.c; c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(cx, cy, x1, y1); c.strokeStyle = color; c.lineWidth = width; c.lineCap = 'round'; c.stroke();
}
const tuft = (s, x, y, col = '#85a669') => { s.line(x, y, x - 2, y - 6, col, 1.2); s.line(x, y, x, y - 7, col, 1.2); s.line(x, y, x + 2, y - 5, col, 1.2); };
const star5 = (s, cx, cy, r, fill, stroke) => {
  const pts = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? r * .42 : r; pts.push(pt(cx + Math.cos(a) * d, cy + Math.sin(a) * d)); }
  s.poly(pts, fill, stroke, stroke ? .7 : 0);
};

/** A string of little flags between two points, sagging; the flags flutter when s.motion. */
export function bunting(s, x0, y0, x1, y1, colors = ['#d0453a', '#f2c46a', '#5b8fc9', '#7fb069'], sag = 10, n = 7) {
  curve(s, x0, y0, (x0 + x1) / 2, (y0 + y1) / 2 + sag * 2, x1, y1, '#8a6a45', 1);
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 1), x = (1 - t) ** 2 * x0 + 2 * t * (1 - t) * (x0 + x1) / 2 + t * t * x1;
    const y = (1 - t) ** 2 * y0 + 2 * t * (1 - t) * ((y0 + y1) / 2 + sag * 2) + t * t * y1, f = T(s, 3, i) * 1.4;
    s.poly([pt(x - 3, y), pt(x + 3, y), pt(x + f, y + 7)], colors[i % colors.length]);
  }
}

export const LAND_FEST_ART = {
  // Старая обсерватория, День космонавтики: Луня's brass telescope on a wooden tripod, a little star flag on its tube
  lf_telescope(s, p) {
    const {x, y} = p;
    s.shadow(x, y, 15, 5);
    s.line(x - 11, y + 1, x - 1, y - 22, '#8a6a45', 2.2); s.line(x + 11, y + 2, x + 1, y - 22, '#7a5a3a', 2.2); s.line(x + 1, y + 4, x, y - 22, '#9a7a52', 2.2);
    s.ellipse(x, y - 23, 3.4, 2, '#6b5038');
    // the tube, pointed up and right, with brass rings and the eyepiece
    const c = s.c; c.save(); c.translate(x, y - 25); c.rotate(-.62);
    rect(s, -12, -3.6, 30, 7.2, '#c99a46', 3); rect(s, -12, -3.6, 30, 2.8, '#e2bd6c', 2);
    rect(s, 16, -4.6, 5, 9.2, '#a07a32', 1.5); s.ellipse(21, 0, 1.6, 4.2, '#3f4656');
    rect(s, -16, -2, 5, 4, '#8f6b2c', 1); for (const u of [-4, 6]) s.line(u, -3.6, u, 3.6, '#a07a32', 1.2);
    c.restore();
    // a festive bow on the tripod head, its tails in the wind, and a paper star hung under the tube
    const f = T(s, 2.4) * 1.2;
    s.line(x - 1, y - 21, x - 4 + f, y - 13, '#3f5f8f', 1.6); s.line(x + 1, y - 21, x + 3 + f, y - 12, '#3f5f8f', 1.6);
    s.ellipse(x - 3, y - 22, 3, 1.8, '#4f75ad'); s.ellipse(x + 3, y - 22, 3, 1.8, '#4f75ad'); s.ellipse(x, y - 22, 1.4, 1.4, '#3f5f8f');
    s.line(x + 8, y - 30, x + 8, y - 24, '#c9a66e', .6); star5(s, x + 8 + f * .3, y - 21.4, 3, '#ffe39a', '#c99a46');
    tuft(s, x - 13, y + 2); tuft(s, x + 12, y + 3, '#97b273');
  },
  // Каменный карьер, Весенний сев и субботник: a hewn stone planter with the first tulips, a trowel leaning on it
  lf_planter(s, p) {
    const {x, y} = p;
    s.shadow(x, y, 16, 6);
    s.poly([pt(x - 14, y - 4), pt(x, y + 3), pt(x, y - 9), pt(x - 14, y - 16)], '#b7b3a2');
    s.poly([pt(x, y + 3), pt(x + 14, y - 4), pt(x + 14, y - 16), pt(x, y - 9)], '#9d9a8b');
    s.poly([pt(x - 14, y - 16), pt(x, y - 9), pt(x + 14, y - 16), pt(x, y - 23)], '#d3cfbd');
    s.poly([pt(x - 10, y - 16), pt(x, y - 11.5), pt(x + 10, y - 16), pt(x, y - 20.5)], '#7a5a3c');   // the soil
    s.line(x - 9, y - 9, x - 4, y - 6.5, '#8d8a7c', .9); s.line(x + 5, y - 6, x + 10, y - 9, '#86847a', .9);
    // tulips and sprouts
    for (const [dx, dy, h, col] of [[-5, -16, 12, '#e0614f'], [0, -14, 15, '#f2c46a'], [5, -16.5, 11, '#d9578a'], [-1.5, -18, 9, '#e0614f']]) {
      const sw = T(s, 1.4, dx) * .8;
      s.line(x + dx, y + dy, x + dx + sw, y + dy - h, '#6f9a58', 1.3);
      s.ellipse(x + dx + sw, y + dy - h - 2, 2.4, 3.2, col); s.ellipse(x + dx + sw - .8, y + dy - h - 3, .8, 1.6, '#ffffff55');
    }
    for (const dx of [-8, 8]) { s.line(x + dx, y - 16, x + dx - 2, y - 21, '#7fb069', 1.2); s.line(x + dx, y - 16, x + dx + 2, y - 20, '#7fb069', 1.2); }
    // the trowel
    s.line(x + 16, y + 1, x + 12, y - 12, '#8a6a45', 1.8); s.poly([pt(x + 16, y + 1), pt(x + 19, y + 7), pt(x + 15, y + 9), pt(x + 14, y + 3)], '#9aa3a8');
  },
  // Заливные луга, Иван Купала: a wreath of sedge and field flowers on a birch pole, ribbons in the wind
  lf_wreath(s, p) {
    const {x, y} = p, w = T(s, 2.2);
    s.shadow(x, y, 12, 5);
    const flowers = back => { for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2, fx = x + Math.cos(a) * 11, fy = y - 44 + Math.sin(a) * 4.4;
      if ((Math.sin(a) < 0) !== back) continue;
      s.ellipse(fx, fy - 1, 2, 2, ['#f2c46a', '#5b78b6', '#e0614f', '#ffffff', '#d9578a'][i % 5]);
      if (i % 2 === 0) s.ellipse(fx, fy - 1, .8, .8, '#c98a2e');
    } };
    arc(s, x, y - 44, 11, 4.4, Math.PI, Math.PI * 2, '#5d8a4a', 4.4); flowers(true);
    rect(s, x - 2, y - 50, 4, 50, '#efe9d6', 2); s.ellipse(x, y - 50, 2, .9, '#d9d1b8');
    for (const [dy, dw] of [[-38, 2.4], [-28, 1.6], [-17, 2.8], [-8, 1.8]]) s.line(x - 2, y + dy, x - 2 + dw, y + dy, '#4a4a42', 1.1);
    // the ribbons under the wreath
    for (const [dx, col, ph] of [[-3, '#d0453a', 0], [0, '#f2c46a', 1], [3, '#5b8fc9', 2]]) curve(s, x + dx * .5, y - 40, x + dx + 6 + w * 3, y - 31 + T(s, 2.6, ph), x + dx + 4 + w * 4, y - 22, col, 1.6);
    // the wreath: a green ring with flowers
    arc(s, x, y - 44, 11, 4.4, 0, Math.PI, '#6f9a58', 4.4); arc(s, x, y - 44, 11, 4.4, 0, Math.PI, '#8db56c', 2);
    flowers(false);
    tuft(s, x - 7, y + 1); tuft(s, x + 6, y + 2, '#97b273'); s.ellipse(x + 9, y - 2, 1.6, 1.6, '#f2c46a');
  },
  // Морское побережье, День рыбака: a red-and-white lifebuoy on a post with a coil of rope and a pennant
  lf_lifebuoy(s, p) {
    const {x, y} = p;
    s.shadow(x, y, 14, 5);
    s.ellipse(x, y, 15, 5.6, '#e3d6aa');
    rect(s, x - 3, y - 46, 6, 46, '#8f7451', 2); s.line(x - 1.6, y - 44, x - 1.6, y - 2, '#a98c63', 1);
    s.ellipse(x, y - 46, 3.4, 1.4, '#a98c63');
    // the buoy hung on the post's face: a ring of four red and four white segments
    const cx = x, cy = y - 26;
    for (let i = 0; i < 8; i++) arc(s, cx, cy, 9, 10, i * Math.PI / 4, (i + 1) * Math.PI / 4, i % 2 ? '#f6f2e6' : '#d0453a', 5);
    arc(s, cx, cy, 11.6, 12.6, 0, Math.PI * 2, '#00000022', .8);
    curve(s, cx - 8, cy - 6, cx - 15, cy + 6, cx - 9, cy + 18, '#c9ab72', 1.4);
    for (let i = 0; i < 2; i++) s.ellipse(x - 9, y - 2 - i * 2, 6 - i * 1.4, 2.6 - i * .5, i ? '#c9ab72' : '#b89660');
    // the pennant on top
    s.line(x, y - 46, x, y - 56, '#6b5038', 1);
    s.poly([pt(x, y - 56), pt(x + 12 + T(s, 3) * 1.5, y - 53), pt(x, y - 50)], '#3f6f8a');
    s.line(x + 2, y - 53, x + 8, y - 53, '#f6f2e6', 1);
  },
  // Южный караван, Спасы: a small chest of spices with brass bands, the lid open; saffron and turmeric heaps, honey and an apple
  lf_spice_chest(s, p) {
    const {x, y} = p;
    s.shadow(x, y, 17, 6);
    s.poly([pt(x - 15, y - 4), pt(x, y + 3), pt(x, y - 11), pt(x - 15, y - 18)], '#9a6a3c');
    s.poly([pt(x, y + 3), pt(x + 15, y - 4), pt(x + 15, y - 18), pt(x, y - 11)], '#80562f');
    for (const k of [.3, .7]) {
      s.line(x - 15 + k * 15, y - 4 + k * 7 - 0, x - 15 + k * 15, y - 18 + k * 7, '#d2a64a', 1.4);
      s.line(x + k * 15, y + 3 - k * 7, x + k * 15, y - 11 - k * 7, '#c99a46', 1.4);
    }
    // the open lid leaning back
    s.poly([pt(x - 15, y - 18), pt(x, y - 25), pt(x + 2, y - 40), pt(x - 13, y - 33)], '#b07a44');
    s.poly([pt(x - 13.4, y - 21), pt(x - 1, y - 26.5), pt(x + .6, y - 37), pt(x - 11.6, y - 31.4)], '#c4553f');
    // the inside: three heaps of spices
    s.poly([pt(x - 15, y - 18), pt(x, y - 11), pt(x + 15, y - 18), pt(x, y - 25)], '#5c3d22');
    s.ellipse(x - 6, y - 19, 5.4, 3, '#d0453a'); s.ellipse(x - 6.6, y - 20.4, 3, 1.6, '#e86a52');
    s.ellipse(x + 3, y - 16.6, 5.4, 3, '#e6b23a'); s.ellipse(x + 2.4, y - 18, 3, 1.6, '#f4cd62');
    s.ellipse(x + 6, y - 21.6, 4.4, 2.4, '#7a4a2a'); s.ellipse(x + 5.6, y - 22.6, 2.4, 1.2, '#94603a');
    // a honey pot and an apple beside the chest
    s.ellipse(x + 19, y - 4, 4.6, 5.6, '#e2a33a'); s.ellipse(x + 19, y - 9.4, 3.6, 1.4, '#c48a2a'); s.ellipse(x + 17.6, y - 5.4, 1.2, 2.4, '#f6d17a');
    s.ellipse(x - 19, y - 2, 3.6, 3.4, '#cf4b3c'); s.ellipse(x - 20, y - 3, 1, 1.2, '#f08a78'); s.line(x - 19, y - 5.4, x - 18, y - 7.4, '#6b4426', 1);
  },
  // Горное пастбище, Осенняя ярмарка урожая: a wheel of pasture cheese on a barrel, a prize rosette pinned to the barrel
  lf_cheese(s, p) {
    const {x, y} = p;
    s.shadow(x, y, 15, 6);
    s.poly([pt(x - 11, y - 2), pt(x + 11, y - 2), pt(x + 12, y - 12), pt(x + 11, y - 22), pt(x - 11, y - 22), pt(x - 12, y - 12)], '#a87b4e');
    s.ellipse(x, y - 2, 11, 4, '#8a6340');
    for (const yy of [-5, -19]) arc(s, x, y + yy, 11.4, 4, 0, Math.PI, '#5d5248', 1.8);
    for (const dx of [-6, 0, 6]) s.line(x + dx, y - 3, x + dx * 1.08, y - 21, '#8a6340', .8);
    s.ellipse(x, y - 22, 11, 4, '#c19566'); arc(s, x, y - 22, 7, 2.4, 0, Math.PI * 2, '#a87b4e', .8);
    // the cheese wheel with a cut wedge
    s.poly([pt(x - 10, y - 24), pt(x + 10, y - 24), pt(x + 10, y - 31), pt(x - 10, y - 31)], '#e8c45a');
    s.ellipse(x, y - 24, 10, 3.6, '#e8c45a'); s.ellipse(x, y - 31, 10, 3.6, '#f6dc86');
    s.poly([pt(x + 2, y - 31), pt(x + 10, y - 31), pt(x + 10, y - 24), pt(x + 2, y - 26)], '#f2d06e');
    for (const [dx, dy] of [[-5, -27], [5, -28.6], [-1, -29.6]]) s.ellipse(x + dx, y + dy, 1, .7, '#c9a23e');
    // the rosette: blue petals, a gold heart, two tails
    s.line(x - 9, y - 12, x - 11, y - 4, '#3f6f8a', 2); s.line(x - 7, y - 12, x - 6, y - 4, '#3f6f8a', 2);
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; s.ellipse(x - 8 + Math.cos(a) * 3.4, y - 14 + Math.sin(a) * 3.4, 2, 2, '#5b8fc9'); }
    s.ellipse(x - 8, y - 14, 2.6, 2.6, '#f2c46a'); s.ellipse(x - 8.6, y - 14.6, .8, .8, '#fff4d2');
  },
  // Степной курган, Посиделки: a round felt pouf with the steppe ornament, a ball of yarn and knitting needles on it
  lf_pouf(s, p) {
    const {x, y} = p;
    s.shadow(x, y, 15, 6);
    s.poly([pt(x - 13, y - 3), pt(x + 13, y - 3), pt(x + 13, y - 15), pt(x - 13, y - 15)], '#c4553f');
    s.ellipse(x, y - 3, 13, 5, '#a8432f'); s.ellipse(x, y - 15, 13, 5, '#d8684f');
    // the band of ornament: white rams' horns on blue
    s.poly([pt(x - 13, y - 7), pt(x + 13, y - 7), pt(x + 13, y - 11), pt(x - 13, y - 11)], '#3f6f8a');
    for (let i = -2; i <= 2; i++) { arc(s, x + i * 5 - 1.2, y - 9, 1.4, 1.2, Math.PI * .2, Math.PI * 1.6, '#f3ead2', .9); arc(s, x + i * 5 + 1.2, y - 9, 1.4, 1.2, Math.PI * 1.4, Math.PI * 2.8, '#f3ead2', .9); }
    arc(s, x, y - 15, 8, 3, 0, Math.PI * 2, '#f2c46a', 1);
    // the yarn and two needles
    s.ellipse(x + 2, y - 19, 4.6, 4.2, '#9fb7d9'); arc(s, x + 2, y - 19, 3, 2.6, .3, 2.6, '#7d97be', .9); arc(s, x + 2, y - 19, 3.6, 3.2, 3.6, 5.6, '#7d97be', .9);
    s.line(x - 4, y - 16, x + 9, y - 25, '#c9a66e', 1.1); s.line(x - 3, y - 15, x + 6, y - 27, '#c9a66e', 1.1);
    curve(s, x - 2, y - 17, x - 9, y - 16, x - 14, y - 6, '#9fb7d9', 1);
  },
  // Северная тайга, Новый год: a little cedar in a tub, a garland of lights that twinkle, a star on top
  lf_cedar(s, p) {
    const {x, y} = p;
    s.shadow(x, y, 14, 5);
    s.poly([pt(x - 9, y - 1), pt(x + 9, y - 1), pt(x + 11, y - 11), pt(x - 11, y - 11)], '#a87b4e');
    s.ellipse(x, y - 11, 11, 3.6, '#c19566'); s.ellipse(x, y - 11, 8.4, 2.6, '#6b4f32'); s.ellipse(x - 4, y - 11.4, 1.6, .7, '#f3f5f1');
    s.line(x - 10.2, y - 6, x + 10.2, y - 6, '#5d5248', 1.4);
    // three tiers of dark cedar needles, snow on their tips
    for (const [ty, w, h] of [[-10, 14, 14], [-19, 11, 13], [-28, 8, 11]]) {
      s.poly([pt(x - w, y + ty), pt(x + w, y + ty), pt(x, y + ty - h)], '#3f6f4e');
      s.poly([pt(x, y + ty), pt(x + w, y + ty), pt(x, y + ty - h)], '#355f43');
      s.ellipse(x - w + 2, y + ty - .6, 2.4, 1, '#f3f5f1'); s.ellipse(x + w - 2, y + ty - .6, 2.4, 1, '#e6ebe8');
    }
    // the garland: a sagging string with lights
    const lights = [[-10, -13], [-4, -11.4], [3, -12], [9, -14], [-7, -22], [0, -20.6], [6, -22.4], [-3, -30], [3, -30.4]];
    curve(s, x - 12, y - 14, x, y - 9, x + 11, y - 15, '#2d3a30', .7); curve(s, x - 9, y - 23, x, y - 19, x + 8, y - 23, '#2d3a30', .7);
    lights.forEach(([dx, dy], i) => {
      const on = !s.motion || Math.sin((s.time || 0) * 2.4 + i * 1.7) > -.4;
      s.ellipse(x + dx, y + dy, 1.4, 1.4, on ? ['#f2c46a', '#e0614f', '#9fc6e8', '#f6f2e6'][i % 4] : '#6b6f5c');
    });
    star5(s, x, y - 40, 4.4, '#f2c46a', '#c99a46');
  },
};

// land -> its festival decor (the order of the lands as in far_lands_map.js)
export const LAND_FESTS = {
  old_observatory: 'lf_telescope', stone_quarry: 'lf_planter', flood_meadows: 'lf_wreath', sea_coast: 'lf_lifebuoy',
  south_caravan: 'lf_spice_chest', mountain_pasture: 'lf_cheese', steppe_kurgan: 'lf_pouf', north_taiga: 'lf_cedar',
};
