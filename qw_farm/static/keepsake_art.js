/* Keepsakes of the far lands (FARM_DYEWORKS_AND_ENDGAME.md §4а.9, part 4 «Карта звездочёта»): the decor a resident gives with
   the last chapter, and the star-gazer's globe of the finale. Drawn with the farm scene's own primitives (s.shadow, s.ellipse,
   s.line, s.poly) at the size of the farm's 1x1 decor; p is the ground centre of the tile. Motion only when s.motion. */
const pt = (x, y) => ({x, y});
const T = (s, k = 1, ph = 0) => s.motion ? Math.sin((s.time || 0) * k + ph) : 0;
function rect(s, x, y, w, h, color, r = 3) { const c = s.c; c.fillStyle = color; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); }
function arc(s, x, y, rx, ry, a0, a1, color, width) {
  const c = s.c; c.beginPath(); c.ellipse(x, y, rx, ry, 0, a0, a1); c.strokeStyle = color; c.lineWidth = width; c.lineCap = 'round'; c.stroke();
}
const tuft = (s, x, y, col = '#85a669') => { s.line(x, y, x - 2, y - 6, col, 1.2); s.line(x, y, x, y - 7, col, 1.2); s.line(x, y, x + 2, y - 5, col, 1.2); };

export const KEEPSAKE_ART = {
  // Заливные луга: Varvara's sedge basket with a tall handle, a sprig of woad and two reeds
  ks_basket(s, p) {
    const {x, y} = p;
    s.shadow(x, y, 15, 5);
    s.poly([pt(x - 14, y - 16), pt(x + 14, y - 16), pt(x + 11, y - 1), pt(x - 11, y - 1)], '#c9a66e');
    for (let i = 0; i < 4; i++) s.line(x - 13 + i * .8, y - 13 + i * 3.4, x + 13 - i * .8, y - 13 + i * 3.4, '#a9834f', 1.3);
    for (let i = -2; i <= 2; i++) s.line(x + i * 5.4, y - 16, x + i * 4.3, y - 1, '#b8915a', 1);
    s.ellipse(x, y - 16, 14.5, 4.2, '#b28a55'); s.ellipse(x, y - 16.3, 12, 3, '#7d6440');
    // two reeds and the woad sprig sticking out
    s.line(x - 6, y - 16, x - 9.4, y - 37, '#8aa35e', 1.6); s.ellipse(x - 9.6, y - 36, 1.8, 4.2, '#8a6a45'); s.line(x - 9.6, y - 40, x - 9.8, y - 43, '#8aa35e', 1);
    s.line(x - 2, y - 16, x - 1, y - 30, '#8aa35e', 1.4);
    s.line(x + 5, y - 16, x + 7, y - 27, '#6f8f58', 1.4);
    for (const [dx, dy] of [[5.8, -27], [8.4, -26], [7, -29.5], [6, -24], [8.6, -23]]) s.ellipse(x + dx, y + dy, 1.7, 1.7, '#5b78b6');
    // the tall handle
    arc(s, x, y - 16, 12.5, 20, Math.PI * 1.04, Math.PI * 1.96, '#a17a47', 2.6);
    arc(s, x, y - 16, 12.5, 20, Math.PI * 1.04, Math.PI * 1.96, '#c9a66e', 1);
  },
  // Степной курган: a small stone baba on a grassy mound, hands on her belly holding a bowl
  ks_stone_baba(s, p) {
    const {x, y} = p;
    s.shadow(x, y, 16, 6);
    s.ellipse(x, y - 1, 16, 6, '#a9b783'); s.ellipse(x - 1, y - 2, 13, 4.5, '#b7c48f');
    s.poly([pt(x - 9, y - 3), pt(x + 9, y - 3), pt(x + 9, y - 30), pt(x + 6, y - 40), pt(x - 6, y - 40), pt(x - 9, y - 30)], '#b8b9a6');
    s.poly([pt(x + 3, y - 3), pt(x + 9, y - 3), pt(x + 9, y - 30), pt(x + 6, y - 40), pt(x + 3, y - 40)], '#a2a490');
    s.ellipse(x, y - 40, 6.2, 2.4, '#c7c8b6');
    // face: brows, nose, the line of a mouth
    s.line(x - 4.4, y - 34.5, x - 1, y - 34.5, '#7d806f', 1.2); s.line(x + 1, y - 34.5, x + 4.4, y - 34.5, '#7d806f', 1.2);
    s.line(x, y - 34, x, y - 30.5, '#8e917f', 1.2); s.line(x - 2.4, y - 28, x + 2.4, y - 28, '#7d806f', 1.1);
    // arms and the bowl
    const c = s.c; c.strokeStyle = '#7d806f'; c.lineWidth = 1.4; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x - 8.4, y - 26); c.quadraticCurveTo(x - 8, y - 17, x - 3.4, y - 17.5); c.stroke();
    c.beginPath(); c.moveTo(x + 8.4, y - 26); c.quadraticCurveTo(x + 8, y - 17, x + 3.4, y - 17.5); c.stroke();
    s.poly([pt(x - 5, y - 18), pt(x + 5, y - 18), pt(x + 3.2, y - 13.5), pt(x - 3.2, y - 13.5)], '#86897a');
    s.ellipse(x, y - 18, 5, 1.4, '#a8aa98');
    tuft(s, x - 12, y + 1); tuft(s, x + 11, y); tuft(s, x + 5, y + 3, '#97b273');
  },
  // Каменный карьер: a hewn boundary stone, its slanted chip with the five-rayed star
  ks_star_stone(s, p) {
    const {x, y} = p;
    s.shadow(x, y, 15, 5);
    s.poly([pt(x - 13, y - 2), pt(x, y + 4), pt(x, y - 22), pt(x - 13, y - 28)], '#b7b3a2');
    s.poly([pt(x, y + 4), pt(x + 13, y - 2), pt(x + 13, y - 30), pt(x, y - 22)], '#9d9a8b');
    s.poly([pt(x - 13, y - 28), pt(x, y - 22), pt(x + 13, y - 30), pt(x + 1, y - 38)], '#d3cfbd');   // the chipped top
    // the star on the chip
    const cx = x + .5, cy = y - 30, star = [];
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 2.4 : 5.8; star.push(pt(cx + Math.cos(a) * r * 1.25, cy + Math.sin(a) * r * .62)); }
    s.poly(star, '#efe7c6', '#a39876', .8);
    s.line(x - 10, y - 15, x - 4, y - 12, '#8d8a7c', 1); s.line(x + 4, y - 8, x + 10, y - 12, '#86847a', 1);
    s.ellipse(x - 16, y + 1, 3, 1.6, '#aaa695'); s.ellipse(x + 15, y + 2, 2.2, 1.2, '#aaa695');
  },
  // Южный караван: a copper kumgan with a long spout, on a small striped rug
  ks_kumgan(s, p) {
    const {x, y} = p;
    s.shadow(x, y, 16, 6);
    s.poly([pt(x - 17, y - 1), pt(x, y + 7), pt(x + 17, y - 1), pt(x, y - 9)], '#c4553f');
    s.poly([pt(x - 13, y - 1), pt(x, y + 5), pt(x + 13, y - 1), pt(x, y - 7)], '#e2b35a');
    s.poly([pt(x - 9, y - 1), pt(x, y + 3), pt(x + 9, y - 1), pt(x, y - 5)], '#3f6f8a');
    // body, neck, lid
    s.ellipse(x, y - 9, 8.5, 9, '#c47a3c'); s.ellipse(x - 2.6, y - 11, 3.4, 5.5, '#e0a065');
    s.poly([pt(x - 3, y - 17), pt(x + 3, y - 17), pt(x + 2.4, y - 26), pt(x - 2.4, y - 26)], '#b56c32');
    s.ellipse(x, y - 26.5, 4.2, 1.6, '#d58d4c'); s.ellipse(x, y - 29, 2.4, 2.4, '#b56c32'); s.ellipse(x, y - 31.6, 1.2, 1.2, '#e0a065');
    // spout and handle
    const c = s.c; c.beginPath(); c.moveTo(x + 6, y - 10); c.quadraticCurveTo(x + 13, y - 14, x + 16, y - 27);
    c.strokeStyle = '#b56c32'; c.lineWidth = 2.4; c.lineCap = 'round'; c.stroke();
    arc(s, x - 8, y - 17, 5, 8, Math.PI * .45, Math.PI * 1.55, '#9b5a2a', 2);
    s.line(x - 7.5, y - 6, x + 7.5, y - 6, '#9b5a2a', 1);
  },
  // Морское побережье: an old anchor leaning on a coil of rope, on a patch of sand
  ks_anchor(s, p) {
    const {x, y} = p;
    s.shadow(x, y, 16, 6);
    s.ellipse(x, y, 17, 6.5, '#e3d6aa');
    for (let i = 0; i < 3; i++) s.ellipse(x + 7, y - 2 - i * 2.2, 7.5 - i * 1.4, 3.2 - i * .5, i % 2 ? '#c9ab72' : '#b89660');
    s.ellipse(x + 7, y - 7.6, 2.4, 1, '#8f7448');
    // shank, stock, crown with flukes, the ring
    s.line(x - 4, y - 1, x - 2, y - 38, '#5d6a6e', 3.4); s.line(x - 4.6, y - 1, x - 2.6, y - 38, '#7b888b', 1);
    s.line(x - 10, y - 31, x + 6, y - 33, '#8a6a45', 2.6);
    const c = s.c; c.beginPath(); c.moveTo(x - 14, y - 9); c.quadraticCurveTo(x - 4, y + 4, x + 6, y - 9);
    c.strokeStyle = '#5d6a6e'; c.lineWidth = 3.2; c.lineCap = 'round'; c.stroke();
    s.poly([pt(x - 16, y - 13), pt(x - 11, y - 8), pt(x - 15, y - 6)], '#5d6a6e'); s.poly([pt(x + 8, y - 13), pt(x + 3, y - 8), pt(x + 7, y - 6)], '#5d6a6e');
    arc(s, x - 2, y - 41, 3.2, 3.2, 0, Math.PI * 2, '#5d6a6e', 1.8);
    s.ellipse(x - 3, y - 20, 1.4, 2.4, '#a5693e'); s.ellipse(x - 12, y - 8, 1.2, 1, '#a5693e');   // rust
    s.line(x - 2, y - 38, x + 6, y - 9, '#b89660', 1.2);   // the rope from the ring to the coil
  },
  // Горное пастбище: the leader's brass bell on a red woven strap, hung on a post with a crossbar; it sways
  ks_yak_bell(s, p) {
    const {x, y} = p, sw = T(s, 1.7) * .16;
    s.shadow(x, y, 13, 5);
    rect(s, x - 2.5, y - 46, 5, 46, '#8f7451', 2); s.line(x - 1.4, y - 44, x - 1.4, y - 2, '#a98c63', 1);
    rect(s, x - 2, y - 46, 18, 4, '#8f7451', 1.5);
    const c = s.c; c.save(); c.translate(x + 12, y - 42); c.rotate(sw);
    s.line(0, 0, 0, 8, '#b5473b', 2.6); for (let i = 0; i < 3; i++) s.line(-1.3, 2 + i * 2.2, 1.3, 3 + i * 2.2, '#e7c66f', .9);
    s.poly([pt(-3, 8), pt(3, 8), pt(6.4, 21), pt(-6.4, 21)], '#d2a64a'); s.poly([pt(-3, 8), pt(-.6, 8), pt(-2.6, 21), pt(-6.4, 21)], '#e6c46e');
    s.ellipse(0, 21, 6.6, 2, '#a98236'); s.ellipse(0, 23, 1.6, 1.6, '#7d5e28');
    c.restore();
    tuft(s, x - 7, y + 1); tuft(s, x + 6, y + 2);
  },
  // Северная тайга: a birch-bark tuesok with its lid on a cedar stump, two cones beside it
  ks_tuesok(s, p) {
    const {x, y} = p;
    s.shadow(x, y, 15, 6);
    s.poly([pt(x - 13, y - 2), pt(x + 13, y - 2), pt(x + 13, y - 12), pt(x - 13, y - 12)], '#8a6a45');
    s.ellipse(x, y - 2, 13, 5, '#8a6a45'); s.ellipse(x, y - 12, 13, 5, '#c9a978');
    arc(s, x, y - 12, 9, 3.4, 0, Math.PI * 2, '#ae8b5c', 1); arc(s, x, y - 12, 4.5, 1.7, 0, Math.PI * 2, '#ae8b5c', 1);
    // the tuesok: a cylinder of birch bark with dark marks and a lid
    s.poly([pt(x - 7, y - 14), pt(x + 7, y - 14), pt(x + 7, y - 30), pt(x - 7, y - 30)], '#efe9d6');
    s.ellipse(x, y - 14, 7, 2.4, '#efe9d6');
    for (const [dx, dy, w] of [[-4, -18, 3], [2, -22, 4], [-2, -26, 2.5], [4, -16, 2]]) s.line(x + dx, y + dy, x + dx + w, y + dy, '#4a4a42', 1.2);
    s.line(x - 7, y - 21, x + 7, y - 21, '#c69a5a', 1.6);
    s.ellipse(x, y - 30, 7.6, 2.6, '#d9cfb4'); s.ellipse(x, y - 31, 7, 2.2, '#efe9d6'); rect(s, x - 2, y - 35, 4, 4, '#c69a5a', 1.2);
    for (const [dx, dy] of [[-17, 1], [-12, 4]]) { s.ellipse(x + dx, y + dy - 2, 2.6, 3.6, '#8b5e3a'); s.line(x + dx - 1.6, y + dy - 3, x + dx + 1.6, y + dy - 1, '#6b4426', .8); }
  },
  // Старая обсерватория: a stone sundial with hour marks and a brass gnomon
  ks_sundial(s, p) {
    const {x, y} = p;
    s.shadow(x, y, 15, 6);
    s.poly([pt(x - 6, y - 2), pt(x + 6, y - 2), pt(x + 5, y - 20), pt(x - 5, y - 20)], '#b9b7a6'); s.poly([pt(x + 1, y - 2), pt(x + 6, y - 2), pt(x + 5, y - 20), pt(x + 1, y - 20)], '#a3a191');
    s.ellipse(x, y - 2, 8, 3, '#a3a191');
    s.ellipse(x, y - 21, 15, 6.5, '#a3a191'); s.ellipse(x, y - 22.5, 15, 6.5, '#d6d3c1');
    for (let i = 0; i < 12; i++) { const a = Math.PI * (i / 6); s.line(x + Math.cos(a) * 11, y - 22.5 + Math.sin(a) * 4.8, x + Math.cos(a) * 13, y - 22.5 + Math.sin(a) * 5.6, '#7d7a6a', i % 3 ? .8 : 1.4); }
    s.poly([pt(x - 1, y - 22.5), pt(x + 9, y - 22.5), pt(x - 1, y - 33)], '#c99a46'); s.line(x - 1, y - 22.5, x - 1, y - 33, '#a07a32', 1);
    s.line(x - 1, y - 22.5, x - 11, y - 19.5, '#8f8c7c', 1.6);   // the gnomon's shadow
  },
  // Финал: the star-gazer's globe on a wooden stand with a brass meridian ring; it turns slowly
  ks_globe(s, p) {
    const {x, y} = p, turn = s.motion ? ((s.time || 0) * .35) % (Math.PI * 2) : .6;
    s.shadow(x, y, 15, 6);
    s.ellipse(x, y - 1, 11, 4, '#7d6040'); s.ellipse(x, y - 2.5, 11, 4, '#9a7a52');
    s.poly([pt(x - 2, y - 3), pt(x + 2, y - 3), pt(x + 1.4, y - 14), pt(x - 1.4, y - 14)], '#8a6a45');
    const gy = y - 31, R = 14;
    s.ellipse(x, gy, R, R, '#6f9fb4');
    const c = s.c; c.save(); c.beginPath(); c.ellipse(x, gy, R, R, 0, 0, Math.PI * 2); c.clip();
    for (const [lon, lat, w, h] of [[0, -5, 7, 5], [2.1, 4, 5, 6], [3.6, -2, 6, 4], [5, 7, 4, 3]]) {
      const a = lon + turn, vx = Math.sin(a);
      if (Math.cos(a) < -.15) continue;
      s.ellipse(x + vx * R * .78, gy + lat, w * Math.max(.3, Math.cos(a)), h, '#a9c186');
    }
    for (const [lon, lat] of [[1, -9], [2.8, 2], [4.4, -6], [5.6, 9], [.4, 6]]) {   // the gazer's stars painted on it
      const a = lon + turn; if (Math.cos(a) < 0) continue; s.ellipse(x + Math.sin(a) * R * .8, gy + lat, .9, .9, '#fff4c4');
    }
    s.ellipse(x - 5, gy - 6, 4, 3, '#ffffff33');
    c.restore();
    arc(s, x, gy, R + 2.5, R + 2.5, Math.PI * .62, Math.PI * 2.38, '#c99a46', 2);
    s.line(x, gy + R + 2.5, x, y - 14, '#8a6a45', 2);
    s.ellipse(x, gy - R - 2.5, 1.6, 1.6, '#c99a46');
  },
};

export const KEEPSAKES = {
  flood_meadows: 'ks_basket', steppe_kurgan: 'ks_stone_baba', stone_quarry: 'ks_star_stone', south_caravan: 'ks_kumgan',
  sea_coast: 'ks_anchor', mountain_pasture: 'ks_yak_bell', north_taiga: 'ks_tuesok', old_observatory: 'ks_sundial',
};
