// «Кооператив»: the land's layers as vector SVG for the game (build_coop_art.py writes qw_farm/static/coop_art.js).
// The drawing is coop_preview.js (DRAW), recorded by SvgCtx in the land's own coordinates.
import {makeS} from './common.js';
import {SvgCtx} from './svg_ctx.js';
import {DRAW} from './coop_preview.js';

// Night (the farm's theme): the windows of the built buildings and the lanterns are recorded for the lit layer that
// coopSvg lays over the night tint, as the village does (.vn-tint and its lights).
export async function render() {
  const layers = {}, windows = {};
  let lamps = [];
  const rec = (id, fn) => { const c = new SvgCtx('coop-' + id), s = makeS(c); s.lanternLights = []; fn(s); layers[id] = c.svg(); return s; };
  rec('land', DRAW.land);
  for (const b of ['elevator', 'mill', 'garage']) for (const st of [0, 1, 2]) {
    const s = rec(b + st, s2 => DRAW[b](s2, st));
    if (st === 2) windows[b] = s.win.map(([k, x, y, w, h]) => [k, +x.toFixed(2), +y.toFixed(2), w, h]);
  }
  rec('truck', DRAW.truck);
  rec('truckOut', DRAW.truckOut);
  rec('truckBack', DRAW.truckBack);
  rec('sign', s => DRAW.sign(s, false));
  lamps = rec('lamps', DRAW.lamps).lanternLights.map(p => [+p.x.toFixed(2), +p.y.toFixed(2)]);
  return {layers, windows, lamps};
}
