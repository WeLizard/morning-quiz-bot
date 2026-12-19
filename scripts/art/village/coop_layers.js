// «Кооператив»: the land's layers as vector SVG for the game (build_coop_art.py writes qw_farm/static/coop_art.js).
// The drawing is coop_preview.js (DRAW), recorded by SvgCtx in the land's own coordinates.
import {makeS} from './common.js';
import {SvgCtx} from './svg_ctx.js';
import {DRAW} from './coop_preview.js';

// The places a tap opens on the land's map (coop_view.js, land_map.js): tap boxes [x0, y0, x1, y1, height] in tiles round
// each building's silhouette (the elevator: its silos, the work tower and the intake), the name plate's point over the roof.
const SHAPES = {
  elevator: {boxes: [[.35, .85, 3.3, 1.85, 118], [3.2, .75, 4.05, 1.95, 165], [2.75, 2.0, 3.95, 2.65, 30]], plate: [1.9, 1.35, 140]},
  mill: {boxes: [[.4, 3.2, 2.8, 5.0, 78]], plate: [2.2, 3.7, 100]},   // right of the roof's middle: a phone shows it whole
  garage: {boxes: [[5.3, .4, 8.5, 2.5, 58]], plate: [6.4, 1.6, 74]},   // left of the roof's middle: whole on a 360 px phone
  office: {boxes: [], plate: [8.7, 5.6, 14]},   // the members: the land's name plate where the old picture had its sign board
};

// Night (the farm's theme): the windows of the built buildings and the lanterns are recorded for the lit layer that the
// map lays over the night tint, as the village does (.vn-tint and its lights). The ground is the map's picture (coop_world.js).
export async function render() {
  const layers = {}, windows = {};
  let lamps = [];
  const rec = (id, fn) => { const c = new SvgCtx('coop-' + id), s = makeS(c); s.lanternLights = []; fn(s); layers[id] = c.svg(); return s; };
  for (const b of ['elevator', 'mill', 'garage']) for (const st of [0, 1, 2]) {
    const s = rec(b + st, s2 => DRAW[b](s2, st));
    if (st === 2) windows[b] = s.win.map(([k, x, y, w, h]) => [k, +x.toFixed(2), +y.toFixed(2), w, h]);
  }
  rec('truck', DRAW.truck);
  rec('truckOut', DRAW.truckOut);
  rec('truckBack', DRAW.truckBack);
  lamps = rec('lamps', DRAW.lamps).lanternLights.map(p => [+p.x.toFixed(2), +p.y.toFixed(2)]);
  return {layers, windows, lamps, shapes: SHAPES, truckHome: [5.5, 3.0]};
}
