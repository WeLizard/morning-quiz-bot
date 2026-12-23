// Snow on the village ground for the winter festival layers (fest_newyear.js, fest_maslenitsa.js), vector, on a grid of
// diamonds: every tile is cut into n×n small diamonds, and a diamond takes snow when the ground there is bare in this
// render (V.bare: nothing painted over the ground tile — no house, tree, fence, field, water), a bluish one where only a
// shadow lies. Diamonds next to anything stay bare (thaw by the walls), and so does a ring under every tree; paths, lanes and the plaza get a thin
// trodden snow instead. Drifts of the same snow lie along the roads, trees, firs and bushes wear snow caps.
// The snow fades out under the world's edge shade like the art under it (V.edge). Night: the tint above it makes it blue.

const SNOW = '#f2f5f7', SHADE = '#dfe7ec', LIGHT = '#fbfcfd';

// deterministic value noise over the tile grid (cells of `size` tiles), 0..1
const h2 = (x, y, seed) => { const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453; return n - Math.floor(n) };
const noise = (x, y, size, seed) => {
  const gx = x / size, gy = y / size, x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0, sm = t => t * t * (3 - 2 * t);
  const a = h2(x0, y0, seed), b = h2(x0 + 1, y0, seed), c = h2(x0, y0 + 1, seed), d = h2(x0 + 1, y0 + 1, seed), u = sm(fx), v = sm(fy);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};

// opts: {cover: share of the grass under snow (1 = all), thaw: bare rim (small diamonds) around anything, under: ring
// (tiles) under trees, trodden: opacity of the snow on paths (0 = none), drifts, caps: snow on tree crowns and bushes}
export function snowCover(V, K, opts) {
  const {c, s, pt, hidden} = K, n = 3, cover = opts.cover ?? 1, thaw = opts.thaw ?? 1, under = opts.under ?? .55;
  const near = (V.trees || []).map(([x, y, k]) => [x, y, under * Math.max(.8, k)]);
  // the small diamonds: u, v on the n-times finer grid; bare when five points inside are bare ground
  const cells = new Map(), key = (u, v) => u * 100000 + v;
  // the class of a small diamond: 0 bare ground, 1 in a shadow, 2 something stands there (the worst of five points inside)
  const cellAt = (u, v) => {
    const k = key(u, v); if (cells.has(k)) return cells.get(k);
    const x = u / n, y = v / n, d = 1 / n;
    const cl = Math.max(...[[.5, .5], [.2, .2], [.8, .2], [.2, .8], [.8, .8]].map(([a, b]) => V.bare(x + a * d, y + b * d)));
    cells.set(k, cl); return cl;
  };
  const runs = {snow: [], shade: [], trodden: []};   // [v, u0, u1, fade bucket]
  for (let v = -60 * n; v < 110 * n; v++) {
    let cur = null;
    const flush = () => { if (cur) { runs[cur.kind].push([v, cur.u0, cur.u1, cur.fade]); cur = null } };
    for (let u = -60 * n; u < 110 * n; u++) {
      const x = (u + .5) / n, y = (v + .5) / n, e = V.edge(x, y);
      let kind = null;
      const cl = e > 0 ? cellAt(u, v) : 2;
      if (cl < 2) {
        const g = V.kind(x, y);
        if (g !== 'grass') kind = opts.trodden && cl === 0 ? 'trodden' : null;
        else {
          let rim = true;
          for (let du = -thaw; du <= thaw && rim; du++) for (let dv = -thaw; dv <= thaw && rim; dv++) if (cellAt(u + du, v + dv) === 2) rim = false;
          const tree = near.some(([tx, ty, r]) => Math.hypot(x - tx, y - ty) < r);
          const patch = cover >= 1 || noise(x, y, 3.2, 1) * .7 + noise(x, y, 1.1, 2) * .3 < cover;
          if (rim && !tree && patch) kind = cl ? 'shade' : 'snow';
        }
      }
      const fade = e >= 1 ? 3 : Math.floor(e * 3);
      if (cur && (cur.kind !== kind || cur.fade !== fade)) flush();
      if (kind) { if (cur) cur.u1 = u + 1; else cur = {kind, u0: u, u1: u + 1, fade} }
    }
    flush();
  }
  // Pixel rim (owner's request 2026-11-19): the snow does not stop on a hard staircase. Its rim is drawn on a twice finer grid
  // (m = 2n): a rim diamond keeps each of its four small diamonds by how much snow lies toward it, and the bare diamonds
  // beside the snow get a sparse bluish crumb of small diamonds, thinning out away from it. A crumb lies only where its own
  // five points are bare grass, so it never climbs a wall, a field or a path.
  const m = 2 * n, fine = {snow: new Map(), shade: new Map()};   // kind -> key -> fade bucket
  const coarse = new Map();
  for (const kind of ['snow', 'shade']) for (const [v, u0, u1, f] of runs[kind]) for (let u = u0; u < u1; u++) coarse.set(key(u, v), [kind, f]);
  const isSnow = (u, v) => coarse.has(key(u, v));
  const toward = (u, v, i, j) => { const du = i ? 1 : -1, dv = j ? 1 : -1; return isSnow(u + du, v) + isSnow(u, v + dv) + isSnow(u + du, v + dv) };
  const rimOf = (u, v) => { for (let du = -1; du <= 1; du++) for (let dv = -1; dv <= 1; dv++) if ((du || dv) && !isSnow(u + du, v + dv)) return true; return false };
  const KEEP = [.35, .55, .85, 1], CRUMB = [0, .18, .35, .5];
  const fineBare = (fu, fv) => { const d = 1 / m; return Math.max(...[[.5, .5], [.2, .2], [.8, .2], [.2, .8], [.8, .8]].map(([a, b]) => V.bare(fu * d + a * d, fv * d + b * d))) };
  const crumbs = new Map();   // coarse bare cells beside the snow
  for (const [k, [kind, f]] of coarse) {
    const u = Math.round(k / 100000), v = k - u * 100000, rim = rimOf(u, v);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const fu = 2 * u + i, fv = 2 * v + j;
      if (!rim || h2(fu, fv, 5) < KEEP[toward(u, v, i, j)]) fine[kind].set(key(fu, fv), f);
    }
    if (rim) for (let du = -1; du <= 1; du++) for (let dv = -1; dv <= 1; dv++) {
      const kk = key(u + du, v + dv); if (!isSnow(u + du, v + dv)) crumbs.set(kk, Math.max(crumbs.get(kk) ?? 0, f));
    }
  }
  for (const [k, f] of crumbs) {
    const u = Math.round(k / 100000), v = k - u * 100000;
    if (near.some(([tx, ty, r]) => Math.hypot((u + .5) / n - tx, (v + .5) / n - ty) < r)) continue;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const fu = 2 * u + i, fv = 2 * v + j, x = (fu + .5) / m, y = (fv + .5) / m;
      if (h2(fu, fv, 6) >= CRUMB[toward(u, v, i, j)] || V.edge(x, y) <= 0 || V.kind(x, y) !== 'grass' || fineBare(fu, fv) === 2) continue;
      fine.shade.set(key(fu, fv), Math.min(f, V.edge(x, y) >= 1 ? 3 : Math.floor(V.edge(x, y) * 3)));
    }
  }
  // the cells of one look (snow, shade or trodden; one edge-fade bucket) as outlines on a diamond grid of `g` per tile: every
  // cell edge with no cell of the same look behind it, chained into loops (counter-clockwise in u, v, so holes come out
  // reversed and the default nonzero fill keeps them empty), points on straight runs dropped
  const strips = (cellsByKey, fill, g) => {
    for (let f = 0; f <= 3; f++) {
      const set = new Set();
      for (const [k, ff] of cellsByKey) if (ff === f) set.add(k);
      if (!set.size) continue;
      const out = new Map(), vk = (u, v) => `${u},${v}`, edge = (a, b) => { const k = vk(...a); (out.get(k) || out.set(k, []).get(k)).push(b) };
      for (const k of set) {
        const u = Math.round(k / 100000), v = k - u * 100000, has = (du, dv) => set.has(key(u + du, v + dv));
        if (!has(0, -1)) edge([u, v], [u + 1, v]);
        if (!has(1, 0)) edge([u + 1, v], [u + 1, v + 1]);
        if (!has(0, 1)) edge([u + 1, v + 1], [u, v + 1]);
        if (!has(-1, 0)) edge([u, v + 1], [u, v]);
      }
      // the outline as relative steps between points rounded to 0.1 px (the steps add up exactly, no drift): a third of the bytes
      let d = '', last = null;
      const r10 = v => Math.round(v * 10), f10 = v => { const s = (v / 10).toFixed(1); return (s.endsWith('.0') ? s.slice(0, -2) : s).replace(/^(-?)0\./, '$1.') };
      const to = (q, move) => { const X = r10(q.x), Y = r10(q.y);
        if (!last) d += `M${f10(X)} ${f10(Y)}`; else { const dx = X - last[0], dy = Y - last[1]; d += `${move ? 'm' : 'l'}${f10(dx)}${dy < 0 ? '' : ' '}${f10(dy)}` }
        last = [X, Y] };
      for (const start of [...out.keys()].sort()) {
        while ((out.get(start) || []).length) {
          const loop = [start.split(',').map(Number)];
          let at = start;
          for (;;) { const nx = out.get(at).pop(); at = vk(...nx); if (at === start) break; loop.push(nx) }
          const pts = loop.filter((p, i) => { const a = loop[(i + loop.length - 1) % loop.length], b = loop[(i + 1) % loop.length];
            return (p[0] - a[0]) * (b[1] - p[1]) !== (p[1] - a[1]) * (b[0] - p[0]) });
          let first = null;
          pts.forEach(([u, v], i) => { const q = pt(u / g, v / g); if (!i) first = [r10(q.x), r10(q.y)]; to(q, !i) }); d += 'z'; last = first;
        }
      }
      c.beginPath(); c.d = d; c.fillStyle = fill(f); c.fill();
    }
  };
  const byKey = list => { const map = new Map(); for (const [v, u0, u1, f] of list) for (let u = u0; u < u1; u++) map.set(key(u, v), f); return map };
  const alpha = (a, f) => +(a * [.25, .5, .78, 1][f]).toFixed(2);
  strips(fine.snow, f => f === 3 ? SNOW : `rgba(242,245,247,${alpha(1, f)})`, m);
  strips(fine.shade, f => f === 3 ? SHADE : `rgba(223,231,236,${alpha(1, f)})`, m);   // snow in the shadows, and the crumb
  if (opts.trodden) strips(byKey(runs.trodden), f => `rgba(244,246,247,${alpha(opts.trodden, f)})`, n);
  // Lamp posts are thinner than the five points of a diamond, so the snow could close over them and leave the lantern hanging
  // in the air: the closed stretches of a post are drawn again over the snow, in the farm's own strokes (scene.js perimeterLantern).
  const shut = (x, y, z) => [-1.3, 0, 1.3].some(dx => { const u = Math.floor((x - z / 36 + dx / 72) * m), v = Math.floor((y - z / 36 - dx / 72) * m); return fine.snow.has(key(u, v)) || fine.shade.has(key(u, v)) });
  // seen: the post's own colour is painted there, so nothing stands in front (under the edge shade the colours differ: ask the boxes)
  const POST = [[101, 116, 95], [160, 165, 128]], seen = (x, y, z) => { const q = [x - z / 36, y - z / 36];
    return V.edge(...q) < 1 ? !hidden(x, y, z) : [-.6, 0, .6].some(dx => { const i = V.ink(q[0] + dx / 72, q[1] - dx / 72); return POST.some(k => Math.hypot(i[0] - k[0], i[1] - k[1], i[2] - k[2]) < 34) }) };
  let posts = 0;
  for (const [x, y] of V.lamps || []) {
    const p = pt(x, y); let from = null;
    for (let z = 2; z <= 41; z++) {
      const on = z <= 40 && shut(x, y, z) && seen(x, y, z);
      if (on && from === null) from = z;
      if (!on && from !== null) {
        const a = Math.max(2, from - 1), b = Math.min(40, z);
        s.line(p.x, p.y - a, p.x, p.y - b, '#65745f', 3); s.line(p.x - 1, p.y - Math.max(4, a), p.x - 1, p.y - Math.min(36, b), '#a0a580', .8);
        from = null; posts++;
      }
    }
  }
  const snowSet = new Set(coarse.keys());
  const snowAt = (x, y) => snowSet.has(key(Math.floor(x * n), Math.floor(y * n)));

  // drifts along the roads: grass tiles beside a road, snow all around, an elongated mound along the road
  let drifts = 0;
  if (opts.drifts) for (let x = -20; x < 70; x++) for (let y = -20; y < 70; y++) {
    if (V.kind(x + .5, y + .5) !== 'grass' || h2(x, y, 9) > opts.drifts) continue;
    const side = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => V.kind(x + .5 + dx, y + .5 + dy) === 'road');
    if (!side) continue;
    const cx = x + .5 - side[0] * .12, cy = y + .5 - side[1] * .12;   // on the grass, a little back from the road
    let ok = true; for (let a = -.3; a <= .3 && ok; a += .15) for (let b = -.3; b <= .3 && ok; b += .15) if (!snowAt(cx + a, cy + b)) ok = false;
    if (!ok) continue;
    // the mound lies along the road: a road along y runs down-left on screen (-26.6°), along x down-right (+26.6°)
    const p = pt(cx, cy), a = (side[0] ? -1 : 1) * Math.atan(.5), w = 11 + h2(x, y, 4) * 7;
    c.save(); c.translate(p.x, p.y); c.transform(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0);
    s.ellipse(1.5, 1.6, w, 4.6, SHADE); s.ellipse(0, 0, w * .92, 4.2, SNOW); s.ellipse(-w * .25, -1.2, w * .45, 1.8, LIGHT);
    c.restore(); drifts++;
  }

  // snow caps on tree crowns, firs and bushes that nothing stands in front of; one path per colour (thousands of trees)
  let caps = 0;
  if (opts.caps) {
    // written as relative steps between whole pixels: thousands of caps, and this is a third shorter
    const shapes = {[SHADE]: '', [SNOW]: ''}, r1 = Math.round, sp = v => v < 0 ? `${v}` : ` ${v}`;
    const blob = (col, x, y, rx, ry) => { rx = r1(rx); ry = r1(ry); const arc = w => `a${rx} ${ry} 0 1 0${sp(w)} 0`; shapes[col] += `M${r1(x) - rx}${sp(r1(y))}${arc(2 * rx)}${arc(-2 * rx)}z` };
    const poly = (col, pts) => { let X, Y; pts.forEach((q, i) => { const x = r1(q.x), y = r1(q.y); shapes[col] += i ? `l${x - X}${sp(y - Y)}` : `M${x}${sp(y)}`; X = x; Y = y }); shapes[col] += 'z' };
    const own = (x, y) => r => x > r[0] && x < r[2] && y > r[1] && y < r[3];
    for (const [x, y, k, pine] of V.trees || []) {
      if (hidden(x, y, 60 * k, own(x, y)) || hidden(x, y, 90 * k, own(x, y))) continue;
      const p = pt(x, y), at = (dx, dy) => ({x: p.x + dx * k, y: p.y + dy * k});   // crown px, scaled like the tree
      if (pine) {   // snow along each tier's hem (the V the farm's fir tiers end in), deeper on the lit side, and on the tip
        for (const [, w, b] of [[-62, 20, -12], [-78, 16, -32], [-92, 12, -50]])
          poly(SNOW, [at(-w, b), at(0, b + 3), at(w * .85, b + .5), at(w * .55, b - 1.6), at(0, b - .2), at(-w * .6, b - 3.6)]);
        poly(SNOW, [at(0, -92), at(-4, -83), at(2.6, -84)]);
      }
      else { const a = at(6, -55), b = at(-5, -60); blob(SHADE, a.x, a.y, 10 * k, 4.4 * k); blob(SNOW, b.x, b.y, 13 * k, 6 * k) }
      caps++;
    }
    for (const [x, y] of V.bushes || []) {
      if (hidden(x, y, 10)) continue;
      const p = pt(x, y); blob(SNOW, p.x - 1, p.y - 11.6, 5, 2.4); blob(SNOW, p.x + 4, p.y - 8.6, 4.4, 2); blob(SNOW, p.x - 5.6, p.y - 7.6, 3.8, 1.8);
      caps++;
    }
    for (const col of [SHADE, SNOW]) { c.beginPath(); c.d = shapes[col]; c.fillStyle = col; c.fill() }
  }
  return {snow: runs.snow.length + runs.shade.length, trodden: runs.trodden.length, drifts, caps, posts};
}
