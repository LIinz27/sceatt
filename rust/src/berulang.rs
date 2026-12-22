//! Transaksi berulang / pengingat tagihan: template jadwal (bulanan, mingguan,
//! tahunan) dan kartu "Tagihan mendatang" di Beranda.
//!
//! Aturan jadwal:
//! - `tanggal_berikutnya` = jatuh tempo berikutnya yang ditampilkan.
//! - Saat tagihan dicatat, jadwal maju SATU periode (bukan sampai lewat hari ini).
//! - Bulanan & tahunan memakai `hari_patokan` (tanggal asli 1..31): 31 Jan →
//!   28/29 Feb → 31 Mar, jadi tanggal tidak melenceng setelah Februari.
//! - Mingguan selalu +7 hari.
//! - Tidak ada pencatatan otomatis: transaksi hanya dibuat setelah konfirmasi.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::error::{Error, Result};
use crate::{db, simpanan, validate};

pub const JADWAL: &[&str] = &["bulanan", "mingguan", "tahunan"];
pub const NAMA_MAX: usize = 60;
/// Jendela "mendatang" untuk kartu Beranda (hari).
pub const JENDELA_HARI: i64 = 14;

#[derive(Debug, Clone, Default)]
pub struct InputBerulang {
    pub id: Option<i64>,
    pub nama: String,
    pub nominal: i64,
    pub arah: String, // "masuk" | "keluar"
    pub akun_id: i64,
    pub kategori: String,
    pub jadwal: String, // "bulanan" | "mingguan" | "tahunan"
    pub tanggal_berikutnya: String,
    /// None = pertahankan nilai lama (update) / true (insert baru).
    pub aktif: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Berulang {
    pub id: i64,
    pub nama: String,
    pub nominal: i64,
    pub arah: String,
    pub akun_id: i64,
    pub akun: String,
    pub kategori: String,
    pub jadwal: String,
    pub tanggal_berikutnya: String,
    /// Tanggal asli dalam bulan (1..31) untuk jadwal bulanan/tahunan.
    pub hari_patokan: i64,
    pub aktif: bool,
    pub terakhir_dibuat: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

// ── aritmetika tanggal ─────────────────────────────────────────────────────

fn bagian(t: &str) -> (i64, i64, i64) {
    let n = |a: usize, z: usize| t[a..z].parse::<i64>().unwrap_or(0);
    (n(0, 4), n(5, 7), n(8, 10))
}

/// Tanggal `YYYY-MM-DD` + `n` hari.
pub fn tambah_hari(tanggal: &str, n: i64) -> Result<String> {
    let t = validate::parse_tanggal(tanggal)?;
    let (y, m, d) = bagian(&t);
    let e = db::days_from_civil(y, m, d) + n;
    Ok(db::format_epoch_utc(e * 86_400)[..10].to_string())
}

fn maju_bulanan(tanggal: &str, patokan: i64) -> Result<String> {
    let t = validate::parse_tanggal(tanggal)?;
    let (y, m, _) = bagian(&t);
    let total = y * 12 + (m - 1) + 1;
    let (ny, nm) = (total.div_euclid(12), total.rem_euclid(12) + 1);
    let nd = patokan.min(validate::days_in_month(ny, nm));
    Ok(format!("{ny:04}-{nm:02}-{nd:02}"))
}

fn maju_tahunan(tanggal: &str, patokan: i64) -> Result<String> {
    let t = validate::parse_tanggal(tanggal)?;
    let (y, m, _) = bagian(&t);
    let ny = y + 1;
    let nd = patokan.min(validate::days_in_month(ny, m));
    Ok(format!("{ny:04}-{m:02}-{nd:02}"))
}

/// Tanggal satu periode setelah `tanggal` untuk `jadwal`.
pub fn maju_jadwal(jadwal: &str, tanggal: &str, patokan: i64) -> Result<String> {
    match jadwal {
        "mingguan" => tambah_hari(tanggal, 7),
        "bulanan" => maju_bulanan(tanggal, patokan),
        "tahunan" => maju_tahunan(tanggal, patokan),
        _ => Err(Error::invalid("Jadwal harus 'bulanan', 'mingguan', atau 'tahunan'")),
    }
}

/// Jadwal maju satu periode untuk template `b`.
pub fn maju(b: &Berulang) -> Result<String> {
    maju_jadwal(&b.jadwal, &b.tanggal_berikutnya, b.hari_patokan)
}

/// Patokan setelah simpan: pertahankan patokan lama bila tanggal baru masih
/// konsisten dengannya (28 Feb dari patokan 31), selain itu ikut tanggal baru.
fn patokan_baru(lama: Option<i64>, tanggal: &str) -> i64 {
    let (_, m, d) = bagian(tanggal);
    let y = bagian(tanggal).0;
    match lama {
        Some(p) if d == p.min(validate::days_in_month(y, m)) => p,
        _ => d,
    }
}

// ── validasi ───────────────────────────────────────────────────────────────

fn parse_nama(s: &str) -> Result<String> {
    let s = s.trim();
    if s.is_empty() {
        return Err(Error::invalid("Nama template wajib diisi"));
    }
    if s.chars().count() > NAMA_MAX {
        return Err(Error::invalid("Nama template maksimal 60 karakter"));
    }
    Ok(s.to_string())
}

fn parse_jadwal(s: &str) -> Result<String> {
    let s = s.trim();
    if JADWAL.contains(&s) {
        Ok(s.to_string())
    } else {
        Err(Error::invalid("Jadwal harus 'bulanan', 'mingguan', atau 'tahunan'"))
    }
}

// ── CRUD ──────────────────────────────────────────────────────────────────

const KOLOM: &str = "b.id, b.nama, b.nominal, b.arah, b.akun_id, a.nama, b.kategori, b.jadwal, \
                     b.tanggal_berikutnya, b.hari_patokan, b.aktif, b.terakhir_dibuat, \
                     b.created_at, b.updated_at";
const DARI: &str = "FROM berulang b JOIN akun a ON a.id = b.akun_id";

fn dari_baris(r: &rusqlite::Row<'_>) -> rusqlite::Result<Berulang> {
    Ok(Berulang {
        id: r.get(0)?,
        nama: r.get(1)?,
        nominal: r.get(2)?,
        arah: r.get(3)?,
        akun_id: r.get(4)?,
        akun: r.get(5)?,
        kategori: r.get(6)?,
        jadwal: r.get(7)?,
        tanggal_berikutnya: r.get(8)?,
        hari_patokan: r.get(9)?,
        aktif: r.get::<_, i64>(10)? != 0,
        terakhir_dibuat: r.get(11)?,
        created_at: r.get(12)?,
        updated_at: r.get(13)?,
    })
}

pub fn list(conn: &Connection) -> Result<Vec<Berulang>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {KOLOM} {DARI} ORDER BY b.aktif DESC, b.tanggal_berikutnya, b.id"
    ))?;
    let rows = stmt.query_map([], dari_baris)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn ambil(conn: &Connection, id: i64) -> Result<Berulang> {
    conn.query_row(&format!("SELECT {KOLOM} {DARI} WHERE b.id = ?1"), [id], dari_baris)
        .optional()?
        .ok_or_else(|| Error::not_found(format!("Template berulang {id} tidak ditemukan")))
}

pub fn simpan(conn: &Connection, input: &InputBerulang) -> Result<Berulang> {
    let nama = parse_nama(&input.nama)?;
    let nominal = validate::parse_nominal(input.nominal)?;
    let arah = validate::parse_jenis(&input.arah)?;
    validate::pastikan_akun(conn, input.akun_id)?;
    let kategori = validate::parse_kategori(&input.kategori)?;
    let jadwal = parse_jadwal(&input.jadwal)?;
    let tanggal = validate::parse_tanggal(&input.tanggal_berikutnya)?;
    let now = db::now_utc();

    let id = match input.id {
        Some(id) => {
            let lama = ambil(conn, id)?;
            let patokan = patokan_baru(Some(lama.hari_patokan), &tanggal);
            let aktif = input.aktif.map(i64::from).unwrap_or(i64::from(lama.aktif));
            let n = conn.execute(
                "UPDATE berulang SET nama = ?1, nominal = ?2, arah = ?3, akun_id = ?4,
                        kategori = ?5, jadwal = ?6, tanggal_berikutnya = ?7, hari_patokan = ?8,
                        aktif = ?9, updated_at = ?10 WHERE id = ?11",
                params![nama, nominal, arah, input.akun_id, kategori, jadwal, tanggal, patokan, aktif, now, id],
            )?;
            if n == 0 {
                return Err(Error::not_found(format!("Template berulang {id} tidak ditemukan")));
            }
            id
        }
        None => {
            let patokan = patokan_baru(None, &tanggal);
            let aktif = i64::from(input.aktif.unwrap_or(true));
            conn.execute(
                "INSERT INTO berulang (nama, nominal, arah, akun_id, kategori, jadwal,
                        tanggal_berikutnya, hari_patokan, aktif, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)",
                params![nama, nominal, arah, input.akun_id, kategori, jadwal, tanggal, patokan, aktif, now],
            )?;
            conn.last_insert_rowid()
        }
    };
    ambil(conn, id)
}

pub fn hapus(conn: &Connection, id: i64) -> Result<i64> {
    let n = conn.execute("DELETE FROM berulang WHERE id = ?1", [id])?;
    if n == 0 {
        return Err(Error::not_found(format!("Template berulang {id} tidak ditemukan")));
    }
    Ok(id)
}

// ── tampilan & tagihan mendatang ───────────────────────────────────────────

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct HasilCatat {
    pub transaksi: crate::model::Transaksi,
    pub berulang: Berulang,
}

/// Catat satu tagihan sekarang: buat transaksi bertanggal `tanggal_berikutnya`
/// (atau `tanggal` bila dikirim) lalu maju satu periode. Atomik: gagal di
/// tengah = tidak ada transaksi setengah jadi dan jadwal tidak bergeser.
/// Satu kemunculan hanya boleh dicatat sekali (`terakhir_dibuat`).
pub fn catat(conn: &Connection, id: i64, tanggal: Option<&str>) -> Result<HasilCatat> {
    let b = ambil(conn, id)?;
    if !b.aktif {
        return Err(Error::invalid("Template berulang tidak aktif"));
    }
    let tanggal = match tanggal.map(str::trim).filter(|s| !s.is_empty()) {
        Some(t) => validate::parse_tanggal(t)?,
        None => b.tanggal_berikutnya.clone(),
    };
    if b.terakhir_dibuat.as_deref() == Some(tanggal.as_str()) {
        return Err(Error::new(
            crate::error::DUPLICATE,
            format!("Tagihan {tanggal} untuk \"{}\" sudah dicatat", b.nama),
        ));
    }
    let berikutnya = maju_jadwal(&b.jadwal, &tanggal, b.hari_patokan)?;
    let now = db::now_utc();

    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "INSERT INTO transaksi (jenis, nominal, kategori, akun_id, tanggal, catatan, sumber, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'manual', ?7, ?7)",
        params![b.arah, b.nominal, b.kategori, b.akun_id, tanggal, b.nama, now],
    )?;
    let tid = tx.last_insert_rowid();
    tx.execute(
        "UPDATE berulang SET tanggal_berikutnya = ?1, terakhir_dibuat = ?2, updated_at = ?3 WHERE id = ?4",
        params![berikutnya, tanggal, now, id],
    )?;
    tx.commit()?;
    Ok(HasilCatat { transaksi: crate::transaksi::ambil(conn, tid)?, berulang: ambil(conn, id)? })
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BerulangTampil {
    #[serde(flatten)]
    pub berulang: Berulang,
    /// Hari lagi ke `tanggal_berikutnya`; negatif = sudah lewat.
    pub hari_lagi: i64,
}

pub fn list_tampil(conn: &Connection, hari_ini: &str) -> Result<Vec<BerulangTampil>> {
    let hari = validate::parse_tanggal(hari_ini)?;
    Ok(list(conn)?
        .into_iter()
        .map(|b| {
            let hari_lagi = simpanan::hari_antara(&hari, &b.tanggal_berikutnya);
            BerulangTampil { berulang: b, hari_lagi }
        })
        .collect())
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DaftarTagihan {
    pub tanggal: String,
    /// Batas akhir jendela (tanggal + jendela hari).
    pub batas: String,
    pub jendela_hari: i64,
    /// Template aktif dengan `tanggal_berikutnya <= batas` (termasuk yang lewat),
    /// terdekat dulu.
    pub items: Vec<BerulangTampil>,
}

/// Tagihan yang jatuh tempo dalam `jendela` hari dari `tanggal` (termasuk lewat).
pub fn jatuh_tempo(conn: &Connection, tanggal: &str, jendela: i64) -> Result<DaftarTagihan> {
    let hari = validate::parse_tanggal(tanggal)?;
    let batas = tambah_hari(&hari, jendela.max(0))?;
    let mut items: Vec<BerulangTampil> = list_tampil(conn, &hari)?
        .into_iter()
        .filter(|t| t.berulang.aktif && t.berulang.tanggal_berikutnya <= batas)
        .collect();
    items.sort_by(|a, b| {
        (a.berulang.tanggal_berikutnya.clone(), a.berulang.id)
            .cmp(&(b.berulang.tanggal_berikutnya.clone(), b.berulang.id))
    });
    Ok(DaftarTagihan { tanggal: hari, batas, jendela_hari: jendela, items })
}
