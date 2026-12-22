//! Koneksi, pragma, dan migrasi skema.

use std::path::Path;

use rusqlite::Connection;

use crate::error::Result;

pub const USER_VERSION: i64 = 8;
pub const SCHEMA_VERSION: i64 = 8;

/// DDL lengkap v1 (architecture §3). Semua tabel dibuat sekali di M1a supaya
/// M1b (notif, csv) tidak perlu migrasi skema baru.
const DDL: &str = "\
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

-- Harga per pecahan (1 g, 2 g, …) untuk tiap snapshot harga_emas. Tabel terpisah
-- supaya DB lama ikut termigrasi lewat CREATE TABLE IF NOT EXISTS (tanpa ALTER).
CREATE TABLE IF NOT EXISTS harga_emas_pecahan (
  harga_id      INTEGER NOT NULL REFERENCES harga_emas(id) ON DELETE CASCADE,
  gram_mg       INTEGER NOT NULL CHECK (gram_mg BETWEEN 1 AND 10000000),
  harga_beli    INTEGER NOT NULL CHECK (harga_beli > 0),
  -- NULL = sumber tidak punya buyback pecahan ini (pantauemas hanya 1 g).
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
  -- Pasangan transfer antar dompet: dua usulan bersebelahan saling menunjuk
  -- (keluar di sumber, masuk di tujuan). NULL = usulan tunggal.
  pasangan_id    INTEGER REFERENCES notif_usulan(id) ON DELETE SET NULL,
  hash           TEXT    NOT NULL UNIQUE,
  created_at     TEXT    NOT NULL,
  decided_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_notif_status ON notif_usulan (status, waktu_notif DESC);

-- v2 (M7): simpanan berbunga (tabungan/deposito). Pokok dianggap tetap sepanjang
-- umur simpanan (setoran/penarikan tidak dilacak). bunga_bp = basis poin % p.a.
-- (275 = 2,75%); integer supaya tidak ada galat pembulatan desimal.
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

-- v4: anggaran per kategori. bulan NULL = berlaku tiap bulan; baris khusus
-- bulan menimpa baris umum kategori sama. batas 0 diizinkan (langsung lewat
-- begitu ada pengeluaran).
CREATE TABLE IF NOT EXISTS anggaran (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kategori   TEXT    NOT NULL CHECK (length(trim(kategori)) BETWEEN 1 AND 60),
  batas      INTEGER NOT NULL CHECK (batas BETWEEN 0 AND 999999999999),
  bulan      TEXT    CHECK (bulan IS NULL OR bulan GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'),
  created_at TEXT    NOT NULL,
  updated_at TEXT    NOT NULL
);
-- Satu batas per kategori-bulan. Index unik SQLite menganggap NULL berbeda,
-- jadi bulan NULL (umum) dinormalkan ke '' supaya ikut dijaga index.
CREATE UNIQUE INDEX IF NOT EXISTS ux_anggaran_kat_bulan ON anggaran (kategori COLLATE NOCASE, COALESCE(bulan, ''));

-- v5: aturan auto-kategori dari notifikasi. Pola = potongan teks notifikasi
-- (merchant), dicocokkan case-insensitive; prioritas besar menang; aktif 0 =
-- disimpan tapi dilewati.
CREATE TABLE IF NOT EXISTS aturan_kategori (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  pola       TEXT    NOT NULL CHECK (length(trim(pola)) BETWEEN 1 AND 60),
  kategori   TEXT    NOT NULL CHECK (length(trim(kategori)) BETWEEN 1 AND 60),
  prioritas  INTEGER NOT NULL DEFAULT 0 CHECK (prioritas BETWEEN 0 AND 9999),
  aktif      INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0,1)),
  created_at TEXT    NOT NULL,
  updated_at TEXT    NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_aturan_pola ON aturan_kategori (pola COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_aturan_prioritas ON aturan_kategori (prioritas DESC, id);

-- v6: transaksi berulang / pengingat tagihan (langganan, tagihan, cicilan).
-- hari_patokan = tanggal asli 1..31 supaya jadwal bulanan tidak melenceng
-- setelah Februari (31 Jan → 28 Feb → 31 Mar). terakhir_dibuat = tanggal
-- transaksi terakhir yang dicatat dari template ini.
CREATE TABLE IF NOT EXISTS berulang (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  nama               TEXT    NOT NULL CHECK (length(trim(nama)) BETWEEN 1 AND 60),
  nominal            INTEGER NOT NULL CHECK (nominal BETWEEN 1 AND 999999999999),
  arah               TEXT    NOT NULL CHECK (arah IN ('masuk','keluar')),
  akun_id            INTEGER NOT NULL REFERENCES akun(id),
  kategori           TEXT    NOT NULL CHECK (length(trim(kategori)) BETWEEN 1 AND 60),
  jadwal             TEXT    NOT NULL CHECK (jadwal IN ('bulanan','mingguan','tahunan')),
  tanggal_berikutnya TEXT    NOT NULL CHECK (tanggal_berikutnya GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  hari_patokan       INTEGER NOT NULL CHECK (hari_patokan BETWEEN 1 AND 31),
  aktif              INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0,1)),
  terakhir_dibuat    TEXT    CHECK (terakhir_dibuat IS NULL OR terakhir_dibuat GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  created_at         TEXT    NOT NULL,
  updated_at         TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_berulang_jadwal ON berulang (aktif DESC, tanggal_berikutnya, id);

-- v7: utang/piutang. Satu nominal per catatan, lunas = terbayar penuh.
-- arah 'piutang' = orang lain berutang ke saya; 'utang' = saya berutang.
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

-- v8: target tabungan (dana darurat, beli X). Progres otomatis: pokok simpanan
-- terkait (simpanan_id) atau Σ setoran manual di target_setoran. Satu sumber
-- per target; simpanan_id NULL = manual. tanggal_target hanya tenggat, bukan
-- syarat tercapai.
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
CREATE INDEX IF NOT EXISTS idx_target_aktif ON target (aktif DESC, id DESC);

-- Setoran manual per target; ikut terhapus saat target dihapus.
CREATE TABLE IF NOT EXISTS target_setoran (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  target_id  INTEGER NOT NULL REFERENCES target(id) ON DELETE CASCADE,
  nominal    INTEGER NOT NULL CHECK (nominal BETWEEN 1 AND 999999999999),
  tanggal    TEXT    NOT NULL CHECK (tanggal GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  created_at TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_target_setoran ON target_setoran (target_id, tanggal DESC, id DESC);
";

/// 4 akun bawaan (id 1..4 urut blu, Jago, GoPay, Tunai), idempoten.
const SEED_AKUN: &str = "\
INSERT OR IGNORE INTO akun (id, nama, saldo_awal, urutan, aktif, created_at) VALUES
  (1, 'blu',   0, 1, 1, '1970-01-01T00:00:00Z'),
  (2, 'Jago',  0, 2, 1, '1970-01-01T00:00:00Z'),
  (3, 'GoPay', 0, 3, 1, '1970-01-01T00:00:00Z'),
  (4, 'Tunai', 0, 4, 1, '1970-01-01T00:00:00Z');
";

pub fn open(path: impl AsRef<Path>) -> Result<Connection> {
    let conn = Connection::open(path)?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    Ok(conn)
}

/// Buka DB di memori (dipakai test).
pub fn open_memory() -> Result<Connection> {
    let conn = Connection::open_in_memory()?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    Ok(conn)
}

pub fn migrate(conn: &Connection) -> Result<()> {
    conn.execute_batch(DDL)?;
    // v3: DB lama tidak ikut berubah oleh CREATE TABLE IF NOT EXISTS → ALTER kolom baru.
    if !kolom_ada(conn, "notif_usulan", "pasangan_id")? {
        conn.execute_batch(
            "ALTER TABLE notif_usulan ADD COLUMN pasangan_id INTEGER REFERENCES notif_usulan(id) ON DELETE SET NULL",
        )?;
    }
    conn.execute_batch(SEED_AKUN)?;
    conn.pragma_update(None, "user_version", USER_VERSION)?;
    Ok(())
}

/// Kolom `kolom` ada di `tabel`? (PRAGMA table_info; dipakai migrasi ALTER idempoten)
fn kolom_ada(conn: &Connection, tabel: &str, kolom: &str) -> Result<bool> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({tabel})"))?;
    let mut rows = stmt.query([])?;
    while let Some(r) = rows.next()? {
        let nama: String = r.get(1)?;
        if nama == kolom {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Buka file DB, pasang pragma produksi, dan jalankan migrasi.
pub fn init(path: impl AsRef<Path>) -> Result<Connection> {
    let conn = open(path)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    migrate(&conn)?;
    Ok(conn)
}

pub fn user_version(conn: &Connection) -> Result<i64> {
    Ok(conn.pragma_query_value(None, "user_version", |r| r.get(0))?)
}

/// Detik epoch sekarang (UTC).
pub fn now_epoch() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

/// Timestamp audit UTC ISO-8601 `YYYY-MM-DDTHH:MM:SSZ`.
pub fn now_utc() -> String {
    format_epoch_utc(now_epoch())
}

/// Kebalikan `format_epoch_utc`: `YYYY-MM-DDTHH:MM:SSZ` → detik epoch.
/// `None` bila format atau tanggalnya tidak valid.
pub fn parse_iso_utc(s: &str) -> Option<i64> {
    let b = s.as_bytes();
    if b.len() != 20 || b[4] != b'-' || b[7] != b'-' || b[10] != b'T' || b[13] != b':'
        || b[16] != b':' || b[19] != b'Z'
    {
        return None;
    }
    let num = |a: usize, z: usize| -> Option<i64> {
        let t = &s[a..z];
        t.bytes().all(|c| c.is_ascii_digit()).then(|| t.parse().ok()).flatten()
    };
    let (y, mo, d, h, mi, se) = (num(0, 4)?, num(5, 7)?, num(8, 10)?, num(11, 13)?, num(14, 16)?, num(17, 19)?);
    if !(1..=12).contains(&mo) || d < 1 || d > crate::validate::days_in_month(y, mo)
        || h > 23 || mi > 59 || se > 59
    {
        return None;
    }
    Some(days_from_civil(y, mo, d) * 86_400 + h * 3600 + mi * 60 + se)
}

/// Hari sejak 1970-01-01 (Howard Hinnant, kebalikan `epoch_to_parts`).
pub(crate) fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = if m > 2 { m - 3 } else { m + 9 };
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Konversi detik epoch → `YYYY-MM-DDTHH:MM:SSZ` (UTC, tanpa library waktu).
pub fn format_epoch_utc(epoch: i64) -> String {
    let (y, mo, d, h, mi, s) = epoch_to_parts(epoch);
    format!("{y:04}-{mo:02}-{d:02}T{h:02}:{mi:02}:{s:02}Z")
}

fn epoch_to_parts(epoch: i64) -> (i64, i64, i64, i64, i64, i64) {
    let days = epoch.div_euclid(86_400);
    let rem = epoch.rem_euclid(86_400);
    let (h, mi, s) = (rem / 3600, (rem % 3600) / 60, rem % 60);
    // Civil-from-days (Howard Hinnant).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    (y, m, d, h, mi, s)
}
