const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
// «Плетёнка», «Корень марены», «Раскол», «Сеть у косяка», «Перегон», «Шишкобой», «Звёздная карта» and «Вьюк на двоих»: the client replay must equal the server replay on tests/fixtures/farm_trip_games/land.json
// (built by qw_farm/land_games.py in tests/test_farm_land_games.py).
const source=fs.readFileSync(path.join(__dirname,'../../qw_farm/static/land_games.js'),'utf8').replace(/^import .*$/mg,'').replace(/export (const|function|class) /g,'$1 ');
const names='LAND WEAVE ROOT turn matched ends weaveResult rootResult rootStart rootStarts rootStep openBeads landResult landQuality packState packScore packFinish masterMove packTilt splitResult splitCut splitCost splitScore splitUnits shoalResult shoalAt shoalCatch herdResult herdStart herdStep herdScore herdWhistleOk herdPenned conesResult conesStart conesStep conesHit conesReady conesOver conesScore conesBeat starsResult starsStart starsTap starsOver starsScore starsLayout starsClear'.split(' ');
const ctx={Set,Map,Math,Object,String,Array,Number,JSON};
vm.createContext(ctx);vm.runInContext(source+`\nglobalThis.api={${names.join(',')}};`,ctx);
const api=ctx.api,data=JSON.parse(fs.readFileSync(path.join(__dirname,'../fixtures/farm_trip_games/land.json'),'utf8'));
const plain=x=>JSON.parse(JSON.stringify(x));

test('land rules shipped by the server equal the client defaults',()=>{
 assert.deepEqual(plain(api.LAND),data.rules);
});

test(`land games: every case matches the server replay (${data.cases.length} cases)`,()=>{
 assert.ok(data.cases.length>=18);
 for(const c of data.cases){
  const r=api.landResult(c.kind,data.plans[c.plan_ref],c.log,data.rules);
  if(c.result===null){assert.equal(r,null,c.name);continue;}
  assert.deepEqual(plain(r),c.result,c.name);
 }
});

test('fixtures cover a woven basket, an unwoven one, a whole root and a torn one',()=>{
 const res=data.cases.filter(c=>c.result);
 assert.ok(res.some(c=>c.kind==='weave'&&c.result.woven&&c.result.score===1000));
 assert.ok(res.some(c=>c.kind==='weave'&&!c.result.woven&&c.result.score>0));
 assert.ok(res.some(c=>c.kind==='root'&&c.result.score===1000));
 assert.ok(res.some(c=>c.kind==='root'&&c.result.torn.length&&c.result.lost>0));
});

test('live stepping equals the replay: the same strokes give the same root',()=>{
 for(const c of data.cases.filter(c=>c.kind==='root'&&c.result)){
  const plan=data.plans[c.plan_ref],st=api.rootStart();
  for(const s of c.log.strokes){if(!api.rootStarts(plan,st,s[0][1],s[0][2],data.rules))continue;for(let i=0;i<s.length;i++)if(api.rootStep(plan,st,s,i,data.rules))break;}
  assert.equal(st.got.size-1,c.result.got,c.name);assert.equal(st.lost.size,c.result.lost,c.name);
 }
});

test('pack: a perfect load, a half one finished by the master, a bad move refused',()=>{
 const pack=data.cases.filter(c=>c.kind==='pack');
 assert.ok(pack.some(c=>c.result&&c.result.score===1000&&c.result.master===0));
 assert.ok(pack.some(c=>c.result&&c.result.master===6&&c.result.score===Math.floor(c.result.load_score*6/12)));
 assert.ok(pack.some(c=>c.result===null));
 for(const c of pack.filter(c=>c.result)){
  const plan=data.plans[c.plan_ref],st=api.packState(plan,c.result.moves,data.rules);
  assert.equal(api.packTilt(st.load,data.rules),c.result.tilt,c.name);
 }
});

test('split: the generator cuts give 1000, a false vein spoils a block, live cutting equals the replay',()=>{
 const split=data.cases.filter(c=>c.kind==='split');
 assert.ok(split.some(c=>c.name.endsWith('/perfect')&&c.result.score===1000));
 assert.ok(split.some(c=>c.name.endsWith('/false')&&c.result.score<1000&&c.result.wedges===data.plans[c.plan_ref].wedges));
 assert.ok(split.some(c=>c.result===null));
 for(const c of split.filter(c=>c.result)){
  const plan=data.plans[c.plan_ref],pieces=[[0,0,plan.w,plan.h]];let spent=0;
  for(const [,a,line,t] of c.log.cuts){const cost=api.splitCost(plan,pieces,[a,line,t]);assert.equal(api.splitCut(plan,pieces,[a,line,t]),cost,c.name);spent+=cost;}
  assert.equal(spent,c.result.wedges,c.name);assert.deepEqual(plain(pieces),c.result.pieces,c.name);
 }
});

test('a quarter turn goes N -> E -> S -> W and the quality is x1.0..x1.6',()=>{
 assert.equal(api.turn(1),2);assert.equal(api.turn(8),1);assert.equal(api.turn(5),10);assert.equal(api.turn(3,4),3);
 assert.equal(api.landQuality(0),1000);assert.equal(api.landQuality(1000),1600);assert.equal(api.landQuality(500,{land:data.rules}),1300);
});

test('shoal: leading throws catch every run, throws at the shadow miss, a run let go is empty',()=>{
 const sh=data.cases.filter(c=>c.kind==='shoal');
 assert.ok(sh.some(c=>c.name.endsWith('/perfect')&&c.result.score===1000&&c.result.caught===5));
 assert.ok(sh.some(c=>c.name.endsWith('/shadow')&&c.result.score<200));
 assert.ok(sh.some(c=>c.name.endsWith('/skip')&&c.result.catches[0]===0&&c.result.catches[3]===0));
 assert.ok(sh.some(c=>c.result===null));
 for(const c of sh.filter(c=>c.name.endsWith('/perfect'))){
  const plan=data.plans[c.plan_ref];
  c.log.throws.forEach(([ms,x,y],k)=>{const t=ms-c.result.starts[k]+data.rules.shoal.flight_ms;assert.equal(api.shoalCatch(plan.runs[k],t,x,y),1000,c.name);});
 }
});

test('herd: the shepherd pens all, the straight push jams, live stepping equals the replay',()=>{
 const hd=data.cases.filter(c=>c.kind==='herd');
 assert.ok(hd.some(c=>c.name.endsWith('/perfect')&&c.result.penned===7&&c.result.score===1000));
 assert.ok(hd.some(c=>c.name.endsWith('/whistle')&&c.result.whistles>0));
 assert.ok(hd.some(c=>c.name.endsWith('/down')&&c.result.score<500));
 assert.ok(hd.some(c=>c.result===null));
 for(const c of hd.filter(c=>c.result)){            // the client's own loop: the move and the whistle apply at their step
  const plan=data.plans[c.plan_ref],st=api.herdStart(plan,data.rules);let mi=0,wi=0;
  while(st.t<c.log.end&&api.herdPenned(st)<plan.yaks.length){
   if(mi<c.log.moves.length&&c.log.moves[mi][0]===st.t)st.target=c.log.moves[mi++].slice(1);
   if(wi<c.log.whistles.length&&c.log.whistles[wi]===st.t){assert.ok(api.herdWhistleOk(st,data.rules),c.name);st.whistle=st.t;wi++;}
   api.herdStep(plan,st,data.rules);
  }
  assert.equal(api.herdScore(st,data.rules),c.result.score,c.name);assert.equal(st.t,c.result.end,c.name);
 }
});

test('cones: on the beat fills the box, off the beat and a still box do not, live stepping equals the replay',()=>{
 const cd=data.cases.filter(c=>c.kind==='cones');
 assert.ok(cd.length>0);
 const best=cd.filter(c=>c.name.endsWith('/perfect')).map(c=>c.result.score);
 assert.ok(best.every(s=>s>=700),String(best));
 assert.ok(cd.some(c=>c.name.endsWith('/still')&&c.result.score<400));
 assert.ok(cd.some(c=>c.result===null));
 for(const c of cd.filter(c=>c.result)){            // the client's own loop: the move and the hit apply at their step
  const plan=data.plans[c.plan_ref],st=api.conesStart(plan,data.rules);let mi=0,hi=0;
  while(st.t<c.log.end&&!api.conesOver(st,data.rules)){
   if(mi<c.log.moves.length&&c.log.moves[mi][0]===st.t)st.target=c.log.moves[mi++][1];
   if(hi<c.log.hits.length&&c.log.hits[hi]===st.t){assert.ok(api.conesReady(st,data.rules),c.name);api.conesHit(plan,st,data.rules);hi++;}
   api.conesStep(plan,st,data.rules);
  }
  assert.equal(api.conesScore(st,data.rules),c.result.score,c.name);assert.equal(st.t,c.result.end,c.name);assert.equal(st.caught,c.result.caught,c.name);
 }
});

test('stars: a sharp eye maps the sky, a masher gets nothing, the live pen equals the replay',()=>{
 const sd=data.cases.filter(c=>c.kind==='stars');
 assert.ok(sd.length>0);
 assert.ok(sd.filter(c=>c.name.endsWith('/perfect')).every(c=>c.result.score===1000&&c.result.found===3));
 assert.ok(sd.filter(c=>c.name.endsWith('/mash')).every(c=>c.result.score<=100));
 assert.ok(sd.some(c=>c.result===null));
 for(const c of sd.filter(c=>c.result)){            // the client's own pen: one tap at a time, the round from the state
  const plan=data.plans[c.plan_ref],st=api.starsStart();
  for(const [ms,rd,star] of c.log.taps){assert.equal(rd,st.found,c.name);api.starsTap(plan,st,ms,star);}
  assert.equal(api.starsScore(plan,st,data.rules),c.result.score,c.name);assert.equal(st.found,c.result.found,c.name);assert.equal(st.blots,c.result.blots,c.name);
 }
});
test('stars: neither the front hill nor the tower ever covers a star, on any stage',()=>{
 for(let w=260;w<=1400;w+=20)for(let h=380;h<=900;h+=20){
  const lay=api.starsLayout(w,h),c=api.starsClear(lay,w,h);
  assert.ok(c.hill>=0&&c.tower>=0,`${w}x${h}: hill ${c.hill.toFixed(1)}, tower ${c.tower.toFixed(1)}`);
  assert.ok(lay.R>=Math.min(w,h)*.2,`${w}x${h}: the sky shrank to ${lay.R.toFixed(0)}`);
 }
});
