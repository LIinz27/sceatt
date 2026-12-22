//! Aturan auto-kategori dari notifikasi: pola teks (merchant) → kategori.
//!
//! Saat usulan notifikasi dibuat (dan karenanya saat dicatat), teks notifikasi
//! dicocokkan ke pola aturan yang aktif. Pola dicocokkan case-insensitive
//! sebagai potongan teks (substring); bila beberapa aturan cocok, prioritas
//! tertinggi menang, seri → id terkecil (aturan tertua). Hasilnya hanya
//! mengisi kategori default: kategori eksplisit dari pemanggil/dialog Catat
//! selalu menang dan tetap bisa dikoreksi.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::error::{Error, Result};
use crate::{db, validate};

/// Panjang maksimum pola aturan (karakter).
pub const POLA_MAX: usize = 60;
pub const PRIORITAS_MIN: i64 = 0;
pub const PRIORITAS_MAX: i64 = 9999;

/// Satu aturan: bila teks notifikasi memuat `pola`, kategori diisi `kategori`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Aturan {
    pub id: i64,
    pub pola: String,
    pub kategori: String,
    /// Makin besar makin didahulukan (0..=9999).
    pub prioritas: i64,
    pub aktif: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default)]
pub struct InputAturan {
    pub id: Option<i64>,
    pub pola: String,
    pub kategori: String,
    pub prioritas: i64,
    /// true = aturan ikut mencocokkan; false = disimpan tapi dilewati.
    pub aktif: bool,
}

const KOLOM: &str = "id, pola, kategori, prioritas, aktif, created_at, updated_at";

fn dari_baris(r: &rusqlite::Row) -> rusqlite::Result<Aturan> {
    Ok(Aturan {
        id: r.get(0)?,
        pola: r.get(1)?,
        kategori: r.get(2)?,
        prioritas: r.get(3)?,
        aktif: r.get(4)?,
        created_at: r.get(5)?,
        updated_at: r.get(6)?,
    })
}

/// Semua aturan, urut prioritas tertinggi lalu id terkecil (urutan evaluasi).
pub fn list(conn: &Connection) -> Result<Vec<Aturan>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {KOLOM} FROM aturan_kategori ORDER BY prioritas DESC, id ASC"
    ))?;
    let rows = stmt.query_map([], dari_baris)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn ambil(conn: &Connection, id: i64) -> Result<Aturan> {
    conn.query_row(&format!("SELECT {KOLOM} FROM aturan_kategori WHERE id = ?1"), [id], dari_baris)
        .optional()?
        .ok_or_else(|| Error::not_found(format!("Aturan {id} tidak ditemukan")))
}

fn parse_pola(p: &str) -> Result<String> {
    let p = p.trim();
    if p.is_empty() {
        return Err(Error::invalid("Pola wajib diisi"));
    }
    if p.chars().count() > POLA_MAX {
        return Err(Error::invalid(format!("Pola maksimal {POLA_MAX} karakter")));
    }
    Ok(p.to_string())
}

fn parse_prioritas(n: i64) -> Result<i64> {
    if !(PRIORITAS_MIN..=PRIORITAS_MAX).contains(&n) {
        return Err(Error::invalid(format!(
            "Prioritas harus {PRIORITAS_MIN}–{PRIORITAS_MAX}"
        )));
    }
    Ok(n)
}

/// Validasi + INSERT/UPDATE. Pola dinormalkan trim; pola sama (tanpa beda
/// huruf besar/kecil) untuk aturan lain ditolak.
pub fn simpan(conn: &Connection, input: &InputAturan) -> Result<Aturan> {
    let pola = parse_pola(&input.pola)?;
    let kategori = validate::parse_kategori(&input.kategori)?;
    let prioritas = parse_prioritas(input.prioritas)?;
    let now = db::now_utc();

    let id_bentrok: Option<i64> = conn
        .query_row("SELECT id FROM aturan_kategori WHERE pola = ?1 COLLATE NOCASE", [&pola], |r| {
            r.get(0)
        })
        .optional()?;
    if let Some(id_lain) = id_bentrok {
        if Some(id_lain) != input.id {
            return Err(Error::invalid(format!("Aturan untuk pola '{pola}' sudah ada")));
        }
    }

    match input.id {
        Some(id) => {
            let n = conn.execute(
                "UPDATE aturan_kategori SET pola = ?1, kategori = ?2, prioritas = ?3, aktif = ?4, updated_at = ?5 WHERE id = ?6",
                params![pola, kategori, prioritas, input.aktif, now, id],
            )?;
            if n == 0 {
                return Err(Error::not_found(format!("Aturan {id} tidak ditemukan")));
            }
            ambil(conn, id)
        }
        None => {
            conn.execute(
                "INSERT INTO aturan_kategori (pola, kategori, prioritas, aktif, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
                params![pola, kategori, prioritas, input.aktif, now],
            )?;
            ambil(conn, conn.last_insert_rowid())
        }
    }
}

pub fn hapus(conn: &Connection, id: i64) -> Result<i64> {
    let n = conn.execute("DELETE FROM aturan_kategori WHERE id = ?1", [id])?;
    if n == 0 {
        return Err(Error::not_found(format!("Aturan {id} tidak ditemukan")));
    }
    Ok(id)
}

/// Kategori dari aturan aktif pertama yang cocok (prioritas tertinggi menang,
/// seri → id terkecil). `None` = tidak ada pola yang cocok.
pub fn cocok(conn: &Connection, teks: &str) -> Result<Option<String>> {
    let kecil = teks.to_lowercase();
    for a in list(conn)?.into_iter().filter(|a| a.aktif) {
        if kecil.contains(&a.pola.to_lowercase()) {
            return Ok(Some(a.kategori));
        }
    }
    Ok(None)
}
