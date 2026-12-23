---
tags: [architecture, keuangan, android, rust]
status: selesai
created: 2026-12-18
judul: "Architecture keuangan — Rust core + WebView, bridge JSON, NotificationListenerService, build tanpa Gradle"
jenis: architecture
project: keuangan
tanggal: 2026-12-18
---

# Architecture keuangan

Desain sistem aplikasi Android pencatatan keuangan pribadi rute **Rust core + UI WebView JS** ([spec.md](spec.md), alasan di [adr.md](adr.md)).
**Sumber:** kartu kanban `t_67b5853a` (keputusan Sir) + mockup v2 + riset 18 Des 2026 (`riset/riset-harga-ubs-dan-notifikasi.md`) + pengukuran read-only VM103 2026-12-18 (`free -m` 3.187 MB, 2 vCPU, disk 19 GB; `cargo 1.100.0`; `~/android-sdk` = build-tools 34.0.0, platforms/android-34, platform-tools; belum ada JDK 17, NDK, target `aarch64-linux-android`, `cargo-ndk`, keystore) + dokumen lama untuk format/gerbang angka.
**Batas dokumen:** ini rancangan; tidak ada kode implementasi di sini. Signature dan skema di bawah adalah kontrak yang harus diikuti kartu implementasi.

## 1. Bentuk sistem

```
┌──────────────────────── APK com.liinz.keuangan ─────────────────────────┐
│  WebView (Chromium bawaan HP)                                           │
│    assets/index.html + app.css + app.js  (5 layar, hash routing)        │
│        │  window.NativeBridge.call(method, jsonString)  → string JSON   │
│        ▼                                                                │
│  MainActivity (Java) ── NativeBridge.call ──┐                           │
│  NotifListener (Java, NotificationListenerService)                      │
│    package whitelist → NativeBridge.nativeCall("notif", …)              │
│        │  JNI (lib/arm64-v8a/libkeuangan_core.so)                       │
│        ▼                                                                │
│  Rust crate `keuangan_core` (cdylib)                                    │
│    validate → akun / transaksi / emas / notif → rusqlite → SQLite       │
│    ringkasan (hitung) · harga (HTTPS GET) · csv (ekspor)                │
└─────────────────────────────────────────────────────────────────────────┘
  INTERNET (hanya harga UBS: ubslifestyle.com, pantauemas.id) · HTTPS only
  tanpa akun / server / sync · data hanya di HP
```

Prinsip: satu arah data UI → Rust; Rust satu-satunya yang menyentuh SQLite dan jaringan; tidak ada logika uang di JS (JS hanya render + form); tidak ada state di Java selain path direktori, referensi WebView, dan thread executor.

## 2. Rust core (`rust/`, crate `keuangan_core`, `crate-type = ["cdylib"]`)

Dependency: `rusqlite` (feature `bundled` — SQLite ikut dikompilasi), `serde` + `serde_json`, `jni`, `ureq` (TLS `rustls` + `webpki-roots`, **tanpa** OpenSSL sistem), `regex`, `sha2`, `time` (format ISO UTC). Tidak ada `tokio`/async.

| Modul | Tanggung jawab | Fungsi inti (internal) |
|---|---|---|
| `lib.rs` | entry JNI + dispatcher + panic guard | `Java_com_liinz_keuangan_NativeBridge_nativeInit(env, cls, db_path: jstring)`, `Java_com_liinz_keuangan_NativeBridge_nativeCall(env, cls, method: jstring, payload: jstring) -> jstring`; router; `catch_unwind` → JSON error (panic tidak menyeberang JNI) |
| `db.rs` | koneksi, pragma, migrasi | `open(path)` (`OnceLock<Mutex<Connection>>`), `migrate(conn)` (`PRAGMA user_version = 1`, seed 4 akun) |
| `model.rs` | struct data | `Akun`, `Transaksi`, `Emas`, `HargaEmas`, `NotifUsulan`, `Ringkasan` |
| `validate.rs` | aturan isian | `validate_transaksi`, `validate_emas`, `parse_gram_mg`, `parse_nominal`, `parse_tanggal` |
| `akun.rs` | akun + saldo | `list(conn)` → akun + saldo terhitung |
| `transaksi.rs` | CRUD transaksi | `list(conn, filter)`, `simpan(conn, input, usul_id)`, `hapus(conn, id)`, `saldo_per_akun(conn)` |
| `emas.rs` | kepemilikan emas | `list(conn, buyback)`, `simpan(conn, input)`; normalisasi `modal_total` ↔ `harga_per_gram` |
| `harga.rs` | harga UBS + cache | `ambil(conn, paksa) -> HasilHarga`, `parse_ubslifestyle(html)`, `parse_pantauemas(json)`, `simpan(conn, …)`, `terakhir(conn)` |
| `notif.rs` | usulan notifikasi | `terima(conn, input) -> HasilTerima` (whitelist + dedupe), `parse_notif(judul, teks)`, `list(conn, status)`, `abaikan(conn, id)` |
| `simpanan.rs` | simpanan berbunga (tabungan/deposito) | `list(conn)`, `simpan(conn, input)`, `hapus(conn, id)`, `bunga_kotor(pokok, bp, hari)`, `pajak(kotor)`, `hitung_bunga(s, hari_ini) -> BungaSimpanan`, `list_tampil(conn, hari)`, `ringkas(conn, hari) -> RingkasanSimpanan` |
| `ringkasan.rs` | hitungan Beranda | `hitung(conn, bulan, tanggal) -> Ringkasan` |
| `utang.rs` | utang/piutang per pihak | `list(conn)`, `simpan(conn, input)`, `hapus(conn, id)`, `lunasi(conn, id, lunas, tanggal) -> Utang` (idempoten), `list_tampil(conn, hari) -> [UtangTampil]` (+ `hari_ke_jatuh_tempo`, `status_jatuh_tempo`), `ringkas(conn, hari) -> RingkasanUtang` (piutang/utang belum lunas, saldo, dekat jatuh tempo) |
| `anggaran.rs` | batas bulanan per kategori | `list(conn)`, `simpan(conn, input)`, `hapus(conn, id)`, `status(conn, bulan) -> [StatusAnggaran]` (terpakai/persen/sisa, ambang peringatan 80%) |
| `target.rs` | target tabungan (progres otomatis) | `list(conn)`, `ambil(conn, id)`, `simpan(conn, input)`, `hapus(conn, id)`, `list_setoran(conn, target_id)`, `simpan_setoran(conn, target_id, nominal, tanggal)`, `hapus_setoran(conn, id)`, `tampil(conn, t, hari) -> TargetTampil` (progres di-cap, persen 1 desimal, perkiraan tanggal), `list_tampil(conn, hari)` |
| `laporan.rs` | laporan bulanan | `hitung(conn, bulan) -> Laporan` (per kategori + total masuk/keluar + saldo + persen + pembanding bulan sebelumnya `sebelum` + tren 6 bulan), `geser_bulan(bulan, delta)`, `export_csv(conn, bulan, dest) -> HasilLaporanCsv` (blok `#laporan_bulanan`, `#pembanding`, `#kategori`, `#tren`) |
| `csv.rs` | ekspor | `export_csv(conn, dest) -> JumlahBaris` (UTF-8, blok per tabel, RFC 4180) |
| `error.rs` | error terstruktur | `Error { code, message }` → amplop JSON |

Waktu `created_at`/`updated_at` diisi Rust (UTC ISO-8601 `YYYY-MM-DDTHH:MM:SSZ`); `tanggal`/`tanggal_beli` dan `tanggal_usulan` dikirim Java/JS sebagai `YYYY-MM-DD` lokal.

## 3. SQLite

Satu file `keuangan.db` di direktori data app: `getFilesDir().getAbsolutePath() + "/keuangan.db"`. `PRAGMA foreign_keys = ON`, `PRAGMA journal_mode = WAL`, `PRAGMA user_version` (naik per migrasi; sekarang 8).

```sql
CREATE TABLE IF NOT EXISTS akun (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nama       TEXT    NOT NULL,
  saldo_awal INTEGER NOT NULL DEFAULT 0 CHECK (saldo_awal >= 0),
  urutan     INTEGER NOT NULL DEFAULT 0,
  aktif      INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0,1)),
  created_at TEXT    NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_akun_nama ON akun (nama COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS transaksi (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  jenis      TEXT    NOT NULL CHECK (jenis IN ('masuk','keluar')),
  nominal    INTEGER NOT NULL CHECK (nominal BETWEEN 1 AND 999999999999),
  kategori   TEXT    NOT NULL CHECK (length(trim(kategori)) BETWEEN 1 AND 60),
  akun_id    INTEGER NOT NULL REFERENCES akun(id),
  tanggal    TEXT    NOT NULL CHECK (tanggal GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  catatan    TEXT    NOT NULL DEFAULT '' CHECK (length(catatan) <= 200),
  sumber     TEXT    NOT NULL DEFAULT 'manual' CHECK (sumber IN ('manual','notif')),
  created_at TEXT    NOT NULL,
  updated_at TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_transaksi_tanggal ON transaksi (tanggal DESC);
CREATE INDEX IF NOT EXISTS idx_transaksi_akun_tanggal ON transaksi (akun_id, tanggal DESC);

CREATE TABLE IF NOT EXISTS emas (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  gram_mg        INTEGER NOT NULL CHECK (gram_mg BETWEEN 1 AND 10000000),
  harga_per_gram INTEGER NOT NULL CHECK (harga_per_gram > 0),
  modal_total    INTEGER NOT NULL CHECK (modal_total > 0),
  tanggal_beli   TEXT    NOT NULL CHECK (tanggal_beli GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  catatan        TEXT    NOT NULL DEFAULT '',
  created_at     TEXT    NOT NULL,
  updated_at     TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_emas_tanggal ON emas (tanggal_beli DESC);

CREATE TABLE IF NOT EXISTS harga_emas (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  diambil_at      TEXT    NOT NULL,
  harga_beli      INTEGER NOT NULL CHECK (harga_beli > 0),
  harga_buyback   INTEGER NOT NULL CHECK (harga_buyback > 0),
  sumber          TEXT    NOT NULL CHECK (sumber IN ('ubslifestyle','pantauemas')),
  halaman_tanggal TEXT,
  url             TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_harga_diambil ON harga_emas (diambil_at DESC, id DESC);

-- Harga per pecahan (1 g, 2 g, 5 g, …): 2× beli 1 g != 1× beli 2 g.
-- harga_buyback NULL = sumber tidak memberi buyback pecahan itu (pantauemas: hanya 1 g)
-- → valuasi pecahan sisa dihitung pro-rata dari pecahan terkecil dan ditandai.
CREATE TABLE IF NOT EXISTS harga_emas_pecahan (
  harga_id      INTEGER NOT NULL REFERENCES harga_emas(id) ON DELETE CASCADE,
  gram_mg       INTEGER NOT NULL CHECK (gram_mg BETWEEN 1 AND 10000000),
  harga_beli    INTEGER NOT NULL CHECK (harga_beli > 0),
  harga_buyback INTEGER CHECK (harga_buyback IS NULL OR harga_buyback > 0),
  PRIMARY KEY (harga_id, gram_mg)
);

CREATE TABLE IF NOT EXISTS notif_usulan (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  package        TEXT    NOT NULL,
  app            TEXT    NOT NULL,
  judul          TEXT    NOT NULL DEFAULT '',
  teks           TEXT    NOT NULL,
  teks_mentah    TEXT    NOT NULL,
  waktu_notif    TEXT    NOT NULL,
  tanggal_usulan TEXT    NOT NULL,
  arah           TEXT    CHECK (arah IS NULL OR arah IN ('masuk','keluar')),
  nominal        INTEGER CHECK (nominal IS NULL OR nominal BETWEEN 1 AND 999999999999),
  akun_id        INTEGER REFERENCES akun(id),
  kategori       TEXT,
  merchant       TEXT,
  status         TEXT    NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu','dicatat','diabaikan')),
  transaksi_id   INTEGER REFERENCES transaksi(id) ON DELETE SET NULL,
  hash           TEXT    NOT NULL UNIQUE,
  created_at     TEXT    NOT NULL,
  decided_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_notif_status ON notif_usulan (status, waktu_notif DESC);

-- v2 (M7/M4): simpanan berbunga (tabungan/deposito). Pokok dianggap tetap
-- sepanjang umur simpanan (setoran/penarikan tidak dilacak). bunga_bp = basis
-- poin % p.a. (275 = 2,75%) supaya integer, tanpa galat pembulatan desimal.
CREATE TABLE IF NOT EXISTS simpanan (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  nama          TEXT    NOT NULL CHECK (length(trim(nama)) BETWEEN 1 AND 60),
  jenis         TEXT    NOT NULL CHECK (jenis IN ('tabungan','deposito')),
  akun_id       INTEGER NOT NULL REFERENCES akun(id),
  pokok         INTEGER NOT NULL CHECK (pokok BETWEEN 1 AND 999999999999),
  bunga_bp      INTEGER NOT NULL CHECK (bunga_bp BETWEEN 0 AND 10000),
  tanggal_mulai TEXT    NOT NULL CHECK (tanggal_mulai GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  tenor_bulan   INTEGER CHECK (tenor_bulan IS NULL OR tenor_bulan BETWEEN 1 AND 120),
  jatuh_tempo   TEXT    CHECK (jatuh_tempo IS NULL OR jatuh_tempo GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  catatan       TEXT    NOT NULL DEFAULT '' CHECK (length(catatan) <= 200),
  aktif         INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0,1)),
  created_at    TEXT    NOT NULL,
  updated_at    TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_simpanan_mulai ON simpanan (tanggal_mulai DESC, id DESC);

-- v7: utang/piutang (satu nominal per catatan; lunas = terbayar penuh).
CREATE TABLE IF NOT EXISTS utang (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  nama_pihak    TEXT    NOT NULL CHECK (length(trim(nama_pihak)) BETWEEN 1 AND 60),
  arah          TEXT    NOT NULL CHECK (arah IN ('piutang','utang')),
  nominal       INTEGER NOT NULL CHECK (nominal BETWEEN 1 AND 999999999999),
  tanggal       TEXT    NOT NULL CHECK (tanggal GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  jatuh_tempo   TEXT    CHECK (jatuh_tempo IS NULL OR jatuh_tempo GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  catatan       TEXT    NOT NULL DEFAULT '' CHECK (length(catatan) <= 200),
  lunas         INTEGER NOT NULL DEFAULT 0 CHECK (lunas IN (0,1)),
  tanggal_lunas TEXT    CHECK (tanggal_lunas IS NULL OR tanggal_lunas GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  created_at    TEXT    NOT NULL,
  updated_at    TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_utang_lunas_jatuh ON utang (lunas, jatuh_tempo, id);

-- v8: target tabungan + setoran manual.
CREATE TABLE IF NOT EXISTS target (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  nama           TEXT    NOT NULL CHECK (length(trim(nama)) BETWEEN 1 AND 60),
  nominal_target INTEGER NOT NULL CHECK (nominal_target BETWEEN 1 AND 999999999999),
  tanggal_target TEXT    CHECK (tanggal_target IS NULL OR tanggal_target GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  simpanan_id    INTEGER REFERENCES simpanan(id) ON DELETE SET NULL,
  aktif          INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0,1)),
  created_at     TEXT    NOT NULL,
  updated_at     TEXT    NOT NULL
);
CREATE TABLE IF NOT EXISTS target_setoran (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  target_id  INTEGER NOT NULL REFERENCES target(id) ON DELETE CASCADE,
  nominal    INTEGER NOT NULL CHECK (nominal BETWEEN 1 AND 999999999999),
  tanggal    TEXT    NOT NULL CHECK (tanggal GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  created_at TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_target_aktif ON target (aktif DESC, id DESC);
```

**Target tabungan: satu sumber progres per target, di-cap di nominal.** `simpanan_id` terisi → tersimpan = pokok simpanan itu (bunga tidak dihitung); kosong → tersimpan = Σ setoran manual di `target_setoran`. `tersimpan = min(terkumpul, nominal_target)`, `persen` 1 desimal half up di-cap 100, Σ mentah tetap dilaporkan sebagai `terkumpul`. Perkiraan tanggal hanya untuk sumber manual: `laju = terkumpul / hari_sejak_setoran_pertama`, `hari_lagi = ceil(sisa / laju)`; NULL bila tercapai, tanpa setoran, atau sumber simpanan. Target tidak mengubah `total_kekayaan`. Target `aktif = 0` tidak tampil di kartu Beranda tetapi tetap di daftar.

**Utang/piutang: satu nominal + tombol "Lunas", tanpa tabel pembayaran.** `arah` `'piutang'` = orang lain berutang ke saya (uang akan masuk), `'utang'` = saya berutang. Total (Dompet & Beranda) hanya menjumlah yang `lunas = 0`; `tanggal_lunas` diisi saat ditandai lunas dan dikosongkan saat batal. Utang **tidak** mengubah `total_kekayaan` (bukan aset) — Beranda hanya menampilkan kartu terpisah bila ada catatan belum lunas. Cicilan/riwayat pembayaran parsial bisa ditambahkan nanti sebagai tabel `utang_bayar (utang_id, tanggal, nominal)` tanpa mengubah bentuk baris `utang`.

**Riwayat bunga: satu kolom `bunga_bp` + edit, bukan tabel `simpanan_bunga`.** Bunga bank bisa berubah, tetapi yang dibutuhkan Sir hanya angka yang berlaku sekarang (bunga berjalan = satu tarif × hari berjalan). Tabel riwayat akan memaksa hitungan per segmen tanggal, UI riwayat, dan aturan tanggal berlaku yang rumit untuk manfaat nol di v1. Kalau riwayat benar-benar dibutuhkan, tambahkan `simpanan_bunga (simpanan_id, tanggal_berlaku, bunga_bp)` sebagai migrasi v3 dan hitung per segmen tanpa mengubah skema `simpanan`.

Seed migrasi (idempoten, `INSERT OR IGNORE`): `akun` id 1 `blu`, 2 `Jago`, 3 `GoPay`, 4 `Tunai`, `saldo_awal 0`. Tidak ada kolom saldo tersimpan — saldo selalu dihitung dari `akun.saldo_awal + Σ transaksi`.

## 4. Kontrak bridge (JS ↔ Java ↔ Rust)

Satu pintu JSON: `NativeBridge.call(method, payloadJson) -> String` (sinkron). Envelope semua method:

```json
{"ok": true,  "data": <array|object|null>}
{"ok": false, "error": {"code": "<KODE>", "message": "<pesan untuk manusia>"}}
```

Kode error: `INVALID_INPUT`, `NOT_FOUND`, `DUPLICATE`, `IO_ERROR`, `DB_ERROR`, `NETWORK_ERROR`, `UNKNOWN_METHOD`. Pesan berbahasa Indonesia (tampil langsung di UI).

**JNI:** `NativeBridge` (Java) memuat `System.loadLibrary("keuangan_core")` di static block:
- `static native void nativeInit(String dbPath)` — dipanggil `MainActivity.onCreate` dan `NotifListener.onListenerConnected` (idempoten).
- `static native String nativeCall(String method, String payload)` — dipakai oleh `@JavascriptInterface call` **dan** `NotifListener`.

**Method JSON (daftar tertutup — method baru = kartu baru):** `bridge.rs::METHODS` adalah sumber kebenaran daftar (42 method saat ini; baris bernomor di bawah ini hanya merinci sebagiannya).

| # | method | payload masuk | `data` keluar |
|---|---|---|---|
| 1 | `ringkasan` | `{"bulan":"2026-12"}` | `{bulan, total_kekayaan, dompet_total, saldo:[{akun_id,nama,saldo}], emas:{gram_mg,nilai,modal,selisih,persen\|null}, simpanan:{jumlah,pokok,bunga_kotor,pajak,bunga_bersih,nilai,bunga_bulan_ini,jatuh_tempo:[…]}, bulan_ini:{pemasukan,pengeluaran,sisa}, notif_menunggu, harga:{harga_beli,harga_buyback,diambil_at,sumber,halaman_tanggal}\|null}` |
| 2 | `akunList` | `{}` | array `{id,nama,saldo_awal,urutan,aktif,saldo}` (4 akun, urut `urutan, id`) |
| 3 | `transaksiList` | `{"bulan":"2026-12"\|null, "akun_id":1\|null}` | array `{id,jenis,nominal,kategori,akun_id,akun,tanggal,catatan,sumber,created_at,updated_at}` urut `tanggal DESC, id DESC` |
| 4 | `transaksiSimpan` | `{id?:null, jenis, nominal, kategori, akun_id, tanggal, catatan, sumber?="manual", usul_id?:null}` | `Transaksi` lengkap. Bila `usul_id` → dalam 1 transaksi DB: insert `sumber='notif'`, update `notif_usulan.status='dicatat'`, `transaksi_id`, `decided_at` (usulan harus `menunggu`) |
| 5 | `transaksiHapus` | `{"id":12}` | `{"id":12}` |
| 6 | `emasList` | `{}` | `{harga:<harga terakhir\|null>, items:[{id,gram_mg,harga_per_gram,modal_total,tanggal_beli,catatan,nilai_sekarang,selisih,pro_rata,komponen:[{gram_mg,harga_buyback,pro_rata}]}], total:{gram_mg,modal,nilai,selisih,persen\|null,pro_rata}}` — `nilai_sekarang` per kepemilikan: gram dipecah dari pecahan terbesar (2,5 g = 2 g + 0,5 g), tiap potong dibayar harga buyback pecahannya; sisa < pecahan terkecil = pro-rata (`pro_rata:true`) |
| 7 | `emasSimpan` | `{id?:null, gram, mode:"total"\|"per_gram", harga, tanggal_beli, catatan}` | `Emas` lengkap (`gram_mg`, `harga_per_gram`, `modal_total`, …). `mode:"total"` → `modal_total = harga`, `harga_per_gram = harga×1000/gram_mg`; `mode:"per_gram"` → kebalikannya. `id` diisi = UPDATE baris itu |
| 8 | `emasHapus` | `{"id":3}` | `{"id":3}` — `NOT_FOUND` bila id tidak ada |
| 9 | `hargaEmas` | `{"paksa":false}` | `{status:"segar"\|"diambil"\|"gagal", harga:{harga_beli,harga_buyback,diambil_at,sumber,halaman_tanggal,pecahan:[{gram_mg,harga_beli,harga_buyback\|null}]}\|null, pesan?:string}` — panggil HTTP bila cache kosong/basi (>120 menit) atau `paksa:true`. `harga_beli`/`harga_buyback` = pecahan 1 g; tabel `pecahan` = SEMUA pecahan halaman UBS |
| 10 | `notif` | `{"aksi":"terima", package, judul, teks, waktu_notif, tanggal_usulan}` / `{"aksi":"list","status":"menunggu"\|"dicatat"\|"diabaikan"\|null}` / `{"aksi":"abaikan","id":12}` | terima → `{duplikat:bool, id, usulan?:NotifUsulan}`; list → array `NotifUsulan`; abaikan → `{id,status:"diabaikan"}` |
| 11 | `exportCsv` | `{"dest":"/abs/path/keuangan-YYYY-MM-DD.csv"}` | `{path, rows:{akun:n, transaksi:n, emas:n, harga_emas:n, notif_usulan:n}}` |
| 12 | `simpananList` | `{"tanggal?":"2026-12-20"}` | `{hari_ini, items:[Simpanan tampil], ringkasan:{jumlah, pokok, bunga_kotor, pajak, bunga_bersih, nilai, bunga_bulan_ini, jatuh_tempo:[{id,nama,tanggal,hari_lagi}]}}`. `tanggal` opsional (test/proyeksi); default hari ini lokal |
| 13 | `simpananSimpan` | `{id?:null, nama, jenis:"tabungan"\|"deposito", akun_id, pokok, bunga:"2,75", tanggal_mulai, tenor_bulan?:null, catatan?}` | `Simpanan` lengkap (`bunga_bp` integer, `bunga_persen` = bp/100). `id` diisi = UPDATE. `tenor_bulan` diisi untuk deposito → `jatuh_tempo` dihitung dari `tanggal_mulai` + tenor (tanggal terakhir bulan bila tanggalnya tidak ada, mis. 31 Feb → 28/29) |
| 14 | `simpananHapus` | `{"id":1}` | `{"id":1}` — `NOT_FOUND` bila id tidak ada |
| 15 | `simpananBunga` | `{"id":1, "tanggal?":"2026-12-20"}` | `{id, hari_ini, bunga_persen, berjalan:{hari,kotor,pajak,bersih}, bulan_ini:{hari,kotor,pajak,bersih}, nilai_sekarang, proyeksi:{tanggal,hari,kotor,pajak,bersih,total}\|null}` |
| 16 | `backupBuat` | `{"dir":"/abs/backup", "nama?":"keuangan-20261221-1736.db", "sekarang?":epoch}` | `{nama, ukuran, waktu}`. `VACUUM INTO` file temp lalu rename (file tujuan tidak pernah setengah jadi); `nama` kosong = nama dari waktu, digeser per menit sampai unik; putar maks 7 file |
| 17 | `backupDaftar` | `{"dir":"/abs/backup"}` | array `{nama, ukuran, waktu}` terbaru dulu. Direktori belum ada = `[]`, bukan error |
| 18 | `backupPulihkan` | `{"dir":"/abs/backup", "nama":"keuangan-20261221-1736.db", "sekarang?":epoch}` | `{nama, ukuran, waktu}`. Validasi dulu (`integrity_check`, versi skema 1..v sekarang, tabel inti), checkpoint WAL, simpan backup pengaman data sekarang, salin lewat SQLite backup API (gagal di tengah = DB lama utuh), migrasi skema lama, `integrity_check` hasil. Pesan error menyebut nama backup pengaman bila hasilnya rusak |
| 19 | `backupHapus` | `{"dir":"/abs/backup", "nama":"keuangan-20261221-1736.db"}` | `{nama, ukuran, waktu}` — `NOT_FOUND` bila tidak ada |
| 20 | `utangList` | `{"tanggal?":"2026-12-20"}` | `{hari_ini, items:[Utang tampil], ringkasan:{piutang, utang, saldo, dekat_jatuh_tempo}}`. `tanggal` opsional (test/proyeksi); default hari ini lokal. `items` urut belum lunas dulu, lalu jatuh tempo terdekat |
| 21 | `utangSimpan` | `{id?:null, nama_pihak, arah:"piutang"\|"utang", nominal, tanggal, jatuh_tempo?:null, catatan?}` | `Utang` lengkap. `id` diisi = UPDATE. Jatuh tempo tidak boleh sebelum tanggal |
| 22 | `utangHapus` | `{"id":1}` | `{"id":1}` — `NOT_FOUND` bila id tidak ada |
| 23 | `utangLunasi` | `{"id":1, "lunas?":true, "tanggal?":"2026-12-20"}` | `Utang` lengkap. `lunas` default true; `false` = batal lunas. Idempoten: lunas dua kali tidak mengubah `tanggal_lunas` |
| 24 | `targetList` | `{"tanggal?":"2026-12-20"}` | `{hari_ini, items:[Target tampil]}` urut aktif dulu, lalu id terbaru. `tanggal` opsional (test/proyeksi); default hari ini lokal |
| 25 | `targetSimpan` | `{id?:null, nama, nominal_target, tanggal_target?:null, simpanan_id?:null, aktif?}` | `Target` lengkap. `id` diisi = UPDATE; `aktif` kosong saat update = nilai lama |
| 26 | `targetHapus` | `{"id":1}` | `{"id":1}` — `NOT_FOUND` bila id tidak ada; setoran ikut terhapus |
| 27 | `targetSetor` | `{"target_id":1, "nominal":500000, "tanggal?":"2026-12-20"}` | `Setoran` lengkap (`id, target_id, nominal, tanggal, created_at`) |
| 28 | `targetSetorHapus` | `{"id":11}` | `{"id":11}` — `NOT_FOUND` bila tidak ada |

`Target tampil` = semua kolom `target` + `simpanan` (nama), `tersimpan` (di-cap), `terkumpul` (mentah), `sisa`, `persen` (1 desimal, 0–100), `tercapai`, `perkiraan_tanggal`, `hari_lagi`, `setoran:[Setoran]` (terbaru dulu).

`Simpanan tampil` = semua kolom `simpanan` + `akun` (nama), `bunga_persen`, `hari_berjalan`, `bunga_kotor`, `pajak`, `bunga_bersih`, `nilai_sekarang`, `hari_ke_jatuh_tempo`, `status_jatuh_tempo` (`"dekat"` ≤30 hari, `"lewat"`, `"aman"`, `null` tanpa jatuh tempo).

**Rumus bunga Simpanan (final):** `bunga_kotor = round_half_up(pokok × bunga_bp × hari / (10_000 × 365))`, dibulatkan **sekali** di akhir (bukan per hari, supaya tidak menumpuk galat). `pajak = round_half_up(kotor × 20/100)`, `bersih = kotor − pajak`. Hari dihitung `hari_ini − tanggal_mulai`, dihentikan di `jatuh_tempo` (deposito yang sudah jatuh tempo tidak terus menambah bunga). Tahun kabisat: pembagi tetap 365 (konvensi bank), tetapi jumlah hari memakai kalender sungguhan sehingga 29 Feb tetap dihitung. Contoh: pokok 10.000.000, 2,75% p.a., 90 hari → 10.000.000×275×90/(10.000×365) = 67.808,22 → **67.808** kotor, pajak 13.562, bersih 54.246.

**Rumus total kekayaan Beranda (final):**

```
total_kekayaan = dompet_total + emas.nilai + simpanan.nilai
  dompet_total  = Σ saldo akun        (saldo_awal + Σ masuk − Σ keluar)
  emas.nilai    = Σ nilai buyback per kepemilikan (dekomposisi pecahan)
  simpanan.nilai = Σ (pokok + bunga bersih berjalan) untuk simpanan aktif saja
```

`simpanan.nilai` adalah jumlah `nilai_sekarang` yang sama dengan angka "Nilai sekarang" di layar Simpanan (bridge `simpananList`/`simpananBunga` dan kartu Beranda memakai satu fungsi `simpanan::hitung_bunga`), jadi angka Beranda dan layar Simpanan tidak bisa berbeda. Simpanan `aktif = 0` tidak dihitung; tanpa simpanan `simpanan.nilai = 0` sehingga total = dompet + emas. Beranda menampilkan baris rincian `Dompet … · Emas … · Simpanan …` di bawah total supaya asal angka terlihat (boleh wrap di 360 px, tanpa overflow horizontal).

`NotifUsulan` = semua kolom `notif_usulan` (snake_case). Semua angka uang & `gram_mg` integer.

**Helper Java (bukan method data JSON, dipanggil langsung dari JS):** `izinNotifAktif() -> boolean` (cek `Settings.Secure.getString(cr, "enabled_notification_listeners")` memuat `com.liinz.keuangan`), `bukaPengaturanNotif()` (start `Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS`), `pathExportCsv() -> String` (path absolut `getExternalFilesDir("export")/keuangan-YYYY-MM-DD.csv`, direktori dibuat bila belum ada, tanggal waktu lokal; `null` bila storage tidak tersedia → UI tampilkan error, tidak menebak path), `pathBackupDir() -> String` (path absolut `getExternalFilesDir("backup")`, direktori dibuat bila belum ada; `null` bila storage tidak tersedia → UI tampilkan error, tidak menebak path).

Catatan: semua method sinkron. `hargaEmas` bisa memblokir sampai timeout 8 dtk — UI wajib set state loading, lalu panggil lewat `setTimeout(…, 30)` supaya state loading sempat ter-render; tombol "Perbarui" nonaktif selama panggilan. Kalau terbukti janky di HP Sir → pindah ke thread + callback (kartu perbaikan, bukan blocker v1).

## 5. Cangkang Android (`android/`)

**Manifest** (`android/AndroidManifest.xml`):
- package `com.liinz.keuangan`, `versionCode 1`, `versionName 1.0`, `minSdk 24`, `targetSdk 34`.
- `<uses-permission android:name="android.permission.INTERNET"/>` — **satu-satunya**. Tidak ada `CAMERA`, `POST_NOTIFICATIONS`, `READ_SMS`, lokasi, kontak, storage.
- `<application android:usesCleartextTraffic="false" android:allowBackup="false" android:label="Keuangan">` — HTTPS only (targetSdk 34 memang memblokir cleartext; ditulis eksplisit sebagai kontrak).
- `MainActivity` `exported="true"`, `screenOrientation="portrait"`, launcher; tanpa atribut `debuggable`.
- Service listener:
  ```xml
  <service android:name=".NotifListener"
           android:exported="false"
           android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE">
    <intent-filter>
      <action android:name="android.service.notification.NotificationListenerService"/>
    </intent-filter>
  </service>
  ```
- Receiver widget Beranda (tanpa izin tambahan; `res/xml/widget_info.xml` = 2×1 sel, `updatePeriodMillis=0`):
  ```xml
  <receiver android:name=".WidgetProvider" android:exported="true" android:label="@string/widget_nama">
    <intent-filter><action android:name="android.appwidget.action.APPWIDGET_UPDATE"/></intent-filter>
    <meta-data android:name="android.appwidget.provider" android:resource="@xml/widget_info"/>
  </receiver>
  ```

**MainActivity (Java):**
1. `WebView` jadi content view; setelan: `setJavaScriptEnabled(true)`, `setDomStorageEnabled(true)`, `setAllowFileAccess(true)`, `setSupportZoom(false)`, `setCacheMode(LOAD_NO_CACHE)`.
   Jangan set `setBlockNetworkLoads(true)` — izin `INTERNET` dipakai; tetapi JS **tidak** melakukan jaringan (semua HTTP di Rust). Tak perlu `WebViewClient.shouldInterceptRequest` apa pun.
2. `NativeBridge.nativeInit(getFilesDir() + "/keuangan.db")` lalu `addJavascriptInterface(new NativeBridge(), "NativeBridge")`.
3. `loadUrl("file:///android_asset/index.html")`.
4. Tombol back: routing hash di JS (`#/beranda`, `#/dompet`, `#/dompet/baru/masuk|keluar`, `#/dompet/:id`, `#/emas`, `#/emas/baru`, `#/notifikasi`, `#/pengaturan`) → `onBackPressed`: `web.canGoBack()` → `goBack()`, selain itu `super`.
5. `onResume`: panggil `web.evaluateJavascript("window.onResume && window.onResume()")` (refresh state izin/notif).
6. `onDestroy`: `web.destroy()`.

**NativeBridge (Java):**
- `@JavascriptInterface public String call(String method, String payload)` → `nativeCall(method, payload)` (bungkus try/catch → envelope error). Bila envelope `{"ok":true…}` → `WidgetProvider.mintaSegar(konteks)` (broadcast internal `com.liinz.keuangan.ACTION_WIDGET_REFRESH`, paling sering 1×/detik, tanpa gagal panggilan bridge).
- `@JavascriptInterface public boolean izinNotifAktif()`, `@JavascriptInterface public void bukaPengaturanNotif()`.
- static `nativeInit`, `nativeCall`; static block `System.loadLibrary("keuangan_core")`.

**NotifListener (Java, extends `NotificationListenerService`):**
- Whitelist map: `com.bcadigital.blu`→`blu`, `com.jago.digitalBanking`→`Jago`, `com.gojek.gopay`→`GoPay`, `com.gojek.app`→`Gojek`.
- `onNotificationPosted(sbn)`: ambil `packageName`; bukan whitelist → return. Ambil `extras`: `EXTRA_TITLE` (boleh null), `EXTRA_TEXT`, fallback `EXTRA_BIG_TEXT`; gabung judul + newline + teks ke `teks_mentah`. Teks kosong / hanya spasi → return. Skip `FLAG_GROUP_SUMMARY`. `waktu_notif` = `notification.when` (fallback `System.currentTimeMillis()`), format ISO UTC; `tanggal_usulan` = tanggal lokal HP saat itu.
- Kirim ke Rust lewat single-thread executor (tidak menahan callback): `NativeBridge.nativeCall("notif", JSON.stringify({aksi:"terima", package, judul, teks, waktu_notif, tanggal_usulan}))`; semua exception ditangkap + ditulis ke log file lokal, tidak boleh crash service.
- `onListenerConnected`: `nativeInit(filesDir)` (idempoten).
- Setelah usulan tersimpan: kalau `MainActivity` hidup (`weakRef`), `runOnUiThread` → `web.evaluateJavascript("window.onNotifBaru && window.onNotifBaru()")` (opsional; UI tetap re-fetch saat layar dibuka).
- Izin tidak bisa diminta lewat dialog runtime — hanya tombol ke `Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS`; status cek lewat `Settings.Secure`.

**WidgetProvider (Java, extends `AppWidgetProvider`)** — widget Beranda 2×1 (total + rincian `Dompet … · Emas … · Simpanan …`):
- `onUpdate` (widget ditambah, reboot, resize) dan `onReceive(ACTION_REFRESH)` (broadcast dari `NativeBridge`) → thread latar (`goAsync()` + `Thread`, supaya main thread tidak tertahan DB) → `segarkan()`.
- `segarkan()`: `NativeBridge.pasangContext(app)` → `nativeInit(filesDir + "/keuangan.db")` (idempoten) → `nativeCall("ringkasan", {bulan: "yyyy-MM", tanggal: "yyyy-MM-dd"})` (waktu lokal, sama seperti UI) → ambil `data.total_kekayaan`, `data.dompet_total`, `data.emas.nilai`, `data.simpanan.nilai` lewat `org.json.JSONObject` (sudah di `android.jar`, tanpa dependency) → `WidgetTeks.rp/rincian` → `RemoteViews`: `widgetTotal` (18sp serif-less bold, `--primary`), `widgetRincian` (11sp, `--muted`), latar `drawable/widget_latar` (`--surface` + garis `--border` 1dp, radius 2dp). Ketuk widget → `PendingIntent` (immutable) ke `MainActivity`.
- Gagal baca DB / `.so` belum siap → placeholder `Memuat total…` + `Dompet, emas, dan simpanan belum diisi`, tidak crash. `cargo test` tidak berubah: widget memakai method `ringkasan` yang sudah ada.
- `WidgetTeks` (tanpa kelas Android, diuji di JVM: `scripts/test-widget.sh`): `rp(n)` (`Rp1.234.567`, negatif `−Rp…` U+2212), `rincian(d, e, s)`, `kosong(...)`. Aturan format sama dengan `rp()` di `app.js`.

## 6. Pipeline build tanpa Gradle

Prasyarat (kartu M0 di [plan.md](plan.md)): JDK 17 di `~/.local/opt/jdk-17`, `~/android-sdk` (build-tools 34.0.0, platforms/android-34, platform-tools), NDK r27 di `~/android-sdk/ndk/<versi>`, `rustup target add aarch64-linux-android`, `cargo-ndk`. `scripts/build.sh` wajib jalan lewat `bash -lc` (ssh non-login tidak memuat PATH; export `JAVA_HOME`, `ANDROID_HOME`, `ANDROID_NDK_HOME` di dalam `scripts/env.sh`).

| # | Perintah (ringkas) | Output |
|---|---|---|
| 1 | `cargo ndk -t arm64-v8a -o android/jniLibs build --release` (di `rust/`) | `android/jniLibs/arm64-v8a/libkeuangan_core.so` |
| 2 | `aapt2 compile --dir android/res -o build/res.zip` | `build/res.zip` |
| 3 | `aapt2 link -o build/base.apk -I $ANDROID_HOME/platforms/android-34/android.jar --manifest android/AndroidManifest.xml -A android/assets --java build/gen build/res.zip` | `build/base.apk` + `build/gen/com/liinz/keuangan/R.java` |
| 4 | `javac -source 17 -target 17 -classpath android.jar -d build/classes build/gen/**/R.java android/src/com/liinz/keuangan/*.java` | `build/classes/**/*.class` |
| 5 | `d8 --lib android.jar --output build/dex build/classes/**/*.class` | `build/dex/classes.dex` |
| 6 | masukkan `classes.dex` + `lib/arm64-v8a/libkeuangan_core.so` ke `build/base.apk` (`zip`) | `build/unsigned.apk` |
| 7 | `zipalign -p -f 4 build/unsigned.apk build/aligned.apk` | `build/aligned.apk` |
| 8 | `apksigner sign --ks ~/.android-keystore/keuangan.jks --ks-pass file:… --out dist/keuangan-1.0-1.apk build/aligned.apk` | `dist/keuangan-1.0-1.apk` + `.sha256` |
| 9 | `apksigner verify --print-certs`, `aapt2 dump badging`, `aapt2 dump permissions`, cek sha file UI di APK = sha sumber | laporan gerbang §7 spec |

Keystore: dibuat sekali di kartu M2 (`keytool -genkeypair`), password di file mode 600 di luar repo (`~/.android-keystore/keuangan.pass`), tidak pernah dicetak ke chat/laporan. **Keystore dipakai bersama tiap rilis** — hilang = tidak bisa update tanpa uninstall.

## 7. Struktur folder

```
~/projects/<folder-proyek>/        # nama folder lihat riwayat di bawah
  docs/            spec.md · adr.md · architecture.md · plan.md · design.md
                   mockup/ · riset/
  rust/            Cargo.toml · src/{lib,db,model,validate,akun,transaksi,emas,harga,notif,ringkasan,csv,error}.rs
                   tests/core.rs · tests/fixtures/{ubs.html, pantauemas.json, notif_jago.txt, …}
  android/
    AndroidManifest.xml
    res/values/strings.xml · res/mipmap-{m,h,xh,xxh,xxxh}dpi/ic_launcher.png (dari scripts/gen-ikon.py)
    src/com/liinz/keuangan/{MainActivity,NativeBridge,NotifListener,WidgetProvider,WidgetTeks}.java
    res/values/{strings,colors}.xml · res/layout/widget_beranda.xml
    res/xml/widget_info.xml · res/drawable/widget_latar.xml
    assets/{index.html,app.css,app.js,ikon.svg}
    jniLibs/arm64-v8a/libkeuangan_core.so        # hasil build, tidak ditulis tangan
  scripts/build.sh · scripts/env.sh · scripts/audit.sh   # satu pintu build + audit gerbang
  dist/            # output APK + sha256 + RELEASE-*.md
  build/           # artefak antara (tidak diarsipkan)
```

Halaman UI (`android/assets/`) dimuat `file:///android_asset/` → **script klasik / IIFE**, bukan ES module (`import` diblokir origin `file://`); tanpa `fetch`/XHR; ikon Lucide inline; token CSS dari `design.md` §2 disalin apa adanya.

## 8. Alur data tiap fitur

**A. Buka Beranda (`#/beranda`)** — 1 panggilan `ringkasan {bulan}` (bulan = bulan lokal hari ini) → Rust `ringkasan::hitung`: saldo per akun, `total_kekayaan = dompet + nilai emas (buyback terakhir)`, `bulan_ini`, `notif_menunggu`, harga terakhir → JS render kartu total, saldo 4 akun, ringkasan emas, pemasukan/pengeluaran bulan ini, banner notif. State kosong (`total_kekayaan` 0) → pesan + tombol cepat (mockup `06-beranda-kosong`).

**B. Catat transaksi manual** — Dompet → form → validasi JS ringan → `transaksiSimpan` → Rust `validate_transaksi` + `INSERT`/`UPDATE` → `Transaksi` → UI kembali ke daftar + refresh `transaksiList` & `ringkasan`. Form filter: `transaksiList {bulan, akun_id}`. Hapus: dialog konfirmasi → `transaksiHapus`.

**C. Emas + harga** — Emas → panggil `hargaEmas {paksa:false}` lalu `emasList`. Bila cache > 120 menit atau kosong, Rust `harga::ambil`: GET ubslifestyle → parse SEMUA baris pecahan ("1 Gram", "2 Gram", …) → simpan `harga_emas` (`sumber='ubslifestyle'`, `halaman_tanggal`) + `harga_emas_pecahan` dalam 1 transaksi DB; gagal → GET pantauemas → simpan (`sumber='pantauemas'`, buyback hanya 1 g); dua-duanya gagal → `status:"gagal"` + harga terakhir. Tombol "Perbarui" → `hargaEmas {paksa:true}`. Valuasi: tiap kepemilikan dipecah dari pecahan terbesar (2,5 g = 2 g + 0,5 g) dan dinilai harga buyback tiap pecahan; sisa di bawah pecahan terkecil = pro-rata, ditandai `pro_rata`. `emasSimpan`: Rust hitung `gram_mg = round(gram×1000)` dan normalisasi `modal_total`/`harga_per_gram` sesuai mode input → `INSERT`/`UPDATE` (id diisi = ubah). `emasHapus {id}` → hapus permanen (dikonfirmasi dialog di UI).

**D. Notifikasi → usulan → transaksi** — App bank/e-wallet posting notif → `NotifListener.onNotificationPosted` → package filter → `nativeCall("notif", {aksi:"terima"})` → Rust `notif::terima`: validasi package, buat `hash`, tolak duplikat (UNIQUE + cek 10 menit), `parse_notif` (nominal regex, arah kata ID/EN, merchant opsional), `INSERT notif_usulan` status `menunggu` → data. UI Notifikasi memanggil `notif {aksi:"list", status:"menunggu"}`; "Catat" membuka dialog konfirmasi (nominal/arah/akun/kategori bisa dikoreksi) → `transaksiSimpan {…, usul_id}` (atomik: transaksi + status usulan); "Abaikan" → `notif {aksi:"abaikan"}`. Izin belum aktif → `izinNotifAktif()` false → state 3 langkah (mockup `08-notifikasi-izin-belum`).

**E. Pengaturan & ekspor CSV** — status izin (`izinNotifAktif()`), tombol perbarui harga (`hargaEmas {paksa:true}`), ekspor: Java menyiapkan `dest = getExternalFilesDir("export") + "/keuangan-YYYY-MM-DD.csv"` → `exportCsv {dest}` → Rust tulis blok `#akun`, `#transaksi`, `#emas`, `#harga_emas`, `#notif_usulan` (RFC 4180) → `{path, rows}` → UI tampilkan path. File disalin keluar lewat USB (MTP) dari `Android/data/com.liinz.keuangan/files/export/`.

**E2. Backup lokal & restore** — bagian "Backup" di Pengaturan. Java menyiapkan `dir = pathBackupDir()` → `backupDaftar {dir}` tampilkan daftar (nama, ukuran, waktu) → tombol Buat (`backupBuat {dir}`), Pulihkan (`backupPulihkan {dir, nama}` setelah dialog konfirmasi; state layar dibuang lalu dimuat ulang karena isi DB sudah diganti), Hapus (`backupHapus {dir, nama}` setelah konfirmasi). Saat app dibuka: bila backup terakhir > 24 jam (atau belum ada), `backupBuat` dijalankan sekali di latar; kegagalannya diam supaya pembukaan app tidak terganggu. File backup bisa disalin keluar lewat USB dari `Android/data/com.liinz.keuangan/files/backup/`.

**F. Simpanan (`#/simpanan`, sublayar Dompet)** — daftar: `simpananList {}` → Rust hitung bunga berjalan tiap baris + ringkasan (pokok, bunga bersih, nilai sekarang, bunga bulan ini, jatuh tempo ≤30 hari) → kartu per simpanan dengan badge jatuh tempo. Form tambah/edit `#/simpanan/baru`, `#/simpanan/:id`: `simpananSimpan` (pokok lewat input nominal terformat, bunga persen desimal koma, tenor deposito → `jatuh_tempo` dihitung Rust). Detail bunga = bagian form edit: `berjalan`, `bulan_ini`, kotor/pajak/bersih, proyeksi jatuh tempo. Hapus: dialog konfirmasi → `simpananHapus`. Beranda: `ringkasan` mengembalikan objek `simpanan` yang sama (1 panggilan, tanpa method tambahan) → kartu Simpanan + strip deposito mendekati jatuh tempo. Deep link langsung ke `#/simpanan/:id` memuat daftar dulu supaya form edit punya data.

**G. Target tabungan (`#/target`, sublayar Dompet)** — daftar: `targetList {tanggal}` → Rust hitung progres tiap target (sumber simpanan atau Σ setoran manual, di-cap) + perkiraan tanggal dari laju setoran → kartu per target dengan bar progres, sisa, tenggat rencana, dan perkiraan tercapai. Form tambah/edit `#/target/baru`, `#/target/:id`: `targetSimpan`; pilih sumber "Setoran manual" atau "Simpanan" (daftar dari `simpananList`); di form edit target manual ada seksi setoran: `targetSetor {target_id, nominal, tanggal}` dan `targetSetorHapus {id}` (keduanya dialog konfirmasi); `targetHapus` dengan dialog. Beranda: kartu "Target tabungan" memanggil `targetList` juga, menampilkan target aktif saja (`aktif = false` disembunyikan), gagal muat = kartu disembunyikan (non-kritis). `total_kekayaan` tidak berubah.

**H. Widget Beranda (layar utama)** — `WidgetProvider.segarkan()` memanggil `nativeCall("ringkasan", {bulan, tanggal})` langsung dari application context (tanpa Activity) di thread latar, lalu menulis `widgetTotal` = `WidgetTeks.rp(total_kekayaan)` dan `widgetRincian` = `Dompet … · Emas … · Simpanan …` ke `RemoteViews` (layout `res/layout/widget_beranda.xml`). Diperbarui saat `onUpdate` (widget ditambah / reboot / resize) dan lewat broadcast `ACTION_REFRESH` yang dikirim `NativeBridge.call` setelah panggilan bridge sukses (maks. 1×/detik) — jadi menyimpan transaksi/emas/simpanan/restore langsung menyegarkan widget. `updatePeriodMillis=0`: tidak ada pembaruan berkala dari sistem.

## 9. Batasan & angka yang dipegang

| Batasan | Nilai | Verifikasi |
|---|---|---|
| Jaringan | HTTPS only; hanya `ubslifestyle.com` + `pantauemas.id`; tanpa request dari JS | `usesCleartextTraffic="false"`; grep `http://` di `android/assets` = 0; `grep -r fetch\|XMLHttpRequest` = 0 |
| SDK | `minSdk 24`, `targetSdk 34`, `versionCode 1`, `versionName 1.0` | `aapt2 dump badging` |
| Permission | tepat 1: `INTERNET`; service listener tanpa izin runtime | `aapt2 dump permissions` |
| ABI | `arm64-v8a` saja di v1 | `unzip -l` → `lib/arm64-v8a/libkeuangan_core.so`; `readelf -h` = AArch64 |
| Ukuran APK | target **≤ 6 MB** (perkiraan: SQLite bundled ±1,2 MB + rustls/ureq ±0,8 MB + UI < 150 KB) | `ls -l dist/*.apk`; > 8 MB → selidiki sebelum rilis |
| Memori build | puncak `cargo` < 1,5 GB di VM103 (RAM 3.187 MB, 2 vCPU) | `/usr/bin/time -v` di M0/M1 |
| Fetch harga | timeout total 8 dtk; retry 1x jeda 2 dtk; cache 120 menit | uji fixture + hitung request di test |
| DB | 1 file `keuangan.db`, WAL, `user_version 8` | `sqlite3 PRAGMA` |
| UI | 6 layar (+ sublayar Simpanan), 360×640 & 412×915, target sentuh ≥44 px, kontras ≥4,5:1, 0 `console.error` | uji headless (spec §7 butir 9) |

## 10. Risiko teknis (dirujuk dari spec §5)

| Spec | Risiko | Penanganan di desain |
|---|---|---|
| R1 | format notif berubah | regex per app di `notif.rs`; `teks_mentah` selalu disimpan; `parse_notif` boleh mengembalikan NULL parsial; rule app terpisah |
| R2 | halaman UBS berubah / Cloudflare | `parse_ubslifestyle` cari `<tr class="table-price">` atau pola `Gram` + 2 sel `Rp…`; fallback `parse_pantauemas`; simpan harga terakhir |
| R3 | teks notif disembunyikan di layar kunci (Android 15) | `NotifListener` buang teks kosong; uji di HP Sir (M7); catat hasil |
| R4 | izin dicabut | `izinNotifAktif()` tiap resume; state izin-belum + tombol pengaturan |
| R5 | notif >1 nominal | `parse_notif` ambil nominal pertama; dialog Catat bisa dikoreksi |
| R6 | data hilang | `backup*` (7 file berputar di `getExternalFilesDir("backup")`, otomatis saat app dibuka bila terakhir > 24 jam) + `exportCsv` + salin keluar; `allowBackup=false` (tanpa backup cloud otomatis) |
| R7 | keystore hilang | keystore + password dibuat M2, disimpan 2 tempat, tidak di repo |
| R8 | RAM VM103 | build release tanpa debug symbol; puncak RSS dicatat tiap kartu build |

## Riwayat & catatan nama folder

- **Nama folder:** proyek di `~/projects/sceatt` (VM103) — di-rename dari `aset-android` 22 Des 2026 (folder tree di §7 ditulis `<folder-proyek>`). Package `com.liinz.keuangan`, crate `keuangan_core`, DB `keuangan.db`.
- **Produk lama "aset/barcode" (kartu `t_865f8eec`) dibuang (18 Des 2026):** `WebChromeClient.onPermissionRequest` + izin `CAMERA` + zxing-js + `blockNetworkLoads(true)` tidak berlaku lagi; diganti `NotifListener` + izin `INTERNET` (harga emas) + `usesCleartextTraffic="false"`.
- **Dokumen lain:** `design.md` §1–§2 (token Doctor Doom) dan `mockup/` v2 tidak disentuh kartu ini; `riset/` juga.
