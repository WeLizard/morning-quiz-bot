/* «Кооператив» panel (docs/tasks/FARM_COOPERATIVE.md, stage 1; rules on the server: qw_farm/coop.py). The land picture is
   composed from the generated layers (coop_art.js) by the state of the build. app.js passes its UI helpers in `ui`. */
import {coopSvg,coopTruckRoad,COOP_VIEW,COOP_CARD_VIEW} from './coop_art.js?v=20261213-coop7';

const BUILD_ORDER=['elevator','mill','garage'];
const STEPS=[10000,50000];

export function coopStages(c){
 const b=c?.build;return {elevator:b?.elevator?.stage??2,mill:b?.mill?.stage??2,garage:b?.garage?.stage??2};
}
/** Inner markup for the 160×68 menu card (app.js headerCardArt clips it): the land as the coop has it, or built. */
export function coopCardInner(c){
 return coopSvg(coopStages(c),c?.truck?null:undefined,COOP_CARD_VIEW).replace('<svg ','<svg width="160" height="68" preserveAspectRatio="xMidYMid slice" ');
}
/** The land picture; on a run the truck is on the road by the time t (coopTruckRoad) or away in the city. */
export function coopPicture(c,card=false,t=Date.now()/1000){
 const w=document.createElement('div');w.className=card?'coop-card-art':'coop-land';
 w.innerHTML=coopSvg(coopStages(c),c?.truck?coopTruckRoad(c.truck,t):undefined,card?COOP_CARD_VIEW:COOP_VIEW,c?.name||'Земля кооператива');
 const svg=w.firstElementChild;if(card){svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');svg.setAttribute('preserveAspectRatio','xMidYMid slice');}
 return w;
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

export function renderCooperative(p,ui){
 const {S,el,button,card,note,heading,meter,growthMeter,timer,fmt,itemName,stock,command,safe,modal,duration,now,request,API,close}=ui;
 heading('Кооператив','ЗА ОКОЛИЦЕЙ');
 const v=S.me.cooperative;
 if(!v){note('Кооператив пока недоступен.',p);return;}
 const R=v.rules,c=v.coop,t=now();
 const pic=coopPicture(c,false,t);p.append(pic);
 if(c?.truck){   // the truck drives while the panel is open; the timer ends with the picture
  const tick=setInterval(()=>{if(!pic.isConnected){clearInterval(tick);return;}pic.replaceChildren(...coopPicture(c,false,now()).childNodes);},20000);
 }
 const act=(label,kind,data,cls='qw-btn primary wide',disabled=false)=>button(label,safe(()=>command(kind,data)),cls,disabled);
 if(!c){
  const intro=card('Земля кооператива','Элеватор, мукомольня и гараж с грузовиком','home');
  intro.append(el('p','Соседи строят вместе новую землю: зерно с ферм идёт на элеватор, мукомольня делает мешки, грузовик возит их в город. Выручку рейсов делят по вкладу за последние 7 дней. Жители деревни работают с вами каждый день.','note'));
  if(S.me.level<R.level){intro.append(el('p',`Откроется с ${R.level} уровня. Сейчас — ${S.me.level}.`,'note'));p.append(intro);return;}
  for(const inv of v.invites||[]){
   const ic=card(inv.name,`Зовут в кооператив · участников: ${inv.members}`,'friends');
   ic.append(act('Вступить','coop_join',{coop:inv.id}));p.append(ic);
  }
  intro.append(act('Основать кооператив','coop_found',{}),el('p','Название — по имени твоей фермы. Соседей позовёшь потом.','qw-btn-hint'));
  p.append(intro);return;
 }
 // members and shares
 const mem=card(c.name,`Участников: ${c.members.length} · казна ${fmt(c.treasury)} монет`,'friends');
 const list=el('ul',null,'coop-members');
 for(const m of c.members){const li=el('li');li.append(el('strong',m.me?`${m.name} (ты)`:m.name),el('span',`${m.share} %`,'coop-share'));list.append(li);}
 {const li=el('li');li.append(el('strong',`Жители: ${R.residents.join(', ')}`),el('span',`${c.residents_share} %`,'coop-share'));list.append(li);}
 mem.append(list,el('p',`Доля — твой вклад за последние ${R.share_days} дней. Рейс: ${R.treasury_pct} % — в казну, остальное — участникам по долям. Доля жителей идёт в казну.`,'note'));
 if(c.bonuses.length)mem.append(el('p','Призвания участников: '+c.bonuses.map(b=>R.bonus[b]).join('; ')+'.','note'));
 mem.append(button('Пригласить соседа',safe(()=>inviteDialog(ui,c)),'qw-btn secondary wide'));
 p.append(mem);
 // the building site
 for(const b of BUILD_ORDER){
  const spec=R.buildings[b],st=c.build[b];
  if(st.built)continue;
  const sc=card(spec.name,spec.text,'home');
  if(spec.after&&!c.build[spec.after].built){sc.append(el('p',`Строится после: ${R.buildings[spec.after].name.toLowerCase()}.`,'note'));p.append(sc);continue;}
  const left=spec.coins-st.coins;
  sc.append(meter(Math.round(st.progress*1000),1000),el('p',`Готово ${Math.floor(st.progress*100)} % · ${['котлован','каркас','готово'][st.stage]}. Монеты: ${fmt(st.coins)} из ${fmt(spec.coins)}.`,'note'));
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
  p.append(sc);
 }
 // elevator: the barn and the grain of the farm
 if(c.build.elevator.built){
  const used=Object.values(c.barn).reduce((a,q)=>a+q,0),ec=card(R.buildings.elevator.name,`Зерно: ${fmt(used)} из ${fmt(R.barn_cap)}`,'wheat');
  ec.append(meter(used,R.barn_cap));
  if(used)ec.append(el('p',Object.entries(c.barn).map(([k,q])=>`${itemName(k)} ${fmt(q)}`).join(' · '),'note'));
  const mine=R.grains.filter(k=>stock(k)>0);
  if(mine.length&&used<R.barn_cap){
   ec.append(button('Сдать зерно…',safe(()=>deliverDialog(ui,R,mine,R.barn_cap-used)),'qw-btn primary wide'));
   ec.append(el('p','Сколько сдать, выбираешь сам. Сданное засчитывается в твою долю по цене рынка.','qw-btn-hint'));
  }else if(!mine.length)ec.append(el('p','Элеватор принимает пшеницу, ячмень, просо, гречиху, рис, нут, овёс и кукурузу.','note'));
  p.append(ec);
 }
 // the mill: two lines and the sacks
 if(c.build.mill.built){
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
  p.append(mc);
 }
 // the garage: the truck and the city's orders
 if(c.build.garage.built){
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
  p.append(gc);
 }
 if(c.log?.length){
  const lc=el('details',null,'card coop-log');lc.append(el('summary','Что было в кооперативе'));
  const ul=el('ul');for(const [at,text] of c.log.slice(0,10)){ul.append(el('li',`${new Date(at*1000).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Moscow'})} — ${text}`));}
  lc.append(ul);p.append(lc);
 }
 const out=el('details',null,'card coop-leave');out.append(el('summary','Выйти из кооператива'),el('p','Вложенное остаётся кооперативу, полученное — твоё. Вернуться можно по новому приглашению.','note'),act('Выйти','coop_leave',{},'qw-btn danger wide'));
 p.append(out);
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
