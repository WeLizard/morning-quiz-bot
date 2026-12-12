// The farm that did not open for a server or data reason shows «Ферма не открылась», not the sign-in card (owner, 2026-12-12).
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../../qw_farm/static/app.js'),'utf8');
const login=source.slice(source.indexOf('function showLogin('),source.indexOf('function showRecovery('));
const failure=login.slice(login.indexOf(' if(failure){'),login.indexOf(' if(ended){'));

test('only 401 and 403 lead to the sign-in card; any other failure is the error screen',()=>{
 assert.match(source,/catch\(e\)\{if\(epoch!==farmViewEpoch\)return;if\(e\.status===401\)showLogin\(SESSION_ENDED\);else if\(e\.status===403\)showLogin\(e\.message\);else showLogin\(e\.message,e\);\}/);
 assert.match(source,/catch\(e\)\{S\.config=\{demo:false\};if\(e\.status===401\|\|e\.status===403\)showLogin\(e\.message\);else showLogin\(e\.message,e\);\}/);
 assert.match(login,/if\(!failure\)try\{globalThis\.QW\?\.prefs\?\.clearAccount\?\.\(\);\}catch\{\}/,'a server error keeps the account');
});

test('the error screen says what happened once, offers «Повторить» and a report, and has no «Войти»',()=>{
 assert.ok(failure.length>200,'the failure branch exists');
 assert.match(failure,/el\('h1','Ферма не открылась'\)/);
 assert.match(failure,/вход тут ни при чём/);
 assert.match(failure,/button\('Повторить',safe\(retryConnection\),'primary wide'\);retry\.id='login-retry'/);
 assert.match(failure,/QW\.report\.open\(\)/);
 assert.doesNotMatch(failure,/quizzyLoginLink|Войти/,'no sign-in link on a data error');
 assert.match(failure,/return;\n \}\n$/,'the sign-in card below is not drawn');
 assert.match(login,/connection\(failure\?'Ферма не открылась':/,'the status line does not repeat the server text');
 assert.doesNotMatch(source,/showLogin\(e\.message\);toast\(e\.message,true\);/,'no toast with the same text');
});

test('a rate limit keeps its countdown on the error screen',()=>{
 assert.match(failure,/busy=!!\(rateSeconds\('read'\)\|\|rateSeconds\('write'\)\)/);
 assert.match(failure,/status\.id='login-rate'/);
});
