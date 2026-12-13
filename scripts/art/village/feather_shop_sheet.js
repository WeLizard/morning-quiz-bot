// Preview sheet of «Лавка Филиныча» (feather_shop.js) for the owner: what is in the game now next to what is new.
// Row 1: Филиныч in the hint bubble (icons.svg #avatar_filinych) — as now, then each outfit laid over it as SVG.
// Row 2: Филиныч in the village (the approved figure from host-residents.js) — the same, at the village's scale.
// Row 3: the residents' statues next to Филиныч's bronze statue. Row 4: the gold decor next to today's fountain and peacock.
// The outfits go through SvgCtx and are drawn as SVG images, exactly the way the game would lay them over the figure.
import {makeS} from './common.js';
import {SvgCtx} from './svg_ctx.js';
import {FarmScene} from '/static/scene.js';
import {hostResidents} from './host-residents.js';
import {specialDecor, smallAnimal} from '/static/scene_expansion.js';
import {owlStatue} from '/static/owl_statue_art.js';
import {OUTFITS, OUTFIT_NAMES, FIGURE, AVATAR, STATUES, residentStatue, GOLDEN} from './feather_shop.js';

function overlay(prefix, draw) {
  const c = new SvgCtx(prefix), s = Object.create(FarmScene.prototype);
  s.c = c; s.time = 0; s.motion = false; s.inStatic = true; s.shadowLevel = 0;
  draw(s, c);
  return c.svg();
}
async function image(svg) {
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  return img;
}

export async function render({scale = 4} = {}) {
  const icons = await (await fetch('/static/icons.svg')).text();
  const m = icons.match(/<symbol id="avatar_filinych" viewBox="0 0 40 40">([\s\S]*?)<\/symbol>/);
  if (!m) throw new Error('icons.svg: #avatar_filinych not found');
  const figure = hostResidents()['Филиныч'];
  const kinds = [null, ...OUTFITS];

  const cw = 100, cols = 5, rows = [96, 118, 112, 118], head = 14;
  const H = rows.reduce((a, h) => a + h + head, 0);
  const cv = document.createElement('canvas'); cv.width = cols * cw * scale; cv.height = H * scale;
  const c = cv.getContext('2d'), s = makeS(c);
  c.fillStyle = '#f4efe2'; c.fillRect(0, 0, cv.width, cv.height);
  c.scale(scale, scale);
  let y0 = 0;
  const title = text => {
    c.fillStyle = '#e4dcc6'; c.fillRect(0, y0, cols * cw, head);
    c.fillStyle = '#4a4436'; c.font = '600 8px sans-serif'; c.textBaseline = 'middle'; c.fillText(text, 6, y0 + head / 2);
    y0 += head;
  };
  const caption = (i, text, y) => {
    c.fillStyle = '#4a4436'; c.font = '7px sans-serif'; c.textAlign = 'center'; c.fillText(text, i * cw + cw / 2, y);
    c.textAlign = 'left';
  };
  const label = k => k ? OUTFIT_NAMES[k] : 'сейчас';

  // Row 1 — the hint bubble: the avatar on the bubble's round plate (style.css .owl-hint-face), 64 px here.
  title('Филиныч в подсказке');
  for (const [i, k] of kinds.entries()) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">${m[1]}${k ? overlay(`fa${k}`, AVATAR[k]) : ''}</svg>`;
    const img = await image(svg), cx = i * cw + cw / 2, cy = y0 + 40;
    c.fillStyle = '#fffdf7'; c.beginPath(); c.arc(cx, cy, 36, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#d9d2bf'; c.lineWidth = 1; c.stroke();
    c.drawImage(img, cx - 30, cy - 30, 60, 60);
    caption(i, label(k), y0 + rows[0] - 8);
  }
  y0 += rows[0];

  // Row 2 — the village: the resident figure at twice the village scale, on village grass.
  title('Филиныч в деревне');
  c.fillStyle = '#c1d5a3'; c.fillRect(0, y0, cols * cw, rows[1]);
  for (const [i, k] of kinds.entries()) {
    const svg = k ? figure.replace('</svg>', overlay(`ff${k}`, FIGURE[k]) + '</svg>') : figure;
    const img = await image(svg), cx = i * cw + cw / 2;
    c.drawImage(img, cx - 36, y0 + 2, 72, 108);
    caption(i, label(k), y0 + rows[1] - 4);
  }
  y0 += rows[1];

  const tile = (i, base, draw) => {
    c.save(); c.translate(i * cw + cw / 2, base);
    c.fillStyle = '#b5cb95'; c.beginPath(); c.moveTo(-40, 0); c.lineTo(0, -20); c.lineTo(40, 0); c.lineTo(0, 20); c.closePath(); c.fill();
    draw(); c.restore();
  };

  // Row 3 — statues: Филиныч's bronze statue (approved) for the manner, then the residents.
  title('Статуи жителей — рядом со статуей Филиныча');
  c.fillStyle = '#c1d5a3'; c.fillRect(0, y0, cols * cw, rows[2]);
  tile(0, y0 + 84, () => owlStatue(s, 'bronze')); caption(0, 'сейчас: Филиныч', y0 + rows[2] - 4);
  Object.entries(STATUES).forEach(([id, [name]], j) => {
    tile(j + 1, y0 + 84, () => residentStatue(s, id)); caption(j + 1, name, y0 + rows[2] - 4);
  });
  y0 += rows[2];

  // Row 4 — gold decor next to what is on the farm today.
  title('Золотой декор — рядом с нынешним');
  c.fillStyle = '#c1d5a3'; c.fillRect(0, y0, cols * cw, rows[3]);
  const big = (i, draw) => {
    c.save(); c.translate(i * cw + cw / 2, y0 + 82);
    c.fillStyle = '#b5cb95'; c.beginPath(); c.moveTo(-46, 0); c.lineTo(0, -23); c.lineTo(46, 0); c.lineTo(0, 23); c.closePath(); c.fill();
    draw(); c.restore();
  };
  big(0, () => specialDecor(s, {type: 'dc_fountain', x: 0, y: 0, w: 2, h: 2}, {x: 0, y: 0})); caption(0, 'сейчас: фонтан', y0 + rows[3] - 4);
  big(1, () => GOLDEN.golden_fountain[1](s, {x: 0, y: 0})); caption(1, GOLDEN.golden_fountain[0], y0 + rows[3] - 4);
  tile(3, y0 + 82, () => smallAnimal(s, 0, 0, 'peacock')); caption(3, 'сейчас: павлин', y0 + rows[3] - 4);
  tile(4, y0 + 82, () => GOLDEN.golden_peacock[1](s, {x: 0, y: 0})); caption(4, GOLDEN.golden_peacock[0], y0 + rows[3] - 4);

  return {sheet: cv.toDataURL('image/png')};
}
