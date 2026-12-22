# Profin – aplikasi Android (offline + sinkron)

Aplikasi pencatatan keuangan proyek untuk Android. Semua data disimpan di **database SQLite di HP**,
jadi tetap bisa dipakai walau server mati. Saat server bisa dihubungi, data otomatis disinkronkan
dengan server web Profin (PHP/MySQL).

## Cara build APK (GitHub Actions)

1. Buat repo **private** baru di GitHub, mis. `profin-android`.
2. Unggah **seluruh isi** folder ini (termasuk folder `.github` dan `android-config`).
3. Buka tab **Actions** → workflow **Build APK Profin** berjalan otomatis (± 6–10 menit).
4. Setelah selesai, buka tab **Releases** di repo → unduh `Profin-1.0.N.apk` dari HP → pasang.

Setiap kali ada perubahan yang di-push, APK baru dibuat dengan nomor versi lebih tinggi.
APK selalu ditandatangani dengan kunci yang sama (`android-config/profin-release.jks`),
jadi **update bisa dipasang di atas versi lama tanpa kehilangan data di HP**.
Jangan hapus/ganti file kunci itu, dan biarkan repo tetap **private**.

## Pemakaian

- Login dengan alamat server (mis. `https://omniapp.my.id/profin`), username & password yang sama dengan versi web.
- **Saldo** – daftar proyek dan saldonya. Ketuk proyek untuk melihat transaksinya.
- **＋** – transaksi baru, lengkap dengan foto nota (kamera) atau file PDF.
- **Proyek** – buat proyek baru (hanya terlihat oleh Anda dan admin).
- **Sinkron** – status, data yang gagal, unduh lampiran, backup penuh (admin), ganti alamat server.

Tanda pada transaksi/proyek: ● kuning = belum terkirim ke server, ⚠ merah = ditolak server (lihat alasannya di menu Sinkron).

## Cara kerja sinkronisasi

| Kejadian | Yang terjadi |
|---|---|
| Tidak ada internet / server mati | Input tetap tersimpan di HP, dikirim otomatis nanti |
| Dua orang mengubah data yang sama | Perubahan **terakhir** yang dipakai |
| Data diubah/dihapus lewat web | Ikut berubah/terhapus di HP saat sinkron |
| Admin memberi / mencabut akses proyek | Proyek muncul / hilang dari HP |
| **Server baru atau dipulihkan dari backup** (mis. setelah ransomware) | HP mendeteksi otomatis, lalu **mengirim ulang data yang hanya ada di HP** sehingga server pulih |

Sinkron berjalan otomatis saat aplikasi dibuka, setelah menyimpan data, saat internet kembali, dan tiap 3 menit.

## Pemulihan server dari HP (bencana)

1. Bangun server baru (pakai `install_profin.sh`), buat akun admin dengan **username yang sama**.
2. Bila punya file backup `.sql.gz` (menu Sinkron → *Unduh backup penuh*), pulihkan dulu lewat web: Tools › Backup & Restore.
3. Di aplikasi: menu **Sinkron** → ubah alamat server bila berubah → login ulang.
4. Aplikasi mengirim semua data yang ada di HP ke server. Lakukan dari HP **admin** lebih dulu
   (admin memegang semua proyek), baru HP user lain.

## Struktur

- `src/` – kode aplikasi (JavaScript): `db.js` (SQLite), `sinkron.js` (mesin sinkron), `hal-*.js` (halaman)
- `www/` – halaman HTML & CSS (hasil build `app.js` dibuat otomatis)
- `scripts/siapkan-android.mjs` – menyesuaikan proyek Android saat build (ikon, izin, tanda tangan, versi)
- `android-config/` – ikon, layar pembuka, kunci tanda tangan APK
- Server: `api.php` + `sinkron_lib.php` di aplikasi web Profin

Uji di komputer (tanpa HP): `npm install && npm run build`, lalu buka folder `www` dengan server statis
(mis. `npx http-server www`). Di browser, database memakai sql.js.
