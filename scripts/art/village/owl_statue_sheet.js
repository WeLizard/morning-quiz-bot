// Close-up sheet of Филиныч's statue (qw_farm/static/owl_statue_art.js): the farm trophies of today above,
// the four statues below, drawn by the farm's own functions on farm grass.
import {makeS} from './common.js';
import {specialDecor} from '/static/scene_expansion.js';
import {owlStatue, TIERS} from '/static/owl_statue_art.js';

export async function render({scale = 3} = {}) {
  const cw = 110, ch = 120, cols = 4;
  const cv = document.createElement('canvas'); cv.width = cols * cw * scale; cv.height = 2 * ch * scale;
  const c = cv.getContext('2d'), s = makeS(c);
  c.fillStyle = '#c1d5a3'; c.fillRect(0, 0, cv.width, cv.height);
  const cell = (i, row, draw) => {
    c.save(); c.scale(scale, scale); c.translate(i * cw + cw / 2, row * ch + 92);
    c.fillStyle = '#b5cb95'; c.beginPath(); c.moveTo(-36, 0); c.lineTo(0, -18); c.lineTo(36, 0); c.lineTo(0, 18); c.closePath(); c.fill();
    draw(); c.restore();
  };
  ['tr_bronze_ear', 'tr_gold_sickle', 'tr_gold_sheaf', 'dc_weathervane'].forEach((type, i) =>
    cell(i, 0, () => specialDecor(s, {type, x: 0, y: 0, w: 1, h: 1}, {x: 0, y: 0})));
  TIERS.forEach((tier, i) => cell(i, 1, () => owlStatue(s, tier)));
  return {sheet: cv.toDataURL('image/png')};
}
