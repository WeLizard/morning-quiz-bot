// A land of the farm as a map (docs/design/UI_RULES.md §6.1, the owner's decision 2026-12-19: a game world is a map, not a
// menu sheet). The land's painted world is a picture; its live layers — markup in the land's own units — lie over it back to
// front; the movers (a truck, a train) are moved by time; every place a tap opens is a button shaped like its building with
// a name plate over the roof, and a mover is a button too. The map is the village's kind of screen (.village-scene /
// .village-world): it scrolls, it is dragged with the mouse, its night is the farm's night theme. Used by «Заводская слобода»
// (kombinat_view.js) and «Кооператив» (coop_view.js).
//
// spec: {cls, label, W, H, OX, OY (where the land's tile (0, 0) is on the picture, world units), art (the picture's URL),
//   stack (the layer names back to front; a mover's name is a mover), places ({id: {box: [x0, y0, x1, y1, height] in tiles
//   or boxes: [box, ...] for a building of several masses, plate: [x, y, z], name, icon}}), compose(state, t) → {layer: markup, mover: {svg, at: [dx, dy], box, label} | null},
//   plates(state) → {id: {status, hidden, ready, locked}}, movers ({id: place id a tap opens}), onPlace(id), icon(id), now()}
const TW = 36, TH = 18;
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const NS = 'http://www.w3.org/2000/svg';

/** The screen outline of an iso box [x0, y0, x1, y1, h] in the land's units: the six corners of its silhouette. */
export function boxOutline([x0, y0, x1, y1, h], [dx, dy] = [0, 0]) {
  const p = (x, y, z) => [(x + dx - y - dy) * TW, (x + dx + y + dy) * TH - z];
  return [p(x0, y0, h), p(x1, y0, h), p(x1, y0, 0), p(x1, y1, 0), p(x0, y1, 0), p(x0, y1, h)];
}

/** A box's place on the world in percent (left, top, width, height) and its outline as a CSS polygon inside that place. */
export function boxPlace(box, at, {W, H, OX, OY}) {
  const pts = boxOutline(box, at), xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), w = x1 - x0, h = y1 - y0;
  const pc = v => `${v.toFixed(2)}%`;
  return {left: pc((OX + x0) / W * 100), top: pc((OY + y0) / H * 100), width: pc(w / W * 100), height: pc(h / H * 100),
    clip: `polygon(${pts.map(([x, y]) => `${pc((x - x0) / w * 100)} ${pc((y - y0) / h * 100)}`).join(',')})`};
}

/** Where a point of the land (x, y tiles, z up) is on the world, in percent. */
export function pointPlace([x, y, z = 0], {W, H, OX, OY}) {
  return {left: `${((OX + (x - y) * TW) / W * 100).toFixed(2)}%`, top: `${((OY + (x + y) * TH - z) / H * 100).toFixed(2)}%`};
}

export function createLandMap(spec) {
  const {cls, label, W, H, OX, OY, art, stack, places, compose, plates: platesOf, movers = {}, onPlace, icon, now} = spec;
  const view = `${-OX} ${-OY} ${W} ${H}`;
  let world = null, layers = {}, hits = {}, plates = {}, moverHits = {}, state = null, timer = 0;
  const svg = name => { const n = document.createElementNS(NS, 'svg'); n.setAttribute('viewBox', view); n.setAttribute('class', `land-map-layer lm-${name}`); n.setAttribute('aria-hidden', 'true'); return n; };
  function build() {
    world = el('div', `village-world land-map-world ${cls}-world`);
    world.dataset.qwWorld = '';   // the world pans under the HUD (ui_check gaps measures its plates only against each other)
    const img = el('img', 'village-art'); img.src = art; img.alt = label; img.draggable = false; img.decoding = 'async';
    world.append(img);
    for (const name of stack) {
      const n = svg(name);
      if (movers[name] !== undefined) { const g = document.createElementNS(NS, 'g'); n.append(g); n.dataset.mover = name; }
      layers[name] = {node: n, markup: null};
      world.append(n);
    }
    const hitLayer = el('div', 'land-map-hits'), plateLayer = el('div', 'land-map-plates');
    hitLayer.dataset.qwUiIgnore = '';   // the hits are the drawn buildings (a clip-path shape in a larger box), not UI buttons
    for (const [id, p] of Object.entries(places)) {
      hits[id] = [];
      for (const box of p.boxes || (p.box ? [p.box] : [])) {   // a place without a box is its plate alone (a mover stands for it)
        const b = el('button', 'land-map-place'); b.type = 'button'; b.dataset.place = id;
        const q = boxPlace(box, [0, 0], spec);
        Object.assign(b.style, {left: q.left, top: q.top, width: q.width, height: q.height, clipPath: q.clip});
        b.addEventListener('click', () => onPlace(id));
        b.addEventListener('pointerenter', () => plates[id]?.classList.add('is-hot'));
        b.addEventListener('pointerleave', () => plates[id]?.classList.remove('is-hot'));
        hitLayer.append(b); hits[id].push(b);
      }
      const plate = el('button', 'lands-plate land-map-plate'); plate.type = 'button'; plate.dataset.place = id;
      const text = el('span', 'lands-plate-text'); text.append(el('b', null, p.name), el('small'));
      plate.append(icon(p.icon), text, el('i', 'lands-plate-badge'));
      Object.assign(plate.style, pointPlace(p.plate, spec));
      plate.addEventListener('click', () => onPlace(id));
      plateLayer.append(plate); plates[id] = plate;
    }
    for (const [name, place] of Object.entries(movers)) {
      const b = el('button', 'land-map-place land-map-mover'); b.type = 'button'; b.dataset.mover = name; b.hidden = true;
      b.addEventListener('click', () => onPlace(place));
      hitLayer.append(b); moverHits[name] = b;
    }
    world.append(hitLayer, plateLayer);
    return world;
  }
  function paint() {
    if (!state || !world) return;
    const out = compose(state, now());
    for (const name of stack) {
      const L = layers[name], v = out[name];
      if (movers[name] !== undefined) {
        const g = L.node.firstChild, b = moverHits[name];
        if (!v) { L.node.style.display = 'none'; b.hidden = true; continue; }
        L.node.style.display = '';
        if (L.markup !== v.svg) { g.innerHTML = v.svg; L.markup = v.svg; }
        const [dx, dy] = v.at, sx = (dx - dy) * TW, sy = (dx + dy) * TH;
        g.setAttribute('transform', `translate(${sx.toFixed(1)} ${sy.toFixed(1)})`);
        const q = boxPlace(v.box, v.at, spec);
        Object.assign(b.style, {left: q.left, top: q.top, width: q.width, height: q.height, clipPath: q.clip});
        b.hidden = false; b.setAttribute('aria-label', v.label);
        continue;
      }
      if (L.markup !== (v || '')) { L.node.innerHTML = v || ''; L.markup = v || ''; }
    }
  }
  function sync(next) {
    state = next;
    if (!world) return;
    const info = platesOf(next);
    for (const [id, plate] of Object.entries(plates)) {
      const p = info[id] || {hidden: true};
      plate.hidden = !!p.hidden; for (const b of hits[id]) b.hidden = !!p.hidden;
      plate.classList.toggle('is-locked', !!p.locked);
      plate.dataset.ready = String(!!p.ready);
      plate.querySelector('small').textContent = p.status || '';
      plate.querySelector('.lands-plate-badge').textContent = p.badge || '';
      const name = places[id].name, text = `${name}${p.status ? `: ${p.status}` : ''}`;
      plate.setAttribute('aria-label', text); for (const b of hits[id]) b.setAttribute('aria-label', text);
      plate.setAttribute('aria-pressed', String(next.selected === id));
    }
    paint();
  }
  // the movers creep along the line and the road: re-placed every second while the map is on screen
  function setActive(on) {
    if (on && !timer && typeof setInterval === 'function') timer = setInterval(paint, 1000);
    if (!on && timer) { clearInterval(timer); timer = 0; }
  }
  return {build, sync, setActive, get world() { return world; }};
}
