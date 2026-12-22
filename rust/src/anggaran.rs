//! Anggaran per kategori: batas bulanan (opsional per bulan), terpakai dari
//! transaksi keluar, dan status peringatan (≥80%, lewat batas).
//!
//! Rumus: terpakai = SUM(nominal) transaksi jenis 'keluar' dengan kategori sama
//! (tanpa beda huruf besar/kecil) dan tanggal di bulan `YYYY-MM`. Baris anggaran
//! berlaku untuk semua bulan bila `bulan` NULL; baris khusus bulan itu menimpa
//! baris umum dengan kategori sama. Persen = terpakai × 100 / batas dibulatkan
//! ke bawah (80% baru disebut saat benar-benar mencapai 80%); batas 0 → persen
//! NULL (tanpa pembagian nol) dan langsung "lewat" begitu ada pengeluaran.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::error::{Error, Result};
use crate::validate;
use crate::db;

/// Persentase saat anggaran mulai diperingatkan.
pub const AMBANG_PERINGATAN: i64 = 80;
/// Batas maksimum satu anggaran (Rupiah) = batas nominal transaksi.
pub const BATAS_MAX: i64 = 999_999_999_999;

/// Satu baris anggaran. `bulan` NULL = berlaku tiap bulan.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Anggaran {
    pub id: i64,
    pub kategori: String,
    pub batas: i64,
    pub bulan: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// Anggaran yang berlaku + pemakaian bulan itu. `persen` NULL bila batas 0.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct StatusAnggaran {
    pub id: i64,
    pub kategori: String,
    pub batas: i64,
    pub bulan: Option<String>,
    pub terpakai: i64,
    /// terpakai × 100 / batas (ke bawah); NULL bila batas 0.
    pub persen: Option<i64>,
    /// Sisa = batas − terpakai (negatif bila lewat).
    pub sisa: i64,
    /// "lewat" | "peringatan" | "aman"
    pub status: String,
}

#[derive(Debug, Clone, Default)]
pub struct InputAnggaran {
    pub id: Option<i64>,
    pub kategori: String,
    pub batas: i64,
    /// "YYYY-MM" atau kosong/NULL = berlaku tiap bulan.
    pub bulan: Option<String>,
}

const KOLOM: &str = "a.id, a.kategori, a.batas, a.bulan, a.created_at, a.updated_at";

fn dari_baris(r: &rusqlite::Row) -> rusqlite::Result<Anggaran> {
    Ok(Anggaran {
        id: r.get(0)?,
        kategori: r.get(1)?,
        batas: r.get(2)?,
        bulan: r.get(3)?,
        created_at: r.get(4)?,
        updated_at: r.get(5)?,
    })
}

/// Semua anggaran, urut kategori lalu bulan (umum dulu).
pub fn list(conn: &Connection) -> Result<Vec<Anggaran>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {KOLOM} FROM anggaran a ORDER BY a.kategori COLLATE NOCASE, a.bulan IS NOT NULL, a.bulan, a.id"
    ))?;
    let rows = stmt.query_map([], dari_baris)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn ambil(conn: &Connection, id: i64) -> Result<Anggaran> {
    conn.query_row(&format!("SELECT {KOLOM} FROM anggaran a WHERE a.id = ?1"), [id], dari_baris)
        .optional()?
        .ok_or_else(|| Error::not_found(format!("Anggaran {id} tidak ditemukan")))
}

fn parse_batas(n: i64) -> Result<i64> {
    if !(0..=BATAS_MAX).contains(&n) {
        return Err(Error::invalid(format!("Batas anggaran harus 0–{BATAS_MAX}")));
    }
    Ok(n)
}

pub fn simpan(conn: &Connection, input: &InputAnggaran) -> Result<Anggaran> {
    let kategori = validate::parse_kategori(&input.kategori)?;
    let batas = parse_batas(input.batas)?;
    let bulan = validate::parse_bulan(input.bulan.as_deref())?;
    let now = db::now_utc();

    // Satu batas per kategori-bulan (NULL = umum); baris lain yang bentrok ditolak.
    let id_bentrok: Option<i64> = conn
        .query_row(
            "SELECT id FROM anggaran WHERE kategori = ?1 COLLATE NOCASE AND bulan IS ?2",
            params![kategori, bulan],
            |r| r.get(0),
        )
        .optional()?;
    if let Some(id_lain) = id_bentrok {
        if Some(id_lain) != input.id {
            return Err(Error::invalid(format!("Anggaran {kategori} untuk bulan itu sudah ada")));
        }
    }

    match input.id {
        Some(id) => {
            let n = conn.execute(
                "UPDATE anggaran SET kategori = ?1, batas = ?2, bulan = ?3, updated_at = ?4 WHERE id = ?5",
                params![kategori, batas, bulan, now, id],
            )?;
            if n == 0 {
                return Err(Error::not_found(format!("Anggaran {id} tidak ditemukan")));
            }
        }
        None => {
            conn.execute(
                "INSERT INTO anggaran (kategori, batas, bulan, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)",
                params![kategori, batas, bulan, now],
            )?;
        }
    }
    ambil(conn, input.id.unwrap_or_else(|| conn.last_insert_rowid()))
}

pub fn hapus(conn: &Connection, id: i64) -> Result<i64> {
    let n = conn.execute("DELETE FROM anggaran WHERE id = ?1", [id])?;
    if n == 0 {
        return Err(Error::not_found(format!("Anggaran {id} tidak ditemukan")));
    }
    Ok(id)
}

/// Total pengeluaran per kategori pada bulan `YYYY-MM`.
fn terpakai_per_kategori(conn: &Connection, bulan: &str) -> Result<Vec<(String, i64)>> {
    let awal = format!("{bulan}-01");
    // Perbandingan teks: tanggal bulan itu selalu < "YYYY-MM-32".
    let akhir = format!("{bulan}-32");
    let mut stmt = conn.prepare(
        "SELECT kategori, SUM(nominal) FROM transaksi
         WHERE jenis = 'keluar' AND tanggal >= ?1 AND tanggal < ?2
         GROUP BY kategori COLLATE NOCASE",
    )?;
    let rows = stmt.query_map(params![awal, akhir], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn status_dari(batas: i64, terpakai: i64) -> (Option<i64>, i64, &'static str) {
    let persen = if batas > 0 { Some(terpakai.saturating_mul(100) / batas) } else { None };
    let status = if terpakai > batas {
        "lewat"
    } else if batas > 0 && terpakai.saturating_mul(100) >= batas.saturating_mul(AMBANG_PERINGATAN) {
        "peringatan"
    } else {
        "aman"
    };
    (persen, batas - terpakai, status)
}

/// Anggaran yang berlaku bulan `YYYY-MM` + pemakaiannya.
pub fn status(conn: &Connection, bulan: &str) -> Result<Vec<StatusAnggaran>> {
    let bulan = validate::parse_bulan(Some(bulan))?
        .ok_or_else(|| Error::invalid("Bulan wajib diisi"))?;
    let terpakai = terpakai_per_kategori(conn, &bulan)?;
    let pakai = |k: &str| -> i64 {
        terpakai.iter().find(|(k2, _)| k2.eq_ignore_ascii_case(k)).map(|(_, n)| *n).unwrap_or(0)
    };

    // Baris khusus bulan ini menang atas baris umum dengan kategori sama.
    let semua = list(conn)?;
    let mut efektif: Vec<&Anggaran> = Vec::new();
    for a in semua.iter().filter(|a| a.bulan.as_deref() == Some(bulan.as_str())) {
        efektif.push(a);
    }
    for a in semua.iter().filter(|a| a.bulan.is_none()) {
        if !efektif.iter().any(|e| e.kategori.eq_ignore_ascii_case(&a.kategori)) {
            efektif.push(a);
        }
    }

    let mut hasil: Vec<StatusAnggaran> = efektif
        .into_iter()
        .map(|a| {
            let t = pakai(&a.kategori);
            let (persen, sisa, status) = status_dari(a.batas, t);
            StatusAnggaran {
                id: a.id,
                kategori: a.kategori.clone(),
                batas: a.batas,
                bulan: a.bulan.clone(),
                terpakai: t,
                persen,
                sisa,
                status: status.to_string(),
            }
        })
        .collect();
    hasil.sort_by(|x, y| x.kategori.to_lowercase().cmp(&y.kategori.to_lowercase()).then(x.id.cmp(&y.id)));
    Ok(hasil)
}
