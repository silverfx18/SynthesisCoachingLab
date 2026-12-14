# Coach Console: API tulis melalui clasp

Jalur ini memakai akun owner pada komputer owner; web app tetap **Only myself** dan `assertCoach_` tetap berlaku. Jangan kirim data klien ke layanan luar, terminal bersama, log, repo, atau contoh berikut. Tidak ada deploy atau penulisan ke Data Hub yang dilakukan oleh PR ini.

## Setup sekali oleh owner

1. **Klik owner:** buat atau pilih Google Cloud project **standard**; aktifkan Apps Script API di project tersebut. Konfigurasi OAuth consent screen dan tambahkan akun owner sebagai test user bila aplikasi masih berstatus Testing. Buat OAuth client tipe Desktop dan simpan JSON client secret di lokasi privat di luar repo. Di Apps Script Project Settings, hubungkan project yang sama menggunakan **project number**. Mengganti project dapat memerlukan otorisasi ulang dan memengaruhi konfigurasi existing; periksa sebelum mengubah.
2. **Klik owner:** periksa manifest `appsscript.json` yang ada di project Apps Script. Manifest tidak ada di repo ini, sehingga jangan menggantinya dengan manifest baru yang dapat menghapus konfigurasi deployment lain. Pertahankan `webapp` dan semua scope yang sudah ada; tambahkan `executionApi: { "access": "MYSELF" }` bila didukung project. Pastikan scope spreadsheet penuh `https://www.googleapis.com/auth/spreadsheets` dan scope identitas `https://www.googleapis.com/auth/userinfo.email` tercantum bersama scope lain yang dibutuhkan script. Pastikan web app tetap Execute as Me / Only myself. Periksa semua scope di Project Settings sebelum menyimpan.
3. **Klik owner setelah ada persetujuan deploy:** setelah perubahan PR sudah masuk dan owner menyetujui push live, perbarui source Apps Script lalu buat deployment terpisah bertipe **API executable** dengan akses hanya owner. Jangan mengubah deployment web app. Catat deployment ID. Perubahan source dan deployment tidak termasuk pekerjaan PR ini.
4. Di direktori lokal privat yang berisi source yang disetujui, buat `.clasp.json` berisi `scriptId` project Coach Console dan `projectId` dari Cloud project yang sama. Jangan commit file konfigurasi privat atau credentials. Instal `@google/clasp` dan jalankan:

   ```powershell
   clasp login --user silver --use-project-scopes --include-clasp-scopes --creds C:\private\client_secret.json
   ```

   Login dengan akun owner dan setujui scope yang ditampilkan. `--use-project-scopes` membaca manifest lokal; pastikan salinannya cocok dengan manifest project yang sudah diperiksa, tanpa meng-overwrite setting project. Token OAuth disimpan lokal oleh clasp, bukan di repo atau memory; lindungi profil OS dan file credentials. Gunakan clasp versi yang mendukung opsi di atas (`clasp login --help`).
5. **Klik owner bila diperlukan:** aktifkan akses Apps Script API di Apps Script user settings. Ini berbeda dari mengaktifkan API di Cloud project.

Rujukan: [panduan Apps Script API](https://developers.google.com/apps-script/api/how-tos/execute), [panduan clasp run](https://github.com/google/clasp/blob/master/docs/run.md).

## Kontrak

Semua fungsi menerima satu objek. `reqId` wajib unik global, 8–24 karakter, diawali huruf kecil dan sisanya huruf kecil atau angka. `clientId` memakai format valid Console. `payload` sama seperti argumen kedua fungsi GUI: `apiSaveTracker` → `saveTracker`, `apiSaveAntropometri` → `saveMeasurement`, `apiSaveReport` → `saveReport`, `apiSaveSesi` → `saveSession`. Gunakan reqId baru untuk setiap operasi, simpan reqId dan payload secara aman untuk retry, dan ulangi payload dengan urutan properti sama. ID yang sama untuk operasi atau payload lain ditolak. Tracker mengembalikan `{ok:true}`; gunakan pembacaan terpisah untuk hasil.

Contoh sintetis di PowerShell (gunakan quoting sesuai versi shell dan clasp):

```powershell
clasp run apiSaveTracker --params '[{"reqId":"request01a","clientId":"6281234567890","payload":{"jenis":"periode","status":"aktif","tanggal":"2026-01-01"}}]' --user silver
clasp run apiGetTracker --params '[{"clientId":"6281234567890"}]' --user silver
```

`--params` adalah array argumen fungsi: array di atas berisi satu objek. Contoh ini hanya untuk spreadsheet uji sintetis yang terpisah, bukan Data Hub produksi. `clasp run` umumnya memakai dev mode; untuk versi executable yang dideploy gunakan `--nondev` dan jika perlu `--deployment-id ID` sesuai bantuan versi clasp. Jangan jalankan dengan data asli sebelum setup dan persetujuan owner.

## Retry dan batasan

Satu script lock melindungi pemeriksaan ID, fungsi tulis, flush, dan pencatatan hasil ringkas di Script Properties. ID yang selesai mengembalikan hasil lama; tidak ada penghapusan otomatis. Kapasitas dan kuota Script Properties terbatas: jika habis, permintaan baru gagal sebelum mulai menulis; rencanakan arsip dan kebijakan retensi sebelum penggunaan besar. Penghapusan ID memungkinkan duplikasi dan tidak boleh dilakukan tanpa rekonsiliasi.

Sheets dan Properties bukan transaksi atomik. Sebelum memulai tulis, ID ditandai pending; jika validasi gagal atau terjadi gangguan sebelum hasil selesai dicatat, retry dengan ID tersebut ditolak sebagai hasil belum pasti. Owner harus memeriksa spreadsheet secara privat, menentukan apakah operasi terjadi atau sebagian terjadi, memperbaiki efek parsial, lalu menangani ID secara manual; jangan otomatis menghapus pending atau mengirim ID baru. Ini mencegah retry menulis dua kali, tetapi tidak menjamin hasil lama tersedia setelah gangguan. Catatan hanya berisi fingerprint permintaan dan hasil ringkas, bukan payload; fingerprint bukan anonimisasi data lemah.

Jalankan uji offline sintetis dengan `node tests/coach-api.test.cjs`. Uji memakai mock dan tidak membuktikan deployment, izin OAuth, atau perilaku Google Sheets nyata.
