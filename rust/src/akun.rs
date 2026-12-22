//! Akun + saldo terhitung.

use rusqlite::Connection;

use crate::error::Result;
use crate::model::Akun;

/// Daftar akun (urut `urutan, id`) dengan saldo = saldo_awal + Σ masuk − Σ keluar.
pub fn list(conn: &Connection) -> Result<Vec<Akun>> {
    let mut stmt = conn.prepare(
        "SELECT a.id, a.nama, a.saldo_awal, a.urutan, a.aktif, a.created_at,
                a.saldo_awal
                + COALESCE(SUM(CASE WHEN t.jenis = 'masuk'  THEN t.nominal END), 0)
                - COALESCE(SUM(CASE WHEN t.jenis = 'keluar' THEN t.nominal END), 0)
           FROM akun a
           LEFT JOIN transaksi t ON t.akun_id = a.id
          GROUP BY a.id
          ORDER BY a.urutan, a.id",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(Akun {
            id: r.get(0)?,
            nama: r.get(1)?,
            saldo_awal: r.get(2)?,
            urutan: r.get(3)?,
            aktif: r.get::<_, i64>(4)? != 0,
            created_at: r.get(5)?,
            saldo: r.get(6)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

/// Saldo per akun: (akun_id, nama, saldo).
pub fn saldo_per_akun(conn: &Connection) -> Result<Vec<(i64, String, i64)>> {
    Ok(list(conn)?.into_iter().map(|a| (a.id, a.nama, a.saldo)).collect())
}

pub fn nama(conn: &Connection, akun_id: i64) -> Result<String> {
    let nama: String = conn.query_row("SELECT nama FROM akun WHERE id = ?1", [akun_id], |r| r.get(0))?;
    Ok(nama)
}
