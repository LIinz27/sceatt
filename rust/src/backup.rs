//! Backup lokal + restore (architecture §4 method `backup*`).
//!
//! Backup = salinan utuh file SQLite yang dibuat dengan `VACUUM INTO` (satu file
//! bersih tanpa sisa WAL) ke direktori yang dikirim Java
//! (`getExternalFilesDir("backup")`), diputar maksimal [`MAKS_BACKUP`] file.
//! Restore = validasi file dulu (integrity_check + versi skema + tabel inti),
//! salinan pengaman data sekarang, lalu salin isi lewat SQLite backup API
//! (bila gagal di tengah, DB lama tetap utuh).

use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{backup::NO_PROGRESS, Connection, OpenFlags};
use serde::Serialize;

use crate::db;
use crate::error::{Error, Result, IO_ERROR};

/// Jumlah backup yang disimpan; yang lebih tua dihapus saat backup baru dibuat.
pub const MAKS_BACKUP: usize = 7;

const AWALAN: &str = "keuangan-";
const AKHIRAN: &str = ".db";

/// Tabel yang wajib ada di file backup v1. Hilang satu = bukan DB Keuangan.
const TABEL_INTI: &[&str] = &["akun", "transaksi", "emas", "notif_usulan"];
/// Tabel yang wajib ada mulai skema v2.
const TABEL_V2: &[&str] = &["simpanan"];
/// Tabel yang wajib ada mulai skema v4.
const TABEL_V4: &[&str] = &["anggaran"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct InfoBackup {
    pub nama: String,
    pub ukuran: i64,
    /// Waktu file (epoch detik) untuk aturan "backup terakhir > 24 jam".
    pub waktu: i64,
}

fn io(e: std::io::Error) -> Error {
    Error::new(IO_ERROR, format!("Gagal menyiapkan backup: {e}"))
}

fn rusak(pesan: impl Into<String>) -> Error {
    Error::invalid(format!("File backup tidak valid: {}", pesan.into()))
}

/// Direktori backup harus path absolut dari Java (bukan tebakan JS/Rust).
fn dir_valid(dir: &str) -> Result<PathBuf> {
    let p = Path::new(dir);
    if dir.trim().is_empty() || !p.is_absolute() {
        return Err(Error::invalid("Direktori backup harus path absolut"));
    }
    Ok(p.to_path_buf())
}

/// Nama backup sah: `keuangan-YYYYMMDD-HHMM.db` dengan tanggal/jam nyata.
/// Nama ikut pola tertutup supaya tidak bisa dipakai menulis ke luar direktori backup.
pub fn validasi_nama(nama: &str) -> Result<()> {
    let salah = || Error::invalid(format!("Nama backup tidak valid: {nama}"));
    let sisa = nama
        .strip_prefix(AWALAN)
        .and_then(|s| s.strip_suffix(AKHIRAN))
        .ok_or_else(salah)?;
    let b = sisa.as_bytes();
    if b.len() != 13 || b[8] != b'-' || !b.iter().enumerate().all(|(i, c)| i == 8 || c.is_ascii_digit()) {
        return Err(salah());
    }
    let angka = |a: usize, z: usize| sisa[a..z].parse::<i64>().unwrap_or(0);
    let (tahun, bulan, tanggal) = (angka(0, 4), angka(4, 6), angka(6, 8));
    let (jam, menit) = (angka(9, 11), angka(11, 13));
    if tahun < 1 || !(1..=12).contains(&bulan) || tanggal < 1
        || tanggal > crate::validate::days_in_month(tahun, bulan)
        || jam > 23 || menit > 59
    {
        return Err(salah());
    }
    Ok(())
}

/// Nama backup dari waktu UTC: `keuangan-20261221-1736.db`.
pub fn nama_dari_epoch(epoch: i64) -> String {
    let s = db::format_epoch_utc(epoch); // YYYY-MM-DDTHH:MM:SSZ
    format!("{AWALAN}{}{}{}-{}{}{AKHIRAN}", &s[0..4], &s[5..7], &s[8..10], &s[11..13], &s[14..16])
}

/// Nama untuk backup baru pada `sekarang`, digeser per menit sampai tidak sama
/// dengan `hindari` dan belum ada file-nya (backup otomatis bisa terjadi di menit
/// yang sama dengan backup manual).
fn nama_unik(d: &Path, sekarang: i64, hindari: &str) -> String {
    let mut t = sekarang;
    loop {
        let n = nama_dari_epoch(t);
        if n != hindari && !d.join(&n).exists() {
            return n;
        }
        t += 60;
    }
}

fn path_nama(dir: &str, nama: &str) -> Result<PathBuf> {
    let d = dir_valid(dir)?;
    validasi_nama(nama)?;
    Ok(d.join(nama))
}

fn info(path: &Path) -> Result<InfoBackup> {
    let meta = fs::metadata(path).map_err(io)?;
    let waktu = meta
        .modified()
        .ok()
        .and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    Ok(InfoBackup {
        nama: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        ukuran: meta.len() as i64,
        waktu,
    })
}

/// Semua backup di `dir`, terbaru dulu (nama = waktu, jadi urut nama menurun).
fn daftar_dir(d: &Path) -> Result<Vec<InfoBackup>> {
    if !d.is_dir() {
        return Ok(Vec::new());
    }
    let mut hasil = Vec::new();
    for entry in fs::read_dir(d).map_err(io)? {
        let path = entry.map_err(io)?.path();
        if !path.is_file() {
            continue;
        }
        let nama = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        if validasi_nama(&nama).is_err() {
            continue; // file sisa temp / asing tidak ikut daftar
        }
        hasil.push(info(&path)?);
    }
    hasil.sort_by(|a, b| b.nama.cmp(&a.nama));
    Ok(hasil)
}

/// Daftar backup di `dir` (direktori belum ada = daftar kosong, bukan error).
pub fn daftar(dir: &str) -> Result<Vec<InfoBackup>> {
    let d = dir_valid(dir)?;
    daftar_dir(&d)
}

/// Sisakan `maks` backup terbaru; sisanya dihapus.
fn putar(d: &Path, maks: usize) -> Result<usize> {
    let mut dihapus = 0;
    for b in daftar_dir(d)?.into_iter().skip(maks) {
        if fs::remove_file(d.join(&b.nama)).is_ok() {
            dihapus += 1;
        }
        // Gagal hapus: file tetap ada dan akan dicoba lagi saat backup berikutnya.
    }
    Ok(dihapus)
}

/// Salin DB `conn` ke path `akhir` lewat file temp lalu rename: file tujuan
/// tidak pernah setengah jadi, dan nama lama diganti utuh.
fn salin_ke(conn: &Connection, akhir: &Path) -> Result<()> {
    let dir = akhir.parent().ok_or_else(|| Error::invalid("Path backup tanpa direktori"))?;
    fs::create_dir_all(dir).map_err(io)?;
    let nama = akhir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let tmp = dir.join(format!(".{nama}.tmp-{}", std::process::id()));
    if tmp.exists() {
        fs::remove_file(&tmp).map_err(io)?;
    }
    // VACUUM INTO menolak file tujuan yang sudah ada → selalu lewat tmp.
    conn.execute("VACUUM INTO ?1", [tmp.to_string_lossy().as_ref()])?;
    fs::rename(&tmp, akhir).map_err(io)
}

/// Buat backup baru. `nama` kosong = `keuangan-YYYYMMDD-HHMM.db` dari `sekarang`.
/// Setelah tersimpan, backup lama di atas batas putar dihapus.
pub fn buat(conn: &Connection, dir: &str, nama: Option<&str>, sekarang: i64) -> Result<InfoBackup> {
    let d = dir_valid(dir)?;
    let nama = match nama {
        Some(n) if !n.trim().is_empty() => {
            validasi_nama(n)?;
            n.to_string()
        }
        _ => nama_unik(&d, sekarang, ""),
    };
    let akhir = d.join(&nama);
    salin_ke(conn, &akhir)?;
    putar(&d, MAKS_BACKUP)?;
    info(&akhir)
}

/// Hapus satu backup. `NOT_FOUND` bila tidak ada.
pub fn hapus(dir: &str, nama: &str) -> Result<InfoBackup> {
    let p = path_nama(dir, nama)?;
    if !p.is_file() {
        return Err(Error::not_found(format!("Backup {nama} tidak ditemukan")));
    }
    let i = info(&p)?;
    fs::remove_file(&p).map_err(io)?;
    Ok(i)
}

/// Periksa file sebelum dipulihkan: integrity_check, versi skema yang dikenal,
/// dan tabel inti. Mengembalikan `user_version` file.
pub fn validasi_file(path: &Path) -> Result<i64> {
    let c = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| rusak(format!("bukan database SQLite ({e})")))?;
    let cek: String = c
        .query_row("PRAGMA integrity_check", [], |r| r.get(0))
        .map_err(|e| rusak(format!("integrity_check gagal ({e})")))?;
    if cek != "ok" {
        return Err(rusak(format!("integrity_check: {cek}")));
    }
    let versi = db::user_version(&c).map_err(|e| rusak(format!("versi skema tidak terbaca ({e})")))?;
    if versi < 1 || versi > db::SCHEMA_VERSION {
        return Err(rusak(format!(
            "versi skema {versi} tidak didukung (aplikasi ini v{})",
            db::SCHEMA_VERSION
        )));
    }
    for t in TABEL_INTI
        .iter()
        .chain(TABEL_V2.iter().filter(|_| versi >= 2))
        .chain(TABEL_V4.iter().filter(|_| versi >= 4))
    {
        let ada: i64 = c
            .query_row("SELECT count(*) FROM sqlite_master WHERE type='table' AND name=?1", [t], |r| r.get(0))
            .map_err(|e| rusak(format!("isi file tidak terbaca ({e})")))?;
        if ada == 0 {
            return Err(rusak(format!("tabel {t} tidak ada")));
        }
    }
    Ok(versi)
}

/// Pulihkan isi backup `nama` ke koneksi ini.
///
/// Langkah: validasi file → checkpoint WAL (tidak ada frame lama bercampur) →
/// backup pengaman data sekarang (ikut putar 7, nama dijamin beda dari target) →
/// salin isi → WAL lagi → migrasi skema lama → integrity_check hasil.
/// Pesan error menyebut nama backup pengaman bila hasil restore rusak.
pub fn pulihkan(conn: &mut Connection, dir: &str, nama: &str, sekarang: i64) -> Result<InfoBackup> {
    let d = dir_valid(dir)?;
    let p = path_nama(dir, nama)?;
    if !p.is_file() {
        return Err(Error::not_found(format!("Backup {nama} tidak ditemukan")));
    }
    validasi_file(&p)?;
    conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
    let pengaman = nama_unik(&d, sekarang, nama);
    salin_ke(conn, &d.join(&pengaman))?;
    conn.restore(rusqlite::MAIN_DB, &p, NO_PROGRESS)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    // Backup dari skema lama dinaikkan ke skema aplikasi ini.
    db::migrate(conn)?;
    let cek: String = conn.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
    if cek != "ok" {
        return Err(Error::db(format!(
            "Pemulihan rusak (integrity_check: {cek}). Data sebelum pemulihan ada di backup {pengaman}."
        )));
    }
    putar(&d, MAKS_BACKUP)?;
    info(&p)
}
