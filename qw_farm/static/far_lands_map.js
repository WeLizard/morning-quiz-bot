// «Дальние земли» map (docs/tasks/FARM_DYEWORKS_AND_ENDGAME.md §4а.9, part 1): the «Экспедиции» screen as a living map.
// The art is far-lands.svg, painted by scripts/art/village/far_lands.js with the farm's own drawing code; everything that moves
// or changes with the game is a small layer placed from far_lands_manifest.js (world units of the 2400x1800 viewBox):
// - a name plate per land (a button: opens the land's sheet), fog over the lands above the player's level;
// - a cart on the road for every expedition and land work under way, placed by the trip's time (a button: opens its land);
// - chimney smoke, the windmill's sails, gulls over the sea, clouds, the fog breathing;
// - at night the village's tint, lit windows, a flickering campfire and the lighthouse beam;
// - part 2-3: the player's camp on every land (frame, then built), the land's resident beside it once met, the «Большой тракт»
//   site south of the village by stage and, when it is open, the paved map far-lands-tract.svg.
// Motion is CSS only (transform/opacity) and off for reduced motion, as in the village.
import {FAR_LANDS} from './far_lands_manifest.js?v=20261223-post';
import {writeBoard} from './name_board.js';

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
const ART = {plain: '/app/farm/assets/far-lands.svg?v=20261218-bridges', paved: '/app/farm/assets/far-lands-tract.svg?v=20261218-bridges'};
const at = (n, x, y) => { n.style.left = `${(x / W * 100).toFixed(3)}%`; n.style.top = `${(y / H * 100).toFixed(3)}%`; return n; };

/** The map: build(world) once, then sync(state) on every game update. icon(id) is the farm's item icon. */
/** A live sprite's size and ground point as CSS variables of its layer (world units of far_lands_manifest.js). */
function spriteVars(n, s, pre) {
  for (const [k, v] of Object.entries({w: `${(s.width / W * 100).toFixed(3)}%`, a: `${s.width} / ${s.height}`,
    x: `${(-s.anchor[0] * 100).toFixed(2)}%`, y: `${(-s.anchor[1] * 100).toFixed(2)}%`})) n.style.setProperty(`--${pre}${k}`, v);
}

/** The camp's picture: none before the first stage, the frame after it, the built camp after the second. */
export const campArt = camp => camp >= 2 ? 'built' : camp >= 1 ? 'frame' : '';
/** The tract site's sprite: none while the project is not open, the stage being built (0..2), 3 when the road is done. */
export function tractStage(p) {
  if (!p || p.status === 'soon') return -1;
  return p.status === 'done' ? 3 : Math.min(2, Math.max(0, Number(p.stage) || 0));
}

export function createFarLands({icon, onLand, onCart, onTract, now}) {
  let world = null, art = null, fog = {}, lights = {}, plates = {}, camps = {}, guides = {}, fests = {}, festLights = {}, tract = null, tractPlate = null,
    carts = new Map(), state = null, timer = 0;
  function build() {
    world = el('div', 'village-world lands-world');
    art = el('img', 'village-art'); art.src = ART.plain; art.draggable = false; art.decoding = 'async';
    art.alt = 'Карта Дальних земель: внизу деревня, от неё дороги к заливным лугам, степному кургану, каменному карьеру, южному каравану, морскому побережью с маяком, горному пастбищу, северной тайге и старой обсерватории';
    const fx = el('div', 'village-fx lands-fx'); fx.setAttribute('aria-hidden', 'true');
    FAR_LANDS.smoke.forEach(([x, y], i) => { const s = at(el('i', 'vfx-smoke va'), x, y); s.style.setProperty('--d', `${(i * 1.9) % 5.5}s`); fx.append(s); });
    for (const [x, y] of FAR_LANDS.sails) { const s = at(el('i', 'vfx-sails lands-sails va'), x, y); for (let i = 0; i < 4; i++) s.append(el('b')); fx.append(s); }
    FAR_LANDS.gulls.forEach(([x, y], i) => { const g = at(el('i', 'lands-gull va'), x, y); g.style.setProperty('--d', `${-i * 3.7}s`); g.style.setProperty('--r', `${i % 2 ? -1 : 1}`); fx.append(g); });
    [[260, 0, 300], [820, -130, 340], [1380, -220, 280]].forEach(([y, d, t]) => { const c = at(el('i', 'vfx-cloud va'), 0, y); c.style.setProperty('--d', `${d}s`); c.style.setProperty('--t', `${t}s`); fx.append(c); });
    const fogLayer = el('div', 'lands-fog'); fogLayer.setAttribute('aria-hidden', 'true'); fogLayer.innerHTML = FAR_LANDS.fog;
    for (const id of [...Object.keys(FAR_LANDS.lands), 'beyond']) fog[id] = fogLayer.querySelector(`#fog-${id}`);
    const night = el('div', 'village-night lands-night'); night.setAttribute('aria-hidden', 'true'); night.append(el('i', 'vn-tint'));
    for (const [x, y, kind, land] of FAR_LANDS.lights) {
      const lit = kind === 'beacon' ? [at(el('i', 'lands-beam'), x, y), at(el('i', 'vn-light lands-beacon'), x, y)] : [at(el('i', `vn-light ${kind === 'fire' ? 'lands-fire va' : kind === 'star' ? 'lands-star' : 'vn-r'}`), x, y)];
      if (kind === 'beacon') lit[0].append(el('b'));
      for (const n of lit) { if (land) (lights[land] ||= []).push(n); night.append(n); }
    }
    // camps, residents and the tract site stand on the ground: they take the night tint, only the tract's plate is a button
    const ground = el('div', 'lands-ground'); ground.setAttribute('aria-hidden', 'true');
    spriteVars(ground, FAR_LANDS.camps, 'k'); spriteVars(ground, FAR_LANDS.tract, 't'); spriteVars(ground, FAR_LANDS.guides, 'g');
    for (const [id, c] of Object.entries(FAR_LANDS.camps.sites)) {
      const n = at(el('i', 'lands-camp'), ...c.at); n.hidden = true; n.dataset.land = id; ground.append(n); camps[id] = n;
      const g = at(el('i', 'lands-guide'), c.at[0] + FAR_LANDS.camps.width * .5, c.at[1] + 6); g.hidden = true;
      g.innerHTML = FAR_LANDS.guides.figures[id] || ''; g.style.setProperty('--d', `${-(Object.keys(guides).length * 1.3) % 4}s`);
      ground.append(g); guides[id] = g;
    }
    // the festival dressing of a land (part 5 «События земель»): in front of its camp while the land's festival goes
    if (FAR_LANDS.fests) {
      spriteVars(ground, FAR_LANDS.fests, 'f');
      for (const [id, f] of Object.entries(FAR_LANDS.fests.sites)) {
        const n = at(el('i', 'lands-fest'), ...f.at); n.hidden = true; n.dataset.land = id; n.innerHTML = f.svg; ground.append(n); fests[id] = n;
        festLights[id] = (f.lights || []).map(([x, y, kind]) => { const l = at(el('i', `vn-light ${kind === 'fire' ? 'lands-fire va' : 'vn-r'}`), x, y); l.hidden = true; night.append(l); return l; });
      }
    }
    tract = at(el('i', 'lands-tract'), ...FAR_LANDS.tract.at); tract.hidden = true; ground.append(tract);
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
    tractPlate = el('button', 'lands-plate lands-tract-plate'); tractPlate.type = 'button'; tractPlate.hidden = true; tractPlate.dataset.land = 'road';
    const tt = el('span', 'lands-plate-text'); tt.append(el('b', null, 'Большой тракт'), el('small'));
    tractPlate.append(icon('wood'), tt); tractPlate.addEventListener('click', () => onTract?.());
    plateLayer.append(at(tractPlate, FAR_LANDS.tract.at[0] + FAR_LANDS.tract.width * .3, FAR_LANDS.tract.at[1] - FAR_LANDS.tract.height * .6));   // up right of the post: the village's windmill is below it, the kurgan's plate lower right
    world.append(art, fx, fogLayer, ground, cartLayer, night, plateLayer);   // carts take the night tint like the art; plates stay readable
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
      b.dataset.story = String(!land.ready && !!land.story);     // «Карта звездочёта»: the resident has a new chapter
      b.dataset.fest = String(!land.ready && !land.story && !!land.festTask);   // «События земель»: the festival's chain waits
      b.querySelector('.lands-plate-badge').textContent = land.ready ? 'Готово' : land.story ? 'Глава' : land.festTask ? 'Праздник' : '';
      b.setAttribute('aria-label', `${FAR_LANDS.lands[id].name}: ${land.status}${land.ready ? ', обоз вернулся' : ''}${land.story ? ', новая глава' : ''}${land.fest ? ', праздник' : ''}`);
      if (fests[id]) fests[id].hidden = !(land.open && land.fest);
      for (const n of festLights[id] || []) n.hidden = !(land.open && land.fest);   // the bonfire and lanterns burn with it
    }
    if (fog.beyond) fog.beyond.style.display = next.beyond ? 'none' : '';   // the finale: the trail beyond the pass shows
    for (const n of lights.beyond || []) n.hidden = !next.beyond;
    const paved = next.road?.stage === 3, src = paved ? ART.paved : ART.plain;
    if (!art.src.endsWith(src)) art.src = src;
    for (const [id, n] of Object.entries(camps)) {
      const g = next.guides?.[id], kind = g && next.lands[id]?.open ? campArt(g.camp) : '';
      if (n.dataset.kind !== kind) { n.dataset.kind = kind; n.innerHTML = kind ? FAR_LANDS.camps.sites[id][kind] : ''; }
      n.hidden = !kind;
      guides[id].hidden = !(g && next.lands[id]?.open);
    }
    const st = next.road ? next.road.stage : -1;
    // open, the verst post carries a plank with the name of a farm that built the most of the road, if there is one
    const named = st === 3 ? next.road.name || '' : '', art_ = named ? 'named' : String(st);
    if (tract.dataset.stage !== art_) { tract.dataset.stage = art_; tract.innerHTML = named ? FAR_LANDS.tract.named : st >= 0 ? FAR_LANDS.tract.stages[st] : ''; }
    if (named) writeBoard(tract.querySelector('svg'), FAR_LANDS.tract.name, named);
    tract.hidden = st < 0; tractPlate.hidden = st < 0;
    if (st >= 0) {
      tractPlate.querySelector('small').textContent = next.road.status;
      tractPlate.setAttribute('aria-label', `Большой тракт: ${next.road.status}`);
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
