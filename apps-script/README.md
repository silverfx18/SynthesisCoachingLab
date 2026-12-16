# Synthesis Data Hub: Panduan Deploy

Semua assessment klien (Intake, MCTQ, PSQI, Stress-Tidur) dan catatan sesi coach disimpan di **satu spreadsheet**, dengan kunci **nomor WhatsApp klien** (format `62xxx`).

```
Halaman klien (GitHub Pages, publik)          Coach Console (hanya akun kamu)
intake / mctq / psqi / stress-tidur           Daftar klien · Ringkasan · Form Sesi · Report
        │  hanya MENULIS                               │  baca & tulis (login Google)
        ▼                                              ▼
  COLLECTOR (Apps Script, akses Anyone) ──►  "Synthesis Data Hub"  ◄── COACH (Apps Script, akses Only myself)
                                             tab: Klien · Intake · MCTQ · PSQI · StressTidur · Sesi
```

| Folder | Isi | Akses deploy |
|---|---|---|
| `collector/Code.gs` | Menerima kiriman dari halaman klien. **Tidak punya jalur baca.** | Execute as **Me**, Who has access **Anyone** |
| `coach/Code.gs` + `coach/Index.html` | Coach Console: ringkasan klien, form sesi, report | Execute as **Me**, Who has access **Only myself** |

---

## Langkah 1: Buat spreadsheet + Collector

1. Buka [sheets.new](https://sheets.new), beri nama **Synthesis Data Hub**. Tab-tabnya tidak perlu dibuat, nanti terbentuk otomatis.
2. Di spreadsheet itu: **Extensions → Apps Script**.
3. Hapus isi `Code.gs`, lalu tempel seluruh isi `apps-script/collector/Code.gs`. Simpan.
4. **Deploy → New deployment**:
   - Type: **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Klik **Deploy**, izinkan akses (Authorize), lalu **salin URL Web app** (berakhiran `/exec`).
6. Buka `shared.js` di repo ini, isi URL tadi:
   ```js
   const HUB_URL = "https://script.google.com/macros/s/XXXX/exec";
   ```

> Setiap kali `Code.gs` Collector diubah: **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**. Dengan cara ini URL-nya tetap sama.

## Langkah 2: Buat Coach Console

1. Buka [script.new](https://script.new) untuk membuat project baru yang **terpisah**. Beri nama **Synthesis Coach Console**.
2. Tempel isi `apps-script/coach/Code.gs` ke `Code.gs`.
3. **+ (Add file) → HTML**, beri nama **`Index`** (tanpa `.html`), lalu tempel isi `apps-script/coach/Index.html`.
4. **Project Settings (ikon ⚙️) → Script Properties → Add**:
   - `SHEET_ID` = ID spreadsheet Synthesis Data Hub, yaitu bagian URL di antara `/d/` dan `/edit`
   - `ALLOWED_EMAILS` (opsional) = email lain yang boleh membuka console, pisahkan dengan koma
5. **Deploy → New deployment → Web app**:
   - Execute as: **Me**
   - Who has access: **Only myself**
6. Simpan URL console ini untuk kamu sendiri (bookmark). **Jangan dibagikan dan jangan ditaruh di repo.**
7. Edit konstanta `REFERRAL_CONTACTS` di `Index.html` dengan kontak rujukan kamu (psikolog, psikiater, dokter).

## Langkah 3: Tes

1. Buka `intake.html?wa=08xxxxxxxxxx&nama=Tes` (pakai nomor kamu sendiri), isi sampai selesai. Harus muncul **"Tersimpan ✓"**.
2. Cek spreadsheet: tab **Klien** dan **Intake** harus berisi 1 baris.
3. Buka URL Coach Console → klien "Tes" muncul → coba Form Sesi → **Simpan Sesi** → cek tab **Sesi**.
4. Setelah semua jalan, merge branch ke `main` supaya halaman live ikut berubah.

---

## Update kode (setiap ada perubahan di repo)

Kode Apps Script **tidak** ikut ter-update otomatis dari GitHub. Setiap kali `Code.gs` atau `Index.html` berubah:

1. Buka project Apps Script-nya → tempel ulang isi file yang berubah → Save.
2. **Deploy → Manage deployments → ✏️ (Edit) → Version: New version → Deploy.**
   URL tetap sama, jadi `shared.js` tidak perlu diubah.

> Update terakhir (re-assessment + Claude + data klien) mengubah **kedua** project: Collector (`collector/Code.gs`) dan Coach Console (`coach/Code.gs` + `coach/Index.html`). Kolom baru di tab Klien ditambahkan otomatis.

## Cara pakai fitur

**Link personal klien**: di Console, buka klien → **🔗 Link untuk klien**. Tersedia link Assessment awal, Re-assessment tengah (`?mode=tengah`), Re-assessment akhir (`?mode=akhir`), MCTQ, PSQI, dan Stress-Tidur, dengan nama & WA sudah terisi. Alamat website diatur di konstanta `PUBLIC_BASE_URL` di `coach/Index.html`. Cek sudah sesuai alamat GitHub Pages kamu.

**Before–After**: tab **Before–After** membandingkan intake awal dengan setiap re-assessment, semua skor PSQI/Stres/MCTQ dari waktu ke waktu, pengukuran coach sesi pertama vs terakhir, dan refleksi klien. Setelah re-assessment, minta klien mengisi ulang 3 tool tidur & stres supaya skornya ikut terbanding.

**Analisis dengan Claude**
1. Klik **🤖 Salin untuk Claude**. Prompt berisi semua data klien **tanpa nama lengkap, WA, email, tanggal lahir, dan domisili** (cukup inisial, usia, JK).
2. Paste ke Claude (disarankan di satu Project khusus coaching), lalu salin jawabannya.
3. Di tab Ringkasan → **Tempel hasil analisis Claude** → baca & koreksi dulu → **Simpan Analisis**. Hasil tampil di Ringkasan & Report, tersimpan di tab `AnalisisAI`.
4. Klien yang punya data baru sejak terakhir disalin (intake, skor, sesi, re-assessment) diberi tanda **🤖 belum dianalisis** di daftar klien dan di flag.

> Data kesehatan tetap terkirim ke Claude saat kamu paste. Gunakan akun Claude milikmu sendiri dan pastikan ini sesuai dengan persetujuan yang diberikan klien.

**Antropometri (tiap sesi)**: tab **Antropometri** di Console. Isi pengukuran tiap sesi (BB, lingkar, leher, kanan/kiri, BIA, massa otot, visceral, BMR alat, tensi, grip). Otomatis dihitung BMI, rasio pinggang–panggul/tinggi, BF Navy, BF RFM, BMR, dan BB maksimal. Riwayat tampil per tanggal (seperti sheet lama) + Δ + grafik tren. Data lama bisa diisi manual dengan mengubah tanggal ukur; salah input bisa dihapus. Tersimpan di tab `Antropometri`.

**Target & Rekomendasi (tab Antropometri, paling atas)**: dihitung dari pengukuran terakhir (atau data intake kalau belum diukur).
- **Target tubuh**: BB ideal (BMI Asia 18,5–22,9), BB dengan BF target coach, lingkar pinggang maks. (Asia & ½ tinggi badan), rasio pinggang–panggul/tinggi, body fat, visceral fat. Lengkap dengan selisih ke target.
- **Vital**: tensi, detak jantung istirahat, dan **hand grip per usia & jenis kelamin**. Hand grip memakai persentil pan-Asia dari Grgic dkk. 2026 (doi:10.1002/jcsm.70216). Di bawah P20 dianggap di bawah rata-rata.
- **Kalkulator protein & air minum**: basis berat dan g/kg atau ml/kg bisa diatur, tidak disimpan. Tombol **Salin ringkasan target** untuk ditempel ke catatan/report.

**Alur rekaman sesi → AI → Console**
1. Rekam sesi (pakai urutan pertanyaan Form Sesi sebagai panduan), lalu buat transkripnya.
2. Form Sesi → **📋 Salin template untuk AI** → tempel ke Claude → tempel transkrip di pesan berikutnya.
3. Salin jawaban Claude (JSON) → **📥 Tempel hasil AI** → lihat pratinjau:
   - ✅ kolom kosong diisi
   - ⚠️ kolom yang sudah kamu isi **tidak ditimpa**; pilih sendiri per kolom
   - ❌ jawaban di luar pilihan masuk ke catatan bagiannya dengan label [AI]
4. Cek, lalu **Simpan Sesi**.
5. Report Klien → **📋 Salin prompt draf (AI)** → tempel ke Claude + transkrip → **📥 Tempel draf AI** → edit → **Simpan versi** → Cetak.
   - Gaya bahasa draf diatur di konstanta `RK_STYLE` (`coach/Index.html`).

> Template & prompt tidak memuat nama, WA, email, tanggal lahir, atau domisili. Tapi **transkrip** yang kamu tempel sendiri bisa berisi nama dan cerita pribadi klien, jadi pakai akun Claude milikmu sendiri dan pastikan sesuai persetujuan klien.

**Report Klien (laporan setelah sesi)**: tab **Report Klien**. Strukturnya mengikuti laporan coach: Antropometri (otomatis dari pengukuran yang dipilih + catatan) → Kendala Client (rutinitas, tidur, stres, aktivitas, nutrisi, gut) → Analisa Permasalahan (core problem, goals, saran, langkah praktis) → Suplementasi → opsional → penutup + tanda tangan. Tombol ＋ di kotak Tidur/Stres menyisipkan ringkasan skor MCTQ/PSQI/Stres. Setiap simpan = versi baru (tab `ReportKlien`). **Cetak / PDF**: header "[RAHASIA]" dan footer "BUKAN REKOMENDASI MEDIS" di tiap halaman; flag internal, SCOFF/PHQ-2, dan catatan MI tidak ikut. Tanda tangan default diatur di `COACH_SIGN` (`coach/Index.html`). Tab **Report Internal** tetap untuk catatan coach.

**Flag otomatis berbasis aturan** (dihitung di Console, juga untuk data lama, sumber "Aturan"):
- **GERD + PPI rutin**: refluks/GERD dan rutin minum obat lambung (opsi intake atau nama obat omeprazole, lansoprazole, dll.). Kalau PPI rutin tanpa keluhan refluks tetap muncul sebagai pengingat.
- **Vitamin D di atas batas atas**:
  - dosis suplemen > 4.000 IU/hari (batas atas IOM 2011 untuk usia ≥ 9 th, Ross dkk., doi:10.1210/jc.2010-2704). Dosis mingguan dibagi 7, mcg × 40.
  - atau kadar 25(OH)D > 50 ng/mL (125 nmol/L).
  - Dibaca dari teks obat intake, catatan sesi, catatan pengukuran, dan catatan klien.
- **PAR-Q+ tidak konsisten**: jawaban "Tidak" yang bertentangan dengan riwayat penyakit, tensi tercatat ≥ 140/90, keluhan pusing saat berdiri, obat resep penyakit kronis, atau cedera/nyeri sendi.

**Batas body fat**: `BF_TARGET` (20% pria / 28% wanita, target coach) dan `BF_OBESITAS` (25% / 35%, definisi obesitas yang lazim di penelitian) di `coach/Index.html`. Referensi jurnal tampil di bawah tabel Antropometri.

**Jam & tanggal di sheet**: Collector dan Coach menyimpan jam ("21:25") dan tanggal ("1988-03-02") sebagai teks. Data lama yang sudah diubah Sheets jadi nilai waktu (tanggal 30-12-1899) dibaca ulang dari tampilan sel, jadi Console dan prompt AI menampilkan "21:25", bukan tanggal 1899.

**Hasil untuk pengisi**: semua orang (klien & publik) melihat **gambaran umum** tanpa angka mentah dan saran spesifik.
- MCTQ: chronotype + deskripsi, posisi di spektrum, status social jet lag.
- PSQI: kategori + arti umum + area yang paling berpengaruh.
- Stress-Tidur: judul + narasi, kategori stres/tidur, nama area kendala.

Hasil lengkap hanya dengan `?hasil=1`. Isi `COACH_WA` di `shared.js` untuk menampilkan tombol "Ngobrol dengan Coach" di halaman publik.

**Hasil Lengkap Tools**: kartu di tab Ringkasan Console berisi hasil versi coach dari MCTQ (jam ideal tidur/fokus/olahraga, SJL), PSQI (7 komponen + rekomendasi), dan Stress-Tidur (skor, peta 3×3, kendala). Teksnya salinan dari halaman tool. Kalau teks di tool diubah, ubah juga konstanta `CHRONO`, `SJL_TXT`, `psqiTxt` di `coach/Index.html`.

**Stres: dua versi dalam satu halaman (`stress-tidur.html`)**
- `stress-tidur.html?versi=stres`: **PSS-10 saja** (10 soal). Dipakai di jalur utama (hub, link personal klien, halaman selesai intake). Kualitas tidur diambil dari PSQI, jadi tidak ada soal tidur yang dobel.
- `stress-tidur.html` (tanpa parameter): **versi gabungan** stres + tidur + peta 9 kotak. Dipakai sebagai Quick Tools.
- Keduanya tersimpan di tab `StressTidur` dengan kolom `versi`. Skor stres selalu sebanding.
- Di Console, kalau klien punya PSQI dan Stres, muncul **Kombinasi Stres × Tidur (PSQI)**: peta 3×3 dengan sumbu tidur dari kategori PSQI.

**Quick Tools (`quick.html`)**: Cek Stres & Tidur (versi gabungan) dan Chronotype (MCTQ). Untuk dibagikan langsung, misalnya saat corporate training. Di hub hanya ada tautan kecil di pojok kanan bawah footer. Tambahkan `?event=nama-acara` di link (misalnya `quick.html?event=Training BCA`) supaya setiap jawaban mendapat kolom `event` di sheet. Nilainya diingat selama tab terbuka, jadi tetap ikut walau peserta pindah ke tool lain.

**Kategori stres (PSS-10)**: 0–13 Rendah, 14–26 Sedang, 27–40 Tinggi. Ini pembagian yang lazim dipakai di penelitian; skala asli Cohen dkk. 1983 tidak menetapkan cutoff. Pengisian lama yang tersimpan dengan batas lama otomatis dihitung ulang di Console (kategori lama ditandai "tersimpan: …").

**Data Klien**: kalau klien belum mengisi intake atau datanya salah, lengkapi di kartu **Data Klien** (tab Ringkasan). Isian coach dipakai di seluruh Console & prompt Claude; jawaban asli klien tetap tersimpan.

## Checklist keamanan

- [ ] **Cek 2 Apps Script lama** (URL-nya dulu ada di `mctq.html` & `stress-tidur.html`). Kalau di dalamnya ada fungsi `doGet` yang mengembalikan isi sheet, data klien bisa dibaca siapa saja yang tahu URL-nya. Hapus fungsi itu atau **Archive** deployment lamanya setelah hub baru jalan.
- [ ] Collector **tidak boleh** diberi `doGet` atau fungsi yang mengembalikan data.
- [ ] Coach Console harus **Only myself**. Jangan diganti ke Anyone.
- [ ] Spreadsheet Synthesis Data Hub **jangan di-share** "Anyone with the link".
- [ ] Permintaan hapus data dari klien: hapus barisnya di semua tab (filter kolom `clientId`).

## Yang dilindungi & yang tidak

- ✅ Orang luar **tidak bisa membaca** data lewat URL Collector.
- ✅ Isian yang berbentuk rumus (`=IMAGE(...)`, `=HYPERLINK(...)`) disimpan sebagai teks biasa, tidak dijalankan.
- ✅ Coach Console butuh login Google akun kamu, plus ada cek email kedua di `assertCoach_()`.
- ⚠️ URL Collector publik, jadi orang iseng **bisa mengirim data palsu**, termasuk memakai nomor WA orang lain. Datanya tidak bocor, tapi bisa kotor. Verifikasi identitas klien saat sesi pertama.
- ⚠️ Data lama di 2 spreadsheet Apps Script sebelumnya **tidak dipindahkan otomatis**.
