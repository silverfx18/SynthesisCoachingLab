# Coach Console: API tulis melalui clasp

Akses menggunakan akun owner di komputer owner. Web app tetap Execute as Me / Only myself, dan `assertCoach_` tidak berubah. Jangan kirim data klien, token, parameter, atau hasil ke layanan luar, repo, terminal bersama, riwayat shell, ataupun log.

## Setup owner: produksi dan uji terpisah

1. **Klik owner:** untuk setiap lingkungan, siapkan project Apps Script dan spreadsheet terpisah. Project uji harus merupakan salinan project yang terpisah dari produksi, bukan sekadar spreadsheet baru. Set Script Property `SHEET_ID` pada project uji ke ID spreadsheet sintetis dan `ALLOWED_EMAILS` sesuai kebijakan owner. Catat secara privat identitas masing-masing script, spreadsheet, project GCP, dan deployment. Jangan menyertakan data klien asli dalam spreadsheet uji.
2. **Klik owner:** buat atau pilih standard Google Cloud project; aktifkan Apps Script API, konfigurasi OAuth consent screen, tambahkan owner sebagai test user bila diperlukan, dan hubungkan Apps Script ke project yang sama melalui project number. Buat OAuth client Desktop khusus eksekusi dengan client secret di luar repo; gunakan client dan profil otorisasi terpisah untuk pengelolaan. Penggantian Cloud project existing dapat memengaruhi otorisasi dan deployment; tinjau dulu.
3. **Klik owner:** periksa manifest `appsscript.json` existing pada masing-masing project; file ini tidak ada di repo. Pertahankan konfigurasi web app dan scope yang dibutuhkan, dan **wajib** tetapkan `executionApi: { "access": "MYSELF" }`. Deployment API executable harus dibuat oleh owner. Jika MYSELF tidak tersedia atau identitas pembuat deployment tidak pasti, hentikan setup. Pastikan web app tetap Only myself; jangan salin konfigurasi `ANYONE` dari contoh upstream.
4. Manifest lokal yang dipakai login harus memiliki array `oauthScopes` eksplisit yang cocok dengan scope sebenarnya dari seluruh project; periksa Project Settings dan jangan menimpa manifest project existing. Sertakan scope spreadsheet penuh `https://www.googleapis.com/auth/spreadsheets` dan identitas `https://www.googleapis.com/auth/userinfo.email` serta scope lain yang memang diperlukan project. Audit scope satu per satu sebelum login. Pada clasp 3.4.1, jika `oauthScopes` tidak ada, `--use-project-scopes` kembali memakai scope pengelolaan default: hentikan dan perbaiki manifest lokal sebelum login.
5. **Klik owner setelah persetujuan deploy:** setelah PR masuk dan ada persetujuan live terpisah, perbarui source, lalu buat deployment API executable terpisah oleh owner; jangan ubah deployment web app. Catat deployment dan versi yang disetujui. Verifikasi project uji, `SHEET_ID`, deployment, akses owner, penolakan akun lain, dan GUI pada lingkungan sintetis terlebih dahulu. Jangan jalankan contoh tulis sampai verifikasi target berikut selesai.
6. Buat direktori dan file `.clasp.json` terpisah untuk tiap lingkungan dengan `scriptId` dan `projectId` yang benar. Simpan konfigurasi dan credentials privat di luar repo. Untuk Animus, gunakan auth file terpisah dan profil run tanpa scope pengelolaan:

   ```powershell
   clasp --auth C:\private\animus-auth.json --user silver login --use-project-scopes --creds C:\private\animus-client-secret.json
   ```

   Periksa daftar scope yang ditampilkan sebelum menyetujui login sebagai owner. Jangan gunakan `--include-clasp-scopes`, login default tanpa `--use-project-scopes`, atau scope pengelolaan pada profil Animus. Jika token yang sebelumnya dipakai profil ini memiliki izin luas, cabut otorisasi yang lama dan verifikasi grant efektif sebelum membuat profil baru. Gunakan auth file, OAuth client dan profil terpisah yang dijaga owner untuk push/deploy; jangan berikan ke Animus. Token OAuth tersimpan lokal oleh clasp, bukan di repo atau memory. Aktifkan Apps Script API di user settings bila diperlukan; ini terpisah dari pengaktifan API di Cloud project.

## Verifikasi target dan versi sebelum tulis

- Di Apps Script Project Settings **project uji**, cocokkan script ID dan `SHEET_ID` dengan catatan privat; buka spreadsheet sintetis tersebut dan pastikan tidak berisi data klien. Cocokkan `.clasp.json` direktori uji dengan script ID uji dan Cloud project uji. Konfirmasi owner membuat executable MYSELF pada project yang sama dan deployment versi yang telah disetujui. Jika salah satu tidak cocok, berhenti.
- clasp lokal yang diperiksa adalah **3.4.1** (`clasp --version`, `clasp run --help`): `--nondev` tersedia, tetapi `--deployment-id` tidak tersedia. Source lokal mengirim `scriptId` dari `.clasp.json` dengan `devMode: false`, bukan ID deployment yang dipilih oleh flag. Karena itu `--nondev` sendiri belum membuktikan pemilihan deployment/versi tertentu bila ada ambiguitas. Owner harus memverifikasi bahwa executable yang akan dijalankan adalah deployment dan versi yang disetujui; jika tidak dapat dibuktikan, berhenti dan gunakan klien API yang mendukung pemilihan deployment ID eksplisit setelah diuji. Jangan beralih ke HEAD/dev mode.
- Verifikasi ulang target dan versi sebelum setiap rangkaian tulis, terutama saat berpindah direktori atau profil. Contoh di bawah hanya untuk **project uji terpisah** setelah pemeriksaan tersebut, dan hanya memakai data sintetis.

```powershell
clasp --auth C:\private\animus-auth.json --user silver --json run apiSaveTracker --nondev --params '[{"reqId":"request01a","clientId":"6281234567890","payload":{"jenis":"periode","status":"aktif","tanggal":"2026-01-01"}}]'
clasp --auth C:\private\animus-auth.json --user silver --json run apiGetTracker --nondev --params '[{"clientId":"6281234567890"}]'
```

Contoh ini menunjukkan bentuk satu objek di dalam array parameter dan boleh dipakai hanya dengan data sintetis. Quoting argumen JSON berbeda menurut versi PowerShell; pastikan JSON sampai utuh. Untuk produksi, jalankan hanya versi executable terverifikasi yang disetujui, dengan `--nondev`; jangan menaruh payload klien pada command yang disimpan di history. Integrasi otomatis harus membuat argumen dalam proses lokal privat dan menangkap hasil langsung di memori proses, tanpa transcript, debug (`DEBUG`), redirection log, telemetry, atau penerusan keluar mesin. Batasi akses proses dan jangan menyimpan output Tracker yang memuat teks klien.

Pada clasp 3.4.1, `--json` menghasilkan objek dengan `response` atau `error`; exception Apps Script dapat tetap memberi exit code 0. Periksa exit code, JSON yang valid, ketiadaan `error`, dan keberadaan `response` eksplisit; untuk fungsi tulis wajib `response.ok === true`, untuk baca wajib `response` berupa array. Perlakukan output kosong, JSON rusak, error proses, field error, atau respons tak sesuai sebagai kegagalan/hasil tidak pasti; jangan otomatis membuat reqId baru.

## Kontrak dan rekonsiliasi

`apiSaveTracker`, `apiSaveAntropometri`, `apiSaveReport`, dan `apiSaveSesi` menerima satu objek `{reqId, clientId, payload}` dan memakai validasi dan fungsi simpan GUI. `apiGetTracker` menerima `{clientId}`. `reqId` unik global, 8–24 karakter, huruf kecil atau angka, diawali huruf kecil. Simpan ID dan payload secara aman untuk retry; gunakan urutan properti payload yang sama. Penggunaan ulang ID untuk data lain ditolak. Untuk Tracker, ID API disimpan pada kolom `apiReqId` terpisah dari `reqId` GUI; ID yang bertabrakan dengan ID GUI historis pada PR klien ditolak. Antropometri memerlukan tanggal kalender valid dan sedikitnya satu isian pengukuran; nilai numerik harus berupa angka atau teks angka.

Lock melindungi validasi, pending, append, pembaruan penanda waktu, flush, dan hasil. Setiap baris bisnis API menyimpan `apiReqId`, `apiFingerprint`, dan `apiOperation`; Properties menyimpan fingerprint dan hasil ringkas. Retry identik yang selesai mendapat hasil lama. Timestamp klien yang lebih baru tidak dimundurkan saat pemulihan. Ruang dan kuota Script Properties terbatas; jangan hapus ID sembarangan karena dapat menyebabkan penulisan ganda.

- **Baris ditemukan dengan metadata lengkap dan cocok:** retry identik mencari di bawah lock, menyelesaikan penanda waktu klien, flush, lalu menyimpan dan mengembalikan hasil lama tanpa append ulang.
- **Baris belum ditemukan:** pending tetap ditahan karena tidak dapat membuktikan apakah penulisan tertunda atau parsial; owner memeriksa sheet dan efek samping secara privat sebelum rekonsiliasi manual. Jangan menghapus pending atau memakai ID baru secara otomatis.
- **Metadata parsial, tidak cocok, atau lebih dari satu baris:** retry berhenti dan memerlukan pemeriksaan manual. Periksa kolom, baris bisnis, metadata, dan tab Klien bersama catatan operasi privat; perbaiki hanya setelah memastikan keadaan. Field fingerprint bukan anonimisasi data lemah. Jangan menebak dari kemiripan isi karena dua operasi sah dapat identik.

Sheets dan Properties bukan transaksi atomik; kegagalan sebelum metadata lengkap tetap memerlukan rekonsiliasi manual. Lock hanya melindungi project Coach, bukan project Collector terpisah yang juga dapat mengubah tab Klien.

Uji offline: `node tests/coach-api.test.cjs`. Ini memakai mock, bukan Google Sheets; smoke test pada project sintetis tetap diperlukan. Rujukan: [Apps Script API](https://developers.google.com/apps-script/api/how-tos/execute), [manifest](https://developers.google.com/apps-script/manifest/web-app-api-executable), dan [clasp run](https://github.com/google/clasp/blob/master/docs/run.md).
