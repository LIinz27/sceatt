//! Utang/piutang: catat pihak, arah, nominal, jatuh tempo, lunas.
//!
//! Satu nominal per catatan (tanpa cicilan): tombol "Lunas" menandai seluruh
//! nominal terbayar. `arah` = "piutang" (orang lain berutang ke saya, uang akan
//! masuk) atau "utang" (saya berutang, uang akan keluar). Total hanya menghitung
//! yang belum lunas; jatuh tempo ditandai lewat/dekat seperti simpanan.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::error::{Error, Result};
use crate::model::Utang;
use crate::{db, simpanan, validate};

/// Nama pihak maksimal 60 karakter (sama dengan nama simpanan/kategori).
pub const PIHAK_MAX: usize = 60;
/// Utang dianggap mendekati jatuh tempo bila ≤ 7 hari lagi.
pub const DEKAT_JATUH_TEMPO_HARI: i64 = 7;

#[derive(Debug, Clone, Default)]
pub struct InputUtang {
    pub id: Option<i64>,
    pub nama_pihak: String,
    /// "piutang" | "utang".
    pub arah: String,
    pub nominal: i64,
    pub tanggal: String,
    pub jatuh_tempo: Option<String>,
    pub catatan: Option<String>,
}

fn parse_pihak(s: &str) -> Result<String> {
    let s = s.trim();
    if s.is_empty() {
        return Err(Error::invalid("Nama pihak wajib diisi"));
    }
    if s.chars().count() > PIHAK_MAX {
        return Err(Error::invalid("Nama pihak maksimal 60 karakter"));
    }
    Ok(s.to_string())
}

fn parse_arah(s: &str) -> Result<String> {
    match s.trim() {
        "piutang" | "utang" => Ok(s.trim().to_string()),
        _ => Err(Error::invalid("Arah harus 'piutang' atau 'utang'")),
    }
}

fn dari_baris(r: &rusqlite::Row<'_>) -> rusqlite::Result<Utang> {
    Ok(Utang {
        id: r.get(0)?,
        nama_pihak: r.get(1)?,
        arah: r.get(2)?,
        nominal: r.get(3)?,
        tanggal: r.get(4)?,
        jatuh_tempo: r.get(5)?,
        catatan: r.get(6)?,
        lunas: r.get::<_, i64>(7)? != 0,
        tanggal_lunas: r.get(8)?,
        created_at: r.get(9)?,
        updated_at: r.get(10)?,
    })
}

const KOLOM: &str = "id, nama_pihak, arah, nominal, tanggal, jatuh_tempo, catatan, \
                     lunas, tanggal_lunas, created_at, updated_at";

/// Belum lunas dulu (jatuh tempo terdekat), lalu yang sudah lunas terbaru.
pub fn list(conn: &Connection) -> Result<Vec<Utang>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {KOLOM} FROM utang
         ORDER BY lunas ASC, (jatuh_tempo IS NULL) ASC, jatuh_tempo ASC, tanggal DESC, id DESC"
    ))?;
    let rows = stmt.query_map([], dari_baris)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn ambil(conn: &Connection, id: i64) -> Result<Utang> {
    conn.query_row(&format!("SELECT {KOLOM} FROM utang WHERE id = ?1"), [id], dari_baris)
        .optional()?
        .ok_or_else(|| Error::not_found(format!("Utang {id} tidak ditemukan")))
}

pub fn simpan(conn: &Connection, input: &InputUtang) -> Result<Utang> {
    let pihak = parse_pihak(&input.nama_pihak)?;
    let arah = parse_arah(&input.arah)?;
    let nominal = validate::parse_nominal(input.nominal)?;
    let tanggal = validate::parse_tanggal(&input.tanggal)?;
    let jatuh = match input.jatuh_tempo.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(t) => Some(validate::parse_tanggal(t)?),
        None => None,
    };
    if let Some(j) = &jatuh {
        if j < &tanggal {
            return Err(Error::invalid("Jatuh tempo tidak boleh sebelum tanggal"));
        }
    }
    let catatan = validate::parse_catatan(input.catatan.as_deref())?;
    let now = db::now_utc();

    let id = match input.id {
        Some(id) => {
            let n = conn.execute(
                "UPDATE utang SET nama_pihak = ?1, arah = ?2, nominal = ?3, tanggal = ?4,
                        jatuh_tempo = ?5, catatan = ?6, updated_at = ?7 WHERE id = ?8",
                params![pihak, arah, nominal, tanggal, jatuh, catatan, now, id],
            )?;
            if n == 0 {
                return Err(Error::not_found(format!("Utang {id} tidak ditemukan")));
            }
            id
        }
        None => {
            conn.execute(
                "INSERT INTO utang (nama_pihak, arah, nominal, tanggal, jatuh_tempo, catatan,
                        created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
                params![pihak, arah, nominal, tanggal, jatuh, catatan, now],
            )?;
            conn.last_insert_rowid()
        }
    };
    ambil(conn, id)
}

pub fn hapus(conn: &Connection, id: i64) -> Result<i64> {
    let n = conn.execute("DELETE FROM utang WHERE id = ?1", [id])?;
    if n == 0 {
        return Err(Error::not_found(format!("Utang {id} tidak ditemukan")));
    }
    Ok(id)
}

/// Tandai lunas (atau batal lunas) pada `tanggal` — default hari ini.
/// Lunas dua kali = tetap lunas, tanggal_lunas tidak berubah (idempoten).
pub fn lunasi(conn: &Connection, id: i64, lunas: bool, tanggal: Option<&str>) -> Result<Utang> {
    let u = ambil(conn, id)?;
    if u.lunas == lunas {
        return Ok(u);
    }
    let (l, tgl): (i64, Option<String>) = if lunas {
        let hari = simpanan::hari_ini(tanggal)?;
        (1, Some(hari))
    } else {
        (0, None)
    };
    conn.execute(
        "UPDATE utang SET lunas = ?1, tanggal_lunas = ?2, updated_at = ?3 WHERE id = ?4",
        params![l, tgl, db::now_utc(), id],
    )?;
    ambil(conn, id)
}

fn status_jatuh_tempo(hari_lagi: i64) -> &'static str {
    if hari_lagi < 0 {
        "lewat"
    } else if hari_lagi <= DEKAT_JATUH_TEMPO_HARI {
        "dekat"
    } else {
        "aman"
    }
}

/// Baris daftar: data utang + hitungan jatuh tempo terhadap `hari_ini`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UtangTampil {
    #[serde(flatten)]
    pub utang: Utang,
    pub hari_ke_jatuh_tempo: Option<i64>,
    /// "lewat" | "dekat" | "aman"; null bila lunas atau tanpa jatuh tempo.
    pub status_jatuh_tempo: Option<String>,
}

pub fn list_tampil(conn: &Connection, hari_ini: &str) -> Result<Vec<UtangTampil>> {
    let hari_ini = validate::parse_tanggal(hari_ini)?;
    Ok(list(conn)?
        .into_iter()
        .map(|u| {
            let hari_ke = u
                .jatuh_tempo
                .as_deref()
                .filter(|_| !u.lunas)
                .map(|j| simpanan::hari_antara(&hari_ini, j));
            UtangTampil {
                hari_ke_jatuh_tempo: hari_ke,
                status_jatuh_tempo: hari_ke.map(|h| status_jatuh_tempo(h).to_string()),
                utang: u,
            }
        })
        .collect())
}

// ── ringkasan (Dompet & Beranda) ────────────────────────────────────────

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct RingkasanUtang {
    /// Sisa piutang (orang lain berutang ke saya), belum lunas.
    pub piutang: i64,
    /// Sisa utang (saya berutang), belum lunas.
    pub utang: i64,
    /// piutang − utang: positif = bersih akan masuk.
    pub saldo: i64,
    /// Jumlah catatan belum lunas yang jatuh tempo ≤ 7 hari atau sudah lewat.
    pub dekat_jatuh_tempo: i64,
}

pub fn ringkas(conn: &Connection, hari_ini: &str) -> Result<RingkasanUtang> {
    let hari = validate::parse_tanggal(hari_ini)?;
    let mut r = RingkasanUtang::default();
    for u in list(conn)?.into_iter().filter(|u| !u.lunas) {
        if u.arah == "piutang" {
            r.piutang += u.nominal;
        } else {
            r.utang += u.nominal;
        }
        if let Some(j) = u.jatuh_tempo.as_deref() {
            if simpanan::hari_antara(&hari, j) <= DEKAT_JATUH_TEMPO_HARI {
                r.dekat_jatuh_tempo += 1;
            }
        }
    }
    r.saldo = r.piutang - r.utang;
    Ok(r)
}
