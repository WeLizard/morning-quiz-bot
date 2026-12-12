/* Games of the far lands' work routes: «Плетёнка» (weave, «Отмели с вайдой»), «Корень марены» (root, «Склон кургана») and the
 * joint «Вьюк на двоих» (pack, «Шафрановая стоянка»: two neighbours take turns, see openPackGame), «Раскол», «Сеть у косяка» and
 * «Перегон» (herd, «Горное пастбище»: a live sim of the herd, the replay steps it the same way), «Шишкобой» (cones, «Кедровник»:
 * a live sim of the swaying cedar and the cones in flight, stepped the same way) and «Звёздная карта» (stars, «Купол»: the pen
 * joins the stars of a folk figure on a turning sky; the replay works on star ids).
 * Rules: docs/tasks/FARM_DYEWORKS_AND_ENDGAME.md §4а.2–§4а.8; server: qw_farm/land_games.py.
 *
 * The first half is a 1:1 port of the pure rules (integers only; the server ships the plan in trip.game.plan). The client runs the
 * same steps live, so what the player sees is what the server will count. tests/js/farm_land_games.test.cjs runs the pure part in a
 * bare vm context against tests/fixtures/farm_trip_games/land.json. The second half is the overlay and the farm-style canvas scenes.
 */
export const WEAVE={v:1,w:4,h:4,tap_gap:80,max_taps:200,limit_ms:90000,min_par:8,extra_pen:20,solved_floor:500,partial_max:400};
export const ROOT={v:1,w:1000,h:1400,step:44,reach:44,stray:110,window_ms:100,soft:1500,hard:700,limit_ms:45000,sample_gap:15,
 max_strokes:20,max_points:2500,margin:200,tear_loss:4};
export const PACK={v:1,cols:2,tiers:3,pairs:6,spares:2,tilt_span:12,even:600,low:250,low_pen:25,safe:150,crack_pen:75,
 kinds:['saffron','dishes','silk','carpet','spice','oil','pot'],weight:[1,2,2,3,3,4,5],fragile:[0,1,0,0,0,1,0]};
export const SPLIT={v:1,w:5,h:6,max_dim:3,block_min:2,block_max:9,waste_max:2,leaves_min:6,leaves_max:8,blocks_min:5,
 cut_gap:150,limit_ms:60000,max_cuts:24,vein_cost:1,plain_cost:2};
export const SHOAL={v:1,size:1000,runs:5,speed_min:180,speed_max:300,angle_max:35,turn_min:1600,turn_max:3000,bend_min:35,
 bend_max:70,y_min:200,y_max:800,x_in:30,stay_ms:4000,run_max:8000,first_ms:300,ripple_ms:500,dive_ms:1000,
 flight_ms:900,haul_ms:1200,radius:110,full:60,zero:170,limit_ms:60000,step_ms:50};
export const HERD={v:1,size:1000,yaks:7,fences:[290,480,670,840],gap:220,gap_min:180,gap_max:820,shift:300,start_y:[90,190],
 fx:16,step_ms:50,limit_ms:60000,yak_r:30,fear:240,flee:40,coh:5,coh_far:70,whistle_coh:26,whistle_ms:1500,
 whistle_gap:5000,sep:36,wander:9,wander_ms:1000,downhill:1,damp:[7,8],yak_max:11,dog_max:24,stubborn:[3,5],
 stubborn_ms:[1500,3000],fence_pad:24,dog0:[500,20]};
export const CONES={v:1,w:1000,h:1400,fx:16,step_ms:50,limit_ms:45000,crown:45,cool_ms:1200,ext0:600,half:[650,1000],
 amp:[60,110],perfect:80,good:150,give:[3,1,0],rim:1270,ground:1340,half_w:70,box_speed:30,box0:500,box_x:[60,940],
 y0:[[600,640],[480,520],[360,400]],vy:[[-12,12],[-82,-60],[-154,-130]],vx:[18,90],back:25,g:28,branch:25,branch_vx:[0,40],
 branch_vy:30,hits_max:40,jit:50};
export const STARS={v:1,sky:440,pole:80,gap:66,fill:26,rounds:3,scale:[90,110],move:[50,70],mirror_min:30,limit_ms:60000,
 spin:15,tap_gap:150,swap_ms:600,blot:60,reach:60,max_taps:400};
export const LAND={weave:WEAVE,root:ROOT,split:SPLIT,shoal:SHOAL,herd:HERD,cones:CONES,stars:STARS,pack:PACK,bonus:600};
export const LAND_KINDS=['weave','root','split','shoal','herd','cones','stars','pack'];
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
/* ---- «Вьюк на двоих» (pack): the joint load; moves [bundle, col], even moves the inviter's (left, side 0) */
const PR=rules=>LR(rules).pack||PACK;
const packW=(P,k)=>P.weight[P.kinds.indexOf(k)],packFragile=(P,k)=>!!P.fragile[P.kinds.indexOf(k)];
export const packMoves=(rules=LAND)=>2*PR(rules).cols*PR(rules).tiers;
export function packState(plan,moves,rules=LAND){
 const P=PR(rules);
 if(!Array.isArray(moves)||moves.length>packMoves(rules))return null;
 const taken=new Set(),load=[0,1].map(()=>Array.from({length:P.cols},()=>[]));
 for(let i=0;i<moves.length;i++){
  const m=moves[i];if(!Array.isArray(m)||m.length!==2||!m.every(isInt))return null;
  const [b,col]=m;if(!(b>=0&&b<plan.pile.length&&!taken.has(b)&&col>=0&&col<P.cols))return null;
  const stack=load[i%2][col];if(stack.length>=P.tiers)return null;
  taken.add(b);stack.push(plan.pile[b]);
 }
 return {taken,load};
}
export function packTilt(load,rules=LAND){const P=PR(rules);let t=0;for(let side=0;side<2;side++)for(let col=0;col<P.cols;col++)for(const k of load[side][col])t+=(side?-1:1)*packW(P,k)*(col+1);return t;}
export function packScore(load,rules=LAND){
 const P=PR(rules),tilt=packTilt(load,rules);let inv=0,cracked=0;
 for(const side of load)for(const stack of side)for(let i=1;i<stack.length;i++){const lo=stack[i-1],up=stack[i];if(packW(P,up)>packW(P,lo)){inv++;if(packFragile(P,lo))cracked++;}}
 const even=idiv(P.even*Math.max(0,P.tilt_span-Math.abs(tilt)),P.tilt_span),low=Math.max(0,P.low-P.low_pen*inv),safe=Math.max(0,P.safe-P.crack_pen*cracked);
 return {score:even+low+safe,tilt,inv,cracked,even,low,safe};
}
export function masterMove(plan,moves,rules=LAND){
 const P=PR(rules),st=packState(plan,moves,rules),side=moves.length%2,t0=packTilt(st.load,rules);let best=null,key=null;
 const less=(a,b)=>{for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]<b[i];return false;};
 plan.pile.forEach((kind,b)=>{if(st.taken.has(b))return;for(let col=0;col<P.cols;col++){const height=st.load[side][col].length;if(height>=P.tiers)continue;
  const k=[Math.abs(t0+(col+1)*packW(P,kind)*(side?-1:1)),-packW(P,kind),height,col,b];if(!key||less(k,key)){key=k;best=[b,col];}}});
 return best;
}
export function packFinish(plan,moves,rules=LAND){
 const full=moves.map(m=>m.slice()),all=packMoves(rules);while(full.length<all)full.push(masterMove(plan,full,rules));
 const r=packScore(packState(plan,full,rules).load,rules),played=moves.length;
 return {...r,moves:full,master:all-played,load_score:r.score,score:idiv(r.score*played,all)};
}
/* ---- «Раскол» (land_games.py SPLIT): the plan comes from the server; a cut [axis, line, t] splits the piece the line crosses */
const SR=rules=>LR(rules).split||SPLIT;
export const splitUnits=plan=>{const u=new Set();for(const [a,line,lo,hi] of plan.veins)for(let t=lo;t<hi;t++)u.add(`${a}:${line}:${t}`);return u;};
export function splitCut(plan,pieces,cut,units=null,rules=LAND){
 const [axis,line,t]=cut,S=SR(rules);
 for(let i=0;i<pieces.length;i++){
  const [x,y,w,h]=pieces[i];let span;
  if(axis===0&&x<line&&line<x+w&&y<=t&&t<y+h){pieces.splice(i,1,[x,y,line-x,h],[line,y,x+w-line,h]);span=[y,y+h];}
  else if(axis===1&&y<line&&line<y+h&&x<=t&&t<x+w){pieces.splice(i,1,[x,y,w,line-y],[x,line,w,y+h-line]);span=[x,x+w];}
  else continue;
  const u=units||splitUnits(plan);for(let k=span[0];k<span[1];k++)if(!u.has(`${axis}:${line}:${k}`))return S.plain_cost;
  return S.vein_cost;
 }
 return null;
}
// What a cut would cost now (without making it): null when the line crosses no piece.
export function splitCost(plan,pieces,cut,units=null,rules=LAND){return splitCut(plan,pieces.map(p=>p.slice()),cut,units,rules);}
export function splitScore(plan,pieces){
 const left=plan.order.map(o=>o.join('x')),taken=plan.order.map(()=>false),flags=[];let area=0;
 for(const [x,y,w,h] of pieces){
  const size=[Math.min(w,h),Math.max(w,h)].join('x'),flaw=plan.flaws.some(([fx,fy])=>x<=fx&&fx<x+w&&y<=fy&&fy<y+h);
  const k=flaw?-1:left.findIndex((o,i)=>!taken[i]&&o===size);
  if(k>=0){taken[k]=true;area+=w*h;}
  flags.push(k>=0?1:0);
 }
 const total=plan.order.reduce((a,[p,q])=>a+p*q,0);
 return {score:idiv(1000*area,total),blocks:flags.reduce((a,b)=>a+b,0),flags,taken};
}
export function splitResult(plan,log,rules=LAND){
 const S=SR(rules);
 if(!log||typeof log!=='object'||Array.isArray(log)||Object.keys(log).sort().join()!=='cuts,v'||log.v!==S.v)return null;
 const cuts=log.cuts;if(!Array.isArray(cuts)||cuts.length>S.max_cuts)return null;
 const pieces=[[0,0,plan.w,plan.h]],units=splitUnits(plan);let prev=-S.cut_gap,spent=0,end=0;
 for(const c of cuts){
  if(!Array.isArray(c)||c.length!==4||!c.every(isInt))return null;
  const [ms,axis,line,t]=c;
  if(!(prev+S.cut_gap<=ms&&ms<=S.limit_ms&&(axis===0||axis===1)))return null;
  const cost=splitCut(plan,pieces,[axis,line,t],units,rules);
  if(cost===null||spent+cost>plan.wedges)return null;
  prev=ms;spent+=cost;end=ms;
 }
 const r=splitScore(plan,pieces);
 return {score:r.score,end,cuts:cuts.length,wedges:spent,blocks:r.blocks,pieces,flags:r.flags};
}
/* ---- «Сеть у косяка» (land_games.py SHOAL): the shoal swims straight, half the runs turn once; the net lands flight_ms later */
const HR=rules=>LR(rules).shoal||SHOAL;
const fdiv=(a,b)=>Math.floor(a/b);                 // Python's // (the velocities may be negative)
export function shoalAt(run,t){
 if(!run.turn||t<=run.turn)return [run.x0+fdiv(run.vx*t,1000),run.y0+fdiv(run.vy*t,1000)];
 const tx=run.x0+fdiv(run.vx*run.turn,1000),ty=run.y0+fdiv(run.vy*run.turn,1000);
 return [tx+fdiv(run.vx2*(t-run.turn),1000),ty+fdiv(run.vy2*(t-run.turn),1000)];
}
export function shoalCatch(run,t,x,y,rules=LAND){
 const S=HR(rules),[sx,sy]=shoalAt(run,t),d=Math.floor(Math.sqrt((sx-x)**2+(sy-y)**2));
 return d<=S.full?1000:d>=S.zero?0:fdiv(1000*(S.zero-d),S.zero-S.full);
}
export function shoalResult(plan,log,rules=LAND){
 const S=HR(rules);
 if(!log||typeof log!=='object'||Array.isArray(log)||Object.keys(log).sort().join()!=='throws,v'||log.v!==S.v)return null;
 const throws=log.throws,runs=plan.runs;if(!Array.isArray(throws)||throws.length>runs.length)return null;
 const catches=runs.map(()=>0),starts=[];let k=0,start=0,end=0;
 for(const th of throws){
  if(!Array.isArray(th)||th.length!==3||!th.every(isInt))return null;
  const [ms,x,y]=th;if(!(0<=x&&x<=S.size&&0<=y&&y<=S.size&&ms<=S.limit_ms))return null;
  while(k<runs.length&&ms>start+runs[k].end){starts.push(start);start+=runs[k].end+S.haul_ms;k++;}
  if(k>=runs.length||ms<start+S.first_ms)return null;
  starts.push(start);catches[k]=shoalCatch(runs[k],ms-start+S.flight_ms,x,y,rules);end=ms+S.flight_ms;start=end+S.haul_ms;k++;
 }
 const weight=runs.reduce((a,r)=>a+r.w,0),score=fdiv(runs.reduce((a,r,i)=>a+r.w*catches[i],0),weight);
 return {score,end,throws:throws.length,caught:catches.filter(c=>c).length,catches,starts};
}
/* ---- «Перегон» (land_games.py HERD): the dog runs to the finger, the yaks flee it, keep to the herd and pass the walls at the gates */
const GR=rules=>LR(rules).herd||HERD;
const isq=n=>n>0?Math.floor(Math.sqrt(n)):0;
export function herdStart(plan,rules=LAND){
 const H=GR(rules),F=H.fx;
 return {t:0,p:plan.yaks.map(([x,y])=>[x*F,y*F]),v:plan.yaks.map(()=>[0,0]),pen:plan.yaks.map(()=>false),dog:[H.dog0[0]*F,H.dog0[1]*F],target:null,whistle:null};
}
export function herdStage(st,i,rules=LAND){const H=GR(rules);if(st.pen[i])return H.fences.length;let n=0;for(let k=0;k<H.fences.length-1;k++)if(st.p[i][1]>H.fences[k]*H.fx)n++;return n;}
export function herdScore(st,rules=LAND){let s=0;for(let i=0;i<st.p.length;i++)s+=herdStage(st,i,rules);return fdiv(1000*s,st.p.length*GR(rules).fences.length);}
export const herdStubborn=(plan,i,t)=>plan.stubborn[i].some(([a,b])=>a<=t&&t<b);
export const herdWhistleOk=(st,rules=LAND)=>st.whistle===null||st.t-st.whistle>=GR(rules).whistle_gap;
export const herdPenned=st=>st.pen.filter(Boolean).length;
export function herdStep(plan,st,rules=LAND){
 const H=GR(rules),F=H.fx;
 if(st.target){const tx=st.target[0]*F,ty=st.target[1]*F,dx=tx-st.dog[0],dy=ty-st.dog[1],d=isq(dx*dx+dy*dy),m=H.dog_max*F;
  st.dog=d<=m?[tx,ty]:[st.dog[0]+fdiv(dx*m,d),st.dog[1]+fdiv(dy*m,d)];}
 const t=st.t,free=[];st.pen.forEach((q,i)=>{if(!q)free.push(i);});
 if(free.length){
  const p=st.p,v=st.v;let cx=0,cy=0;for(const i of free){cx+=p[i][0];cy+=p[i][1];}cx=fdiv(cx,free.length);cy=fdiv(cy,free.length);
  const whistling=st.whistle!==null&&t-st.whistle<H.whistle_ms,R=H.fear*F,S2=2*H.yak_r*F,far=H.coh_far*F,wk=fdiv(t,H.wander_ms),last=H.fences.length-1;
  for(const i of free){
   const [px,py]=p[i];let ax=0,ay=H.downhill;
   const dx=px-st.dog[0],dy=py-st.dog[1],d=isq(dx*dx+dy*dy),near=d<R;
   if(near&&d>0){const f=fdiv(fdiv((R-d)*H.flee,R),herdStubborn(plan,i,t)?3:1);ax+=fdiv(dx*f,d);ay+=fdiv(dy*f,d);}
   const gx=cx-px,gy=cy-py,dc=isq(gx*gx+gy*gy);
   if((dc>far||whistling)&&dc>0){const k=whistling?H.whistle_coh:H.coh;ax+=fdiv(gx*k,dc);ay+=fdiv(gy*k,dc);}
   for(const j of free){if(j===i)continue;let sx=px-p[j][0],sy=py-p[j][1],s=isq(sx*sx+sy*sy);
    if(s<S2){if(s===0){sx=i>j?1:-1;sy=0;s=1;}const f=fdiv((S2-s)*H.sep,S2);ax+=fdiv(sx*f,s);ay+=fdiv(sy*f,s);}}
   if(!near&&!whistling){const w=plan.wander[i][wk];ax+=fdiv(w[0]*H.wander,64);ay+=fdiv(w[1]*H.wander,64);}
   let vx=fdiv((v[i][0]+ax)*H.damp[0],H.damp[1]),vy=fdiv((v[i][1]+ay)*H.damp[0],H.damp[1]);
   const sp=isq(vx*vx+vy*vy),m=H.yak_max*F;if(sp>m){vx=fdiv(vx*m,sp);vy=fdiv(vy*m,sp);}
   const lo=H.yak_r*F,hi=(H.size-H.yak_r)*F;let nx=Math.max(lo,Math.min(hi,px+vx)),ny=Math.max(lo,Math.min(hi,py+vy));
   H.fences.forEach((fy,k)=>{
    const Y=fy*F,pad=H.fence_pad*F,gl=(plan.gaps[k]-fdiv(H.gap,2)+H.yak_r)*F,gr=(plan.gaps[k]+fdiv(H.gap,2)-H.yak_r)*F,inside=gl<=nx&&nx<=gr;
    if(py<=Y&&Y<ny&&!inside){ny=Math.min(ny,Y-pad);vy=0;}
    else if(py>=Y&&Y>ny&&!inside){ny=Math.max(ny,Y+pad);vy=0;}
    else if(!inside&&Math.abs(ny-Y)<pad)ny=py<Y?Y-pad:Y+pad;
    if(k===last&&py<=Y&&Y<ny&&inside)st.pen[i]=true;
   });
   p[i]=[nx,ny];v[i]=[vx,vy];
  }
 }
 st.t=t+H.step_ms;
}
export function herdResult(plan,log,rules=LAND){
 const H=GR(rules);
 if(!log||typeof log!=='object'||Array.isArray(log)||Object.keys(log).sort().join()!=='end,moves,v,whistles'||log.v!==H.v)return null;
 const {moves,whistles,end}=log;
 if(!Array.isArray(moves)||!Array.isArray(whistles)||!isInt(end)||end<0||end>H.limit_ms||end%H.step_ms)return null;
 let prev=-1;
 for(const mv of moves){if(!Array.isArray(mv)||mv.length!==3||!mv.every(isInt))return null;const [ms,x,y]=mv;
  if(!(prev<ms&&ms<=end&&ms%H.step_ms===0&&0<=x&&x<=H.size&&0<=y&&y<=H.size))return null;prev=ms;}
 prev=null;
 for(const ms of whistles){if(!isInt(ms)||ms<0||ms>end||ms%H.step_ms||(prev!==null&&ms-prev<H.whistle_gap))return null;prev=ms;}
 const st=herdStart(plan,rules);let mi=0,wi=0;
 while(st.t<end&&!st.pen.every(Boolean)){
  if(mi<moves.length&&moves[mi][0]===st.t){st.target=moves[mi].slice(1);mi++;}
  if(wi<whistles.length&&whistles[wi]===st.t){st.whistle=st.t;wi++;}
  herdStep(plan,st,rules);
 }
 if(mi<moves.length||wi<whistles.length)return null;
 return {score:herdScore(st,rules),end:st.t,penned:herdPenned(st),moves:moves.length,whistles:whistles.length};
}
/* ---- «Шишкобой» (land_games.py CONES): the колот strikes in time with the sway, the cones fly along arcs, the box catches them */
const GC=rules=>LR(rules).cones||CONES;
export function conesStart(plan,rules=LAND){const C=GC(rules);
 return {t:0,box:C.box0*C.fx,target:C.box0,left:C.crown,air:[],ground:[],caught:0,branches:0,last_hit:null,hits:0,perfect:0};}
export function conesBeat(plan,t,rules=LAND){const C=GC(rules);let best=plan.ext[0];
 for(const e of plan.ext)if(Math.abs(e[0]-t)<Math.abs(best[0]-t))best=e;
 const d=Math.abs(best[0]-t);return [best,d<=C.perfect?0:d<=C.good?1:2];}
export const conesReady=(st,rules=LAND)=>st.last_hit===null||st.t-st.last_hit>=GC(rules).cool_ms;
export function conesHit(plan,st,rules=LAND){
 const C=GC(rules),F=C.fx,[[,side,amp],grade]=conesBeat(plan,st.t,rules),n=Math.min(C.give[grade],st.left),h=plan.hits[st.hits];
 st.hits++;st.last_hit=st.t;if(grade===0)st.perfect++;
 const x0=(500+side*amp)*F;
 for(const [jx,y0,vx,vy] of h.cones.slice(0,n))st.air.push([x0+jx*F,y0*F,vx*side,vy,0]);
 st.left-=n;
 if(n&&h.branch){const [jx,y0,vx,vy]=h.branch;st.air.push([x0+jx*F,y0*F,vx*side,vy,1]);}
 return [grade,n];
}
export function conesStep(plan,st,rules=LAND){
 const C=GC(rules),F=C.fx,d=st.target*F-st.box,m=C.box_speed*F;st.box+=Math.max(-m,Math.min(m,d));
 const keep=[],rim=C.rim*F,ground=C.ground*F;
 for(const [x0,y,vx,vy0,br] of st.air){const vy=vy0+C.g,x=x0+vx,ny=y+vy;
  if(y<rim&&rim<=ny&&Math.abs(x-st.box)<=C.half_w*F){if(br){st.branches++;st.caught=Math.max(0,st.caught-1);}else st.caught++;continue;}
  if(ny>=ground){st.ground.push([fdiv(x,F),br]);continue;}
  keep.push([x,ny,vx,vy,br]);}
 st.air=keep;st.t+=C.step_ms;
}
export const conesOver=(st,rules=LAND)=>st.t>=GC(rules).limit_ms||(st.left===0&&!st.air.length);
export const conesScore=(st,rules=LAND)=>fdiv(1000*st.caught,GC(rules).crown);
export function conesResult(plan,log,rules=LAND){
 const C=GC(rules);
 if(!log||typeof log!=='object'||Array.isArray(log)||Object.keys(log).sort().join()!=='end,hits,moves,v'||log.v!==C.v)return null;
 const {hits,moves,end}=log;
 if(!Array.isArray(hits)||!Array.isArray(moves)||!isInt(end)||end<0||end>C.limit_ms||end%C.step_ms||hits.length>C.hits_max)return null;
 let prev=null;
 for(const ms of hits){if(!isInt(ms)||ms<0||ms>=end||ms%C.step_ms||(prev!==null&&ms-prev<C.cool_ms))return null;prev=ms;}
 prev=-1;
 for(const mv of moves){if(!Array.isArray(mv)||mv.length!==2||!mv.every(isInt))return null;const [ms,x]=mv;
  if(!(prev<ms&&ms<end&&ms%C.step_ms===0&&C.box_x[0]<=x&&x<=C.box_x[1]))return null;prev=ms;}
 const st=conesStart(plan,rules);let hi=0,mi=0;
 while(st.t<end&&!conesOver(st,rules)){
  if(mi<moves.length&&moves[mi][0]===st.t){st.target=moves[mi][1];mi++;}
  if(hi<hits.length&&hits[hi]===st.t){conesHit(plan,st,rules);hi++;}
  conesStep(plan,st,rules);
 }
 if(hi<hits.length||mi<moves.length)return null;
 return {score:conesScore(st,rules),end:st.t,caught:st.caught,hits:hits.length,perfect:st.perfect,branches:st.branches};
}
/* ---- «Звёздная карта» (land_games.py STARS): the pen joins the stars of the figure; the sky's turn is only the look */
const GS=rules=>LR(rules).stars||STARS;
export const starsStart=()=>({found:0,pen:null,lit:[],drawn:[],lines:0,blots:0,done_at:null});
export const starsOver=(plan,st)=>st.found>=plan.rounds.length;
export function starsTap(plan,st,ms,star){
 const r=plan.rounds[st.found];
 if(st.pen===null){if(star!==r.start){st.blots++;return 'blot';}st.pen=star;st.lit=[star];return 'start';}
 for(let i=0;i<r.edges.length;i++){const [a,b]=r.edges[i];
  if(!st.drawn.includes(i)&&((a===st.pen&&b===star)||(b===st.pen&&a===star))){
   st.drawn.push(i);st.lines++;st.pen=star;if(!st.lit.includes(star))st.lit.push(star);
   if(st.drawn.length<r.edges.length)return 'line';
   st.found++;st.pen=null;st.lit=[];st.drawn=[];st.done_at=ms;return 'done';}}
 if(st.lit.includes(star)){st.pen=star;return 'move';}
 st.blots++;return 'blot';
}
export const starsTotal=plan=>plan.rounds.reduce((a,r)=>a+r.edges.length,0);
export const starsScore=(plan,st,rules=LAND)=>Math.max(0,idiv(1000*st.lines,starsTotal(plan))-GS(rules).blot*st.blots);
export function starsResult(plan,log,rules=LAND){
 const S=GS(rules);
 if(!log||typeof log!=='object'||Array.isArray(log)||Object.keys(log).sort().join()!=='end,taps,v'||log.v!==S.v)return null;
 const {taps,end}=log;
 if(!Array.isArray(taps)||!isInt(end)||end<0||end>S.limit_ms||taps.length>S.max_taps)return null;
 const st=starsStart();let prev=null;
 for(const tap of taps){
  if(!Array.isArray(tap)||tap.length!==3||!tap.every(isInt))return null;
  const [ms,rd,star]=tap;
  if(starsOver(plan,st)||rd!==st.found||!(ms>=0&&ms<=end&&star>=0&&star<plan.rounds[rd].stars.length))return null;
  if((prev!==null&&ms-prev<S.tap_gap)||(st.done_at!==null&&ms-st.done_at<S.swap_ms))return null;
  prev=ms;starsTap(plan,st,ms,star);
 }
 return {score:starsScore(plan,st,rules),end,found:st.found,lines:st.lines,total:starsTotal(plan),blots:st.blots};
}
const LAND_RESULT={weave:weaveResult,root:rootResult,split:splitResult,shoal:shoalResult,herd:herdResult,cones:conesResult,stars:starsResult,pack:(plan,log,rules)=>packState(plan,log,rules)?packFinish(plan,log,rules):null};
export const landResult=(kind,plan,log,rules=LAND)=>LAND_RESULT[kind](plan,log,rules);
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
const SPLIT_HELP='Коснись глыбы — мелом встанет линия раскола; коснись ещё раз — вобьёшь клин. По рыжей прожилке камень колется одним клином, мимо — двумя. Блоки с дефектом (тёмной каверной) стройка не берёт.';
// Texts of the games played alone, by kind.
const LAND_TEXT={
 weave:{title:'Плетёнка',aria:'Поле плетёнки 4 на 4: стрелки выбирают плитку, пробел поворачивает',help:WEAVE_HELP,act:'Сдать корзину',heading:'Плетёнка готова',
  intro:'Плету сам',time:'полторы минуты',warn:20,begin:'Тапни плитку, чтобы повернуть её.',
  rules:'Шестнадцать плиток с прутьями осоки. Поворачивай их, пока каждый прут не встретит соседний — тогда корзина сплетена. Чем меньше лишних поворотов, тем крепче корзина и больше вайды.'},
 root:{title:'Корень марены',aria:'Склон кургана с корнем марены: веди пальцем по корню',help:ROOT_HELP,act:'Хватит копать',heading:'Корень вынут',
  intro:'Копаю сам',time:'45 секунд',warn:10,begin:'Поставь палец на ботву у поверхности и веди вниз по корню.',
  rules:'Под землёй — корень марены. Веди по нему пальцем от ботвы вниз и по ответвлениям, не торопясь: резкое движение рвёт корень, в тёмной глине — вдвое легче. Целый корень — больше марены.'},
 split:{title:'Раскол',aria:'Глыба 5 на 6 клеток: стрелки выбирают линию раскола, Enter вбивает клин',help:SPLIT_HELP,act:'Сдать глыбу',heading:'Глыба расколота',
  intro:'Колю сам',time:'минута',warn:10,begin:'Коснись глыбы там, где хочешь её расколоть.',
  rules:'Стройке деревни нужны блоки по заказу — он написан мелом на доске. Раскалывай глыбу клиньями: по рыжей прожилке камень идёт ровно и берёт один клин, мимо — два. Одна прожилка ложная и портит блок, а кусок с каверной годен только в бут. Больше годных блоков — больше тёсаного камня.'}
};
const SHOAL_HELP='Под водой идёт косяк сельди: за ним расходятся круги ряби. Сеть летит почти секунду — бросай туда, где косяк будет, а не где он сейчас. Чайка ныряет туда, где косяк повернёт.';
LAND_TEXT.shoal={title:'Сеть у косяка',aria:'Море с косяком сельди: коснись воды, чтобы бросить сеть; стрелки двигают прицел, Enter бросает',help:SHOAL_HELP,
 act:'Сдать улов',heading:'Сеть выбрана',intro:'Ловлю сам',time:'до минуты',warn:10,begin:'Смотри на круги ряби: они показывают, куда идёт косяк.',
 rules:'Пять заходов косяка сельди. Круги ряби показывают, куда он плывёт, а чайка ныряет туда, где он повернёт. Сеть летит почти секунду — бросай туда, где косяк будет. Один бросок на заход: чем ближе к косяку, тем больше улов.'};
const HERD_HELP='Собака бежит за пальцем, яки уходят от неё. Заходи стаду за спину и гони его к воротам: ограды яки не перепрыгнут. Свист на полторы секунды сбивает стадо в кучу.';
LAND_TEXT.herd={title:'Перегон',aria:'Склон с яками: веди пальцем, собака бежит за ним; стрелки двигают собаку, пробел — свист',help:HERD_HELP,
 act:'Загнать',heading:'Перегон окончен',intro:'Гоню сам',time:'минута',warn:10,begin:'Веди пальцем: собака бежит за ним, а яки уходят от собаки.',
 rules:'Семь яков на склоне, внизу — загон. Собака бежит за пальцем, яки уходят от неё. Ворота в оградах стоят вразнобой: заходи стаду за спину и гони его к ним. Свист сбивает стадо в кучу. Больше яков в загоне — больше молока.'};
const CONES_HELP='Бей, когда стрелка метронома на зелёном краю: так кедр отдаёт три шишки. Шишки летят в сторону наклона кроны — короб едет за пальцем. Сухие сучки пропускай.';
LAND_TEXT.cones={title:'Шишкобой',aria:'Кедр в тайге: палец или стрелки ведут короб, пробел — удар колотом',help:CONES_HELP,
 act:'Хватит',heading:'Шишки собраны',intro:'Бью сам',time:'45 секунд',warn:10,begin:'Жми «Ударить», когда стрелка на зелёном краю, и лови шишки коробом.',
 rules:'Кедр качается из стороны в сторону. Бей колотом, когда он на краю качания: в такт падают три шишки, почти в такт — одна, мимо — только хвоя. Шишки летят туда, куда наклонена крона: веди короб пальцем и лови. Сухой сучок в коробе выбивает одну шишку. Больше шишек — больше орехов.'};
const STARS_HELP='Найди на небе созвездие из записки: оно повёрнуто иначе, чем на рисунке, а рядом стоит обманка — зеркальная или с чужой звездой. Начни с обведённой звезды и веди по линиям. Не та звезда — клякса.';
LAND_TEXT.stars={title:'Звёздная карта',aria:'Ночное небо с созвездиями: касайся звёзд по линиям записки; стрелки выбирают звезду, пробел касается',help:STARS_HELP,
 act:'Хватит',heading:'Карта перерисована',intro:'Ищу сам',time:'минута',warn:10,begin:'Найди созвездие из записки и коснись обведённой звезды.',
 rules:'В записке звездочёта три созвездия. Найди каждое на небе — оно медленно вращается — и соедини звёзды по линиям рисунка, начиная с обведённой. Рядом всегда стоит обманка: зеркальная копия или копия с чужой звездой. Касание не той звезды — клякса и минус к счёту. Больше линий без клякс — больше листов карты.'};
const blotWord=n=>n%10===1&&n%100!==11?'клякса':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'кляксы':'клякс';
const coneWord=n=>n%10===1&&n%100!==11?'шишка':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'шишки':'шишек';
const runWord=n=>n%10===1&&n%100!==11?'заходе':'заходах';
const yakWord=n=>n%10===1&&n%100!==11?'як':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'яка':'яков';
const wedgeWord=n=>n%10===1&&n%100!==11?'клин':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'клина':'клиньев';

/**
 * opts: the same as trip_game.openTripGame — {trip, route, rules (catalog.trip_games), serverNow(), itemName(id), icon(id),
 *        onFinish(log) -> Promise<boolean>, tripNow() -> trip|null, onClose()}. Returns {close(), requestClose()}.
 */
export function openLandGame(opts){
 if(opts.trip.game.kind==='pack')return openPackGame(opts);
 const trip=opts.trip,game=trip.game,kind=game.kind,plan=game.plan,rules={land:LAND,...(opts.rules||{})},lr=LR(rules),weave=kind==='weave',split=kind==='split',shoal=kind==='shoal',herd=kind==='herd',cones=kind==='cones',stars=kind==='stars';
 const R=lr[kind],TX=LAND_TEXT[kind];
 if(plan.v!==R.v)throw new Error('old land plan');
 const name=opts.itemName||(id=>id),prev=document.activeElement,inerted=[];
 let closed=false,done=false,sending=false,started=false,raf=0,confirming=false,srTimer=0,t0=0,layoutTimer=0,statusKey='';
 const title=`${TX.title}: ${opts.route?.name||''}`;
 const root=node('div',`fg-overlay tg-overlay land-game land-${kind}`);root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label',title);
 const top=node('div','fg-top'),head=node('strong','',title),timer=node('span','fg-timer'),close=btn('×','fg-close',()=>requestClose());
 close.setAttribute('aria-label','Закрыть игру');timer.title='Осталось на игру';top.append(head,timer,close);
 const stage=node('div','fg-stage'),canvas=node('canvas','fg-canvas');canvas.tabIndex=0;stage.append(canvas);
 canvas.setAttribute('aria-label',TX.aria);
 const hud=node('div','fg-hud'),forecast=node('div','fg-forecast'),stat=node('div','fg-stat'),help=node('p','fg-help',TX.help),status=node('div','fg-status');
 status.setAttribute('role','status');hud.append(forecast,stat,help,status);
 const sr=node('div','fg-sr');sr.setAttribute('role','status');sr.setAttribute('aria-live','polite');
 const controls=node('div','fg-controls tg-controls'),act=btn(TX.act,herd||cones||stars?'fg-act secondary':'fg-act secondary tg-big',()=>finish()),skip=btn('Без игры','fg-act',()=>requestClose());
 skip.title='Закрыть игру: работа продолжится как обычно, без бонуса (можно вернуться к игре, пока не вышло время)';
 const whistleBtn=herd?btn('Свистнуть','fg-act primary tg-big',()=>herdWhistle()):null;
 if(whistleBtn){whistleBtn.title='Свист на полторы секунды сбивает стадо в кучу; не чаще раза в 5 секунд';controls.append(whistleBtn);}
 const hitBtn=cones?btn('Ударить','fg-act primary tg-big',()=>conesStrike()):null;
 if(hitBtn){hitBtn.title='Удар колотом по кедру; бей, когда кедр на краю качания';controls.append(hitBtn);}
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
 const beadTotal=kind==='root'?plan.beads.length-1:0;
 /* ---- state: split */
 const pieces=[[0,0,plan.w,plan.h]],cuts=[],units=split?splitUnits(plan):null;let spent=0,sel=null,crack=null,splitOver=false;

 /* ---- state: shoal (the same clock as the replay: a run starts at ``runStart``, a thrown net lands at ``net.at``) */
 const throws=[],catches=shoal?plan.runs.map(()=>null):[];let run=0,runStart=0,net=null,aim=shoal?{x:500,y:500}:null,keyAim=false,shoalOver=false;
 const landed=()=>catches.map((c,i)=>net&&!net.shown&&net.run===i?0:c||0);/* a net still in the air tells nothing yet */
 /* ---- state: herd (the live sim is the replay: a step every step_ms of game time; the finger and the whistle apply at the next step) */
 const hst=herd?herdStart(plan,rules):null,hmoves=[],hwhistles=[],hlook=herd?plan.yaks.map(()=>Math.PI/2):[];
 if(herd)root.qwHerd=()=>({t:hst.t,p:hst.p.map(q=>q.slice()),pen:hst.pen.slice(),target:hst.target&&hst.target.slice(),whistle:hst.whistle});
 let hprev=null,hwant=null,hwantWhistle=false,herdOver=false,herdDown=false,hdogA=Math.PI/2,hkey=herd?{x:500,y:120}:null;
 /* ---- state: cones (a live sim like the herd: the box goes to the finger, a hit applies at the next step) */
 const cst=cones?conesStart(plan,rules):null,chits=[],cmoves=[];
 if(cones)root.qwCones=()=>({t:cst.t,box:cst.box/R.fx,target:cst.target,left:cst.left,caught:cst.caught,ready:conesReady(cst,rules),
  ext:plan.ext,air:cst.air.map(a=>a.slice())});
 let cwant=null,cwantHit=false,conesEnd=false,conesDown=false,csay=null;
 /* ---- state: stars (the pen: a tap applies at once; the sky's turn is only the look) */
 const sst=stars?starsStart():null,staps=[];
 let sflash=null,ssay=null,skey=0,skeyOn=false,starsEnd=false;
 const starsAng=t=>(plan.a0+R.spin*t/10000)*Math.PI/180;
 const starsSwapping=t=>sst.done_at!==null&&t<sst.done_at+R.swap_ms;
 const starsAt=t=>{const lay=starsLayout(size.w,size.h),a=starsAng(t),c=Math.cos(a),sn=Math.sin(a),r=plan.rounds[Math.min(sst.found,plan.rounds.length-1)];
  return r.stars.map(([x,y])=>[lay.cx+(x*c-y*sn)*lay.k,lay.cy+(x*sn+y*c)*lay.k]);};
 if(stars)root.qwStars=()=>({t:Math.round(tNow()),found:sst.found,pen:sst.pen,lines:sst.lines,blots:sst.blots,swapping:started&&starsSwapping(Math.round(tNow())),
  at:starsAt(Math.round(tNow())),over:starsEnd});
 const shoalScore=()=>{const wt=plan.runs.reduce((a,r)=>a+r.w,0),c=landed();return idiv(plan.runs.reduce((a,r,i)=>a+r.w*c[i],0),wt);};
 const score=()=>weave?weaveScore(plan,taps.length,woven,matched(masks,W,H),start0,total,rules):split?splitScore(plan,pieces).score
  :shoal?shoalScore():herd?herdScore(hst,rules):cones?conesScore(cst,rules):stars?starsScore(plan,sst,rules):idiv((st.got.size-1)*1000,beadTotal);
 function paint(){
  const s=score(),q=landQuality(s,rules);
  if(weave){
   const m=matched(masks,W,H);
   setText(stat,`Поворотов: ${taps.length} · без лишних хватит ${plan.par} · сошлось концов ${m} из ${total}`);
   setText(forecast,started?`Прогноз: ${times(q)} добычи`:`Бонус до ${times(landQuality(1000,rules))} к добыче`);
  }else if(shoal){
   {const got=landed().filter(c=>c).length;setText(stat,`Заход ${Math.min((net?net.run:run)+1,plan.runs.length)} из ${plan.runs.length} · улов в ${got} ${runWord(got)}`);}
   setText(forecast,started?`Прогноз: ${times(q)} добычи`:`Бонус до ${times(landQuality(1000,rules))} к добыче`);
  }else if(herd){
   const pen=herdPenned(hst),ok=herdWhistleOk(hst,rules),wait=ok?0:Math.ceil((R.whistle_gap-(hst.t-hst.whistle))/1000);
   setText(stat,`Яков в загоне: ${pen} из ${plan.yaks.length}`);
   setText(forecast,started?`Прогноз: ${times(q)} добычи`:`Бонус до ${times(landQuality(1000,rules))} к добыче`);
   setText(whistleBtn,ok||herdOver||done?'Свистнуть':`Свист через ${wait} с`);
   whistleBtn.disabled=!started||done||sending||herdOver||!ok||hwantWhistle;
  }else if(cones){
   const ready=conesReady(cst,rules);
   setText(stat,`В коробе: ${cst.caught} из ${R.crown} · на кедре ещё ${cst.left}`);
   setText(forecast,started?`Прогноз: ${times(q)} добычи`:`Бонус до ${times(landQuality(1000,rules))} к добыче`);
   setText(hitBtn,ready||conesEnd||done?'Ударить':'Замах…');
   hitBtn.disabled=!started||done||sending||conesEnd||!ready||cwantHit||cst.hits>=R.hits_max;
  }else if(stars){
   setText(stat,`Созвездий: ${Math.min(sst.found,plan.rounds.length)} из ${plan.rounds.length} · линий ${sst.lines} из ${starsTotal(plan)} · ${blotWord(sst.blots)}: ${sst.blots}`);
   setText(forecast,started?`Прогноз: ${times(q)} добычи`:`Бонус до ${times(landQuality(1000,rules))} к добыче`);
  }else if(split){
   setText(stat,`Клиньев осталось: ${plan.wedges-spent} из ${plan.wedges} · блоков по заказу: ${splitScore(plan,pieces).blocks} из ${plan.order.length}`);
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

 /* ---- split input: a tap marks the nearest cell line in the piece under the finger, a second tap on it drives the wedge */
 function splitCands(only=-1){
  const out=[];
  pieces.forEach(([x,y,w,h],i)=>{if(only>=0&&i!==only)return;
   for(let l=x+1;l<x+w;l++)out.push({piece:i,axis:0,line:l,t:y});
   for(let l=y+1;l<y+h;l++)out.push({piece:i,axis:1,line:l,t:x});});
  for(const c of out)c.cost=splitCost(plan,pieces,[c.axis,c.line,c.t],units,rules);
  return out.filter(c=>c.cost!==null&&spent+c.cost<=plan.wedges);
 }
 const sameCut=(a,b)=>!!a&&!!b&&a.piece===b.piece&&a.axis===b.axis&&a.line===b.line;
 function splitMark(c){
  sel=c;const word=`${c.cost} ${wedgeWord(c.cost)}`;
  say(c.cost===R.vein_cost?`По прожилке — ${word}. Коснись ещё раз, чтобы расколоть.`:`Мимо прожилки — ${word}. Коснись ещё раз, чтобы расколоть.`);
  announce(`${c.axis?'Поперёк':'Вдоль'}, линия ${c.line}: ${word}`);
 }
 function splitDo(c){
  if(!started||done||sending||confirming||splitOver)return;
  const t=Math.round(tNow()),prevT=cuts.length?cuts[cuts.length-1][0]:-R.cut_gap;
  if(t<prevT+R.cut_gap)return;
  if(t>R.limit_ms||cuts.length>=R.max_cuts){finish();return;}
  const cost=splitCut(plan,pieces,[c.axis,c.line,c.t],units,rules);if(cost===null)return;
  spent+=cost;cuts.push([t,c.axis,c.line,c.t]);sel=null;crack={...c,at:performance.now()};buzz(cost===R.vein_cost?[12]:[30,30,30]);
  const r=splitScore(plan,pieces);
  if(r.score===1000){splitOver=true;say('Все блоки по заказу! Глыба расколота чисто.');announce('Все блоки по заказу.');setTimeout(()=>finish(),reducedMotion()?200:900);}
  else if(!splitCands().length){splitOver=true;say(plan.wedges-spent?'Колоть больше нечего — сдаём глыбу.':'Клинья кончились — сдаём глыбу.');setTimeout(()=>finish(),reducedMotion()?200:900);}
  else say(cost===R.vein_cost?'Чисто раскололась по прожилке.':'Мимо прожилки — ушло два клина.',cost!==R.vein_cost);
  paint();
 }
 function splitTap(px,py){
  if(!started||done||sending||confirming||splitOver)return;
  const lay=splitLayout(size.w,size.h,plan),slack=lay.gap;
  const i=pieces.findIndex(p=>{const P=splitRect(lay,plan,p);return px>=P.x-slack&&px<=P.x+P.ww+slack&&py>=P.y-slack&&py<=P.y+P.hh+slack;});
  if(i<0){sel=null;return;}
  const p=pieces[i],P=splitRect(lay,plan,p),fx=p[0]+(px-P.x)/P.ww*p[2],fy=p[1]+(py-P.y)/P.hh*p[3];
  const cands=splitCands(i);
  if(!cands.length){sel=null;say(p[2]*p[3]===1?'Этот кусок уже не расколоть.':'На этот раскол не хватит клиньев.',true);return;}
  let best=null,bd=Infinity;
  for(const c of cands){const d=Math.abs((c.axis?fy:fx)-c.line);if(d<bd){bd=d;best=c;}}
  if(sameCut(sel,best))splitDo(best);else splitMark(best);
 }
 /* ---- shoal input: a tap on the sea throws the net there; the clock moves the runs on (shoalTick) */
 function shoalTick(t){
  const S=R;
  if(shoalOver||!started)return;
  if(net&&!net.shown&&t>=net.at){net.shown=true;const c=catches[net.run];buzz(c?[20,30,20]:[8]);
   const big=plan.runs[net.run].w===3?'большой ':'';
   say(c>=600?`Полная сеть — ${big}косяк в ней!`:c>0?'Зацепили край косяка.':'Мимо: косяк прошёл стороной.',!c);announce(c?'Улов есть.':'Мимо.');paint();}
  if(net&&t<net.at+S.haul_ms)return;
  if(net){net=null;paint();}
  while(run<plan.runs.length&&t>runStart+plan.runs[run].end){catches[run]=0;runStart+=plan.runs[run].end+S.haul_ms;run++;say('Косяк ушёл — не успел бросить сеть.',true);paint();}
  if(run>=plan.runs.length&&!net){shoalOver=true;say('Все заходы позади — выбираем сеть.');setTimeout(()=>finish(),reducedMotion()?200:700);}
 }
 function shoalThrow(x,y){
  if(!started||done||sending||confirming||shoalOver)return;
  const S=R,t=Math.round(tNow());shoalTick(t);
  if(net||run>=plan.runs.length||t<runStart+S.first_ms||t>S.limit_ms)return;
  x=Math.max(0,Math.min(S.size,Math.round(x)));y=Math.max(0,Math.min(S.size,Math.round(y)));
  throws.push([t,x,y]);catches[run]=shoalCatch(plan.runs[run],t-runStart+S.flight_ms,x,y,rules);
  net={run,x,y,at:t+S.flight_ms,from:t,shown:false,start:runStart};runStart=t+S.flight_ms+S.haul_ms;run++;buzz(6);paint();
 }
 /* ---- herd input: the finger (or the arrows) is where the dog runs; the clock steps the herd (herdTick) */
 const herdField=(px,py)=>{const lay=herdLayout(size.w,size.h);return [Math.max(0,Math.min(R.size,Math.round((px-lay.x)/lay.k))),Math.max(0,Math.min(R.size,Math.round((py-lay.y)/lay.k)))];};
 function herdAim(x,y){if(!started||done||sending||herdOver)return;hwant=[x,y];}
 function herdWhistle(){if(!started||done||sending||herdOver||!herdWhistleOk(hst,rules))return;hwantWhistle=true;paint();}
 function herdTick(t){
  if(!started||herdOver||done||sending)return;
  const S=R;let stepped=false;
  while(hst.t+S.step_ms<=t&&hst.t<S.limit_ms&&!hst.pen.every(Boolean)){
   if(hwant&&(!hst.target||hwant[0]!==hst.target[0]||hwant[1]!==hst.target[1])){hst.target=hwant.slice();hmoves.push([hst.t,hwant[0],hwant[1]]);}
   if(hwantWhistle){hwantWhistle=false;if(herdWhistleOk(hst,rules)){hst.whistle=hst.t;hwhistles.push(hst.t);buzz([10,30,10]);}}
   hprev={p:hst.p.map(q=>q.slice()),dog:hst.dog.slice()};
   const before=herdPenned(hst);herdStep(plan,hst,rules);stepped=true;
   const now=herdPenned(hst);
   if(now>before){buzz([16]);const left=plan.yaks.length-now;if(left){say(`В загоне ${now} ${yakWord(now)}. Осталось ${left}.`);announce(`В загоне ${now} из ${plan.yaks.length}.`);}}
  }
  if(hst.pen.every(Boolean)){herdOver=true;say('Всё стадо в загоне!');announce('Всё стадо в загоне.');setTimeout(()=>finish(),reducedMotion()?200:900);}
  else if(hst.t>=S.limit_ms){herdOver=true;say('Минута вышла — считаем, кто куда дошёл.');setTimeout(()=>finish(),reducedMotion()?200:700);}
  if(stepped)paint();
 }
 /* ---- cones input: the finger (or the arrows) is where the box goes; «Ударить» strikes at the next step (conesTick) */
 const conesField=px=>{const lay=conesLayout(size.w,size.h);return Math.max(R.box_x[0],Math.min(R.box_x[1],Math.round((px-lay.x)/lay.k)));};
 function conesAim(x){if(!started||done||sending||conesEnd)return;cwant=x;}
 function conesStrike(){if(!started||done||sending||conesEnd||!conesReady(cst,rules)||cst.hits>=R.hits_max)return;cwantHit=true;paint();}
 function conesTick(t){
  if(!started||conesEnd||done||sending)return;
  const S=R;let stepped=false;
  while(cst.t+S.step_ms<=t&&!conesOver(cst,rules)){
   if(cwant!==null&&cwant!==cst.target){cst.target=cwant;cmoves.push([cst.t,cwant]);}
   if(cwantHit){cwantHit=false;
    if(conesReady(cst,rules)&&cst.hits<S.hits_max){const [grade,n]=conesHit(plan,cst,rules);chits.push(cst.t);csay={grade,n,at:cst.t};buzz(grade?[8]:[18,20,18]);
     say(grade===0?`В такт! Падают ${n} ${coneWord(n)}.`:grade===1?(n?'Почти в такт: одна шишка.':'Почти в такт, но кедр уже пуст.'):'Мимо такта — только хвоя.',grade===2);}}
   const before=cst.caught;conesStep(plan,cst,rules);stepped=true;
   if(cst.caught>before)buzz([10]);
  }
  if(conesOver(cst,rules)){conesEnd=true;say(cst.left===0?'Кедр пуст — считаем, что в коробе.':'Время вышло — считаем, что в коробе.');
   announce(`В коробе ${cst.caught} из ${R.crown}.`);setTimeout(()=>finish(),reducedMotion()?200:800);}
  if(stepped)paint();
 }
 /* ---- stars input: a tap goes to the nearest star of the sky as it stands now (none near — nothing happens) */
 function starsPick(px,py){
  if(!started||done||sending||confirming||starsEnd)return;
  const t=Math.round(tNow());
  if(t>R.limit_ms||starsSwapping(t)||(staps.length&&t-staps[staps.length-1][0]<R.tap_gap)||staps.length>=R.max_taps)return;
  const P=starsAt(t),reach=Math.max(20,R.reach*starsLayout(size.w,size.h).k);let best=-1,bd=reach;
  P.forEach(([x,y],i)=>{const d=Math.hypot(x-px,y-py);if(d<=bd){bd=d;best=i;}});
  if(best>=0)starsDo(t,best);
 }
 function starsDo(t,star){
  const r=plan.rounds[sst.found];staps.push([t,sst.found,star]);const res=starsTap(plan,sst,t,star);
  sflash={i:star,ok:res!=='blot',at:t};
  if(res==='blot'){ssay={i:star,text:'Клякса',kind:'miss',at:t};buzz([30,30,30]);
   say(sst.pen===null?'Клякса: начинать надо с обведённой звезды. Сверься с рисунком.':'Клякса: эта звезда не на линии от пера. Сверь, куда смотрит фигура.',true);announce('Клякса.');}
  else if(res==='done'){ssay={i:star,text:`${r.name} — есть!`,kind:'ok',at:t};buzz([16,30,16]);
   if(starsOver(plan,sst)){starsEnd=true;say('Все три созвездия на карте!');announce('Все созвездия найдены.');setTimeout(()=>finish(),reducedMotion()?200:900);}
   else{say(`${r.name} — есть! Следующая строка записки: ${plan.rounds[sst.found].name}.`);announce(`${r.name} найдено.`);}}
  else if(res==='start'){buzz(6);say('Начало найдено — веди по линиям рисунка.');}
  else if(res==='line')buzz(6);
  paint();
 }
 const shoalField=(px,py)=>{const lay=shoalLayout(size.w,size.h);return [(px-lay.x)/lay.k,(py-lay.y)/lay.k,lay];};
 function splitStep(dir){
  const cands=splitCands();if(!cands.length)return;
  const k=cands.findIndex(c=>sameCut(c,sel));splitMark(cands[k<0?(dir>0?0:cands.length-1):(k+dir+cands.length)%cands.length]);
 }

 const pos=e=>{const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];};
 canvas.addEventListener('pointerdown',e=>{if(e.button>0)return;e.preventDefault();try{canvas.setPointerCapture?.(e.pointerId);}catch{}canvas.focus({preventScroll:true});
  const [x,y]=pos(e);if(weave){const c=cellAt(x,y);if(c>=0)tapCell(c);}else if(split)splitTap(x,y);
  else if(shoal){const [fx,fy]=shoalField(x,y);if(fx>=-40&&fx<=R.size+40&&fy>=-40&&fy<=R.size+40){keyAim=false;shoalThrow(fx,fy);}}
  else if(herd){herdDown=true;keyAim=false;herdAim(...herdField(x,y));}else if(cones){conesDown=true;conesAim(conesField(x));}else if(stars){skeyOn=false;starsPick(x,y);}else rootDown(x,y);});
 canvas.addEventListener('pointermove',e=>{const [x,y]=pos(e);if(herd){if(herdDown)herdAim(...herdField(x,y));return;}if(cones){if(conesDown)conesAim(conesField(x));return;}if(kind!=='root')return;rootMove(x,y);});
 for(const ev of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(ev,()=>{if(kind==='root')rootUp();herdDown=false;conesDown=false;});
 canvas.addEventListener('contextmenu',e=>e.preventDefault());

 function onKey(e){
  if(closed||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.code==='Escape'){e.preventDefault();e.stopPropagation();if(confirming)cancelClose();else requestClose();return;}
  if(confirming||done||!started)return;
  if(e.code==='Tab'){const scope=root.querySelector('.fg-confirm')||root.querySelector('.fg-result')||root,items=[...scope.querySelectorAll('button:not(:disabled),canvas')];
   if(items.length){const i=items.indexOf(document.activeElement),n=e.shiftKey?(i<=0?items.length-1:i-1):(i<0||i>=items.length-1?0:i+1);e.preventDefault();e.stopPropagation();items[n].focus();}return;}
  if(document.activeElement!==canvas)return;
  if(herd){
   const mv={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.code];
   if(mv){e.preventDefault();keyAim=true;const b=hwant||hst.target||[hkey.x,hkey.y];
    hkey.x=Math.max(0,Math.min(R.size,b[0]+mv[0]*50));hkey.y=Math.max(0,Math.min(R.size,b[1]+mv[1]*50));herdAim(hkey.x,hkey.y);return;}
   if(e.code==='Space'||e.code==='KeyW'){e.preventDefault();if(!e.repeat)herdWhistle();}
   else if(e.code==='Enter'){e.preventDefault();if(!e.repeat)finish();}
   return;
  }
  if(cones){
   const d={ArrowLeft:-1,ArrowRight:1}[e.code];
   if(d){e.preventDefault();conesAim(Math.max(R.box_x[0],Math.min(R.box_x[1],(cwant??cst.target)+d*60)));return;}
   if(e.code==='Space'||e.code==='KeyW'||e.code==='ArrowUp'){e.preventDefault();if(!e.repeat)conesStrike();}
   else if(e.code==='Enter'){e.preventDefault();if(!e.repeat)finish();}
   return;
  }
  if(stars){
   const d={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[e.code],r=plan.rounds[Math.min(sst.found,plan.rounds.length-1)],n=r.stars.length;
   if(d){e.preventDefault();const P=starsAt(Math.round(tNow())),order=P.map((p,i)=>i).sort((a,b)=>P[a][0]-P[b][0]||P[a][1]-P[b][1]);
    skeyOn=true;const k=order.indexOf(skey%n);skey=order[(k+d+n)%n];announce(`Звезда ${order.indexOf(skey)+1} из ${n}${sst.lit.includes(skey)?', зажжена':''}`);return;}
   if(e.code==='Space'||e.code==='Enter'){e.preventDefault();if(!e.repeat){const t=Math.round(tNow());
    if(!starsEnd&&!starsSwapping(t)&&t<=R.limit_ms&&!(staps.length&&t-staps[staps.length-1][0]<R.tap_gap))starsDo(t,skey%n);}}
   return;
  }
  if(shoal){
   const mv={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.code];
   if(mv){e.preventDefault();keyAim=true;aim.x=Math.max(0,Math.min(R.size,aim.x+mv[0]*40));aim.y=Math.max(0,Math.min(R.size,aim.y+mv[1]*40));return;}
   if(e.code==='Space'||e.code==='Enter'){e.preventDefault();if(!e.repeat)shoalThrow(aim.x,aim.y);}
   return;
  }
  if(split){
   const d={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[e.code];
   if(d){e.preventDefault();splitStep(d);return;}
   if(e.code==='Space'||e.code==='Enter'){e.preventDefault();if(!e.repeat){if(sel)splitDo(sel);else splitStep(1);}}
   return;
  }
  if(!weave)return;
  const mv={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.code];
  if(mv){e.preventDefault();const x=Math.max(0,Math.min(W-1,cursor%W+mv[0])),y=Math.max(0,Math.min(H-1,idiv(cursor,W)+mv[1]));cursor=y*W+x;announce(`Плитка ${y+1}, ${x+1}`);return;}
  if(e.code==='Space'||e.code==='Enter'){e.preventDefault();if(!e.repeat)tapCell(cursor);}
 }
 window.addEventListener('keydown',onKey,true);

 /* ---- sending / result / closing */
 function finish(){
  if(done||sending||closed||!started)return;
  live=null;sel=null;submit(weave?{v:R.v,taps:taps.slice()}:split?{v:R.v,cuts:cuts.map(c=>c.slice())}:shoal?{v:R.v,throws:throws.map(c=>c.slice())}
   :herd?{v:R.v,moves:hmoves.map(c=>c.slice()),whistles:hwhistles.slice(),end:hst.t}
   :cones?{v:R.v,hits:chits.slice(),moves:cmoves.map(c=>c.slice()),end:cst.t}
   :stars?{v:R.v,taps:staps.map(c=>c.slice()),end:Math.max(staps.length?staps[staps.length-1][0]:0,Math.min(Math.round(tNow()),R.limit_ms))}:{v:R.v,strokes:strokes.map(s=>s.map(p=>p.slice()))});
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
   :shoal?`Улов в ${local?local.caught:0} ${runWord(local?local.caught:0)} из ${plan.runs.length}${local&&local.caught===plan.runs.length?': ни один косяк не ушёл':''}.`
   :herd?`В загоне ${local?local.penned:0} ${yakWord(local?local.penned:0)} из ${plan.yaks.length}${local&&local.penned===plan.yaks.length?': всё стадо дома':''}.`
   :cones?`В коробе ${local?local.caught:0} ${coneWord(local?local.caught:0)} из ${R.crown}; ударов в такт: ${local?local.perfect:0} из ${local?local.hits:0}.`
   :stars?`Созвездий на карте: ${local?local.found:0} из ${plan.rounds.length}; линий ${local?local.lines:0} из ${starsTotal(plan)}, ${blotWord(local?local.blots:0)}: ${local?local.blots:0}.`
   :split?`Годных блоков по заказу: ${local?local.blocks:0} из ${plan.order.length}; ушло ${local?local.wedges:0} ${wedgeWord(local?local.wedges:0)} из ${plan.wedges}.`
   :`Вынуто бусин корня: ${local?local.got:0} из ${beadTotal}${local&&local.lost?`, порвано и осталось в земле: ${local.lost}`:', ни одного разрыва'}.`;
  const better=q>1000;
  box.append(node('h2','',TX.heading),sum,node('p','',line),node('p',better?'fg-proud':'fg-compare',better?'Ручная работа добавила добычи!':'Как у автопилота. В следующий раз получится лучше!'),
   node('p','fg-compare','Время работы не изменилось. Вернись за добычей, когда таймер дойдёт до нуля.'),btn('Готово','primary wide',()=>finishClose()));
  root.append(box);box.querySelector('button.primary').focus();
 }
 function showNote(headText,text){
  root.querySelector('.fg-result')?.remove();
  const box=node('div','fg-result');box.setAttribute('role','alertdialog');box.append(node('h2','',headText),node('p','',text),btn('Закрыть','primary wide',()=>finishClose()));root.append(box);box.querySelector('button').focus();
 }
 function requestClose(){
  if(closed)return;
  if(done||!started||!(weave?taps:split?cuts:shoal?throws:herd?hmoves:cones?chits:stars?staps:strokes).length){finishClose();return;}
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
   say(TX.begin);paint();canvas.focus({preventScroll:true});});
  box.append(node('h2','',TX.intro),node('p','',TX.rules),
   node('p','fg-compare',`Без игры: ${base}. Идеально: ${best}. На игру ${TX.time}; время работы и опыт не меняются.`));
  const stack=node('div','qw-btn-stack');stack.append(go,btn('Без игры','secondary wide',()=>finishClose()));box.append(stack);root.append(box);go.focus();
 }

 // What the sea shows at game time t: the run under way (or the one whose net is out), its trail of ripples, the gulls, the net.
 function shoalView(t){
  const S=R,cur=net?net.run:Math.min(run,plan.runs.length-1),rs=net?net.start:runStart,r=plan.runs[cur],tr=t-rs;
  const v={plan,round:cur,rounds:plan.runs.map((x,i)=>({done:catches[i]!==null&&(i!==cur||!net||net.shown),catch:catches[i]||0})),ripples:[],gulls:[]};
  if(!started||shoalOver&&!net)return {...v,round:-1};
  const live=tr>=0&&tr<=r.end+600;
  if(live){
   const [x,y]=shoalAt(r,tr);v.shoal={x,y,w:r.w};
   for(let b=S.first_ms;b<=tr;b+=S.ripple_ms){const age=(tr-b)/1500;if(age<1){const [rx,ry]=shoalAt(r,b);v.ripples.push({x:rx,y:ry,age});}}
   const c=r.turn?shoalAt(r,r.turn):[x,y],ph=performance.now()/1000;
   v.gulls=[{x:c[0]+Math.cos(ph*.9)*70,y:c[1]-150+Math.sin(ph*.9)*24,flap:ph*7},{x:x+Math.cos(ph*.7+2)*90,y:y-190+Math.sin(ph*.7+2)*20,flap:ph*6+1}];
   if(r.turn&&tr>=r.turn-S.dive_ms&&tr<=r.turn+400){v.dive={x:c[0],y:c[1],f:Math.min(1,(tr-(r.turn-S.dive_ms))/S.dive_ms)};v.gulls.shift();}/* the circling gull is the one diving */
  }
  if(net){if(t<net.at)v.flight={x:net.x,y:net.y,f:Math.max(0,Math.min(1,1-(net.at-t)/S.flight_ms))};else v.landed={x:net.x,y:net.y,catch:catches[net.run]||0};}
  else if(keyAim&&document.activeElement===canvas)v.aim={x:aim.x,y:aim.y};
  return v;
 }
 // The herd at game time t: 50 ms behind the sim, between the last two steps; a yak turns where it goes, a penned one rests.
 function herdView(t){
  const S=R,F=S.fx,f=hprev?Math.max(0,Math.min(1,(t-hst.t)/S.step_ms)):1,mix=(a,b)=>a+(b-a)*f;
  const P=(i,k)=>(hprev?mix(hprev.p[i][k],hst.p[i][k]):hst.p[i][k])/F;
  const yaks=hst.p.map((q,i)=>{const v=hst.v[i];if(!hst.pen[i]&&Math.abs(v[0])+Math.abs(v[1])>8){let d=Math.atan2(v[1],v[0])-hlook[i];d=Math.atan2(Math.sin(d),Math.cos(d));hlook[i]+=d*.2;}
   return {x:P(i,0),y:P(i,1),a:hlook[i],pen:hst.pen[i],graze:started&&!hst.pen[i]&&herdStubborn(plan,i,hst.t)};});
  const dx=hst.dog[0]-(hprev?hprev.dog[0]:hst.dog[0]),dy=hst.dog[1]-(hprev?hprev.dog[1]:hst.dog[1]),moving=Math.abs(dx)+Math.abs(dy)>4;
  if(moving){let d=Math.atan2(dy,dx)-hdogA;d=Math.atan2(Math.sin(d),Math.cos(d));hdogA+=d*.35;}
  const dog={x:(hprev?mix(hprev.dog[0],hst.dog[0]):hst.dog[0])/F,y:(hprev?mix(hprev.dog[1],hst.dog[1]):hst.dog[1])/F,a:hdogA,run:moving?performance.now()/60:0};
  const target=hwant?{x:hwant[0],y:hwant[1]}:null,whistle=hst.whistle!==null&&hst.t-hst.whistle<S.whistle_ms?((t-hst.whistle)/600)%1:null;
  return {plan,fences:S.fences,half:fdiv(S.gap,2),yaks,dog,target,whistle,penned:herdPenned(hst),total:plan.yaks.length};
 }
 // The cedar at game time t: things in flight move on from the last step by their speed, the box toward its target.
 function conesView(t){
  const S=R,F=S.fx,f=Math.max(0,Math.min(1,(t-cst.t)/S.step_ms)),m=S.box_speed*F;
  const box=(cst.box+Math.max(-m,Math.min(m,cst.target*F-cst.box))*f)/F;
  const air=cst.air.map(([x,y,vx,vy,br])=>({x:(x+vx*f)/F,y:(y+(vy+S.g)*f)/F,vx,vy,br:!!br}));
  const since=cst.last_hit===null?1e9:t-cst.last_hit;
  const swing=cst.last_hit===null?1:since<100?Math.max(0,1-since/100):Math.min(1,Math.max(0,(since-200)/800));
  const sayV=csay&&t-csay.at<900?{text:csay.grade===0?`В такт! +${csay.n}`:csay.grade===1?`Почти · +${csay.n}`:'Мимо такта',kind:['hit','near','miss'][csay.grade],age:(t-csay.at)/900}:null;
  return {t,ext:plan.ext,win:S.perfect,left:cst.left,total:S.crown,caught:cst.caught,basket:box,target:cwant,air,
   ground:cst.ground.map(([x,br])=>({x,br:!!br})),swing,shake:since<600?since/600:0,say:sayV,ready:started&&!conesEnd&&conesReady(cst,rules)};
 }
 // The sky at game time t: the round under way, or the finished figure while the next sky comes (swap_ms), then the new one fading in.
 function starsView(t){
  const n=plan.rounds.length,swap=started&&starsSwapping(t),all=swap||sst.found>=n,k=all?sst.found-1:sst.found,r=plan.rounds[k];
  const drawn=all?r.edges.map((e,i)=>i):sst.drawn,lit=all?[...new Set(r.edges.flat())]:sst.lit;
  const since=sst.done_at===null?1e9:t-sst.done_at,fade=all?1:Math.min(1,Math.max(0,(since-R.swap_ms)/400));
  const age=e=>e&&t-e.at<900?(t-e.at)/900:null,fresh=e=>e&&age(e)!==null&&e.at>(all||sst.done_at===null?-1:sst.done_at);
  return {t,ang:starsAng(t),stars:r.stars.map(([x,y,m])=>({x,y,m})),links:drawn.map(i=>r.edges[i]),lit,cur:all?null:sst.pen,
   flash:fresh(sflash)?{i:sflash.i,ok:sflash.ok,age:age(sflash)}:null,say:fresh(ssay)?{i:ssay.i,text:ssay.text,kind:ssay.kind,age:age(ssay)}:null,
   found:Math.min(sst.found,n),total:n,blots:sst.blots,fade:Math.max(.15,fade),key:skeyOn&&started&&!all?skey%r.stars.length:null,
   note:{k,names:plan.rounds.map(x=>x.name),pts:r.sketch,lines:r.lines,start:r.lines[0][0],ang:r.note*Math.PI/180}};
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
  if(herd&&started&&!done&&!sending)herdTick(Math.min(Math.round(t),R.limit_ms));
  if(cones&&started&&!done&&!sending)conesTick(Math.min(Math.round(t),R.limit_ms));
  const lf=Math.max(0,(deadline-now)/1000),gameLeft=started?Math.max(0,(R.limit_ms-t)/1000):R.limit_ms/1000,shown=Math.min(lf,gameLeft);
  timer.textContent=`Осталось ${mmss(shown)}`;timer.classList.toggle('warn',shown<=TX.warn);
  if(lf<=0&&!done&&!sending&&started){done=true;showNote('Время вышло','Окно мини-игры закрылось. Работа идёт как обычно, без бонуса.');}
  else if(started&&!done&&!sending&&!confirming&&t>R.limit_ms&&!herd&&!cones)finish();
  const g=canvas.getContext('2d'),{w,h,dpr}=size;
  g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
  const look={night:isNight(),contrast:isContrast(),calm:reducedMotion(),now};
  if(weave)drawWeaveScene(g,w,h,{...look,grid:grid(),plan,masks,spin,woven,wovenAt,cursor,focus:document.activeElement===canvas&&started});
  else if(split){const r=splitScore(plan,pieces);drawSplitScene(g,w,h,{...look,plan,pieces,flags:r.flags,taken:r.taken,hover:sel,crack,
   wedges:{left:plan.wedges-spent,total:plan.wedges},over:done||sending||splitOver,focus:document.activeElement===canvas&&started});}
  else if(shoal){if(started&&!done&&!sending)shoalTick(Math.round(t));drawShoalScene(g,w,h,{...look,...shoalView(started?Math.round(t):0)});}
  else if(herd)drawHerdScene(g,w,h,{...look,...herdView(started?t:0)});
  else if(cones)drawConesScene(g,w,h,{...look,...conesView(started?t:0)});
  else if(stars)drawStarsScene(g,w,h,{...look,...starsView(started?Math.round(t):0)});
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

/* ================================================================ «Вьюк на двоих»: the scene
 * The camel from behind with two panniers of 2x3 nests, the pile on a carpet, a tilt needle over the hump. */
/* «Раскол» at the «Каменный карьер» (§4а.4): a terraced quarry wall, the slab on two skids, the village's order and the
 * wedges on a board below.  The slab is drawn in pieces set a little apart; a cut line has become a gap. */
const SPLIT_LOOK={
 day:{sky:['#d6e6ee','#eef2e4'],cliff:'#d9cdb4',cliffDark:'#bfae8f',cliffLight:'#ece3cf',ledge:'#a8967a',grass:'#9fbf7e',
  ground:'#cbbd9f',groundDark:'#b5a685',dust:'#e2d6bc',wood:'#9a6f45',woodDark:'#74502f',rope:'#b9955a',
  stone:'#e4dccb',stoneDark:'#c9bda4',stoneEdge:'#a99c82',speck:'#b4a68b',vein:'#b8643f',veinLight:'#e3a07a',
  flaw:'#5b4a3a',flawRim:'#8d7b66',iron:'#5c6670',ironLight:'#8e99a3',chalk:'#fbf8ee',board:'#7c5b3a',boardDark:'#5f4329',
  tick:'#8d7f66',ok:'#3f8f4e',hover:'#fff3c4',hoverEdge:'#7a5a1e',crumb:'#ffffff66'},
 night:{sky:['#1d2c44','#33475e'],cliff:'#55524b',cliffDark:'#45423c',cliffLight:'#6a665d',ledge:'#3d3a34',grass:'#30483a',
  ground:'#4a463d',groundDark:'#3e3a32',dust:'#57524a',wood:'#5e4630',woodDark:'#45331f',rope:'#9c8458',
  stone:'#8f897c',stoneDark:'#77715f',stoneEdge:'#5e584c',speck:'#6c6658',vein:'#e08a5c',veinLight:'#f3b48c',
  flaw:'#2b241d',flawRim:'#5a5045',iron:'#9aa5ae',ironLight:'#c9d2d8',chalk:'#f3ead2',board:'#4f3b27',boardDark:'#3a2b1b',
  tick:'#cfc6b2',ok:'#7fd18e',hover:'#fff3c4',hoverEdge:'#3a2b1b',crumb:'#00000066'}
};
function splitBackdrop(g,w,h,band,L,night){
 const sky=g.createLinearGradient(0,0,0,band);sky.addColorStop(0,L.sky[0]);sky.addColorStop(1,L.sky[1]);g.fillStyle=sky;g.fillRect(0,0,w,band+2);
 if(night){
  g.fillStyle='#f3edc8';g.beginPath();g.arc(w*.86,band*.26,10,0,TAU);g.fill();g.fillStyle=L.sky[0];g.beginPath();g.arc(w*.86+5,band*.23,9,0,TAU);g.fill();
  g.fillStyle='#f3edc8';for(let i=0;i<16;i++){g.globalAlpha=.4+hash(i,4)*.5;g.fillRect(hash(i,1)*w,hash(i,2)*band*.5,1.6,1.6);}g.globalAlpha=1;
 }else{g.fillStyle='#fff4cf';g.beginPath();g.arc(w*.86,band*.28,13,0,TAU);g.fill();}
 // the quarry wall: three worked terraces of pale stone with ledges and grass on top
 g.fillStyle=L.grass;g.fillRect(0,band*.26,w*.64,4);g.fillRect(w*.36,band*.48,w*.64,4);
 for(const [y,a,b] of [[band*.3,0,.62],[band*.52,.38,1],[band*.72,0,.45]]){
  const x0=a*w,x1=b*w;
  g.fillStyle=L.cliff;g.fillRect(x0,y,x1-x0,band-y+2);g.fillStyle=L.cliffLight;g.fillRect(x0,y,x1-x0,3);g.fillStyle=L.ledge;g.fillRect(x0,y+3,x1-x0,2);
  g.strokeStyle=L.cliffDark;g.lineWidth=1.2;const rowH=Math.max(9,(band-y)/2.4);
  for(let yy=y+5+rowH;yy<band;yy+=rowH){g.beginPath();g.moveTo(x0,yy);g.lineTo(x1,yy);g.stroke();}
  for(let r=0,yy=y+5;yy<band;r++,yy+=rowH)for(let xx=x0+(r%2?14:30);xx<x1;xx+=34+hash(r,xx)*10){g.beginPath();g.moveTo(xx,yy);g.lineTo(xx,Math.min(band,yy+rowH));g.stroke();}
 }
 // a wooden gin pole with a hanging block on the middle terrace
 const cx=w*.74,cy=band*.52;
 g.strokeStyle=L.wood;g.lineWidth=3;g.beginPath();g.moveTo(cx-10,cy);g.lineTo(cx,cy-band*.34);g.lineTo(cx+10,cy);g.stroke();
 g.beginPath();g.moveTo(cx,cy-band*.34);g.lineTo(cx+band*.22,cy-band*.3);g.stroke();
 g.strokeStyle=L.rope;g.lineWidth=1.2;g.beginPath();g.moveTo(cx+band*.2,cy-band*.3);g.lineTo(cx+band*.2,cy-band*.1);g.stroke();
 g.fillStyle=L.stoneDark;rr(g,cx+band*.2-6,cy-band*.1,12,9,2);g.fill();
 // the floor and a stack of finished blocks at the foot of the wall
 const floor=g.createLinearGradient(0,band,0,h);floor.addColorStop(0,L.ground);floor.addColorStop(1,L.groundDark);g.fillStyle=floor;g.fillRect(0,band,w,h-band);
 const sb=Math.max(14,band*.17),sx=w*.08;
 for(const [dx,dy] of [[0,0],[sb*1.05,0],[sb*.52,-sb*.78]]){g.fillStyle=L.stoneEdge;rr(g,sx+dx,band+6+dy+3,sb,sb*.75,2);g.fill();g.fillStyle=L.cliffLight;rr(g,sx+dx,band+6+dy,sb,sb*.75,2);g.fill();}
 g.fillStyle=L.dust;for(let i=0;i<26;i++){g.beginPath();g.ellipse(hash(i,7)*w,band+10+hash(i,8)*(h-band-14),2+hash(i,9)*4,1.5+hash(i,9)*2,0,0,TAU);g.fill();}
}
// Layout shared by the scene and the taps: the slab between the sky band and the board at the bottom.
export function splitLayout(w,h,plan){
 const band=Math.round(Math.min(120,h*.19)),bh=Math.round(Math.min(124,Math.max(100,h*.18))),board=h-bh-10;
 const c=Math.max(16,Math.floor(Math.min(66,(w-40)/plan.w,(board-band-56)/plan.h))),sw=c*plan.w,sh=c*plan.h;
 return {band,c,gap:Math.max(3,c*.07),x:Math.round((w-sw)/2),y:Math.round(band+(board-band-sh)/2),sw,sh,board,bh};
}
// A piece [x, y, w, h] in cells -> its rectangle on the canvas (pieces drift apart from the slab's middle).
export function splitRect(lay,plan,[px,py,pw,ph]){
 const c=lay.c,gap=lay.gap,ox=(px+pw/2-plan.w/2)*gap*.5,oy=(py+ph/2-plan.h/2)*gap*.5;
 return {x:lay.x+px*c+ox+gap/2,y:lay.y+py*c+oy+gap/2,ww:pw*c-gap,hh:ph*c-gap};
}
function stoneFill(g,x,y,ww,hh,L,seed){
 const grad=g.createLinearGradient(x,y,x,y+hh);grad.addColorStop(0,L.stone);grad.addColorStop(1,L.stoneDark);g.fillStyle=grad;g.fill();
 g.save();g.clip();g.fillStyle=L.speck;
 for(let i=0;i<Math.round(ww*hh/260);i++){g.globalAlpha=.45+hash(i,seed)*.4;g.beginPath();g.arc(x+hash(i,seed+1)*ww,y+hash(i,seed+2)*hh,.8+hash(i,seed+3)*1.4,0,TAU);g.fill();}
 g.globalAlpha=1;g.restore();
}
function drawVein(g,x1,y1,x2,y2,L,k,bold){
 // a rusty seam along a cell line: wavy, with a light core
 const n=10,dx=(x2-x1)/n,dy=(y2-y1)/n,nx=-(y2-y1),ny=x2-x1,len=Math.hypot(nx,ny)||1,pts=[];
 for(let i=0;i<=n;i++){const a=(i===0||i===n)?0:(hash(i,k)-.5)*3.2;pts.push([x1+dx*i+nx/len*a,y1+dy*i+ny/len*a]);}
 for(const [col,lw] of [[L.vein,bold?4.6:3.4],[L.veinLight,bold?1.6:1.2]]){g.strokeStyle=col;g.lineWidth=lw;g.lineCap='round';g.beginPath();pts.forEach(([px,py],i)=>i?g.lineTo(px,py):g.moveTo(px,py));g.stroke();}
}
function drawFlaw(g,cx,cy,c,L){
 g.fillStyle=L.flawRim;g.beginPath();g.ellipse(cx,cy,c*.26,c*.2,.4,0,TAU);g.fill();
 g.fillStyle=L.flaw;g.beginPath();g.ellipse(cx+1,cy+1,c*.19,c*.14,.4,0,TAU);g.fill();
 g.strokeStyle=L.flaw;g.lineWidth=1.3;
 for(const a of [.3,2.2,3.9,5.2]){g.beginPath();g.moveTo(cx+Math.cos(a)*c*.2,cy+Math.sin(a)*c*.15);g.lineTo(cx+Math.cos(a+.2)*c*.36,cy+Math.sin(a+.2)*c*.3);g.stroke();}
}
function drawWedge(g,x,y,s,L,used){
 g.globalAlpha=used?.3:1;
 g.fillStyle=L.iron;g.beginPath();g.moveTo(x-s*.3,y-s*.5);g.lineTo(x+s*.3,y-s*.5);g.lineTo(x,y+s*.5);g.closePath();g.fill();
 g.fillStyle=L.ironLight;g.fillRect(x-s*.3,y-s*.5,s*.6,s*.14);
 g.globalAlpha=1;
}
/* s: {night, contrast, calm, now, plan, pieces, flags (1 = a block of the order), taken (order lines met), hover (the marked cut),
 *     crack (the last cut and its time), wedges {left, total}, over (the game is finished)} */
export function drawSplitScene(g,w,h,s){
 const L=SPLIT_LOOK[s.night?'night':'day'],plan=s.plan,lay=splitLayout(w,h,plan),c=lay.c;
 splitBackdrop(g,w,h,lay.band,L,s.night);
 g.fillStyle='#00000026';g.beginPath();g.ellipse(w/2,lay.y+lay.sh+14,lay.sw*.58,11,0,0,TAU);g.fill();
 for(const fy of [.22,.78]){                       // two skids across the slab, their ends out at the sides
  const y=lay.y+lay.sh*fy-7;
  g.fillStyle=L.woodDark;rr(g,lay.x-14,y+2,lay.sw+28,14,5);g.fill();g.fillStyle=L.wood;rr(g,lay.x-14,y,lay.sw+28,12,5);g.fill();
  g.fillStyle=L.woodDark;for(const ex of [lay.x-10,lay.x+lay.sw+6]){g.beginPath();g.arc(ex+2,y+6,3,0,TAU);g.fill();}
 }
 const mx=lay.x+lay.sw+4,my=lay.y+lay.sh+4;        // the mallet leaning on the slab
 g.strokeStyle=L.wood;g.lineWidth=4;g.lineCap='round';g.beginPath();g.moveTo(mx,my);g.lineTo(mx+14,my-c*.9);g.stroke();
 g.fillStyle=L.iron;g.save();g.translate(mx+15,my-c*.92);g.rotate(.25);rr(g,-11,-7,22,13,3);g.fill();g.fillStyle=L.ironLight;g.fillRect(-11,-7,22,3);g.restore();
 const rects=s.pieces.map(p=>splitRect(lay,plan,p));
 s.pieces.forEach((p,i)=>{
  const {x,y,ww,hh}=rects[i];
  g.fillStyle=L.stoneEdge;rr(g,x,y+4,ww,hh,5);g.fill();
  rr(g,x,y,ww,hh,5);stoneFill(g,x,y,ww,hh,L,11+(p[0]*7+p[1]*13+p[2]*3+p[3]));
  // chalk ticks on the edges where a wedge can go
  g.strokeStyle=L.tick;g.globalAlpha=.9;g.lineWidth=s.contrast?2.6:2;const tk=Math.max(5,c*.12);
  for(let a=1;a<p[2];a++){const tx=x+a*ww/p[2];g.beginPath();g.moveTo(tx,y+2);g.lineTo(tx,y+2+tk);g.moveTo(tx,y+hh-2);g.lineTo(tx,y+hh-2-tk);g.stroke();}
  for(let a=1;a<p[3];a++){const ty=y+a*hh/p[3];g.beginPath();g.moveTo(x+2,ty);g.lineTo(x+2+tk,ty);g.moveTo(x+ww-2,ty);g.lineTo(x+ww-2-tk,ty);g.stroke();}
  g.globalAlpha=1;
  if(s.flags[i]){g.strokeStyle=L.ok;g.lineWidth=3;rr(g,x+1.5,y+1.5,ww-3,hh-3,5);g.stroke();}
  else if(s.over){g.fillStyle=L.crumb;rr(g,x,y,ww,hh,5);g.fill();}
 });
 const pieceAt=(cx,cy)=>s.pieces.findIndex(p=>cx>=p[0]&&cx<p[0]+p[2]&&cy>=p[1]&&cy<p[1]+p[3]);
 // veins: only where both sides of the line are still one piece
 plan.veins.forEach(([axis,line,lo,hi],k)=>{
  for(let t=lo;t<hi;t++){
   const ia=axis===0?pieceAt(line-1,t):pieceAt(t,line-1),ib=axis===0?pieceAt(line,t):pieceAt(t,line);
   if(ia<0||ia!==ib)continue;
   const p=s.pieces[ia],P=rects[ia],kx=P.ww/p[2],ky=P.hh/p[3],half=c/2;
   if(axis===0){const gx=P.x+(line-p[0])*kx,gy=P.y+(t-p[1]+.5)*ky;drawVein(g,gx,gy-half,gx,gy+half,L,k*13+t,s.contrast);}
   else{const gx=P.x+(t-p[0]+.5)*kx,gy=P.y+(line-p[1])*ky;drawVein(g,gx-half,gy,gx+half,gy,L,k*13+t,s.contrast);}
  }
 });
 for(const [fx,fy] of plan.flaws){const i=pieceAt(fx,fy);if(i<0)continue;const p=s.pieces[i],P=rects[i];drawFlaw(g,P.x+(fx-p[0]+.5)*(P.ww/p[2]),P.y+(fy-p[1]+.5)*(P.hh/p[3]),c,L);}
 // the last cut: a short light flash along the new gap
 if(s.crack&&!s.calm){const age=(s.now-s.crack.at)/320;if(age<1){g.globalAlpha=1-age;g.strokeStyle=L.hover;g.lineWidth=4;g.beginPath();
  const x0=lay.x,y0=lay.y;
  if(s.crack.axis===0){const gx=x0+s.crack.line*c+(s.crack.line-plan.w/2)*lay.gap*.5;g.moveTo(gx,lay.y-4);g.lineTo(gx,lay.y+lay.sh+4);}
  else{const gy=y0+s.crack.line*c+(s.crack.line-plan.h/2)*lay.gap*.5;g.moveTo(lay.x-4,gy);g.lineTo(lay.x+lay.sw+4,gy);}
  g.stroke();g.globalAlpha=1;}}
 // the marked cut: a dashed chalk line across the piece and the wedge where it goes in
 if(s.hover&&s.pieces[s.hover.piece]){
  const hv=s.hover,p=s.pieces[hv.piece],P=rects[hv.piece];
  g.lineCap='butt';
  for(const [col,lw] of [[L.hoverEdge,5],[L.hover,3]]){g.strokeStyle=col;g.lineWidth=lw;g.setLineDash([7,5]);g.beginPath();
   if(hv.axis===0){const gx=P.x+(hv.line-p[0])*(P.ww/p[2]);g.moveTo(gx,P.y-6);g.lineTo(gx,P.y+P.hh+6);}
   else{const gy=P.y+(hv.line-p[1])*(P.hh/p[3]);g.moveTo(P.x-6,gy);g.lineTo(P.x+P.ww+6,gy);}
   g.stroke();}
  g.setLineDash([]);
  if(hv.axis===0)drawWedge(g,P.x+(hv.line-p[0])*(P.ww/p[2]),P.y-16,16,L,false);
  else{g.save();g.translate(P.x-16,P.y+(hv.line-p[1])*(P.hh/p[3]));g.rotate(-Math.PI/2);drawWedge(g,0,0,16,L,false);g.restore();}
 }
 // the board: the village's order in chalk, the wedges hung below
 const bw=Math.min(w-24,560),bx=Math.round((w-bw)/2),by=lay.board,bh=lay.bh;
 g.fillStyle=L.boardDark;rr(g,bx,by+4,bw,bh,9);g.fill();g.fillStyle=L.board;rr(g,bx,by,bw,bh,9);g.fill();
 g.strokeStyle=L.boardDark;g.lineWidth=1;for(const k of [.34,.67]){g.beginPath();g.moveTo(bx+6,by+bh*k);g.lineTo(bx+bw-6,by+bh*k);g.stroke();}
 const fs=Math.max(12,Math.round(bh*.12));
 g.fillStyle=L.chalk;g.font=`650 ${fs}px system-ui`;g.textAlign='left';g.textBaseline='alphabetic';g.fillText('Заказ стройки',bx+12,by+fs+6);
 const wsz=Math.min(20,bh*.17),wy=by+bh-wsz*.75-6,label=`Клинья: ${s.wedges.left}`;
 g.fillText(label,bx+12,wy+fs*.35);
 const wx0=bx+12+g.measureText(label).width+14;
 for(let i=0;i<s.wedges.total;i++)drawWedge(g,wx0+i*wsz*.95,wy,wsz,L,i>=s.wedges.left);
 const cols=plan.order.reduce((a,o)=>a+o[1],0),u=Math.min(22,(wy-wsz*.7-(by+fs+14)-6)/3,(bw-24-10*(plan.order.length-1))/cols);
 let ox=bx+12;const oy=by+fs+14;
 plan.order.forEach((o,i)=>{
  const met=s.taken?.[i],ow=o[1]*u,oh=o[0]*u;
  g.strokeStyle=L.chalk;g.lineWidth=2;g.setLineDash(met?[]:[4,3]);g.strokeRect(ox,oy,ow,oh);g.setLineDash([]);
  g.globalAlpha=.35;for(let a=1;a<o[1];a++){g.beginPath();g.moveTo(ox+a*u,oy);g.lineTo(ox+a*u,oy+oh);g.stroke();}
  for(let a=1;a<o[0];a++){g.beginPath();g.moveTo(ox,oy+a*u);g.lineTo(ox+ow,oy+a*u);g.stroke();}g.globalAlpha=1;
  if(met){g.strokeStyle=L.ok;g.lineWidth=3;g.beginPath();g.moveTo(ox+ow*.2,oy+oh*.55);g.lineTo(ox+ow*.42,oy+oh*.78);g.lineTo(ox+ow*.82,oy+oh*.25);g.stroke();}
  ox+=ow+10;
 });
}

/* «Сеть у косяка» at the «Морское побережье» (§4а.5): the sea from the bow of a boat, a cape with a lighthouse, the shoal's
 * ripples and gulls; the net flies from the pile on the deck. */
const SHOAL_LOOK={
 day:{sky:['#cfe6f1','#f1efdf'],cloud:'#ffffff',cape:'#b9b08f',capeDark:'#9a9274',grass:'#9fbf7e',tower:'#f4efe2',towerBand:'#c0563f',
  lamp:'#ffe7a0',seaFar:'#9fd0d6',sea:'#5fa9b8',seaDeep:'#3f8597',wave:'#d9f1ef',ripple:'#ffffff',weed:'#3f7a5a',shadow:'#1f4f5e',spray:'#ffffff',fin:'#e9f1f4',fishBack:'#4d6b78',
  gull:'#ffffff',gullWing:'#9aa8b0',boat:'#9a6f45',boatDark:'#6e4c2c',boatTrim:'#e8dcc0',net:'#e9dfc2',netDark:'#b9a77a',
  float:'#d95f3b',aim:'#fff3c4',aimEdge:'#7a5a1e',ok:'#3f8f4e',text:'#22333a'},
 night:{sky:['#16233a','#2e4560'],cloud:'#46607a',cape:'#3e4844',capeDark:'#323a37',grass:'#2f4a3c',tower:'#c9cbc4',towerBand:'#9b4a3a',
  lamp:'#ffe08a',seaFar:'#2d5566',sea:'#1f4656',seaDeep:'#163644',wave:'#5d8f9c',ripple:'#d6f3f2',weed:'#1d3f35',shadow:'#08202a',spray:'#d6f3f2',fin:'#c9d8de',fishBack:'#7d98a3',
  gull:'#e6ecef',gullWing:'#8696a0',boat:'#5e4630',boatDark:'#45331f',boatTrim:'#a99c80',net:'#cfc5a8',netDark:'#8f8463',
  float:'#e0704c',aim:'#fff3c4',aimEdge:'#3a2b1b',ok:'#7fd18e',text:'#e8f1f2'}
};
export function shoalLayout(w,h){
 const band=Math.round(Math.min(118,h*.17)),deck=Math.round(Math.min(150,Math.max(110,h*.19)));
 const top=band+6,bottom=h-deck,side=Math.max(12,Math.round(w*.04));
 const k=Math.min((w-2*side)/1000,(bottom-top)/1000);
 return {band,deck,k,x:Math.round((w-1000*k)/2),y:Math.round(top+(bottom-top-1000*k)/2),bottom};
}
function shoalBackdrop(g,w,h,lay,L,s){
 const band=lay.band,sky=g.createLinearGradient(0,0,0,band);sky.addColorStop(0,L.sky[0]);sky.addColorStop(1,L.sky[1]);g.fillStyle=sky;g.fillRect(0,0,w,band+2);
 if(s.night){g.fillStyle='#f3edc8';for(let i=0;i<18;i++){g.globalAlpha=.4+hash(i,4)*.5;g.fillRect(hash(i,1)*w,hash(i,2)*band*.6,1.6,1.6);}g.globalAlpha=1;
  g.beginPath();g.arc(w*.63,band*.3,10,0,TAU);g.fill();g.fillStyle=L.sky[0];g.beginPath();g.arc(w*.63+5,band*.27,9,0,TAU);g.fill();}
 else{g.fillStyle='#fff4cf';g.beginPath();g.arc(w*.63,band*.32,13,0,TAU);g.fill();}
 g.fillStyle=L.cloud;g.globalAlpha=s.night?.5:.9;
 for(const [cx,cy,r] of [[.46,.5,12],[.51,.45,16],[.56,.52,11],[.74,.16,10],[.78,.13,13]]){g.beginPath();g.arc(w*cx,band*cy,r,0,TAU);g.fill();}g.globalAlpha=1;
 // the cape on the right: cliff, grass, a lighthouse with a red band
 const hz=band-4;
 g.fillStyle=L.capeDark;g.beginPath();g.moveTo(w*.6,hz+4);g.lineTo(w*.68,hz-band*.22);g.lineTo(w*.84,hz-band*.3);g.lineTo(w,hz-band*.26);g.lineTo(w,hz+4);g.fill();
 g.fillStyle=L.cape;g.beginPath();g.moveTo(w*.63,hz+4);g.lineTo(w*.7,hz-band*.2);g.lineTo(w*.84,hz-band*.27);g.lineTo(w,hz-band*.23);g.lineTo(w,hz+4);g.fill();
 g.fillStyle=L.grass;g.beginPath();g.moveTo(w*.69,hz-band*.2);g.lineTo(w*.84,hz-band*.29);g.lineTo(w,hz-band*.25);g.lineTo(w,hz-band*.21);g.lineTo(w*.84,hz-band*.25);g.lineTo(w*.7,hz-band*.17);g.fill();
 const lx=w*.86,ly=hz-band*.28,lh=band*.38;
 g.fillStyle=L.tower;g.beginPath();g.moveTo(lx-7,ly);g.lineTo(lx-4,ly-lh);g.lineTo(lx+4,ly-lh);g.lineTo(lx+7,ly);g.fill();
 g.fillStyle=L.towerBand;g.fillRect(lx-6,ly-lh*.55,12,lh*.16);g.fillRect(lx-5,ly-lh-6,10,6);
 g.fillStyle=L.lamp;g.fillRect(lx-3,ly-lh-5,6,4);
 if(s.night){const beam=g.createRadialGradient(lx,ly-lh-3,2,lx,ly-lh-3,60);beam.addColorStop(0,'#ffe08a88');beam.addColorStop(1,'#ffe08a00');g.fillStyle=beam;g.beginPath();g.arc(lx,ly-lh-3,60,0,TAU);g.fill();}
 // the sea down to the deck
 const sea=g.createLinearGradient(0,hz,0,h);sea.addColorStop(0,L.seaFar);sea.addColorStop(.35,L.sea);sea.addColorStop(1,L.seaDeep);g.fillStyle=sea;g.fillRect(0,hz,w,h-hz);
 g.strokeStyle=L.wave;g.lineWidth=1.6;g.lineCap='round';
 for(let i=0;i<46;i++){const y=hz+8+hash(i,11)*(lay.bottom-hz),x=(hash(i,12)*w+(s.calm?0:s.now*.012*(.5+hash(i,13))))%(w+40)-20,len=8+hash(i,14)*14;
  g.globalAlpha=.25+.45*(y-hz)/(h-hz);g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(x+len/2,y-3,x+len,y);g.stroke();}
 g.globalAlpha=1;
 // a line of the coast's own nets: floats from the cape
 g.fillStyle=L.float;for(let i=0;i<7;i++){const x=w*(.66+i*.05),y=hz+10+i*3;g.beginPath();g.arc(x,y,2.4,0,TAU);g.fill();}
 // a buoy with a bell to the left
 const bx=w*.1,by=hz+(lay.bottom-hz)*.55;g.fillStyle=L.float;g.beginPath();g.moveTo(bx-7,by);g.lineTo(bx-3,by-16);g.lineTo(bx+3,by-16);g.lineTo(bx+7,by);g.fill();
 g.fillStyle=L.tower;g.fillRect(bx-5,by-10,10,3);g.fillStyle=L.boatDark;g.beginPath();g.ellipse(bx,by,9,3,0,0,TAU);g.fill();
}
function gull(g,x,y,s,L,flap){
 const a=Math.sin(flap)*.5;
 g.strokeStyle=L.gullWing;g.lineWidth=Math.max(1.6,s*.16);g.lineCap='round';g.lineJoin='round';
 g.beginPath();g.moveTo(x-s,y-s*.25+a*s*.5);g.quadraticCurveTo(x-s*.45,y-s*.6-a*s*.4,x,y);g.quadraticCurveTo(x+s*.45,y-s*.6-a*s*.4,x+s,y-s*.25+a*s*.5);g.stroke();
 g.fillStyle=L.gull;g.beginPath();g.ellipse(x,y+1,s*.26,s*.14,0,0,TAU);g.fill();
}
function diveGull(g,x,y,s,L,f){            // a gull folded into a dive, head down, f 0..1 from high to the water
 const yy=y-s*3*(1-f);
 if(f<.95){g.strokeStyle=L.wave;g.lineWidth=1.4;g.globalAlpha=.6;for(const d of [-.22,.22]){g.beginPath();g.moveTo(x+d*s,yy-s*1.2);g.lineTo(x+d*s*.6,yy-s*2);g.stroke();}g.globalAlpha=1;}
 g.fillStyle=L.gullWing;
 for(const d of [-1,1]){g.beginPath();g.moveTo(x+d*s*.1,yy-s*.05);g.quadraticCurveTo(x+d*s*.5,yy-s*.55,x+d*s*.42,yy-s*1.1);g.lineTo(x+d*s*.08,yy-s*.42);g.closePath();g.fill();}
 g.fillStyle=L.gull;g.beginPath();g.ellipse(x,yy,s*.17,s*.46,0,0,TAU);g.fill();
 g.fillStyle=L.float;g.beginPath();g.moveTo(x-s*.07,yy+s*.38);g.lineTo(x,yy+s*.66);g.lineTo(x+s*.07,yy+s*.38);g.fill();
 if(f>.95){g.strokeStyle=L.spray;g.lineWidth=2;for(const a of [-1,-.4,.4,1]){g.beginPath();g.moveTo(x,y);g.lineTo(x+a*s*.6,y-s*.5);g.stroke();}}
}
function ripple(g,x,y,age,L,k,bold){        // age 0..1: a ring that widens and fades, a fin flicks at its birth
 const r=(16+64*age)*Math.max(.7,k*1.6);
 g.strokeStyle=L.shadow;g.globalAlpha=(1-age)*.35;g.lineWidth=bold?6:5;g.beginPath();g.ellipse(x,y+1.5,r,r*.42,0,0,TAU);g.stroke();
 g.strokeStyle=L.ripple;g.globalAlpha=(1-age);g.lineWidth=bold?4:3.2;g.beginPath();g.ellipse(x,y,r,r*.42,0,0,TAU);g.stroke();
 if(age<.35){g.globalAlpha=1-age/.35;g.fillStyle=L.fin;g.beginPath();g.moveTo(x-9,y+2);g.quadraticCurveTo(x,y-13,x+9,y+2);g.fill();
  g.fillStyle=L.spray;for(let i=0;i<4;i++){g.beginPath();g.arc(x+(i-1.5)*5,y-6-age*20*(1+i%2),1.6,0,TAU);g.fill();}}
 g.globalAlpha=1;
}
function netMesh(g,x,y,r,L,open){
 g.save();g.beginPath();g.ellipse(x,y,r,r*.45,0,0,TAU);g.clip();
 g.strokeStyle=L.net;g.globalAlpha=.85;g.lineWidth=1.2;
 for(let i=-r;i<=r;i+=r/5){g.beginPath();g.moveTo(x+i,y-r);g.lineTo(x+i+r*.4,y+r);g.stroke();g.beginPath();g.moveTo(x+i,y-r);g.lineTo(x+i-r*.4,y+r);g.stroke();}
 g.restore();g.globalAlpha=1;
 g.strokeStyle=L.netDark;g.lineWidth=2.4;g.beginPath();g.ellipse(x,y,r,r*.45,0,0,TAU);g.stroke();
 g.fillStyle=L.float;for(let i=0;i<10;i++){const a=i/10*TAU;g.beginPath();g.arc(x+Math.cos(a)*r,y+Math.sin(a)*r*.45,2.6,0,TAU);g.fill();}
}
function fishHaul(g,x,y,n,L){
 for(let i=0;i<n;i++){const fx=x+(hash(i,31)-.5)*40,fy=y+(hash(i,32)-.5)*14,a=(hash(i,33)-.5)*1.2;
  g.save();g.translate(fx,fy);g.rotate(a);g.fillStyle=L.fishBack;g.beginPath();g.ellipse(0,0,9,3.4,0,0,TAU);g.fill();
  g.beginPath();g.moveTo(8,0);g.lineTo(13,-4);g.lineTo(13,4);g.fill();g.fillStyle=L.fin;g.beginPath();g.ellipse(-1,1.2,6,1.4,0,0,TAU);g.fill();g.restore();}
}
function boatDeck(g,w,h,lay,L,s){
 // the bow of the boat from the stern: planks, the net pile, the rope coil; the throw starts here
 const y0=lay.bottom+6,cx=w/2;
 g.fillStyle=L.boatDark;g.beginPath();g.moveTo(cx-w*.46,h);g.lineTo(cx-w*.3,y0+8);g.quadraticCurveTo(cx,y0-14,cx+w*.3,y0+8);g.lineTo(cx+w*.46,h);g.fill();
 g.fillStyle=L.boat;g.beginPath();g.moveTo(cx-w*.42,h);g.lineTo(cx-w*.27,y0+14);g.quadraticCurveTo(cx,y0-4,cx+w*.27,y0+14);g.lineTo(cx+w*.42,h);g.fill();
 g.strokeStyle=L.boatDark;g.lineWidth=1.2;for(let i=1;i<6;i++){const t=i/6;g.beginPath();g.moveTo(cx-w*(.27+.15*t),y0+14+(h-y0-14)*t);g.lineTo(cx+w*(.27+.15*t),y0+14+(h-y0-14)*t);g.stroke();}
 g.strokeStyle=L.boatTrim;g.lineWidth=3;g.beginPath();g.moveTo(cx-w*.3,y0+8);g.quadraticCurveTo(cx,y0-14,cx+w*.3,y0+8);g.stroke();
 // the net pile on the left, a rope coil on the right
 const px=cx-w*.18,py=y0+lay.deck*.45;
 if(s.pile!==false){g.fillStyle=L.netDark;g.beginPath();g.ellipse(px,py+6,30,12,0,0,TAU);g.fill();netMesh(g,px,py,26,L,false);}
 g.strokeStyle=L.boatTrim;g.lineWidth=3;for(const r of [14,10,6]){g.beginPath();g.ellipse(cx+w*.18,py+4,r*1.6,r*.7,0,0,TAU);g.stroke();}
 return {x:px,y:py};
}
const toScreen=(lay,x,y)=>[lay.x+x*lay.k,lay.y+y*lay.k];
/* s: {night, calm, now, plan, round (index), t (ms since its start), ripples [{x,y,age}], gulls [{x,y,flap}], dive {x,y,f}|null,
 *     aim {x,y}|null, flight {x,y,f}|null, landed {x,y,catch}|null, rounds [{done, catch}] } */
export function drawShoalScene(g,w,h,s){
 const L=SHOAL_LOOK[s.night?'night':'day'],lay=shoalLayout(w,h);
 shoalBackdrop(g,w,h,lay,L,s);
 const k=lay.k;
 if(s.shoal){const [x,y]=toScreen(lay,s.shoal.x,s.shoal.y);g.fillStyle=L.shadow;g.globalAlpha=.32;
  const z=.65+.22*(s.shoal.w||2);for(let i=0;i<5+3*(s.shoal.w||2);i++){g.beginPath();g.ellipse(x+(hash(i,51)-.5)*44*z,y+(hash(i,52)-.5)*16*z,9*z,3.5*z,(hash(i,53)-.5)*.6,0,TAU);g.fill();}g.globalAlpha=1;}
 for(const r of s.ripples||[]){const [x,y]=toScreen(lay,r.x,r.y);ripple(g,x,y,r.age,L,k,s.contrast);}
 if(s.landed){const [x,y]=toScreen(lay,s.landed.x,s.landed.y);netMesh(g,x,y,110*k,L,true);if(s.landed.catch)fishHaul(g,x,y-4,Math.round(s.landed.catch/120),L);}
 for(const b of s.gulls||[]){const [x,y]=toScreen(lay,b.x,b.y);gull(g,x,y,15,L,b.flap);}
 if(s.dive){const [x,y]=toScreen(lay,s.dive.x,s.dive.y);diveGull(g,x,y,14,L,s.dive.f);}
 const pile=boatDeck(g,w,h,lay,L,{pile:!s.flight&&!s.landed});
 if(s.aim&&!s.flight&&!s.landed){const [x,y]=toScreen(lay,s.aim.x,s.aim.y);
  for(const [col,lw] of [[L.aimEdge,4],[L.aim,2.2]]){g.strokeStyle=col;g.lineWidth=lw;g.setLineDash([6,5]);g.beginPath();g.ellipse(x,y,110*k,110*k*.45,0,0,TAU);g.stroke();
   g.beginPath();g.moveTo(pile.x,pile.y-10);g.quadraticCurveTo((pile.x+x)/2,Math.min(pile.y,y)-90,x,y);g.stroke();}g.setLineDash([]);}
 if(s.flight){const [x,y]=toScreen(lay,s.flight.x,s.flight.y),f=s.flight.f,mx=(pile.x+x)/2,my=Math.min(pile.y,y)-90;
  const bx=(1-f)*(1-f)*pile.x+2*(1-f)*f*mx+f*f*x,by=(1-f)*(1-f)*(pile.y-10)+2*(1-f)*f*my+f*f*y;
  g.strokeStyle=L.netDark;g.lineWidth=1.5;g.setLineDash([3,4]);g.beginPath();g.moveTo(pile.x,pile.y-10);g.quadraticCurveTo(mx,my,bx,by);g.stroke();g.setLineDash([]);
  netMesh(g,bx,by,(30+80*f)*k*1.2,L,true);}
 // the rounds: five fish on the sky band, filled by the share caught
 const rs=s.rounds||[],fs=12;g.fillStyle=s.night?'#0b1a26cc':'#ffffffcc';rr(g,6,6,154,44,10);g.fill();
 g.font=`650 ${fs}px system-ui`;g.fillStyle=s.night?'#e8f1f2':'#22333a';g.textAlign='left';g.fillText('Заходы косяка',14,21);
 rs.forEach((r,i)=>{const x=14+i*28,y=36;g.globalAlpha=r.done?1:.5;g.fillStyle=r.done?(r.catch>=600?L.ok:L.fishBack):L.fishBack;
  g.beginPath();g.ellipse(x+9,y,9,4,0,0,TAU);g.fill();g.beginPath();g.moveTo(x+17,y);g.lineTo(x+22,y-4);g.lineTo(x+22,y+4);g.fill();
  if(i===s.round&&!r.done){g.globalAlpha=1;g.strokeStyle=s.night?'#e8f1f2':'#22333a';g.lineWidth=1.5;g.beginPath();g.ellipse(x+11,y,14,8,0,0,TAU);g.stroke();}
  g.globalAlpha=1;});
}

const PACK_LOOK = {
 day: {sky: ['#f1d9aa', '#f8ecd2'], dune: '#e6c48a', duneFar: '#edd3a1', duneDark: '#d3ab6d', sand: '#ecd5a4', sandLine: '#d9bb83',
  tent: '#c6563c', tentStripe: '#f2e2b8', pole: '#7a5a3a', palm: '#6f8f4f', trunk: '#8a6a44',
  camel: '#c99a5e', camelDark: '#a87a44', camelLight: '#ddb57c', hoof: '#6e5236', saddle: '#7d4f2e', saddleLight: '#a9713f', rope: '#b9955a',
  basket: '#b8864c', basketDark: '#8c6236', basketLight: '#d6a868', slot: '#7c5a36', slotRing: '#fff3c4',
  carpet: '#a8382c', carpetBorder: '#e0b24a', carpetDark: '#7f2a22', roll: '#3f6d93', rollDark: '#28496a',
  tag: '#ffffff', tagText: '#2b2118', ok: '#3f8f4e', warn: '#e7a72c', bad: '#d8452f', text: '#3b2a1a'},
 night: {sky: ['#1d2c44', '#33475e'], dune: '#5a4c3a', duneFar: '#4b4335', duneDark: '#463a2c', sand: '#5c4f3c', sandLine: '#4a3f30',
  tent: '#7d3a2c', tentStripe: '#9c8c6a', pole: '#4a3826', palm: '#34503a', trunk: '#4d3d2a',
  camel: '#8a6b47', camelDark: '#6a5034', camelLight: '#a5835a', hoof: '#3d2e1f', saddle: '#5a3a22', saddleLight: '#7a5232', rope: '#9c8458',
  basket: '#7d5e3a', basketDark: '#5c432a', basketLight: '#9a774b', slot: '#3e2e1e', slotRing: '#fff3c4',
  carpet: '#6e2a22', carpetBorder: '#a8873c', carpetDark: '#521e18', roll: '#4f7ea6', rollDark: '#2f5274',
  tag: '#f6f0dc', tagText: '#1f1810', ok: '#7fd18e', warn: '#ffcf3d', bad: '#ff7d5c', text: '#f3ead2'}
};
// kinds of bundles: weight, fragile, name
const PACK_INFO = {
 saffron: {w: 1, fragile: false, name: 'Мешочек шафрана'},
 dishes: {w: 2, fragile: true, name: 'Короб с посудой'},
 silk: {w: 2, fragile: false, name: 'Тюк шёлка'},
 carpet: {w: 3, fragile: false, name: 'Скатка ковра'},
 spice: {w: 3, fragile: false, name: 'Ящик пряностей'},
 oil: {w: 4, fragile: true, name: 'Кувшин масла'},
 pot: {w: 5, fragile: false, name: 'Медный котёл'}
};

/* ---------------------------------------------------------------- bundles: drawn centred on (0, 0), size s */
function packShade(g, L, s) { g.fillStyle = '#00000022'; g.beginPath(); g.ellipse(0, s * .4, s * .38, s * .08, 0, 0, TAU); g.fill(); }
const PACK_BUNDLE = {
 saffron(g, s, L, night) {                       // a small burlap sack tied at the top, red-orange stigmas peeking out
  g.fillStyle = night ? '#9c8458' : '#d9b77a'; g.strokeStyle = night ? '#6e5a38' : '#a88a52'; g.lineWidth = 1.4;
  g.beginPath(); g.moveTo(-s * .16, -s * .18); g.quadraticCurveTo(-s * .34, s * .05, -s * .26, s * .34); g.lineTo(s * .26, s * .34);
  g.quadraticCurveTo(s * .34, s * .05, s * .16, -s * .18); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = night ? '#a8432e' : '#d8552f'; for (let k = -2; k <= 2; k++) { g.beginPath(); g.ellipse(k * s * .045, -s * .24 - Math.abs(k) * -s * .01, s * .025, s * .07, k * .3, 0, TAU); g.fill(); }
  g.strokeStyle = night ? '#4a3826' : '#7a5a3a'; g.lineWidth = 2; g.beginPath(); g.moveTo(-s * .17, -s * .17); g.lineTo(s * .17, -s * .17); g.stroke();
  g.fillStyle = night ? '#a8432e' : '#d8552f'; g.beginPath(); g.arc(0, s * .1, s * .08, 0, TAU); g.fill();   // the crocus stamp
 },
 dishes(g, s, L, night) {                        // a crate with plate rims over the edge
  g.fillStyle = night ? '#e8e2d0' : '#ffffff'; g.strokeStyle = night ? '#9a9482' : '#b8b2a0'; g.lineWidth = 1.2;
  for (let k = -1; k <= 1; k++) { g.beginPath(); g.ellipse(k * s * .12, -s * .14, s * .1, s * .14, 0, Math.PI, TAU); g.fill(); g.stroke(); }
  g.fillStyle = L.basketLight; rr(g, -s * .32, -s * .14, s * .64, s * .46, 3); g.fill();
  g.strokeStyle = L.basketDark; g.lineWidth = 1.4; g.stroke();
  g.beginPath(); for (const y of [-.0, .16]) { g.moveTo(-s * .32, y * s); g.lineTo(s * .32, y * s); } g.stroke();
 },
 silk(g, s, L, night) {                          // a bale lying on its side, twine bands
  g.fillStyle = night ? '#bdb398' : '#efe3c2'; g.strokeStyle = night ? '#857c64' : '#c2b48c'; g.lineWidth = 1.4;
  rr(g, -s * .34, -s * .18, s * .68, s * .46, s * .2); g.fill(); g.stroke();
  g.fillStyle = night ? '#d6cfb6' : '#fbf5e2'; rr(g, -s * .28, -s * .14, s * .3, s * .12, s * .06); g.fill();
  g.strokeStyle = L.rope; g.lineWidth = 2.2; for (const x of [-.14, .14]) { g.beginPath(); g.moveTo(x * s, -s * .18); g.lineTo(x * s, s * .28); g.stroke(); }
 },
 carpet(g, s, L, night) {                        // a rolled indigo carpet (not the red of the rug under the pile), a spiral at the near end
  g.fillStyle = L.roll; rr(g, -s * .36, -s * .12, s * .62, s * .38, s * .19); g.fill();
  g.strokeStyle = L.carpetBorder; g.lineWidth = 1.6; for (const x of [-.22, -.02, .14]) { g.beginPath(); g.moveTo(x * s, -s * .12); g.lineTo(x * s, s * .26); g.stroke(); }
  g.fillStyle = L.rollDark; g.beginPath(); g.ellipse(s * .26, s * .07, s * .12, s * .19, 0, 0, TAU); g.fill();
  g.strokeStyle = L.carpetBorder; g.lineWidth = 1.3; g.beginPath(); for (let a = 0; a < TAU * 2.2; a += .3) { const r = s * .015 + a * s * .0075; g.lineTo(s * .26 + Math.cos(a) * r * .65, s * .07 + Math.sin(a) * r); } g.stroke();
 },
 spice(g, s, L, night) {                         // an open crate with three heaps of spice
  const heaps = night ? ['#a8432e', '#b89a3a', '#6e4a2e'] : ['#d8552f', '#e7c24a', '#8a5a34'];
  heaps.forEach((c, k) => { g.fillStyle = c; g.beginPath(); g.ellipse((k - 1) * s * .19, -s * .1, s * .1, s * .09, 0, Math.PI, TAU); g.fill(); });
  g.fillStyle = L.basket; rr(g, -s * .32, -s * .1, s * .64, s * .42, 3); g.fill(); g.strokeStyle = L.basketDark; g.lineWidth = 1.4; g.stroke();
  g.beginPath(); g.moveTo(-s * .32, s * .1); g.lineTo(s * .32, s * .1); g.moveTo(-s * .1, -s * .1); g.lineTo(-s * .1, s * .32); g.moveTo(s * .1, -s * .1); g.lineTo(s * .1, s * .32); g.stroke();
 },
 oil(g, s, L, night) {                           // a clay jug with two handles and a stopper
  g.fillStyle = night ? '#b0663e' : '#c46a3e'; g.strokeStyle = night ? '#2e1810' : '#8e4526'; g.lineWidth = 1.4;
  g.beginPath(); g.moveTo(-s * .08, -s * .3); g.quadraticCurveTo(-s * .1, -s * .18, -s * .26, -s * .02); g.quadraticCurveTo(-s * .34, s * .24, -s * .12, s * .34);
  g.lineTo(s * .12, s * .34); g.quadraticCurveTo(s * .34, s * .24, s * .26, -s * .02); g.quadraticCurveTo(s * .1, -s * .18, s * .08, -s * .3); g.closePath(); g.fill(); g.stroke();
  g.lineWidth = 2; for (const sg of [-1, 1]) { g.beginPath(); g.moveTo(sg * s * .08, -s * .24); g.quadraticCurveTo(sg * s * .3, -s * .26, sg * s * .24, -s * .06); g.stroke(); }
  g.fillStyle = night ? '#6a5034' : '#a87a44'; rr(g, -s * .07, -s * .38, s * .14, s * .09, 2); g.fill();
  g.strokeStyle = night ? '#c48a5a' : '#e69a6a'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(-s * .18, s * .04); g.quadraticCurveTo(-s * .2, s * .16, -s * .12, s * .26); g.stroke();
 },
 pot(g, s, L, night) {                           // a copper cauldron with a lid and a bail handle
  g.strokeStyle = night ? '#5a3a22' : '#7a4a26'; g.lineWidth = 2; g.beginPath(); g.arc(0, -s * .08, s * .3, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
  g.fillStyle = night ? '#9a5a30' : '#c8743a'; g.beginPath(); g.moveTo(-s * .34, -s * .06); g.quadraticCurveTo(-s * .36, s * .34, 0, s * .34); g.quadraticCurveTo(s * .36, s * .34, s * .34, -s * .06); g.closePath(); g.fill();
  g.strokeStyle = night ? '#6a3a1c' : '#8e4a22'; g.lineWidth = 1.4; g.stroke();
  g.fillStyle = night ? '#b87444' : '#e0965a'; g.beginPath(); g.ellipse(0, -s * .06, s * .34, s * .08, 0, 0, TAU); g.fill(); g.stroke();
  g.fillStyle = night ? '#6a3a1c' : '#8e4a22'; g.beginPath(); g.arc(0, -s * .12, s * .045, 0, TAU); g.fill();
  g.strokeStyle = night ? '#d8a070' : '#f2b884'; g.lineWidth = 2; g.beginPath(); g.moveTo(-s * .24, s * .04); g.quadraticCurveTo(-s * .25, s * .18, -s * .16, s * .26); g.stroke();
 }
};
function packGlass(g, x, y, r, col) {                // «хрупкое»: the wine-glass sign of shipping labels, the bowl filled
 g.fillStyle = col; g.beginPath(); g.moveTo(x - r * .55, y - r); g.quadraticCurveTo(x - r * .55, y, x, y + r * .1); g.quadraticCurveTo(x + r * .55, y, x + r * .55, y - r); g.closePath(); g.fill();
 g.strokeStyle = col; g.lineWidth = Math.max(1.6, r * .28); g.beginPath(); g.moveTo(x - r * .55, y - r); g.quadraticCurveTo(x - r * .55, y, x, y + r * .1);
 g.quadraticCurveTo(x + r * .55, y, x + r * .55, y - r); g.moveTo(x, y + r * .1); g.lineTo(x, y + r * .8); g.moveTo(x - r * .4, y + r * .8); g.lineTo(x + r * .4, y + r * .8); g.stroke();
}
function drawPackBundle(g, kind, x, y, s, L, opt = {}) {
 g.save(); g.translate(x, y);
 if (opt.lift) { g.translate(0, -s * .1); }
 packShade(g, L, s);
 PACK_BUNDLE[kind](g, s, L, opt.night);
 const K = PACK_INFO[kind], r = Math.max(8, s * .17);
 // the weight tag: a big digit on a white disc, top right; legible at a glance
 g.fillStyle = L.tag; g.strokeStyle = L.tagText; g.lineWidth = opt.contrast ? 2 : 1.2;
 g.beginPath(); g.arc(s * .3, -s * .3, r, 0, TAU); g.fill(); g.stroke();
 g.fillStyle = L.tagText; g.font = `800 ${Math.round(r * 1.45)}px system-ui,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
 g.fillText(String(K.w), s * .3, -s * .3 + 1);
 if (K.fragile) { g.fillStyle = L.tag; g.beginPath(); g.arc(-s * .3, -s * .3, r, 0, TAU); g.fill(); g.strokeStyle = L.bad; g.lineWidth = opt.contrast ? 2.6 : 2; g.stroke(); packGlass(g, -s * .3, -s * .33, r * .62, L.bad); }
 if (opt.cracked) { g.strokeStyle = L.bad; g.lineWidth = 2.2; g.beginPath(); g.moveTo(-s * .2, -s * .1); g.lineTo(-s * .05, s * .05); g.lineTo(-s * .12, s * .14); g.lineTo(s * .06, s * .3); g.stroke(); }
 g.restore();
}

/* ---------------------------------------------------------------- the scene */
function packBackdrop(g, w, h, band, ground, L, night) {
 const sky = g.createLinearGradient(0, 0, 0, band); sky.addColorStop(0, L.sky[0]); sky.addColorStop(1, L.sky[1]); g.fillStyle = sky; g.fillRect(0, 0, w, band + 4);
 if (night) {
  g.fillStyle = '#f3edc8'; g.beginPath(); g.arc(w * .14, band * .3, 10, 0, TAU); g.fill(); g.fillStyle = L.sky[0]; g.beginPath(); g.arc(w * .14 + 5, band * .27, 9, 0, TAU); g.fill();
  g.fillStyle = '#f3edc8'; for (let i = 0; i < 18; i++) { g.globalAlpha = .4 + hash(i, 4) * .5; g.fillRect(hash(i, 1) * w, hash(i, 2) * band * .7, 1.6, 1.6); } g.globalAlpha = 1;
 } else { g.fillStyle = '#fff4cf'; g.beginPath(); g.arc(w * .14, band * .32, 13, 0, TAU); g.fill(); }
 // far dunes, the caravan camp (striped tents, a palm), near dunes
 g.fillStyle = L.duneFar; g.beginPath(); g.moveTo(0, band * .78); const far = x => band * .74 - Math.sin(x * .012 + 1) * band * .1; for (let x = 0; x < w; x += 20) g.lineTo(x, far(x)); g.lineTo(w, far(w)); g.lineTo(w, band + 4); g.lineTo(0, band + 4); g.fill();
 const tent = (x, y, s) => {
  g.fillStyle = L.tent; g.beginPath(); g.moveTo(x - s, y); g.lineTo(x, y - s * .9); g.lineTo(x + s, y); g.closePath(); g.fill();
  g.strokeStyle = L.tentStripe; g.lineWidth = Math.max(1.2, s * .12); for (const k of [-.45, .45]) { g.beginPath(); g.moveTo(x + k * s * .2, y - s * .82); g.lineTo(x + k * s, y); g.stroke(); }
  g.fillStyle = night ? '#ffcf6a' : '#5a2e1c'; g.beginPath(); g.moveTo(x - s * .18, y); g.lineTo(x, y - s * .4); g.lineTo(x + s * .18, y); g.fill();
  if (night) { g.globalAlpha = .35; g.fillStyle = '#ffcf6a'; g.beginPath(); g.arc(x, y - s * .15, s * .55, 0, TAU); g.fill(); g.globalAlpha = 1; }
 };
 tent(w * .7, band * .8, 15); tent(w * .82, band * .83, 11); tent(w * .58, band * .84, 9);
 const px = w * .92, py = band * .86;
 g.strokeStyle = L.trunk; g.lineWidth = 3; g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo(px - 3, py - 18, px + 2, py - 32); g.stroke();
 g.fillStyle = L.palm; for (const a of [-2.6, -2.1, -1.5, -.9, -.4]) { g.beginPath(); g.ellipse(px + 2 + Math.cos(a) * 9, py - 32 + Math.sin(a) * 5 + 3, 11, 3, a + Math.PI / 2 + (a < -1.5 ? .5 : -.5), 0, TAU); g.fill(); }
 g.fillStyle = L.dune; g.beginPath(); g.moveTo(0, band); const dune = x => band - Math.sin(x * .018 + 2.2) * 7 - 4; for (let x = 0; x < w; x += 16) g.lineTo(x, dune(x)); g.lineTo(w, dune(w)); g.lineTo(w, ground); g.lineTo(0, ground); g.fill();
 const sand = g.createLinearGradient(0, band, 0, h); sand.addColorStop(0, L.dune); sand.addColorStop(1, L.sand); g.fillStyle = sand; g.fillRect(0, band + 2, w, h - band);
 g.strokeStyle = L.sandLine; g.lineWidth = 1.2; for (let i = 0; i < 14; i++) { const x = hash(i, 5) * w, y = band + 14 + hash(i, 6) * (h - band - 20); g.beginPath(); g.moveTo(x - 12, y); g.quadraticCurveTo(x, y - 3, x + 12, y); g.stroke(); }
}

function packLayout(w, h) {
 // sky band, then the camel (4.5 nests high from the panniers' top to the hooves), then the carpet of two rows; it fits the
 // width and the height of the stage, the spare height goes above and below the camel
 const band = Math.round(Math.min(120, h * .17)), pile = Math.floor(Math.min(52, (w - 28) / 7.3, h * .1));
 const c = Math.max(24, Math.floor(Math.min(60, (w - 28) / 5.6, (h - band - pile * 2.3 - 64) / 4.5))), body = Math.round(c * 1.6), cx = w / 2;
 const spare = Math.max(0, h - band - (c * 4.5 + 18 + 26 + pile * 2.3 + 10));
 const ground = Math.round(band + spare * .5 + c * 4.5 + 18), top = ground - c * 4.25, py = ground + 26;   // top: the panniers' top
 return {band, c, body, ground, cx, top, pile, px: (w - pile * 7) / 2, py};
}
function packSlot(lay, side, col, tier) {           // side 0 left, 1 right; col 0 at the camel's side, 1 outer; tier 0 bottom
 const {c, body, cx, top} = lay, dx = body / 2 + c * col + c / 2;
 return {x: cx + (side ? dx : -dx), y: top + c * (2 - tier) + c / 2};
}
function packPileAt(lay, i) { return {x: lay.px + (i % 7 + .5) * lay.pile, y: lay.py + (Math.floor(i / 7) + .5) * lay.pile * 1.1}; }

function packCamel(g, lay, L) {
 // the camel from behind: legs, body, the hump with the saddle frame, the neck and head over the hump, the tail
 const {c, body, cx, ground, top} = lay, by = top + c * 1.4, legTop = top + c * 2.6;
 for (const sg of [-1, 1]) {
  const x = cx + sg * body * .24;
  g.fillStyle = L.camelDark; g.beginPath(); g.moveTo(x - c * .16, legTop); g.lineTo(x - c * .11, ground - c * .1); g.lineTo(x + c * .11, ground - c * .1); g.lineTo(x + c * .16, legTop); g.closePath(); g.fill();
  g.fillStyle = L.camel; g.beginPath(); g.ellipse(x, legTop + (ground - legTop) * .48, c * .15, c * .12, 0, 0, TAU); g.fill();        // knee
  g.fillStyle = L.hoof; g.beginPath(); g.ellipse(x, ground - c * .06, c * .2, c * .09, 0, 0, TAU); g.fill();
 }
 g.fillStyle = L.camel; g.beginPath(); g.ellipse(cx, by + c * .55, body * .52, c * 1.25, 0, 0, TAU); g.fill();
 g.fillStyle = L.camelLight; g.beginPath(); g.ellipse(cx - body * .16, by + c * .1, body * .18, c * .55, -.2, 0, TAU); g.fill();
 g.fillStyle = L.camel; g.beginPath(); g.ellipse(cx, by - c * .6, body * .36, c * .62, 0, Math.PI, TAU); g.fill();                     // hump
 g.strokeStyle = L.camelDark; g.lineWidth = 2.4; g.lineCap = 'round'; g.beginPath(); g.moveTo(cx, by + c * 1.3); g.quadraticCurveTo(cx + c * .08, by + c * 1.7, cx - c * .02, by + c * 1.95); g.stroke();
 g.fillStyle = L.camelDark; g.beginPath(); g.ellipse(cx - c * .02, by + c * 2.02, c * .07, c * .12, 0, 0, TAU); g.fill();           // tail tuft
 // neck and head peeking over the hump, ears out
 g.fillStyle = L.camelDark; g.beginPath(); g.ellipse(cx, by - c * 1.28, c * .22, c * .3, 0, 0, TAU); g.fill();
 for (const sg of [-1, 1]) { g.beginPath(); g.ellipse(cx + sg * c * .26, by - c * 1.44, c * .1, c * .05, sg * .5, 0, TAU); g.fill(); }
 // saddle: two crossed bars over the hump and a blanket
 g.fillStyle = L.carpet; rr(g, cx - body * .42, by - c * .42, body * .84, c * .5, 6); g.fill();
 g.strokeStyle = L.carpetBorder; g.lineWidth = 1.6; g.beginPath(); g.moveTo(cx - body * .38, by - c * .02); g.lineTo(cx + body * .38, by - c * .02); g.stroke();
 g.strokeStyle = L.saddle; g.lineWidth = 4.5; for (const sg of [-1, 1]) { g.beginPath(); g.moveTo(cx - sg * body * .3, by - c * .95); g.lineTo(cx + sg * body * .5, by - c * .2); g.stroke(); }
 g.strokeStyle = L.saddleLight; g.lineWidth = 1.5; for (const sg of [-1, 1]) { g.beginPath(); g.moveTo(cx - sg * body * .3, by - c * .98); g.lineTo(cx + sg * body * .5, by - c * .23); g.stroke(); }
}
function packPannier(g, lay, side, L, s) {
 // a woven basket of 2×3 nests hanging from the saddle bar by ropes; empty nests are dark, the next free nest of the
 // player's own side has a dashed ring
 const {c, body, cx, top} = lay, x0 = side ? cx + body / 2 : cx - body / 2 - 2 * c;
 g.strokeStyle = L.rope; g.lineWidth = 2.2; for (const k of [.15, .85]) { g.beginPath(); g.moveTo(cx + (side ? 1 : -1) * body * .44, top - c * .5); g.lineTo(x0 + 2 * c * k, top); g.stroke(); }
 g.fillStyle = '#00000020'; rr(g, x0 - 3, top + 3, 2 * c + 6, 3 * c + 6, 10); g.fill();
 g.fillStyle = L.basket; rr(g, x0 - 4, top - 4, 2 * c + 8, 3 * c + 8, 10); g.fill(); g.strokeStyle = L.basketDark; g.lineWidth = s.contrast ? 3 : 2; g.stroke();
 g.strokeStyle = L.basketLight; g.lineWidth = 1; g.globalAlpha = .7;                                           // weave hatch
 for (let y = top + 4; y < top + 3 * c; y += 7) { g.beginPath(); g.moveTo(x0, y); for (let x = x0; x <= x0 + 2 * c; x += 8) g.lineTo(x, y + ((x - x0) / 8 % 2 ? 2 : 0)); g.stroke(); }
 g.globalAlpha = 1;
 for (let col = 0; col < 2; col++) for (let tier = 0; tier < 3; tier++) {
  const r = packSlot(lay, side, col, tier), bundle = s.loaded[side][col][tier];
  g.fillStyle = L.slot; g.globalAlpha = bundle ? .35 : .55; rr(g, r.x - c / 2 + 4, r.y - c / 2 + 4, c - 8, c - 8, 8); g.fill(); g.globalAlpha = 1;
  const at = (o) => o && o.side === side && o.col === col && o.tier === tier;
  if (bundle) {
   const up = s.loaded[side][col][tier + 1], cracked = !!up && PACK_INFO[bundle].fragile && PACK_INFO[up].w > PACK_INFO[bundle].w;
   const d = at(s.drop) ? s.drop.p : 1, y = r.y + 2 - (1 - d) * (1 - d) * c * 1.6;           // a bundle just put in drops into its nest
   drawPackBundle(g, bundle, r.x, y, c * .92, L, {night: s.night, contrast: s.contrast, cracked});
   if (at(s.last)) { g.strokeStyle = L.slotRing; g.lineWidth = 2.4; rr(g, r.x - c / 2 + 3, r.y - c / 2 + 3, c - 6, c - 6, 9); g.stroke(); }   // the neighbour's last bundle
  } else if (side === s.mySide && s.myTurn && (tier === 0 || s.loaded[side][col][tier - 1])) {
   const aim = s.picked != null || s.focusCol === col;
   if (aim) { g.fillStyle = L.slotRing; g.globalAlpha = s.focusCol === col ? .45 : .25; rr(g, r.x - c / 2 + 4, r.y - c / 2 + 4, c - 8, c - 8, 8); g.fill(); g.globalAlpha = 1; }
   g.strokeStyle = L.slotRing; g.lineWidth = s.focusCol === col ? 3.4 : 2.4; g.setLineDash([6, 4]); rr(g, r.x - c / 2 + 5, r.y - c / 2 + 5, c - 10, c - 10, 8); g.stroke(); g.setLineDash([]);
  }
 }
}
function packGauge(g, lay, w, tilt, L, s) {
 // a little balance needle over the camel: green in the middle, amber, red at the ends; reads the current tilt
 const x = lay.cx, y = lay.band * .62, r = Math.min(46, lay.band * .5), a0 = Math.PI * 1.22, a1 = Math.PI * 1.78, k = Math.max(-1, Math.min(1, tilt / 12));
 g.fillStyle = s.night ? '#00000055' : '#ffffffaa'; g.beginPath(); g.arc(x, y, r + 8, Math.PI, TAU); g.closePath(); g.fill();
 const arc = (from, to, col) => { g.strokeStyle = col; g.lineWidth = 7; g.beginPath(); g.arc(x, y, r, from, to); g.stroke(); };
 const mid = (a0 + a1) / 2, span = (a1 - a0) / 2;
 arc(a0, mid - span * .55, L.bad); arc(mid - span * .55, mid - span * .2, L.warn); arc(mid - span * .2, mid + span * .2, L.ok); arc(mid + span * .2, mid + span * .55, L.warn); arc(mid + span * .55, a1, L.bad);
 const a = mid - k * span;                                 // left heavier → needle to the left
 g.strokeStyle = L.text; g.lineWidth = 3; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * (r - 4), y + Math.sin(a) * (r - 4)); g.stroke();
 g.fillStyle = L.text; g.beginPath(); g.arc(x, y, 4, 0, TAU); g.fill();
 g.font = '700 12px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
 g.fillText(tilt === 0 ? 'ровно' : `крен ${Math.abs(tilt)} ${tilt > 0 ? '◀' : '▶'}`, x, y + 16);
}
function drawPackScene(g, w, h, s) {
 const L = PACK_LOOK[s.night ? 'night' : 'day'], lay = packLayout(w, h), tilt = packTilt(s.loaded);
 packBackdrop(g, w, h, lay.band, lay.ground, L, s.night);
 // names of the two sides over the panniers
 g.font = '700 13px system-ui,sans-serif'; g.textBaseline = 'alphabetic';
 for (const side of [0, 1]) {
  const x = side ? lay.cx + lay.body / 2 + lay.c : lay.cx - lay.body / 2 - lay.c;
  const tw = g.measureText(s.names[side]).width + 18, y = lay.top - lay.c * .78;
  g.fillStyle = side === s.mySide ? L.tag : L.basketLight; rr(g, x - tw / 2, y - 14, tw, 20, 10); g.fill();
  g.strokeStyle = L.basketDark; g.lineWidth = 1.2; g.stroke();
  g.fillStyle = L.tagText; g.textAlign = 'center'; g.fillText(s.names[side], x, y + 1);
 }
 // the camel and its panniers lean with the tilt, around the point between the hooves
 const ang = -Math.max(-12, Math.min(12, tilt)) * .011;
 g.save(); g.translate(lay.cx, lay.ground); g.rotate(ang); g.translate(-lay.cx, -lay.ground);
 g.fillStyle = '#00000024'; g.beginPath(); g.ellipse(lay.cx, lay.ground - 2, lay.body * .9, 8, 0, 0, TAU); g.fill();
 packCamel(g, lay, L); packPannier(g, lay, 0, L, s); packPannier(g, lay, 1, L, s);
 g.restore();
 packGauge(g, lay, w, tilt, L, s);
 // the carpet with the pile; taken bundles leave a faint print
 const {px, py, pile} = lay;
 g.fillStyle = '#00000022'; rr(g, px - 10, py - 6, pile * 7 + 20, pile * 2.2 + 16, 10); g.fill();
 g.fillStyle = L.carpet; rr(g, px - 10, py - 10, pile * 7 + 20, pile * 2.2 + 16, 10); g.fill();
 g.strokeStyle = L.carpetBorder; g.lineWidth = 2; rr(g, px - 5, py - 5, pile * 7 + 10, pile * 2.2 + 6, 7); g.stroke();
 g.fillStyle = L.carpetBorder; for (let i = 0; i < 16; i++) { const x = px - 5 + (pile * 7 + 10) * (i + .5) / 16; for (const y of [py - 10, py + pile * 2.2 + 6]) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + 3, y + 2); g.lineTo(x, y + 4); g.lineTo(x - 3, y + 2); g.fill(); } }
 s.pile.forEach((kind, i) => {
  const r = packPileAt(lay, i);
  if (s.taken.has(i)) { g.fillStyle = L.carpetDark; g.globalAlpha = .55; g.beginPath(); g.ellipse(r.x, r.y + pile * .2, pile * .3, pile * .1, 0, 0, TAU); g.fill(); g.globalAlpha = 1; return; }
  if (s.picked === i) { g.strokeStyle = L.slotRing; g.lineWidth = 3; rr(g, r.x - pile / 2 + 2, r.y - pile / 2 - 3, pile - 4, pile - 2, 9); g.stroke(); }
  drawPackBundle(g, kind, r.x, r.y, pile * .9, L, {night: s.night, contrast: s.contrast, lift: s.picked === i});
 });
}

/* ================================================================ «Вьюк на двоих»: the overlay
 * Not a timed game: two neighbours take turns over the hours of the work. A move is a bundle on the carpet, then a column of the
 * player's own pannier; it goes to the server at once (opts.onMove(bundle, col) -> Promise<boolean>) and the neighbour gets an
 * event. While it is the neighbour's turn the window asks the server every few seconds (opts.refresh) and shows the move when
 * it comes. opts.tripNow() is the live trip after every refresh. */
const PACK_HELP='Ходите по очереди. Коснись тюка на ковре, потом столбца своего вьюка — тюк ляжет на нижнее свободное место. Верблюд должен стоять ровно, тяжёлое — внизу, а на хрупкое (красный бокал) не клади тяжелее.';
const hm=sec=>{sec=Math.max(0,Math.floor(sec));const h=Math.floor(sec/3600),m=Math.floor(sec%3600/60);return h?`${h} ч ${m} мин`:`${Math.max(1,m)} мин`;};
const bundleWord=n=>n%10===1&&n%100!==11?'тюк':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'тюка':'тюков';
export function openPackGame(opts){
 const trip0=opts.trip,rules={land:LAND,...(opts.rules||{})},P=PR(rules),plan=trip0.game.plan,side=trip0.game.side,all=packMoves(rules);
 if(plan.v!==P.v)throw new Error('old pack plan');
 const name=opts.itemName||(id=>id),prev=document.activeElement,inerted=[],mate=trip0.partner_name||'Сосед';
 let closed=false,sending=false,raf=0,srTimer=0,layoutTimer=0,pollTimer=0,statusKey='',picked=null,focusCol=-1,shownDone=false,introOpen=false;
 let seen=trip0.game.moves.length,drop=null;
 const title=`Вьюк на двоих: ${opts.route?.name||''}`;
 const root=node('div','fg-overlay tg-overlay land-game land-pack');root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label',title);
 const top=node('div','fg-top'),head=node('strong','',title),timer=node('span','fg-timer'),close=btn('×','fg-close',()=>finishClose());
 close.setAttribute('aria-label','Закрыть');timer.title='Сколько ещё идёт работа';top.append(head,timer,close);
 const stage=node('div','fg-stage'),canvas=node('canvas','fg-canvas');canvas.tabIndex=0;stage.append(canvas);
 canvas.setAttribute('aria-label','Верблюд с двумя вьюками и куча тюков на ковре: стрелки влево и вправо выбирают тюк, вверх и вниз — столбец, Enter кладёт');
 const hud=node('div','fg-hud'),forecast=node('div','fg-forecast'),stat=node('div','fg-stat'),help=node('p','fg-help',PACK_HELP),status=node('div','fg-status');
 status.setAttribute('role','status');hud.append(forecast,stat,help,status);
 const sr=node('div','fg-sr');sr.setAttribute('role','status');sr.setAttribute('aria-live','polite');
 const controls=node('div','fg-controls tg-controls'),act=btn('Вернусь позже','fg-act secondary tg-big',()=>finishClose());
 act.title='Закрыть окно: ход соседа придёт событием, погрузка подождёт';
 controls.append(act);root.append(top,stage,hud,controls,sr);document.body.append(root);document.body.classList.add('fg-open');
 for(const el of [...document.body.children])if(el!==root&&!el.inert){el.inert=true;inerted.push(el);}
 let size={w:300,h:300,dpr:1};
 const say=(text,bad=false)=>{const key=text+'|'+bad;if(key===statusKey)return;statusKey=key;status.textContent=text;status.classList.toggle('bad',bad);};
 const announce=text=>{clearTimeout(srTimer);srTimer=setTimeout(()=>{srTimer=0;if(!closed)sr.textContent=text;},400);};
 const buzz=n=>{try{if(!reducedMotion())navigator.vibrate?.(n);}catch{}};
 const setText=(el,x)=>{if(el.textContent!==x)el.textContent=x;};
 const kindName=k=>PACK_INFO[k]?.name||k;
 const live=()=>{const t=opts.tripNow?.();return t&&t.game&&t.game.kind==='pack'?t:null;};
 function view(){
  const t=live(),g=(t||trip0).game,st=packState(plan,g.moves,rules)||packState(plan,[],rules),left=g.expires_at-(opts.serverNow?.()??0);
  const open=!!t&&g.state==='open'&&left>0;
  return {t,g,st,left,open,myTurn:open&&g.moves.length%2===side};
 }
 const slotOf=(moves,i)=>{const s=i%2,col=moves[i][1];let tier=0;for(let j=s;j<i;j+=2)if(moves[j][1]===col)tier++;return {side:s,col,tier};};
 function paint(){
  const v=view(),sc=packScore(v.st.load,rules),mine=v.g.moves.filter((m,i)=>i%2===side).length;
  setText(stat,`Ходов ${v.g.moves.length} из ${all} · твоих ${mine} из ${all/2} · ${sc.tilt===0?'верблюд стоит ровно':`клонит ${sc.tilt>0?'влево':'вправо'} на ${Math.abs(sc.tilt)}`}`);
  setText(forecast,v.g.state==='done'?`Итог: ${times(v.g.q)} добычи — вам обоим`:!v.g.moves.length?`Бонус до ${times(landQuality(1000,rules))} к добыче — вам обоим`:`Сейчас: ровность ${sc.even}/${P.even} · тяжёлое вниз ${sc.low}/${P.low} · хрупкое ${sc.safe}/${P.safe}`);
  setText(timer,v.open?`Ещё ${hm(v.left)}`:'');
  if(v.g.state==='done')say('Верблюд нагружен.');
  else if(!v.t)say('Эта работа уже собрана.',true);
  else if(!v.open)say('Работа кончилась: остальное догрузит караванщик, когда заберёте добычу.');
  else if(sending)say('Кладём тюк…');
  else if(v.myTurn)say(picked==null?`Твой ход: выбери тюк на ковре. Твой вьюк — ${side?'правый':'левый'}.`:`${kindName(plan.pile[picked])}, вес ${packW(P,plan.pile[picked])}: коснись столбца своего вьюка.`);
  else say(`Ход соседа (${mate}). Можно закрыть окно: придёт событие «Твой ход у верблюда».`);
 }

 /* ---- moves */
 async function place(col){
  const v=view();if(!v.myTurn||picked==null||sending)return;
  if(v.st.load[side][col].length>=P.tiers){say('Этот столбец уже полон — выбери другой.',true);return;}
  if(!packState(plan,[...v.g.moves,[picked,col]],rules))return;
  sending=true;const b=picked;paint();
  let ok=false;try{ok=await opts.onMove(b,col);}catch{ok=false;}
  sending=false;if(closed)return;
  if(!ok){statusKey='';say('Не получилось положить тюк. Попробуй ещё раз.',true);return;}
  picked=null;focusCol=-1;buzz(8);paint();
 }
 function pick(i){
  picked=picked===i?null:i;buzz(5);
  if(picked!=null){const k=plan.pile[i];announce(`${kindName(k)}, вес ${packW(P,k)}${packFragile(P,k)?', хрупкое':''}`);if(focusCol<0)focusCol=view().st.load[side][0].length<P.tiers?0:1;}
  paint();
 }
 const pos=e=>{const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];};
 canvas.addEventListener('pointerdown',e=>{
  if(e.button>0)return;e.preventDefault();canvas.focus({preventScroll:true});
  const v=view();if(!v.myTurn||sending||introOpen)return;
  const [x,y]=pos(e),lay=packLayout(size.w,size.h);
  for(let i=0;i<plan.pile.length;i++){if(v.st.taken.has(i))continue;const r=packPileAt(lay,i);if(Math.abs(x-r.x)<=lay.pile/2&&Math.abs(y-r.y)<=lay.pile*.55){pick(i);return;}}
  if(picked==null)return;
  for(let col=0;col<P.cols;col++){const r=packSlot(lay,side,col,1);if(Math.abs(x-r.x)<=lay.c/2&&y>=lay.top-lay.c*.6&&y<=lay.top+lay.c*3.6){place(col);return;}}
 });
 canvas.addEventListener('contextmenu',e=>e.preventDefault());
 function onKey(e){
  if(closed||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.code==='Escape'){e.preventDefault();e.stopPropagation();finishClose();return;}
  if(e.code==='Tab'){const scope=root.querySelector('.fg-result')||root,items=[...scope.querySelectorAll('button:not(:disabled),canvas')];
   if(items.length){const i=items.indexOf(document.activeElement),n=e.shiftKey?(i<=0?items.length-1:i-1):(i<0||i>=items.length-1?0:i+1);e.preventDefault();e.stopPropagation();items[n].focus();}return;}
  const v=view();if(introOpen||document.activeElement!==canvas||!v.myTurn||sending)return;
  const free=plan.pile.map((k,i)=>i).filter(i=>!v.st.taken.has(i));
  if(e.code==='ArrowLeft'||e.code==='ArrowRight'){e.preventDefault();const at=free.indexOf(picked),n=at<0?0:(at+(e.code==='ArrowRight'?1:free.length-1))%free.length;picked=null;pick(free[n]);return;}
  if((e.code==='ArrowUp'||e.code==='ArrowDown')&&picked!=null){e.preventDefault();focusCol=focusCol===0?1:0;announce(focusCol?'Наружный столбец':'Столбец у бока');paint();return;}
  if(e.code==='Enter'||e.code==='Space'){e.preventDefault();if(e.repeat)return;if(picked==null)pick(free[0]);else place(focusCol<0?0:focusCol);}
 }
 window.addEventListener('keydown',onKey,true);

 /* ---- intro, result, closing */
 function showIntro(){
  introOpen=true;
  const v=view(),box=node('div','fg-result tg-intro');box.setAttribute('role','dialog');box.setAttribute('aria-label','Правила');
  const base=goodsText(trip0.outputs,name),best=goodsText(scaled(trip0.outputs,landQuality(1000,rules)),name);
  const go=btn('Понятно','primary wide',()=>{box.remove();introOpen=false;paint();canvas.focus({preventScroll:true});});
  box.append(node('h2','','Грузим вдвоём'),
   node('p','',`Твой вьюк — ${side?'правый':'левый'}, ${side?'левый':'правый'} грузит ${mate}. Ходите по очереди: тюк с ковра в свой вьюк. Поговорить нельзя — договаривайтесь ходами. Верблюд должен стоять ровно, тяжёлое — внизу, на хрупкое не класть тяжелее. В куче шесть пар одинаковых тюков и два лишних.`),
   node('p','fg-compare',`Без игры: ${base}. Идеально: ${best} — каждому. Часов на ход нет: работа идёт ещё ${hm(v.left)}. Ходы, которые никто не сделал, доложит караванщик, но без бонуса.`));
  const stack=node('div','qw-btn-stack');stack.append(go,btn('Вернусь позже','secondary wide',()=>finishClose()));box.append(stack);root.append(box);go.focus();
 }
 function showResult(g){
  shownDone=true;root.querySelector('.fg-result')?.remove();introOpen=false;
  const final=scaled(trip0.outputs,g.q),box=node('div','fg-result');box.setAttribute('role','dialog');box.setAttribute('aria-label','Итог погрузки');
  const sum=node('div','lj-sum');if(opts.icon){const first=Object.keys(final)[0];if(first)sum.append(opts.icon(first));}
  const txt=node('div');txt.append(node('div','lj-big',goodsText(final,name)),node('div','fg-compare',`база ${goodsText(trip0.outputs,name)} · ${times(g.q)} — вам обоим`));sum.append(txt);
  const lines=[`Погрузка: ${g.load_score??g.score} очков из 1000. ${g.tilt?`Крен ${Math.abs(g.tilt)} ${g.tilt>0?'влево':'вправо'}`:'Верблюд стоит ровно'}${g.inv?`, тяжёлое сверху: ${g.inv}`:''}${g.cracked?`, треснуло хрупкого: ${g.cracked}`:''}.`];
  if(g.master)lines.push(`Караванщик доложил ${g.master} ${bundleWord(g.master)} — за них бонуса нет.`);
  const better=g.q>1000;
  box.append(node('h2','','Верблюд нагружен'),sum,...lines.map(x=>node('p','',x)),node('p',better?'fg-proud':'fg-compare',better?'Погрузили на славу — добычи больше!':'Как у караванщика. В следующий раз получится лучше!'),
   node('p','fg-compare','Время работы не изменилось. Вернись за добычей, когда таймер дойдёт до нуля.'),btn('Готово','primary wide',()=>finishClose()));
  root.append(box);box.querySelector('button.primary').focus();
 }
 function finishClose(){
  if(closed)return;closed=true;cancelAnimationFrame(raf);raf=0;clearTimeout(srTimer);clearTimeout(layoutTimer);clearInterval(pollTimer);
  for(const el of inerted)el.inert=false;inerted.length=0;
  window.removeEventListener('keydown',onKey,true);window.removeEventListener('resize',layout);resizeObs?.disconnect();
  canvas.width=0;canvas.height=0;root.remove();document.body.classList.remove('fg-open');
  try{prev?.focus?.();}catch{}
  opts.onClose?.();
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
  const now=performance.now(),v=view(),moves=v.g.moves,calm=reducedMotion();
  if(moves.length>seen){                                  // a new move (ours or the neighbour's): drop it into its nest
   const i=moves.length-1;drop={...slotOf(moves,i),at:now};seen=moves.length;
   if(i%2!==side&&v.g.state==='open'){const k=plan.pile[moves[i][0]];announce(`${mate} кладёт: ${kindName(k)}. Твой ход.`);buzz([10,40,10]);}
   statusKey='';paint();
  }
  if(v.g.state==='done'&&!shownDone){paint();showResult(v.g);}
  const g=canvas.getContext('2d'),{w,h,dpr}=size;
  g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
  const lastI=moves.length-1,last=lastI>=0&&lastI%2!==side?slotOf(moves,lastI):null;
  drawPackScene(g,w,h,{night:isNight(),contrast:isContrast(),loaded:v.st.load,pile:plan.pile,taken:v.st.taken,picked:v.myTurn?picked:null,mySide:side,myTurn:v.myTurn&&!sending,
   names:side?[mate,'Ты']:['Ты',mate],focusCol:v.myTurn&&picked!=null?focusCol:-1,last,drop:drop&&{...drop,p:calm?1:Math.min(1,(now-drop.at)/350)}});
  raf=requestAnimationFrame(draw);
 }
 layout();paint();
 window.addEventListener('resize',layout);
 const resizeObs=typeof ResizeObserver==='function'?new ResizeObserver(()=>{if(!closed)layout();}):null;resizeObs?.observe(stage);
 raf=requestAnimationFrame(draw);
 layoutTimer=setTimeout(()=>{layoutTimer=0;if(!closed)layout();},60);
 pollTimer=setInterval(()=>{const v=view();if(!closed&&!sending&&v.open&&!v.myTurn)Promise.resolve(opts.refresh?.()).then(()=>{if(!closed)paint();}).catch(()=>{});},5000);
 const v0=view();
 if(v0.g.state==='done')showResult(v0.g);
 else if(v0.open&&!v0.g.moves.some((m,i)=>i%2===side))showIntro();
 return {close:finishClose,requestClose:()=>{finishClose();return true;}};
}

/* ---------------------------------------------------------------- «Перегон»: a summer pasture seen from above, peaks on the skyline,
 * stone walls with gates down the slope, the pen with the summer hut at the bottom. */

export const HERD_LOOK={
 day:{sky:['#bfe0f0','#eef3e6'],peak:'#8e9cab',peakDark:'#6f7d8c',snow:'#ffffff',hill:'#9cc07c',hillFar:'#b8d39a',
  meadow:['#a9cf86','#8fbd6c'],stripe:'#9ac576',tuft:'#6f9f52',flower:'#ffffff',flower2:'#c48fd0',flowerEye:'#f0c64a',
  scree:'#b7b1a3',screeDark:'#8f897c',stone:'#c9c3b5',stoneDark:'#9a9384',stoneLight:'#e4dfd3',trail:'#d8c99c',
  post:'#8a6440',postDark:'#5f432a',rail:'#a77c50',earth:'#c9ad7f',hay:'#e3c66a',hayDark:'#b99a45',roof:'#a5553d',wall:'#d9cfbd',
  yak:'#4b3528',yakDark:'#2f2118',yakFringe:'#3a281d',horn:'#efe4c8',muzzle:'#8c6b55',rim:'#f4ead2',rimA:.8,dog:'#24201d',dogWhite:'#f4f1ea',
  shadow:'#2d4a1f',pine:'#4f7d4a',pineDark:'#3c6439',ring:'#fff3c4',ringEdge:'#5b4a1e',whistle:'#ffffff',chip:'#ffffffcc',text:'#22333a',ok:'#3f8f4e',sun:'#fff4cf'},
 night:{sky:['#16233a','#2e4560'],peak:'#3f4c5c',peakDark:'#323d4b',snow:'#c9d6e2',hill:'#2f4a3a',hillFar:'#38533f',
  meadow:['#2f4b37','#27412f'],stripe:'#2b4733',tuft:'#1f3627',flower:'#cfd8dc',flower2:'#7d6390',flowerEye:'#bfa04a',
  scree:'#4d4a45',screeDark:'#3a3834',stone:'#6c6960',stoneDark:'#4d4a43',stoneLight:'#8a867b',trail:'#4f4a39',
  post:'#5a412a',postDark:'#3e2c1c',rail:'#6b5034',earth:'#5a4b37',hay:'#8f7d45',hayDark:'#6d5f33',roof:'#6e3a2b',wall:'#7c766b',
  yak:'#6a5140',yakDark:'#4a3729',yakFringe:'#56412f',horn:'#e6dcc2',muzzle:'#8f735f',rim:'#e9dcc0',rimA:.55,dog:'#1a1715',dogWhite:'#d9d6cf',
  shadow:'#0c1a10',pine:'#2c4634',pineDark:'#203829',ring:'#fff3c4',ringEdge:'#3a2b1b',whistle:'#e8f1f2',chip:'#0b1a26cc',text:'#e8f1f2',ok:'#7fd18e',sun:'#f3edc8'}
};
export function herdLayout(w,h){
 const band=Math.round(Math.min(110,h*.16)),top=band+4,bottom=h-6,side=Math.max(16,Math.round(w*.045));
 const k=Math.min((w-2*side)/1000,(bottom-top)/1000);
 return {band,k,off:Math.max(10,26*k),x:Math.round((w-1000*k)/2),y:Math.round(top+(bottom-top-1000*k)/2),top,bottom};
}
const hat=(lay,x,y)=>[lay.x+x*lay.k,lay.y+y*lay.k];

function herdBackdrop(g,w,h,lay,L,s){
 const band=lay.band,sky=g.createLinearGradient(0,0,0,band);sky.addColorStop(0,L.sky[0]);sky.addColorStop(1,L.sky[1]);g.fillStyle=sky;g.fillRect(0,0,w,band+2);
 if(s.night){g.fillStyle='#f3edc8';for(let i=0;i<20;i++){g.globalAlpha=.4+hash(i,4)*.5;g.fillRect(hash(i,1)*w,hash(i,2)*band*.5,1.6,1.6);}g.globalAlpha=1;
  g.beginPath();g.arc(w*.7,band*.28,10,0,TAU);g.fill();g.fillStyle=L.sky[0];g.beginPath();g.arc(w*.7+5,band*.25,9,0,TAU);g.fill();}
 else{g.fillStyle=L.sun;g.beginPath();g.arc(w*.7,band*.3,13,0,TAU);g.fill();}
 // three ranges of peaks with snow caps, then the far green shoulder of the pasture
 const hz=band;
 const peaks=[[.08,.18],[.24,.06],[.42,.22],[.58,.02],[.8,.14],[.96,.08]];
 for(const [px,py] of peaks){const x=w*px,y=band*(py+.12),bw=w*.16+band*.4;
  g.fillStyle=L.peakDark;g.beginPath();g.moveTo(x-bw,hz);g.lineTo(x,y);g.lineTo(x+bw,hz);g.fill();
  g.fillStyle=L.peak;g.beginPath();g.moveTo(x-bw,hz);g.lineTo(x,y);g.lineTo(x+bw*.25,hz);g.fill();
  const sh=(hz-y)*.28;g.fillStyle=L.snow;g.beginPath();g.moveTo(x,y);g.lineTo(x-bw*sh/(hz-y),y+sh);g.lineTo(x-bw*sh/(hz-y)*.4,y+sh*.8);g.lineTo(x,y+sh*1.05);
  g.lineTo(x+bw*sh/(hz-y)*.45,y+sh*.75);g.lineTo(x+bw*sh/(hz-y),y+sh);g.fill();}
 g.fillStyle=L.hillFar;g.beginPath();g.moveTo(0,hz-band*.12);g.quadraticCurveTo(w*.3,hz-band*.3,w*.55,hz-band*.14);g.quadraticCurveTo(w*.8,hz-band*.02,w,hz-band*.2);g.lineTo(w,hz+2);g.lineTo(0,hz+2);g.fill();
 // the meadow down the slope: lighter at the bottom, bands across like contour lines
 const m=g.createLinearGradient(0,hz,0,h);m.addColorStop(0,L.meadow[1]);m.addColorStop(1,L.meadow[0]);g.fillStyle=m;g.fillRect(0,hz,w,h-hz);
 g.strokeStyle=L.stripe;g.lineWidth=6;g.globalAlpha=.55;
 for(let i=0;i<9;i++){const y=hz+(i+.5)*(h-hz)/9;g.beginPath();g.moveTo(-10,y+10);g.bezierCurveTo(w*.3,y-14,w*.6,y+16,w+10,y-6);g.stroke();}
 g.globalAlpha=1;
 // outside the field: the same meadow in shade, boulders and firs; a long stone wall along each edge keeps the herd in
 const fx0=lay.x-lay.off,fx1=lay.x+1000*lay.k+lay.off,fy0=lay.y,fy1=lay.y+1000*lay.k;
 for(const [a,b] of [[0,fx0],[fx1,w]]){if(b-a<2)continue;
  g.fillStyle=L.shadow;g.globalAlpha=.16;g.fillRect(a,hz,b-a,h-hz);g.globalAlpha=1;
  const n=Math.max(3,Math.round((b-a)*(h-hz)/5200));
  for(let i=0;i<n;i++){const x=a+8+hash(i,21+a)*(b-a-16),y=hz+18+hash(i,22+a)*(h-hz-24);
   if(Math.abs(x-fx0)<26||Math.abs(x-fx1)<26)continue;
   if(hash(i,25+a)<.55){const t=10+hash(i,26)*12;g.fillStyle=L.shadow;g.globalAlpha=.22;g.beginPath();g.ellipse(x+2,y+2,t*.5,t*.18,0,0,TAU);g.fill();g.globalAlpha=1;
    g.fillStyle=L.postDark;g.fillRect(x-1.5,y-t*.25,3,t*.3);
    for(let l=0;l<3;l++){g.fillStyle=l%2?L.pine:L.pineDark;g.beginPath();g.moveTo(x-t*(.5-l*.1),y-t*(.2+l*.38));g.lineTo(x,y-t*(.85+l*.38));g.lineTo(x+t*(.5-l*.1),y-t*(.2+l*.38));g.fill();}}
   else{const r=4+hash(i,27)*7;g.fillStyle=L.stoneDark;g.beginPath();g.ellipse(x,y+1,r,r*.7,0,0,TAU);g.fill();g.fillStyle=L.stone;g.beginPath();g.ellipse(x,y,r*.92,r*.62,0,0,TAU);g.fill();
    g.fillStyle=L.stoneLight;g.beginPath();g.ellipse(x-r*.3,y-r*.25,r*.35,r*.18,-.3,0,TAU);g.fill();}}}
 for(const x of [fx0,fx1]){const r=Math.max(3.4,10*lay.k);
  for(let y=fy0,i=0;y<fy1;y+=r*1.5,i++){const s2=r*(.85+hash(i,x)*.3);
   g.fillStyle=L.stoneDark;g.beginPath();g.ellipse(x,y+1.2,s2*.72,s2,0,0,TAU);g.fill();g.fillStyle=L.stone;g.beginPath();g.ellipse(x,y,s2*.66,s2*.92,0,0,TAU);g.fill();}}
 // grass tufts and flowers (edelweiss white stars, purple bells)
 for(let i=0;i<70;i++){const x=lay.x+hash(i,31)*1000*lay.k,y=lay.y+hash(i,32)*800*lay.k;   // the slope only: not on the pen floor
  if(hash(i,33)<.62){g.strokeStyle=L.tuft;g.lineWidth=1.4;g.beginPath();g.moveTo(x-3,y);g.lineTo(x-1,y-5);g.moveTo(x,y);g.lineTo(x,y-6);g.moveTo(x+3,y);g.lineTo(x+1,y-5);g.stroke();}
  else{const c=hash(i,34)<.55?L.flower:L.flower2;g.fillStyle=c;for(let p=0;p<5;p++){const a=p*TAU/5;g.beginPath();g.ellipse(x+Math.cos(a)*2.2,y+Math.sin(a)*2.2,1.7,1,a,0,TAU);g.fill();}
   g.fillStyle=L.flowerEye;g.beginPath();g.arc(x,y,1,0,TAU);g.fill();}}
}
function herdTrail(g,lay,L,gaps,fences){
 g.strokeStyle=L.trail;g.lineWidth=Math.max(8,40*lay.k);g.lineCap='round';g.globalAlpha=.55;g.beginPath();
 let [x,y]=hat(lay,500,40);g.moveTo(x,y);
 fences.forEach((fy,i)=>{const [a,b]=hat(lay,gaps[i],fy);const [pa,pb]=hat(lay,gaps[i],fy-60);g.bezierCurveTo(x,(y+pb)/2,pa,(y+pb)/2,pa,pb);g.lineTo(a,b+ (i<fences.length-1?60*lay.k:20*lay.k));[x,y]=[a,b+60*lay.k];});
 g.stroke();g.globalAlpha=1;
}
function herdWall(g,lay,L,fy,gap,half,w){
 const [,y]=hat(lay,0,fy),k=lay.k,gl=lay.x+(gap-half)*k,gr=lay.x+(gap+half)*k,r=Math.max(4,12*k);
 for(const [a,b] of [[lay.x-lay.off,gl],[gr,lay.x+1000*k+lay.off]]){
  g.fillStyle=L.shadow;g.globalAlpha=.18;rr(g,a,y-r*.2,b-a,r*1.6,r*.7);g.fill();g.globalAlpha=1;
  for(let row=0;row<2;row++){const yy=y-row*r*.9,step=r*1.7;
   for(let x=a+(row?step/2:0),i=0;x<b;x+=step,i++){const s=r*(.85+hash(i+row*50,fy)*.3),cx=Math.min(x+s,b-s*.6);
    g.fillStyle=L.stoneDark;g.beginPath();g.ellipse(cx,yy+1.2,s,s*.72,0,0,TAU);g.fill();
    g.fillStyle=L.stone;g.beginPath();g.ellipse(cx,yy,s*.94,s*.66,0,0,TAU);g.fill();
    g.fillStyle=L.stoneLight;g.beginPath();g.ellipse(cx-s*.3,yy-s*.25,s*.35,s*.18,-.3,0,TAU);g.fill();}}}
 // the opened gate leaf (the posts go over the yaks, herdPosts)
 g.strokeStyle=L.rail;g.lineWidth=2.4;g.beginPath();g.moveTo(gr,y-r*1.9);g.lineTo(gr+r*1.4,y+r*1.4);g.moveTo(gr,y-r*.6);g.lineTo(gr+r*1.4,y+r*2.4);g.moveTo(gr+r*1.4,y+r*1.4);g.lineTo(gr+r*1.4,y+r*2.4);g.stroke();
}
function herdPen(g,lay,L,fy,gap,half,w,h){
 const [,y]=hat(lay,0,fy),k=lay.k,gl=lay.x+(gap-half)*k,gr=lay.x+(gap+half)*k,x0=lay.x-lay.off,x1=lay.x+1000*k+lay.off,yb=lay.y+1000*k;
 g.fillStyle=L.earth;g.globalAlpha=.8;g.fillRect(x0,y,x1-x0,yb-y);g.globalAlpha=1;
 for(let i=0;i<14;i++){g.fillStyle=L.hayDark;g.globalAlpha=.5;g.fillRect(x0+hash(i,61)*(x1-x0),y+6+hash(i,62)*(yb-y-8),6,1.4);}g.globalAlpha=1;
 // the summer hut (letovka) in the far corner from the gate and a hay stack
 const hx=gap>500?x0+(x1-x0)*.16:x1-(x1-x0)*.16,hy=y+(yb-y)*.62,hw=Math.max(22,90*k),hh=hw*.55;
 g.fillStyle=L.wall;g.fillRect(hx-hw/2,hy-hh,hw,hh);g.fillStyle=L.roof;g.beginPath();g.moveTo(hx-hw*.62,hy-hh);g.lineTo(hx,hy-hh-hw*.42);g.lineTo(hx+hw*.62,hy-hh);g.fill();
 g.fillStyle=L.postDark;g.fillRect(hx-hw*.1,hy-hh*.62,hw*.2,hh*.62);
 const sx=gap>500?x0+(x1-x0)*.36:x1-(x1-x0)*.36,sy=y+(yb-y)*.6,sr=Math.max(9,34*k);
 g.fillStyle=L.hayDark;g.beginPath();g.ellipse(sx,sy,sr,sr*.55,0,0,TAU);g.fill();g.fillStyle=L.hay;g.beginPath();g.ellipse(sx,sy-sr*.25,sr*.85,sr*.55,0,0,TAU);g.fill();
 // the back rail closes the pen at the bottom edge of the field
 const r=Math.max(4,12*k);
 g.strokeStyle=L.rail;g.lineWidth=2.6;g.beginPath();g.moveTo(x0,yb-2);g.lineTo(x1,yb-2);g.stroke();
 for(let x=x0;x<=x1+1;x+=Math.max(14,46*k)){g.fillStyle=L.postDark;g.fillRect(x-2,yb-r*1.2,4,r*1.2);}
}
function herdPenRail(g,lay,L,fy,gap,half){
 const [,y]=hat(lay,0,fy),k=lay.k,gl=lay.x+(gap-half)*k,gr=lay.x+(gap+half)*k,x0=lay.x-lay.off,x1=lay.x+1000*k+lay.off;
 // rail fence with the gate gap
 const r=Math.max(4,12*k);
 for(const [a,b] of [[x0,gl],[gr,x1]]){g.strokeStyle=L.rail;g.lineWidth=2.6;for(const d of [r*1.4,r*.4]){g.beginPath();g.moveTo(a,y-d);g.lineTo(b,y-d);g.stroke();}
  for(let x=a;x<=b+1;x+=Math.max(14,46*k)){g.fillStyle=L.postDark;g.fillRect(x-2,y-r*2.1,4,r*2.4);}}
}
// Gate posts are drawn after the yaks: a yak going through the gate passes between them, never over one.
function herdPosts(g,lay,L,fy,gap,half,pen){
 const [,y]=hat(lay,0,fy),k=lay.k,r=Math.max(4,12*k),top=pen?2.6:2.4,len=pen?3:2.8;
 for(const x of [lay.x+(gap-half)*k,lay.x+(gap+half)*k]){g.fillStyle=L.postDark;g.fillRect(x-3,y-r*top,6,r*len);g.fillStyle=L.post;g.fillRect(x-2.2,y-r*top,3.4,r*(len-.2));}
}
function yakArt(g,x,y,ang,s,L,o={}){            // s: body half-length in px
 g.save();g.translate(x,y);
 g.fillStyle=L.shadow;g.globalAlpha=.25;g.beginPath();g.ellipse(1.5,2.5,s*1.05,s*.7,0,0,TAU);g.fill();g.globalAlpha=1;
 g.rotate(ang);
 // shaggy skirt, body, hump
 g.fillStyle=L.yakFringe;g.beginPath();for(let i=0;i<=16;i++){const a=i/16*TAU,rr2=(i%2?1.08:.98);g.lineTo(Math.cos(a)*s*1.02*rr2,Math.sin(a)*s*.66*rr2);}g.fill();
 g.strokeStyle=L.rim;g.globalAlpha=L.rimA;g.lineWidth=1.6;g.stroke();g.globalAlpha=1;   // a light edge: yaks side by side read one by one
 g.fillStyle=L.yak;g.beginPath();g.ellipse(0,0,s*.92,s*.56,0,0,TAU);g.fill();
 g.fillStyle=L.yakDark;g.beginPath();g.ellipse(s*.25,0,s*.34,s*.3,0,0,TAU);g.fill();
 // tail
 g.strokeStyle=L.yakDark;g.lineWidth=Math.max(1.5,s*.14);g.lineCap='round';g.beginPath();g.moveTo(-s*.9,0);g.quadraticCurveTo(-s*1.2,s*.15*(o.wag||1),-s*1.28,-s*.05);g.stroke();
 // head (lowered when grazing), horns, muzzle
 const hx=o.graze?s*1.08:s*.98;
 g.fillStyle=L.yak;g.beginPath();g.ellipse(hx,0,s*.34,s*.3,0,0,TAU);g.fill();
 g.fillStyle=L.muzzle;g.beginPath();g.ellipse(hx+s*.27,0,s*.14,s*.17,0,0,TAU);g.fill();
 g.strokeStyle=L.horn;g.lineWidth=Math.max(1.4,s*.12);
 for(const d of [-1,1]){g.beginPath();g.moveTo(hx-s*.05,d*s*.2);g.quadraticCurveTo(hx-s*.05,d*s*.55,hx+s*.28,d*s*.5);g.stroke();}
 g.restore();
 if(o.graze){g.strokeStyle=L.tuft;g.lineWidth=1.4;const tx=x+Math.cos(ang)*s*1.5,ty=y+Math.sin(ang)*s*1.5;
  g.beginPath();g.moveTo(tx-3,ty+2);g.lineTo(tx-1,ty-4);g.moveTo(tx+2,ty+2);g.lineTo(tx+2,ty-5);g.stroke();}
}
// The «…» puffs of the stubborn yaks, over everything but the dog; a puff that would sit on another moves aside, then up.
const PUFF_SLOTS=[[0,0],[1,0],[-1,0],[.5,-1],[-.5,-1],[1.5,-1],[-1.5,-1],[0,-2]];
function herdPuffs(g,yaks,s,L){
 const placed=[],bw=s*.8,bh=s*.45,hit=(x,y)=>placed.some(p=>Math.abs(p[0]-x)<bw*2.05&&Math.abs(p[1]-y)<bh*2.1);
 for(const {x,y} of yaks){
  const slot=PUFF_SLOTS.find(([a,b])=>!hit(x+s*.2+a*bw*2.1,y-s*1.5+b*bh*2.3))||PUFF_SLOTS[0];
  const bx=x+s*.2+slot[0]*bw*2.1,by=y-s*1.5+slot[1]*bh*2.3;
  placed.push([bx,by]);
  g.strokeStyle=L.text;g.globalAlpha=.35;g.lineWidth=1;g.beginPath();g.ellipse(bx,by,bw,bh,0,0,TAU);g.globalAlpha=1;
  g.fillStyle=L.chip;g.fill();g.globalAlpha=.35;g.stroke();g.globalAlpha=1;
  g.fillStyle=L.text;for(const d of [-1,0,1]){g.beginPath();g.arc(bx+d*s*.32,by,Math.max(1,s*.09),0,TAU);g.fill();}}
}
function dogArt(g,x,y,ang,s,L,run){
 g.save();g.translate(x,y);g.fillStyle=L.shadow;g.globalAlpha=.25;g.beginPath();g.ellipse(1,2,s*1.1,s*.55,0,0,TAU);g.fill();g.globalAlpha=1;g.rotate(ang);
 const leg=Math.sin(run||0)*s*.25;
 g.strokeStyle=L.dog;g.lineWidth=Math.max(1.4,s*.16);g.lineCap='round';
 g.beginPath();g.moveTo(s*.45,-s*.25);g.lineTo(s*.6+leg,-s*.5);g.moveTo(s*.45,s*.25);g.lineTo(s*.6-leg,s*.5);g.moveTo(-s*.45,-s*.25);g.lineTo(-s*.6-leg,-s*.5);g.moveTo(-s*.45,s*.25);g.lineTo(-s*.6+leg,s*.5);g.stroke();
 g.fillStyle=L.dog;g.beginPath();g.ellipse(0,0,s*.75,s*.34,0,0,TAU);g.fill();
 g.strokeStyle=L.dog;g.lineWidth=Math.max(2,s*.22);g.beginPath();g.moveTo(-s*.7,0);g.quadraticCurveTo(-s*1.1,-s*.2,-s*1.25,s*.1);g.stroke();
 g.strokeStyle=L.dogWhite;g.lineWidth=Math.max(1.2,s*.12);g.beginPath();g.moveTo(-s*1.15,s*.02);g.lineTo(-s*1.27,s*.1);g.stroke();
 g.fillStyle=L.dogWhite;g.beginPath();g.ellipse(s*.5,0,s*.2,s*.3,0,0,TAU);g.fill();
 g.fillStyle=L.dog;g.beginPath();g.ellipse(s*.85,0,s*.3,s*.26,0,0,TAU);g.fill();
 g.fillStyle=L.dogWhite;g.beginPath();g.ellipse(s*1.07,0,s*.14,s*.1,0,0,TAU);g.fill();
 g.fillStyle=L.dog;for(const d of [-1,1]){g.beginPath();g.ellipse(s*.78,d*s*.22,s*.14,s*.08,d*.5,0,TAU);g.fill();}
 g.restore();
}
function penSpots(n,gap){            // field coords of the resting spots: two rows across the pen, the hut side left free
 const out=[],hutLeft=gap>500,x0=hutLeft?300:60,x1=hutLeft?940:700;
 for(let i=0;i<n;i++){const row=i%2,col=Math.floor(i/2),cols=Math.ceil(n/2);
  out.push({x:x0+(col+.5+row*.45)*(x1-x0)/(cols+.45),y:row?958:898,a:(i%3-1)*.35+(hutLeft?0:Math.PI)});}
 return out;
}
/* s: {night, now, plan:{gaps}, fences, half (gate half-width), yaks [{x,y,a,pen,graze}], dog {x,y,a,run}, target {x,y}|null,
 *     whistle 0..1|null, penned, total } */
export function drawHerdScene(g,w,h,s){
 const L=HERD_LOOK[s.night?'night':'day'],lay=herdLayout(w,h),k=lay.k;
 herdBackdrop(g,w,h,lay,L,s);
 const F=s.fences,gaps=s.plan.gaps,last=F.length-1;
 herdTrail(g,lay,L,gaps,F);
 herdPen(g,lay,L,F[last],gaps[last],s.half,w,h);
 // penned yaks rest on their own spots in the pen, away from the hut and the hay (the model keeps them at the gate)
 const pf=F[last],spots=penSpots(s.total,gaps[last]);let slot=0;
 const yaks=s.yaks.map(y=>y.pen?{...y,...spots[slot++],a:spots[slot-1].a,graze:false}:y);
 const rows=[...F.map(fy=>({fy})),...yaks.map(y=>({yak:y}))];
 rows.sort((a,b)=>(a.fy??a.yak.y)-(b.fy??b.yak.y));
 const ys2=Math.max(11,30*k*1.4);
 for(const r of rows){
  if(r.fy!==undefined){const i=F.indexOf(r.fy);if(i===last)herdPenRail(g,lay,L,r.fy,gaps[i],s.half);else herdWall(g,lay,L,r.fy,gaps[i],s.half,w);}
  else{const [x,y]=hat(lay,r.yak.x,r.yak.y);yakArt(g,x,y,r.yak.a,ys2,L,{graze:r.yak.graze});}
 }
 F.forEach((fy,i)=>herdPosts(g,lay,L,fy,gaps[i],s.half,i===last));
 herdPuffs(g,yaks.filter(y=>y.graze).map(y=>{const [x,yy]=hat(lay,y.x,y.y);return {x,y:yy};}),ys2,L);
 {const [x,y]=hat(lay,s.dog.x,s.dog.y);       // the dog jumps the walls: always on top
  if(s.whistle!=null){g.strokeStyle=L.whistle;for(let i=0;i<3;i++){const f=(s.whistle+i/3)%1;g.globalAlpha=(1-f)*.85;g.lineWidth=2.4;g.beginPath();g.arc(x,y,10+f*70*Math.max(.6,k*2.2),-2.4,-.7);g.stroke();}g.globalAlpha=1;}
  dogArt(g,x,y,s.dog.a,Math.max(9,18*k*1.8),L,s.dog.run);}
 if(s.target&&Math.hypot(s.target.x-s.dog.x,s.target.y-s.dog.y)>30){const [x,y]=hat(lay,s.target.x,s.target.y),r=Math.max(9,26*k);
  for(const [c,lw] of [[L.ringEdge,3.6],[L.ring,2]]){g.strokeStyle=c;g.lineWidth=lw;g.setLineDash([5,4]);g.beginPath();g.arc(x,y,r,0,TAU);g.stroke();}g.setLineDash([]);}
 // the chip: yaks in the pen
 const n=s.total,cw=Math.max(150,22+n*24);g.fillStyle=L.chip;rr(g,6,6,cw,44,10);g.fill();
 g.font='650 12px system-ui';g.fillStyle=L.text;g.textAlign='left';g.fillText(`В загоне ${s.penned} из ${n}`,14,21);
 for(let i=0;i<n;i++){const x=22+i*24,y=35;g.globalAlpha=i<s.penned?1:.38;g.fillStyle=i<s.penned?L.ok:L.text;
  g.beginPath();g.ellipse(x,y,7,4.4,0,0,TAU);g.fill();g.beginPath();g.ellipse(x+7.5,y-.5,3,2.8,0,0,TAU);g.fill();
  g.strokeStyle=g.fillStyle;g.lineWidth=1.3;g.beginPath();g.moveTo(x+7,y-2.5);g.quadraticCurveTo(x+7,y-5.5,x+10,y-5);g.stroke();g.globalAlpha=1;}
}

/* ---------------------------------------------------------------- «Шишкобой»: an autumn taiga from the side, a Siberian cedar that
 * sways, the man with the колот at its foot, the birch-bark box on the moss. Field 1000 x 1400 (CONES), ground at 1340. */

export const CONES_LOOK={
 day:{sky:['#c9dfe9','#f4ead0'],sun:'#fff3cc',ridgeFar:'#a9bfb2',ridgeMid:'#7b9a86',ridgeNear:'#55765f',larch:'#d9a93c',larchDark:'#b4842a',
  moss:['#8aa862','#6f8e4c'],mossDark:'#5a7a3f',lichen:'#d3dbab',berry:'#f39a3a',berryRed:'#c8343d',leaf:'#3f6a3a',
  trunk:'#80604a',trunkDark:'#5b4130',bark:'#9c7a62',crown:['#2c5443','#3a6a52','#4d8164'],needle:'#24473a',
  cone:'#7d5140',coneDark:'#4d3026',coneLight:'#b08064',twig:'#9a927f',twigDark:'#615a4c',
  birch:'#ecd09a',birchDark:'#3b2a1e',birchEdge:'#c4954f',strap:'#7a5a3c',heap:'#8a5a44',
  coat:'#55667c',coatDark:'#3c4a5c',hat:'#6a4a32',fur:'#c9a77c',face:'#e9c39d',pole:'#a47d55',poleDark:'#6e5036',mallet:'#8c6848',malletEnd:'#d2b088',
  shadow:'#22301c',rim:'#fbf4e2',rimA:.8,chip:'#ffffffcc',text:'#22333a',ok:'#3f8f4e',good:'#b87a12',miss:'#6d6d6d',
  ring:'#fff3c4',ringEdge:'#5b4a1e',track:'#22333a',fire:'#f6a43a',glow:'#ffcf7a',stump:'#a3876b'},
 night:{sky:['#122038','#2b4060'],sun:'#f3edc8',ridgeFar:'#2e4252',ridgeMid:'#243747',ridgeNear:'#1b2c37',larch:'#8a7038',larchDark:'#6c5629',
  moss:['#33482f','#283c27'],mossDark:'#203220',lichen:'#6f7a5a',berry:'#d0853a',berryRed:'#a33a40',leaf:'#24402a',
  trunk:'#5e4838',trunkDark:'#43322a',bark:'#73594a',crown:['#1d3a31','#27493c','#33594a'],needle:'#152d24',
  cone:'#8f6250',coneDark:'#5e3d30',coneLight:'#c09276',twig:'#a8a08e',twigDark:'#6f685a',
  birch:'#b99c6c',birchDark:'#24190f',birchEdge:'#8c6a3a',strap:'#6a4e34',heap:'#9a6a52',
  coat:'#47566a',coatDark:'#323e4e',hat:'#5a3f2b',fur:'#9c805e',face:'#cfa985',pole:'#8a6948',poleDark:'#5c432e',mallet:'#79593d',malletEnd:'#b8987a',
  shadow:'#050d0a',rim:'#efe3c6',rimA:.6,chip:'#0b1a26cc',text:'#e8f1f2',ok:'#7fd18e',good:'#f0c05a',miss:'#a9b2b6',
  ring:'#fff3c4',ringEdge:'#3a2b1b',track:'#e8f1f2',fire:'#ffb24a',glow:'#ffcf7a',stump:'#6d5a48'}
};
const CN_GROUND=1340,CN_RIM=1270;
export function conesLayout(w,h){
 const k=Math.min(w/1040,(h-4)/1400);
 return {k,x:Math.round((w-1000*k)/2),y:Math.round(h-1400*k)};
}
const cnAt=(lay,x,y)=>[lay.x+x*lay.k,lay.y+y*lay.k];

/* the cedar's lean (field units, + to the right) at time t from the plan's swing extremes [[t, side, amp], ...] */
export function conesLean(ext,t){
 if(!ext.length)return 0;
 if(t<=ext[0][0]){const u=t/ext[0][0];return ext[0][1]*ext[0][2]*(1-Math.cos(Math.PI*u))/2;}
 for(let i=0;i<ext.length-1;i++){const [a,s,am]=ext[i],[b,,bm]=ext[i+1];
  if(t<=b){const u=(t-a)/(b-a),c=(1+Math.cos(Math.PI*u))/2;return s*(am*c-bm*(1-c));}}
 const e=ext[ext.length-1];return e[1]*e[2];
}
/* the metronome: where the needle is (-1 left .. 1 right, linear in time) and how wide the beat zone is on that swing */
export function conesMeter(ext,t,win){
 for(let i=0;i<ext.length-1;i++){const [a,s]=ext[i],[b]=ext[i+1];
  if(t<=b){const u=t<a?0:(t-a)/(b-a);return {p:s*(1-2*u),zone:Math.min(.45,2*win/(b-a)),near:Math.min(Math.abs(t-a),Math.abs(b-t))<=win};}}
 return {p:0,zone:.1,near:false};
}

function taigaRidge(g,w,base,hgt,col,seed,teeth){
 g.fillStyle=col;g.beginPath();g.moveTo(-4,base+hgt*2);
 const n=Math.ceil(w/teeth)+2;
 for(let i=0;i<=n;i++){const x=i*teeth-teeth*hash(seed,7),hh=hgt*(.55+hash(i,seed)*.6),y=base-hh;
  g.lineTo(x-teeth*.45,base-hh*.25);g.lineTo(x,y);g.lineTo(x+teeth*.45,base-hh*.25);}
 g.lineTo(w+4,base+hgt*2);g.fill();
}
function taigaFir(g,x,y,t,c1,c2){
 g.fillStyle=c2;g.fillRect(x-t*.06,y-t*.25,t*.12,t*.3);
 for(let l=0;l<4;l++){g.fillStyle=l%2?c1:c2;g.beginPath();g.moveTo(x-t*(.42-l*.08),y-t*(.18+l*.26));g.lineTo(x,y-t*(.62+l*.26));g.lineTo(x+t*(.42-l*.08),y-t*(.18+l*.26));g.fill();}
}
function taigaLarch(g,x,y,t,L){            // a narrow golden spire, the shaded side darker
 g.fillStyle=L.trunkDark;g.fillRect(x-t*.04,y-t*.2,t*.08,t*.22);
 g.fillStyle=L.larch;g.beginPath();g.moveTo(x-t*.3,y-t*.12);g.quadraticCurveTo(x-t*.16,y-t*.7,x,y-t*1.25);g.quadraticCurveTo(x+t*.16,y-t*.7,x+t*.3,y-t*.12);g.fill();
 g.fillStyle=L.larchDark;g.beginPath();g.moveTo(x,y-t*1.25);g.quadraticCurveTo(x+t*.16,y-t*.7,x+t*.3,y-t*.12);g.lineTo(x+t*.05,y-t*.14);g.fill();
}
function conesBackdrop(g,w,h,lay,L,s){
 const k=lay.k,[,gy]=cnAt(lay,0,CN_GROUND);
 const sky=g.createLinearGradient(0,0,0,gy);sky.addColorStop(0,L.sky[0]);sky.addColorStop(1,L.sky[1]);g.fillStyle=sky;g.fillRect(0,0,w,gy+2);
 const sx=w*.8,sy=Math.max(70,lay.y+150*k);
 if(s.night){g.fillStyle=L.sun;for(let i=0;i<34;i++){g.globalAlpha=.35+hash(i,4)*.55;g.fillRect(hash(i,1)*w,hash(i,2)*(gy*.55),1.6,1.6);}g.globalAlpha=1;
  g.beginPath();g.arc(sx,sy,12,0,TAU);g.fill();g.fillStyle=L.sky[0];g.beginPath();g.arc(sx+6,sy-3,11,0,TAU);g.fill();}
 else{g.fillStyle=L.sun;g.globalAlpha=.55;g.beginPath();g.arc(sx,sy,24,0,TAU);g.fill();g.globalAlpha=1;g.beginPath();g.arc(sx,sy,14,0,TAU);g.fill();}
 // three bands of taiga on the hills, the far one pale; golden larches in the middle band
 const t=Math.max(14,46*k);
 taigaRidge(g,w,gy-300*k,120*k+10,L.ridgeFar,3,t*1.1);
 taigaRidge(g,w,gy-170*k,110*k+8,L.ridgeMid,5,t*.9);
  taigaRidge(g,w,gy-70*k,90*k+6,L.ridgeNear,9,t*.8);
 for(let i=0;i<Math.ceil(w/(t*1.3));i++){const x=(i+hash(i,51)*.6)*t*1.3,y=gy-30*k+hash(i,52)*24*k;
  if(Math.abs(x-lay.x-500*k)<260*k)continue;
  if(hash(i,53)<.3)taigaLarch(g,x,y,t*(1.2+hash(i,54)*.5),L);else taigaFir(g,x,y,t*(1.6+hash(i,55)*.8),L.crown[1],L.crown[0]);}
 // the moss floor: lichen, cloudberries (orange), lingonberries (red), a stump
 const m=g.createLinearGradient(0,gy,0,h);m.addColorStop(0,L.moss[0]);m.addColorStop(1,L.moss[1]);g.fillStyle=m;g.fillRect(0,gy,w,h-gy);
 g.fillStyle=L.mossDark;g.globalAlpha=.6;for(let i=0;i<40;i++){g.beginPath();g.ellipse(hash(i,61)*w,gy+6+hash(i,62)*(h-gy-6),6+hash(i,63)*14,2.4,0,0,TAU);g.fill();}g.globalAlpha=1;
 for(let i=0;i<26;i++){const x=hash(i,71)*w,y=gy+4+hash(i,72)*Math.max(4,h-gy-8),c=hash(i,73);
  if(c<.4){g.fillStyle=L.lichen;g.globalAlpha=.8;for(let p=0;p<4;p++){g.beginPath();g.arc(x+p*2.4-3,y-(p%2)*1.6,1.8,0,TAU);g.fill();}g.globalAlpha=1;}
  else{g.strokeStyle=L.leaf;g.lineWidth=1.2;g.beginPath();g.moveTo(x,y);g.lineTo(x,y-5);g.stroke();
   g.fillStyle=c<.7?L.berry:L.berryRed;g.beginPath();g.arc(x,y-6,c<.7?2.6:1.9,0,TAU);g.fill();}}
 const [stx]=cnAt(lay,900,0),sr=Math.max(9,34*k);g.fillStyle=L.trunkDark;rr(g,stx-sr,gy-sr*.8,sr*2,sr*.95,3);g.fill();
 g.fillStyle=L.stump;g.beginPath();g.ellipse(stx,gy-sr*.8,sr,sr*.3,0,0,TAU);g.fill();
 g.strokeStyle=L.trunkDark;g.lineWidth=1;g.beginPath();g.ellipse(stx,gy-sr*.8,sr*.55,sr*.16,0,0,TAU);g.stroke();
 if(s.night){// a small campfire by the stump lights the floor
  const fx=stx-sr*2.2,fy=gy+4,gl=g.createRadialGradient(fx,fy,2,fx,fy,120*k+30);gl.addColorStop(0,L.glow+'88');gl.addColorStop(1,L.glow+'00');
  g.fillStyle=gl;g.fillRect(fx-200,fy-200,400,400);
  g.fillStyle=L.trunkDark;g.fillRect(fx-9,fy-2,18,4);g.fillStyle=L.fire;g.beginPath();g.moveTo(fx-6,fy-1);g.quadraticCurveTo(fx-4,fy-14,fx,fy-18);g.quadraticCurveTo(fx+4,fy-12,fx+6,fy-1);g.fill();}
}
// The cedar: the trunk bends with the lean; heavy tiers of boughs follow it by their height.
// Tiers [x offset, y, half-width, half-height]: the crown of a Siberian cedar is broad and rounded, dense to the top.
const CEDAR_TIERS=[[0,200,70,46],[-20,265,118,54],[25,335,160,60],[-15,410,190,64],[20,485,205,66],[-10,560,195,62],[15,630,165,52]];
const CONE_SPOTS=[];
// cones sit near the tips of the boughs, in ones and twos, never in rows
CEDAR_TIERS.forEach(([cx,cy,rw,rh],ti)=>{const n=ti?3:1;for(let i=0;i<n;i++){const id=ti*3+i,f=(hash(id,81)*2-1)*.82;
 CONE_SPOTS.push([cx+f*rw,cy-rh*(.15+hash(id,84)*.45)*(1-f*f*.5),id]);
 if(hash(id,88)<.3)CONE_SPOTS.push([cx+f*rw+(f<0?16:-16),cy-rh*(.05+hash(id,84)*.4),id+100]);}});
CONE_SPOTS.sort((a,b)=>hash(a[2],83)-hash(b[2],83));
const cedarLeanAt=(lean,y)=>lean*Math.max(0,(CN_GROUND-y)/(CN_GROUND-420));
function cedarBough(g,x,y,rw,rh,col,edge,i){
 g.fillStyle=col;g.beginPath();const n=18;
 for(let a=0;a<=n;a++){const an=Math.PI+a/n*Math.PI,q=.9+hash(i*31+a,85)*.14;g.lineTo(x+Math.cos(an)*rw*q,y+Math.sin(an)*rh*q);}
 for(let a=0;a<=n;a++){const f=1-a/n*2,q=a%2?1:.7;g.lineTo(x+f*rw,y+rh*.38*q+(1-f*f)*rh*.25);}   // the needle fringe underneath
 g.fill();
 g.strokeStyle=edge;g.lineWidth=1;g.globalAlpha=.5;
 for(let t=0;t<7;t++){const f=(hash(i*7+t,86)*2-1)*.85,px=x+f*rw,py=y-rh*.2+hash(i*7+t,87)*rh*.5;g.beginPath();g.moveTo(px-rw*.08,py);g.lineTo(px,py-rh*.22);g.lineTo(px+rw*.08,py);g.stroke();}
 g.globalAlpha=1;
}
function cedarArt(g,lay,L,lean,left,total,shake){
 const k=lay.k,[bx,by]=cnAt(lay,500,CN_GROUND),jig=shake?Math.sin(shake*40)*(1-shake)*5*k:0;
 const X=(x,y)=>cnAt(lay,500+x+cedarLeanAt(lean,y),y)[0]+jig*(CN_GROUND-y)/900,Y=y=>cnAt(lay,0,y)[1];
 g.fillStyle=L.shadow;g.globalAlpha=.25;g.beginPath();g.ellipse(bx,by+3,110*k,16*k,0,0,TAU);g.fill();g.globalAlpha=1;
 // roots and trunk up to the top tier
 
 const ty=170,mid=720;
 // the root flare goes over the foot of the trunk, outlined on the sides only
 const flare=()=>{g.fillStyle=L.trunk;g.beginPath();g.moveTo(bx-58*k,by+2);g.quadraticCurveTo(bx-32*k,by-40*k,X(-25,CN_GROUND-110),Y(CN_GROUND-110));g.lineTo(X(25,CN_GROUND-110),Y(CN_GROUND-110));g.quadraticCurveTo(bx+32*k,by-40*k,bx+58*k,by+2);g.fill();
  g.strokeStyle=L.trunkDark;g.lineWidth=Math.max(1,2*k);g.beginPath();g.moveTo(bx-58*k,by+2);g.quadraticCurveTo(bx-32*k,by-40*k,X(-25,CN_GROUND-110),Y(CN_GROUND-110));g.moveTo(X(25,CN_GROUND-110),Y(CN_GROUND-110));g.quadraticCurveTo(bx+32*k,by-40*k,bx+58*k,by+2);g.stroke();};
 g.fillStyle=L.trunk;g.beginPath();g.moveTo(bx-28*k,by);g.quadraticCurveTo(X(-26,mid),Y(mid),X(-7,ty),Y(ty));g.lineTo(X(7,ty),Y(ty));g.quadraticCurveTo(X(26,mid),Y(mid),bx+28*k,by);g.fill();
 flare();
 g.strokeStyle=L.trunkDark;g.lineWidth=Math.max(1,2.4*k);
 for(let i=0;i<12;i++){const y=CN_GROUND-90-i*58,x=X((hash(i,91)-.5)*26,y);g.beginPath();g.moveTo(x,Y(y));g.lineTo(x+(hash(i,92)-.5)*5*k,Y(y)-24*k);g.stroke();}
 // tiers back to front: the shaded underside first, then the lit top
 CEDAR_TIERS.forEach(([cx,cy,rw,rh],i)=>{const x=X(cx,cy),y=Y(cy);
  g.strokeStyle=L.trunkDark;g.lineWidth=Math.max(1.5,8*k);g.beginPath();g.moveTo(X(0,cy+20),Y(cy+20));g.lineTo(x+(cx>=0?1:-1)*rw*.5*k,y);g.stroke();
  cedarBough(g,x,y+rh*.25*k,rw*k,rh*k,L.crown[0],L.needle,i);});
 CEDAR_TIERS.forEach(([cx,cy,rw,rh],i)=>{cedarBough(g,X(cx,cy)-rw*.06*k,Y(cy)-rh*.12*k,rw*.86*k,rh*.78*k,L.crown[1],L.needle,i+20);
  cedarBough(g,X(cx,cy)-rw*.18*k,Y(cy)-rh*.32*k,rw*.5*k,rh*.46*k,L.crown[2],L.needle,i+40);});
 // the cones still on the tree sit on the tiers: one spot per cone left, up to all spots
 const shown=Math.min(CONE_SPOTS.length,Math.ceil(left*CONE_SPOTS.length/Math.max(1,total)));
 for(let i=0;i<shown;i++){const [cx,cy]=CONE_SPOTS[i];coneArt(g,X(cx,cy),Y(cy),Math.max(4,14*k),0,L,true,true);}
}
export function coneArt(g,x,y,s,ang,L,upright,onTree){         // s: half-length in px
 g.save();g.translate(x,y);g.rotate(upright?0:ang);
 g.fillStyle=L.coneDark;g.beginPath();g.ellipse(0,0,s*.62,s,0,0,TAU);g.fill();
 if(!onTree){g.strokeStyle=L.rim;g.globalAlpha=L.rimA*.7;g.lineWidth=1.2;g.stroke();g.globalAlpha=1;}
 g.fillStyle=L.cone;g.beginPath();g.ellipse(0,-s*.06,s*.52,s*.86,0,0,TAU);g.fill();
 g.strokeStyle=L.coneDark;g.lineWidth=Math.max(.8,s*.1);
 for(let r=-2;r<=2;r++){g.beginPath();g.moveTo(-s*.5,r*s*.32);g.quadraticCurveTo(0,r*s*.32+s*.16,s*.5,r*s*.32);g.stroke();}
 g.fillStyle=L.coneLight;g.beginPath();g.ellipse(-s*.18,-s*.38,s*.12,s*.22,-.3,0,TAU);g.fill();
 g.restore();
}
function twigArt(g,x,y,s,ang,L){
 g.save();g.translate(x,y);g.rotate(ang);g.lineCap='round';
 g.strokeStyle=L.rim;g.globalAlpha=L.rimA*.6;g.lineWidth=Math.max(3,s*.3);g.beginPath();g.moveTo(-s,0);g.lineTo(s,0);g.stroke();g.globalAlpha=1;
 g.strokeStyle=L.twigDark;g.lineWidth=Math.max(2,s*.2);g.beginPath();g.moveTo(-s,0);g.lineTo(s,0);g.moveTo(-s*.2,0);g.lineTo(s*.2,-s*.5);g.moveTo(s*.4,0);g.lineTo(s*.75,s*.4);g.stroke();
 g.strokeStyle=L.twig;g.lineWidth=Math.max(1,s*.09);g.beginPath();g.moveTo(-s*.95,-s*.04);g.lineTo(s*.95,-s*.04);g.stroke();
 g.restore();
}
// The колот: a log mallet on a long handle; its foot rests on the moss left of the trunk, the man pulls it back and lets it strike.
function kolotArt(g,lay,L,swing){               // swing: 0 at rest against the trunk, 1 pulled fully back
 const k=lay.k,[fx,fy]=cnAt(lay,255,CN_GROUND-4),len=Math.hypot(500-30-255,CN_GROUND-4-1050)*k,a0=-Math.atan2(CN_GROUND-4-1050,500-30-255),a=a0-swing*.42;
 const hx=fx+Math.cos(a)*len,hy=fy+Math.sin(a)*len;
 // the man: boots, coat, cap with ear flaps; hands on the handle
 const [mx,my]=cnAt(lay,190,CN_GROUND),s=Math.max(12,52*k);
 const hand=(f)=>[fx+Math.cos(a)*len*f,fy+Math.sin(a)*len*f];
 const [h1x,h1y]=hand(.3),[h2x,h2y]=hand(.46);
 g.fillStyle=L.shadow;g.globalAlpha=.25;g.beginPath();g.ellipse(mx,my+2,s*1.1,s*.25,0,0,TAU);g.fill();g.globalAlpha=1;
 g.fillStyle=L.coatDark;rr(g,mx-s*.42,my-s*1.3,s*.3,s*1.3,s*.1);g.fill();rr(g,mx+s*.06,my-s*1.3,s*.3,s*1.3,s*.1);g.fill();
 g.fillStyle=L.coat;rr(g,mx-s*.55,my-s*2.75,s*1.1,s*1.6,s*.3);g.fill();
 g.strokeStyle=L.rim;g.globalAlpha=L.rimA*.6;g.lineWidth=1.2;g.stroke();g.globalAlpha=1;
 g.strokeStyle=L.coatDark;g.lineWidth=Math.max(3,s*.22);g.lineCap='round';
 g.beginPath();g.moveTo(mx+s*.2,my-s*2.45);g.lineTo(h1x,h1y);g.moveTo(mx+s*.3,my-s*2.2);g.lineTo(h2x,h2y);g.stroke();
 g.fillStyle=L.face;g.beginPath();g.arc(mx+s*.05,my-s*3.05,s*.34,0,TAU);g.fill();
 g.fillStyle=L.hat;g.beginPath();g.ellipse(mx+s*.05,my-s*3.3,s*.42,s*.3,0,Math.PI,TAU);g.fill();rr(g,mx-s*.36,my-s*3.32,s*.2,s*.5,s*.08);g.fill();g.fillStyle=L.fur;rr(g,mx-s*.4,my-s*3.4,s*.9,s*.14,s*.07);g.fill();g.fillStyle=L.text;g.fillRect(mx+s*.2,my-s*3.12,s*.07,s*.07);
 // handle and head
 g.strokeStyle=L.poleDark;g.lineWidth=Math.max(3,9*k);g.beginPath();g.moveTo(fx,fy);g.lineTo(hx,hy);g.stroke();
 g.strokeStyle=L.pole;g.lineWidth=Math.max(1.5,5*k);g.beginPath();g.moveTo(fx,fy);g.lineTo(hx,hy);g.stroke();
 g.save();g.translate(hx,hy);g.rotate(a+Math.PI/2);
 const hw=Math.max(9,34*k),hl=Math.max(20,78*k);
 g.fillStyle=L.mallet;rr(g,-hl*.5,-hw*.5,hl,hw,hw*.25);g.fill();g.strokeStyle=L.rim;g.globalAlpha=L.rimA*.6;g.lineWidth=1.2;g.stroke();g.globalAlpha=1;
 g.fillStyle=L.malletEnd;g.beginPath();g.ellipse(hl*.5,0,hw*.18,hw*.5,0,0,TAU);g.fill();g.beginPath();g.ellipse(-hl*.5,0,hw*.18,hw*.5,0,0,TAU);g.fill();
 g.restore();
}
// The birch-bark basket: woven strips, a dark mouth with the heap of caught cones, loop handles at the sides.
function korobArt(g,lay,L,x,caught){
 const k=lay.k,[cx,rim]=cnAt(lay,x,CN_RIM),[,bot]=cnAt(lay,0,CN_GROUND+6),hw=64*k,mh=Math.max(3,12*k);
 g.fillStyle=L.shadow;g.globalAlpha=.3;g.beginPath();g.ellipse(cx,bot+1,hw*1.2,Math.max(3,10*k),0,0,TAU);g.fill();g.globalAlpha=1;
 for(const d of [-1,1]){g.strokeStyle=L.strap;g.lineWidth=Math.max(2.5,7*k);g.beginPath();g.ellipse(cx+d*hw*1.02,rim+(bot-rim)*.3,hw*.22,(bot-rim)*.22,0,d<0?Math.PI*.5:-Math.PI*.5,d<0?Math.PI*1.5:Math.PI*.5);g.stroke();}
 g.fillStyle=L.birch;g.beginPath();g.moveTo(cx-hw,rim);g.lineTo(cx-hw*.86,bot);g.quadraticCurveTo(cx,bot+mh*.5,cx+hw*.86,bot);g.lineTo(cx+hw,rim);g.closePath();g.fill();
 g.save();g.clip();
 const cell=Math.max(6,18*k);g.fillStyle=L.birchEdge;
 for(let r=0;r*cell<bot-rim+cell;r++)for(let c=-6;c<=6;c++)if((r+c)%2===0)g.fillRect(cx+c*cell-cell/2,rim+r*cell,cell,cell);
 g.strokeStyle=L.birchDark;g.globalAlpha=.25;g.lineWidth=1;for(let c=-6;c<=6;c++){g.beginPath();g.moveTo(cx+c*cell-cell/2,rim);g.lineTo(cx+c*cell-cell/2,bot+mh);g.stroke();}g.globalAlpha=1;
 g.restore();
 g.strokeStyle=L.rim;g.globalAlpha=L.rimA;g.lineWidth=1.4;g.beginPath();g.moveTo(cx-hw,rim);g.lineTo(cx-hw*.86,bot);g.quadraticCurveTo(cx,bot+mh*.5,cx+hw*.86,bot);g.lineTo(cx+hw,rim);g.stroke();g.globalAlpha=1;
 // the mouth: dark inside, the heap of cones rises with the catch
 g.fillStyle=L.birchDark;g.beginPath();g.ellipse(cx,rim,hw,mh,0,0,TAU);g.fill();
 if(caught>0){const heap=Math.min(1,caught/30);
  for(let i=0;i<Math.min(12,2+Math.ceil(caught/3));i++){const f=hash(i,101)*2-1,px=cx+f*hw*.75,py=rim-(1-f*f)*heap*16*k-hash(i,102)*4*k;coneArt(g,px,py,Math.max(3.5,10*k),(hash(i,103)-.5)*2.4,L,false,true);}}
 g.strokeStyle=L.strap;g.lineWidth=Math.max(2,5*k);g.beginPath();g.ellipse(cx,rim,hw,mh,0,0,TAU);g.stroke();
}
/* s: {night, t, ext, win, left, total, caught, basket, target, air [{x,y,vx,vy,br}], ground [{x,br}],
 *     swing 0..1 (the колот), shake 0..1|0, say {text, kind, age 0..1}|null, ready} */
export function drawConesScene(g,w,h,s){
 const L=CONES_LOOK[s.night?'night':'day'],lay=conesLayout(w,h),k=lay.k,lean=conesLean(s.ext,s.t);
 conesBackdrop(g,w,h,lay,L,s);
 for(const c of s.ground){const [x,y]=cnAt(lay,c.x,CN_GROUND+10);if(c.br)twigArt(g,x,y,Math.max(8,26*k),.1,L);else coneArt(g,x,y,Math.max(4,11*k),1.4+hash(c.x,7),L);}
 cedarArt(g,lay,L,lean,s.left,s.total,s.shake);
 kolotArt(g,lay,L,s.swing);
 if(s.target!=null&&Math.abs(s.target-s.basket)>24){const [x,y]=cnAt(lay,s.target,CN_GROUND+10),r=Math.max(9,30*k);
  for(const [c,lw] of [[L.ringEdge,3.6],[L.ring,2]]){g.strokeStyle=c;g.lineWidth=lw;g.setLineDash([5,4]);g.beginPath();g.ellipse(x,y,r*1.4,r*.45,0,0,TAU);g.stroke();}g.setLineDash([]);}
 korobArt(g,lay,L,s.basket,s.caught);
 for(const c of s.air){const [x,y]=cnAt(lay,c.x,c.y),ang=Math.atan2(c.vy,c.vx*1.6)+Math.PI/2;
  g.strokeStyle=L.rim;g.globalAlpha=.3;g.lineWidth=Math.max(2,6*k);g.lineCap='round';g.beginPath();g.moveTo(x,y);g.lineTo(x-c.vx/16*3*k,y-c.vy/16*3*k);g.stroke();g.globalAlpha=1;
  if(c.br)twigArt(g,x,y,Math.max(9,30*k),ang*1.7,L);else coneArt(g,x,y,Math.max(5,15*k),ang,L);}
 if(s.say){const [x,y]=cnAt(lay,300,980-s.say.age*70),fs=Math.max(13,Math.round(30*k));g.globalAlpha=s.say.age<.7?1:(1-s.say.age)/.3;
  g.font=`700 ${fs}px system-ui`;g.textAlign='center';const tw=g.measureText(s.say.text).width;
  g.fillStyle=L.chip;rr(g,x-tw/2-8,y-fs*.95,tw+16,fs*1.35,8);g.fill();
  g.fillStyle={hit:L.ok,near:L.good,miss:L.miss}[s.say.kind];g.fillText(s.say.text,x,y);g.globalAlpha=1;}
 // the chip: cones in the box and on the tree
 g.fillStyle=L.chip;rr(g,6,6,168,44,10);g.fill();
 g.font='650 12px system-ui';g.fillStyle=L.text;g.textAlign='left';g.fillText(`В коробе ${s.caught} из ${s.total}`,14,22);
 g.font='500 11px system-ui';g.globalAlpha=.8;g.fillText(`на кедре ещё ${s.left}`,14,39);g.globalAlpha=1;
 coneArt(g,156,28,9,0,L,true);
 // the metronome: the needle runs side to side with the cedar; its ends are the beat zones
 const b=conesMeter(s.ext,s.t,s.win),mw=Math.min(150,w*.36),mx=w-mw/2-10,my=30;
 g.fillStyle=L.chip;rr(g,mx-mw/2-4,6,mw+8,44,10);g.fill();
 g.strokeStyle=L.track;g.globalAlpha=.25;g.lineWidth=6;g.lineCap='round';g.beginPath();g.moveTo(mx-mw/2+8,my);g.lineTo(mx+mw/2-8,my);g.stroke();g.globalAlpha=1;
 const span=mw/2-8;
 for(const d of [-1,1]){g.strokeStyle=L.ok;g.lineWidth=6;g.globalAlpha=b.near&&Math.sign(b.p)===d?1:.55;g.beginPath();g.moveTo(mx+d*span,my);g.lineTo(mx+d*span*(1-b.zone),my);g.stroke();}g.globalAlpha=1;
 const nx=mx+b.p*span;g.fillStyle=b.near&&s.ready?L.ok:L.text;g.beginPath();g.arc(nx,my,b.near&&s.ready?7:5.5,0,TAU);g.fill();
 g.font='500 10px system-ui';g.fillStyle=L.text;g.globalAlpha=.75;g.textAlign='center';g.fillText(s.ready?'бей на краю':'замах…',mx,my+15);g.globalAlpha=1;
}

/* ---------------------------------------------------------------- «Звёздная карта»: a night on the hill by the old observatory.
 * The note of the stargazer on top (the figures' folk names and the sketch of the one to find), under it the sky turning about
 * the pole star «Прикол», the tower with its dome and telescope on the hill. Sky field: stars within 440 of the pole (STARS). */
const STARS_LOOK={
 day:{sky:['#22315f','#3d4a7e','#7b6a98'],glow:'rgba(255,190,150,.35)',hill:'#262c44',hill2:'#323a58',edge:'#1a1f33',tower:'#3b405c',towerEdge:'#1d2134',
  dome:'#5a6286',domeHi:'#7a83a8',win:'#ffcf7a',paper:'#f1e4c2',paperEdge:'#b79e6c',ink:'#4a3524',inkSoft:'rgba(74,53,36,.45)',chip:'rgba(255,251,240,.92)',text:'#2f3326',
  ring:'rgba(220,228,255,.10)',gold:'#ffd27a',goldGlow:'rgba(255,200,90,.75)',bad:'#ff7a6a',ok:'#2f7a4a',miss:'#b23a2a'},
 night:{sky:['#070c1c','#0e1630','#1c2746'],glow:'rgba(120,140,220,.18)',hill:'#0c1020',hill2:'#121830',edge:'#05070f',tower:'#1c2136',towerEdge:'#070912',
  dome:'#2c3352',domeHi:'#414a70',win:'#ffc861',paper:'#dccb9f',paperEdge:'#9c8458',ink:'#3c2a1c',inkSoft:'rgba(60,42,28,.45)',chip:'rgba(20,30,26,.88)',text:'#e3ece2',
  ring:'rgba(200,210,255,.08)',gold:'#ffcf6a',goldGlow:'rgba(255,196,80,.8)',bad:'#ff6b5b',ok:'#9fe0a8',miss:'#ff9a8a'}};
const SKY_R=470;                                   // the field: stars within 440 of the pole, plus a margin
const STAR_DISC=440/470,STAR_PAD=8;   // the stars stay within the plan's sky radius; PAD covers a star's glow
// Where the tower stands: its foot on the hill, the dome, and the box (with the telescope) it covers.
function towerAt(lay,w,h){
 const dr=lay.dr,dx=lay.wide?Math.min(w-dr*1.6,lay.cx+lay.R+dr*1.8):w-dr*1.6,base=skyHillY(lay,w,h,dx),dy=base-dr*(lay.wide?1.6:2.2);
 return {dr,dx,base,dy,box:[dx-dr*1.08,dy-dr*1.75,dx+dr*1.08,base]};}
// How far the front hill and the tower keep from the disc of stars (px; below zero one could hide a star).
export function starsClear(lay,w,h){
 const r=lay.R*STAR_DISC+STAR_PAD;let hill=1e9;
 for(let x=Math.max(0,lay.cx-r);x<=Math.min(w,lay.cx+r);x+=2){const dx=x-lay.cx;
  hill=Math.min(hill,skyHillY(lay,w,h,x)-lay.groundH*.21-(lay.cy+Math.sqrt(Math.max(0,r*r-dx*dx))));}
 const [x0,y0,x1,y1]=towerAt(lay,w,h).box,bx=Math.max(x0-lay.cx,0,lay.cx-x1),by=Math.max(y0-lay.cy,0,lay.cy-y1);
 return {hill,tower:Math.hypot(bx,by)-r};}
export function starsLayout(w,h){
 const wide=w>h*1.25,g0=Math.max(44,Math.min(90,h*.12));
 const noteW=Math.min(300,w*.27),noteH=Math.max(96,Math.min(150,h*.23));
 const place=(R,groundH,dr)=>{
  if(wide)return {wide,R,cx:Math.max(noteW+24+R,w/2),cy:R+6,k:R/SKY_R,note:{x:12,y:12,w:noteW,h:Math.min(h-g0-24,300)},groundH,dr};
  return {wide,R,cx:w/2,cy:noteH+8+R,k:R/SKY_R,note:{x:8,y:6,w:w-16,h:noteH-6},groundH,dr};};
 let R=wide?Math.min((h-g0*.55)/2-6,(w-noteW-40)/2):Math.min(w*.47,(h-noteH-g0*.55)/2-6);
 // a tall stage: the hill grows into the room under the sky
 let gh=wide?g0:Math.max(g0,Math.min(h*.3,(h-(noteH+8+R)-R*STAR_DISC)/.32*.85));
 let dr=wide?Math.min(70,R*.2):Math.max(18,R*.13),lay=place(R,gh,dr);
 // neither the front hill nor the tower may cover a star: lower the hill, shrink the tower, then the sky
 for(let i=0;i<60;i++){const c=starsClear(lay,w,h);if(c.hill>=0&&c.tower>=0)break;
  if(c.hill<0&&gh>g0)gh=Math.max(g0,gh+c.hill*1.5-1);
  else if(c.tower<0&&dr>16)dr=Math.max(16,dr-2);
  else R*=.97;
  lay=place(R,gh,dr);}
 return lay;}
function skyAt(lay,ang,x,y){const c=Math.cos(ang),s=Math.sin(ang);return [lay.cx+(x*c-y*s)*lay.k,lay.cy+(x*s+y*c)*lay.k];}
function skyHillY(lay,w,h,x){const u=(x-lay.cx)/(w/2);return h-lay.groundH*(.32+.68*Math.min(1.4,u*u));}
function skyBack(g,w,h,lay,L,s){
 const gr=g.createLinearGradient(0,0,0,h);gr.addColorStop(0,L.sky[0]);gr.addColorStop(.6,L.sky[1]);gr.addColorStop(1,L.sky[2]);g.fillStyle=gr;g.fillRect(0,0,w,h);
 const hz=g.createRadialGradient(w*.5,h,0,w*.5,h,h*.6);hz.addColorStop(0,L.glow);hz.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=hz;g.fillRect(0,0,w,h);
 // dust: tiny stars that turn with the sky (not tappable)
 for(let i=0;i<170;i++){const r=Math.sqrt(hash(i,1))*640,a=hash(i,2)*TAU,[x,y]=skyAt(lay,s.ang,r*Math.cos(a),r*Math.sin(a));
  if(x<0||x>w||y<0||y>h)continue;g.globalAlpha=.25+.35*hash(i,3)*(s.night?1:.7);g.fillStyle='#dfe6ff';g.fillRect(x,y,1.1,1.1);}
 g.globalAlpha=1;
 // the turning: faint rings about the pole
 g.strokeStyle=L.ring;g.lineWidth=1;g.setLineDash([2,6]);
 for(const r of [150,300,440]){g.beginPath();g.arc(lay.cx,lay.cy,r*lay.k,0,TAU);g.stroke();}
 g.setLineDash([]);
 // the pole star «Прикол»
 const zx=lay.cx,zy=lay.cy,zr=Math.max(3,5*lay.k*2);
 g.strokeStyle='rgba(255,236,190,.55)';g.lineWidth=1;g.beginPath();g.moveTo(zx-zr*2.2,zy);g.lineTo(zx+zr*2.2,zy);g.moveTo(zx,zy-zr*2.2);g.lineTo(zx,zy+zr*2.2);g.stroke();
 g.fillStyle='#fff3cf';g.beginPath();g.arc(zx,zy,zr*.55,0,TAU);g.fill();
 g.font=`600 ${Math.max(9,Math.round(11*lay.k*2.2))}px system-ui`;g.textAlign='left';g.fillStyle='rgba(255,240,205,.55)';g.fillText('Прикол',zx+zr*1.6,zy-zr*1.2);}
function starArt(g,x,y,m,z,tw,lit){
 const r=(1.3+m*1.25)*z,col=m===3?'#fff2d0':m===2?'#eef2ff':'#c3cff0';
 const gl=g.createRadialGradient(x,y,0,x,y,r*4.2);gl.addColorStop(0,lit?'rgba(255,210,120,.55)':'rgba(220,230,255,.32)');gl.addColorStop(1,'rgba(0,0,0,0)');
 g.fillStyle=gl;g.beginPath();g.arc(x,y,r*4.2,0,TAU);g.fill();
 g.globalAlpha=tw;g.fillStyle=lit?'#ffe2a0':col;g.beginPath();g.arc(x,y,r,0,TAU);g.fill();
 if(m===3){g.strokeStyle=lit?'rgba(255,226,160,.7)':'rgba(240,244,255,.55)';g.lineWidth=1;g.beginPath();g.moveTo(x-r*2.6,y);g.lineTo(x+r*2.6,y);g.moveTo(x,y-r*2.6);g.lineTo(x,y+r*2.6);g.stroke();}
 g.globalAlpha=1;}
function skyTrail(g,lay,ang,x,y,m){
 const d=Math.hypot(x,y);if(d<30)return;const a0=Math.atan2(y,x)+ang;
 g.strokeStyle=`rgba(210,220,255,${.05+.03*m})`;g.lineWidth=Math.max(1,(m*.7)*lay.k*2);g.lineCap='round';
 g.beginPath();g.arc(lay.cx,lay.cy,d*lay.k,a0-.16,a0-.02);g.stroke();}
function observatoryArt(g,w,h,lay,L,s){
 // hills: low in the middle under the sky, higher at the sides
 g.fillStyle=L.hill2;g.beginPath();g.moveTo(0,h);
 for(let x=0;x<=w;x+=6)g.lineTo(x,skyHillY(lay,w,h,x)-lay.groundH*.18*Math.sin(x/w*7+1)*.5-lay.groundH*.12);g.lineTo(w,h);g.closePath();g.fill();
 // the tower and its dome, in the corner the sky leaves free
 const {dr,dx,base,dy}=towerAt(lay,w,h),tw=dr*1.7;
 g.lineWidth=Math.max(1.5,dr*.06);g.strokeStyle=L.towerEdge;
 g.fillStyle=L.tower;g.beginPath();g.moveTo(dx-tw/2,base+4);g.lineTo(dx-tw/2*.92,dy);g.lineTo(dx+tw/2*.92,dy);g.lineTo(dx+tw/2,base+4);g.closePath();g.fill();g.stroke();
 // stone courses
 g.strokeStyle='rgba(0,0,0,.22)';g.lineWidth=1;for(let yy=dy+dr*.35;yy<base;yy+=dr*.32){g.beginPath();g.moveTo(dx-tw/2*.95,yy);g.lineTo(dx+tw/2*.95,yy);g.stroke();}
 // a lit window and a door
 g.fillStyle=L.win;g.globalAlpha=s.night?1:.85;rr(g,dx-dr*.18,dy+dr*.35,dr*.36,dr*.46,dr*.18);g.fill();
 const wl=g.createRadialGradient(dx,dy+dr*.55,0,dx,dy+dr*.55,dr*1.3);wl.addColorStop(0,'rgba(255,200,100,.28)');wl.addColorStop(1,'rgba(255,200,100,0)');g.fillStyle=wl;g.beginPath();g.arc(dx,dy+dr*.55,dr*1.3,0,TAU);g.fill();g.globalAlpha=1;
 g.fillStyle=L.towerEdge;rr(g,dx-dr*.2,base-dr*.55,dr*.4,dr*.6,dr*.2);g.fill();
 // the dome with its slit
 g.fillStyle=L.dome;g.strokeStyle=L.towerEdge;g.lineWidth=Math.max(1.5,dr*.06);g.beginPath();g.moveTo(dx-dr,dy);g.arc(dx,dy,dr,Math.PI,0);g.closePath();g.fill();g.stroke();
 g.strokeStyle=L.domeHi;g.globalAlpha=.6;g.lineWidth=Math.max(1,dr*.05);g.beginPath();g.arc(dx,dy,dr*.78,Math.PI*1.12,Math.PI*1.4);g.stroke();g.globalAlpha=1;
 g.fillStyle=L.towerEdge;g.beginPath();g.moveTo(dx-dr*.12,dy);g.lineTo(dx-dr*.05,dy-dr*.98);g.lineTo(dx+dr*.13,dy-dr*.97);g.lineTo(dx+dr*.12,dy);g.closePath();g.fill();
 g.fillStyle=L.tower;g.strokeStyle=L.towerEdge;rr(g,dx-dr*1.06,dy-dr*.04,dr*2.12,dr*.16,3);g.fill();g.stroke();
 // the telescope through the open slit, aimed up at the sky
 const ta=-Math.PI*.5-.28,tl=dr*1.45,tx=dx+dr*.02,ty=dy-dr*.3;
 g.save();g.translate(tx,ty);g.rotate(ta);
 g.fillStyle='#8b6a3c';g.strokeStyle=L.towerEdge;g.lineWidth=Math.max(1.2,dr*.05);rr(g,0,-dr*.13,tl,dr*.26,dr*.08);g.fill();g.stroke();
 g.fillStyle='#c9a35a';rr(g,tl*.62,-dr*.15,dr*.14,dr*.3,2);g.fill();g.fillStyle='#d8b46a';rr(g,tl-dr*.06,-dr*.16,dr*.12,dr*.32,2);g.fill();g.stroke();
 g.restore();
 // the near hill over the tower's foot
 g.fillStyle=L.hill;g.beginPath();g.moveTo(0,h);for(let x=0;x<=w;x+=6)g.lineTo(x,skyHillY(lay,w,h,x)+lay.groundH*.08);g.lineTo(w,h);g.closePath();g.fill();
 // a few firs on the near hill: three tiers each
 for(const f of [.05,.13,.2,.7,.97]){const fx=f*w,fy=skyHillY(lay,w,h,fx)+lay.groundH*.12,fh=lay.groundH*(.55+.35*hash(f,4));
  if(Math.abs(fx-dx)<tw*.9)continue;g.fillStyle=L.edge;
  for(let t=0;t<3;t++){const top=fy-fh*(1-t*.27),bw=fh*(.16+t*.07),by=fy-fh*(.42-t*.2);
   g.beginPath();g.moveTo(fx,top);g.lineTo(fx+bw,by);g.lineTo(fx-bw,by);g.closePath();g.fill();}
  g.fillRect(fx-fh*.03,fy-fh*.05,fh*.06,fh*.1);}}
function noteArt(g,lay,L,s){
 const n=lay.note,{x,y}=n,w=n.w,h=n.h;
 // torn parchment
 g.fillStyle='rgba(0,0,0,.25)';g.beginPath();g.rect(x+2,y+3,w,h);g.fill();
 g.fillStyle=L.paper;g.strokeStyle=L.paperEdge;g.lineWidth=1.2;g.beginPath();g.moveTo(x,y);
 for(let i=0;i<=24;i++)g.lineTo(x+w*i/24,y+(i%2?1.5:0));
 for(let i=0;i<=10;i++)g.lineTo(x+w-(i%2?2:0),y+h*i/10);
 for(let i=24;i>=0;i--)g.lineTo(x+w*i/24,y+h-(i%2?2.5:0)-hash(i,9)*2);
 for(let i=10;i>=0;i--)g.lineTo(x+(i%2?2:0),y+h*i/10);g.closePath();g.fill();g.stroke();
  const sk=lay.wide?{x:x+14,y:y+h*.42,w:w-28,h:h*.54}:{x:x+w*.42,y:y+6,w:w*.56,h:h-12};
 const lx=x+12;let ly=y+20,fs=Math.max(11,Math.min(14,h*.11));
 g.textAlign='left';g.fillStyle=L.ink;g.font=`italic 600 ${fs-1}px Georgia,serif`;g.fillText('Записка звездочёта',lx,ly);
 ly+=fs*.6;
 s.note.names.forEach((nm,i)=>{ly+=fs*1.45;const cur=i===s.note.k,done=i<s.note.k;
  g.font=`${cur?'700':'500'} ${fs}px Georgia,serif`;g.globalAlpha=cur?1:done?.55:.4;g.fillStyle=L.ink;
  const t=`${i+1}. ${i>s.note.k?'…':nm}`;g.fillText(t,lx,ly);
  if(done){const tw=g.measureText(t).width;g.strokeStyle=L.ink;g.lineWidth=1.2;g.beginPath();g.moveTo(lx,ly-fs*.32);g.lineTo(lx+tw,ly-fs*.32);g.stroke();}
  g.globalAlpha=1;});
 // the sketch of the current figure, drawn as the sky stood the night it was written
 const P=s.note.pts,c=Math.cos(s.note.ang),sn=Math.sin(s.note.ang),R=P.map(([px,py,m])=>[px*c-py*sn,px*sn+py*c,m]);
 const xs=R.map(p=>p[0]),ys=R.map(p=>p[1]),bw=Math.max(...xs)-Math.min(...xs),bh=Math.max(...ys)-Math.min(...ys);
 const z=Math.min((sk.w-24)/bw,(sk.h-20)/bh),ox=sk.x+sk.w/2-(Math.max(...xs)+Math.min(...xs))/2*z,oy=sk.y+sk.h/2-(Math.max(...ys)+Math.min(...ys))/2*z;
 const at=i=>[ox+R[i][0]*z,oy+R[i][1]*z],st0=s.note.start;
 g.strokeStyle=L.ink;g.lineWidth=1.6;g.lineCap='round';g.globalAlpha=.85;
 for(const [a,b] of s.note.lines){const [p,q]=[at(a),at(b)];g.beginPath();g.moveTo(p[0],p[1]);g.lineTo(q[0],q[1]);g.stroke();}
 g.globalAlpha=1;
 // the line out of the start carries an arrow: the way to go first
 {const first=s.note.lines.find(l=>l.includes(st0)),o=first[0]===st0?first[1]:first[0],[a,b]=[at(st0),at(o)];
  const ang=Math.atan2(b[1]-a[1],b[0]-a[0]),mx=a[0]+(b[0]-a[0])*.55,my=a[1]+(b[1]-a[1])*.55;
  g.fillStyle=L.ink;g.beginPath();g.moveTo(mx+Math.cos(ang)*6,my+Math.sin(ang)*6);g.lineTo(mx+Math.cos(ang+2.5)*6,my+Math.sin(ang+2.5)*6);g.lineTo(mx+Math.cos(ang-2.5)*6,my+Math.sin(ang-2.5)*6);g.closePath();g.fill();}
 R.forEach((p,i)=>{const [px,py]=at(i),r=1.6+p[2]*1.3;g.fillStyle=L.ink;g.beginPath();g.arc(px,py,r,0,TAU);g.fill();});
 const [sx,sy]=at(st0);g.strokeStyle='#a2382a';g.lineWidth=1.6;g.beginPath();g.ellipse(sx,sy,8,7,.3,0,TAU);g.stroke();}
export function drawStarsScene(g,w,h,s){
 const L=STARS_LOOK[s.night?'night':'day'],lay=starsLayout(w,h),z=Math.max(.95,Math.min(1.6,lay.k*2.4));
 skyBack(g,w,h,lay,L,s);
 g.globalAlpha=s.fade??1;for(const st of s.stars)skyTrail(g,lay,s.ang,st.x,st.y,st.m);g.globalAlpha=1;
 // the links already drawn
 const P=s.stars.map(st=>skyAt(lay,s.ang,st.x,st.y));
 g.save();g.shadowColor=L.goldGlow;g.shadowBlur=8;g.strokeStyle=L.gold;g.lineWidth=Math.max(2,2.4*z);g.lineCap='round';
 for(const [a,b] of s.links){g.beginPath();g.moveTo(P[a][0],P[a][1]);g.lineTo(P[b][0],P[b][1]);g.stroke();}g.restore();
 s.stars.forEach((st,i)=>{const lit=s.lit.includes(i),tw=(s.calm?1:.82+.18*Math.sin(s.t/520+i*1.7))*(s.fade??1);starArt(g,P[i][0],P[i][1],st.m,z,tw,lit);});
 if(s.cur!=null){const [x,y]=P[s.cur],r=(9+3*Math.sin(s.t/260))*z;g.strokeStyle=L.gold;g.lineWidth=1.6;g.globalAlpha=.8;g.beginPath();g.arc(x,y,r,0,TAU);g.stroke();g.globalAlpha=1;}
 if(s.key!=null&&P[s.key]){const [x,y]=P[s.key];g.strokeStyle='#ffffff';g.lineWidth=2;g.setLineDash([4,3]);g.beginPath();g.arc(x,y,14*z,0,TAU);g.stroke();g.setLineDash([]);}
 if(s.flash){const [x,y]=P[s.flash.i],a=s.flash.age;g.strokeStyle=s.flash.ok?L.gold:L.bad;g.lineWidth=2.4;g.globalAlpha=1-a;g.beginPath();g.arc(x,y,(8+22*a)*z,0,TAU);g.stroke();g.globalAlpha=1;}
 observatoryArt(g,w,h,lay,L,s);
 noteArt(g,lay,L,s);
 // the count chip in the sky's free corner
 const cx=lay.wide?lay.note.x:8,cy=lay.wide?lay.note.y+lay.note.h+10:lay.note.y+lay.note.h+8;
 g.fillStyle=L.chip;rr(g,cx,cy,128,40,10);g.fill();g.textAlign='left';g.fillStyle=L.text;g.font='650 12px system-ui';g.fillText(`Созвездий ${s.found} из ${s.total}`,cx+9,cy+17);
 g.font='500 11px system-ui';g.globalAlpha=.8;g.fillText(`клякс: ${s.blots}`,cx+9,cy+32);g.globalAlpha=1;
 if(s.say){const [x,y]=P[s.say.i],fs=Math.max(13,Math.round(15*z));g.globalAlpha=s.say.age<.7?1:(1-s.say.age)/.3;
  g.font=`700 ${fs}px system-ui`;g.textAlign='center';const tw=g.measureText(s.say.text).width,yy=y-18*z-s.say.age*14;
  g.fillStyle=L.chip;rr(g,x-tw/2-8,yy-fs*.95,tw+16,fs*1.35,8);g.fill();g.fillStyle={ok:L.ok,miss:L.miss}[s.say.kind];g.fillText(s.say.text,x,yy);g.globalAlpha=1;}}
