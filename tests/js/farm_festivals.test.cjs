const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');

const STATIC=path.join(__dirname,'../../qw_farm/static');
const load=()=>import(pathToFileURL(path.join(STATIC,'festivals.js')).href);
const memory=(seed={})=>{const m=new Map(Object.entries(seed));return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,v)};};
const blocked={getItem(){throw Error('denied')},setItem(){throw Error('denied')}};

class Node{
 constructor(tag,text,cls){this.tag=tag;this.text=text??'';this.cls=cls||'';this.children=[];this.dataset={};this.classList={add:c=>{this.cls+=' '+c;}};}
 append(...n){this.children.push(...n);}
}
function walk(n,out=[]){out.push(n);for(const c of n.children||[])walk(c,out);return out;}
function helpers(over={}){
 const calls=[];
 const el=(tag,text,cls)=>new Node(tag,text,cls);
 const button=(text,fn,cls,disabled)=>{const b=new Node('button',text,cls);b.onclick=fn;b.disabled=!!disabled;return b;};
 const card=(title,sub)=>{const c=new Node('section',title,'card');c.sub=sub;return c;};
 const goods=needs=>new Node('div',JSON.stringify(needs),'goods');
 const icon=id=>new Node('svg',id,'icon');
 const note=(text,p)=>p.append(new Node('p',text,'note'));
 const checkbox=(label,value)=>{const w=new Node('label',label),i=new Node('input');i.checked=value;w.append(i);return [w,i];};
 return {calls,el,button,card,goods,icon,note,checkbox,stock:id=>({yarn:5,pie:0}[id]||0),fmt:n=>String(n),itemName:id=>id,
  command:(kind,data)=>{calls.push([kind,data]);return Promise.resolve(true);},busy:()=>false,coins:()=>5000,rerender(){},...over};
}
const fairView={
 current:{id:'posidelki',name:'Посиделки',phase:'fair',host:'Соня',starts_at:100,ends_at:200},
 upcoming:null,birthday:null,past_markup_pct:150,collection:{},past:[],
 fair:{id:'posidelki',name:'Посиделки',key:'posidelki-2026',host:'Соня',magpie:false,ends_at:200,todo:false,
  keepsake:{id:'fest_posid_socks',name:'Носки года',got:false},
  tasks:[
   {id:'yarn',title:'Пряжа для общего клубка',host:'Соня',level:5,options:[{yarn:4},{wool:6}],done:false,locked:false,reward:{id:'fest_posid_basket',name:'Корзинка'}},
   {id:'tea',title:'Пироги к чаю',host:'Агата',level:3,options:[{pie:3}],done:true,locked:false,reward:{id:'fest_posid_smoke',name:'Дымок'}}],
  goods:[
   {id:'fest_posid_wreath',name:'Венок',kind:'wall',seller:'agata',level:5,price:1000,status:'ok',note:'',away:false},
   {id:'fest_posid_quilt',name:'Одеяло',kind:'decor_big',seller:'agata',level:20,price:9000,status:'locked',note:'',away:false},
   {id:'fest_posid_lantern',name:'Фонарик',kind:'curio',seller:'magpie',level:10,price:2000,status:'ok',note:'',away:true}]}};

test('decorations are shown by default, can be hidden, and a blocked storage never breaks the page',async()=>{
 const F=await load();
 assert.equal(F.decorOn(memory()),true);assert.equal(F.decorOn(memory({[F.PREF_KEYS.decor]:'off'})),false);
 assert.equal(F.decorOn(blocked),true);assert.equal(F.scaresOn(blocked),true);
 assert.doesNotThrow(()=>F.setPref('decor',false,blocked));
 const store=memory();F.setPref('decor',false,store);assert.equal(F.decorOn(store),false);
});

test('world flags: scares exist only on the Pumpkin Night and sit on top of the decor switch',async()=>{
 const F=await load();
 const pumpkin={current:{id:'pumpkin_night',phase:'fair'},birthday:{years:2}};
 assert.deepEqual(F.worldFlags(pumpkin,memory()),{festival:'pumpkin_night',phase:'fair',decor:true,scares:true,birthday:2});
 assert.equal(F.worldFlags(pumpkin,memory({[F.PREF_KEYS.scares]:'off'})).scares,false);
 assert.equal(F.worldFlags(pumpkin,memory({[F.PREF_KEYS.decor]:'off'})).scares,false,'hidden decor hides scares too');
 assert.equal(F.worldFlags({current:{id:'posidelki',phase:'decor'}},memory()).scares,false);
 assert.deepEqual(F.worldFlags(null,memory()),{festival:'',phase:'',decor:false,scares:false,birthday:0});
});

test('applyWorld writes and clears the data-festival hooks the scene layers read',async()=>{
 const F=await load(),root={dataset:{}},store=memory();
 F.applyWorld(fairView,root,store);
 assert.deepEqual({...root.dataset},{festival:'posidelki',festivalPhase:'fair',festivalDecor:'on'});
 F.setPref('decor',false,store);F.applyWorld(fairView,root,store);assert.equal(root.dataset.festivalDecor,undefined);
 F.applyWorld(null,root,store);assert.deepEqual({...root.dataset},{});
 assert.equal(F.applyWorld(fairView,null,store),null);
});

test('tab visibility and the banner follow the server calendar',async()=>{
 const F=await load();
 assert.equal(F.tabVisible(null),false);assert.equal(F.tabVisible({current:null,upcoming:{soon:false},past:[],collection:{}}),false);
 assert.equal(F.tabVisible({current:null,upcoming:{soon:true},past:[],collection:{}}),true);
 assert.equal(F.tabVisible({current:null,upcoming:null,past:[],collection:{x:1}}),true);
 assert.match(F.bannerText(fairView),/Посиделки: ярмарка на площади/);
 assert.match(F.bannerText({current:{name:'Новый год',phase:'decor'}}),/деревня наряжается/);
 assert.match(F.bannerText({current:null,upcoming:{name:'Посиделки',soon:true,starts_at:1795300000}}),/^Скоро: Посиделки, с /);
 assert.equal(F.bannerText({current:null,upcoming:{name:'Х',soon:false,starts_at:1}}),'');
});

test('pure rules: hand-in needs enough goods, buy block reasons, seller groups',async()=>{
 const F=await load(),stock=id=>({yarn:5,wool:2}[id]||0),t=fairView.fair.tasks[0];
 assert.equal(F.canHandIn(t,0,stock),true);assert.equal(F.canHandIn(t,1,stock),false);assert.equal(F.canHandIn(t,7,stock),false);
 assert.equal(F.canHandIn({...t,done:true},0,stock),false);assert.equal(F.canHandIn({...t,locked:true},0,stock),false);
 assert.equal(F.goodBlock({status:'owned'},9),'Уже у тебя');
 assert.equal(F.goodBlock({status:'locked',level:20},9),'С 20 уровня');
 assert.equal(F.goodBlock({status:'ok',away:true,price:1},9),'Сорока уехала');
 assert.equal(F.goodBlock({status:'ok',price:100},9),'Не хватает монет');
 assert.equal(F.goodBlock({status:'ok',price:9},9),'');
 assert.deepEqual(F.groupBySeller(fairView.fair.goods).map(([s,g])=>[s,g.length]),[['agata',2],['magpie',1]]);
});

test('the panel sends only intent: festival id, task, option / item, never a price or reward',async()=>{
 const F=await load(),h=helpers(),p=new Node('div');
 F.renderFestival(p,fairView,h);
 const buttons=walk(p).filter(n=>n.tag==='button');
 const label=text=>buttons.filter(b=>b.text.startsWith(text));
 const handIns=label('Сдать');
 assert.equal(handIns.length,2,'the finished task shows no buttons; the open one has two options');
 assert.equal(handIns[0].disabled,false);assert.equal(handIns[1].disabled,true,'wool is missing');
 handIns[0].onclick();assert.deepEqual(h.calls[0],['festival_task',{festival:'posidelki',task:'yarn',option:0}]);
 const buys=label('Купить');
 assert.deepEqual(buys.map(b=>b.disabled),[false,true,true]);
 buys[0].onclick();assert.deepEqual(h.calls[1],['festival_buy',{festival:'posidelki',item:'fest_posid_wreath'}]);
 const texts=walk(p).map(n=>n.text).join('|');
 assert.match(texts,/Шатёр Агаты/);assert.match(texts,/Тележка Сороки/);assert.match(texts,/Сорока уехала/);assert.match(texts,/С 20 уровня/);
 assert.match(texts,/Все задания — и «Носки года» твои/);
 assert.ok(!walk(p).some(n=>n.tag==='details'),'no past shop before any festival has finished');
});

test('early fair shows the server discount and sends purchases without a client price',async()=>{
 const F=await load(),h=helpers(),p=h.el('div');
 const view=structuredClone(fairView);view.fair.early=true;view.fair.regular_starts_at=1795300000;view.fair.discount_pct=10;
 view.fair.tasks[0].early=true;view.fair.tasks[0].locked=true;
 view.fair.goods[0].base_price=1000;view.fair.goods[0].price=900;
 F.renderFestival(p,view,h);
 const all=walk(p),text=all.map(n=>`${n.text} ${n.sub||''}`).join('|');
 assert.match(text,/Первый час ярмарки/);assert.match(text,/Обычное открытие/);assert.match(text,/со скидкой: 900/);
 assert.match(text,/задания откроются вместе с ярмаркой/);
 await all.find(n=>n.tag==='button'&&n.text==='Купить · 900').onclick();
 assert.deepEqual(h.calls,[['festival_buy',{festival:'posidelki',item:'fest_posid_wreath'}]]);
});

test('past-festivals shop shows the x1.5 prices and buys through the same command',async()=>{
 const F=await load(),h=helpers(),p=new Node('div');
 const view={...fairView,current:null,fair:null,collection:{fest_posid_socks:{name:'Носки года',kind:'keepsake',place:'fence',wired:false,count:1,years:[2026]}},
  past:[{id:'posidelki',name:'Посиделки',key:'posidelki-2026',year:2026,live:false,goods:[{id:'fest_posid_wreath',name:'Венок',kind:'wall',seller:'agata',level:5,price:1500,status:'ok',away:false}]}]};
 F.renderFestival(p,view,h);
 const nodes=walk(p);
 assert.ok(nodes.some(n=>n.tag==='details'));assert.match(nodes.map(n=>n.text).join('|'),/на 50% дороже/);
 const buy=nodes.find(n=>n.tag==='button'&&n.text.startsWith('Купить · 1500'));buy.onclick();
 assert.deepEqual(h.calls[0],['festival_buy',{festival:'posidelki',item:'fest_posid_wreath'}]);
 assert.match(nodes.map(n=>n.text).join('|'),/Носки года/);
});

test('the decor switch lives in the festival panel, not in ⚙; the scares switch exists only on the Pumpkin Night',async()=>{
 const F=await load(),h=helpers();
 const c=F.settingsCard(fairView,h);assert.equal(walk(c).filter(n=>n.tag==='input').length,1);
 const pc=F.settingsCard({current:{id:'pumpkin_night',phase:'fair'}},h);assert.equal(walk(pc).filter(n=>n.tag==='input').length,2);
 assert.equal(F.menuItems,undefined,'an event is not a farm setting (owner, 2026-12-12)');
});

test('app wiring: module is served, imported, linked, in the farm menu and the orders banner',()=>{
 const app=fs.readFileSync(path.join(STATIC,'app.js'),'utf8'),api=fs.readFileSync(path.join(STATIC,'../api.py'),'utf8'),html=fs.readFileSync(path.join(STATIC,'index.html'),'utf8');
 assert.match(app,/import \* as FEST from '\.\/festivals\.js(?:\?[^']+)?'/);
 assert.match(api,/'festivals\.js'/);assert.match(api,/'festivals\.css'/);
 assert.match(html,/assets\/festivals\.css/);
 assert.match(fs.readFileSync(path.join(STATIC,'farm_nav.js'),'utf8'),/\['festival','coin','Праздник','festival'\]/,'«Праздник» is a farm menu item shown only while a festival runs');assert.match(app,/renderFestivalTab/);
 assert.doesNotMatch(app,/FEST\.menuItems\(/);assert.match(app,/festivalBanner\(p\)/);
 assert.ok(fs.existsSync(path.join(STATIC,'festivals.js'))&&fs.existsSync(path.join(STATIC,'festivals.css')));
 assert.match(app,/function festivalHelpers\(\)\{\s*return \{[^}]*\bicon,/);
});

test('Посиделки items all resolve to an icons.svg symbol, and every festival row draws its icon',async()=>{
 const svg=fs.readFileSync(path.join(STATIC,'icons.svg'),'utf8');
 const py=fs.readFileSync(path.join(STATIC,'../festivals.py'),'utf8');
 const ids=[...new Set([...py.matchAll(/'(fest_posid_[a-z_]+)'/g)].map(m=>m[1]))].sort();
 assert.equal(ids.length,15,'festivals.py names 15 Посиделки items');
 const F=await load();
 for(const id of ids)assert.match(svg,new RegExp(`<symbol id="${F.iconId(id)}"`),`icons.svg has no symbol for ${F.iconId(id)}`);
 const h=helpers(),drawn=new Set();
 const collect=p=>walk(p).filter(n=>n.tag==='svg').forEach(n=>drawn.add(n.text));
 const fair=new Node('div');F.renderFestival(fair,fairView,h);collect(fair);
 const past=new Node('div');F.renderFestival(past,{...fairView,current:null,fair:null,
  collection:{fest_posid_rowan:{name:'Рябинка',kind:'tree_decor',count:1,years:[2026],wired:true}},
  past:[{id:'posidelki',name:'Посиделки',year:2026,past_markup_pct:150,goods:[{id:'fest_posid_lights',name:'Огоньки',kind:'path',seller:'agata',level:8,price:90,status:'ok',away:false}]}]},h);
 collect(past);
 for(const id of ['fest_posid_wreath','fest_posid_quilt','fest_posid_lantern','fest_posid_basket','fest_posid_smoke','fest_posid_socks','fest_posid_lights','fest_posid_rowan'])
  assert.ok(drawn.has(id),`row does not draw ${id}`);
});

test('last years lots are hidden while the same festival fair is open',async()=>{
 const F=await load();
 const past=[{id:'posidelki',key:'posidelki-2026',year:2026,live:false,goods:[]},{id:'maslenitsa',key:'maslenitsa-2026',year:2026,live:false,goods:[]}];
 const view={current:{id:'posidelki',phase:'fair'},past};
 assert.deepEqual(F.pastShop(view).map(p=>p.id),['maslenitsa']);
 assert.deepEqual(F.pastShop({current:{id:'posidelki',phase:'decor'},past}).map(p=>p.id),['posidelki','maslenitsa']);
 assert.deepEqual(F.pastShop({past:[{id:'x',live:true}]}),[]);
 assert.deepEqual(F.pastShop(null),[]);
});

test('every festival item id resolves to an icon: its own symbol in icons.svg, or a fallback to an existing one',async()=>{
 const F=await load();
 const svg=fs.readFileSync(path.join(STATIC,'icons.svg'),'utf8'),symbols=new Set([...svg.matchAll(/<symbol id="([^"]+)"/g)].map(m=>m[1]));
 const py=fs.readFileSync(path.join(__dirname,'../../qw_farm/festivals.py'),'utf8');
 const ids=[...new Set([...py.matchAll(/\b_g\('(fest_[a-z0-9_]+)'/g)].map(m=>m[1]))];
 assert.ok(ids.length>=40,'the content of the filled festivals is parsed');
 const missing=ids.filter(id=>!symbols.has(F.iconId(id)));
 assert.deepEqual(missing,[],'items that would render blank');
 const stale=Object.keys(F.ICON_FALLBACK).filter(id=>symbols.has(id));
 assert.deepEqual(stale,[],'icon drawn: delete its ICON_FALLBACK line');
 const orphan=Object.keys(F.ICON_FALLBACK).filter(id=>!ids.includes(id));
 assert.deepEqual(orphan,[],'ICON_FALLBACK names an item the server does not have');
 assert.ok(Object.values(F.ICON_FALLBACK).every(id=>symbols.has(id)&&id.startsWith('fest_posid_')));
 assert.equal(F.iconId('fest_posid_socks'),'fest_posid_socks');assert.equal(F.iconId('wool'),'wool');assert.equal(F.iconId('constructor'),'constructor');
});

test('a host stall wears the host sign; every festival that sells through its host has one',async()=>{
 const F=await load();
 assert.equal(F.sellerLabel('host','april_fools'),'Честная лавка Даши');
 assert.equal(F.sellerLabel('host','ghost'),'Лавка хозяина праздника');
 assert.equal(F.sellerLabel('magpie','april_fools'),'Тележка Сороки');
 const py=fs.readFileSync(path.join(__dirname,'../../qw_farm/festivals.py'),'utf8');
 const hosted=new Set();
 for(const block of py.split(/\nCONTENT\['/).slice(1)){const fid=block.match(/^([a-z_]+)'/)[1];if(/seller='host'/.test(block.split('\n    ])')[0]))hosted.add(fid);}
 assert.ok(hosted.size>=8,[...hosted].join());
 assert.deepEqual([...hosted].filter(fid=>!F.HOST_SHOP[fid]),[]);
});

test('outside the fair: the task list is shown in advance and the unfinished tasks are taken after the fair',async()=>{
 const F=await load(),tasks=preview=>[
  {id:'yarn',title:'Пряжа для общего клубка',host:'Соня',level:5,options:[{yarn:4},{wool:6}],done:false,locked:preview,preview,reward:{id:'fest_posid_basket',name:'Корзинка'}},
  {id:'tea',title:'Пироги к чаю',host:'Агата',level:3,options:[{pie:3}],done:true,locked:preview,preview,reward:{id:'fest_posid_smoke',name:'Дымок'}}];
 const view=mode=>({current:{id:'posidelki',name:'Посиделки',phase:'decor',host:'Соня',starts_at:100,ends_at:9e9},fair:null,past:[],collection:{},
  prep:{id:'posidelki',name:'Посиделки',key:'posidelki-2026',host:'Соня',mode,opens_at:1795640400,ends_at:1796072400,tasks:tasks(mode==='preview'),
   keepsake:{id:'fest_posid_socks',name:'Носки года',got:false}}});
 const fmt=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',timeZone:'Europe/Moscow'});
 assert.match(F.prepText(view('preview').prep,fmt),/^Задания примут с 26 ноября/);
 assert.match(F.prepText(view('late').prep,fmt),/до 30 ноября включительно: те же товары/);
 let h=helpers(),p=new Node('div');F.renderFestival(p,view('preview'),h);
 let all=walk(p);
 assert.equal(all.filter(n=>n.tag==='button'&&n.text==='Сдать').length,0,'nothing is taken before the fair');
 assert.ok(all.some(n=>n.tag==='div'&&n.cls==='goods'&&n.text==='{"yarn":4}'),'the goods to gather are listed');
 assert.match(all.map(n=>n.text).join('|'),/деревня наряжается/);
 h=helpers();p=new Node('div');F.renderFestival(p,view('late'),h);all=walk(p);
 const handIns=all.filter(n=>n.tag==='button'&&n.text==='Сдать');
 assert.equal(handIns.length,2);handIns[0].onclick();
 assert.deepEqual(h.calls[0],['festival_task',{festival:'posidelki',task:'yarn',option:0}],'the same intent, no price');
 assert.match(all.map(n=>n.text).join('|'),/ярмарка прошла/);
});

test('a path lamp lights its own foot and its own glass, not the ground in front of it',async()=>{
 const {pathLamp}=await import(pathToFileURL(path.join(STATIC,'festival_art.js')).href);
 const pools=[],lanternLights=[],quiet=()=>{};
 const s={lighting:{darkness:.9},lanternLights,shadow:quiet,ellipse:quiet,line:quiet,poly:quiet,lampPool:(x,y,k)=>pools.push([x,y,k])};
 pathLamp(s,{x:100,y:200});
 assert.deepEqual(pools.map(p=>p.slice(0,2)),[[100,200]],'the light lies on the ground under the lamp, in its own depth slot');
 assert.equal(lanternLights.length,1);
 const [light]=lanternLights,glass=light.y-43;         // scene.js lanternSprites: the halo is centred 43 above its point
 assert.equal(light.ground,true,'no second pool is painted over the scene');
 assert.ok(glass>200-18&&glass<200-11,`the halo sits on the glass, got ${200-glass} above the foot`);
});
