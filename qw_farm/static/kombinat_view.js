/* «Заводская слобода» (docs/tasks/FARM_KOMBINAT.md, stage 1; the rules live on the server: qw_farm/kombinat.py).
   The land is a map (решение 9, docs/design/UI_RULES.md §6.1): the painted world with the land's live layers
   (kombinat_art.js → kombinatMap) on the farm's map screen (land_map.js). A tap on a building, the station, the wagon or the
   truck opens its sheet in the panel (renderKombinat with ui.sheet); «Списком» opens them all. app.js passes its UI helpers
   in `ui`. */
import {kombinatMap,KOMBINAT_MAP} from './kombinat_art.js?v=20261219-kbmap';
import {createLandMap} from './land_map.js?v=20261219-coopmap';

const ORDER=['canning','dairy','textile'];
const STEPS=[50000,200000];
const STAGE=['котлован','каркас','готово'];
const PLACES=[...ORDER,'station','store'];
/** Where the map opens: the land's middle (x 0..9, y 0..5 on the art's grid), raised by a mid building's height. */
export const KOMBINAT_MAP_CENTER=(M=>[(M.OX+(4.5-2.6)*36)/M.W,(M.OY+(4.5+2.6)*18-40)/M.H])(KOMBINAT_MAP);

/** The picture's state at the time t: the stage of each building, the lines with a shift on, the runs. */
export function kombinatState(v,t){
 const st={working:{},truck:v?.truck||null,wagon:v?.wagon||null};
 for(const line of ORDER){const l=v?.lines?.[line];st[line]=l?.stage??null;st.working[line]=!!(l?.shift&&l.shift.done_at>t);}
 return st;
}
const left=(s,dur)=>s>0?dur(s):'';
/** The plates over the map's places: a line's shift or its build, the station's orders and wagon, the store and its truck. */
export function kombinatPlates({view:v,rules:R,level,inventory={},now:t,duration}){
 const out={};
 if(!R)return out;
 if(level<R.level||!v){out.canning={status:`с ${R.level} ур.`,locked:true};return out;}
 for(const line of ORDER){
  const L=v.lines[line],spec=R.lines[line];
  if(L.built){
   const on=L.shift&&L.shift.done_at>t;
   const idle=!on&&L.today<R.shifts_a_day;
   out[line]={status:on?`смена: ${left(L.shift.done_at-t,duration)}`:L.today>=R.shifts_a_day?'на сегодня всё':'линия стоит',ready:idle,badge:idle?'Смена':''};
  }
  else if(v.site===line)out[line]={status:level<spec.level?`с ${spec.level} ур.`:`стройка: ${Math.floor((L.progress||0)*100)} %`,locked:level<spec.level};
  else out[line]={status:`с ${spec.level} ур.`,locked:true};
 }
 if(v.lines.canning.built){
  const have=b=>(v.store[b]||0)+(inventory[b]||0),send=v.orders.filter(o=>have(o.item)>=o.qty).length;
  out.station={status:v.wagon&&v.wagon.back_at>t?'вагон в пути':v.orders.length?`заказов: ${v.orders.length}`:'заказов нет',ready:send>0,badge:send?'Заказ':''};
  const n=Object.values(v.store).reduce((s,q)=>s+q,0);
  out.store={status:v.truck&&v.truck.back_at>t?'грузовик в пути':n?`ящиков: ${n}`:'пусто'};
 }
 return out;
}
/** The land's map: the painted world, the layers by the land's state, the places a tap opens. */
export function createKombinatMap({rules:R,icon,now,onPlace}){
 const M=KOMBINAT_MAP,S=M.shapes,line=id=>R?.lines?.[id];
 const places={
  canning:{box:S.canning.box,plate:S.canning.plate,name:line('canning')?.building||'Консервный комбинат',icon:'tomato_paste_box'},
  dairy:{box:S.dairy.box,plate:S.dairy.plate,name:line('dairy')?.building||'Молочный комбинат',icon:'condensed_milk_box'},
  textile:{box:S.textile.box,plate:S.textile.plate,name:line('textile')?.building||'Текстильная фабрика',icon:'chintz_roll'},
  station:{box:S.station.box,plate:S.station.plate,name:'Станция',icon:'tractor'},
  store:{box:null,plate:[11.2,7.4,58],name:'Склад слободы',icon:'shop'},
 };
 return createLandMap({cls:'kb-map',label:'Заводская слобода: комбинаты, фабрика, станция на ветке к городу, рабочий посёлок за дорогой.',
  W:M.W,H:M.H,OX:M.OX,OY:M.OY,art:M.art,stack:['back','train','mid','truck','front','smoke','night'],places,
  movers:{train:'station',truck:'store'},compose:(st,t)=>kombinatMap(kombinatState(st.view,t),t),plates:st=>kombinatPlates({...st,now:now()}),
  onPlace,icon,now});
}
/** The raw goods a shift lacks on the farm's store and what the residents ask for them (the server's _start). */
export function shiftNeeds(raw,stock,price,buyPct){
 const missing=Object.entries(raw).filter(([k,q])=>stock(k)<q).map(([k,q])=>[k,q-stock(k)]);
 return {missing,buy:missing.reduce((s,[k,q])=>s+Math.ceil(price(k)*q*buyPct/100),0)};
}
/** The menu line and the badge: what the factory land has for the player now. */
export function kombinatFacts(view,rules,level,now,inventory={}){
 if(!rules)return {status:'',badge:0,locked:0};
 if(level<rules.level)return {status:`С ${rules.level} ур.`,badge:0,locked:rules.level};
 if(!view)return {status:'',badge:0,locked:0};
 const open=ORDER.filter(l=>view.lines[l].built);
 if(!open.length)return {status:view.site?`стройка: ${rules.lines[view.site].building.toLowerCase()}`:'',badge:0,locked:0};
 const have=b=>(view.store[b]||0)+(inventory[b]||0);
 if(view.orders.some(o=>have(o.item)>=o.qty))return {status:'можно отправить заказ',badge:0,locked:0};
 const working=open.filter(l=>view.lines[l].shift&&view.lines[l].shift.done_at>now).length;
 if(working)return {status:`смены идут: ${working} из ${open.length}`,badge:0,locked:0};
 return {status:'линии стоят',badge:0,locked:0};
}

/** The sheet of a place (ui.sheet: a line, 'station', 'store') or the whole land (null, 'list'). */
export function renderKombinat(p,ui){
 const {S,el,button,card,note,heading,meter,growthMeter,timer,fmt,itemName,stock,command,safe,modal,duration,now,close,repeatToggle}=ui;
 const R=S.catalog.kombinat,v=S.me.kombinat,t=now(),sheet=PLACES.includes(ui.sheet)?ui.sheet:null;
 const title=sheet==='station'?'Станция':sheet==='store'?'Склад слободы':sheet?R?.lines?.[sheet]?.building:'Заводская слобода';
 heading(title||'Заводская слобода',sheet?'ЗАВОДСКАЯ СЛОБОДА':'ЗА ОКОЛИЦЕЙ');
 if(!R){note('Слобода пока недоступна.',p);return;}
 const all=()=>{if(sheet&&ui.open){const row=el('div',null,'qw-btn-stack');row.append(button('Вся слобода списком',()=>ui.open('list'),'qw-btn secondary wide'));p.append(row);}};
 if(!v){
  const intro=card('Заводская слобода','Комбинаты, фабрика и своя ветка к городу','workshop');
  intro.append(el('p',`Своя фабричная земля: сырьё фермы идёт в смены по ${duration(R.shift_seconds)}, из него выходят ящики консервов, молочного и рулоны ткани. Город берёт их по заказам — вагон уходит по ветке, жителям ящики возит грузовик.`,'note'),
   el('p',`Откроется с ${R.level} уровня. Сейчас — ${S.me.level}.`,'note'));
  p.append(intro);return;
 }
 if(v.bonus&&!sheet)note(`Твоё призвание: ${v.bonus.charAt(0).toLowerCase()+v.bonus.slice(1)}.`,p);
 const act=(label,kind,data,cls='qw-btn secondary small',disabled=false)=>button(label,safe(()=>command(kind,data)),cls,disabled);
 const price=k=>S.catalog.items[k]?.price||0;
 const built=ORDER.some(l=>v.lines[l].built);
 if(ORDER.includes(sheet)){
  const L=v.lines[sheet],spec=R.lines[sheet];
  if(L.built)p.append(lineCard(sheet));
  else if(v.site===sheet)p.append(siteCard());
  else{const c=card(spec.building,`Разряд ${spec.razryad} · ${spec.name.toLowerCase()}`,'home');c.append(el('p',spec.about,'note'),el('p',`Стройка откроется с ${spec.level} уровня, после предыдущего здания.`,'note'));p.append(c);}
  all();return;
 }
 if(sheet==='station'||sheet==='store'){
  if(!built)note('Ветка со станцией и грузовик появятся вместе с консервным комбинатом.',p);
  else p.append(sheet==='station'?ordersCard():storeCard());
  all();return;
 }
 // the whole land: the working lines with their store and the city's orders first; the next разряд (a longer goal) after them
 for(const line of ORDER)if(v.lines[line].built)p.append(lineCard(line));
 if(built)p.append(storeCard(),ordersCard());
 if(v.site)p.append(siteCard());

 function siteCard(){
  const line=v.site,L=v.lines[line],spec=R.lines[line];
  const sc=card(spec.building,`Разряд ${spec.razryad} · откроет: ${spec.name.toLowerCase()}`,'home');
  sc.append(el('p',spec.about,'note'));
  if(S.me.level<spec.level){sc.append(el('p',`Стройка начнётся с ${spec.level} уровня. Сейчас — ${S.me.level}.`,'note'));return sc;}
  const left=L.cost.coins-L.paid.coins;
  sc.append(meter(Math.round(L.progress*1000),1000),el('p',`Готово ${Math.floor(L.progress*100)} % · ${STAGE[L.stage]??STAGE[0]}. Монеты: ${fmt(L.paid.coins)} из ${fmt(L.cost.coins)}.`,'note'));
  const goodsLeft=Object.fromEntries(Object.entries(L.cost.goods).map(([k,q])=>[k,q-(L.paid.goods[k]||0)]).filter(([,q])=>q>0));
  if(Object.keys(goodsLeft).length){
   sc.append(ui.goods(goodsLeft));
   const give=Object.fromEntries(Object.entries(goodsLeft).map(([k,q])=>[k,Math.min(q,stock(k))]).filter(([,q])=>q>0));
   if(Object.keys(give).length)sc.append(act('Сдать: '+Object.entries(give).map(([k,q])=>`${itemName(k).toLowerCase()} ×${fmt(q)}`).join(', '),'kombinat_build',{coins:0,items:give},'qw-btn primary wide'));
  }
  if(left>0){
   const row=el('div',null,'qw-btn-row qw-equal');
   for(const n of [...STEPS.filter(x=>x<left),left])row.append(act(n===left?`Всё: ${fmt(n)}`:`+${fmt(n)}`,'kombinat_build',{coins:n,items:{}},'qw-btn secondary',S.me.coins<n));
   sc.append(el('p','Вложить монеты:','note'),row);
  }
  sc.append(el('p','Стройка идёт частями: котлован, каркас с половины вклада, потом здание.','qw-btn-hint'));
  return sc;
 }

 function lineCard(line){
  const L=v.lines[line],spec=R.lines[line],boxes=spec.boxes;
  const c=card(spec.building,`${spec.name} · смена ${duration(L.seconds)} · сегодня ${L.today} из ${R.shifts_a_day}`,boxes[0].id);
  if(L.shift){
   const sh=L.shift,row=el('div',null,'coop-line'),nm=el('span',`${itemName(sh.item)} ×${R.boxes}`);
   if(sh.done_at>t){const w=el('small',null,'coop-left');w.append(timer(sh.done_at));nm.append(w);}
   row.append(nm,growthMeter(sh.started_at,sh.done_at));c.append(row);
  }
  if(L.item){
   const chips=el('div',null,'qw-btn-stack repeat-chips'),tg=repeatToggle(itemName(L.item).toLowerCase(),L.auto,safe(()=>command('kombinat_auto',{line,enabled:!L.auto})));
   tg.append(el('span',L.auto?'Автоповтор включён':'Автоповтор'));chips.append(tg);c.append(chips);
   c.append(el('p',L.auto?`Бригадир запускает смены «${itemName(L.item).toLowerCase()}» одну за другой, пока хватает своего сырья и монет на зарплату — и когда тебя нет в игре. Не больше ${R.shifts_a_day} смен в сутки.`
    :`С автоповтором следующая смена «${itemName(L.item).toLowerCase()}» начнётся сама, пока хватает своего сырья.`,'qw-btn-hint'));
  }
  if(L.shift&&L.shift.done_at>t){
   const undo=t-L.shift.started_at<=R.undo_window;
   const stop=button(undo?'Отменить смену':'Остановить смену',safe(()=>undo?command('kombinat_cancel',{line}):confirmStop(line)),'qw-btn danger small');
   const row=el('div',null,'qw-btn-row kb-stop');row.append(stop);c.append(row);
   return c;
  }
  if(L.shift)return c;
  if(L.today>=R.shifts_a_day){c.append(el('p',`Сегодня на линии уже ${R.shifts_a_day} смены. Следующая — завтра.`,'note'));return c;}
  c.append(el('h3','Новая смена','subheading'));
  for(const b of boxes){
   const raw=L.raw[b.id],{missing,buy}=shiftNeeds(raw,stock,price,R.buy_pct),row=el('div',null,'qw-action-row coop-order'),txt=el('div');
   txt.append(el('strong',`${itemName(b.id)} ×${R.boxes}`),el('small',Object.entries(raw).map(([k,q])=>`${itemName(k).toLowerCase()} ${fmt(Math.min(stock(k),q))} из ${fmt(q)}`).join(' · ')+` · ящик ${fmt(b.price)} монет`));
   const cost=L.wage+buy,label=missing.length?`Докупить · ${fmt(buy)}`:'Запустить';
   row.append(txt,act(label,'kombinat_shift',{line,item:b.id,buy:!!missing.length},'qw-btn secondary small',S.me.coins<cost));
   c.append(row);
  }
  c.append(el('p',`Смена: ${R.boxes} ящиков за ${duration(L.seconds)}. Сырьё уходит со склада сразу, рабочим — ${fmt(L.wage)} монет. Чего не хватает, докупается у жителей в полтора раза дороже рынка.`,'qw-btn-hint'));
  return c;
 }

 function storeCard(){
  const boxes=Object.entries(v.store),sum=boxes.reduce((s,[,q])=>s+q,0);
  const sc=card('Склад слободы',sum?`Ящиков: ${fmt(sum)}`:'Пока пусто','shop');
  if(v.truck){
   sc.append(el('p',v.truck.back_at<=t?'Грузовик вернулся.':'Грузовик возит ящики жителям.','note'));
  }
  for(const [b,q] of boxes){
   const row=el('div',null,'kb-store-row'),head=el('div',null,'kb-store-head'),txt=el('div');
   txt.append(el('strong',`${itemName(b)} ×${q}`),el('small',`ящик ${fmt(price(b))} монет`));head.append(ui.icon(b),txt);
   const btns=el('div',null,'qw-btn-row qw-equal');
   btns.append(act('На ферму','kombinat_take',{item:b,qty:q}),act(`Продать · ${fmt(price(b)*q)}`,'kombinat_sell',{item:b,qty:q}));
   row.append(head,btns);sc.append(row);
  }
  sc.append(el('p','Продажа — сразу: грузовик везёт ящики жителям. На склад фермы ящики забирают для фонда деревни и подарков.','qw-btn-hint'));
  return sc;
 }

 function ordersCard(){
  const oc=card('Заказы города',`Каждый день — ${R.orders_a_day} заказа под открытые линии`,'tractor');
  if(v.wagon&&v.wagon.back_at>t){const w=el('p','Вагон в пути, вернётся через ','note');w.append(timer(v.wagon.back_at));oc.append(w);}
  if(!v.orders.length)oc.append(el('p','Заказов пока нет: новые придут завтра.','note'));
  for(const o of v.orders){
   const have=(v.store[o.item]||0)+stock(o.item),row=el('div',null,'qw-action-row coop-order'),txt=el('div');
   txt.append(el('strong',`${o.city}: ${itemName(o.item).toLowerCase()} ×${o.qty}`),el('small',`${fmt(o.pay)} монет · осталось ${duration(o.until-t)}`));
   row.append(txt,act(have>=o.qty?'Отправить':`Есть ${have} из ${o.qty}`,'kombinat_order',{order:o.id},'qw-btn secondary small',have<o.qty));
   oc.append(row);
  }
  oc.append(el('p','Заказ платит больше цены ящиков, деньги — сразу, вагон уходит по ветке. Не успел — заказ сгорает без штрафа. Ящики берутся со склада слободы, потом со склада фермы.','qw-btn-hint'));
  return oc;
 }

 function confirmStop(line){
  const L=v.lines[line],w=el('div');
  w.append(el('p',`Смена «${itemName(L.shift.item).toLowerCase()}» остановится без ящиков и опыта. Вернётся половина сырья, зарплата останется у рабочих. Автоповтор выключится.`,'note'));
  modal('Остановить смену?',w,[button('Остановить',safe(async()=>{if(await command('kombinat_cancel',{line}))close();}),'qw-btn danger')]);
 }
}
