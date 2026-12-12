// «Дальние земли» map (docs/tasks/FARM_DYEWORKS_AND_ENDGAME.md §4а.9, part 1): the «Экспедиции» screen as a living map.
// The art is far-lands.svg, painted by scripts/art/village/far_lands.js with the farm's own drawing code; everything that moves
// or changes with the game is a small layer placed from far_lands_manifest.js (world units of the 2400x1800 viewBox):
// - a name plate per land (a button: opens the land's sheet), fog over the lands above the player's level;
// - a cart on the road for every expedition and land work under way, placed by the trip's time (a button: opens its land);
// - chimney smoke, the windmill's sails, gulls over the sea, clouds, the fog breathing;
// - at night the village's tint, lit windows, a flickering campfire and the lighthouse beam.
// Motion is CSS only (transform/opacity) and off for reduced motion, as in the village.
import {FAR_LANDS} from './far_lands_manifest.js?v=20261212-lands2';

export {FAR_LANDS};
export const LAND_ICONS = {flood_meadows: 'woad', steppe_kurgan: 'madder_root', stone_quarry: 'alum', south_caravan: 'saffron_stigma',
  sea_coast: 'herring', mountain_pasture: 'yak_milk', north_taiga: 'cedar_nuts', old_observatory: 'star_sheet'};
const W = 2400, H = 1800;

/** The land of a route: an expedition is its own land, a land work names its expedition. */
export function landOf(route) { return route?.kind === 'land' ? route.land : route?.id; }

/** Where a trip's cart is: out along the road, a stay at the land, back home. d is the share of the road (0 = village,
 * 1 = the land). An expedition spends 40 % of its time going, 20 % there and 40 % coming back; a land work 15 / 70 / 15 %.
 * A trip whose time is up waits just outside the village to be unloaded. */
export function cartLeg(kind, started, ready, t) {
  if (t >= ready) return {d: .06, leg: 'home'};
  const p = Math.min(1, Math.max(0, (t - started) / Math.max(1, ready - started)));
  const [out, stay] = kind === 'land' ? [.15, .7] : [.4, .2];
  if (p < out) return {d: p / out, leg: 'out'};
  if (p < out + stay) return {d: 1, leg: 'stay'};
  return {d: 1 - (p - out - stay) / (1 - out - stay), leg: 'back'};
}

/** A point at share d of a polyline and the direction of the road there (from the village to the land). */
export function pathAt(pts, d) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = cum[cum.length - 1], at = Math.min(L, Math.max(0, d * L));
  let i = 1; while (i < pts.length - 1 && cum[i] < at) i++;
  const a = pts[i - 1], b = pts[i], k = (at - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
  return {x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, dx: b[0] - a[0], dy: b[1] - a[1]};
}

/** The cart's place and look: which sprite (down/up the screen), mirrored for leftwards, moving or standing. */
export function cartPlace(pts, kind, started, ready, t) {
  const {d, leg} = cartLeg(kind, started, ready, t), q = pathAt(pts, d);
  const back = leg === 'back' || leg === 'home', dx = back ? -q.dx : q.dx, dy = back ? -q.dy : q.dy;
  return {x: q.x, y: q.y, leg, view: dy > 0 ? 'down' : 'up', flip: dx < 0, moving: leg === 'out' || leg === 'back'};
}

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const at = (n, x, y) => { n.style.left = `${(x / W * 100).toFixed(3)}%`; n.style.top = `${(y / H * 100).toFixed(3)}%`; return n; };

/** The map: build(world) once, then sync(state) on every game update. icon(id) is the farm's item icon. */
export function createFarLands({icon, onLand, onCart, now}) {
  let world = null, fog = {}, lights = {}, plates = {}, carts = new Map(), state = null, timer = 0;
  function build() {
    world = el('div', 'village-world lands-world');
    const art = el('img', 'village-art'); art.src = '/app/farm/assets/far-lands.svg'; art.draggable = false; art.decoding = 'async';
    art.alt = 'Карта Дальних земель: внизу деревня, от неё дороги к заливным лугам, степному кургану, каменному карьеру, южному каравану, морскому побережью с маяком, горному пастбищу, северной тайге и старой обсерватории';
    const fx = el('div', 'village-fx lands-fx'); fx.setAttribute('aria-hidden', 'true');
    FAR_LANDS.smoke.forEach(([x, y], i) => { const s = at(el('i', 'vfx-smoke va'), x, y); s.style.setProperty('--d', `${(i * 1.9) % 5.5}s`); fx.append(s); });
    for (const [x, y] of FAR_LANDS.sails) { const s = at(el('i', 'vfx-sails lands-sails va'), x, y); for (let i = 0; i < 4; i++) s.append(el('b')); fx.append(s); }
    FAR_LANDS.gulls.forEach(([x, y], i) => { const g = at(el('i', 'lands-gull va'), x, y); g.style.setProperty('--d', `${-i * 3.7}s`); g.style.setProperty('--r', `${i % 2 ? -1 : 1}`); fx.append(g); });
    [[260, 0, 300], [820, -130, 340], [1380, -220, 280]].forEach(([y, d, t]) => { const c = at(el('i', 'vfx-cloud va'), 0, y); c.style.setProperty('--d', `${d}s`); c.style.setProperty('--t', `${t}s`); fx.append(c); });
    const fogLayer = el('div', 'lands-fog'); fogLayer.setAttribute('aria-hidden', 'true'); fogLayer.innerHTML = FAR_LANDS.fog;
    for (const id of Object.keys(FAR_LANDS.lands)) fog[id] = fogLayer.querySelector(`#fog-${id}`);
    const night = el('div', 'village-night lands-night'); night.setAttribute('aria-hidden', 'true'); night.append(el('i', 'vn-tint'));
    for (const [x, y, kind, land] of FAR_LANDS.lights) {
      const lit = kind === 'beacon' ? [at(el('i', 'lands-beam'), x, y), at(el('i', 'vn-light lands-beacon'), x, y)] : [at(el('i', `vn-light ${kind === 'fire' ? 'lands-fire va' : 'vn-r'}`), x, y)];
      if (kind === 'beacon') lit[0].append(el('b'));
      for (const n of lit) { if (land) (lights[land] ||= []).push(n); night.append(n); }
    }
    const cartLayer = el('div', 'lands-carts');
    // the sprite's size and its wheel point come with the art (far_lands_manifest.js)
    const cart = FAR_LANDS.cart;
    for (const [k, v] of Object.entries({'--cw': `${(cart.width / W * 100).toFixed(3)}%`, '--ca': `${cart.width} / ${cart.height}`,
      // A tap target never shrinks below 44 px tall (UI_RULES): on a narrow phone the world is small, the cart grows a little.
      '--cmin': `${(44 * cart.width / cart.height).toFixed(1)}px`,
      '--cx': `${(-cart.anchor[0] * 100).toFixed(2)}%`, '--cy': `${(-cart.anchor[1] * 100).toFixed(2)}%`})) cartLayer.style.setProperty(k, v);
    const plateLayer = el('div', 'lands-plates');
    for (const [id, land] of Object.entries(FAR_LANDS.lands)) {
      const b = el('button', 'lands-plate'); b.type = 'button'; b.dataset.land = id;
      const text = el('span', 'lands-plate-text'); text.append(el('b', null, land.name), el('small'));
      b.append(icon(LAND_ICONS[id]), text, el('i', 'lands-plate-badge'));
      b.addEventListener('click', () => onLand(id));
      plateLayer.append(at(b, ...land.plate)); plates[id] = b;
    }
    world.append(art, fx, fogLayer, cartLayer, night, plateLayer);   // carts take the night tint like the art; plates stay readable
    return world;
  }
  function placeCarts() {
    if (!state || !world) return;
    const t = now(), layer = world.querySelector('.lands-carts'), seen = new Set();
    const home = {};
    for (const trip of state.trips) {
      const pts = FAR_LANDS.paths[trip.land]; if (!pts) continue;
      seen.add(trip.id);
      let b = carts.get(trip.id);
      if (!b) {
        b = el('button', 'lands-cart'); b.type = 'button'; b.dataset.trip = trip.id;
        const sprite = el('span', 'lands-cart-sprite'); sprite.setAttribute('aria-hidden', 'true');
        for (const v of ['down', 'up']) { const s = el('span', `lands-cart-${v}`); s.innerHTML = FAR_LANDS.cart[v]; sprite.append(s); }
        b.append(sprite, el('i', 'lands-cart-badge', '✓'));
        b.addEventListener('click', () => onCart(b.dataset.land, b.dataset.trip));
        layer.append(b); carts.set(trip.id, b);
      }
      const c = cartPlace(pts, trip.kind, trip.started, trip.ready, t);
      // carts waiting at the same spot stand side by side
      const key = `${c.leg}:${trip.land}:${c.leg === 'stay' || c.leg === 'home' ? 1 : Math.round(c.x / 30)}`, n = home[key] = (home[key] || 0) + 1;
      at(b, c.x + (n - 1) * 46, c.y + (n - 1) * 10);
      b.dataset.land = trip.land; b.dataset.view = c.view; b.dataset.flip = String(c.flip); b.dataset.leg = c.leg;
      b.classList.toggle('is-moving', c.moving);
      b.setAttribute('aria-label', trip.label);
    }
    for (const [id, b] of carts) if (!seen.has(id)) { b.remove(); carts.delete(id); }
  }
  function sync(next) {
    state = next;
    if (!world) return;
    for (const [id, land] of Object.entries(next.lands)) {
      if (fog[id]) fog[id].style.display = land.open ? 'none' : '';
      for (const n of lights[id] || []) n.hidden = !land.open;     // no window shines through the fog
      const b = plates[id]; if (!b) continue;
      b.classList.toggle('is-locked', !land.open);
      b.dataset.ready = String(!!land.ready);
      b.setAttribute('aria-pressed', String(next.selected === id));
      b.querySelector('small').textContent = land.status;
      b.querySelector('.lands-plate-badge').textContent = land.ready ? 'Готово' : '';
      b.setAttribute('aria-label', `${FAR_LANDS.lands[id].name}: ${land.status}${land.ready ? ', обоз вернулся' : ''}`);
    }
    placeCarts();
  }
  // carts creep along their roads: re-placed every few seconds while the map is on screen (a CSS transition glides between)
  function setActive(on) {
    if (on && !timer && typeof setInterval === 'function') timer = setInterval(placeCarts, 4000);
    if (!on && timer) { clearInterval(timer); timer = 0; }
  }
  return {build, sync, setActive, get world() { return world; }};
}
