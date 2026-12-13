// Catalogue icons of the farm crew (icons.svg helper_*), recorded as SVG from the same figures the farm draws
// (crew_art.js crewFigure, feather_shop_art.js dogFigure for Пёс Дружок): the figure at rest as a bust in 48×48.
// Run by preview_crew.py --icons (preview of the current and new icons) and --icons --install (writes icons.svg).
import {FarmScene} from '/static/scene.js';
import {SvgCtx} from './svg_ctx.js';
import {crewFigure} from '/static/crew_art.js';
import {dogFigure} from '/static/feather_shop_art.js';

// icon id -> what draws it; helper_lumberjack stays the approved bust from the lumberjack build
export const ICONS = {
  helper_rabbit: 'rabbit_gardener', helper_mole: 'mole_gardener', helper_raccoon: 'raccoon', helper_dog: 'shepherd',
  helper_hedgehog: 'hedgehog', helper_squirrel: 'squirrel', helper_fox: 'fox_picker', helper_hamster: 'hamster_reaper',
  helper_cat: 'cat_keeper', helper_beaver: 'beaver_artisan', helper_badger: 'badger_artisan', helper_watchdog: 'watchdog',
};

function record(id, crew) {
  const c = new SvgCtx(id.replace('helper_', 'hc')), s = Object.create(FarmScene.prototype);
  Object.assign(s, {c, time: 0, motion: false, inStatic: true, shadowLevel: 0});
  if (crew === 'watchdog') dogFigure(s); else crewFigure(s, crew, false);
  return c.svg();
}

// A bust like the earlier icons: from just above the figure's top (ears, hat; at most 40 units up) down to the chest,
// centred on the head; the symbol's viewport clips the rest. The top is measured by the browser.
function fit(inner) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), g = document.createElementNS(ns, 'g');
  svg.setAttribute('width', '400'); svg.setAttribute('height', '400'); g.innerHTML = inner; svg.append(g); document.body.append(svg);
  const b = g.getBBox(); svg.remove();
  const top = Math.min(-33, Math.max(-40, b.y - 1)), side = -7 - top, x = -side / 2, k = 48 / side;
  return `<g transform="matrix(${+k.toFixed(4)} 0 0 ${+k.toFixed(4)} ${+(-x * k).toFixed(2)} ${+(-top * k).toFixed(2)})">${inner}</g>`;
}

async function draw(c, svgText, x, y, size) {
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText);
  await img.decode();
  c.drawImage(img, x, y, size, size);
}
const standalone = (inner, vb = '0 0 48 48') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${inner}</svg>`;

export async function render() {
  const symbols = {};
  for (const [id, crew] of Object.entries(ICONS)) symbols[id] = `<symbol id="${id}" viewBox="0 0 48 48">${fit(record(id, crew))}</symbol>`;
  // preview: the current icon over the new one, at the catalogue size (44 px) and doubled, on the card colour
  const old = await (await fetch('/static/icons.svg')).text(), ids = Object.keys(ICONS), cw = 120, S = 2;
  const cv = document.createElement('canvas'); cv.width = ids.length * cw * S; cv.height = 300 * S;
  const c = cv.getContext('2d'); c.scale(S, S);
  c.fillStyle = '#fbf6ea'; c.fillRect(0, 0, ids.length * cw, 300);
  c.fillStyle = '#3b3a36'; c.font = '11px system-ui,sans-serif';
  c.fillText('сейчас', 4, 14); c.fillText('новые, 44 px и 88 px', 4, 84);
  for (const [i, id] of ids.entries()) {
    const m = new RegExp(`<symbol id="${id}" viewBox="([^"]+)">([\\s\\S]*?)</symbol>`).exec(old);
    if (m) await draw(c, standalone(m[2], m[1]), i * cw + 38, 22, 44);
    const inner = symbols[id].replace(/^<symbol[^>]*>|<\/symbol>$/g, '');
    await draw(c, standalone(inner), i * cw + 38, 92, 44);
    await draw(c, standalone(inner), i * cw + 16, 150, 88);
    c.fillStyle = '#3b3a36'; c.fillText(id.replace('helper_', ''), i * cw + 8, 290);
  }
  return {symbols, preview: cv.toDataURL('image/png')};
}
