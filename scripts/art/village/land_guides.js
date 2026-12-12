// Residents of the far lands (qw_farm/land_guides.py, FARM_DYEWORKS_AND_ENDGAME.md §4а.9 part 2): drawn figures in the
// style of the village guests (guests.js: native farm primitives, flat fills, full bodies, feet at y=0, the same box), so
// they stand on the far lands map and in a land's sheet like a guest stands in the village. Keys are the land ids.
import {FarmScene} from '/static/scene.js';
import {SvgCtx} from './svg_ctx.js';
import {GUEST_BOX, shadow, poly, curve, eyes, cheeks, smile} from './guests.js';

const ring = (c, x, y, r, col, w = .6) => { c.beginPath(); c.ellipse(x, y, r, r, 0, 0, Math.PI * 2); c.strokeStyle = col; c.lineWidth = w; c.stroke(); };

function varvara(s, c) {   // a grey heron on long legs, a reed basket on her arm, a kerchief
  s.ellipse(1, .6, 8.6, 2.4, shadow);
  // long thin legs with knees, splayed toes
  for (const [x, k] of [[-1.6, -1], [2.4, 1]]) { s.line(x, -15, x + k * .6, -8, '#c9a24f', 1.2); s.line(x + k * .6, -8, x, -1, '#c9a24f', 1.2); }
  for (const x of [-1.6, 2.4]) { s.line(x, -.8, x - 2.4, -.2, '#b38f44', .7); s.line(x, -.8, x + 2.4, -.2, '#b38f44', .7); s.line(x, -.8, x, .4, '#b38f44', .7); }
  // the body: a slim grey drop with darker wing feathers and a pale chest
  curve(c, [[-5.4, -26], ['q', -7.6, -16.4, -2.4, -13.4], [3.6, -13.4], ['q', 7.2, -16.6, 5, -26], ['q', 0, -29.6, -5.4, -26]], '#9eabb4');
  curve(c, [[-5.4, -25.4], ['q', -8.4, -18.2, -5.2, -12.4], ['q', -1.4, -16, -1.8, -24.4]], '#7b8994');
  s.ellipse(1.6, -20.4, 2.6, 5.4, '#d9dfe2');
  for (const y of [-22, -19.4, -16.8]) s.line(.4, y, 2.8, y + .4, '#b9c3c9', .4);
  // the basket on her wing
  s.line(5, -24, 7.6, -17.6, '#9eabb4', 2);
  curve(c, [[5.4, -17.4], [12.6, -17.4], ['q', 12.8, -11.6, 9, -11.2], ['q', 5.2, -11.6, 5.4, -17.4]], '#c9a66a');
  for (const y of [-16, -14.4, -12.8]) s.line(5.8, y, 12.2, y, '#a3824e', .45);
  c.beginPath(); c.moveTo(5.8, -17.4); c.quadraticCurveTo(9, -22, 12.2, -17.4); c.strokeStyle = '#a3824e'; c.lineWidth = .7; c.stroke();
  s.line(7.4, -17.6, 7, -20.6, '#7fa86a', .5); s.line(9.6, -17.6, 10.6, -21, '#7fa86a', .5);
  // the long S-neck and the small head, a blue kerchief knotted under the chin, a black crest, the long yellow beak
  curve(c, [[-1.2, -26.6], ['q', -3.4, -32, .2, -35.4], ['q', 3.4, -38, 1.6, -41], [4.4, -40.6], ['q', 6.4, -36.4, 2.6, -33.4], ['q', .4, -31, 2.4, -26.6]], '#b9c3c9');
  s.ellipse(3, -42.2, 3.6, 3, '#d9dfe2');
  curve(c, [[.4, -43.4], ['q', -3.6, -45.6, -6.4, -44.2], ['q', -3.2, -43.2, -.4, -42]], '#3d4650');
  poly(s, [[5.6, -43], [14.6, -41.6], [5.8, -41]], '#e0b84e');
  s.line(5.8, -42, 14, -41.6, '#b98f34', .3);
  s.ellipse(3.6, -42.8, .7, .8, '#2f2d2c');
  poly(s, [[.2, -39.6], [5.8, -39.6], [4.6, -37.6], [1, -37.6]], '#5f86a8');
  poly(s, [[1.4, -38], [3, -38], [2.6, -35.2], [1.6, -35.8]], '#5f86a8');
}

function baibak(s, c) {   // a steppe marmot standing on guard, a felt hat and a staff with a horsehair tassel
  s.ellipse(1, .6, 9, 2.7, shadow);
  s.ellipse(-3, -1, 2.8, 1.3, '#7a5a3a'); s.ellipse(3.4, -1, 2.8, 1.3, '#7a5a3a');
  // the plump pear body, the sandy belly
  curve(c, [[-6.6, -4], ['q', -9, -16, -4.4, -22], [5, -22], ['q', 9.4, -16, 7, -4], ['q', .2, -1.6, -6.6, -4]], '#c79a62');
  s.ellipse(.6, -10.8, 4.6, 7, '#ead1a4');
  // the paws folded on the belly
  s.ellipse(-1.4, -16, 2, 1.5, '#a87d4c'); s.ellipse(2.8, -16, 2, 1.5, '#a87d4c');
  // the staff with a white horsehair tassel and a blue cloth
  s.line(-7.6, -30, -6.4, -.4, '#8a6a45', 1.1);
  curve(c, [[-7.8, -30.4], ['q', -10.4, -27, -9.2, -24], ['q', -7.6, -26.6, -7.8, -30.4]], '#f2eee4');
  poly(s, [[-7.6, -29], [-4.4, -28.2], [-4.8, -26.4], [-7.4, -27.2]], '#5f86a8');
  s.line(-5.6, -17.4, -6.8, -19, '#c79a62', 2);
  // the head, round ears, cheeks and two buck teeth
  s.ellipse(.6, -26.6, 6.2, 5.6, '#c79a62');
  s.ellipse(-4.4, -30.2, 1.5, 1.3, '#a87d4c'); s.ellipse(5.8, -30.2, 1.5, 1.3, '#a87d4c');
  s.ellipse(.8, -24.2, 3.4, 2.4, '#ead1a4');
  s.ellipse(.8, -25.4, 1.1, .8, '#4a3626');
  poly(s, [[0, -23.4], [1.6, -23.4], [1.6, -21.8], [0, -21.8]], '#f8f5e8');
  eyes(s, -1.6, -27.4, 4.8);
  cheeks(s, -3.4, -25.2, 8.4);
  // the felt steppe hat with a turned-up brim
  curve(c, [[-5, -30.6], ['q', -4.6, -36.8, .8, -37.4], ['q', 6.4, -36.8, 6.6, -30.6]], '#efe6d2');
  poly(s, [[-6, -31.4], [7.6, -31.4], [7, -29.6], [-5.4, -29.6]], '#2f3a4a');
  s.line(.8, -37.4, .8, -38.6, '#2f3a4a', .9);
}

function prokhor(s, c) {   // a badger stonemason: leather apron, a mallet and a chisel, a flat cap, stone dust on his paws
  s.ellipse(1, .6, 9.4, 2.8, shadow);
  s.ellipse(-3.2, -1.2, 2.9, 1.3, '#3f3d3b'); s.ellipse(3.6, -1.2, 2.9, 1.3, '#3f3d3b');
  s.ellipse(.2, -11.2, 8, 9.8, '#7d7a76');
  // the leather apron with a pocket and the chisel in it
  curve(c, [[-5.4, -18.4], [5.8, -18.4], [6.6, -3.4], ['q', .4, -1.8, -6, -3.4]], '#9a6b45');
  poly(s, [[-2.4, -11.6], [3, -11.6], [3, -7.6], [-2.4, -7.6]], '#835a39');
  s.line(-.4, -13.4, .4, -9.6, '#b9c0c6', 1); s.line(-.6, -13.4, -.2, -14.2, '#6a5a44', 1.4);
  s.line(-5.4, -18.4, -2.4, -22, '#7a5030', .6); s.line(5.8, -18.4, 3, -22, '#7a5030', .6);
  // the mallet on his shoulder
  s.line(6.4, -18.6, 9, -12.4, '#7d7a76', 2.8);
  s.line(9.6, -11.8, 12.4, -26, '#8a6a45', 1.2);
  poly(s, [[9.4, -29.6], [15.4, -27.2], [14.4, -24.2], [8.4, -26.6]], '#a9834f');
  s.line(9.4, -29.6, 8.4, -26.6, '#8a6a45', .5);
  s.line(-6.2, -17, -8.4, -11, '#7d7a76', 2.8); s.ellipse(-8.6, -10.4, 1.6, 1.4, '#e3dfd6');
  // the head: white with the two black stripes, a flat brown cap
  s.ellipse(.6, -24.2, 7.2, 6.4, '#f1ede6');
  curve(c, [[-5.2, -27.4], ['q', -4.4, -31, -2.2, -30.2], ['q', -.6, -25, -1.2, -21], ['q', -4, -22.6, -5.2, -27.4]], '#2f2d2c');
  curve(c, [[6.4, -27.4], ['q', 5.6, -31, 3.4, -30.2], ['q', 1.8, -25, 2.4, -21], ['q', 5.2, -22.6, 6.4, -27.4]], '#2f2d2c');
  s.ellipse(-2.4, -25.8, .8, .8, '#f1ede6'); s.ellipse(3.6, -25.8, .8, .8, '#f1ede6');
  s.ellipse(.6, -20.6, 1.4, 1, '#2f2d2c');
  curve(c, [[-5.6, -29], ['q', -4.8, -33.6, .8, -33.4], ['q', 6.6, -33.4, 7, -29]], '#6e5034');
  poly(s, [[-6.2, -29.6], [10.4, -29.2], [9.6, -27.8], [-5.8, -28.2]], '#5a4029');
}

function barkhan(s, c) {   // a camel caravan master: a striped robe, a turban, a bell on a cord, the two humps behind
  s.ellipse(1, .6, 9.6, 2.8, shadow);
  // the humps behind the shoulders
  s.ellipse(-5.6, -26, 4, 3.6, '#c99a5e'); s.ellipse(-2, -28, 3.6, 3.2, '#d2a76a');
  // long legs in loose trousers, broad feet
  s.line(-2.8, -10, -3, -1.6, '#3f5372', 3); s.line(3.2, -10, 3.4, -1.6, '#3f5372', 3);
  s.ellipse(-3.2, -.9, 3.2, 1.3, '#a8805a'); s.ellipse(3.8, -.9, 3.2, 1.3, '#a8805a');
  // the striped robe with a sash
  poly(s, [[-5.4, -26], [6, -26], [7.6, -8.6], [-7, -8.6]], '#c75b45');
  for (const x of [-3.4, 0, 3.4]) s.line(x - .4, -25.6, x - .8 + x * .14, -8.8, '#e7c66a', .9);
  poly(s, [[-6.2, -17.6], [6.8, -17.6], [7, -15.6], [-6.4, -15.6]], '#2f5a6e');
  poly(s, [[5, -16.4], [7.2, -16.4], [8, -11.4], [6.2, -11.6]], '#2f5a6e');
  // the bell on a cord in his hand
  s.line(5.6, -24.6, 8.8, -17.6, '#c75b45', 2.6); s.ellipse(9, -17, 1.3, 1.3, '#c99a5e');
  s.line(9, -16, 9.2, -13.6, '#6a4a30', .45);
  poly(s, [[8.2, -13.6], [10.2, -13.6], [10.8, -10.6], [7.6, -10.6]], '#c9a43a'); s.ellipse(9.2, -10.2, .6, .5, '#8a6a20');
  s.line(-5, -24.6, -7, -17, '#c75b45', 2.6); s.ellipse(-7.2, -16.4, 1.3, 1.3, '#c99a5e');
  // the long neck, the head held high, heavy eyelids, the split lip
  curve(c, [[-1.4, -25.6], ['q', -2.4, -31, 0, -34.6], [4, -34.4], ['q', 3, -30, 3.6, -25.6]], '#d2a76a');
  s.ellipse(2.6, -37.4, 5, 4, '#d2a76a');
  curve(c, [[4.6, -38.6], ['q', 10.6, -38.4, 10.4, -35.2], ['q', 9.8, -32.6, 5, -34.4]], '#d9b27a');
  s.line(9.4, -34.8, 10.4, -34.6, '#7a5a3a', .5); s.ellipse(9.2, -37, .6, .4, '#5a4029');
  s.ellipse(3.6, -38.4, .9, .6, '#2f2d2c'); s.line(2.4, -39.2, 4.8, -39.2, '#a8805a', .7);
  s.ellipse(-1.6, -38, 1, 1.6, '#c99a5e');
  // the turban with a loose tail
  curve(c, [[-2.4, -39.8], ['q', -2.8, -45.4, 2.6, -45.6], ['q', 7.8, -45.4, 7.4, -40.2], ['q', 2.4, -41.4, -2.4, -39.8]], '#f2ead8');
  s.line(-1.6, -42, 7, -42.8, '#dccfb4', .6); s.line(-1.2, -43.8, 6.6, -44.2, '#dccfb4', .6);
  s.ellipse(2.8, -42.6, 1, 1, '#2f5a6e');
  curve(c, [[-2.2, -41], ['q', -6, -38, -5.4, -33.6], ['q', -3.4, -36.4, -1.6, -39.4]], '#f2ead8');
}

function kuzma(s, c) {   // a cormorant lighthouse keeper: a pea coat, a peaked cap, a brass spyglass
  s.ellipse(1, .6, 8.8, 2.6, shadow);
  // dark webbed feet
  for (const x of [-2.6, 3]) { poly(s, [[x - 2.6, -.2], [x + 2.6, -.2], [x, -2.4]], '#3a3a36'); s.line(x, -2.4, x, -5, '#3a3a36', 1.2); }
  // the black-green body in a navy pea coat with brass buttons
  s.ellipse(.2, -14, 7.2, 10.4, '#2f3836');
  poly(s, [[-6.6, -20], [6.8, -20], [7.4, -5.2], [-7, -5.2]], '#2f3f5e');
  poly(s, [[-1, -20], [1.4, -20], [.4, -12]], '#e9e4d6');
  for (const y of [-17, -13.6, -10.2]) { s.ellipse(-2, y, .7, .7, '#d8b45c'); s.ellipse(2.6, y, .7, .7, '#d8b45c'); }
  // the spyglass under his wing
  s.line(5.8, -18, 8.4, -11.4, '#2f3f5e', 2.8);
  poly(s, [[6.8, -11.4], [13.6, -16.6], [14.6, -15.2], [7.8, -10]], '#c9a43a');
  poly(s, [[12.6, -17.4], [15, -19.2], [16.2, -17.6], [13.8, -15.8]], '#b08a2a');
  s.ellipse(15.6, -18.4, .7, .7, '#a6cdbf');
  s.line(-5.8, -18.6, -7.4, -10.6, '#2f3f5e', 2.6);
  // the neck and head: dark, a white throat patch, the green eye, the long hooked beak
  curve(c, [[-2.4, -20.4], ['q', -3.2, -26.4, -.6, -29.6], [3.4, -29.6], ['q', 4.2, -25.6, 2.6, -20.4]], '#2f3836');
  s.ellipse(1.6, -24.2, 1.8, 2.6, '#e9e4d6');
  s.ellipse(1, -31.4, 4.4, 3.8, '#2f3836');
  poly(s, [[3.6, -32.2], [12.4, -31.6], [12.8, -30.2], [3.8, -30.2]], '#9a8a6a');
  curve(c, [[12, -31.8], ['q', 14, -31.4, 12.8, -29.4], [12.2, -30.2]], '#7a6a4a');
  s.ellipse(2.4, -32.2, 1.1, 1.1, '#5aa36a'); s.ellipse(2.5, -32.2, .5, .6, '#1f2a24');
  // the peaked keeper's cap with a brass badge
  curve(c, [[-3.4, -33.4], ['q', -3.6, -38, 1, -38.2], ['q', 5.8, -38, 5.6, -33.6]], '#2f3f5e');
  poly(s, [[-3.8, -34.4], [6, -34.4], [5.8, -33], [-3.6, -33]], '#e9e4d6');
  poly(s, [[1.2, -34], [8.6, -33.2], [6.2, -32.2], [1, -32.8]], '#1f2a3c');
  s.ellipse(1, -36, .9, .7, '#d8b45c');
}

function elisey(s, c) {   // a mountain goat shepherd: curled horns, a white beard, a crook, a bell at his neck, a felt cloak
  s.ellipse(1, .6, 9.2, 2.7, shadow);
  // hooves
  s.line(-2.8, -9, -2.8, -1.6, '#8e8676', 2.2); s.line(3.2, -9, 3.2, -1.6, '#8e8676', 2.2);
  poly(s, [[-4.4, -1.8], [-1.2, -1.8], [-1.4, 0], [-4.2, 0]], '#3f3a34'); poly(s, [[1.6, -1.8], [4.8, -1.8], [4.6, 0], [1.8, 0]], '#3f3a34');
  // the shaggy body under a grey felt cloak
  s.ellipse(.2, -15, 7.2, 8.8, '#e9e2d2');
  poly(s, [[-6.8, -22.6], [6.8, -22.6], [8.4, -8.4], [-8.2, -8.4]], '#7f8a8e');
  for (const x of [-6.6, -2.4, 2, 6.2]) poly(s, [[x - 1.6, -8.6], [x + 1.6, -8.6], [x, -6.8]], '#7f8a8e');
  poly(s, [[-1.6, -22.6], [2, -22.6], [1.4, -10], [-1, -10]], '#e9e2d2');
  // the crook
  s.line(-8.4, -33, -7.4, -.4, '#8a6a45', 1.2);
  c.beginPath(); c.moveTo(-8.4, -33); c.quadraticCurveTo(-9, -37.6, -12, -36.6); c.quadraticCurveTo(-13.6, -35.4, -12, -33.6); c.strokeStyle = '#8a6a45'; c.lineWidth = 1.2; c.lineCap = 'round'; c.stroke();
  s.line(-6, -20.6, -7.8, -17, '#7f8a8e', 2.4); s.ellipse(-8, -16.6, 1.3, 1.2, '#e9e2d2');
  // the head: long face, curled horns, a white beard, the bell
  curve(c, [[-3.4, -32], ['q', -3.8, -24.8, .8, -22.6], ['q', 5.2, -24.8, 4.8, -32], ['q', .6, -35.4, -3.4, -32]], '#e9e2d2');
  curve(c, [[-1.4, -24.6], ['q', .8, -16.4, 3.2, -24.6]], '#f8f5ee');
  s.ellipse(.8, -26.2, 1.4, .9, '#b9a89a');
  eyes(s, -1.4, -29.4, 4.4);
  for (const k of [-1, 1]) {
    const x = .8 + k * 2.4;
    c.beginPath(); c.moveTo(x, -33.4); c.quadraticCurveTo(x + k * 6.6, -40.6, x + k * 8.4, -33.6); c.quadraticCurveTo(x + k * 7.8, -30.2, x + k * 5.4, -31.8);
    c.strokeStyle = '#a99a7e'; c.lineWidth = 2; c.lineCap = 'round'; c.stroke();
    s.ellipse(x + k * 4.6, -31.2, 1.8, .9, '#e9e2d2');
  }
  s.line(-.6, -22.2, 2.2, -22.2, '#8a6a45', .8);
  poly(s, [[-.2, -22], [1.8, -22], [2.4, -19], [-.8, -19]], '#c9a43a');
}

function kedrych(s, c) {   // a chipmunk trapper: stripes, full cheeks, a cap with ear flaps, a birch-bark pannier of cones
  s.ellipse(1, .6, 8.4, 2.5, shadow);
  // the bushy tail up behind
  curve(c, [[-3, -6], ['c', -10.4, -8, -11.6, -20, -7, -24], ['c', -6.6, -18, -4.4, -12, -1, -9]], '#b5733a');
  s.line(-7.6, -21.4, -4.4, -10, '#e9c79a', .8);
  s.ellipse(-2.6, -1, 2.4, 1.1, '#6a4428'); s.ellipse(3, -1, 2.4, 1.1, '#6a4428');
  s.ellipse(.2, -10.4, 6, 8, '#c4843e');
  s.ellipse(.8, -9.6, 3.6, 5.8, '#f1dfbd');
  // the birch-bark pannier on his back, cones on top
  curve(c, [[-9.4, -18.6], [-3.6, -18.6], ['q', -3, -12, -3.8, -8.6], ['q', -6.6, -7.6, -9, -8.6], ['q', -9.8, -12, -9.4, -18.6]], '#ece6d6');
  for (const [x, y] of [[-8.4, -16.6], [-6, -15.2], [-7.6, -12.8], [-5, -11.6], [-8, -10.2]]) s.line(x, y, x + 1.4, y, '#4a443c', .55);
  poly(s, [[-9.6, -19.4], [-3.4, -19.4], [-3.4, -18], [-9.6, -18]], '#c9b48a');
  s.line(-3.8, -18.8, 2.6, -21.6, '#8a6a45', .8);                    // the strap over his shoulder
  for (const [x, y] of [[-8, -20.4], [-5.6, -20.8], [-6.8, -22]]) { s.ellipse(x, y, 1.4, 1.8, '#8a5a34'); s.line(x - 1, y, x + 1, y, '#6a4428', .3); }
  // paws holding a cone to the chest
  s.ellipse(2.6, -13.6, 1.8, 2.2, '#8a5a34'); s.line(1.6, -13.6, 3.6, -13.6, '#6a4428', .3);
  s.ellipse(1.2, -12.6, 1.4, 1.1, '#a8663a'); s.ellipse(4, -12.6, 1.4, 1.1, '#a8663a');
  // the head: three dark stripes, puffed cheeks full of nuts
  s.ellipse(.8, -22.6, 6.2, 5.6, '#c4843e');
  s.ellipse(-3, -21, 3, 2.6, '#f1dfbd'); s.ellipse(4.8, -21, 3, 2.6, '#f1dfbd');
  s.line(.8, -27.8, .8, -24.8, '#5a3620', 1); s.line(-1.6, -27, -2.2, -24.6, '#5a3620', .8); s.line(3.2, -27, 3.8, -24.6, '#5a3620', .8);
  s.line(-2.6, -23.6, -.8, -23.4, '#f1dfbd', .6); s.line(2.4, -23.4, 4.2, -23.6, '#f1dfbd', .6);
  eyes(s, -1.4, -23, 4.6);
  s.ellipse(.9, -20.6, .8, .6, '#4a2a1a');
  smile(c, .9, -19.6, 2, '#7a4a30');
  // the cap with ear flaps
  curve(c, [[-4.6, -25.6], ['q', -4.6, -31.6, .8, -31.6], ['q', 6.2, -31.6, 6.2, -25.6]], '#6a5a8a');
  curve(c, [[-5, -26], ['q', -6, -22.4, -4.4, -20.6], ['q', -3.6, -23.4, -3.4, -26]], '#6a5a8a');
  curve(c, [[6.6, -26], ['q', 7.6, -22.4, 6, -20.6], ['q', 5.2, -23.4, 5, -26]], '#6a5a8a');
  poly(s, [[-5, -26.6], [6.6, -26.6], [6.4, -25.2], [-4.8, -25.2]], '#ece6d6');
  s.ellipse(.8, -31.8, 1.2, 1, '#ece6d6');
}

function lunya(s, c) {   // a little bat, the astronomer's pupil: wings like a cloak, round glasses, a rolled star chart
  s.ellipse(1, .6, 8, 2.4, shadow);
  s.line(-1.6, -5, -1.8, -1, '#4a4458', 1.4); s.line(2.6, -5, 2.8, -1, '#4a4458', 1.4);
  s.ellipse(-2, -.7, 1.8, .8, '#3a3446'); s.ellipse(3.2, -.7, 1.8, .8, '#3a3446');
  // the wings wrapped like a cloak, scalloped at the hem, a star pin
  curve(c, [[-2, -22], ['q', -10.8, -20, -9.8, -6.4], [-7.6, -8], [-6, -4.8], [-3.6, -6.8], [-1.4, -4], [.8, -6.6], [3, -4], [5.2, -6.8], [7.6, -4.8],
    [9.2, -8], [11.2, -6.4], ['q', 12.6, -20, 3.6, -22]], '#4f466a');
  curve(c, [[-2, -22], ['q', -6, -18, -5.8, -8], [-3.6, -6.8], ['q', -3.2, -15, .6, -21]], '#5f567e');
  poly(s, [[.6, -20.4], [1.2, -19.2], [2.6, -19.1], [1.5, -18.3], [1.9, -17], [.6, -17.8], [-.7, -17], [-.3, -18.3], [-1.4, -19.1], [0, -19.2]], '#e8c66a');
  // the rolled star chart peeking out
  poly(s, [[5, -14.4], [12.6, -16.2], [13, -14.6], [5.4, -12.8]], '#e9dfc4');
  s.ellipse(12.8, -15.4, .9, .9, '#c9b78e');
  for (const x of [7, 9, 11]) s.ellipse(x, -14.6 + (x - 7) * -.2, .35, .35, '#5f86a8');
  // the head: big ears, soft fur, round glasses
  poly(s, [[-4.6, -27], [-6.6, -35.4], [-1.4, -29.4]], '#4a4458'); poly(s, [[-4.4, -28.2], [-5.6, -33.4], [-2.4, -29.6]], '#c9a6c8');
  poly(s, [[3, -29.4], [8.2, -35.4], [6.4, -27]], '#4a4458'); poly(s, [[4, -29.6], [7.2, -33.4], [6, -28.2]], '#c9a6c8');
  s.ellipse(.8, -25, 6.2, 5.4, '#5a5270');
  s.ellipse(.8, -23.2, 3.4, 2.4, '#7a7090');
  s.ellipse(-1.3, -25.4, 1, 1.1, '#f8f5e8'); s.ellipse(2.9, -25.4, 1, 1.1, '#f8f5e8');
  s.ellipse(-1.2, -25.2, .55, .65, '#2f2d2c'); s.ellipse(3, -25.2, .55, .65, '#2f2d2c');
  ring(c, -1.3, -25.4, 2, '#d8b45c', .5); ring(c, 2.9, -25.4, 2, '#d8b45c', .5);
  s.line(.7, -25.4, .9, -25.4, '#d8b45c', .5);
  s.ellipse(.8, -22.8, .9, .5, '#3a3446');
  poly(s, [[-.2, -21.8], [.4, -21.8], [.1, -20.8]], '#f8f5e8'); poly(s, [[1.2, -21.8], [1.8, -21.8], [1.5, -20.8]], '#f8f5e8');
}

export const LAND_GUIDES = {flood_meadows: varvara, steppe_kurgan: baibak, stone_quarry: prokhor, south_caravan: barkhan,
  sea_coast: kuzma, mountain_pasture: elisey, north_taiga: kedrych, old_observatory: lunya};
export const LAND_GUIDE_NAMES = {flood_meadows: 'Цапля Варвара', steppe_kurgan: 'Сурок Байбак', stone_quarry: 'Барсук Прохор',
  south_caravan: 'Верблюд Бархан', sea_coast: 'Баклан Кузьма', mountain_pasture: 'Горный козёл Елисей',
  north_taiga: 'Бурундук Кедрыч', old_observatory: 'Летучая мышь Луня'};

export function landGuideSvgs() {
  const out = {};
  for (const [id, draw] of Object.entries(LAND_GUIDES)) {
    const c = new SvgCtx('lg' + id.slice(0, 3)), s = Object.create(FarmScene.prototype);
    s.c = c; s.time = 0; s.motion = false; s.inStatic = true; s.shadowLevel = 0;
    draw(s, c);
    out[id] = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${GUEST_BOX}" class="bc-art" aria-hidden="true" focusable="false">${c.svg()}</svg>`;
  }
  return out;
}
