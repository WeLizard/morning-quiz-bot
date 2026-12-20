'use strict';
// One scale for every figure of the village (owner 2026-12-20: «персонажи гигантские по сравнению с домами», «гости меньше
// остальных», «как будто приклеены»). Rule: .agents/skills/mqb-vector-art/SKILL.md «Фигурки на карте».
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const stat=path.join(__dirname,'../../qw_farm/static'),read=f=>fs.readFileSync(path.join(stat,f),'utf8');
const css=read('style.css')+'\n'+read('santa-battle.css'),html=read('index.html');
const HEIGHT_WU=48,ART_IN_BOX=46.2/60;   // an adult's height in world units; a figure's art fills 46.2 of its 60-unit box
// every figure drawn over the village art: its box rule and its art (the night tint goes on the art)
const FIGURES=[
 ['.village-npc[data-resident-mode]','.village-npc[data-resident-mode] .village-walker>svg'],
 ['.village-visitor[data-figure]','.village-visitor[data-figure] .village-walker>svg'],
 ['.village-player','.village-player .vp-art'],
 ['.village-crew','.village-crew .bc-art'],
 ['.village-merchant-figure','.village-merchant-figure .vm-figure-art']];
const rule=sel=>{const out=[];let i=-1;while((i=css.indexOf(sel+'{',i+1))>=0)out.push(css.slice(i+sel.length+1,css.indexOf('}',i)));return out.join(';');};

test('figures: sized in world units from one figure unit, so they keep to the houses on every screen',()=>{
 const m=css.match(/\.village-world\{[^}]*--vpx:calc\(var\(--village-width\) \* ([\d.]+)\)/);
 assert.ok(m,'.village-world defines --vpx from the world width');
 assert.ok(Math.abs(+m[1]*2400*60*ART_IN_BOX-HEIGHT_WU)<.05,`a figure's art is ${HEIGHT_WU} world units tall`);
 for(const [box,art] of FIGURES){
  const r=rule(box)+';'+rule(art);
  for(const k of ['width','height'])assert.match(r,new RegExp(`(^|[;{])${k}:calc\\(\\d+ \\* var\\(--vpx\\)\\)`),`${box} ${k} in figure units`);
  assert.doesNotMatch(r,/(^|[;{])(width|height):\d+px/,`${box}: no screen-pixel size`);
 }
});
test('figures: the New Year guests are drawn in world units at an adult height',()=>{
 const svg=read('santa-guests.svg'),vb=svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
 assert.equal(vb[3],66,'the guests box is 66 world units tall (snow and staff included)');
 assert.match(read('app.js'),/guests\.style\.width=`\$\{\(144\/24\)\.toFixed\(3\)\}%`;guests\.style\.height=`\$\{\(66\/18\)\.toFixed\(3\)\}%`/);
});
test('figures: the horseman rides at the same scale (a rider is about 1.4 adults tall)',()=>{
 const m=css.match(/\.village-horseman\{[^}]*width:([\d.]+)%;height:([\d.]+)%/);
 assert.ok(m,'the horseman box is a share of the world');
 const riderWu=+m[2]/100*1800*111/124;   // pumpkin-jack.svg: the rider spans 111 of the 124 viewBox units
 assert.ok(riderWu>HEIGHT_WU*1.3&&riderWu<HEIGHT_WU*1.55,`rider ${riderWu.toFixed(1)} units tall`);
 assert.ok(Math.abs(+m[1]/+m[2]*2400/1800-100/124)<.01,'box keeps the art proportions');
});
test('figures: at night every figure takes the night tint, except in the contrast mode',()=>{
 assert.match(html,/<filter id="vf-night"[^>]*><feColorMatrix type="matrix" values="0\.55 0 0 0 0\.053 0 0\.55 0 0 0\.091 0 0 0\.55 0 0\.174 0 0 0 1 0"\/><\/filter>/);
 const night=css.split('\n').filter(l=>l.startsWith(':root[data-farm-theme=night]:not([data-qw-contrast="1"])')&&l.includes('url(#vf-night)')).join('\n');
 for(const [,art] of FIGURES)assert.ok(night.includes(art),`${art} is tinted at night`);
 for(const art of ['.village-santa-guests img','.village-horseman img'])assert.ok(night.includes(art),`${art} is tinted at night`);
});
test('figures: a guest keeps a 44 px tap target and its feet on the spot',()=>{
 const r=rule('.village-visitor[data-figure]');
 assert.match(r,/height:max\(calc\(60 \* var\(--vpx\)\),44px\)/);assert.match(r,/width:max\(calc\(44 \* var\(--vpx\)\),44px\)/);
 assert.match(r,/align-items:flex-end;margin:calc\(4 \* var\(--vpx\) - max\(calc\(60 \* var\(--vpx\)\),44px\)\)/);
});
test('figures: a resident keeps a 44 px tap target round its feet',()=>{
 assert.match(css,/\.village-npc\[data-resident-mode\]::before\{content:'';position:absolute;left:50%;bottom:0;width:max\(100%,44px\);height:max\(100%,44px\)/);
});
