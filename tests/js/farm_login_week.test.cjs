// «Неделя Филиныча» (qw_farm/login_week.py) on the client: the card leads the order board, the claim goes to the server
// command, Филиныч offers the gift once a day from the scene frame, and every day of the week has a drawn icon.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..','..');
const app=fs.readFileSync(path.join(root,'qw_farm/static/app.js'),'utf8');
const icons=fs.readFileSync(path.join(root,'qw_farm/static/icons.svg'),'utf8');
const server=fs.readFileSync(path.join(root,'qw_farm/login_week.py'),'utf8');

test('the card is on the order board, right under Филиныч\'s note',()=>{
 assert.match(app,/call\.append\(icon\('owl'\),t\);p\.append\(call\);\s*renderLoginWeek\(p\);\s*marketCards\(p\);/);
});

test('the claim is the server command and takes the bubble away with it',()=>{
 const fn=app.match(/function claimLogin\(\)\{[^\n]*\}/)[0];
 assert.match(fn,/command\('claim_login',\{\}\)/);
 assert.match(fn,/toastList\.splice/);
 assert.match(server,/SCHEMAS = \{'claim_login': set\(\)\}/);
});

test('Филиныч offers the gift from the scene frame, once a Moscow day per device',()=>{
 assert.match(app,/frame:\(\)=>\{[^}]*syncWeekHint\(\)/);
 const fn=app.slice(app.indexOf('function syncWeekHint'),app.indexOf('const PRANK_TEXT'));
 assert.match(fn,/localStorage\.getItem\('qw-farm\.week-hint'\)/);
 assert.match(fn,/if\(w\.today\)return/);
 assert.match(fn,/toastList\.some\(t=>t\.hint\)\)return/,'one bubble at a time');
 assert.match(fn,/owlHint\([^)]*\{label:'Забрать',fn:claimLogin\}/);
});

test('every day of the week has its own drawn icon',()=>{
 const ids=JSON.parse(app.match(/const WEEK_ICONS=(\[[^\]]*\])/)[1].replace(/'/g,'"'));
 assert.equal(ids.length,7);
 for(const id of ids)assert.ok(icons.includes(`<symbol id="${id}"`),id);
 assert.doesNotMatch(icons,/<symbol id="feather"[^>]*><ellipse/,'the feather is a feather, not an egg');
});

// Филиныч's statue (catalog owl_statue): opens at 30 days, stands once, drawn in the tier the days have reached.
const {pathToFileURL}=require('node:url');
const STATIC=path.join(root,'qw_farm/static');
const statueSpec={id:'owl_statue',name:'Статуя Филиныча',cost:0,level:1,w:1,h:1,decor:true,statue:true,source:'Неделя Филиныча: 30 дней на ферме'};
const account=(tier,name)=>({level:5,coins:0,secrets:[],economy:{unlocked:[]},merchant:{curios:[]},login_week:{statue:{tier,name}}});

test('the statue waits for 30 days in the catalogue, then is free once',async()=>{
 const N=await import(pathToFileURL(path.join(STATIC,'farm_nav.js')).href),catalog={crops:{},buildings:{owl_statue:statueSpec}};
 const entry=(me,objects=[])=>N.catalogEntries(catalog,me,objects).find(e=>e.id==='owl_statue');
 const locked=entry(account(null,null));
 assert.equal(locked.locked,true);assert.equal(locked.lock,'Неделя Филиныча: 30 дней на ферме');assert.equal(locked.section,'decor');
 const open=entry(account('bronze','Бронзовый Филиныч'));
 assert.equal(open.locked,false);assert.equal(open.poor,false,'free even with no coins');
 assert.equal(open.spec.tier,'bronze');assert.equal(open.spec.tierName,'Бронзовый Филиныч');
 const placed=entry(account('bronze','Бронзовый Филиныч'),[{type:'owl_statue',x:1,y:1,w:1,h:1}]);
 assert.equal(placed.locked,true);assert.equal(placed.lock,'Уже стоит на ферме');
 assert.match(app,/if\(e\.spec\?\.statue\)return `\$\{e\.spec\.tierName\} · бесплатно`;/);
 assert.match(app,/const repeatable=[^\n]*!b\.curio[^\n]*!b\.statue[^\n]*\)/,'a one-per-farm piece closes the placement mode');
});

test('the scene draws the statue in the tier the server put on it',async()=>{
 const E=await import(pathToFileURL(path.join(STATIC,'scene_expansion.js')).href);
 const draw=tier=>{
  const colours=[],c=new Proxy({},{get:(t,k)=>k in t?t[k]:()=>{},set:(t,k,v)=>{if(k==='fillStyle')colours.push(v);t[k]=v;return true;}});
  const s={c,time:0,shadow(){},ellipse:(x,y,a,b,col)=>colours.push(col),poly:(p,col)=>colours.push(col),line:(a,b,x,y,col)=>colours.push(col)};
  assert.equal(E.specialDecor(s,{type:'owl_statue',tier,x:0,y:0,w:1,h:1},{x:0,y:0}),true);
  return new Set(colours);
 };
 assert.ok(draw('gold').has('#d8b360'));assert.ok(!draw('gold').has('#a8743f'));
 assert.ok(draw('bronze').has('#a8743f'));assert.ok(draw('silver').has('#b6c5bf'));
 assert.ok(draw(undefined).has('#c9c2a8'),'no tier on the object: the stone plaque');
 assert.match(fs.readFileSync(path.join(root,'qw_farm/api.py'),'utf8'),/'owl_statue_art\.js'/,'the server serves the art module');
});

test('«Золотые перья»: the week card shows the wallet and where the feathers came from',()=>{
 assert.match(app,/renderFeathers\(S\.me\.golden_feathers,c\);/);
 const fn=app.slice(app.indexOf('function renderFeathers'),app.indexOf('function syncWeekHint'));
 assert.match(fn,/if\(!gf\)return;/,'no wallet (an old server, a guest) — no block');
 assert.match(fn,/icon\('gold_feather'\)/);assert.match(fn,/`Золотые перья: \$\{gf\.balance\}`/);
 assert.match(fn,/el\('summary','Откуда перья и куда ушли'\)/);
 assert.match(icons,/<symbol id="gold_feather"/);
 assert.match(fs.readFileSync(path.join(root,'qw_farm/static/style.css'),'utf8'),/\.week-feathers-journal summary\{[^}]*min-height:44px/,'a 44 px tap');
});
