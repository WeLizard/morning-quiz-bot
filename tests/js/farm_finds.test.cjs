// Finds around the farm (owner's choice 2026-12-12, «Утка и находки» option 1): which wild spots carry a find today, that the
// ids match what the server accepts, and that a sparkle is a finger-sized tap target on the owner's farm only.
const {test}=require('node:test');
const assert=require('node:assert/strict');

const SERVER_SPOT=/^(tree|bush|flowers|rock):-?\d{1,3}:-?\d{1,3}$/;   // qw_farm/finds.py SPOT
const DAILY={tree:4,bush:2,flowers:2,rock:2};

async function farmScene(farm){
 const {FarmScene}=await import('../../qw_farm/static/scene.js');
 const s=Object.create(FarmScene.prototype);
 Object.assign(s,{motion:false,time:0,scale:1,farm:{id:'farm-1',size:8,objects:[],is_owner:true,...farm}});
 s.buildLayout();
 return s;
}

test('today: the daily count per kind, stable for a day, another set the next day',async()=>{
 const {todayFinds}=await import('../../qw_farm/static/scene_map.js');
 const spots=[...Array(40)].map((_,i)=>({id:`tree:${i}:-3`,kind:'tree'})).concat([...Array(12)].map((_,i)=>({id:`rock:${i}:9`,kind:'rock'})));
 const a=todayFinds(spots,'f',500,DAILY,[]);
 assert.equal(a.filter(s=>s.kind==='tree').length,4);assert.equal(a.filter(s=>s.kind==='rock').length,2);
 assert.deepEqual(todayFinds([...spots].reverse(),'f',500,DAILY,[]).map(s=>s.id).sort(),a.map(s=>s.id).sort(),'order of the layout does not matter');
 assert.notDeepEqual(todayFinds(spots,'f',501,DAILY,[]).map(s=>s.id),a.map(s=>s.id));
 const after=todayFinds(spots,'f',500,DAILY,[a[0].id]);
 assert.equal(after.length,a.length-1,'a taken spot drops out and no new one appears');
 assert.ok(!after.some(s=>s.id===a[0].id));
});

test('every spot of a real layout has an id the server accepts, unique, with a point for the sparkle',async()=>{
 const s=await farmScene({});
 const spots=s.layout.spots;
 assert.ok(spots.filter(x=>x.kind==='tree').length>=10);
 assert.ok(spots.some(x=>x.kind!=='tree'),'wild bushes, flowers or stones outside the fence');
 assert.equal(new Set(spots.map(x=>x.id)).size,spots.length);
 for(const x of spots){assert.match(x.id,SERVER_SPOT);assert.ok(Number.isFinite(x.m.x)&&Number.isFinite(x.m.y))}
});

test('a sparkle is tapped within a finger, only on the owner farm and only where a find lies today',async()=>{
 const s=await farmScene({finds:{day:400,daily:DAILY,taken:[]}});
 const today=s.findsToday();
 assert.ok(today.length>0&&today.length<=10);
 const f=today[0];
 assert.equal(s.findAt(f.m.x+12,f.m.y-6)?.id,f.id,'a near miss still takes it');
 assert.equal(s.findAt(f.m.x+80,f.m.y+80),null);
 s.farm={...s.farm,finds:{...s.farm.finds,taken:[f.id]}};
 assert.ok(!s.findsToday().some(x=>x.id===f.id));
 s.farm={...s.farm,is_owner:false};
 assert.deepEqual(s.findsToday(),[]);
});
