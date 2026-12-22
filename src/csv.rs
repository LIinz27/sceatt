//! Ekspor CSV semua tabel (architecture §4 method `exportCsv`, spec §7 gerbang 10).
//!
//! Satu file UTF-8: blok `#akun`, `#transaksi`, `#emas`, `#harga_emas`, `#notif_usulan`.
//! Tiap blok = baris `#tabel`, baris header kolom, lalu baris data; nilai di-quote
//! RFC 4180 bila perlu.

use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::Path;

use rusqlite::Connection;
use serde::Serialize;

use crate::error::{Error, Result, IO_ERROR};

/// Jumlah baris data per blok (= jumlah baris tabel di DB).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct JumlahBaris {
    pub akun: i64,
    pub transaksi: i64,
    pub emas: i64,
    pub harga_emas: i64,
    pub notif_usulan: i64,
    pub anggaran: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HasilEkspor {
    pub path: String,
    pub rows: JumlahBaris,
}

/// (nama tabel = nama blok, kolom)
const BLOK: &[(&str, &[&str])] = &[
    ("akun", &["id", "nama", "saldo_awal", "urutan", "aktif", "created_at"]),
    (
        "transaksi",
        &[
            "id", "jenis", "nominal", "kategori", "akun_id", "tanggal", "catatan", "sumber",
            "created_at", "updated_at",
        ],
    ),
    (
        "emas",
        &[
            "id", "gram_mg", "harga_per_gram", "modal_total", "tanggal_beli", "catatan",
            "created_at", "updated_at",
        ],
    ),
    (
        "harga_emas",
        &["id", "diambil_at", "harga_beli", "harga_buyback", "sumber", "halaman_tanggal", "url"],
    ),
    (
        "notif_usulan",
        &[
            "id", "package", "app", "judul", "teks", "teks_mentah", "waktu_notif",
            "tanggal_usulan", "arah", "nominal", "akun_id", "kategori", "merchant", "status",
            "transaksi_id", "pasangan_id", "hash", "created_at", "decided_at",
        ],
    ),
    ("anggaran", &["id", "kategori", "batas", "bulan", "created_at", "updated_at"]),
];

/// Quote RFC 4180: bungkus bila memuat koma, quote, CR/LF; quote ganda digandakan.
pub fn sel(nilai: &str) -> String {
    if nilai.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", nilai.replace('"', "\"\""))
    } else {
        nilai.to_string()
    }
}

fn io(e: std::io::Error) -> Error {
    Error::new(IO_ERROR, format!("Gagal menulis CSV: {e}"))
}

fn tulis_blok(w: &mut impl Write, conn: &Connection, tabel: &str, kolom: &[&str]) -> Result<i64> {
    writeln!(w, "#{tabel}").map_err(io)?;
    writeln!(w, "{}", kolom.join(",")).map_err(io)?;
    let sql = format!("SELECT {} FROM {tabel} ORDER BY id", kolom.join(", "));
    let mut stmt = conn.prepare(&sql)?;
    let mut rows = stmt.query([])?;
    let mut n = 0i64;
    while let Some(r) = rows.next()? {
        let mut out: Vec<String> = Vec::with_capacity(kolom.len());
        for i in 0..kolom.len() {
            let v: rusqlite::types::Value = r.get(i)?;
            let teks = match v {
                rusqlite::types::Value::Null => String::new(),
                rusqlite::types::Value::Integer(i) => i.to_string(),
                rusqlite::types::Value::Real(f) => f.to_string(),
                rusqlite::types::Value::Text(t) => t,
                rusqlite::types::Value::Blob(b) => format!("<blob {} byte>", b.len()),
            };
            out.push(sel(&teks));
        }
        writeln!(w, "{}", out.join(",")).map_err(io)?;
        n += 1;
    }
    Ok(n)
}

/// Tulis CSV lengkap ke `dest` (path absolut).
pub fn export_csv(conn: &Connection, dest: &str) -> Result<HasilEkspor> {
    if !Path::new(dest).is_absolute() {
        return Err(Error::invalid("Path tujuan ekspor harus absolut"));
    }
    let file = File::create(dest).map_err(io)?;
    let mut w = BufWriter::new(file);
    let mut j = JumlahBaris { akun: 0, transaksi: 0, emas: 0, harga_emas: 0, notif_usulan: 0, anggaran: 0 };
    for (tabel, kolom) in BLOK {
        let n = tulis_blok(&mut w, conn, tabel, kolom)?;
        match *tabel {
            "akun" => j.akun = n,
            "transaksi" => j.transaksi = n,
            "emas" => j.emas = n,
            "harga_emas" => j.harga_emas = n,
            "anggaran" => j.anggaran = n,
            _ => j.notif_usulan = n,
        }
    }
    w.flush().map_err(io)?;
    Ok(HasilEkspor { path: dest.to_string(), rows: j })
}
