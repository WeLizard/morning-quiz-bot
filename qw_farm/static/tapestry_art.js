/* Tapestries of the dyer's «Гобеленная» hung on the farm (FARM_CALLINGS.md §2, catalog.TAPESTRIES): a woven cloth on a wooden
   frame, 1x1 decor. The frame stands in the plane of the tile's x axis, as the finished tapestry in the yard of the
   «Гобеленная» (scene_buildings.js tapestryHouse), so it keeps the farm's projection. p is the ground centre of the tile;
   W(u, z) is a point u tiles along x and z pixels up. The fringe sways only when s.motion. */
const pt = (x, y) => ({x, y});
const TW = 36, TH = 18;

function frame(s, p) {
  const W = (u, z) => pt(p.x + u * TW, p.y + u * TH - z);
  const quad = (u0, z0, u1, z1, color) => s.poly([W(u0, z0), W(u1, z0), W(u1, z1), W(u0, z1)], color);
  const post = (u, z0, z1, color, w) => { const a = W(u, z0), b = W(u, z1); s.line(a.x, a.y, b.x, b.y, color, w); };
  const sway = s.motion ? Math.sin((s.time || 0) * 1.6) * .6 : 0;
  return {W, quad, post, sway};
}

function fringe(s, f, a, b, z, color) {
  for (let u = a + .025; u < b; u += .045) {
    const top = f.W(u, z), end = f.W(u, z - 3.4);
    s.line(top.x, top.y, end.x + f.sway, end.y, color, .9);
  }
}

// a foot across the frame, along the tile's y axis (on screen: left and down)
function feet(s, f, u, color) {
  const c = f.W(u, 0);
  s.line(c.x + 5, c.y - 2.5, c.x - 5, c.y + 2.5, color, 2.2);
}

export const TAPESTRY_ART = {
  // Луговой гобелен: madder and saffron on cream wool — a sun, a red band, a row of meadow flowers on green; plain posts
  tapestry_meadow(s, p) {
    const f = frame(s, p), A = -.34, B = .34, a = A + .05, b = B - .05, wood = '#7b5636', dark = '#5f4128';
    s.shadow(p.x, p.y, 17, 6);
    feet(s, f, A, dark); feet(s, f, B, dark);
    f.post(A, 0, 34, wood, 2.4); f.post(B, 0, 34, wood, 2.4);
    f.quad(a, 31, b, 12, '#f3e6c4');
    f.quad(a, 31, b, 28.6, '#b9485a'); f.quad(a, 14.4, b, 12, '#b9485a');
    f.quad(a, 20, b, 14.4, '#7fa36a');
    // the sun in saffron
    const sun = f.W(.15, 24.6); s.ellipse(sun.x, sun.y, 3, 3, '#e3a83a'); s.ellipse(sun.x - .7, sun.y - .7, 1.1, 1.1, '#f6d58a');
    for (const [u, col] of [[-.2, '#b9485a'], [-.07, '#e3a83a'], [.07, '#b9485a'], [.2, '#e3a83a']]) {
      const st = f.W(u, 15), hd = f.W(u, 18.6);
      s.line(st.x, st.y, hd.x, hd.y, '#4f7a46', .9);
      s.poly([pt(hd.x - 1.8, hd.y), pt(hd.x, hd.y - 2), pt(hd.x + 1.8, hd.y), pt(hd.x, hd.y + 2)], col);
    }
    // the rod over the cloth, its round ends
    const r0 = f.W(A - .05, 32.4), r1 = f.W(B + .05, 32.4);
    s.line(r0.x, r0.y, r1.x, r1.y, wood, 2.2);
    s.ellipse(r0.x, r0.y, 1.8, 1.8, dark); s.ellipse(r1.x, r1.y, 1.8, 1.8, dark);
    fringe(s, f, a, b, 12, '#e3a83a');
  },
  // Гобелен «Дальние земли»: indigo cloth with pale star yarn — mountains, a winding road and stars — in the builder's carved frame
  tapestry_lands(s, p) {
    const f = frame(s, p), A = -.34, B = .34, a = A + .05, b = B - .05, wood = '#a8743f', dark = '#7a5228', lite = '#d6a868';
    s.shadow(p.x, p.y, 17, 6);
    feet(s, f, A, dark); feet(s, f, B, dark);
    f.post(A, 0, 33, wood, 2.8); f.post(B, 0, 33, wood, 2.8);
    // carved rings on the posts
    for (const u of [A, B]) for (const z of [6, 10]) { const c = f.W(u, z); s.ellipse(c.x, c.y, 2.2, 1.2, lite); }
    f.quad(a, 31, b, 12, '#46609c');
    f.quad(a, 31, b, 29.4, '#2f4677'); f.quad(a, 13.6, b, 12, '#2f4677');
    // mountains of cream and the road that winds down to the viewer
    s.poly([f.W(a, 15), f.W(-.14, 24), f.W(-.02, 18.6), f.W(.1, 25.4), f.W(b, 15)], '#c9d3ee');
    s.poly([f.W(-.14, 24), f.W(-.18, 21.8), f.W(-.1, 22)], '#f4f1e6'); s.poly([f.W(.1, 25.4), f.W(.06, 23), f.W(.14, 23.2)], '#f4f1e6');
    s.poly([f.W(a, 13.6), f.W(b, 13.6), f.W(b, 16), f.W(a, 16)], '#3a5488');
    const r = [f.W(-.2, 13.6), f.W(-.06, 15.4), f.W(.08, 14.2), f.W(.16, 16.2)];
    for (let k = 0; k < r.length - 1; k++) s.line(r[k].x, r[k].y, r[k + 1].x, r[k + 1].y, '#e3b04a', 1.2);
    for (const [u, z, rr] of [[-.22, 27.4, 1.3], [-.03, 28, 1], [.2, 27, 1.4], [.08, 26.4, .8]]) {
      const c = f.W(u, z); s.poly([pt(c.x - rr * 1.6, c.y), pt(c.x, c.y - rr * 1.6), pt(c.x + rr * 1.6, c.y), pt(c.x, c.y + rr * 1.6)], '#f2ecd2');
    }
    // the carved crest over the cloth: a beam with an arched top and a rosette in the middle
    const r0 = f.W(A - .06, 33), r1 = f.W(B + .06, 33);
    s.line(r0.x, r0.y, r1.x, r1.y, wood, 3);
    s.poly([f.W(-.16, 34.2), f.W(-.08, 38), f.W(.08, 38), f.W(.16, 34.2)], wood);
    const ro = f.W(0, 36); s.ellipse(ro.x, ro.y, 2.4, 2.4, lite); s.ellipse(ro.x, ro.y, 1, 1, dark);
    for (const u of [A - .06, B + .06]) { const c = f.W(u, 33); s.ellipse(c.x, c.y, 2.2, 2.2, dark); }
    fringe(s, f, a, b, 12, '#c9d3ee');
  },
};
