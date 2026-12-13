const {test}=require('node:test');const assert=require('node:assert/strict');const path=require('node:path');const {pathToFileURL}=require('node:url');const fs=require('node:fs');
// «Дальние земли» map (qw_farm/static/far_lands_map.js, §4а.9): where a trip's cart stands, which way it looks, and that the
// generated manifest (scripts/art/village/build_far_lands.py --install) gives every land a road, a plate and its fog.
const load=()=>import(pathToFileURL(path.join(__dirname,'../../qw_farm/static/far_lands_map.js')).href);
const LANDS=['flood_meadows','steppe_kurgan','stone_quarry','south_caravan','sea_coast','mountain_pasture','north_taiga','old_observatory'];

test('a cart goes out, stays at the land and comes back; a finished trip waits outside the village',async()=>{
 const {cartLeg}=await load();
 // expedition: 40 % out, 20 % there, 40 % back
 assert.deepEqual(cartLeg('expedition',0,100,0),{d:0,leg:'out'});
 assert.deepEqual(cartLeg('expedition',0,100,20),{d:.5,leg:'out'});
 assert.deepEqual(cartLeg('expedition',0,100,50),{d:1,leg:'stay'});
 assert.equal(cartLeg('expedition',0,100,80).leg,'back');
 assert.ok(Math.abs(cartLeg('expedition',0,100,80).d-.5)<1e-9);
 assert.deepEqual(cartLeg('expedition',0,100,100),{d:.06,leg:'home'});
 assert.deepEqual(cartLeg('expedition',0,100,5000),{d:.06,leg:'home'});
 // land work: a short way there, most of the time at the land
 assert.equal(cartLeg('land',0,100,10).leg,'out');
 assert.equal(cartLeg('land',0,100,50).leg,'stay');
 assert.equal(cartLeg('land',0,100,90).leg,'back');
 // a clock behind the start (a fresh trip, server offset) keeps the cart at the village
 assert.deepEqual(cartLeg('expedition',100,200,90),{d:0,leg:'out'});
});

test('a point along a road and the road direction there',async()=>{
 const {pathAt}=await load();
 const pts=[[0,0],[100,0],[100,100]];
 assert.deepEqual(pathAt(pts,0),{x:0,y:0,dx:100,dy:0});
 assert.deepEqual(pathAt(pts,.25),{x:50,y:0,dx:100,dy:0});
 assert.deepEqual(pathAt(pts,.75),{x:100,y:50,dx:0,dy:100});
 assert.deepEqual(pathAt(pts,1),{x:100,y:100,dx:0,dy:100});
 assert.deepEqual(pathAt(pts,2),pathAt(pts,1));
});

test('the cart sprite faces the way it drives: up or down the screen, mirrored for leftwards',async()=>{
 const {cartPlace}=await load();
 const upRight=[[0,100],[100,0]];          // from the village (bottom left) up and right
 let c=cartPlace(upRight,'expedition',0,100,10);
 assert.equal(c.view,'up');assert.equal(c.flip,false);assert.equal(c.moving,true);
 c=cartPlace(upRight,'expedition',0,100,80);   // coming back: down and left
 assert.equal(c.view,'down');assert.equal(c.flip,true);assert.equal(c.moving,true);
 c=cartPlace(upRight,'expedition',0,100,50);
 assert.equal(c.leg,'stay');assert.equal(c.moving,false);
 c=cartPlace(upRight,'expedition',0,100,120);
 assert.equal(c.leg,'home');assert.equal(c.moving,false);assert.equal(c.view,'down');
});

test('the land of a route: an expedition is its own land, a land work names its expedition',async()=>{
 const {landOf}=await load();
 assert.equal(landOf({id:'sea_coast',kind:'expedition'}),'sea_coast');
 assert.equal(landOf({id:'coast_net',kind:'land',land:'sea_coast'}),'sea_coast');
 assert.equal(landOf(undefined),undefined);
});

test('the manifest: every land has a plate in the world, its fog and a road from the village that ends at it',async()=>{
 const {FAR_LANDS,LAND_ICONS}=await load();
 assert.deepEqual(Object.keys(FAR_LANDS.lands).sort(),[...LANDS].sort());
 const fogIds=[...FAR_LANDS.fog.matchAll(/id="fog-([a-z_]+)"/g)].map(m=>m[1]).sort();
 assert.deepEqual(fogIds,[...LANDS,'beyond'].sort());   // 'beyond': the fog over the pass, lifted by the finale of «Карта звездочёта»
 const [vx,vy]=FAR_LANDS.village;
 for(const id of LANDS){
  const land=FAR_LANDS.lands[id],[px,py]=land.plate,road=FAR_LANDS.paths[id];
  assert.ok(px>60&&px<2340&&py>40&&py<1800,`${id}: plate inside the world`);
  assert.ok(LAND_ICONS[id],`${id}: icon`);
  assert.ok(road.length>=5,`${id}: a road`);
  assert.ok(Math.hypot(road[0][0]-vx,road[0][1]-vy)<10,`${id}: the road starts at the village`);
  const [ex,ey]=road[road.length-1];
  assert.ok(Math.hypot(ex-land.at[0],ey-land.at[1])<200,`${id}: the road ends at the land`);
 }
 for(const v of ['down','up'])assert.match(FAR_LANDS.cart[v],/^<svg [^>]*viewBox=/);
 assert.ok(FAR_LANDS.smoke.length>=3&&FAR_LANDS.sails.length===1&&FAR_LANDS.gulls.length>=3);
 assert.ok(FAR_LANDS.lights.some(l=>l[2]==='beacon')&&FAR_LANDS.lights.some(l=>l[2]==='fire'));
 // a light inside a land hides with the land under its fog: the taiga hut, the lighthouse; the village's own windows never do
 assert.ok(FAR_LANDS.lights.some(l=>l[3]==='north_taiga')&&FAR_LANDS.lights.find(l=>l[2]==='beacon')[3]==='sea_coast');
 assert.ok(FAR_LANDS.lights.filter(l=>l[3]==='').length>=8);
});

test('the map files are served and linked: assets list, stylesheet and the app import',()=>{
 const root=path.join(__dirname,'../..'),api=fs.readFileSync(path.join(root,'qw_farm/api.py'),'utf8'),html=fs.readFileSync(path.join(root,'qw_farm/static/index.html'),'utf8'),app=fs.readFileSync(path.join(root,'qw_farm/static/app.js'),'utf8');
 for(const f of ['far-lands.svg','far-lands-tract.svg','far_lands_manifest.js','far_lands_map.js','far_lands_map.css'])assert.ok(api.includes(`'${f}'`),f);
 assert.match(html,/far_lands_map\.css/);
 assert.match(app,/from '\.\/far_lands_map\.js/);
 assert.ok(!/style=/.test(fs.readFileSync(path.join(root,'qw_farm/static/far_lands_manifest.js'),'utf8')),'no inline styles under the farm CSP');
});

test('camps, residents and the tract: a sprite per land and stage, sizes with a ground point inside the box',async()=>{
 const {FAR_LANDS:F,campArt,tractStage}=await load();
 for(const s of [F.camps,F.guides,F.tract]){assert.ok(s.width>0&&s.height>0);for(const a of s.anchor)assert.ok(a>0&&a<1);}
 for(const id of LANDS){
  const c=F.camps.sites[id];assert.ok(c,id);
  assert.ok(c.at[0]>0&&c.at[0]<2400&&c.at[1]>0&&c.at[1]<1800,id);
  for(const k of ['frame','built'])assert.match(c[k],/^<svg[^>]*viewBox/,`${id} ${k}`);
  assert.match(F.guides.figures[id],/^<svg[^>]*viewBox/,id);
 }
 assert.equal(F.tract.stages.length,4);
 // ids inside the sprites never repeat: every camp is on the map at once
 const ids=Object.values(F.camps.sites).flatMap(c=>[c.frame,c.built]).join('').match(/ id="[^"]+"/g)||[];
 assert.equal(new Set(ids).size,ids.length);
 assert.deepEqual([0,1,2,3].map(campArt),['','frame','built','built']);
 assert.equal(tractStage(null),-1);assert.equal(tractStage({status:'soon',stage:0}),-1);
 assert.equal(tractStage({status:'collecting',stage:0}),0);assert.equal(tractStage({status:'working',stage:2}),2);
 assert.equal(tractStage({status:'done',stage:2}),3);
});

test('«Карта звездочёта»: every keepsake of the catalog has its drawing, the scene draws it, the journal and chapter scenes are wired',async()=>{
 const root=path.join(__dirname,'../..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
 const {KEEPSAKE_ART,KEEPSAKES}=await import(pathToFileURL(path.join(root,'qw_farm/static/keepsake_art.js')).href);
 const ids=[...read('qw_farm/catalog.py').matchAll(/\('(ks_[a-z_]+)', '/g)].map(m=>m[1]);
 assert.equal(ids.length,9);
 for(const id of ids)assert.equal(typeof KEEPSAKE_ART[id],'function',id);
 assert.deepEqual(Object.keys(KEEPSAKES).sort(),[...LANDS].sort());
 // a stub painter: every drawing runs still and in motion without touching anything it does not have
 const c=new Proxy({},{get:(t,k)=>k in t?t[k]:()=>{},set:(t,k,v)=>(t[k]=v,true)});
 for(const motion of [false,true]){const s={c,motion,time:1.5,shadow(){},ellipse(){},line(){},poly(){}};for(const id of ids)KEEPSAKE_ART[id](s,{x:0,y:0});}
 assert.match(read('qw_farm/static/scene_expansion.js'),/import \{KEEPSAKE_ART\} from '\.\/keepsake_art\.js'/);
 assert.match(read('qw_farm/static/scene_expansion.js'),/FEST_ART\[o\.type\]\|\|KEEPSAKE_ART\[o\.type\]/);
 assert.ok(read('qw_farm/api.py').includes("'keepsake_art.js'"));
 const app=read('qw_farm/static/app.js');
 for(const f of ['function renderStory(','function renderFinale(','function renderStarMap(',"command('star_read',{land:id})","command('star_read',{land:'finale'})"])assert.ok(app.includes(f),f);
 assert.match(app,/startsWith\('story:'\)\)\{renderStory\(p,landsSheet\)/);
});

test('the plate says «Глава» when a resident has a new chapter, and the finale lifts the fog beyond the pass',async()=>{
 const src=fs.readFileSync(path.join(__dirname,'../../qw_farm/static/far_lands_map.js'),'utf8');
 assert.match(src,/land\.ready \? 'Готово' : land\.story \? 'Глава' : land\.festTask \? 'Праздник' : ''/);
 assert.match(src,/if \(fog\.beyond\) fog\.beyond\.style\.display = next\.beyond \? 'none' : ''/);
});

test('«События земель»: every festival gift is drawn and wired, the map dresses the land and its plate says «Праздник»',async()=>{
 const root=path.join(__dirname,'../..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
 const {LAND_FEST_ART,LAND_FESTS}=await import(pathToFileURL(path.join(root,'qw_farm/static/land_fest_art.js')).href),{FAR_LANDS}=await load();
 const ids=[...read('qw_farm/catalog.py').matchAll(/\('(lf_[a-z_]+)', '/g)].map(m=>m[1]);
 assert.equal(ids.length,8);
 for(const id of ids)assert.equal(typeof LAND_FEST_ART[id],'function',id);
 assert.deepEqual(Object.keys(LAND_FESTS).sort(),[...LANDS].sort());
 assert.deepEqual(Object.values(LAND_FESTS).sort(),[...ids].sort());
 const c=new Proxy({},{get:(t,k)=>k in t?t[k]:()=>{},set:(t,k,v)=>(t[k]=v,true)});
 for(const motion of [false,true]){const s={c,motion,time:1.5,shadow(){},ellipse(){},line(){},poly(){}};for(const id of ids)LAND_FEST_ART[id](s,{x:0,y:0});}
 assert.match(read('qw_farm/static/scene_expansion.js'),/KEEPSAKE_ART\[o\.type\]\|\|LAND_FEST_ART\[o\.type\]/);
 assert.ok(read('qw_farm/api.py').includes("'land_fest_art.js'"));
 // the dressing of every land is in the manifest, beside its camp
 assert.deepEqual(Object.keys(FAR_LANDS.fests.sites).sort(),[...LANDS].sort());
 for(const [id,f] of Object.entries(FAR_LANDS.fests.sites)){assert.match(f.svg,/^<svg /,id);assert.ok(Math.hypot(f.at[0]-FAR_LANDS.camps.sites[id].at[0],f.at[1]-FAR_LANDS.camps.sites[id].at[1])<200,id);}
 const src=read('qw_farm/static/far_lands_map.js');
 assert.match(src,/land\.story \? 'Глава' : land\.festTask \? 'Праздник' : ''/);
 assert.match(src,/fests\[id\]\.hidden = !\(land\.open && land\.fest\)/);
 const app=read('qw_farm/static/app.js');
 for(const f of ['function renderLandFest(',"command('land_fest',{land:id,step:f.step,item:t.item})",'renderLandFest(c,id);'])assert.ok(app.includes(f),f);
});
