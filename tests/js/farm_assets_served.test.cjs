// Every module the farm imports must be served: qw_farm/api.py answers only the files listed in ASSETS, and a module
// missing there is a 404 that stops the whole farm from loading (2026-12-13: crew_art.js and kennel_art.js).
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'../..'),STATIC=path.join(root,'qw_farm/static');

function served(){
 const api=fs.readFileSync(path.join(root,'qw_farm/api.py'),'utf8'),names=new Set();
 for(const m of api.matchAll(/ASSETS(?:\s*=\s*|\.update\(\s*)\{([^}]*)\}/g))for(const n of m[1].matchAll(/'([^']+)'/g))names.add(n[1]);
 return names;
}

test('every module imported by a served farm script is served too',()=>{
 const assets=served(),missing=[];
 assert.ok(assets.has('app.js')&&assets.has('scene.js'),'the ASSETS list was read');
 const seen=new Set(),queue=['app.js'];
 while(queue.length){
  const file=queue.pop();if(seen.has(file))continue;seen.add(file);
  const src=fs.readFileSync(path.join(STATIC,file),'utf8');
  for(const m of src.matchAll(/(?:from\s*|import\s*\(\s*)['"]\.\/([\w.-]+?\.js)(?:\?[^'"]*)?['"]/g)){
   const dep=m[1];
   if(!assets.has(dep))missing.push(`${file} -> ${dep}`);
   if(fs.existsSync(path.join(STATIC,dep)))queue.push(dep);
  }
 }
 assert.deepEqual(missing,[],'add these to ASSETS in qw_farm/api.py');
 assert.ok(seen.has('crew_art.js')&&seen.has('kennel_art.js'),'the crew modules are reached from app.js');
});
