const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const props = new Map(), rows = {}, lock = { held: false, waitLock() { assert.equal(this.held, false); this.held = true; }, releaseLock() { assert.equal(this.held, true); this.held = false; } };
let email = 'owner@example.invalid';
const ctx = { console, Session: { getActiveUser: () => ({ getEmail: () => email }), getEffectiveUser: () => ({ getEmail: () => 'owner@example.invalid' }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props.get(k) || null, setProperty: (k,v) => props.set(k,v) }) },
  LockService: { getScriptLock: () => lock }, SpreadsheetApp: { flush() {} },
  Utilities: { DigestAlgorithm: { SHA_256: 'sha256' }, computeDigest: (_, s) => crypto.createHash('sha256').update(s).digest(), base64EncodeWebSafe: b => b.toString('base64url') } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('apps-script/coach/Code.gs', 'utf8'), ctx);
ctx.openSS_ = () => ({});
ctx.appendObject_ = (_, sheet, row) => { assert.equal(lock.held, true); (rows[sheet] ||= []).push(row); };
ctx.touchClient_ = () => {};
ctx.setClientField_ = () => {};
ctx.readSheet_ = sheet => (rows[sheet] || []).map(row => Object.fromEntries(Object.entries(row).map(([k,v]) => [k, typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v])));
ctx.prToday_ = () => '2026-12-14';
const req = (reqId, payload) => ({ reqId, clientId: '6281234567890', payload });
for (const [fn, payload, sheet] of [
  ['apiSaveSesi', {data: {nama:'Synthetic'}}, 'Sesi'],
  ['apiSaveAntropometri', {tanggalUkur:'2026-01-01'}, 'Antropometri'],
  ['apiSaveReport', {state:{tanggalReport:'2026-01-01'}}, 'ReportKlien'],
  ['apiSaveTracker', {jenis:'periode', status:'aktif', tanggal:'2026-01-01'}, 'TrackerPR']
]) {
  const r = req('request' + Object.keys(rows).length + 'a', payload);
  const a = ctx[fn](r), b = ctx[fn](r);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(rows[sheet].length, 1, fn);
  assert.throws(() => ctx[fn]({...r, payload: {...payload, extra: 1}}), /sudah dipakai/);
}
assert.equal(ctx.apiGetTracker({clientId:'6281234567890'}).length, 1);
assert.throws(() => ctx.apiSaveSesi(req('', {})), /ID permintaan/);
assert.throws(() => ctx.apiSaveReport(req('invalid01', {state:{tanggalReport:'2026-02-31'}})), /Tanggal/);
assert.throws(() => ctx.apiSaveReport(req('invalid01', {state:{tanggalReport:'2026-02-31'}})), /belum pasti/);
email = 'other@example.invalid';
assert.throws(() => ctx.apiSaveSesi(req('denied001', {})), /Akses ditolak/);
assert.throws(() => ctx.apiGetTracker({clientId:'6281234567890'}), /Akses ditolak/);
assert.equal(lock.held, false);
console.log('PASS: four wrappers, retry, collision, validation, pending, read and access control');
