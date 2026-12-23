# Sceatt

Aplikasi Android **pencatatan keuangan pribadi**: dompet harian, kepemilikan emas UBS, simpanan berbunga, dan usulan transaksi dari notifikasi mutasi (blu/Jago/GoPay). Offline-first — data tinggal di SQLite HP; koneksi keluar hanya untuk mengambil harga emas.

| | |
|---|---|
| Nama tampil | **Sceatt** |
| Package | `com.liinz.keuangan` |
| Versi | 1.1 / versionCode 2 |
| Android | minSdk 24 (Android 7.0) · targetSdk 34 · `arm64-v8a` saja |
| Arsitektur | Rust core (`keuangan_core`, JNI) + UI WebView JS/HTML/CSS + shell Java |
| Build | tanpa Gradle — `aapt2` + `javac` + `d8` + `zipalign` + `apksigner` lewat `scripts/build.sh` |

## Tangkapan layar

Mockup v2 (`docs/mockup/`, 18 Des 2026) — acuan visual yang disetujui. Belum ada tangkapan layar dari HP.

| Beranda | Dompet | Emas |
|---|---|---|
| ![Beranda](docs/mockup/01-beranda-360.png) | ![Dompet](docs/mockup/02-dompet-360.png) | ![Emas](docs/mockup/03-emas-360.png) |

## Fitur utama

- **Dompet** — 4 akun (blu, Jago, GoPay, Tunai); catat masuk/keluar (jenis, nominal, kategori, akun, tanggal, catatan), filter bulan/akun, ubah/hapus dengan konfirmasi. Saldo per akun dihitung dari transaksi, tidak disimpan sebagai kolom.
- **Emas UBS** — catat kepemilikan (gram 3 desimal; harga beli total atau per gram; tanggal; catatan); nilai sekarang pakai harga buyback per pecahan; selisih modal dalam Rp & %.
- **Harga emas** — scrape halaman resmi UBS Lifestyle (`ubslifestyle.com`), fallback `pantauemas.id`, HTTPS saja, cache 120 menit, tombol "Perbarui"; gagal → harga terakhir dipakai dengan label.
- **Simpanan** — tabungan/deposito berbunga: pokok, bunga % p.a., bunga berjalan, pajak 20%, jatuh tempo; nilai simpanan ikut total kekayaan.
- **Notifikasi otomatis** — `NotificationListenerService` membaca notifikasi mutasi dari package whitelist (`com.bcadigital.blu`, `com.jago.digitalBanking`, `com.gojek.gopay`) → usulan transaksi; selalu dikonfirmasi **Catat / Abaikan**; dedupe 10 menit; pasangan keluar+masuk bernominal sama dalam 10 menit direkonsiliasi sebagai transfer antar dompet.
- **Auto-kategori** — aturan pola teks notifikasi → kategori (prioritas tertinggi menang).
- **Anggaran** — batas per kategori per bulan (atau berlaku tiap bulan), status terpakai/sisa, peringatan saat mendekati/melewati batas.
- **Laporan bulanan** — pemasukan/pengeluaran/saldo, pembanding vs bulan lalu (selisih Rp + persen, naik/turun), pengeluaran per kategori, tren 6 bulan, ekspor CSV laporan.
- **Transaksi berulang** — template jadwal bulanan/mingguan/tahunan; kartu "Tagihan mendatang"; dicatat hanya setelah konfirmasi.
- **Utang & piutang** — arah, nominal, jatuh tempo, lunas/batal lunas; ringkasan neto.
- **Target tabungan** — target nominal + tenggat, progres dari simpanan atau setoran manual, perkiraan tanggal tercapai.
- **Backup & restore lokal** — salinan SQLite utuh (`VACUUM INTO`), simpan 7 file terakhir; restore divalidasi dulu dan tahan gagal di tengah.
- **Ekspor CSV** — semua tabel dalam satu file (`#akun`, `#transaksi`, `#emas`, `#harga_emas`, `#notif_usulan`), RFC 4180.
- **Widget Beranda** — widget 2×1 "Total aset" di layar utama.

## Struktur folder

```
sceatt/
├── android/                  shell Java + resource + UI WebView
│   ├── AndroidManifest.xml   package com.liinz.keuangan, versionName 1.1, minSdk 24, targetSdk 34
│   ├── assets/               index.html, app.css, app.js (UI hash routing, 11 rute)
│   ├── res/                  layout/, drawable/, values/, xml/, mipmap-*/
│   └── src/com/liinz/keuangan/
│       ├── MainActivity.java      WebView + siklus hidup
│       ├── NativeBridge.java      window.NativeBridge → JNI
│       ├── NotifListener.java     NotificationListenerService
│       ├── WidgetProvider.java    widget Beranda
│       └── WidgetTeks.java        logika teks widget (murni Java, diuji di JVM)
├── rust/                     crate `keuangan_core` (cdylib + rlib)
│   ├── Cargo.toml            jni, rusqlite (bundled, backup), serde, ureq+rustls, sha2
│   ├── src/                  21 modul: bridge, db, akun, transaksi, emas, harga, simpanan,
│   │                         anggaran, laporan, csv, backup, aturan, berulang, utang,
│   │                         target, notif, ringkasan, validate, model, error, lib
│   └── tests/                core.rs, backup.rs, fixtures/ (notif, UBS, pantauemas)
├── scripts/                  build.sh, env.sh, audit.sh, test-widget.sh, gen-ikon.py,
│                             audit-ikon.py, gen-mockup-dompet.py, ukur-mockup-dompet.py
├── tests-ui/                 test-ui.js (Playwright), shot.js, README.md
├── tests-java/               WidgetTeksTest.java
├── docs/                     spec, ADR, architecture, design, plan, audit, catatan rilis → docs/README.md
└── dist/                     keuangan-1.1-2.apk (+ .sha256); rilis/ = APK rilis + SHA256SUMS
```

## Cara build

Prasyarat (user-space, tanpa sudo): JDK 17, Android SDK build-tools 34.0.0 + `platforms/android-34`, NDK r27 (`android-ndk-r27c`), Rust + target `aarch64-linux-android`, `cargo-ndk`.

`scripts/env.sh` meng-export `JAVA_HOME=$HOME/.local/opt/jdk-17`, `ANDROID_HOME=$HOME/android-sdk`, `ANDROID_NDK_HOME=$ANDROID_HOME/ndk/android-ndk-r27c` dan menambah PATH; sesuaikan kalau letaknya beda.

```bash
. scripts/env.sh
bash -lc scripts/build.sh        # env.sh di-source ulang di dalam skrip
```

Alurnya: `cargo ndk -t arm64-v8a` → `aapt2 compile/link` → `javac` → `d8` → gabung ZIP → `zipalign` → `apksigner`. Keluaran: `dist/keuangan-1.1-2.apk` + `.sha256`.

- **Keystore tidak ada di repo.** `scripts/build.sh` membaca `$KEUANGAN_KEYSTORE_DIR/keuangan.jks` + `keuangan.pass` (default `~/.android-keystore/`, alias `KEUANGAN_KEY_ALIAS` default `keuangan`). Tanpa keystore, build **gagal** — tidak pernah menghasilkan APK tak bertanda tangan diam-diam. Update hanya bisa menimpa app lama kalau keystore-nya sama.
- **Gerbang APK:** `bash -lc scripts/audit.sh` — memeriksa tanda tangan, izin (tepat 1: `INTERNET`), badging, isi APK, widget, dan kecocokan aset UI dengan sumber.

## Cara uji

```bash
# 1. Rust core (unit + integration; 98 test di tests/core.rs + 9 di tests/backup.rs = 107)
(cd rust && cargo test)

# 2. Logika teks widget di JVM
bash -lc scripts/test-widget.sh

# 3. UI headless (Playwright, window.NativeBridge di-mock) — perintah lengkap di tests-ui/README.md
node tests-ui/test-ui.js android/assets

# 4. Tangkapan layar Beranda (opsional, butuh Playwright)
node tests-ui/shot.js android/assets shot/
```

Cakupan uji UI, jumlah assert, dan cara menemukan modul Playwright ada di [`tests-ui/README.md`](tests-ui/README.md). Uji di HP sungguhan (sideload, M7) belum dilakukan dan tidak bisa diklaim dari uji headless.

## Dokumen

- [`docs/spec.md`](docs/spec.md) — kebutuhan, fitur F1–F7, non-goals, backlog, gerbang angka.
- [`docs/architecture.md`](docs/architecture.md) — bentuk sistem, skema SQLite, bridge JNI, build tanpa Gradle.
- [`docs/adr.md`](docs/adr.md) — 7 keputusan arsitektur beserta alasannya.
- [`docs/design.md`](docs/design.md) — arah visual Doctor Doom, token warna, komponen, checklist audit.
- [`docs/plan.md`](docs/plan.md) — rencana milestone M0–M7 dan rilis.
- [`docs/catatan-rilis.md`](docs/catatan-rilis.md) — catatan rilis v1.1 + riwayat perubahan.
- [`docs/README.md`](docs/README.md) — indeks seluruh dokumen (`audit-m6.md`, riset, mockup, ikon).

## Keamanan & data

- Tidak ada kredensial, keystore, atau password di repo. Keystore tinggal di luar repo (`~/.android-keystore/`).
- Izin APK tepat satu: `android.permission.INTERNET` — hanya untuk mengambil harga emas (`ubslifestyle.com`, fallback `pantauemas.id`), HTTPS saja (`usesCleartextTraffic="false"`).
- Akses notifikasi diberikan manual oleh pemilik lewat Pengaturan HP; paket di luar tiga app itu diabaikan oleh listener.
- Data hanya di HP (`allowBackup="false"` di manifest), tanpa akun, server, sync, atau telemetri. Cadangan = backup lokal di `getExternalFilesDir("backup")` atau ekspor CSV manual.

## Status & lisensi

Proyek **pribadi** milik pemilik repo; kode tersimpan publik di GitHub `LIinz27/sceatt` sebagai arsip, bukan untuk distribusi massal. Tidak ada file `LICENSE` — hak cipta dipegang pemilik repo; bukan lisensi terbuka. APK tidak lewat Play Store (ADR-001): dipasang manual (sideload), pembaruan = APK baru dengan `versionCode` naik. APK rilis terakhir: `dist/rilis/keuangan-1.1-2.apk` (2.499.897 byte, sha256 `3cf2d399f0c7817c197cb8bfba0986b9caf3161cde52dba1a280e489c5dec2fb`) + `dist/rilis/SHA256SUMS`, juga diterbitkan sebagai aset GitHub release `v1.1` (`keuangan-1.1-2.apk`) — build 23 Des 2026. sha256 berubah tiap build ulang karena `apksigner` memakai waktu tanda tangan.
