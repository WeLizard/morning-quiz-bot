// Walk graph of the village: where the player may go. Built from the same plan the scene is painted from
// (road / lane / plaza rectangles in tile space, the bridge deck) and checked against what stands on the ground
// (claimed footprints of buildings and props, trees, fences, water). Output is in village world units (2400x1800).
// Format: README.md, «Граф проходимости».

const EPS = 1e-6, STEP = 2, REACH = 1.6, SAMPLE = .1;
// A figure (the player, a resident, a guest) is a flat card drawn OVER the art, on a phone about 32×62 world units above its
// feet. Where something standing in front of it (a house, a tree crown) covers its body, it would look as if it stood on the
// roof: such ground is not walked. The same test is audit_village.py `covered_columns` (keep them alike).
export const BODY_W = 16, BODY_H = 62, MIN_COLUMNS = 2;
const column = (poly, x) => {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[(i + poly.length - 1) % poly.length], [x2, y2] = poly[i];
    if (x1 !== x2 && Math.min(x1, x2) <= x && x <= Math.max(x1, x2)) { const y = y1 + (y2 - y1) * (x - x1) / (x2 - x1); lo = Math.min(lo, y); hi = Math.max(hi, y) }
  }
  return lo <= hi ? [lo, hi] : null;
};
/** Is a figure with its feet at world point (fx, fy) covered by what stands in front of it? `cover`: [{poly, base, box}] —
 *  a house's screen silhouette (its ground in each column is the outline's bottom there; base null), a tree crown (its
 *  ground is the trunk's foot, base) or a gate beam (its ground is the line of the arch plane, line [x0, y0, x1, y1]). In this projection what is nearer to the viewer is lower on screen.
 *  A thing with `depth` (world y) is also drawn by the game as its own layer stacked at that depth (the gate arch). With `layered`
 *  the question is what the game shows: such a thing is wrong only where its one depth disagrees with the columns — a figure
 *  behind it stacked over it, or a figure in front of it stacked under it. Without `layered` it counts as any other cover
 *  (grass paths and the places of figures keep clear of it). */
const BOXES = new WeakMap();
const boxOf = o => o.box || BOXES.get(o) || BOXES.set(o, [Math.min(...o.poly.map(p => p[0])), Math.min(...o.poly.map(p => p[1])), Math.max(...o.poly.map(p => p[0])), Math.max(...o.poly.map(p => p[1]))]).get(o);
export const zOf = y => Math.round(Math.max(0, Math.min(100, y / 18)) * 10);   // app.js villageDepth, without its offset
export function covered(cover, fx, fy, layered = false) {
  for (const o of cover) {
    const [bx0, by0, bx1, by1] = boxOf(o);
    if (fx + BODY_W < bx0 || fx - BODY_W > bx1 || fy - 6 < by0 || fy - BODY_H > by1) continue;
    const dom = layered && o.depth != null, over = dom && zOf(fy) >= zOf(o.depth);
    let hit = 0, front = 0;
    for (let xx = Math.trunc(fx - BODY_W); xx <= Math.trunc(fx + BODY_W); xx += 4) {
      const span = column(o.poly, xx);
      if (!span || span[0] >= fy - 6 || span[1] <= fy - BODY_H) continue;
      const ground = o.base ?? (o.line ? o.line[1] + (o.line[3] - o.line[1]) * (xx - o.line[0]) / (o.line[2] - o.line[0]) : span[1]);
      if (ground > fy + 4) { if ((!dom || over) && ++hit >= MIN_COLUMNS) return true }
      else if (dom && !over && ++front >= MIN_COLUMNS) return true;
    }
  }
  return false;
}

/** Is the ground at world point (x, y) hidden by something standing in front of it (the pool of a lamp behind a house)? */
export const groundCovered = (cover, x, y) => cover.some(o => { const span = column(o.poly, x); return span && span[0] < y && span[1] > y && (o.base ?? span[1]) > y + 4 });

export function buildWalk(V) {
  // V: {toWorld(x,y) -> [X,Y], toTile(X,Y) -> [x,y], roads, lanes, plaza, bridges, occupied:[{r:[x0,y0,x1,y1],tag}],
  //     trees:[[x,y,k]], fences:[[x1,y1,x2,y2]], inWater(x,y), targets:{name:[X,Y]}, cover:[{poly,base,box}] (world units)}
  const inR = (x, y, r, m = 0) => x > r[0] - m && x < r[2] + m && y > r[1] - m && y < r[3] + m;
  const onBridge = (x, y) => V.bridges.some(r => inR(x, y, r, .05));
  const segDist = (px, py, [x1, y1, x2, y2]) => {
    const dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - x1 - t * dx, py - y1 - t * dy);
  };
  const solid = V.occupied.filter(o => o.tag !== 'spot' && o.tag !== 'tree');
  const why = (x, y) => {
    for (const o of solid) if (inR(x, y, o.r, .12)) return o.tag || 'object';
    for (const [tx, ty, k] of V.trees) if (Math.hypot(x - tx, y - ty) < .3 * (k || 1)) return 'tree';
    for (const f of V.fences) if (segDist(x, y, f) < .15) return 'fence';
    if (V.inWater(x, y) && !onBridge(x, y)) return 'water';
    return null;
  };
  const free = (x, y) => !why(x, y);
  const cover = (V.cover || []).map(o => ({...o, box: o.box || [Math.min(...o.poly.map(p => p[0])), Math.min(...o.poly.map(p => p[1])), Math.max(...o.poly.map(p => p[0])), Math.max(...o.poly.map(p => p[1]))]}));
  // judged where the game draws it: the graph goes out in whole world units, and a path along the very edge of a crown
  // slipped behind it by that rounding (audit 2026-12-19: a meadow path along a pine's top, the tavern plot's link) — so a
  // point is rounded first, and a segment is sampled between its rounded ends, as the game and audit_village.py see it
  const R = q => V.toWorld(q[0], q[1]).map(Math.round);
  const hidden = (x, y) => covered(cover, ...R([x, y]));
  const sight = (a, b, layered) => { const A = R(a), B = R(b), n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SAMPLE));
    for (let i = 0; i <= n; i++) if (covered(cover, A[0] + (B[0] - A[0]) * i / n, A[1] + (B[1] - A[1]) * i / n, layered)) return false;
    return true };
  // a meadow path keeps off the festival decorations (V.avoid, tile rects, the fifth number how far): they stand on the grass for a season
  const apart = (a, b) => { const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SAMPLE));
    for (let i = 0; i <= n; i++) { const x = a[0] + (b[0] - a[0]) * i / n, y = a[1] + (b[1] - a[1]) * i / n; if ((V.avoid || []).some(r => inR(x, y, r, r[4] ?? .15))) return false }
    return true };
  const seen = (a, b) => sight(a, b, false);
  // as the game shows it (covered(…, layered)): a road through the gate stays, the arch is stacked over or under the walker
  const shown = (a, b) => sight(a, b, true);
  // a new grass link: in sight by both tests — nothing in front of the figure, and the gate arch's one layer not drawn over
  // a figure that stands in front of a post (audit 2026-12-19: a shortcut past the gate's near post)
  const look = (a, b) => seen(a, b) && shown(a, b);
  // the link that alone carries an approach point, held to every column phase of the figure: covered() samples the body in
  // 4-unit columns from trunc(x − 16), so a crown grazing its side is caught at one x and missed at the next (audit
  // 2026-12-19: the tavern plot's link along a pine)
  const firm = (a, b) => { const A = R(a), B = R(b), n = Math.max(1, Math.ceil(Math.hypot(B[0] - A[0], B[1] - A[1]) / 2));
    for (let i = 0; i <= n; i++) { const X = A[0] + (B[0] - A[0]) * i / n, Y = A[1] + (B[1] - A[1]) * i / n;
      for (let dx = 0; dx < 4; dx++) if (covered(cover, X + dx, Y) || covered(cover, X + dx, Y, true)) return false }
    return true };
  const clear = (a, b) => {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SAMPLE));
    for (let i = 0; i <= n; i++) if (!free(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)) return false;
    return true;
  };
  const inView = (x, y) => { const [X, Y] = V.toWorld(x, y); return X >= 8 && X <= 2392 && Y >= 8 && Y <= 1792 };
  // free-ground raster (CELL tiles) over the visible world, for routes across the grass to doors and signs
  const CELL = .25, corners = [[0, 0], [2400, 0], [0, 1800], [2400, 1800]].map(([X, Y]) => V.toTile(X, Y));
  const gx0 = Math.floor(Math.min(...corners.map(c => c[0]))), gy0 = Math.floor(Math.min(...corners.map(c => c[1])));
  const GW = Math.ceil((Math.max(...corners.map(c => c[0])) - gx0) / CELL) + 1, GH = Math.ceil((Math.max(...corners.map(c => c[1])) - gy0) / CELL) + 1;
  const cellPt = c => [gx0 + (c % GW) * CELL, gy0 + Math.floor(c / GW) * CELL];
  const cellOf = (x, y) => Math.round((y - gy0) / CELL) * GW + Math.round((x - gx0) / CELL);
  const blocked = new Uint8Array(GW * GH);
  const mark = (x0, y0, x1, y1, test) => {
    for (let cy = Math.max(0, Math.floor((y0 - gy0) / CELL)); cy <= Math.min(GH - 1, Math.ceil((y1 - gy0) / CELL)); cy++)
      for (let cx = Math.max(0, Math.floor((x0 - gx0) / CELL)); cx <= Math.min(GW - 1, Math.ceil((x1 - gx0) / CELL)); cx++) {
        const c = cy * GW + cx, [x, y] = cellPt(c); if (!blocked[c] && test(x, y)) blocked[c] = 1;
      }
  };
  for (const o of solid) mark(o.r[0] - .3, o.r[1] - .3, o.r[2] + .3, o.r[3] + .3, (x, y) => inR(x, y, o.r, .12 + CELL));
  for (const [tx, ty, k] of V.trees) { const r = .3 * (k || 1) + CELL; mark(tx - r, ty - r, tx + r, ty + r, (x, y) => Math.hypot(x - tx, y - ty) < r) }
  for (const f of V.fences) mark(Math.min(f[0], f[2]) - .4, Math.min(f[1], f[3]) - .4, Math.max(f[0], f[2]) + .4, Math.max(f[1], f[3]) + .4, (x, y) => segDist(x, y, f) < .15 + CELL);
  for (let c = 0; c < GW * GH; c++) { const [x, y] = cellPt(c); if (!blocked[c] && (!inView(x, y) || V.inWater(x, y) && !onBridge(x, y))) blocked[c] = 1 }
  // ground where a figure would be covered by a house or a crown in front of it: routes across the grass go round it
  // (`solidOnly` keeps the grid without it, for the rare link that has no way round). Without `cover` (the paths the
  // festival layers were placed by): the boxes of tall claimed things, as the graph was built before 2026-12-19.
  const solidOnly = blocked.slice();
  if (V.cover) for (let c = 0; c < GW * GH; c++) { if (!blocked[c]) { const [x, y] = cellPt(c); if (hidden(x, y)) blocked[c] = 1 } }
  else {
    const hull = pts => { pts = [...pts].sort((p, q) => p.x - q.x || p.y - q.y); const cr = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
      const lo = [], up = []; for (const p of pts) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p) }
      for (const p of [...pts].reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p) }
      return lo.slice(0, -1).concat(up.slice(0, -1)) };
    const inHull = (h, p) => h.every((a, i) => { const b = h[(i + 1) % h.length]; return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= 0 });
    for (const o of solid) if (o.h >= 20) {
      const [x0, y0, x1, y1] = o.r, base = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      const H = hull(base.flatMap(([x, y]) => [V.toScreen(x, y, 0), V.toScreen(x, y, o.h)]));
      const reach = o.h / 18 + 1;   // ground behind the object (smaller x + y), within the screen height it covers
      mark(x0 - reach, y0 - reach, x1, y1, (x, y) => inHull(H, V.toScreen(x, y, 0)));
    }
  }
  const gridClear = (a, b) => { const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (CELL / 2)));
    for (let i = 1; i < n; i++) if (blocked[cellOf(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)]) return false; return true };
  // breadth-first route over free cells from `from` to the first cell `goal(x, y)` accepts; returned straightened
  const route = (from, goal, grid = blocked, cap = Infinity) => {   // cap: do not stray farther than that from `from`
    const start = cellOf(...from), prev = new Int32Array(GW * GH).fill(-2), q = [start];
    if (start < 0 || start >= GW * GH) return null;
    prev[start] = -1;
    for (let k = 0; k < q.length; k++) {
      const c = q[k], [x, y] = cellPt(c);
      if (k && goal(x, y)) { const path = []; for (let i = c; i >= 0; i = prev[i]) path.push(cellPt(i)); path.reverse(); path[0] = from; return pull(path) }
      const cx = c % GW, cy = Math.floor(c / GW);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const nx = cx + dx, ny = cy + dy, n = ny * GW + nx;
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH || prev[n] !== -2 || grid[n]) continue;
        if (cap < Infinity) { const [px, py] = cellPt(n); if (Math.hypot(px - from[0], py - from[1]) > cap) continue }
        prev[n] = c; q.push(n);
      }
    }
    return null;
  };
  // string pulling: keep only the corners the straight segments need (each segment checked exactly)
  const pull = path => {
    const out = [path[0]];
    for (let i = 0; i < path.length - 1;) {
      let j = path.length - 1;
      // the raster test first: it is the cheap one, and a segment it fails the exact tests fail too
      while (j > i + 1 && !(gridClear(path[i], path[j]) && clear(path[i], path[j]) && seen(path[i], path[j]))) j--;
      out.push(path[j]); i = j;
    }
    return out;
  };

  // 1. centre lines: roads and lanes along their long side, a 1.5-tile grid over the plaza
  const lines = [];
  const along = r => (r[2] - r[0]) >= (r[3] - r[1]) ? {h: true, c: (r[1] + r[3]) / 2, a: r[0], b: r[2]} : {h: false, c: (r[0] + r[2]) / 2, a: r[1], b: r[3]};
  for (const r of [...V.roads, ...V.lanes]) lines.push(along(r));
  const [p0, , p1] = V.plaza, grid = [];
  for (let v = p0 + .75; v < p1; v += 1.5) grid.push(v);
  for (const v of grid) { lines.push({h: true, c: v, a: grid[0], b: grid[grid.length - 1]}); lines.push({h: false, c: v, a: grid[0], b: grid[grid.length - 1]}) }
  // meadows (owner 2026-12-19: «граф ходьбы можно сильно расширить»): a grid of grass paths every V.meadow tiles over the
  // whole world, kept only where the ground is free, in sight and joined to the village
  if (V.meadow) {
    const tx = corners.map(c => c[0]), ty = corners.map(c => c[1]), x0 = Math.min(...tx), x1 = Math.max(...tx), y0 = Math.min(...ty), y1 = Math.max(...ty);
    for (let v = Math.ceil(y0 / V.meadow) * V.meadow; v <= y1; v += V.meadow) lines.push({h: true, c: v, a: x0, b: x1, grass: true});
    for (let v = Math.ceil(x0 / V.meadow) * V.meadow; v <= x1; v += V.meadow) lines.push({h: false, c: v, a: y0, b: y1, grass: true});
  }
  const pt = (L, t) => L.h ? [t, L.c] : [L.c, t];
  // 2. dangling ends run on to the nearest crossing line within reach (a lane meets the road's centre, a road meets the plaza grid)
  for (const L of lines) for (const end of L.grass ? [] : ['a', 'b']) {
    const dir = end === 'a' ? -1 : 1, t0 = L[end];
    let best = null;
    for (const M of lines) if (M.h !== L.h && M.a - EPS <= L.c && L.c <= M.b + EPS) {
      const d = (M.c - t0) * dir;
      if (d > -EPS && d <= REACH && (!best || d < best)) best = d;
    }
    if (best) L[end] = t0 + dir * best;
  }
  // 3. break points: ends, crossings and every STEP tiles; nodes keyed by position
  const nodes = [], key = new Map(), edges = new Set(), grass = new Set();
  const node = (x, y) => { const k = `${x.toFixed(3)},${y.toFixed(3)}`; if (!key.has(k)) { key.set(k, nodes.length); nodes.push([x, y]) } return key.get(k) };
  const edge = (i, j) => { if (i !== j) edges.add(i < j ? `${i},${j}` : `${j},${i}`) };
  let dropped = 0;
  for (const L of lines) {
    const ts = new Set([L.a, L.b]);
    for (let t = Math.ceil(L.a / STEP) * STEP; t < L.b; t += STEP) ts.add(t);
    for (const M of lines) if (M.h !== L.h && M.a - EPS <= L.c && L.c <= M.b + EPS && M.c > L.a - EPS && M.c < L.b + EPS) ts.add(M.c);
    const sorted = [...ts].sort((p, q) => p - q);
    for (let i = 0; i + 1 < sorted.length; i++) {
      const a = pt(L, sorted[i]), b = pt(L, sorted[i + 1]);
      if (!inView(...a) || !inView(...b)) continue;
      if (L.grass) { if (clear(a, b) && seen(a, b) && apart(a, b)) { const i = node(...a), j = node(...b); if (i !== j) { edge(i, j); grass.add(i < j ? `${i},${j}` : `${j},${i}`) } } continue }
      if (clear(a, b)) edge(node(...a), node(...b)); else dropped++;
    }
  }
  // 3b. the meadow grid runs along the tile axes, which are screen diagonals: a walk straight up, down or across the screen
  // would zigzag over it, the figure turning left and right at every corner (testers 2026-12-19: «мечется»). Each grid
  // square gets its two diagonals, crossing at a node in its middle, wherever they are free, in sight and apart.
  if (V.meadow) {
    const M = V.meadow, tx = corners.map(c => c[0]), ty = corners.map(c => c[1]);
    for (let y = Math.ceil(Math.min(...ty) / M) * M; y + M <= Math.max(...ty); y += M)
      for (let x = Math.ceil(Math.min(...tx) / M) * M; x + M <= Math.max(...tx); x += M) {
        const c = [x + M / 2, y + M / 2];
        if (!inView(...c) || !free(...c)) continue;
        for (const q of [[x, y], [x + M, y], [x, y + M], [x + M, y + M]]) {
          if (!inView(...q) || !clear(q, c) || !look(q, c) || !apart(q, c)) continue;
          const i = node(...q), j = node(...c); edge(i, j); grass.add(i < j ? `${i},${j}` : `${j},${i}`);
        }
      }
  }
  // 4. adjacency helpers
  const adj = () => { const m = nodes.map(() => []); for (const e of edges) { const [i, j] = e.split(',').map(Number); m[i].push(j); m[j].push(i) } return m };
  const comps = () => {
    const m = adj(), seen = new Array(nodes.length).fill(-1), out = [];
    for (let s = 0; s < nodes.length; s++) if (seen[s] < 0 && m[s].length) {
      const c = [s]; seen[s] = out.length;
      for (let k = 0; k < c.length; k++) for (const n of m[c[k]]) if (seen[n] < 0) { seen[n] = out.length; c.push(n) }
      out.push(c);
    }
    return out.sort((p, q) => q.length - p.length);
  };
  // link a point to the network: split the nearest edge whose straight connector is clear
  const splitTo = (p, maxD = 6, only = null, sight = true, strict = false) => {
    const cand = [];
    for (const e of edges) {
      const [i, j] = e.split(',').map(Number), [ax, ay] = nodes[i], [bx, by] = nodes[j], dx = bx - ax, dy = by - ay;
      if (only && !only.has(i)) continue;
      const t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy)));
      const q = [ax + t * dx, ay + t * dy];
      cand.push([Math.hypot(q[0] - p[0], q[1] - p[1]), e, t, q]);
    }
    cand.sort((u, v) => u[0] - v[0] || (u[1] < v[1] ? -1 : 1));
    for (const [d, e, t, q] of cand) {
      if (d > maxD) break;
      if (!clear(p, q) || sight && !(strict ? firm(p, q) : seen(p, q))) continue;
      const [i, j] = e.split(',').map(Number);
      if (t < .02) return i;
      if (t > .98) return j;
      const k = node(...q); edges.delete(e); edge(i, k); edge(k, j); return k;
    }
    return -1;
  };
  // meadow pieces cut off from the village (a clearing among the trees, a fenced corner) are left out
  { const cs = comps(), main = new Set(cs[0] || []);
    for (const c of cs.slice(1)) { const set = new Set(c); if ([...edges].every(e => { const [i, j] = e.split(',').map(Number); return !(set.has(i) || set.has(j)) || grass.has(e) })) for (const e of [...edges]) { const [i] = e.split(',').map(Number); if (set.has(i) && !main.has(i)) edges.delete(e) } } }
  // 5. join stray pieces (an isolated lane) to the main network across the grass, by the shortest clear link
  const problems = [];
  for (let guard = 0; guard < 20; guard++) {
    const cs = comps();
    if (cs.length < 2) break;
    const main = new Set(cs[0]), other = cs[1];
    let best = null;
    for (const i of other) for (const j of main) {
      const d = Math.hypot(nodes[i][0] - nodes[j][0], nodes[i][1] - nodes[j][1]);
      if (d < 8 && clear(nodes[i], nodes[j])) { const k = seen(nodes[i], nodes[j]) ? 0 : 1; if (!best || k < best[3] || k === best[3] && d < best[0]) best = [d, i, j, k] }
    }
    if (best) { edge(best[1], best[2]); continue }
    // no straight link: route across the grass from the piece to the main network
    const nearMain = (x, y) => [...edges].some(e => { const [i, j] = e.split(',').map(Number); return main.has(i) && segDist(x, y, [...nodes[i], ...nodes[j]]) < .3 });
    const path = route(nodes[other[0]], nearMain) || route(nodes[other[0]], nearMain, solidOnly);
    if (!path) { problems.push(`walk: piece of ${other.length} nodes cannot be joined`); for (const i of other) for (const e of [...edges]) if (e.split(',').map(Number).includes(i)) edges.delete(e); continue }
    let last = other[0];
    for (const p of path.slice(1, -1)) { const k = node(...p); edge(last, k); last = k }
    let k = splitTo(path[path.length - 1], .6, main); if (k < 0) k = splitTo(path[path.length - 1], .6, main, false);
    if (k < 0) { problems.push('walk: join failed'); break } edge(last, k);
  }
  // 6. approach points: each interactive target gets a node at the nearest free spot in sight (the target itself, else the
  // ground round a door or a sign) that has a way in sight to the network — a straight connector, else a route across the
  // grass. Only where no spot within 3 tiles has one, the nearest is linked anyhow (testers 2026-12-19: the tavern's plot sat
  // in a pocket between its own box and the crowns, and its nearest spot was joined to the walk behind a tree).
  const anchors = {};
  const netNear = () => {   // within .3 tile of the network: a raster of the edges' neighbourhood first, the exact test next to one
    const hit = new Uint8Array(GW * GH), all = [...edges].map(e => e.split(',').map(Number));
    for (const [i, j] of all) {
      const a = nodes[i], b = nodes[j], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / CELL));
      for (let s = 0; s <= n; s++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const c = cellOf(a[0] + (b[0] - a[0]) * s / n + dx * CELL, a[1] + (b[1] - a[1]) * s / n + dy * CELL);
        if (c >= 0 && c < GW * GH) hit[c] = 1;
      }
    }
    return (x, y) => hit[cellOf(x, y)] === 1 && all.some(([i, j]) => segDist(x, y, [...nodes[i], ...nodes[j]]) < .3);
  };
  for (const [name, [X, Y]] of Object.entries(V.targets)) {
    const t = V.toTile(X, Y), ring = [];
    for (let r = .2; r <= 3; r += .2) for (let a = 0; a < 16; a++) ring.push([t[0] + r * Math.cos(a * Math.PI / 8), t[1] + r * Math.sin(a * Math.PI / 8)]);
    // the first spot as the graph has always taken it (the target, else the nearest ring with free ground in sight, else
    // with free ground: in the ring, the last point whose computed distance falls below the radius, else its first — the
    // festival layers were placed by it); then the other spots in sight, nearest first
    const ok = q => free(...q) && !hidden(...q);
    let first = ok(t) ? t : null;
    for (const test of [ok, q => free(...q)]) for (let r = .2; r <= 3 && !first; r += .2) {
      let best = null;
      for (let a = 0; a < 16; a++) { const q = [t[0] + r * Math.cos(a * Math.PI / 8), t[1] + r * Math.sin(a * Math.PI / 8)]; if (test(q) && (!best || Math.hypot(q[0] - t[0], q[1] - t[1]) < r)) best = q }
      first = best;
    }
    if (!first) { problems.push(`walk: no free ground near ${name}`); continue }
    const spots = [first, ...[t, ...ring].filter(q => (q[0] !== first[0] || q[1] !== first[1]) && ok(q))];
    let p = null, a = -1, k = -1, path = null, near = null;
    // the search over spots is the game's graph's (it knows what stands in front); the road graph the festival layers were
    // placed by keeps its nearest spot, so their pictures stay as approved
    for (const strict of V.cover ? [true, false] : [false]) {   // a way in sight at every column phase first, then one in sight
      for (const q of V.cover ? spots : spots.slice(0, 1)) {
        p = q; a = node(...q);
        if ((k = splitTo(q, 6, null, true, strict)) >= 0) break;
        const r = route(q, near = near || netNear());
        if (r && (!strict || r.every((c, i) => !i || firm(r[i - 1], c)))) { path = r; break }
      }
      if (k >= 0 || path) break;
    }
    if (k < 0 && !path) { p = spots[0]; a = node(...p) }   // no way in sight from any spot: a straight connector, any route
    if (k < 0 && !path && (k = splitTo(p, 6, null, false)) >= 0) { edge(a, k); anchors[name] = a; continue }
    if (k >= 0) { edge(a, k); anchors[name] = a; continue }
    path = path || route(p, near || netNear(), solidOnly);
    if (!path) { problems.push(`walk: ${name} cannot reach a path`); continue }
    let last = a;
    for (const q of path.slice(1, -1)) { const n = node(...q); edge(last, n); last = n }
    const end = path[path.length - 1];
    k = splitTo(end, .6, null, true, true); if (k < 0) k = splitTo(end, .6); if (k < 0) k = splitTo(end, .6, null, false);
    if (k < 0) { problems.push(`walk: ${name} cannot reach a path`); continue }
    edge(last, k); anchors[name] = a;
  }
  // 6b. roads behind houses and crowns: a figure there is drawn over the roof, so such an edge is dropped wherever every
  // approach point keeps its way to every other; a road end it cuts off (no approach point on it: a road out into the
  // forest) goes with it. The edges the village needs stay and are counted.
  const anchorNodes = Object.values(anchors);
  const reach = () => {   // the piece of the network with the first approach point, or null when an approach point is cut off
    const m = adj(), start = anchorNodes[0];
    if (start === undefined) return new Set();
    const got = new Set([start]), q = [start];
    for (let k = 0; k < q.length; k++) for (const n of m[q[k]]) if (!got.has(n)) { got.add(n); q.push(n) }
    return anchorNodes.every(i => got.has(i)) ? got : null;
  };
  let keptCovered = 0;
  const keptAt = [];   // where a covered edge had to stay (world units), for walk_check.json
  // a road that runs behind a crown or a house for a stretch bends round it to the open side of the road, from the last node
  // in sight before the stretch to the first one after it (a tree at the road's edge: walk along the road's far half)
  const seenAt = i => !covered(cover, ...R(nodes[i]), true);
  let bent = 0;
  for (const e of [...edges]) {
    if (!edges.has(e) || grass.has(e)) continue;
    const [i0, j0] = e.split(',').map(Number);
    if (shown(nodes[i0], nodes[j0])) continue;
    const m = adj(), run = [i0, j0];
    const grow = (head, prev) => { const out = []; let cur = head, from = prev;
      while (!seenAt(cur)) { if (m[cur].length !== 2) return null; const nx = m[cur][0] === from ? m[cur][1] : m[cur][0];
        if (grass.has(nx < cur ? `${nx},${cur}` : `${cur},${nx}`) || out.length > 6) return null; out.push(nx); from = cur; cur = nx }
      return out };
    const back = grow(i0, j0), fwd = grow(j0, i0);
    if (!back || !fwd) continue;
    const path = [...back.reverse(), ...run, ...fwd], A = nodes[path[0]], B = nodes[path[path.length - 1]];
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (L < .2) continue;
    const nrm = [-(B[1] - A[1]) / L, (B[0] - A[0]) / L];
    for (const d of [.2, -.2, .35, -.35, .5, -.5, .65, -.65, .8, -.8]) {
      const off = t => [A[0] + (B[0] - A[0]) * t + nrm[0] * d, A[1] + (B[1] - A[1]) * t + nrm[1] * d];
      const way = [A, off(.12), off(.88), B];
      if (!way.slice(1).every((q, k) => clear(way[k], q) && shown(way[k], q))) continue;
      for (let k = 0; k + 1 < path.length; k++) edges.delete(path[k] < path[k + 1] ? `${path[k]},${path[k + 1]}` : `${path[k + 1]},${path[k]}`);
      const n1 = node(...way[1]), n2 = node(...way[2]);
      edge(path[0], n1); edge(n1, n2); edge(n2, path[path.length - 1]); bent++;
      break;
    }
  }
  const coveredEdges = [...edges].filter(e => { const [i, j] = e.split(',').map(Number); return !shown(nodes[i], nodes[j]) })
    .sort((u, v) => { const k = e => e.split(',').map(Number).map(i => nodes[i]).flat().join(','); return k(u) < k(v) ? -1 : 1 });
  // a way round across open grass from the cut-off side back to the rest, both ends in sight (null when there is none)
  const detour = got => {
    const near = (x, y) => [...edges].some(f => { const [i, j] = f.split(',').map(Number); return got.has(i) && segDist(x, y, [...nodes[i], ...nodes[j]]) < .3 });
    const side = [...new Set([...edges].flatMap(f => f.split(',').map(Number)))].filter(i => !got.has(i) && !hidden(...nodes[i]));
    for (const i of side.sort((u, v) => u - v).slice(0, 12)) {
      const path = route(nodes[i], near);
      if (!path) continue;
      const k = splitTo(path[path.length - 1], .6, got);
      if (k < 0) continue;
      let last = i;
      for (const q of path.slice(1, -1)) { const n = node(...q); edge(last, n); last = n }
      edge(last, k); return true;
    }
    return false;
  };
  for (const e of coveredEdges) {
    if (!edges.has(e)) continue;
    edges.delete(e);
    let got = reach();
    if (!got) {
      const m = adj(), start = anchorNodes[0], side = new Set([start]), q = [start];
      for (let k = 0; k < q.length; k++) for (const n of m[q[k]]) if (!side.has(n)) { side.add(n); q.push(n) }
      if (detour(side)) got = reach();
      if (!got) { edges.add(e); keptCovered++; keptAt.push(e.split(',').map(Number).map(i => V.toWorld(...nodes[i]).map(Math.round))); continue }
    }
    for (const f of [...edges]) if (!f.split(',').map(Number).every(i => got.has(i))) edges.delete(f);
  }
  // a covered dead end that leads to no approach point is cut back to where it is still in sight (a road running in behind a house)
  for (let trimmed = true; trimmed;) {
    trimmed = false;
    const m = adj(), ends = new Set(anchorNodes);
    for (const e of [...edges]) {
      const [i, j] = e.split(',').map(Number), tip = m[i].length === 1 && !ends.has(i) ? i : m[j].length === 1 && !ends.has(j) ? j : -1;
      if (tip < 0 || shown(nodes[i], nodes[j])) continue;
      const base = tip === i ? j : i, a = nodes[base], b = nodes[tip], at = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SAMPLE));
      let k = 0;
      while (k < n && shown(a, at((k + 1) / n))) k++;
      edges.delete(e); trimmed = true;
      if (k > 0) edge(base, node(...at(k / n)));
      break;
    }
  }
  keptAt.splice(0, keptAt.length, ...keptAt.filter(([a, b]) => [...edges].some(e => { const [i, j] = e.split(',').map(Number);
    const [p, q] = [V.toWorld(...nodes[i]).map(Math.round), V.toWorld(...nodes[j]).map(Math.round)]; return p.join() === a.join() && q.join() === b.join() || p.join() === b.join() && q.join() === a.join() })));
  keptCovered = keptAt.length;
  // 6c. no long way round (testers 2026-12-19: «пути сделаны неправильно, персонаж мечется куда попало» — to the greenhouse the
  // walk went out to the forest at the east edge and back, seven times the straight way): two nodes up to FAR tiles apart
  // whose way along the network is longer than RATIO times the straight line (+ SLACK) get joined across the grass — straight
  // where that is free, in sight and apart from the festival decor, else by a short route round what stands between
  let shortcuts = 0;
  if (V.meadow) {
    const RATIO = 1.5, SLACK = 1, FAR = 10, CAP = RATIO * FAR + SLACK;
    const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const within = (m, s) => {   // network distances from s up to CAP tiles (Dijkstra, binary heap)
      const d = new Map([[s, 0]]), h = [[0, s]];
      const up = k => { while (k > 0) { const p = (k - 1) >> 1; if (h[p][0] <= h[k][0]) break; [h[p], h[k]] = [h[k], h[p]]; k = p } };
      const down = k => { for (;;) { const l = 2 * k + 1, r = l + 1; let t = k; if (l < h.length && h[l][0] < h[t][0]) t = l; if (r < h.length && h[r][0] < h[t][0]) t = r; if (t === k) return; [h[t], h[k]] = [h[k], h[t]]; k = t } };
      while (h.length) {
        const [g, u] = h[0], last = h.pop(); if (h.length) { h[0] = last; down(0) }
        if (g > d.get(u)) continue;
        for (const [v, l] of m[u]) { const c = g + l; if (c <= CAP && c < (d.get(v) ?? Infinity)) { d.set(v, c); h.push([c, v]); up(h.length - 1) } }
      }
      return d;
    };
    const way = (a, b) => {   // the polyline that joins a to b across the grass, or null
      if (gridClear(a, b) && clear(a, b) && look(a, b) && apart(a, b)) return [a, b];
      const path = route(a, (x, y) => len([x, y], b) < .5 && clear([x, y], b) && look([x, y], b), blocked, CAP);
      if (!path) return null;
      const out = pull([...path, b]);   // every piece, the raster's short steps too: they can graze a crown between two cells
      return out.every((q, k) => !k || clear(out[k - 1], q) && look(out[k - 1], q) && apart(out[k - 1], q)) ? out : null;
    };
    for (let pass = 0; pass < 12; pass++) {
      const m = nodes.map(() => []);
      for (const e of edges) { const [i, j] = e.split(',').map(Number), l = len(nodes[i], nodes[j]); m[i].push([j, l]); m[j].push([i, l]) }
      const ids = m.map((n, i) => n.length ? i : -1).filter(i => i >= 0), cand = [];
      for (const i of ids) {   // each node's worst partner: the pair with the most way wasted
        const g = within(m, i);
        let worst = null;
        for (const j of ids) {
          if (j <= i) continue;
          const d = len(nodes[i], nodes[j]); if (d < .5 || d > FAR) continue;
          const w = (g.get(j) ?? Infinity) - RATIO * d - SLACK;
          if (w > 0 && (!worst || w > worst[0])) worst = [w, i, j, d];
        }
        if (worst) cand.push(worst);
      }
      cand.sort((u, v) => v[0] - u[0] || u[1] - v[1] || u[2] - v[2]);
      let added = 0;
      for (const [, i, j, d] of cand) {
        const g = within(m, i).get(j) ?? Infinity;
        if (g <= RATIO * d + SLACK) continue;   // a link made in this pass already serves this pair
        const pts = way(nodes[i], nodes[j]);
        if (!pts) continue;
        let L = 0; for (let k = 1; k < pts.length; k++) L += len(pts[k - 1], pts[k]);
        if (L > RATIO * d + SLACK || L > .8 * g) continue;
        let last = i;
        for (let k = 1; k < pts.length; k++) {
          const n = k === pts.length - 1 ? j : node(...pts[k]);
          while (m.length < nodes.length) m.push([]);
          if (n !== last) { edge(last, n); grass.add(last < n ? `${last},${n}` : `${n},${last}`); const l = len(nodes[last], nodes[n]); m[last].push([n, l]); m[n].push([last, l]) }
          last = n;
        }
        added++;
      }
      shortcuts += added;
      if (!added) break;
    }
  }
  // 7. compact: drop nodes that only continue a straight line, renumber by position, world units
  const keep = new Set(Object.values(anchors));
  for (let changed = true; changed;) {
    changed = false;
    const m = adj();
    for (let i = 0; i < nodes.length; i++) {
      if (keep.has(i) || m[i].length !== 2) continue;
      const [a, b] = m[i], [ax, ay] = nodes[a], [bx, by] = nodes[b], [x, y] = nodes[i];
      if (Math.abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) > 1e-6) continue;
      if (Math.hypot(bx - ax, by - ay) > 6) continue;   // keep edges short enough for a smooth nearest-point snap
      edges.delete(a < i ? `${a},${i}` : `${i},${a}`); edges.delete(b < i ? `${b},${i}` : `${i},${b}`); edge(a, b); changed = true; break;
    }
  }
  const world = i => V.toWorld(...nodes[i]).map(v => Math.round(v));
  // 7b. the game gets whole world units, and a path laid along the very edge of a crown can slip behind it by that rounding
  // (audit 2026-12-19: a meadow path along a pine's top). Each edge is checked once more at the exported positions as the
  // game shows it — the audit's test (audit_village.py) — and one that fails goes wherever the approach points keep their
  // ways; what it alone held to the village goes with it.
  const exported = e => { const [A, B] = e.split(',').map(Number).map(world), n = Math.max(1, Math.ceil(Math.hypot(B[0] - A[0], B[1] - A[1]) / 3));
    for (let s = 0; s <= n; s++) if (covered(cover, A[0] + (B[0] - A[0]) * s / n, A[1] + (B[1] - A[1]) * s / n, true)) return false;
    return true };
  let slipped = 0;
  for (const e of [...edges]) {
    if (exported(e)) continue;
    edges.delete(e);
    if (reach()) { slipped++; continue }
    edges.add(e);
    const at = e.split(',').map(Number).map(world), key = pq => pq.map(String).sort().join('|');
    if (!keptAt.some(pq => key(pq) === key(at))) keptAt.push(at);
  }
  if (slipped && anchorNodes.length) { const got = reach(); for (const f of [...edges]) if (!f.split(',').map(Number).every(i => got.has(i))) edges.delete(f) }
  keptCovered = keptAt.length;
  const used = [...new Set([...edges].flatMap(e => e.split(',').map(Number)))];
  used.sort((i, j) => world(i)[1] - world(j)[1] || world(i)[0] - world(j)[0] || i - j);
  const idx = new Map(used.map((i, k) => [i, k]));
  const E = [...edges].map(e => e.split(',').map(n => idx.get(Number(n)))).map(([i, j]) => i < j ? [i, j] : [j, i]).sort((u, v) => u[0] - v[0] || u[1] - v[1]);
  const A = Object.fromEntries(Object.entries(anchors).sort(([p], [q]) => p < q ? -1 : 1).map(([n, i]) => [n, idx.get(i)]));
  // walkable ground for taps: road, lane, plaza and bridge rectangles clipped to the part on screen, as world quads
  const span = (r) => { // clip the long side to where its centre line is on screen
    const L = along(r), ts = []; for (let t = L.a; t <= L.b; t += .25) if (inView(...pt(L, t))) ts.push(t);
    if (!ts.length) return null; const a = Math.max(L.a, ts[0] - .5), b = Math.min(L.b, ts[ts.length - 1] + .5);
    return L.h ? [a, r[1], b, r[3]] : [r[0], a, r[2], b];
  };
  const quad = r => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].flatMap(([x, y]) => V.toWorld(x, y).map(v => Math.round(v)));
  const areas = [...V.roads, ...V.lanes, V.plaza, ...V.bridges].map(r => r === V.plaza || V.bridges.includes(r) ? r : span(r)).filter(Boolean).map(quad);
  return {
    nodes: used.flatMap(world), edges: E.flat(), anchors: A, areas, problems, dropped, kept_covered: keptCovered, kept_at: keptAt, bent, shortcuts, slipped,
    // tile-space copy for the independent obstacle test (not shipped to the game)
    debug: {nodes: used.map(i => nodes[i].map(v => +v.toFixed(4))), edges: E},
  };
}

/** The game's graph as the village changes (owner 2026-12-19: «дорожки не для обходов, а чтобы у игрока было разнообразие»).
 *  `strict` keeps clear of everything that may ever stand there: the finished buildings of the construction sites and every
 *  season's decorations. `loose` is built the same way without them, so it walks across an empty plot and a meadow with no
 *  fair on it. Each edge of `loose` gets the conditions it breaks: `site:<id>` where that site's building would stand in front
 *  of a figure, `fest:<id>` where that festival's decorations stand. The game leaves out the edges of the conditions that hold
 *  (app.js villageWalkNow). The two graphs share nodes by their world point; a node lying on the other graph's edge splits it.
 *  `fest`: [[id, rects]] in tile space, as V.avoid. Edges of the strict graph carry no condition, so it is always all there, but
 *  for those that run into a decor and lead nowhere else. */
export function mergeWalk(strict, loose, {cover, fest}) {
  const site = cover.filter(o => o.id.startsWith('site:')), rest = cover.filter(o => !o.id.startsWith('site:'));
  const keys = [...site.map(o => o.id), ...[...new Set(fest.map(([id]) => id))].map(id => 'fest:' + id)];
  const bit = k => 1 << keys.indexOf(k);
  const X = [], Y = [], T = [], at = new Map(), edges = [];
  const node = (g, i) => { const x = g.nodes[2 * i], y = g.nodes[2 * i + 1], key = x + ',' + y;
    if (!at.has(key)) { at.set(key, X.length); X.push(x); Y.push(y); T.push(g.debug.nodes[i]) }
    return at.get(key) };
  const along = (a, b, step, f) => { const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let s = 0; s <= n; s++) if (f(a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n)) return true;
    return false };
  for (let k = 0; k < strict.edges.length; k += 2) edges.push([node(strict, strict.edges[k]), node(strict, strict.edges[k + 1]), 0]);
  const have = new Set(edges.map(([a, b]) => a < b ? a + ',' + b : b + ',' + a));
  let dropped = 0;
  for (let k = 0; k < loose.edges.length; k += 2) {
    const a = node(loose, loose.edges[k]), b = node(loose, loose.edges[k + 1]), A = [X[a], Y[a]], B = [X[b], Y[b]];
    if (have.has(a < b ? a + ',' + b : b + ',' + a)) continue;
    // what never moves stays in front of the figure as in the strict graph (walk.js 7b, the audit's test)
    if (along(A, B, 3, (x, y) => covered(rest, x, y, true))) { dropped++; continue }
    let m = 0;
    for (const o of site) if (along(A, B, 3, (x, y) => covered([o], x, y, true))) m |= bit(o.id);
    for (const [id, rects] of fest) if (along(T[a], T[b], SAMPLE, (x, y) => rects.some(r => { const off = r[4] ?? .15; return x > r[0] - off && x < r[2] + off && y > r[1] - off && y < r[3] + off }))) m |= bit('fest:' + id);
    edges.push([a, b, m]);
  }
  // a node on the other graph's edge joins them there (within a world unit, away from the edge's ends)
  const out = [];
  for (const [a, b, m] of edges) {
    const dx = X[b] - X[a], dy = Y[b] - Y[a], L2 = dx * dx + dy * dy || 1, on = [];
    const x0 = Math.min(X[a], X[b]) - 1, x1 = Math.max(X[a], X[b]) + 1, y0 = Math.min(Y[a], Y[b]) - 1, y1 = Math.max(Y[a], Y[b]) + 1;
    for (let v = 0; v < X.length; v++) {
      if (v === a || v === b || X[v] < x0 || X[v] > x1 || Y[v] < y0 || Y[v] > y1) continue;
      const t = ((X[v] - X[a]) * dx + (Y[v] - Y[a]) * dy) / L2;
      if (t <= 0 || t >= 1 || Math.hypot(X[a] + t * dx - X[v], Y[a] + t * dy - Y[v]) > 1) continue;
      if (Math.hypot(X[v] - X[a], Y[v] - Y[a]) <= 1 || Math.hypot(X[v] - X[b], Y[v] - Y[b]) <= 1) continue;
      on.push([t, v]);
    }
    on.sort((p, q) => p[0] - q[0]);
    const chain = [a, ...on.map(([, v]) => v), b];
    for (let i = 1; i < chain.length; i++) out.push([chain[i - 1], chain[i], m]);
  }
  // one edge per pair of nodes: the one with fewer conditions, when its conditions are among the other's
  const best = new Map();
  for (const [a, b, m] of out) {
    if (a === b) continue;
    const key = a < b ? a + ',' + b : b + ',' + a, list = best.get(key) || [];
    if (list.some(q => (q & m) === q)) continue;
    best.set(key, [...list.filter(q => (q & m) !== m), m]);
  }
  const used = [...new Set([...best.keys()].flatMap(k => k.split(',').map(Number)))];
  used.sort((i, j) => Y[i] - Y[j] || X[i] - X[j] || i - j);
  const idx = new Map(used.map((i, k) => [i, k]));
  const E = [...best].flatMap(([k, ms]) => { const [i, j] = k.split(',').map(n => idx.get(Number(n))); return ms.map(m => [Math.min(i, j), Math.max(i, j), m]) })
    .sort((u, v) => u[0] - v[0] || u[1] - v[1] || u[2] - v[2]);
  // a road or a plaza line that runs into a decor itself (not just by it) is closed for the season too, when every approach point
  // is still reached without it: the stub into the pancake table took the player inside the table (2026-12-30)
  const goals = Object.values(strict.anchors).map(i => idx.get(at.get(strict.nodes[2 * i] + ',' + strict.nodes[2 * i + 1])));
  const reached = open => { const adj = new Map(); for (const [i, j] of open) { adj.set(i, [...adj.get(i) || [], j]); adj.set(j, [...adj.get(j) || [], i]) }
    const seen = new Set([goals[0]]), todo = [goals[0]]; while (todo.length) for (const v of adj.get(todo.pop()) || []) if (!seen.has(v)) { seen.add(v); todo.push(v) }
    return seen };
  for (const [id, rects] of fest) { const b = bit('fest:' + id), IN = .05;
    for (const e of E) {
      if (e[2] & b || !along(T[used[e[0]]], T[used[e[1]]], .02, (x, y) => rects.some(r => x > r[0] + IN && x < r[2] - IN && y > r[1] + IN && y < r[3] - IN))) continue;
      const seen = reached(E.filter(o => o !== e && !(o[2] & b)));
      if (goals.every(g => seen.has(g))) e[2] |= b;
    } }
  const anchors = Object.fromEntries(Object.entries(strict.anchors).map(([n, i]) => [n, idx.get(at.get(strict.nodes[2 * i] + ',' + strict.nodes[2 * i + 1]))]));
  const usedKeys = keys.filter((_, b) => E.some(e => e[2] & (1 << b))), remap = m => usedKeys.reduce((r, k, i) => m & bit(k) ? r | (1 << i) : r, 0);
  return {
    ...strict, nodes: used.flatMap(i => [X[i], Y[i]]), edges: E.flatMap(([i, j]) => [i, j]), cond: E.map(e => remap(e[2])), keys: usedKeys, anchors,
    loose_dropped: dropped, debug: {nodes: used.map(i => T[i]), edges: E.map(([i, j]) => [i, j])},
  };
}
