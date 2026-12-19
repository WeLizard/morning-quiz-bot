// «Заводская слобода» (docs/tasks/FARM_KOMBINAT.md, stage 1): the map's state and layers, its places and plates, the menu line,
// the raw goods to buy.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const STATIC=path.join(__dirname,'../../qw_farm/static');
const load=name=>import(pathToFileURL(path.join(STATIC,name)).href);

const RULES={level:71,lines:{canning:{building:'Консервный комбинат'},dairy:{building:'Молочный комбинат'},textile:{building:'Текстильная фабрика'}}};
const line=(o={})=>({stage:null,built:false,shift:null,...o});
const view=(o={})=>({site:'canning',store:{},orders:[],truck:null,wagon:null,
 lines:{canning:line(),dairy:line(),textile:line()},...o});

test('the picture follows the stages, the shifts on and the runs',async()=>{
 const {kombinatState}=await load('kombinat_view.js');
 const v=view({lines:{canning:line({stage:2,built:true,shift:{done_at:200}}),dairy:line({stage:1}),textile:line()},wagon:{left_at:0,back_at:9}});
 const st=kombinatState(v,100);
 assert.deepEqual([st.canning,st.dairy,st.textile],[2,1,null]);
 assert.deepEqual(st.working,{canning:true,dairy:false,textile:false});
 assert.deepEqual(st.wagon,{left_at:0,back_at:9});
 assert.equal(kombinatState(v,300).working.canning,false,'a finished shift no longer smokes');
});

test('the land map: nothing before the site, the railway with the canning combine, the train leaves on its run',async()=>{
 const {kombinatMap,KOMBINAT_MAP:M}=await load('kombinat_art.js');
 assert.match(M.art,/^\/app\/farm\/assets\/kombinat-map\.svg\?v=\w{10}$/,'the picture is versioned by its content');
 const none=kombinatMap({canning:null,dairy:null,textile:null,working:{}},0);
 assert.equal(none.back,'','no site, no railway: the main line alone is on the picture');
 assert.equal(none.train,null);assert.equal(none.truck,null);
 const puffs=x=>x.smoke.split('class="kb-puff"').length-1;
 assert.equal(puffs(none),M.smoke.length*3,'only the workers\' houses smoke');
 const pit=kombinatMap({canning:0,dairy:null,textile:null,working:{}},0);
 assert.notEqual(pit.back,'','the pit shows');
 assert.equal(pit.train,null,'no railway before the combine stands');
 const built={canning:2,dairy:null,textile:null,working:{canning:true},truck:null,wagon:null};
 const home=kombinatMap(built,0);
 assert.ok(home.back.length>pit.back.length,'the siding and the platform come with the combine');
 assert.deepEqual(home.train.at,[0,0],'the wagon stands at the platform');
 assert.deepEqual(home.truck.at,[0,0],'the truck stands at the store');
 assert.ok(puffs(home)>puffs(none),'a working line smokes');
 assert.match(home.night,/class="kb-night"/,'the night layer is there (CSS shows it at night)');
 const run={left_at:0,back_at:1000};
 assert.equal(kombinatMap({...built,wagon:run},500).train,null,'in the middle of the run the train is away in the city');
 const leaving=kombinatMap({...built,wagon:run},100).train;
 assert.ok(leaving.at[0]>0&&leaving.at[1]>0,'at the start of the run the train rolls along the main line toward the city');
 assert.match(leaving.label,/в город/);
 const truck=kombinatMap({...built,truck:run},100).truck;
 assert.ok(truck&&truck.at[0]>home.truck.at[0],'the truck drives along the road toward the city');
});

test('the map\'s places: a building\'s tap area is its silhouette, the plates sit over the roofs',async()=>{
 const {boxOutline,boxPlace,pointPlace}=await load('land_map.js');
 assert.deepEqual(boxOutline([0,0,1,1,10]),[[0,-10],[36,8],[36,18],[0,36],[-36,18],[-36,8]]);
 assert.deepEqual(boxOutline([0,0,1,1,0],[1,0])[0],[36,18],'a mover\'s box moves with it');
 const q=boxPlace([0,0,1,1,10],[0,0],{W:1000,H:500,OX:500,OY:100});
 assert.deepEqual([q.left,q.top,q.width,q.height],['46.40%','18.00%','7.20%','9.20%']);
 assert.match(q.clip,/^polygon\(50\.00% 0\.00%,100\.00% 39\.13%,/);
 assert.deepEqual(pointPlace([1,0,18],{W:1000,H:500,OX:500,OY:100}),{left:'53.60%',top:'20.00%'});
});

test('the plates: locked below 71, the site, the shifts, an order to send, the store',async()=>{
 const {kombinatPlates,KOMBINAT_MAP_CENTER}=await load('kombinat_view.js');
 const R={...RULES,shifts_a_day:3,lines:{canning:{level:71},dairy:{level:74},textile:{level:77}}};
 const dur=s=>`${s} с`;
 assert.deepEqual(kombinatPlates({view:null,rules:R,level:60,now:0,duration:dur}),{canning:{status:'с 71 ур.',locked:true}});
 const site=kombinatPlates({view:view({lines:{canning:line({progress:.42}),dairy:line(),textile:line()}}),rules:R,level:71,now:0,duration:dur});
 assert.equal(site.canning.status,'стройка: 42 %');
 assert.equal(site.station,undefined,'no station before the combine');
 const v=view({site:'dairy',lines:{canning:line({stage:2,built:true,today:1,shift:{done_at:90}}),dairy:line(),textile:line()},
  orders:[{item:'tomato_paste_box',qty:4}],store:{tomato_paste_box:3}});
 const on=kombinatPlates({view:v,rules:R,level:74,now:30,duration:dur});
 assert.deepEqual(on.canning,{status:'смена: 60 с',ready:false,badge:''});
 assert.equal(on.dairy.status,'стройка: 0 %');
 assert.equal(on.textile.locked,true);
 assert.deepEqual(on.station,{status:'заказов: 1',ready:false,badge:''});
 assert.equal(on.store.status,'ящиков: 3');
 const send=kombinatPlates({view:v,rules:R,level:74,now:100,inventory:{tomato_paste_box:1},duration:dur});
 assert.deepEqual(send.station,{status:'заказов: 1',ready:true,badge:'Заказ'},'the farm store counts too');
 assert.deepEqual(send.canning,{status:'линия стоит',ready:true,badge:'Смена'},'an idle line says a shift can start');
 assert.ok(KOMBINAT_MAP_CENTER.every(c=>c>.3&&c<.6),'the map opens on the land');
});

test('the menu line: locked below 71, the site, an order to send, the shifts',async()=>{
 const {kombinatFacts}=await load('kombinat_view.js');
 assert.deepEqual(kombinatFacts(null,RULES,60,0),{status:'С 71 ур.',badge:0,locked:71});
 assert.deepEqual(kombinatFacts(null,undefined,80,0),{status:'',badge:0,locked:0});
 assert.equal(kombinatFacts(view(),RULES,71,0).status,'стройка: консервный комбинат');
 const open=view({site:'dairy',lines:{canning:line({stage:2,built:true}),dairy:line(),textile:line()}});
 assert.equal(kombinatFacts(open,RULES,74,0).status,'линии стоят');
 open.lines.canning.shift={done_at:50};
 assert.equal(kombinatFacts(open,RULES,74,0).status,'смены идут: 1 из 1');
 open.orders=[{item:'tomato_paste_box',qty:4}];open.store={tomato_paste_box:2};
 assert.equal(kombinatFacts(open,RULES,74,0).status,'смены идут: 1 из 1','2 boxes are not enough for 4');
 assert.equal(kombinatFacts(open,RULES,74,0,{tomato_paste_box:2}).status,'можно отправить заказ','the farm store counts too');
});

test('raw goods to buy cost what the server takes: the residents\' price ×1.5, rounded up per good',async()=>{
 const {shiftNeeds}=await load('kombinat_view.js');
 const stock={milk:400,egg:0},price={milk:3,egg:7};
 const r=shiftNeeds({milk:350,egg:50},k=>stock[k]||0,k=>price[k],150);
 assert.deepEqual(r.missing,[['egg',50]]);
 assert.equal(r.buy,Math.ceil(7*50*150/100));
 assert.deepEqual(shiftNeeds({milk:450},k=>stock[k]||0,k=>price[k],150),{missing:[['milk',50]],buy:225});
 assert.deepEqual(shiftNeeds({milk:100},k=>stock[k]||0,k=>price[k],150),{missing:[],buy:0});
});
