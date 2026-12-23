const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const stat=path.join(__dirname,'../../qw_farm/static');
const load=()=>import(pathToFileURL(path.join(stat,'construction.js')).href);

class Node{
 constructor(tag,text,cls){this.tag=tag;this.textContent=text||'';this.className=cls||'';this.children=[];this.dataset={};this.attrs={};this.value='';this.classList={add:c=>this.className+=' '+c};}
 append(...nodes){this.children.push(...nodes);if(this.tag==='select'&&!this.value)this.value=nodes[0]?.value||'';}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(k,v){this.attrs[k]=v;}
}
const walk=n=>[n,...n.children.flatMap(walk)];
const buttons=n=>walk(n).filter(n=>n.tag==='button');
const texts=n=>walk(n).map(x=>x.textContent).join('|');

const project=(over={})=>({id:'stalls',name:'Торговые ряды',status:'collecting',stage:0,stage_name:'Котлован',need:{wood:240,coins:1600},got:{wood:60},
 work_until:null,speedup:0,speedup_room:86400,mine:{value:0,share_bp:0,tier:0},bonus:['а','б','в'],...over});
const build=(over={})=>({level_ok:true,level:8,active:'stalls',energy:['berry_charge','honey_charge','forest_charge'],tier_bp:[1000,4000,10000],
 tier_names:['','Помощник','Мастер','Почётный строитель'],honor:{},rows:{open:false},
 projects:[project(),project({id:'tavern',name:'Трактир',status:'soon'})],...over});

function harness(v,meOver={}){
 const calls=[],dialogs=[],toasts=[],log=[];
 const me={id:'farm-a',level:12,coins:5000,starter_credit:0,inventory:{wood:100,berry_charge:5,bread:4,bound_seed:1},village_build:v,merchant_view:{active:false},...meOver};
 const el=(...a)=>new Node(...a);
 const h={me:()=>me,catalog:()=>({items:{wood:{price:8},bread:{price:29},bound_seed:{price:5}},economy:{income_ref:[[1,4,1100],[5,9,7000],[10,14,13000]]}}),el,
  button:(text,fn,cls,disabled)=>{const b=el('button',text,cls);b.onclick=fn;b.disabled=!!disabled;return b;},
  card:(title,subtitle)=>{const c=el('section',title,'card');if(subtitle)c.append(el('small',subtitle));return c;},
  note:(text,p)=>{(p||h.panel).append(el('p',text,'note'));},heading:(t)=>log.push(['heading',t]),meter:(a,b)=>el('div',`${a}/${b}`,'meter'),
  itemName:id=>({wood:'Древесина',bread:'Хлеб'}[id]||id),fmt:n=>String(n),now:()=>1000,timer:t=>{const s=el('span',String(t));return s;},
  command:async(kind,data,target)=>{calls.push([kind,data,target]);return true;},modal:(...a)=>dialogs.push(a),close(){h.closed=true;},toast:t=>toasts.push(t),
  isBound:id=>id==='bound_seed',open:s=>log.push(['open',s]),resident:n=>log.push(['resident',n]),merchant:()=>log.push(['merchant']),
  festival:()=>log.push(['festival']),post:()=>log.push(['post']),warehouse:()=>log.push(['warehouse']),
  icon:id=>el('svg',id),goods:needs=>el('div',JSON.stringify(needs)),bulletin:source=>log.push(['bulletin',source])};
 h.panel=el('div');
 return {h,me,calls,dialogs,toasts,log};
}

test('pure helpers: need rows, percent, time, site captions and the tier gap',async()=>{
 const C=await load(),p=project();
 assert.deepEqual(C.needRows(p).map(r=>[r.key,r.left]),[['wood',180],['coins',1600]]);
 assert.equal(C.stagePct(p),Math.floor(100*60/1840));
 assert.equal(C.timeLeft(86400+3600*6),'1 д 6 ч');assert.equal(C.timeLeft(30),'1 мин');
 assert.equal(C.siteLabel(null,'Трактир',0),'Скоро · Трактир');
 assert.equal(C.siteLabel(p,'x',0),'Торговые ряды · котлован · 3%');
 assert.match(C.siteLabel(project({status:'working',work_until:1000+86400+6*3600,stage:1}),'x',1000),/каркас · готово через 1 д 6 ч/);
 assert.equal(C.siteLabel(project({status:'done'}),'x',0),'Торговые ряды · готово');
 const v=build();
 const t=C.tierInfo(project({mine:{tier:1,share_bp:1500,value:1}}),v,12,[[10,14,13000]]);
 assert.equal(t.name,'Помощник');assert.equal(t.nextName,'Мастер');assert.equal(t.missing,Math.ceil((4000-1500)*13000/10000));
 assert.equal(C.tierInfo(project({mine:{tier:3,share_bp:10000,value:1}}),v,12,[]).missing,0);
 assert.equal(C.offerLimit({key:'wood',left:180},{wood:100},0),100);assert.equal(C.offerLimit({key:'coins',left:1600},{},900),900);
 assert.deepEqual(C.lotPriceRange(29),[29,43]);
 assert.deepEqual(C.energyChoice({berry_charge:20},['berry_charge'],86400),{item:'berry_charge',qty:12});
 assert.equal(C.energyChoice({},['berry_charge'],86400),null);assert.equal(C.energyChoice({berry_charge:2},['berry_charge'],3600),null);
});

test('building scene effects use public honours and active festival shops',async()=>{
 const {buildingEffectState}=await load();
 assert.deepEqual(buildingEffectState({}),{tavern:[],plate:'',post:'',flag:false,stalls:false,podium:false});
 const me={village_build:build({projects:[project({id:'tavern',status:'done'})],honor_details:{tavern:[{name:'Сосед',favorite:'bread'}],fairground:[{name:'Сосед'}]},fairground:{open:true}})};
 assert.deepEqual(buildingEffectState(me),{tavern:[{name:'Сосед',favorite:'bread'}],plate:'',post:'',flag:false,stalls:false,podium:false});
 me.festival={fair:{id:'posidelki'}};assert.equal(buildingEffectState(me).stalls,true);assert.equal(buildingEffectState(me).flag,true);
 me.village_build.honor_details={};assert.equal(buildingEffectState(me).flag,false);
 assert.deepEqual(buildingEffectState(me).tavern,[]);
});

test('the third tier puts a farm name on the stall plate and on the verst post',async()=>{
 const {buildingEffectState}=await load();
 const me=(status,tier,honor)=>({name:'Ферма Роса',village_build:build({projects:['stalls','road'].map(id=>project({id,status,mine:{tier}})),honor_details:honor?{stalls:[{name:'Ферма Сосед'}],road:[{name:'Ферма Сосед'}]}:{}})});
 const names=(...a)=>{const e=buildingEffectState(me(...a));return [e.plate,e.post];};
 assert.deepEqual(names('done',3,true),['Ферма Роса','Ферма Роса'],'the player sees the board they earned');
 assert.deepEqual(names('done',3,false),['Ферма Роса','Ферма Роса'],'also when the farm is hidden from the ratings');
 assert.deepEqual(names('done',1,true),['Ферма Сосед','Ферма Сосед'],'others see the honoured builder');
 assert.deepEqual(names('done',1,false),['','']);
 assert.deepEqual(names('collecting',3,true),['',''],'no board on a building that is not finished');
});

test('a board name loses «Ферма», is cut at twelve letters and shrinks to the board; the generators say where it goes',async()=>{
 const {boardName,writeBoard}=await import('../../qw_farm/static/name_board.js');
 assert.equal(boardName('Ферма Роса'),'Роса');assert.equal(boardName('ферма'),'ферма');assert.equal(boardName(''),'Ферма');assert.equal(boardName('Ферма  '),'Ферма');
 assert.equal(boardName('Ферма Очень длинное имя'),'Очень длинн…');
 const {VILLAGE_BUILDING_EFFECTS:E}=await import('../../qw_farm/static/village_building_effects_manifest.js'),{FAR_LANDS:F}=await import('../../qw_farm/static/far_lands_manifest.js');
 assert.ok(F.tract.named.length>F.tract.stages[3].length,'the named post has a plank more');
 const old=globalThis.document;globalThis.document={createElementNS:(_,tag)=>({tag,attrs:{},dataset:{},textContent:'',setAttribute(k,v){this.attrs[k]=v;},remove(){this.gone=true;}})};
 try{for(const spec of [E.pieces['stalls-honor-plate'].name,F.tract.name]){
  assert.ok(spec.width>20&&Math.abs(spec.slope-.5)<.02,'the name follows the slope of the board');
  const kids=[],svg={append:n=>kids.push(n),querySelector:()=>kids[0]||null};
  writeBoard(svg,spec,'Ферма Роса');writeBoard(svg,spec,'Ферма <b>Очень длинное');
  assert.equal(kids.length,1,'one text, rewritten');assert.equal(kids[0].textContent,'<b>Очень дл…','text, not markup');
  assert.ok(Number(kids[0].attrs['font-size'])*12*.62<=spec.width+.1);
  writeBoard(svg,spec,'');assert.equal(kids[0].gone,true);
 }}finally{globalThis.document=old;}
});

test('scene controls keep eight pixels clear of the fixed header',async()=>{
 const {clearOfHeader,cashBonusText}=await load(),header={bottom:104,left:0,right:390};
 assert.equal(clearOfHeader({top:111.9,left:322,right:370},header),false);
 assert.equal(clearOfHeader({top:112,left:322,right:370},header),true);
 assert.equal(clearOfHeader({top:99.768,left:322,right:370},header),false);
 assert.equal(clearOfHeader({top:90,left:400,right:444},header),true);
 assert.match(cashBonusText({remaining:0,cap:390}),/0 из 390/);
});

test('tavern keeps tray placements through reload and resets them on the next day',async t=>{
 const {createConstruction}=await load();
 const values=new Map(),descriptor=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
 Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{
  getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),
 }});
 t.after(()=>{
  if(descriptor)Object.defineProperty(globalThis,'sessionStorage',descriptor);
  else delete globalThis.sessionStorage;
 });
 const tavern={day:5,order:{item:'bread',qty:2,coins:40,done:false},puzzle:{done:false,stamps:0},toast:null};
 const v=build({projects:[project({id:'tavern',name:'Трактир',status:'done'})],tavern});
 const {h,calls,log}=harness(v);
 const render=()=>{h.panel.replaceChildren();createConstruction(h).render(h.panel,'site:tavern');};
 const by=(key,value)=>buttons(h.panel).find(b=>b.dataset[key]===value);
 render();
 assert.deepEqual(log[0],['heading','Игривая кобыла']);
 await by('tavernOrder','').onclick();
 await by('villageFocus','bulletin').onclick();
 assert.deepEqual(log.at(-1),['bulletin','site:tavern']);
 by('tavernPiece','pie').onclick();
 by('tavernCell','0').onclick();
 by('tavernPiece','tea').onclick();
 by('tavernCell','1').onclick();
 by('tavernCell','0').onclick();
 by('tavernCell','1').onclick();
 render();
 assert.match(by('tavernCell','0').attrs['aria-label'],/Чай/);
 assert.match(by('tavernCell','1').attrs['aria-label'],/Пирог/);
 assert.equal(by('tavernServe','').disabled,true);
 by('tavernPiece','pancake').onclick();
 by('tavernCell','3').onclick();
 await by('tavernServe','').onclick();
 await by('tavernToast','dill').onclick();
 assert.deepEqual(calls.map(([kind,data])=>[kind,data]),[
  ['tavern_order',{day:5,item:'bread'}],
  ['tavern_serve',{day:5,cells:['tea','pie',null,'pancake',null,null]}],
  ['tavern_toast',{day:5,toast:'dill'}],
 ]);
 tavern.day++;
 render();
 assert.match(by('tavernCell','0').attrs['aria-label'],/Пусто/);
 assert.equal(by('tavernServe','').disabled,true);
});

test('tavern tray shows its coin reward before and after serving, and only the stamp when the budget is spent',async()=>{
 const {createConstruction}=await load();
 const shown=puzzle=>{
  const tavern={day:5,order:null,puzzle:{done:false,stamps:3,...puzzle},toast:null};
  const {h}=harness(build({projects:[project({id:'tavern',name:'Трактир',status:'done'})],tavern}));
  createConstruction(h).render(h.panel,'site:tavern');
  return texts(h.panel);
 };
 assert.match(shown({coins:890}),/награда 890 мон\. и печать/);
 assert.match(shown({coins:0}),/награда — печать/);
 const done=shown({done:true,coins:890});
 assert.match(done,/Поднос пережил смену · \+890 мон\./);
 assert.doesNotMatch(done,/награда/);
});

test('tavern separate order slots, dinner and favorite use the server projection',async()=>{
 const {createConstruction}=await load();
 const tavern={day:5,orders:[{slot:0,id:'5:0',item:'bread',qty:2,coins:40,done:true},{slot:1,id:'5:1',item:'bread',qty:2,coins:40,done:false}],
  dinner:{amount:130,claimed:true},can_favorite:true,favorite:'bread',dishes:[{id:'bread',name:'Хлеб'}],puzzle:{done:true,stamps:2},toast:'harvest'};
 const {h,calls}=harness(build({projects:[project({id:'tavern',status:'done'})],tavern}));
 createConstruction(h).render(h.panel,'site:tavern');
 assert.match(texts(h.panel),/Второй заказ дня/);assert.match(texts(h.panel),/Сегодня ужин уже получен/);
 await buttons(h.panel).find(b=>b.dataset.villageFocus==='tavern-order-1').onclick();
 await buttons(h.panel).find(b=>b.dataset.villageFocus==='tavern-favorite').onclick();
 assert.deepEqual(calls.map(c=>c.slice(0,2)),[['tavern_order',{day:5,item:'bread',slot:1}],['tavern_favorite',{day:5,item:'bread'}]]);
 tavern.dinner={nominal_amount:130,amount:0,paid:0,claimed:true};tavern.bonus_budget={remaining:0,cap:390};
 h.panel.replaceChildren();createConstruction(h).render(h.panel,'site:tavern');
 assert.match(texts(h.panel),/П = 130/);assert.match(texts(h.panel),/премия — 0 мон/);assert.match(texts(h.panel),/Лимит исчерпан/);
});

test('greenhouse planting and voting carry the server cycle and next month',async()=>{
 const {createConstruction}=await load();
 const greenhouse={open:true,month:'2026-11',crop:'wheat',crop_name:'Пшеница',next_month:'2026-12',can_vote:true,vote:'wheat',
  crops:[{id:'wheat',name:'Пшеница'}],can_plant:true,bed:{cycle:3,crop:null},seeds:[{id:'exo_mango',name:'Манго',seed:'seed_mango',count:2,level:10}]};
 const {h,calls}=harness(build({projects:[project({id:'greenhouse',status:'done'})],greenhouse}));
 createConstruction(h).render(h.panel,'site:greenhouse');
 assert.doesNotMatch(texts(h.panel),/Эффект здания скоро/);
 await buttons(h.panel).find(b=>b.dataset.villageFocus==='greenhouse-plant').onclick();
 await buttons(h.panel).find(b=>b.dataset.villageFocus==='greenhouse-vote').onclick();
 assert.deepEqual(calls.map(c=>c.slice(0,2)),[['greenhouse_plant',{crop:'exo_mango',cycle:3}],['greenhouse_vote',{month:'2026-12',crop:'wheat'}]]);
 greenhouse.bed={cycle:4,crop:{id:'exo_mango'},ready:true,ready_at:900};h.panel.replaceChildren();createConstruction(h).render(h.panel,'site:greenhouse');
 await buttons(h.panel).find(b=>b.dataset.villageFocus==='greenhouse-harvest').onclick();
 assert.deepEqual(calls.at(-1).slice(0,2),['greenhouse_harvest',{cycle:4}]);
 greenhouse.can_plant=false;greenhouse.can_harvest=true;
 h.panel.replaceChildren();createConstruction(h).render(h.panel,'site:greenhouse');
 assert.equal(buttons(h.panel).find(b=>b.dataset.villageFocus==='greenhouse-harvest').disabled,false,'retained crop stays harvestable after a merge lowers the tier');
});

test('greenhouse tier locks do not offer unavailable commands',async()=>{
 const {createConstruction}=await load();
 const {h}=harness(build({projects:[project({id:'greenhouse',status:'done'})],greenhouse:{open:true,month:'2026-11',crop:'wheat',next_month:'2026-12',can_vote:false,can_plant:false}}));
 createConstruction(h).render(h.panel,'site:greenhouse');
 assert.equal(buttons(h.panel).length,0);assert.match(texts(h.panel),/со ступени «Мастер»/);assert.match(texts(h.panel),/почётным строителям/);
});

test('site sheet in the collecting stage: needs, one primary button, contribute sends exactly the inputs',async()=>{
 const {createConstruction}=await load(),v=build(),{h,calls,dialogs}=harness(v);
 const ui=createConstruction(h);ui.render(h.panel,'site:stalls');
 const text=texts(h.panel);
 assert.match(text,/Древесина 60 \/ 240/);assert.match(text,/монеты 0 \/ 1600/);assert.match(text,/по цене ×1,25/);
 assert.equal(buttons(h.panel).filter(b=>/primary/.test(b.className)).length,1);
 buttons(h.panel).find(b=>b.textContent==='Внести').onclick();
 assert.equal(dialogs.length,1);
 const form=dialogs[0][1],inputs=walk(form).filter(n=>n.tag==='input');
 assert.deepEqual(inputs.map(i=>[i.dataset.key,i.value]),[['wood','100'],['coins','1600']]);   // up to what the player has, clipped by the need
 inputs[0].value='7';inputs[1].value='0';
 await dialogs[0][2][0].onclick();
 assert.deepEqual(calls,[['build_contribute',{project:'stalls',items:{wood:7},coins:0},undefined]]);
 assert.equal(h.closed,true);
});

test('contribution is blocked below the fund level and when the stage is already full',async()=>{
 const {createConstruction}=await load();
 let {h}=harness(build({level_ok:false}));createConstruction(h).render(h.panel,'site:stalls');
 assert.equal(buttons(h.panel).find(b=>b.textContent==='Внести').disabled,true);assert.match(texts(h.panel),/с 8 уровня/);
 ({h}=harness(build({projects:[project({got:{wood:240,coins:1600}})]})));createConstruction(h).render(h.panel,'site:stalls');
 assert.equal(buttons(h.panel).find(b=>b.textContent==='Внести').disabled,true);
});

test('working stage: timeline, Pukh button with the cap, disabled with a reason',async()=>{
 const {createConstruction}=await load();
 let {h,calls}=harness(build({projects:[project({status:'working',stage:1,work_until:5000,speedup_room:86400})]}));
 createConstruction(h).render(h.panel,'site:stalls');
 const pukh=buttons(h.panel).find(b=>/Взбодрить Пуха/.test(b.textContent));
 assert.match(pukh.textContent,/−10 ч/);                                                         // 5 drinks x 2 h
 await pukh.onclick();assert.deepEqual(calls[0],['build_speedup',{project:'stalls',item:'berry_charge',qty:5},undefined]);
 assert.match(texts(h.panel),/Жители работают/);assert.match(texts(h.panel),/✓ Котлован/);assert.match(texts(h.panel),/▶ Каркас/);
 ({h}=harness(build({projects:[project({status:'working',stage:1,work_until:5000,speedup_room:0})]})));createConstruction(h).render(h.panel,'site:stalls');
 assert.equal(buttons(h.panel).find(b=>/Взбодрить/.test(b.textContent)).disabled,true);assert.match(texts(h.panel),/Пух уже выложился/);
});

test('a soon project shows which one is being built; bonus table marks the reached tier',async()=>{
 const {createConstruction}=await load(),{h}=harness(build());
 createConstruction(h).render(h.panel,'site:tavern');
 assert.match(texts(h.panel),/Сначала достроим «Торговые ряды»/);
 const g=harness(build({projects:[project({mine:{tier:2,share_bp:4200,value:9},bonus:['скидка','лимит','табличка']})]}));
 createConstruction(g.h).render(g.h.panel,'site:stalls');
 assert.match(texts(g.h.panel),/Ты: ② Мастер/);assert.match(texts(g.h.panel),/до «Почётный строитель» ещё около/);
 assert.equal(walk(g.h.panel).filter(n=>/build-perk got/.test(n.className)).length,2);
});

// The residents' stalls as qw_farm/rows_market.py projects them: [item, price today, pieces left today].
const market=(over={})=>({day:20000,daily:10,discount:0,price_pct:200,deal_pct:150,stalls:[
 {id:'igor',who:'Суслик Игорь',name:'Овощной ряд',about:'Урожай грядок',deal:'wood',items:[['bread',58,10],['wood',12,0]]},
 {id:'kaya',who:'Кошка Кая',name:'Молочный ряд',about:'Молоко',deal:null,items:[]},
 {id:'agata',who:'Агата',name:'Хлебный и сладкий ряд',about:'Хлеб',deal:null,items:[]},
 {id:'sonya',who:'Кошка Соня',name:'Ткани',about:'Пряжа',deal:null,items:[]}],...over});

test('rows: closed before the building is done; open shows stalls, lots and own stall rules',async()=>{
 const {createConstruction}=await load();
 let {h,log}=harness(build({rows:{open:false}}));createConstruction(h).render(h.panel,'rows');
 assert.match(texts(h.panel),/ещё строятся/);buttons(h.panel).find(b=>b.textContent==='Открыть склад').onclick();assert.deepEqual(log.at(-1),['warehouse']);
 const rows={open:true,access:true,rent:130,max_lots:3,buys_per_day:3,commission_pct:5,price_min_pct:100,price_max_pct:150,level:10,paid_until:2000000000,
  lots:[{id:'l1',item:'bread',qty:2,unit_price:40,seller:'Ферма Б',seller_farm:'farm-b',honor:true,buys_today:0},{id:'l2',item:'bread',qty:1,unit_price:40,seller:'Ферма В',seller_farm:'farm-c',buys_today:3}],
  own:[{id:'o1',item:'bread',qty:1,unit_price:35}]};
 let r=harness(build({rows}),{rows_market:market()});createConstruction(r.h).render(r.h.panel,'rows');
 const t=texts(r.h.panel);
 for(const s of ['Заезжие товары','Овощной ряд','Ткани','Лавка прошлых праздников','Почтовое окно','★ Ферма Б','Твоя лавка','1 из 3'])assert.ok(t.includes(s),s);
 const buy=buttons(r.h.panel).filter(b=>/^Купить/.test(b.textContent));
 assert.equal(buy[0].disabled,false);assert.equal(buy[1].disabled,true);assert.match(t,/три покупки/);
 await buy[0].onclick();assert.deepEqual(r.calls[0],['stall_buy',{lot:'l1'},'farm-b']);
 await buttons(r.h.panel).find(b=>b.textContent==='Снять').onclick();assert.deepEqual(r.calls[1],['stall_cancel',{lot:'o1'},undefined]);
 for(const [label,expect] of [['К лавке Сороки',['merchant']],['Уроки и узоры Сони',['resident','Кошка Соня']],['Лавка прошлых праздников',['festival']],['Открыть ряд · 2 товара',['open','rows:igor']],['Записка для Ежа',['post']]]){
  await buttons(r.h.panel).find(b=>b.textContent===label).onclick();assert.deepEqual(r.log.at(-1),expect);
 }
 // listing: bound items never offered, price limits come from the catalog, the server gets exactly the form
 buttons(r.h.panel).find(b=>b.textContent==='Выставить товар').onclick();
 const form=r.dialogs.at(-1)[1],select=walk(form).find(n=>n.tag==='select');
 assert.deepEqual(select.children.map(o=>o.value),['wood','bread']);
 select.value='bread';select.onchange();
 const [qty,price]=walk(form).filter(n=>n.tag==='input');
 assert.equal(price.min,'29');assert.equal(price.max,'43');
 qty.value='3';price.value='40';await r.dialogs.at(-1)[2][0].onclick();
 assert.deepEqual(r.calls.at(-1),['stall_list',{item:'bread',qty:3,unit_price:40},undefined]);
 // no access: a reason instead of the form
 r=harness(build({rows:{...rows,access:false,own:[]}}));createConstruction(r.h).render(r.h.panel,'rows');
 assert.match(texts(r.h.panel),/Своя лавка: со ступени «Мастер»/);
 assert.equal(buttons(r.h.panel).some(b=>b.textContent==='Выставить товар'),false);
});

test('rows: a resident stall lists its goods, finds by name, the good of the day first, buys through a count dialog',async()=>{
 const {createConstruction}=await load();
 const rows={open:true,access:false,rent:0,max_lots:3,buys_per_day:3,commission_pct:5,price_min_pct:100,price_max_pct:150,level:10,lots:[],own:[]};
 let r=harness(build({rows}),{rows_market:market(),coins:100});
 createConstruction(r.h).render(r.h.panel,'rows');
 let t=texts(r.h.panel);
 assert.match(t,/Товар дня: Древесина — 12 мон\./);
 assert.equal(buttons(r.h.panel).find(b=>b.textContent==='Пока нечего продать').disabled,true);   // an empty stall says so
 const ui=createConstruction(r.h);   // the app keeps one instance, so the search text survives a re-render
 r.h.panel.replaceChildren();ui.render(r.h.panel,'rows:igor');
 assert.deepEqual(r.log.filter(x=>x[0]==='heading').at(-1),['heading','Овощной ряд']);
 const items=walk(r.h.panel).filter(n=>n.dataset.rowsItem).map(n=>n.dataset.rowsItem);
 assert.deepEqual(items,['wood','bread']);                        // the good of the day first
 t=texts(r.h.panel);
 assert.match(t,/товар дня/);assert.match(t,/Раскупили, завтра привезут ещё/);assert.match(t,/58 мон\. · осталось 10 из 10/);
 const buy=buttons(r.h.panel).filter(b=>b.textContent==='Купить');
 assert.equal(buy[0].disabled,true);assert.equal(buy[1].disabled,false);
 buy[1].onclick();
 const [title,,choices]=r.dialogs.at(-1);
 assert.equal(title,'Купить «Хлеб»?');
 assert.deepEqual(choices.map(b=>[b.textContent,b.disabled]),[['×1 · 58',false],['×5 · 290',true],['×10 · 580',true]]);
 await choices[0].onclick();assert.deepEqual(r.calls.at(-1),['rows_buy',{item:'bread',qty:1},undefined]);assert.equal(r.h.closed,true);
 // the search keeps its text across a re-render
 const input=walk(r.h.panel).find(n=>n.tag==='input');input.value='хлеб';input.oninput();
 assert.deepEqual(walk(r.h.panel).filter(n=>n.dataset.rowsItem).map(n=>n.dataset.rowsItem),['bread']);
 r.h.panel.replaceChildren();ui.render(r.h.panel,'rows:igor');
 assert.equal(walk(r.h.panel).find(n=>n.tag==='input').value,'хлеб');
 // a stall that is not in the projection: back to all rows
 r.h.panel.replaceChildren();createConstruction(r.h).render(r.h.panel,'rows:nope');
 await buttons(r.h.panel).find(b=>b.textContent==='Ко всем рядам').onclick();assert.deepEqual(r.log.at(-1),['open','rows']);
});

test('wiring: assets, stylesheet, map sites are buttons, the market sign leads to the rows once built',()=>{
 const app=fs.readFileSync(path.join(stat,'app.js'),'utf8'),api=fs.readFileSync(path.join(stat,'../api.py'),'utf8'),index=fs.readFileSync(path.join(stat,'index.html'),'utf8');
 assert.match(api,/'construction\.js'/);assert.match(api,/'construction\.css'/);assert.match(index,/assets\/construction\.css/);
 assert.match(app,/from '\.\/construction\.js(?:\?[^']+)?'/);
 assert.match(app,/const VILLAGE_SITES=\[\['stalls','Торговые ряды'/);
 assert.match(app,/'village-site village-site-btn'/);
 assert.match(app,/id==='market'&&typeof CONSTR!=='undefined'&&CONSTR\.rowsOpen\(\)\?villageGo\(\[x,y\+2\.4\],\(\)=>openVillageConstruction\('rows'\),e\)/);
 assert.match(app,/syncMerchantFlag\(\);syncVillageMerchant\(\)/);
 assert.match(app,/syncVillageSites\(\);syncVillageBuild\(workingNames\)/);
 assert.match(app,/villageSheet==='rows'\|\|String\(villageSheet\)\.startsWith\('rows:'\)\|\|String\(villageSheet\)\.startsWith\('site:'\)/);
 const css=fs.readFileSync(path.join(stat,'construction.css'),'utf8');
 assert.match(css,/\.village-site-btn\{pointer-events:auto;min-height:44px/);
});

test('quarry stone is offered under the wood by its price and only while wood is still needed',async()=>{
 const {stoneRows,needRows}=await load();
 const items={wood:{price:8},cut_stone:{price:32},rubble_stone:{price:7}};
 const rows=needRows(project());                                  // wood 240, got 60: 180 left
 assert.deepEqual(stoneRows(rows,{cut_stone:100,rubble_stone:3},items),[{key:'cut_stone',per:4,max:45},{key:'rubble_stone',per:0.8,max:3}]);
 assert.deepEqual(stoneRows(rows,{},items),[]);
 assert.deepEqual(stoneRows(needRows(project({got:{wood:240}})),{cut_stone:5},items),[]);
 assert.deepEqual(stoneRows(needRows(project({need:{linen:5,coins:10}})),{cut_stone:5},items),[]);
});

test('help the crew: a free hand with a rest, a share of goods while collecting, an hour while the residents work',async()=>{
 const {helpState,siteAsk,createConstruction}=await load();
 const help={collect:10,work:0,share:{wood:12},work_seconds:3600};
 const b=build({help:{ready_at:0,every:10800},projects:[project({help})]});
 const name=id=>({wood:'Древесина'}[id]||id);
 assert.deepEqual(helpState(b,b.projects[0],1000,name).can,true);
 assert.equal(helpState(b,b.projects[0],1000,name).label,'Помочь бригаде · древесина +12');
 const rest=helpState({...b,help:{ready_at:1000+5400}},b.projects[0],1000);
 assert.equal(rest.can,false);assert.match(rest.note,/через 1 ч 30 мин/);
 assert.equal(helpState({...b,level_ok:false},b.projects[0],1000).can,false);
 assert.equal(helpState(b,project({help:{...help,collect:0}}),1000).can,false);
 const working=project({status:'working',stage:1,work_until:5000,help:{collect:0,work:12,share:{},work_seconds:3600}});
 assert.equal(helpState(b,working,1000).label,'Помочь бригаде · −1 ч');
 assert.equal(helpState(b,{...working,help:{collect:0,work:0}},1000).can,false);
 // «?» on the map
 assert.equal(siteAsk({village_build:b},'stalls',1000),true);
 assert.equal(siteAsk({village_build:{...b,help:{ready_at:9999}}},'stalls',1000),false);
 assert.equal(siteAsk({village_build:b},'tavern',1000),false);                                 // soon: nothing to do yet
 const {h,calls}=harness(b);createConstruction(h).render(h.panel,'site:stalls');
 const button=buttons(h.panel).find(x=>x.dataset.buildHelp==='stalls');
 assert.equal(button.textContent,'Помочь бригаде · древесина +12');assert.equal(button.disabled,false);
 await button.onclick();assert.deepEqual(calls,[['build_help',{project:'stalls'},undefined]]);
 assert.equal(buttons(h.panel).filter(x=>/primary/.test(x.className)).length,1);                // «Внести» stays the one primary
 const w=harness(build({help:{ready_at:5000},projects:[working]}));createConstruction(w.h).render(w.h.panel,'site:stalls');
 assert.equal(buttons(w.h.panel).find(x=>x.dataset.buildHelp).disabled,true);assert.match(texts(w.h.panel),/Бригада отдыхает/);
});

test('«?» over a finished building: today\'s free tavern action, a ripe or empty greenhouse bed, an open vote',async()=>{
 const {siteAsk}=await load();
 const done=id=>project({id,status:'done',stage:2});
 const tavern=(over={})=>({day:1,orders:[{item:'bread',qty:1,done:false}],puzzle:{done:true},toast:'harvest',...over});
 const me=(v,inv={})=>({level:20,inventory:inv,village_build:build({projects:[done('tavern'),done('greenhouse')],...v})});
 assert.equal(siteAsk(me({tavern:tavern()}),'tavern',0),false);                               // no bread in stock
 assert.equal(siteAsk(me({tavern:tavern()},{bread:1}),'tavern',0),true);
 assert.equal(siteAsk(me({tavern:tavern({toast:null})}),'tavern',0),true);                     // the free mug of the day
 assert.equal(siteAsk(me({tavern:tavern({puzzle:{done:false}})}),'tavern',0),true);
 const g=(over={})=>({open:true,bed:null,can_plant:true,seeds:[{id:'x',count:0,level:1}],can_vote:true,vote:'carrot',...over});
 assert.equal(siteAsk(me({greenhouse:g()}),'greenhouse',0),false);
 assert.equal(siteAsk(me({greenhouse:g({seeds:[{id:'x',count:2,level:1}]})}),'greenhouse',0),true);
 assert.equal(siteAsk(me({greenhouse:g({bed:{crop:'x',ready:false}})}),'greenhouse',0),false);
 assert.equal(siteAsk(me({greenhouse:g({bed:{crop:'x',ready:true}})}),'greenhouse',0),true);
 assert.equal(siteAsk(me({greenhouse:g({vote:null})}),'greenhouse',0),true);
 assert.equal(siteAsk(me({greenhouse:g({can_plant:false,can_vote:false})}),'greenhouse',0),false);
});

test('wiring: the village map marks sites with the shared «?» and the shell defines it',()=>{
 const app=fs.readFileSync(path.join(stat,'app.js'),'utf8'),shell=fs.readFileSync(path.join(__dirname,'../../web/shell/qw-shell.css'),'utf8');
 assert.match(app,/b\.classList\.toggle\('qw-ask',CONSTR\.ask\(id\)\)/);
 assert.match(shell,/\.qw-ask::after\{content:"\?"/);assert.match(shell,/prefers-reduced-motion:reduce\)\{\.qw-ask::after\{animation:none\}/);
});

test('tray of the day: the server\'s rules and dishes, four on the weekend, a feather every ten stamps',async()=>{
 const {createConstruction}=await load();
 const puzzle={done:false,stamps:13,day:9,dishes:['pie','tea','pancake','bread'],hard:true,
  rules:['Соня хочет чай сразу слева от пирога.','Пух просит хлеб в нижний ряд.']};
 const tavern={day:9,orders:[],puzzle,toast:'harvest'};
 const {h,calls}=harness(build({projects:[project({id:'tavern',name:'Трактир',status:'done'})],tavern}));
 createConstruction(h).render(h.panel,'site:tavern');
 const text=texts(h.panel);
 assert.match(text,/Соня хочет чай сразу слева от пирога\./);assert.match(text,/Пух просит хлеб в нижний ряд\./);
 assert.match(text,/посложнее/);assert.match(text,/До золотого пера: 7/);
 const pieces=buttons(h.panel).filter(b=>b.dataset.tavernPiece).map(b=>b.dataset.tavernPiece);
 assert.deepEqual(pieces,['pie','tea','pancake','bread']);
 assert.ok(walk(h.panel).some(n=>/tavern-grid-4/.test(n.className)));
 const by=(k,v)=>buttons(h.panel).find(b=>b.dataset[k]===v);
 for(const [d,c] of [['tea','0'],['pie','1'],['pancake','2']]){by('tavernPiece',d).onclick();by('tavernCell',c).onclick();}
 assert.equal(by('tavernServe','').disabled,true);                      // the bread is still to go
 by('tavernPiece','bread').onclick();by('tavernCell','4').onclick();
 assert.equal(by('tavernServe','').disabled,false);
 await by('tavernServe','').onclick();
 assert.deepEqual(calls.at(-1),['tavern_serve',{day:9,cells:['tea','pie','pancake',null,'bread',null]},undefined]);
});

test('weekend fair: Kaya\'s contest, the ballista, the board, the «?» and the stalls on the field',async()=>{
 const {createConstruction,siteAsk,buildingEffectState}=await load();
 const weekend=(over={})=>({open:true,active:true,level_ok:true,level:8,week:2858,theme:{id:'bakery',name:'Выпечка',count:32},
  judges:[{name:'Кая',favourites:['pie']},{name:'Агата',favourites:['bread']},{name:'Олег',favourites:['bread','pie']}],
  own:[{id:'pie',qty:2,stars:[5,3,4]},{id:'bread',qty:4,stars:[2,3,3]}],entry:null,ballista:null,
  board:{week:2858,theme:'Выпечка',contest:[{name:'Ферма Б',item:'pie',total:12}],ballista:[]},feather_stars:[[13,3],[11,2],[8,1]],...over});
 const v=w=>build({projects:[project({id:'fairground',name:'Ярмарочное поле',status:'done',stage:2})],
  fairground:{open:true,discount_pct:0,early_access:false,extra_stalls:2,stage:true,weekend:w}});
 let {h,calls,log}=harness(v(weekend()));
 h.ballista=()=>log.push(['ballista']);
 createConstruction(h).render(h.panel,'site:fairground');
 const text=texts(h.panel);
 assert.match(text,/Кая любит: pie/);assert.match(text,/от 8 звёзд — одно, от 11 — два, от 13 — три/);
 assert.match(text,/Ферма Б · pie · ★ 12/);assert.match(text,/Пока никто не стрелял/);
 const select=walk(h.panel).find(n=>n.tag==='select'&&n.attrs['aria-label']==='Товар на конкурс');
 assert.equal(select.children[0].textContent,'pie · ★ 12 · у тебя 2');
 await buttons(h.panel).find(b=>b.textContent==='Выставить на конкурс').onclick();
 assert.deepEqual(calls.at(-1),['fair_enter',{week:2858,item:'pie'},undefined]);
 buttons(h.panel).find(b=>b.textContent==='К баллисте Пуха').onclick();assert.deepEqual(log.at(-1),['ballista']);
 assert.equal(createConstruction(h).siteLabel('fairground','Ярмарка'),'Ярмарка выходного дня');
 const me=w=>({village_build:v(w),village_games:{pukh_ballista:{attempts_left:0}},festival:null});
 assert.equal(siteAsk(me(weekend()),'fairground',0),true);
 assert.equal(siteAsk(me(weekend({entry:{item:'pie',stars:[5,3,4],total:12}})),'fairground',0),false);
 assert.equal(siteAsk(me(weekend({active:false})),'fairground',0),false);
 assert.equal(siteAsk(me(weekend({own:[]})),'fairground',0),false);
 assert.equal(buildingEffectState(me(weekend())).stalls,true);
 assert.equal(buildingEffectState(me(weekend({active:false}))).stalls,false);
 ({h}=harness(v(weekend({active:false,entry:null}))));createConstruction(h).render(h.panel,'site:fairground');
 assert.match(texts(h.panel),/Итоги прошлой ярмарки/);assert.match(texts(h.panel),/открывается по субботам и воскресеньям/);
 assert.equal(buttons(h.panel).find(b=>b.textContent==='Выставить на конкурс').disabled,true);
 ({h}=harness(v(weekend({entry:{item:'pie',stars:[5,3,4],total:12}}))));createConstruction(h).render(h.panel,'site:fairground');
 assert.match(texts(h.panel),/Выставлено: pie · ★ 12 \(Кая 5 · Агата 3 · Олег 4\)/);
});
