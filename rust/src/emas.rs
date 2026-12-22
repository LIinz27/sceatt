//! CRUD kepemilikan emas + normalisasi modal.

use rusqlite::{params, Connection, OptionalExtension};

use crate::error::{Error, Result};
use crate::model::{Emas, KomponenNilai};
use crate::validate;

#[derive(Debug, Clone, Default)]
pub struct InputEmas {
    pub id: Option<i64>,
    pub gram: String,
    pub mode: String, // "total" | "per_gram"
    pub harga: i64,
    pub tanggal_beli: String,
    pub catatan: Option<String>,
}

const KOLOM: &str = "id, gram_mg, harga_per_gram, modal_total, tanggal_beli, catatan, created_at, updated_at";

fn dari_baris(r: &rusqlite::Row<'_>) -> rusqlite::Result<Emas> {
    Ok(Emas {
        id: r.get(0)?,
        gram_mg: r.get(1)?,
        harga_per_gram: r.get(2)?,
        modal_total: r.get(3)?,
        tanggal_beli: r.get(4)?,
        catatan: r.get(5)?,
        created_at: r.get(6)?,
        updated_at: r.get(7)?,
    })
}

pub fn list(conn: &Connection) -> Result<Vec<Emas>> {
    let mut stmt = conn.prepare(&format!("SELECT {KOLOM} FROM emas ORDER BY tanggal_beli DESC, id DESC"))?;
    let rows = stmt.query_map([], dari_baris)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn ambil(conn: &Connection, id: i64) -> Result<Emas> {
    conn.query_row(&format!("SELECT {KOLOM} FROM emas WHERE id = ?1"), [id], dari_baris)
        .optional()?
        .ok_or_else(|| Error::not_found(format!("Emas {id} tidak ditemukan")))
}

pub fn simpan(conn: &Connection, input: &InputEmas) -> Result<Emas> {
    let gram_mg = validate::parse_gram_mg(&input.gram)?;
    let harga = validate::parse_harga(input.harga)?;
    let (gram_mg, harga_per_gram, modal_total) = validate::normalisasi_emas(gram_mg, &input.mode, harga)?;
    let tanggal = validate::parse_tanggal(&input.tanggal_beli)?;
    let catatan = validate::parse_catatan(input.catatan.as_deref())?;
    let now = crate::db::now_utc();

    let id = match input.id {
        Some(id) => {
            let n = conn.execute(
                "UPDATE emas SET gram_mg = ?1, harga_per_gram = ?2, modal_total = ?3,
                        tanggal_beli = ?4, catatan = ?5, updated_at = ?6 WHERE id = ?7",
                params![gram_mg, harga_per_gram, modal_total, tanggal, catatan, now, id],
            )?;
            if n == 0 {
                return Err(Error::not_found(format!("Emas {id} tidak ditemukan")));
            }
            id
        }
        None => {
            conn.execute(
                "INSERT INTO emas (gram_mg, harga_per_gram, modal_total, tanggal_beli, catatan, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
                params![gram_mg, harga_per_gram, modal_total, tanggal, catatan, now],
            )?;
            conn.last_insert_rowid()
        }
    };
    ambil(conn, id)
}

pub fn hapus(conn: &Connection, id: i64) -> Result<i64> {
    let n = conn.execute("DELETE FROM emas WHERE id = ?1", [id])?;
    if n == 0 {
        return Err(Error::not_found(format!("Emas {id} tidak ditemukan")));
    }
    Ok(id)
}

pub fn total(conn: &Connection) -> Result<(i64, i64)> {
    conn.query_row(
        "SELECT COALESCE(SUM(gram_mg), 0), COALESCE(SUM(modal_total), 0) FROM emas",
        [],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .map_err(Into::into)
}

// ── valuasi per pecahan ────────────────────────────────────────────────────

/// Nilai buyback satu kepemilikan dari tabel harga per pecahan.
///
/// Aturan (keputusan direktur 20 Des): dekomposisi gram dari pecahan TERBESAR,
/// karena harga tidak proporsional (2×1 g ≠ 1×2 g):
///   2 g   → harga 2 g
///   2,5 g → harga 2 g + harga 0,5 g
/// Sisa yang lebih kecil dari pecahan terkecil dihitung pro-rata dari pecahan
/// terkecil itu (pecahan itu ditandai `pro_rata`).
///
/// `pecahan`: (gram_mg, harga_buyback untuk gram_mg itu), urutan bebas.
/// Kosong / tidak ada yang ≤ gram → nilai 0 dan `pro_rata` false.
pub fn dekomposisi(gram_mg: i64, pecahan: &[(i64, i64)]) -> (Vec<KomponenNilai>, bool) {
    let mut urut: Vec<(i64, i64)> = pecahan.to_vec();
    urut.sort_by(|a, b| b.0.cmp(&a.0));
    let mut sisa = gram_mg.max(0);
    let mut komponen = Vec::new();
    let mut ada_pro_rata = false;
    for (g, harga) in &urut {
        if sisa <= 0 {
            break;
        }
        if *g > sisa {
            continue;
        }
        let n = sisa / g;
        komponen.push(KomponenNilai {
            gram_mg: g * n,
            harga_buyback: harga * n,
            pro_rata: false,
        });
        sisa -= n * g;
    }
    if sisa > 0 {
        if let Some((g, harga)) = urut.last() {
            let nilai = ((sisa as i128 * *harga as i128) / *g as i128) as i64;
            komponen.push(KomponenNilai { gram_mg: sisa, harga_buyback: nilai, pro_rata: true });
            ada_pro_rata = true;
        }
    }
    (komponen, ada_pro_rata)
}

/// Total nilai buyback dari komponen (dipakai ringkasan & bridge).
pub fn nilai_komponen(k: &[KomponenNilai]) -> i64 {
    k.iter().map(|x| x.harga_buyback).sum()
}
