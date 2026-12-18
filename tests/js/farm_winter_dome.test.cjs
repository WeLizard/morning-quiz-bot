// Зимний купол на карточке гектара: кнопка появляется только с полным чертежом (S.me.winter_dome от сервера),
// не предлагается над чаем и кофе, честно пишет, чего не хватает, и ставит купол только после подтверждения.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../../qw_farm/static/app.js'),'utf8');
function fn(name){const a=source.indexOf(`function ${name}(`);assert.notEqual(a,-1,name);let d=0,k=source.indexOf('{',a);for(;;k++){if(source[k]==='{')d++;else if(source[k]==='}'&&--d===0)break;}return source.slice(a,k+1)+';\n';}
class Node{constructor(text,cls){this.textContent=text;this.className=cls;this.children=[];this.dataset={};}append(...n){this.children.push(...n);}all(){return this.children.flatMap(c=>c instanceof Node?[c,...c.all()]:[]);}}
const P={manual_work:true,auto_quality:90,cultures:{
 vineyard:{name:'Виноград',cost:40000,level:32,item:'grape',winter_pause:true},
 tea_garden:{name:'Чайный куст',cost:30000,level:32,item:'tea_leaf',winter_pause:false}}};
const OFFER={cost:90000,goods:{wood:120}};
function setup({offer=OFFER,coins=200000,wood=500,season='summer',humate=0,plan=P}={}){
 const calls=[],notes=[],modals=[],arts=[];
 const ctx={S:{me:{level:46,coins,inventory:{wood,humate},winter_dome:offer,meadow_view:{season}}},
  el:(tag,text,cls)=>new Node(text,cls),card:(title,sub)=>Object.assign(new Node(title,'card'),{sub}),
  note:(t,parent)=>{notes.push(t);parent?.append(new Node(t,'note'));},
  button:(text,f,cls,disabled=false)=>{const n=new Node(text,cls);n.disabled=!!disabled;n.onclick=f;return n;},
  command:(...a)=>calls.push(a),fmt:n=>String(n),now:()=>1000,timer:()=>new Node('timer'),updateTime:()=>{},
  displayDate:()=>'1 марта',plantationArt:(...a)=>{arts.push(a);return new Node('art');},startPlantationWork:()=>{},
  modal:(title,text,actions)=>modals.push({title,text,actions}),$:()=>({close(){}})};
 vm.createContext(ctx);vm.runInContext(fn('humateOffer')+fn('domeOffer')+fn('sleepsBeforeHarvest')+fn('plantationCard'),ctx);
 const render=h=>ctx.plantationCard({id:1,revision:4,harvests:0,run:null,prune_ready:false,prune_remaining:0,ready_at:5000,...h},plan);
 return {render,calls,notes,modals,arts};
}
const domeButton=c=>c.all().find(n=>n.dataset.plantationAction==='dome');

test('without the whole blueprint the farm says nothing about a dome',()=>{
 const h=setup({offer:null});
 const c=h.render({crop:'vineyard',state:'winter'});
 assert.equal(domeButton(c),undefined);
 assert.equal(h.notes.some(t=>/купол/i.test(t)),false,'ни кнопки, ни намёка до полного чертежа');
});

test('a sleeping vineyard and an empty hectare are offered a dome, tea is not',()=>{
 const h=setup();
 assert.ok(domeButton(h.render({crop:'vineyard',state:'winter'})));
 assert.ok(domeButton(h.render({crop:null,state:'empty',ready_at:null})));
 assert.equal(domeButton(h.render({crop:'tea_garden',state:'growing'})),undefined,'чай зимой не спит — купол ему не нужен');
 const domed=h.render({crop:'vineyard',state:'growing',dome:true});
 assert.equal(domeButton(domed),undefined);
 assert.match(domed.textContent,/под куполом/);
 assert.equal(domed.dataset.plantationDome,'1');
 assert.equal(h.arts.at(-1)[3],'plantation-dome','над гектаром рисуется стеклянный купол');
 assert.equal(h.arts.at(-2)[3],null,'без купола слоя нет');
 const winter=setup({season:'winter'});
 winter.render({crop:'vineyard',state:'growing',dome:true});
 assert.equal(winter.arts.at(-1)[3],'plantation-dome-winter','зимой купол стоит в снегу');
});

test('the dome button names what is missing and stays off',()=>{
 const h=setup({coins:50000,wood:100});
 const b=domeButton(h.render({crop:'vineyard',state:'winter'}));
 assert.equal(b.disabled,true);
 assert.ok(h.notes.includes('Не хватает: 40000 мон., 20 древесины.'));
});

test('the dome is built only after confirmation with the hectare revision',()=>{
 const h=setup();
 const b=domeButton(h.render({crop:'vineyard',state:'winter'}));
 assert.equal(b.disabled,false);
 b.onclick();
 assert.equal(h.calls.length,0,'первое нажатие только открывает подтверждение');
 assert.equal(h.modals.length,1);
 assert.match(h.modals[0].text,/останется на гектаре/);
 h.modals[0].actions[0].onclick();
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls)),[['build_dome',{plantation:1,revision:4}]]);
});

// Гумат никто не делает (завода удобрений нет): кнопка, которая никогда не загорится, — пустое обещание.
const H={...P,humate:{item:'humate',per_hectare:4,bonus:10}};
const humateButton=c=>c.all().find(n=>n.dataset.plantationAction==='humate');
test('the humate offer shows only to a farm that holds humate',()=>{
 const none=setup({plan:H});
 const c=none.render({crop:'tea_garden',state:'growing'});
 assert.equal(humateButton(c),undefined);
 assert.equal(c.all().some(n=>/гумат/i.test(n.textContent||'')),false,'ни кнопки, ни подсказки про завод');
 const few=setup({plan:H,humate:2});
 const b=humateButton(few.render({crop:'tea_garden',state:'growing'}));
 assert.equal(b.disabled,true);
 const enough=setup({plan:H,humate:4});
 assert.equal(humateButton(enough.render({crop:'tea_garden',state:'growing'})).disabled,false);
});
