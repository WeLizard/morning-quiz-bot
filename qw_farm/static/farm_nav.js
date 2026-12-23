/* Farm navigation (docs/tasks/FARM_FEEDBACK_2026-10-21.md E1, E8; docs/design/UI_RULES.md §6.1).
   One menu with five sections is the only way to a place ("куда пойти"); the seed bar with its «Всё» catalogue is the only
   way to put something on the map ("что поставить"); ⚙ is "как играть". This module holds the pure model: what each
   section lists, the catalogue entries with their locks, the catalogue search and the «Недавнее» list. app.js draws it. */
import {categoryOf} from './scene_map.js';
import {cropLock,callingOpen} from './farm_runs.js?v=20261213-goods';

// Menu: sections in a fixed order. `art` items are picture cards (За околицей); `when` hides an item that is not live.
export const MENU=[
 {id:'farm',title:'Хозяйство',items:[['orders','orders','Заказы'],['inventory','shop','Склад'],['team','tractor','Команда'],['land','home','Участок'],['calling','calling','Призвание','calling'],['farm-rewards','gift','Награды','farmRewards']]},
 {id:'production',title:'Производство',items:[['production','workshop','Мастерские'],['orchard','orchard','Сад'],['dyeworks','dyed_linen','Красильня','dyeworks']]},
 {id:'outside',title:'За околицей',art:true,items:[['forest','forest','Лес'],['lake','lake','Озеро'],['fields','tractor','Поля'],['plantations','grape','План\u00adтации','plantations'],['expeditions','woad','Экспе\u00adдиции'],['cooperative','tractor','Коопе\u00adратив'],['kombinat','workshop','Заводская слобода']]},
 {id:'village',title:'Деревня и соседи',items:[['village','coin','Деревня'],['tavern','pie','Трактир','tavern'],['neighbors','friends','Соседи'],['festival','coin','Праздник','festival']]},
 {id:'info',title:'Сведения',items:[['secrets','discovery','Находки'],['journal','journal','Журнал']]}
];
// Every tab a menu item can open. Settings live in ⚙, the object list behind 🔍, the arbor and objects on the map.
export const MENU_TABS=MENU.flatMap(s=>s.items.map(i=>i[0]));

export function plural(n,one,few,many){const a=Math.abs(n)%100,b=a%10;return a>10&&a<20?many:b===1?one:b>1&&b<5?few:many;}

/** Sections with live status lines and counters. `f` is a set of facts the client already knows (see navFacts in app.js). */
export function menuSections(f={}){
 const status={
  orders:f.ordersReady?`${f.ordersReady} можно сдать`:f.orders?`${f.orders} ${plural(f.orders,'заказ','заказа','заказов')} на доске`:'',
  inventory:f.goods?`${f.goods} шт. · лавка`:'и лавка',
  team:'техника и помощники',
  'farm-rewards':f.farmRewards?`можно забрать: ${f.farmRewards}`:'',
  land:f.size?`${f.size} × ${f.size}${f.canExpand?' · можно расширить':''}`:'',
  calling:f.callingWait?'можно выбрать':f.callingTitle||'',
  production:f.readyWorkshop?(f.workshopsReady>1?`готово: ${f.workshopsReady}`:`${f.readyWorkshop} · готово`):f.workshopsBusy?`в работе: ${f.workshopsBusy}`:'',
  orchard:f.saplings?(f.saplings===1?'саженец ждёт посадки':`ждут посадки: ${f.saplings}`):f.trees?`${f.trees} ${plural(f.trees,'дерево','дерева','деревьев')}`:'',
  dyeworks:f.dyeLearned?`${f.dyeLearned} ${plural(f.dyeLearned,'рецепт','рецепта','рецептов')}`:'',
  forest:f.forestReady?'готово':f.forestBusy?'в пути':'',
  lake:f.lakeReady?'улов':f.lakeBusy?'клюёт':'',
  expeditions:f.expeditionsLocked?`С ${f.expeditionsLocked} ур.`:f.caravanInvite?'зовут в караван':f.packTurn?'твой ход у верблюда':f.expeditionsReady?'обоз вернулся':f.expeditionsBusy?'в пути':'',
  fields:f.fieldsLocked?`С ${f.fieldsLocked} ур.`:'',
  cooperative:f.coopStatus||'',
  kombinat:f.kombinatStatus||'',
  plantations:f.plantationsLocked?`С ${f.plantationsLocked} ур.`:f.plantationHectares?`${f.plantationHectares} га`:'',
  village:'',
  tavern:f.tavern||'',
  neighbors:f.requests?`ждут ответа: ${f.requests}`:'',
  festival:f.festival||'',
  secrets:f.secretsTotal?`${f.secretsFound||0} из ${f.secretsTotal}`:'',
  journal:'что было на ферме'
 };
 const badge={calling:f.callingWait||0,orders:f.ordersReady||0,production:f.workshopsReady||0,orchard:f.saplings||0,neighbors:f.requests||0,'farm-rewards':f.farmRewards||0,expeditions:(f.caravanInvite||0)+(f.packTurn||0),cooperative:f.coopBadge||0};
 const locked={fields:!!f.fieldsLocked,plantations:!!f.plantationsLocked,expeditions:!!f.expeditionsLocked,cooperative:!!f.coopLocked,kombinat:!!f.kombinatLocked};
 return MENU.map(s=>({...s,items:s.items.filter(([, , ,when])=>!when||f[when]).map(([id,icon,label])=>({id,icon,label,status:status[id]||'',badge:badge[id]||0,locked:!!locked[id]}))}));
}
/** The number on the phone «Меню» button: things that wait for the player. */
export const menuTotal=f=>(f.callingWait||0)+(f.ordersReady||0)+(f.workshopsReady||0)+(f.saplings||0)+(f.requests||0)+(f.farmRewards||0)+(f.caravanInvite||0)+(f.packTurn||0)+(f.coopBadge||0);

// Steps are keyed by purchase order. Each can add more than one independently managed hectare.
export function nextPlantationStep(steps,hectares){
 for(const [id,step] of Object.entries(steps)){
  if(hectares<step.ha)return {...step,id:Number(id)};
  hectares-=step.ha;
 }
 return null;
}

// Catalogue sections (E1 variant B). Crops are picked here as in the seed bar; everything else goes to placement.
export const CATALOG_SECTIONS=[['plots','Грядки'],['trees','Деревья'],['workshops','Мастерские'],['animals','Животные'],['decor','Декор'],['roads','Дорожки']];

/** Where a building lives in the catalogue. */
export function sectionOf(id,catalog){
 if(id==='road')return 'roads';
 if(id==='plot')return 'plots';
 const c=categoryOf({type:id},catalog);
 return c==='decor'?'decor':c==='animals'?'animals':c==='workshops'?'workshops':null;
}

/** A calling's own building (FARM_CALLINGS.md stage 2): 'hidden' for another calling, a lock text below its rank or once it
    stands (one per farm), '' when it can be built. `calling` is me.callings; `placed` counts the farm's objects of the type. */
export function callingBuilding(b,calling,placed=0){
 const c=calling;if(!c||(c.main!==b.calling&&c.second!==b.calling))return 'hidden';
 if((c.all?.[b.calling]?.rank||0)<b.calling_rank)return `С ${b.calling_rank}-го ранга`;
 return placed?'Уже стоит на ферме':'';
}

/** All catalogue entries for this farm. Gating is the one of the former «Строить» tab:
    a curio or a keepsake of the far lands shows only once owned, a secret decor needs its find, a fund reward needs the fund, then level and coins. */
export function catalogEntries(catalog,me,objects=[],orchardRows=[]){
 if(!catalog||!me)return [];
 const out=[],placed={};for(const o of objects)placed[o.type]=(placed[o.type]||0)+1;
 const trees={};for(const o of objects)if(o.type==='tree')trees[o.species]=(trees[o.species]||0)+1;
 for(const c of Object.values(catalog.crops||{})){
  if(c.exotic||c.orchard||!callingOpen(c,me.callings))continue;
  const lock=cropLock(c,me.level,me.expeditions?.total||0);
  out.push({key:'crop:'+c.id,kind:'crop',section:'plots',id:c.id,name:c.name,cost:c.cost,level:c.level||1,locked:!!lock,lock:lock?lock.short:''});
 }
 const plot={id:'plot',name:'Новая грядка',cost:35,level:1,w:1,h:1};
 const specs=[plot,...Object.values(catalog.buildings||{})];
 for(const b of specs){
  if(b.curio&&!(me.merchant?.curios||[]).includes(b.id))continue;
  if(b.keepsake&&!(me.star_map?.keepsakes||[]).includes(b.id))continue;   // «Карта звездочёта»: a resident's gift
  if(b.land_fest&&!(me.land_fests?.gifts||[]).includes(b.id))continue;   // «События земель»: a resident's festival gift
  if(b.festival&&!me.festival?.collection?.[b.id])continue;   // festival decor: bought at the fair or earned there
  if(b.shop&&!(me.feather_shop?.items||[]).some(i=>i.id===b.id&&i.owned))continue;   // «Лавка Филиныча»: bought for feathers
  if(b.tapestry&&!me.inventory?.[b.id]&&!placed[b.id])continue;   // a tapestry of the «Гобеленная»: hung from the store
  const own=b.calling?callingBuilding(b,me.callings,placed[b.id]||0):null;if(own==='hidden')continue;   // another calling's building is not shown
  const section=sectionOf(b.id,catalog);if(!section)continue;
  const giftQty=b.tapestry?(me.inventory?.[b.id]||0):b.decor?(me.farm_reward_decor?.[b.id]||0):0;
  const secret=!!b.secret&&!(me.secrets||[]).includes(b.secret),reward=!giftQty&&!!b.reward&&!(me.economy?.unlocked||[]).includes(b.id),low=!giftQty&&(b.level||1)>me.level;
  // Филиныч's statue: opens at 30 days of the week, one per farm, drawn in the tier the days have reached
  const st=b.statue?me.login_week?.statue:null,statue=!!b.statue&&(!st?.tier||!!placed[b.id])||!!b.shop&&!!placed[b.id]||!!b.festival&&(placed[b.id]||0)>=me.festival.collection[b.id].count;
  const lock=own?own:low?`С ${b.level} ур.`:secret?'Найди в «Находках»':reward?`Награда фонда деревни${b.source?`: ${b.source}`:''}`:
   statue?(b.shop||b.festival||st?.tier?'Уже стоит на ферме':b.source):'';
  out.push({key:'b:'+b.id,kind:b.id==='plot'?'plot':'building',section,id:b.id,name:b.name,cost:b.cost,level:b.level||1,w:b.w||1,h:b.h||1,
   have:placed[b.id]||0,giftQty,locked:!!own||low||secret||reward||statue,lock,poor:!giftQty&&!own&&!low&&!secret&&!reward&&!statue&&b.cost>me.coins,
   spec:b.statue?{...b,tier:st?.tier||'plaque',tierName:st?.name||''}:b});
 }
 for(const r of orchardRows){
  const waiting=r.options.filter(o=>o.voucher&&o.qty).reduce((n,o)=>n+(o.voucher==='free'?o.qty:0),0);
  // «не хватает монет» like the buildings: only when the best way to plant is paying coins (no free sapling, no talon).
  const best=bestOption(r),poor=!r.locked&&!r.blocked&&!!best&&best.price>me.coins;
  out.push({key:'t:'+r.id,kind:'tree',section:'trees',id:r.id,name:r.name,sapling:r.sapling,cost:r.cost,level:r.level||1,w:1,h:1,have:trees[r.id]||0,
   saplings:waiting,locked:!!r.locked,lock:r.locked?`С ${r.level} ур.`:r.blocked||'',poor,row:r,fruit:r.fruit});
 }
 // Open first, by level; locked ones after them, nearest first.
 return out.sort((a,b)=>(a.locked-b.locked)||(a.level-b.level)||((a.cost||0)-(b.cost||0)));
}

export function sectionCounts(entries){const n={};for(const [id] of CATALOG_SECTIONS)n[id]=0;for(const e of entries)n[e.section]++;return n;}

const norm=s=>String(s||'').toLowerCase().replace(/ё/g,'е').trim();

/** Search by name and by product: «ябл» → apple trees, buildings that process apples, orders that need them.
    Returns [{id,title,entries}] for the catalogue groups and `orders` for the board. */
export function searchCatalog(entries,query,catalog,orders=[]){
 const q=norm(query);if(q.length<2)return {groups:[],orders:[]};
 const groups=[];
 for(const [id,title] of CATALOG_SECTIONS){
  const hit=entries.filter(e=>e.section===id&&(norm(e.name).includes(q)||norm(e.sapling).includes(q)));
  if(hit.length)groups.push({id,title,entries:hit});
 }
 const items=Object.entries(catalog?.items||{}).filter(([,it])=>norm(it.name).includes(q)).map(([id])=>id);
 if(items.length){
  const shown=new Set(groups.flatMap(g=>g.entries.map(e=>e.key)));
  const makers=new Set(),used=new Set();
  for(const r of [...Object.values(catalog.recipes||{}),...Object.values(catalog.animals||{})])for(const id of items)if(r.inputs&&id in r.inputs){makers.add(r.building);used.add(id);}
  const uses=entries.filter(e=>e.kind==='building'&&makers.has(e.id)&&!shown.has(e.key)),names=[...used].map(id=>norm(catalog.items[id].name));
  if(uses.length)groups.push({id:'uses',title:`Перерабатывают: ${names.slice(0,2).join(', ')}${names.length>2?' и др.':''}`,entries:uses});
 }
 const want=(orders||[]).filter(o=>Object.keys(o.needs||{}).some(id=>items.includes(id)));
 return {groups,orders:want};
}

// «Недавнее»: the last things placed from the catalogue, newest first, kept per farm in this browser only.
export const RECENT_MAX=4;
export function pushRecent(list,key){return [key,...(list||[]).filter(k=>k!==key)].slice(0,RECENT_MAX);}
export function loadRecent(store,farmId){try{const v=JSON.parse(store?.getItem('qw-farm.recent.'+farmId)||'[]');return Array.isArray(v)?v.filter(k=>typeof k==='string').slice(0,RECENT_MAX):[];}catch{return [];}}
export function saveRecent(store,farmId,list){try{store?.setItem('qw-farm.recent.'+farmId,JSON.stringify(list));}catch{}}
/** The best way to plant a tree right now: a free sapling, then a talon, then coins. */
export const bestOption=row=>row?.options?.find(o=>o.voucher==='free'&&o.qty)||row?.options?.find(o=>o.voucher&&o.qty)||row?.options?.[row.options.length-1]||null;

export const COMPOST_UPGRADE_NAME='Экономная закладка';
export const COMPOST_UPGRADE_EFFECT='На 1 ед. навоза меньше на партию';
export function recipeInputs(recipe,level){
 return recipe.upgrade_inputs&&Number.isInteger(recipe.upgrade_level)&&Number.isInteger(level)&&level>=recipe.upgrade_level
  ?recipe.upgrade_inputs:recipe.inputs;
}

/* «(i)» — details of a catalogue entry without choosing it (FARM_FEEDBACK E13). Only numbers from the server catalogue:
   a line whose field is missing is left out, nothing is guessed. `h` gives the formatting the app already uses:
   duration(seconds), cropSeconds(crop) — growth time at the server speed, purpose(type) — buildingPurpose() lines,
   rent — orchard rent summary or null, levelEffect(kind,level,type) — the upgrade effect text (type: a heap's batch keeps its time). */
export function entryInfo(e,catalog,me,h={}){
 if(!e||!catalog)return null;
 const items=catalog.items||{},nm=id=>items[id]?.name||id,dur=s=>h.duration?h.duration(s):`${s} с`;
 const list=m=>Object.entries(m||{}).map(([id,q])=>`${nm(id)} ×${q}`).join(', ');
 const recipeLine=(r,level)=>`${r.name}: ${list(recipeInputs(r,level))} → ${list(r.outputs)} · ${dur(r.seconds)}`;
 const usedIn=id=>{
  const out=[];
  for(const r of Object.values(catalog.recipes||{}))if(r.inputs&&id in r.inputs)out.push(`${r.name} (${catalog.buildings?.[r.building]?.name||r.building})`);
  for(const a of Object.values(catalog.animals||{}))if(a.inputs&&id in a.inputs)out.push(`Корм: ${a.name}`);
  return out;
 };
 const ordersFor=id=>(me?.orders||[]).filter(o=>o.needs&&id in o.needs).map(o=>`${o.title} · ${o.npc}`);
 const info={title:e.name,lead:'',facts:[],sections:[],action:null};
 const fact=(k,v)=>{if(v!==undefined&&v!==null&&v!=='')info.facts.push([k,String(v)]);};
 const section=(title,lines)=>{if(lines.length)info.sections.push({title,lines});};
 if(e.kind==='crop'){
  const c=catalog.crops?.[e.id];if(!c)return null;
  info.lead='Культура для грядки';
  fact('Растёт',dur(h.cropSeconds?h.cropSeconds(c):c.seconds));
  fact('Урожай',c.yield_qty!=null?`×${c.yield_qty}`:null);
  fact('Семена',c.cost!=null?`${c.cost} мон.`:null);
  fact('Продажа',items[c.id]?.price!=null?`${items[c.id].price} мон. за штуку`:null);
  fact('Опыт',c.xp!=null?`+${c.xp} за сбор`:null);
  fact('Открывается',c.expeditions?`с ${c.level||1} ур., своя грядка — после ${c.expeditions} экспедиций`:`с ${c.level||1} ур.`);
  section('Где используется',usedIn(c.id));section('Нужно в заказах',ordersFor(c.id));
  info.action={label:'Посадить',kind:'crop'};
  return info;
 }
 if(e.kind==='tree'){
  const t=catalog.orchard?.trees?.[e.id];if(!t)return null;
  const r=catalog.orchard?.rules||{},cycle=r.cycle;
  info.lead='Дерево для сада, плодоносит каждый садовый год';
  if(cycle&&t.juvenile!=null)fact('Первый урожай',`через ${dur((t.juvenile+1)*cycle)}`);
  if(cycle)fact('Урожай',`×${t.yield_qty} за ${dur(cycle)}`);
  fact('Саженец',t.cost!=null?`${t.cost} мон.`:null);
  if(h.rent)fact('Аренда',`следующее дерево — ${h.rent.next} мон. в сутки`);
  fact('Открывается',`с ${t.level||1} ур.`);
  if(r.young&&r.adult&&r.century)section('Стадии',[`Саженец — до первого урожая`,`Молодое дерево — урожаи 1–${r.young}`,`Взрослое — до ${r.adult}-го урожая`,
   `Старожил — после ${r.adult}-го`,`Вековое — с ${r.century}-го урожая`]);
  section('Прививки',Object.values(catalog.orchard?.grafts||{}).filter(g=>g.species===e.id).map(g=>g.name));
  section('Где используются плоды',usedIn(t.fruit));
  info.action={label:'Посадить',kind:'tree'};
  return info;
 }
 const b=e.id==='plot'?{id:'plot',name:e.name,cost:e.cost,level:1,w:1,h:1}:catalog.buildings?.[e.id];if(!b)return null;
 const animals=Object.values(catalog.animals||{}).filter(a=>a.building===b.id),recipes=Object.values(catalog.recipes||{}).filter(r=>r.building===b.id&&!h.hidden?.(r));
 info.lead=b.id==='plot'?'Грядка для любой культуры':b.id==='road'?'Дорожка':b.decor?'Декор':animals.length?'Дом для животных':recipes.length?'Мастерская':'Постройка';
 const purpose=h.purpose?h.purpose(b.id):[];if(purpose.length)info.lead=purpose.join(' ');
 fact('Размер',`${b.w||1}×${b.h||1}`);fact('Цена',b.cost!=null?`${b.cost} мон.`:null);fact('Открывается',`с ${b.level||1} ур.`);
 if(e.giftQty)fact(b.tapestry?'На складе':'Подарок',`бесплатно ×${e.giftQty}`);
 if(e.have)fact('На ферме',String(e.have));
 if(b.decor)fact('Содержание','не стоит ничего');
 if(b.source)fact('Откуда',b.source);
 section('Животные',animals.map(a=>`${a.name||a.id}: корм ${list(a.inputs)} → ${list(a.outputs)} · ${dur(a.seconds)}${a.cost!=null?` · поселить за ${a.cost} мон.`:''}`));
 const up=catalog.upgrades,costs=up?.costs?.[b.id],kind=up?.kinds?.[b.id];
 const efficient=kind==='compost'?recipes.filter(r=>r.upgrade_inputs&&r.upgrade_level===2):[];
 section(efficient.length?'Рецепты · уровень 1':'Рецепты',recipes.map(r=>recipeLine(r,1)));
 section(`Рецепты · ${COMPOST_UPGRADE_NAME}`,efficient.map(r=>recipeLine(r,2)));
 if(kind==='compost'&&costs?.[2]){
  const c=costs[2];
  section('Улучшения',[`${COMPOST_UPGRADE_NAME}: ${c.coins} мон.${Object.keys(c.items||{}).length?` и ${list(c.items)}`:''}, с ${c.level} ур. фермы`,`${COMPOST_UPGRADE_EFFECT}.`]);
 }
 if(b.id==='compost_heap'&&kind===null){
  const times=[...new Set(recipes.filter(r=>r.no_level_speedup).map(r=>dur(r.seconds)))];
  section('Улучшения',['Уровень компостной кучи не повышается.',...(times.length===1?[`Время партии всегда ${times[0]}.`]:[])]);
 }
 if(kind!=='compost'&&costs)section('Улучшения',Object.entries(costs).filter(([,c])=>c!=null).sort((x,y)=>x[0]-y[0]).map(([lv,c])=>`Ур. ${lv}: ${c.coins} мон.${Object.keys(c.items||{}).length?` и ${list(c.items)}`:''}, с ${c.level} ур. фермы${h.levelEffect&&kind?` — ${h.levelEffect(kind,Number(lv),b.id)}`:''}`));
 info.action={label:'Поставить',kind:'place'};
 return info;
}

// Where an item comes from (owner request 2026-12-11: tap a needed good to see where to get it and go there).
// Pure: returns places in the order a player meets them; app.js draws the dialog and opens the place.
// {kind:'building',building,recipes:[{name,level,seconds,inputs}]} — a workshop or an animal house on the map;
// {kind:'seed',crop} — beds via the seed bar; {kind:'tab',tab,label,places?} — a menu place (trips there listed once); {kind:'note',text} — no place to open.
export const MERCHANT_KINDS=new Set(['exotic_seed','graft','voucher','curio','scroll']);
export function itemSources(id,catalog,hidden=null){
 if(!catalog)return [];
 const out=[],items=catalog.items||{},item=items[id]||{},crop=catalog.crops?.[id],byBuilding=new Map();
 const make=(building,r)=>{if(!building)return;let s=byBuilding.get(building);if(!s){s={kind:'building',building,recipes:[]};byBuilding.set(building,s);out.push(s);}
  s.recipes.push({name:r.name||'',level:r.level||1,seconds:r.seconds||0,inputs:r.inputs||{}});};
 if(crop&&!hidden?.(crop)){
  if(crop.orchard)out.push({kind:'tab',tab:'orchard',label:'Сад'});
  else{out.push({kind:'seed',crop:id,exotic:!!crop.exotic});if(crop.field)out.push({kind:'tab',tab:'fields',label:'Поля'});}
 }
 for(const r of Object.values(catalog.recipes||{}))if(r.outputs?.[id]&&!hidden?.(r))make(r.building,r);
 for(const a of Object.values(catalog.animals||{}))if(a.outputs?.[id])make(a.building,a);
 // A trip's menu place follows its category: forest, fishing → lake, a far expedition or work on a far land → expeditions.
 const TRIP={forest:['forest','Лес'],fishing:['lake','Озеро'],expedition:['expeditions','Экспедиции'],land:['expeditions','Экспедиции']};
 const byTab=new Map(),place=(tab,label,name)=>{let s=byTab.get(tab);if(!s){s={kind:'tab',tab,label,places:[]};byTab.set(tab,s);out.push(s);}s.places.push(name);};
 for(const r of Object.values(catalog.routes||{}))if(r.outputs?.[id]){const [tab,label]=TRIP[r.category||r.kind]||(item.kind==='fish'?TRIP.fishing:TRIP.forest);
  const land=r.land&&catalog.routes[r.land]?.name;place(tab,label,land?`${land}: ${r.name}`:r.name);}
 for(const c of Object.values(catalog.plantations?.cultures||{}))if(c.item===id)place('plantations','Плантации',c.name);
 if(id==='grass')out.push({kind:'note',text:'Луг на ферме: скоси подросшую траву. Зимой трава не растёт.'});
 if(id==='manure')out.push({kind:'note',text:'Животные: после каждого сбора продукции остаётся навоз (кроме пчёл и шелкопряда).'});
 // a calling's own good (FARM_CALLINGS.md, stage 2): its maker, then the neighbours' gifts and stalls
 if(item.calling){const name=catalog.callings?.find?.(c=>c.id===item.calling)?.name;
  out.push({kind:'note',text:`Своё изделие призвания${name?` «${name}»`:''} с 3-го ранга. У соседей — подарком или в их лавке.`});}
 if(MERCHANT_KINDS.has(item.kind)||crop?.exotic)out.push({kind:'tab',tab:'village',label:'Торговец в деревне'});
 return out;
}
