# Fixture test

Dibaca oleh `rust/tests/core.rs`. Setiap file diberi label **ASLI** (sampel yang
benar-benar ditangkap dari perangkat/sumber primer) atau **SINTETIS** (dibuat
sendiri / ilustrasi vendor). Jangan menaikkan label SINTETIS menjadi ASLI tanpa
sampel nyata dari HP Sir.

## `notif/*.json` (M4b)

Satu file = satu notifikasi. Field: `package`, `judul`, `teks`, `waktu_notif`,
`tanggal_usulan`, dan `harap` (`arah`, `nominal`, `akun`, atau `ditolak: true`).
`keterangan`, `sifat`, dan `sumber` hanya dokumentasi.

| File | Sifat | Harapan |
|---|---|---|
| `jago_masuk_asli.json` | **ASLI** (Jago, title kosong, bahasa Inggris) | masuk, 126000, akun Jago |
| `teks_tanpa_nominal.json` | SINTETIS | arah NULL, nominal NULL, teks mentah utuh |
| `bayar_sisa.json` | SINTETIS | keluar, 45000 (bukan 328000 sesudah "sisa") |
| `blu_sintetis.json` | **SINTETIS** (ilustrasi vendor) | keluar, 45000, akun blu |
| `gopay_topup_sintetis.json` | **SINTETIS** (contoh komunitas) | masuk, 10000, akun GoPay |
| `gojek_sintetis.json` | SINTETIS | keluar, 25000, akun NULL |
| `package_asing.json` | SINTETIS | ditolak, 0 baris |

Notifikasi yang sama dua kali dalam 10 menit (dedupe) diuji dari
`jago_masuk_asli.json` dengan `waktu_notif` digeser 5 menit.

## `ubs.html`, `pantauemas.json` (M5)

Arsip halaman harga UBS Lifestyle dan potongan JSON pantauemas; lihat
`docs/riset/riset-harga-ubs-dan-notifikasi.md`.

## Backlog

Rules regex per-app untuk blu/GoPay belum dikunci: menunggu screenshot
notifikasi asli (spec §6). Parser saat ini generik untuk semua app.
