// Preview sheet of the field machines (qw_farm/static/field_art.js, the art of the field screen): the cultivator, the seeder,
// the combine and the sprayer at the three implement widths, large and at the game's scale, the implement turned along the
// run, the side-list thumbnail, then the grain truck and the tanker on the road. Run by preview_machines.py.
import {PALETTE, drawMachine, drawTruckBody, drawTankerBody, rrect} from '/static/field_art.js';

const MODES = [['cultivate', 'Культиватор', 'wild'], ['sow', 'Сеялка', 'soil'], ['harvest', 'Комбайн', 'ripe'], ['spray', 'Опрыскиватель', 'crop']];

function ground(c, p, kind, x0, y0, cols, rows, cell) {
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    c.fillStyle = (x + y) % 2 ? p[kind + 'Alt'] || p[kind] : p[kind];
    c.fillRect(x0 + x * cell, y0 + y * cell, cell, cell);
  }
  c.strokeStyle = p.seam; c.lineWidth = 1;
  for (let x = 0; x <= cols; x++) { c.beginPath(); c.moveTo(x0 + x * cell, y0); c.lineTo(x0 + x * cell, y0 + rows * cell); c.stroke(); }
  for (let y = 0; y <= rows; y++) { c.beginPath(); c.moveTo(x0, y0 + y * cell); c.lineTo(x0 + cols * cell, y0 + y * cell); c.stroke(); }
}

function label(c, text, x, y, night, size = 14) {
  c.fillStyle = night ? '#e9e2c8' : '#3b3a36'; c.font = `600 ${size}px system-ui,sans-serif`; c.textAlign = 'center'; c.fillText(text, x, y);
}

export function render({night = false} = {}) {
  const p = PALETTE[night ? 'night' : 'day'];
  const cv = document.createElement('canvas'); cv.width = 1600; cv.height = 1500;
  const c = cv.getContext('2d');
  c.fillStyle = p.stage; c.fillRect(0, 0, cv.width, cv.height);
  label(c, `Полевая техника — ${night ? 'ночь' : 'день'}: ширина 1, 2, 3 крупно · в масштабе игры · орудие повёрнуто · миниатюра`, 780, 30, night, 18);
  const big = 62, game = 40;
  MODES.forEach(([mode, name, kind], row) => {
    const top = 60 + row * 300;
    label(c, name, 70, top + 140, night, 16);
    for (let bar = 1; bar <= 3; bar++) {               // large, facing up, on its own ground
      const x0 = 150 + (bar - 1) * 300, cols = 4, rows = 4;
      ground(c, p, kind, x0, top + 10, cols, rows, big);
      drawMachine(c, x0 + cols * big / 2, top + 10 + 2.5 * big, big, mode, {p, bar, night, angle: 0, implAngle: 0});
      label(c, `ширина ${bar}`, x0 + cols * big / 2, top + 285, night, 13);
    }
    const gx = 1070;                                    // the game's scale: width 3 straight and turned, moving down
    ground(c, p, kind, gx, top, 7, 6, game);
    drawMachine(c, gx + 2 * game, top + 1.5 * game, game, mode, {p, bar: 3, night, angle: Math.PI, implAngle: 0});
    drawMachine(c, gx + 5 * game, top + 3.5 * game, game, mode, {p, bar: 3, night, angle: Math.PI / 2, implAngle: Math.PI / 2});
    label(c, 'в игре · поворот', gx + 3.5 * game, top + 285, night, 13);
    const tx = 1380 + 30, tw = 130, th = 92;                 // the side-list card thumbnail (paintThumb: cell = min(w·0.27, h·0.45))
    c.fillStyle = night ? '#2f4436' : '#f3ecd6'; rrect(c, tx, top + 90, tw, th, 10); c.fill();
    drawMachine(c, tx + tw / 2, top + 90 + th * 0.56, Math.min(tw * 0.27, th * 0.45), mode, {p, bar: 1, night, thumb: true, angle: mode === 'harvest' ? 0 : Math.PI});
    label(c, 'миниатюра', tx + tw / 2, top + 285, night, 13);
  });
  const ry = 1290;                                      // the road above the field: game scale, then ×2.4
  label(c, 'Грузовик и цистерна у края поля: в игре и крупно', 780, ry - 22, night, 16);
  for (const [i, body] of [[0, drawTruckBody], [1, drawTankerBody]]) {
    const x = 120 + i * 720, cell = game, roadH = Math.min(28, Math.max(18, cell * 0.55)), w = cell * 2.2, h = roadH * 0.92;
    c.fillStyle = p.road; rrect(c, x - 20, ry, w + 60, roadH + 6, 6); c.fill();
    body(c, x, ry + 3, w, h, cell, p, night);
    c.save(); c.translate(x + 200, ry - 4); c.scale(2.4, 2.4);
    c.fillStyle = p.road; rrect(c, -10, 0, w + 30, roadH + 6, 6); c.fill();
    body(c, 0, 3, w, h, cell, p, night); c.restore();
  }
  return {sheet: cv.toDataURL('image/png')};
}
