// Preview sheet of Пёс Дружок's kennel (qw_farm/static/kennel_art.js) for the owner: the same corner of a farm —
// the barn and the resting crew, laid out by the game's own crewLayout — as it is today (left) and with the kennel
// in the dog's place (right), by day and at night. Then close-ups: the kennel by day, at night, and the live dog next
// to his bronze statue. Run by preview_kennel.py; the night is the farm's dusk tint laid over the same drawing.
import {makeS, B} from './common.js';
import {teamSprites, crewLayout} from '/static/scene_expansion.js';
import {compareDepth} from '/static/scene_map.js';
import {kennelWithDog} from '/static/kennel_art.js';
import {residentStatue, dogFigure, metalDog} from '/static/feather_shop_art.js';
import {METAL, pedestal, slab} from '/static/owl_statue_art.js';

const P = (x, y) => ({x: (x - y) * 36, y: (x + y) * 18});
const CATALOG = {helpers: {watchdog: {role: 'guard'}, rabbit_gardener: {role: 'sow'}, hedgehog: {role: 'water'}}};
const FARM = {id: 'kennel-preview', size: 6, level: 5,
  objects: [{id: 'barn', type: 'barn', x: 1, y: 0, w: 3, h: 3, level: 1, jobs: []}],
  helpers: {watchdog: {}, rabbit_gardener: {}, hedgehog: {}}};

function tint(c, x, y, w, h) {
  c.save(); c.globalCompositeOperation = 'multiply'; c.fillStyle = '#5c6b9c'; c.fillRect(x, y, w, h); c.restore();
}

// One corner of the farm: grass, the barn and the crew. kennel=true puts the kennel where the dog rests.
function corner(s, kennel, night) {
  const c = s.c;
  for (let y = 0; y < FARM.size; y++) for (let x = 0; x < FARM.size; x++) s.tile(x, y, (x + y) % 2 ? '#bfd39e' : '#c6d9a9');
  Object.assign(s, {farm: FARM, catalog: CATALOG, now: () => 0, farmToken: kennel ? 1 : 0, crewLayoutCache: null});
  const items = [{...FARM.objects[0], draw: () => B.drawBuilding(s, FARM.objects[0])}];
  const dog = crewLayout(FARM, CATALOG, 0).find(m => m.id === 'watchdog');
  for (const sp of teamSprites(s)) {
    if (kennel && sp.crewId === 'watchdog') {
      const q = P(dog.x, dog.y);
      items.push({...sp, draw: () => { c.save(); c.translate(q.x, q.y); kennelWithDog(s, {night}); c.restore(); }});
    } else items.push(sp);
  }
  for (const it of [...items].sort(compareDepth)) it.draw();
  return dog;
}

export async function render({scale = 2} = {}) {
  const W = 980, rowH = 300, head = 24, closeH = 250;
  const H = 2 * (rowH + head) + head + closeH;
  const cv = document.createElement('canvas'); cv.width = W * scale; cv.height = H * scale;
  const c = cv.getContext('2d'), s = makeS(c);
  c.scale(scale, scale);
  c.fillStyle = '#e9efd8'; c.fillRect(0, 0, W, H);
  const title = (text, y) => {
    c.fillStyle = '#e4dcc6'; c.fillRect(0, y, W, head);
    c.fillStyle = '#3b3a36'; c.font = '600 13px system-ui,sans-serif'; c.textBaseline = 'middle'; c.fillText(text, 10, y + head / 2);
    c.textBaseline = 'alphabetic';
  };
  const caption = (text, x, y) => {
    c.fillStyle = '#3b3a36'; c.font = '600 13px system-ui,sans-serif'; c.textAlign = 'center'; c.fillText(text, x, y); c.textAlign = 'left';
  };
  let y0 = 0;
  for (const night of [false, true]) {
    title(night ? 'Ночь: пёс спит в будке, голова на лапах' : 'День: сейчас (слева) и с будкой (справа)', y0);
    y0 += head;
    for (const [i, kennel] of [false, true].entries()) {
      const ox = i * W / 2;
      c.save(); c.beginPath(); c.rect(ox, y0, W / 2, rowH); c.clip();
      c.translate(ox + W / 4, y0 + 40); c.scale(1.15, 1.15); c.translate(-36, 0);
      corner(s, kennel, night);
      c.restore();
      if (night) tint(c, ox, y0, W / 2, rowH);
      caption(kennel ? 'с будкой' : 'сейчас: пёс в фартуке среди команды', ox + W / 4, y0 + rowH - 10);
    }
    c.fillStyle = '#b9b39d'; c.fillRect(W / 2 - 1, y0, 2, rowH);
    y0 += rowH;
  }
  title('Крупно: статуя пса сейчас и новая, новый пёс, будка днём и ночью', y0);
  y0 += head;
  const big = (i, n, draw, night) => {
    const cw = W / n, cx = i * cw + cw / 2, cy = y0 + 170;
    c.save(); c.beginPath(); c.rect(i * cw, y0, cw, closeH); c.clip();
    c.translate(cx, cy); c.scale(2.9, 2.9);
    for (let y = -1; y <= 0; y++) for (let x = -1; x <= 0; x++) s.tile(x + .02, y - .02, (x + y) % 2 ? '#bfd39e' : '#c6d9a9');
    draw(); c.restore();
    if (night) tint(c, i * cw, y0, cw, closeH);
  };
  big(0, 5, () => residentStatue(s, 'dog_statue'));
  big(1, 5, () => { slab(s); pedestal(s, -22); c.translate(0, -22); dogFigure(s, metalDog(METAL.bronze), {metal: true}); });
  big(2, 5, () => { c.translate(0, 6); c.scale(1.3, 1.3); s.shadow(0, 0, 9, 3.6); dogFigure(s); });
  big(3, 5, () => kennelWithDog(s, {night: false}));
  big(4, 5, () => kennelWithDog(s, {night: true}), true);
  ['статуя сейчас', 'статуя новая', 'пёс новый', 'будка днём', 'будка ночью'].forEach((t, i) => caption(t, (i + .5) * W / 5, y0 + closeH - 10));
  return {sheet: cv.toDataURL('image/png')};
}
