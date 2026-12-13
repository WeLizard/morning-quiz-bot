// Клиент повторяет серверный гейт Красильни (qw_farm/textile.py): печать «Записки красильщика»
// открывает ровно свой рецепт, уровень — никогда. Экран Красильни даёт варить, а не извиняется.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../../qw_farm/static/app.js'),'utf8');
function fn(name){const a=source.indexOf(`function ${name}(`);assert.notEqual(a,-1,name);let d=0,k=source.indexOf('{',a);for(;;k++){if(source[k]==='{')d++;else if(source[k]==='}'&&--d===0)break;}return source.slice(a,k+1)+';\n';}
const gateBlock=()=>{const a=source.indexOf('const dyeSealed=');const b=source.indexOf('const recipeLevel=');assert.notEqual(a,-1);assert.notEqual(b,-1);return source.slice(a,source.indexOf('\n',b)+1);};
class Node{constructor(text,cls){this.textContent=text;this.className=cls;this.children=[];this.dataset={};this.attributes={};this.classList={add:c=>{this.className=[this.className,c].filter(Boolean).join(' ');}};}append(...n){this.children.push(...n);}setAttribute(k,v){this.attributes[k]=String(v);}getAttribute(k){return this.attributes[k]??null;}all(){return this.children.flatMap(c=>c instanceof Node?[c,...c.all()]:[]);}}
const INDIGO={id:'indigo',name:'Сварить индиго',building:'dyeworks',inputs:{blueberry:2,mordant:1},outputs:{dye_indigo:2},seconds:1500,level:25,dyeworks:'indigo'};
const MADDOR={id:'madder',name:'Настоять марену',building:'dyeworks',inputs:{beet:8,mordant:1},outputs:{dye_madder:2},seconds:1500,level:25,dyeworks:'madder'};
const MORDANT={id:'mordant',name:'Сварить протраву',building:'dyeworks',inputs:{wood:3,herbs:1},outputs:{mordant:6},seconds:900,level:25,dyeworks:'mordant'};
const LINEN={id:'linen',name:'Сковать лён',building:'loom',inputs:{flax:2},outputs:{linen:1},seconds:900,level:14};
function setup({objects=[],learned=[],catalog={indigo:INDIGO,madder:MADDOR,linen:LINEN},stock={},level=30}={}){
 const p=new Node(),calls=[],notes=[],jumps=[];
 const dw=objects.find(o=>o.type==='dyeworks');
 const ctx={NAV:{recipeInputs:r=>r.inputs},callingOpen:()=>true,S:{me:{level,coins:9e4,objects,dyeworks:{recipes:learned.map(r=>({recipe:r}))},inventory:stock},farm:{objects,is_owner:true},catalog:{recipes:catalog,buildings:{dyeworks:{name:'Красильня'}},animals:{},items:{}}},
  own:()=>true,heading:()=>{},el:(tag,text,cls)=>new Node(text,cls),card:(title,sub,ico)=>Object.assign(new Node(title,`card ${ico}`),{sub}),goods:n=>new Node(JSON.stringify(n),'goods'),
  note:t=>notes.push(t),button:(text,fn_,cls,disabled=false)=>{const n=new Node(text,cls);n.disabled=!!disabled;n.onclick=fn_;return n;},
  command:(...a)=>calls.push(a),itemName:x=>x,duration:x=>x,now:()=>1000,lvlOf:()=>1,slotsOf:()=>4,speedOf:()=>1,
  enough:needs=>Object.entries(needs).every(([k,q])=>(stock[k]||0)>=q),stock:id=>stock[id]||0,
  projectPickBuilding:t=>jumps.push(t),objName:()=>'Красильня',recipeMemory:()=>[],repeatToggle:(label,on,fn_)=>{const n=new Node(label,'repeat-toggle');n.onclick=fn_;return n;},
  renderLessonCard:()=>{},upgradeCard:()=>{},timer:()=>new Node('timer'),growthMeter:()=>new Node(),buildingPurpose:()=>[],recipeLock:()=>null,
  DYE_ICONS:{mordant:'mordant',indigo:'dye_indigo',madder:'dye_madder',saffron:'dye_saffron'},
  DYE_RIDDLE:['строка'],DYE_LINES:['строка'],DYE_FAVOURITE:[0],DYE_LINE_CHANCE:1e9};
 vm.createContext(ctx);vm.runInContext(gateBlock()+fn('dyeworksLineToday')+fn('dyeworksRiddle')+fn('renderDyeworks')+fn('renderObject')+
  '\nglobalThis.recipeLevel=recipeLevel;globalThis.dyeLocked=dyeLocked;',ctx);
 return {ctx,p,calls,notes,jumps,dw};
}
const dwObj=extra=>({id:'dw',type:'dyeworks',x:0,y:0,w:2,h:2,level:1,jobs:[],revision:1,...extra});

test('a dyer seal opens its own recipe level, the plain level opens nothing',()=>{
 const h=setup();
 assert.equal(h.ctx.recipeLevel(INDIGO),1e6,'без печати рецепт закрыт даже на 30 уровне');
 assert.equal(h.ctx.recipeLevel(MADDOR),1e6);
 assert.equal(h.ctx.recipeLevel(LINEN),14,'обычный рецепт гейта Красильни не касается');
 const sealed=setup({learned:['indigo']});
 assert.equal(sealed.ctx.recipeLevel(INDIGO),25);
 assert.equal(sealed.ctx.recipeLevel(MADDOR),1e6,'чужая печать не открывает соседний рецепт');
});
test('the workshop panel lists only the recipes the farm has learned',()=>{
 const h=setup({objects:[dwObj()]});h.ctx.S.selected='dw';h.ctx.renderObject(h.p);
 assert.equal(h.p.all().filter(n=>n.className==='secondary recipe-go').length,0,'Красильня без печатей не показывает ни одного рецепта');
 const built=setup({objects:[dwObj()],learned:['indigo'],stock:{blueberry:6,mordant:2}});built.ctx.S.selected='dw';built.ctx.renderObject(built.p);
 const rows=built.p.all().filter(n=>n.className==='secondary recipe-go');
 assert.equal(rows.length,1);assert.equal(rows[0].disabled,false);
 assert.equal(built.p.all().some(n=>n.textContent==='Настоять марену'),false,'записка, которой нет, не мелькает даже подписью');
 rows[0].onclick();assert.deepEqual(JSON.parse(JSON.stringify(built.calls[0])),['queue',{object:'dw',recipe:'indigo'}]);
});
test('the dyeworks screen and the workshop panel ask for the same level',()=>{
 const young={objects:[dwObj()],learned:['indigo'],stock:{blueberry:6,mordant:2},level:20};
 const tab=setup(young);tab.ctx.renderDyeworks(tab.p);
 const go=tab.p.all().filter(n=>n.className==='secondary recipe-go');
 assert.equal(go.length,1);assert.equal(go[0].disabled,true);assert.equal(go[0].textContent,'Нужен 25 уровень','вкладке не варится то, до чего ферма не доросла');
 const panel=setup(young);panel.ctx.S.selected='dw';panel.ctx.renderObject(panel.p);
 const rows=panel.p.all().filter(n=>n.className==='secondary recipe-go');
 assert.equal(rows[0].textContent,'Нужен 25 уровень');assert.equal(rows[0].disabled,true,'панель мастерской говорит то же самое');
});
test('the dyeworks screen cooks learned recipes instead of apologising',()=>{
 const built=setup({objects:[dwObj()],learned:['indigo'],stock:{blueberry:6,mordant:2}});built.ctx.renderDyeworks(built.p);
 assert.equal(built.notes.some(t=>/ещё строят/.test(t)),false,'извинения про недостроенную красильню больше нет');
 assert.equal(built.notes.some(t=>/Котлы остыли/.test(t)),false,'у стоящей красильни не рассказывают про остывшие котлы');
 assert.equal(built.notes.some(t=>/Алхим|атлас|записк/i.test(t)),false,'ферма не подсказывает, где искать загадки');
 const go=built.p.all().filter(n=>n.className==='secondary recipe-go');
 assert.equal(go.length,1);assert.equal(go[0].disabled,false);
 go[0].onclick();assert.deepEqual(JSON.parse(JSON.stringify(built.calls[0])),['queue',{object:'dw',recipe:'indigo'}]);
 assert.ok(built.p.all().some(n=>n.textContent==='К красильне на карте'),'есть выход к постройке на карте');
 const poor=setup({objects:[dwObj()],learned:['indigo'],stock:{blueberry:1}});poor.ctx.renderDyeworks(poor.p);
 assert.equal(poor.p.all().filter(n=>n.className==='secondary recipe-go')[0].disabled,true,'без сырья кнопка выключена');
 const busy=setup({objects:[dwObj({jobs:[{id:'j',recipe:'indigo',starts_at:1,ready_at:200},{id:'j2',recipe:'madder',starts_at:1,ready_at:200},{id:'j3',recipe:'indigo',starts_at:1,ready_at:200},{id:'j4',recipe:'madder',starts_at:1,ready_at:200}]})],learned:['indigo'],stock:{blueberry:6,mordant:2}});
 busy.ctx.renderDyeworks(busy.p);
 assert.ok(busy.notes.some(t=>/Все места заняты/.test(t)),busy.notes.join('|'));
 assert.equal(busy.p.all().filter(n=>n.className==='secondary recipe-go')[0].disabled,true);
 const ready=setup({objects:[dwObj({jobs:[{id:'j',recipe:'indigo',starts_at:1,ready_at:10}]})],learned:['indigo'],stock:{blueberry:6,mordant:2}});
 ready.ctx.renderDyeworks(ready.p);
 const take=ready.p.all().find(n=>n.textContent==='Забрать готовое · 1');assert.ok(take);
 take.onclick();assert.deepEqual(JSON.parse(JSON.stringify(ready.calls[0])),['collect_building',{object:'dw'}]);
 const absent=setup({learned:['indigo'],stock:{blueberry:6,mordant:2}});absent.ctx.renderDyeworks(absent.p);
 assert.ok(absent.notes.some(t=>/Красильни на ферме ещё нет/.test(t)),absent.notes.join('|'));
 assert.ok(absent.notes.some(t=>/Котлы остыли/.test(t)),'пока красильни нет, мастерская и правда пуста');
 assert.equal(absent.p.all().filter(n=>n.className==='secondary recipe-go')[0].disabled,true);
 assert.equal(absent.p.all().some(n=>n.textContent==='К красильне на карте'),false);
});

test('the mordant card is a mordant recipe, not a dye recipe',()=>{
 const v=setup({objects:[dwObj()],learned:['mordant','indigo'],catalog:{mordant:MORDANT,indigo:INDIGO},stock:{wood:3,herbs:1}});
 v.ctx.renderDyeworks(v.p);
 const subs=Object.fromEntries(v.p.all().filter(n=>n.sub).map(n=>[n.textContent,n.sub]));
 assert.equal(subs['Сварить протраву'],'рецепт протравы');
 assert.equal(subs['Сварить индиго'],'рецепт краски');
});
