// «Кооператив» as a map (docs/tasks/FARM_COOPERATIVE.md; UI_RULES §6.1, решение 2026-12-19): the world round the land,
// painted once by the shared land_world.js and shipped as qw_farm/static/coop-map.svg (WebP inside). The land's live part —
// the elevator, the mill and the garage by stage, the truck, the sign and the lamps — is not painted here: the game lays the
// land's vector layers (coop_art.js) over this picture with the land's tile (0, 0) at (OX, OY).
// Painted here: the land's ground; the road from the village (-x) past the yard on to the city (+x); the game's one main
// line along it (docs/tasks/FARM_KOMBINAT.md «Железная дорога через всю игру»: the city → «Заводская слобода» → here → the
// halt «Деревня»), drawn by rail.js like the sloboda's; the members' grain fields beyond the line with the field track and
// its level crossing; a pond, bales, the windbreak and the woods round the edges.
// Occlusion: the land's layers lie over this picture, so nothing tall stands where they pass in front of it: the yard and
// the corridor of the road and the line (the truck drives to the city along it) stay free of trees.
import {B, P} from './common.js';
import {rails, crossingDeck} from './rail.js';
import {paintWorld, pond, inPond, flowers, GRASS, SAND, ROAD, mod2, hash} from './land_world.js';

export const MAP = {W: 1800, H: 1350, OX: 800, OY: 470};
const MAIN_Y = 7.4;                   // the main line's far rail: just south of the road (y 6..7)
const LINE = [-14.6, 38.4];           // from the left edge (the village) to the right one (the sloboda and the city)
const TRACK = [-1.4, -.75];           // the field track: from the road over the line to the fields
const FIELDS = [                      // the members' grain beyond the line: wheat, barley, oats, buckwheat in bloom
  {x0: -9.6, x1: -1.8, y0: 9.4, y1: 13.6, base: '#e2c46a', row: '#d2b052'},
  {x0: -.35, x1: 6.6, y0: 9.4, y1: 13.6, base: '#d9d08a', row: '#c8bf76'},
  {x0: 7.2, x1: 13.4, y0: 9.4, y1: 13.6, base: '#cfd79e', row: '#bcc78a'},
  {x0: 14, x1: 19.6, y0: 9.4, y1: 13.6, base: '#e6d8cc', row: '#d9c2b6'},
];
const POND = {x: -6.2, y: 2.6, rx: 2.1};
const BALES = [[11.2, 1.4], [12.6, .6], [12.1, 2.4], [-3.4, 12.2], [-5.6, 11.0], [3.2, 12.6]];

const inYard = (x, y) => x >= 0 && x < 9 && y >= 0 && y < 6;
const isRoad = (x, y) => y >= 6 && y < 7;
const inField = (x, y, m = 0) => FIELDS.some(f => x > f.x0 - m && x < f.x1 + m && y > f.y0 - m && y < f.y1 + m);
// where nothing tall may stand: the yard (its own layers) with its side meadow, the road and line corridor (the truck runs
// in front of it to the city), the field track, the fields, the pond and the bales
function blocked(x, y) {
  if (x > -1.6 && x < 14 && y > -1.6 && y < 7) return true;
  if (y > 4.6 && y < 9.2) return true;
  if (x > TRACK[0] - .6 && x < TRACK[1] + .6 && y > 6 && y < 14) return true;
  if (inField(x, y, .5) || inPond(POND, x, y, 1.2)) return true;
  return BALES.some(([bx, by]) => Math.hypot(x - bx, y - by) < .9);
}

function field(s, {x0, x1, y0, y1, base, row}) {   // a strip field: the crop's colour, rows along x, a darker near edge
  s.poly([P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)], base);
  for (let y = y0 + .25; y < y1 - .1; y += .42) s.poly([P(x0 + .12, y), P(x1 - .12, y), P(x1 - .12, y + .14), P(x0 + .12, y + .14)], row);
  s.poly([P(x0, y1 - .08), P(x1, y1 - .08), P(x1, y1), P(x0, y1)], 'rgba(120,100,60,.18)');
}

function track(s) {   // the field track: from the road over the line to the fields, then along their edge
  B.ground(s, TRACK[0], 7, TRACK[1], 9.4, '#dbd3ae');
  B.ground(s, -9.6, 9.0, 19.6, 9.35, '#d8cfac');
  for (const x of TRACK) B.L(s, x, 7, .3, x, 9.0, .3, 'rgba(150,130,95,.35)', 1);
}

export async function render() {
  return paintWorld(MAP, {
    ground: (x, y) => isRoad(x, y) ? ROAD : inYard(x, y) && (x < 4.5 || y > 2) ? SAND[mod2(x + y)] : GRASS[mod2(x + y)],
    flat(s) {
      track(s);
      for (const f of FIELDS) field(s, f);
      rails(s, LINE[0], LINE[1], MAIN_Y, {cap: false, gravel: Math.round(20 * (LINE[1] - LINE[0]))});
      crossingDeck(s, MAIN_Y, TRACK[0] + .05, TRACK[1] - .05);
      pond(s, POND);
    },
    stand(add, s) {
      for (const [x, y] of BALES) add(x + y + .5, () => B.bale(s, x, y, .34, 11));
      // the windbreak behind the fields: a row of trees along their far edge, seeded gaps
      for (let x = -10.2; x < 20.4; x += .85) { if (hash(x, 3.3) < .12) continue; const y = 14.3 + (hash(x, 7.1) - .5) * .4; add(x + y, () => s.treeSprite(x, y, .85 + hash(y, x) * .3)) }
      for (const [x, y, i] of [[10.4, -1.4, 0], [-2.6, -1.2, 1], [15.2, 4.2, 2], [-4.2, 5.2, 3]]) add(x + y, () => flowers(s, x, y, i));
    },
    blocked: (x, y) => blocked(x, y) || (y > 13.6 && y < 15.2 && x > -10.8 && x < 20.8),
  });
}
