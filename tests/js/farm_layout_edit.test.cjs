// «Перепланировка»: the client draft of the layout (qw_farm/static/layout_edit.js) and its wiring in app.js.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const stat=path.join(__dirname,'../../qw_farm/static');
const load=()=>import(pathToFileURL(path.join(stat,'layout_edit.js')).href);

const objects=()=>[
 {id:'a',type:'bakery',x:3,y:3,w:2,h:2,jobs:[{id:'j'}]},
 {id:'b',type:'cowshed',x:5,y:3,w:3,h:2,animal:'cow'},
 {id:'p',type:'plot',x:3,y:6,w:1,h:1,crop:{id:'wheat'}},
];
const catalog={buildings:{bakery:{},cowshed:{},flowerbed:{decor:true},duckpond:{}}};

test('two buildings swap through an overlap: red while they overlap, then one save of both',async()=>{
 const L=await load(),st=L.begin(),obj=objects(),[a,b]=obj;
 assert.equal(L.blocker(st,obj,10),'Пока ничего не переставлено.');
 L.select(st,'a');L.moveTo(st,a,{x:6,y:3});
 assert.equal(st.selected,null);
 assert.deepEqual([...L.conflicts(st,obj,10)].sort(),['a','b']);
 assert.match(L.blocker(st,obj,10),/Пересекаются: 2/);
 L.moveTo(st,b,{x:3,y:3});L.moveTo(st,a,{x:6,y:3});
 assert.equal(L.conflicts(st,obj,10).size,0);
 assert.equal(L.blocker(st,obj,10),'');
});

test('a clean swap saves only the moved objects; work and crops stay with them',async()=>{
 const L=await load(),st=L.begin(),obj=objects(),[a,b]=obj;
 L.moveTo(st,a,{x:6,y:3});L.moveTo(st,b,{x:3,y:3});
 assert.deepEqual([...L.conflicts(st,obj,10)],[]);
 assert.equal(L.blocker(st,obj,10),'');
 assert.deepEqual(L.changes(st,obj),[{object:'a',x:6,y:3,orientation:0},{object:'b',x:3,y:3,orientation:0}]);
 const draft=L.draft(st,obj);
 assert.deepEqual(draft.find(o=>o.id==='a').jobs,[{id:'j'}]);
 assert.equal(draft.find(o=>o.id==='p'),obj[2],'an untouched object is the live one');
});

test('the pocket frees cells and blocks saving until everything is back on the map',async()=>{
 const L=await load(),st=L.begin(),obj=objects(),[a,b]=obj;
 L.toPocket(st,b);
 assert.equal(L.draft(st,obj).some(o=>o.id==='b'),false);
 L.moveTo(st,a,{x:5,y:3});
 assert.match(L.blocker(st,obj,10),/В кармане: 1/);
 assert.equal(L.moved(st,obj),2);
 L.select(st,'b');L.moveTo(st,b,{x:3,y:6});
 assert.equal(st.pocket.size,0);
 assert.match(L.blocker(st,obj,10),/Пересекаются: 2/,'the cowshed now lies on the bed');
 L.restore(st,b);
 assert.equal(L.blocker(st,obj,10),'Пересекаются: 2. Разведи их или убери в карман.','back on its old place it meets the moved bakery');
});

test('turning swaps the size, only walled buildings turn, the land edge is a conflict',async()=>{
 const L=await load(),st=L.begin(),obj=objects(),b=obj[1];
 assert.equal(L.rotatable('cowshed',catalog),true);
 assert.equal(L.rotatable('flowerbed',catalog),false);
 assert.equal(L.rotatable('duckpond',catalog),false);
 assert.equal(L.rotatable('plot',catalog),false);
 assert.equal(L.rotatable('house',catalog),true);
 L.turn(st,b);
 assert.deepEqual(L.place(st,b),{x:5,y:3,w:2,h:3,orientation:1});
 assert.deepEqual(L.changes(st,obj),[{object:'b',x:5,y:3,orientation:1}]);
 L.moveTo(st,b,{x:9,y:3});
 assert.deepEqual([...L.conflicts(st,obj,10)],['b']);
});

test('objects gone from the live farm leave the draft',async()=>{
 const L=await load(),st=L.begin(),obj=objects();
 L.moveTo(st,obj[0],{x:0,y:8});L.toPocket(st,obj[1]);st.selected='b';
 L.prune(st,[obj[2]]);
 assert.equal(st.pos.size+st.pocket.size,0);
 assert.equal(st.selected,null);
});

test('app.js wires the draft: entry in «Участок», taps, one relayout command, Escape and visits cancel it',()=>{
 const app=fs.readFileSync(path.join(stat,'app.js'),'utf8'),scene=fs.readFileSync(path.join(stat,'scene.js'),'utf8');
 assert.match(app,/button\('Перепланировка',beginLayout/);
 assert.match(app,/if\(S\.layout\)\{layoutTap\(o,cell\);return;\}/);
 assert.match(app,/command\('relayout',\{moves:LAYOUT\.changes\(st,S\.me\.objects\)\}\)/);
 assert.match(app,/if\(S\.layout&&!S\.layout\.saving\)\{e\.preventDefault\(\);cancelLayout\(\);return;\}/);
 assert.match(app,/async function visit\(id\)\{if\(S\.layout\)cancelLayout\(\);/);
 assert.match(app,/if\(S\.layout&&S\.farm===S\.me\)syncLayout\(\);/);
 assert.match(scene,/if\(this\.relayout\)\{const L=this\.relayout;/);
 // this.layout is the scene's own tree layout: the draft must not take that name
 assert.doesNotMatch(app,/scene\.layout\b/);
 const api=fs.readFileSync(path.join(__dirname,'../../qw_farm/api.py'),'utf8');
 assert.match(api,/'layout_edit\.js'/);
});
