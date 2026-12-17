const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');

const ROOT=path.join(__dirname,'../..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const load=()=>import(pathToFileURL(path.join(ROOT,'qw_farm/static/decor_buffs.js')).href);

test('a decor buff reaches only fitting objects within its radius (owner 2026-12-17)',async()=>{
 const D=await load();
 const flowers={kind:'group',target:'flowers',crops:['sunflower','poppy'],radius:1,pct:5};
 const deco={id:'d',type:'flowerbed',x:4,y:4,w:1,h:1};
 const objs=[deco,{id:'a',type:'plot',x:5,y:5,w:1,h:1,crop:{id:'sunflower'}},{id:'b',type:'plot',x:6,y:6,w:1,h:1,crop:{id:'poppy'}},
  {id:'c',type:'plot',x:3,y:4,w:1,h:1,crop:{id:'wheat'}},{id:'e',type:'plot',x:4,y:5,w:1,h:1,crop:null}];
 assert.deepEqual(D.reached(flowers,deco,objs,'d').map(o=>o.id),['a']);
 assert.deepEqual(D.reached({kind:'beds',target:'',radius:1},deco,objs,'d').map(o=>o.id),['a','c','e']);
 assert.equal(D.fits({kind:'workshop',target:'kitchen'},{type:'kitchen'}),true);
 assert.equal(D.fits({kind:'tree',target:'cherry'},{type:'tree',species:'apple'}),false);
 assert.deepEqual(D.aura({radius:2},{x:0,y:1,w:2,h:2},8),{x:0,y:0,w:4,h:5});
});

test('the placement shows the aura, the panels and the catalogue show the buff',()=>{
 const app=read('qw_farm/static/app.js'),scene=read('qw_farm/static/scene.js'),map=read('qw_farm/static/scene_map.js');
 assert.ok(app.includes('buff:S.catalog?.decor_buffs?.[obj?.type||spec.id]||null'));
 assert.ok(app.includes("el('small',buff.short,'catalog-buff')"));
 assert.ok(app.includes('DECOR.reached(buff,o,S.me.objects,o.id)'));
 assert.ok(scene.includes('decorReached(b,obj,this.farm.objects,this.placement.ignore)'));
 assert.ok(map.includes('catalog.decor_buffs?.[type]'));
 assert.ok(read('qw_farm/api.py').includes("'decor_buffs.js'"));
});
