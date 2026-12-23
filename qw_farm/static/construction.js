// Village construction and the market rows (docs/tasks/FARM_VILLAGE_CONSTRUCTION.md). The server owns every number
// (qw_farm/construction.py, S.me.village_build); this module only shows them and sends build_contribute / build_speedup /
// stall_list / stall_buy / stall_cancel and tavern commands. Existing components only, no art of its own.
const STAGE_LOWER=['котлован','каркас','отделка'];
// a project with its own stages («Большой тракт»: просека, насыпь, мостовая) sends their names
const stageLower=p=>(p.stage_names?.[p.stage]||'').toLowerCase()||STAGE_LOWER[p.stage];
const TIER_ICON=['','①','②','③'];
const TAVERN_NAME='Игривая кобыла';
const TRAY_DISHES={pie:'Пирог',tea:'Чай',pancake:'Оладьи',bread:'Хлеб'};
const TAVERN_TOASTS={
 harvest:'За урожай!',
 dill:'За тех, кто посадил укроп и нашёл его весной!',
 foam:'Чтоб пенка выше забора!',
};

export const view=me=>me?.village_build||null;
export const project=(v,id)=>(v?.projects||[]).find(p=>p.id===id)||null;
export const rowsOpen=v=>!!v?.rows?.open;
export const clearOfHeader=(rect,header,gap=8)=>rect.top>=header.bottom+gap||rect.right<=header.left||rect.left>=header.right;
export function cashBonusText(budget,format=String){
 return budget?`Общий денежный бонус за московские сутки: ${format(budget.remaining)} из ${format(budget.cap)} мон. осталось (3% дохода).${budget.remaining<=0?' Лимит исчерпан.':''}`:'';
}
/** Scene decorations use public honours only; personal tier is never a substitute. */
export function buildingEffectState(me){
 const build=view(me),honor=build?.honor_details||{};
 const tavern=project(build,'tavern')?.status==='done'?(honor.tavern||[]):[];
 const fair=!!build?.fairground?.open;
 // The third tier's name on the players' stall and on the verst post: the viewer's own farm if it earned the board, else the
 // first of the honoured (hidden from the ratings, a farm is not among them, but still sees its own name).
 const board=id=>{const p=project(build,id);return p?.status!=='done'?'':Number(p.mine?.tier)===3&&me?.name?me.name:honor[id]?.[0]?.name||'';};
 return {tavern,plate:board('stalls'),post:board('road'),flag:fair&&!!me?.festival?.fair&&(honor.fairground||[]).length>0,
  stalls:fair&&fairDay(me), podium:fair&&fairDay(me)};
}
/** A fair on the field today: a festival's fair or the weekend fair (fair_weekend.py). */
function fairDay(me){
 return !!me?.festival?.fair||!!view(me)?.fairground?.weekend?.active;
}
/** The art a site shows on the map (§2.4, village-build.svg): the finished works of the stage — soon until the pit is dug,
 * pit while it is dug and until the frame works start, frame from then on, done when open. */
export function siteArt(p){
 if(!p||p.status==='soon')return 'soon';
 if(p.status==='done')return 'done';
 const stage=Number(p.stage)||0,work=p.status==='working';
 if(stage===0)return work?'pit':'soon';
 return stage===1&&!work?'pit':'frame';
}
/** The crew (Krot and two residents) stands on the site while the residents work. */
export const crewAt=p=>p?.status==='working';
/** Stalls of the rows (§5.1): Сорока's only on her visit, Sonya's shuttered 23–7 Moscow time, the players' one while it has lots. */
export function stallStates(me,now){
 const hour=Math.floor(((Number(now)||0)+3*3600)%86400/3600),rows=me?.village_build?.rows;
 return {magpie:me?.merchant_view?.active?'open':'closed',igor:'open',sonya:hour>=23||hour<7?'closed':'open',agata:'open',post:'open',
  player:rows?.lots?.length||rows?.own?.length?'open':'closed'};
}

export function refFor(level,bands){
 const lv=Math.max(1,Math.min(50,Number(level)||1));
 for(const [lo,hi,value] of bands||[])if(lv>=lo&&lv<=hi)return value;
 return 1;
}
/** Part of a stage still to be paid in, per need key: [{key, need, got, left}]; coins last. */
export function needRows(p){
 const rows=Object.entries(p?.need||{}).map(([key,need])=>({key,need,got:Math.min(need,p.got?.[key]||0),left:Math.max(0,need-(p.got?.[key]||0))}));
 return [...rows.filter(r=>r.key!=='coins'),...rows.filter(r=>r.key==='coins')];
}
export function stagePct(p){
 const rows=needRows(p),total=rows.reduce((s,r)=>s+r.need,0);
 return total?Math.floor(100*rows.reduce((s,r)=>s+r.got,0)/total):0;
}
export function timeLeft(seconds){
 seconds=Math.max(0,Math.ceil(seconds));
 const d=Math.floor(seconds/86400),h=Math.floor(seconds%86400/3600),m=Math.ceil(seconds%3600/60);
 if(d)return h?`${d} д ${h} ч`:`${d} д`;
 if(h)return m&&m<60?`${h} ч ${m} мин`:`${h} ч`;
 return `${Math.max(1,m)} мин`;
}
/** The caption on the map and on the site sign. */
export function siteLabel(p,fallback,now){
 if(!p||p.status==='soon')return `Скоро · ${fallback}`;
 if(p.status==='collecting')return `${p.name} · ${stageLower(p)} · ${stagePct(p)}%`;
 if(p.status==='working')return `${p.name} · ${stageLower(p)} · готово через ${timeLeft((p.work_until||now)-now)}`;
 return `${p.name} · готово`;
}
/** Own tier and what is missing for the next one, in coins of value at the player's level. */
export function tierInfo(p,v,level,bands){
 const mine=p?.mine||{tier:0,share_bp:0,value:0},bp=v?.tier_bp||[1000,4000,10000],names=v?.tier_names||['','Помощник','Мастер','Почётный строитель'];
 const next=mine.tier<3?bp[mine.tier]:null,ref=refFor(level,bands);
 return {tier:mine.tier,name:names[mine.tier]||'',nextName:next==null?null:names[mine.tier+1],
  missing:next==null?0:Math.max(0,Math.ceil((next-mine.share_bp)*ref/10000))};
}
/** Hint under the contribute button; exactly what the server will accept, clipped to what the stage still needs. */
export function offerLimit(row,stock,coinsEarned){
 if(row.key==='coins')return Math.max(0,Math.min(row.left,coinsEarned));
 return Math.max(0,Math.min(row.left,stock[row.key]||0));
}
/** Stone of the quarry counts for the wood of a stage by its price (construction.py STONE_FOR_WOOD): the rows the form offers
 *  under the wood, [{key, per, max}] — per: wood for one stone (may be fractional), max: stones that the wood still left takes. */
export const STONE_FOR_WOOD=['cut_stone','rubble_stone'];
const unitCredit=item=>Math.floor((item?.fund_price??item?.price??0)*125/100);
export function stoneRows(rows,stock,items){
 const wood=rows.find(r=>r.key==='wood'&&r.left>0);if(!wood)return [];
 const uw=unitCredit(items?.wood);if(!uw)return [];
 return STONE_FOR_WOOD.filter(k=>(stock[k]||0)>0&&unitCredit(items?.[k])>0).map(k=>{const us=unitCredit(items[k]);
  return {key:k,per:us/uw,max:Math.min(stock[k],Math.ceil(wood.left*uw/us))};});
}
export function lotPriceRange(base,minPct=100,maxPct=150){return [base,Math.floor(base*maxPct/100)];}
export function buyBlock(lot,earned,rows){
 if(lot.buys_today>=rows.buys_per_day)return 'Сегодня уже три покупки у этого продавца';
 if(earned<lot.qty*lot.unit_price)return 'Не хватает заработанных монет';
 return '';
}
export function energyChoice(inventory,energy,room){
 const best=energy.map(id=>[id,inventory?.[id]||0]).sort((a,b)=>b[1]-a[1])[0];
 if(!best||!best[1])return null;
 const per=7200,qty=Math.min(best[1],Math.floor(room/per));
 return qty>0?{item:best[0],qty}:null;
}

/** «Помочь бригаде» (construction.py help_crew): {can, label, note}. A free hand once in three hours: while a stage collects it
 *  brings a share of the goods (up to half of them), while the residents work it takes an hour off (up to 12 h a stage). */
export function helpState(b,p,now,itemName=k=>k){
 const room=p?.help||{},ready=Number(b?.help?.ready_at)||0,share=Object.entries(room.share||{});
 const label=p?.status==='working'?'Помочь бригаде · −1 ч':share.length?`Помочь бригаде · ${share.map(([k,q])=>`${itemName(k).toLowerCase()} +${q}`).join(', ')}`:'Помочь бригаде';
 if(!b?.level_ok)return {can:false,label,note:`Помогать стройке можно с ${b?.level||8} уровня.`};
 if(p?.status==='collecting'&&!(room.collect>0&&share.length))
  return {can:false,label,note:'Руками этот этап больше не ускорить: нужны материалы и монеты.'};
 if(p?.status==='working'&&!(room.work>0))return {can:false,label,note:'Жители и так работают на пределе: руками этот этап больше не ускорить.'};
 if(p?.status!=='collecting'&&p?.status!=='working')return {can:false,label,note:''};
 if(ready>now)return {can:false,label,note:`Бригада отдыхает после твоей помощи: следующая через ${timeLeft(ready-now)}.`,wait:ready-now};
 return {can:true,label,note:p.status==='working'?'Бесплатно, раз в 3 часа: этап будет готов на час раньше.'
  :'Бесплатно, раз в 3 часа: Крот с бригадой добудут часть товаров сами. Монеты всё равно собирают игроки.'};
}
/** «?» over a place on the map: something there can be done right now (docs/design/UI_RULES.md §9, «Знак ?»). For a village site:
 *  a crew to help, or a finished building with today's free action still open. */
export function siteAsk(me,id,now){
 const b=view(me),p=project(b,id);
 if(!b||!p)return false;
 if(p.status==='collecting'||p.status==='working')return helpState(b,p,now).can;
 if(p.status!=='done')return false;
 if(id==='tavern'){
  const t=b.tavern;if(!t)return false;
  const stock=me?.inventory||{};
  return !t.puzzle?.done||!t.toast||(t.orders||[]).some(o=>!o.done&&(stock[o.item]||0)>=(o.qty||1));
 }
 if(id==='greenhouse'){
  const g=b.greenhouse;if(!g?.open)return false;
  if(g.bed?.crop)return !!g.bed.ready;
  return !!(g.can_plant&&(g.seeds||[]).some(s=>s.count>0&&s.level<=(me?.level||0)))||!!(g.can_vote&&!g.vote);
 }
 if(id==='fairground'){
  const w=b.fairground?.weekend;
  if(!w?.active||!w.level_ok)return false;
  return !w.entry&&(w.own||[]).length>0||(me?.village_games?.pukh_ballista?.attempts_left||0)>0;
 }
 return false;
}

export function createConstruction(h){
 const v=()=>view(h.me());
 const earned=()=>Math.max(0,(h.me()?.coins||0)-(h.me()?.starter_credit||0));
 const bands=()=>h.catalog()?.economy?.income_ref||[];
 // a built place has no plaque on the map, only its name on hover (app.js villageHoverBind): the name, without «· готово»
 const label=(id,fallback)=>{const p=project(v(),id);return id==='tavern'&&p?.status==='done'&&v()?.tavern?`Трактир «${TAVERN_NAME}»`
  :id==='fairground'&&v()?.fairground?.weekend?.active?'Ярмарка выходного дня':p?.status==='done'?p.name||fallback:siteLabel(p,fallback,h.now());};
 let trayDraft=null;

 function draftFor(day){
  const key=`qw-farm.tavern-tray.${h.me().id}`;
  if(trayDraft?.key===key&&trayDraft.day===day)return trayDraft;
  let cells=Array(6).fill(null);
  const allowed=v()?.tavern?.puzzle?.dishes||Object.keys(TRAY_DISHES);
  try{
   const saved=JSON.parse(sessionStorage.getItem(key));
   const candidate=saved?.cells;
   if(saved?.day===day&&Array.isArray(candidate)&&candidate.length===6){
    const dishes=candidate.filter(id=>id!==null);
    if(dishes.every(id=>allowed.includes(id))&&new Set(dishes).size===dishes.length)cells=candidate;
   }
  }catch{}
  trayDraft={key,day,cells,selected:null};
  return trayDraft;
 }

 function tavernControl(button,key){
  button.dataset.villageFocus=key;
  return button;
 }

 function tavernStatus(text,key){
  const status=tavernControl(h.el('p',text,'note'),key);
  status.tabIndex=-1;
  return status;
 }

 function renderTavernOrder(parent,day,order){
  const focus=order?.slot==null?'tavern-order':`tavern-order-${order.slot}`;
  const card=h.card(order?.slot>0?'Второй заказ дня':'Заказ дня',order?`${h.itemName(order.item)} ×${order.qty}`:null,order?.item||'orders');
  if(!order){
   h.note('Заказ появится, когда на ферме откроется подходящий рецепт.',card);
  }else if(order.done){
   card.append(tavernStatus(`Заказ сдан · +${h.fmt(order.coins)} мон.`,focus));
  }else{
   const stock=h.me().inventory?.[order.item]||0;
   card.append(h.goods({[order.item]:order.qty}));
   const send=tavernControl(h.button(`Сдать заказ · +${h.fmt(order.coins)} мон.`,
    ()=>h.command('tavern_order',{day,item:order.item,...(order.slot==null?{}:{slot:order.slot})}),'qw-btn secondary wide',stock<order.qty),focus);
   send.dataset.tavernOrder='';
   card.append(send);
   if(stock<order.qty)h.note('На складе пока не хватает блюда.',card);
  }
  parent.append(card);
 }

 function renderTray(parent,day,puzzle){
  // A solved tray pays 1 % of the day's income from the shared premium budget (tavern.TRAY_PCT); 0 once the budget is spent.
  const coins=puzzle.coins||0;
  const card=h.card('Поднос с характером',`Новая задача каждый день${puzzle.done?'':coins?` · награда ${h.fmt(coins)} мон. и печать`:' · награда — печать'}${puzzle.hard?' · посложнее':''}`,'pie');
  const left=10-(puzzle.stamps||0)%10;
  const stamps=h.el('p',`Печатей собрано: ${h.fmt(puzzle.stamps)}. До золотого пера: ${left}.`,'note');
  stamps.dataset.tavernStamps='';
  if(puzzle.done){
   const success=tavernStatus(`✓ Поднос пережил смену${coins?` · +${h.fmt(coins)} мон.`:''}`,'tavern-serve');
   success.dataset.tavernStamp='';
   card.append(success,stamps);
   parent.append(card);
   return;
  }

  const rules=h.el('ul',null,'note tavern-rules');
  for(const rule of puzzle.rules||[])rules.append(h.el('li',rule));
  const dishIds=(puzzle.dishes||['pie','tea','pancake']).filter(id=>Object.hasOwn(TRAY_DISHES,id));
  card.append(rules);

  const draft=draftFor(day);
  const palette=h.el('div',null,'qw-btn-row tavern-grid');
  palette.setAttribute('role','group');
  palette.setAttribute('aria-label','Блюда для подноса');
  if(dishIds.length>3)palette.classList.add('tavern-grid-4');
  const pieces=dishIds.map(id=>[id,TRAY_DISHES[id]]).map(([id,name])=>{
   const button=tavernControl(h.button(null,()=>{
    draft.selected=draft.selected===id?null:id;
    syncBoard();
   },'qw-btn tavern-dish'),`tavern-piece-${id}`);
   button.dataset.tavernPiece=id;
   button.append(h.icon(id),h.el('span',name));
   palette.append(button);
   return button;
  });

  const tray=h.el('div',null,'qw-btn-row tavern-grid tavern-tray');
  tray.setAttribute('role','group');
  tray.setAttribute('aria-label','Поднос, два ряда по три клетки');
  const slots=draft.cells.map((_,index)=>{
   const button=tavernControl(h.button(null,()=>{
    const at=draft.cells[index];
    if(draft.selected&&at!==draft.selected){
     const previous=draft.cells.indexOf(draft.selected);
     if(previous>=0)draft.cells[previous]=at;
     draft.cells[index]=draft.selected;
     try{sessionStorage.setItem(draft.key,JSON.stringify({day,cells:draft.cells}));}catch{}
     draft.selected=null;
    }else{
     draft.selected=at===draft.selected?null:at;
    }
    syncBoard();
   },'qw-btn tavern-dish'),`tavern-cell-${index}`);
   button.dataset.tavernCell=String(index);
   tray.append(button);
   return button;
  });
  const hint=h.el('p',null,'note tavern-hint');
  hint.setAttribute('role','status');
  const send=tavernControl(h.button('Подать',()=>h.command('tavern_serve',{day,cells:[...draft.cells]}),
   'qw-btn primary wide'),'tavern-serve');
  send.dataset.tavernServe='';

  function syncBoard(){
   for(const button of pieces)button.setAttribute('aria-pressed',String(button.dataset.tavernPiece===draft.selected));
   slots.forEach((button,index)=>{
    const id=draft.cells[index];
    const name=id?TRAY_DISHES[id]:'Пусто';
    button.replaceChildren(...(id?[h.icon(id)]:[]),h.el('span',name));
    button.setAttribute('aria-label',`Ряд ${Math.floor(index/3)+1}, место ${index%3+1}. ${name}`);
    button.setAttribute('aria-pressed',String(!!id&&id===draft.selected));
   });
   send.disabled=draft.cells.filter(Boolean).length!==dishIds.length;
   hint.textContent=draft.selected
    ?`Выбрано: ${TRAY_DISHES[draft.selected]}. Нажми на клетку.`
    :send.disabled?'Выбери блюдо, затем клетку. Блюда можно переставлять.':'Можно подать поднос или переставить блюда.';
  }
  syncBoard();
  card.append(palette,tray,hint,send,stamps);
  parent.append(card);
 }

 function renderTavern(parent,tavern){
  h.heading(TAVERN_NAME,'Овёс не подаём. Сами едим');
  for(const order of tavern.orders?.length?tavern.orders:[tavern.order])renderTavernOrder(parent,tavern.day,order);
  if(tavern.dinner){
   const dinner=tavern.dinner;
   const c=h.card('Ужин строителя',`П = ${h.fmt(dinner.nominal_amount??dinner.amount)} мон.`, 'coin');
   h.note(dinner.claimed?dinner.paid===0?'Сегодня ужин уже учтён. Денежная премия — 0 мон.':`Сегодня ужин уже получен.${dinner.paid==null?'':` Начислено: ${h.fmt(dinner.paid)} мон.`}`:dinner.available===false?'Ужин доступен со ступени «Помощник».':`При первой сдаче заказа за московские сутки — сейчас до ${h.fmt(dinner.amount)} мон. дополнительно. Сумма зависит от остатка общего денежного бонуса.`,c);
   const budget=cashBonusText(tavern.bonus_budget,h.fmt);if(budget)h.note(budget,c);
   parent.append(c);
  }
  if(tavern.can_favorite){
   const c=h.card('Любимое блюдо','Выбор почётного строителя');
   h.note(tavern.favorite?`Сейчас: ${h.itemName(tavern.favorite)}.`:'Выбери доступное блюдо для своей эмблемы.',c);
   const form=h.el('div',null,'build-form'),wrap=h.el('label','Блюдо','form-field'),select=h.el('select');
   select.setAttribute('aria-label','Любимое блюдо');
   for(const dish of tavern.dishes||[]){const option=h.el('option',dish.name);option.value=dish.id;select.append(option);}
   if((tavern.dishes||[]).some(dish=>dish.id===tavern.favorite))select.value=tavern.favorite;
   wrap.append(select);form.append(wrap,tavernControl(h.button('Выбрать блюдо',()=>h.command('tavern_favorite',{day:tavern.day,item:select.value}),'qw-btn secondary',!(tavern.dishes||[]).length),'tavern-favorite'));
   c.append(form);parent.append(c);
  }
  const honors=v()?.honor_details?.tavern||[];
  if(honors.length){
   const c=h.card('Скамья почётных строителей','Имена и любимые блюда');
   for(const row of honors)h.note(`${row.name}${row.favorite?` · ${h.itemName(row.favorite)}`:''}`,c);
   parent.append(c);
  }
  renderTray(parent,tavern.day,tavern.puzzle);
  const mug=h.card('Кобыла в пене','Бесплатная кружка дня','fest_mas_tea');
  mug.classList.add('tavern-toast-card');
  if(tavern.toast){
   mug.append(tavernStatus(TAVERN_TOASTS[tavern.toast],`tavern-toast-${tavern.toast}`));
  }else{
   h.note('Подними кружку и выбери тост.',mug);
   const toasts=h.el('div',null,'qw-btn-stack');
   for(const [toast,label] of Object.entries(TAVERN_TOASTS)){
    const button=tavernControl(h.button(label,()=>h.command('tavern_toast',{day:tavern.day,toast}),'qw-btn secondary'),
     `tavern-toast-${toast}`);
    button.dataset.tavernToast=toast;
    toasts.append(button);
   }
   mug.append(toasts);
  }
  parent.append(mug);
  const reader=h.card('Почтальон Ёж','Читает «Вестник» за столиком');
  reader.append(tavernControl(h.button('Деревенский вестник',()=>h.bulletin('site:tavern'),'qw-btn secondary wide'),'bulletin'));
  parent.append(reader);
 }

 function renderGreenhouse(parent,g){
  const month=h.card('Культура месяца',`${g.crop_name||h.itemName(g.crop)} · ${g.month}`,g.crop);
  h.note('Время роста культуры месяца сокращено на 10%. Уже посаженный урожай сохраняет своё время созревания.',month);
  parent.append(month);
  const plot=h.card('Оранжерейная грядка','Отдельно от земельного лимита');
  if(g.bed?.crop){
   const bed=g.bed,crop=bed.crop,id=typeof crop==='string'?crop:crop.id;
   plot.append(h.el('strong',h.itemName(id)));
   if(bed.ready)plot.append(tavernControl(h.button('Собрать урожай',()=>h.command('greenhouse_harvest',{cycle:bed.cycle}),'qw-btn primary'),'greenhouse-harvest'));
   else{const line=h.el('p',null,'note');line.append(h.el('span','Созреет через '),h.timer(bed.ready_at));plot.append(line);}
  }else if(!g.can_plant){h.note('Грядка для заморских культур доступна со ступени «Мастер».',plot);}
  else{
   const options=(g.seeds||[]).filter(seed=>seed.count>0&&seed.level<=h.me().level);
   if(!options.length)h.note('Нужны заморские семена подходящего уровня. Их можно найти у Сороки.',plot);
   else{
    const form=h.el('div',null,'build-form'),wrap=h.el('label','Заморская культура','form-field'),select=h.el('select');select.setAttribute('aria-label','Заморская культура');
    for(const seed of options){const o=h.el('option',`${seed.name} · семян: ${seed.count}`);o.value=seed.id;select.append(o);}
    wrap.append(select);form.append(wrap,tavernControl(h.button('Посадить',()=>h.command('greenhouse_plant',{crop:select.value,cycle:g.bed?.cycle||0}),'qw-btn primary'),'greenhouse-plant'));plot.append(form);
   }
  }
  if(g.can_plant)h.note('Здесь растут только заморские культуры. Личный бонус строителя сокращает их время роста на 10%.',plot);
  parent.append(plot);
  const vote=h.card('Культура следующего месяца',g.next_month);
  if(g.can_vote){
   h.note('Один голос почётного строителя. Его можно изменить до начала следующего московского месяца.',vote);
   const form=h.el('div',null,'build-form'),wrap=h.el('label','Культура','form-field'),select=h.el('select');select.setAttribute('aria-label','Культура следующего месяца');
   for(const crop of g.crops||[]){const option=h.el('option',crop.name);option.value=crop.id;select.append(option);}
   if(g.vote)select.value=g.vote;
   wrap.append(select);form.append(wrap,tavernControl(h.button(g.vote?'Изменить голос':'Голосовать',()=>h.command('greenhouse_vote',{month:g.next_month,crop:select.value}),'qw-btn secondary',!(g.crops||[]).length),'greenhouse-vote'));vote.append(form);
   if(g.vote)h.note(`Твой голос: ${h.itemName(g.vote)}.`,vote);
  }else h.note('Голосование доступно почётным строителям оранжереи.',vote);
  parent.append(vote);
 }

 function renderFairground(parent,fair){
  if(fair.weekend)renderWeekend(parent,fair.weekend);
  const c=h.card('Праздничная ярмарка','Эффекты открытого ярмарочного поля','coin');
  h.note('Два дополнительных места предлагают праздничный ассортимент. Сцена и подиум готовы для праздников.',c);
  if(fair.discount_pct)h.note(`Твоя скидка на активной праздничной ярмарке — ${fair.discount_pct}%. Цена уже учтена в лавке.`,c);
  if(fair.early_access)h.note('Тебе доступен первый час: за час до обычного открытия ярмарки.',c);
  h.note('Эти бонусы не распространяются на прошлые праздники, обычную Сороку и лавки игроков.',c);
  c.append(h.button('К праздникам',h.festival,'qw-btn secondary'));parent.append(c);
 }

 function renderWeekend(parent,w){
  const names=ids=>ids.map(id=>h.itemName(id)).join(', ');
  const c=h.card('Конкурс Каи «Лучший товар»',w.active?`Ярмарка выходного дня · ${w.theme.name}`:`В субботу и воскресенье · ${w.theme.name}`,'coin');
  c.dataset.fairContest='';
  if(!w.active)h.note('Ярмарка выходного дня открывается по субботам и воскресеньям. Судьи и их любимцы уже известны: можно приготовить товар заранее.',c);
  const judges=h.el('ul',null,'note tavern-rules');
  for(const j of w.judges)judges.append(h.el('li',`${j.name} любит: ${names(j.favourites)}.`));
  c.append(judges);
  const fs=w.feather_stars||[];
  h.note(`Каждый судья ставит 2–4 звезды по цене товара среди ${w.theme.count} товаров темы и +1, если это его любимец.${fs.length?` Золотые перья: от ${fs.at(-1)[0]} звёзд — одно, от ${fs[1][0]} — два, от ${fs[0][0]} — три.`:''}`,c);
  if(w.entry){
   const e=w.entry,marks=w.judges.map((j,i)=>`${j.name} ${e.stars[i]}`).join(' · ');
   c.append(tavernStatus(`Выставлено: ${h.itemName(e.item)} · ★ ${e.total} (${marks})`,'fair-entry'));
  }else if(!w.level_ok)h.note(`Конкурс открывается с ${w.level} уровня.`,c);
  else if(!(w.own||[]).length)h.note(`На складе нет товаров темы «${w.theme.name}». Их делают в мастерских фермы.`,c);
  else{
   const form=h.el('div',null,'build-form'),wrap=h.el('label','Товар на конкурс','form-field'),select=h.el('select');
   select.setAttribute('aria-label','Товар на конкурс');
   for(const r of w.own){const o=h.el('option',`${h.itemName(r.id)} · ★ ${r.stars.reduce((s,x)=>s+x,0)} · у тебя ${r.qty}`);o.value=r.id;select.append(o);}
   wrap.append(select);
   const send=tavernControl(h.button('Выставить на конкурс',()=>h.command('fair_enter',{week:w.week,item:select.value}),'qw-btn primary',!w.active),'fair-enter');
   form.append(wrap,send);c.append(form);
   h.note(w.active?'Одна штука товара остаётся у Каи. Выставить можно один раз за выходные.':'Выставить товар можно в субботу или воскресенье.',c);
  }
  parent.append(c);
  const b=h.card('Состязание баллисты','Пух · выходные','honey_charge');
  h.note(w.ballista?`Твой лучший счёт этих выходных: ${h.fmt(w.ballista.score)}.`:'В выходные лучший счёт баллисты Пуха попадает на доску ярмарки.',b);
  if(w.active&&h.ballista)b.append(tavernControl(h.button('К баллисте Пуха',h.ballista,'qw-btn secondary'),'fair-ballista'));
  parent.append(b);
  const d=h.card(w.active?'Доска ярмарки':'Итоги прошлой ярмарки',`«${w.board.theme}» · лучшие пять`);
  d.dataset.fairBoard='';
  const list=(rows,text,empty)=>{if(!rows.length){h.note(empty,d);return;}const ol=h.el('ol',null,'note tavern-rules');for(const r of rows)ol.append(h.el('li',text(r)));d.append(ol);};
  d.append(h.el('strong','Конкурс Каи'));
  list(w.board.contest||[],r=>`${r.name} · ${h.itemName(r.item)} · ★ ${r.total}`,'Пока никто не выставил товар.');
  d.append(h.el('strong','Баллиста'));
  list(w.board.ballista||[],r=>`${r.name} · ${h.fmt(r.score)}`,'Пока никто не стрелял.');
  parent.append(d);
 }

 function timeline(p,parent){
  const list=h.el('ol',null,'build-timeline');
  const days=['1 сутки','2 суток','2 суток'],names=(p.stage_names||['Котлован','Каркас','Отделка']).map((n,i)=>`${n} · ${days[i]}`);
  names.forEach((text,i)=>{
   const state=p.status==='done'||i<p.stage?'done':i===p.stage&&p.status!=='soon'?'now':'later';
   const li=h.el('li',`${state==='done'?'✓ ':state==='now'?'▶ ':'○ '}${text}`,`build-step ${state}`);
   list.append(li);
  });
  parent.append(list);
 }

 function needBlock(p,parent){
  for(const r of needRows(p)){
   const row=h.el('div',null,'build-need');
   const name=r.key==='coins'?'монеты':h.itemName(r.key);
   const have=r.key==='coins'?earned():(h.me().inventory?.[r.key]||0);
   row.append(h.el('span',`${name} ${r.got} / ${r.need}`),h.meter(r.got,r.need));
   if(r.left>0)row.append(h.el('small',`у тебя ${r.key==='coins'?h.fmt(have):have}`,'note'));
   else row.append(h.el('small','хватает','note'));
   parent.append(row);
  }
 }

 function contribute(p){
  const form=h.el('form',null,'build-form'),inputs=[];
  const stock=h.me().inventory||{},rows=needRows(p).filter(r=>r.left>0);
  for(const r of rows){
   const wrap=h.el('label',r.key==='coins'?'Монеты (заработанные)':h.itemName(r.key),'form-field'),input=h.el('input');
   input.type='number';input.inputMode='numeric';input.min='0';input.max=String(r.left);input.step='1';
   input.value=String(offerLimit(r,stock,earned()));input.setAttribute('aria-label',r.key==='coins'?'Монеты':h.itemName(r.key));
   input.dataset.key=r.key;wrap.append(input,h.el('small',`ещё нужно ${r.left}`,'note'));form.append(wrap);inputs.push(input);
  }
  for(const r of stoneRows(rows,stock,h.catalog()?.items)){
   const name=h.itemName(r.key),wrap=h.el('label',`${name} — вместо древесины`,'form-field'),input=h.el('input');
   input.type='number';input.inputMode='numeric';input.min='0';input.max=String(r.max);input.step='1';input.value='0';
   input.setAttribute('aria-label',`${name} вместо древесины`);input.dataset.key=r.key;
   const per=r.per>=1?`1 шт. = ${String(Math.round(r.per*10)/10).replace('.',',')} древесины`:`${Math.ceil(1/r.per)} шт. ≈ 1 древесина`;
   wrap.append(input,h.el('small',`${per} · у тебя ${stock[r.key]}`,'note'));form.append(wrap);inputs.push(input);
  }
  form.append(h.el('p','Товары засчитываются по цене ×1,25. Лишнее сервер не берёт: оно остаётся у тебя.','note'));
  const send=h.button('Внести',async()=>{
   const items={};let coins=0;
   for(const i of inputs){const n=Math.max(0,Math.floor(Number(i.value)||0));if(!n)continue;if(i.dataset.key==='coins')coins=n;else items[i.dataset.key]=n;}
   if(!coins&&!Object.keys(items).length){h.toast('Укажи, сколько внести.',true);return;}
   if(await h.command('build_contribute',{project:p.id,items,coins}))h.close();
  },'qw-btn primary');
  form.onsubmit=e=>{e.preventDefault();send.onclick();};
  h.modal(`${p.name}: ${stageLower(p)}`,form,[send]);
 }

 function bonusTable(p,parent){
  const info=tierInfo(p,v(),h.me().level,bands());
  const box=h.el('div',null,'build-bonus');
  box.append(h.el('strong',info.tier?`Ты: ${TIER_ICON[info.tier]} ${info.name}`:'Пока без ступени'));
  if(info.nextName)box.append(h.el('small',`до «${info.nextName}» ещё около ${h.fmt(info.missing)} (доля от твоего дохода)`,'note'));
  const names=v().tier_names;
  p.bonus.forEach((text,i)=>{const li=h.el('p',`${TIER_ICON[i+1]} ${names[i+1]}: ${text}`,`build-perk${info.tier>i?' got':''}`);box.append(li);});
  box.append(h.el('small','Бонусы работают, когда здание открыто.','note'));
  parent.append(box);
 }

 function helpButton(proj,parent){
  const s=helpState(v(),proj,h.now(),h.itemName);
  const button=h.button(s.label,()=>h.command('build_help',{project:proj.id}),'qw-btn secondary wide',!s.can);
  button.dataset.buildHelp=proj.id;
  parent.append(button);
  if(s.note)h.note(s.note,parent);
 }

 function renderSite(p,id){
  const b=v();
  const proj=project(b,id);
  if(id==='tavern'&&proj?.status==='done'&&b.tavern)return renderTavern(p,b.tavern);
  h.heading(proj?.name||'Стройка','КРОТ С ЧЕРТЕЖОМ');
  if(!b||!proj){h.note('Данные стройки пока недоступны. Обнови ферму.',p);return;}
  const c=h.card('Механик Крот',siteLabel(proj,proj.name,h.now()));
  p.append(c);
  if(proj.status==='soon'){
   const active=project(b,b.active);
   c.append(h.el('p',active?`Чертёж «${proj.name}» ещё не вывешен. Сначала достроим «${active.name}».`:'Чертёж скоро появится на доске.','village-dialogue'));
   h.note('Стройки идут по очереди: ряды, трактир, оранжерея, ярмарочное поле, Большой тракт.',c);
   return;
  }
  timeline(proj,c);
  if(id==='road'&&proj.status!=='done')h.note('Когда тракт достроят, все экспедиции пойдут на 20 % быстрее — у всех игроков деревни. Камень с карьера идёт вместо древесины.',c);
  if(proj.status==='collecting'){
   c.append(h.el('strong',`${proj.stage_name}: нужно собрать`));
   needBlock(proj,c);
   const locked=!b.level_ok,done=needRows(proj).every(r=>r.left===0);
   const send=h.button('Внести',()=>contribute(proj),'qw-btn primary',locked||done);
   c.append(send);
   if(locked)h.note(`Взносы открываются с ${b.level} уровня.`,c);
   else h.note('Вклад не возвращается. Товары засчитываются по цене ×1,25, монеты — только заработанные.',c);
   helpButton(proj,c);
  }else if(proj.status==='working'){
   const line=h.el('p',null,'reward');
   line.append(h.el('span','Жители работают · '));
   const t=h.timer(proj.work_until);t.dataset.untilPrefix='готово через ';line.append(t);
   c.append(line);
   const choice=energyChoice(h.me().inventory,b.energy,proj.speedup_room);
   const reason=proj.speedup_room<=0?'Пух уже выложился на этом этапе':!choice?'Нужен энергетос':'';
   c.append(h.button(choice?`Взбодрить Пуха · −${choice.qty*2} ч`:'Взбодрить Пуха',()=>h.command('build_speedup',{project:proj.id,item:choice.item,qty:choice.qty}),'qw-btn secondary',!choice));
   h.note(reason||'Каждый энергетос сокращает работы на 2 часа, но не больше суток на этап.',c);
   if(proj.fund_speed>0)h.note('Деревня выполнила цель фонда: бригада работает на сутки быстрее.',c);
   helpButton(proj,c);
  }else{
   const active=id==='greenhouse'&&b.greenhouse?.open||id==='fairground'&&b.fairground?.open;
   c.append(h.el('p',`Открыто. ${id==='stalls'?'На площади работают торговые ряды.':id==='road'?'Все экспедиции идут на 20 % быстрее — у всех игроков деревни.':active?'Эффекты здания действуют.':'Эффект здания скоро включится.'}`,'reward build-open'));
   if(id==='stalls')c.append(h.button('К торговым рядам',()=>h.open('rows'),'qw-btn primary'));
   if(id==='greenhouse'&&b.greenhouse?.open)renderGreenhouse(p,b.greenhouse);
   if(id==='fairground'&&b.fairground?.open)renderFairground(p,b.fairground);
   const honor=(b.honor||{})[id]||[];
   if(honor.length)h.note(`Почётные строители: ${honor.join(', ')}.`,c);
  }
  const perks=h.card('Бонусы стройки',proj.name,'home');
  p.append(perks);bonusTable(proj,perks);
 }

 function stallCard(p,title,who,text,actionLabel,run,disabledReason=''){
  const c=h.card(who,title);
  c.classList.add('stall-card');
  c.append(h.el('p',text,'note'));
  if(actionLabel)c.append(h.button(actionLabel,run,'qw-btn secondary',!!disabledReason));
  if(disabledReason)h.note(disabledReason,c);
  p.append(c);
 }

 function renderRows(p){
  h.heading('Торговые ряды','ПЛОЩАДЬ ОЖИВЛЕНА');
  const b=v(),rows=b?.rows;
  if(!rowsOpen(b)){h.note('Торговые ряды ещё строятся. Пока табличка «Рынок» ведёт на склад.',p);p.append(h.button('Открыть склад',h.warehouse,'qw-btn secondary'));return;}
  const m=h.me().merchant_view;
  stallCard(p,'«Заезжие товары»','Сорока',m?.active?'Она сегодня на площади: диковинки, семена, скупка.':'Ставни закрыты: «Скоро вернусь — Сорока».','К лавке Сороки',h.merchant);
  for(const s of h.me().rows_market?.stalls||[])marketStallCard(p,s);
  const post=h.card('Почтальон Ёж','Почтовое окно');post.classList.add('stall-card');
  h.note('Просьбы к соседям и «Вестник» на стене.',post);
  const postActions=h.el('div',null,'qw-btn-stack');
  const news=h.button('Деревенский вестник',()=>h.bulletin(),'qw-btn secondary');news.dataset.villageFocus='bulletin';
  postActions.append(news,h.button('Записка для Ежа',h.post,'qw-btn secondary'));post.append(postActions);p.append(post);
  p.append(h.button('Продать со склада',h.warehouse,'qw-btn secondary'));
  p.append(h.el('h3','Лавки игроков','subheading'));
  if(!rows.lots.length)h.note('Пока на площади нет чужих лотов.',p);
  for(const lot of rows.lots){
   const c=h.card(lot.honor?`★ ${lot.seller}`:lot.seller,`${h.itemName(lot.item)} ×${lot.qty}`,lot.item);
   c.append(h.el('p',`${h.fmt(lot.unit_price)} за штуку · ${h.fmt(lot.unit_price*lot.qty)} всего`,'reward'));
   const block=buyBlock(lot,earned(),rows);
   c.append(h.button(`Купить · ${h.fmt(lot.unit_price*lot.qty)}`,()=>h.command('stall_buy',{lot:lot.id},lot.seller_farm),'qw-btn primary',!!block));
   if(block)h.note(block,c);
   p.append(c);
  }
  ownStall(p,rows);
 }

 // The residents' stalls (qw_farm/rows_market.py, S.me.rows_market): every good of a theme the farm could make by its level.
 // The server owns the goods, the prices, the «товар дня» and the daily cap; this only shows them and sends rows_buy.
 const STALL_EXTRA={sonya:['Уроки и узоры Сони',()=>h.resident('Кошка Соня')],agata:['Лавка прошлых праздников',()=>h.festival()]};
 const stallQuery={};
 const goodsWord=n=>{const a=n%10,b=n%100;return a===1&&b!==11?'товар':a>=2&&a<=4&&(b<12||b>14)?'товара':'товаров';};
 const regularPrice=(rm,id)=>Math.max(1,Math.ceil(h.catalog().items[id].price*rm.price_pct*(100-rm.discount)/10000));
 function marketStallCard(p,s){
  const c=h.card(s.who,s.name);c.classList.add('stall-card','rows-stall');c.dataset.rowsStall=s.id;
  c.append(h.el('p',s.about+'.','note'));
  const deal=s.items.find(i=>i[0]===s.deal);
  if(deal)c.append(h.el('p',`Товар дня: ${h.itemName(deal[0])} — ${h.fmt(deal[1])} мон.`,'reward rows-deal-line'));
  const acts=h.el('div',null,'qw-btn-stack');
  acts.append(h.button(s.items.length?`Открыть ряд · ${s.items.length} ${goodsWord(s.items.length)}`:'Пока нечего продать',()=>h.open('rows:'+s.id),'qw-btn primary',!s.items.length));
  const extra=STALL_EXTRA[s.id];if(extra)acts.append(h.button(extra[0],extra[1],'qw-btn secondary'));
  c.append(acts);p.append(c);
 }
 function buyGoods(rm,s,row){
  const [id,price,left]=row,coins=h.me().coins,body=h.el('div',null,'rows-buy-sheet');
  body.append(h.el('p',`${h.fmt(price)} мон. за штуку${s.deal===id?' — товар дня':''}. Сегодня можно взять ещё ${left} шт. У тебя ${h.fmt(coins)} мон.`,'note'));
  const counts=[...new Set([1,5,10,left].filter(q=>q>=1&&q<=left))].sort((a,b)=>a-b);
  const buttons=counts.map(q=>h.button(`×${q} · ${h.fmt(price*q)}`,async()=>{if(await h.command('rows_buy',{item:id,qty:q}))h.close();},'qw-btn '+(q===1?'primary':'secondary'),coins<price*q));
  if(coins<price)body.append(h.el('p','Не хватает монет.','note'));
  h.modal(`Купить «${h.itemName(id)}»?`,body,buttons);
 }
 function stallRow(rm,s,row){
  const [id,price,left]=row,r=h.el('div',null,'item-row rows-item'),copy=h.el('div',null,'item-copy');
  r.dataset.rowsItem=id;
  const name=h.el('strong',h.itemName(id));
  if(s.deal===id)name.append(h.el('span','товар дня','rows-deal-tag'));
  copy.append(name,h.el('small',left?`${h.fmt(price)} мон.${s.deal===id?` вместо ${h.fmt(regularPrice(rm,id))}`:''} · осталось ${left} из ${rm.daily}`:'Раскупили, завтра привезут ещё'));
  r.append(h.icon(id),copy,h.button('Купить',()=>buyGoods(rm,s,row),'qw-btn secondary rows-buy',!left||h.me().coins<price));
  return r;
 }
 function renderStall(p,id){
  const rm=h.me().rows_market,s=rm?.stalls?.find(x=>x.id===id);
  if(!s){h.heading('Торговые ряды','ПЛОЩАДЬ ОЖИВЛЕНА');h.note('Этот ряд сейчас закрыт.',p);p.append(h.button('Ко всем рядам',()=>h.open('rows'),'qw-btn secondary'));return;}
  h.heading(s.name,s.who.toUpperCase());
  p.append(h.button('Ко всем рядам',()=>h.open('rows'),'qw-btn secondary rows-back'));
  h.note(`Здесь всё, что ты можешь сделать сам по своему уровню: ${s.items.length} ${goodsWord(s.items.length)}. Цена — две цены товара, товар дня — полторы${rm.discount?`, и ещё −${rm.discount}% как помощнику рядов`:''}. Каждого товара — до ${rm.daily} шт. в день.`,p);
  const sw=h.el('div',null,'inv-search'),input=h.el('input'),list=h.el('div',null,'rows-list');
  input.type='search';input.placeholder='Найти товар';input.setAttribute('aria-label','Найти товар в ряду');input.autocomplete='off';input.enterKeyHint='search';input.value=stallQuery[id]||'';
  sw.append(input);
  const rows=[...s.items].sort((a,b)=>(b[0]===s.deal)-(a[0]===s.deal));
  const paint=()=>{const q=(stallQuery[id]||'').trim().toLowerCase(),shown=rows.filter(r=>!q||h.itemName(r[0]).toLowerCase().includes(q));
   list.replaceChildren(...(shown.length?shown.map(r=>stallRow(rm,s,r)):[h.el('p','Ничего не нашлось.','note')]));};
  input.oninput=()=>{stallQuery[id]=input.value;paint();};
  paint();p.append(sw,list);
 }

 function ownStall(p,rows){
  p.append(h.el('h3','Твоя лавка','subheading'));
  const c=h.card('Своя лавка на площади',`${rows.own.length} из ${rows.max_lots} мест`);
  p.append(c);
  if(!rows.access){h.note(`Своя лавка: со ступени «Мастер» торговых рядов или с ${rows.level} уровня.`,c);return;}
  h.note(`Цена — от 1 до 1,5 цены товара. Комиссия ${rows.commission_pct}%, аренда ${h.fmt(rows.rent)} мон. в неделю. Неделя без продаж — лавка закрывается, товар вернётся на склад.`,c);
  for(const lot of rows.own){
   const r=h.el('div',null,'stall-own');
   r.append(h.el('strong',`${h.itemName(lot.item)} ×${lot.qty}`),h.el('small',`${h.fmt(lot.unit_price)} за штуку`,'note'),
    h.button('Снять',()=>h.command('stall_cancel',{lot:lot.id}),'qw-btn secondary'));
   c.append(r);
  }
  if(rows.paid_until)h.note(`Место оплачено до ${new Date(rows.paid_until*1000).toLocaleDateString('ru-RU',{day:'numeric',month:'long'})}.`,c);
  if(rows.own.length>=rows.max_lots){h.note('Все места заняты.',c);return;}
  c.append(h.button('Выставить товар',()=>listForm(rows),'qw-btn primary'));
 }

 function listForm(rows){
  const inv=h.me().inventory||{},cat=h.catalog().items;
  const ids=Object.keys(inv).filter(id=>inv[id]>0&&cat[id]&&!h.isBound(id)).sort((a,b)=>h.itemName(a).localeCompare(h.itemName(b),'ru'));
  if(!ids.length){h.toast('На складе нечего выставить.',true);return;}
  const form=h.el('form',null,'stall-form');
  const iw=h.el('label','Товар','form-field'),item=h.el('select');item.setAttribute('aria-label','Товар');
  for(const id of ids){const o=h.el('option',`${h.itemName(id)} · ${inv[id]}`);o.value=id;item.append(o);}
  iw.append(item);
  const qw=h.el('label','Количество','form-field'),qty=h.el('input');qty.type='number';qty.min='1';qty.max='20';qty.value='1';qty.inputMode='numeric';qw.append(qty);
  const pw=h.el('label','Цена за штуку','form-field'),price=h.el('input');price.type='number';price.inputMode='numeric';pw.append(price);
  const hint=h.el('p',null,'note');
  const update=()=>{const base=cat[item.value].price,[lo,hi]=lotPriceRange(base,rows.price_min_pct,rows.price_max_pct);
   price.min=String(lo);price.max=String(hi);if(!price.value||Number(price.value)<lo||Number(price.value)>hi)price.value=String(lo);
   qty.max=String(Math.min(20,inv[item.value]));hint.textContent=`Можно от ${lo} до ${hi} за штуку.`;};
  item.onchange=update;update();
  form.append(iw,qw,pw,hint);
  const send=h.button('Выставить',async()=>{if(await h.command('stall_list',{item:item.value,qty:Number(qty.value),unit_price:Number(price.value)}))h.close();},'qw-btn primary');
  form.onsubmit=e=>{e.preventDefault();send.onclick();};
  h.modal('Лот в лавке на площади',form,[send]);
 }

 function render(p,sheet){
  if(sheet==='rows')return renderRows(p);
  if(String(sheet).startsWith('rows:'))return renderStall(p,String(sheet).slice(5));
  return renderSite(p,String(sheet).slice(5));
 }
 return {render,siteLabel:label,rowsOpen:()=>rowsOpen(v()),
  effects:()=>buildingEffectState(h.me()),
  art:id=>{const p=project(v(),id);return {stage:siteArt(p),crew:crewAt(p)};},ask:id=>siteAsk(h.me(),id,h.now()),stalls:()=>stallStates(h.me(),h.now())};
}
