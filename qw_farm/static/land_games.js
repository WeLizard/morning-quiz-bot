/* Games of the far lands' work routes: «Плетёнка» (weave, «Отмели с вайдой») and «Корень марены» (root, «Склон кургана»).
 * Rules: docs/tasks/FARM_DYEWORKS_AND_ENDGAME.md §4а.2; server: qw_farm/land_games.py.
 *
 * The first half is a 1:1 port of the pure rules (integers only; the server ships the plan in trip.game.plan). The client runs the
 * same steps live, so what the player sees is what the server will count. tests/js/farm_land_games.test.cjs runs the pure part in a
 * bare vm context against tests/fixtures/farm_trip_games/land.json. The second half is the overlay and the farm-style canvas scenes.
 */
export const WEAVE={v:1,w:4,h:4,tap_gap:80,max_taps:200,limit_ms:90000,min_par:8,extra_pen:20,solved_floor:500,partial_max:400};
export const ROOT={v:1,w:1000,h:1400,step:44,reach:44,stray:110,window_ms:100,soft:1500,hard:700,limit_ms:45000,sample_gap:15,
 max_strokes:20,max_points:2500,margin:200,tear_loss:4};
export const LAND={weave:WEAVE,root:ROOT,bonus:600};
export const LAND_KINDS=['weave','root'];
const DIRS=[[1,0,-1,4],[2,1,0,8],[4,0,1,1],[8,-1,0,2]];          // bit, dx, dy, opposite bit (N, E, S, W)
const idiv=(a,b)=>(a-a%b)/b;
const isInt=v=>Number.isInteger(v);
const LR=rules=>(rules&&rules.land)||LAND;

/* ---------------------------------------------------------------- weave */
export function turn(mask,times=1){for(let i=0;i<((times%4)+4)%4;i++)mask=((mask<<1)|(mask>>3))&15;return mask;}
export function matched(masks,w,h){
 let n=0;
 masks.forEach((m,cell)=>{const x=cell%w,y=idiv(cell,w);for(const [bit,dx,dy,back] of DIRS){const nx=x+dx,ny=y+dy;if(m&bit&&nx>=0&&nx<w&&ny>=0&&ny<h&&masks[ny*w+nx]&back)n++;}});
 return n;
}
export const ends=masks=>masks.reduce((s,m)=>s+((m&1)+((m>>1)&1)+((m>>2)&1)+((m>>3)&1)),0);
export function weaveScore(plan,used,woven,now,start,total,rules=LAND){
 const r=LR(rules).weave;
 return woven?Math.max(r.solved_floor,1000-r.extra_pen*Math.max(0,used-plan.par)):idiv(r.partial_max*Math.max(0,now-start),Math.max(1,total-start));
}
export function weaveResult(plan,log,rules=LAND){
 const r=LR(rules).weave;
 if(!log||typeof log!=='object'||Array.isArray(log)||Object.keys(log).sort().join()!=='taps,v'||log.v!==r.v)return null;
 const taps=log.taps;if(!Array.isArray(taps)||taps.length>r.max_taps)return null;
 const w=plan.w,h=plan.h,masks=plan.tiles.slice(),total=ends(masks),start=matched(masks,w,h);
 let prev=-r.tap_gap,used=0,end=0,woven=false;
 for(const tap of taps){
  if(!Array.isArray(tap)||tap.length!==2||!tap.every(isInt))return null;
  const [ms,cell]=tap;if(!(prev+r.tap_gap<=ms&&ms<=r.limit_ms&&cell>=0&&cell<w*h))return null;
  prev=ms;if(woven)continue;
  masks[cell]=turn(masks[cell]);used++;end=ms;woven=matched(masks,w,h)===total;
 }
 const now=matched(masks,w,h);
 return {score:weaveScore(plan,used,woven,now,start,total,rules),end,taps:used,woven,matched:now,total};
}

/* ---------------------------------------------------------------- root */
const d2=(b,x,y)=>(b.x-x)**2+(b.y-y)**2;
function torn(beads,top,rules){
 const out=[];let k=top;
 while(k!==null&&out.length<LR(rules).root.tear_loss){out.push(k);const kids=[];beads.forEach((b,i)=>{if(b.p===k)kids.push(i);});k=kids.length===1?kids[0]:null;}
 return out;
}
export function openBeads(beads,st){
 const led=k=>{while(st.lost.has(k))k=beads[k].p;return st.got.has(k);};
 const out=[];beads.forEach((b,k)=>{if(!st.got.has(k)&&!st.lost.has(k)&&led(b.p))out.push(k);});return out;
}
export const inHard=(plan,x,y)=>plan.hard.some(z=>(z.x-x)**2+(z.y-y)**2<=z.r*z.r);
export const rootStart=()=>({got:new Set([0]),lost:new Set(),torn:[]});
export function rootStarts(plan,st,x,y,rules=LAND){const r2=LR(rules).root.reach**2;for(const k of st.got)if(d2(plan.beads[k],x,y)<=r2)return true;return false;}
/** Speed of point i over the window, in units per second (for the strain meter; the tear test below is exact). */
export function rootSpeed(stroke,i,rules=LAND){
 const r=LR(rules).root,[t,x,y]=stroke[i];let j=i;while(j>0&&t-stroke[j][0]<r.window_ms)j--;
 return Math.sqrt((x-stroke[j][1])**2+(y-stroke[j][2])**2)*1000/Math.max(t-stroke[j][0],r.window_ms);
}
export function rootStep(plan,st,stroke,i,rules=LAND){
 const r=LR(rules).root,beads=plan.beads,reach2=r.reach**2,stray2=r.stray**2,[t,x,y]=stroke[i];
 let j=i;while(j>0&&t-stroke[j][0]<r.window_ms)j--;
 const dt=Math.max(t-stroke[j][0],r.window_ms),dd=(x-stroke[j][1])**2+(y-stroke[j][2])**2,limit=inHard(plan,x,y)?r.hard:r.soft;
 let open=openBeads(beads,st);
 if(dd*1000000>limit*limit*dt*dt){
  let near=null;for(const k of open)if(near===null||d2(beads[k],x,y)<d2(beads[near],x,y))near=k;
  if(near!==null&&d2(beads[near],x,y)<=stray2){for(const k of torn(beads,near,rules))st.lost.add(k);st.torn.push(near);}
  return 'tear';
 }
 let grew=true;
 while(grew){grew=false;for(const k of open)if(!st.got.has(k)&&d2(beads[k],x,y)<=reach2){st.got.add(k);grew=true;}open=openBeads(beads,st);}
 let live=false;beads.forEach((b,k)=>{if(!st.lost.has(k)&&d2(b,x,y)<=stray2)live=true;});
 return live?'':'stray';
}
export function rootResult(plan,log,rules=LAND){
 const r=LR(rules).root;
 if(!log||typeof log!=='object'||Array.isArray(log)||Object.keys(log).sort().join()!=='strokes,v'||log.v!==r.v)return null;
 const strokes=log.strokes;if(!Array.isArray(strokes)||strokes.length>r.max_strokes)return null;
 let points=0,prev=-r.sample_gap;const m=r.margin;
 for(const s of strokes){
  if(!Array.isArray(s)||!s.length)return null;
  for(const pt of s){
   if(!Array.isArray(pt)||pt.length!==3||!pt.every(isInt))return null;
   const [t,x,y]=pt;if(!(prev+r.sample_gap<=t&&t<=r.limit_ms&&x>=-m&&x<=plan.w+m&&y>=-m&&y<=plan.h+m))return null;prev=t;
  }
  points+=s.length;
 }
 if(points>r.max_points)return null;
 const st=rootStart();
 for(const s of strokes){if(!rootStarts(plan,st,s[0][1],s[0][2],rules))continue;for(let i=0;i<s.length;i++)if(rootStep(plan,st,s,i,rules))break;}
 const total=plan.beads.length-1;
 return {score:idiv((st.got.size-1)*1000,total),end:strokes.length?prev:0,got:st.got.size-1,lost:st.lost.size,total,torn:st.torn};
}
export const landResult=(kind,plan,log,rules=LAND)=>kind==='weave'?weaveResult(plan,log,rules):rootResult(plan,log,rules);
export const landQuality=(score,rules=LAND)=>1000+idiv(LR(rules).bonus*score,1000);
const scaled=(outputs,q)=>{const r={};for(const [k,v] of Object.entries(outputs))r[k]=Math.max(v,idiv(v*q+500,1000));return r;};

/* ================================================================ overlay */
const TAU=Math.PI*2;
function node(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
function btn(text,cls,fn){const b=node('button',cls,text);b.type='button';if(fn)b.onclick=fn;return b;}
const reducedMotion=()=>{try{return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;}catch{return false;}};
const isNight=()=>document.documentElement.dataset.farmTheme==='night';
const isContrast=()=>document.documentElement.getAttribute('data-qw-contrast')==='1';
const mmss=sec=>{sec=Math.max(0,Math.ceil(sec));return `${Math.floor(sec/60)}:${String(sec%60).padStart(2,'0')}`;};
const goodsText=(outputs,name)=>Object.entries(outputs).map(([k,v])=>`${name(k)} ×${v}`).join(', ');
const times=q=>`×${(q/1000).toFixed(2).replace('.',',')}`;
const WEAVE_HELP='Тапни плитку — она повернётся на четверть. Сведи прутья так, чтобы каждый конец встретил соседний и ни один не смотрел за край. Меньше поворотов — крепче корзина.';
const ROOT_HELP='Веди пальцем по корню от ботвы вниз. Слишком быстро — корень рвётся; в тёмной глине веди вдвое медленнее. Ответвления начинай с уже вынутой части.';

/**
 * opts: the same as trip_game.openTripGame — {trip, route, rules (catalog.trip_games), serverNow(), itemName(id), icon(id),
 *        onFinish(log) -> Promise<boolean>, tripNow() -> trip|null, onClose()}. Returns {close(), requestClose()}.
 */
export function openLandGame(opts){
 const trip=opts.trip,game=trip.game,kind=game.kind,plan=game.plan,rules={land:LAND,...(opts.rules||{})},lr=LR(rules),weave=kind==='weave';
 const R=weave?lr.weave:lr.root;
 if(plan.v!==R.v)throw new Error('old land plan');
 const name=opts.itemName||(id=>id),prev=document.activeElement,inerted=[];
 let closed=false,done=false,sending=false,started=false,raf=0,confirming=false,srTimer=0,t0=0,layoutTimer=0,statusKey='';
 const title=`${weave?'Плетёнка':'Корень марены'}: ${opts.route?.name||''}`;
 const root=node('div',`fg-overlay tg-overlay land-game land-${kind}`);root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label',title);
 const top=node('div','fg-top'),head=node('strong','',title),timer=node('span','fg-timer'),close=btn('×','fg-close',()=>requestClose());
 close.setAttribute('aria-label','Закрыть игру');timer.title='Осталось на игру';top.append(head,timer,close);
 const stage=node('div','fg-stage'),canvas=node('canvas','fg-canvas');canvas.tabIndex=0;stage.append(canvas);
 canvas.setAttribute('aria-label',weave?'Поле плетёнки 4 на 4: стрелки выбирают плитку, пробел поворачивает':'Склон кургана с корнем марены: веди пальцем по корню');
 const hud=node('div','fg-hud'),forecast=node('div','fg-forecast'),stat=node('div','fg-stat'),help=node('p','fg-help',weave?WEAVE_HELP:ROOT_HELP),status=node('div','fg-status');
 status.setAttribute('role','status');hud.append(forecast,stat,help,status);
 const sr=node('div','fg-sr');sr.setAttribute('role','status');sr.setAttribute('aria-live','polite');
 const controls=node('div','fg-controls tg-controls'),act=btn(weave?'Сдать корзину':'Хватит копать','fg-act secondary tg-big',()=>finish()),skip=btn('Без игры','fg-act',()=>requestClose());
 skip.title='Закрыть игру: работа продолжится как обычно, без бонуса (можно вернуться к игре, пока не вышло время)';
 controls.append(act,skip);root.append(top,stage,hud,controls,sr);document.body.append(root);document.body.classList.add('fg-open');
 for(const el of [...document.body.children])if(el!==root&&!el.inert){el.inert=true;inerted.push(el);}
 let size={w:300,h:300,dpr:1};
 const say=(text,bad=false)=>{const key=text+'|'+bad;if(key===statusKey)return;statusKey=key;status.textContent=text;status.classList.toggle('bad',bad);};
 const announce=text=>{clearTimeout(srTimer);srTimer=setTimeout(()=>{srTimer=0;if(!closed)sr.textContent=text;},400);};
 const tNow=()=>performance.now()-t0;
 const left=()=>Number.isFinite(game.expires_at)&&typeof opts.serverNow==='function'?game.expires_at-opts.serverNow():900;
 const deadline=performance.now()+Math.max(0,left())*1000;
 const buzz=n=>{try{if(!reducedMotion())navigator.vibrate?.(n);}catch{}};
 const setText=(el,x)=>{if(el.textContent!==x)el.textContent=x;};

 /* ---- state: weave */
 const W=weave?plan.w:0,H=weave?plan.h:0,masks=weave?plan.tiles.slice():[],total=weave?ends(masks):0,start0=weave?matched(masks,W,H):0;
 const taps=[],spin=new Map();let woven=false,cursor=0,wovenAt=0;
 /* ---- state: root */
 const strokes=[],st=rootStart();let live=null,points=0,lastT=-ROOT.sample_gap,finger=null,strain=0,flash=null;
 const beadTotal=weave?0:plan.beads.length-1;

 const score=()=>weave?weaveScore(plan,taps.length,woven,matched(masks,W,H),start0,total,rules):idiv((st.got.size-1)*1000,beadTotal);
 function paint(){
  const s=score(),q=landQuality(s,rules);
  if(weave){
   const m=matched(masks,W,H);
   setText(stat,`Поворотов: ${taps.length} · без лишних хватит ${plan.par} · сошлось концов ${m} из ${total}`);
   setText(forecast,started?`Прогноз: ${times(q)} добычи`:`Бонус до ${times(landQuality(1000,rules))} к добыче`);
  }else{
   setText(stat,`Вынуто бусин корня: ${st.got.size-1} из ${beadTotal}${st.lost.size?` · порвано: ${st.lost.size}`:''}`);
   setText(forecast,started?`Прогноз: ${times(q)} добычи`:`Бонус до ${times(landQuality(1000,rules))} к добыче`);
  }
  act.disabled=done||sending||!started;
 }

 /* ---- weave input */
 function tapCell(cell){
  if(!started||done||sending||confirming||woven)return;
  const t=Math.round(tNow()),prevT=taps.length?taps[taps.length-1][0]:-R.tap_gap;
  if(t<prevT+R.tap_gap||taps.length>=R.max_taps||t>R.limit_ms)return;
  taps.push([t,cell]);masks[cell]=turn(masks[cell]);spin.set(cell,performance.now());cursor=cell;buzz(6);
  if(matched(masks,W,H)===total){woven=true;wovenAt=performance.now();buzz([20,40,20]);say('Корзина сплетена! Все прутья сошлись.');announce('Корзина сплетена.');setTimeout(()=>finish(),reducedMotion()?200:900);}
  else{const m=matched(masks,W,H);say(m>total-4?'Почти! Осталось свести пару концов.':'Поворачивай плитки, чтобы концы прутьев встретились.');}
  if(taps.length>=R.max_taps)finish();
  paint();
 }
 const grid=()=>{const {w,h}=size,band=Math.min(110,h*.2),cs=Math.floor(Math.min((w-24)/W,(h-band-16)/H,104)),gw=cs*W,gh=cs*H;
  return {cs,x:Math.round((w-gw)/2),y:Math.round(band+(h-band-gh)/2),band};};
 function cellAt(px,py){const g=grid(),cx=Math.floor((px-g.x)/g.cs),cy=Math.floor((py-g.y)/g.cs);return cx>=0&&cx<W&&cy>=0&&cy<H?cy*W+cx:-1;}

 /* ---- root input: field <-> canvas */
 const field=()=>{const {w,h}=size,k=Math.min((w-8)/plan.w,(h-8)/plan.h);return {k,x:Math.round((w-plan.w*k)/2),y:Math.round((h-plan.h*k)/2)};};
 function toField(px,py){const f=field(),m=R.margin;return [Math.max(-m,Math.min(plan.w+m,Math.round((px-f.x)/f.k))),Math.max(-m,Math.min(plan.h+m,Math.round((py-f.y)/f.k)))];}
 function rootDown(px,py){
  if(!started||done||sending||confirming)return;
  const [x,y]=toField(px,py);finger={x,y};
  if(strokes.length>=R.max_strokes||points>=R.max_points){finish();return;}
  if(!rootStarts(plan,st,x,y,rules)){live=null;say('Начни от ботвы или от уже вынутой части корня — там, где он красный.',true);return;}
  const t=Math.max(Math.round(tNow()),lastT+R.sample_gap);if(t>R.limit_ms){finish();return;}
  live=[[t,x,y]];strokes.push(live);points++;lastT=t;step(0);
 }
 function rootMove(px,py){
  if(!started)return;const [x,y]=toField(px,py);finger={x,y};
  if(!live||done||sending||confirming)return;
  const t=Math.round(tNow());if(t<lastT+R.sample_gap)return;
  if(t>R.limit_ms||points>=R.max_points){live=null;finish();return;}
  live.push([t,x,y]);points++;lastT=t;step(live.length-1);
 }
 function step(i){
  const before=st.got.size,res=rootStep(plan,st,live,i,rules);
  strain=Math.min(1.4,rootSpeed(live,i,rules)/(inHard(plan,live[i][1],live[i][2])?R.hard:R.soft));
  if(st.got.size>before)buzz(4);
  if(res==='tear'){flash={x:live[i][1],y:live[i][2],at:performance.now()};live=null;buzz([40,30,40]);say(st.torn.length?'Корень порвался — кусок остался в земле. Веди медленнее, особенно в глине.':'Слишком резко! Начни снова от вынутой части.',true);announce('Корень порвался.');}
  else if(res==='stray'){live=null;say('Палец ушёл с корня. Начни снова от вынутой части.',true);}
  else if(st.got.size>before)say(inHard(plan,live[i][1],live[i][2])?'Глина: веди медленно.':'Хорошо идёт — корень выходит целым.');
  if(!openBeads(plan.beads,st).length){live=null;setTimeout(()=>finish(),reducedMotion()?200:700);}
  paint();
 }
 function rootUp(){live=null;strain=0;}

 const pos=e=>{const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];};
 canvas.addEventListener('pointerdown',e=>{if(e.button>0)return;e.preventDefault();try{canvas.setPointerCapture?.(e.pointerId);}catch{}canvas.focus({preventScroll:true});
  const [x,y]=pos(e);if(weave){const c=cellAt(x,y);if(c>=0)tapCell(c);}else rootDown(x,y);});
 canvas.addEventListener('pointermove',e=>{if(weave)return;const [x,y]=pos(e);rootMove(x,y);});
 for(const ev of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(ev,()=>{if(!weave)rootUp();});
 canvas.addEventListener('contextmenu',e=>e.preventDefault());

 function onKey(e){
  if(closed||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.code==='Escape'){e.preventDefault();e.stopPropagation();if(confirming)cancelClose();else requestClose();return;}
  if(confirming||done||!started)return;
  if(e.code==='Tab'){const scope=root.querySelector('.fg-confirm')||root.querySelector('.fg-result')||root,items=[...scope.querySelectorAll('button:not(:disabled),canvas')];
   if(items.length){const i=items.indexOf(document.activeElement),n=e.shiftKey?(i<=0?items.length-1:i-1):(i<0||i>=items.length-1?0:i+1);e.preventDefault();e.stopPropagation();items[n].focus();}return;}
  if(!weave||document.activeElement!==canvas)return;
  const mv={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.code];
  if(mv){e.preventDefault();const x=Math.max(0,Math.min(W-1,cursor%W+mv[0])),y=Math.max(0,Math.min(H-1,idiv(cursor,W)+mv[1]));cursor=y*W+x;announce(`Плитка ${y+1}, ${x+1}`);return;}
  if(e.code==='Space'||e.code==='Enter'){e.preventDefault();if(!e.repeat)tapCell(cursor);}
 }
 window.addEventListener('keydown',onKey,true);

 /* ---- sending / result / closing */
 function finish(){
  if(done||sending||closed||!started)return;
  live=null;submit(weave?{v:R.v,taps:taps.slice()}:{v:R.v,strokes:strokes.map(s=>s.map(p=>p.slice()))});
 }
 async function submit(payload){
  sending=true;paint();
  let ok=false;try{ok=await opts.onFinish(payload);}catch{ok=false;}
  sending=false;if(closed)return;
  if(!ok){
   const t=opts.tripNow?.();
   if(!t||!t.game||t.game.state!=='open'){done=true;showNote('Игра уже закрыта','Эта работа уже собрана или игра сыграна. Закрой окно и обнови раздел.');return;}
   if(performance.now()>=deadline-1500){done=true;showNote('Время вышло','Окно мини-игры закрылось. Работа идёт как обычно, без бонуса.');return;}
   say('Не получилось отправить запись. Нажми «Повторить».',true);act.textContent='Повторить отправку';act.disabled=false;act.onclick=()=>{act.onclick=()=>finish();submit(payload);};return;
  }
  done=true;paint();showResult(payload);
 }
 function showResult(payload){
  const t=opts.tripNow?.()||trip,tg=t.game&&t.game.state==='done'?t.game:null,local=landResult(kind,plan,payload,rules);
  const s=tg?tg.score:local?local.score:0,q=tg?tg.q:landQuality(s,rules),final=scaled(trip.outputs,q);
  const box=node('div','fg-result');box.setAttribute('role','dialog');box.setAttribute('aria-label','Итог работы');
  const sum=node('div','lj-sum');if(opts.icon){const first=Object.keys(final)[0];if(first)sum.append(opts.icon(first));}
  const txt=node('div');txt.append(node('div','lj-big',goodsText(final,name)),node('div','fg-compare',`база ${goodsText(trip.outputs,name)} · ${times(q)} за ручную работу`));sum.append(txt);
  const line=weave?(local&&local.woven?`Корзина сплетена за ${local.taps} поворот${local.taps%10===1&&local.taps%100!==11?'':local.taps%10>=2&&local.taps%10<=4&&(local.taps%100<12||local.taps%100>14)?'а':'ов'} (без лишних хватило бы ${plan.par}).`:`Корзина не сошлась: сошлось концов ${local?local.matched:0} из ${total}.`)
   :`Вынуто бусин корня: ${local?local.got:0} из ${beadTotal}${local&&local.lost?`, порвано и осталось в земле: ${local.lost}`:', ни одного разрыва'}.`;
  const better=q>1000;
  box.append(node('h2','',weave?'Плетёнка готова':'Корень вынут'),sum,node('p','',line),node('p',better?'fg-proud':'fg-compare',better?'Ручная работа добавила добычи!':'Как у автопилота. В следующий раз получится лучше!'),
   node('p','fg-compare','Время работы не изменилось. Вернись за добычей, когда таймер дойдёт до нуля.'),btn('Готово','primary wide',()=>finishClose()));
  root.append(box);box.querySelector('button.primary').focus();
 }
 function showNote(headText,text){
  root.querySelector('.fg-result')?.remove();
  const box=node('div','fg-result');box.setAttribute('role','alertdialog');box.append(node('h2','',headText),node('p','',text),btn('Закрыть','primary wide',()=>finishClose()));root.append(box);box.querySelector('button').focus();
 }
 function requestClose(){
  if(closed)return;
  if(done||!started||(weave?!taps.length:!strokes.length)){finishClose();return;}
  if(confirming)return;
  live=null;confirming=true;
  const box=node('div','fg-confirm');box.setAttribute('role','alertdialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-label','Выйти из игры?');
  box.append(node('h2','','Выйти из игры?'),node('p','','Результат не засчитается: работа пойдёт как обычно, без бонуса. Пока не вышло время — можно вернуться.'));
  const stack=node('div','qw-btn-stack');stack.append(btn('Продолжить','primary wide',()=>cancelClose()),btn('Выйти','secondary wide',()=>finishClose()));box.append(stack);
  root.append(box);box.querySelector('button').focus();
 }
 function cancelClose(){root.querySelector('.fg-confirm')?.remove();confirming=false;canvas.focus({preventScroll:true});}
 function backClose(){if(closed)return true;if(confirming){cancelClose();return false;}requestClose();return closed;}
 function finishClose(){
  if(closed)return;closed=true;cancelAnimationFrame(raf);raf=0;clearTimeout(srTimer);clearTimeout(layoutTimer);
  for(const el of inerted)el.inert=false;inerted.length=0;
  window.removeEventListener('keydown',onKey,true);window.removeEventListener('resize',layout);resizeObs?.disconnect();
  canvas.width=0;canvas.height=0;root.remove();document.body.classList.remove('fg-open');
  try{prev?.focus?.();}catch{}
  opts.onClose?.();
 }
 function showIntro(){
  const box=node('div','fg-result tg-intro');box.setAttribute('role','dialog');box.setAttribute('aria-label','Правила');
  const base=goodsText(trip.outputs,name),best=goodsText(scaled(trip.outputs,landQuality(1000,rules)),name);
  const go=btn('Начать','primary wide',()=>{box.remove();started=true;t0=performance.now();stage.classList.add('tg-live');
   say(weave?'Тапни плитку, чтобы повернуть её.':'Поставь палец на ботву у поверхности и веди вниз по корню.');paint();canvas.focus({preventScroll:true});});
  box.append(node('h2','',weave?'Плету сам':'Копаю сам'),
   node('p','',weave?'Шестнадцать плиток с прутьями осоки. Поворачивай их, пока каждый прут не встретит соседний — тогда корзина сплетена. Чем меньше лишних поворотов, тем крепче корзина и больше вайды.'
    :'Под землёй — корень марены. Веди по нему пальцем от ботвы вниз и по ответвлениям, не торопясь: резкое движение рвёт корень, в тёмной глине — вдвое легче. Целый корень — больше марены.'),
   node('p','fg-compare',`Без игры: ${base}. Идеально: ${best}. На игру ${weave?'полторы минуты':'45 секунд'}; время работы и опыт не меняются.`));
  const stack=node('div','qw-btn-stack');stack.append(go,btn('Без игры','secondary wide',()=>finishClose()));box.append(stack);root.append(box);go.focus();
 }

 /* ---- layout and the loop */
 function layout(){
  if(closed)return;
  const r=stage.getBoundingClientRect(),w=Math.max(120,Math.floor(r.width)),h=Math.max(120,Math.floor(r.height));
  const dpr=Math.min(2,window.devicePixelRatio||1,Math.sqrt(4e6/(w*h)));
  const pw=Math.floor(w*dpr),ph=Math.floor(h*dpr);if(canvas.width!==pw)canvas.width=pw;if(canvas.height!==ph)canvas.height=ph;
  size={w,h,dpr};
 }
 function draw(){
  if(closed)return;
  const now=performance.now(),t=started?tNow():0;
  const lf=Math.max(0,(deadline-now)/1000),gameLeft=started?Math.max(0,(R.limit_ms-t)/1000):R.limit_ms/1000,shown=Math.min(lf,gameLeft);
  timer.textContent=`Осталось ${mmss(shown)}`;timer.classList.toggle('warn',shown<=(weave?20:10));
  if(lf<=0&&!done&&!sending&&started){done=true;showNote('Время вышло','Окно мини-игры закрылось. Работа идёт как обычно, без бонуса.');}
  else if(started&&!done&&!sending&&!confirming&&t>R.limit_ms)finish();
  const g=canvas.getContext('2d'),{w,h,dpr}=size;
  g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
  const look={night:isNight(),contrast:isContrast(),calm:reducedMotion(),now};
  if(weave)drawWeaveScene(g,w,h,{...look,grid:grid(),plan,masks,spin,woven,wovenAt,cursor,focus:document.activeElement===canvas&&started});
  else drawRootScene(g,w,h,{...look,field:field(),plan,st,live:!!live,finger,strain,flash,started});
  raf=requestAnimationFrame(draw);
 }
 layout();paint();
 window.addEventListener('resize',layout);
 const resizeObs=typeof ResizeObserver==='function'?new ResizeObserver(()=>{if(!closed)layout();}):null;resizeObs?.observe(stage);
 raf=requestAnimationFrame(draw);
 layoutTimer=setTimeout(()=>{layoutTimer=0;if(!closed)layout();},60);
 showIntro();
 return {close:finishClose,requestClose:backClose};
}

/* ================================================================ scenes
 * Farm style: flat fills, soft light from the top left, the palette of scene.js (meadow greens, warm straw and wood). */
const WEAVE_LOOK={
 day:{sky:['#cfe4e4','#ecf2dd'],meadow:'#a9c98a',meadowDark:'#8fb574',water:'#8fc0cf',waterLight:'#b9dde3',reed:'#6f8f4f',woad:'#e4c94b',
  mat:'#c9a46a',matDark:'#a9844e',tile:'#f1e3b8',tileEdge:'#d8c48f',rod:'#8aa25a',rodDark:'#5f7a3c',rodLight:'#b8cc82',knot:'#7d6a3a',
  fray:'#c98a4a',good:'#e9f3c4',ring:'#2f6f4b'},
 night:{sky:['#1d2c44','#33475e'],meadow:'#30483a',meadowDark:'#273d31',water:'#2c4c60',waterLight:'#47687c',reed:'#2c4532',woad:'#9c8c45',
  mat:'#5a4a33',matDark:'#45392a',tile:'#6b6449',tileEdge:'#57513b',rod:'#9db46c',rodDark:'#6f8550',rodLight:'#c4d895',knot:'#c7b47a',
  fray:'#d9a06a',good:'#4e6b3e',ring:'#9bd3a8'}
};
function rr(g,x,y,w,h,r){g.beginPath();if(g.roundRect)g.roundRect(x,y,w,h,r);else g.rect(x,y,w,h);}
function weaveBackdrop(g,w,h,band,L,night){
 const sky=g.createLinearGradient(0,0,0,band);sky.addColorStop(0,L.sky[0]);sky.addColorStop(1,L.sky[1]);g.fillStyle=sky;g.fillRect(0,0,w,band);
 if(night){g.fillStyle='#f3edc8';g.beginPath();g.arc(w-38,band*.32,10,0,TAU);g.fill();g.fillStyle=L.sky[0];g.beginPath();g.arc(w-33,band*.28,9,0,TAU);g.fill();}
 // the river spilled over the meadow: a band of water with shallows, then the meadow under the mat
 g.fillStyle=L.meadow;g.fillRect(0,band*.55,w,h);
 g.fillStyle=L.water;g.beginPath();g.moveTo(0,band*.62);for(let x=0;x<=w;x+=24)g.lineTo(x,band*.62+Math.sin(x*.03)*3);g.lineTo(w,band*.9);for(let x=w;x>=0;x-=24)g.lineTo(x,band*.9+Math.sin(x*.05+1)*3);g.closePath();g.fill();
 g.strokeStyle=L.waterLight;g.lineWidth=1.5;for(let i=0;i<5;i++){const x=(i*97+30)%Math.max(60,w-40);g.beginPath();g.moveTo(x,band*.74);g.lineTo(x+18,band*.74);g.stroke();}
 // reeds and woad tufts along the bank
 for(let i=0,n=Math.ceil(w/26);i<n;i++){
  const x=i*26+((i*37)%11),y=band*.6,hh=12+(i*53)%10;
  g.strokeStyle=L.reed;g.lineWidth=2;g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(x+2,y-hh*.6,x+4,y-hh);g.stroke();
  if(i%3===0){g.fillStyle=L.woad;for(let k=0;k<3;k++){g.beginPath();g.arc(x+4+k*3-3,y-hh-2+(k%2)*2,2,0,TAU);g.fill();}}
 }
 g.fillStyle=L.meadowDark;for(let i=0;i<40;i++){const n=Math.sin(i*127.1+5)*43758.5453,m=Math.sin(i*269.5+9)*43758.5453;g.fillRect((n-Math.floor(n))*w,band+(m-Math.floor(m))*Math.max(20,h-band),2,4);}
}
function drawRod(g,s,L,end,matchedEnd,contrast){
 // one rod from the centre to the top edge (the caller rotates); a binding where it meets the neighbour, a frayed tip when it does not
 const half=s/2,wd=Math.max(5,s*.2);
 g.lineCap='round';
 g.strokeStyle=L.rodDark;g.lineWidth=wd+(contrast?3:2);g.beginPath();g.moveTo(0,0);g.lineTo(0,-half+ (matchedEnd?0:wd*.4));g.stroke();
 g.strokeStyle=L.rod;g.lineWidth=wd;g.beginPath();g.moveTo(0,0);g.lineTo(0,-half+(matchedEnd?0:wd*.4));g.stroke();
 g.strokeStyle=L.rodLight;g.lineWidth=Math.max(1.2,wd*.22);g.beginPath();g.moveTo(-wd*.18,-wd*.2);g.lineTo(-wd*.18,-half+wd*.6);g.stroke();
 g.strokeStyle=L.rodDark;g.lineWidth=1.2;for(let k=1;k<4;k++){const y=-half*k/4;g.beginPath();g.moveTo(-wd/2,y+wd*.25);g.lineTo(wd/2,y-wd*.25);g.stroke();}
 if(matchedEnd){g.fillStyle=L.knot;g.fillRect(-wd*.62,-half,wd*1.24,Math.max(2,wd*.32));}
 else{g.strokeStyle=L.fray;g.lineWidth=1.6;const y=-half+wd*.4;for(const a of [-.5,0,.5]){g.beginPath();g.moveTo(0,y);g.lineTo(Math.sin(a)*wd*.9,y-Math.cos(a)*wd*.9);g.stroke();}}
 if(end){                                         // the loose end of a rod: a tuft of woad, four small yellow flowers
  for(let k=0;k<4;k++){const a=k*Math.PI/2+Math.PI/4;g.fillStyle=L.woad;g.beginPath();g.arc(Math.cos(a)*wd*.45,Math.sin(a)*wd*.45,wd*.42,0,TAU);g.fill();g.strokeStyle=L.rodDark;g.lineWidth=.8;g.stroke();}
  g.fillStyle=L.knot;g.beginPath();g.arc(0,0,wd*.22,0,TAU);g.fill();
 }
}
export function drawWeaveScene(g,w,h,s){
 const L=WEAVE_LOOK[s.night?'night':'day'],{cs,x:gx,y:gy,band}=s.grid,W=s.plan.w,H=s.plan.h;
 weaveBackdrop(g,w,h,band,L,s.night);
 // the mat under the tiles
 g.fillStyle='#41623530';rr(g,gx-8,gy-4,cs*W+16,cs*H+16,14);g.fill();
 g.fillStyle=L.mat;rr(g,gx-8,gy-8,cs*W+16,cs*H+16,14);g.fill();g.strokeStyle=L.matDark;g.lineWidth=s.contrast?3:2;g.stroke();
 const glow=s.woven?Math.min(1,(s.now-s.wovenAt)/500):0;
 for(let cell=0;cell<W*H;cell++){
  const cx=gx+(cell%W)*cs+cs/2,cy=gy+Math.floor(cell/W)*cs+cs/2,m=s.masks[cell];
  g.fillStyle=glow?L.good:L.tile;rr(g,cx-cs/2+3,cy-cs/2+3,cs-6,cs-6,10);g.fill();
  g.strokeStyle=s.contrast?'#4b5747':L.tileEdge;g.lineWidth=s.contrast?2:1.2;g.stroke();
  // straw weave hatch on the tile
  g.strokeStyle=L.tileEdge;g.lineWidth=1;g.globalAlpha=.55;for(let k=-2;k<=2;k++){g.beginPath();g.moveTo(cx-cs*.36,cy+k*cs*.15);g.lineTo(cx+cs*.36,cy+k*cs*.15);g.stroke();}g.globalAlpha=1;
  const since=s.spin.get(cell),p=since===undefined||s.calm?1:Math.min(1,(s.now-since)/140),ang=-(1-p)*(1-p)*Math.PI/2;
  g.save();g.translate(cx,cy);g.rotate(ang);
  const count=(m&1)+((m>>1)&1)+((m>>2)&1)+((m>>3)&1);
  DIRS.forEach(([bit,dx,dy,back],i)=>{
   if(!(m&bit))return;
   const nx=cell%W+dx,ny=Math.floor(cell/W)+dy,ok=p>=1&&nx>=0&&nx<W&&ny>=0&&ny<H&&(s.masks[ny*W+nx]&back);
   g.save();g.rotate(i*Math.PI/2);drawRod(g,cs,L,count===1,!!ok,s.contrast);g.restore();
  });
  if(count>1){g.fillStyle=L.knot;g.beginPath();g.arc(0,0,Math.max(3,cs*.11),0,TAU);g.fill();}
  g.restore();
  if(s.focus&&cell===s.cursor){g.strokeStyle=L.ring;g.lineWidth=3;rr(g,cx-cs/2+2,cy-cs/2+2,cs-4,cs-4,11);g.stroke();}
 }
 if(glow){g.globalAlpha=glow*.9;g.fillStyle=s.night?'#fff3c4':'#ffffff';g.font='700 18px system-ui,sans-serif';g.textAlign='center';g.fillText('Корзина сплетена!',w/2,gy+cs*H+30>h-6?gy-14:gy+cs*H+30);g.globalAlpha=1;}
}

const ROOT_LOOK={
 day:{sky:['#e9e3c8','#f3ecd4'],grass:'#b9b77a',grassDark:'#9a9a5e',kurgan:'#c9c08c',soil:['#b98d63','#8e6444'],soilLine:'#a47a54',pebble:'#d4b48c',
  clay:'#8a5c40',clayLine:'#6f4630',stone:'#a8978a',ghost:'#f0c4ae',ghostEdge:'#8e5a46',root:'#c2412f',rootLight:'#e46a4c',rootDark:'#8a2a20',lost:'#7d6a5c',leaf:'#6f8a45',flower:'#e9d25a',ring:'#ffffff',warn:'#ffcf3d',bad:'#ff6b4a'},
 night:{sky:['#1d2c44','#33475e'],grass:'#4f5a3c',grassDark:'#3e482f',kurgan:'#47503d',soil:['#5a4535','#3e2f25'],soilLine:'#4d3a2c',pebble:'#6d5845',
  clay:'#33241b',clayLine:'#271a12',stone:'#6e6256',ghost:'#d39a86',ghostEdge:'#1f140e',root:'#e0563f',rootLight:'#ff8a66',rootDark:'#9e3426',lost:'#6a5e55',leaf:'#7f9a55',flower:'#c9b44a',ring:'#fff3c4',warn:'#ffcf3d',bad:'#ff7d5c'}
};
const hash=(i,k)=>{const n=Math.sin(i*127.1+k*311.7)*43758.5453;return n-Math.floor(n);};   // scattered, not on a lattice
function rootPath(g,beads,f,from,to){const a=beads[from],b=beads[to];g.beginPath();g.moveTo(f.x+a.x*f.k,f.y+a.y*f.k);g.lineTo(f.x+b.x*f.k,f.y+b.y*f.k);}
export function drawRootScene(g,w,h,s){
 const L=ROOT_LOOK[s.night?'night':'day'],f=s.field,plan=s.plan,beads=plan.beads,surf=f.y+110*f.k;
 // sky with the far kurgan, the steppe surface, then the soil to the bottom of the canvas (letterbox filled the same way)
 const sky=g.createLinearGradient(0,0,0,surf);sky.addColorStop(0,L.sky[0]);sky.addColorStop(1,L.sky[1]);g.fillStyle=sky;g.fillRect(0,0,w,surf);
 if(s.night){g.fillStyle='#f3edc8';g.beginPath();g.arc(w*.82,surf*.35,8,0,TAU);g.fill();}
 g.fillStyle=L.kurgan;g.beginPath();g.ellipse(w*.72,surf+2,Math.max(60,w*.22),Math.max(18,surf*.45),0,Math.PI,TAU);g.fill();
 const soil=g.createLinearGradient(0,surf,0,h);soil.addColorStop(0,L.soil[0]);soil.addColorStop(1,L.soil[1]);g.fillStyle=soil;g.fillRect(0,surf,w,h-surf);
 g.strokeStyle=L.soilLine;g.lineWidth=1.5;for(let i=1;i<6;i++){const y=surf+(h-surf)*i/6;g.beginPath();g.moveTo(0,y);for(let x=0;x<=w;x+=30)g.lineTo(x,y+Math.sin(x*.04+i)*3);g.stroke();}
 g.fillStyle=L.pebble;for(let i=0;i<46;i++){const x=hash(i,1)*w,y=surf+12+hash(i,2)*Math.max(30,h-surf-16);g.beginPath();g.ellipse(x,y,2.4,1.6,hash(i,3)*3,0,TAU);g.fill();}
 g.fillStyle=L.grass;g.fillRect(0,surf-4,w,7);
 g.strokeStyle=L.grassDark;g.lineWidth=1.4;for(let x=4;x<w;x+=7){const hh=6+((x*13)%9);g.beginPath();g.moveTo(x,surf);g.quadraticCurveTo(x+3,surf-hh*.6,x+5,surf-hh);g.stroke();}   // feather grass
 // hard soil: an uneven clay patch (a few overlapping lumps inside the rule's circle) with stones
 for(const z of plan.hard){
  const x=f.x+z.x*f.k,y=f.y+z.y*f.k,r=z.r*f.k,lumps=[[0,0,.78,.7,0]];
  for(let i=0;i<5;i++){const a=i*1.26+(z.x%7)*.3,d=r*.38;lumps.push([Math.cos(a)*d,Math.sin(a)*d*.9,.55+((z.y+i*13)%5)*.05,.48+((z.x+i*7)%4)*.05,a]);}
  const blob=()=>{g.beginPath();for(const [dx,dy,rx,ry,a] of lumps){g.moveTo(x+dx+rx*r,y+dy);g.ellipse(x+dx,y+dy,rx*r,ry*r,a,0,TAU);}};
  g.fillStyle=L.clayLine;g.globalAlpha=s.contrast?1:.6;g.save();g.translate(0,2);blob();g.fill();g.restore();
  g.fillStyle=L.clay;g.globalAlpha=s.contrast?1:.82;blob();g.fill();g.globalAlpha=1;
  if(s.contrast){g.strokeStyle='#1f1508';g.lineWidth=2;g.setLineDash([5,4]);g.beginPath();g.arc(x,y,r,0,TAU);g.stroke();g.setLineDash([]);}
  g.strokeStyle=L.clayLine;g.lineWidth=1.2;for(let i=0;i<4;i++){const a=i*1.7+z.y*.01,d=r*.5;g.beginPath();g.moveTo(x+Math.cos(a)*d-6,y+Math.sin(a)*d);g.lineTo(x+Math.cos(a)*d+6,y+Math.sin(a)*d+2);g.stroke();}
  g.fillStyle=L.stone;for(let i=0;i<6;i++){const a=i*1.1+z.x*.01,d=r*(.25+(i%3)*.2);g.beginPath();g.ellipse(x+Math.cos(a)*d,y+Math.sin(a)*d,3.6,2.4,a,0,TAU);g.fill();}
 }
 // the root: ghost where it is still in the ground, red where it came out, grey where it tore
 const got=s.st.got,lost=s.st.lost,wd=Math.max(3,9*f.k),seg=(i,col,lw)=>{rootPath(g,beads,f,beads[i].p,i);g.strokeStyle=col;g.lineWidth=lw;g.lineCap='round';g.stroke();};
 const inGround=i=>!got.has(i)&&!lost.has(i),depth=i=>wd*(1-Math.min(.5,(beads[i].y-150)/2400));
 g.globalAlpha=s.contrast?.9:.55;for(let i=1;i<beads.length;i++)if(inGround(i))seg(i,L.ghostEdge,depth(i)*.8+3);g.globalAlpha=1;
 for(let i=1;i<beads.length;i++)if(inGround(i))seg(i,L.ghost,depth(i)*.8);
 g.setLineDash([4,5]);for(let i=1;i<beads.length;i++)if(lost.has(i))seg(i,L.lost,wd*.6);g.setLineDash([]);
 for(let i=1;i<beads.length;i++)if(got.has(i))seg(i,L.rootDark,depth(i)+3);
 for(let i=1;i<beads.length;i++)if(got.has(i))seg(i,L.root,depth(i));
 for(let i=1;i<beads.length;i++)if(got.has(i)){const a=beads[beads[i].p],b=beads[i];g.strokeStyle=L.rootLight;g.lineWidth=Math.max(1,wd*.22);g.beginPath();g.moveTo(f.x+a.x*f.k-1,f.y+a.y*f.k-1);g.lineTo(f.x+b.x*f.k-1,f.y+b.y*f.k-1);g.stroke();}
 for(const k of s.st.torn){const b=beads[k];const x=f.x+b.x*f.k,y=f.y+b.y*f.k;g.strokeStyle=L.bad;g.lineWidth=2;g.beginPath();g.moveTo(x-5,y-5);g.lineTo(x+5,y+5);g.moveTo(x+5,y-5);g.lineTo(x-5,y+5);g.stroke();}
 // open beads: small rings show where the finger can go next
 if(s.started)for(const k of openBeads(beads,s.st)){const b=beads[k];g.strokeStyle=L.rootLight;g.lineWidth=1.5;g.globalAlpha=.8;g.beginPath();g.arc(f.x+b.x*f.k,f.y+b.y*f.k,Math.max(4,wd*.7),0,TAU);g.stroke();g.globalAlpha=1;}
 // the madder plant on top: whorls of leaves and small yellow flowers above the stem
 const st0=beads[0],px=f.x+st0.x*f.k,py=f.y+st0.y*f.k;
 g.strokeStyle=L.leaf;g.lineWidth=2.4;g.beginPath();g.moveTo(px,py);g.lineTo(px,surf-30);g.stroke();
 for(let k=0;k<3;k++){const y=surf-6-k*10;for(const sgn of [-1,1]){g.fillStyle=L.leaf;g.beginPath();g.ellipse(px+sgn*7,y,7,2.6,sgn*.35,0,TAU);g.fill();}}
 g.fillStyle=L.flower;for(let k=0;k<5;k++){g.beginPath();g.arc(px-6+k*3,surf-32-(k%2)*3,2.2,0,TAU);g.fill();}
 g.fillStyle=got.size>1?L.root:L.ghost;g.beginPath();g.arc(px,py,Math.max(5,wd*.8),0,TAU);g.fill();
 // a tear flash and the finger with its strain ring
 if(s.flash&&!s.calm){const k=Math.min(1,(s.now-s.flash.at)/500);if(k<1){g.globalAlpha=1-k;g.strokeStyle=L.bad;g.lineWidth=3;g.beginPath();g.arc(f.x+s.flash.x*f.k,f.y+s.flash.y*f.k,8+k*22,0,TAU);g.stroke();g.globalAlpha=1;}}
 if(s.finger&&s.live){
  const x=f.x+s.finger.x*f.k,y=f.y+s.finger.y*f.k,k=Math.min(1,s.strain);
  g.strokeStyle='#00000040';g.lineWidth=6;g.beginPath();g.arc(x,y,16,0,TAU);g.stroke();
  g.strokeStyle=k>.85?L.bad:k>.6?L.warn:L.ring;g.lineWidth=4;g.beginPath();g.arc(x,y,16,-Math.PI/2,-Math.PI/2+TAU*Math.max(.04,k));g.stroke();
 }
}
