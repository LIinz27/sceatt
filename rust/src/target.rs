//! Target tabungan (dana darurat, beli X): progres otomatis.
//!
//! Sumber angka tersimpan hanya satu dari dua: `simpanan_id` terisi → pokok
//! simpanan itu (bunga tidak dihitung, pokok dianggap tetap); kosong → Σ setoran
//! manual di `target_setoran`. Progres di-cap di `nominal_target` (tersimpan ≤
//! target, persen ≤ 100); Σ mentah tetap dilaporkan sebagai `terkumpul`.
//! Perkiraan tanggal tercapai memakai laju rata-rata setoran manual (Σ mentah /
//! hari sejak setoran pertama); tanpa setoran manual atau sudah tercapai → NULL.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::error::{Error, Result};
use crate::model::Target;
use crate::{db, simpanan, validate};

/// Nama target maksimal 60 karakter (sama dengan nama simpanan/kategori).
pub const NAMA_MAX: usize = 60;

#[derive(Debug, Clone, Default)]
pub struct InputTarget {
    pub id: Option<i64>,
    pub nama: String,
    pub nominal_target: i64,
    pub tanggal_target: Option<String>,
    /// Simpanan sumber progres; NULL = setoran manual.
    pub simpanan_id: Option<i64>,
    /// None saat update = aktif lama dipertahankan.
    pub aktif: Option<bool>,
}

/// Satu setoran manual ke target (tanpa bunga, tanggal bebas).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Setoran {
    pub id: i64,
    pub target_id: i64,
    pub nominal: i64,
    pub tanggal: String,
    pub created_at: String,
}

/// Baris target + progres. `persen` 1 desimal (0–100), `perkiraan_tanggal`
/// NULL bila sudah tercapai / tanpa setoran manual / sumber simpanan.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct TargetTampil {
    #[serde(flatten)]
    pub target: Target,
    /// Tersimpan dibatasi nominal_target.
    pub tersimpan: i64,
    /// Total mentah sebelum cap (bisa melebihi nominal_target).
    pub terkumpul: i64,
    pub sisa: i64,
    pub persen: f64,
    pub tercapai: bool,
    pub perkiraan_tanggal: Option<String>,
    /// Hari lagi sampai perkiraan tanggal (None bila tanpa perkiraan).
    pub hari_lagi: Option<i64>,
    pub setoran: Vec<Setoran>,
}

fn parse_nama(s: &str) -> Result<String> {
    let s = s.trim();
    if s.is_empty() {
        return Err(Error::invalid("Nama target wajib diisi"));
    }
    if s.chars().count() > NAMA_MAX {
        return Err(Error::invalid("Nama target maksimal 60 karakter"));
    }
    Ok(s.to_string())
}

fn parse_tanggal_opsional(t: Option<&str>) -> Result<Option<String>> {
    match t.map(str::trim).filter(|s| !s.is_empty()) {
        Some(s) => Ok(Some(validate::parse_tanggal(s)?)),
        None => Ok(None),
    }
}

const KOLOM: &str = "t.id, t.nama, t.nominal_target, t.tanggal_target, t.simpanan_id, \
                     s.nama, t.aktif, t.created_at, t.updated_at";
const DARI: &str = "FROM target t LEFT JOIN simpanan s ON s.id = t.simpanan_id";

fn dari_baris(r: &rusqlite::Row<'_>) -> rusqlite::Result<Target> {
    Ok(Target {
        id: r.get(0)?,
        nama: r.get(1)?,
        nominal_target: r.get(2)?,
        tanggal_target: r.get(3)?,
        simpanan_id: r.get(4)?,
        simpanan: r.get(5)?,
        aktif: r.get::<_, i64>(6)? != 0,
        created_at: r.get(7)?,
        updated_at: r.get(8)?,
    })
}

/// Semua target: aktif dulu, terbaru dulu.
pub fn list(conn: &Connection) -> Result<Vec<Target>> {
    let mut stmt = conn.prepare(&format!("SELECT {KOLOM} {DARI} ORDER BY t.aktif DESC, t.id DESC"))?;
    let rows = stmt.query_map([], dari_baris)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn ambil(conn: &Connection, id: i64) -> Result<Target> {
    conn.query_row(&format!("SELECT {KOLOM} {DARI} WHERE t.id = ?1"), [id], dari_baris)
        .optional()?
        .ok_or_else(|| Error::not_found(format!("Target {id} tidak ditemukan")))
}

pub fn simpan(conn: &Connection, input: &InputTarget) -> Result<Target> {
    let nama = parse_nama(&input.nama)?;
    let nominal_target = validate::parse_nominal(input.nominal_target)?;
    let tanggal_target = parse_tanggal_opsional(input.tanggal_target.as_deref())?;
    if let Some(sid) = input.simpanan_id {
        let ada: Option<i64> = conn
            .query_row("SELECT id FROM simpanan WHERE id = ?1", [sid], |r| r.get(0))
            .optional()?;
        if ada.is_none() {
            return Err(Error::invalid("Simpanan sumber tidak ditemukan"));
        }
    }
    let now = db::now_utc();

    let id = match input.id {
        Some(id) => {
            let lama = ambil(conn, id)?;
            let aktif = input.aktif.unwrap_or(lama.aktif);
            let n = conn.execute(
                "UPDATE target SET nama = ?1, nominal_target = ?2, tanggal_target = ?3,
                        simpanan_id = ?4, aktif = ?5, updated_at = ?6 WHERE id = ?7",
                params![nama, nominal_target, tanggal_target, input.simpanan_id, aktif as i64, now, id],
            )?;
            if n == 0 {
                return Err(Error::not_found(format!("Target {id} tidak ditemukan")));
            }
            id
        }
        None => {
            let aktif = input.aktif.unwrap_or(true);
            conn.execute(
                "INSERT INTO target (nama, nominal_target, tanggal_target, simpanan_id, aktif,
                        created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
                params![nama, nominal_target, tanggal_target, input.simpanan_id, aktif as i64, now],
            )?;
            conn.last_insert_rowid()
        }
    };
    ambil(conn, id)
}

/// Hapus target; setoran manualnya ikut terhapus (FK ON DELETE CASCADE).
pub fn hapus(conn: &Connection, id: i64) -> Result<i64> {
    let n = conn.execute("DELETE FROM target WHERE id = ?1", [id])?;
    if n == 0 {
        return Err(Error::not_found(format!("Target {id} tidak ditemukan")));
    }
    Ok(id)
}

// ── setoran manual ───────────────────────────────────────────────────────

fn setoran_baris(r: &rusqlite::Row<'_>) -> rusqlite::Result<Setoran> {
    Ok(Setoran {
        id: r.get(0)?,
        target_id: r.get(1)?,
        nominal: r.get(2)?,
        tanggal: r.get(3)?,
        created_at: r.get(4)?,
    })
}

/// Setoran target ini, terbaru dulu.
pub fn list_setoran(conn: &Connection, target_id: i64) -> Result<Vec<Setoran>> {
    let mut stmt = conn.prepare(
        "SELECT id, target_id, nominal, tanggal, created_at FROM target_setoran
         WHERE target_id = ?1 ORDER BY tanggal DESC, id DESC",
    )?;
    let rows = stmt.query_map([target_id], setoran_baris)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

/// Tambah setoran manual; `tanggal` None = hari ini (UTC, sama dengan simpanan).
pub fn simpan_setoran(conn: &Connection, target_id: i64, nominal: i64, tanggal: Option<&str>) -> Result<Setoran> {
    ambil(conn, target_id)?;
    let nominal = validate::parse_nominal(nominal)?;
    let tanggal = simpanan::hari_ini(tanggal)?;
    let now = db::now_utc();
    conn.execute(
        "INSERT INTO target_setoran (target_id, nominal, tanggal, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![target_id, nominal, tanggal, now],
    )?;
    let id = conn.last_insert_rowid();
    conn.query_row(
        "SELECT id, target_id, nominal, tanggal, created_at FROM target_setoran WHERE id = ?1",
        [id],
        setoran_baris,
    )
    .map_err(Into::into)
}

pub fn hapus_setoran(conn: &Connection, id: i64) -> Result<i64> {
    let n = conn.execute("DELETE FROM target_setoran WHERE id = ?1", [id])?;
    if n == 0 {
        return Err(Error::not_found(format!("Setoran {id} tidak ditemukan")));
    }
    Ok(id)
}

// ── progres ──────────────────────────────────────────────────────────────

/// Tanggal `tanggal` + `hari` hari (format YYYY-MM-DD).
fn tambah_hari(tanggal: &str, hari: i64) -> Result<String> {
    let t = validate::parse_tanggal(tanggal)?;
    let n = |a: usize, z: usize| t[a..z].parse::<i64>().unwrap_or(0);
    let epoch_hari = db::days_from_civil(n(0, 4), n(5, 7), n(8, 10)) + hari;
    Ok(db::format_epoch_utc(epoch_hari * 86_400)[..10].to_string())
}

/// Total mentah target: pokok simpanan terkait (bila ada), atau Σ setoran.
fn total_mentah(conn: &Connection, t: &Target, setoran: &[Setoran]) -> Result<i64> {
    if let Some(sid) = t.simpanan_id {
        let pokok: Option<i64> = conn
            .query_row("SELECT pokok FROM simpanan WHERE id = ?1", [sid], |r| r.get(0))
            .optional()?;
        return Ok(pokok.unwrap_or(0));
    }
    Ok(setoran.iter().map(|s| s.nominal).sum())
}

/// Progres satu target pada `hari_ini`.
pub fn tampil(conn: &Connection, t: Target, hari_ini: &str) -> Result<TargetTampil> {
    let hari = validate::parse_tanggal(hari_ini)?;
    let setoran = list_setoran(conn, t.id)?;
    let terkumpul = total_mentah(conn, &t, &setoran)?;
    let tersimpan = terkumpul.min(t.nominal_target);
    let tercapai = tersimpan >= t.nominal_target;
    let sisa = t.nominal_target - tersimpan;
    // Persen 1 desimal, half up, di-cap 100.
    let sepuluh = ((tersimpan as i128 * 1000 + t.nominal_target as i128 / 2) / t.nominal_target as i128) as i64;
    let persen = sepuluh.min(1000) as f64 / 10.0;

    // Perkiraan hanya dari laju setoran manual (sumber simpanan tanpa laju).
    let (perkiraan_tanggal, hari_lagi) = if tercapai || t.simpanan_id.is_some() || terkumpul <= 0 {
        (None, None)
    } else {
        let pertama = setoran.iter().map(|s| s.tanggal.as_str()).min().unwrap_or(hari.as_str());
        let berlalu = simpanan::hari_antara(pertama, &hari).max(1) as f64;
        let laju = terkumpul as f64 / berlalu;
        if laju <= 0.0 {
            (None, None)
        } else {
            let n = (sisa as f64 / laju).ceil().max(1.0) as i64;
            (Some(tambah_hari(&hari, n)?), Some(n))
        }
    };

    Ok(TargetTampil {
        target: t,
        tersimpan,
        terkumpul,
        sisa,
        persen,
        tercapai,
        perkiraan_tanggal,
        hari_lagi,
        setoran,
    })
}

pub fn list_tampil(conn: &Connection, hari_ini: &str) -> Result<Vec<TargetTampil>> {
    let hari = validate::parse_tanggal(hari_ini)?;
    list(conn)?.into_iter().map(|t| tampil(conn, t, &hari)).collect()
}
