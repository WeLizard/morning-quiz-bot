// Preview sheet of the far lands' keepsakes (qw_farm/static/keepsake_art.js, §4а.9 part 4) on farm grass: each one large,
// then a strip at the farm's own scale next to farm decor (basket, lantern, scarecrow, garden clock) to judge the size.
// Run by preview_keepsakes.py; the night is the farm's dusk tint laid over the same drawing.
import {makeS} from './common.js';
import {specialDecor} from '/static/scene_expansion.js';
import {KEEPSAKE_ART} from '/static/keepsake_art.js';

const NAMES = {ks_basket: 'Корзина Варвары', ks_stone_baba: 'Каменная баба', ks_star_stone: 'Камень со звездой',
  ks_kumgan: 'Медный кумган', ks_anchor: 'Якорь с косы', ks_yak_bell: 'Колокольчик яка', ks_tuesok: 'Кедровый туесок',
  ks_sundial: 'Солнечные часы', ks_globe: 'Глобус звездочёта'};

function grass(s, cx, cy, n) {
  for (let x = -n; x <= n; x++) for (let y = -n; y <= n; y++) {
    const c = s.c; c.save(); c.translate(cx, cy); s.tile(x - .5, y - .5, (x + y) % 2 ? '#b9cf93' : '#b3c98c'); c.restore();
  }
}

/** One keepsake alone on a transparent canvas (for the scene preview), zoom z. */
function single(id, z) {
  const cv = document.createElement('canvas'); cv.width = 60 * z; cv.height = 64 * z;
  const c = cv.getContext('2d'), s = makeS(c); c.translate(30 * z, 56 * z); c.scale(z, z); KEEPSAKE_ART[id](s, {x: 0, y: 0});
  return cv.toDataURL('image/png');
}

export function render({night = false, items = false} = {}) {
  if (items) return Object.fromEntries(Object.keys(KEEPSAKE_ART).map(id => [id, single(id, 3)]));
  const cv = document.createElement('canvas'); cv.width = 1300; cv.height = 900;
  const c = cv.getContext('2d'), s = makeS(c);
  c.fillStyle = '#e9efd8'; c.fillRect(0, 0, cv.width, cv.height);
  const ids = Object.keys(KEEPSAKE_ART), Z = 2.4;
  ids.forEach((id, i) => {
    const cx = 130 + (i % 5) * 260, cy = 170 + Math.floor(i / 5) * 300;
    c.save(); c.translate(cx, cy); c.scale(Z, Z); grass(s, 0, 0, 0); KEEPSAKE_ART[id](s, {x: 0, y: 0}); c.restore();
    c.fillStyle = '#3b3a36'; c.font = '600 15px system-ui,sans-serif'; c.textAlign = 'center'; c.fillText(NAMES[id], cx, cy + 105);
  });
  // the farm's scale: farm decor first, then the keepsakes, one tile apart
  const row = [['basket', 'Корзина (ферма)'], ['lantern', 'Фонарь'], ['scarecrow', 'Пугало'], ['dc_garden_clock', 'Садовые часы'], ...ids.map(k => [k, ''])];
  c.save(); c.translate(70, 780);
  row.forEach(([id], i) => {
    const x = i * 72;
    c.save(); c.translate(x, 0); grass(s, 0, 0, 0); c.restore();
    const o = {type: id, x: i, y: 0, w: 1, h: 1};
    if (KEEPSAKE_ART[id]) KEEPSAKE_ART[id](s, {x, y: 0});
    else if (!specialDecor(s, o, {x, y: 0})) s.decor(o, {x, y: 0});
  });
  c.restore();
  c.fillStyle = '#3b3a36'; c.font = '600 14px system-ui,sans-serif'; c.textAlign = 'left';
  c.fillText('В масштабе фермы: корзина, фонарь, пугало, садовые часы фермы — затем памятные вещи', 40, 700);
  if (night) { c.globalCompositeOperation = 'multiply'; c.fillStyle = '#5c6b9c'; c.fillRect(0, 0, cv.width, cv.height); c.globalCompositeOperation = 'source-over'; }
  return {sheet: cv.toDataURL('image/png')};
}
