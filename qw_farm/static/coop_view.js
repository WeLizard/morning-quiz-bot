/* «Кооператив» (docs/tasks/FARM_COOPERATIVE.md, stage 1; the rules live on the server: qw_farm/coop.py).
   The land is a map (решение 9, docs/design/UI_RULES.md §6.1): the painted world (coop-map.svg) with the land's live layers
   (coop_art.js → coopMap: the buildings by the stage of the build, the truck on the road) on the farm's map screen
   (land_map.js). A tap on the elevator, the mill, the garage or the truck opens its sheet in the panel (renderCooperative
   with ui.sheet); the sign opens the members; «Списком» opens it all. app.js passes its UI helpers in `ui`. */
import {coopMap,COOP_MAP} from './coop_art.js?v=20261219-coopmap';
import {createLandMap} from './land_map.js?v=20261219-coopmap';

const BUILD_ORDER=['elevator','mill','garage'];
const STEPS=[10000,50000];
const STAGE=['котлован','каркас','готово'];
const PLACES=[...BUILD_ORDER,'office'];
/** Where the map opens: the yard's middle (x 0..9, y 0..6 on the art's grid), raised by a mid building's height. */
export const COOP_MAP_CENTER=(M=>[(M.OX+(4.5-3)*36)/M.W,(M.OY+(4.5+3)*18-40)/M.H])(COOP_MAP);

export function coopStages(c){
 const b=c?.build;return {elevator:b?.elevator?.stage??2,mill:b?.mill?.stage??2,garage:b?.garage?.stage??2};
}
const num=n=>new Intl.NumberFormat('ru-RU').format(n);
const plural=(n,one,few,many)=>{const a=n%10,b=n%100;return a===1&&b!==11?one:a>=2&&a<=4&&(b<12||b>14)?few:many;};
/** A building not built yet: its build share, or what it waits for. */
function sitePlate(R,c,b){
 const spec=R.buildings[b],st=c.build[b];
 if(spec.after&&!c.build[spec.after].built)return {status:`после: ${R.buildings[spec.after].name.toLowerCase()}`,locked:true};
 return {status:`стройка: ${Math.floor((st.progress||0)*100)} %`};
}
/** The plates over the map's places: the build or the work of each building, the members on the land's sign. A ready place
    says in its badge what waits there (as «Готово» on the far lands). */
export function coopPlates({view:v,level,inventory={},now:t}){
 const out={};
 if(!v)return out;
 const R=v.rules,c=v.coop;
 if(level<R.level){out.office={status:`с ${R.level} ур.`,locked:true};return out;}
 if(!c){const n=v.invites?.length||0;out.office=n?{status:'зовут в кооператив',ready:true,badge:String(n)}:{status:'можно основать',ready:true,badge:'Основать'};return out;}
 const B=c.build;
 if(B.elevator.built){
  const used=Object.values(c.barn).reduce((a,q)=>a+q,0),mine=R.grains.some(k=>(inventory[k]||0)>0);
  const bring=mine&&used<R.barn_cap;out.elevator={status:`зерно: ${num(used)} из ${num(R.barn_cap)}`,ready:bring,badge:bring?'Сдать':''};
 }else out.elevator=sitePlate(R,c,'elevator');
 if(B.mill.built){
  const done=c.lines.filter(l=>l.ready_at<=t).length,run=c.lines.length-done;
  const mill=run<R.lines&&Object.values(R.sacks).some(s=>Object.entries(s.inputs).every(([g,q])=>(c.barn[g]||0)>=q));
  out.mill={status:done?`мешки готовы: ${done}`:run?`мелет: ${run} из ${R.lines}`:'линии свободны',ready:done>0||mill,badge:done?'Мешки':mill?'Молоть':''};
 }else out.mill=sitePlate(R,c,'mill');
 if(B.garage.built){
  const open=c.orders.filter(o=>!o.taken),send=c.truck?0:open.filter(o=>(c.sacks[o.sack]||0)>=o.qty).length;
  out.garage={status:c.truck?(c.truck.back_at<=t?'грузовик вернулся':'грузовик в рейсе'):open.length?`заказов: ${open.length}`:'заказов нет',ready:send>0,badge:send?'Заказ':''};
 }else out.garage=sitePlate(R,c,'garage');
 const n=c.members.length;out.office={status:`${n} ${plural(n,'участник','участника','участников')}`};
 return out;
}
/** The land's map: the painted world, the layers by the build, the places a tap opens. */
export function createCoopMap({rules:R,icon,now,onPlace}){
 const M=COOP_MAP,S=M.shapes,name=(b,n)=>R?.buildings?.[b]?.name||n;
 const places={
  elevator:{boxes:S.elevator.boxes,plate:S.elevator.plate,name:name('elevator','Элеватор'),icon:'wheat'},
  mill:{boxes:S.mill.boxes,plate:S.mill.plate,name:name('mill','Мукомольня'),icon:'workshop'},
  garage:{boxes:S.garage.boxes,plate:S.garage.plate,name:'Гараж',icon:'tractor'},
  office:{boxes:S.office.boxes,plate:S.office.plate,name:'Кооператив',icon:'friends'},
 };
 return createLandMap({cls:'coop-map',label:'Кооператив: элеватор, мукомольня и гараж с грузовиком у дороги в город, за путями — поля.',
  W:M.W,H:M.H,OX:M.OX,OY:M.OY,art:M.art,stack:['back','truck','front','night'],places,movers:{truck:'garage'},
  compose:(st,t)=>coopMap(coopStages(st.view?.coop),st.view?.coop?.truck,t),plates:st=>coopPlates({...st,now:now()}),onPlace,icon,now});
}
/** The menu line and the badge: what waits for the player in «Кооператив». */
export function coopFacts(view,level,now){
 if(!view)return {status:'',badge:0,locked:0};
 const R=view.rules;
 if(level<R.level)return {status:`С ${R.level} ур.`,badge:0,locked:R.level};
 const c=view.coop;
 if(!c)return view.invites?.length?{status:'зовут в кооператив',badge:view.invites.length,locked:0}:{status:'можно основать',badge:0,locked:0};
 if(c.truck)return {status:c.truck.back_at<=now?'грузовик вернулся':'грузовик в рейсе',badge:0,locked:0};
 const ready=(c.lines||[]).filter(l=>l.ready_at<=now).length;
 if(ready)return {status:`мешки готовы: ${ready}`,badge:0,locked:0};
 const site=BUILD_ORDER.find(b=>!c.build[b].built);
 if(site)return {status:`стройка: ${R.buildings[site].name.toLowerCase()}`,badge:0,locked:0};
 return {status:`${c.members.length} ${c.members.length===1?'участник':'участника'} и жители`,badge:0,locked:0};
}

/** The sheet of a place (ui.sheet: a building or 'office', the members) or the whole cooperative (null, 'list'). */
export function renderCooperative(p,ui){
 const {S,el,button,card,note,heading,meter,growthMeter,timer,fmt,itemName,stock,command,safe,duration,now}=ui;
 const v=S.me.cooperative,R=v?.rules,c=v?.coop,t=now(),sheet=c&&PLACES.includes(ui.sheet)?ui.sheet:null;
 const title=sheet==='office'?c.name:sheet?R.buildings[sheet].name:'Кооператив';
 heading(title,sheet?'КООПЕРАТИВ':'ЗА ОКОЛИЦЕЙ');
 if(!v){note('Кооператив пока недоступен.',p);return;}
 const act=(label,kind,data,cls='qw-btn primary wide',disabled=false)=>button(label,safe(()=>command(kind,data)),cls,disabled);
 const withHint=(btn,hint)=>{const w=el('div',null,'qw-btn-stack');w.append(btn,el('p',hint,'qw-btn-hint'));return w;};   // the hint's margin is set for a stack
 if(!c){
  const intro=card('Земля кооператива','Элеватор, мукомольня и гараж с грузовиком','home');
  intro.append(el('p','Соседи строят вместе новую землю: зерно с ферм идёт на элеватор, мукомольня делает мешки, грузовик возит их в город. Выручку рейсов делят по вкладу за последние 7 дней. Жители деревни работают с вами каждый день.','note'));
  if(S.me.level<R.level){intro.append(el('p',`Откроется с ${R.level} уровня. Сейчас — ${S.me.level}.`,'note'));p.append(intro);return;}
  for(const inv of v.invites||[]){
   const ic=card(inv.name,`Зовут в кооператив · участников: ${inv.members}`,'friends');
   ic.append(act('Вступить','coop_join',{coop:inv.id}));p.append(ic);
  }
  intro.append(withHint(act('Основать кооператив','coop_found',{}),'Название — по имени твоей фермы. Соседей позовёшь потом.'));
  p.append(intro);return;
 }
 const all=()=>{if(sheet&&ui.open){const row=el('div',null,'qw-btn-stack');row.append(button('Весь кооператив списком',()=>ui.open('list'),'qw-btn secondary wide'));p.append(row);}};
 const place={elevator:elevatorCard,mill:millCard,garage:garageCard};
 if(sheet==='office'){p.append(membersCard());logCard();leaveCard();all();return;}
 if(sheet){p.append(c.build[sheet].built?place[sheet]():siteCard(sheet));all();return;}
 // the whole cooperative: the members, the building site, the working buildings, what happened
 p.append(membersCard());
 for(const b of BUILD_ORDER)if(!c.build[b].built)p.append(siteCard(b));
 for(const b of BUILD_ORDER)if(c.build[b].built)p.append(place[b]());
 logCard();leaveCard();

 function membersCard(){   // the members and their shares
  const mem=card(c.name,`Участников: ${c.members.length} · казна ${fmt(c.treasury)} монет`,'friends');
  const list=el('ul',null,'coop-members');
  for(const m of c.members){const li=el('li');li.append(el('strong',m.me?`${m.name} (ты)`:m.name),el('span',`${m.share} %`,'coop-share'));list.append(li);}
  {const li=el('li');li.append(el('strong',`Жители: ${R.residents.join(', ')}`),el('span',`${c.residents_share} %`,'coop-share'));list.append(li);}
  mem.append(list,el('p',`Доля — твой вклад за последние ${R.share_days} дней. Рейс: ${R.treasury_pct} % — в казну, остальное — участникам по долям. Доля жителей идёт в казну.`,'note'));
  if(c.bonuses.length)mem.append(el('p','Призвания участников: '+c.bonuses.map(b=>R.bonus[b]).join('; ')+'.','note'));
  mem.append(button('Пригласить соседа',safe(()=>inviteDialog(ui,c)),'qw-btn secondary wide'));
  return mem;
 }
 function siteCard(b){   // a building of the site: its share of coins and goods
  const spec=R.buildings[b],st=c.build[b],sc=card(spec.name,spec.text,'home');
  if(spec.after&&!c.build[spec.after].built){sc.append(el('p',`Строится после: ${R.buildings[spec.after].name.toLowerCase()}.`,'note'));return sc;}
  const left=spec.coins-st.coins;
  sc.append(meter(Math.round(st.progress*1000),1000),el('p',`Готово ${Math.floor(st.progress*100)} % · ${STAGE[st.stage]??STAGE[0]}. Монеты: ${fmt(st.coins)} из ${fmt(spec.coins)}.`,'note'));
  const goodsLeft=Object.fromEntries(Object.entries(spec.goods).map(([k,q])=>[k,q-(st.goods[k]||0)]).filter(([,q])=>q>0));
  if(Object.keys(goodsLeft).length){
   sc.append(ui.goods(goodsLeft));
   const give=Object.fromEntries(Object.entries(goodsLeft).map(([k,q])=>[k,Math.min(q,stock(k))]).filter(([,q])=>q>0));
   if(Object.keys(give).length)sc.append(act('Сдать товары: '+Object.entries(give).map(([k,q])=>`${itemName(k).toLowerCase()} ×${fmt(q)}`).join(', '),'coop_build',{building:b,items:give}));
  }
  if(left>0){
   const row=el('div',null,'qw-btn-row qw-equal');
   for(const n of [...STEPS.filter(x=>x<left),left])row.append(act(n===left?`Всё: ${fmt(n)}`:`+${fmt(n)}`,'coop_build',{building:b,coins:n},'qw-btn secondary',S.me.coins<n));
   sc.append(el('p','Вложить монеты:','note'),row);
  }
  return sc;
 }
 function elevatorCard(){   // the barn and the grain of the farm
  const used=Object.values(c.barn).reduce((a,q)=>a+q,0),ec=card(R.buildings.elevator.name,`Зерно: ${fmt(used)} из ${fmt(R.barn_cap)}`,'wheat');
  ec.append(meter(used,R.barn_cap));
  if(used)ec.append(el('p',Object.entries(c.barn).map(([k,q])=>`${itemName(k)} ${fmt(q)}`).join(' · '),'note'));
  const mine=R.grains.filter(k=>stock(k)>0);
  if(mine.length&&used<R.barn_cap){
   ec.append(withHint(button('Сдать зерно…',safe(()=>deliverDialog(ui,R,mine,R.barn_cap-used)),'qw-btn primary wide'),'Сколько сдать, выбираешь сам. Сданное засчитывается в твою долю по цене рынка.'));
  }else if(!mine.length)ec.append(el('p','Элеватор принимает пшеницу, ячмень, просо, гречиху, рис, нут, овёс и кукурузу.','note'));
  return ec;
 }
 function millCard(){   // two lines, the sacks and the sacks to the farm
  const mc=card(R.buildings.mill.name,`Линии: ${c.lines.length} из ${R.lines} · партия ${duration(c.batch_seconds)}`,'workshop');
  for(const l of c.lines){const row=el('div',null,'coop-line');const nm=el('span',R.sacks[l.sack].name);if(l.ready_at>t){const left=el('small',null,'coop-left');left.append(timer(l.ready_at));nm.append(left);}row.append(nm,l.ready_at<=t?el('span','готово','coop-ready'):growthMeter(l.started,l.ready_at));mc.append(row);}
  const sacks=Object.entries(c.sacks);
  mc.append(el('p',sacks.length?'Мешки: '+sacks.map(([k,q])=>`${R.sacks[k].name} ×${q}`).join(' · '):'Мешков пока нет.','note'));
  const stack=el('div',null,'qw-btn-stack');
  if(c.lines.length<R.lines)for(const [k,sp] of Object.entries(R.sacks)){
   const ok=Object.entries(sp.inputs).every(([g,q])=>(c.barn[g]||0)>=q);
   if(!ok)continue;
   stack.append(act(`Молоть: ${sp.name} (${Object.entries(sp.inputs).map(([g,q])=>`${itemName(g).toLowerCase()} ${q}`).join(' + ')})`,'coop_mill',{sack:k},'qw-btn secondary wide'));
  }
  if(stack.childElementCount)mc.append(stack);
  else if(c.lines.length<R.lines)mc.append(el('p','Для новой партии на элеваторе не хватает зерна.','note'));
  // sacks to the farm: for the member's own share of the last days, at the sack's city price
  const takeable=sacks.filter(([k])=>R.take[k]);
  if(takeable.length){
   mc.append(el('h3','Забрать на ферму','subheading'));
   for(const [k] of takeable){
    const sp=R.sacks[k],tk=R.take[k],row=el('div',null,'qw-action-row coop-order'),txt=el('div');
    txt.append(el('strong',`${sp.name} → ${itemName(tk.item).toLowerCase()} ×${tk.qty}`),el('small',`из доли: ${fmt(sp.price)} монет`));
    row.append(txt,act('На ферму','coop_take',{sack:k,qty:1},'qw-btn secondary small',c.my_share<sp.price));
    mc.append(row);
   }
   mc.append(el('p',`Забрать мешки на ферму можно на сумму твоего вклада за ${R.share_days} дней: сейчас ${fmt(c.my_share)} монет. Забранное уменьшает твою долю в рейсах.`,'qw-btn-hint'));
  }
  return mc;
 }
 function garageCard(){   // the truck and the city's orders
  const gc=card(R.buildings.garage.name,`Грузовик везёт до ${c.truck_cap} мешков`,'tractor');
  if(c.truck){gc.append(el('p',`В рейсе: ${c.truck.city.toLowerCase()}, ${R.sacks[c.truck.sack].name.toLowerCase()} ×${c.truck.qty} · ${fmt(c.truck.pay)} монет.`,'note'),...(c.truck.back_at<=t?[el('p','Грузовик вернулся — выручка придёт при следующем заходе.','note')]:[growthMeter(c.truck.left_at,c.truck.back_at),(()=>{const w=el('p','Вернётся через ','note');w.append(timer(c.truck.back_at));return w;})()]));}
  gc.append(el('h3','Заказы города на сегодня','subheading'));
  for(const o of c.orders){
   const row=el('div',null,'qw-action-row coop-order'),txt=el('div');
   txt.append(el('strong',`${o.city}: ${R.sacks[o.sack].name.toLowerCase()} ×${o.qty}`),el('small',`${duration(o.seconds)} · ${fmt(o.pay)} монет${o.taken?' · отвезли':''}`));
   const have=c.sacks[o.sack]||0;
   row.append(txt,o.taken?el('span','✓','coop-ready'):act(have>=o.qty?'Отправить':`Нужно ${o.qty}, есть ${have}`,'coop_run',{order:o.id},'qw-btn secondary small',have<o.qty||!!c.truck));
   gc.append(row);
  }
  gc.append(el('p',`Заказ, на который не хватило мешков, сгорает к полуночи без штрафа. Топливо (${R.fuel_pct} % заказа) — из казны, а если в ней пусто — с того, кто отправляет.`,'qw-btn-hint'));
  return gc;
 }
 function logCard(){
  if(!c.log?.length)return;
  const lc=el('details',null,'card coop-log');lc.append(el('summary','Что было в кооперативе'));
  const ul=el('ul');for(const [at,text] of c.log.slice(0,10)){ul.append(el('li',`${new Date(at*1000).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Moscow'})} — ${text}`));}
  lc.append(ul);p.append(lc);
 }
 function leaveCard(){
  const out=el('details',null,'card coop-leave');out.append(el('summary','Выйти из кооператива'),el('p','Вложенное остаётся кооперативу, полученное — твоё. Вернуться можно по новому приглашению.','note'),act('Выйти','coop_leave',{},'qw-btn danger wide'));
  p.append(out);
 }
}

/** The grain to the elevator: the player picks how much of each grain goes, the rest stays on the farm. */
function deliverDialog(ui,R,mine,room){
 const {el,button,command,safe,modal,fmt,itemName,stock,field,close}=ui;
 const w=el('div',null,'coop-deliver'),inputs={};
 w.append(el('p',`На элеваторе свободно ${fmt(room)}. Сданное засчитывается в твою долю по цене рынка; семена для своих грядок оставь на складе.`,'note'));
 for(const k of mine){
  const have=stock(k),[wrap,q]=field(`${itemName(k)} · на складе ${fmt(have)}`,'number',0);
  q.min=0;q.max=Math.min(have,room);q.step=1;q.inputMode='numeric';inputs[k]=q;w.append(wrap);
 }
 const send=safe(async()=>{
  const items={};let sum=0;
  for(const [k,q] of Object.entries(inputs)){const n=Math.max(0,Math.min(Math.floor(Number(q.value)||0),stock(k)));if(n){items[k]=n;sum+=n;}}
  if(!sum)return;
  if(sum>room){ui.toast(`На элеваторе свободно только ${fmt(room)}.`,true);return;}
  if(await command('coop_deliver',{items}))close();
 });
 modal('Сдать зерно на элеватор',w,[button('Сдать',send,'primary')]);
}

async function inviteDialog(ui,c){
 const {el,button,command,safe,modal,request,API,close}=ui;
 const data=await request(API+'/neighbors');
 const inCoop=new Set(c.members.map(m=>m.farm)),asked=new Set(c.invites);
 const list=(data.neighbors||[]).filter(n=>n.status==='accepted'&&!inCoop.has(n.id));
 const w=el('div',null,'coop-invite');
 if(!list.length)w.append(el('p','Пригласить можно соседа. Сначала подружись с фермой в «Соседях».','note'));
 for(const n of list){
  const row=el('div',null,'qw-action-row'),txt=el('div');txt.append(el('strong',n.name),el('small',n.level<51?`${n.level} ур. · вступит с 51`:`${n.level} ур.`));
  row.append(txt,asked.has(n.id)?el('span','позвали','coop-ready'):button('Позвать',safe(async()=>{close();await command('coop_invite',{farm:n.id});}),'qw-btn secondary small'));
  w.append(row);
 }
 modal('Позвать в кооператив',w);
}
