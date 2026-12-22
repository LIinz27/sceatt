//! CRUD transaksi + validasi.

use rusqlite::{params, Connection, OptionalExtension};

use crate::error::{Error, Result};
use crate::model::Transaksi;
use crate::validate;

#[derive(Debug, Clone, Default)]
pub struct InputTransaksi {
    pub id: Option<i64>,
    pub jenis: String,
    pub nominal: i64,
    pub kategori: String,
    pub akun_id: i64,
    pub tanggal: String,
    pub catatan: Option<String>,
    pub sumber: Option<String>,
    /// Bila diisi: usulan notif ikut ditandai `dicatat` dalam 1 transaksi DB.
    pub usul_id: Option<i64>,
}

pub struct Filter {
    pub bulan: Option<String>,
    pub akun_id: Option<i64>,
}

const KOLOM: &str = "t.id, t.jenis, t.nominal, t.kategori, t.akun_id, a.nama, t.tanggal, \
                     t.catatan, t.sumber, t.created_at, t.updated_at";

fn dari_baris(r: &rusqlite::Row<'_>) -> rusqlite::Result<Transaksi> {
    Ok(Transaksi {
        id: r.get(0)?,
        jenis: r.get(1)?,
        nominal: r.get(2)?,
        kategori: r.get(3)?,
        akun_id: r.get(4)?,
        akun: r.get(5)?,
        tanggal: r.get(6)?,
        catatan: r.get(7)?,
        sumber: r.get(8)?,
        created_at: r.get(9)?,
        updated_at: r.get(10)?,
    })
}

/// Daftar transaksi urut `tanggal DESC, id DESC`, filter bulan (`YYYY-MM`) & akun.
pub fn list(conn: &Connection, filter: &Filter) -> Result<Vec<Transaksi>> {
    let bulan = validate::parse_bulan(filter.bulan.as_deref())?;
    let mut sql = format!("SELECT {KOLOM} FROM transaksi t JOIN akun a ON a.id = t.akun_id WHERE 1=1");
    let mut args: Vec<i64> = Vec::new();
    let mut bulan_arg: Option<String> = None;
    if let Some(b) = bulan {
        sql.push_str(" AND substr(t.tanggal, 1, 7) = ?");
        bulan_arg = Some(b);
    }
    if let Some(a) = filter.akun_id {
        sql.push_str(" AND t.akun_id = ?");
        args.push(a);
    }
    sql.push_str(" ORDER BY t.tanggal DESC, t.id DESC");

    let mut stmt = conn.prepare(&sql)?;
    let mut rows = match (&bulan_arg, args.first()) {
        (Some(b), Some(a)) => stmt.query(params![b, a])?,
        (Some(b), None) => stmt.query(params![b])?,
        (None, Some(a)) => stmt.query(params![a])?,
        (None, None) => stmt.query([])?,
    };
    let mut out = Vec::new();
    while let Some(r) = rows.next()? {
        out.push(dari_baris(r)?);
    }
    Ok(out)
}

pub fn ambil(conn: &Connection, id: i64) -> Result<Transaksi> {
    let sql = format!("SELECT {KOLOM} FROM transaksi t JOIN akun a ON a.id = t.akun_id WHERE t.id = ?1");
    conn.query_row(&sql, [id], dari_baris)
        .optional()?
        .ok_or_else(|| Error::not_found(format!("Transaksi {id} tidak ditemukan")))
}

/// Validasi + INSERT/UPDATE. Bila `usul_id` diisi, usulan ditandai `dicatat`
/// dalam transaksi DB yang sama (atomik: semua atau batal semua).
pub fn simpan(conn: &Connection, input: &InputTransaksi) -> Result<Transaksi> {
    let jenis = validate::parse_jenis(&input.jenis)?;
    let nominal = validate::parse_nominal(input.nominal)?;
    let kategori = validate::parse_kategori(&input.kategori)?;
    validate::pastikan_akun(conn, input.akun_id)?;
    let tanggal = validate::parse_tanggal(&input.tanggal)?;
    let catatan = validate::parse_catatan(input.catatan.as_deref())?;
    let sumber = validate::parse_sumber(input.sumber.as_deref().unwrap_or("manual"))?;

    let now = crate::db::now_utc();
    let tx = conn.unchecked_transaction()?;

    // Usulan diperiksa dulu di dalam transaksi: kalau tidak valid, tidak ada
    // transaksi setengah jadi yang tertinggal.
    if let Some(usul) = input.usul_id {
        let status: Option<String> = tx
            .query_row("SELECT status FROM notif_usulan WHERE id = ?1", [usul], |r| r.get(0))
            .optional()?;
        match status.as_deref() {
            Some("menunggu") => {}
            Some(s) => {
                return Err(Error::new(
                    crate::error::DUPLICATE,
                    format!("Usulan notifikasi {usul} sudah diputuskan ({s})"),
                ))
            }
            None => return Err(Error::not_found(format!("Usulan notifikasi {usul} tidak ditemukan"))),
        }
    }

    let id = match input.id {
        Some(id) => {
            let n = tx.execute(
                "UPDATE transaksi SET jenis = ?1, nominal = ?2, kategori = ?3, akun_id = ?4,
                        tanggal = ?5, catatan = ?6, sumber = ?7, updated_at = ?8 WHERE id = ?9",
                params![jenis, nominal, kategori, input.akun_id, tanggal, catatan, sumber, now, id],
            )?;
            if n == 0 {
                return Err(Error::not_found(format!("Transaksi {id} tidak ditemukan")));
            }
            id
        }
        None => {
            tx.execute(
                "INSERT INTO transaksi (jenis, nominal, kategori, akun_id, tanggal, catatan, sumber, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)",
                params![jenis, nominal, kategori, input.akun_id, tanggal, catatan, sumber, now],
            )?;
            tx.last_insert_rowid()
        }
    };

    if let Some(usul) = input.usul_id {
        tx.execute(
            "UPDATE notif_usulan SET status = 'dicatat', transaksi_id = ?1, decided_at = ?2
              WHERE id = ?3",
            params![id, now, usul],
        )?;
    }

    tx.commit()?;
    ambil(conn, id)
}

/// Hapus transaksi; kembalikan id yang dihapus.
pub fn hapus(conn: &Connection, id: i64) -> Result<i64> {
    let n = conn.execute("DELETE FROM transaksi WHERE id = ?1", [id])?;
    if n == 0 {
        return Err(Error::not_found(format!("Transaksi {id} tidak ditemukan")));
    }
    Ok(id)
}

/// Jumlah transaksi per kategori (dipakai ringkasan bulan ini).
pub fn total_bulan(conn: &Connection, bulan: &str) -> Result<(i64, i64)> {
    conn.query_row(
        "SELECT COALESCE(SUM(CASE WHEN jenis = 'masuk'  THEN nominal END), 0),
                COALESCE(SUM(CASE WHEN jenis = 'keluar' THEN nominal END), 0)
           FROM transaksi WHERE substr(tanggal, 1, 7) = ?1",
        [bulan],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .map_err(Into::into)
}
