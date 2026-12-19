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
  const hidden = (x, y) => covered(cover, ...V.toWorld(x, y));
  // a meadow path keeps off the festival decorations (V.avoid, tile rects): they stand on the grass for a season
  const apart = (a, b) => { const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SAMPLE));
    for (let i = 0; i <= n; i++) { const x = a[0] + (b[0] - a[0]) * i / n, y = a[1] + (b[1] - a[1]) * i / n; if ((V.avoid || []).some(r => inR(x, y, r, .15))) return false }
    return true };
  const seen = (a, b) => {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SAMPLE));
    for (let i = 0; i <= n; i++) if (hidden(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)) return false;
    return true;
  };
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
  const route = (from, goal, grid = blocked) => {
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
      while (j > i + 1 && !(clear(path[i], path[j]) && gridClear(path[i], path[j]) && seen(path[i], path[j]))) j--;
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
  const splitTo = (p, maxD = 6, only = null, sight = true) => {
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
      if (!clear(p, q) || sight && !seen(p, q)) continue;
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
  // 6. approach points: each interactive target gets a node at the nearest free spot, linked to the network
  const anchors = {};
  for (const [name, [X, Y]] of Object.entries(V.targets)) {
    let p = V.toTile(X, Y);
    if (!free(...p) || hidden(...p)) {   // target drawn on an object (a door, a sign) or behind one: the nearest ground in sight
      let best = null;
      for (const sight of [true, false]) for (let r = .2; r <= 3 && !best; r += .2) for (let a = 0; a < 16; a++) {
        const q = [p[0] + r * Math.cos(a * Math.PI / 8), p[1] + r * Math.sin(a * Math.PI / 8)];
        if (free(...q) && (!sight || !hidden(...q)) && (!best || Math.hypot(q[0] - p[0], q[1] - p[1]) < best[0])) best = [r, q];
      }
      if (!best) { problems.push(`walk: no free ground near ${name}`); continue }
      p = best[1];
    }
    const a = node(...p);
    let k = splitTo(p);
    if (k < 0) {   // no straight connector in sight: a route across the grass in sight, a straight connector, any route
      const near = (x, y) => [...edges].some(e => { const [i, j] = e.split(',').map(Number); return segDist(x, y, [...nodes[i], ...nodes[j]]) < .3 });
      let path = route(p, near);
      if (!path && (k = splitTo(p, 6, null, false)) >= 0) { edge(a, k); anchors[name] = a; continue }
      path = path || route(p, near, solidOnly);
      if (!path) { problems.push(`walk: ${name} cannot reach a path`); continue }
      let last = a;
      for (const q of path.slice(1, -1)) { const n = node(...q); edge(last, n); last = n }
      k = splitTo(path[path.length - 1], .6); if (k < 0) k = splitTo(path[path.length - 1], .6, null, false);
      if (k < 0) { problems.push(`walk: ${name} cannot reach a path`); continue }
      edge(last, k); anchors[name] = a; continue;
    }
    edge(a, k); anchors[name] = a;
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
  // as the game shows it (covered(…, layered)): a road through the gate stays, the arch is stacked over or under the walker
  const shown = (a, b) => { const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SAMPLE));
    for (let i = 0; i <= n; i++) if (covered(cover, ...V.toWorld(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n), true)) return false;
    return true };
  // a road that runs behind a crown or a house for a stretch bends round it to the open side of the road, from the last node
  // in sight before the stretch to the first one after it (a tree at the road's edge: walk along the road's far half)
  const seenAt = i => !covered(cover, ...V.toWorld(...nodes[i]), true);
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
  const used = [...new Set([...edges].flatMap(e => e.split(',').map(Number)))];
  const world = i => V.toWorld(...nodes[i]).map(v => Math.round(v));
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
    nodes: used.flatMap(world), edges: E.flat(), anchors: A, areas, problems, dropped, kept_covered: keptCovered, kept_at: keptAt, bent,
    // tile-space copy for the independent obstacle test (not shipped to the game)
    debug: {nodes: used.map(i => nodes[i].map(v => +v.toFixed(4))), edges: E},
  };
}
