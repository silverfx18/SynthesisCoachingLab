/**
 * Synthesis Coaching Lab — COACH CONSOLE
 * ─────────────────────────────────────────────────────────────────────────
 * Apps Script STANDALONE (project terpisah dari Collector).
 * Deploy sebagai Web App:  Execute as = Me,  Who has access = Only myself.
 *
 * Script Properties (Project Settings → Script Properties):
 *   SHEET_ID        = ID spreadsheet "Synthesis Data Hub" (bagian URL di antara /d/ dan /edit)
 *   ALLOWED_EMAILS  = (opsional) email yang boleh akses, pisahkan dengan koma.
 *                     Kalau kosong, hanya pemilik script.
 *
 * Karena akses "Only myself", Google mewajibkan login dengan akun kamu.
 * assertCoach_() adalah lapisan kedua kalau suatu saat setelan deploy berubah.
 */

const FORMS = ['Intake', 'MCTQ', 'PSQI', 'StressTidur', 'Reassessment'];
const AI_SHEET = 'AnalisisAI';
const MEAS_SHEET = 'Antropometri';
const REPORT_SHEET = 'ReportKlien';
const PR_SHEET = 'TrackerPR';   // log append-only Tracker PR; nilai terakhir per (jenis, kunci) yang berlaku
// Data diri yang bisa dilengkapi/dikoreksi coach (disimpan di tab Klien)
const PROFILE_FIELDS = ['tglLahir', 'jk', 'pekerjaan', 'domisili', 'email', 'catatanKlien'];
const SESSION_SHEET = 'Sesi';
const CLIENT_SHEET = 'Klien';
const MAX_CELL = 5000;
const MAX_RAW = 45000;

function doGet() {
  assertCoach_();
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Coach Console — Synthesis Coaching Lab')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* ── API untuk Index.html (google.script.run) ────────────────────────────── */

function latestActivity_(collector, coach) {
  const times = [collector, coach].map(function (value) {
    if (value === null || value === undefined || value === '') return NaN;
    if (!(value instanceof Date) && typeof value !== 'string') return NaN;
    return new Date(value).getTime();
  }).filter(function (value) { return isFinite(value); });
  return times.length ? new Date(Math.max.apply(null, times)).toISOString() : '';
}

function getClients() {
  assertCoach_();
  const rows = readSheet_(CLIENT_SHEET);
  return rows
    .map(r => {
      const done = FORMS.concat([SESSION_SHEET, MEAS_SHEET]).filter(f => r[f]).reduce((o, f) => { o[f] = iso_(r[f]); return o; }, {});
      const lastDataAt = Object.keys(done).map(f => done[f]).sort().pop() || '';
      const aiSentAt = iso_(r.aiSentAt);
      return {
        clientId: String(r.clientId), nama: String(r.nama || ''),
        terakhirAktif: latestActivity_(r.terakhirAktif, r.coachAktifAt), pertamaKali: iso_(r.pertamaKali),
        done: done, lastDataAt: lastDataAt, aiSentAt: aiSentAt, aiAnalyzedAt: iso_(r.aiAnalyzedAt),
        // Ada data baru yang belum pernah disalin ke Claude
        needsAi: !!lastDataAt && (!aiSentAt || lastDataAt > aiSentAt)
      };
    })
    .sort((a, b) => String(b.terakhirAktif).localeCompare(String(a.terakhirAktif)));
}

function getClientData(clientId) {
  assertCoach_();
  clientId = checkId_(clientId);
  const out = { clientId: clientId, forms: {}, history: {}, sessions: [], ai: [] };
  FORMS.forEach(f => {
    const rows = readSheet_(f).filter(r => String(r.clientId) === clientId);
    if (rows.length) {
      out.history[f] = rows.slice(-20).map(toRecord_);        // urut lama → baru
      out.forms[f] = out.history[f][out.history[f].length - 1];
      out.forms[f].count = rows.length;
    }
  });
  out.measurements = readSheet_(MEAS_SHEET)
    .filter(r => String(r.clientId) === clientId)
    .map(toRecord_)
    .sort((a, b) => String(a.data.tanggalUkur).localeCompare(String(b.data.tanggalUkur)));
  out.reports = reportList_(clientId).slice(0, 5);
  const k = readSheet_(CLIENT_SHEET).filter(r => String(r.clientId) === clientId)[0] || {};
  out.profile = { nama: String(k.nama || '') };
  PROFILE_FIELDS.forEach(f => { out.profile[f] = k['profil_' + f] instanceof Date ? iso_(k['profil_' + f]).slice(0, 10) : String(k['profil_' + f] || ''); }); // tanggal sudah dirapikan di readSheet_
  out.ai = readSheet_(AI_SHEET)
    .filter(r => String(r.clientId) === clientId)
    .map(toRecord_)
    .reverse()
    .slice(0, 5);
  out.sessions = readSheet_(SESSION_SHEET)
    .filter(r => String(r.clientId) === clientId)
    .map(toRecord_)
    .reverse()
    .slice(0, 10);
  return out;
}

/* payload = { data: {kunci: nilai}, raw: [{s,q,v}], state: {…jawaban mentah form} } */
function saveSession(clientId, payload) {
  assertCoach_();
  clientId = checkId_(clientId);
  payload = payload || {};
  const data = (payload.data && typeof payload.data === 'object') ? payload.data : {};
  const row = { submittedAt: new Date(), clientId: "'" + clientId, nama: clean_(data.nama) };
  Object.keys(data)
    .filter(k => /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(k) && !(k in row))
    .slice(0, 300)
    .forEach(k => { row[k] = clean_(data[k]); });
  row._state = "'" + JSON.stringify(payload.state || {}).slice(0, MAX_RAW);
  row._raw = cleanRaw_(payload.raw);

  if (apiContext_ && apiContext_.validateOnly) return;
  const lock = coachWriteLock_();
  lock.waitLock(15000);
  try {
    const ss = openSS_();
    if (apiContext_) apiAppendAndFinish_(ss, SESSION_SHEET, row);
    else { appendObject_(ss, SESSION_SHEET, row); touchClient_(ss, clientId, row.nama); }
  } finally {
    lock.releaseLock();
  }
  return { ok: true, savedAt: iso_(row.submittedAt) };
}

// Satu baris pengukuran antropometri (diukur coach tiap sesi, atau diisi manual dari data lama).
function saveMeasurement(clientId, m) {
  assertCoach_();
  clientId = checkId_(clientId);
  m = m || {};
  m = validateMeasurement_(m);
  const now = new Date();
  const id = now.getTime().toString(36) + Math.random().toString(36).slice(2, 6);
  const row = { submittedAt: now, clientId: "'" + clientId, nama: clean_(m.nama), id: "'" + id, tanggalUkur: "'" + m.tanggalUkur };
  Object.keys(m)
    .filter(k => /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(k) && !(k in row))
    .slice(0, 80)
    .forEach(k => { row[k] = clean_(m[k]); });
  if (apiContext_ && apiContext_.validateOnly) return;
  const lock = coachWriteLock_();
  lock.waitLock(15000);
  try {
    const ss = openSS_();
    if (apiContext_) apiAppendAndFinish_(ss, MEAS_SHEET, row);
    else {
      appendObject_(ss, MEAS_SHEET, row);
      setClientField_(ss, clientId, 'terakhirAktif', now);
      setClientField_(ss, clientId, MEAS_SHEET, now);
    }
  } finally {
    lock.releaseLock();
  }
  return { ok: true, id: id };
}

const MEAS_NUMERIC_FIELDS_ = ['bb', 'tb', 'perut', 'pinggang', 'panggul', 'dada', 'leher', 'lenganKa', 'lenganKi', 'pahaKa', 'pahaKi', 'bfBia', 'otot', 'visceral', 'bmrAlat', 'rhr', 'gripKa', 'gripKi'];
function validateMeasurement_(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error('Pengukuran wajib berupa objek.');
  if (typeof m.tanggalUkur !== 'string' || !ymdOk_(m.tanggalUkur)) throw new Error('Tanggal ukur tidak valid.');
  const normalized = Object.assign({}, m);
  let filled = false;
  MEAS_NUMERIC_FIELDS_.concat(['tensi']).forEach(function (k) {
    const v = m[k];
    if (v === undefined || v === null || v === '') return;
    if (typeof v !== 'number' && typeof v !== 'string') throw new Error('Nilai pengukuran tidak valid: ' + k);
    if (typeof v === 'string' && !v.trim()) return;
    if (k === 'tensi') {
      if (typeof v !== 'string') throw new Error('Tensi harus berupa teks.');
    } else {
      const text = String(v).trim();
      if (typeof v === 'string' && !/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(text)) throw new Error('Nilai pengukuran tidak valid: ' + k);
      const n = typeof v === 'number' ? v : Number(text.replace(',', '.'));
      if (!isFinite(n)) throw new Error('Nilai pengukuran tidak valid: ' + k);
      normalized[k] = n;
    }
    filled = true;
  });
  if (!filled) throw new Error('Belum ada pengukuran yang diisi.');
  return normalized;
}

// Report untuk klien (laporan setelah sesi). Setiap simpan = versi baru; isi lengkap di _state.
// Daftar versi report aktif milik satu klien, terbaru dulu. Tiap baris punya id unik (kolom rid).
// Baris lama tanpa rid memakai id "L"+submittedAt; bila dua baris lama kembar, keduanya tidak bisa direvisi.
function reportRows_(clientId) {
  const rows = readSheet_(REPORT_SHEET).filter(r => String(r.clientId) === clientId);
  rows.sort((a, b) => reportCompare_(reportStableKey_(a), reportStableKey_(b)));
  const seen = {}, total = {};
  rows.forEach(r => { const k = r.rid ? String(r.legacyAlias || '') : 'L' + iso_(r.submittedAt); if (k) total[k] = (total[k] || 0) + 1; });
  return rows.map((r, i) => {
    let id = r.rid ? String(r.rid) : 'L' + iso_(r.submittedAt), can = true;
    if (!r.rid) {
      const base = id; seen[base] = (seen[base] || 0) + 1;
      if (total[base] > 1) { id = base + '~' + seen[base]; can = false; }   // kembar: id tampilan unik, tidak bisa direvisi
    }
    return { row: r, id: id, canRevise: can, pos: i };
  });
}
function reportCompare_(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
function reportStableKey_(row) {
  return JSON.stringify(Object.keys(row).sort().filter(k => k !== 'legacyAlias').map(k => [k, String(row[k] || '')]));
}
// Versi aktif, terbaru dulu: timestamp dan isi tetap menentukan urutan saat timestamp sama
function reportList_(clientId) {
  const all = reportRows_(clientId);
  const replaced = {};
  all.forEach(x => { if (x.row.replaces) replaced[String(x.row.replaces)] = true; });
  return all.filter(x => !replaced[x.id]).sort((a, b) => {
    const ta = iso_(a.row.submittedAt), tb = iso_(b.row.submittedAt);
    return ta < tb ? 1 : ta > tb ? -1 : reportCompare_(reportStableKey_(a.row), reportStableKey_(b.row));
  }).map(reportRecord_);
}

// Report untuk klien (laporan setelah sesi). Setiap simpan = baris baru (append-only); isi lengkap di _state.
// payload.replaces (opsional) = id (kolom rid) versi yang diedit: baris baru menjadi revisinya, baris lama tetap tersimpan.
function saveReport(clientId, payload) {
  assertCoach_();
  clientId = checkId_(clientId);
  payload = payload || {};
  const st = Object.assign({}, payload.state || {});
  if (apiContext_ && typeof st.ukurTanggal === 'string' && st.ukurTanggal.length > 10) {
    const tm = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})?$/.exec(st.ukurTanggal);
    if (!tm || +tm[2] > 23 || +tm[3] > 59 || +tm[4] > 59 || !ymdOk_(tm[1]) || !isFinite(Date.parse(st.ukurTanggal.replace(' ', 'T')))) throw new Error('Tanggal ukurTanggal tidak valid.');
    st.ukurTanggal = tm[1];
  }
  ['tanggalReport', 'ukurTanggal'].forEach(k => { if (st[k] && !ymdOk_(k === 'ukurTanggal' ? String(st[k]) : String(st[k]).slice(0, 10))) throw new Error('Tanggal ' + k + ' tidak valid (YYYY-MM-DD, tanggal kalender nyata).'); });
  const json = JSON.stringify(st);
  if (json.length > MAX_RAW) throw new Error('Report terlalu panjang (maks. ±45.000 karakter).');
  if (apiContext_ && apiContext_.validateOnly) return;
  let replaces = String(payload.replaces || '').slice(0, 60);
  // opId = penanda operasi dari browser: retry setelah respons hilang mengembalikan hasil awal, bukan baris ganda
  const opId = String(apiContext_ ? '' : (payload.opId || '')).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  let metaError = '';
  const lock = coachWriteLock_();
  lock.waitLock(15000);
  let row, now;
  try {
    const ss = openSS_();
    const mine = reportRows_(clientId);
    if (opId) {
      const dup = mine.filter(x => String(x.row.opId || '') === opId)[0];
      if (dup) return { ok: true, id: dup.id, savedAt: iso_(dup.row.submittedAt), replaced: !!dup.row.replaces, metaError: '', dedup: true, report: reportRecord_(dup) };
    }
    if (replaces) {
      let target = mine.filter(x => x.id === replaces)[0];
      if (!target) {
        const aliases = mine.filter(x => String(x.row.legacyAlias || '') === replaces);
        if (aliases.length === 1) { target = aliases[0]; replaces = target.id; }
      }
      if (!target) throw new Error('Versi yang diedit tidak ditemukan atau sudah diperbarui. Muat ulang daftar versi.');
      if (!target.canRevise) throw new Error('Versi lama ini tidak punya penanda unik; simpan sebagai versi baru.');
      if (mine.some(x => String(x.row.replaces || '') === replaces)) throw new Error('Versi ini sudah diperbarui di tempat lain. Muat ulang lalu buka versi terbaru.');
      // Baris lama tanpa rid diberi rid permanen sebelum dipakai sebagai target (ID tidak berubah bila ada duplikat legacy kemudian)
      if (!target.row.rid) replaces = stampRid_(ss, clientId, iso_(target.row.submittedAt));
    }
    // Waktu diambil setelah lock dipegang dan selalu lebih besar dari versi klien ini yang sudah ada: urutan = urutan commit
    now = new Date();
    const maxT = mine.reduce((m, x) => Math.max(m, new Date(iso_(x.row.submittedAt)).getTime() || 0), 0);
    if (now.getTime() <= maxT) now = new Date(maxT + 1);
    row = {
      submittedAt: now, clientId: "'" + clientId, nama: clean_(payload.nama),
      rid: "'" + (apiContext_ ? 'api-' + apiContext_.reqId : Utilities.getUuid()),
      tanggalReport: "'" + String(st.tanggalReport || '').slice(0, 10),
      ukurTanggal: "'" + String(st.ukurTanggal || '').slice(0, 10),
      coreProblem: clean_(String(st.coreProblem || '').slice(0, 1000)),
      _state: "'" + json
    };
    if (opId) row.opId = "'" + opId;
    if (replaces) row.replaces = "'" + replaces;
    if (apiContext_) apiAppendAndFinish_(ss, REPORT_SHEET, row);
    else appendObject_(ss, REPORT_SHEET, row);
    try { if (!apiContext_) setClientField_(ss, clientId, 'reportAt', now); } catch (e) { metaError = String(e.message || e); }
  } finally {
    // Pastikan penulisan terlihat oleh eksekusi berikutnya sebelum lock dilepas
    try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); }
  }
  if (apiContext_) return { ok: true, savedAt: iso_(now) };
  const id = String(row.rid).slice(1);
  return {
    ok: true, id: id, savedAt: iso_(now), replaced: !!replaces, metaError: metaError,
    report: { id: id, canRevise: true, submittedAt: iso_(now), raw: null, state: st,
      data: { nama: String(payload.nama || '').slice(0, 200), tanggalReport: st.tanggalReport, ukurTanggal: st.ukurTanggal, coreProblem: String(st.coreProblem || '').slice(0, 1000) } }
  };
}

function reportRecord_(x) {
  const rec = toRecord_(x.row);
  rec.id = x.id; rec.canRevise = x.canRevise;
  delete rec.data.rid; delete rec.data.replaces; delete rec.data.opId; delete rec.data.legacyAlias;
  return rec;
}

// Beri rid permanen pada satu baris report lama (hanya mengisi kolom rid; isi baris tidak berubah)
function stampRid_(ss, clientId, ts) {
  const sh = ss.getSheetByName(REPORT_SHEET);
  const headers = ensureHeaders_(sh, ['rid', 'legacyAlias']);
  const values = sh.getDataRange().getValues();
  const h = values[0].map(String), ci = h.indexOf('clientId'), si = h.indexOf('submittedAt'), ri = headers.indexOf('rid');
  for (let r = 1; r < values.length; r++) {
    if (String(values[r][ci]) === clientId && !values[r][ri] && iso_(values[r][si]) === ts) {
      const rid = Utilities.getUuid();
      sh.getRange(r + 1, headers.indexOf('legacyAlias') + 1).setValue("'L" + ts);
      sh.getRange(r + 1, ri + 1).setValue("'" + rid);
      return rid;
    }
  }
  throw new Error('Versi yang diedit tidak ditemukan.');
}

function ymdOk_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

// Hapus satu pengukuran (mis. salah input saat mengisi data lama).
function deleteMeasurement(clientId, id) {
  assertCoach_();
  clientId = checkId_(clientId);
  id = String(id || '');
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const sh = openSS_().getSheetByName(MEAS_SHEET);
    if (!sh || sh.getLastRow() < 2) return { ok: false };
    const values = sh.getDataRange().getValues();
    const h = values[0].map(String);
    for (let r = values.length - 1; r >= 1; r--) {
      if (String(values[r][h.indexOf('clientId')]) === clientId && String(values[r][h.indexOf('id')]) === id) {
        sh.deleteRow(r + 1);
        return { ok: true };
      }
    }
    return { ok: false };
  } finally {
    lock.releaseLock();
  }
}

// Coach melengkapi / mengoreksi data diri klien.
function saveProfile(clientId, profile) {
  assertCoach_();
  clientId = checkId_(clientId);
  profile = profile || {};
  const ss = openSS_();
  const nama = String(profile.nama || '').trim();
  if (nama) setClientField_(ss, clientId, 'nama', clean_(nama.slice(0, 100)));
  PROFILE_FIELDS.forEach(f => {
    if (f in profile) setClientField_(ss, clientId, 'profil_' + f, "'" + String(profile[f] || '').slice(0, 1000));
  });
  return { ok: true };
}

// Dipanggil saat coach menekan "Salin untuk Claude".
function markAiSent(clientId) {
  assertCoach_();
  clientId = checkId_(clientId);
  const now = new Date();
  setClientField_(openSS_(), clientId, 'aiSentAt', now);
  return { ok: true, at: iso_(now) };
}

// Hasil analisis Claude yang ditempel balik oleh coach.
function saveAiAnalysis(clientId, text) {
  assertCoach_();
  clientId = checkId_(clientId);
  text = String(text || '').trim();
  if (!text) throw new Error('Teks analisis kosong.');
  const now = new Date();
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = openSS_();
    appendObject_(ss, AI_SHEET, { submittedAt: now, clientId: "'" + clientId, analisis: clean_(text.slice(0, 45000)) });
    setClientField_(ss, clientId, 'aiAnalyzedAt', now);
  } finally {
    lock.releaseLock();
  }
  return { ok: true, at: iso_(now) };
}

/* ── Tracker PR (laporan harian & Pengembalian, kontrak Pasal 4-6) ───────────
 * Satu baris = satu kejadian (log append-only); nilai terakhir per (jenis, kunci) yang berlaku.
 * jenis (tulis):
 *   periode  kunci=periodeId        tanggal=hari aktif ke-1 bulan program, status aktif|hapus
 *   pr       kunci=nomor PR         teks=isi tugas, tanggal=mulai, status aktif|tutup|hapus; reqId=id operasi (retry idempoten)
 *   harian   kunci=tanggal|0        status ya (lapor lengkap tepat waktu)|hapus, teks=catatan
 *   jeda     kunci=tanggal mulai    nilai=jumlah hari, status jeda|medis|fm|hapus
 *   fu       kunci=tanggal          follow up terlewat karena Coach: terlewat|perpanjang|uang|hapus
 * Jenis lama (refleksi, bulanan, poin/izin) tidak ditulis lagi; barisnya tetap terbaca dan diabaikan UI.
 * Hitungan uang ada di Index.html (konstanta TPR_RULES). Server hanya memvalidasi tanggal & rujukan. */
const PR_JENIS = {
  periode: ['aktif', 'hapus'], pr: ['aktif', 'tutup', 'hapus'], harian: ['ya', 'hapus'],
  jeda: ['jeda', 'medis', 'fm', 'hapus'], fu: ['terlewat', 'perpanjang', 'uang', 'hapus']
};
const PR_HARI = 30, PR_JEDA_MAKS = 14, PR_TZ = 'Asia/Jakarta';

function getTracker(clientId) {
  assertCoach_();
  return trackerRows_(checkId_(clientId));
}

function saveTracker(clientId, e) {
  assertCoach_();
  clientId = checkId_(clientId);
  e = e || {};
  const jenis = String(e.jenis || '');
  if (!PR_JENIS[jenis]) throw new Error('Jenis catatan tidak dikenal.');
  const status = String(e.status || '');
  if (PR_JENIS[jenis].indexOf(status) === -1) throw new Error('Status tidak valid.');
  const hapus = status === 'hapus';
  const isPid = s => /^[a-z0-9]{4,20}$/.test(s);
  let tanggal = String(e.tanggal || '');
  if (tanggal && !prDateOk_(tanggal)) throw new Error('Tanggal tidak valid.');
  const now = new Date(), today = prToday_();
  const row = { submittedAt: now, clientId: "'" + clientId, nama: '', jenis: jenis };
  let kunci = String(e.kunci || ''), periodeId = '', prNo = '', nilai = '';
  let teks = String(e.teks || '').replace(/\s+/g, ' ').trim();

  const lock = coachWriteLock_();
  lock.waitLock(15000);
  try {
    const ss = openSS_();
    const last = prLatest_(clientId);   // keadaan terkini di dalam lock
    const aktif = (j, k) => !!last[j + '#' + k] && last[j + '#' + k].status !== 'hapus';
    const periodes = Object.keys(last).map(k => last[k]).filter(r => r.jenis === 'periode' && r.status !== 'hapus' && prDateOk_(r.tanggal));   /* baris lama bertanggal rusak dilewati; koreksi lewat hapus */
    const jedaAktif = () => Object.keys(last).map(k => last[k]).filter(r => r.jenis === 'jeda' && r.status !== 'hapus' && prDateOk_(r.tanggal) && Number.isInteger(r.nilai) && r.nilai >= 1 && r.nilai <= 400);
    if (jenis === 'periode') {
      if (hapus) {
        if (!aktif('periode', kunci)) throw new Error('Bulan program tidak ditemukan.');
        tanggal = "";
      } else {
        if (!prDateOk_(tanggal)) throw new Error('Tanggal mulai bulan program wajib diisi.');
        if (kunci && !aktif('periode', kunci)) throw new Error('Bulan program tidak ditemukan.');
        if (!kunci) kunci = now.getTime().toString(36) + Math.random().toString(36).slice(2, 6);
        if (!isPid(kunci)) throw new Error('Bulan program tidak valid.');
        const baru = periodes.filter(p => p.kunci !== kunci).map(p => p.tanggal).concat([tanggal]);
        if (!prSpansOk_(baru, prOff_(jedaAktif()))) throw new Error('Bulan program beririsan dengan bulan lain. Mulai bulan baru setelah hari aktif ke-30 bulan sebelumnya, atau koreksi bulan lama yang beririsan.');
      }
      periodeId = kunci; teks = '';
    } else if (jenis === 'pr') {
      if (!kunci) {
        const reqId = String(e.reqId || '');
        if (!/^[a-z][a-z0-9]{7,23}$/.test(reqId)) throw new Error('ID permintaan tidak valid.');
        const mine = readSheet_(PR_SHEET).filter(r => String(r.clientId) === clientId && String(r.jenis) === 'pr');
        if (mine.some(r => String(r.reqId) === reqId)) {
          if (apiContext_) throw new Error('ID permintaan sudah dipakai oleh Tracker GUI.');
          return trackerRows_(clientId);
        }
        if (!apiContext_) row.reqId = "'" + reqId;
        const nos = mine.map(r => parseInt(r.prNo, 10) || 0);
        kunci = String(nos.reduce((m, n) => Math.max(m, n), 0) + 1);
      } else if (!aktif('pr', kunci)) throw new Error('PR tidak ditemukan.');
      if (!/^\d{1,4}$/.test(kunci)) throw new Error('Nomor PR tidak valid.');
      if (!teks && !hapus) throw new Error('Isi PR wajib diisi.');
      prNo = +kunci; teks = teks.slice(0, 300);
    } else if (jenis === 'harian') {
      if (!/^\d{1,4}$/.test(String(e.prNo == null ? 0 : e.prNo))) throw new Error('Nomor PR tidak valid.');
      prNo = +(e.prNo || 0);
      if (!prDateOk_(tanggal)) throw new Error('Tanggal wajib diisi.');
      if (hapus) {
        /* Pembatalan per tanggal (kunci tanggal|0) sah juga atas catatan lama per PR */
        const adaLama = Object.keys(last).some(k => last[k].jenis === 'harian' && last[k].status !== 'hapus' && k.indexOf('harian#' + tanggal + '|') === 0);
        if (!aktif('harian', tanggal + '|' + prNo) && !(prNo === 0 && adaLama)) throw new Error('Catatan tidak ditemukan.');
      } else {
        if (prNo !== 0) throw new Error('Laporan harian dicatat per tanggal, bukan per PR.');
        prDayOk_(tanggal, today, periodes, jedaAktif());
      }
      kunci = tanggal + '|' + prNo; teks = teks.slice(0, 200);
    } else if (jenis === 'fu') {
      if (!prDateOk_(tanggal)) throw new Error('Tanggal wajib diisi.');
      if (hapus) { if (!aktif('fu', tanggal)) throw new Error('Catatan tidak ditemukan.'); }
      else {
        prDayOk_(tanggal, today, periodes, jedaAktif());
        if (prAdd_(tanggal, 2) > today) throw new Error('Follow up baru bisa dicatat terlewat setelah pukul 23.59 WIB keesokan harinya (' + prAdd_(tanggal, 1) + ').');
      }
      kunci = tanggal; teks = '';
    } else if (jenis === 'jeda') {
      if (hapus) {
        if (!aktif('jeda', kunci)) throw new Error('Hari jeda tidak ditemukan.');
        tanggal = '';
      } else {
        if (!prDateOk_(tanggal)) throw new Error('Tanggal mulai wajib diisi.');
        if (!/^\d{1,3}$/.test(String(e.nilai == null ? '' : e.nilai))) throw new Error('Jumlah hari tidak valid.');
        nilai = +e.nilai;
        if (nilai < 1) throw new Error('Jumlah hari minimal 1.');
        if (nilai > (status === 'jeda' ? PR_JEDA_MAKS : 365)) throw new Error('Jumlah hari melebihi batas.');
        if (!periodes.length || tanggal < periodes.map(p => p.tanggal).sort()[0]) throw new Error('Hari tidak aktif harus jatuh setelah bulan program dimulai.');
        kunci = tanggal;
        if (aktif('jeda', kunci)) throw new Error('Sudah ada hari tidak aktif yang mulai tanggal itu. Hapus dulu atau pilih tanggal mulai lain.');
        const lain = jedaAktif().filter(r => r.kunci !== kunci);
        const pakai = lain.filter(r => r.status !== 'medis' && r.status !== 'fm').reduce((s, r) => s + (+r.nilai || 0), 0);
        if (status === 'jeda' && pakai + nilai > PR_JEDA_MAKS) throw new Error('Total jeda maksimal ' + PR_JEDA_MAKS + ' hari selama program (terpakai ' + pakai + ').');
        const dipakai = prOff_(lain);
        for (let i = 0; i < nilai; i++) if (dipakai[prAdd_(tanggal, i)]) throw new Error('Satu tanggal hanya satu jenis: ' + prAdd_(tanggal, i) + ' sudah tercatat.');
        const baruOff = lain.concat([{ tanggal: tanggal, nilai: nilai, status: status, kunci: kunci }]);
        if (!prSpansOk_(periodes.map(p => p.tanggal), prOff_(baruOff))) throw new Error('Perubahan ini membuat bulan program beririsan.');
      }
      teks = '';
    }
    Object.assign(row, {
      kunci: "'" + kunci, periodeId: periodeId ? "'" + periodeId : '', tanggal: tanggal ? "'" + tanggal : '',
      prNo: prNo, status: status, nilai: nilai, teks: clean_(teks)
    });
    if (apiContext_ && apiContext_.validateOnly) return;
    if (apiContext_) apiAppendAndFinish_(ss, PR_SHEET, row);
    else {
      appendObject_(ss, PR_SHEET, row);
      try { setClientField_(ss, clientId, 'trackerAt', now); } catch (err) { /* penanda waktu saja; baris sudah tersimpan */ }
    }
    SpreadsheetApp.flush();   // tuntaskan penulisan sebelum lock dilepas
  } finally {
    lock.releaseLock();
  }
  return apiContext_ ? { ok: true } : trackerRows_(clientId);
}

/* Tanggal kalender sungguhan (31 Feb, bulan 13 ditolak) dan tahun wajar */
function prDateOk_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  if (!m || +m[1] < 2020 || +m[1] > 2100) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
function prAdd_(s, n) { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function prToday_() { return Utilities.formatDate(new Date(), PR_TZ, 'yyyy-MM-dd'); }

/* Keadaan terkini per (jenis, kunci) untuk satu klien, termasuk baris berstatus hapus */
function prLatest_(clientId) {
  const last = {};
  readSheet_(PR_SHEET).filter(r => String(r.clientId) === clientId).forEach(r => {
    last[String(r.jenis) + '#' + String(r.kunci)] = {
      jenis: String(r.jenis), kunci: String(r.kunci), status: String(r.status || ''),
      tanggal: String(r.tanggal || ''), nilai: r.nilai === '' ? '' : Number(r.nilai)
    };
  });
  return last;
}
/* Tanggal tidak aktif (jeda, jeda medis, keadaan di luar kendali): satu tanggal satu jenis, yang pertama berlaku */
function prOff_(list) {
  const off = {};
  list.forEach(r => {
    const n = Math.min(+r.nilai || 0, 400);
    if (!prDateOk_(r.tanggal)) return;
    for (let i = 0; i < n; i++) { const t = prAdd_(r.tanggal, i); if (!off[t]) off[t] = r.status || 'jeda'; }
  });
  return off;
}
/* Akhir bulan program = hari aktif ke-30; hari tidak aktif menggeser */
function prEnd_(start, off) {
  let aktif = 0, t = start;
  for (let i = 0; i < 800; i++) {
    t = prAdd_(start, i);
    if (!off[t] && ++aktif === PR_HARI) return t;
  }
  return t;
}
function prSpansOk_(starts, off) {
  const s = starts.slice().sort();
  for (let i = 0; i < s.length; i++) {
    if (i && s[i] === s[i - 1]) return false;
    if (i + 1 < s.length && prEnd_(s[i], off) >= s[i + 1]) return false;
  }
  return true;
}
/* Tanggal laporan/follow up: tidak di masa depan (WIB), di dalam suatu bulan program, hari aktif */
function prDayOk_(tgl, today, periodes, jedaList) {
  if (tgl > today) throw new Error('Tanggal tidak boleh di masa depan.');
  const off = prOff_(jedaList);
  if (off[tgl]) throw new Error('Tanggal itu hari jeda / jeda medis / di luar kendali, tidak dihitung.');
  const n = periodes.filter(p => p.tanggal <= tgl && tgl <= prEnd_(p.tanggal, off)).length;
  if (!n) throw new Error('Tanggal di luar bulan program.');
  if (n > 1) throw new Error('Tanggal itu masuk lebih dari satu bulan program (data lama beririsan). Koreksi bulan program dulu.');
}

function trackerRows_(clientId) {
  return readSheet_(PR_SHEET)
    .filter(r => String(r.clientId) === clientId)
    .map(r => ({
      at: iso_(r.submittedAt), jenis: String(r.jenis || ''), kunci: String(r.kunci || ''), periodeId: String(r.periodeId || ''),
      tanggal: String(r.tanggal || ''), prNo: r.prNo === '' ? '' : Number(r.prNo), status: String(r.status || ''),
      nilai: r.nilai === '' ? '' : Number(r.nilai), teks: String(r.teks || '')
    }));
}


/* API writes reuse the existing validation and hold one script lock. */
let apiWriteLocked_ = false;
let apiContext_ = null;
function coachWriteLock_() {
  return apiWriteLocked_ ? { waitLock: function () {}, releaseLock: function () {} } : LockService.getScriptLock();
}
function apiResult_(operation, row) {
  if (operation === 'antropometri') {
    if (!row.id) throw new Error('Metadata hasil belum lengkap; rekonsiliasi manual diperlukan.');
    return { ok: true, id: String(row.id).replace(/^'/, '') };
  }
  if (operation === 'tracker') return { ok: true };
  return { ok: true, savedAt: iso_(row.submittedAt) };
}
function apiFinishRow_(ss, operation, clientId, row) {
  const at = row.submittedAt instanceof Date ? row.submittedAt : new Date(row.submittedAt);
  if (!isFinite(at.getTime())) throw new Error('Waktu baris tidak valid; rekonsiliasi manual diperlukan.');
  const fields = operation === 'sesi' ? ['coachAktifAt', SESSION_SHEET] :
    operation === 'antropometri' ? ['coachAktifAt', MEAS_SHEET] : operation === 'report' ? ['reportAt'] : ['trackerAt'];
  const client = readSheet_(CLIENT_SHEET).find(r => String(r.clientId) === clientId);
  if (!client) return;
  fields.forEach(function (field) {
    const old = client[field];
    if (old && !isFinite(new Date(old).getTime())) throw new Error('Waktu klien tidak valid; rekonsiliasi manual diperlukan.');
    if (!old || new Date(old).getTime() < at.getTime()) setClientField_(ss, clientId, field, at);
  });
}
function apiAppendAndFinish_(ss, sheet, row) {
  row.apiReqId = "'" + apiContext_.reqId;
  row.apiFingerprint = "'" + apiContext_.fingerprint;
  row.apiOperation = apiContext_.operation;
  appendObject_(ss, sheet, row);
  apiFinishRow_(ss, apiContext_.operation, apiContext_.clientId, row);
}
// API payloads are JSON values; serialize object keys in a stable order at every depth.
function apiCanonicalJson_(value) {
  if (Array.isArray(value)) return '[' + value.map(apiCanonicalJson_).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(function (key) {
      return JSON.stringify(key) + ':' + apiCanonicalJson_(value[key]);
    }).join(',') + '}';
  }
  return JSON.stringify(value);
}
function apiWrite_(request, operation, sheet, save) {
  assertCoach_();
  if (!request || typeof request !== 'object' || Array.isArray(request)) throw new Error('Objek permintaan wajib diisi.');
  const reqId = String(request.reqId || '');
  if (!/^[a-z][a-z0-9]{7,23}$/.test(reqId)) throw new Error('ID permintaan tidak valid.');
  const clientId = checkId_(request.clientId);
  if (!request.payload || typeof request.payload !== 'object' || Array.isArray(request.payload)) throw new Error('Payload wajib berupa objek.');
  const fingerprint = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, apiCanonicalJson_([operation, clientId, request.payload])));
  const props = PropertiesService.getScriptProperties(), key = 'API_REQ_' + reqId;
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    apiWriteLocked_ = true;
    apiContext_ = { reqId: reqId, fingerprint: fingerprint, operation: operation, clientId: clientId, validateOnly: false };
    const existing = props.getProperty(key);
    if (existing) {
      const record = JSON.parse(existing);
      if (record.fingerprint !== fingerprint) throw new Error('ID permintaan sudah dipakai untuk data lain.');
      if (record.result) return record.result;
      const matches = readSheet_(sheet).filter(r => String(r.apiReqId || '') === reqId);
      if (matches.length !== 1) throw new Error('Baris permintaan belum pasti; rekonsiliasi manual diperlukan.');
      const row = matches[0];
      if (String(row.apiFingerprint || '') !== fingerprint || String(row.apiOperation || '') !== operation || String(row.clientId || '') !== clientId)
        throw new Error('Metadata baris tidak cocok; rekonsiliasi manual diperlukan.');
      const result = apiResult_(operation, row);
      apiFinishRow_(openSS_(), operation, clientId, row);
      SpreadsheetApp.flush();
      props.setProperty(key, JSON.stringify({ fingerprint: fingerprint, result: result }));
      return result;
    }
    apiContext_.validateOnly = true;
    save(clientId, request.payload, reqId);
    apiContext_.validateOnly = false;
    props.setProperty(key, JSON.stringify({ fingerprint: fingerprint }));
    const result = save(clientId, request.payload, reqId);
    SpreadsheetApp.flush();
    props.setProperty(key, JSON.stringify({ fingerprint: fingerprint, result: result }));
    return result;
  } finally {
    apiContext_ = null;
    apiWriteLocked_ = false;
    lock.releaseLock();
  }
}
function apiSaveTracker(request) {
  return apiWrite_(request, 'tracker', PR_SHEET, function (id, payload, reqId) {
    const entry = Object.assign({}, payload, { reqId: reqId });
    saveTracker(id, entry);
    return { ok: true };
  });
}
function apiSaveAntropometri(request) {
  return apiWrite_(request, 'antropometri', MEAS_SHEET, function (id, payload) { return saveMeasurement(id, payload); });
}
function apiSaveReport(request) {
  return apiWrite_(request, 'report', REPORT_SHEET, function (id, payload) { return saveReport(id, payload); });
}
function apiSaveSesi(request) {
  return apiWrite_(request, 'sesi', SESSION_SHEET, function (id, payload) { return saveSession(id, payload); });
}
function apiVersion() {
  assertCoach_();
  return { api: 'coach-write-2026-12-14-r5' };
}
function apiGetTracker(request) {
  assertCoach_();
  if (!request || typeof request !== 'object' || Array.isArray(request)) throw new Error('Objek permintaan wajib diisi.');
  return getTracker(request.clientId);
}

/* ── Internal ─────────────────────────────────────────────────────────────── */

function assertCoach_() {
  const user = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  const owner = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  const allowed = String(PropertiesService.getScriptProperties().getProperty('ALLOWED_EMAILS') || '')
    .toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
  if (!user || (user !== owner && allowed.indexOf(user) === -1)) throw new Error('Akses ditolak.');
}

function openSS_() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('SHEET_ID belum diisi di Script Properties.');
  return SpreadsheetApp.openById(id);
}

function checkId_(id) {
  id = String(id || '');
  if (!/^628\d{7,12}$/.test(id)) throw new Error('clientId tidak valid.');
  return id;
}

function iso_(v) {
  if (v instanceof Date) return v.toISOString();
  return v === null || v === undefined ? '' : String(v);
}

function readSheet_(name) {
  const ss = openSS_(), sh = ss.getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return [];
  const range = sh.getDataRange(), values = range.getValues(), shown = range.getDisplayValues();
  const tz = ss.getSpreadsheetTimeZone() || Session.getScriptTimeZone();
  const headers = values[0].map(String);
  return values.slice(1).map((row, r) => {
    const o = {};
    headers.forEach((h, i) => { o[h] = sheetValue_(row[i], shown[r + 1][i], tz, h); });
    return o;
  });
}

// Kolom waktu kejadian (Date asli), tidak diubah jadi tanggal saja
const TIMESTAMP_COLS = ['submittedAt', 'pertamaKali', 'terakhirAktif', 'coachAktifAt', 'aiSentAt', 'aiAnalyzedAt', 'reportAt', 'savedAt', 'trackerAt'];
// Sheets otomatis mengubah teks "21:25" jadi waktu bertanggal 30-12-1899 dan "1988-03-02" jadi tanggal.
// Kembalikan ke teks seperti yang diisi: jam → "HH:MM" (dari tampilan sel, supaya tidak kena
// selisih zona waktu historis tahun 1899), tanggal tanpa jam → "yyyy-MM-dd" di zona waktu sheet.
function sheetValue_(v, shown, tz, header) {
  if (!(v instanceof Date)) return v;
  if (v.getFullYear() < 1900) {
    const m = String(shown || '').match(/(\d{1,2}):(\d{2})/);
    return m ? ('0' + m[1]).slice(-2) + ':' + m[2] : Utilities.formatDate(v, tz, 'HH:mm');
  }
  if (TIMESTAMP_COLS.indexOf(header) === -1 && FORMS.concat([SESSION_SHEET, MEAS_SHEET]).indexOf(header) === -1 &&
      Utilities.formatDate(v, tz, 'HH:mm:ss') === '00:00:00') return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  return v;
}

// Baris sheet → objek yang aman dikirim ke browser (tanggal jadi ISO string).
function toRecord_(r) {
  const data = {};
  let raw = null, state = null;
  Object.keys(r).forEach(k => {
    if (k === '_raw') { try { raw = JSON.parse(r[k] || 'null'); } catch (e) { raw = null; } }
    else if (k === '_state') { try { state = JSON.parse(r[k] || 'null'); } catch (e) { state = null; } }
    else data[k] = r[k] instanceof Date ? r[k].toISOString() : r[k];
  });
  return { submittedAt: iso_(r.submittedAt), data: data, raw: raw, state: state };
}

function clean_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return isFinite(v) ? v : '';
  if (typeof v === 'boolean') return v ? 'Ya' : 'Tidak';
  let s = (typeof v === 'object') ? JSON.stringify(v) : String(v);
  s = s.slice(0, MAX_CELL);
  // ' di depan = simpan sebagai teks: cegah rumus, dan cegah Sheets mengubah jam/tanggal jadi nilai waktu
  return /^[=+\-@\t\r]/.test(s) || /^\d{1,2}[:.]\d{2}([:.]\d{2})?$/.test(s) || /^\d{4}-\d{1,2}-\d{1,2}/.test(s) ? "'" + s : s;
}

function cleanRaw_(raw) {
  if (!Array.isArray(raw)) return '';
  const items = raw.slice(0, 400).map(x => ({
    s: String((x && x.s) || '').slice(0, 80),
    q: String((x && x.q) || '').slice(0, 300),
    v: String((x && x.v) || '').slice(0, MAX_CELL)
  }));
  let out = JSON.stringify(items);
  while (out.length > MAX_RAW && items.length) { items.pop(); out = JSON.stringify(items); }
  return "'" + out;
}

function getSheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.setFrozenRows(1);
  }
  return sh;
}

// Sama dengan Collector: kolom baru otomatis, _state & _raw selalu paling kanan.
function appendObject_(ss, sheetName, obj) {
  const sh = getSheet_(ss, sheetName, ['submittedAt', 'clientId', 'nama']);
  const lastCol = sh.getLastColumn();
  const headers = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
  const tail = ['_state', '_raw'];
  const newKeys = Object.keys(obj).filter(k => headers.indexOf(k) === -1);
  const insertKeys = newKeys.filter(k => tail.indexOf(k) === -1);
  const firstTail = headers.findIndex(h => tail.indexOf(h) !== -1);
  if (insertKeys.length) {
    if (firstTail !== -1) {
      sh.insertColumnsBefore(firstTail + 1, insertKeys.length);
      sh.getRange(1, firstTail + 1, 1, insertKeys.length).setValues([insertKeys]);
      headers.splice(firstTail, 0, ...insertKeys);
    } else {
      sh.getRange(1, headers.length + 1, 1, insertKeys.length).setValues([insertKeys]);
      headers.push(...insertKeys);
    }
  }
  tail.filter(k => newKeys.indexOf(k) !== -1).forEach(k => {
    sh.getRange(1, headers.length + 1).setValue(k);
    headers.push(k);
  });
  const values = headers.map(h => (h in obj ? obj[h] : ''));
  sh.getRange(sh.getLastRow() + 1, 1, 1, headers.length).setValues([values]);
}

function touchClient_(ss, clientId, nama) {
  const now = new Date();
  setClientField_(ss, clientId, 'terakhirAktif', now);
  setClientField_(ss, clientId, SESSION_SHEET, now);
}

function setClientField_(ss, clientId, field, value) {
  const sh = ss.getSheetByName(CLIENT_SHEET);
  if (!sh || sh.getLastRow() < 2) return;
  const headers = ensureHeaders_(sh, [field]);
  const col = n => headers.indexOf(n) + 1;
  const ids = sh.getRange(2, col('clientId'), sh.getLastRow() - 1, 1).getValues().map(r => String(r[0]));
  const idx = ids.indexOf(clientId);
  if (idx !== -1) sh.getRange(idx + 2, col(field)).setValue(value);
}

function ensureHeaders_(sh, wanted) {
  const lastCol = sh.getLastColumn();
  const headers = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
  const missing = wanted.filter(h => headers.indexOf(h) === -1);
  if (missing.length) {
    sh.getRange(1, headers.length + 1, 1, missing.length).setValues([missing]);
    headers.push(...missing);
  }
  return headers;
}
