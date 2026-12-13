// «Лавка Филиныча» (qw_farm/feather_shop.py) on the client: the shop in the week card, bought decor in the catalogue,
// Филиныч dressed in the hint bubble, on cards and in the village, and a drawing for every item.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');

const root=path.join(__dirname,'..','..');
const STATIC=path.join(root,'qw_farm/static');
const app=fs.readFileSync(path.join(STATIC,'app.js'),'utf8');
const catalogPy=fs.readFileSync(path.join(root,'qw_farm/catalog.py'),'utf8');
const shopBlock=catalogPy.slice(catalogPy.indexOf('FEATHER_SHOP = {'),catalogPy.indexOf('\n}\n',catalogPy.indexOf('FEATHER_SHOP = {')));
const decorIds=[...shopBlock.matchAll(/'(\w+)':\s+dict\([^)]*kind='decor'/g)].map(m=>m[1]);
const looks=[...shopBlock.matchAll(/kind='outfit', look='(\w+)'/g)].map(m=>m[1]);

test('the shop sells four outfits and four pieces of decor',()=>{
 assert.deepEqual(looks,['scarf','glasses','top_hat','star_hat']);
 assert.deepEqual(decorIds,['dog_statue','bear_statue','golden_peacock','golden_fountain']);
});

test('every piece of decor has its own drawing on the scene',async()=>{
 const E=await import(pathToFileURL(path.join(STATIC,'scene_expansion.js')).href);
 for(const type of decorIds){
  const colours=[],c=new Proxy({},{get:(t,k)=>k in t?t[k]:()=>{},set:(t,k,v)=>{if(k==='fillStyle')colours.push(v);t[k]=v;return true;}});
  const s={c,time:0,shadow(){},ellipse:(x,y,a,b,col)=>colours.push(col),poly:(p,col)=>colours.push(col),line:(a,b,x,y,col)=>colours.push(col)};
  assert.equal(E.specialDecor(s,{type,x:0,y:0,w:1,h:1},{x:0,y:0}),true,type);
  assert.ok(colours.length>20,`${type} is drawn, not a placeholder`);
 }
 assert.match(fs.readFileSync(path.join(root,'qw_farm/api.py'),'utf8'),/'feather_shop_art\.js','feather_outfits\.js'/,'the server serves both modules');
});

test('every outfit is an overlay for the village figure and for the avatar',async()=>{
 const O=await import(pathToFileURL(path.join(STATIC,'feather_outfits.js')).href);
 for(const look of looks){
  assert.match(O.FIGURE[look],/^<path /,look);assert.match(O.AVATAR[look],/^<path /,look);
  assert.doesNotMatch(O.FIGURE[look]+O.AVATAR[look],/style=|<script|<image/,'plain shapes only (CSP)');
 }
});

test('bought decor shows in the catalogue, free and once per farm; the rest stays out of it',async()=>{
 const N=await import(pathToFileURL(path.join(STATIC,'farm_nav.js')).href);
 const spec={id:'golden_fountain',name:'Золотой фонтан',cost:0,level:1,w:2,h:2,decor:true,shop:true,source:'«Лавка Филиныча»: 60 золотых перьев'};
 const catalog={crops:{},buildings:{golden_fountain:spec}};
 const me=owned=>({level:1,coins:0,secrets:[],economy:{unlocked:[]},merchant:{curios:[]},feather_shop:{items:[{id:'golden_fountain',owned}],wear:[]}});
 const entry=(m,objects=[])=>N.catalogEntries(catalog,m,objects).find(e=>e.id==='golden_fountain');
 assert.equal(entry(me(false)),undefined);
 const open=entry(me(true));
 assert.equal(open.locked,false);assert.equal(open.poor,false);assert.equal(open.section,'decor');
 const placed=entry(me(true),[{type:'golden_fountain',x:1,y:1,w:2,h:2}]);
 assert.equal(placed.locked,true);assert.equal(placed.lock,'Уже стоит на ферме');
 assert.match(app,/if\(e\.spec\?\.shop\)return 'твоё · бесплатно';/);
 assert.match(app,/const repeatable=[^\n]*!b\.statue&&!b\.shop\)/);
});

test('the shop sits in the week card under the wallet; buying asks first, outfits go on and off',()=>{
 const fn=app.slice(app.indexOf('function renderFeathers'),app.indexOf('function syncWeekHint'));
 assert.match(fn,/renderFeatherShop\(gf,box\);/);
 assert.match(fn,/function buyFeatherItem\(it\)\{\s*modal\(`Купить «\$\{it\.name\}»\?`/);
 assert.match(fn,/command\('shop_buy',\{item:it\.id\}\)/);
 assert.match(fn,/command\('shop_wear',\{item:it\.id,on:!it\.worn\}\)/);
 assert.match(fn,/r\.amount>0\?'\+':'−'/,'a purchase reads as a minus in the journal');
});

test('Филиныч wears the outfits in the hint bubble, on the cards and in the village',()=>{
 assert.match(app,/face\.append\(npcIcon\('Филиныч'\)\)/);
 assert.match(app,/AVATARS\[title\]\?npcIcon\(title\):/);
 assert.match(app,/:dressResident\(npc,roamingArt\);/);
 assert.match(app,/const sig=JSON\.stringify\(\[S\.me\.id,[^\n]*,filinychLooks\(\),winterOn\(\)\]\);/,'the village redraws when he changes');
 assert.match(app,/n\.setAttribute\('viewBox','0 0 40 40'\);n\.insertAdjacentHTML\('beforeend'/,'the avatar overlay in the symbol\'s own units');
});

test('New Year: every village resident has winter clothes, worn only while the New Year decoration is on',async()=>{
 const {WINTER}=await import(pathToFileURL(path.join(STATIC,'winter_outfits.js')).href);
 const figures=app.slice(app.indexOf('const VILLAGE_RESIDENT_FIGURES='),app.indexOf('\n',app.indexOf('const VILLAGE_RESIDENT_FIGURES=')));
 const names=[...figures.matchAll(/"([^"]+)":\[\[/g)].map(m=>m[1]);
 assert.ok(names.length>=11);
 assert.deepEqual(Object.keys(WINTER).sort(),names.slice().sort(),'one overlay per resident figure, by the game name');
 for(const [n,svg] of Object.entries(WINTER))assert.match(svg,/^<path /,`${n}: plain SVG markup`);
 assert.match(app,/d\?\.festivalDecor==='on'&&d\?\.festival==='new_year'/);
 assert.match(app,/const WINTER_SWAP=\['scarf','top_hat','star_hat'\]/,'the festival hat and scarf replace bought ones; glasses stay');
 assert.ok(fs.readFileSync(path.join(root,'qw_farm/api.py'),'utf8').includes("'winter_outfits.js'"),'the module is served');
});
