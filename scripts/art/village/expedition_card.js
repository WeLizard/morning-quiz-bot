// «Экспедиции» menu card (docs/tasks/FARM_DYEWORKS_AND_ENDGAME.md §3.3): far lands behind the outskirts. A steppe evening in
// layers: mountains at the pass, a kurgan with its stone figure, hills striped with the dye fields (woad yellow, madder red,
// saffron lilac), the road to the pass with a caravan far away and, in front, the farm's yak pulling a covered cart with
// the three dye colours on its canvas. Feather grass and a signpost by the road.
// Drawn with the farm's own primitives (FarmScene poly/ellipse/line/shadow, scene_expansion smallAnimal 'yak') and palette
// into the SVG recorder, 160×68 like the «Лес» and «Поля» cards. build_expedition_card.py makes the review and the markup.
import {makeS} from './common.js';
import {SvgCtx} from './svg_ctx.js';
import {smallAnimal} from '/static/scene_expansion.js';

const DYE = {indigo: '#5f6c94', madder: '#b8574c', saffron: '#e2b04a', lilac: '#a98fc6', woad: '#e8c64a'};
// the fields seen from afar: the dye colours softened by distance
const FIELD = {woad: ['#dcc463', '#c9ae4c'], madder: ['#c98a74', '#b37462'], lilac: ['#b3a3c6', '#9d8db3'], green: ['#a9c387', '#93ad73']};

export function expeditionCard() {
  const c = new SvgCtx('expedition'), s = makeS(c);
  const poly = (pts, col) => s.poly(pts.map(([x, y]) => ({x, y})), col);
  const shape = (pts, col) => {   // a closed shape: [x,y] = line, [cx,cy,x,y] = quadratic segment
    c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
    for (const p of pts.slice(1)) p.length === 4 ? c.quadraticCurveTo(...p) : c.lineTo(...p);
    c.closePath(); c.fillStyle = col; c.fill();
  };
  const stroke = (pts, col, w) => {
    c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
    for (const p of pts.slice(1)) p.length === 4 ? c.quadraticCurveTo(...p) : c.lineTo(...p);
    c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.stroke();
  };
  // evening sky and a low sun over the pass
  const sky = c.createLinearGradient(0, 0, 0, 40); sky.addColorStop(0, '#d6e4da'); sky.addColorStop(.6, '#f1e2bd'); sky.addColorStop(1, '#f6d9a8');
  c.fillStyle = sky; c.beginPath(); c.moveTo(0, 0); c.lineTo(160, 0); c.lineTo(160, 68); c.lineTo(0, 68); c.closePath(); c.fill();
  s.ellipse(121, 27, 15, 15, '#fae9b8'); s.ellipse(121, 27, 10, 10, '#f7d579');
  // mountains at the pass, two layers of haze
  poly([[78, 34], [96, 20], [106, 26], [116, 18], [131, 29], [142, 22], [160, 31], [160, 40], [78, 40]], '#b9c5bb');
  poly([[96, 36], [108, 28], [118, 33], [128, 27], [140, 34], [160, 30], [160, 42], [96, 42]], '#a6b8a8');
  // far steppe and the kurgan with its stone figure and a lone tree
  shape([[0, 35], [30, 31, 62, 35], [96, 39, 128, 36], [150, 34, 160, 35], [160, 68], [0, 68]], '#c9cf98');
  shape([[6, 40], [24, 20, 46, 39]], '#a8b884'); shape([[14, 40], [26, 28, 34, 33], [40, 36, 46, 40]], '#b5c38f');
  s.ellipse(25, 25, 1.5, 1.6, '#8d8678'); poly([[23.4, 26.4], [26.6, 26.4], [27.2, 31], [22.8, 31]], '#8d8678');
  s.line(56, 36, 56, 31, '#7e6a52', 1); s.ellipse(56, 29.5, 4, 3, '#8fa476');
  // the dye fields: curved stripes over the near hill (woad, a green strip, madder, saffron)
  const bands = [FIELD.green, FIELD.woad, FIELD.green, FIELD.madder, FIELD.lilac, FIELD.woad];
  let y0 = 39.4;
  bands.forEach(([col, dark], i) => {
    const hgt = 1.6 + i * .5, y1 = y0 + hgt, a = 74 - i * 4;
    shape([[a, y0], [112, y0 - 6, 160, y0 - 1], [160, y1 - 1], [112, y1 - 6, a - 4, y1]], col);
    if (i) for (let k = 0; k < 9; k++) { const x = a + 6 + k * 10; s.ellipse(x, y0 + hgt / 2 - (x - a) * .035, .6 + i * .15, .4 + i * .1, dark); }
    y0 = y1;
  });
  // the near steppe and the road from the front to the pass; a caravan already far on it
  shape([[0, 50], [40, 44, 80, 50], [120, 58, 160, 54], [160, 68], [0, 68]], '#ddcd93');
  shape([[44, 68], [56, 56, 84, 50], [110, 43, 128, 38], [131, 37.5], [112, 45, 90, 52], [70, 59, 64, 68]], '#efe3bd');
  stroke([[52, 68], [62, 58, 86, 51], [110, 44, 129, 38]], '#d8c992', .6);
  for (const [x, y, k] of [[119.5, 41.4, .55], [124.4, 39.8, .48], [128.6, 38.5, .42]]) {   // a caravan far on the road: covered carts
    c.save(); c.translate(x, y); c.scale(k, k);
    shape([[-4, -2], [-4, -7.5, 0, -7.5], [4, -7.5, 4, -2]], '#e9dfc4'); poly([[-4.4, -2.4], [4.4, -2.4], [4, -.8], [-4, -.8]], '#8a6a45');
    s.ellipse(-2.4, 0, 1.4, 1.4, '#57695b'); s.ellipse(2.4, 0, 1.4, 1.4, '#57695b'); s.ellipse(7, -2.6, 2.6, 2, '#72624f'); s.line(4, -1.6, 5.4, -2.2, '#8a6a45', .8);
    c.restore();
  }
  // signpost by the road
  s.line(30, 61, 30, 48, '#8a6a45', 1.4);
  poly([[30, 49], [38, 49], [40.5, 50.8], [38, 52.6], [30, 52.6]], '#d8b886'); s.line(31.6, 50.8, 37.6, 50.8, '#a88a5c', .7);
  // the cart: canvas in the three dye colours, bundles at the back, wheels on the road; the farm's yak in the shafts
  c.save(); c.translate(64, 59);
  s.shadow(-4, -3, 26, 3.5);
  poly([[-14, -9], [10, -9], [9, -3], [-13, -3]], '#a47544'); s.line(-13, -6, 9, -6, '#8a6a45', 1);
  shape([[-14, -9], [-14, -26, -2, -26], [10, -26, 10, -9]], '#f1e6c9');
  for (const [x0, x1, col] of [[-12.6, -7.6, DYE.indigo], [-4.6, .4, DYE.madder], [3.4, 8.6, DYE.saffron]]) {
    shape([[x0, -9], [x0, -21.5, (x0 + x1) / 2, -23.6], [x1, -21.5, x1, -9]], col);
  }
  for (const [x, y, col] of [[-16.5, -11, '#e6dcc0'], [-18.6, -8.4, DYE.indigo], [-15.4, -7.4, DYE.madder]]) s.ellipse(x, y, 2.4, 2.1, col);
  for (const x of [-9, 5]) { s.ellipse(x, -2, 4.4, 4.4, '#57695b'); s.ellipse(x, -2, 2, 2, '#d6d1ab'); s.line(x - 2.2, -2, x + 2.2, -2, '#91a082', 1); }
  s.line(9, -6, 15, -7, '#8a6a45', 1.4);
  c.save(); c.translate(21, -1.2); c.scale(.36, .36); smallAnimal(s, 0, 0, 'yak'); c.restore();
  c.restore();
  // foreground: feather grass catching the light, woad and madder at the edges
  const grass = (x, y, h, lean) => { for (let k = -2; k <= 2; k++) stroke([[x + k * .8, y], [x + k * 1.6 + lean * .5, y - h * .6, x + k * 2.4 + lean, y - h]], '#f4f1e1', .7); };
  grass(8, 68, 12, -3); grass(16, 68, 9, 2); grass(146, 68, 13, 3); grass(154, 68, 10, -2); grass(100, 68, 8, 2);
  const woad = (x, y) => { s.line(x, y, x, y - 7, '#6f8fa3', 1.2); for (const [dx, dy] of [[-1.6, -8], [0, -9.4], [1.6, -8]]) s.ellipse(x + dx, y + dy, 1.2, 1.2, DYE.woad); };
  const madder = (x, y) => { s.line(x, y, x, y - 8, '#7f9a6a', 1); for (const k of [3, 6]) s.line(x - 2.2, y - k, x + 2.2, y - k - 1, '#8fae6f', 1); s.ellipse(x + 1.4, y - 8.6, .9, .9, DYE.madder); s.ellipse(x - 1.2, y - 7.4, .9, .9, DYE.madder); };
  woad(24, 68); woad(28, 67); madder(136, 68); madder(140, 67);
  const inner = c.svg();
  return {inner, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 68" role="img" aria-label="Экспедиции за околицей"><title>Экспедиции</title>${inner}</svg>`};
}

export async function render() { return expeditionCard(); }
