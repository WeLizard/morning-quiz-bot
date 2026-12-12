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
