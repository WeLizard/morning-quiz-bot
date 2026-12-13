// Preview sheet of the redrawn farm crew (qw_farm/static/crew_art.js) for the owner: each helper as the game draws it
// today (scene_expansion.js, through teamSprites), the new figure at rest and at work, then a corner of the farm — the
// barn with the crew resting by it — today and redrawn. Run by preview_crew.py.
import {makeS, B} from './common.js';
import {teamSprites, crewLayout} from '/static/scene_expansion.js';
import {compareDepth} from '/static/scene_map.js';
import {crewFigure} from '/static/crew_art.js';
import {kennelWithDog} from '/static/kennel_art.js';

const IDS = ['rabbit_gardener', 'mole_gardener', 'raccoon', 'shepherd', 'hedgehog', 'squirrel', 'fox_picker',
  'hamster_reaper', 'cat_keeper', 'beaver_artisan', 'badger_artisan'];
const NAMES = ['Заяц Поливай', 'Крот Корнеич', 'Енот Кладовщик', 'Пёс Пастушок', 'Ёж Лесовичок', 'Белка Орешка',
  'Лиса Урожайка', 'Хомяк Жнец', 'Кошка Хозяюшка', 'Бобёр Мастер', 'Барсук'];
const P = (x, y) => ({x: (x - y) * 36, y: (x + y) * 18});

// today's figure: the game's own helper(), reached through teamSprites with a one-cell farm
function today(s, id) {
  Object.assign(s, {farm: {id: 'crew-' + id, size: 1, objects: [], helpers: {[id]: {}}}, catalog: {helpers: {[id]: {role: 'x'}}},
    now: () => 0, farmToken: id, crewLayoutCache: null});
  const c = s.c; c.save(); c.translate(0, -18);
  for (const sp of teamSprites(s)) sp.draw();
  c.restore();
}

function corner(s, fresh) {
  const farm = {id: 'crew-corner', size: 7, level: 20, objects: [{id: 'barn', type: 'barn', x: 2, y: 1, w: 3, h: 3, level: 1, jobs: []}],
    helpers: Object.fromEntries([...IDS, 'watchdog'].map(id => [id, {}]))};
  const catalog = {helpers: Object.fromEntries([...IDS, 'watchdog'].map(id => [id, {role: 'x'}]))};
  for (let y = 0; y < farm.size; y++) for (let x = 0; x < farm.size; x++) s.tile(x, y, (x + y) % 2 ? '#bfd39e' : '#c6d9a9');
  Object.assign(s, {farm, catalog, now: () => 0, farmToken: fresh ? 'new' : 'old', crewLayoutCache: null});
  const layout = Object.fromEntries(crewLayout(farm, catalog, 0).map(m => [m.id, m]));
  const items = [{...farm.objects[0], draw: () => B.drawBuilding(s, farm.objects[0])}];
  for (const sp of teamSprites(s)) {
    const m = layout[sp.crewId];
    if (fresh && m) {
      const q = P(m.x, m.y), c = s.c;
      items.push({...sp, draw: () => {
        c.save(); c.translate(q.x, q.y);
        if (sp.crewId === 'watchdog') kennelWithDog(s); else { s.shadow(0, 0, 10, 5); crewFigure(s, sp.crewId); }
        c.restore();
      }});
    } else items.push(sp);
  }
  for (const it of [...items].sort(compareDepth)) it.draw();
}

export async function render({scale = 2} = {}) {
  const cw = 104, W = cw * IDS.length, head = 22, rowH = 120, cornerH = 380;
  const H = head + 3 * rowH + head + cornerH;
  const cv = document.createElement('canvas'); cv.width = W * scale; cv.height = H * scale;
  const c = cv.getContext('2d'), s = makeS(c);
  c.scale(scale, scale);
  c.fillStyle = '#e9efd8'; c.fillRect(0, 0, W, H);
  const title = (text, y) => {
    c.fillStyle = '#e4dcc6'; c.fillRect(0, y, W, head);
    c.fillStyle = '#3b3a36'; c.font = '600 12px system-ui,sans-serif'; c.textBaseline = 'middle'; c.fillText(text, 8, y + head / 2);
    c.textBaseline = 'alphabetic';
  };
  title('Помощники фермы: сейчас (верхний ряд), новые в покое, новые за работой', 0);
  const rows = [['сейчас', (id) => today(s, id)], ['новый', (id) => { s.shadow(0, 0, 10, 5); crewFigure(s, id, false); }],
    ['за работой', (id) => { s.shadow(0, 0, 10, 5); crewFigure(s, id, true); }]];
  rows.forEach(([label, draw], r) => {
    const y0 = head + r * rowH;
    IDS.forEach((id, i) => {
      const cx = i * cw + cw / 2;
      c.save(); c.beginPath(); c.rect(i * cw, y0, cw, rowH); c.clip();
      c.fillStyle = (i + r) % 2 ? '#dfe9c9' : '#e5edd2'; c.fillRect(i * cw, y0, cw, rowH);
      c.translate(cx, y0 + 96); c.scale(2, 2);
      Object.assign(s, {motion: r === 2, time: 0.45});
      draw(id);
      Object.assign(s, {motion: false, time: 0});
      c.restore();
      c.fillStyle = '#3b3a36'; c.font = '10px system-ui,sans-serif'; c.textAlign = 'center';
      c.fillText(r === 0 ? NAMES[i] : label, cx, y0 + rowH - 6); c.textAlign = 'left';
    });
  });
  const y1 = head + 3 * rowH;
  title('Угол фермы в масштабе игры: сейчас (слева) и новые (справа, с будкой Дружка)', y1);
  for (const [i, fresh] of [false, true].entries()) {
    c.save(); c.beginPath(); c.rect(i * W / 2, y1 + head, W / 2, cornerH); c.clip();
    c.translate(i * W / 2 + W / 4 - 36, y1 + head + 40); c.scale(1.3, 1.3);
    corner(s, fresh);
    c.restore();
  }
  c.fillStyle = '#b9b39d'; c.fillRect(W / 2 - 1, y1 + head, 2, cornerH);
  return {sheet: cv.toDataURL('image/png')};
}
