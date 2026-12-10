// Посадка спящей зимой культуры: если первый урожай не успевает до 1 декабря, ферма сначала предупреждает,
// что посадка уснёт до весны и гектар будет платить зимнее содержание. Чай и купол предупреждения не вызывают.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../../qw_farm/static/app.js'),'utf8');
function fn(name){const a=source.indexOf(`function ${name}(`);assert.notEqual(a,-1,name);let d=0,k=source.indexOf('{',a);for(;;k++){if(source[k]==='{')d++;else if(source[k]==='}'&&--d===0)break;}return source.slice(a,k+1)+';\n';}
// Moscow midnights of 2026-12-01 and 2027-03-01, as the server's winter_window gives them.
const DAY=86400,WINTER=Date.UTC(2026,10,30,21)/1000,SPRING=Date.UTC(2027,1,28,21)/1000;
const P={winter_upkeep:600,cultures:{
 vineyard:{name:'Виноград',seconds:2*DAY,juvenile:3,winter_pause:true},
 cotton_field:{name:'Хлопчатник',seconds:2*DAY,juvenile:1,winter_pause:true},
 tea_garden:{name:'Чайный куст',seconds:DAY,juvenile:2,winter_pause:false}}};
function setup(at){
 const calls=[],modals=[];
 const ctx={S:{speed:1,me:{plantation_winter:[WINTER,SPRING]}},now:()=>at,fmt:n=>String(n),
  command:(...a)=>calls.push(a),$:()=>({close(){}}),
  button:(text,f,cls)=>({text,onclick:f,cls,dataset:{}}),modal:(title,text,actions)=>modals.push({title,text,actions})};
 vm.createContext(ctx);vm.runInContext(fn('winterPlantingWarning')+fn('plantCulture')+fn('sleepsBeforeHarvest'),ctx);
 const plant=(crop,h={id:2,revision:0})=>ctx.plantCulture(h,crop,P.cultures[crop],P);
 return {plant,calls,modals,ctx};
}

test('a vineyard planted a month before winter goes straight in',()=>{
 const h=setup(WINTER-30*DAY);
 h.plant('vineyard');
 assert.equal(h.modals.length,0);
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls)),[['plant_plantation',{plantation:2,revision:0,crop:'vineyard'}]]);
});

test('cotton that cannot ripen before December asks first and names spring and the winter upkeep',()=>{
 const h=setup(WINTER-3*DAY);
 h.plant('cotton_field');
 assert.equal(h.calls.length,0,'первое нажатие только предупреждает');
 assert.equal(h.modals.length,1);
 assert.match(h.modals[0].text,/не успеет дать первый урожай до зимы/);
 assert.match(h.modals[0].text,/1 марта/);
 assert.match(h.modals[0].text,/600 монет в сутки/);
 h.modals[0].actions[0].onclick();
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls)),[['plant_plantation',{plantation:2,revision:0,crop:'cotton_field'}]]);
});

test('in the middle of winter the warning says the planting waits for spring',()=>{
 const h=setup(WINTER+10*DAY);
 h.plant('vineyard');
 assert.match(h.modals[0].text,/Сейчас зима: виноград начнёт расти только 1 марта/);
});

test('tea, a dome or spring itself need no warning',()=>{
 const h=setup(WINTER+10*DAY);
 h.plant('tea_garden');
 h.plant('vineyard',{id:3,revision:1,dome:true});
 assert.equal(h.modals.length,0);
 assert.equal(h.calls.length,2);
 const spring=setup(SPRING+DAY);
 spring.ctx.S.me.plantation_winter=[SPRING+275*DAY,SPRING+365*DAY];
 spring.plant('vineyard');
 assert.equal(spring.modals.length,0);
});

test('a growing hectare that will sleep through the coming winter says so; a dome, tea or a harvest before December do not',()=>{
 const h=setup(WINTER-3*DAY),sleeps=(crop,hectare)=>h.ctx.sleepsBeforeHarvest(hectare,P.cultures[crop]);
 assert.equal(sleeps('cotton_field',{ready_at:SPRING+2*DAY}),true);
 assert.equal(sleeps('cotton_field',{ready_at:WINTER-DAY}),false);
 assert.equal(sleeps('cotton_field',{ready_at:SPRING+2*DAY,dome:true}),false);
 assert.equal(sleeps('tea_garden',{ready_at:SPRING+2*DAY}),false);
 const inWinter=setup(WINTER+DAY);
 assert.equal(inWinter.ctx.sleepsBeforeHarvest({ready_at:SPRING+2*DAY},P.cultures.vineyard),false,'зимой карточка уже пишет дату урожая');
});
