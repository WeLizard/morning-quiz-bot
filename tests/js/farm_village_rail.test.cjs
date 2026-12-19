// «Полустанок «Деревня»» (FARM_KOMBINAT.md «Железная дорога через всю игру»): the train's timetable, its layers in the village
// world and the halt's sign (the factory land from its level, the halt's sheet before it).
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../../qw_farm/static/app.js'),'utf8');
const css=fs.readFileSync(path.join(__dirname,'../../qw_farm/static/style.css'),'utf8');
const api=fs.readFileSync(path.join(__dirname,'../../qw_farm/api.py'),'utf8');
const villageTest=fs.readFileSync(path.join(__dirname,'farm_village.test.cjs'),'utf8');
// the village harness (Node stub, setup()) of farm_village.test.cjs, as farm_village_visitors.test.cjs uses it
const harness=villageTest.slice(villageTest.indexOf('class Node{'),villageTest.indexOf('\ntest('));
const block=source.slice(source.indexOf('// Living village uses existing personal orders'),source.indexOf('/* ---- r9 stage 15B:'));
const declarations=source.slice(source.indexOf('const VILLAGE_VOICES='),source.indexOf('const fmt='));
const {setup}=new Function('fs','path','vm','source','block','declarations',harness+'\nreturn {setup};')(fs,path,vm,source,block,declarations);
const plain=x=>JSON.parse(JSON.stringify(x));   // objects of the vm realm compared as plain data
const value=name=>{const a=source.indexOf(`const ${name}=`)+`const ${name}=`.length;return vm.runInNewContext('('+source.slice(a,source.indexOf(';\n',a))+')');};

test('one timetable for everyone: by the clock, coming, standing, going and away',()=>{
 const h=setup(),T=value('VILLAGE_TRAIN'),at=s=>h.ctx.villageTrainState(s*1000);
 assert.deepEqual(plain(T),{cycle:480,arrive:30,leave:270,gone:300});
 assert.deepEqual(plain(at(0)),{at:'coming',left:0});
 assert.deepEqual(plain(at(60)),{at:'standing',left:210});
 assert.deepEqual(plain(at(280)),{at:'going',left:0});
 assert.deepEqual(plain(at(400)),{at:'gone',left:80});
 assert.deepEqual(plain(at(480+60)),plain(at(60)),'the cycle repeats');
});

test('the CSS keyframes are the same timetable, and without motion the train stands at the platform',()=>{
 const T=value('VILLAGE_TRAIN'),pct=s=>`${+(s/T.cycle*100).toFixed(2)}%`;
 assert.match(css,new RegExp(`\\.village-train\\{animation:vr-run ${T.cycle}s linear var\\(--d,0s\\) infinite`));
 const kf=css.slice(css.indexOf('@keyframes vr-run{'),css.indexOf('}}',css.indexOf('@keyframes vr-run{'))+2);
 for(const k of [pct(T.arrive),pct(T.leave),pct(T.gone)])assert.ok(kf.includes(k),`${k} in ${kf}`);
 assert.match(css,/prefers-reduced-motion:reduce\)\{\.village-train\{animation:none\}\}/);
});

test('the train lies over the construction sites and under the sun and the night tint; its headlight above the tint',()=>{
 assert.match(source,/villageBuildLayer\('base'\),villageRail\(\),sun,villageFx\(\),night,/);
 assert.match(source,/night\.append\(villageRail\(true\)\);/);
 assert.match(api,/'village-rail\.svg'/,'served as an asset');
 const R=value('VILLAGE_RAIL');
 assert.equal(R.asset,'village-rail.svg');
 for(const k of ['clip','train','front'])assert.equal(R[k].length,4,k);
 const [cx,cy,cw,ch]=R.clip;
 assert.equal(cy+ch,1800,'cut at the bottom edge of the world');assert.ok(cx+cw<=2400);
 assert.ok(R.train[1]+R.away[1]>=1800,'away is out of the world');
});

test('the halt: from the factory land\'s level the sign opens its map, before it the halt\'s sheet; the player goes to the road',()=>{
 const h=setup(),opened=[];h.S.tab='village';h.ctx.syncVillageScene();
 h.ctx.openMenuTab=id=>opened.push(id);h.S.catalog.kombinat={level:71};
 h.S.me.level=70;h.ctx.openVillageHalt();
 assert.equal(vm.runInContext('villageSheet',h.ctx),'halt');assert.deepEqual(opened,[]);
 h.S.me.level=71;h.ctx.openVillageHalt();
 assert.deepEqual(plain(opened),['kombinat']);
 const halt=value('VILLAGE_PLACES').find(p=>p[0]==='halt');
 assert.equal(halt[1],'Полустанок «Деревня»');assert.equal(halt[2],'train');assert.equal(halt[6].length,2,'its own place on the road');
 assert.match(source,/id==='halt'\?villageGo\(at,openVillageHalt,e\)/);
 assert.ok(value('VILLAGE_HOUSES').some(([id,to])=>id==='halt'&&to==='place:halt'),'the platform takes the tap too');
 assert.ok(Number.isInteger(value('VILLAGE_WALK').a['place:halt']),'an approach node on the road');
 assert.match(fs.readFileSync(path.join(__dirname,'../../qw_farm/static/icons.svg'),'utf8'),/<symbol id="train" /);
});

// The order of the factory land on the train (FARM_KOMBINAT.md «Сбыт»): the flat wagon behind the diesel, the load in the box's
// colour; own village only, from the first train after the hand-over through the first half of the wagon's run.
const orderFarm=(wagon,owner=true)=>{
 const h=setup();h.S.me.is_owner=owner;h.S.offset=0;
 h.S.catalog.items={cheese_head_box:{color:'#e2b347',kombinat:'dairy'},chintz_roll:{color:'#d9667a',kombinat:'textile'},wheat:{color:'#e8c25a'}};
 h.S.me.kombinat={wagon};return h;
};
test('the order rides from the next train and through the first half of the wagon\'s run, on one\'s own village only',()=>{
 const T=value('VILLAGE_TRAIN'),left=T.cycle*10+100,run=10800,wagon={left_at:left,back_at:left+run,item:'cheese_head_box'};
 const h=orderFarm(wagon),at=(start,ph=60)=>plain(h.ctx.villageTrainOrder((start+ph)*1000));
 assert.equal(at(T.cycle*10),null,'the train already under way when the order was handed over keeps its make-up');
 assert.deepEqual(at(T.cycle*11),{cargo:'crates',col:'#e2b347'},'the next train takes it');
 assert.deepEqual(at(T.cycle*11,T.cycle-1),{cargo:'crates',col:'#e2b347'},'the whole cycle long');
 const last=Math.ceil((left+run/2)/T.cycle)*T.cycle-T.cycle;
 assert.deepEqual(at(last),{cargo:'crates',col:'#e2b347'});assert.equal(at(last+T.cycle),null,'the way back: no order');
 h.S.me.kombinat.wagon={...wagon,item:'chintz_roll'};
 assert.deepEqual(at(T.cycle*11),{cargo:'rolls',col:'#d9667a'},'the textile factory sends rolls');
 for(const w of [{left_at:left,back_at:left+run},{...wagon,item:'wheat'},null])assert.equal(orderFarm(w).ctx.villageTrainOrder((T.cycle*11+60)*1000),null,JSON.stringify(w));
 assert.equal(orderFarm(wagon,false).ctx.villageTrainOrder((T.cycle*11+60)*1000),null,'a guest sees the plain train');
});

test('the longer train: its own layer box and headlight from the generator, still cut at the world\'s edges',()=>{
 const R=value('VILLAGE_RAIL'),[cx,cy,cw,ch]=R.clip,[ox,oy,ow,oh]=R.order.train;
 assert.deepEqual([ox,oy],plain(R.train.slice(0,2)),'it starts where the plain train does');
 assert.ok(ow>R.train[2]&&ox+ow<=cx+cw,'longer, inside the cut');assert.ok(oy+R.away[1]>=cy+ch,'away is out of the world');
 const [lx,ly]=R.order.light;assert.ok(lx>R.light[0]&&lx<ox+ow&&ly>oy&&ly<oy+oh,'the headlight moved with the diesel');
 const h=setup(),order={cargo:'rolls',col:'#d9667a'},night=h.ctx.villageRail(true,order),plainNight=h.ctx.villageRail(true,null);
 assert.equal(night.dataset.train,'rolls #d9667a');assert.equal(plainNight.dataset.train,'');
 assert.equal(night.style['--ax'],`${(R.away[0]/ow*100).toFixed(2)}%`,'away in its own box');
 const light=night.children[0].children[0];
 assert.equal(light.style.left,`${((lx-ox)/ow*100).toFixed(3)}%`);
 assert.match(source,/train\.append\(art\(long\?`vr-train-\$\{order\.cargo\}`:'vr-train',B\)\)/);
 assert.match(source,/if\(long\)train\.style\.color=order\.col;/,'the load\'s currentColor (CSP: CSSOM, not a style attribute)');
 const svg=fs.readFileSync(path.join(__dirname,'../../qw_farm/static/village-rail.svg'),'utf8');
 for(const id of ['vr-train','vr-train-crates','vr-train-rolls','vr-front'])assert.match(svg,new RegExp(`<symbol id="${id}" `),id);
 for(const id of ['vr-train-crates','vr-train-rolls'])assert.match(svg.slice(svg.indexOf(`<symbol id="${id}"`)).split('</symbol>')[0],/currentColor/,`${id}: the load takes the page's colour`);
 assert.doesNotMatch(svg,/style=/,'no inline styles (CSP)');
});
