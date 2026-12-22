---
tags: [plan, keuangan, android, rust]
status: selesai
created: 2026-12-18
judul: "Rencana kerja keuangan — M0 toolchain s.d. rilis"
jenis: plan
project: keuangan
tanggal: 2026-12-18
---

# Rencana kerja keuangan

Urutan kartu dari VM103 belum siap toolchain sampai APK terpasang di HP Sir. Acuan teknis: [spec.md](spec.md), [adr.md](adr.md), [architecture.md](architecture.md), [design.md](design.md), `mockup/README.md`.
**Sumber:** kartu kanban `t_67b5853a` (keputusan Sir) + mockup v2 + riset 18 Des 2026 + pengukuran read-only VM103 2026-12-18 (`free -m` = 3.187 MB, 2 vCPU, disk sisa 19 GB; `cargo 1.100.0`; `~/android-sdk` = build-tools 34.0.0 + platforms/android-34 + platform-tools; **belum ada** JDK 17, NDK, target `aarch64-linux-android`, `cargo-ndk`, keystore) + dokumen lama (format & gerbang angka).
**Tanggal rencana:** 2026-12-18. **Total estimasi:** 13 kartu kerja + 1 kartu uji manual Sir + 1 kartu rilis (15).

## Peta milestone

| M | Nama | Keluaran | Kartu |
|---|---|---|---|
| M0 | Siapkan toolchain VM103 | JDK 17 + NDK + cargo-ndk + target + `env.sh` | 1 |
| M1 | Rust core + unit test | `keuangan_core` lulus `cargo test`, `.so` aarch64 jadi | 2 |
| M2 | Cangkang APK + bridge | `dist/keuangan-1.0-1.apk` terbangun lewat `build.sh`, gerbang APK lulus | 2 |
| M3 | UI 5 layar | Beranda, Dompet, Emas, Notifikasi, Pengaturan fungsional (mock bridge) | 3 |
| M4 | NotificationListenerService + parser + izin | service Java, parser generik, dedupe, state izin | 2 |
| M5 | Harga UBS: fetch + cache | `hargaEmas` HTTP nyata, fallback, cache 120 menit | 1 |
| M6 | Audit | laporan gerbang §7 spec lengkap | 1 |
| M7 | Uji di HP Sir (sideload) | laporan Sir per butir | 1 (manual) |
| Rilis | Tutup versi | APK final + sha256 + catatan rilis | 1 |

## M0 — Toolchain (kartu pertama, wajib sebelum apa pun)

Isi: pasang JDK 17 user-space di `~/.local/opt/jdk-17` (tarball, tanpa sudo), NDK r27 (tarball `android-ndk-r27*-linux.zip`, ±1,2 GB, di `~/android-sdk/ndk/`), `cargo install cargo-ndk`, `rustup target add aarch64-linux-android`, tulis `scripts/env.sh` (export `JAVA_HOME`, `ANDROID_HOME=$HOME/android-sdk`, `ANDROID_NDK_HOME`, `PATH`).

**Kriteria selesai (angka):**
- `ls $ANDROID_HOME/ndk/*/toolchains/llvm/prebuilt/linux-x86_64/bin/aarch64-linux-android24-clang` ada (1 file).
- `java -version` = 17.x; `which javac` ada; `cargo ndk --version` keluar; `rustup target list --installed` memuat `aarch64-linux-android`.
- Build uji crate hello `cdylib` → `cargo ndk -t arm64-v8a build --release` sukses; `readelf -h` = `AArch64`; `/usr/bin/time -v` puncak RSS < 1 GB (catat angkanya).
- Disk sisa ≥ 10 GB (`df -h /`); RAM idle tidak berubah > 100 MB.

**Titik henti:** unduhan NDK/JDK gagal/terblokir → block `needs_input` (minta tarball) — jangan coba `apt`/`sudo`/`sdkmanager`. Kalau puncak RSS > 1,5 GB → lapor sebelum lanjut.

## M1 — Rust core + test (2 kartu: 1a skema+CRUD+ringkasan, 1b notif+csv+JNI entry)

Isi: crate `keuangan_core` modul seperti architecture §2–§3; `tests/core.rs` untuk validasi (nominal, tanggal, kategori, akun FK, gram 3 desimal), CRUD transaksi & emas, saldo terhitung, `ringkasan`, `notif` (terima/duplikat/abaikan), `exportCsv`. `hargaEmas` di M1 hanya baca cache (fetch di M5). Belum ada `ureq` di tahap ini.

**Kriteria selesai:** `cargo test` di host x86_64 lulus **≥ 18 test, 0 fail**, termasuk: nominal 0/negatif/>999.999.999.999 → `INVALID_INPUT`; insert 8 transaksi 2 akun → saldo = `saldo_awal` + Σ masuk − Σ keluar; `gram` `0,5`/`2.5` → `gram_mg` 500/2500; `list` filter bulan & akun; `transaksiSimpan` dengan `usul_id` menandai usulan `dicatat` + `transaksi_id` dalam 1 transaksi; dedupe hash → 1 baris; `exportCsv` data uji → 5 blok, jumlah baris per blok = jumlah baris DB. `cargo ndk -t arm64-v8a build --release` menghasilkan `libkeuangan_core.so` (catat ukuran bytes + sha256); `nm -D` memuat symbol `Java_com_liinz_keuangan_NativeBridge_nativeInit` & `…_nativeCall`; 10 method mengembalikan amplop JSON valid lewat fungsi Rust (tanpa Android).

**Titik henti:** `rusqlite` bundled gagal cross-compile Android → coba versi crate satu langkah lebih lama; 2 percobaan gagal → block `needs_input` dengan log (jangan ganti crate sendiri).

## M2 — Cangkang APK + bridge (2 kartu: 2a manifest+MainActivity+NativeBridge+index.html minimal+build.sh, 2b keystore+signing+audit.sh)

Isi: manifest (§5 architecture, izin `INTERNET` saja, service `NotifListener` boleh dideklarasikan tapi kosong dulu), `MainActivity`, `NativeBridge`, `assets/index.html` minimal (tombol "tes bridge" memanggil `ringkasan` lalu menampilkan JSON), `scripts/build.sh` langkah 1–8 architecture §6, keystore sekali buat + password file mode 600 di luar repo, `scripts/audit.sh`.

**Kriteria selesai:**
- `bash -lc scripts/build.sh` exit 0 dari kondisi bersih → `dist/keuangan-1.0-1.apk` ada (catat ukuran; target ≤ 6 MB).
- `apksigner verify --print-certs` = Verifies; `aapt2 dump badging` → package `com.liinz.keuangan`, `versionCode='1'`, `sdkVersion:'24'`, `targetSdkVersion:'34'`.
- `aapt2 dump permissions` → **tepat 1** `uses-permission: name='android.permission.INTERNET'`; tidak ada CAMERA/POST_NOTIFICATIONS/READ_SMS/lokasi.
- `unzip -l` → ada `classes.dex`, `lib/arm64-v8a/libkeuangan_core.so`, `assets/index.html`; sha256 file UI di APK = sha sumber; sha256 `.so` dicatat.
- Uji headless halaman minimal dengan `window.NativeBridge` di-mock → 0 `console.error`.

**Titik henti:** `d8`/`javac`/penggabungan ZIP gagal 3 putaran tanpa kemajuan → block `needs_input` dengan log; jangan bongkar rute ke Gradle tanpa izin Sir.

## M3 — UI 5 layar (3 kartu: 3a kerangka+token+beranda, 3b dompet, 3c emas+notifikasi+pengaturan)

Isi: `app.css` (token `design.md` §2 disalin apa adanya, maskot/ikon Lucide inline), `app.js` (hash routing `#/beranda`, `#/dompet`, `#/dompet/baru/masuk|keluar`, `#/dompet/:id`, `#/emas`, `#/emas/baru`, `#/notifikasi`, `#/pengaturan`), 5 layar + state kosong/izin-belum/harga-gagal/notif-kosong/konfirmasi seperti `mockup/mockup.html` v2; semua data lewat `window.NativeBridge`.

**Kriteria selesai (headless, bridge di-mock, 0 `console.error`):**
- **≥ 24 test case lulus**: beranda total/saldo/ringkasan emas; filter bulan & akun; form masuk/keluar + validasi nominal/kategori/akun; edit & hapus (dialog konfirmasi); form emas mode total & per gram; tombol Perbarui memanggil `hargaEmas {paksa:true}`; daftar usulan + dialog Catat/Abaikan; state kosong, izin-belum, harga-gagal, notif-kosong.
- Tanpa overflow horizontal di 360×640 & 412×915; target sentuh ≥ 44 px; pasangan teks ≥ 4,5:1 (token `design.md` §2.1); total file UI < 150 KB.
- APK dibangun ulang lewat `build.sh`; sha file UI di dalam APK = sha sumber; ukuran APK tetap ≤ 6 MB.

**Titik henti:** kalau token/komponen dari `design.md` §2 tidak cukup untuk layar keuangan (mis. butuh komponen baru) → block `needs_input` ke direktur (minta kartu desain), jangan mengarang warna/ukuran baru.

## M4 — NotificationListenerService + parser + izin (2 kartu: 4a service+izin, 4b parser generik+dedupe+Hook UI)

Isi: `NotifListener.java` (whitelist package, `EXTRA_TITLE`/`EXTRA_TEXT`/`EXTRA_BIG_TEXT`, `Notification.when`, executor, panggil `nativeCall("notif", …)`), helper `izinNotifAktif()` + `bukaPengaturanNotif()`, state izin di layar Notifikasi & banner Beranda; `notif.rs` lengkap: regex nominal generik `(?i)(?:rp\.?\s*|idr\s*)([0-9][0-9.,]*)`, kata arah ID/EN, dedupe hash bucket 10 menit + cek 10 menit, `list`, `abaikan`, `transaksiSimpan` dengan `usul_id`.

**Kriteria selesai:**
- Fixture: 1 sampel asli Jago (`You've received Rp126.000 from PT BUZZER INDONESIA…`, title kosong) → usulan `arah=masuk`, `nominal=126000`, `akun=Jago`; 1 teks tanpa nominal → usulan `arah=NULL nominal=NULL` + `teks_mentah` utuh; 1 teks "bayar Rp45.000 … sisa Rp328.000" → nominal 45000; package asing → 0 baris; notif sama 2× dalam 10 menit → 1 baris.
- Fixture sintetis blu/GoPay hanya untuk menguji parse generik (dicatat di fixture README sebagai **sintetis**, bukan sampel asli); rules per-app blu/GoPay tetap backlog (spec §6).
- Manifest: service `NotifListener` + `BIND_NOTIFICATION_LISTENER_SERVICE` + intent-filter `NotificationListenerService`; `aapt2 dump permissions` tetap hanya `INTERNET`.
- Uji headless: state `izin-belum` (helper `izinNotifAktif()` false) tampil; dialog konfirmasi menampilkan teks mentah + nominal; Catat → `transaksiSimpan` dengan `usul_id`; Abaikan → `notif {aksi:"abaikan"}`.

**Titik henti:** kalau `NotificationListenerService` tidak bisa dipanggil di HP Sir (OEM membatasi) → uji di M7, jangan klaim lulus dari host. Jangan mengunci regex spesifik per-app untuk blu/GoPay tanpa sampel asli.

## M5 — Harga UBS: fetch + cache (1 kartu)

Isi: `harga.rs` dengan `ureq` + `rustls` + `webpki-roots`; `parse_ubslifestyle` (cari `<tr class="table-price">` / baris sel pertama cocok `^\d+([.,]\d+)?\s*Gram$` → td ke-2 harga beli, td ke-3 buyback; ambil digit), 1x fallback `parse_pantauemas` (`"1".price_idr`, `_buyback.price_idr`); simpan `harga_emas`; cache 120 menit; timeout total 8 dtk; retry 1x jeda 2 dtk; `hargaEmas {paksa}`; UI state `harga-gagal`.

**Kriteria selesai:**
- Fixture HTML arsip halaman UBS **19 Des 2026** (188.040 byte; kalau belum tersimpan, ambil ulang saat implementasi lalu simpan di `rust/tests/fixtures/`) → `harga_beli=2303400`, `harga_buyback=2162000`. *(Angka 18 Des 2026 — 2293800 / 2155000, 188.041 byte — hanya contoh lama; halaman berubah harga. Lihat audit M6 catatan C3.)*
- Fixture JSON pantauemas (potongan riset) → nilai sama; HTML rusak/HTTP 500 → fallback jalan (1 request ke pantauemas); keduanya gagal → `status:"gagal"` + harga terakhir dari DB; 0 harga di DB + gagal → `harga:null`.
- Cache: 2 panggilan dalam 120 menit dengan `paksa:false` → **1** request HTTP (hitung di test); `paksa:true` → 1 request; `diambil_at` tersimpan UTC.
- Build ulang APK; ukuran tetap ≤ 6 MB; catat sha256 `.so` baru.

**Titik henti:** `ureq`/`rustls` gagal cross-compile Android (2 percobaan) → block `needs_input` dengan log; jangan ganti ke OpenSSL/`native-tls` tanpa izin. Kalau `ubslifestyle.com` menolak dari HP/VM saat uji nyata → catat respons; fallback pantauemas jadi jalur utama sementara, lapor sebelum bongkar parser.

## M6 — Audit (1 kartu)

Isi: jalankan seluruh gerbang §7 spec pada APK kandidat; catat angka (ukuran, sha256, permission, sha file UI, sertifikat thumbprint, hasil ≥24 test headless, hasil fixture harga & notif, hitungan request cache).

**Kriteria selesai:** laporan berisi angka untuk **11/11 butir gerbang** spec §7; butir 11 (sideload HP) ditulis "belum teruji" sampai M7 selesai; tidak ada temuan terbuka tanpa pemilik.

## M7 — Uji di HP Sir (kartu manual, 1)

Isi: kirim APK ke HP Sir (USB/salinan file), Sir pasang dengan izin "install unknown apps", lalu checklist:
1. Buka app → Beranda tampil (kosong / ada data); tambah 2 transaksi (masuk + keluar) di 2 akun → saldo & total berubah; edit 1; hapus 1.
2. Emas: catat 2 kepemilikan (mode total & per gram) → nilai sekarang, selisih Rp & %, % benar.
3. Harga: tekan Perbarui → harga beli/buyback tampil + sumber "UBS Lifestyle" + waktu ambil; matikan data lalu Perbarui → state gagal pakai harga terakhir; nyalakan lagi → normal.
4. Izin: layar Notifikasi state "izin belum aktif" → tombol ke Pengaturan HP → aktifkan "Akses notifikasi" untuk Keuangan → kembali → state aktif.
5. Notifikasi: daftar di HP Sir lalu **kirim screenshot notifikasi asli blu, Jago (keluar), GoPay** ke chat (untuk backlog rules); tunggu notif asli Jago masuk → usulan muncul; Catat → transaksi `sumber=notif`; Abaikan → hilang dari menunggu; notif sama 2× → 1 usulan.
6. Kunci layar lalu terima notif (Android 15, konten sensitif) → beri tahu apakah teks terbaca (catatan R3).
7. Ekspor CSV → file ada dan bisa dibuka; salin keluar.
8. Tutup–buka app → data tetap.

**Kriteria selesai:** Sir melaporkan hasil tiap butir (lulus/gagal + catatan). **Tidak ada yang boleh mengklaim ini lulus dari sisi agent.** Gagal di satu butir → kartu perbaikan baru prioritas tertinggi sebelum rilis.

**Titik henti:** APK tidak mau terpasang (mis. HP 32-bit) → cek `ro.product.cpu.abi`; kalau 32-bit, kartu tambahan target `armv7-linux-androideabi` sebelum rilis.

## Rilis (1 kartu)

Isi: `versionName 1.0`, `versionCode 1` (rilis pertama), build ulang lewat `scripts/build.sh`, `scripts/audit.sh`, sha256 dua kali hitung, pastikan APK final di `dist/`, tulis `dist/RELEASE-1.0.md` (versi, tanggal, sha256, isi), pastikan keystore + password tersimpan di dua tempat di luar repo.

**Kriteria selesai:** `dist/keuangan-1.0-1.apk` ada + sha256 cocok; sertifikat sama dengan M2; catatan rilis ditulis; laporan akhir ke direktur menyebut semua gerbang + status butir M7.

## Estimasi

| Bagian | Kartu | Catatan |
|---|---|---|
| M0 | 1 | NDK ±1,2 GB unduh + JDK 17 user-space |
| M1 | 2 | 1a skema+CRUD+ringkasan, 1b notif+csv+JNI |
| M2 | 2 | 2a kode+build.sh, 2b keystore+signing+audit |
| M3 | 3 | 3a kerangka+beranda, 3b dompet, 3c emas+notif+pengaturan |
| M4 | 2 | 4a service+izin, 4b parser+dedupe+integration |
| M5 | 1 | harga HTTP + fixture + cache |
| M6 | 1 | audit |
| M7 | 1 | manual oleh Sir — bukan worker |
| Rilis | 1 | penutup |
| **Total** | **13 + 1 manual + 1 rilis** | estimasi bisa meleset; kartu perpanjangan per milestone lebih wajar daripada kartu raksasa |

## Risiko lintas milestone + titik henti

| Risiko | Tanda terdeteksi | Titik henti |
|---|---|---|
| RAM VM103 tidak cukup untuk kompilasi | RSS `cargo` > 1,5 GB atau OOM di M0/M1 | block; opsi: kompilasi `.so` di mesin lain, salin ke VM103 |
| NDK/JDK tak bisa diunduh | M0 gagal jaringan | block `needs_input`; jangan pakai sudo/apt |
| `rusqlite` bundled gagal cross-compile | 2 percobaan gagal di M1 | block; jangan ganti crate sendiri |
| `ureq`/`rustls` gagal cross-compile | 2 percobaan gagal di M5 | block; jangan bongkar ke OpenSSL tanpa izin |
| Halaman UBS berubah / Cloudflare | 0 baris ter-parse atau HTTP ≠ 200 di M5/M7 | fallback pantauemas tetap jalan; lapor; jangan hardcode angka |
| Teks notif terpotong di HP Sir (Android 15) | M7 butir 6 | catat; kalau kosong total → state "konten notif tak terbaca", minta setelan HP; jangan paksa auto-catat |
| Format notif blu/GoPay belum ada sampel | M4/M7 | backlog dengan pemicu sampel; hanya parse generik yang diklaim |
| Izin notifikasi tidak bisa diaktifkan di HP Sir | M7 butir 4 | lapor; semua fitur lain tetap jalan; notifikasi manual = fallback |
| Ukuran APK > 8 MB | M2/M5 | selidiki isi (kemungkinan debug symbols → pastikan `--release` + strip) |
| Keystore hilang | — | tidak bisa update tanpa uninstall; buat M2, salin ke 2 tempat |
| APK basi (sha file UI beda) | audit M6 | rebuild; pakai `scripts/audit.sh` sebagai gerbang, bukan ingatan |

## Riwayat & catatan nama folder

- **Nama folder:** proyek masih di `~/projects/aset-android` (VM103) — **nama folder dipertahankan sementara; rename menyusul**.
- **Rencana lama (produk aset/barcode, kartu `t_865f8eec`) dibuang (18 Des 2026):** M4 scan kamera/zxing-js, izin `CAMERA`, dan gerbang "0 INTERNET" tidak berlaku; diganti M4 NotificationListenerService, M5 harga UBS, izin `INTERNET` (ADR-006).
- **Mockup:** M3 mengacu `mockup/mockup.html` v2 + `mockup/README.md` (5 layar, tema Doctor Doom).
