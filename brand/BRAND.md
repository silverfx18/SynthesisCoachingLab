# Brand identity: Synthesis Coaching Lab

Disahkan owner (Felix) pada 2026-12-09. Token ada di `brand/tokens.css`. Salinan untuk AI dan dokumen ada di folder AI Drive (`brand.md`).

## Identitas
- **Logo:** `Logo.png` (S teal dengan "synthesis. coaching lab"). Tanda S saja: `assets/` atau Logo2.png. Jangan mengubah warna, meregang, atau memberi bayangan. Ruang kosong minimal selebar tinggi huruf "s" di sekeliling logo.
- **Font:** Montserrat saja (400 sampai 900). Tidak ada font lain. Wordmark: "synthesis." tebal, "coaching lab" ringan.
- **Nada:** hangat, tenang, tidak menghakimi. Pendampingan gaya hidup, bukan layanan medis.

## 4 warna utama
| Warna | Kode | Peran |
|---|---|---|
| Dark | `#0e181d` | teks, kop gelap |
| Cream | `#faf3ea` | latar halaman, panel hangat |
| Teal | `#2F9794` | warna logo, aksen, garis, ikon |
| White | `#FFFFFF` | kertas, kartu |

## Warna sekunder
`teal-btn #247a77` tombol; `teal-dark #1e6b69` tautan dan teks teal kecil; `teal-light #3db8b4` fokus di latar gelap; `teal-tint #f1faf9` header tabel; `cream-2 #e7e2da` pembatas; `border-input #8f877c` tepi input; `muted #6b7d7c` teks besar dan teks di latar gelap; `muted-text #566968` teks kecil di latar terang.

## Status (4 level, label netral)
| Level | Fill | Latar | Teks | Ikon | Label |
|---|---|---|---|---|---|
| Stabil | `#2F9794` | `#f1faf9` | `#1e6b69` | centang dalam lingkaran | Stabil, pertahankan |
| Perlu dijaga | `#e0a526` | `#fdf6e3` | `#8a5a00` | setengah lingkaran | Ada yang bisa dirapikan |
| Perlu perhatian | `#c4622d` | `#fbeee6` | `#9a4515` | sasaran (lingkaran bertingkat) | Layak jadi fokus sesi |
| Prioritas | `#9e3a32` | `#fbecea` | `#8e2f27` | bendera | Prioritas dibahas bersama coach |

Alasan: hijau dan merah sulit dibedakan pembaca buta warna, dan merah terang terasa seperti diagnosis. Warna tidak pernah berdiri sendiri: selalu ada ikon dan label.

Ikon (disahkan owner 2026-12-09): centang, setengah lingkaran, sasaran, bendera. Bentuknya berbeda-beda supaya level tetap terbaca tanpa warna dan di cetakan hitam-putih. Tidak memakai bentuk bernada alarm (segitiga peringatan, silang, tanda seru) dan tidak memakai emoji (✅ ⚠️ ❌ 🔴 🟡 🟢) untuk status. SVG-nya ada di `shared.js` (`STATUS_ICON`, `SCL.statusIcon`) dan salinannya di Coach Console (`SCL_ICON`). Ikon di samping teks memakai `aria-hidden="true"`; ikon yang berdiri sendiri memakai `role="img"` dan `aria-label` yang menyebut level, bukan warna.

## Chronotype (bukan status)
Bear `#7a5a43` (cokelat, selaras ilustrasi), Lion `#c9962b` (emas; teks besar pakai `#a97a1a`), Wolf `#3a3a6e`. Tampilkan sebagai kartu dengan ilustrasi hewan, jangan sebagai pil status. Spektrum: emas ke cokelat ke navy.

## Petunjuk untuk desainer
1. Pakai token di `brand/tokens.css`. Jangan menulis kode hex baru di halaman. Butuh warna baru? Usulkan ke owner dulu, jangan menambahkan sendiri.
2. **Kontras (WCAG AA 4,5:1 teks kecil, 3:1 teks besar 18 px atau 14 px tebal dan elemen UI):**
   - Teks utama `#0e181d` di atas putih atau krem.
   - Putih di atas `#2F9794` hanya 3,5:1: jangan dipakai untuk teks kecil. Pakai `#247a77` untuk latar putih-di-atas, atau teks `#0e181d` di atas `#2F9794` (5,1:1).
   - Teal `#2F9794` di atas putih untuk garis, ikon, dan teks 24 px ke atas. Teks teal kecil memakai `#1e6b69`.
   - `#6b7d7c` hanya untuk teks besar atau di atas latar gelap; teks kecil di atas terang memakai `#566968`.
   - Warna fill status tidak boleh jadi warna teks kecil; pakai kolom Teks.
3. **Ukuran:** label minimal 12 px, isi minimal 14 px (halaman lama masih ada 9 sampai 10 px; perbaiki saat menyentuh halaman itu).
4. **Komponen:** tombol primer latar `#247a77` teks putih, hover `#1e6b69`, aktif `#0e181d`. Sekunder putih dengan tepi dan teks `#1e6b69`. Tautan `#1e6b69` bergaris bawah. Fokus: outline 2 px `#1e6b69`, offset 2 px (di latar gelap `#3db8b4`). Header tabel `#f1faf9` dengan teks `#1e6b69` tebal. Input: tepi `#8f877c`, fokus `#1e6b69`.
5. **Uji sebelum selesai:** cek kontras setiap pasangan teks dan latar, lihat di lebar ponsel 390 px, dan simulasikan buta warna (deuteranopia). Cek bahwa status tetap terbaca tanpa warna.

## Petunjuk untuk AI yang bekerja di repo ini
1. Baca `brand/BRAND.md` dan `brand/tokens.css` sebelum mengubah tampilan. Aturan di sini mengikat.
2. Jangan menambah warna, font, atau gaya baru di luar token. Jangan mengubah warna logo.
3. Jangan mengubah isi atau ambang klinis di alat assessment (skor, kategori, rujukan ke dokter atau psikolog) tanpa persetujuan owner atau tenaga ahli. Perubahan warna dan tampilan tidak boleh mengubah makna hasil.
4. Kata untuk status memakai label netral di tabel Status. Hindari "Bahaya", "Waspada", "Buruk". Jangan membuat kalimat yang terdengar seperti diagnosis. Layanan ini bukan layanan medis.
5. Jangan menulis data klien, token, atau kunci ke repo. Repo ini publik.
6. Setiap perubahan lewat cabang dan pull request, bukan langsung ke `main` (situs klien di GitHub Pages memakai `main`). Satu perubahan, satu PR, dengan penjelasan singkat yang bisa dibaca owner.
7. Reviewer harus agen lain. Bila ragu, tanya owner, jangan menebak.
