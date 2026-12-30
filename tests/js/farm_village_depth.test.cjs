'use strict';
// What stands on the village map is stacked by its foot line, among the walking figures (owner 2026-12-30: at New Year the player
// walked over the fir, the four guests by the pond lay over everyone, the clouds lay on the snow under the stalls).
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const stat=path.join(__dirname,'../../qw_farm/static');
const app=fs.readFileSync(path.join(stat,'app.js'),'utf8'),css=fs.readFileSync(path.join(stat,'style.css'),'utf8'),santa=fs.readFileSync(path.join(stat,'santa-battle.css'),'utf8');
const value=name=>{const i=app.indexOf(`const ${name}=`)+name.length+7;let d=0,j=i;for(;;j++){const c=app[j];if(c==='['||c==='{')d++;else if((c===']'||c==='}')&&!--d)break;}return eval('('+app.slice(i,j+1)+')');};
const fn=name=>{const i=app.indexOf(`function ${name}(`);return app.slice(i,app.indexOf('\nfunction ',i+1));};

test('the fir and the snowmen are pieces with a foot line and a box, their light with them',()=>{
 const svg=fs.readFileSync(path.join(stat,'village-fest-new_year.svg'),'utf8');
 const pieces=[...svg.matchAll(/<g class="vf-piece" data-foot="([^"]+)" data-box="([^"]+)"[^>]*><g class="vf-decor">/g)].map(m=>({foot:+m[1],box:m[2].split(' ').map(Number)}));
 assert.equal(pieces.length,3,'the fir, the snowman by the well, the snowman with the plate');
 for(const {foot,box:[x,y,w,h]} of pieces){
  assert.ok(x>=0&&y>=0&&x+w<=2400&&y+h<=1800,'inside the world');
  assert.ok(foot>y&&foot<=y+h+2,`the foot ${foot} is at the bottom of ${[x,y,w,h]}`);
 }
 const feet=value('VILLAGE_BUILD').feet,fir=pieces.reduce((a,b)=>a.box[3]>b.box[3]?a:b);
 assert.ok(Object.values(feet).every(y=>y>fir.foot),'every stall stands in front of the fir');
 assert.match(fn('villageFestPieces'),/villageStand\(n,\+g\.dataset\.foot\)/);
 assert.match(app,/if\(stale\.length\)villageFestPieces\(id\);syncVillageOwn\(\);/);
 assert.match(css,/:root:not\(\[data-farm-theme=night\]\) \.village-fest-piece \.vf-night\{display:none\}/);
});
test('stalls, the cart, the guests and Jack are stacked by their feet, nothing by a fixed z-index',()=>{
 assert.match(app,/function villageStand\(n,y\)\{n\.dataset\.foot=String\(y\);n\.style\.zIndex=String\(villageDepth\(y\/18\)\);return n;\}/);
 const build=value('VILLAGE_BUILD'),merchant=value('VILLAGE_MERCHANT');
 assert.deepEqual(Object.keys(build.feet).sort(),[...build.stalls].sort());
 for(const id of build.stalls){const [,y,,h]=build.boxes[`stall-${id}-open`];assert.ok(build.feet[id]>y+h/2&&build.feet[id]<=y+h,id);}
 assert.ok(merchant.stand>merchant.cart[1]&&merchant.stand<=merchant.cart[1]+merchant.cart[3]);
 assert.ok(merchant.stand<merchant.foot[1],'Сорока stands in front of her cart');
 assert.match(app,/villageStand\(rider,580\.6\)/);assert.match(app,/villageStand\(guests,1216\.58\)/);
 assert.doesNotMatch(santa,/\.village-santa-guests\{[^}]*z-index/);assert.doesNotMatch(css,/\.village-horseman\{[^}]*z-index/);
 // over the night tint now, so each takes the tint's colour itself
 const night=css.match(/:root\[data-farm-theme=night\] :is\(([^)]*(?:\([^)]*\))?[^)]*)\)\{filter:url\(#vga-night\)\}/)?.[1]||'';
 for(const part of ['.village-fest-piece .vf-decor','.village-build-base>svg[data-foot]','.village-merchant-base .vm-base'])assert.ok(night.includes(part),part);
});
test('clouds and birds fly over everything that stands and under the signs; a cloud is not cut by its box',()=>{
 const air=fn('villageAir');assert.match(air,/vfx-cloud/);assert.match(air,/vfx-birds/);
 assert.doesNotMatch(fn('villageFx').slice(0,fn('villageFx').indexOf('// What flies')),/vfx-(cloud|birds)/);
 assert.match(app,/player,villageAir\(\),villageHoverLabel\(\)\);/);
 const z=+css.match(/\.village-air\{z-index:(\d+)\}/)[1];assert.ok(z>1010&&z<1050,'over villageDepth(100), under the chosen resident and the signs');
 const lobes=[...css.match(/\n\.vfx-cloud\{([^}]*)\}/)[1].matchAll(/radial-gradient\((\d+)% (\d+)% at (\d+)% (\d+)%/g)].map(m=>m.slice(1).map(Number));
 assert.ok(lobes.length>=3);
 for(const [rx,ry,x,y] of lobes)assert.ok(x-rx>=0&&x+rx<=100&&y-ry>=0&&y+ry<=100,`lobe ${[rx,ry,x,y]} is cut`);
});
test('nobody stands behind a lantern: figures are drawn over the map picture, its lamps included',()=>{
 const lamps=value('VILLAGE_LIGHTS').filter(l=>l[2]==='l'),spots=[...Object.entries(value('VILLAGE_SPOTS')),...value('VILLAGE_VISITOR_SPOTS').map((s,i)=>[`guest ${i}`,s])];
 assert.ok(lamps.length>20&&spots.length>10);
 for(const [who,[px,py]] of spots)for(const [lx,ly] of lamps){
  const x=px*24,y=py*18,foot=ly+42;   // the lamp head is 43 units over its foot (village.js lamp)
  assert.ok(!(Math.abs(lx-x)<20&&foot>y+4&&ly-9<y),`${who} at ${Math.round(x)},${Math.round(y)} covers the lamp ${lx},${ly}`);
 }
});
