---
tags: [rilis, keuangan, android, rust]
status: selesai
created: 2026-12-20
judul: "Catatan rilis v1.1 (2) — aplikasi Keuangan"
jenis: rilis
project: keuangan
tanggal: 2026-12-23
---

# Catatan rilis Sceatt v1.1 (2)

**Versi:** 1.1 · **versionCode:** 2 · **Tanggal:** 2026-12-23
**APK:** `dist/rilis/keuangan-1.1-2.apk` (= aset GitHub release `v1.1`)
**Ukuran:** 2.499.897 byte (2,384 MB)
**sha256:** `3cf2d399f0c7817c197cb8bfba0986b9caf3161cde52dba1a280e489c5dec2fb`
**SHA256SUMS:** `dist/rilis/SHA256SUMS` (`sha256sum -c` → OK)

## Apa yang baru sejak v1.0 (1)

**Fitur**
- **Laporan: pembanding bulan ini vs bulan lalu** — kartu "Vs bulan lalu" di `#/laporan`: selisih Rp + persen, panah ▲/▼/=, warna naik/turun; blok `#pembanding` di ekspor CSV laporan. Detail di bagian fitur di bawah.
- **Widget Beranda 2×1** "Total aset" di layar utama (tanpa AndroidX; diperbarui saat app memanggil bridge, bukan berkala).
- **Target tabungan** — kartu progres di Beranda + layar `#/target` (target nominal/tenggat, sumber progres simpanan atau setoran manual, perkiraan tanggal tercapai).
- **Draft form otomatis** — isian form tidak hilang saat pindah aplikasi (draft 24 jam, strip "Draft dipulihkan" + tombol buang); rute terakhir dipulihkan saat reload.
- **Beranda** — header "Keuangan" di appbar dihapus; tinggal ikon lonceng notifikasi + pengaturan.
- Anggaran, utang & piutang, transaksi berulang, backup/restore lokal, ekspor CSV semua tabel.

**Perbaikan**
- Emas: modal 2 g Rp5.050.000 dihitung benar (nominal bertitik dibaca dari input emas, bukan form transaksi).
- Layout 360 px & 412 px: tanpa overflow horizontal, target sentuh ≥44 px, kontras teks ≥4,5:1 (audit layout uji UI).

**Keamanan & sideload**
- Izin APK tepat satu: `INTERNET` (hanya harga emas, HTTPS); data hanya di HP (`allowBackup=false`), tanpa akun/server/sync/telemetri; keystore + password tidak ada di repo.
- Dipasang manual (sideload): aktifkan "Install unknown apps" untuk File Manager/browser; kalau Play Protect memperingatkan, pilih tetap lanjut.
- Update menimpa app lama hanya bila keystore sama; beda keystore → harus uninstall dulu (data hilang → ekspor CSV dulu).

**Syarat:** Android 7.0+ (API 24), HP 64-bit `arm64-v8a` (32-bit tidak didukung).

**Uji:** `cargo test` 111 lulus / 0 gagal; uji UI headless 1048 lulus / 0 gagal; `scripts/audit.sh` LULUS (versionCode 2, versionName 1.1, apksigner Verifies v2+v3).

## Riwayat: catatan rilis v1.0 (1) — 2026-12-20

**Versi:** 1.0 · **versionCode:** 1 · **Tanggal:** 2026-12-20
**APK:** `dist/rilis/keuangan-1.0-1.apk`
**Ukuran:** 2.331.410 byte (2,223 MB)
**sha256:** `4648bde8ca3c553209d05d3aa6a6d3c944d46567e6b3d305d3ee37341d1a0c4f`
**SHA256SUMS:** `dist/rilis/SHA256SUMS` (`sha256sum -c` → OK)

> Catatan: angka di atas diukur ulang 2026-12-20 12:15 pada APK final di VM103 (build setelah perbaikan emas: modal benar, edit/hapus, harga per pecahan). APK kandidat yang diaudit M6 (`109cf8db…`, 2.597.650 byte) digantikan build yang sama setelah strip `.so` (kartu t_e17d5015). Gerbang audit dijalankan ulang pada APK final dan LULUS.

## Fitur: Laporan — pembanding bulan ini vs bulan lalu (2026-12-23)

- Permintaan Sir: di layar Laporan, pemasukan & pengeluaran bulan terpilih dibanding bulan sebelumnya (naik/turun).
- Rust `rust/src/laporan.rs`: struct `Pembanding { bulan, pemasukan, pengeluaran, saldo }` + field `Laporan.sebelum` (`bulan` = `geser_bulan(&bulan, -1)`); bulan lalu tanpa transaksi → angka 0 (bukan null). `export_csv` menambah blok `#pembanding` (header `bulan,pemasukan,pengeluaran,saldo` + satu baris) setelah `#laporan_bulanan`; blok `#kategori`/`#tren` tetap.
- UI `#/laporan`: kartu "Vs bulan lalu (Nov 2026)" di bawah ringkasan — baris Pemasukan & Pengeluaran, masing-masing bulan ini, bulan lalu, selisih Rp bertanda +/−, panah ▲/▼/=, persen selisih 1 desimal (dasar 0 → "—"), dan catatan "Bulan lalu belum ada data" bila bulan lalu keduanya 0. Selisih & persen dihitung di UI (`persenSelisih`, `barisBanding`), Rust hanya kirim angka mentah. Warna pakai token `.up` (cloak) / `.down` (danger) / `--muted`: pemasukan naik hijau, turun merah; pengeluaran naik merah, turun hijau.
- Uji: `cargo test` 111 lulus / 0 gagal (102 core + 9 backup), termasuk 4 test pembanding baru (isi, bulan lalu kosong, Januari → Desember tahun lalu, bulan lalu tanpa pemasukan) + test CSV diperbarui untuk blok `#pembanding`. Uji UI headless 1048 lulus / 0 gagal (28 assert baru: teks selisih/persen, panah, kelas warna, 360 px tanpa overflow; negatif: panah dibalik → 6 assert gagal).
- APK: 2.499.897 byte (2,384 MB), sha256 `865ed2e45a9ff890bf2424abb3c0bdfa4b7eb137970b820d1a283024e82f4570`; `scripts/audit.sh` LULUS. Termasuk dalam rilis v1.1 di atas.

## Fitur: Widget Beranda di layar utama (2026-12-22)

- Widget 2×1 (`WidgetProvider extends AppWidgetProvider`, tanpa AndroidX): total aset besar + baris kecil `Dompet … · Emas … · Simpanan …`, latar pelat besi (surface + garis border, radius 2dp). Ketuk → buka app.
- Data dibaca langsung dari DB tanpa Activity: `nativeInit` (idempoten) → `nativeCall("ringkasan", {bulan, tanggal})` di thread latar (`goAsync`), lewat `org.json` bawaan Android. Tidak ada method bridge baru.
- Pembaruan: `onUpdate` (tambah widget / reboot / resize) + broadcast internal dari `NativeBridge.call` setelah panggilan bridge sukses, dibatasi 1×/detik. `updatePeriodMillis=0` (tanpa pembaruan berkala).
- `res/xml/widget_info.xml` (2×1, `targetCellWidth=2`, `targetCellHeight=1`), `res/layout/widget_beranda.xml`, `res/drawable/widget_latar.xml`, `res/values/colors.xml`; manifest: receiver `exported=true` + meta-data `android.appwidget.provider`.
- Uji: `scripts/test-widget.sh` (logika murni `WidgetTeks` di JVM) 13 lulus / 0 gagal; `scripts/audit.sh` ditambah gerbang 4b (receiver, exported, aksi APPWIDGET_UPDATE, meta-data, `updatePeriodMillis=0`, 2×1, layout/drawable/id ada di APK, 2 TextView) → LULUS.
- APK: 2.495.801 byte (2,380 MB), sha256 `437319d73daba570baafc9c40adc2d6c7ffd3a2c1cc218c8984c1c7a98d237cc` (build final 2026-12-22; `apksigner` memakai waktu tanda tangan sehingga build ulang bisa mengubah sha). `cargo test` 98 lulus; uji UI headless 986 lulus / 0 gagal.

## Perubahan: header "Keuangan" dihapus dari Beranda (2026-12-22)

- Permintaan Sir: judul besar "Keuangan" di appbar Beranda mengganggu → dihapus (`android/assets/index.html`). Appbar Beranda kini hanya dua ikon (lonceng notifikasi + pengaturan) rata kanan (`.appbar--tanpa-judul{justify-content:flex-end}` di `app.css`); tinggi appbar tetap 56 px, konten mulai tepat 16 px di bawahnya.
- Aksesibilitas: `#scr-beranda` memakai `aria-label="Beranda"` (tidak lagi `aria-labelledby="h-beranda"` karena `h-beranda` ikut dihapus). `<title>Keuangan</title>` dan nama aplikasi di Pengaturan/notifikasi tetap.
- Uji UI headless ditambah 6 assert (header hilang dari appbar, tanpa h1/appbar__title, ikon tetap `#/notifikasi` + `#/pengaturan`, `aria-label` Beranda, teks "Keuangan" tak tampil di layar utama, appbar 56 px, jarak konten 16 px) → 992 lulus / 0 gagal. Negatif: h1 dikembalikan sementara → 3 assert gagal (terbukti menangkap regresi).
- `cargo test` 97 lulus (9 backup + 88 core). `scripts/build.sh` + `scripts/audit.sh` LULUS.
- APK: 2.495.801 byte (2,380 MB), sha256 `96309bec4cd0737901f4128e22d97c837f2aa7e6d44e754afde68c1897f26788` (`dist/keuangan-1.0-1.apk` = `dist/rilis/keuangan-1.0-1.apk`, `SHA256SUMS` OK).

## Fitur: Target tabungan (2026-12-22)

- Tabel `target` + `target_setoran` (skema v8): nama, nominal target, tanggal target opsional, sumber progres (`simpanan_id` atau setoran manual), `aktif`.
- Bridge: `targetList`, `targetSimpan`, `targetHapus`, `targetSetor`, `targetSetorHapus` (total 42 method). Progres dihitung Rust: `tersimpan = min(terkumpul, nominal_target)`, `persen` 1 desimal di-cap 100; `terkumpul` tetap dilaporkan apa adanya. Sumber simpanan = pokok simpanan (bunga tidak dihitung); sumber manual = Σ setoran.
- Perkiraan tanggal tercapai (sumber manual): `laju = terkumpul / hari sejak setoran pertama`, `hari_lagi = ceil(sisa / laju)`; NULL bila tercapai / tanpa setoran / sumber simpanan.
- UI: kartu "Target tabungan" di Beranda (hanya target aktif) dengan bar progres, sisa, tenggat, dan perkiraan; layar `#/target` + form `#/target/baru|:id` dengan pilihan sumber, setoran manual (tambah/hapus), aktif/nonaktif, hapus target. Target tidak mengubah `total_kekayaan`.

## Perubahan r5+ (2026-12-20): draft form tidak hilang saat pindah aplikasi

Dulu: ketik di form → pindah ke aplikasi lain → Android boleh mematikan proses → kembali: WebView reload, isian hilang. Sekarang:

- **Draft otomatis.** Setiap isian form (transaksi baru/ubah, emas baru/ubah, simpanan baru/ubah) ditulis ke `localStorage` per detik ketikan, dengan kunci per form + id: `keuangan.draft.tx.baru`, `keuangan.draft.tx.<id>`, `keuangan.draft.emas.baru`, `keuangan.draft.simpanan.<id>`, dan seterusnya.
- **Umur 24 jam.** Draft lebih tua dari 24 jam dibuang saat dibaca, jadi isian kuno tidak muncul mengejutkan. Kunci rute terakhir (`keuangan.rute`) juga ikut umur ini.
- **Dipulihkan + bisa dibuang.** Saat form dibuka lagi, field (termasuk pilihan akun, jenis, dan mode harga) dipulihkan dan muncul strip "Draft dipulihkan (… menit/jam lalu)" dengan tombol "Buang draft".
- **Rute terakhir dipulihkan.** Reload tanpa hash kembali ke layar terakhir, bukan selalu Beranda.
- **Dihapus setelah Simpan sukses, Hapus, atau dibuang user.**
- `AndroidManifest.xml`: `MainActivity` kini `android:configChanges="orientation|screenSize|keyboardHidden"` supaya rotasi/resize tidak membuat ulang Activity — pelengkap, bukan pengganti draft (proses tetap bisa dimatikan).
- APK baru: 2.364.178 byte, sha256 `bc1fd8c244b2a3c2988801b2458f6f70db267ebe01b84ae906055918790b7f5d`; `scripts/audit.sh` LULUS, uji UI headless 547 lulus / 0 gagal, `cargo test` 57 lulus / 0 gagal.

## Isi (fitur F1–F7)

| # | Fitur | Apa yang bisa dilakukan |
|---|---|---|
| F1 | Beranda | Total kekayaan (dompet + emas), saldo 4 akun, ringkasan emas (gram, nilai sekarang, modal, selisih Rp & %), pemasukan/pengeluaran bulan ini, banner usulan notifikasi. |
| F2 | Dompet | Catat masuk/keluar (jenis, nominal, kategori, akun, tanggal, catatan); daftar dengan filter bulan & akun; edit & hapus dengan konfirmasi; saldo per akun. |
| F3 | Emas (UBS) | Catat kepemilikan (gram 3 desimal; harga beli total atau per gram; tanggal beli; catatan); daftar; ubah & hapus dengan konfirmasi; nilai sekarang pakai harga buyback per pecahan (2,5 g = 2 g + 0,5 g); selisih vs modal dalam Rp & %. |
| F4 | Harga UBS | Kartu harga beli & buyback per 1 g, sumber "UBS Lifestyle", waktu ambil, tombol "Perbarui"; gagal → harga terakhir + label. Semua pecahan (1 g, 2 g, …) disimpan untuk valuasi. |
| F5 | Notifikasi otomatis | Listener membaca notifikasi mutasi dari package whitelist → usulan transaksi (teks mentah, arah, nominal, akun, kategori) → Sir **Catat / Abaikan**; dedupe; layar state izin belum aktif. |
| F6 | Pengaturan | Status izin akses notifikasi, perbarui harga emas, ekspor CSV, versi. |
| F7 | Ekspor CSV | Semua tabel → satu file CSV (satu-satunya backup). |

## Cara pasang (sideload)

1. Salin `keuangan-1.1-2.apk` ke HP (USB/MTP, atau unduh langsung ke HP) lalu ketuk file-nya.
2. Saat pertama kali, Android minta izin **"Install unknown apps"** untuk app sumber (File Manager / browser):
   - Android 8+: Pengaturan → Aplikasi → (app yang membuka APK) → **Install unknown apps** → aktifkan.
   - Android 7: Pengaturan → Keamanan → **Unknown sources** → aktifkan.
3. Ketuk **Install**. Kalau muncul peringatan Play Protect, pilih tetap lanjut.
4. Buka app **Sceatt**.
5. Untuk fitur notifikasi otomatis: buka tab **Notifikasi** → tombol ke Pengaturan HP → **Akses notifikasi** → aktifkan untuk **Sceatt** → kembali ke app.

**Syarat:** Android 7.0 (API 24) ke atas, HP 64-bit (`arm64-v8a`). HP 32-bit (`armeabi-v7a`) tidak didukung.
**Update:** APK baru bisa menimpa app lama hanya bila keystore sama (keystore tidak berubah). Beda keystore → harus uninstall dulu (data hilang → ekspor CSV dulu!).

## Cara backup

- Buka **Pengaturan** → tombol **Ekspor CSV**.
- Satu file CSV berisi semua tabel: `#akun`, `#transaksi`, `#emas`, `#harga_emas`, `#notif_usulan` (format RFC 4180).
- File disimpan di HP, lalu salin keluar (USB/MTP atau kirim ke diri sendiri). Ini satu-satunya backup: tanpa server/sync, HP rusak = data hilang. Lakukan berkala.

## Batasan v1

- **Rules per-app blu & GoPay** (masuk/keluar/QRIS) masih **backlog** — perlu sampel notifikasi asli dari HP Sir dulu. Teks notifikasi tetap ditampilkan apa adanya + parse generik; Sir bisa koreksi di dialog Catat sebelum simpan.
- **Harga emas butuh internet.** Tanpa koneksi: harga terakhir dipakai dengan label "Memakai harga terakhir …"; kalau belum ada harga sama sekali → state gagal. Harga yang bisa basi juga ditandai.
- Tambah/hapus akun, restore CSV, pengingat backup terjadwal, dll. = backlog (lihat spec §6).
- Tidak ada auto-update; update = kirim APK baru dengan versionCode naik.

## Sumber harga & cache

- **Sumber harga: UBS Lifestyle** (`ubslifestyle.com/harga-buyback-hari-ini/`) — toko resmi UBS. Bukan kanal UBS di Pegadaian/Galeri24 (beda kanal, selisih harga).
- Fallback: `pantauemas.id` bila UBS gagal.
- **Cache 120 menit** (2 jam): harga dianggap segar sampai 120 menit; tombol "Perbarui" memaksa ambil baru.

## Angka gerbang dari audit M6

Dari `docs/audit-m6.md` (2026-12-20) + pengukuran ulang APK final:

| Gerbang | Angka |
|---|---|
| Putusan audit | **LULUS DENGAN CATATAN** — 10/11 gerbang LULUS, butir 11 belum teruji, 0 TIDAK LULUS |
| Butir 11 (sideload HP Sir) | **BELUM TERUJI** sampai M7 |
| Izin di APK | tepat 1: `android.permission.INTERNET` |
| Isi APK | `classes.dex`, 1 `.so` (`lib/arm64-v8a/libkeuangan_core.so`), `assets/{index.html,app.css,app.js}` |
| Tanda tangan | `apksigner verify` = Verifies (v2 & v3); sertifikat `CN=Keuangan, O=Liinz, C=ID`, sha256 `6145891d…0f1ad4` |
| `cargo test` | **37 lulus, 0 gagal** (ukur ulang 2026-12-20 pada build ini; termasuk `emas_2g_total_5_050_000_modal_benar_dan_rugi`) |
| Uji UI headless | **377 lulus, 0 gagal** (ukur ulang 2026-12-20 pada build ini) |
| `scripts/audit.sh` | **exit 0** — "AUDIT LULUS: semua gerbang OK" (dijalankan pada APK final `4648bde8…`) |
| Ukuran APK | 2.331.410 byte ≤ 6 MB (6.291.456) |
| sha256 `.so` di APK | `6499405eee8c333337d53de077f1971eb75141524c7ef4ffa6d5da8cdcfa2a82` |

## Temuan yang perlu diputuskan

- **Ekspor CSV berisiko tidak jalan di HP.** Temuan M6 ini sudah ditutup: `pathExportCsv()` kini ADA di `NativeBridge.java` (baris 102, mengembalikan `getExternalFilesDir("export")/keuangan-YYYY-MM-DD.csv`), dan gerbang uji UI "mock = method Java" memastikan daftar helper tetap sinkron. Bila helper gagal, UI tetap menampilkan error jelas dan tidak menebak path. Backend Rust `exportCsv` terbukti benar (audit butir 10).

## Verifikasi mandiri

- APK final: `sha256sum dist/rilis/keuangan-1.0-1.apk` → `4648bde8…1a0c4f`, `sha256sum -c SHA256SUMS` → OK.
- `aapt2 dump badging` → `com.liinz.keuangan`, versionCode 1, versionName 1.0, minSdk 24, targetSdk 34.
- `scripts/audit.sh` pada APK final → LULUS; `cargo test` → 37 lulus; UI headless → 377 lulus.
- JNI: `Java_com_liinz_keuangan_NativeBridge_nativeInit` & `…_nativeCall` masih ada setelah strip (`llvm-nm -D`).
- Folder rilis bersih: tidak ada keystore/password di `dist/rilis/`.
