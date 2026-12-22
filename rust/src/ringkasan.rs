//! Hitungan layar Beranda (architecture §4 method `ringkasan`).

use rusqlite::Connection;
use serde::Serialize;

use crate::error::Result;
use crate::model::HargaEmas;
use crate::{akun, emas, transaksi, validate};

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SaldoAkun {
    pub akun_id: i64,
    pub nama: String,
    pub saldo: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RingkasanEmas {
    pub gram_mg: i64,
    pub nilai: i64,
    pub modal: i64,
    pub selisih: i64,
    pub persen: Option<f64>,
    /// true = ada kepemilikan yang nilainya dihitung pro-rata (harga pecahan
    /// tidak lengkap, mis. fallback pantauemas hanya 1 g).
    pub pro_rata: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BulanIni {
    pub pemasukan: i64,
    pub pengeluaran: i64,
    pub sisa: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Ringkasan {
    pub bulan: String,
    pub total_kekayaan: i64,
    pub dompet_total: i64,
    pub saldo: Vec<SaldoAkun>,
    pub emas: RingkasanEmas,
    /// Simpanan berbunga: pokok, bunga berjalan, bunga bulan ini, jatuh tempo.
    pub simpanan: crate::simpanan::RingkasanSimpanan,
    /// Utang/piutang belum lunas (tidak masuk total kekayaan).
    pub utang: crate::utang::RingkasanUtang,
    pub bulan_ini: BulanIni,
    pub notif_menunggu: i64,
    pub harga: Option<HargaEmas>,
}

/// Harga emas terakhir tersimpan + tabel pecahannya (satu sumber: `harga::terakhir`).
pub fn harga_terakhir(conn: &Connection) -> Result<Option<HargaEmas>> {
    crate::harga::terakhir(conn)
}

/// Tabel (gram_mg, buyback) dari snapshot harga; pecahan tanpa buyback dilewati.
pub fn tabel_buyback(h: &HargaEmas) -> Vec<(i64, i64)> {
    h.pecahan.iter().filter_map(|p| p.harga_buyback.map(|b| (p.gram_mg, b))).collect()
}

/// Ringkasan emas: tiap kepemilikan dinilai per pecahan (dekomposisi gram),
/// lalu selisih vs modal. Bukan gram_total × satu harga.
pub fn ringkasan_emas(conn: &Connection, tabel: &[(i64, i64)]) -> Result<RingkasanEmas> {
    let daftar = emas::list(conn)?;
    let gram_mg: i64 = daftar.iter().map(|e| e.gram_mg).sum();
    let modal: i64 = daftar.iter().map(|e| e.modal_total).sum();
    let mut nilai = 0i64;
    let mut pro_rata = false;
    if !tabel.is_empty() {
        for e in &daftar {
            let (k, pr) = emas::dekomposisi(e.gram_mg, tabel);
            nilai += emas::nilai_komponen(&k);
            pro_rata |= pr;
        }
    }
    let selisih = nilai - modal;
    let persen = if modal > 0 {
        Some(((selisih as f64 / modal as f64) * 10000.0).round() / 100.0)
    } else {
        None
    };
    Ok(RingkasanEmas { gram_mg, nilai, modal, selisih, persen, pro_rata })
}

pub fn hitung(conn: &Connection, bulan: &str, tanggal: Option<&str>) -> Result<Ringkasan> {
    let bulan = validate::parse_bulan(Some(bulan))?
        .ok_or_else(|| crate::Error::invalid("Bulan wajib berformat YYYY-MM"))?;
    let hari = crate::simpanan::hari_ini(tanggal)?;
    let harga = harga_terakhir(conn)?;
    let daftar_akun = akun::list(conn)?;
    let dompet_total: i64 = daftar_akun.iter().map(|a| a.saldo).sum();
    let tabel = harga.as_ref().map(tabel_buyback).unwrap_or_default();
    let ringkasan_emas = ringkasan_emas(conn, &tabel)?;
    let (pemasukan, pengeluaran) = transaksi::total_bulan(conn, &bulan)?;
    let notif_menunggu: i64 =
        conn.query_row("SELECT COUNT(*) FROM notif_usulan WHERE status = 'menunggu'", [], |r| r.get(0))?;
    let simpanan = crate::simpanan::ringkas(conn, &hari)?;
    let utang = crate::utang::ringkas(conn, &hari)?;

    Ok(Ringkasan {
        bulan,
        // Total kekayaan = dompet + emas + simpanan (pokok + bunga bersih berjalan).
        total_kekayaan: dompet_total + ringkasan_emas.nilai + simpanan.nilai,
        dompet_total,
        saldo: daftar_akun.into_iter().map(|a| SaldoAkun { akun_id: a.id, nama: a.nama, saldo: a.saldo }).collect(),
        emas: ringkasan_emas,
        simpanan,
        utang,
        bulan_ini: BulanIni { pemasukan, pengeluaran, sisa: pemasukan - pengeluaran },
        notif_menunggu,
        harga,
    })
}
