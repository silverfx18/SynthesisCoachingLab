const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const source = fs.readFileSync('apps-script/coach/Code.gs', 'utf8');
const props = new Map(), rows = {}, client = {clientId:'6281234567890'};
let held = false, email = 'owner@example.invalid', failure = '', onAppend = null, onSnapshot = null, appendCount = 0, trackerReads = 0;
const lock = { waitLock() { if (held || failure === 'timeout') throw Error('lock timeout'); held = true; }, releaseLock() { assert.equal(held, true); held = false; } };
function makeContext() {
  const ctx = { console, Session: { getActiveUser: () => ({ getEmail: () => email }), getEffectiveUser: () => ({ getEmail: () => 'owner@example.invalid' }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props.get(k) || null, setProperty(k,v) { if (failure === 'result' && JSON.parse(v).result) { failure = ''; throw Error('result failure'); } props.set(k,v); } }) },
    LockService: { getScriptLock: () => lock }, SpreadsheetApp: { flush() { if (failure === 'flush') { failure = ''; throw Error('flush failure'); } } },
    Utilities: { DigestAlgorithm: { SHA_256: 'sha256' }, computeDigest: (_, s) => crypto.createHash('sha256').update(s).digest(), base64EncodeWebSafe: b => b.toString('base64url') } };
  vm.createContext(ctx); vm.runInContext(source, ctx);
  ctx.openSS_ = () => ({});
  ctx.appendObject_ = (_, sheet, row) => {
    assert.equal(held, true);
    if (failure === 'before') { failure = ''; throw Error('before append'); }
    (rows[sheet] ||= []).push({...row}); appendCount++;
    if (onAppend) { const f = onAppend; onAppend = null; f(); }
    if (failure === 'after') { failure = ''; throw Error('after append'); }
  };
  ctx.setClientField_ = (_, id, field, value) => { assert.equal(held, true); if (failure === 'side') { failure = ''; throw Error('side effect failure'); } client[field] = value; };
  ctx.readSheet_ = sheet => {
    if (sheet === 'Klien') { const snapshot = {...client}; if (onSnapshot) { const f = onSnapshot; onSnapshot = null; f(); } return [snapshot]; }
    return (rows[sheet] || []).map(row => Object.fromEntries(Object.entries(row).map(([k,v]) => [k, typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v])));
  };
  ctx.prToday_ = () => '2026-12-14';
  const original = ctx.trackerRows_;
  ctx.trackerRows_ = id => { trackerReads++; return original(id); };
  return ctx;
}
const ctx = makeContext(), other = makeContext();
const req = (reqId, payload) => ({ reqId, clientId: client.clientId, payload });
const cases = [
  ['apiSaveSesi', {data: {nama:'Synthetic'}}, 'Sesi'],
  ['apiSaveAntropometri', {tanggalUkur:'2026-01-01', bb:70}, 'Antropometri'],
  ['apiSaveReport', {state:{tanggalReport:'2026-01-01'}}, 'ReportKlien'],
  ['apiSaveTracker', {jenis:'periode', status:'aktif', tanggal:'2026-01-01'}, 'TrackerPR']
];
let n = 0;
for (const [fn, payload, sheet] of cases) {
  const r = req('request' + n++ + 'a', payload), before = (rows[sheet] || []).length;
  const a = ctx[fn](r), b = ctx[fn](r);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(rows[sheet].length, before + 1, fn);
  assert.equal(rows[sheet].at(-1).apiReqId, "'" + r.reqId);
  assert.throws(() => ctx[fn]({...r, payload: {...payload, extra: 1}}), /sudah dipakai/);
}
// scripts.run may reorder keys at any depth, including inside arrays.
const canonicalA = {z:5, data:{nested:{b:true,a:null}, items:[{y:'two',x:5}, {b:2,a:1}]}, a:'text'};
const canonicalB = {a:'text', data:{items:[{x:5.0,y:'two'}, {a:1,b:2}], nested:{a:null,b:true}}, z:5.0};
assert.equal(ctx.apiCanonicalJson_(canonicalA), ctx.apiCanonicalJson_(canonicalB));
assert.notEqual(ctx.apiCanonicalJson_(canonicalA), ctx.apiCanonicalJson_({...canonicalB, z:6}));
assert.notEqual(ctx.apiCanonicalJson_(canonicalA), ctx.apiCanonicalJson_({...canonicalB, data:{...canonicalB.data, items:[...canonicalB.data.items].reverse()}}));
for (const [fn, payload, sheet] of cases) {
  const validPayload = fn === 'apiSaveTracker' ? {jenis:'fu', status:'terlewat', tanggal:'2026-01-06'} : payload;
  const firstPayload = {...validPayload, extra:canonicalA};
  const retryPayload = {extra:canonicalB, ...Object.fromEntries(Object.entries(validPayload).reverse())};
  const r = req('canonical' + n++, firstPayload), prior = (rows[sheet] || []).length;
  const result = ctx[fn](r);
  assert.equal(JSON.stringify(ctx[fn]({...r, payload:retryPayload})), JSON.stringify(result));
  assert.equal(rows[sheet].length, prior + 1);
  assert.throws(() => ctx[fn]({...r, payload:{...retryPayload, extra:{...canonicalB, z:6}}}), /sudah dipakai/);
}
const canonicalPending = req('canonicalpending', {data:{nama:'Synthetic', extra:canonicalA}, extra:'value'});
failure = 'after'; assert.throws(() => ctx.apiSaveSesi(canonicalPending));
const pendingCount = rows.Sesi.length;
assert.equal(ctx.apiSaveSesi({...canonicalPending, payload:{extra:'value', data:{extra:canonicalB, nama:'Synthetic'}}}).ok, true);
assert.equal(rows.Sesi.length, pendingCount);
assert.equal(ctx.apiVersion().api, 'coach-write-2026-12-14-r5');
// Build records and complete row metadata as the previous JSON.stringify version did.
for (const [i, payload] of [{data:{z:1,a:2}}, {data:{a:2,z:1}}].entries()) {
  const legacyHash = crypto.createHash('sha256').update(JSON.stringify(['sesi', client.clientId, payload])).digest('base64url');
  for (const pending of [false, true]) {
    const r = req('legacy' + i + (pending ? 'pending' : 'finished'), payload);
    if (pending) { failure = 'after'; assert.throws(() => ctx.apiSaveSesi(r)); }
    else ctx.apiSaveSesi(r);
    const key = 'API_REQ_' + r.reqId, record = JSON.parse(props.get(key));
    record.fingerprint = legacyHash;
    props.set(key, JSON.stringify(record));
    rows.Sesi.at(-1).apiFingerprint = "'" + legacyHash;
    const beforeRows = JSON.stringify(rows.Sesi), beforeProps = JSON.stringify([...props]);
    if (i === 0) {
      assert.throws(() => ctx.apiSaveSesi(r), /sudah dipakai/);
      assert.equal(JSON.stringify(rows.Sesi), beforeRows);
      assert.equal(JSON.stringify([...props]), beforeProps);
    } else {
      assert.equal(ctx.apiSaveSesi(r).ok, true);
      assert.equal(JSON.stringify(rows.Sesi), beforeRows);
      assert.equal(JSON.parse(props.get(key)).fingerprint, legacyHash);
      assert.ok(JSON.parse(props.get(key)).result);
    }
  }
}
assert.equal(trackerReads, 0, 'CLI must not reread tracker results');
assert.equal(ctx.apiGetTracker({clientId:client.clientId}).length, 2);
for (const [i, payload] of [
  {jenis:'pr',status:'aktif',teks:'Synthetic task'},
  {jenis:'harian',status:'ya',tanggal:'2026-01-05'},
  {jenis:'jeda',status:'jeda',tanggal:'2026-01-07',nilai:1},
  {jenis:'fu',status:'terlewat',tanggal:'2026-01-06'}
].entries()) {
  const r = req('tracker0' + i, payload), prior = rows.TrackerPR.length;
  assert.equal(ctx.apiSaveTracker(r).ok, true);
  assert.equal(ctx.apiSaveTracker(r).ok, true);
  assert.equal(rows.TrackerPR.length, prior + 1);
  assert.equal(rows.TrackerPR.at(-1).apiReqId, "'" + r.reqId);
}

assert.throws(() => ctx.apiSaveSesi(req('', {})), /ID permintaan/);
for (const [i, payload] of [{tanggalUkur:'2026-02-31',bb:70}, {tanggalUkur:'2026-01-01'}, {tanggalUkur:'2026-01-01',bb:{}}, {tanggalUkur:'2026-01-01',bb:'no'}, {tanggalUkur:'2026-01-01',bb:'0x46'}, {tanggalUkur:'2026-01-01',bb:'7e1'}, {tanggalUkur:'2026-01-01',bb:'1.2x'}].entries()) {
  const r = req('invalid0'+i, payload);
  assert.throws(() => ctx.apiSaveAntropometri(r));
  assert.equal(props.has('API_REQ_'+r.reqId), false, 'validation must precede pending');
}
const decimal = req('decimal01', {tanggalUkur:'2026-01-01',bb:'70,25',tb:'180.5'});
ctx.apiSaveAntropometri(decimal);
assert.equal(rows.Antropometri.at(-1).bb, 70.25);
assert.equal(rows.Antropometri.at(-1).tb, 180.5);
assert.throws(() => ctx.apiSaveReport(req('invalid09', {state:{tanggalReport:'2026-02-31'}})), /Tanggal/);
const historical = {clientId: "'"+client.clientId, jenis:'pr', reqId:"'historical1", prNo:1, kunci:"'1", status:'aktif', teks:'old'};
rows.TrackerPR.push(historical);
assert.throws(() => ctx.apiSaveTracker(req('historical1',{jenis:'pr',status:'aktif',teks:'different'})), /GUI/);
assert.equal(props.has('API_REQ_historical1'), false);
for (const [fn, payload, sheet] of cases.slice(0,3)) {
  for (const stage of ['after', 'flush', 'result']) {
    const r = req('retry' + String(n++).padStart(3,'0') + 'a', payload), before = (rows[sheet] || []).length;
    failure = stage;
    assert.throws(() => ctx[fn](r));
    assert.equal(rows[sheet].length, before + 1);
    const result = ctx[fn](r);
    assert.equal(result.ok, true);
    assert.equal(rows[sheet].length, before + 1);
    assert.equal(JSON.stringify(ctx[fn](r)), JSON.stringify(result));
  }
}
const side = req('sideeffect1', {data:{}}); failure = 'side';
assert.throws(() => ctx.apiSaveSesi(side), /side effect/);
const sideRows = rows.Sesi.length;
client.terakhirAktif = new Date('2099-01-01T00:00:00.000Z');
assert.equal(ctx.apiSaveSesi(side).ok, true);
assert.equal(rows.Sesi.length, sideRows);
assert.equal(client.terakhirAktif.toISOString(), '2099-01-01T00:00:00.000Z');
assert.ok(client.Sesi);
for (const [fn, payload, sheet] of cases.slice(0,2)) {
  const r = req('collector' + String(n++), payload);
  failure = 'after'; assert.throws(() => ctx[fn](r));
  client.terakhirAktif = '2000-01-01T00:00:00.000Z';
  client.coachAktifAt = '2000-01-01T00:00:00.000Z';
  onSnapshot = () => { client.terakhirAktif = '2098-01-01T00:00:00.000Z'; };
  const countBefore = rows[sheet].length;
  assert.equal(ctx[fn](r).ok, true);
  assert.equal(client.terakhirAktif, '2098-01-01T00:00:00.000Z');
  assert.equal(rows[sheet].length, countBefore);
}
const sheetDate = vm.runInContext("new Date('2026-12-14T06:00:00.000Z')", ctx);
assert.equal(ctx.latestActivity_(sheetDate, '2026-12-14T12:00:00+07:00'), '2026-12-14T06:00:00.000Z');
assert.equal(ctx.latestActivity_('2026-12-14T12:00:00+07:00', sheetDate), '2026-12-14T06:00:00.000Z');
assert.equal(ctx.latestActivity_('2026-12-14T14:00:00+07:00', sheetDate), '2026-12-14T07:00:00.000Z');
assert.equal(ctx.latestActivity_(sheetDate, undefined), '2026-12-14T06:00:00.000Z');
assert.equal(ctx.latestActivity_('not a date', '2026-12-14T12:00:00+07:00'), '2026-12-14T05:00:00.000Z');
assert.equal(ctx.latestActivity_('', 'bad date'), '');
const readOriginal = ctx.readSheet_;
ctx.readSheet_ = sheet => sheet === 'Klien' ? [
  {clientId:'6281111111111',terakhirAktif:'2026-12-14T12:00:00+07:00',coachAktifAt:sheetDate},
  {clientId:'6282222222222',terakhirAktif:'2026-12-14T14:00:00+07:00'},
  {clientId:'6283333333333',terakhirAktif:'bad'}
] : readOriginal(sheet);
assert.equal(ctx.getClients().map(x => x.clientId).join(','), '6282222222222,6281111111111,6283333333333');
assert.equal(ctx.getClients()[1].terakhirAktif, '2026-12-14T06:00:00.000Z');
ctx.readSheet_ = readOriginal;

client.terakhirAktif = '2020-01-01T00:00:00.000Z'; client.coachAktifAt = '2021-01-01T00:00:00.000Z';
assert.equal(ctx.getClients()[0].terakhirAktif, '2021-01-01T00:00:00.000Z');
const trackerRetry = req('retrytrack1',{jenis:'pr',status:'aktif',teks:'new'});
failure = 'result'; assert.throws(() => ctx.apiSaveTracker(trackerRetry));
const count = rows.TrackerPR.length; assert.equal(ctx.apiSaveTracker(trackerRetry).ok, true); assert.equal(rows.TrackerPR.length, count);
const before = req('before001', {data:{}}); failure = 'before'; assert.throws(() => ctx.apiSaveSesi(before), /before append/);
assert.throws(() => ctx.apiSaveSesi(before), /belum pasti/);
const timeout = req('timeout01', {data:{}}); failure = 'timeout'; assert.throws(() => ctx.apiSaveSesi(timeout), /timeout/); failure = '';
assert.equal(props.has('API_REQ_timeout01'), false); assert.equal(ctx.apiSaveSesi(timeout).ok, true);
const concurrent = req('overlap01', {data:{}}); let overlapError;
onAppend = () => { try { other.apiSaveSesi(concurrent); } catch(e) { overlapError = e; } };
const prior = appendCount; const first = ctx.apiSaveSesi(concurrent);
assert.match(overlapError.message, /timeout/); assert.equal(JSON.stringify(other.apiSaveSesi(concurrent)), JSON.stringify(first)); assert.equal(appendCount, prior + 1);
const partial = req('partial01', {data:{}}); failure = 'after'; assert.throws(() => ctx.apiSaveSesi(partial)); rows.Sesi.at(-1).apiFingerprint = '';
assert.throws(() => ctx.apiSaveSesi(partial), /Metadata/);
email = 'other@example.invalid';
assert.throws(() => ctx.apiSaveSesi(req('denied001', {})), /Akses ditolak/);
assert.throws(() => ctx.apiGetTracker({clientId:client.clientId}), /Akses ditolak/);
assert.equal(held, false);
console.log('PASS: validation, four wrappers, recovery, collisions, overlap, timeout, partial metadata and access');
