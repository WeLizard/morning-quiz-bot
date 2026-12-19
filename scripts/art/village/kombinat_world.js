// «Заводская слобода» as a map (docs/tasks/FARM_KOMBINAT.md, решение 9): the world round the land, painted once with the
// farm's own drawing code like the village (village.js) and shipped as qw_farm/static/kombinat-map.svg (WebP inside).
// The land's live part — the buildings by stage, the siding with the station, the train, the truck, the lamps and the sign —
// is not painted here: the game lays the land's vector layers (kombinat_art.js) over this picture with the land's tile (0, 0)
// at (OX, OY). Painted here: the meadow and the land's ground, the main road and the main line from edge to edge (the game's
// one railway: to the city at +x, to the cooperative and the village at -x), the station's water tower, the workers' houses
// across the road with their lane and gardens, a pond and the woods round the edges.
// Occlusion: the land's layers lie over this picture, so nothing tall stands where they pass in front of it. North of the
// main line stands only what the train and the truck pass in front of; south of the road nothing tall before y = 10.
import {B, P} from './common.js';
import {crossingRoad, MAIN_Y} from './kombinat_preview.js';
import {rails} from './rail.js';
import {paintWorld, pond, inPond, beds, shed, GRASS, SAND, ROAD, LANE, mod2} from './land_world.js';

export const MAP = {W: 1800, H: 1350, OX: 749, OY: 495};
const LINE = [-17.2, 36.2];           // the main line from edge to edge; its sleepers keep the land's spacing (-0.4 - 80 x 0.21)
const HOUSES = [[-3.4, 10.2], [-.4, 10.4], [2.6, 10.2], [5.6, 10.4], [8.6, 10.2]];   // the workers' houses (2.4 x 2.2)
const LANE_Y = 13, LANE_X = [-6, 12], LINK_X = -6;                                  // their lane, joined to the road at x = -6
const POND = {x: 18.6, y: 13.4, rx: 2.3};
const TOWER = [15.2, 3.0];

const isRoad = (x, y) => y >= 7 && y < 8;
const isLane = (x, y) => (y >= LANE_Y && y < LANE_Y + 1 && x >= LANE_X[0] && x < LANE_X[1]) || (x >= LINK_X && x < LINK_X + 1 && y >= 8 && y < LANE_Y);
// where nothing tall may stand: the land (its own layers), the railway and road corridor (the train and the truck pass in
// front of it), the houses and their gardens, the lane, the pond and the water tower
function blocked(x, y) {
  if (x > -1.5 && x < 13.5 && y > -1.5 && y < 9.6) return true;
  if (y > 4.6 && y < 10) return true;
  if (x > LANE_X[0] - 1.4 && x < LANE_X[1] + .4 && y > 8 && y < LANE_Y + 2) return true;
  if (isLane(x, y) || inPond(POND, x, y, 1.2)) return true;
  if (Math.hypot(x - TOWER[0] - .4, y - TOWER[1] - .4) < 2.2) return true;
  return false;
}

function waterTower(s, x, y) {   // the station's water tower: a brick drum, the timber tank under a tin cone, a crane arm to the line
  const cx = x + .4, cy = y + .4;
  s.shadow(B.px(cx, cy), B.py(cx, cy, 0), 34, 14);
  B.cyl(s, cx, cy, .4, 0, 30, '#c98f72', '#d9a58a');
  for (const z of [8, 16, 24]) { const c = s.c; c.beginPath(); c.ellipse(B.px(cx, cy), B.py(cx, cy, z), .4 * B.TW * 1.4142, .4 * B.TH * 1.4142, 0, 0, Math.PI); c.strokeStyle = 'rgba(120,70,50,.35)'; c.lineWidth = 1; c.stroke() }
  B.doorY(s, cy + .38, cx, .16, 14, '#7a5f44', '#efe5cb', true);
  B.cyl(s, cx, cy, .55, 30, 50, '#a88360', '#c4a174');
  for (const z of [36, 44]) { const c = s.c; c.beginPath(); c.ellipse(B.px(cx, cy), B.py(cx, cy, z), .55 * B.TW * 1.4142, .55 * B.TH * 1.4142, 0, 0, Math.PI); c.strokeStyle = '#6f563d'; c.lineWidth = 1.6; c.stroke() }
  const c = s.c, top = P(cx, cy, 50), apex = P(cx, cy, 66), rx = .62 * B.TW * 1.4142, ry = .62 * B.TH * 1.4142;
  c.beginPath(); c.moveTo(top.x - rx, top.y); c.lineTo(apex.x, apex.y); c.lineTo(top.x + rx, top.y); c.ellipse(top.x, top.y, rx, ry, 0, 0, Math.PI); c.closePath(); c.fillStyle = '#8a9a9a'; c.fill();
  c.beginPath(); c.moveTo(apex.x, apex.y); c.lineTo(top.x + rx, top.y); c.ellipse(top.x, top.y, rx, ry, 0, 0, Math.PI * .5); c.closePath(); c.fillStyle = '#76878a'; c.fill();
  // the water crane: a pillar beside the line with its arm swung along the track
  const wx = x + 1.6, wy = MAIN_Y - .55;
  B.cyl(s, wx, wy, .09, 0, 34, '#5a6560', '#6f7a75'); B.L(s, wx, wy, 32, wx + .7, wy, 32, '#5a6560', 3); B.L(s, wx + .7, wy, 32, wx + .7, wy, 24, '#5a6560', 2.4);
}

export async function render() {
  return paintWorld(MAP, {
    ground: (x, y) => isRoad(x, y) ? ROAD : isLane(x, y) ? LANE : x >= 0 && x < 9 && y >= 0 && y < 5 ? SAND[mod2(x + y)] : GRASS[mod2(x + y)],
    flat(s) {
      crossingRoad(s);
      rails(s, LINE[0], LINE[1], MAIN_Y, {cap: false, gravel: Math.round(20 * (LINE[1] - LINE[0]))});
      pond(s, POND);
      beds(s, -2.6, 8.5, -.6, 9.6); beds(s, 3.4, 8.5, 5.4, 9.6);   // none past x = 8: the truck stands and drives there, its shadow would lie over a fence
    },
    stand(add, s) {
      for (const [x, y] of HOUSES) add(x + y + 4.6, () => B.drawBuilding(s, {type: 'house', x, y, w: 2.4, h: 2.2, level: 1, jobs: []}));
      for (const [x, y] of [[-.2, 8.6], [6.1, 8.5]]) add(x + y + 2, () => shed(s, x, y, '#c9a672'));
      for (const [x0, x1] of [[-3.4, -.6], [2.6, 5.4]]) add(x1 + 8.4, () => { B.rail(s, x0, 8.3, x1, 8.3, 10, '#b79f72') });
      for (const x of [-4.4, 1.4, 7.4]) { const y = LANE_Y + 1.25; add(x + y, () => { s.lantern(P(x, y)) }) }
      add(TOWER[0] + TOWER[1] + .8, () => waterTower(s, ...TOWER));
      for (const [x, y] of [[18.2, .6], [20.4, -.6], [19.6, 1.4]]) add(x + y + .5, () => B.bale(s, x, y, .34, 11));
    },
    blocked,
  });
}
