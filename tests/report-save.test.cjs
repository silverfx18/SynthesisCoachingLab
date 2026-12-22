const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('apps-script/coach/Index.html', 'utf8');
const code = fs.readFileSync('apps-script/coach/Code.gs', 'utf8');
const part = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
const setup = (extra = '') => {
  const c = { console, Promise, Date, JSON, Math, setTimeout, ...extra }; vm.createContext(c); return c;
};
test('version selector uses escaped identities, and resolves the selected identity', () => {
  const c = setup();
  vm.runInContext(`let CUR='A',OPEN_GEN=1,RK_PEND={}; let CD={reports:[{id:'v&2', canRevise:true, submittedAt:'2026-01-02',data:{coreProblem:'two'}},{id:'v1',canRevise:true,submittedAt:'2026-01-01',data:{coreProblem:'one'}}]}; let RK_OPEN='v1', RK_DIRTY=false,RK={},RK_EP=0,RK_LAST='',RK_NOTE=''; const handlers={}; const els={}; function $(k){return els[k] ||= {addEventListener:(event,fn)=>handlers[k]=fn}}; function esc(s){return String(s).replaceAll('&','&amp;')} function fmtDate(x){return x} function isBusy(){return false} function rkStatus(){return ''} function rkShowStatus(){} function rkStale(){return false} function renderRK(){} function confirm(){return true} function rkSave(){} function rkReload(){} function rkAiImport(){} function copyText(){} function buildReportPrompt(){}; const window={print(){}}; ${part(html, 'function rkBarHtml()', 'function renderRK()')}`, c);
  assert.match(vm.runInContext('rkBarHtml()', c), /value="v&amp;2"/);
  vm.runInContext("rkBindBar(); handlers.rkVer({target:{value:'v1'}})", c);
  assert.equal(vm.runInContext('RK_OPEN', c), 'v1');
  vm.runInContext("handlers.rkVer({target:{value:'missing'}})", c);
  assert.equal(vm.runInContext('RK_OPEN', c), 'v1');
});
test('old read cannot satisfy the post-commit refresh threshold', async () => {
  let resolve; const c = setup({ api: () => new Promise(r => {resolve=r}) });
  vm.runInContext(`let READ_SEQ=0,READ_APPLIED=0,CUR='A',OPEN_GEN=1,CD={},TAB='other',RK=null,RK_STALE_CLIENT='A',RK_STALE_AT=null; function $(){}; ${part(html,'async function readCD(', '/* Respons simpan datang')} ${part(html,'function rkStale()', 'function rkStatus()')}`, c);
  const old = vm.runInContext("readCD('A',1)", c);
  vm.runInContext('RK_STALE_AT=READ_SEQ+1', c); resolve({reports:[]}); await old;
  assert.equal(vm.runInContext('rkStale()',c), true);
});
test('invalid legacy measurement is excluded from preview and can be cleared', () => {
  const c=setup();
  vm.runInContext(`let CD={measurements:[{data:{tanggalUkur:'2026-02-31',bb:70}}]}, RK={ukurTanggal:'2026-02-31'}; const validYmd=s=>/^\\d{4}-\\d{2}-\\d{2}$/.test(s) && s !== '2026-02-31'; function measVal(r,k){return r.data[k]} ${part(html,'function rkAntroHtml()', 'function rkPreview()')}`, c);
  assert.match(vm.runInContext('rkAntroHtml()',c), /Belum ada data antropometri/);
  assert.match(html, /Tanpa pengukuran/);
  assert.match(html, /Tanggal pengukuran tersimpan tidak valid/);
  const server=setup(); vm.runInContext(code,server); server.assertCoach_=()=>{}; server.checkId_=x=>x;
  assert.throws(()=>server.saveReport('A',{state:{ukurTanggal:'2026-02-31'}}),/tidak valid/);
  assert.throws(()=>server.saveReport('A',{state:{ukurTanggal:'2026-01-01junk'}}),/tidak valid/);
});
test('legacy timestamp ties have stable identities and ordering after sheet sort', () => {
  let rows=[{clientId:'A',submittedAt:'2026-01-01',_state:'one'},{clientId:'A',submittedAt:'2026-01-01',_state:'two'}];
  const c=setup({REPORT_SHEET:'ReportKlien', readSheet_:()=>rows, iso_:x=>String(x), toRecord_:r=>({data:{text:r._state}}), reportRecord_:x=>({id:x.id, data:{text:x.row._state}})});
  vm.runInContext(part(code,'function reportRows_(', '// Report untuk klien (laporan setelah sesi).'),c);
  const first=JSON.stringify(c.reportList_('A')); rows.reverse();
  assert.equal(JSON.stringify(c.reportList_('A')),first);
});
test('legacy aliases remain distinguishable from subsequently imported timestamp duplicates', () => {
  const rows=[{clientId:'A',submittedAt:'2026-01-01',rid:'persistent',legacyAlias:'L2026-01-01',_state:'old'},{clientId:'A',submittedAt:'2026-01-01',_state:'imported'}];
  const c=setup({REPORT_SHEET:'ReportKlien', readSheet_:()=>rows, iso_:x=>String(x), toRecord_:r=>({data:{text:r._state}}), reportRecord_:x=>({id:x.id, data:{text:x.row._state}})});
  vm.runInContext(part(code,'function reportRows_(', '// Report untuk klien (laporan setelah sesi).'),c);
  const items=c.reportRows_('A'); assert.equal(items.find(x=>x.row.rid).id,'persistent');
  assert.notEqual(items.find(x=>!x.row.rid).id,'L2026-01-01');
});
test('old save acknowledgement cannot discard a newer pending retry id', async () => {
  const calls=[]; const c=setup({writeApi:(...args)=>new Promise((resolve,reject)=>calls.push({args,resolve,reject}))});
  vm.runInContext(`let CUR='A',OPEN_GEN=1,RK={text:'one'},RK_EP=1,RK_OPEN=null,RK_DIRTY=true,RK_LAST='',RK_NOTE='',RK_STALE_AT=null,RK_STALE_CLIENT=null,RK_PEND=Object.create(null),READ_SEQ=0,READ_APPLIED=0,TAB='other',CD={reports:[]},BUSY={}; let seq=0; function isBusy(k){return BUSY[k]===OPEN_GEN} function $(){return null} function rkShowStatus(){} function rkNewOp(){return 'op'+ ++seq} function clientName(){return 'Synthetic'} function cloneJ(v){return JSON.parse(JSON.stringify(v))} function fmtDate(x){return x} function renderRK(){} function rkSyncBar(){} function confirm(){return true} async function readCD(){READ_APPLIED=++READ_SEQ;return CD} ${part(html,'async function rkSave(', '/* ═════════')}`, c);
  const first=vm.runInContext('rkSave(false)',c);
  vm.runInContext("OPEN_GEN=3; RK_EP=2; RK={text:'two'}",c);
  const second=vm.runInContext('rkSave(false)',c);
  calls[0].resolve({id:'v1',savedAt:'2026-01-01'}); await first;
  calls[1].reject(Error('lost acknowledgement')); await second;
  const retry=vm.runInContext('rkSave(false)',c);
  assert.equal(calls[1].args[2].opId,calls[2].args[2].opId);
  calls[2].resolve({id:'v2',savedAt:'2026-01-02'}); await retry;
});
test('retry after failed append resolves the stamped legacy alias', () => {
  const stamp='2026-01-01T00:00:00.000Z';
  const rows=[{clientId:'A',submittedAt:stamp,_state:'{}'}];
  const headers=['clientId','submittedAt','_state','rid','legacyAlias'];
  let fail=true, uid=0;
  const sheet={getDataRange:()=>({getValues:()=>[headers,...rows.map(r=>headers.map(h=>r[h]||''))]}), getRange:(r,col)=>({setValue:v=>{rows[r-2][headers[col-1]]=String(v).replace(/^'/,'')}})};
  const c=setup({Utilities:{getUuid:()=>`uuid${++uid}`}, SpreadsheetApp:{flush(){}}, LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})}});
  vm.runInContext(code,c);
  c.assertCoach_=()=>{}; c.checkId_=x=>x; c.openSS_=()=>({getSheetByName:()=>sheet});
  c.coachWriteLock_=()=>({waitLock(){},releaseLock(){}}); c.ensureHeaders_=()=>headers;
  c.readSheet_=()=>rows; c.setClientField_=()=>{}; c.clean_=x=>x||'';
  c.appendObject_=(_,sheet,row)=>{if(fail){fail=false;throw Error('append failed')} rows.push(Object.fromEntries(Object.entries(row).map(([k,v])=>[k,typeof v==='string'?v.replace(/^'/,''):v])))};
  const payload={state:{coreProblem:'synthetic'},replaces:'L'+stamp,opId:'sameop'};
  assert.throws(()=>c.saveReport('A',payload),/append failed/);
  const result=c.saveReport('A',payload);
  assert.equal(result.replaced,true); assert.equal(rows.length,2);
  assert.equal(rows[1].replaces,rows[0].rid);
});

test('Unicode-equivalent legacy values retain strict ordering', () => {
  let rows=[{clientId:'A',submittedAt:'2026-01-01',_state:'Caf\u00e9'},{clientId:'A',submittedAt:'2026-01-01',_state:'Cafe\u0301'}];
  const c=setup({REPORT_SHEET:'R',readSheet_:()=>rows,iso_:String,reportRecord_:x=>({id:x.id,text:x.row._state})});
  vm.runInContext(part(code,'function reportRows_(', '// Report untuk klien (laporan setelah sesi).'),c);
  const first=JSON.stringify(c.reportList_('A')); rows.reverse(); assert.equal(JSON.stringify(c.reportList_('A')),first);
});
test('API uses reqId rather than GUI operation id and accepts ISO measurement timestamps', () => {
  const harness=fs.readFileSync('tests/coach-api.test.cjs','utf8').split('const ctx = makeContext(), other = makeContext();')[0];
  vm.runInNewContext(harness + `
    const ctx=makeContext();
    const a={reqId:'requestone1',clientId:client.clientId,payload:{opId:'same',state:{coreProblem:'one',ukurTanggal:'2026-01-01T00:00:00.000Z'}}};
    const b={reqId:'requesttwo2',clientId:client.clientId,payload:{opId:'same',state:{coreProblem:'two'}}};
    ctx.apiSaveReport(a); ctx.apiSaveReport(b);
    assert.equal(rows.ReportKlien.length,2);
    assert.equal(JSON.parse(rows.ReportKlien[0]._state.slice(1)).ukurTanggal,'2026-01-01');
    assert.equal(JSON.parse(rows.ReportKlien[1]._state.slice(1)).coreProblem,'two');
  `,{require,console});
});
test('failed revision remains retryable after refreshed list removes its target', async () => {
  const calls=[]; const c=setup({writeApi:(...args)=>new Promise((resolve,reject)=>calls.push({args,resolve,reject}))});
  vm.runInContext(`let CUR='A',OPEN_GEN=1,RK={text:'draft'},RK_EP=1,RK_OPEN='v1',RK_DIRTY=true,RK_LAST='',RK_NOTE='',RK_STALE_AT=null,RK_STALE_CLIENT=null,RK_PEND=Object.create(null),READ_SEQ=0,READ_APPLIED=0,TAB='other',CD={reports:[{id:'v1',canRevise:true}]},BUSY={}; let seq=0; function isBusy(k){return BUSY[k]===OPEN_GEN} function $(){return null} function rkShowStatus(){} function rkNewOp(){return 'op'+ ++seq} function clientName(){return 'Synthetic'} function cloneJ(v){return JSON.parse(JSON.stringify(v))} function fmtDate(x){return x} function renderRK(){} function rkSyncBar(){} function confirm(){return true} async function readCD(){READ_APPLIED=++READ_SEQ;return CD} ${part(html,'function rkPendingRevision()', 'function rkSyncBar()')} ${part(html,'async function rkSave(', '/* ═════════')}`,c);
  const first=vm.runInContext('rkSave(true)',c); calls[0].reject(Error('lost')); await first;
  vm.runInContext("CD.reports=[{id:'v2',canRevise:true}]",c);
  assert.equal(vm.runInContext('rkPendingRevision()',c),true);
  const retry=vm.runInContext('rkSave(true)',c);
  assert.equal(calls[1].args[2].opId,calls[0].args[2].opId); assert.equal(calls[1].args[2].replaces,'v1');
  calls[1].resolve({id:'v2',savedAt:'2026-01-01',replaced:true}); await retry;
});
test('double click retry after editing does not change action or send a save', () => {
  const c=setup();
  vm.runInContext(`let CUR='A',OPEN_GEN=1,RK={text:'old'},RK_EP=1,RK_OPEN='v1',RK_DIRTY=true,RK_PEND={},RK_LAST='',RK_NOTE='',CD={reports:[{id:'v2',canRevise:true,submittedAt:'2026-01-01',data:{}}],measurements:[]};
    RK_PEND[JSON.stringify([CUR,OPEN_GEN,RK_EP,RK_OPEN,JSON.stringify(RK)])]='op1';
    const els={}, handlers={}, calls=[]; function $(id){return els[id] ||= {innerHTML:'',textContent:'',addEventListener:(event,fn)=>handlers[id]=fn}};
    const document={querySelectorAll:()=>[]}; const RK_FIELDS=[]; function esc(x){return String(x)} function fmtDate(x){return x} function isBusy(){return false} function rkStatus(){return ''} function rkShowStatus(){} function rkStale(){return false} function validYmd(){return true} function rkPreview(){} function rkSave(v){calls.push(v)} function rkReload(){} function rkAiImport(){} function copyText(){} function buildReportPrompt(){} function confirm(){return true} const window={print(){}};
    ${part(html,'function rkBarHtml()', 'function rkBmiKat(')}`,c);
  vm.runInContext('renderRK()',c);
  assert.match(vm.runInContext("$('tabBody').innerHTML",c), /Coba lagi revisi sebelumnya/);
  vm.runInContext("$('tabBody').oninput({target:{dataset:{rk:'text'},value:'edited'}}); handlers.rkSave({detail:1}); handlers.rkSave({detail:2})",c);
  assert.equal(vm.runInContext('calls.length',c),0);
  assert.equal(vm.runInContext("$('rkBar').innerHTML",c),'');
  assert.match(vm.runInContext("$('rkMsg').textContent",c), /Draf berubah/);
});
test('API accepts supported timestamps and rejects malformed dates through wrapper', () => {
  const harness=fs.readFileSync('tests/coach-api.test.cjs','utf8').split('const ctx = makeContext(), other = makeContext();')[0];
  vm.runInNewContext(harness + `const ctx=makeContext();
    const req=(id,date)=>({reqId:id,clientId:client.clientId,payload:{state:{ukurTanggal:date}}});
    ctx.apiSaveReport(req('spacetime1','2026-01-01 00:00:00'));
    assert.equal(JSON.parse(rows.ReportKlien[0]._state.slice(1)).ukurTanggal,'2026-01-01');
    assert.throws(()=>ctx.apiSaveReport(req('badtime001','2026-01-01Tbad')),/tidak valid/);
    assert.throws(()=>ctx.apiSaveReport(req('badtime002','2026-02-31 00:00:00')),/tidak valid/);
    assert.throws(()=>ctx.apiSaveReport(req('badtime003','2026-01-01T25:00:00Z')),/tidak valid/);
    assert.equal(rows.ReportKlien.length,1);`,{require,console});
});
test('save as new requires confirmation before RPC', async () => {
  let calls=0, dialogs=0;
  const c=setup({writeApi:()=>{calls++;},confirm:()=>{dialogs++;return false}});
  vm.runInContext(`let CUR='A',OPEN_GEN=1,RK={text:'edited'},RK_EP=1,RK_OPEN='v1',RK_DIRTY=true,RK_PEND={},CD={reports:[]},BUSY={}; function isBusy(){return false} function $(){return null} ${part(html,'async function rkSave(', '/* ═════════')}`,c);
  await vm.runInContext('rkSave(false)',c);
  assert.equal(dialogs,1); assert.equal(calls,0);
});
test('Chrome double click on changed retry does not activate replacement button', {skip: process.platform !== 'win32' || !fs.existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')}, () => {
  const os=require('node:os'), path=require('node:path'), cp=require('node:child_process');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'report-retry-'));
  try {
    const script=`let CUR='A',OPEN_GEN=1,RK={text:'old'},RK_EP=1,RK_OPEN='v1',RK_DIRTY=true,RK_PEND={},RK_LAST='',RK_NOTE='',CD={reports:[]};
      RK_PEND[JSON.stringify([CUR,OPEN_GEN,RK_EP,RK_OPEN,JSON.stringify(RK)])]='op1';
      let calls=[]; function $(id){return document.getElementById(id)} function esc(x){return String(x)} function fmtDate(x){return x} function isBusy(){return false} function rkStatus(){return ''} function rkShowStatus(){} function rkStale(){return false} function rkSave(v){calls.push(v)} function rkReload(){} function rkAiImport(){} function copyText(){} function buildReportPrompt(){};
      ${part(html,'function rkBarHtml()', 'function renderRK()')}
      rkSyncBar(); document.getElementById('draft').addEventListener('input',e=>{RK.text=e.target.value});
      const input=document.getElementById('draft'); input.value='edited'; input.dispatchEvent(new Event('input',{bubbles:true}));
      const box=$('rkSave').getBoundingClientRect(), x=box.x+box.width/2,y=box.y+box.height/2;
      document.elementFromPoint(x,y).click(); document.elementFromPoint(x,y).click();
      document.body.dataset.result=JSON.stringify({calls, label:document.elementFromPoint(x,y).textContent, message:$('rkMsg').textContent});`;
    const file=path.join(dir,'test.html'); fs.writeFileSync(file,`<!doctype html><input id="draft"><div id="rkBar"></div><script>${script}</script>`);
    const out=cp.execFileSync('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless','--disable-gpu','--no-first-run','--disable-extensions','--user-data-dir='+path.join(dir,'profile'),'--dump-dom','file:///'+file.replaceAll('\\','/')],{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','ignore']});
    const match=out.match(/data-result="([^"]+)"/); assert.ok(match, out);
    const value=JSON.parse(match[1].replaceAll('&quot;','"').replaceAll('&amp;','&'));
    assert.deepEqual(value.calls,[]); assert.match(value.label,/Coba lagi/); assert.match(value.message,/Draf berubah/);
  } finally { fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200}); }
});
