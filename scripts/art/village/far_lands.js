// «Дальние земли» map (docs/tasks/FARM_DYEWORKS_AND_ENDGAME.md §4а.9, part 1): the eight far lands around the village, painted
// with the farm's own drawing code (common.js: FarmScene methods + scene_buildings.js) like the village map (village.js).
// Projection = farm (TW 36, TH 18) scaled by K: canvas px = (OX + K*(x-y)*36, OY + K*((x+y)*18 - z)); the 3200x2400 canvas
// is the viewBox 2400x1800 at 4/3, the same frame as village.svg, so the game shows it with the village viewer.
// Live parts are not painted here: the fog over lands the player has not reached, the land name plates, the night tint and
// the lights are layers of the game placed from the coordinates this render exports (meta).
import {B,makeS,P,TW,TH} from './common.js';
import {smallAnimal} from '/static/scene_expansion.js';
import {SvgCtx} from './svg_ctx.js';
import {landGuideSvgs} from './land_guides.js';
import {GUEST_BOX} from './guests.js';
import {bunting} from '/static/land_fest_art.js';

export const LANDS = [
  // id, name, centre on the canvas (px), radius of its ground (px), ground
  {id: 'flood_meadows', name: 'Заливные луга', at: [800, 1700], r: 360, ground: 'meadow', plate: [640, 1470]},
  {id: 'steppe_kurgan', name: 'Степной курган', at: [2420, 1720], r: 380, ground: 'steppe', plate: [2470, 2010]},
  {id: 'stone_quarry', name: 'Каменный карьер', at: [620, 1120], r: 320, ground: 'quarry', plate: [620, 900]},
  {id: 'south_caravan', name: 'Южный караван', at: [2660, 1160], r: 360, ground: 'sand', plate: [2700, 930]},
  {id: 'sea_coast', name: 'Морское побережье', at: [420, 560], r: 300, ground: 'coast', plate: [600, 630]},
  {id: 'mountain_pasture', name: 'Горное пастбище', at: [2700, 560], r: 380, ground: 'pasture', plate: [2720, 360]},
  {id: 'north_taiga', name: 'Северная тайга', at: [1150, 720], r: 380, ground: 'taiga', plate: [1180, 470]},
  {id: 'old_observatory', name: 'Старая обсерватория', at: [1930, 400], r: 300, ground: 'hill', plate: [1930, 640]},
];
const VILLAGE = [1600, 2060];
// The player's camp («Стоянка», qw_farm/land_guides.py) on each land, in canvas px: a live sprite of the game, two stages.
// The kurgan already has a yurt of its own, so the player's stands apart in the open steppe.
const CAMPS = {
  flood_meadows: {at: [470, 1830], kind: 'reed'}, steppe_kurgan: {at: [2720, 1830], kind: 'yurt', felt: '#efe6cf', band: '#3f6f8a'},
  stone_quarry: {at: [330, 1300], kind: 'stone'}, south_caravan: {at: [2980, 1010], kind: 'tent'},
  sea_coast: {at: [420, 880], kind: 'shed'}, mountain_pasture: {at: [3000, 650], kind: 'yurt', felt: '#d6c9b1', band: '#5f7f9a'},
  north_taiga: {at: [900, 700], kind: 'log'}, old_observatory: {at: [2130, 450], kind: 'star'},
};
// The festival of each land (part 5 «События земель», qw_farm/land_fests.py): while it goes, its dressing stands beside the
// camp, a live sprite of the game: in front and to the left (the resident stands to the right) unless the land's own things
// stand there. Offset from the camp, canvas px.
const FEST_AT = {old_observatory: [-150, 70], stone_quarry: [-150, 70], flood_meadows: [-150, 70], sea_coast: [-160, 20],
  south_caravan: [70, 175], mountain_pasture: [60, 140], steppe_kurgan: [-150, 70], north_taiga: [-150, 70]};
const festAt = id => [CAMPS[id].at[0] + FEST_AT[id][0], CAMPS[id].at[1] + FEST_AT[id][1]];
// The «Большой тракт» (construction project ``road``): its building site just north of the village, a live sprite per stage.
const TRACT_SITE = [1690, 1800];
const GROUND = {
  grass: ['#b9ce98', '#bdd29d', '#c1d5a3', '#b6cd96'],
  meadow: ['#9ccd8a', '#a3d290', '#97c786', '#a8d595'],
  steppe: ['#d8d097', '#ded59e', '#d1c98e', '#dbd197'],
  quarry: ['#cfc9b6', '#c8c2ae', '#d4cfbd', '#c3bda8'],
  sand: ['#ead9a8', '#e5d39f', '#eedfb2', '#e0cc96'],
  coast: ['#ecdfb6', '#e8d9ac', '#f0e4c0', '#e4d4a4'],
  pasture: ['#bfd38f', '#c5d796', '#b8cd88', '#c9da9c'],
  taiga: ['#8aaa80', '#83a379', '#8faf84', '#7f9f76'],
  hill: ['#c7c89f', '#cdcda5', '#c2c398', '#d0cfa8'],
  sea: ['#8fbfc0', '#93c3c3', '#8abbbd', '#96c5c4'],
};

export async function render(opts = {}) {
  const W = 3200, H = 2400, OX = 1600, OY = -40, K = 1.55;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'); const s = makeS(ctx), S0 = s; s.sails = [];   // windmill sails are recorded, not painted (a live layer)
  ctx.setTransform(K, 0, 0, K, OX, OY);
  const scr = p => [Math.round(OX + K * p.x), Math.round(OY + K * p.y)];
  // a canvas point -> tile coordinates (z = 0)
  const T = (sx, sy) => { const u = (sx - OX) / (K * TW), v = (sy - OY) / (K * TH); return [(u + v) / 2, (v - u) / 2]; };
  const meta = {lands: {}, lights: [], village: VILLAGE, size: [W, H]};
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const hash = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };

  /* ---------- plan in canvas px ---------- */
  const SEA = [[-200, -200], [1180, -200], [1060, 20], [960, 120], [800, 190], [600, 250], [430, 330], [300, 470], [200, 640], [130, 830], [60, 980], [-60, 1100], [-200, 1200]];
  const inPolyPx = (x, y, pts) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  const RIVER_PX = [[1800, -120], [1760, 120], [1600, 420], [1520, 700], [1380, 980], [1200, 1260], [1020, 1520], [930, 1780], [1010, 2020], [1160, 2260], [1240, 2460]];
  const ROADS_PX = {
    west: [VILLAGE, [1380, 2000], [1170, 1950], [1060, 1912], [968, 1905], [878, 1897], [815, 1810], [800, 1700]],
    quarry: [[800, 1700], [760, 1500], [700, 1320], [620, 1120]],
    coast: [[620, 1120], [560, 920], [520, 760], [540, 690]],
    north: [VILLAGE, [1590, 1800], [1540, 1500], [1500, 1240], [1520, 1020], [1600, 860]],
    taiga: [[1600, 860], [1480, 864], [1400, 860], [1318, 852], [1230, 795], [1150, 720]],
    hill: [[1600, 860], [1700, 700], [1800, 560], [1930, 400]],
    east: [VILLAGE, [1840, 2040], [2120, 1880], [2420, 1720]],
    caravan: [[2420, 1720], [2540, 1480], [2620, 1300], [2660, 1160]],
    pasture: [[2660, 1160], [2700, 960], [2720, 780], [2700, 560]],
  };
  const MOUNTAINS = [[1240, 210], [1420, 150], [1640, 90], [2150, 120], [2350, 170], [2560, 230], [2800, 260], [3000, 230], [3200, 280]];

  // tile-space polylines (catmull) for the river and the roads
  function catmull(pts, step = .2) {
    const Q = [pts[0], ...pts, pts[pts.length - 1]], out = [];
    for (let i = 1; i < Q.length - 2; i++) {
      const [p0, p1, p2, p3] = [Q[i - 1], Q[i], Q[i + 1], Q[i + 2]], L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), n = Math.max(2, Math.floor(L / step));
      for (let k = 0; k < n; k++) { const t = k / n, t2 = t * t, t3 = t2 * t, f = j => .5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3); out.push([f(0), f(1)]); }
    }
    out.push(pts[pts.length - 1]); return out;
  }
  const river = catmull(RIVER_PX.map(p => T(...p)));
  const roads = Object.fromEntries(Object.entries(ROADS_PX).map(([k, pts]) => [k, catmull(pts.map(p => T(...p)))]));
  // «Агрохолдинг» (docs/tasks/FARM_KOMBINAT.md, «Железная дорога через всю игру»), opts.rail: the main line from the city
  // ends at the village halt east of the village; narrow-gauge lines run on to the steppe and the caravan
  // (east, ending below the camp's dunes: the mountain pasture keeps its paddock untouched) and over the river to the quarry (west). Their own courses through open ground; the map is laid out exactly as without them (same
  // random sequence), then the small things standing on a track (trees, bushes, stones, flowers) are taken away.
  const RAILS_PX = !opts.rail ? {} : {
    main: [[3360, 2330], [2900, 2290], [2450, 2240], [2150, 2200], [1960, 2170]],
    west: [[1960, 2170], [1820, 2280], [1600, 2330], [1380, 2300], [1160, 2255], [980, 2230], [800, 2210], [600, 2150], [400, 2090], [230, 1990], [160, 1820], [180, 1650], [290, 1520], [430, 1410], [585, 1268]],
    east: [[1960, 2170], [2100, 2080], [2250, 2010], [2450, 1995], [2640, 2040], [2880, 2130], [3060, 2080], [3140, 1950], [3110, 1780], [2980, 1640], [2830, 1560], [2690, 1500]],
  };
  const rails = Object.fromEntries(Object.entries(RAILS_PX).map(([k, pts]) => [k, catmull(pts.map(p => T(...p)))]));
  const RW = 1.7;
  const dist = (line, x, y) => { let m = 1e9; for (const [a, b] of line) { const d = (a - x) ** 2 + (b - y) ** 2; if (d < m) m = d; } return Math.sqrt(m); };
  const distRiver = (x, y) => dist(river, x, y);
  const distRoad = (x, y) => Math.min(...Object.values(roads).map(l => dist(l, x, y)));
  // a thing's ground point moved straight away from the nearest road until its centre is `r` tiles from the road's middle
  // (a road is 1.5 wide: r = its own half size + .75 keeps it off the road)
  const offRoad = (x, y, r) => {
    for (let k = 0; k < 60; k++) {
      let q = null, m = 1e9; for (const l of Object.values(roads)) for (const [a, b] of l) { const d = (a - x) ** 2 + (b - y) ** 2; if (d < m) { m = d; q = [a, b]; } }
      const d = Math.sqrt(m); if (d >= r) break; x += (x - q[0]) / (d || 1) * .1; y += (y - q[1]) / (d || 1) * .1;
    }
    return [x, y];
  };
  const toPx = (x, y) => scr(P(x, y));
  const inSea = (x, y) => { const [a, b] = toPx(x, y); return inPolyPx(a, b, SEA); };
  // the nearest land and how deep inside it a point is (0 = centre, 1 = its edge)
  const landAt = (x, y) => {
    const [px, py] = toPx(x, y);
    let best = null, bk = 9;
    for (const l of LANDS) { const d = Math.hypot(px - l.at[0], (py - l.at[1]) * 1.6) / l.r + (hash(x * 1.3, y * .7) - .5) * .12; if (d < bk) { bk = d; best = l; } }
    return [best, bk];
  };
  const groundAt = (x, y) => {
    const [px, py] = toPx(x, y);
    if (inPolyPx(px, py, SEA)) return 'sea';
    const [l, d] = landAt(x, y);
    return d < .98 ? l.ground : 'grass';
  };
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => '#' + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t).toString(16).padStart(2, '0')).join('');
  const smooth = (e0, e1, v) => { const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  // the beach: how near the sea a point is, in tiles (big = far)
  const seaDist = (x, y) => { for (let r = 1; r <= 4; r++) for (const [dx, dy] of [[r, 0], [0, r], [-r, 0], [0, -r], [r, r], [-r, -r], [r, -r], [-r, r]]) if (inSea(x + dx, y + dy)) return r; return 9; };

  /* ---------- depth-sorted things ---------- */
  // tagAt: the ground point of a small prop (tree, bush, stone, flowers), so a railway can take it away (opts.rail)
  const items = []; let tagAt = null; const add = (key, fn) => { items.push({key, fn, at: tagAt}); tagAt = null; };
  const taken = [];
  // opts.audit: who claimed each patch of ground, so a check can list things standing on a road or in the river
  const claim = (x0, y0, x1, y1) => taken.push(opts.audit ? [x0, y0, x1, y1, (new Error().stack.split('\n')[2] || '').trim()] : [x0, y0, x1, y1]);
  const free = (x, y, m = .5) => !taken.some(r => x > r[0] - m && x < r[2] + m && y > r[1] - m && y < r[3] + m);
  const open = (x, y, m = .9) => free(x, y, m) && distRiver(x, y) > RW / 2 + m && distRoad(x, y) > .9 + m && !inSea(x, y);
  const claimPx = (cx, cy, rt) => { const [x, y] = T(cx, cy); claim(x - rt, y - rt, x + rt, y + rt); };

  /* ---------- ground ---------- */
  function groundTiles() {
    for (let x = -40; x < 110; x++) for (let y = -60; y < 110; y++) {
      const [sx, sy] = toPx(x + .5, y + .5); if (sx < -140 || sx > W + 140 || sy < -90 || sy > H + 90) continue;
      const g = groundAt(x + .5, y + .5), r = hash(x, y), i = Math.floor(r * 4);
      if (g === 'sea') { s.tile(x, y, GROUND.coast[i]); continue; }   // under the sea shape: no gaps at its curved edge
      const [l, d] = landAt(x + .5, y + .5), grass = GROUND.grass[i];
      let col = mix(grass, GROUND[l.ground][i], 1 - smooth(.74, 1.08, d));
      const sd = seaDist(x + .5, y + .5); if (sd < 4) col = mix(col, GROUND.coast[i], 1 - smooth(1.5, 3.6, sd));
      s.tile(x, y, col, '#a5bd891e');
      const q = P(x + .48, y + .48);
      if (g === 'grass' || g === 'meadow' || g === 'pasture') { if (r > .6) { s.line(q.x - 8, q.y, q.x - 6, q.y - 4, '#8da87255', .8); s.line(q.x - 4, q.y + 1, q.x - 4, q.y - 2, '#9aaf7855', .8); } }
      else if (g === 'steppe') { if (r > .55) for (let k = -1; k <= 1; k++) s.line(q.x + k * 2, q.y, q.x + k * 3 + 2, q.y - 7, '#efeed866', .8); }
      else if (g === 'quarry') { if (r > .62) s.ellipse(q.x - 4, q.y, 4, 2, '#b4ad99'); }
      else if (g === 'sand' || g === 'coast') { if (r > .6) s.line(q.x - 10, q.y, q.x + 6, q.y - 1, '#d9c58f66', 1); }
      else if (g === 'taiga') { if (r > .58) s.ellipse(q.x - 3, q.y, 5, 2.4, '#7d9e7466'); }
    }
  }
  // the shore: wet sand and foam along the sea's edge
  function shore() {
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    const path = (dx, dy, k = 1) => { ctx.beginPath(); const c = [0, 0]; const pts = SEA.map(([x, y]) => [x * k + dx, y * k + dy]); ctx.moveTo(...pts[0]); for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2); } ctx.lineTo(...pts[pts.length - 1]); ctx.closePath(); };
    path(26, 22); ctx.fillStyle = '#d9cfa4'; ctx.fill();                     // wet sand
    path(12, 10); ctx.fillStyle = '#b7d6cf'; ctx.fill();                     // the shallows
    const g = ctx.createLinearGradient(0, 0, 700, 700); g.addColorStop(0, '#6f9fb0'); g.addColorStop(.6, '#86b5b9'); g.addColorStop(1, '#9cc6c1');
    path(0, 0); ctx.fillStyle = g; ctx.fill();
    ctx.lineCap = 'round';
    for (let k = 0; k < 3; k++) { path(-14 - k * 34, -12 - k * 30); ctx.strokeStyle = `rgba(240,248,244,${.55 - k * .14})`; ctx.lineWidth = 3 - k * .6; ctx.setLineDash([60 + k * 20, 40 + k * 30]); ctx.lineDashOffset = k * 37; ctx.stroke(); }
    ctx.setLineDash([]); path(6, 5); ctx.strokeStyle = '#f2f7f1'; ctx.lineWidth = 3.2; ctx.stroke();
    for (let i = 0; i < 26; i++) { const x = 40 + hash(i, 4) * 820, y = 30 + hash(i, 9) * 700; if (!inPolyPx(x + 40, y + 30, SEA)) continue; ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 14, y - 5, x + 28, y); ctx.strokeStyle = '#e8f3ea99'; ctx.lineWidth = 2; ctx.stroke(); }
    ctx.restore();
  }
  function isoStroke(pts, w, col, alpha = 1) {
    ctx.save(); ctx.transform(TW, TH, -TW, TH, 0, 0); ctx.globalAlpha = alpha; ctx.beginPath();
    pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
    ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(); ctx.restore();
  }
  function riverDraw() {
    isoStroke(river, RW + 1.9, '#c3cfaa'); isoStroke(river, RW + .8, '#ded9b4');
    isoStroke(river, RW, '#a6cdbf'); isoStroke(river, RW * .62, '#8fbdb4'); isoStroke(river, RW * .28, '#80b3ac', .8);
    for (let i = 6; i < river.length - 4; i += 9) { const [x, y] = river[i], p = P(x + (hash(i, 1) - .5) * .5, y); s.line(p.x - 10, p.y, p.x + 12, p.y, '#e8f3ea88', 1.6); }
    // reeds on the banks (fewer outside the meadows)
    for (let i = 4; i < river.length - 2; i += 7) {
      const [x, y] = river[i], [x2, y2] = river[i + 1], dx = x2 - x, dy = y2 - y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
      for (const sd of [-1, 1]) {
        const ex = x + nx * (RW / 2 - .05) * sd, ey = y + ny * (RW / 2 - .05) * sd, [px, py] = toPx(ex, ey);
        const inMeadow = Math.hypot(px - 800, py - 1700) < 420;
        if (distRoad(ex, ey) < 1.4 || hash(i, sd * 3) < (inMeadow ? .1 : .6)) continue;
        tagAt = [ex, ey]; add(ex + ey, () => reeds(P(ex, ey), i));
      }
    }
  }
  function reeds(e, i) { for (let k = 0; k < 4; k++) { const bx = e.x + (k - 1.5) * 3.2, h = 14 + ((i * 3 + k * 5) % 7); s.line(bx, e.y, bx + (k % 2 ? 2 : -2), e.y - h, '#68925d', 1.6); if (k % 2) s.ellipse(bx + 2, e.y - h - 2, 1.7, 4, '#8b6a48'); } s.ellipse(e.x, e.y + 1, 9, 2.6, '#7fb092aa'); }
  // river crossings: the stretch of a line over the water and its sandy banks, padded with `pad` points of dry ground on
  // each side for the ramps, so a bridge runs along its own road (or track) and starts and ends on it
  const BANK = RW / 2 + .45;
  const spansOf = (l, pad = 4) => {
    const out = []; let i0 = -1;
    for (let i = 0; i <= l.length; i++) {
      const w = i < l.length && distRiver(...l[i]) < BANK;
      if (w && i0 < 0) i0 = i;
      if (!w && i0 >= 0) { out.push([Math.max(0, i0 - pad), Math.min(l.length - 1, i - 1 + pad)]); i0 = -1; }
    }
    return out;
  };
  // the pieces of a line off its bridges, each ending where a ramp starts
  const dryPieces = (l, spans) => { const out = []; let a = 0; for (const [i0, i1] of spans) { if (i0 > a) out.push(l.slice(a, i0 + 1)); a = i1; } if (a < l.length - 1) out.push(l.slice(a)); return out; };
  // a deck's height along its points: up a ramp of `ramp` points from the ground, level over the water, down again
  const lift = (n, h, ramp) => Array.from({length: n}, (_, i) => h * smooth(0, ramp / (n - 1), i / (n - 1)) * smooth(0, ramp / (n - 1), 1 - i / (n - 1)));
  const sideLine = (l, d) => l.map(([x, y], i) => { const [a, b] = l[Math.max(0, i - 1)], [c, e] = l[Math.min(l.length - 1, i + 1)], L = Math.hypot(c - a, e - b) || 1; return [x - (e - b) / L * d, y + (c - a) / L * d]; });
  // a crossing is straight: the points between its ramp feet go on the line joining them (the bridge, the road and the cart's way agree)
  const straighten = (l, spans) => { for (const [i0, i1] of spans) for (let i = i0 + 1; i < i1; i++) { const t = (i - i0) / (i1 - i0); l[i] = [l[i0][0] + (l[i1][0] - l[i0][0]) * t, l[i0][1] + (l[i1][1] - l[i0][1]) * t]; } return spans; };
  const roadSpans = Object.fromEntries(Object.entries(roads).map(([k, l]) => [k, straighten(l, spansOf(l))]));
  const roadsDry = Object.entries(roads).flatMap(([k, l]) => dryPieces(l, roadSpans[k]));
  function roadsDraw() {
    if (opts.paved) return pavedDraw();
    for (const l of roadsDry) isoStroke(l, 1.5, '#cdbf94');
    for (const l of roadsDry) isoStroke(l, 1.15, '#e4d7b0');
    for (const l of Object.values(roads)) for (let i = 3; i < l.length - 3; i += 5) { const [x, y] = l[i]; if (distRiver(x, y) < RW / 2 + .4) continue; const q = P(x, y); s.ellipse(q.x + (hash(i, 2) - .5) * 14, q.y, 3, 1, '#c5ba934c'); }
  }
  // the «Большой тракт» open (opts.paved): the same roads as a stone causeway with kerbs and setts (a second map image)
  function pavedDraw() {
    for (const l of roadsDry) isoStroke(l, 1.62, '#a9a28f');
    for (const l of roadsDry) isoStroke(l, 1.4, '#c9c3b0');
    for (const l of roadsDry) isoStroke(l, 1.12, '#d9d4c3');
    for (const l of Object.values(roads)) for (let i = 2; i < l.length - 2; i += 2) {
      const [x, y] = l[i]; if (distRiver(x, y) < BANK + .6) continue;
      const [x2, y2] = l[i + 1], dx = x2 - x, dy = y2 - y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
      for (const k of [-.36, 0, .36]) { const q = P(x + nx * (k + (i % 4 ? .18 : 0) * Math.sign(k || 1)), y + ny * k); s.ellipse(q.x, q.y, 3.4, 1.5, (i + Math.round(k * 10)) % 3 ? '#c4bead' : '#cfc9b7'); }
    }
  }
  // a timber bridge over a line's (straightened) river crossing, points i0..i1: piles in the water, side beams, the deck
  // rising off the ground at both ends; `deck(run, z, L, R, at, lo, hi)` draws what lies on points lo..hi of it (planks
  // and handrails for a road, sleepers and rails for a track). A bridge is long and crosses the depth order, so it is
  // painted in short pieces, each sorted at its own ground point like any other thing (a tree in front of one end covers
  // it, a tree behind is covered)
  function timberBridge(l, i0, i1, wd, h, deck) {
    const run = l.slice(i0, i1 + 1), n = run.length, z = lift(n, h, 6), PIECE = 3;
    for (const [x, y] of run) claim(x - 1.4, y - 1.4, x + 1.4, y + 1.4);
    const L = sideLine(run, -wd), R = sideLine(run, wd), at = (q, i, dz = 0) => P(q[0], q[1], z[i] + dz);
    for (let lo = 0; lo < n - 1; lo += PIECE) {
      const hi = Math.min(n - 1, lo + PIECE), idx = Array.from({length: hi - lo + 1}, (_, k) => lo + k), [mx, my] = run[(lo + hi) >> 1];
      add(mx + my, () => {
        if (lo % 3 === 0) for (const i of idx.filter(i => i % 3 === 0 && i < hi || i === n - 1)) if (distRiver(...run[i]) < RW / 2 + .2) for (const q of [L[i], R[i]]) { const g = P(q[0], q[1], -2), t = at(q, i); s.line(g.x, g.y, t.x, t.y, '#6f563d', 2.4); }
        for (const side of [L, R]) s.poly([...idx.map(i => at(side[i], i)), ...idx.map(i => at(side[i], i, -Math.min(2.5, z[i]))).reverse()], '#7f6448');
        s.poly([...idx.map(i => at(L[i], i)), ...idx.map(i => at(R[i], i)).reverse()], '#b48f66');
        deck(run, z, L, R, at, lo, hi);
      });
    }
  }
  function bridge(l, i0, i1) {
    timberBridge(l, i0, i1, .62, 6, (run, z, L, R, at, lo, hi) => {
      for (let i = lo; i < hi; i++) if (i % 2 && i < run.length - 1) { const a = at(L[i], i), b = at(R[i], i); s.line(a.x, a.y, b.x, b.y, '#8f7051', 1); }
      const up = [...z.keys()].filter(i => z[i] > 3);   // handrails only where the deck is off the ground
      if (up.length < 2) return;
      const last = up[up.length - 1];
      for (const side of [L, R]) {
        for (const [k, i] of up.entries()) if ((k % 4 === 0 || i === last) && i >= lo && (i < hi || i === last && i <= hi)) { const a = at(side[i], i), b = at(side[i], i, 10); s.line(a.x, a.y, b.x, b.y, '#8a6c4c', 2); }
        for (const i of up) if (i > lo && i <= hi && i - 1 >= up[0]) { const a = at(side[i - 1], i - 1, 10), b = at(side[i], i, 10); s.line(a.x, a.y, b.x, b.y, '#9c7a58', 2.2); }
      }
    });
  }
  // the railways (opts.rail): a gravel bed, sleepers, two rails; trestle bridges where a line crosses the river
  const GAUGE = {main: .3, west: .2, east: .2};
  function track(l, g, z, main) {   // sleepers and rails over a polyline in tile space, at height z (a number, or one per point)
    const sl = main ? .3 : .22, zs = Array.isArray(z) ? z : l.map(() => z), Pz = (dz = 0) => ([x, y], i) => P(x, y, zs[i] + dz);
    const A = sideLine(l, -sl).map(Pz()), Bs = sideLine(l, sl).map(Pz());
    for (let i = 0; i < l.length; i++) s.line(A[i].x, A[i].y, Bs[i].x, Bs[i].y, main ? '#7a5f44' : '#8a6e50', main ? 2.6 : 2);
    for (const d of [-g / 2, g / 2]) { const r = sideLine(l, d).map(Pz()); r.forEach((q, i) => i && s.line(r[i - 1].x, r[i - 1].y, q.x, q.y, '#5f6461', main ? 1.8 : 1.4)); }
    for (const d of [-g / 2, g / 2]) { const r = sideLine(l, d - .015).map(Pz(.8)); r.forEach((q, i) => i && s.line(r[i - 1].x, r[i - 1].y, q.x, q.y, '#dfe2db', .7)); }
  }
  function railsDraw() {
    for (const [k, l] of Object.entries(rails)) {
      const main = k === 'main', spans = straighten(l, spansOf(l));
      for (const run of dryPieces(l, spans)) {
        isoStroke(run, main ? .86 : .56, main ? '#ada48f' : '#bfb28e'); if (main) isoStroke(run, .66, '#bdb4a0');
        track(run, GAUGE[k], 0, main);
      }
      for (const [i0, i1] of spans) timberBridge(l, i0, i1, main ? .45 : .34, 5, (run, z, L, R, at, lo, hi) => track(run.slice(lo, hi + 1), GAUGE[k], z.slice(lo, hi + 1), main));
    }
    // the ends of the narrow gauge: a timber buffer stop across the track
    for (const k of ['west', 'east']) { const l = rails[k], [x, y] = l[l.length - 1], [a, b] = l[l.length - 2], L = Math.hypot(x - a, y - b), fx = (x - a) / L, fy = (y - b) / L, nx = -fy, ny = fx;
      claim(x - .6, y - .6, x + .6, y + .6);
      add(x + y + .2, () => { const c = (u, v, z) => P(x + nx * u + fx * v, y + ny * u + fy * v, z);
        s.poly([c(-.22, 0, 0), c(.22, 0, 0), c(.22, 0, 9), c(-.22, 0, 9)], '#7a5f44');
        for (let i = 0; i < 4; i++) { const u0 = -.22 + i * .11; s.poly([c(u0, -.01, 3), c(u0 + .11, -.01, 3), c(u0 + .11, -.01, 8), c(u0, -.01, 8)], i % 2 ? '#f1ece0' : '#c9564a'); }
      }); }
    // the village halt: a low platform along the main line's last stretch, a lamp
    { const l = rails.main, run = l.slice(l.length - 14, l.length - 2), side = sideLine(run, -.42), far = sideLine(run, -.8), [mx, my] = run[6];
      for (const [x, y] of run) claim(x - .5, y - .5, x + .5, y + .5);
      add(mx + my - .4, () => {
        const top = [...side.map(([x, y]) => P(x, y, 5)), ...far.slice().reverse().map(([x, y]) => P(x, y, 5))];
        s.poly([...side.map(([x, y]) => P(x, y, 0)), ...side.slice().reverse().map(([x, y]) => P(x, y, 5))], '#b9b096');
        s.poly(top, '#d6cfb6'); const e = side.map(([x, y]) => P(x, y, 5)); e.forEach((q, i) => i && s.line(e[i - 1].x, e[i - 1].y, q.x, q.y, '#efe7cf', 1.4));
      });
      const [lx, ly] = far[2]; add(lx + ly + .1, () => s.lantern(P(lx, ly)));
    }
  }

  /* ---------- the edge of the world: mountains at the back ---------- */
  function mountains() {
    // far range in haze, then the near range with snow caps; drawn before everything (it is the farthest)
    const ridge = (pts, col, base) => { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.beginPath(); ctx.moveTo(pts[0][0], base); for (const [x, y] of pts) ctx.lineTo(x, y); ctx.lineTo(pts[pts.length - 1][0], base); ctx.closePath(); ctx.fillStyle = col; ctx.fill(); ctx.restore(); };
    const peaks = (x0, x1, top, base, n, col, shade, snow) => {
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (let i = 0; i < n; i++) {
        const cx = x0 + (x1 - x0) * (i + .5) / n + (hash(i, top) - .5) * 60, h = top + hash(i * 3, base) * 70, w = 150 + hash(i, 7) * 90, y = base - h;
        ctx.beginPath(); ctx.moveTo(cx - w, base); ctx.lineTo(cx, y); ctx.lineTo(cx + w, base); ctx.closePath(); ctx.fillStyle = col; ctx.fill();
        ctx.beginPath(); ctx.moveTo(cx, y); ctx.lineTo(cx + w, base); ctx.lineTo(cx + w * .2, base); ctx.closePath(); ctx.fillStyle = shade; ctx.fill();
        if (snow) { ctx.beginPath(); ctx.moveTo(cx - w * .26, y + h * .26); ctx.lineTo(cx, y); ctx.lineTo(cx + w * .26, y + h * .26); ctx.lineTo(cx + w * .1, y + h * .2); ctx.lineTo(cx - .02 * w, y + h * .3); ctx.lineTo(cx - w * .12, y + h * .21); ctx.closePath(); ctx.fillStyle = '#f6f5ee'; ctx.fill(); }
      }
      ctx.restore();
    };
    peaks(1150, 3300, 150, 300, 9, '#b9c5bb', '#aab8ad', false);
    beyondGlow();                    // the light of the fallen star rises from behind the near range
    peaks(1250, 3250, 190, 360, 8, '#a6b8a8', '#94a897', true);
    // foothills: rounded green-grey shoulders that sink into the plain
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const [cx, cy, rx, ry, col] of [[1350, 330, 260, 90, '#a9bc9f'], [1760, 300, 300, 80, '#a4b89b'], [2250, 330, 320, 90, '#a9bc9f'], [2800, 350, 330, 96, '#a4b89b'], [3150, 360, 260, 90, '#a9bc9f'],
      [1550, 380, 240, 60, '#b2c4a4'], [2050, 380, 280, 66, '#b4c6a6'], [2550, 400, 260, 64, '#b2c4a4'], [3050, 410, 240, 60, '#b4c6a6']]) { ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, Math.PI, 0); ctx.closePath(); ctx.fillStyle = col; ctx.fill(); }
    ctx.restore();
  }

  /* ---------- «Карта звездочёта» (§4а.9 part 4): the trail beyond the pass, under its own fog until the finale ---------- */
  // the pass: the gap between two near peaks where the far range shows (right of the observatory), and the star's light over it
  const PASS = [2250, 222], STAR = [2254, 112];
  function beyondGlow() {
    const [gx, gy] = STAR;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    const g = ctx.createRadialGradient(gx, gy, 6, gx, gy + 20, 170);
    g.addColorStop(0, 'rgba(255,236,170,.95)'); g.addColorStop(.35, 'rgba(250,226,150,.55)'); g.addColorStop(1, 'rgba(250,226,150,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(gx, gy + 20, 170, 120, 0, 0, Math.PI * 2); ctx.fill();
    // the star itself: a four-pointed sparkle with a white heart
    const star = (r, col) => { ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 - Math.PI / 2, d = i % 2 ? r * .28 : r; ctx.lineTo(gx + Math.cos(a) * d, gy + Math.sin(a) * d); } ctx.closePath(); ctx.fillStyle = col; ctx.fill(); };
    star(26, '#f2c46a'); star(15, '#fff4d2');
    ctx.restore();
    meta.lights.push([gx, gy, 'star']);   // at night the star shines through the dark (the game hides it under the fog beyond)
  }
  function beyondTrail() {
    // from the back of the observatory hill up the slope in switchbacks to the pass; a post with a sign points over it,
    // and the star-gazer's dotted line goes on to the light
    const [px, py] = PASS, pts = [[2040, 318], [2118, 302], [2196, 284], [2150, 264], [2226, 242], [px, py]];
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const path = () => { ctx.beginPath(); ctx.moveTo(...pts[0]); for (const q of pts.slice(1)) ctx.lineTo(...q); };
    path(); ctx.strokeStyle = '#8f9c86'; ctx.lineWidth = 8; ctx.stroke();
    path(); ctx.strokeStyle = '#eadfbd'; ctx.lineWidth = 5; ctx.stroke();
    ctx.setLineDash([5, 8]); ctx.beginPath(); ctx.moveTo(px + 2, py - 6); ctx.quadraticCurveTo(px + 14, py - 56, STAR[0], STAR[1] + 30);
    ctx.strokeStyle = '#c99a46'; ctx.lineWidth = 3; ctx.stroke(); ctx.setLineDash([]);
    // the post at the pass, its plank pointing up and right, a star burnt on it
    const sx = px - 14, sy = py + 4;
    ctx.fillStyle = '#41623530'; ctx.beginPath(); ctx.ellipse(sx, sy, 9, 3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7a5c3e'; ctx.fillRect(sx - 2, sy - 34, 4, 34);
    ctx.beginPath(); ctx.moveTo(sx - 10, sy - 30); ctx.lineTo(sx + 14, sy - 38); ctx.lineTo(sx + 20, sy - 33); ctx.lineTo(sx + 14, sy - 28); ctx.lineTo(sx - 10, sy - 21); ctx.closePath(); ctx.fillStyle = '#b48a5a'; ctx.fill();
    ctx.fillStyle = '#f2c46a'; ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, d = i % 2 ? 1.6 : 3.8; ctx.lineTo(sx + 3 + Math.cos(a) * d, sy - 29 + Math.sin(a) * d); } ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  /* ---------- the village at the bottom ---------- */
  function village() {
    const [vx, vy] = T(...VILLAGE);
    const bx = Math.round(vx), by = Math.round(vy);
    const houses = [['house', -3, -3, 2, 2], ['bakery', 1, -4, 2, 2], ['mill', -5, 1, 2, 2], ['barn', 2, 1, 3, 2], ['dairy', -2, 3, 2, 2]];
    for (const [type, dx, dy, w, h] of houses) {
      const o = {type, x: bx + dx, y: by + dy, w, h, level: 1, jobs: []}; claim(o.x - .3, o.y - .3, o.x + w + .3, o.y + h + .3);
      add(o.x + w + o.y + h, () => B.TYPES[type](s, o));
    }
    // the little square and the signpost to the far lands
    claim(bx - .6, by - .6, bx + .6, by + .6);
    add(bx + by - 1, () => { s.poly([P(bx - .9, by - .9), P(bx + .9, by - .9), P(bx + .9, by + .9), P(bx - .9, by + .9)], '#e4dcc1'); });
    add(bx + by + .2, () => signpost(bx, by));
    for (const [dx, dy] of [[-4, -1], [4, -2], [-1, -5], [5, 4], [-5, 4], [0, 6]]) tree(bx + dx, by + dy, .9);
    for (const [dx, dy] of [[-1.2, -1.5], [1.6, 1.3]]) add(bx + dx + by + dy, () => s.lantern(P(bx + dx, by + dy)));
  }
  function signpost(x, y) {
    const p = P(x, y); s.shadow(p.x, p.y, 10, 4); s.line(p.x, p.y, p.x, p.y - 46, '#8a6a45', 3);
    for (const [dy, dir, col] of [[-42, 1, '#d8b886'], [-32, -1, '#d2b07c'], [-22, 1, '#dcbc8c']]) {
      const x0 = p.x, y0 = p.y + dy, w = 26 * dir;
      s.poly([{x: x0, y: y0}, {x: x0 + w, y: y0 - 3}, {x: x0 + w + 5 * dir, y: y0 + 2}, {x: x0 + w, y: y0 + 6}, {x: x0, y: y0 + 9}], col);
      s.line(x0 + 4 * dir, y0 + 4, x0 + (w - 4 * dir), y0 + 2, '#a88a5c', .8);
    }
  }

  /* ---------- props ---------- */
  function tree(x, y, k = 1, fruit = null) { if (!open(x, y, .2)) return; claim(x - .3, y - .3, x + .3, y + .3); tagAt = [x, y]; add(x + y, () => { s.treeSprite(x, y, k); if (fruit) { const p = P(x, y); for (const [dx, dy] of [[-10, -44], [8, -50], [12, -36]]) s.ellipse(p.x + dx * k, p.y + dy * k, 2.4 * k, 2.4 * k, fruit); } }); }
  function pine(x, y, k = 1, dark = false) {
    if (!open(x, y, .15)) return; claim(x - .25, y - .25, x + .25, y + .25);
    tagAt = [x, y]; add(x + y, () => {
      const p = P(x, y), c = ctx, [a, b, tip] = dark ? ['#5f8a63', '#557f5a', '#7aa073'] : ['#7da073', '#71976d', '#96b183'];
      c.save(); c.translate(p.x, p.y); c.scale(k, k); s.shadow(0, 0, 17, 7); s.line(0, 0, 0, -14, '#8a7656', 4);
      for (const [t, w, bb] of [[-62, 20, -12], [-78, 16, -32], [-92, 12, -50]]) { s.poly([{x: 0, y: t}, {x: -w, y: bb}, {x: 0, y: bb + 3}], a); s.poly([{x: 0, y: t}, {x: w, y: bb}, {x: 0, y: bb + 3}], b); }
      s.poly([{x: 0, y: -92}, {x: -5, y: -80}, {x: 0, y: -82}], tip); c.restore();
    });
  }
  function bush(x, y, berry = null) { if (!open(x, y, .1)) return; tagAt = [x, y]; add(x + y, () => { const p = P(x, y); s.ellipse(p.x + 3, p.y + 2, 12, 4.5, '#6f8e5a30'); s.ellipse(p.x - 5, p.y - 3, 7, 6, '#78a269'); s.ellipse(p.x + 4, p.y - 4, 6.5, 5.5, '#86b074'); s.ellipse(p.x - 1, p.y - 8, 5.5, 5, '#8fbb7c'); if (berry) for (const [dx, dy] of [[-4, -6], [3, -7], [0, -10], [5, -3]]) s.ellipse(p.x + dx, p.y + dy, 1.6, 1.6, berry); }); }
  function rock(x, y, k = 1) { if (!open(x, y, 0)) return; tagAt = [x, y]; add(x + y, () => { const p = P(x, y); s.ellipse(p.x + 3, p.y + 2, 10 * k, 3.6 * k, '#7d806e30'); s.ellipse(p.x, p.y - 1, 8.5 * k, 4.4 * k, '#9c9e8e'); s.ellipse(p.x - 1, p.y - 4 * k, 7 * k, 5 * k, '#b1b3a2'); s.ellipse(p.x - 2, p.y - 5.5 * k, 3 * k, 1.6 * k, '#cfd1c0'); }); }
  function grassTuft(x, y, col = '#f4f1e1') { tagAt = [x, y]; add(x + y, () => { const p = P(x, y); for (let k = -2; k <= 2; k++) s.line(p.x + k * 1.6, p.y, p.x + k * 3.4 + 3, p.y - 14 - Math.abs(k) * -2, col, 1); }); }
  function fence(x1, y1, x2, y2, col = '#a98260') {
    const n = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / 1.1));
    for (let i = 0; i < n; i++) {
      const a = [x1 + (x2 - x1) * i / n, y1 + (y2 - y1) * i / n], b = [x1 + (x2 - x1) * (i + 1) / n, y1 + (y2 - y1) * (i + 1) / n];
      add(Math.max(a[0], b[0]) + Math.max(a[1], b[1]), () => { B.L(s, a[0], a[1], 0, a[0], a[1], 14, col, 2); B.L(s, a[0], a[1], 11, b[0], b[1], 11, col, 1.6); B.L(s, a[0], a[1], 6, b[0], b[1], 6, col, 1.6); });
    }
  }
  // scatter: count things of fn over the land's ground, keeping roads, rivers and claims clear
  // a scattered thing does not stand just in front of a road (a tree there would hide it); behind a road it may
  const hidesRoad = (x, y) => Object.values(roads).some(l => l.some(([a, b]) => a + b < x + y && (a - x) ** 2 + (b - y) ** 2 < 1.9 ** 2));
  function scatter(l, n, fn, inner = .2, outer = .95) {
    let placed = 0;
    for (let t = 0; t < n * 12 && placed < n; t++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(inner * inner + rnd() * (outer * outer - inner * inner)) * l.r;
      const [x, y] = T(l.at[0] + Math.cos(a) * d, l.at[1] + Math.sin(a) * d / 1.6);
      if (groundAt(x, y) !== l.ground || !open(x, y, .3) || hidesRoad(x, y)) continue;
      fn(x, y); placed++;
    }
  }

  /* ---------- the lands ---------- */
  const at = id => LANDS.find(l => l.id === id);
  function meadows() {
    const l = at('flood_meadows'), [cx, cy] = T(...l.at);
    // woad strips: yellow flowers on blue-green stems, rows across the field
    const fx = cx - 3.2, fy = cy + 1.2; claim(fx - .3, fy - .3, fx + 3.3, fy + 2.3);
    add(fx + fy - .5, () => { s.poly([P(fx, fy), P(fx + 3, fy), P(fx + 3, fy + 2), P(fx, fy + 2)], '#a8a074'); for (let x = fx + .25; x < fx + 3; x += .5) s.poly([P(x, fy + .1), P(x + .3, fy + .1), P(x + .3, fy + 1.9), P(x, fy + 1.9)], '#8f8a5e'); });
    for (let x = fx + .4; x < fx + 3; x += .5) for (let y = fy + .35; y < fy + 2; y += .42) add(x + y, () => { const p = P(x, y); s.line(p.x, p.y, p.x, p.y - 8, '#6f8fa3', 1.2); for (const [dx, dy] of [[-1.8, -9], [0, -10.6], [1.8, -9]]) s.ellipse(p.x + dx, p.y + dy, 1.5, 1.4, '#e8c64a'); });
    // the willow by the water and a rack of drying baskets
    tree(cx + 1.6, cy - 2.4, 1.15); tree(cx - 4.6, cy - 1.6, .95);
    const [rx, ry] = offRoad(cx - 1.4, cy + 4.3, 1.9); claim(rx - .4, ry - .9, rx + .4, ry + .9);
    add(rx + ry + .9, () => {
      for (const dy of [-.8, .8]) B.L(s, rx, ry + dy, 0, rx, ry + dy, 24, '#8a6c4c', 2.2);
      B.L(s, rx, ry - .9, 22, rx, ry + .9, 22, '#9c7a58', 2);
      for (const [dy, col] of [[-.45, '#c8a56c'], [0, '#b99459'], [.45, '#d4b37a']]) { const p = P(rx, ry + dy, 14); s.ellipse(p.x, p.y, 6, 7, col); s.ellipse(p.x, p.y - 5, 6, 2, '#a98a54'); s.line(p.x - 5, p.y - 1, p.x + 5, p.y - 1, '#a58552', .8); }
    });
    // a boat pulled up on the bank
    const [bx, by] = T(1000, 1640);
    add(bx + by, () => { const p = P(bx, by); s.ellipse(p.x, p.y + 2, 26, 6, '#41623522'); s.poly([{x: p.x - 24, y: p.y - 6}, {x: p.x + 22, y: p.y - 12}, {x: p.x + 16, y: p.y}, {x: p.x - 18, y: p.y + 4}], '#8f6b48'); s.poly([{x: p.x - 20, y: p.y - 6}, {x: p.x + 18, y: p.y - 11}, {x: p.x + 14, y: p.y - 5}, {x: p.x - 16, y: p.y - 2}], '#b8946a'); });
    // flood pools left by the spring water and haystacks on the mown part
    for (const [px, py, r] of [[600, 1600, 44], [700, 1840, 36], [980, 1780, 30]]) { const [x, y] = T(px, py); claim(x - 1, y - 1, x + 1, y + 1); add(x + y - 1.2, () => pondDraw(px, py, r)); }
    for (const [px, py] of [[880, 1580], [940, 1520], [560, 1760]]) { const [x, y] = T(px, py); if (open(x, y, .3) && distRoad(x, y) > 1.6) { claim(x - .6, y - .6, x + .6, y + .6); add(x + y + .5, () => haystack(x, y)); } }
    scatter(l, 10, (x, y) => bush(x, y, rnd() < .5 ? '#e8c64a' : null), .35);
    scatter(l, 8, (x, y) => flowers(x, y), .3);
    scatter(l, 5, (x, y) => tree(x, y, .8 + rnd() * .3), .55);
  }
  function haystack(x, y) { const p = P(x, y); s.shadow(p.x, p.y, 26, 10); ctx.beginPath(); ctx.moveTo(p.x - 24, p.y); ctx.bezierCurveTo(p.x - 26, p.y - 26, p.x - 12, p.y - 40, p.x, p.y - 40); ctx.bezierCurveTo(p.x + 12, p.y - 40, p.x + 26, p.y - 26, p.x + 24, p.y); ctx.quadraticCurveTo(p.x, p.y + 8, p.x - 24, p.y); ctx.closePath(); ctx.fillStyle = '#dcc77a'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(p.x + 4, p.y + 6); ctx.bezierCurveTo(p.x + 16, p.y, p.x + 24, p.y - 14, p.x + 20, p.y - 26); ctx.bezierCurveTo(p.x + 26, p.y - 12, p.x + 26, p.y - 2, p.x + 24, p.y); ctx.closePath(); ctx.fillStyle = '#ccb465'; ctx.fill(); for (const dx of [-12, -2, 8]) s.line(p.x + dx, p.y - 4, p.x + dx + 3, p.y - 22, '#c2a95a', 1); s.line(p.x, p.y - 40, p.x, p.y - 48, '#8a6a45', 1.6); }
  function flowers(x, y) { tagAt = [x, y]; add(x + y, () => { const p = P(x, y), cols = ['#e7a8b5', '#f1dc8a', '#c3b0de', '#f4f1e6']; for (let i = 0; i < 6; i++) { const fx = p.x + (i - 2.5) * 4.3, fy = p.y + ((i * 5) % 4) - 1, h = 6 + ((i * 3) % 4); s.line(fx, fy, fx, fy - h, '#7ea468', 1); s.ellipse(fx, fy - h - 1, 2.1, 1.8, cols[i % 4]); } }); }
  function kurgan() {
    const l = at('steppe_kurgan'), [cx, cy] = T(l.at[0] + 40, l.at[1] - 30);
    claim(cx - 2.6, cy - 2.6, cx + 2.6, cy + 2.6);
    add(cx + cy - 1.5, () => {
      const p = P(cx, cy);
      s.ellipse(p.x + 10, p.y + 8, 150, 50, '#41623518');
      ctx.beginPath(); ctx.moveTo(p.x - 140, p.y + 10); ctx.bezierCurveTo(p.x - 90, p.y - 70, p.x + 80, p.y - 74, p.x + 140, p.y + 6); ctx.quadraticCurveTo(p.x, p.y + 50, p.x - 140, p.y + 10); ctx.closePath(); ctx.fillStyle = '#bfc48c'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(p.x - 20, p.y - 52); ctx.bezierCurveTo(p.x + 60, p.y - 52, p.x + 110, p.y - 20, p.x + 140, p.y + 6); ctx.quadraticCurveTo(p.x + 60, p.y + 34, p.x + 10, p.y + 30); ctx.closePath(); ctx.fillStyle = '#b2b780'; ctx.fill();
      for (let i = 0; i < 9; i++) { const gx = p.x - 100 + i * 25, gy = p.y - 10 - Math.sin(i / 8 * Math.PI) * 44; for (let k = -1; k <= 1; k++) s.line(gx + k * 2, gy, gx + k * 3 + 3, gy - 9, '#eeecd4aa', .9); }
      // the stone figure on top (a weathered idol: head, shoulders, hands over the belly)
      const t = {x: p.x - 6, y: p.y - 50};
      s.ellipse(t.x + 4, t.y + 2, 14, 4, '#41623533');
      s.poly([{x: t.x - 9, y: t.y}, {x: t.x - 10, y: t.y - 30}, {x: t.x - 6, y: t.y - 36}, {x: t.x + 6, y: t.y - 36}, {x: t.x + 10, y: t.y - 30}, {x: t.x + 9, y: t.y}], '#a29d8e');
      s.poly([{x: t.x + 2, y: t.y}, {x: t.x + 3, y: t.y - 36}, {x: t.x + 6, y: t.y - 36}, {x: t.x + 10, y: t.y - 30}, {x: t.x + 9, y: t.y}], '#8f8a7c');
      s.ellipse(t.x, t.y - 44, 7, 8, '#a8a394'); s.ellipse(t.x + 3, t.y - 44, 4, 7, '#948f80');
      s.line(t.x - 7, t.y - 18, t.x + 7, t.y - 18, '#7f7a6c', 1.4); s.line(t.x - 2, t.y - 46, t.x + 2, t.y - 46, '#6f6a5e', 1);
    });
    // a yurt by the road and the madder bushes (red roots show at the stems)
    const [yx, yy] = T(l.at[0] - 140, l.at[1] + 60); claim(yx - 1.1, yy - 1.1, yx + 1.1, yy + 1.1);
    add(yx + yy + .9, () => yurt(yx, yy));
    // two smaller old mounds further out and a horse tethered by the yurt
    for (const [px, py, k] of [[2620, 1880, .5], [2240, 1560, .42]]) { const [x, y] = T(px, py); claim(x - 1.2, y - 1.2, x + 1.2, y + 1.2); add(x + y - 1, () => { const q = P(x, y); ctx.beginPath(); ctx.ellipse(q.x, q.y, 140 * k, 54 * k, 0, Math.PI, 0); ctx.closePath(); ctx.fillStyle = '#c4c58f'; ctx.fill(); ctx.beginPath(); ctx.ellipse(q.x + 20 * k, q.y, 120 * k, 50 * k, 0, Math.PI * 1.5, 0); ctx.lineTo(q.x + 20 * k, q.y); ctx.closePath(); ctx.fillStyle = '#b6b882'; ctx.fill(); }); }
    { const [hx, hy] = T(l.at[0] - 40, l.at[1] + 110); claim(hx - .5, hy - .4, hx + .5, hy + .4); add(hx + hy, () => horse(hx, hy)); }
    scatter(l, 12, (x, y) => madder(x, y), .45);
    scatter(l, 14, (x, y) => grassTuft(x, y), .2);
  }
  // a felt yurt (the kurgan's, and the camps of the steppe and the pasture): any scene, felt, band and radius
  function yurt(x, y, s = S0, felt = '#efe6cf', band = '#b8574c', r = .8) {
    const ctx = s.c, p = P(x, y), k = r / .8, R = 40.7 * k, H = 32 * k; s.shadow(p.x, p.y, 44 * k, 16 * k);
    B.cyl(s, x, y, r, 0, 20, felt, B.sh(felt, -.04));
    for (const z of [6, 14]) { ctx.beginPath(); ctx.ellipse(p.x, p.y - z, r * 36 * 1.414, r * 18 * 1.414, 0, 0, Math.PI); ctx.strokeStyle = band; ctx.lineWidth = 1.6; ctx.stroke(); }
    const top = P(x, y, 20); ctx.beginPath(); ctx.ellipse(top.x, top.y, R, 20.4 * k, 0, 0, Math.PI * 2); ctx.fillStyle = B.sh(felt, -.06); ctx.fill();
    ctx.beginPath(); ctx.moveTo(top.x - R, top.y); ctx.quadraticCurveTo(top.x - 18 * k, top.y - H + 2, top.x, top.y - H); ctx.quadraticCurveTo(top.x + 18 * k, top.y - H + 2, top.x + R, top.y); ctx.quadraticCurveTo(top.x, top.y + 20 * k, top.x - R, top.y); ctx.closePath(); ctx.fillStyle = B.sh(felt, -.02); ctx.fill();
    ctx.beginPath(); ctx.moveTo(top.x, top.y - H); ctx.quadraticCurveTo(top.x + 18 * k, top.y - H + 2, top.x + R, top.y); ctx.quadraticCurveTo(top.x + 20 * k, top.y + 14 * k, top.x + 6 * k, top.y + 18 * k); ctx.closePath(); ctx.fillStyle = B.sh(felt, -.09); ctx.fill();
    s.ellipse(top.x, top.y - H + 1, 6 * k, 3 * k, '#9a7f5c');
    const d = P(x + r, y + .15 * k); s.poly([{x: d.x - 6, y: d.y - 2}, {x: d.x + 6, y: d.y - 5}, {x: d.x + 6, y: d.y - 19}, {x: d.x - 6, y: d.y - 16}], band); s.poly([{x: d.x - 4, y: d.y - 3}, {x: d.x + 4, y: d.y - 5}, {x: d.x + 4, y: d.y - 16}, {x: d.x - 4, y: d.y - 14}], B.sh(band, -.16));
  }
  function horse(x, y, s = S0) {
    const p = P(x, y); s.shadow(p.x, p.y, 20, 6);
    for (const dx of [-9, -5, 6, 10]) s.line(p.x + dx, p.y - 12, p.x + dx + (dx > 0 ? 1 : -1), p.y, '#7a5a3c', 2.2);
    s.ellipse(p.x, p.y - 17, 14, 7, '#9c6b45'); s.ellipse(p.x + 2, p.y - 19, 9, 4, '#a9784f');
    s.poly([{x: p.x + 10, y: p.y - 20}, {x: p.x + 16, y: p.y - 34}, {x: p.x + 22, y: p.y - 33}, {x: p.x + 16, y: p.y - 18}], '#9c6b45');
    s.ellipse(p.x + 21, p.y - 33, 5, 3.4, '#9c6b45'); s.poly([{x: p.x + 11, y: p.y - 22}, {x: p.x + 15, y: p.y - 35}, {x: p.x + 13, y: p.y - 22}], '#5e4330');
    s.line(p.x - 13, p.y - 18, p.x - 17, p.y - 7, '#5e4330', 2.4);
  }
  function madder(x, y) { tagAt = [x, y]; add(x + y, () => { const p = P(x, y); s.ellipse(p.x, p.y + 1, 9, 3, '#7d6a4a33'); for (const dx of [-4, 0, 4]) { s.line(p.x + dx, p.y, p.x + dx, p.y - 10, '#7f9a6a', 1); for (const k of [3, 6]) s.line(p.x + dx - 2.6, p.y - k, p.x + dx + 2.6, p.y - k - 1, '#8fae6f', 1); } s.ellipse(p.x + 2, p.y - 11, 1.2, 1.2, '#b8574c'); s.ellipse(p.x - 3, p.y - 9, 1.2, 1.2, '#b8574c'); s.ellipse(p.x, p.y + .5, 3, 1.3, '#b8574c'); }); }
  function quarry() {
    const l = at('stone_quarry'), [cx, cy] = T(...l.at);
    claim(cx - 2.8, cy - 2.8, cx + 2.8, cy + 2.8);
    // the pit: three ledges stepping down, each a darker iso ring
    add(cx + cy - 2.6, () => {
      const ring = (r, z, top, side) => {
        const a = P(cx - r, cy - r, -z), b = P(cx + r, cy - r, -z), c = P(cx + r, cy + r, -z), d = P(cx - r, cy + r, -z);
        s.poly([a, b, c, d], top);
        const dz = 14, a2 = P(cx - r, cy - r, -z - dz), b2 = P(cx + r, cy - r, -z - dz), d2 = P(cx - r, cy + r, -z - dz);
        s.poly([a, b, b2, a2], side); s.poly([a, d, d2, a2], side);
      };
      ring(2.6, 0, '#bdb6a2', '#a39c87'); ring(2.0, 14, '#b2ab96', '#958e79'); ring(1.4, 28, '#a7a08b', '#88816c'); ring(.8, 42, '#9a937d', '#7c7561');
      for (const [dx, dy, z] of [[-1.8, .4, 14], [.6, -1.7, 28], [-.4, .2, 42]]) { const p = P(cx + dx, cy + dy, -z); s.line(p.x - 14, p.y, p.x + 10, p.y + 2, '#8a836e', 1); }
    });
    // stone blocks ready to haul and a wooden winch over the rim
    for (const [dx, dy, h] of [[3.4, .2, 10], [3.6, 1.1, 10], [3.0, 1.0, 20]]) { const x = cx + dx, y = cy + dy; claim(x - .4, y - .4, x + .4, y + .4); add(x + y + .5, () => B.fullBox(s, '#c6c0ad', x - .32, y - .32, x + .32, y + .32, h - 10, h, '#d9d4c4')); }
    const wx = cx + .2, wy = cy - 3.1; claim(wx - .6, wy - .6, wx + .6, wy + .6);
    add(wx + wy + .6, () => { B.L(s, wx - .5, wy, 0, wx, wy, 40, '#8a6c4c', 2.4); B.L(s, wx + .5, wy, 0, wx, wy, 40, '#8a6c4c', 2.4); B.L(s, wx, wy, 40, wx, wy + 1.6, 34, '#9c7a58', 2); const r = P(wx, wy + 1.6, 34), g = P(wx, wy + 1.6, 8); s.line(r.x, r.y, g.x, g.y, '#6f6a5e', .8); B.fullBox(s, '#b1aa96', wx - .18, wy + 1.42, wx + .18, wy + 1.78, 2, 8, '#c7c1ae'); });
    // a cart of stones on the road
    const [kx, ky] = T(l.at[0] + 130, l.at[1] + 140); add(kx + ky + .6, () => cart(kx, ky, '#c6c0ad'));
    // a cliff face where the stone is cut into the hillside, with a heap of rubble
    { const [x, y] = T(l.at[0] - 170, l.at[1] - 120); claim(x - 1.4, y - 1.4, x + 1.4, y + 1.4); add(x + y - .6, () => cliff(x, y)); }
    for (const [px, py] of [[760, 1260], [470, 1200]]) { const [x, y] = T(px, py); if (open(x, y, .2)) { claim(x - .5, y - .5, x + .5, y + .5); add(x + y + .3, () => rubble(x, y)); } }
    scatter(l, 14, (x, y) => rock(x, y, .7 + rnd() * .6), .5);
    scatter(l, 4, (x, y) => pine(x, y, .8), .75);
  }
  function cliff(x, y) {
    const p = P(x, y);
    s.poly([{x: p.x - 90, y: p.y + 20}, {x: p.x - 70, y: p.y - 70}, {x: p.x - 20, y: p.y - 96}, {x: p.x + 40, y: p.y - 80}, {x: p.x + 90, y: p.y - 30}, {x: p.x + 80, y: p.y + 30}], '#b9b29e');
    s.poly([{x: p.x - 60, y: p.y + 24}, {x: p.x - 50, y: p.y - 40}, {x: p.x - 10, y: p.y - 56}, {x: p.x + 30, y: p.y - 46}, {x: p.x + 46, y: p.y + 30}], '#d6d0bd');
    for (const [dx, dy, w] of [[-46, -26, 70], [-40, -6, 80], [-34, 14, 76]]) s.line(p.x + dx, p.y + dy, p.x + dx + w, p.y + dy + 4, '#bfb8a4', 1.2);
    for (const [dx, dy] of [[-30, -40], [10, -30], [-6, 0]]) s.line(p.x + dx, p.y + dy, p.x + dx + 2, p.y + dy + 16, '#bfb8a4', 1);
    s.poly([{x: p.x + 40, y: p.y - 80}, {x: p.x + 90, y: p.y - 30}, {x: p.x + 80, y: p.y + 30}, {x: p.x + 46, y: p.y + 30}, {x: p.x + 30, y: p.y - 46}], '#a59e89');
    s.poly([{x: p.x - 70, y: p.y - 70}, {x: p.x - 20, y: p.y - 96}, {x: p.x + 40, y: p.y - 80}, {x: p.x + 10, y: p.y - 78}, {x: p.x - 30, y: p.y - 70}], '#8fae7a');
  }
  function rubble(x, y) { const p = P(x, y); s.shadow(p.x, p.y, 24, 8); for (const [dx, dy, r, c] of [[-10, -4, 8, '#b1aa96'], [6, -2, 9, '#c6c0ad'], [-2, -10, 7, '#d4cebd'], [10, -9, 5, '#b9b29e'], [-14, 2, 5, '#c6c0ad']]) s.ellipse(p.x + dx, p.y + dy, r, r * .7, c); }
  function cart(x, y, load) {
    const p = P(x, y); s.shadow(p.x, p.y, 26, 8);
    B.fullBox(s, '#a47544', x - .5, y - .3, x + .5, y + .3, 6, 14, '#b88a58');
    for (const [dx, dy, col] of [[-.2, -.05, load], [.15, .1, load], [0, -.15, load]]) { const q = P(x + dx, y + dy, 18); s.ellipse(q.x, q.y, 6, 4, col); s.ellipse(q.x - 1, q.y - 1.6, 3.4, 1.8, '#e2ddce'); }
    for (const dx of [-.3, .3]) { const w = P(x + dx, y + .34, 6); s.ellipse(w.x, w.y, 6, 6, '#57695b'); s.ellipse(w.x, w.y, 2.4, 2.4, '#d6d1ab'); }
    B.L(s, x + .5, y, 10, x + 1.2, y, 6, '#8a6a45', 1.6);
  }
  function caravan() {
    const l = at('south_caravan'), [cx, cy] = T(...l.at);
    // striped tents around a fire, carts under canvas, bales of silk; a lilac saffron field
    for (const [dx, dy, a, b] of [[-1.6, -1.4, '#e9dfc4', '#b8574c'], [1.6, -1.8, '#efe6cf', '#5f6c94'], [-.6, 1.8, '#e9dfc4', '#e2b04a']]) {
      const [x, y] = offRoad(cx + dx, cy + dy, 1.9); claim(x - 1, y - 1, x + 1, y + 1); add(x + y + .8, () => tent(x, y, a, b));
    }
    claim(cx - .4, cy - .4, cx + .4, cy + .4);
    add(cx + cy, () => { const p = P(cx, cy); s.ellipse(p.x, p.y, 14, 6, '#8d8678'); for (const [dx, dy] of [[-8, -1], [6, -2], [0, 3]]) s.line(p.x + dx, p.y + dy, p.x - dx * .4, p.y - 6, '#7a5a3c', 2.2); s.ellipse(p.x, p.y - 7, 5, 6, '#f2b25a'); s.ellipse(p.x, p.y - 8, 2.6, 4, '#fae39a'); meta.lights.push(scr({x: p.x, y: p.y - 8}).concat('fire')); });
    for (const [dx, dy] of [[2.8, .8], [3.4, 2.4]]) { const x = cx + dx, y = cy + dy; claim(x - .9, y - .6, x + .9, y + .6); add(x + y + .6, () => wagon(x, y)); }
    for (const [dx, dy, col] of [[1.2, 1.3, '#e8d3b0'], [1.5, 1.6, '#d7b6c9'], [1.0, 1.7, '#cfd8b6']]) { const x = cx + dx, y = cy + dy; add(x + y, () => B.bale(s, x, y, .22, 8)); add(x + y + .01, () => { const q = P(x, y, 8); s.ellipse(q.x, q.y, 6, 3, col); }); }
    const fx = cx - 5.6, fy = cy + .2; claim(fx - .2, fy - .2, fx + 2.4, fy + 2.4);
    add(fx + fy - .4, () => { s.poly([P(fx, fy), P(fx + 2.2, fy), P(fx + 2.2, fy + 2.2), P(fx, fy + 2.2)], '#b3a07a'); });
    for (let x = fx + .3; x < fx + 2.2; x += .45) for (let y = fy + .3; y < fy + 2.2; y += .4) add(x + y, () => { const p = P(x, y); s.line(p.x, p.y, p.x, p.y - 6, '#8fae6f', 1); s.ellipse(p.x, p.y - 7, 2.4, 1.8, '#a98fc6'); s.ellipse(p.x + .5, p.y - 7.5, .8, .8, '#e2593e'); });
    // low dunes of blown sand
    // a dune is wide on the screen: it is narrowed until its foot keeps off the roads
    for (const [px, py, w0] of [[2880, 1060, 150], [2860, 1300, 120], [2460, 1060, 110]]) { const [x, y] = T(px, py); if (!open(x, y, .2)) continue;
      let w = w0; while (w > 50 && [-1, -.5, 0, .5, 1].some(f => distRoad(...T(px + K * w * f, py + K * 10)) < 1.1)) w -= 10; if (w <= 50) continue; claim(x - .8, y - .8, x + .8, y + .8); add(x + y - .5, () => { const q = P(x, y); ctx.beginPath(); ctx.moveTo(q.x - w, q.y + 10); ctx.quadraticCurveTo(q.x - w * .2, q.y - 40, q.x + w * .4, q.y - 18); ctx.quadraticCurveTo(q.x + w * .8, q.y - 4, q.x + w, q.y + 10); ctx.closePath(); ctx.fillStyle = '#e8d29c'; ctx.fill(); ctx.beginPath(); ctx.moveTo(q.x - w * .2, q.y - 28); ctx.quadraticCurveTo(q.x + w * .4, q.y - 18, q.x + w, q.y + 10); ctx.lineTo(q.x + w * .3, q.y + 10); ctx.closePath(); ctx.fillStyle = '#dcc48a'; ctx.fill(); }); }
    scatter(l, 9, (x, y) => grassTuft(x, y, '#efe3c0'), .5);
    scatter(l, 5, (x, y) => rock(x, y, .6), .6);
  }
  function tent(x, y, cloth, stripe, s = S0) {
    const r = .85, H = 34, p = P(x, y), tip = P(x, y, H);
    const a = P(x - r, y + r), b = P(x + r, y + r), c = P(x + r, y - r);
    s.shadow(p.x, p.y, 40, 15);
    s.poly([tip, a, b], cloth); s.poly([tip, b, c], '#d9ceb2');
    for (const t of [.25, .55, .8]) { const l0 = {x: tip.x + (a.x - tip.x) * t, y: tip.y + (a.y - tip.y) * t}, l1 = {x: tip.x + (b.x - tip.x) * t, y: tip.y + (b.y - tip.y) * t}; s.line(l0.x, l0.y, l1.x, l1.y, stripe, 2.4); }
    const d = P(x + .1, y + r); s.poly([{x: d.x - 7, y: d.y}, {x: d.x + 5, y: d.y - 1}, {x: d.x, y: d.y - 20}], '#6b5a44');
    s.line(tip.x, tip.y, tip.x, tip.y - 10, '#8a6a45', 1.4); s.poly([{x: tip.x, y: tip.y - 10}, {x: tip.x + 9, y: tip.y - 8}, {x: tip.x, y: tip.y - 6}], stripe);
  }
  // a covered wagon, long along the x axis (as the caravan's) or along y (a cart driving up the screen)
  function wagon(x, y, s = S0, axis = 'x') {
    const ctx = s.c, p = P(x, y), X = axis === 'x', hx = X ? .7 : .35, hy = X ? .35 : .7; s.shadow(p.x, p.y, 30, 10);
    B.fullBox(s, '#a47544', x - hx, y - hy, x + hx, y + hy, 6, 12, '#b88a58');
    // the canvas is a half cylinder along the long side: a, b = the near bottom edge (back, front), c = the far corner of the
    // front end, a2 = of the back end; the ridge runs over the middles of the two ends
    const a = X ? P(x - hx, y + hy, 12) : P(x + hx, y - hy, 12), a2 = P(x - hx, y - hy, 12), b = P(x + hx, y + hy, 12), c = X ? P(x + hx, y - hy, 12) : P(x - hx, y + hy, 12);
    const R = 26, tb = {x: (a.x + a2.x) / 2, y: (a.y + a2.y) / 2 - R}, tf = {x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 - R};
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(a.x, tb.y, tb.x, tb.y); ctx.lineTo(tf.x, tf.y); ctx.quadraticCurveTo(b.x, tf.y, b.x, b.y); ctx.closePath(); ctx.fillStyle = '#f1e6c9'; ctx.fill();
    for (const t of [.34, .67]) { const q = {x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t}, r = {x: tb.x + (tf.x - tb.x) * t, y: tb.y + (tf.y - tb.y) * t}; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.quadraticCurveTo(q.x, r.y, r.x, r.y); ctx.strokeStyle = '#d8caa6'; ctx.lineWidth = 1.4; ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.quadraticCurveTo(b.x, tf.y, tf.x, tf.y); ctx.quadraticCurveTo(c.x, tf.y, c.x, c.y); ctx.closePath(); ctx.fillStyle = '#ddd0ae'; ctx.fill();
    for (const d of [-.45, .45]) { const w = X ? P(x + d, y + .38, 6) : P(x + .38, y + d, 6); s.ellipse(w.x, w.y, 7, 7, '#57695b'); s.ellipse(w.x, w.y, 2.6, 2.6, '#d6d1ab'); }
  }
  function coast() {
    const l = at('sea_coast');
    // the lighthouse on the spit, a boat on the sand, nets on poles and white salt pans
    const [hx, hy] = T(300, 470); claim(hx - .8, hy - .8, hx + .8, hy + .8);
    add(hx + hy + .6, () => lighthouse(hx, hy));
    const [bx, by] = T(330, 640); claim(bx - 1, by - .6, bx + 1, by + .6);
    add(bx + by + .4, () => { const p = P(bx, by); s.ellipse(p.x, p.y + 3, 34, 8, '#41623522'); s.poly([{x: p.x - 34, y: p.y - 10}, {x: p.x + 30, y: p.y - 20}, {x: p.x + 22, y: p.y}, {x: p.x - 26, y: p.y + 6}], '#6f8fa3'); s.poly([{x: p.x - 28, y: p.y - 10}, {x: p.x + 26, y: p.y - 18}, {x: p.x + 20, y: p.y - 10}, {x: p.x - 22, y: p.y - 3}], '#c9b78f'); s.line(p.x - 2, p.y - 12, p.x + 2, p.y - 46, '#8a6a45', 2); s.poly([{x: p.x + 2, y: p.y - 44}, {x: p.x + 24, y: p.y - 18}, {x: p.x + 2, y: p.y - 16}], '#efe6cf'); });
    const [nx, ny] = T(560, 520); claim(nx - .3, ny - 1.4, nx + .3, ny + 1.4);
    add(nx + ny + 1.3, () => { for (const dy of [-1.2, 0, 1.2]) B.L(s, nx, ny + dy, 0, nx, ny + dy, 28, '#8a6c4c', 2); for (const [a, b] of [[-1.2, 0], [0, 1.2]]) { const pts = []; for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(P(nx, ny + a + (b - a) * t, 26 - 7 * Math.sin(Math.PI * t))); } for (let i = 0; i < pts.length - 1; i++) { s.line(pts[i].x, pts[i].y, pts[i].x, pts[i].y + 14 - Math.abs(4 - i) * 2, '#7a8a8a', .7); s.line(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, '#6f7f80', 1); } } });
    const [px0, py0] = T(330, 700); claim(px0 - .2, py0 - .2, px0 + 2.6, py0 + 1.8);
    add(px0 + py0, () => { for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { const x = px0 + i * .85, y = py0 + j * .85; s.poly([P(x, y), P(x + .75, y), P(x + .75, y + .75), P(x, y + .75)], '#d8ccaa'); s.poly([P(x + .08, y + .08), P(x + .67, y + .08), P(x + .67, y + .67), P(x + .08, y + .67)], (i + j) % 2 ? '#f6f5ee' : '#e9f1ee'); } });
    { const [x, y] = T(560, 700); claim(x - .3, y - .3, x + 1.6, y + 1.4); add(x + 1.4 + y + 1.2, () => { B.shadowAt(s, x, y, x + 1.4, y + 1.2, 38, 14); B.box(s, '#b8c4c8', x, y, x + 1.4, y + 1.2, 0, 18); B.boards(s, 'y', y + 1.2, x, x + 1.4, 0, 18, 5, 'rgba(40,60,70,.25)'); B.doorY(s, y + 1.2, x + .45, .32, 14, '#5f6c74', '#dfe6e8'); B.winX(s, x + 1.4, y + .6, 8, .24, 7); B.hipRoof(s, x, y, x + 1.4, y + 1.2, 18, 14, '#6f8fa3', .12); }); }
    scatter(l, 12, (x, y) => grassTuft(x, y, '#c9c48f'), .3);
    scatter(l, 4, (x, y) => rock(x, y, .8), .4);
    // gulls over the water fly in the game (meta.gulls)
    meta.gulls = [[260, 300], [330, 270], [600, 160], [180, 760]];
  }
  function lighthouse(x, y) {
    const p = P(x, y); s.shadow(p.x, p.y, 30, 12);
    B.cyl(s, x, y, .7, 0, 8, '#a9a28e', '#c1bba8');
    const bands = ['#f3efe2', '#c9604f', '#f3efe2', '#c9604f', '#f3efe2'];
    bands.forEach((col, i) => B.cyl(s, x, y, .5 - i * .03, 8 + i * 14, 8 + (i + 1) * 14, col, col));
    const top = 8 + 5 * 14; B.cyl(s, x, y, .48, top, top + 3, '#5f5a50', '#6f6a5e');
    const g = P(x, y, top + 3); s.poly([{x: g.x - 12, y: g.y}, {x: g.x + 12, y: g.y}, {x: g.x + 12, y: g.y - 14}, {x: g.x - 12, y: g.y - 14}], '#fbe7a4'); s.line(g.x - 4, g.y, g.x - 4, g.y - 14, '#5f5a50', 1.4); s.line(g.x + 4, g.y, g.x + 4, g.y - 14, '#5f5a50', 1.4);
    s.poly([{x: g.x - 16, y: g.y - 14}, {x: g.x, y: g.y - 30}, {x: g.x + 16, y: g.y - 14}], '#c9604f');
    meta.lights.push(scr({x: g.x, y: g.y - 7}).concat('beacon'));
  }
  function pasture() {
    const l = at('mountain_pasture'), [cx, cy] = T(...l.at);
    // a stone shepherd's hut with a turf roof, a fold of stones, yaks grazing on the slope
    const hx = cx - 1.6, hy = cy - 1.2; claim(hx - .3, hy - .3, hx + 2.1, hy + 1.8);
    add(hx + 2 + hy + 1.6, () => { B.shadowAt(s, hx, hy, hx + 1.8, hy + 1.5, 46, 18); B.box(s, '#c9c3b0', hx, hy, hx + 1.8, hy + 1.5, 0, 22); B.doorY(s, hy + 1.5, hx + .6, .36, 16, '#7f6a4d', '#e5d9bb'); B.winX(s, hx + 1.8, hy + .75, 9, .28, 8); B.hipRoof(s, hx, hy, hx + 1.8, hy + 1.5, 22, 16, '#8fae6f', .12); B.chimney(s, hx + .5, hy + .4, 30, 40, '#a8a28f'); B.smoke(s,hx + .5, hy + .4, 40); });
    // the fold stands beside the road, not across it; two yaks in it, the rest grazing off the road
    const [pcx, pcy] = offRoad(cx + 2.7, cy + 1.6, 2.5), fx = pcx - 1.3, fy = pcy - 1; fence(fx, fy, fx + 2.6, fy, '#a9a28e'); fence(fx, fy, fx, fy + 2, '#a9a28e'); fence(fx + 2.6, fy, fx + 2.6, fy + 2, '#a9a28e');
    for (const [ox, oy, k, inFold] of [[-.5, 0, .85, 1], [.5, -.6, .8, 1], [.4, 2.8, .85], [-2.4, 1.6, .8], [1.4, 3.6, .75]]) { const [x, y] = inFold ? [pcx + ox, pcy + oy] : offRoad(cx + ox, cy + oy, 1.2); claim(x - .4, y - .3, x + .4, y + .3); add(x + y, () => { const p = P(x, y); ctx.save(); ctx.translate(p.x, p.y); ctx.scale(k, k); smallAnimal(s, 0, 0, 'yak'); ctx.restore(); }); }
    scatter(l, 10, (x, y) => rock(x, y, .6 + rnd() * .5), .5);
    scatter(l, 10, (x, y) => alpineFlowers(x, y), .3);
    scatter(l, 6, (x, y) => pine(x, y, .75), .7);
  }
  function alpineFlowers(x, y) { tagAt = [x, y]; add(x + y, () => { const p = P(x, y); for (let i = 0; i < 4; i++) { const fx = p.x + (i - 1.5) * 4, fy = p.y + (i % 2), h = 5 + (i % 2) * 2; s.line(fx, fy, fx, fy - h, '#7ea468', 1); s.ellipse(fx, fy - h - 1, 2.2, 2, i % 2 ? '#f4f1e6' : '#c3b0de'); s.ellipse(fx, fy - h - 1, .8, .8, '#f1dc8a'); } }); }
  function taiga() {
    const l = at('north_taiga'), [cx, cy] = T(...l.at);
    // a log hut in a clearing, a bog with a boardwalk, cloudberries, and the cedar forest all around
    const hx = cx - .2, hy = cy - .6; claim(hx - .4, hy - .4, hx + 2, hy + 1.8);
    add(hx + 1.6 + hy + 1.4, () => { B.shadowAt(s, hx, hy, hx + 1.6, hy + 1.4, 42, 16); B.box(s, '#a47c55', hx, hy, hx + 1.6, hy + 1.4, 0, 20); B.boards(s, 'y', hy + 1.4, hx, hx + 1.6, 0, 20, 5, 'rgba(70,45,25,.35)'); B.boards(s, 'x', hx + 1.6, hy, hy + 1.4, 0, 20, 5, 'rgba(70,45,25,.35)'); B.doorY(s, hy + 1.4, hx + .5, .34, 15, '#6b5238', '#c9a57a'); B.winX(s, hx + 1.6, hy + .7, 8, .26, 7); B.hipRoof(s, hx, hy, hx + 1.6, hy + 1.4, 20, 18, '#7c6a52', .14); B.chimney(s, hx + 1.1, hy + .4, 26, 38, '#8f8a7c'); B.smoke(s,hx + 1.1, hy + .4, 38); });
    meta.lights.push(scr(P(hx + 1.6, hy + .7, 12)).concat('window'));
    const [bx, by] = offRoad(...T(l.at[0] - 170, l.at[1] + 100), 2.5); claim(bx - 1.6, by - 1.2, bx + 1.6, by + 1.2);
    add(bx + by - 1.2, () => { const p = P(bx, by); for (const [dx, dy, rx, ry] of [[-30, 0, 60, 22], [34, 10, 44, 16], [0, -14, 30, 10]]) { s.ellipse(p.x + dx, p.y + dy, rx + 6, ry + 4, '#8fae84'); s.ellipse(p.x + dx, p.y + dy, rx, ry, '#7da1a0'); s.ellipse(p.x + dx - rx * .3, p.y + dy - ry * .2, rx * .4, ry * .25, '#a3c4bf'); } });
    add(bx + by - 1.1, () => { for (let i = -3; i <= 3; i++) { const q = P(bx + i * .45, by + .2); s.poly([{x: q.x - 10, y: q.y - 2}, {x: q.x + 6, y: q.y - 6}, {x: q.x + 10, y: q.y - 2}, {x: q.x - 6, y: q.y + 2}], '#b48f66'); } });
    scatter(l, 10, (x, y) => bush(x, y, '#f2a04a'), .3, .7);
    scatter(l, 70, (x, y) => pine(x, y, .85 + rnd() * .5, rnd() < .6), .3, 1.05);
  }
  function observatory() {
    const l = at('old_observatory'), [cx, cy] = T(...l.at);
    claim(cx - 2.2, cy - 2.2, cx + 2.2, cy + 2.2);
    // the bare hill and the tower with its dome and telescope
    add(cx + cy - 2, () => {
      const p = P(cx, cy);
      ctx.beginPath(); ctx.moveTo(p.x - 200, p.y + 40); ctx.bezierCurveTo(p.x - 130, p.y - 40, p.x - 60, p.y - 70, p.x, p.y - 70); ctx.bezierCurveTo(p.x + 70, p.y - 70, p.x + 140, p.y - 30, p.x + 210, p.y + 36); ctx.quadraticCurveTo(p.x, p.y + 80, p.x - 200, p.y + 40); ctx.closePath(); ctx.fillStyle = '#bcbe92'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(p.x + 10, p.y - 70); ctx.bezierCurveTo(p.x + 80, p.y - 68, p.x + 150, p.y - 26, p.x + 210, p.y + 36); ctx.quadraticCurveTo(p.x + 100, p.y + 70, p.x + 30, p.y + 60); ctx.closePath(); ctx.fillStyle = '#adb084'; ctx.fill();
      for (let i = 0; i < 6; i++) { const gx = p.x - 120 + i * 48, gy = p.y - 30 - Math.sin(i / 5 * Math.PI) * 36; s.line(gx, gy, gx + 3, gy - 8, '#e9e6c8aa', 1); }
    });
    const tx = cx + .1, ty = cy - .1, base = 70 / 1;   // the tower stands on the hilltop (z ≈ the hill's height)
    add(cx + cy + 1, () => {
      const g = P(tx, ty, base); s.ellipse(g.x + 8, g.y + 4, 40, 12, '#41623530');
      B.cyl(s, tx, ty, .62, base, base + 52, '#c9c3b0', '#d6d0bd');
      for (let z = base + 8; z < base + 52; z += 9) { const a = P(tx, ty, z); ctx.beginPath(); ctx.ellipse(a.x, a.y, .62 * 36 * 1.414, .62 * 18 * 1.414, 0, 0, Math.PI); ctx.strokeStyle = 'rgba(0,0,0,.12)'; ctx.lineWidth = 1; ctx.stroke(); }
      const w = P(tx + .62, ty + .1, base + 30); s.poly([{x: w.x - 5, y: w.y + 7}, {x: w.x + 5, y: w.y + 4}, {x: w.x + 5, y: w.y - 8}, {x: w.x - 5, y: w.y - 5}], '#f2c46a');
      meta.lights.push(scr({x: w.x, y: w.y}).concat('window'));
      const d = P(tx + .35, ty + .55, base); s.poly([{x: d.x - 6, y: d.y}, {x: d.x + 6, y: d.y - 3}, {x: d.x + 6, y: d.y - 18}, {x: d.x - 6, y: d.y - 15}], '#6b5a44');
      const top = P(tx, ty, base + 52), R = .74 * 36 * 1.414;
      ctx.beginPath(); ctx.ellipse(top.x, top.y, R, R / 2, 0, 0, Math.PI * 2); ctx.fillStyle = '#8f8a7c'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(top.x - R, top.y); ctx.bezierCurveTo(top.x - R, top.y - R * 1.1, top.x + R, top.y - R * 1.1, top.x + R, top.y); ctx.quadraticCurveTo(top.x, top.y + R / 2, top.x - R, top.y); ctx.closePath(); ctx.fillStyle = '#7d8aa0'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(top.x + 4, top.y - R * .82); ctx.bezierCurveTo(top.x + R * .7, top.y - R * .78, top.x + R, top.y - R * .4, top.x + R, top.y); ctx.quadraticCurveTo(top.x + R * .5, top.y + R * .4, top.x + 6, top.y + R * .48); ctx.closePath(); ctx.fillStyle = '#6c788d'; ctx.fill();
      s.poly([{x: top.x - 5, y: top.y + 2}, {x: top.x - 3, y: top.y - R * .82}, {x: top.x + 4, y: top.y - R * .82}, {x: top.x + 5, y: top.y + 3}], '#3f4656');
      ctx.save(); ctx.translate(top.x, top.y - R * .5); ctx.rotate(-1.2); ctx.fillStyle = '#8b6a3c'; ctx.fillRect(0, -4, 34, 8); ctx.fillStyle = '#d8b46a'; ctx.fillRect(30, -5, 5, 10); ctx.restore();
    });
    for (const [dx, dy] of [[-1.6, 1.2], [1.4, 1.4], [-1.9, -.6]]) rock(cx + dx, cy + dy, .7);
  }

  /* ---------- the outskirts between the lands ---------- */
  // between the lands: groves (leafy or pine), open meadows with flowers, a few ponds, odd bushes and stones
  const GROVES = [[1280, 1560, 'leaf'], [1880, 1500, 'leaf'], [2060, 1180, 'mixed'], [1880, 880, 'pine'], [2280, 760, 'pine'], [2300, 1300, 'leaf'],
    [380, 1460, 'mixed'], [300, 1900, 'leaf'], [560, 2180, 'leaf'], [2900, 1980, 'mixed'], [3020, 1500, 'pine'], [2100, 2240, 'leaf'], [1000, 980, 'pine'], [880, 420, 'pine']];
  const PONDS = [[1840, 1240, 60], [420, 1640, 50], [2960, 860, 46]];
  function wilds() {
    // a belt of pines along the foot of the mountains hides where the foothills meet the plain
    for (let px = 1180; px < W + 40; px += 34 + rnd() * 26) { const py = 400 + rnd() * 50 + (px > 2400 ? 20 : 0), [x, y] = T(px, py); if (Math.abs(px - 1930) < 230) continue; if (open(x, y, .1)) pine(x, y, .9 + rnd() * .3, rnd() < .4); }
    for (const [px, py, r] of PONDS) { const [x, y] = T(px, py); claim(x - 1.4, y - 1.4, x + 1.4, y + 1.4); add(x + y - 1.5, () => pondDraw(px, py, r)); }
    for (const [gx, gy, kind] of GROVES) for (let t = 0; t < 40; t++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * 170, [x, y] = T(gx + Math.cos(a) * d, gy + Math.sin(a) * d / 1.6);
      if (groundAt(x, y) !== 'grass' || !open(x, y, .5)) continue;
      const pick = kind === 'mixed' ? (rnd() < .5 ? 'leaf' : 'pine') : kind;
      pick === 'leaf' ? tree(x, y, .8 + rnd() * .35, rnd() < .12 ? '#e0815a' : null) : pine(x, y, .85 + rnd() * .3);
    }
    for (let t = 0; t < 700; t++) {
      const sx = 80 + rnd() * (W - 160), sy = 420 + rnd() * (H - 460), [x, y] = T(sx, sy);
      if (groundAt(x, y) !== 'grass' || !open(x, y, .6)) continue;
      const r = rnd();
      if (r < .09) tree(x, y, .8 + rnd() * .3);
      else if (r < .14) pine(x, y, .85);
      else if (r < .4) bush(x, y, rnd() < .3 ? '#d9564b' : null);
      else if (r < .5) rock(x, y, .6 + rnd() * .4);
      else if (r < .8) flowers(x, y);
    }
  }
  function pondDraw(px, py, r) {
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    const blob = (k, ox, oy) => { ctx.beginPath(); for (let i = 0; i <= 40; i++) { const a = i / 40 * Math.PI * 2, f = 1 + .08 * Math.sin(3 * a + px) + .05 * Math.cos(5 * a); const x = px + ox + Math.cos(a) * r * 1.6 * f * k, y = py + oy + Math.sin(a) * r * .8 * f * k; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.closePath(); };
    blob(1.14, 6, 6); ctx.fillStyle = '#c3cfaa'; ctx.fill(); blob(1.06, 2, 3); ctx.fillStyle = '#ded9b4'; ctx.fill(); blob(1, 0, 0); ctx.fillStyle = '#9fcabc'; ctx.fill();
    blob(.8, -4, -2); ctx.fillStyle = '#80b3ac'; ctx.fill();
    for (const [dx, dy, w] of [[-.5, -.2, .4], [.1, .2, .3]]) { ctx.beginPath(); ctx.moveTo(px + dx * r * 1.6, py + dy * r); ctx.lineTo(px + (dx + w) * r * 1.6, py + dy * r); ctx.strokeStyle = '#e8f3ea88'; ctx.lineWidth = 2; ctx.stroke(); }
    ctx.restore();
  }


  /* ---------- live sprites: the camps and the road's site (drawn on their own, at tile 0,0) ---------- */
  function campReed(cs, built) {
    const c = cs.c, p = P(0, 0), top = P(0, 0, 58), r = .62;
    cs.shadow(p.x, p.y, 34, 13);
    if (!built) {
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + .4, b = P(Math.cos(a) * r, Math.sin(a) * r); cs.line(b.x, b.y, top.x, top.y - 4, '#9a7a52', 2); }
      for (const [dx, dy] of [[.9, .2], [.95, -.3]]) { const q = P(dx, dy); for (let k = -2; k <= 2; k++) cs.line(q.x + k * 1.6, q.y, q.x + k * 2.6 + 4, q.y - 26, '#c9b47a', 1.6); cs.line(q.x - 4, q.y - 12, q.x + 6, q.y - 13, '#8a6a45', 1.2); }
      return;
    }
    const L0 = P(-r, r), R0 = P(r, -r), F = P(r, r);
    c.beginPath(); c.moveTo(L0.x, L0.y); c.quadraticCurveTo(F.x, F.y + 14, R0.x, R0.y); c.lineTo(top.x, top.y); c.closePath(); c.fillStyle = '#cdb87c'; c.fill();
    c.beginPath(); c.moveTo(F.x - 2, F.y + 6); c.quadraticCurveTo(R0.x - 4, R0.y + 4, R0.x, R0.y); c.lineTo(top.x, top.y); c.closePath(); c.fillStyle = '#b9a468'; c.fill();
    for (let k = 1; k < 9; k++) { const t = k / 9, a = {x: L0.x + (R0.x - L0.x) * t, y: L0.y + (R0.y - L0.y) * t + Math.sin(Math.PI * t) * 20}; cs.line(a.x, a.y, top.x, top.y, '#a8935a', .8); }
    for (const z of [18, 36]) { const f = z / 58; cs.line(L0.x + (top.x - L0.x) * f, L0.y + (top.y - L0.y) * f, R0.x + (top.x - R0.x) * f, R0.y + (top.y - R0.y) * f, '#8a6a45', 1.4); }
    cs.poly([{x: F.x - 8, y: F.y + 6}, {x: F.x + 6, y: F.y + 4}, {x: F.x - 1, y: F.y - 22}], '#6b5a44');
    for (const d of [-3, 3]) cs.line(top.x + d, top.y + 2, top.x + d * 2.4, top.y - 9, '#9a7a52', 1.6);
    const q = P(1.05, -.1); cs.ellipse(q.x, q.y - 2, 9, 5, '#c9a66a'); cs.ellipse(q.x, q.y - 5, 8, 3, '#b48f56');
  }
  function campStone(cs, built) {
    const x0 = -.6, y0 = -.5, x1 = .6, y1 = .5;
    B.shadowAt(cs, x0, y0, x1, y1, 38, 15);
    if (!built) {
      B.fullBox(cs, '#bdb6a2', x0, y0, x1, y1, 0, 6, '#cfc9b6');
      for (const [x, y] of [[x0, y1], [x1, y1], [x1, y0]]) B.L(cs, x, y, 6, x, y, 30, '#8a6c4c', 2.2);
      for (const [dx, dy, h] of [[.95, .4, 8], [1.15, .2, 8], [1.05, .3, 16]]) B.fullBox(cs, '#c6c0ad', dx - .16, dy - .16, dx + .16, dy + .16, h - 8, h, '#d9d4c4');
      return;
    }
    B.fullBox(cs, '#b6af9a', x0, y0, x1, y1, 0, 22, '#c4bda8');
    for (const z of [6, 12, 18]) { B.L(cs, x0, y1, z, x1, y1, z, '#9d9682', .8); B.L(cs, x1, y0, z, x1, y1, z, '#8f8874', .8); }
    B.doorY(cs, y1, x0 + .35, .3, 15, '#6f5a44', '#d9d1bb');
    B.winX(cs, x1, 0, 9, .24, 7);
    B.hipRoof(cs, x0, y0, x1, y1, 22, 12, '#8d7a5e', .1);
    B.chimney(cs, x0 + .25, y0 + .2, 26, 38, '#9a9380');
  }
  function campTent(cs, built) {
    const p = P(0, 0), tip = P(0, 0, 34);
    if (!built) {
      cs.shadow(p.x, p.y, 34, 12);
      cs.line(p.x, p.y, tip.x, tip.y, '#8a6a45', 2.2);
      for (const [dx, dy] of [[-.85, .85], [.85, .85], [.85, -.85]]) { const q = P(dx, dy); cs.line(tip.x, tip.y + 2, q.x, q.y, '#c9b78f', .8); cs.line(q.x, q.y, q.x, q.y - 4, '#6b5a44', 1.6); }
      const r = P(.5, 1.05); cs.ellipse(r.x, r.y - 4, 14, 5, '#b8574c'); cs.ellipse(r.x - 12, r.y - 4, 3, 5, '#9a463d');
      return;
    }
    tent(0, 0, '#f1e6c9', '#3f6f8a', cs);
    const r = P(1.1, .7); cs.poly([{x: r.x - 18, y: r.y}, {x: r.x + 2, y: r.y - 9}, {x: r.x + 20, y: r.y}, {x: r.x, y: r.y + 9}], '#b8574c');
    cs.poly([{x: r.x - 12, y: r.y}, {x: r.x + 2, y: r.y - 6}, {x: r.x + 14, y: r.y}, {x: r.x, y: r.y + 6}], '#d9a24f');
  }
  function campShed(cs, built, roof = '#6f8fa3', wall = '#c9c2ae') {
    const x0 = -.55, y0 = -.45, x1 = .55, y1 = .45;
    B.shadowAt(cs, x0, y0, x1, y1, 36, 14);
    if (!built) {
      B.fullBox(cs, '#a98a62', x0, y0, x1, y1, 0, 3, '#b89a70');
      for (const [x, y] of [[x0, y1], [x1, y1], [x1, y0], [x0, y0]]) B.L(cs, x, y, 3, x, y, 26, '#8a6c4c', 2);
      B.L(cs, x0, y1, 26, x1, y1, 26, '#9c7a58', 2); B.L(cs, x1, y0, 26, x1, y1, 26, '#9c7a58', 2);
      for (const dy of [.2, .4]) B.L(cs, x1 + .35, y0 + dy, 1, x1 + .35, y1 + dy, 3, '#b89a70', 3);
      return;
    }
    B.fullBox(cs, wall, x0, y0, x1, y1, 0, 20);
    B.boards(cs, 'y', y1, x0, x1, 0, 20, 4, 'rgba(60,50,40,.22)'); B.boards(cs, 'x', x1, y0, y1, 0, 20, 4, 'rgba(60,50,40,.22)');
    B.doorY(cs, y1, x0 + .3, .28, 14, '#5f6c74', '#e6e0d0');
    B.winX(cs, x1, 0, 9, .22, 6);
    B.hipRoof(cs, x0, y0, x1, y1, 20, 12, roof, .1);
  }
  function campLog(cs, built) {
    const x0 = -.55, y0 = -.5, x1 = .55, y1 = .5, wood = '#9a6e44';
    B.shadowAt(cs, x0, y0, x1, y1, 36, 14);
    const logs = n => { for (let k = 0; k < n; k++) { const z = 2 + k * 4.4; B.L(cs, x0 - .08, y1, z, x1 + .08, y1, z, k % 2 ? '#a87b4e' : wood, 4.2); B.L(cs, x1, y0 - .08, z + 2.2, x1, y1 + .08, z + 2.2, k % 2 ? '#8a6040' : '#7e5638', 4.2); } };
    if (!built) {
      logs(2);
      for (const [dx, dy] of [[1, .1], [1, .3], [1.1, .2]]) { const q = P(dx, dy, dy * 20 - 2); cs.line(q.x - 18, q.y + 4, q.x + 6, q.y - 8, '#a87b4e', 4); cs.ellipse(q.x + 6, q.y - 8, 2.2, 2, '#e2c79a'); }
      return;
    }
    logs(5);
    B.doorY(cs, y1, x0 + .32, .26, 13, '#5a4029', '#c9a66a');
    B.winX(cs, x1, 0, 10, .22, 6);
    B.hipRoof(cs, x0, y0, x1, y1, 22, 14, '#5f6b55', .12);
    B.chimney(cs, x1 - .2, y0 + .2, 26, 40, '#8a8274');
  }
  function campStar(cs, built) {
    campShed(cs, built, '#4f5f86', '#d9cfb6');
    if (!built) return;
    // a little telescope on a tripod and a star vane on the roof
    const t = P(1, .4); for (const d of [-5, 0, 5]) cs.line(t.x, t.y - 16, t.x + d, t.y, '#8a6a45', 1.4);
    cs.poly([{x: t.x - 2, y: t.y - 18}, {x: t.x + 14, y: t.y - 28}, {x: t.x + 16, y: t.y - 24}, {x: t.x, y: t.y - 14}], '#c9a43a');
    const v = P(0, 0, 40); cs.line(v.x, v.y, v.x, v.y - 12, '#6a5a44', 1.2);
    const st = (x, y, r) => { const pts = []; for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * .45 : r; pts.push({x: x + Math.cos(a) * rr, y: y + Math.sin(a) * rr}); } cs.poly(pts, '#e8c66a'); };
    st(v.x, v.y - 15, 5);
  }
  function campDraw(id, cs, built) {
    const c = CAMPS[id];
    if (c.kind === 'yurt') {
      if (built) return yurt(0, 0, cs, c.felt, c.band, .62);
      const p = P(0, 0); cs.shadow(p.x, p.y, 34, 13);
      for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2, b = (k + 1) / 12 * Math.PI * 2; if (Math.cos(a) + Math.sin(a) < -.3) continue; B.L(cs, Math.cos(a) * .62, Math.sin(a) * .62, 0, Math.cos(b) * .62, Math.sin(b) * .62, 16, '#b48f66', 1.2); B.L(cs, Math.cos(b) * .62, Math.sin(b) * .62, 0, Math.cos(a) * .62, Math.sin(a) * .62, 16, '#b48f66', 1.2); }
      for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; B.L(cs, Math.cos(a) * .62, Math.sin(a) * .62, 16, 0, 0, 30, '#9a7a52', 1.4); }
      const r = P(.95, .5); cs.ellipse(r.x, r.y - 6, 12, 7, c.felt); cs.ellipse(r.x, r.y - 9, 10, 4, B.sh(c.felt, -.08)); return;
    }
    return {reed: campReed, stone: campStone, tent: campTent, shed: campShed, log: campLog, star: campStar}[c.kind](cs, built);
  }
  /* ---------- the festival dressing of a land (part 5): two poles with bunting and the land's own centrepiece ----------
     Returns its night lights in the sprite's own px: [x, y, kind] (a bonfire, a lantern), lit by the game with the dressing. */
  function festDraw(id, cs) {
    const lit = [];
    const c = cs.c, ring = (x, y, rx, ry, a0, a1, col, w) => { c.beginPath(); c.ellipse(x, y, rx, ry, 0, a0, a1); c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.stroke(); };
    const star = (x, y, r, col) => { const pts = []; for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * .45 : r; pts.push({x: x + Math.cos(a) * rr, y: y + Math.sin(a) * rr}); } cs.poly(pts, col); };
    const COL = {old_observatory: ['#3f5f8f', '#f2c46a', '#d9cfb6'], stone_quarry: ['#7fb069', '#f2c46a', '#e0614f'],
      flood_meadows: ['#e0614f', '#f2c46a', '#5b78b6', '#f6f2e6'], sea_coast: ['#3f6f8a', '#f6f2e6', '#d0453a'],
      south_caravan: ['#c4553f', '#e6b23a', '#3f6f8a'], mountain_pasture: ['#5b8fc9', '#f2c46a', '#d0453a'],
      steppe_kurgan: ['#c4553f', '#3f6f8a', '#f3ead2'], north_taiga: ['#d0453a', '#f2c46a', '#7fb069', '#f6f2e6']}[id];
    const A = P(-1.1, .1), Bp = P(.1, -1.1), H = 40;
    // snow under the taiga's tree, a rug under the caravan's and the kurgan's things: drawn first, on the ground
    if (id === 'north_taiga') { const g = P(.1, .1); cs.ellipse(g.x, g.y, 46, 18, '#eef2f0'); cs.ellipse(g.x - 8, g.y - 2, 30, 11, '#f8faf8'); }
    cs.shadow(A.x, A.y, 5, 2); cs.shadow(Bp.x, Bp.y, 5, 2);
    for (const q of [A, Bp]) { cs.line(q.x, q.y, q.x, q.y - H, '#8a6a45', 2.4); cs.ellipse(q.x, q.y - H, 2.2, 1.4, '#a8875c'); }
    bunting(cs, A.x, A.y - H + 3, Bp.x, Bp.y - H + 3, COL, 5, 7);
    bunting(cs, A.x, A.y - H + 13, Bp.x, Bp.y - H + 13, [...COL].reverse(), 4, 6);
    const m = P(.35, .35);
    ({
      old_observatory() {   // a barrel rocket on its launch stand, a star on a stick
        cs.shadow(m.x, m.y, 16, 6);
        for (const d of [-9, 9]) cs.line(m.x + d, m.y + 2, m.x + d * .3, m.y - 12, '#7a5a3a', 1.6);
        cs.poly([{x: m.x - 6, y: m.y - 8}, {x: m.x + 6, y: m.y - 8}, {x: m.x + 6, y: m.y - 34}, {x: m.x - 6, y: m.y - 34}], '#d9cfb6');
        cs.poly([{x: m.x, y: m.y - 8}, {x: m.x + 6, y: m.y - 8}, {x: m.x + 6, y: m.y - 34}, {x: m.x, y: m.y - 34}], '#c4b89c');
        for (const z of [-14, -28]) cs.line(m.x - 6, m.y + z, m.x + 6, m.y + z, '#8a6a45', 1.4);
        cs.poly([{x: m.x - 6, y: m.y - 34}, {x: m.x + 6, y: m.y - 34}, {x: m.x, y: m.y - 46}], '#d0453a');
        cs.ellipse(m.x, m.y - 22, 3, 3, '#5b8fc9'); cs.ellipse(m.x - .8, m.y - 22.8, 1, 1, '#cfe2f4');
        cs.poly([{x: m.x - 6, y: m.y - 14}, {x: m.x - 11, y: m.y - 6}, {x: m.x - 6, y: m.y - 8}], '#3f5f8f');
        cs.poly([{x: m.x + 6, y: m.y - 14}, {x: m.x + 11, y: m.y - 6}, {x: m.x + 6, y: m.y - 8}], '#34507a');
        const t = P(-.4, .7); cs.line(t.x, t.y, t.x, t.y - 26, '#8a6a45', 1.4); star(t.x, t.y - 29, 6, '#f2c46a');
      },
      stone_quarry() {      // a flag on a pile of stones, a wheelbarrow of seedlings
        cs.shadow(m.x, m.y, 18, 7);
        for (const [dx, dy, r, col] of [[-8, -3, 9, '#b7b3a2'], [7, -2, 8, '#a6a291'], [0, -9, 8, '#cfcbb9'], [-2, -16, 5, '#bdb9a8']]) { cs.ellipse(m.x + dx, m.y + dy, r, r * .7, col); cs.ellipse(m.x + dx - r * .3, m.y + dy - r * .3, r * .4, r * .25, '#e2dfd2'); }
        cs.line(m.x - 1, m.y - 16, m.x - 1, m.y - 48, '#7a5a3a', 1.6);
        cs.poly([{x: m.x - 1, y: m.y - 48}, {x: m.x + 17, y: m.y - 44}, {x: m.x - 1, y: m.y - 38}], '#7fb069');
        const w = P(-.4, .75); cs.shadow(w.x, w.y, 12, 4);
        cs.poly([{x: w.x - 11, y: w.y - 10}, {x: w.x + 9, y: w.y - 10}, {x: w.x + 6, y: w.y - 2}, {x: w.x - 8, y: w.y - 2}], '#6f8fa3');
        cs.ellipse(w.x - 1, w.y - 10, 10, 3, '#6b4f32');
        for (const d of [-6, -2, 2, 6]) { cs.line(w.x + d, w.y - 10, w.x + d - 1, w.y - 16, '#7fb069', 1.4); cs.ellipse(w.x + d - 1, w.y - 17, 1.8, 1.2, '#97c27a'); }
        cs.ellipse(w.x + 9, w.y - 1, 3, 3, '#3a3836'); cs.line(w.x - 11, w.y - 8, w.x - 19, w.y - 4, '#8a6a45', 1.6);
      },
      flood_meadows() {     // the Kupala bonfire with two wreaths on the grass beside it
        cs.shadow(m.x, m.y, 18, 7);
        for (const [dx, dy] of [[-9, 1], [8, 0], [0, 4], [-3, -3]]) cs.line(m.x + dx, m.y + dy, m.x - dx * .2, m.y - 16, '#7a5a3a', 2.4);
        cs.ellipse(m.x, m.y - 9, 8, 10, '#f2b25a'); cs.ellipse(m.x, m.y - 13, 5, 8, '#fae39a'); cs.ellipse(m.x - 3, m.y - 20, 2.4, 4, '#f2b25a');
        lit.push([m.x, m.y - 11, 'fire']);
        for (const [w, ph] of [[P(-.5, .8), 0], [P(.9, -.1), 2]]) {
          ring(w.x, w.y - 1, 8, 3.2, 0, Math.PI * 2, '#6f9a58', 3);
          for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + ph; cs.ellipse(w.x + Math.cos(a) * 8, w.y - 1 + Math.sin(a) * 3.2, 1.6, 1.6, ['#f2c46a', '#5b78b6', '#e0614f', '#ffffff'][k % 4]); }
        }
      },
      sea_coast() {         // a board with the biggest catch of the day: a fish painted on it, a pennant on top
        cs.shadow(m.x, m.y, 14, 5);
        for (const d of [-9, 9]) cs.line(m.x + d, m.y, m.x + d, m.y - 22, '#8f7451', 2.2);
        cs.poly([{x: m.x - 14, y: m.y - 20}, {x: m.x + 14, y: m.y - 20}, {x: m.x + 14, y: m.y - 40}, {x: m.x - 14, y: m.y - 40}], '#d9c8a0');
        cs.poly([{x: m.x - 14, y: m.y - 40}, {x: m.x + 14, y: m.y - 40}, {x: m.x + 14, y: m.y - 37}, {x: m.x - 14, y: m.y - 37}], '#3f6f8a');
        cs.ellipse(m.x - 1, m.y - 29, 9, 4.6, '#8fb3c4'); cs.poly([{x: m.x + 7, y: m.y - 29}, {x: m.x + 13, y: m.y - 34}, {x: m.x + 13, y: m.y - 24}], '#7fa3b6');
        cs.ellipse(m.x - 6, m.y - 30, 1, 1, '#2d3a40'); cs.line(m.x - 3, m.y - 32, m.x - 3, m.y - 26, '#6f93a6', .8);
        cs.line(m.x, m.y - 40, m.x, m.y - 50, '#6b5038', 1.2); cs.poly([{x: m.x, y: m.y - 50}, {x: m.x + 11, y: m.y - 47}, {x: m.x, y: m.y - 44}], '#d0453a');
        const b = P(-.5, .8); cs.ellipse(b.x, b.y - 4, 7, 5, '#a98c63'); cs.ellipse(b.x, b.y - 8, 6, 2.2, '#c4ab80');
      },
      south_caravan() {     // a rug with honey pots, apples and nuts, a lantern on a stand
        cs.poly([P(-.3, -.2), P(.9, -.2), P(.9, .9), P(-.3, .9)], '#b8574c');
        cs.poly([P(-.15, -.05), P(.75, -.05), P(.75, .75), P(-.15, .75)], '#d9a24f'); cs.poly([P(0, .1), P(.6, .1), P(.6, .6), P(0, .6)], '#b8574c');
        for (const [x, y, col] of [[.1, .2, '#e2a33a'], [.4, .15, '#c98a2e']]) { const q = P(x, y); cs.ellipse(q.x, q.y - 5, 5, 6, col); cs.ellipse(q.x, q.y - 11, 3.6, 1.4, '#a06a24'); }
        for (const [x, y] of [[.65, .5], [.7, .35], [.55, .62]]) { const q = P(x, y); cs.ellipse(q.x, q.y - 3, 3, 3, '#cf4b3c'); }
        for (const [x, y] of [[.2, .6], [.28, .7], [.12, .7]]) { const q = P(x, y); cs.ellipse(q.x, q.y - 2, 2, 1.6, '#8a5a32'); }
        const l = P(-.55, .75); cs.line(l.x, l.y, l.x, l.y - 30, '#6b5038', 1.6); cs.line(l.x, l.y - 30, l.x + 8, l.y - 30, '#6b5038', 1.4);
        cs.ellipse(l.x + 8, l.y - 24, 3.6, 5, '#e8b14a'); cs.ellipse(l.x + 8, l.y - 24, 2, 3, '#fae39a'); lit.push([l.x + 8, l.y - 24, 'window']);
      },
      mountain_pasture() {  // a show pen with a prize rosette, a sheaf and a pumpkin
        const pen = [P(-.2, -.2), P(.8, -.2), P(.8, .8), P(-.2, .8)];
        for (const q of pen) cs.line(q.x, q.y, q.x, q.y - 14, '#8a6a45', 1.8);
        for (const z of [5, 11]) for (let k = 0; k < 4; k++) { const a = pen[k], b = pen[(k + 1) % 4]; if (k === 3) continue; cs.line(a.x, a.y - z, b.x, b.y - z, '#a8875c', 1.4); }
        const r = P(.8, .3); for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; cs.ellipse(r.x - 2 + Math.cos(a) * 3.2, r.y - 14 + Math.sin(a) * 3.2, 2, 2, '#5b8fc9'); }
        cs.ellipse(r.x - 2, r.y - 14, 2.4, 2.4, '#f2c46a'); cs.line(r.x - 3, r.y - 12, r.x - 4, r.y - 5, '#3f6f8a', 1.6); cs.line(r.x - 1, r.y - 12, r.x, r.y - 5, '#3f6f8a', 1.6);
        const sh = P(-.55, .75); for (let k = -3; k <= 3; k++) cs.line(sh.x + k, sh.y, sh.x + k * 2.6, sh.y - 22, '#d9b45a', 1.6); cs.line(sh.x - 4, sh.y - 9, sh.x + 4, sh.y - 9, '#b88a3a', 2);
        const pk = P(.95, 1); cs.ellipse(pk.x, pk.y - 5, 8, 6, '#e08a2e'); cs.ellipse(pk.x - 3, pk.y - 5, 3, 5.6, '#ee9c3e'); cs.line(pk.x, pk.y - 11, pk.x + 1, pk.y - 14, '#6b7a3a', 1.6);
      },
      steppe_kurgan() {     // a felt rug, a low round table with bowls, a lantern
        cs.poly([P(-.3, -.2), P(.9, -.2), P(.9, .9), P(-.3, .9)], '#c4553f');
        cs.poly([P(-.15, -.05), P(.75, -.05), P(.75, .75), P(-.15, .75)], '#3f6f8a'); cs.poly([P(0, .1), P(.6, .1), P(.6, .6), P(0, .6)], '#efe6cf');
        const t = P(.3, .35); cs.ellipse(t.x, t.y - 3, 13, 5, '#7a4a2a'); cs.ellipse(t.x, t.y - 6, 13, 5, '#a8673a'); cs.ellipse(t.x, t.y - 6, 10, 3.6, '#b8774a');
        for (const [dx, col] of [[-6, '#f3ead2'], [0, '#e6b23a'], [6, '#f3ead2']]) { cs.ellipse(t.x + dx, t.y - 8, 3, 1.6, col); cs.ellipse(t.x + dx, t.y - 9, 2, .8, '#7a4a2a'); }
        const l = P(-.55, .75); cs.line(l.x, l.y, l.x, l.y - 30, '#6b5038', 1.6); cs.line(l.x, l.y - 30, l.x + 8, l.y - 30, '#6b5038', 1.4);
        cs.ellipse(l.x + 8, l.y - 24, 3.6, 5, '#e8b14a'); cs.ellipse(l.x + 8, l.y - 24, 2, 3, '#fae39a'); lit.push([l.x + 8, l.y - 24, 'window']);
      },
      north_taiga() {       // a decorated cedar with a star on top
        cs.shadow(m.x, m.y, 14, 5); cs.line(m.x, m.y, m.x, m.y - 8, '#6b4f32', 3);
        for (const [ty, w, h] of [[-6, 16, 18], [-17, 12, 16], [-28, 8, 14]]) {
          cs.poly([{x: m.x - w, y: m.y + ty}, {x: m.x + w, y: m.y + ty}, {x: m.x, y: m.y + ty - h}], '#3f6f4e');
          cs.poly([{x: m.x, y: m.y + ty}, {x: m.x + w, y: m.y + ty}, {x: m.x, y: m.y + ty - h}], '#355f43');
          cs.ellipse(m.x - w + 2, m.y + ty - .6, 2.6, 1, '#f3f5f1'); cs.ellipse(m.x + w - 2, m.y + ty - .6, 2.6, 1, '#e6ebe8');
        }
        [[-10, -10], [-3, -8], [5, -9], [11, -11], [-7, -21], [1, -19], [7, -21], [-3, -31], [3, -32]].forEach(([dx, dy], k) => cs.ellipse(m.x + dx, m.y + dy, 1.6, 1.6, ['#f2c46a', '#e0614f', '#9fc6e8', '#f6f2e6'][k % 4]));
        star(m.x, m.y - 44, 5, '#f2c46a'); lit.push([m.x, m.y - 44, 'window']);
        for (const [x, y, col] of [[-.4, .8, '#d0453a'], [.9, .1, '#5b8fc9']]) { const q = P(x, y); cs.poly([{x: q.x - 5, y: q.y - 10}, {x: q.x + 5, y: q.y - 10}, {x: q.x + 5, y: q.y}, {x: q.x - 5, y: q.y}], col); cs.line(q.x, q.y - 10, q.x, q.y, '#f2c46a', 1.4); cs.line(q.x - 5, q.y - 5, q.x + 5, q.y - 5, '#f2c46a', 1.4); }
      },
    })[id]();
    return lit;
  }
  // the road's site: the stages of the «Большой тракт» and, open, the striped verst post at the start of the road
  // ``named``: the post also carries a blank plank for the farms that helped most («Имя фермы на верстовом столбе»); the
  // game writes the name on it (TRACT_NAME: where, how wide, the slope of the plank's face).
  const TRACT_NAME = {y: .115, x0: -.62, x1: .62, z0: 25, z1: 37};
  function tractDraw(cs, stage, named) {
    const p = P(0, 0); cs.shadow(p.x, p.y, 40, 14);
    const stake = (x, y) => { B.L(cs, x, y, 0, x, y, 16, '#9a7a52', 1.6); const q = P(x, y, 14); cs.poly([{x: q.x, y: q.y}, {x: q.x + 7, y: q.y + 1}, {x: q.x, y: q.y + 4}], '#d0453a'); };
    if (stage === 0) {                                  // the clearing: survey stakes, a stump with an axe, logs
      for (const [x, y] of [[-.8, .5], [-.2, .9], [.5, 1.2]]) stake(x, y);
      const t = P(.6, -.3); B.cyl(cs, .6, -.3, .2, 0, 8, '#8a6a45', '#d9bf8c'); cs.line(t.x - 2, t.y - 10, t.x + 8, t.y - 20, '#7a5a3a', 1.6); cs.poly([{x: t.x + 5, y: t.y - 22}, {x: t.x + 12, y: t.y - 21}, {x: t.x + 10, y: t.y - 15}], '#9aa3ab');
      for (const [y, z] of [[-.9, 3], [-.75, 3], [-.82, 8]]) { const a = P(-.7, y, z), b = P(.3, y, z); cs.line(a.x, a.y, b.x, b.y, '#a87b4e', 5); cs.ellipse(b.x, b.y, 2.6, 2.4, '#e2c79a'); }
      return;
    }
    if (stage === 1) {                                  // the embankment: a gravel heap, a roller, stakes
      for (const [x, y] of [[-.8, .5], [.5, 1.2]]) stake(x, y);
      const h = P(-.2, -.2); cs.ellipse(h.x, h.y, 30, 11, '#a8a190'); cs.ellipse(h.x - 2, h.y - 6, 22, 9, '#bdb6a3'); cs.ellipse(h.x - 3, h.y - 11, 12, 5, '#cfc9b6');
      for (let k = 0; k < 14; k++) cs.ellipse(h.x - 22 + (k * 37 % 44), h.y - 2 - (k * 13 % 12), 1.4, 1, '#8f8874');
      B.cyl(cs, .7, .3, .22, 0, 10, '#8f9aa1', '#b9c0c6'); const r = P(.7, .3, 6); cs.line(r.x, r.y, r.x + 22, r.y - 18, '#8a6a45', 1.8);
      return;
    }
    if (stage === 2) {                                  // the paving: a stack of setts, a laid patch, a rammer
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { const x = -.9 + i * .3, y = .2 + j * .3; cs.poly([P(x, y), P(x + .26, y), P(x + .26, y + .26), P(x, y + .26)], (i + j) % 2 ? '#c4bead' : '#d6d0bf'); }
      for (const [dx, dy, z] of [[.5, -.5, 0], [.8, -.5, 0], [.65, -.3, 0], [.6, -.45, 7]]) B.fullBox(cs, '#bdb6a2', dx - .12, dy - .12, dx + .12, dy + .12, z, z + 7, '#d9d4c4');
      const m = P(.9, .5); cs.line(m.x, m.y - 4, m.x + 2, m.y - 34, '#8a6a45', 2); cs.ellipse(m.x, m.y - 3, 5, 3, '#8f8874'); cs.line(m.x - 6, m.y - 30, m.x + 8, m.y - 32, '#8a6a45', 1.6);
      return;
    }
    // open: the black-and-white verst post with a sign, a stone bench
    const b = P(0, 0); B.fullBox(cs, '#bdb6a2', -.18, -.18, .18, .18, 0, 4, '#d6d0bf');
    for (let k = 0; k < 9; k++) { const za = 4 + k * 6, zb = za + 6; B.fullBox(cs, k % 2 ? '#2f2d2c' : '#f2efe6', -.08, -.08, .08, .08, za, zb, k % 2 ? '#3a3836' : '#f8f6ee'); }
    const sg = P(0, .12, 50); cs.poly([{x: sg.x - 2, y: sg.y - 2}, {x: sg.x + 20, y: sg.y + 8}, {x: sg.x + 20, y: sg.y + 20}, {x: sg.x - 2, y: sg.y + 10}], '#f2efe6');
    cs.line(sg.x + 2, sg.y + 5, sg.x + 16, sg.y + 11, '#3a3836', 1); cs.line(sg.x + 2, sg.y + 9, sg.x + 12, sg.y + 13.4, '#3a3836', 1);
    if (named) { const {y, x0, x1, z0, z1} = TRACT_NAME, face = (col, m, z) => B.Q(cs, col, [x0 + m, y, z0 + z, x1 - m, y, z0 + z, x1 - m, y, z1 - z, x0 + m, y, z1 - z]);
      face('#8a6c4c', 0, 0); face('#f4ede0', .035, 1.2); for (const x of [x0 + .08, x1 - .08]) { const q = P(x, y, (z0 + z1) / 2); cs.ellipse(q.x, q.y, .9, .9, '#8a6c4c'); } }
    s_bench: { B.fullBox(cs, '#b6af9a', .3, .32, .44, .4, 0, 5, '#c9c3af'); B.fullBox(cs, '#b6af9a', .3, .82, .44, .9, 0, 5, '#c9c3af'); B.fullBox(cs, '#c4bda8', .26, .3, .48, .92, 5, 8, '#d6d0bf'); }
    void b;
  }

  // plan: things claim their ground first, then everything is painted in depth order
  for (const [k, l] of Object.entries(roads)) for (const [i0, i1] of roadSpans[k]) bridge(l, i0, i1);
  village(); meadows(); kurgan(); quarry(); caravan(); coast(); pasture(); taiga(); observatory();
  for (const [px, py] of [...Object.values(CAMPS).map(c => c.at), TRACT_SITE]) claimPx(px, py, 1.5);   // live sprites stand on clear ground
  for (const id of Object.keys(CAMPS)) claimPx(...festAt(id), 2);   // and the festival dressing too
  wilds();
  groundTiles(); shore(); riverDraw(); mountains(); beyondTrail(); roadsDraw(); if (opts.rail) railsDraw();
  const cut = [];   // opts.audit: the small props a railway took away, canvas px
  if (opts.rail) {   // small props on a track go; around the village halt a wider yard is kept clear
    const halt = rails.main.slice(rails.main.length - 16);
    for (let i = items.length - 1; i >= 0; i--) { const at = items[i].at; if (at && (Object.entries(rails).some(([k, l]) => dist(l, ...at) < (k === 'main' ? 1.0 : .8)) || dist(halt, ...at) < 2.4)) { if (opts.audit) cut.push(toPx(...at)); items.splice(i, 1); } }
  }
  items.sort((a, b) => a.key - b.key); for (const it of items) it.fn();
  for (const [, x, y] of s.win) meta.lights.push(scr({x, y}).concat('window'));   // the village windows the farm's buildings recorded
  meta.smoke = s.smk.map(([x, y]) => scr({x, y}));
  meta.sails = s.sails.map(([x, y]) => scr({x, y}));
  // the way of a cart from the village to each land: the roads it takes, a polyline in canvas px
  const WAYS = {flood_meadows: ['west'], stone_quarry: ['west', 'quarry'], sea_coast: ['west', 'quarry', 'coast'], north_taiga: ['north', 'taiga'],
    old_observatory: ['north', 'hill'], steppe_kurgan: ['east'], south_caravan: ['east', 'caravan'], mountain_pasture: ['east', 'caravan', 'pasture']};
  meta.paths = Object.fromEntries(Object.entries(WAYS).map(([id, ways]) => {
    const pts = ways.flatMap(w => roads[w]).map(([x, y]) => toPx(x, y)), out = [pts[0]];
    for (const q of pts) { const o = out[out.length - 1]; if (Math.hypot(q[0] - o[0], q[1] - o[1]) >= 24) out.push(q); }
    const end = pts[pts.length - 1]; if (out[out.length - 1] !== end) out.push(end);
    return [id, out];
  }));
  // the cart on the road (a live sprite): a covered wagon and its horse, drawn by the same functions as the caravan's, as SVG
  // «down»: driving down and right (+x), the horse in front; «up»: driving up and right (-y), the horse ahead behind the wagon.
  // The game mirrors them for the two leftward directions.
  { const box = [-66, -74, 140, 104], sprite = (id, draw) => { const c = new SvgCtx(id), cs = makeS(c); draw(cs); return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}">${c.svg()}</svg>`; };
    meta.cart = {down: sprite('fcd', cs => { wagon(-.3, 0, cs); horse(.95, 0, cs); }), up: sprite('fcu', cs => { horse(0, -1.05, cs); wagon(0, .3, cs, 'y'); }), box, scale: K}; }
  // the camps (frame and built) and the road's site per stage: sprites of the same scale; ``at`` is the ground point in canvas px
  { const box = [-80, -100, 170, 130], sprite = (id, draw) => { const c = new SvgCtx(id), cs = makeS(c); draw(cs); return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}">${c.svg()}</svg>`; };
    meta.camps = {box, scale: K, sites: Object.fromEntries(Object.entries(CAMPS).map(([id, c], i) => [id, {at: c.at,
      frame: sprite(`fc${i}f`, cs => campDraw(id, cs, false)), built: sprite(`fc${i}b`, cs => campDraw(id, cs, true))}]))};
    // the festival dressing per land (part 5), beside its camp; the game shows it while the land's festival goes
    meta.fests = {box, scale: K, sites: Object.fromEntries(Object.entries(CAMPS).map(([id, c], i) => {
      const [ax, ay] = festAt(id); let lit = [];
      const svg = sprite(`ff${i}`, cs => { lit = festDraw(id, cs); });
      return [id, {at: [ax, ay], svg, lights: lit.map(([x, y, kind]) => [ax + x * K, ay + y * K, kind])}];
    }))};
    meta.tract = {box, scale: K, at: TRACT_SITE, stages: [0, 1, 2, 3].map(k => sprite('ft' + k, cs => tractDraw(cs, k))),
      named: sprite('ftn', cs => tractDraw(cs, 3, true)),
      name: (() => { const {y, x0, x1, z0, z1} = TRACT_NAME, a = P(x0 + .14, y, (z0 + z1) / 2), b = P(x1 - .14, y, (z0 + z1) / 2);
        return {at: [(a.x + b.x) / 2, (a.y + b.y) / 2], width: b.x - a.x, slope: (b.y - a.y) / (b.x - a.x), size: 8}; })()}; }

  for (const l of LANDS) {
    const [x, y] = T(...l.at);
    meta.lands[l.id] = {name: l.name, at: l.at, r: l.r, plate: l.plate, box: [l.at[0] - l.r, l.at[1] - l.r / 1.6 - 120, l.at[0] + l.r, l.at[1] + l.r / 1.6], tile: [x, y]};
  }
  // fog over a land the player has not reached: soft cloud puffs (a live layer of the game, one group per land)
  const fog = LANDS.map(l => {
    let fs = 13 + l.id.length; const fr = () => (fs = (fs * 16807) % 2147483647) / 2147483647;
    const k = 3 / 4, [cx, cy] = [l.at[0] * k, (l.at[1] - 40) * k], R = l.r * k * 1.05, puffs = [];
    for (let i = 0; i < 26; i++) { const a = fr() * Math.PI * 2, d = Math.sqrt(fr()) * R * .85, rx = R * (.26 + fr() * .2); puffs.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d * .62, rx, rx * .62]); }
    puffs.sort((a, b) => a[1] - b[1]);
    const g = puffs.map(([x, y, rx, ry]) => `<ellipse cx="${x.toFixed(1)}" cy="${(y + ry * .22).toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="#cfd6d2"/><ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="#f3f5f1"/>`).join('');
    return `<g id="fog-${l.id}" opacity=".96">${g}</g>`;
  }).join('') + (() => {
    // the fog beyond the mountains: over the pass and the star's light, lifted by the game after the finale («Карта звездочёта»)
    const k = 3 / 4, [px, py] = PASS, puffs = [];
    let fs = 977; const fr = () => (fs = (fs * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 22; i++) puffs.push([(px + 30 + (fr() - .5) * 340) * k, (py - 90 + (fr() - .5) * 280) * k, (64 + fr() * 54) * k]);
    puffs.sort((a, b) => a[1] - b[1]);
    return `<g id="fog-beyond" opacity=".96">${puffs.map(([x, y, rx]) => `<ellipse cx="${x.toFixed(1)}" cy="${(y + rx * .14).toFixed(1)}" rx="${rx.toFixed(1)}" ry="${(rx * .62).toFixed(1)}" fill="#cfd6d2"/><ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${(rx * .62).toFixed(1)}" fill="#f3f5f1"/>`).join('')}</g>`;
  })();
  // the residents of the lands (land_guides.js), standing at their camps; drawn larger than the scene's scale to read on a phone
  meta.guides = {figures: landGuideSvgs(), box: GUEST_BOX.split(' ').map(Number), scale: K * 1.6};
  meta.fog = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2400 1800">${fog}</svg>`;
  if (opts.audit) {   // claims over a road (its half width .75) or the river's water; bridges and rails stand there on purpose
    const near = (r, l, m) => l.some(([x, y]) => x > r[0] - m && x < r[2] + m && y > r[1] - m && y < r[3] + m);
    meta.audit = taken.filter(r => !/timberBridge|railsDraw/.test(r[4])).flatMap(r => [...Object.entries(roads).filter(([, l]) => near(r, l, .75)).map(([k]) => 'road ' + k), ...(near(r, river, RW / 2) ? ['river'] : [])].map(w => ({on: w, box: r.slice(0, 4).map(v => +v.toFixed(2)), px: toPx((r[0] + r[2]) / 2, (r[1] + r[3]) / 2), by: r[4]})));
    // the railways (opts.rail): every claim within 2 tiles of a line (what it passes by) and the props it took away
    if (opts.rail) meta.railAudit = {cut, near: taken.filter(r => !/timberBridge|railsDraw/.test(r[4])).flatMap(r => Object.entries(rails).filter(([, l]) => near(r, l, 2)).map(([k]) => ({rail: k, px: toPx((r[0] + r[2]) / 2, (r[1] + r[3]) / 2), size: +Math.max(r[2] - r[0], r[3] - r[1]).toFixed(1), by: r[4]})))};
  }
  return {world: cv.toDataURL('image/png'), meta, size: [W, H]};
}
