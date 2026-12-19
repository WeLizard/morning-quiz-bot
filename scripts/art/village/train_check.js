// The train at the halt «Деревня» as the game shows it, checked against the picture (preview_village_train.py).
// The game lays the train (village-rail.svg #vr-train) over the painted village and the platform (#vr-front) over the train
// (app.js villageRail). The reference is village.js painting the train into the picture with everything else, by depth
// (opts.trainAt): where the two differ, something of the village stands in front of the line and the game draws the train over it.
import {render as village} from './village.js';

const S = 4 / 3;   // world units (2400x1800) -> canvas px (3200x2400)

const load = svg => new Promise((ok, fail) => {
  const img = new Image(), url = URL.createObjectURL(new Blob([svg], {type: 'image/svg+xml'}));
  img.onload = () => { URL.revokeObjectURL(url); ok(img) }; img.onerror = fail; img.src = url;
});
const symbol = (sprite, id, color = '#000') => {   // a <symbol> of the sprite as a standalone SVG drawn at canvas scale; color —
  // what currentColor is there (the load of the order's wagon: the page sets it on the layer)
  const m = new RegExp(`<symbol id="${id}" viewBox="([^"]+)">([\\s\\S]*?)</symbol>`).exec(sprite), [x, y, w, h] = m[1].split(' ').map(Number);
  return load(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${m[1]}" width="${w * S}" height="${h * S}"><g color="${color}">${m[2]}</g></svg>`).then(img => ({img, x, y, w, h}));
};
const png = c => c.toDataURL('image/png');
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c };

export async function render(args) {
  const base = await village({...args.base, check: true}), R = base.meta.rail;
  const bg = new Image(); bg.src = base.world; await bg.decode();
  // args.order {cargo, col}: the longer train with the flat wagon of the player's order (vr-train-<cargo>)
  const order = args.order || null, train = await symbol(R.svg, order ? `vr-train-${order.cargo}` : 'vr-train', order?.col), front = await symbol(R.svg, 'vr-front');
  const per = [R.away[0] / Math.hypot(...R.away), R.away[1] / Math.hypot(...R.away)], tile = Math.hypot(35.1, 17.55);
  const [cx, cy, cw, ch] = R.clip, band = 1800 - R.fade, out = [];
  for (const d of args.at) {
    const ref = await village({...args.base, check: true, trainAt: d, trainOrder: order});
    const refImg = new Image(); refImg.src = ref.world; await refImg.decode();
    // the game: the picture, the train in its box (cut at the world's edge, faded out in the edge shade), the platform over it
    const g = canvas(3200, 2400), c = g.getContext('2d');
    c.drawImage(bg, 0, 0);
    const t = canvas(3200, 2400), tc = t.getContext('2d');
    tc.drawImage(train.img, (train.x + per[0] * tile * d) * S, (train.y + per[1] * tile * d) * S);
    // the mask (style.css .village-rail): opaque in the box, fading in the edge band; destination-in clears everything it
    // does not cover, so it is drawn once, whole
    const m = canvas(3200, 2400), mc = m.getContext('2d'), grad = mc.createLinearGradient(0, 2400, 0, band * S);
    grad.addColorStop(0, 'rgba(0,0,0,.4)'); grad.addColorStop(.45, 'rgba(0,0,0,.8)'); grad.addColorStop(1, '#000');
    mc.fillStyle = '#000'; mc.fillRect(cx * S, cy * S, cw * S, (band - cy) * S); mc.fillStyle = grad; mc.fillRect(cx * S, band * S, cw * S, R.fade * S);
    tc.globalCompositeOperation = 'destination-in'; tc.drawImage(m, 0, 0);
    c.drawImage(t, 0, 0);
    c.drawImage(front.img, front.x * S, front.y * S);
    // compare around the train there and the platform: pixels that differ by more than antialiasing, above the edge band (the
    // picture's edge shade is painted there, the game fades the train out with a mask instead)
    const tx = train.x + per[0] * tile * d, ty = train.y + per[1] * tile * d;
    const X0 = Math.max(0, Math.floor(Math.min(tx, front.x) * S) - 60), Y0 = Math.max(0, Math.floor(Math.min(ty, front.y) * S) - 60);
    const X1 = Math.min(3200, Math.ceil(Math.max(tx + train.w, front.x + front.w) * S) + 60), Y1 = Math.min(2400, Math.ceil(Math.max(ty + train.h, front.y + front.h) * S) + 60);
    const w = X1 - X0, h = Y1 - Y0, crop = src => { const k = canvas(w, h); k.getContext('2d').drawImage(src, X0, Y0, w, h, 0, 0, w, h); return k };
    const gk = crop(g), rk = crop(refImg), A = gk.getContext('2d').getImageData(0, 0, w, h).data, B = rk.getContext('2d').getImageData(0, 0, w, h).data;
    const dk = crop(g), dc = dk.getContext('2d'); dc.fillStyle = 'rgba(255,0,200,.9)';
    let n = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < Math.min(h, band * S - Y0); y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, e = Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]);
      if (e > 60) { n++; dc.fillRect(x, y, 1, 1); x0 = Math.min(x0, x + X0); y0 = Math.min(y0, y + Y0); x1 = Math.max(x1, x + X0); y1 = Math.max(y1, y + Y0) }
    }
    out.push({d, differing: n, box: n ? [x0, y0, x1, y1] : null, crop: [X0, Y0, X1, Y1], game: png(gk), reference: png(rk), diff: png(dk)});
  }
  return {rail: Object.fromEntries(Object.entries(R).filter(([k]) => k !== 'svg')), problems: base.meta.problems || [], shots: out};
}
