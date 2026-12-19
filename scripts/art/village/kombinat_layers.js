// «Заводская слобода»: the land's layers as vector SVG for the game (build_kombinat_art.py writes qw_farm/static/kombinat_art.js).
// The drawing is kombinat_preview.js (DRAW, approved by the owner 2026-12-18), recorded by SvgCtx in the land's own coordinates.
import {makeS} from './common.js';
import {SvgCtx} from './svg_ctx.js';
import {DRAW, AT, tankWagon, wagon, locomotive} from './kombinat_preview.js';
import {truck, truckBack} from './coop_preview.js';

const ROAD_Y = 7.2;   // the factory's truck on the outskirts' road (DRAW.truck), drawn at x = 0 for the moving layers
// What a tap on the map opens (the game's land map, kombinat_view.js): each place's iso box [x0, y0, x1, y1, height] in the
// land's tiles — the building with its roof (not the chimney), the dairy with its silos, the goods platform with its canopy
// and crates — and where its name plate stands (x, y, z: over the roof).
const SHAPES = {
  canning: {box: [.2, .3, 3.7, 2.5, 68], plate: [1.95, 1.4, 92]},
  dairy: {box: [4.4, .4, 8.3, 2.4, 44], plate: [6.3, 1.4, 78]},
  textile: {box: [.3, 3.0, 3.6, 4.6, 36], plate: [1.95, 3.8, 62]},
  station: {box: [4.2, 4.3, 8.6, 5.2, 56], plate: [6.6, 4.75, 78]},
};

// Night (the farm's theme): the windows of the built buildings, the chimney tops (the live smoke of a working line), the
// railway's lights (the signal always, the headlight while the train stands at the platform) and the lanterns.
export async function render() {
  const layers = {}, windows = {}, smoke = {};
  const rec = (id, fn) => {
    const c = new SvgCtx('kb-' + id), s = makeS(c); s.lanternLights = []; s.spots = []; fn(s); layers[id] = c.svg(); return s;
  };
  const pt = ([x, y]) => [+x.toFixed(2), +y.toFixed(2)];
  const rail = rec('railwayMap', DRAW.railwayMap);   // the land's ground, the crossing road and the main line are the map's picture
  for (const b of ['canning', 'dairy', 'textile']) for (const st of [0, 1, 2]) {
    const s = rec(b + st, s2 => DRAW[b](s2, st));
    if (st === 2) {
      windows[b] = s.win.map(([k, x, y, w, h]) => [k, +x.toFixed(2), +y.toFixed(2), w, h]);
      smoke[b] = s.smk.map(pt);
    }
  }
  rec('platform', DRAW.platform);
  rec('tank', s => tankWagon(s, AT.tank));
  const train = rec('train', s => { wagon(s, AT.wagon, true); locomotive(s, AT.loco) });
  rec('barrier', DRAW.barrier);
  rec('truck', DRAW.truck);
  rec('truckOut', s => truck(s, 0, ROAD_Y, 6, 'boxes'));
  rec('truckBack', s => truckBack(s, 0, ROAD_Y, 0));
  rec('sign', s => DRAW.sign(s, false));
  const lamps = rec('lamps', DRAW.lamps).lanternLights.map(p => pt([p.x, p.y]));
  const spot = ([x, y, col, r]) => [+x.toFixed(2), +y.toFixed(2), col, r];
  return {layers, night: {windows, smoke, lamps, signal: rail.spots.map(spot), headlight: train.spots.map(spot)},
    road: {home: 10.1, y: ROAD_Y}, shapes: SHAPES};
}
