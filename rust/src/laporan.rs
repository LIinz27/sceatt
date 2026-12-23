//! Laporan bulanan: pengeluaran per kategori, pemasukan vs pengeluaran,
//! tren beberapa bulan, persen pengeluaran dari pemasukan, ekspor CSV.
//!
//! Rumus: semua angka diambil dari transaksi yang tanggalnya jatuh di bulan
//! `YYYY-MM` (tanggal transaksi sudah tanggal lokal WITA, jadi batas bulan
//! mengikuti WITA tanpa konversi zona waktu). `persen` = jumlah × 100 /
//! pemasukan dibulatkan ke bawah (integer); pemasukan 0 → `null` (tanpa
//! pembagian nol). Kategori dikelompokkan tanpa beda huruf besar/kecil.

use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::Path;

use rusqlite::{params, Connection};
use serde::Serialize;

use crate::csv::sel;
use crate::error::{Error, Result, IO_ERROR};
use crate::validate;

/// Jumlah bulan tren yang ditampilkan (bulan terpilih + 5 bulan sebelumnya).
pub const TREN_BULAN: i64 = 6;

/// Pengeluaran satu kategori pada bulan itu.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct KategoriLaporan {
    pub kategori: String,
    /// Total nominal transaksi keluar kategori ini.
    pub jumlah: i64,
    /// Jumlah transaksi keluar kategori ini.
    pub n: i64,
    /// jumlah × 100 / pemasukan (ke bawah); NULL bila pemasukan 0.
    pub persen: Option<i64>,
}

/// Satu bulan pada grafik tren.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TrenBulan {
    pub bulan: String,
    pub pemasukan: i64,
    pub pengeluaran: i64,
}

/// Angka bulan sebelum `bulan` (pembanding di layar Laporan). Tanpa transaksi
/// di bulan itu → semua angka 0 (bukan null). Selisih & persen dihitung di UI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Pembanding {
    /// Bulan sebelum `bulan` (YYYY-MM), lewat `geser_bulan(bulan, -1)`.
    pub bulan: String,
    pub pemasukan: i64,
    pub pengeluaran: i64,
    /// pemasukan − pengeluaran (boleh negatif).
    pub saldo: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Laporan {
    pub bulan: String,
    pub pemasukan: i64,
    pub pengeluaran: i64,
    /// pemasukan − pengeluaran (boleh negatif).
    pub saldo: i64,
    /// Angka bulan sebelumnya untuk pembanding (0 bila tidak ada transaksi).
    pub sebelum: Pembanding,
    /// pengeluaran × 100 / pemasukan (ke bawah); NULL bila pemasukan 0.
    pub persen_keluar: Option<i64>,
    /// Pengeluaran per kategori, jumlah terbesar dulu.
    pub kategori: Vec<KategoriLaporan>,
    /// Bulan-bulan terakhir sampai `bulan` (inklusif), urut lama → baru.
    pub tren: Vec<TrenBulan>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HasilLaporanCsv {
    pub path: String,
    pub kategori: i64,
    pub tren: i64,
}

fn persen(bagian: i64, dasar: i64) -> Option<i64> {
    if dasar > 0 {
        Some(bagian.saturating_mul(100) / dasar)
    } else {
        None
    }
}

/// Geser bulan `YYYY-MM` sebanyak `delta` bulan (negatif = mundur).
pub fn geser_bulan(bulan: &str, delta: i32) -> String {
    let y = bulan[..4].parse::<i32>().unwrap_or(1970);
    let m = bulan[5..7].parse::<i32>().unwrap_or(1) - 1;
    let total = y * 12 + m + delta;
    let (ny, nm) = (total.div_euclid(12), total.rem_euclid(12) + 1);
    format!("{ny:04}-{nm:02}")
}

fn parse_bulan_wajib(bulan: &str) -> Result<String> {
    validate::parse_bulan(Some(bulan))?
        .ok_or_else(|| Error::invalid("Bulan wajib berformat YYYY-MM"))
}

/// Laporan lengkap satu bulan.
pub fn hitung(conn: &Connection, bulan: &str) -> Result<Laporan> {
    let bulan = parse_bulan_wajib(bulan)?;
    let (pemasukan, pengeluaran) = crate::transaksi::total_bulan(conn, &bulan)?;

    let mut stmt = conn.prepare(
        "SELECT kategori, SUM(nominal), COUNT(*) FROM transaksi
         WHERE jenis = 'keluar' AND substr(tanggal, 1, 7) = ?1
         GROUP BY kategori COLLATE NOCASE
         ORDER BY 2 DESC, kategori COLLATE NOCASE",
    )?;
    let kategori = stmt
        .query_map([&bulan], |r| {
            let jumlah: i64 = r.get(1)?;
            Ok(KategoriLaporan {
                kategori: r.get(0)?,
                jumlah,
                n: r.get(2)?,
                persen: persen(jumlah, pemasukan),
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    // Rentang tren: awal bulan tertua .. awal bulan setelah `bulan` (eksklusif).
    let awal = format!("{}-01", geser_bulan(&bulan, -((TREN_BULAN - 1) as i32)));
    let akhir = format!("{}-01", geser_bulan(&bulan, 1));
    let mut stmt = conn.prepare(
        "SELECT substr(tanggal, 1, 7),
                COALESCE(SUM(CASE WHEN jenis = 'masuk'  THEN nominal END), 0),
                COALESCE(SUM(CASE WHEN jenis = 'keluar' THEN nominal END), 0)
           FROM transaksi WHERE tanggal >= ?1 AND tanggal < ?2 GROUP BY 1",
    )?;
    let ada: Vec<(String, i64, i64)> = stmt
        .query_map(params![awal, akhir], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let tren = (0..TREN_BULAN)
        .map(|i| geser_bulan(&bulan, -(TREN_BULAN - 1 - i) as i32))
        .map(|b| {
            let (masuk, keluar) = ada
                .iter()
                .find(|(b2, _, _)| *b2 == b)
                .map(|(_, m, k)| (*m, *k))
                .unwrap_or((0, 0));
            TrenBulan { bulan: b, pemasukan: masuk, pengeluaran: keluar }
        })
        .collect();

    let bulan_lalu = geser_bulan(&bulan, -1);
    let (pemasukan_lalu, pengeluaran_lalu) = crate::transaksi::total_bulan(conn, &bulan_lalu)?;

    Ok(Laporan {
        persen_keluar: persen(pengeluaran, pemasukan),
        saldo: pemasukan - pengeluaran,
        sebelum: Pembanding {
            bulan: bulan_lalu,
            pemasukan: pemasukan_lalu,
            pengeluaran: pengeluaran_lalu,
            saldo: pemasukan_lalu - pengeluaran_lalu,
        },
        bulan,
        pemasukan,
        pengeluaran,
        kategori,
        tren,
    })
}

fn io(e: std::io::Error) -> Error {
    Error::new(IO_ERROR, format!("Gagal menulis CSV: {e}"))
}

/// Tulis CSV laporan bulan `bulan` ke `dest` (path absolut).
/// Blok: `#laporan_bulanan`, `#pembanding`, `#kategori`, `#tren`.
pub fn export_csv(conn: &Connection, bulan: &str, dest: &str) -> Result<HasilLaporanCsv> {
    if !Path::new(dest).is_absolute() {
        return Err(Error::invalid("Path tujuan ekspor harus absolut"));
    }
    let l = hitung(conn, bulan)?;
    let file = File::create(dest).map_err(io)?;
    let mut w = BufWriter::new(file);

    writeln!(w, "#laporan_bulanan").map_err(io)?;
    writeln!(w, "bulan,pemasukan,pengeluaran,saldo,persen_keluar").map_err(io)?;
    writeln!(
        w,
        "{},{},{},{},{}",
        sel(&l.bulan),
        l.pemasukan,
        l.pengeluaran,
        l.saldo,
        l.persen_keluar.map(|p| p.to_string()).unwrap_or_default()
    )
    .map_err(io)?;

    writeln!(w, "#pembanding").map_err(io)?;
    writeln!(w, "bulan,pemasukan,pengeluaran,saldo").map_err(io)?;
    writeln!(
        w,
        "{},{},{},{}",
        sel(&l.sebelum.bulan),
        l.sebelum.pemasukan,
        l.sebelum.pengeluaran,
        l.sebelum.saldo
    )
    .map_err(io)?;

    writeln!(w, "#kategori").map_err(io)?;
    writeln!(w, "kategori,jumlah,n,persen").map_err(io)?;
    for k in &l.kategori {
        writeln!(
            w,
            "{},{},{},{}",
            sel(&k.kategori),
            k.jumlah,
            k.n,
            k.persen.map(|p| p.to_string()).unwrap_or_default()
        )
        .map_err(io)?;
    }

    writeln!(w, "#tren").map_err(io)?;
    writeln!(w, "bulan,pemasukan,pengeluaran").map_err(io)?;
    for t in &l.tren {
        writeln!(w, "{},{},{}", sel(&t.bulan), t.pemasukan, t.pengeluaran).map_err(io)?;
    }
    w.flush().map_err(io)?;

    Ok(HasilLaporanCsv { path: dest.to_string(), kategori: l.kategori.len() as i64, tren: l.tren.len() as i64 })
}
