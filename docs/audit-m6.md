---
tags: [audit, keuangan, android, rust]
status: selesai
created: 2026-12-20
judul: "Audit M6 — APK kandidat keuangan vs 11 gerbang angka spec §7"
jenis: audit
project: keuangan
tanggal: 2026-12-20
---

# Audit M6 — APK kandidat vs 11 gerbang angka spec §7

**PUTUSAN: LULUS DENGAN CATATAN** (butir 11 BELUM TERUJI menunggu M7; 0 butir TIDAK LULUS; 6 catatan, semua punya pemilik)

- **Objek audit:** `dist/keuangan-1.0-1.apk` di VM103, dibangun 2026-12-20 03:48 (+08) lewat `scripts/build.sh`.
  - ukuran: **2.597.650 byte** (2,477 MB)
  - sha256: **`109cf8db74afa2920b73d80254eec5d531e29cef20f613f5b8d3d47022c59146`** (cocok dengan file `dist/keuangan-1.0-1.apk.sha256`)
- **Lingkungan kerja:** VM103 `192.168.11.103`, `/home/liinz/projects/aset-android`, `scripts/env.sh` di-source untuk aapt2/apksigner/cargo. Catatan: sandbox worker berjalan di `192.168.11.100`, bukan VM103, jadi semua perintah VM103 dijalankan lewat `ssh liinz@192.168.11.103`. Sumber proyek di kedua mesin identik (sha256 sama, cek 21 file: manifest, Java, scripts, Cargo.toml, rust/src).
- **Sifat:** hanya membaca dan menjalankan test; tidak ada kode/dokumen proyek diubah selain menulis laporan ini.

## Tabel 11 gerbang

| # | Gerbang (spec §7) | Nilai aktual | Status | Bukti |
|---|---|---|---|---|
| 1 | **Bridge:** 10 method amplop JSON valid; ≥ 14 aksi uji tanpa exception | `bridge::METHODS.len() == 10`; 23 panggilan `bridge::call(...)` di tests/core.rs (≥ 14) untuk ke-10 method: ringkasan, akunList, transaksiSimpan, transaksiList, transaksiHapus, emasList, emasSimpan, hargaEmas, notif (terima/list/abaikan), exportCsv; 4 panggilan `call_global(...)` di test JNI; 0 panik | **LULUS** | `cargo test`: `bridge_10_method_amplop_json_valid ... ok`, `bridge_error_code_kontrak ... ok`, `jni_symbol_terekspor_dan_call_lewat_koneksi_global ... ok`; `grep -c 'bridge::call(' rust/tests/core.rs` = 23 |
| 2 | **Validasi:** nominal 0 / negatif / > 999.999.999.999, tanggal salah, kategori kosong, akun_id asing → ditolak | semua kasus ditolak `INVALID_INPUT` / FK | **LULUS** | `nominal_0_ditolak`, `nominal_negatif_ditolak`, `nominal_lebih_maks_ditolak`, `tanggal_salah_ditolak`, `kategori_wajib_dan_maks_60`, `akun_id_asing_ditolak`, `foreign_key_aktif` — semua ok; `bridge_error_code_kontrak` memeriksa `nominal 0` dan `akun_id 99` → `INVALID_INPUT` |
| 3 | **Saldo:** 8 transaksi 2 akun → saldo dihitung; tidak ada kolom `saldo` | `saldo_8_transaksi_2_akun ok`; DDL tanpa kolom saldo (`grep saldo rust/src/db.rs` hanya `saldo_awal` di baris 18/88, tidak ada kolom `saldo`), test `skema_tidak_punya_kolom_saldo_tersimpan ok` | **LULUS** | `grep -n saldo rust/src/db.rs` → 2 baris `saldo_awal` saja; cargo test kedua test ok |
| 4 | **Gram:** `0,5`/`2.5`/`0,001` → 500/2500/1 mg; 4 desimal dibulatkan; 0 ditolak; selisih Rp & % 3 kasus | `gram_tiga_desimal_ke_mg ok` (termasuk `0,1234` → 123, `0` dan `0,0004` ditolak); selisih untung `ringkasan_pakai_buyback_terakhir ok` (22,22 %), rugi `ringkasan_selisih_rugi ok` (−25 %), modal 0 `ringkasan_emas_kosong_persen_none ok` (persen `None` = "—") | **LULUS** | cargo test 4 test di atas ok |
| 5 | **Harga:** fixture UBS & pantauemas, HTTP 500 → fallback, dua-duanya gagal → gagal + harga terakhir, cache < 120 mnt → 0 request, paksa → 1 request | Fixture UBS 19 Des 2026: beli **2.303.400**, buyback **2.162.000** (halaman berlabel `19 December 2026`); fixture pantauemas (diambil 20 Des): nilai sama 2.303.400 / 2.162.000. HTTP 500 → retry 1× (jeda 2 dtk) → fallback pantauemas. Dua-duanya gagal → `status:gagal` + harga terakhir DB; tanpa harga → `harga:null`. Cache: panggilan kedua 119 mnt → **0** request; 121 mnt → 1; `paksa:true` → 1. Timeout total ≤ 8 dtk. | **LULUS** | `harga_parse_fixture_ubslifestyle_dan_pantauemas ok`, `harga_fetch_utama_lalu_fallback ok`, `harga_cache_120_menit_dan_timeout_8_detik ok`; angka 2.293.800/2.155.000 milik fixture 18 Des, fixture sekarang 19 Des (lihat catatan C3) |
| 6 | **Notifikasi:** fixture Jago asli → masuk/126000/Jago; tanpa nominal → NULL + teks mentah utuh; package asing → 0 baris; sama 2× 10 mnt → 1 baris; Catat → `sumber='notif'` + `dicatat`; Abaikan → 0 transaksi | 7 fixture diuji: Jago asli (masuk, 126000, Jago), tanpa nominal (NULL/NULL, teks mentah utuh), bayar+sisa (45000), blu/gopay/gojek sintetis, package asing ditolak 0 baris. Dedupe 2× dalam 10 mnt → 1 baris. Catat → transaksi `sumber=notif`, usulan `dicatat` + `transaksi_id`, atomik (1 transaksi DB, usulan ganda → `DUPLICATE`); abaikan → status `diabaikan` | **LULUS** | `notif_parser_fixture_generik ok`, `notif_fixture_sama_2x_10_menit_1_baris ok`, `notif_dedupe_hash_jendela_10_menit_1_baris ok`, `notif_list_filter_dan_abaikan ok`, `transaksi_simpan_usul_id_atomik_1_transaksi_db ok`, `notif_parser_nominal_dan_arah ok` |
| 7 | **Izin & manifest:** ada INTERNET; tidak ada CAMERA/POST_NOTIFICATIONS/lokasi/kontak/SMS; service `NotifListener` + `BIND_NOTIFICATION_LISTENER_SERVICE` + intent-filter | `aapt2 dump permissions` → **tepat 1**: `uses-permission: name='android.permission.INTERNET'`. `xmltree` APK: service `.NotifListener`, `permission=android.permission.BIND_NOTIFICATION_LISTENER_SERVICE`, `exported=false`, intent-filter `android.service.notification.NotificationListenerService` | **LULUS** | `aapt2 dump permissions dist/keuangan-1.0-1.apk` → 1 baris INTERNET; `aapt2 dump xmltree --file AndroidManifest.xml ...` (cuplikan di bawah) |
| 8 | **APK:** apksigner Verifies; badging package/version/minSdk/targetSdk; ≤ 6 MB; hanya `lib/arm64-v8a/libkeuangan_core.so`; sha file UI = sha sumber | `Verifies` (v2 & v3). Badging: `package: name='com.liinz.keuangan' versionCode='1' versionName='1.0'`, `sdkVersion:'24'`, `targetSdkVersion:'34'`. Ukuran **2.597.650 byte** ≤ 6.291.456. `unzip -l` → `classes.dex`, `lib/arm64-v8a/libkeuangan_core.so` (satu-satunya .so), `assets/{index.html,app.css,app.js}`. Sha UI APK = sumber: index.html `0a40fab2…`, app.css `f70355e3…`, app.js `60e4e280…` (3/3 sama). `.so` di APK = sha target release `e5ec61d6…76ed9`; ELF AArch64, symbol JNI `nativeInit` & `nativeCall` ada | **LULUS** | `scripts/audit.sh` exit 0; `llvm-readelf -h` → `Machine: AArch64`; `llvm-nm -D` → 2 symbol `Java_com_liinz_keuangan_NativeBridge_*` |
| 9 | **UI headless:** ≥ 24 test lulus, 0 console.error, overflow/sentuh/kontras | **334 lulus, 0 gagal** (exit 0). Audit layout di 360×640 & 412×915 untuk tiap layar: overflow horizontal 0, target sentuh ≥ 44 px, kontras ≥ 4,5:1, 0 `console.error` | **LULUS** | `NODE_PATH=/data/rupa-video-studio/node_modules node tests-ui/test-ui.js android/assets` → `HASIL: 334 lulus, 0 gagal`, `EXIT=0` |
| 10 | **CSV:** 5 blok, jumlah baris = DB, RFC 4180, rows cocok | Data uji (4 akun seed, 3 transaksi, 2 emas, 2 harga, 2 usulan) → 5 blok masing-masing tepat sekali; baris per blok di file = baris DB (4/3/2/2/2); nilai berkoma/quote/newline di-quote RFC 4180; `rows` respons cocok; path relatif → `INVALID_INPUT`, direktori tidak ada → `IO_ERROR`. Spec menyebut data uji 8 transaksi / 3 emas; test memakai 3 transaksi / 2 emas (lihat catatan C5) | **LULUS** | `export_csv_5_blok_jumlah_baris_sama_db ok` |
| 11 | **Sideload HP Sir** | belum ada HP Sir | **BELUM TERUJI** | menunggu M7 (kartu manual Sir) |

## Ringkasan angka

| Angka | Nilai |
|---|---|
| Ukuran APK | 2.597.650 byte (2,477 MB) — batas 6 MB |
| sha256 APK | `109cf8db74afa2920b73d80254eec5d531e29cef20f613f5b8d3d47022c59146` |
| sha256 sertifikat (signer #1) | `6145891d67d71d7ac78273eaa60b925075d24e06073b594dbd263c179a0f1ad4` (DN `CN=Keuangan, O=Liinz, C=ID`) |
| sha256 `.so` di APK | `e5ec61d61ef433e5ab6853c7571b43d050b9f423ddbcc4937607b6336fe76ed9` (5.982.320 byte) |
| `cargo test` | **36 lulus, 0 gagal**, 0 ignored (exit 0) |
| Uji UI headless | **334 lulus, 0 gagal** (exit 0) |
| `scripts/audit.sh` | **exit 0** — `AUDIT LULUS: semua gerbang OK` |
| Request HTTP di test cache | 0 (cache 119 mnt) / 1 (basi 121 mnt) / 1 (`paksa:true`) |

## Bukti mentah (cuplikan)

```
$ aapt2 dump permissions dist/keuangan-1.0-1.apk
package: com.liinz.keuangan
uses-permission: name='android.permission.INTERNET'

$ aapt2 dump badging dist/keuangan-1.0-1.apk | grep -E "^package|sdkVersion|targetSdkVersion|native-code"
package: name='com.liinz.keuangan' versionCode='1' versionName='1.0' platformBuildVersionName='14' ...
sdkVersion:'24'
targetSdkVersion:'34'
native-code: 'arm64-v8a'

$ apksigner verify --print-certs dist/keuangan-1.0-1.apk
Signer #1 certificate DN: CN=Keuangan, O=Liinz, C=ID
Signer #1 certificate SHA-256 digest: 6145891d67d71d7ac78273eaa60b925075d24e06073b594dbd263c179a0f1ad4

$ sha256sum dist/keuangan-1.0-1.apk
109cf8db74afa2920b73d80254eec5d531e29cef20f613f5b8d3d47022c59146  dist/keuangan-1.0-1.apk

$ unzip -l dist/keuangan-1.0-1.apk
     2780  AndroidManifest.xml
      816  res/drawable/ic_launcher.xml
      764  resources.arsc
    16751  assets/app.css
    43598  assets/app.js
    27907  assets/index.html
    11012  classes.dex
  5982320  lib/arm64-v8a/libkeuangan_core.so
      877  META-INF/KEUANGAN.SF
     1200  META-INF/KEUANGAN.RSA
      750  META-INF/MANIFEST.MF

$ (VM103) cargo test
running 36 tests
test bridge_10_method_amplop_json_valid ... ok
... (34 test lain) ...
test result: ok. 36 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.12s

$ (VM103) NODE_PATH=/data/rupa-video-studio/node_modules node tests-ui/test-ui.js android/assets
...
HASIL: 334 lulus, 0 gagal
EXIT=0

$ (VM103) bash -lc "source scripts/env.sh && bash scripts/audit.sh"
...
  OK    ukuran                       2597650 byte (2.477 MB) ≤ 6291456
APK sha256: 109cf8db74afa2920b73d80254eec5d531e29cef20f613f5b8d3d47022c59146
AUDIT LULUS: semua gerbang OK
EXIT=0
```

## Temuan / catatan (tidak satupun TIDAK LULUS)

### Bloker
Tidak ada.

### Catatan (sebaiknya diperbaiki)

| # | Catatan | Kenapa | Pemilik | Kartu lanjutan yang diusulkan |
|---|---|---|---|---|
| C1 | `apk` di sandbox kerja (`/home/liinz/projects/aset-android/dist`, ai-server .100) berbeda dari VM103: 2.581.266 byte, sha `89376a67…541a`, dibuat 02:28 — bukan APK yang diaudit | Laporan/angka harus selalu dari APK VM103 terbaru; dua salinan APK bisa menyesatkan | direktur / karta (kartu Rilis) | "Rilis v1: pastikan APK final disalin dari VM103 dan sha256 dicocokkan sebelum SHA256SUMS ditulis" (sudah bagian kartu t_8f2787d9 — cukup ditegaskan) |
| C2 | `.so` di APK **not stripped** (5.982.320 byte dari 2,48 MB APK total); plan §Risiko meminta `--release` + strip | Ukuran aman (≤ 6 MB), tapi tabel simbol ikut terkirim; memperkecil APK | Bumi (build) | "Build: tambah strip pada `.so` release (`strip = true` atau `llvm-strip`) lalu ukur ulang APK" |
| C3 | Fixture harga sekarang UBS 19 Des (2.303.400/2.162.000) sedangkan spec §7 butir 5 dan plan M5 menyebut fixture 18 Des 2026 → beli 2.293.800 / buyback 2.155.000. Angka lama kini hanya muncul di test bridge (`harga::simpan` dengan nilai contoh), bukan di test parse | Gerbang spec menyebut angka lama; angka baru sah karena halaman berubah, tetapi spec/plan perlu diperbarui supaya tidak ada yang menganggap regresi | Laras (dokumen) | "DOK: perbarui spec §7 butir 5 dan plan M5 ke angka fixture 19 Des (2.303.400/2.162.000)" |
| C4 | Test `harga_parse_fixture_ubslifestyle_dan_pantauemas` berkomentar "Fixture 20 Des 2026" untuk pantauemas, padahal `ts` JSON = 1797660301 = 2026-12-19 11:25 UTC | Komentar tanggal bisa menyesatkan reviewer berikutnya | Laras / Bumi | "Koreksi komentar fixture pantauemas (tanggal dari `ts`, bukan perkiraan)" |
| C5 | Gerbang CSV di spec menyebut data uji 8 transaksi & 3 emas; test memakai 3 transaksi & 2 emas (mekanisme sama: 5 blok, baris per blok = DB, RFC 4180) | Angka spec ≠ test; bukan kegagalan mekanisme, tapi laporan tidak boleh mengklaim "8 transaksi" | Laras (dokumen) atau Bumi (test) | "Samakan data uji CSV: naikkan test ke 8 transaksi/3 emas atau turunkan angka di spec §7 butir 10" |
| C6 | Laporan UI M3 (tests-ui/README.md) bilang 311 assert; test sekarang **334** lulus | Angka dokumentasi usang | Laras | "Update tests-ui/README.md: 311 → 334 assert" |

Catatan kecil: `aapt2 dump permissions`/`badging` memakai APK yang ada; tidak ada `versionCode`/`versionName` lain yang bertentangan antar manifest (sumber & APK sama-sama 1 / 1.0).

## Verdict

**LULUS DENGAN CATATAN.** 10 dari 11 gerbang LULUS dengan angka terukur (tabel di atas), butir 11 BELUM TERUJI sampai M7 (sideload di HP Sir) selesai, dan tidak ada butir yang TIDAK LULUS. APK kandidat layak diteruskan ke M7; catatan C2 (strip `.so`) dan C3/C4/C5/C6 (dokumen) punya pemilik dan kartu lanjutan diusulkan di atas.
