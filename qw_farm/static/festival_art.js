/* Festival goods in the farm's world (qw_farm/festivals.py, docs/tasks/FARM_FESTIVALS_DESIGN.md 9.3): the decor that stands on
   cells (FESTIVAL_ART) and the dress that takes no cells (a garland on the fence, a cap of snow on the roof, little lamps by the
   paths, a bird on the fence). Drawn with the farm scene's own primitives (s.shadow, s.ellipse, s.line, s.poly) at the size of the
   farm's decor; p is the ground centre of the footprint. Colours follow the goods' icons (icons.svg). Motion only when s.motion. */
import {santa, krampus} from './new_year_guests.js';

const pt = (x, y) => ({x, y});
const T = (s, k = 1, ph = 0) => s.motion ? Math.sin((s.time || 0) * k + ph) : 0;
const SNOW = '#f4f7f8', SNOW_SHADE = '#d8e3ea', RED = '#d9553f', RED_DARK = '#b9432f', GOLD = '#e8c25a', BLUE = '#7fa3c4', GREEN = '#8fae6f';
const WOOD = '#a8714a', WOOD_LIGHT = '#c98a5a', WOOD_DARK = '#8a5a3a';
function curve(s, x0, y0, cx, cy, x1, y1, color, width) {
  const c = s.c; c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(cx, cy, x1, y1); c.strokeStyle = color; c.lineWidth = width; c.lineCap = 'round'; c.stroke();
}
function shape(s, d, fill, stroke, width = .8) {      // d: ['M', x, y, 'Q', cx, cy, x, y, 'L', x, y, …], closed and filled
  const c = s.c; c.beginPath();
  for (let i = 0; i < d.length;) {
    if (d[i] === 'M') { c.moveTo(d[i + 1], d[i + 2]); i += 3; }
    else if (d[i] === 'L') { c.lineTo(d[i + 1], d[i + 2]); i += 3; }
    else { c.quadraticCurveTo(d[i + 1], d[i + 2], d[i + 3], d[i + 4]); i += 5; }
  }
  c.closePath(); c.fillStyle = fill; c.fill();
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
}
function star(s, x, y, r, fill, stroke) {
  const q = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? r * .44 : r; q.push(pt(x + Math.cos(a) * d, y + Math.sin(a) * d)); }
  s.poly(q, fill, stroke, stroke ? .7 : 0);
}
function ball(s, x, y, rx, ry) { s.ellipse(x, y, rx, ry, SNOW_SHADE); s.ellipse(x - rx * .14, y - ry * .12, rx * .88, ry * .86, SNOW); }
function gift(s, x, y, w, h, color, ribbon) {         // y is the bottom; a lit front with a ribbon and a bow
  s.poly([pt(x - w / 2, y), pt(x + w / 2, y), pt(x + w / 2, y - h), pt(x - w / 2, y - h)], color);
  s.line(x, y - .4, x, y - h + .4, ribbon, 1.6); s.line(x - w / 2 + .6, y - h * .55, x + w / 2 - .6, y - h * .55, ribbon, 1.3);
  curve(s, x, y - h, x - 4, y - h - 4.4, x - .4, y - h - .6, ribbon, 1.2); curve(s, x, y - h, x + 4, y - h - 4.4, x + .4, y - h - .6, ribbon, 1.2);
}
function bow(s, x, y, k, color, dark) {
  shape(s, ['M', x, y, 'Q', x - 6 * k, y - 5 * k, x - 6 * k, y, 'Q', x - 5 * k, y + 3 * k, x, y], color);
  shape(s, ['M', x, y, 'Q', x + 6 * k, y - 5 * k, x + 6 * k, y, 'Q', x + 5 * k, y + 3 * k, x, y], color);
  s.ellipse(x, y, 1.5 * k, 1.5 * k, dark);
}
// A fir of three rounded tiers with snow on the boughs; y is the foot of the lowest tier.
function fir(s, x, y, k = 1) {
  for (const [ty, w, h] of [[0, 16, 19], [-11, 12.4, 17], [-21, 8.8, 15]]) {
    const b = y + ty * k, W = w * k, H = h * k;
    shape(s, ['M', x, b - H, 'Q', x - W * .34, b - H * .4, x - W, b, 'Q', x - W * .5, b + 2.6 * k, x, b + 1.4 * k, 'Q', x + W * .5, b + 2.6 * k, x + W, b, 'Q', x + W * .34, b - H * .4, x, b - H], '#6f9a5f');
    shape(s, ['M', x, b - H, 'Q', x - W * .34, b - H * .4, x - W, b, 'Q', x - W * .5, b + 2.6 * k, x, b + 1.4 * k], '#86b071');
    curve(s, x - W + 1.4 * k, b - .5 * k, x - W * .62, b - H * .22, x - W * .34, b - H * .44, SNOW, 2 * k);
    curve(s, x + W - 1.4 * k, b - .5 * k, x + W * .64, b - H * .2, x + W * .4, b - H * .38, SNOW_SHADE, 1.6 * k);
  }
}
const BULBS = [GOLD, RED, '#9fc6e8', '#f6f2e6'];
function bulb(s, x, y, i, r = 1.3) {
  const on = !s.motion || Math.sin((s.time || 0) * 2.2 + i * 1.9) > -.45;
  if (on && (s.lighting?.darkness || 0) > .15) s.ellipse(x, y, r * 2.3, r * 2.3, '#ffe6a03a');
  s.ellipse(x, y, r, r, on ? BULBS[i % 4] : '#8b8f7c');
}

export const FESTIVAL_ART = {
  // Ёлочка в кадке: a dressed fir in a red-ribboned tub
  fest_ny_fir(s, p) {
    const {x, y} = p;
    s.shadow(x, y, 15, 5.4);
    s.line(x, y - 10, x, y - 18, '#8a6a45', 4);
    s.poly([pt(x - 8.6, y), pt(x + 8.6, y), pt(x + 10.6, y - 11), pt(x - 10.6, y - 11)], WOOD_LIGHT);
    s.poly([pt(x + 2, y), pt(x + 8.6, y), pt(x + 10.6, y - 11), pt(x + 2.4, y - 11)], '#b87a4c');
    s.ellipse(x, y, 8.6, 2.6, '#b87a4c'); s.ellipse(x, y - 11, 10.6, 3.4, WOOD); s.ellipse(x, y - 11.4, 8.4, 2.4, SNOW);
    curve(s, x - 9.6, y - 6, x, y - 2.6, x + 9.6, y - 6, RED, 2.2); bow(s, x, y - 4.2, .8, RED, RED_DARK);
    fir(s, x, y - 15);
    // beads, balls and a star
    curve(s, x - 11, y - 17.4, x, y - 13.4, x + 11.6, y - 18.6, GOLD, .9); curve(s, x - 8, y - 28, x, y - 24.6, x + 8.4, y - 29, GOLD, .9);
    [[-7.6, -19.4, RED], [1.6, -17.4, BLUE], [8.6, -20, '#e7a8b5'], [-4, -29, '#e7a8b5'], [4.4, -28, RED], [-.6, -38, BLUE]].forEach(([dx, dy, col]) => {
      s.ellipse(x + dx, y + dy, 2.1, 2.1, col); s.ellipse(x + dx - .7, y + dy - .7, .6, .6, '#ffffffb0');
    });
    [[-2.6, -23], [6, -24], [-5.4, -34], [2.6, -34.4]].forEach(([dx, dy], i) => bulb(s, x + dx, y + dy, i));
    star(s, x, y - 52, 5, '#f0c95a', '#c9a240');
  },
  // Снеговик: a bucket-blue top hat, a carrot, a red scarf whose tail moves in the wind
  fest_ny_snowman(s, p) {
    const {x, y} = p, w = T(s, 2) * 1.2;
    s.shadow(x, y, 14, 5); s.ellipse(x, y - .6, 14, 4.2, SNOW_SHADE);
    ball(s, x, y - 10.4, 11.6, 10.2);
    s.line(x - 7, y - 26, x - 16, y - 31.6, '#8a6a45', 1.8); s.line(x - 13, y - 29.8, x - 14.4, y - 34.6, '#8a6a45', 1.2);
    s.line(x + 7, y - 26, x + 15.4, y - 20, '#8a6a45', 1.8); s.line(x + 12.6, y - 22, x + 16.4, y - 23.8, '#8a6a45', 1.2);
    ball(s, x, y - 24.6, 8.6, 7.6);
    s.ellipse(x + .2, y - 22.6, 1.1, 1.1, '#3d4a3f'); s.ellipse(x + .2, y - 18.4, 1.1, 1.1, '#3d4a3f'); s.ellipse(x + .2, y - 11, 1.2, 1.2, '#3d4a3f');
    ball(s, x, y - 37, 7, 6.6);
    s.ellipse(x - 2.4, y - 38.6, 1.1, 1.3, '#2f3338'); s.ellipse(x + 2.6, y - 38.6, 1.1, 1.3, '#2f3338');
    s.ellipse(x - 2.1, y - 39, .35, .35, '#fff'); s.ellipse(x + 2.9, y - 39, .35, .35, '#fff');
    s.poly([pt(x + .4, y - 37.4), pt(x + 8.6, y - 35.6), pt(x + .4, y - 34.8)], '#e8955a');
    for (const [dx, dy] of [[-3, -33.6], [-1.2, -32.8], [.8, -32.6], [2.6, -33]]) s.ellipse(x + dx, y + dy, .6, .6, '#2f3338');
    // the scarf
    shape(s, ['M', x - 6.6, y - 32.4, 'Q', x, y - 28.6, x + 6.6, y - 32.4, 'L', x + 6.4, y - 29, 'Q', x, y - 25.6, x - 6.4, y - 29], RED);
    shape(s, ['M', x + 2.6, y - 29.4, 'L', x + 6, y - 30, 'Q', x + 7 + w, y - 24, x + 8.4 + w, y - 18, 'L', x + 4.8 + w, y - 17.4, 'Q', x + 4 + w * .6, y - 24, x + 2.6, y - 29.4], '#c9473a');
    s.line(x + 4.6 + w * .5, y - 22.4, x + 7.4 + w * .6, y - 23, '#f4ede0', 1); s.line(x + 4.8 + w * .8, y - 19.8, x + 8 + w, y - 20.4, '#f4ede0', 1);
    // the hat
    s.ellipse(x, y - 42.4, 8.8, 2.6, '#5f7f9a');
    s.poly([pt(x - 5.6, y - 42.8), pt(x + 5.6, y - 42.8), pt(x + 6, y - 53), pt(x - 6, y - 53)], BLUE);
    s.poly([pt(x + 1.6, y - 42.4), pt(x + 5.6, y - 42.8), pt(x + 6, y - 53), pt(x + 1.8, y - 52.6)], '#6d91b3');
    s.ellipse(x, y - 53, 6, 1.9, '#93b4d0'); s.line(x - 5.6, y - 44.6, x + 5.6, y - 44.6, RED, 2.2);
  },
  // Сани с подарками: red runners' sleigh in the farm's perspective, a gold rail and three gifts
  fest_ny_sleigh(s, p) {
    const {x, y} = p;
    s.shadow(x, y + 1, 19, 6.6);
    // the far runner, then the near one
    curve(s, x - 9, y - 6, x + 6, y + 1.4, x + 19, y - 3, WOOD_DARK, 2); curve(s, x + 19, y - 3, x + 23, y - 5, x + 20.6, y - 9, WOOD_DARK, 2);
    curve(s, x - 18, y - 1.6, x - 2, y + 7.4, x + 11, y + 3, WOOD, 2.4); curve(s, x + 11, y + 3, x + 15.6, y + .6, x + 13, y - 4, WOOD, 2.4);
    for (const [ax, ay] of [[-12, 1.2], [4, 5]]) s.line(x + ax, y + ay, x + ax + 1, y + ay - 7, WOOD, 2);
    // the back of the sleigh, the gifts behind the near side
    shape(s, ['M', x - 18, y - 7, 'L', x - 9, y - 11.6, 'Q', x - 9.4, y - 25, x - 15.4, y - 27.6, 'Q', x - 21, y - 25, x - 20.4, y - 17, 'Q', x - 19.8, y - 11, x - 18, y - 7], RED_DARK);
    curve(s, x - 20.4, y - 18, x - 20.4, y - 26.4, x - 14.6, y - 27.4, GOLD, 1.4);
    gift(s, x - 6, y - 11, 10, 13, GREEN, RED); gift(s, x + 4.6, y - 7.4, 10, 11, BLUE, GOLD); gift(s, x - .6, y - 5.6, 8, 8, '#f1e6c9', RED);
    // the near side: a sweeping red board with a gold rail
    shape(s, ['M', x - 19.6, y - 14, 'Q', x - 8, y - 8.6, x + 6, y - 5, 'Q', x + 12.6, y - 6.4, x + 15.4, y - 12.6, 'Q', x + 17.6, y - 5, x + 12.6, y - .6, 'Q', x + 7, y + 3.4, x + 1, y + 1.6, 'Q', x - 10, y - 1.6, x - 17.6, y - 5.4, 'Q', x - 20, y - 8, x - 19.6, y - 14], RED);
    shape(s, ['M', x + 6, y - 5, 'Q', x + 12.6, y - 6.4, x + 15.4, y - 12.6, 'Q', x + 17.6, y - 5, x + 12.6, y - .6, 'Q', x + 9.6, y + 1.8, x + 6.6, y + 2.4], '#c9473a');
    curve(s, x - 19.4, y - 13.4, x - 7, y - 7.6, x + 6, y - 4.6, GOLD, 1.5); curve(s, x + 6, y - 4.6, x + 12.4, y - 6, x + 15.2, y - 12, GOLD, 1.5);
    star(s, x - 6, y - 3.8, 2.6, GOLD); s.ellipse(x + 15.4, y - 13, 1.6, 1.6, GOLD);
    s.ellipse(x - 14, y - 26.8, 3.4, 1.2, SNOW);
  },
  // Заморский шар-диковинка: a snow globe with a lit little house, the snow falls inside
  fest_ny_ball(s, p) {
    const {x, y} = p, c = s.c, cy = y - 24;
    s.shadow(x, y, 14, 5);
    s.poly([pt(x - 12, y - 1), pt(x + 12, y - 1), pt(x + 9.4, y - 10), pt(x - 9.4, y - 10)], WOOD);
    s.poly([pt(x + 2, y - 1), pt(x + 12, y - 1), pt(x + 9.4, y - 10), pt(x + 2, y - 10)], '#97623e');
    s.ellipse(x, y - 1, 12, 3.4, '#97623e'); curve(s, x - 10.8, y - 5, x, y - 1.4, x + 10.8, y - 5, '#d9a650', 1.6); s.ellipse(x, y - 10, 9.6, 2.8, WOOD_DARK);
    s.ellipse(x, cy, 15, 15, '#cfe3ea');
    c.save(); c.beginPath(); c.ellipse(x, cy, 14.4, 14.4, 0, 0, Math.PI * 2); c.clip();
    s.ellipse(x, cy + 13, 17, 7.4, SNOW); s.ellipse(x - 6, cy + 9.4, 7, 2.6, '#ffffff');
    s.poly([pt(x - 7, cy + 9), pt(x + 3, cy + 9), pt(x + 3, cy + 1), pt(x - 7, cy + 1)], GOLD);
    s.poly([pt(x - 8.8, cy + 1.6), pt(x - 2, cy - 5), pt(x + 4.8, cy + 1.6)], '#c9604f'); curve(s, x - 7.4, cy, x - 2, cy - 5, x + 3.4, cy, SNOW, 1.4);
    s.poly([pt(x - 3.6, cy + 9), pt(x - .6, cy + 9), pt(x - .6, cy + 4.4), pt(x - 3.6, cy + 4.4)], WOOD_DARK);
    s.poly([pt(x + 6, cy + 9), pt(x + 12.4, cy + 9), pt(x + 9.2, cy + .6)], '#6f9a5f'); s.poly([pt(x + 6.8, cy + 4.4), pt(x + 11.6, cy + 4.4), pt(x + 9.2, cy - 2.6)], '#7fae6c');
    for (let i = 0; i < 9; i++) {
      const f = ((s.motion ? (s.time || 0) * .12 : 0) + i * .37) % 1;
      s.ellipse(x - 12 + (i * 7.7) % 24 + T(s, 1.1, i) * 1.4, cy - 13 + f * 21, .95, .95, '#ffffff');
    }
    c.restore();
    curve(s, x - 11, cy - 4, x - 9.4, cy - 11.4, x - 3, cy - 12.6, '#ffffffc0', 2);
    c.beginPath(); c.ellipse(x, cy, 15, 15, 0, 0, Math.PI * 2); c.strokeStyle = '#a9c4cf'; c.lineWidth = 1; c.stroke();
  },
  // Ёлочная игрушка года: a big gold ball with a red star, hung on a little stand of its own
  fest_ny_year_toy(s, p) {
    const {x, y} = p, w = T(s, 1.3) * .05, c = s.c;
    s.shadow(x, y, 13, 4.6);
    s.ellipse(x, y - 1, 12, 3.6, WOOD_DARK); s.ellipse(x, y - 2.6, 12, 3.6, WOOD_LIGHT);
    s.line(x + 9.6, y - 3, x + 9.6, y - 45, WOOD, 3); s.line(x + 8.8, y - 4, x + 8.8, y - 44, WOOD_LIGHT, 1);
    curve(s, x + 9.6, y - 45, x + 9, y - 52, x - .4, y - 51, WOOD, 2.8); s.ellipse(x - .6, y - 51, 1.7, 1.7, GOLD);
    c.save(); c.translate(x - .6, y - 50); c.rotate(w);
    s.line(0, 0, 0, 7, '#b08a5e', 1); bow(s, 0, 8.4, .95, RED, RED_DARK);
    s.poly([pt(-3.4, 9.4), pt(3.4, 9.4), pt(3.4, 13.4), pt(-3.4, 13.4)], '#d9a650');
    s.ellipse(0, 25, 12.6, 12.6, '#d4ab42'); s.ellipse(-1.2, 24, 11, 11, GOLD);
    star(s, 0, 25.4, 7.4, RED, RED_DARK);
    curve(s, -9, 21, -7, 15.6, -2.6, 14.4, '#fff4cc', 2);
    c.restore();
  },
  // Колокольчик Крампуса: a gold bell on a chain under a dark beam with goat horns
  fest_ny_krampus_bell(s, p) {
    const {x, y} = p, c = s.c;
    s.shadow(x, y, 15, 5);
    for (const k of [-1, 1]) {
      s.line(x + k * 12, y + 1, x + k * 12, y - 36, '#433026', 3.4); s.line(x + k * 12 - .9, y, x + k * 12 - .9, y - 35, '#5d4337', 1.1);
      s.ellipse(x + k * 12, y + .6, 4, 1.6, SNOW_SHADE);
      // the horns grow from the beam's ends, ridged like the ones he wears
      shape(s, ['M', x + k * 9, y - 38, 'Q', x + k * 19, y - 39, x + k * 19.6, y - 51, 'Q', x + k * 14.6, y - 45, x + k * 8.6, y - 43.4], '#ddcfae');
      for (const [ax, ay, bx, by] of [[11.6, -38.4, 11, -42.8], [14.6, -39.6, 13.6, -44], [17.2, -42.4, 15.6, -46]]) s.line(x + k * ax, y + ay, x + k * bx, y + by, '#b49f74', .8);
    }
    s.poly([pt(x - 14.6, y - 36), pt(x + 14.6, y - 36), pt(x + 14.6, y - 42), pt(x - 14.6, y - 42)], '#433026'); s.line(x - 14, y - 41.4, x + 14, y - 41.4, '#5d4337', 1.2);
    for (const dx of [-8, 0, 8]) s.ellipse(x + dx, y - 39, 1.2, 1.2, '#a3a9b1');
    c.save(); c.translate(x, y - 36); c.rotate(T(s, 1.6) * .07);
    s.ellipse(0, 2, 1.5, 2.2, '#a3a9b1'); s.ellipse(0, 2, .7, 1.2, '#433026'); s.ellipse(0, 5.4, 1.5, 2.2, '#a3a9b1'); s.ellipse(0, 5.4, .7, 1.2, '#433026');
    s.ellipse(0, 27, 2.6, 2.8, '#433026');
    shape(s, ['M', 0, 7, 'Q', -8, 8, -8.4, 17, 'Q', -8.6, 22, -11.4, 25, 'Q', 0, 29, 11.4, 25, 'Q', 8.6, 22, 8.4, 17, 'Q', 8, 8, 0, 7], '#e2b04a');
    shape(s, ['M', 0, 7, 'Q', 8, 8, 8.4, 17, 'Q', 8.6, 22, 11.4, 25, 'Q', 6, 27.2, 1, 27, 'Q', 3.4, 17, 0, 7], '#c4912f');
    curve(s, -5.2, 12, -6.2, 16, -6, 21, '#f6dc8c', 1.8); curve(s, -11, 24.8, 0, 28.8, 11, 24.8, '#a87a24', 1.6);
    c.restore();
  },
  // Мешок Санты: a tied sack, two gifts and a candy cane peeking out
  fest_ny_santa_sack(s, p) {
    const {x, y} = p, c = s.c;
    s.shadow(x, y, 16, 5.6);
    gift(s, x - 5.6, y - 26, 9, 12, RED, SNOW); gift(s, x + 2.4, y - 26, 8, 15, '#3f7a54', '#e7c56c');
    c.save(); c.lineCap = 'butt'; c.beginPath(); c.moveTo(x + 9, y - 25); c.lineTo(x + 9, y - 37); c.quadraticCurveTo(x + 9.4, y - 42, x + 13, y - 41); c.quadraticCurveTo(x + 15.6, y - 40, x + 14.8, y - 36.4);
    c.strokeStyle = SNOW; c.lineWidth = 2.8; c.stroke(); c.setLineDash([2.2, 2.4]); c.strokeStyle = '#d23a32'; c.stroke(); c.restore();
    shape(s, ['M', x - 9, y - 25, 'Q', x - 17, y - 15, x - 14.6, y - 5, 'Q', x - 12, y + 2, x, y + 2, 'Q', x + 12, y + 2, x + 14.6, y - 5, 'Q', x + 17, y - 15, x + 9, y - 25], '#a9875b');
    shape(s, ['M', x + 4.4, y - 25, 'Q', x + 11, y - 14, x + 8.4, y - 4, 'Q', x + 7, y + .6, x + 1, y + 2, 'Q', x + 12, y + 2, x + 14.6, y - 5, 'Q', x + 17, y - 15, x + 9, y - 25], '#8c6d47');
    s.poly([pt(x - 9.4, y - 10), pt(x - 3, y - 9), pt(x - 3, y - 2.6), pt(x - 9.4, y - 3.6)], '#c9a878'); s.line(x - 8.6, y - 9, x - 3.8, y - 8.2, '#8c6d47', .7); s.line(x - 8.6, y - 4.4, x - 3.8, y - 3.6, '#8c6d47', .7);
    curve(s, x - 6, y - 21, x - 9.6, y - 16, x - 10.4, y - 12, '#8c6d47', .9); curve(s, x + 1, y - 21, x + 1.6, y - 15, x - .4, y - 9, '#8c6d47', .9);
    shape(s, ['M', x - 10.6, y - 28, 'Q', x, y - 23.6, x + 10.6, y - 28, 'L', x + 8.8, y - 23.6, 'Q', x, y - 20, x - 8.8, y - 23.6], '#8c6d47');
    curve(s, x - 9, y - 24.6, x, y - 20.6, x + 9, y - 24.6, '#e7c56c', 2);
    curve(s, x + 1, y - 22.4, x - 1, y - 18, x - 4.4, y - 16, '#e7c56c', 1.7); curve(s, x + 1, y - 22.4, x + 3.6, y - 18.6, x + 6.6, y - 17, '#e7c56c', 1.7);
  },
  // Санта и Крампус в гостях (2×2): both at a little tea table by the fir; steam over the cups
  fest_ny_santa_visit(s, p) {
    const {x, y} = p, c = s.c;
    s.shadow(x, y, 40, 17); s.ellipse(x, y, 40, 17, '#e9f0f4'); s.ellipse(x - 3, y - 1.4, 35, 14, SNOW);
    // the fir stands behind them
    s.line(x, y - 9, x, y - 14, '#8a6a45', 4); fir(s, x, y - 13, 1.15);
    [[-9, -18, RED], [7, -17.4, GOLD], [0, -26, BLUE], [-5, -34, GOLD], [5.6, -32, RED]].forEach(([dx, dy, col]) => s.ellipse(x + dx, y + dy, 2, 2, col));
    [[-3, -19], [11, -21], [-8, -29], [3, -40]].forEach(([dx, dy], i) => bulb(s, x + dx, y + dy, i));
    star(s, x, y - 56, 5.4, '#f0c95a', '#c9a240');
    c.save(); c.translate(x - 21, y + 1); santa(s, 'stand'); c.restore();
    c.save(); c.translate(x + 21, y + 1); krampus(s, 'stand'); c.restore();
    // the table: a round board with a cloth, a teapot, two cups and gingerbread
    s.ellipse(x, y + 9, 10, 3.6, '#41623524');
    s.line(x - 6, y + 8, x - 6, y, WOOD_DARK, 2); s.line(x + 6, y + 8, x + 6, y, WOOD_DARK, 2);
    shape(s, ['M', x - 11, y - 1, 'Q', x - 11, y + 4.4, x - 9.6, y + 5, 'Q', x, y + 8.4, x + 9.6, y + 5, 'Q', x + 11, y + 4.4, x + 11, y - 1], '#d0453a');
    curve(s, x - 9.8, y + 3.6, x, y + 7, x + 9.8, y + 3.6, SNOW, 1);
    s.ellipse(x, y - 1, 11, 4, '#e0614f'); s.ellipse(x, y - 1.4, 9, 3, '#f4ede0');
    s.ellipse(x, y - 4.6, 3.6, 3.2, BLUE); s.ellipse(x, y - 7.6, 1.6, .8, '#93b4d0'); s.ellipse(x, y - 8.6, .7, .7, GOLD); curve(s, x + 3, y - 4, x + 5.6, y - 5, x + 6, y - 7.6, BLUE, 1.3); curve(s, x - 3, y - 6, x - 6.4, y - 5.6, x - 3.4, y - 3, BLUE, 1);
    for (const dx of [-6.6, 7]) {
      s.poly([pt(x + dx - 1.7, y - 3), pt(x + dx + 1.7, y - 3), pt(x + dx + 1.2, y - .2), pt(x + dx - 1.2, y - .2)], '#ffffff'); s.ellipse(x + dx, y - 3, 1.7, .7, '#b8763f');
      const f = s.motion ? ((s.time || 0) * .4 + (dx > 0 ? .5 : 0)) % 1 : .4;
      s.ellipse(x + dx + T(s, 1.6, dx) * 1.2, y - 6 - f * 8, 1 + f, 1 + f, `rgba(255,255,255,${(.7 * (1 - f)).toFixed(2)})`);
    }
    s.ellipse(x - 2.4, y + .6, 1.5, .8, '#b8763f'); s.ellipse(x + 2.6, y + .7, 1.5, .8, '#b8763f');
  },
};

/* ---------- the dress: owned things that take no cells ---------- */
const along = (a, b, t, z) => pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - z);
// a string from post to post under the top rail; returns the point on it at t
function string(s, a, b, z, sag, color, width) {
  const m = along(a, b, .5, z - sag * 2), p0 = along(a, b, 0, z), p1 = along(a, b, 1, z);
  curve(s, p0.x, p0.y, m.x, m.y, p1.x, p1.y, color, width);
  return t => pt((1 - t) ** 2 * p0.x + 2 * t * (1 - t) * m.x + t * t * p1.x, (1 - t) ** 2 * p0.y + 2 * t * (1 - t) * m.y + t * t * p1.y);
}
const MITTENS = [RED, BLUE, GREEN];
/** The fence between two posts: a and b are the posts' feet, i counts the span from the corner, gate marks the span next to the entry. */
export function dressFence(s, a, b, i, worn, gate = false) {
  if (worn.includes('fest_ny_icicles') && i % 2 === 0) {
    const at = string(s, a, b, 17.4, 1.6, '#8a6a45', 1.3);
    for (let k = 0; k < 6; k++) {
      const q = at((k + .5) / 6), len = [7, 10.4, 6, 9, 11, 7.4][(k + i) % 6];
      s.poly([pt(q.x - 1.7, q.y), pt(q.x + 1.7, q.y), pt(q.x, q.y + len)], '#c4dfe9', '#9cc0d0', .5); s.line(q.x - .6, q.y + .6, q.x - .3, q.y + len * .6, '#f8fcfe', .8);
    }
    for (let k = 1; k < 6; k += 2) { const q = at(k / 6); bulb(s, q.x, q.y + .4, k + i, 1.5); }
  }
  if (worn.includes('fest_ny_mitten_garland') && i % 2 === 1) {
    const at = string(s, a, b, 18, 1.8, '#8a6a45', 1.3);
    for (let k = 0; k < 3; k++) {
      const q = at((k + .7) / 3.4), f = T(s, 1.7, k + i) * .8, col = MITTENS[(k + i) % 3], m = k % 2 ? -1 : 1;
      s.line(q.x, q.y - .8, q.x, q.y + 1.4, '#e3d3ac', 1.6);
      s.ellipse(q.x + f * .5 + m * 3.2, q.y + 5.6, 1.7, 2.1, col);
      shape(s, ['M', q.x - 2.9, q.y + 1, 'L', q.x + 2.9, q.y + 1, 'Q', q.x + 3.6 + f, q.y + 10.6, q.x + f, q.y + 10.8, 'Q', q.x - 3.6 + f, q.y + 10.6, q.x - 2.9, q.y + 1], col);
      s.line(q.x - 2.7, q.y + 1.9, q.x + 2.7, q.y + 1.9, '#f4ede0', 1.7); s.ellipse(q.x + f * .6, q.y + 6.6, .9, .9, '#f4ede0');
    }
  }
  if (gate && worn.includes('fest_ny_scarf_post')) scarfPost(s, gate === 'end' ? b : a);
}
// the scarf with deer wound round a gate post
function scarfPost(s, q) {
  const f = T(s, 1.8) * 1.1, {x, y} = q;
  shape(s, ['M', x + .6, y - 13, 'L', x + 4.6, y - 14, 'Q', x + 6 + f, y - 7, x + 7.4 + f, y - .6, 'L', x + 3 + f, y + .2, 'Q', x + 2 + f * .5, y - 6, x + .6, y - 13], '#b9513f');
  s.line(x + 2 + f * .5, y - 6.4, x + 6 + f * .7, y - 7.2, '#f4ede0', 1); s.line(x + 2.6 + f * .8, y - 3.2, x + 6.6 + f, y - 4, '#f4ede0', 1);
  for (const k of [0, 1.4, 2.8]) s.line(x + 3.6 + f + k, y - .2, x + 3.8 + f + k, y + 2, '#c9604f', .8);
  s.poly([pt(x - 4.4, y - 11.4), pt(x + 4.4, y - 11.4), pt(x + 4.6, y - 17), pt(x - 4.6, y - 17)], '#c9604f'); s.ellipse(x, y - 17, 4.6, 1.5, '#d97a69'); s.ellipse(x, y - 11.4, 4.4, 1.4, '#c9604f');
  s.line(x - 4, y - 12.4, x + 4, y - 12.4, '#f4ede0', .8); s.line(x - 4.2, y - 16, x + 4.2, y - 16, '#f4ede0', .8);
  for (const dx of [-2.2, 1.8]) { s.line(x + dx - 1, y - 14, x + dx + 1, y - 14, '#f4ede0', .9); s.line(x + dx + 1, y - 14, x + dx + 1.5, y - 15.2, '#f4ede0', .7); s.line(x + dx - .8, y - 14, x + dx - .8, y - 13, '#f4ede0', .6); s.line(x + dx + .8, y - 14, x + dx + .8, y - 13, '#f4ede0', .6); }
}
/** Фонарики вдоль дорожки: a knee-high lamp in the snow; its light joins the scene's lanterns after dusk. */
export function pathLamp(s, p) {
  const {x, y} = p, night = (s.lighting?.darkness || 0) > .15;
  s.shadow(x, y, 4.6, 2); s.lampPool(x, y, .75); s.ellipse(x, y, 4, 1.6, SNOW_SHADE);
  s.line(x, y - 1, x, y - 11, '#5f6f66', 1.9);
  s.poly([pt(x - 3, y - 11), pt(x + 3, y - 11), pt(x + 3.4, y - 18), pt(x - 3.4, y - 18)], night ? '#ffeeb0' : '#f6dc8a', '#5f6f66', .9);
  if (night) s.ellipse(x, y - 14, 1, 2, '#fff8dc');
  s.poly([pt(x - 4.8, y - 18), pt(x + 4.8, y - 18), pt(x + 2, y - 21.4), pt(x - 2, y - 21.4)], '#5f6f66'); s.ellipse(x, y - 21, 2.8, 1.3, SNOW);
  s.lanternLights?.push({x, y: y + 28.6, ground: true});   // the halo sprite sits 43 above its point: that is the glass
}
/** Снегирь: the approved figure (scripts/art/village/fest_characters.js), feet at (0,0), facing right; hop lifts it with open wings. */
export function bullfinch(s, hop = 0) {
  const y = -hop, F = {back: '#7d8796', wing: '#2f3338', bar: '#f3efe8', breast: '#e0524a', cap: '#262a2f', leg: '#5a4a42'};
  if (hop) { s.line(-.8, y - 2.6, -1.6, y - 1, F.leg, .9); s.line(1.2, y - 2.6, .9, y - .8, F.leg, .9); }
  else { s.line(-.8, y - 2.6, -1.1, 0, F.leg, .9); s.line(1.2, y - 2.6, 1.4, 0, F.leg, .9); }
  s.poly([pt(-5.4, y - 6.6), pt(-10.6, y - (hop ? 9.4 : 8.2)), pt(-10.2, y - (hop ? 6.6 : 5.4)), pt(-5, y - 4.4)], F.wing);
  s.ellipse(-4.4, y - 5.2, 2.2, 1.6, F.bar); s.ellipse(-.6, y - 7.4, 6, 5.4, F.back); s.ellipse(1.6, y - 6.2, 5, 4.6, F.breast); s.ellipse(.2, y - 3.2, 3.4, 1.6, F.bar);
  if (hop) { s.ellipse(-2.8, y - 10.6, 4.6, 2.2, F.wing); s.line(-6, y - 10.4, .4, y - 11.6, F.bar, 1); }
  else { s.ellipse(-2.2, y - 7.6, 4.6, 2.6, F.wing); s.line(-5.6, y - 8.2, .8, y - 8.6, F.bar, 1.1); }
  s.ellipse(3.6, y - 10.8, 3.8, 3.5, F.breast); s.ellipse(3.2, y - 12.4, 3.9, 2.4, F.cap); s.ellipse(6.2, y - 11, 1.6, 1.5, F.cap);
  s.poly([pt(7.2, y - 11.9), pt(9.4, y - 11), pt(7.2, y - 10.1)], F.cap);
  s.ellipse(5, y - 11.8, .85, .85, '#5c636c'); s.ellipse(5, y - 11.8, .6, .6, '#141618'); s.ellipse(5.2, y - 12, .2, .2, '#fff');
}
/** The bird on the fence: it sits on one post, then hops to the next one (posts: feet of three posts, screen order). */
export function bullfinchOnFence(s, posts) {
  const STAY = 7, HOP = .9, t = s.motion ? (s.time || 0) : 0, n = posts.length * 2 - 2, step = Math.floor(t / STAY), at = k => { const j = k % n; return j < posts.length ? j : n - j; };
  const from = posts[at(step)], to = posts[at(step + 1)], left = STAY - t % STAY, f = left < HOP ? 1 - left / HOP : 0, c = s.c;
  const x = from.x + (to.x - from.x) * f, y = from.y + (to.y - from.y) * f - 19.6 - Math.sin(f * Math.PI) * 9;
  c.save(); c.translate(x, y); if (to.x < from.x) c.scale(-1, 1); c.scale(1.15, 1.15); bullfinch(s, f > 0 ? .8 : 0); c.restore();
}
/** The same bird as markup for the village (a DOM figure beside the player): feet at (0,0), facing right; .vb-fly opens the wing. */
export const BULLFINCH_SVG = '<svg viewBox="-12 -17 24 18" aria-hidden="true" focusable="false"><path class="vb-sit" d="M-.8-2.6-1.1 0M1.2-2.6 1.4 0" stroke="#5a4a42" stroke-width=".9" stroke-linecap="round"/>' +
  '<path d="M-5.4-6.6-10.6-8.4-10.2-5.6-5-4.4Z" fill="#2f3338"/><ellipse cx="-4.4" cy="-5.2" rx="2.2" ry="1.6" fill="#f3efe8"/><ellipse cx="-.6" cy="-7.4" rx="6" ry="5.4" fill="#7d8796"/>' +
  '<ellipse cx="1.6" cy="-6.2" rx="5" ry="4.6" fill="#e0524a"/><ellipse cx=".2" cy="-3.2" rx="3.4" ry="1.6" fill="#f3efe8"/>' +
  '<g class="vb-sit"><ellipse cx="-2.2" cy="-7.6" rx="4.6" ry="2.6" fill="#2f3338"/><path d="M-5.6-8.2.8-8.6" stroke="#f3efe8" stroke-width="1.1" stroke-linecap="round"/></g>' +
  '<g class="vb-fly"><ellipse cx="-3.4" cy="-11.4" rx="5.4" ry="2.4" transform="rotate(28 -3.4 -11.4)" fill="#2f3338"/><path d="M-7.4-12.6.2-9.4" stroke="#f3efe8" stroke-width="1.1" stroke-linecap="round"/></g>' +
  '<ellipse cx="3.6" cy="-10.8" rx="3.8" ry="3.5" fill="#e0524a"/><ellipse cx="3.2" cy="-12.4" rx="3.9" ry="2.4" fill="#262a2f"/><ellipse cx="6.2" cy="-11" rx="1.6" ry="1.5" fill="#262a2f"/>' +
  '<path d="M7.2-11.9 9.4-11 7.2-10.1Z" fill="#262a2f"/><circle cx="5" cy="-11.8" r=".85" fill="#5c636c"/><circle cx="5" cy="-11.8" r=".6" fill="#141618"/><circle cx="5.2" cy="-12" r=".2" fill="#fff"/></svg>';
