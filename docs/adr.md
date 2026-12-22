---
tags: [adr, keuangan, android, rust]
status: selesai
created: 2026-12-18
judul: "ADR keuangan — Rust core + WebView, tanpa Gradle, harga UBS, NotificationListenerService, theme Doctor Doom"
jenis: adr
project: keuangan
tanggal: 2026-12-18
---

# ADR keuangan

Keputusan arsitektur untuk aplikasi Android pencatatan keuangan pribadi ([spec.md](spec.md)). Rute teknis sudah diputuskan Sir di diskusi; dokumen ini mencatat **alasannya** supaya tidak dibongkar tanpa konteks. Angka harga & package notifikasi dari `riset/riset-harga-ubs-dan-notifikasi.md` (18 Des 2026); angka VM103 diukur 2026-12-18 lewat ssh.

| ADR | Keputusan | Status |
|---|---|---|
| ADR-001 | Distribusi APK sideload, bukan Play Store | diterima |
| ADR-002 | Rust core + WebView JS (bukan Kotlin+XML/Compose/Flutter) | diterima |
| ADR-003 | Build tanpa Gradle (aapt2/javac/d8/apksigner) | diterima |
| ADR-004 | Harga emas: scrape UBS Lifestyle + fallback pantauemas.id JSON | diterima |
| ADR-005 | Notifikasi: `NotificationListenerService`, usulan dikonfirmasi | diterima |
| ADR-006 | Izin `INTERNET` dipakai — hanya untuk harga emas | diterima (perubahan) |
| ADR-007 | Tema UI Doctor Doom (MCU) | diterima (keputusan Sir) |

## ADR-001 — Distribusi: APK sideload, bukan Play Store

**Keputusan:** APK dibangun di VM103, dikirim ke HP, dipasang manual (izinkan "install unknown apps"). Tanpa Play Store, tanpa feed pembaruan.

**Konteks:** satu pemakai (Sir), alat pribadi. Tidak ada akun developer, tidak ada kebutuhan publik.

**Alternatif ditolak:**

| Alternatif | Alasan ditolak |
|---|---|
| Play Store | Biaya akun developer + review + formulir keamanan data; tiap perbaikan menunggu review — tidak sepadan untuk alat satu orang |
| F-Droid | Butuh repo sendiri / build reproducible; tidak ada yang mengunduh selain Sir |
| PWA (halaman web) | Butuh origin https/hosting (bertentangan dengan offline-first); penyimpanan browser bisa terhapus; Rust core tidak terpakai |

**Konsekuensi:** update = kirim APK baru, `versionCode` naik 1, **keystore harus sama** tiap rilis (beda = tidak bisa menimpa, harus uninstall → data hilang); tidak ada auto-update; verifikasi sha256 sebelum pasang.

## ADR-002 — Rust core + WebView JS (bukan Kotlin+XML / Kotlin+Compose / Flutter)

**Keputusan:** logika + data di Rust (SQLite via `rusqlite` feature `bundled`, JSON via `serde_json`), dikompilasi ke `libkeuangan_core.so` (`aarch64-linux-android`) dengan `cargo-ndk` + NDK. UI = satu halaman HTML/CSS/JS di `assets/`. Cangkang: `MainActivity` Java + WebView, ditambah `NotificationListenerService` Java, dibangun **tanpa Gradle**. Rust diekspos ke JS lewat `addJavascriptInterface` + JNI (satu dispatcher JSON).

**Konteks (angka):** VM103 diukur 2026-12-18: RAM **3.187 MB** (2.403 tersedia), 2 vCPU, disk sisa 19 GB. Gradle + Kotlin daemon butuh 3–4 GB RAM → mepet/tidak muat, dan Java heap Android tetap butuh AAR AndroidX. Rust + NDK (NDK ±1,2 GB disk) cukup untuk 2 crate kecil; puncak RSS `cargo` harus diukur, target < 1,5 GB.

**Alternatif ditolak:**

| Alternatif | Alasan ditolak |
|---|---|
| Kotlin + XML views | Butuh Gradle + AGP + Kotlin daemon 3–4 GB RAM; tidak muat nyaman di VM103 |
| Kotlin + Jetpack Compose | Sama seperti Kotlin+XML, ditambah compiler Compose + dependency AndroidX — lebih berat |
| Flutter | SDK + engine Dart (2–3 GB disk) **dan** Gradle untuk build Android; RAM build > 4 GB; menambah bahasa baru; Rust tidak terpakai |
| Rust native (android-activity + egui) | Tanpa WebView, tapi widget form/list/IME belum matang — risiko keyboard & input teks di HP |
| PWA murni | Lihat ADR-001; Rust tidak dipakai, penyimpanan tidak dijamin |

**Konsekuensi:** UI berjalan di Chromium bawaan HP (Android System WebView) — tampilan bisa beda tipis per OEM; tanpa Gradle berarti toolchain manual, satu activity, JNI ditulis tangan; Rust tetap dipakai sesuai keinginan Sir; tidak ada androidx, jadi cek izin notifikasi lewat `Settings.Secure`, bukan `NotificationManagerCompat`.

## ADR-003 — Build tanpa Gradle (aapt2 + javac + d8 + zipalign + apksigner)

**Keputusan:** `scripts/build.sh` menjalankan pipeline manual di VM103: `cargo ndk` → `aapt2 compile/link` → `javac` (JDK 17 user-space) → `d8` → gabung ZIP → `zipalign` → `apksigner sign/verify`. Tanpa Gradle, tanpa AndroidX, tanpa dependency Maven.

**Konteks:** VM103 RAM 3.187 MB, 2 vCPU (diukur 2026-12-18 — tidak ada JDK 17 / NDK / target `aarch64-linux-android` / `cargo-ndk`; semuanya M0 di plan.md). Satu activity + satu service + satu kelas bridge = sedikit file Java; daemon Gradle tidak memberi nilai tambah.

**Alternatif ditolak:**

| Alternatif | Alasan ditolak |
|---|---|
| Gradle + Android Gradle Plugin | Daemon + Kotlin 3–4 GB RAM di VM103; mengunduh dependency AAR; waktu build lebih lama untuk 3 file Java |
| Bazel / Buck | Butuh set tool lain yang lebih besar; tidak ada kebutuhan multi-modul |
| Android Studio project | IDE + Gradle; tidak bisa jalan headless di VM103 |
| `sdkmanager`/SDK penuh | Butuh unduhan besar + license; sudah ada `~/android-sdk` (build-tools 34.0.0, platforms/android-34, platform-tools) |

**Konsekuensi:** semua dependensi Android harus ditulis tangan (tanpa AndroidX/AppCompat/RecyclerView); pipeline diuji di tiap kartu (build.sh satu pintu); JDK 17 di `~/.local/opt/jdk-17` (user-space, tanpa sudo); build hanya untuk satu ABI (`arm64-v8a`).

## ADR-004 — Sumber harga emas: scrape UBS Lifestyle + fallback pantauemas.id JSON

**Keputusan:** sumber utama `GET https://ubslifestyle.com/harga-buyback-hari-ini/` (HTML server-rendered, tanpa API key, tanpa header khusus); parse baris tabel "1 Gram": td ke-2 = harga beli, td ke-3 = buyback. Kalau gagal → 1x fallback `GET https://pantauemas.id/api/latest?location=UBS` (JSON; `"1".price_idr` = beli, `_buyback.price_idr` = buyback). Cache 120 menit; state gagal → harga terakhir + label; UI menulis sumber "UBS Lifestyle (ubslifestyle.com)". Hanya harga **per 1 gram**.

**Konteks — angka terverifikasi 18 Des 2026 17:12 WIB** (riset §A): halaman resmi → 1 g beli **Rp2.293.800** / buyback **Rp2.155.000** (HTTP 200, 188.041 byte, tabel di HTML awal); pantauemas.id → nilai sama (stempel 17 Des 19:05 WIB, ~1 hari di belakang label halaman). Kanal UBS di Pegadaian/Galeri24 berbeda: Rp2.375.000 / Rp2.191.000 [KLAIM media] — selisih 1 g Rp81.200. Jam di halaman UBS adalah jam JS live, **bukan** penanda waktu update.

**Alternatif ditolak:**

| Alternatif | Alasan ditolak |
|---|---|
| Input harga manual saja | Sir harus cek & ketik tiap hari; tidak otomatis |
| API berbayar / ber-API key (mis. `emas.maulanar.my.id` → HTTP 401 butuh key) | Butuh akun + biaya + kredensial di HP; tidak perlu untuk 1 angka per hari |
| API publik tanpa UBS (`logam-mulia-api…`) | Daftar brand tidak memuat UBS [TERVERIFIKASI riset §A4] |
| `kursbank.my.id/api/gold` | HTTP 530 saat diuji [TERVERIFIKASI riset §A4] |
| Endpoint admin-ajax UBS (`action=get_harga_emas_hari_ini`) | Internal WordPress, tidak terdokumentasi, tidak bedakan harga jual/beli dengan andal [riset §A2] |
| Harga UBS di Pegadaian/Galeri24 | Kanal beda (bukan toko resmi), halaman SPA Next.js sulit di-parse, angka cuma klaim media |
| Hardcode angka harga | Basi tiap hari; melanggar kebutuhan harga hari ini |

**Konsekuensi:** kegagalan bisa datang dari perubahan tema WordPress atau Cloudflare — parser harus tahan "cari `<tr>` yang sel pertama cocok `^\d+([.,]\d+)?\s*Gram$`" dan diuji dengan fixture; ambil harga = 2 request HTTPS; `ureq` + `rustls` (tanpa OpenSSL sistem); tampilkan sumber + waktu ambil (bukan jam halaman) supaya angka tidak dipertanyakan.

## ADR-005 — Notifikasi: `NotificationListenerService`, usulan dikonfirmasi

**Keputusan:** `NotificationListenerService` Java memfilter package: blu `com.bcadigital.blu`, Jago `com.jago.digitalBanking`, GoPay `com.gojek.gopay`, Gojek `com.gojek.app`. `onNotificationPosted` → ambil `EXTRA_TITLE` + `EXTRA_TEXT` + `Notification.when` → `NativeBridge.nativeCall("notif", {aksi:"terima",…})` → Rust: dedupe (hash + jendela 10 menit) → regex nominal + kata arah ID/EN → simpan `notif_usulan` status `menunggu`. Sir melihat daftar usulan → **Catat** (jadi transaksi `sumber='notif'`) atau **Abaikan**. Tidak ada auto-catat. Izin "Akses notifikasi" diberikan manual di Pengaturan HP.

**Konteks:** format notifikasi dari riset (18 Des 2026): hanya 1 sampel **asli** (Jago uang masuk, EN: `You've received Rp126.000 from PT BUZZER INDONESIA…`, `title` kosong); blu tidak ada sampel asli (hanya ilustrasi vendor); GoPay hanya contoh top-up data lama + pola GoPay Merchant. Regex nominal & kata arah sudah terbukti dipakai aplikasi open-source [riset §B4].

**Alternatif ditolak:**

| Alternatif | Alasan ditolak |
|---|---|
| SMS Receiver (`READ_SMS`) | Butuh izin SMS sensitif; notifikasi mutasi bank/e-wallet umumnya push notif app, bukan SMS; risiko OTP |
| `AccessibilityService` | Izin lebih invasif (baca seluruh layar), rapuh terhadap perubahan UI, ditolak kebijakan Play (tidak relevan di sini, tapi risiko privasi tetap) |
| Input manual saja | Tidak memenuhi tujuan mengurangi ketik manual |
| Open banking / API bank | Butuh akun bisnis, biaya, kredensial bank di HP — ditolak (non-goal) |
| Baca email mutasi (IMAP) | Butuh kredensial email di HP; token/kata sandi = permukaan risiko baru |
| Auto-catat langsung dari notif | Salah baca = data keuangan salah tanpa Sir sadar; karena itu selalu usulan + konfirmasi |

**Konsekuensi:** Sir harus memberi izin "Akses notifikasi" sekali (tidak bisa lewat dialog runtime); teks notif bisa disembunyikan di layar kunci Android 15 (konten sensitif) → uji di HP Sir, teks kosong diblokir jadi usulan; rules blu/GoPay = backlog menunggu sampel dari HP Sir; butuh dedupe karena notif bisa diposting ulang; app tidak butuh `POST_NOTIFICATIONS` (tidak mengirim notif sendiri).

## ADR-006 — Izin `INTERNET` dipakai: hanya untuk ambil harga emas (perubahan dari dokumen lama)

**Keputusan:** manifest memuat `android.permission.INTERNET` (satu-satunya permission). Pemakaian: **hanya** HTTPS GET ke `ubslifestyle.com` dan `pantauemas.id` untuk harga emas; `usesCleartextTraffic="false"`; tanpa akun, sync, telemetri, atau upload data. Ini **perubahan** dari dokumen lama (produk lama = offline total tanpa `INTERNET`).

**Konteks:** harga emas UBS berubah harian; tanpa internet, Sir harus mengetik harga manual tiap hari (alternatif yang ditolak). Sir setuju izin `INTERNET` dipakai (keputusan di diskusi, kartu `t_67b5853a`). Tidak ada data pribadi yang dikirim: request hanya GET halaman harga.

**Alternatif ditolak:**

| Alternatif | Alasan ditolak |
|---|---|
| Tetap offline total + harga manual | Beban manual tiap hari; harga cepat basi |
| Bundle daftar harga di APK | Basi sejak build; rilis ulang tiap hari |
| Proxy/server sendiri | Butuh server + biaya + sync; bertentangan dengan offline-first |
| Scrape lewat WebView `fetch` | Tidak perlu — Rust sudah punya HTTP client; JS fetch menambah permukaan (CORS, origin `file://`) |

**Konsekuensi:** `aapt2 dump permissions` kini menunjukkan `INTERNET` (1 permission); tidak ada izin jaringan lain; aplikasi tetap jalan penuh saat offline (harga terakhir dari cache); `network_security_config` tidak perlu karena targetSdk 34 sudah memblokir cleartext — tetap tulis eksplisit `usesCleartextTraffic="false"`; tidak ada kredensial di HP.

## ADR-007 — Tema UI Doctor Doom (MCU) — keputusan Sir

**Keputusan:** tema **Doctor Doom (MCU)**: pelat besi gelap, jubah hijau, emas. Token warna `--bg #0E1211`, `--surface #181F1D`, `--text #E9EDE6`, `--muted #9CA9A2`, `--border #5F6E66`, `--primary #D8AE4E`, `--cloak #5FAE7F`, `--danger #FF7C6B`; radius 2/4 px; 1 shadow keras; judul serif sistem; ikon Lucide inline. Token lengkap + kontras di `design.md` §1–§2; render acuan `mockup/mockup.html` v2.

**Konteks:** Sir menetapkan tema lewat kartu desain `t_a6336dc4` (menggantikan arah "kertas hangat"); mockup v2 disetujui Sir. Kontras terukur minimal 6,27:1 (11 pasangan, 592 elemen teks, 0 < 4,5:1); target sentuh ≥ 44 px; dark `color-scheme` agar kontrol native ikut gelap.

**Alternatif ditolak:**

| Alternatif | Alasan ditolak |
|---|---|
| Tema terang / kertas hangat (v1) | Sudah diganti oleh Sir lewat kartu `t_a6336dc4` |
| Material default / dynamic color | Tidak sesuai keputusan Sir; tanpa AndroidX pun tidak tersedia |
| Tema lain (mis. biru korporat) | Tidak dipilih Sir |

**Konsekuensi:** dark-only di v1 (light mode = backlog); semua warna wajib dari `:root` (tanpa nilai warna di luar token); font hanya font sistem (0 KB, tanpa CDN); audit kontras dilakukan ulang bila token berubah.

## Riwayat & catatan nama folder

- **Nama folder:** proyek masih di `~/projects/aset-android` (VM103) — **nama folder dipertahankan sementara; rename menyusul**; nama produk `keuangan` (package `com.liinz.keuangan`, crate `keuangan_core`).
- **Produk lama "aset/barcode" (kartu `t_865f8eec`) dibuang (18 Des 2026):** ADR kamera `getUserMedia` + zxing-js, ADR "tanpa `INTERNET`", dan non-goals produk lama tidak berlaku lagi. Yang dipertahankan: ADR-001 sideload, rute Rust+WebView, build tanpa Gradle.
- **Izin berubah:** ADR-006 menggantikan keputusan "offline total, tanpa `INTERNET`" dari dokumen lama.
