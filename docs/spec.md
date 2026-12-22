---
tags: [spec, keuangan, android, rust]
status: selesai
created: 2026-12-18
judul: "Spec v1 — Aplikasi Keuangan Android (dompet, emas UBS, notifikasi otomatis)"
jenis: spec
project: keuangan
tanggal: 2026-12-18
---

# Spec v1 — Aplikasi Keuangan Android (keuangan)

Aplikasi Android pencatatan keuangan pribadi Sir: **Rust core + UI WebView JS**, offline-first, satu HP, tanpa server/akun. Isinya: dompet 4 akun (blu, Jago, GoPay, Tunai), kepemilikan emas batangan UBS, dan usulan transaksi dari notifikasi mutasi. Satu-satunya koneksi keluar: ambil harga emas UBS lewat HTTPS.
Tahap 1 (spec + ADR) selesai 2026-12-18; implementasi belum mulai. Alasan rute: [adr.md](adr.md). Dokumen lain: [architecture.md](architecture.md), [plan.md](plan.md), [design.md](design.md) (§1–§2 token Doctor Doom), `mockup/README.md` + `mockup/mockup.html` (mockup v2, disetujui Sir).
**Sumber:** kartu kanban `t_67b5853a` (keputusan Sir di diskusi) + mockup v2 + riset 18 Des 2026 (`riset/riset-harga-ubs-dan-notifikasi.md`) + pengukuran read-only VM103 2026-12-18 + dokumen lama untuk format & gerbang angka (isinya produk lama dibuang — §8).

## 1. Discovery

- **Pemakai:** Sir pribadi — satu orang, satu HP Android. Bukan produk publik, tidak ada pengguna lain.
- **Kebutuhan:** (a) catat pemasukan & pengeluaran harian lintas 4 akun; (b) catat kepemilikan emas UBS (gram + modal) lalu lihat nilai sekarang & selisihnya; (c) kurangi ketik manual — notifikasi mutasi blu/Jago/GoPay dibaca menjadi **usulan** yang Sir konfirmasi.
- **Lingkungan:** HP Android (minSdk 24, targetSdk 34). **Offline-first**: data di SQLite HP; boleh internet **hanya** untuk harga emas (dua host: `ubslifestyle.com`, fallback `pantauemas.id`); tanpa akun, server, sync, telemetri.
- **Kanal harga:** **UBS Lifestyle** (toko resmi UBS) — harga beli & buyback per 1 gram. Bukan UBS di Pegadaian/Galeri24 (kanal beda; selisih 1 g Rp81.200 [KLAIM riset §A]).
- **Izin:** `INTERNET` (harga emas) + "Akses notifikasi" lewat `NotificationListenerService` (diberikan manual oleh Sir di Pengaturan HP). Tanpa kamera, lokasi, kontak; tanpa `POST_NOTIFICATIONS` (app sendiri tidak mengirim notifikasi).
- **Sampel notifikasi:** baru 1 sampel asli — Jago uang masuk, EN: `You've received Rp126.000 from PT BUZZER INDONESIA. …` [TERVERIFIKASI riset §B2]. blu & GoPay belum ada sampel asli → aturan parse per app = backlog dengan pemicu sampel dari HP Sir (screenshot); teks mentah tetap ditampilkan + parse generik.
- **Lokasi kerja:** VM103; nama folder proyek lihat §8. Tidak ada wawancara/riset lapangan lain — jangan kutip angka pemakaian yang tak ada sumbernya.

## 2. PRD ringkas + NON-GOALS

**Masuk v1 (definisi selesai):**

| # | Fitur | Selesai bila |
|---|---|---|
| F1 | Beranda | total kekayaan (dompet + emas), saldo 4 akun, ringkasan emas (total gram, nilai sekarang, modal, selisih Rp & %), pemasukan/pengeluaran bulan ini, banner notifikasi perlu konfirmasi — semua dari satu panggilan `ringkasan` |
| F2 | Dompet | catat masuk/keluar (jenis, nominal, kategori, akun, tanggal, catatan); daftar + filter bulan & akun; edit & hapus dengan konfirmasi; saldo per akun terlihat |
| F3 | Emas (UBS) | catat kepemilikan (gram 3 desimal; harga beli **total** atau **per gram**; tanggal beli; catatan); daftar; nilai sekarang pakai harga buyback; selisih vs modal dalam Rp & % |
| F4 | Harga UBS | kartu harga hari ini: beli & buyback per 1 g, sumber "UBS Lifestyle", waktu ambil, tombol "Perbarui"; cache 1–2 jam; gagal → harga terakhir + label |
| F5 | Notifikasi otomatis | listener membaca notif package whitelist → usulan transaksi (teks mentah, arah, nominal, akun, kategori) → Sir **Catat / Abaikan**; dedupe; layar state izin belum aktif |
| F6 | Pengaturan | status izin akses notifikasi, perbarui harga emas, ekspor CSV, versi |
| F7 | Ekspor CSV | semua tabel → satu file CSV (satu-satunya backup) |

**Keputusan spec (dipilih di sini, bisa ditinjau saat implementasi):**

- Emas dinilai dengan harga **buyback** (nilai jual kembali), bukan harga beli — itu uang yang benar-benar diterima kalau dijual.
- 4 akun tetap di v1: `blu`, `Jago`, `GoPay`, `Tunai`; tambah/hapus akun = backlog.
- Kategori: teks bebas + 8 saran default (Makan, Transport, Belanja, Tagihan, Gaji, Transfer, Hiburan, Kesehatan) — mengikuti mockup.
- Notifikasi **tidak pernah auto-catat** — selalu usulan yang dikonfirmasi Sir (salah ketuk mahal).
- Saldo awal: kolom `saldo_awal` ada (default 0), **tanpa UI di v1**; isi awal lewat transaksi masuk berkategori "Saldo awal".
- CSV masuk v1 — tanpa server/sync, HP rusak = data hilang.
- Harga: cache dianggap segar **120 menit**; tombol "Perbarui" memaksa fetch.
- Tema UI Doctor Doom (design.md §1–§2) — ditetapkan Sir.

**NON-GOALS (sengaja tidak dibuat):**

| Tidak dibuat | Alasan |
|---|---|
| Multi-user / akun / login | Satu pemakai, data di HP — autentikasi tidak menjawab masalah nyata |
| Cloud sync / server | Bertentangan dengan offline-first; menambah biaya, akun, dan permukaan risiko; backup = CSV |
| iOS | Sir tidak punya perangkat Apple |
| Budgeting / anggaran bulanan | Belum diminta; butuh data historis dulu (backlog) |
| Hutang / piutang | Bukan kebutuhan v1; menambah model + layar baru |
| Saham / reksadana / kripto | Di luar lingkup "dompet + emas UBS" |
| Rekonsiliasi bank otomatis tanpa notif (open banking / API bank) | Butuh akun bisnis, biaya, kredensial bank — ditolak (ADR-005) |
| Barcode / pencatatan aset fisik | Produk lama; dibuang di v2 (lihat §8) — bukan kebutuhan keuangan |
| Enkripsi DB (SQLCipher) | Data keuangan pribadi di HP terkunci; kunci hilang = data hilang; tambah dependency |
| Widget / laporan PDF / impor CSV | Tidak diminta; backlog dengan pemicu (§6) |

## 3. Data model

SQLite satu file `keuangan.db` di direktori data app (`getFilesDir()`); path diberikan Java ke Rust saat `nativeInit`. `PRAGMA user_version = 1`, `foreign_keys = ON`, `journal_mode = WAL`. Migrasi hanya `ALTER TABLE … ADD COLUMN` idempoten; tanpa operasi destruktif tanpa ekspor CSV lebih dulu. Semua timestamp audit UTC ISO-8601 `YYYY-MM-DDTHH:MM:SSZ`; kolom `tanggal`/`tanggal_beli` = tanggal lokal pilihan Sir `YYYY-MM-DD`.

**Tabel `akun`** (seed 4 baris di migrasi; `id` 1–4 urut blu, Jago, GoPay, Tunai):

| Kolom | Tipe | Aturan |
|---|---|---|
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT |
| `nama` | TEXT | NOT NULL, UNIK (`COLLATE NOCASE`) — `blu`, `Jago`, `GoPay`, `Tunai` |
| `saldo_awal` | INTEGER | NOT NULL DEFAULT 0, `CHECK (saldo_awal >= 0)` — rupiah penuh |
| `urutan` | INTEGER | NOT NULL DEFAULT 0 |
| `aktif` | INTEGER | NOT NULL DEFAULT 1, `CHECK (aktif IN (0,1))` |
| `created_at` | TEXT | NOT NULL |

**Tabel `transaksi`:**

| Kolom | Tipe | Aturan |
|---|---|---|
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT |
| `jenis` | TEXT | NOT NULL, `CHECK (jenis IN ('masuk','keluar'))` |
| `nominal` | INTEGER | NOT NULL, `CHECK (nominal BETWEEN 1 AND 999999999999)` — rupiah penuh, tanpa sen |
| `kategori` | TEXT | NOT NULL, `CHECK (length(trim(kategori)) BETWEEN 1 AND 60)` |
| `akun_id` | INTEGER | NOT NULL, `REFERENCES akun(id)` |
| `tanggal` | TEXT | NOT NULL, `YYYY-MM-DD` (tanggal lokal) |
| `catatan` | TEXT | NOT NULL DEFAULT '' (0–200 karakter) |
| `sumber` | TEXT | NOT NULL DEFAULT 'manual', `CHECK (sumber IN ('manual','notif'))` |
| `created_at`, `updated_at` | TEXT | NOT NULL, UTC ISO-8601 |

Index: `idx_transaksi_tanggal (tanggal DESC)`, `idx_transaksi_akun_tanggal (akun_id, tanggal DESC)`.

**Tabel `emas`:**

| Kolom | Tipe | Aturan |
|---|---|---|
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT |
| `gram_mg` | INTEGER | NOT NULL, `CHECK (gram_mg BETWEEN 1 AND 10000000)` — gram × 1000 (3 desimal) |
| `harga_per_gram` | INTEGER | NOT NULL, `CHECK (harga_per_gram > 0)` |
| `modal_total` | INTEGER | NOT NULL, `CHECK (modal_total > 0)` — total dibayar; acuan selisih |
| `tanggal_beli` | TEXT | NOT NULL, `YYYY-MM-DD` |
| `catatan` | TEXT | NOT NULL DEFAULT '' |
| `created_at`, `updated_at` | TEXT | NOT NULL |

Index: `idx_emas_tanggal (tanggal_beli DESC)`.
Normalisasi input: mode **total** → `modal_total = harga`, `harga_per_gram = round(modal_total × 1000 / gram_mg)`; mode **per gram** → `harga_per_gram = harga`, `modal_total = round(harga_per_gram × gram_mg / 1000)`.

**Tabel `harga_emas`** (append-only; baris terbaru = harga terpakai):

| Kolom | Tipe | Aturan |
|---|---|---|
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT |
| `diambil_at` | TEXT | NOT NULL, UTC ISO-8601 (waktu HP) |
| `harga_beli` | INTEGER | NOT NULL, `CHECK (harga_beli > 0)` — per 1 gram |
| `harga_buyback` | INTEGER | NOT NULL, `CHECK (harga_buyback > 0)` — per 1 gram |
| `sumber` | TEXT | NOT NULL, `CHECK (sumber IN ('ubslifestyle','pantauemas'))` |
| `halaman_tanggal` | TEXT | NULL — label tanggal di halaman (mis. `18 December 2026`) |
| `url` | TEXT | NOT NULL |

Index: `idx_harga_diambil (diambil_at DESC, id DESC)`.

**Tabel `notif_usulan`:**

| Kolom | Tipe | Aturan |
|---|---|---|
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT |
| `package` | TEXT | NOT NULL — package asal notifikasi |
| `app` | TEXT | NOT NULL — label `blu` / `Jago` / `GoPay` / `Gojek` |
| `judul` | TEXT | NOT NULL DEFAULT '' |
| `teks` | TEXT | NOT NULL |
| `teks_mentah` | TEXT | NOT NULL — judul + newline + teks apa adanya |
| `waktu_notif` | TEXT | NOT NULL, UTC ISO-8601 (dari `Notification.when`) |
| `tanggal_usulan` | TEXT | NOT NULL, `YYYY-MM-DD` lokal |
| `arah` | TEXT | NULL, `CHECK (arah IN ('masuk','keluar'))` |
| `nominal` | INTEGER | NULL, `CHECK (nominal IS NULL OR nominal BETWEEN 1 AND 999999999999)` |
| `akun_id` | INTEGER | NULL, `REFERENCES akun(id)` |
| `kategori` | TEXT | NULL |
| `merchant` | TEXT | NULL |
| `status` | TEXT | NOT NULL DEFAULT 'menunggu', `CHECK (status IN ('menunggu','dicatat','diabaikan'))` |
| `transaksi_id` | INTEGER | NULL, `REFERENCES transaksi(id) ON DELETE SET NULL` |
| `hash` | TEXT | NOT NULL UNIK — sha256(package + `\x1f` + judul + `\x1f` + teks + `\x1f` + bucket 10 menit epoch) |
| `created_at` | TEXT | NOT NULL, UTC ISO-8601 |
| `decided_at` | TEXT | NULL, UTC ISO-8601 |

Index: `ux_notif_hash` (UNIQUE di `hash`), `idx_notif_status (status, waktu_notif DESC)`.

## 4. Aturan

- **Nominal:** integer rupiah penuh (tanpa sen). Input UI menerima angka tanpa pemisah, titik ribuan, dan koma desimal maks 2 digit (`5050000`, `5.050.000`, `5.050.000,50`, `Rp5.050.000`); satu normalisasi bersama di UI dan Rust (`parse_nominal_teks`): titik = pemisah ribuan hanya bila tiap grup 3 digit, koma = desimal, desimal dibulatkan half up ke rupiah terdekat (`,50` → naik). Ditolak: kosong, huruf, negatif, `5.05.0`, `5,000,000`, `5,123`. Field menampilkan titik ribuan otomatis saat mengetik, tapi yang dikirim ke bridge tetap integer. Validasi `1 ≤ nominal ≤ 999.999.999.999`. Parser notif menormalkan `Rp126.000` → `126000` (buang pemisah ribuan; buang akhiran `,00` / `.00`).
- **Tanggal:** `tanggal` disimpan `YYYY-MM-DD` lokal (zona waktu HP; default hari ini); filter bulan = `substr(tanggal, 1, 7)`. Timestamp audit selalu UTC ISO-8601.
- **Saldo dihitung, tidak disimpan:** `saldo(akun) = saldo_awal + Σ(nominal masuk) − Σ(nominal keluar)`. `total_kekayaan = Σ saldo akun + Σ(gram_mg × harga_buyback) / 1000` (dibulatkan ke rupiah terdekat).
- **Selisih emas:** `nilai_sekarang = Σ(gram_mg × harga_buyback) / 1000`; `selisih = nilai_sekarang − Σ modal_total`; `persen = selisih / Σ modal_total × 100` (2 desimal, tampil koma; modal 0 → "—").
- **Kebulatan gram 3 desimal:** input menerima koma atau titik desimal; `gram_mg = round(gram × 1000)`; tolak `≤ 0` atau `> 10.000 g`; tampilan membuang nol belakang (10 g tampil "10", 0,5 g tampil "0,5").
- **Kategori & akun:** kategori wajib (trim, 1–60 karakter), saran default + nilai yang pernah dipakai; `akun_id` wajib valid (FK).
- **Harga emas:** cache segar ≤ **120 menit**. Buka layar Emas → `hargaEmas {paksa:false}` (fetch hanya bila belum ada/basi). Tombol "Perbarui" → `paksa:true`. Gagal → tetap tampilkan baris `harga_emas` terakhir dengan label "Memakai harga terakhir <waktu>". Sumber utama: `GET https://ubslifestyle.com/harga-buyback-hari-ini/` (tanpa key; UA browser biasa) → cari baris tabel "1 Gram": td ke-2 = harga beli, td ke-3 = buyback (hanya digit). Gagal (jaringan / HTTP ≠ 200 / struktur berubah) → 1x fallback `GET https://pantauemas.id/api/latest?location=UBS` → `"1".price_idr` = beli, `_buyback.price_idr` = buyback [TERVERIFIKASI riset §A1, §A3]. Keduanya gagal → state gagal (harga terakhir + label). UI selalu menulis sumber "UBS Lifestyle (ubslifestyle.com)" dan waktu ambil lokal.
- **Notifikasi:** whitelist package — blu `com.bcadigital.blu`, Jago `com.jago.digitalBanking`, GoPay `com.gojek.gopay`, Gojek `com.gojek.app`; package lain diabaikan. Baca gabungan judul + teks (judul bisa kosong). Regex nominal `(?i)(?:rp\.?\s*|idr\s*)([0-9][0-9.,]*)`; nominal = angka pertama yang cocok. Arah: kata masuk (ID/EN) — masuk, diterima, menerima, bertambah, dikreditkan, received, credited, top up berhasil; keluar — keluar, dibayar, membayar, terkirim, dikirim, pembayaran, transfer ke, didebet, transferred, sent, payment. Arah/nominal tidak jelas → usulan tetap disimpan dengan `arah`/`nominal` NULL; Sir melengkapi saat konfirmasi. **Pengecualian promosi:** notifikasi yang memuat penanda promosi/marketing (promo, diskon, cashback, voucher, B1G1, bonus, penawaran, bluExtraCash) tanpa nominal terbaca DAN tanpa kata mutasi (masuk/keluar, mengirim, transfer) DITOLAK (`INVALID_INPUT`, 0 baris) — bukan disimpan lalu diabaikan. Tutup 2xx dari usulan: **Catat** → `transaksiSimpan` dengan `usul_id` (transaksi `sumber='notif'`, usulan `dicatat` + `transaksi_id`); **Abaikan** → status `diabaikan`. Usulan `dicatat` tidak kembali `menunggu` kalau transaksinya dihapus.
- **Dedupe:** `hash` seperti data model (bucket 10 menit) + cek 10 menit ke belakang untuk isi sama (package+judul+teks); duplikat membuat **0** baris baru tanpa error.
- **Izin:** status "Akses notifikasi" dicek dari `Settings.Secure.getString(cr, "enabled_notification_listeners")` memuat `com.liinz.keuangan` (helper Java). Layar Notifikasi: state izin belum aktif menampilkan 3 langkah + tombol buka `Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS`. `POST_NOTIFICATIONS` tidak diminta.

## 5. Risiko + rencana cadangan

| # | Risiko | Tanda / uji | Cadangan |
|---|---|---|---|
| R1 | Format notifikasi berubah (app update) | parser menghasilkan NULL / nominal salah; uji fixture tiap app | Regex per app terpisah; selalu simpan teks mentah; parse generik tetap jalan; Sir lengkapi di dialog Catat; rule app rusak dinonaktifkan tersendiri |
| R2 | Halaman UBS berubah / Cloudflare / blokir | parse 0 baris, HTTP ≠ 200, timeout 8 dtk | 1x fallback pantauemas.id (jeda 2 dtk); lalu harga terakhir + label "Memakai harga terakhir …"; > 24 jam → label "harga mungkin basi"; input manual = backlog |
| R3 | Teks notif disembunyikan di layar kunci (Android 15, konten sensitif) | listener menerima teks kosong/terpotong saat HP terkunci | Uji di HP Sir saat terkunci (M7); teks kosong → tidak buat usulan; minta Sir buka kunci / ubah setelan HP |
| R4 | Izin akses notifikasi dicabut / listener dimatikan sistem | cek `enabled_notification_listeners` tiap layar dibuka | State "izin belum aktif" + tombol ke Pengaturan HP; banner di Beranda |
| R5 | Notif memuat >1 nominal (mis. "bayar Rp45.000, sisa Rp328.000") | nominal usulan salah di fixture | Ambil angka pertama setelah kata kunci; Sir bisa koreksi di dialog Catat sebelum simpan |
| R6 | Data hilang (HP rusak/hilang) | — | Ekspor CSV berkala + salin keluar HP; pengingat backup = backlog |
| R7 | Keystore hilang → update tak bisa menimpa (harus uninstall) | — | Keystore sama tiap rilis; password file mode 600; disimpan 2 tempat di luar repo |
| R8 | RAM VM103 kecil untuk kompilasi | pengukuran 2026-12-18: 3.187 MB total, 2 vCPU, disk sisa 19 GB; belum ada JDK 17/NDK/target/cargo-ndk | Semua di kartu M0; puncak RSS `cargo` < 1,5 GB (catat `/usr/bin/time -v`); lewat → block |
| R9 | Harga bisa tertinggal dari label tanggal halaman | jam di halaman = jam JS, bukan waktu update [TERVERIFIKASI riset §A1] | Selalu tampilkan "diambil <waktu ambil HP>"; jangan pakai jam halaman sebagai bukti kesegaran |

## 6. Backlog + pemicu

| Item | Pemicu dikerjakan |
|---|---|
| Rules blu & GoPay (masuk / keluar / QRIS) | sampel notifikasi asli dari HP Sir diterima (screenshot; minimal masuk + keluar + QRIS per app) |
| Rules Jago keluar / QRIS / bahasa Indonesia | sampel dari HP Sir diterima |
| Kelola kategori (ubah default / tambah) | kategori perlu diubah > 1× dalam sebulan |
| Anggaran bulanan | diminta Sir setelah ≥ 2 bulan data |
| Impor CSV (restore) | ganti HP atau data hilang |
| Multi-akun mata uang / akun valas | ada dana non-IDR |
| Tambah / hapus akun | ada akun selain 4 bawaan |
| Ubah / hapus kepemilikan emas | salah catat emas pertama kali (mockup v2 belum punya) |
| Input harga emas manual | kedua sumber harga gagal > 24 jam |
| Cari transaksi | daftar > 500 transaksi |
| Pengingat backup terjadwal | belum ekspor > 30 hari |
| Grafik / riwayat harga emas | ada kebutuhan lihat tren |
| Widget / shortcut catat cepat | diminta Sir |
| Saldo awal via UI | perlu cocokkan saldo bank tanpa transaksi awal |
| Enkripsi DB | ada data yang dinilai sensitif |

## 7. Gerbang angka untuk kartu implementasi

1. **Bridge:** 10 method (architecture §4) mengembalikan amplop JSON valid; ≥ 14 aksi uji (CRUD transaksi, emas, ringkasan, notif, exportCsv) tanpa exception di logcat.
2. **Validasi:** nominal 0 / negatif / > 999.999.999.999 → `INVALID_INPUT`; tanggal bukan `YYYY-MM-DD` → ditolak; kategori kosong → ditolak; `akun_id` asing → ditolak (FK).
3. **Saldo:** data uji 8 transaksi (2 akun) → saldo = `saldo_awal` + Σ masuk − Σ keluar; skema tidak punya kolom `saldo` (grep DDL = 0).
4. **Gram:** input `0,5` / `2.5` / `0,001` → `gram_mg` 500 / 2500 / 1; 4 desimal dibulatkan ke 3 dan dicatat; 0 ditolak. Selisih Rp & % cocok hitungan manual untuk 3 kasus (untung / rugi / modal 0 → "—").
5. **Harga:** fixture HTML UBS asli (**19 Des 2026**, halaman berlabel `19 December 2026`) → beli **2303400** / buyback **2162000**; fixture JSON pantauemas (`ts` = 2026-12-19) → nilai sama. *(Angka 18 Des 2026 — 2293800 / 2155000 — hanya contoh lama: fixture diambil ulang saat halaman UBS berganti harga. Lihat audit M6 catatan C3.)* HTTP 500 → fallback jalan; keduanya gagal → `{status:"gagal"}` + harga terakhir; cache < 120 menit → **0** request HTTP (hitung di test); `paksa:true` → 1 request.
6. **Notifikasi:** fixture teks Jago asli → usulan `arah=masuk`, `nominal=126000`, `akun=Jago`; teks tanpa nominal → usulan `arah=NULL`, `nominal=NULL`, `teks_mentah` utuh; package asing → 0 baris; notif sama 2× dalam 10 menit → 1 baris; Catat → transaksi `sumber='notif'` + status `dicatat`; Abaikan → 0 transaksi.
7. **Izin & manifest:** `aapt2 dump permissions` → **ada** `INTERNET`; **tidak ada** `CAMERA`, `POST_NOTIFICATIONS`, `ACCESS_FINE_LOCATION`, `READ_CONTACTS`, `READ_SMS`; service `NotifListener` punya `BIND_NOTIFICATION_LISTENER_SERVICE` + intent-filter `NotificationListenerService` (grep manifest).
8. **APK:** `apksigner verify` = Verifies; badging `com.liinz.keuangan`, versionCode 1, versionName 1.0, minSdk 24, targetSdk 34; ukuran target ≤ 6 MB (> 8 MB selidiki); hanya `lib/arm64-v8a/libkeuangan_core.so`; sha256 file HTML/CSS/JS di APK = sha sumber.
9. **UI headless (bridge di-mock, 0 `console.error`):** ≥ 24 test case lulus — 5 layar render, state kosong / izin-belum / harga-gagal / notif-kosong / konfirmasi, filter bulan & akun, validasi form, tanpa overflow horizontal di 360×640 & 412×915, target sentuh ≥ 44 px, kontras pasangan teks ≥ 4,5:1 (design.md §2.1).
10. **CSV:** data uji (4 akun, 3 transaksi, 2 emas, 2 harga, 2 usulan) → 1 file berisi blok `#akun`, `#transaksi`, `#emas`, `#harga_emas`, `#notif_usulan`; jumlah baris data tiap blok = jumlah baris DB; nilai berisi koma/quote/newline di-quote RFC 4180; file terbuka di spreadsheet; `rows` di respons cocok.
11. **Sideload HP Sir (tidak bisa diklaim headless):** terpasang; tambah transaksi; catat emas; harga terbarui; izin akses notifikasi aktif; notif asli → usulan; Catat → transaksi; tutup–buka data tetap — status "belum teruji" sampai Sir melaporkan (M7).

## 8. Riwayat & catatan nama folder

- **Nama folder:** proyek masih di `~/projects/aset-android` (VM103) — **nama folder dipertahankan sementara; rename menyusul**. Nama produk di dokumen & APK: `keuangan` (package `com.liinz.keuangan`, crate `keuangan_core`, DB `keuangan.db`).
- **Produk lama "aset/barcode" dibuang (18 Des 2026):** fitur pencatatan aset + scan barcode, izin `CAMERA`, zxing-js, dan "tanpa `INTERNET`" dari dokumen lama (kartu `t_865f8eec`) tidak berlaku. Yang dipertahankan: rute Rust+WebView, build tanpa Gradle, format dokumen, dan gerbang angka.
- **Mockup:** v1 (4 layar aset) diganti mockup v2 (5 layar keuangan, tema Doctor Doom) yang disetujui Sir; `design.md` §4 lama sudah ditandai diganti.
- **Izin berubah:** `INTERNET` kini dipakai (hanya harga emas, ADR-006); `CAMERA` dihapus.
