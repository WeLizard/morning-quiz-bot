// «Кооператив» (docs/tasks/FARM_COOPERATIVE.md) as a map: the layers by the build, the truck on the road, the places and
// their plates.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const STATIC=path.join(__dirname,'../../qw_farm/static');
const load=name=>import(pathToFileURL(path.join(STATIC,name)).href);

const RULES={level:51,barn_cap:5000,lines:2,grains:['wheat','barley'],
 buildings:{elevator:{name:'Элеватор',after:null},mill:{name:'Мукомольня',after:'elevator'},garage:{name:'Гараж с грузовиком',after:null}},
 sacks:{flour:{name:'Мука',inputs:{wheat:100}}}};
const site=(o={})=>({built:false,stage:0,progress:0,coins:0,goods:{},...o});
const done={built:true,stage:2,progress:1,coins:0,goods:{}};
const coop=(o={})=>({name:'Кооператив «Рассвет»',members:[{farm:'a',name:'Ферма',me:true,share:100}],build:{elevator:site(),mill:site(),garage:site()},
 barn:{},lines:[],sacks:{},truck:null,orders:[],...o});

test('the land map: the buildings by their stage, the truck at the garage, out on the road, away in the city',async()=>{
 const {coopMap,coopRun,COOP_MAP:M,COOP_LAYERS:L}=await load('coop_art.js');
 assert.match(M.art,/^\/app\/farm\/assets\/coop-map\.svg\?v=\w{10}$/,'the picture is versioned by its content');
 const pits=coopMap({elevator:0,mill:0,garage:0},null,0);
 assert.equal(pits.back,L.elevator0+L.mill0+L.garage0);
 assert.equal(pits.truck,null,'no garage, no truck');
 const built={elevator:2,mill:2,garage:2},home=coopMap(built,null,0);
 assert.deepEqual(home.truck.at,[0,0],'the truck stands at the garage');
 assert.match(home.night,/class="coop-night"/,'the night layer is there (CSS shows it at night)');
 assert.equal(home.front,L.lamps);
 const run={left_at:0,back_at:1000};
 assert.equal(coopRun(null,0),undefined);
 assert.deepEqual(coopRun(run,150),{x:M.away.truck/2,back:false});
 assert.equal(coopRun(run,500),null,'in the middle of the run the truck is in the city');
 assert.equal(coopMap(built,run,500).truck,null);
 const out=coopMap(built,run,150).truck,back=coopMap(built,run,850).truck;
 assert.equal(out.at[0],M.road+M.away.truck/2,'out along the road toward the city');
 assert.match(out.label,/в город/);assert.match(back.label,/возвращается/);
 assert.equal(out.svg,L.truckOut);assert.equal(back.svg,L.truckBack);
});

test('the places: every building has its tap boxes and a plate over the roof, the members are the sign\'s plate',async()=>{
 const {COOP_MAP:M}=await load('coop_art.js');
 for(const b of ['elevator','mill','garage']){
  assert.ok(M.shapes[b].boxes.length>0,b);
  for(const box of M.shapes[b].boxes)assert.ok(box.length===5&&box[2]>box[0]&&box[3]>box[1]&&box[4]>0,b);
  assert.equal(M.shapes[b].plate.length,3,b);
 }
 assert.deepEqual(M.shapes.office.boxes,[]);
 const {COOP_MAP_CENTER}=await load('coop_view.js');
 assert.ok(COOP_MAP_CENTER.every(c=>c>.3&&c<.6),'the map opens on the yard');
});

test('the plates: locked below 51, found or join, the site, the elevator, the mill, the garage, the members',async()=>{
 const {coopPlates}=await load('coop_view.js');
 assert.deepEqual(coopPlates({view:null,level:60,now:0}),{});
 assert.deepEqual(coopPlates({view:{rules:RULES,coop:null},level:40,now:0}),{office:{status:'с 51 ур.',locked:true}});
 assert.deepEqual(coopPlates({view:{rules:RULES,coop:null,invites:[]},level:51,now:0}),{office:{status:'можно основать',ready:true,badge:'Основать'}});
 assert.deepEqual(coopPlates({view:{rules:RULES,coop:null,invites:[{id:'x'}]},level:51,now:0}).office,{status:'зовут в кооператив',ready:true,badge:'1'});
 const building=coopPlates({view:{rules:RULES,coop:coop({build:{elevator:site({progress:.375}),mill:site(),garage:site()}})},level:51,now:0});
 assert.equal(building.elevator.status,'стройка: 37 %');
 assert.deepEqual(building.mill,{status:'после: элеватор',locked:true},'the mill waits for the elevator');
 assert.equal(building.garage.status,'стройка: 0 %');
 assert.equal(building.office.status,'1 участник');
 const c=coop({build:{elevator:done,mill:done,garage:done},barn:{wheat:120},lines:[{sack:'flour',started:0,ready_at:50}],sacks:{flour:3},
  orders:[{id:1,sack:'flour',qty:2,taken:false},{id:2,sack:'flour',qty:5,taken:false}],
  members:[{farm:'a'},{farm:'b'},{farm:'c'},{farm:'d'},{farm:'e'}]});
 const work=coopPlates({view:{rules:RULES,coop:c},level:60,inventory:{barley:4},now:30});
 assert.deepEqual(work.elevator,{status:'зерно: 120 из 5 000',ready:true,badge:'Сдать'},'the farm has grain to bring');
 assert.deepEqual(work.mill,{status:'мелет: 1 из 2',ready:true,badge:'Молоть'},'a free line and grain enough for a batch');
 assert.deepEqual(work.garage,{status:'заказов: 2',ready:true,badge:'Заказ'},'the orders of the day; the badge for the one the sacks cover');
 assert.deepEqual(coopPlates({view:{rules:RULES,coop:{...c,sacks:{}}},level:60,now:30}).garage,{status:'заказов: 2',ready:false,badge:''},'no sacks yet: the orders wait');
 assert.equal(work.office.status,'5 участников');
 const later=coopPlates({view:{rules:RULES,coop:{...c,truck:{left_at:0,back_at:40}}},level:60,now:60});
 assert.deepEqual([later.mill.status,later.mill.badge],['мешки готовы: 1','Мешки']);
 assert.deepEqual(later.garage,{status:'грузовик вернулся',ready:false,badge:''});
 assert.deepEqual([later.elevator.ready,later.elevator.badge],[false,''],'no grain on the farm');
});
