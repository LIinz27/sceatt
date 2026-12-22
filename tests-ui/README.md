# Uji UI headless (M3a–M3c)

Uji HTML/CSS/JS `android/assets/` di Chromium headless (Playwright), `window.NativeBridge` di-mock.

```bash
export PATH=$HOME/.nvm/versions/node/v24.22.3/bin:$PATH
NODE_PATH=$HOME/.npm/_npx/d537ee5ee2a13f03/node_modules node tests-ui/test-ui.js android/assets
```

- `test-ui.js` — 1020 assert: Beranda (tanpa header "Keuangan" di appbar — hanya ikon lonceng + pengaturan, total, 4 saldo akun, ringkasan emas dengan/tanpa harga, bulan ini, banner notif 0 vs >0, kosong, loading, error), Dompet (daftar, menu fitur varian A: 6 kartu 2 kolom + angka dari 5 sumber bridge, fallback "-", payload per sumber, anggaran lewat/neto negatif, tap kartu → route; filter bulan/akun, form masuk/keluar + validasi, edit, hapus berkonfirmasi, error), Nominal (diterima: tanpa pemisah/titik/koma desimal/Rp + half up; ditolak: kosong, abc, negatif, 5.05.0, 5,000,000, 5,123, 5.000,; format hidup saat mengetik: titik ribuan otomatis, backspace, sisip di tengah, tempel; form emas ikut aturan yang sama), Emas (harga UBS, total, form mode total/per gram, bug modal 2 g Rp5.050.000 — nominal bertitik dibaca dari input emas, bukan form transaksi → modal 5.050.000/2.525.000 per gram dan total RUGI, baris → form ubah terisi → simpan dengan id, hapus dengan konfirmasi, Perbarui → `hargaEmas {paksa:true}`, harga gagal → pakai harga terakhir, kosong, error), Notifikasi (izin-belum, daftar usulan, catat → `transaksiSimpan {usul_id}`, abaikan, tab status, kosong), Pengaturan (izin, perbarui harga, ekspor CSV sukses/error, tanpa `pathExportCsv` atau path `null` → error jelas tanpa memanggil `exportCsv`, backup: daftar dimuat saat halaman dibuka, buat, pulihkan/hapus dengan dialog konfirmasi, tanpa `pathBackupDir` → error jelas, backup otomatis sekali saat app dibuka bila yang terakhir > 24 jam), Anggaran (daftar status bulan ini: persen + terpakai/batas/sisa, bar progres 85% peringatan / 125% lewat / 50% aman / batas 0 → persen `—`, bar dibatasi 100%; baris bulan khusus menimpa baris umum; kartu ringkas Beranda tampil/sembunyi; form tambah → `anggaranSimpan` tanpa id, edit terisi → kirim id, validasi kategori/batas, hapus dengan dialog konfirmasi; error list; layout 360×640), router hash, dan audit layout di 360×640 & 412×915 untuk tiap layar (overflow horizontal 0, target sentuh ≥44 px, font 15/18/22/27 saja, radius ≤3, shadow ≤1, kontras teks ≥4,5:1, 0 `console.error`).
- `shot.js` — tangkapan layar Beranda (data / kosong / tanpa harga) di dua viewport: `node tests-ui/shot.js android/assets shot/`.

Skrip memakai headless shell yang ada di `~/.cache/ms-playwright` (versi Playwright dan cache browser tidak selalu cocok).

Mock bridge M3c (`MOCK_M3C`) hidup di halaman: isinya hanya boleh memakai argumen `sk`, bukan variabel modul Node (`HARGA`, `AKUN`, …) — variabel modul tidak ada di konteks halaman.
