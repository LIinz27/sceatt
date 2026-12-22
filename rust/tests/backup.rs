//! Backup lokal + restore (method `backup*`): siklus buat-daftar-pulihkan penuh
//! dengan file DB nyata (bukan memori), file rusak ditolak, putar 7, nama aman.

use std::path::{Path, PathBuf};

use keuangan_core::backup::{self, MAKS_BACKUP};
use keuangan_core::bridge;
use keuangan_core::error::INVALID_INPUT;
use keuangan_core::transaksi::{self, InputTransaksi};
use keuangan_core::db;
use rusqlite::Connection;

/// Waktu tetap untuk nama backup yang bisa diprediksi (2026-12-21 09:00:00 UTC).
const SEKARANG: i64 = 1_797_843_600;

fn dir_uji(nama: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("keuangan-backup-{}-{}", std::process::id(), nama));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

fn db_file(d: &Path) -> Connection {
    db::init(d.join("keuangan.db")).expect("buka db file")
}

fn tambah_tx(conn: &Connection, nominal: i64) {
    transaksi::simpan(
        conn,
        &InputTransaksi {
            jenis: "keluar".into(),
            nominal,
            akun_id: 1,
            tanggal: "2026-12-21".into(),
            kategori: "Uji".into(),
            ..Default::default()
        },
    )
    .unwrap();
}

fn jumlah_tx(conn: &Connection) -> usize {
    transaksi::list(conn, &transaksi::Filter { bulan: None, akun_id: None }).unwrap().len()
}

fn data(j: &str) -> serde_json::Value {
    let v: serde_json::Value = serde_json::from_str(j).unwrap();
    assert_eq!(v["ok"], true, "amplop gagal: {v}");
    v["data"].clone()
}

#[test]
fn siklus_buat_daftar_pulihkan_penuh() {
    let d = dir_uji("siklus");
    let dir = d.to_str().unwrap();
    let mut conn = db_file(&d);
    tambah_tx(&conn, 10_000);
    tambah_tx(&conn, 20_000);

    let b = backup::buat(&conn, dir, None, SEKARANG).unwrap();
    assert!(b.nama.starts_with("keuangan-") && b.nama.ends_with(".db"), "{}", b.nama);
    assert!(b.ukuran > 0);
    assert_eq!(backup::daftar(dir).unwrap(), vec![b.clone()]);

    // Data berubah setelah backup → restore harus mengembalikan isi saat backup.
    tambah_tx(&conn, 30_000);
    assert_eq!(jumlah_tx(&conn), 3);

    let dipulihkan = backup::pulihkan(&mut conn, dir, &b.nama, SEKARANG + 600).unwrap();
    assert_eq!(dipulihkan.nama, b.nama);
    assert_eq!(jumlah_tx(&conn), 2, "data kembali ke isi backup");

    // Backup pengaman (data sebelum restore) ikut tersimpan, nama beda.
    let daftar = backup::daftar(dir).unwrap();
    assert_eq!(daftar.len(), 2, "{daftar:?}");
    assert!(daftar.iter().any(|x| x.nama != b.nama), "ada backup pengaman");

    // Aplikasi tetap bisa menulis setelah restore.
    tambah_tx(&conn, 40_000);
    assert_eq!(jumlah_tx(&conn), 3);
    std::fs::remove_dir_all(&d).ok();
}

#[test]
fn file_rusak_ditolak_dan_data_utuh() {
    let d = dir_uji("rusak");
    let dir = d.to_str().unwrap();
    let mut conn = db_file(&d);
    tambah_tx(&conn, 10_000);

    // File sampah dengan nama backup yang sah.
    let nama = "keuangan-20261221-0900.db";
    std::fs::write(d.join(nama), b"ini bukan database").unwrap();
    let e = backup::pulihkan(&mut conn, dir, nama, SEKARANG).unwrap_err();
    assert_eq!(e.code, INVALID_INPUT);
    assert!(e.message.contains("tidak valid"), "{}", e.message);
    assert_eq!(jumlah_tx(&conn), 1, "data lama tidak tersentuh");

    // DB SQLite sah tetapi bukan DB Keuangan (tabel inti tidak ada).
    let asing = Connection::open(d.join("asing.db")).unwrap();
    asing.execute_batch("CREATE TABLE lain (x); PRAGMA user_version = 3;").unwrap();
    std::fs::copy(d.join("asing.db"), d.join(nama)).unwrap();
    let e = backup::pulihkan(&mut conn, dir, nama, SEKARANG).unwrap_err();
    assert_eq!(e.code, INVALID_INPUT);
    assert!(e.message.contains("akun"), "{}", e.message);
    assert_eq!(jumlah_tx(&conn), 1);
    std::fs::remove_dir_all(&d).ok();
}

#[test]
fn versi_skema_tidak_dikenal_ditolak() {
    let d = dir_uji("versi");
    let p = d.join("keuangan-20261221-0900.db");
    let c = db::init(&p).unwrap();
    for versi in [0_i64, db::SCHEMA_VERSION + 1, 99] {
        c.pragma_update(None, "user_version", versi).unwrap();
        let e = backup::validasi_file(&p).unwrap_err();
        assert_eq!(e.code, INVALID_INPUT, "versi {versi}");
        assert!(e.message.contains("versi skema"), "{}", e.message);
    }
    // Versi yang dikenal lolos.
    c.pragma_update(None, "user_version", db::SCHEMA_VERSION).unwrap();
    assert_eq!(backup::validasi_file(&p).unwrap(), db::SCHEMA_VERSION);
    std::fs::remove_dir_all(&d).ok();
}

#[test]
fn backup_skema_lama_dimigrasi_saat_pulihkan() {
    let d = dir_uji("lama");
    let dir = d.to_str().unwrap();
    let mut conn = db_file(&d);
    tambah_tx(&conn, 10_000);

    // Tiru DB v1: tanpa tabel simpanan, user_version 1.
    let v1 = d.join("keuangan-20261221-0859.db");
    let c = db::open(&v1).unwrap();
    c.execute_batch("PRAGMA journal_mode = DELETE;").unwrap();
    db::migrate(&c).unwrap();
    c.execute_batch("DROP TABLE simpanan; PRAGMA user_version = 1;").unwrap();
    drop(c);

    backup::pulihkan(&mut conn, dir, "keuangan-20261221-0859.db", SEKARANG).unwrap();
    assert_eq!(db::user_version(&conn).unwrap(), db::SCHEMA_VERSION);
    let ada: i64 = conn
        .query_row("SELECT count(*) FROM sqlite_master WHERE type='table' AND name='simpanan'", [], |r| r.get(0))
        .unwrap();
    assert_eq!(ada, 1, "migrasi setelah restore membuat tabel v2");
    std::fs::remove_dir_all(&d).ok();
}

#[test]
fn putar_maksimal_7_file() {
    let d = dir_uji("putar");
    let dir = d.to_str().unwrap();
    let conn = db_file(&d);
    for i in 0..(MAKS_BACKUP as i64 + 2) {
        backup::buat(&conn, dir, None, SEKARANG + i * 60).unwrap();
        assert_eq!(backup::daftar(dir).unwrap().len(), (i as usize + 1).min(MAKS_BACKUP));
    }
    let daftar = backup::daftar(dir).unwrap();
    assert_eq!(daftar.len(), MAKS_BACKUP);
    assert_eq!(MAKS_BACKUP, 7);
    // Yang tersisa = 7 terbaru (urut nama menurun).
    let harap: Vec<String> = (2..9).rev().map(|i| backup::nama_dari_epoch(SEKARANG + i * 60)).collect();
    assert_eq!(daftar.iter().map(|b| b.nama.clone()).collect::<Vec<_>>(), harap);
    std::fs::remove_dir_all(&d).ok();
}

#[test]
fn nama_aneh_ditolak() {
    for nama in [
        "../keuangan-20261221-0900.db",
        "/data/keuangan-20261221-0900.db",
        "keuangan-20261321-0900.db", // bulan 13
        "keuangan-20261232-0900.db", // tanggal 32
        "keuangan-20261221-2500.db", // jam 25
        "keuangan-20261221-0900.db.tmp",
        "lain-20261221-0900.db",
    ] {
        let e = backup::validasi_nama(nama).unwrap_err();
        assert_eq!(e.code, INVALID_INPUT, "nama {nama}");
    }
    assert!(backup::validasi_nama("keuangan-20261221-0900.db").is_ok());
    assert!(backup::validasi_nama("keuangan-20240229-2359.db").is_ok(), "29 Feb tahun kabisat");
    assert!(backup::validasi_nama("keuangan-20230229-2359.db").is_err(), "29 Feb non-kabisat");
}

#[test]
fn hapus_backup() {
    let d = dir_uji("hapus");
    let dir = d.to_str().unwrap();
    let conn = db_file(&d);
    let b = backup::buat(&conn, dir, None, SEKARANG).unwrap();
    assert_eq!(backup::hapus(dir, &b.nama).unwrap().nama, b.nama);
    assert!(backup::daftar(dir).unwrap().is_empty());
    let e = backup::hapus(dir, &b.nama).unwrap_err();
    assert_eq!(e.code, "NOT_FOUND");
    std::fs::remove_dir_all(&d).ok();
}

#[test]
fn dir_relatif_ditolak() {
    let d = dir_uji("relatif");
    let conn = db_file(&d);
    let e = backup::buat(&conn, "relatif/backup", None, SEKARANG).unwrap_err();
    assert_eq!(e.code, INVALID_INPUT);
    std::fs::remove_dir_all(&d).ok();
}

#[test]
fn bridge_backup_amplop_dan_tanpa_dir() {
    let d = dir_uji("bridge");
    let dir = d.to_str().unwrap();
    let mut conn = db_file(&d);
    tambah_tx(&conn, 10_000);

    let b = data(&bridge::call(&mut conn, "backupBuat", &format!(r#"{{"dir":"{dir}"}}"#)));
    let nama = b["nama"].as_str().unwrap().to_string();
    assert!(b["ukuran"].as_i64().unwrap() > 0);
    let l = data(&bridge::call(&mut conn, "backupDaftar", &format!(r#"{{"dir":"{dir}"}}"#)));
    assert_eq!(l.as_array().unwrap().len(), 1);
    assert_eq!(l[0]["nama"], nama);

    // Nama eksplisit dari UI dipakai apa adanya.
    let b2 = data(&bridge::call(&mut conn, "backupBuat", &format!(r#"{{"dir":"{dir}","nama":"keuangan-20261221-1000.db"}}"#)));
    assert_eq!(b2["nama"], "keuangan-20261221-1000.db");

    // Tanpa dir → INVALID_INPUT (bukan menebak path).
    let v: serde_json::Value = serde_json::from_str(&bridge::call(&mut conn, "backupDaftar", "{}")).unwrap();
    assert_eq!(v["ok"], false);
    assert_eq!(v["error"]["code"], INVALID_INPUT);

    data(&bridge::call(&mut conn, "backupPulihkan", &format!(r#"{{"dir":"{dir}","nama":"{nama}"}}"#)));
    data(&bridge::call(&mut conn, "backupHapus", &format!(r#"{{"dir":"{dir}","nama":"{nama}"}}"#)));
    let l = data(&bridge::call(&mut conn, "backupDaftar", &format!(r#"{{"dir":"{dir}"}}"#)));
    // Yang dihapus hilang; backup b dan backup pengaman restore tetap ada.
    let nama_tersisa: Vec<&str> = l.as_array().unwrap().iter().map(|x| x["nama"].as_str().unwrap()).collect();
    assert_eq!(nama_tersisa.len(), 2, "{nama_tersisa:?}");
    assert!(!nama_tersisa.contains(&nama.as_str()));
    std::fs::remove_dir_all(&d).ok();
}
