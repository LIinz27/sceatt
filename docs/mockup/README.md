# Mockup v2 — aplikasi Keuangan (tema Doctor Doom, 5 layar)

Tema Doctor Doom (MCU): `--bg #0E1211`, `--surface #181F1D`, `--text #E9EDE6`, `--muted #9CA9A2`, `--border #5F6E66`, `--primary #D8AE4E` (emas), `--cloak #5FAE7F` (masuk/naik), `--danger #FF7C6B` (keluar/turun); radius 2/4 px, 1 shadow, judul serif sistem, 13 ikon Lucide inline `currentColor`.

## Buka
- Buka `mockup.html` di browser (`file://`), tanpa server/CDN. Semua state in-memory; refresh mereset data.
- Rute: `#/beranda`, `#/dompet`, `#/dompet/baru/masuk|keluar`, `#/dompet/:id`, `#/emas`, `#/emas/baru`, `#/notifikasi`, `#/pengaturan`.
- State (query sebelum hash): `?state=kosong|izin-belum|harga-gagal|notif-kosong|konfirmasi`, mis. `mockup.html?state=harga-gagal#/emas`.

## File
- `mockup.html` — satu file 66.444 byte (≤71 KB), semua CSS/JS/ikon inline.
- Layar 360×640 & 412×915: `01-beranda-360.png` `01-beranda-412.png`, `02-dompet-*`, `03-emas-*`, `04-notifikasi-*`, `05-pengaturan-*` (10 file).
- State 360×640: `06-beranda-kosong-360.png`, `07-emas-harga-gagal-360.png`, `08-notifikasi-izin-belum-360.png`, `09-notifikasi-kosong-360.png`, `10-notifikasi-konfirmasi-360.png`, `11-dompet-form-360.png`, `12-emas-form-360.png`, `13-dompet-edit-360.png`.

## Angka (Chromium headless, 18 tangkapan)
- 0 console.error, 0 request non-file, 0 overflow horizontal (360 & 412), 0 kontrol <44 px (min 44×44), 0 pasangan teks <4,5:1.
- Kontras: 11 pasangan warna, 592 elemen teks, minimum **6,27:1** (cloak/surface); text/bg 15,92; text/surface 14,15; muted/surface 6,87; surface/primary 8,05; surface/danger 6,66; primary/bg 9,06; border/surface 3,12 (non-teks ≥3).
- Font 15/18/22/27 px; radius 0/2/4 px; 1 box-shadow; tinggi kontrol 44/48/56/64/72 px; `sloplint mockup.html --scope app` → 0 FAIL / 0 REFLEX / 0 WARN (tier teks).
- 18 PNG, 28.259–80.384 byte (tiap PNG >5 KB); 42 uji interaksi (filter, tambah/ubah, validasi, emas, notif, ekspor, fokus) lulus, 0 error.

## Belum ada di mockup
- NotificationListenerService & izin sistem nyata; teks notif Jago dari sampel publik flowbell, teks GoPay/blu contoh (format final menunggu sampel HP Sir).
- Pengambilan harga UBS nyata (mockup memakai 18 Des 2026: beli Rp2.293.800 / buyback Rp2.155.000); file CSV nyata; edit/hapus emas; bulan sebelum Nov 2026.
- Uji di HP Android (keyboard, safe-area notch) belum dilakukan; render headless memakai locale id-ID (tanggal 18/12/2026).
