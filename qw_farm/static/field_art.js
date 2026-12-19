/* Field art shared by the live field screen (field_overlay.js) and its preview sheet (scripts/art/village/machines_sheet.js):
 * the day/night palette, the four machines with their implements, the grain truck and the tanker.
 * Pure canvas drawing: no DOM, no game state — every caller passes the palette, the implement width and the theme. */
export const TAU = Math.PI * 2;
export const rgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
};
export const rrect = (g, x, y, w, h, r) => {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, rr);
  else {
    g.moveTo(x + rr, y);
    g.arcTo(x + w, y, x + w, y + h, rr);
    g.arcTo(x + w, y + h, x, y + h, rr);
    g.arcTo(x, y + h, x, y, rr);
    g.arcTo(x, y, x + w, y, rr);
    g.closePath();
  }
};

export const PALETTE = {
  day: {
    stage: '#c9d6b8', stage2: '#dbe5cd', stageTuft: '#a9c093', stageFlower: '#f6f0df',
    soil: '#b39572', soilAlt: '#ab8c69', soilLight: '#c0a27c', furrow: '#9a7d5c', seam: 'rgba(154,125,92,.34)',
    wild: '#9fbc83', wildAlt: '#94b37a', wildTuft: '#7ea05b', wildFlower: '#f6f0df',
    weed: '#6f9f5a', weedLight: '#8fb86a',
    ripe: '#d8bf6a', ripeAlt: '#cdb35f', ripeLight: '#ecd88a', ripeStalk: '#a98a3f', stubble: '#cdbd91',
    rockTile: '#a99c83', rock: '#9c9e8e', rockLight: '#cfd1c0', rockDark: '#7d806e', rockMoss: '#86ad70',
    lane: 'rgba(246,239,210,.32)', laneLine: 'rgba(246,239,210,.8)', path: '#a88a66',
    machine: { cultivate: '#b9724f', sow: '#86a97c', harvest: '#d6b66a', spray: '#6f9a8f' },
    crop: '#9fbe82', cropAlt: '#a3c27a', sprayed: '#76945f', sprayedAlt: '#7c9b68', sprayDew: '#8db5b1',
    machineDark: '#5b6658', steel: '#818775', cream: '#e0dfbd', glass: '#8db5b1', hub: '#d6d1ab', beacon: '#e8a33a',
    dust: '#d6c19c', shadow: 'rgba(87,105,91,.22)', headlight: '#ffe5a1', glow: 'rgba(255,213,128,.22)',
    road: '#dbd3ae', roadLine: '#c5ba93', roadEdge: '#b8a885', truck: '#e7cd82', truckDark: '#7c6a4d', grain: '#d8bf6a',
    barnRoof: '#b9724f', barnRoofLight: '#c98a63', barnRoofDark: '#9e5f40', barnWall: '#efe3c4', barnTrim: '#f6f0df',
    silo: '#c9bea2', siloRoof: '#7c9d83', fenceRail: '#b79f72', fencePost: '#8a6c4c',
    tree1: '#7ea05b', tree2: '#8fae7a', tree3: '#a3c27a', treeTrunk: '#a98763', fruit: '#d5735f',
    hay: '#e0c97c', hayDark: '#c9a86a', hayLight: '#f0dda0',
    signPost: '#8a6c4c', signFace: '#f2e5b7', signInk: '#4f5f4e',
    blocked: '#b9724f', hatch: 'rgba(120,106,84,.36)'
  },
  night: {
    stage: '#22352a', stage2: '#2a3d2f', stageTuft: '#3f5b45', stageFlower: '#d8c98f',
    soil: '#6f5a44', soilAlt: '#66523d', soilLight: '#7d664d', furrow: '#4a3828', seam: 'rgba(30,22,15,.4)',
    wild: '#4b6540', wildAlt: '#435c3a', wildTuft: '#7fa06b', wildFlower: '#d8c98f',
    weed: '#8fb07a', weedLight: '#a9c794',
    ripe: '#b99a55', ripeAlt: '#ad8f4f', ripeLight: '#d8bd78', ripeStalk: '#8a6f38', stubble: '#7a6e52',
    rockTile: '#5d5a4c', rock: '#7f8275', rockLight: '#a9ab9a', rockDark: '#5d6055', rockMoss: '#6f9a5a',
    lane: 'rgba(216,201,143,.18)', laneLine: 'rgba(216,201,143,.55)', path: '#5a4a38',
    machine: { cultivate: '#d08a67', sow: '#9fbd8f', harvest: '#e3bd72', spray: '#8fb5a8' },
    crop: '#5b7a52', cropAlt: '#5f7e56', sprayed: '#3f5a46', sprayedAlt: '#46624c', sprayDew: '#7fb0ac',
    machineDark: '#1f2b22', steel: '#8b978c', cream: '#f1e6c8', glass: '#7fb0ac', hub: '#b9ad93', beacon: '#f0c36a',
    dust: '#8f7d65', shadow: 'rgba(0,0,0,.4)', headlight: '#ffdf9c', glow: 'rgba(255,213,128,.2)',
    road: '#4e4334', roadLine: '#b9a77c', roadEdge: '#3f382d', truck: '#b9a78a', truckDark: '#3f382d', grain: '#b99b55',
    barnRoof: '#8a4e3a', barnRoofLight: '#a55f47', barnRoofDark: '#6e3b2c', barnWall: '#b9ad93', barnTrim: '#e9dcbb',
    silo: '#8f8772', siloRoof: '#56705e', fenceRail: '#7b5f42', fencePost: '#5d4733',
    tree1: '#57764a', tree2: '#6f8f5c', tree3: '#86a46f', treeTrunk: '#7b5f42', fruit: '#b45a4a',
    hay: '#b99b55', hayDark: '#9b7e45', hayLight: '#d8bd78',
    signPost: '#5d4733', signFace: '#d8c98f', signInk: '#2a2418',
    blocked: '#d08a67', hatch: 'rgba(216,201,143,.25)'
  }
};


// ---------------------------------------------------------------------------------------------- machines (seen from above)
// Every machine faces up at angle 0: a tractor pulls its implement behind it, the combine pushes its header in front.
// The implement is centred on (cx, cy) and spans the run's width (opts.bar cells); the body only decorates.
const L = (cell, k, min = 1) => Math.max(min, cell * k);

/** Where the body sits along the machine's axis, from the implement's centre (the transfer rig hooks on here too).
 * The tractor's rear tyres stop just short of the implement (the seed hopper stays in view). */
export function bodyOffset(mode, cell) {
  return mode === 'harvest' ? cell * 0.66 : -cell * 0.52;
}

/** How far a tractor's nose (the sprayer's front tank) reaches past the cells its implement covers, in cells: a machine
 * at the edge of the field facing out sticks this far beyond it, so the field screen keeps this much room below and
 * beside the field. The combine's body trails behind, over cells already driven (or, at the start, under the barn). */
export const OVERHANG = 0.55;

/** A tyre seen from above: a rounded block with tread chevrons pointing forward. */
function tyre(g, x, y, w, h, cell, p) {
  g.fillStyle = p.machineDark;
  rrect(g, x - w / 2, y - h / 2, w, h, Math.min(w, h) * 0.3);
  g.fill();
  g.strokeStyle = rgba(p.hub, 0.55);
  g.lineWidth = L(cell, 0.018, 0.8);
  const n = Math.max(3, Math.round(h / (cell * 0.075)));
  for (let i = 0; i < n; i++) {
    const yy = y - h / 2 + h * (i + 0.5) / n;
    g.beginPath();
    g.moveTo(x - w * 0.32, yy + h * 0.03);
    g.lineTo(x, yy - h * 0.025);
    g.lineTo(x + w * 0.32, yy + h * 0.03);
    g.stroke();
  }
}

function lamp(g, x, y, r, p, night) {
  g.fillStyle = p.headlight;
  g.globalAlpha = night ? 1 : 0.85;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  g.globalAlpha = 1;
}

function beacon(g, x, y, cell, p) {
  g.fillStyle = p.beacon;
  g.strokeStyle = p.machineDark;
  g.lineWidth = L(cell, 0.014, 0.7);
  g.beginPath();
  g.arc(x, y, L(cell, 0.034, 1.3), 0, TAU);
  g.fill();
  g.stroke();
  g.fillStyle = rgba(p.cream, 0.85);
  g.beginPath();
  g.arc(x - cell * 0.01, y - cell * 0.01, L(cell, 0.012, 0.5), 0, TAU);
  g.fill();
}

/** A cab from above: the glass band shows round the cream roof, the roof is shaded on one side. */
function cab(g, cx, y0, w, h, cell, p) {
  const dark = p.machineDark;
  g.fillStyle = p.glass;
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.026, 1);
  rrect(g, cx - w / 2, y0, w, h, w * 0.2);
  g.fill();
  g.stroke();
  g.fillStyle = rgba('#ffffff', 0.35);
  g.beginPath();
  g.moveTo(cx - w * 0.36, y0 + h * 0.06);
  g.lineTo(cx - w * 0.1, y0 + h * 0.06);
  g.lineTo(cx - w * 0.22, y0 + h * 0.16);
  g.closePath();
  g.fill();
  g.fillStyle = p.cream;
  rrect(g, cx - w * 0.42, y0 + h * 0.2, w * 0.84, h * 0.74, w * 0.16);
  g.fill();
  g.stroke();
  g.fillStyle = rgba(dark, 0.14);
  rrect(g, cx + w * 0.12, y0 + h * 0.24, w * 0.26, h * 0.66, w * 0.1);
  g.fill();
  g.strokeStyle = rgba(dark, 0.3);
  g.lineWidth = L(cell, 0.016, 0.7);
  rrect(g, cx - w * 0.24, y0 + h * 0.36, w * 0.28, h * 0.3, w * 0.06);
  g.stroke();
}

/** The tractor of the cultivator, the seeder and the sprayer; front at by - bh/2. */
function drawTractor(g, cx, by, bw, bh, cell, p, color, mode, night) {
  const dark = p.machineDark;
  const top = by - bh / 2;
  // front axle, front tyres, rear tyres (the fenders cover their middle)
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.05, 1.5);
  g.beginPath();
  g.moveTo(cx - bw * 0.36, by - bh * 0.27);
  g.lineTo(cx + bw * 0.36, by - bh * 0.27);
  g.stroke();
  for (const s of [-1, 1]) tyre(g, cx + s * bw * 0.39, by - bh * 0.27, bw * 0.17, bh * 0.24, cell, p);
  for (const s of [-1, 1]) tyre(g, cx + s * bw * 0.52, by + bh * 0.22, bw * 0.28, bh * 0.44, cell, p);
  // the front: a tank for the sprayer, ballast weights for the others
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.026, 1);
  if (mode === 'spray') {
    g.fillStyle = p.cream;
    rrect(g, cx - bw * 0.3, top - bh * 0.13, bw * 0.6, bh * 0.2, bh * 0.1);
    g.fill();
    g.stroke();
    g.strokeStyle = rgba(dark, 0.4);
    for (const k of [-0.15, 0.15]) {
      g.beginPath();
      g.moveTo(cx + bw * k, top - bh * 0.12);
      g.lineTo(cx + bw * k, top + bh * 0.06);
      g.stroke();
    }
    g.fillStyle = p.sprayDew;
    g.beginPath();
    g.arc(cx, top - bh * 0.03, L(cell, 0.04, 1.4), 0, TAU);
    g.fill();
  } else {
    g.fillStyle = p.steel;
    for (let i = -2; i <= 2; i++) {
      rrect(g, cx + i * bw * 0.075 - bw * 0.032, top - bh * 0.08, bw * 0.064, bh * 0.11, 1.5);
      g.fill();
      g.stroke();
    }
  }
  // hood with grille, ridge, vents, headlights and the exhaust stack
  g.fillStyle = color;
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.032, 1.2);
  rrect(g, cx - bw * 0.21, top, bw * 0.42, bh * 0.62, bw * 0.12);
  g.fill();
  g.stroke();
  g.fillStyle = rgba(dark, 0.78);
  rrect(g, cx - bw * 0.14, top + bh * 0.025, bw * 0.28, bh * 0.075, 2);
  g.fill();
  g.strokeStyle = rgba(p.cream, 0.6);
  g.lineWidth = L(cell, 0.014, 0.7);
  for (let i = -1; i <= 1; i++) {
    g.beginPath();
    g.moveTo(cx + i * bw * 0.065, top + bh * 0.038);
    g.lineTo(cx + i * bw * 0.065, top + bh * 0.088);
    g.stroke();
  }
  g.strokeStyle = rgba(p.cream, 0.42);
  g.lineWidth = L(cell, 0.03, 1);
  g.beginPath();
  g.moveTo(cx - bw * 0.04, top + bh * 0.15);
  g.lineTo(cx - bw * 0.04, top + bh * 0.52);
  g.stroke();
  g.strokeStyle = rgba(dark, 0.4);
  g.lineWidth = L(cell, 0.016, 0.7);
  for (const s of [-1, 1]) for (const k of [0.2, 0.27, 0.34]) {
    g.beginPath();
    g.moveTo(cx + s * bw * 0.17, top + bh * k);
    g.lineTo(cx + s * bw * 0.11, top + bh * k);
    g.stroke();
  }
  for (const s of [-1, 1]) lamp(g, cx + s * bw * 0.155, top + bh * 0.02, L(cell, 0.03, 1.2), p, night);
  g.fillStyle = dark;
  g.beginPath();
  g.arc(cx + bw * 0.1, top + bh * 0.45, L(cell, 0.045, 1.6), 0, TAU);
  g.fill();
  g.strokeStyle = rgba(p.cream, 0.5);
  g.lineWidth = L(cell, 0.014, 0.7);
  g.beginPath();
  g.arc(cx + bw * 0.1, top + bh * 0.45, L(cell, 0.026, 0.9), 0, TAU);
  g.stroke();
  // platform and fenders over the rear tyres
  g.fillStyle = color;
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.03, 1.1);
  rrect(g, cx - bw * 0.36, by - bh * 0.08, bw * 0.72, bh * 0.56, bw * 0.12);
  g.fill();
  g.stroke();
  for (const s of [-1, 1]) {
    rrect(g, cx + s * bw * 0.49 - bw * 0.12, by + bh * 0.12, bw * 0.24, bh * 0.2, bw * 0.08);
    g.fill();
    g.stroke();
    g.fillStyle = rgba(p.cream, 0.35);
    rrect(g, cx + s * bw * 0.49 - bw * 0.08, by + bh * 0.145, bw * 0.16, bh * 0.05, bw * 0.03);
    g.fill();
    g.fillStyle = color;
  }
  // the cab and its beacon
  cab(g, cx, by - bh * 0.12, bw * 0.6, bh * 0.5, cell, p);
  beacon(g, cx + bw * 0.17, by + bh * 0.31, cell, p);
}

/** The combine: header in front (drawn by drawCombineHeader), cab at the front of the body, open grain tank, engine deck. */
function drawCombine(g, cx, by, bw, bh, cell, p, color, night) {
  const dark = p.machineDark;
  const top = by - bh / 2;
  for (const s of [-1, 1]) tyre(g, cx + s * bw * 0.48, by - bh * 0.18, bw * 0.26, bh * 0.32, cell, p);
  for (const s of [-1, 1]) tyre(g, cx + s * bw * 0.4, by + bh * 0.36, bw * 0.17, bh * 0.18, cell, p);
  // the feeder house up to the header
  g.fillStyle = p.steel;
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.028, 1);
  rrect(g, cx - bw * 0.17, top - bh * 0.2, bw * 0.34, bh * 0.3, 3);
  g.fill();
  g.stroke();
  g.strokeStyle = rgba(dark, 0.4);
  g.lineWidth = L(cell, 0.016, 0.7);
  for (const k of [-0.13, -0.06]) {
    g.beginPath();
    g.moveTo(cx - bw * 0.12, top + bh * k);
    g.lineTo(cx + bw * 0.12, top + bh * k);
    g.stroke();
  }
  // the body
  g.fillStyle = color;
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.034, 1.2);
  rrect(g, cx - bw * 0.38, top, bw * 0.76, bh, bw * 0.16);
  g.fill();
  g.stroke();
  g.fillStyle = rgba(p.cream, 0.22);
  rrect(g, cx - bw * 0.33, top + bh * 0.04, bw * 0.12, bh * 0.9, bw * 0.06);
  g.fill();
  // the open grain tank with its heap
  g.fillStyle = p.cream;
  g.lineWidth = L(cell, 0.026, 1);
  rrect(g, cx - bw * 0.3, by - bh * 0.12, bw * 0.6, bh * 0.38, bw * 0.08);
  g.fill();
  g.stroke();
  g.fillStyle = p.ripe;
  rrect(g, cx - bw * 0.25, by - bh * 0.09, bw * 0.5, bh * 0.32, bw * 0.06);
  g.fill();
  g.fillStyle = p.ripeLight;
  g.beginPath();
  g.ellipse(cx - bw * 0.03, by + bh * 0.05, bw * 0.16, bh * 0.08, -0.2, 0, TAU);
  g.fill();
  g.fillStyle = p.ripeStalk;
  for (const [kx, ky] of [[-0.16, -0.04], [0.12, -0.03], [0.17, 0.12], [-0.14, 0.15], [0.03, 0.18], [-0.04, -0.05]]) {
    g.beginPath();
    g.arc(cx + bw * kx, by + bh * ky, L(cell, 0.012, 0.6), 0, TAU);
    g.fill();
  }
  // the engine deck: slatted grille at the back, chaff spreaders under it
  g.fillStyle = rgba(dark, 0.75);
  rrect(g, cx - bw * 0.24, by + bh * 0.31, bw * 0.48, bh * 0.13, 2);
  g.fill();
  g.strokeStyle = rgba(p.cream, 0.45);
  g.lineWidth = L(cell, 0.014, 0.7);
  for (let i = -2; i <= 2; i++) {
    g.beginPath();
    g.moveTo(cx + i * bw * 0.08, by + bh * 0.33);
    g.lineTo(cx + i * bw * 0.08, by + bh * 0.42);
    g.stroke();
  }
  // the unloading auger folded along the left side, its spout forward
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.075, 2.2);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(cx - bw * 0.36, by + bh * 0.3);
  g.lineTo(cx - bw * 0.46, by - bh * 0.32);
  g.stroke();
  g.strokeStyle = p.cream;
  g.lineWidth = L(cell, 0.04, 1.1);
  g.beginPath();
  g.moveTo(cx - bw * 0.36, by + bh * 0.3);
  g.lineTo(cx - bw * 0.46, by - bh * 0.32);
  g.stroke();
  g.lineCap = 'butt';
  g.fillStyle = dark;
  g.beginPath();
  g.arc(cx - bw * 0.46, by - bh * 0.34, L(cell, 0.04, 1.4), 0, TAU);
  g.fill();
  // the cab at the front, headlights on its corners, the beacon behind
  cab(g, cx + bw * 0.04, top + bh * 0.03, bw * 0.48, bh * 0.28, cell, p);
  for (const s of [-1, 1]) lamp(g, cx + s * bw * 0.3, top + bh * 0.03, L(cell, 0.03, 1.2), p, night);
  beacon(g, cx + bw * 0.22, top + bh * 0.33, cell, p);
}

function drawCultivatorTool(g, cx, y, w, h, cell, p, dark) {
  const x0 = cx - w / 2;
  // gauge wheels at both ends, ahead of the frame
  for (const s of [-1, 1]) tyre(g, cx + s * (w / 2 - cell * 0.06), y - h * 0.36, cell * 0.1, h * 0.46, cell, p);
  // two staggered rows of spring tines behind two beams
  const n = Math.max(3, Math.round(w / (cell * 0.2)));
  for (const row of [0, 1]) {
    const beamY = y - h * 0.46 + row * h * 0.4;
    g.fillStyle = p.steel;
    g.strokeStyle = dark;
    g.lineWidth = L(cell, 0.026, 1);
    rrect(g, x0 + row * w * 0.02, beamY, w - row * w * 0.04, h * 0.15, h * 0.06);
    g.fill();
    g.stroke();
    for (let i = 0; i < n; i++) {
      const tx = x0 + w * (i + 0.25 + row * 0.5) / n;
      g.strokeStyle = dark;
      g.lineWidth = L(cell, 0.03, 1);
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(tx, beamY + h * 0.12);
      g.quadraticCurveTo(tx + cell * 0.04, beamY + h * 0.24, tx, beamY + h * 0.34);
      g.stroke();
      g.lineCap = 'butt';
      g.fillStyle = p.hub;
      g.beginPath();
      g.moveTo(tx - cell * 0.028, beamY + h * 0.32);
      g.lineTo(tx + cell * 0.028, beamY + h * 0.32);
      g.lineTo(tx, beamY + h * 0.44);
      g.closePath();
      g.fill();
      g.lineWidth = L(cell, 0.014, 0.6);
      g.stroke();
    }
  }
  // the crumbler roller at the back
  g.fillStyle = p.cream;
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.026, 1);
  rrect(g, x0 + w * 0.03, y + h * 0.3, w * 0.94, h * 0.26, h * 0.13);
  g.fill();
  g.stroke();
  g.strokeStyle = rgba(dark, 0.38);
  g.lineWidth = L(cell, 0.016, 0.7);
  for (let x = x0 + w * 0.03 + cell * 0.09; x < x0 + w * 0.97 - cell * 0.03; x += cell * 0.09) {
    g.beginPath();
    g.moveTo(x, y + h * 0.33);
    g.lineTo(x - cell * 0.02, y + h * 0.53);
    g.stroke();
  }
}

function drawSeederTool(g, cx, y, w, h, cell, p, dark) {
  const x0 = cx - w / 2;
  // marker arms with discs at both ends
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.045, 1.2);
  for (const side of [-1, 1]) {
    const mx = cx + side * w * 0.57;
    g.beginPath();
    g.moveTo(cx + side * w * 0.42, y - h * 0.2);
    g.lineTo(mx, y - h * 0.46);
    g.stroke();
    g.fillStyle = p.steel;
    g.beginPath();
    g.ellipse(mx, y - h * 0.48, cell * 0.03, cell * 0.08, 0, 0, TAU);
    g.fill();
    g.stroke();
  }
  // row units: a disc opener and a press wheel under each row, seeds falling between
  const n = Math.max(2, Math.round(w / (cell * 0.25)));
  for (let i = 0; i < n; i++) {
    const ux = x0 + w * (i + 0.5) / n;
    g.strokeStyle = dark;
    g.lineWidth = L(cell, 0.03, 1);
    g.beginPath();
    g.moveTo(ux, y - h * 0.1);
    g.lineTo(ux, y + h * 0.4);
    g.stroke();
    g.fillStyle = p.steel;
    g.beginPath();
    g.ellipse(ux, y + h * 0.12, cell * 0.022, h * 0.17, 0, 0, TAU);
    g.fill();
    g.stroke();
    g.fillStyle = dark;
    rrect(g, ux - cell * 0.03, y + h * 0.36, cell * 0.06, h * 0.2, cell * 0.02);
    g.fill();
    g.fillStyle = p.ripe;
    g.beginPath();
    g.arc(ux + cell * 0.05, y + h * 0.3, L(cell, 0.018, 0.8), 0, TAU);
    g.fill();
  }
  // the seed hopper with its lid, hinge and a window onto the seed
  g.fillStyle = p.machine.sow;
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.03, 1.1);
  rrect(g, x0, y - h * 0.56, w, h * 0.5, h * 0.12);
  g.fill();
  g.stroke();
  g.fillStyle = rgba(p.cream, 0.6);
  rrect(g, x0 + w * 0.025, y - h * 0.52, w * 0.95, h * 0.2, h * 0.08);
  g.fill();
  g.strokeStyle = rgba(dark, 0.45);
  g.lineWidth = L(cell, 0.016, 0.7);
  g.beginPath();
  g.moveTo(x0 + w * 0.03, y - h * 0.3);
  g.lineTo(x0 + w * 0.97, y - h * 0.3);
  g.stroke();
  const win = Math.min(w * 0.3, cell * 0.5);
  g.fillStyle = p.glass;
  rrect(g, cx - win / 2, y - h * 0.26, win, h * 0.14, 2);
  g.fill();
  g.fillStyle = p.ripe;
  rrect(g, cx - win / 2, y - h * 0.19, win, h * 0.07, 2);
  g.fill();
}

function drawCombineHeader(g, cx, y, w, h, cell, p, dark) {
  const x0 = cx - w / 2;
  // crop dividers: pointed noses at both ends, in the machine's colour
  g.fillStyle = p.machine.harvest;
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.026, 1);
  for (const s of [-1, 1]) {
    const ex = cx + s * w / 2;
    g.beginPath();
    g.moveTo(ex, y + h * 0.42);
    g.lineTo(ex, y - h * 0.34);
    g.lineTo(ex - s * cell * 0.05, y - h * 0.62);
    g.lineTo(ex - s * cell * 0.12, y - h * 0.3);
    g.lineTo(ex - s * cell * 0.12, y + h * 0.42);
    g.closePath();
    g.fill();
    g.stroke();
  }
  // the trough with its cross auger
  g.fillStyle = p.steel;
  rrect(g, x0 + cell * 0.1, y - h * 0.3, w - cell * 0.2, h * 0.76, 3);
  g.fill();
  g.stroke();
  g.fillStyle = p.cream;
  rrect(g, x0 + cell * 0.14, y + h * 0.08, w - cell * 0.28, h * 0.22, h * 0.11);
  g.fill();
  g.strokeStyle = rgba(dark, 0.55);
  g.lineWidth = L(cell, 0.016, 0.7);
  for (let x = x0 + cell * 0.2; x < x0 + w - cell * 0.18; x += cell * 0.11) {
    g.beginPath();
    g.moveTo(x, y + h * 0.29);
    g.lineTo(x + cell * 0.05, y + h * 0.09);
    g.stroke();
  }
  // the cutter bar along the front edge
  g.fillStyle = dark;
  g.fillRect(x0 + cell * 0.1, y - h * 0.36, w - cell * 0.2, L(cell, 0.03, 1.2));
  g.fillStyle = p.hub;
  for (let x = x0 + cell * 0.14; x < x0 + w - cell * 0.14; x += cell * 0.07) {
    g.beginPath();
    g.moveTo(x - cell * 0.02, y - h * 0.36);
    g.lineTo(x, y - h * 0.5);
    g.lineTo(x + cell * 0.02, y - h * 0.36);
    g.closePath();
    g.fill();
  }
  // the reel above it all: arms at the ends and centre, bats across
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.03, 1);
  const rx0 = x0 + cell * 0.16, rx1 = x0 + w - cell * 0.16;
  for (const x of [rx0, cx, rx1]) {
    g.beginPath();
    g.moveTo(x, y - h * 0.26);
    g.lineTo(x, y + h * 0.04);
    g.stroke();
  }
  for (const k of [-0.22, -0.08, 0.02]) {
    g.strokeStyle = dark;
    g.lineWidth = L(cell, 0.04, 1.4);
    g.beginPath();
    g.moveTo(rx0, y + h * k);
    g.lineTo(rx1, y + h * k);
    g.stroke();
    g.strokeStyle = p.machine.harvest;
    g.lineWidth = L(cell, 0.02, 0.8);
    g.beginPath();
    g.moveTo(rx0, y + h * k);
    g.lineTo(rx1, y + h * k);
    g.stroke();
  }
}

function drawSprayerBoom(g, cx, y, w, h, cell, p, dark) {
  const x0 = cx - w / 2;
  // a fan of mist under every nozzle
  const n = Math.max(3, Math.round(w / (cell * 0.25)));
  g.fillStyle = rgba(p.sprayDew, 0.2);
  for (let i = 0; i < n; i++) {
    const nx = x0 + w * (i + 0.5) / n;
    g.beginPath();
    g.moveTo(nx, y + h * 0.2);
    g.lineTo(nx + cell * 0.11, y + h * 1.15);
    g.lineTo(nx - cell * 0.11, y + h * 1.15);
    g.closePath();
    g.fill();
  }
  // the truss boom: two chords, zigzag webbing, hinges between the sections
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.03, 1.1);
  for (const k of [-0.32, 0.14]) {
    g.beginPath();
    g.moveTo(x0, y + h * k);
    g.lineTo(x0 + w, y + h * k);
    g.stroke();
  }
  g.strokeStyle = p.machine.spray;
  g.lineWidth = L(cell, 0.022, 0.8);
  g.beginPath();
  const step = cell * 0.14;
  for (let x = x0, up = true; x <= x0 + w + 0.01; x += step, up = !up) {
    if (x === x0) g.moveTo(x, y - h * 0.32);
    else g.lineTo(x, up ? y - h * 0.32 : y + h * 0.14);
  }
  g.stroke();
  g.fillStyle = p.machine.spray;
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.02, 0.8);
  const sections = Math.max(1, Math.round(w / cell));
  for (let i = 0; i <= sections; i++) {
    const hx = x0 + w * i / sections;
    rrect(g, hx - cell * 0.035, y - h * 0.42, cell * 0.07, h * 0.66, 2);
    g.fill();
    g.stroke();
  }
  // nozzles with a dew drop
  for (let i = 0; i < n; i++) {
    const nx = x0 + w * (i + 0.5) / n;
    g.fillStyle = dark;
    g.beginPath();
    g.arc(nx, y + h * 0.26, L(cell, 0.022, 1), 0, TAU);
    g.fill();
    g.fillStyle = p.sprayDew;
    g.beginPath();
    g.ellipse(nx, y + h * 0.5, L(cell, 0.016, 0.8), L(cell, 0.03, 1.2), 0, 0, TAU);
    g.fill();
  }
}

export function drawMachine(g, cx, cy, cell, mode, opts) {
  opts = opts || {};
  const night = !!opts.night;
  const p = opts.p || PALETTE[night ? 'night' : 'day'];
  const BAR = opts.bar || 1;
  const color = p.machine[mode];
  const dark = p.machineDark;
  const harvest = mode === 'harvest';
  const bodyW = cell * (harvest ? 1.0 : 0.7);
  const bodyH = cell * (harvest ? 1.16 : 0.8);
  const bodyCY = cy + bodyOffset(mode, cell);
  const impW = cell * Math.max(1, BAR - (harvest ? 0.04 : 0.1));
  const impH = cell * (harvest ? 0.42 : mode === 'spray' ? 0.26 : 0.32);
  const tilt = opts.tilt || 0;
  const angle = opts.angle || 0;
  const implAngle = opts.implAngle || 0;

  // soft shadows: under the implement (with its turn) and under the body (with the heading)
  g.fillStyle = p.shadow;
  g.save();
  g.translate(cx, cy);
  g.rotate(implAngle + tilt);
  rrect(g, -impW / 2 + cell * 0.05, -impH / 2 + cell * 0.08, impW, impH, impH * 0.4);
  g.fill();
  g.restore();
  g.save();
  g.translate(cx, cy);
  g.rotate(angle + tilt);
  rrect(g, -bodyW * 0.6 + cell * 0.06, bodyOffset(mode, cell) - bodyH / 2 + cell * 0.1, bodyW * 1.2, bodyH, bodyW * 0.3);
  g.fill();
  g.restore();

  g.save();
  g.translate(cx, cy);
  g.rotate(implAngle + tilt);
  g.translate(-cx, -cy);
  if (mode === 'cultivate') drawCultivatorTool(g, cx, cy, impW, impH, cell, p, dark);
  else if (mode === 'sow') drawSeederTool(g, cx, cy, impW, impH, cell, p, dark);
  else if (mode === 'spray') drawSprayerBoom(g, cx, cy, impW, impH, cell, p, dark);
  else drawCombineHeader(g, cx, cy, impW, impH, cell, p, dark);
  g.restore();

  g.save();
  g.translate(cx, cy);
  g.rotate(angle + tilt);
  g.translate(-cx, -cy);
  if (!harvest) {                                  // the drawbar from the tractor to its implement
    g.strokeStyle = dark;
    g.lineWidth = L(cell, 0.06, 1.6);
    g.beginPath();
    g.moveTo(cx - bodyW * 0.12, bodyCY + bodyH * 0.4);
    g.lineTo(cx - bodyW * 0.05, cy - impH * 0.2);
    g.moveTo(cx + bodyW * 0.12, bodyCY + bodyH * 0.4);
    g.lineTo(cx + bodyW * 0.05, cy - impH * 0.2);
    g.stroke();
    g.fillStyle = p.steel;
    g.beginPath();
    g.arc(cx, cy - impH * 0.25, L(cell, 0.04, 1.4), 0, TAU);
    g.fill();
    drawTractor(g, cx, bodyCY, bodyW, bodyH, cell, p, color, mode, night);
  } else drawCombine(g, cx, bodyCY, bodyW, bodyH, cell, p, color, night);

  if (night && !opts.thumb) {
    const fy = bodyCY - bodyH * 0.5;
    const glow = g.createRadialGradient(cx, fy, 0, cx, fy, cell * 1.7);
    glow.addColorStop(0, p.glow);
    glow.addColorStop(1, 'rgba(255,213,128,0)');
    g.fillStyle = glow;
    g.beginPath();
    g.arc(cx, fy, cell * 1.7, 0, TAU);
    g.fill();
  }
  g.restore();
}

// ---------------------------------------------------------------------------------------------- the road above the field (side view)
function sideWheel(g, x, y, r, cell, p) {
  g.fillStyle = p.machineDark;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  g.fillStyle = p.hub;
  g.beginPath();
  g.arc(x, y, r * 0.45, 0, TAU);
  g.fill();
  g.fillStyle = p.machineDark;
  g.beginPath();
  g.arc(x, y, r * 0.16, 0, TAU);
  g.fill();
}

/** The truck's cab, facing right, in the colour given; x1 = its right edge. */
function truckCab(g, x0, ty, x1, th, cell, p, color, night) {
  const dark = p.machineDark;
  g.fillStyle = color;
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.03, 1);
  g.beginPath();
  g.moveTo(x0, ty + th * 0.86);
  g.lineTo(x0, ty + th * 0.12);
  g.quadraticCurveTo(x0, ty + th * 0.04, x0 + (x1 - x0) * 0.12, ty + th * 0.04);
  g.lineTo(x0 + (x1 - x0) * 0.62, ty + th * 0.04);
  g.lineTo(x0 + (x1 - x0) * 0.74, ty + th * 0.4);
  g.lineTo(x1 - 1, ty + th * 0.44);
  g.quadraticCurveTo(x1, ty + th * 0.46, x1, ty + th * 0.54);
  g.lineTo(x1, ty + th * 0.86);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = p.glass;
  g.beginPath();
  g.moveTo(x0 + (x1 - x0) * 0.16, ty + th * 0.12);
  g.lineTo(x0 + (x1 - x0) * 0.58, ty + th * 0.12);
  g.lineTo(x0 + (x1 - x0) * 0.66, ty + th * 0.38);
  g.lineTo(x0 + (x1 - x0) * 0.16, ty + th * 0.38);
  g.closePath();
  g.fill();
  g.fillStyle = rgba('#ffffff', 0.35);
  g.fillRect(x0 + (x1 - x0) * 0.2, ty + th * 0.15, (x1 - x0) * 0.08, th * 0.2);
  g.fillStyle = rgba(dark, 0.6);
  g.fillRect(x0 + (x1 - x0) * 0.3, ty + th * 0.48, (x1 - x0) * 0.12, Math.max(1, th * 0.05));
  g.fillStyle = p.cream;
  g.fillRect(x0 + (x1 - x0) * 0.8, ty + th * 0.74, (x1 - x0) * 0.2, th * 0.1);
  lamp(g, x1 - (x1 - x0) * 0.06, ty + th * 0.52, L(cell, 0.035, 1.3), p, true);
  if (night) {
    g.fillStyle = rgba(p.headlight, 0.25);
    g.beginPath();
    g.moveTo(x1, ty + th * 0.5);
    g.lineTo(x1 + cell * 0.5, ty + th * 0.3);
    g.lineTo(x1 + cell * 0.5, ty + th * 0.75);
    g.closePath();
    g.fill();
  }
}

export function drawTruckBody(g, x, ty, w, th, cell, p, night) {
  const dark = p.machineDark;
  g.fillStyle = p.shadow;
  g.globalAlpha = 0.7;
  rrect(g, x + 3, ty + 4, w, th, 4);
  g.fill();
  g.globalAlpha = 1;
  // the grain box: ribbed sides, a heap of grain above the rim
  g.fillStyle = p.ripe;
  g.beginPath();
  g.moveTo(x + w * 0.04, ty + th * 0.2);
  g.quadraticCurveTo(x + w * 0.22, ty - th * 0.12, x + w * 0.38, ty + th * 0.08);
  g.quadraticCurveTo(x + w * 0.52, ty - th * 0.06, x + w * 0.7, ty + th * 0.2);
  g.closePath();
  g.fill();
  g.fillStyle = p.ripeLight;
  for (const [k, r] of [[0.18, 0.05], [0.33, 0.04], [0.5, 0.045]]) {
    g.beginPath();
    g.ellipse(x + w * k, ty + th * 0.08, w * r, th * 0.06, -0.3, 0, TAU);
    g.fill();
  }
  g.fillStyle = p.truck;
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.03, 1);
  rrect(g, x, ty + th * 0.16, w * 0.74, th * 0.6, 3);
  g.fill();
  g.stroke();
  g.strokeStyle = rgba(dark, 0.38);
  g.lineWidth = L(cell, 0.018, 0.7);
  for (let i = 1; i < 6; i++) {
    g.beginPath();
    g.moveTo(x + w * 0.74 * i / 6, ty + th * 0.2);
    g.lineTo(x + w * 0.74 * i / 6, ty + th * 0.72);
    g.stroke();
  }
  g.fillStyle = p.cream;
  g.fillRect(x + w * 0.01, ty + th * 0.18, w * 0.72, Math.max(1, th * 0.06));
  // chassis, cab, mudguards and wheels
  g.fillStyle = dark;
  g.fillRect(x + w * 0.02, ty + th * 0.76, w * 0.94, Math.max(1.5, th * 0.08));
  truckCab(g, x + w * 0.75, ty + th * 0.06, x + w * 0.99, th * 0.86, cell, p, p.machine.cultivate, night);
  const r = Math.max(2.4, cell * 0.085);
  for (const k of [0.17, 0.4, 0.86]) {
    g.fillStyle = rgba(dark, 0.85);
    g.beginPath();
    g.arc(x + w * k, ty + th * 0.92, r * 1.3, Math.PI, 0);
    g.fill();
    sideWheel(g, x + w * k, ty + th * 0.96, r, cell, p);
  }
  // the auger pipe the combine pours into; its spout stays where the transfer rig aims (x + 1.08w, ty + 0.24th)
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.08, 2);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x + w * 0.66, ty + th * 0.3);
  g.lineTo(x + w * 1.02, ty + th * 0.06);
  g.lineTo(x + w * 1.08, ty + th * 0.24);
  g.stroke();
  g.strokeStyle = p.cream;
  g.lineWidth = L(cell, 0.045, 1);
  g.beginPath();
  g.moveTo(x + w * 0.66, ty + th * 0.3);
  g.lineTo(x + w * 1.02, ty + th * 0.06);
  g.stroke();
  g.lineCap = 'butt';
  g.fillStyle = dark;
  g.beginPath();
  g.arc(x + w * 1.08, ty + th * 0.24, L(cell, 0.035, 1.2), 0, TAU);
  g.fill();
}

export function drawTankerBody(g, x, ty, w, th, cell, p, night) {
  const dark = p.machineDark;
  g.fillStyle = p.shadow;
  g.globalAlpha = 0.7;
  rrect(g, x + 3, ty + 4, w, th, 4);
  g.fill();
  g.globalAlpha = 1;
  // the tank: a long capsule with hoops, a shine, a hatch on top and a ladder at the back
  g.fillStyle = p.machine.spray;
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.03, 1);
  rrect(g, x, ty + th * 0.1, w * 0.73, th * 0.66, th * 0.33);
  g.fill();
  g.stroke();
  g.fillStyle = rgba(p.cream, 0.4);
  rrect(g, x + w * 0.06, ty + th * 0.2, w * 0.56, th * 0.12, th * 0.06);
  g.fill();
  g.strokeStyle = rgba(dark, 0.5);
  g.lineWidth = L(cell, 0.022, 0.8);
  for (const k of [0.16, 0.36, 0.56]) {
    g.beginPath();
    g.moveTo(x + w * k, ty + th * 0.12);
    g.lineTo(x + w * k, ty + th * 0.74);
    g.stroke();
  }
  g.fillStyle = p.cream;
  g.strokeStyle = dark;
  g.lineWidth = L(cell, 0.022, 0.8);
  rrect(g, x + w * 0.3, ty + th * 0.02, w * 0.1, th * 0.1, 2);
  g.fill();
  g.stroke();
  g.strokeStyle = dark;
  for (const k of [0.02, 0.06]) {
    g.beginPath();
    g.moveTo(x + w * k, ty + th * 0.14);
    g.lineTo(x + w * k, ty + th * 0.74);
    g.stroke();
  }
  for (const k of [0.3, 0.5, 0.7]) {
    g.beginPath();
    g.moveTo(x + w * 0.02, ty + th * k);
    g.lineTo(x + w * 0.06, ty + th * k);
    g.stroke();
  }
  // the outlet valve the sprayer fills from (supplyOutlet: x + 0.32w, ty + 0.82th)
  g.fillStyle = p.cream;
  g.beginPath();
  g.arc(x + w * 0.32, ty + th * 0.8, L(cell, 0.06, 2), 0, TAU);
  g.fill();
  g.stroke();
  g.strokeStyle = p.sprayDew;
  g.lineWidth = L(cell, 0.025, 1);
  g.beginPath();
  g.arc(x + w * 0.32, ty + th * 0.8, L(cell, 0.03, 1), 0, TAU);
  g.stroke();
  // chassis, cab, wheels
  g.fillStyle = dark;
  g.fillRect(x + w * 0.02, ty + th * 0.76, w * 0.94, Math.max(1.5, th * 0.08));
  truckCab(g, x + w * 0.75, ty + th * 0.06, x + w * 0.99, th * 0.86, cell, p, p.machine.spray, night);
  const r = Math.max(2.4, cell * 0.085);
  for (const k of [0.15, 0.55, 0.86]) {
    g.fillStyle = rgba(dark, 0.85);
    g.beginPath();
    g.arc(x + w * k, ty + th * 0.92, r * 1.3, Math.PI, 0);
    g.fill();
    sideWheel(g, x + w * k, ty + th * 0.96, r, cell, p);
  }
}
