// Филиныч's advice (owner request 2026-12-11): a speech bubble with his face, switched off in ⚙ «Подсказки Филиныча».
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../../qw_farm/static/app.js'),'utf8');

const slice=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
const block=slice('let owlHintsOn=','\nfunction renderToasts(');

function load(stored){
 const store={...(stored||{})},toastList=[],rendered=[];
 const toast=(text,error,action,ms)=>{const t={text,error,action,ms};toastList.push(t);return t;};
 const make=new Function('localStorage','toast','toastList','renderToasts',`${block};return {owlHint,setOwlHints,on:()=>owlHintsOn};`);
 const api=make({getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v;}},toast,toastList,()=>rendered.push(toastList.length));
 return {...api,store,toastList};
}

test('advice is a hint toast while hints are on, and nothing once they are off',()=>{
 const h=load();
 assert.equal(h.on(),true,'on by default');
 assert.equal(h.owlHint('Сорока приехала на рынок!'),true);
 assert.equal(h.toastList.length,1);assert.equal(h.toastList[0].hint,true);
 h.toastList.push({text:'Ошибка',error:true});
 h.setOwlHints(false);
 assert.equal(h.store['qw-farm.hints'],'off');
 assert.deepEqual(h.toastList.map(t=>t.text),['Ошибка'],'switching off removes the open advice, not errors');
 assert.equal(h.owlHint('В деревне праздник.'),false);assert.equal(h.toastList.length,1);
 assert.equal(load({'qw-farm.hints':'off'}).on(),false,'the choice is kept on the device');
});

test('the ⚙ menu has the switch and the advice goes through owlHint',()=>{
 assert.match(source,/\{id:'farm-hints'[^}]*label:'Подсказки Филиныча',toggle:\(\)=>owlHintsOn,onSelect:\(\)=>setOwlHints\(!owlHintsOn\)\}/);
 for(const text of ['Сорока приехала на рынок!','Лиса Даша может стащить пару монет','В деревне праздник','Компост готов!'])
  assert.match(source,new RegExp(`owlHint\\([^)]*${text.replace(/[.*+?^${}()|[\]\\!]/g,'\\$&')}`),text);
 assert.match(source,/icon\('avatar_filinych'\)/,'the bubble shows his face');
});

test('a tap on the bubble closes it, except on its action button',()=>{
 const render=slice('function renderToasts(','\nconst rateUntil=');
 assert.match(render,/n\.addEventListener\('click',e=>\{if\(e\.target\.closest\('\.toast-action'\)\)return;const i=toastList\.indexOf\(t\);if\(i>=0\)toastList\.splice\(i,1\);renderToasts\(\);\}\)/);
 const css=fs.readFileSync(path.join(__dirname,'../../qw_farm/static/style.css'),'utf8');
 assert.match(css,/\.owl-hints \.owl-hint\{pointer-events:auto;cursor:pointer\}/,'the bubble takes taps; the empty corner does not');
});

test('advice waits while a panel or the farm menu is open: hidden, its time stands still, back with what was left',async()=>{
 const {expireToasts}=await import('../../qw_farm/static/scene_map.js');
 const holdHints=new Function(`${slice('function holdHints(','\nlet hintsWaiting=')};return holdHints;`)();
 const hint={text:'Сорока приехала на рынок!',hint:true,until:9000},plain={text:'Продано: +20 монет.',until:3000};
 const list=[hint,plain];
 assert.deepEqual(holdHints(list,true,1000),[plain],'the bubble is not shown while waiting, a plain notice is');
 assert.equal(hint.paused,8000);
 // a minute with the panel open: the plain notice expires, the advice keeps its eight seconds
 assert.deepEqual(holdHints(list,true,61000),[plain]);expireToasts(list,61000);
 assert.deepEqual(list,[hint]);assert.equal(hint.until,69000);
 // the same advice again while waiting may only add time
 hint.until=61000+12000;holdHints(list,true,62000);assert.equal(hint.paused,11000);
 // the panel closes: the bubble is back with the time it had left
 assert.deepEqual(holdHints(list,false,90000),[hint]);
 assert.equal(hint.until,101000);assert.equal('paused' in hint,false);
});

test('one bubble at a time: the newest advice is up, the earlier one waits and comes back with the time it had left',async()=>{
 const {expireToasts}=await import('../../qw_farm/static/scene_map.js');
 const holdHints=new Function(`${slice('function holdHints(','\nlet hintsWaiting=')};return holdHints;`)();
 const gift={text:'Неделя Филиныча',hint:true,until:12000},fox={text:'Лиса Даша',hint:true,until:13000},list=[gift,fox];
 assert.deepEqual(holdHints(list,false,4000),[fox]);assert.equal(gift.paused,8000);
 assert.deepEqual(holdHints(list,false,13000),[gift],'the newest is over: the earlier one is up at once, not at the next redraw');
 expireToasts(list,13000);assert.deepEqual(list,[gift]);assert.equal(gift.until,21000);
 assert.deepEqual(holdHints(list,false,21000),[]);expireToasts(list,21000);assert.deepEqual(list,[],'and it ends in its turn');
});

test('the wait follows the panel, the farm menu and the catalogue; a change of them redraws the corner',()=>{
 const render=slice('function renderToasts(','\nconst rateUntil=');
 assert.match(render,/hintsWaiting=hintsWait\(\);const shown=holdHints\(toastList,hintsWaiting,at\);expireToasts\(toastList,at\)/);
 const wait=slice('function hintsWait(','\nconst hintsResync=');
 for(const cls of ['farm-menu-open','catalog-open','panel-open'])assert.ok(wait.includes(`'${cls}'`),cls);
 assert.match(wait,/narrowScreen\.matches\|\|worldMapVisible\(\)/,'on a PC only the floating sheets of the land maps');
 assert.match(source,/function worldMapVisible\(\)\{return villageVisible\(\)\|\|landsVisible\(\)\|\|landMapVisible\(\);\}/,'the village, the far lands, «Кооператив» and «Заводская слобода»');
 assert.match(source,/new MutationObserver\(hintsResync\)\.observe\(document\.body,\{attributes:true,attributeFilter:\['class'\]\}\)/);
 assert.ok(source.indexOf('let hintsWaiting=')<source.indexOf('const toastList=[]'),'declared before the first toast');
});
