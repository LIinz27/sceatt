//! Test inti keuangan_core: M1a (skema/migrasi, validasi, CRUD, saldo, ringkasan)
//! + M1b (notif, dedupe, exportCsv, harga cache, bridge, JNI symbol)
//! + M7 (simpanan berbunga: hitung, pajak, proyeksi, ringkasan Beranda).

use keuangan_core::anggaran::{self, InputAnggaran};
use keuangan_core::aturan;
use keuangan_core::berulang::{self, InputBerulang};
use keuangan_core::db;
use keuangan_core::emas::{self, InputEmas};
use keuangan_core::error::{Error, INVALID_INPUT};
use keuangan_core::simpanan::{self, InputSimpanan};
use keuangan_core::transaksi::{self, Filter, InputTransaksi};
use keuangan_core::{akun, bridge, csv, harga, laporan, notif, ringkasan, validate};
use rusqlite::Connection;

fn db_test() -> Connection {
    let conn = db::open_memory().expect("buka db memori");
    db::migrate(&conn).expect("migrasi");
    conn
}

fn trx(jenis: &str, nominal: i64, akun_id: i64, tanggal: &str, kategori: &str) -> InputTransaksi {
    InputTransaksi {
        jenis: jenis.into(),
        nominal,
        akun_id,
        tanggal: tanggal.into(),
        kategori: kategori.into(),
        ..Default::default()
    }
}

fn is_invalid_input(r: Result<(), Error>) -> bool {
    matches!(r, Err(e) if e.code == INVALID_INPUT)
}

// ── skema & migrasi ──────────────────────────────────────────────────────────

#[test]
fn migrasi_seed_4_akun_berurutan() {
    let conn = db_test();
    let daftar = akun::list(&conn).unwrap();
    let nama: Vec<&str> = daftar.iter().map(|a| a.nama.as_str()).collect();
    assert_eq!(nama, ["blu", "Jago", "GoPay", "Tunai"]);
    assert_eq!(daftar.iter().map(|a| a.id).collect::<Vec<_>>(), [1, 2, 3, 4]);
    assert!(daftar.iter().all(|a| a.saldo == 0 && a.saldo_awal == 0 && a.aktif));
}

#[test]
fn migrasi_idempoten_dan_user_version_8() {
    let conn = db_test();
    db::migrate(&conn).expect("migrasi kedua");
    assert_eq!(db::user_version(&conn).unwrap(), 8);
    // v4: tabel anggaran dibuat oleh migrasi yang sama; v5: aturan_kategori; v6: berulang; v7: utang; v8: target.
    let ada: i64 = conn
        .query_row("SELECT count(*) FROM sqlite_master WHERE type='table' AND name='anggaran'", [], |r| r.get(0))
        .unwrap();
    assert_eq!(ada, 1);
    let ada_aturan: i64 = conn
        .query_row("SELECT count(*) FROM sqlite_master WHERE type='table' AND name='aturan_kategori'", [], |r| r.get(0))
        .unwrap();
    assert_eq!(ada_aturan, 1);
    let ada_berulang: i64 = conn
        .query_row("SELECT count(*) FROM sqlite_master WHERE type='table' AND name='berulang'", [], |r| r.get(0))
        .unwrap();
    assert_eq!(ada_berulang, 1);
    let ada_target: i64 = conn
        .query_row("SELECT count(*) FROM sqlite_master WHERE type='table' AND name IN ('target','target_setoran')", [], |r| r.get(0))
        .unwrap();
    assert_eq!(ada_target, 2);
    // DB lama (v2, tanpa kolom pasangan_id) termigrasi: ALTER idempoten, data lama utuh.
    let kolom: Vec<String> = {
        let mut stmt = conn.prepare("PRAGMA table_info(notif_usulan)").unwrap();
        stmt.query_map([], |r| r.get(1)).unwrap().collect::<Result<_, _>>().unwrap()
    };
    assert!(kolom.contains(&"pasangan_id".to_string()));
    assert_eq!(akun::list(&conn).unwrap().len(), 4);
    assert_eq!(db::format_epoch_utc(0), "1970-01-01T00:00:00Z");
    assert_eq!(db::format_epoch_utc(1_797_681_366), "2026-12-19T11:56:06Z");
}

#[test]
fn skema_tidak_punya_kolom_saldo_tersimpan() {
    let conn = db_test();
    for tabel in ["akun", "transaksi"] {
        let mut stmt = conn.prepare(&format!("PRAGMA table_info({tabel})")).unwrap();
        let kolom: Vec<String> =
            stmt.query_map([], |r| r.get::<_, String>(1)).unwrap().collect::<Result<_, _>>().unwrap();
        assert!(!kolom.contains(&"saldo".to_string()), "{tabel} tidak boleh punya kolom saldo");
    }
}

#[test]
fn foreign_key_aktif() {
    let conn = db_test();
    let r = conn.execute(
        "INSERT INTO transaksi (jenis, nominal, kategori, akun_id, tanggal, created_at, updated_at)
         VALUES ('masuk', 1000, 'x', 99, '2026-12-01', 'now', 'now')",
        [],
    );
    assert!(r.is_err(), "akun_id asing harus ditolak FK");
}

// ── validasi nominal ────────────────────────────────────────────────────────

#[test]
fn nominal_0_ditolak() {
    let conn = db_test();
    assert!(is_invalid_input(transaksi::simpan(&conn, &trx("masuk", 0, 1, "2026-12-01", "Makan")).map(|_| ())));
    assert_eq!(transaksi::list(&conn, &Filter { bulan: None, akun_id: None }).unwrap().len(), 0);
}

#[test]
fn nominal_negatif_ditolak() {
    let conn = db_test();
    assert!(is_invalid_input(transaksi::simpan(&conn, &trx("keluar", -500, 1, "2026-12-01", "Makan")).map(|_| ())));
}

#[test]
fn nominal_lebih_maks_ditolak() {
    let conn = db_test();
    let r = transaksi::simpan(&conn, &trx("masuk", validate::NOMINAL_MAX + 1, 1, "2026-12-01", "Gaji"));
    assert!(matches!(r, Err(e) if e.code == INVALID_INPUT));
    let ok = transaksi::simpan(&conn, &trx("masuk", validate::NOMINAL_MAX, 1, "2026-12-01", "Gaji")).unwrap();
    assert_eq!(ok.nominal, 999_999_999_999);
}

// ── validasi tanggal ────────────────────────────────────────────────────────

#[test]
fn tanggal_salah_ditolak() {
    for t in ["2026-13-01", "2026-02-30", "2026-00-10", "20261201", "2026-1-01", "2026-12-1", "abcd-ef-gh", ""] {
        let conn = db_test();
        let r = transaksi::simpan(&conn, &trx("masuk", 1000, 1, t, "Makan"));
        assert!(matches!(r, Err(e) if e.code == INVALID_INPUT), "tanggal {t:?} harus ditolak");
    }
}

#[test]
fn tanggal_valid_termasuk_kabisat() {
    let conn = db_test();
    assert!(transaksi::simpan(&conn, &trx("masuk", 1000, 1, "2028-02-29", "Makan")).is_ok());
    assert!(transaksi::simpan(&conn, &trx("masuk", 1000, 1, "2026-12-31", "Makan")).is_ok());
    assert!(validate::parse_tanggal("2026-02-29").is_err());
}

// ── validasi kategori & akun ────────────────────────────────────────────────

#[test]
fn kategori_wajib_dan_maks_60() {
    let conn = db_test();
    for k in ["", "   "] {
        let r = transaksi::simpan(&conn, &trx("masuk", 1000, 1, "2026-12-01", k));
        assert!(matches!(r, Err(e) if e.code == INVALID_INPUT), "kategori {k:?} harus ditolak");
    }
    let panjang = "a".repeat(61);
    assert!(matches!(transaksi::simpan(&conn, &trx("masuk", 1000, 1, "2026-12-01", &panjang)), Err(e) if e.code == INVALID_INPUT));
    // Trim disimpan.
    let t = transaksi::simpan(&conn, &trx("masuk", 1000, 1, "2026-12-01", "  Makan  ")).unwrap();
    assert_eq!(t.kategori, "Makan");
    let pas60 = "a".repeat(60);
    assert!(transaksi::simpan(&conn, &trx("masuk", 1000, 1, "2026-12-01", &pas60)).is_ok());
}

#[test]
fn akun_id_asing_ditolak() {
    let conn = db_test();
    let r = transaksi::simpan(&conn, &trx("masuk", 1000, 99, "2026-12-01", "Makan"));
    assert!(matches!(r, Err(e) if e.code == INVALID_INPUT));
}

#[test]
fn jenis_tidak_dikenal_ditolak() {
    let conn = db_test();
    let r = transaksi::simpan(&conn, &trx("transfer", 1000, 1, "2026-12-01", "Makan"));
    assert!(matches!(r, Err(e) if e.code == INVALID_INPUT));
}

// ── saldo ──────────────────────────────────────────────────────────────────

#[test]
fn saldo_8_transaksi_2_akun() {
    let conn = db_test();
    conn.execute("UPDATE akun SET saldo_awal = 50000 WHERE id = 1", []).unwrap();
    let data = [
        ("masuk", 100_000, 1), ("keluar", 20_000, 1), ("masuk", 30_000, 1), ("keluar", 5_000, 1),
        ("masuk", 200_000, 2), ("keluar", 10_000, 2), ("keluar", 40_000, 2), ("masuk", 1_000, 2),
    ];
    for (i, (j, n, a)) in data.iter().enumerate() {
        transaksi::simpan(&conn, &trx(j, *n, *a, &format!("2026-12-{:02}", i + 1), "Uji")).unwrap();
    }
    let saldo = akun::saldo_per_akun(&conn).unwrap();
    let cari = |id: i64| saldo.iter().find(|(a, _, _)| *a == id).unwrap().2;
    // akun 1: 50000 + 130000 − 25000
    assert_eq!(cari(1), 155_000);
    // akun 2: 0 + 201000 − 50000
    assert_eq!(cari(2), 151_000);
    assert_eq!(cari(3), 0);
    assert_eq!(cari(4), 0);

    let ring = ringkasan::hitung(&conn, "2026-12", None).unwrap();
    assert_eq!(ring.dompet_total, 306_000);
    assert_eq!(ring.saldo.len(), 4);
}

// ── filter ─────────────────────────────────────────────────────────────────

#[test]
fn filter_bulan_dan_akun() {
    let conn = db_test();
    transaksi::simpan(&conn, &trx("masuk", 1000, 1, "2026-11-30", "A")).unwrap();
    transaksi::simpan(&conn, &trx("masuk", 2000, 1, "2026-12-01", "B")).unwrap();
    transaksi::simpan(&conn, &trx("keluar", 3000, 2, "2026-12-15", "C")).unwrap();
    transaksi::simpan(&conn, &trx("masuk", 4000, 2, "2026-12-31", "D")).unwrap();

    let semua = transaksi::list(&conn, &Filter { bulan: None, akun_id: None }).unwrap();
    assert_eq!(semua.len(), 4);
    // urut tanggal DESC, id DESC
    assert_eq!(semua.iter().map(|t| t.kategori.as_str()).collect::<Vec<_>>(), ["D", "C", "B", "A"]);

    let des = transaksi::list(&conn, &Filter { bulan: Some("2026-12".into()), akun_id: None }).unwrap();
    assert_eq!(des.len(), 3);

    let akun2 = transaksi::list(&conn, &Filter { bulan: None, akun_id: Some(2) }).unwrap();
    assert_eq!(akun2.len(), 2);
    assert_eq!(akun2[0].akun, "Jago");

    let des_akun1 = transaksi::list(&conn, &Filter { bulan: Some("2026-12".into()), akun_id: Some(1) }).unwrap();
    assert_eq!(des_akun1.len(), 1);
    assert_eq!(des_akun1[0].kategori, "B");

    let kosong = transaksi::list(&conn, &Filter { bulan: Some("2026-10".into()), akun_id: None }).unwrap();
    assert!(kosong.is_empty());

    // bulan salah format ditolak
    let r = transaksi::list(&conn, &Filter { bulan: Some("2026-13".into()), akun_id: None });
    assert!(matches!(r, Err(e) if e.code == INVALID_INPUT));
}

#[test]
fn update_dan_hapus_transaksi() {
    let conn = db_test();
    let t = transaksi::simpan(&conn, &trx("masuk", 1000, 1, "2026-12-01", "A")).unwrap();
    let t2 = transaksi::simpan(&conn, &InputTransaksi { id: Some(t.id), nominal: 5000, ..trx("keluar", 1000, 1, "2026-12-01", "A") }).unwrap();
    assert_eq!((t2.id, t2.nominal, t2.jenis.as_str()), (t.id, 5000, "keluar"));
    assert_eq!(t2.created_at, t.created_at, "created_at tidak berubah saat update");

    transaksi::hapus(&conn, t.id).unwrap();
    assert!(transaksi::list(&conn, &Filter { bulan: None, akun_id: None }).unwrap().is_empty());
    assert!(matches!(transaksi::hapus(&conn, t.id), Err(e) if e.code == "NOT_FOUND"));
    assert!(matches!(transaksi::simpan(&conn, &InputTransaksi { id: Some(999), ..trx("masuk", 1000, 1, "2026-12-01", "A") }), Err(e) if e.code == "NOT_FOUND"));
}

// ── gram & emas ────────────────────────────────────────────────────────────

#[test]
fn gram_tiga_desimal_ke_mg() {
    assert_eq!(validate::parse_gram_mg("0,5").unwrap(), 500);
    assert_eq!(validate::parse_gram_mg("2.5").unwrap(), 2500);
    assert_eq!(validate::parse_gram_mg("0,001").unwrap(), 1);
    assert_eq!(validate::parse_gram_mg("10").unwrap(), 10_000);
    assert_eq!(validate::parse_gram_mg("0,1234").unwrap(), 123); // 4 desimal dibulatkan
    assert!(validate::parse_gram_mg("0").is_err());
    assert!(validate::parse_gram_mg("0,0004").is_err()); // bulat ke 0 mg
    assert!(validate::parse_gram_mg("10000,001").is_err());
    assert!(validate::parse_gram_mg("-1").is_err());
    assert!(validate::parse_gram_mg("abc").is_err());
    assert!(validate::parse_gram_mg("1,2,3").is_err());
}

#[test]
fn emas_mode_total_dan_per_gram() {
    let conn = db_test();
    let e1 = emas::simpan(
        &conn,
        &InputEmas { gram: "0,5".into(), mode: "total".into(), harga: 1_000_000, tanggal_beli: "2026-12-01".into(), ..Default::default() },
    )
    .unwrap();
    assert_eq!((e1.gram_mg, e1.modal_total, e1.harga_per_gram), (500, 1_000_000, 2_000_000));

    let e2 = emas::simpan(
        &conn,
        &InputEmas { gram: "2,5".into(), mode: "per_gram".into(), harga: 1_000_000, tanggal_beli: "2026-12-02".into(), ..Default::default() },
    )
    .unwrap();
    assert_eq!((e2.gram_mg, e2.modal_total, e2.harga_per_gram), (2500, 2_500_000, 1_000_000));

    assert_eq!(emas::total(&conn).unwrap(), (3000, 3_500_000));
    // daftar urut tanggal_beli DESC
    assert_eq!(emas::list(&conn).unwrap().iter().map(|e| e.id).collect::<Vec<_>>(), [e2.id, e1.id]);
    assert!(emas::simpan(&conn, &InputEmas { gram: "1".into(), mode: "per_gram".into(), harga: 0, tanggal_beli: "2026-12-01".into(), ..Default::default() }).is_err());
    assert!(emas::simpan(&conn, &InputEmas { gram: "1".into(), mode: "lain".into(), harga: 1000, tanggal_beli: "2026-12-01".into(), ..Default::default() }).is_err());
}

// ── ringkasan ─────────────────────────────────────────────────────────────

fn sisip_harga(conn: &Connection, diambil_at: &str, buyback: i64) {
    conn.execute(
        "INSERT INTO harga_emas (diambil_at, harga_beli, harga_buyback, sumber, url)
         VALUES (?1, ?2, ?3, 'ubslifestyle', 'https://ubslifestyle.com/harga-buyback-hari-ini/')",
        rusqlite::params![diambil_at, buyback + 100_000, buyback],
    )
    .unwrap();
    // Tabel pecahan: satu baris 1 g = harga per gram (cukup untuk test ringkasan).
    conn.execute(
        "INSERT INTO harga_emas_pecahan (harga_id, gram_mg, harga_beli, harga_buyback)
         VALUES (last_insert_rowid(), 1000, ?1, ?2)",
        rusqlite::params![buyback + 100_000, buyback],
    )
    .unwrap();
}

/// Isi tabel pecahan untuk snapshot harga terakhir, mis. [(2000, 4_325_000), (1000, 2_162_000)].
fn sisip_pecahan(conn: &Connection, daftar: &[(i64, i64)]) {
    let id: i64 = conn
        .query_row("SELECT MAX(id) FROM harga_emas", [], |r| r.get(0))
        .unwrap();
    for (gram_mg, buyback) in daftar {
        conn.execute(
            "INSERT OR REPLACE INTO harga_emas_pecahan (harga_id, gram_mg, harga_beli, harga_buyback)
             VALUES (?1, ?2, ?3, ?4)",
            rusqlite::params![id, gram_mg, buyback + 100_000, buyback],
        )
        .unwrap();
    }
}

#[test]
fn ringkasan_pakai_buyback_terakhir() {
    let conn = db_test();
    emas::simpan(
        &conn,
        &InputEmas { gram: "2".into(), mode: "total".into(), harga: 1_800_000, tanggal_beli: "2026-12-01".into(), ..Default::default() },
    )
    .unwrap();
    transaksi::simpan(&conn, &trx("masuk", 100_000, 1, "2026-12-05", "Gaji")).unwrap();
    transaksi::simpan(&conn, &trx("keluar", 40_000, 1, "2026-12-06", "Makan")).unwrap();
    transaksi::simpan(&conn, &trx("masuk", 999_000, 1, "2026-11-30", "Lama")).unwrap();

    // Tanpa harga: nilai emas 0.
    let tanpa = ringkasan::hitung(&conn, "2026-12", None).unwrap();
    assert_eq!((tanpa.emas.nilai, tanpa.emas.modal, tanpa.emas.selisih), (0, 1_800_000, -1_800_000));
    assert_eq!(tanpa.harga, None);

    sisip_harga(&conn, "2026-12-18T10:00:00Z", 1_000_000);
    sisip_harga(&conn, "2026-12-19T10:00:00Z", 1_100_000); // terbaru

    let r = ringkasan::hitung(&conn, "2026-12", None).unwrap();
    assert_eq!(r.emas.gram_mg, 2000);
    assert_eq!(r.emas.nilai, 2_200_000);
    assert_eq!(r.emas.selisih, 400_000);
    assert_eq!(r.emas.persen, Some(22.22));
    assert_eq!(r.harga.as_ref().unwrap().harga_buyback, 1_100_000);

    // dompet = 100000 + 999000 − 40000 = 1.059.000
    assert_eq!(r.dompet_total, 1_059_000);
    assert_eq!(r.total_kekayaan, 1_059_000 + 2_200_000);
    assert_eq!((r.bulan_ini.pemasukan, r.bulan_ini.pengeluaran, r.bulan_ini.sisa), (100_000, 40_000, 60_000));
    assert_eq!(r.notif_menunggu, 0);
    assert_eq!(r.bulan, "2026-12");
}

#[test]
fn ringkasan_emas_kosong_persen_none() {
    let conn = db_test();
    let r = ringkasan::hitung(&conn, "2026-12", None).unwrap();
    assert_eq!(r.emas, ringkasan::RingkasanEmas { gram_mg: 0, nilai: 0, modal: 0, selisih: 0, persen: None, pro_rata: false });
    assert_eq!(r.total_kekayaan, 0);
    assert_eq!(r.saldo.len(), 4);
    assert!(r.harga.is_none());
    assert!(ringkasan::hitung(&conn, "2026-13", None).is_err());
}

#[test]
fn ringkasan_selisih_rugi() {
    let conn = db_test();
    emas::simpan(
        &conn,
        &InputEmas { gram: "1".into(), mode: "total".into(), harga: 2_000_000, tanggal_beli: "2026-12-01".into(), ..Default::default() },
    )
    .unwrap();
    sisip_harga(&conn, "2026-12-19T10:00:00Z", 1_500_000);
    let r = ringkasan::hitung(&conn, "2026-12", None).unwrap();
    assert_eq!((r.emas.nilai, r.emas.selisih, r.emas.persen), (1_500_000, -500_000, Some(-25.0)));
}

#[test]
fn dekomposisi_pecahan_bukan_pro_rata() {
    use keuangan_core::model::KomponenNilai;
    // Tabel UBS asli (fixture): 2 g ≠ 2×1 g (4.325.000 vs 2×2.162.000 = 4.324.000).
    let tabel = [(100_000, 216_276_000), (25_000, 54_069_000), (2000, 4_325_000), (1000, 2_162_000), (500, 1_081_000)];

    // 2 g → satu komponen harga 2 g (bukan 2× harga 1 g).
    let (k, pr) = emas::dekomposisi(2000, &tabel);
    assert!(!pr);
    assert_eq!(k, [KomponenNilai { gram_mg: 2000, harga_buyback: 4_325_000, pro_rata: false }]);
    assert_eq!(emas::nilai_komponen(&k), 4_325_000);

    // 2,5 g → 2 g + 0,5 g, masing-masing harga pecahannya.
    let (k, pr) = emas::dekomposisi(2500, &tabel);
    assert!(!pr);
    assert_eq!(
        k,
        [
            KomponenNilai { gram_mg: 2000, harga_buyback: 4_325_000, pro_rata: false },
            KomponenNilai { gram_mg: 500, harga_buyback: 1_081_000, pro_rata: false },
        ]
    );
    assert_eq!(emas::nilai_komponen(&k), 5_406_000);

    // 7,5 g → 3×2 g (satu komponen 6 g) + 1 g + 0,5 g; pecahan 5 g tidak ada di tabel → dilewati.
    let (k, _) = emas::dekomposisi(7500, &tabel);
    assert_eq!(k.iter().map(|x| x.gram_mg).collect::<Vec<_>>(), [6000, 1000, 500]);
    assert_eq!(emas::nilai_komponen(&k), 3 * 4_325_000 + 2_162_000 + 1_081_000);

    // Sisa < pecahan terkecil → pro-rata dari pecahan terkecil, ditandai.
    let (k, pr) = emas::dekomposisi(2100, &tabel);
    assert!(pr);
    assert_eq!(k, [
        KomponenNilai { gram_mg: 2000, harga_buyback: 4_325_000, pro_rata: false },
        // 100 mg dari 500 mg × 1.081.000 = 216.200
        KomponenNilai { gram_mg: 100, harga_buyback: 216_200, pro_rata: true },
    ]);

    // Tanpa tabel harga → 0.
    let (k, pr) = emas::dekomposisi(2000, &[]);
    assert!(k.is_empty() && !pr);
}

/// Bug modal dari HP Sir: 2 g dibeli Rp5.050.000 total harus jadi modal 5.050.000
/// dan 2.525.000/g, lalu nilainya RUGI dengan buyback 2 g (bukan untung +5501%).
#[test]
fn emas_2g_total_5_050_000_modal_benar_dan_rugi() {
    let conn = db_test();
    let e = emas::simpan(
        &conn,
        &InputEmas { gram: "2".into(), mode: "total".into(), harga: 5_050_000, tanggal_beli: "2026-12-20".into(), ..Default::default() },
    )
    .unwrap();
    assert_eq!((e.gram_mg, e.modal_total, e.harga_per_gram), (2000, 5_050_000, 2_525_000));

    // Harga UBS asli (fixture): 2 g = 4.325.000 buyback → rugi 725.000 (−14,36%).
    let ubs = harga::parse_ubslifestyle(&fixture("ubs.html")).unwrap();
    harga::simpan(&conn, &ubs, db::now_epoch()).unwrap();
    let r = ringkasan::hitung(&conn, "2026-12", None).unwrap();
    assert_eq!((r.emas.modal, r.emas.nilai, r.emas.selisih), (5_050_000, 4_325_000, -725_000));
    assert_eq!(r.emas.persen, Some(-14.36));
    assert!(r.emas.selisih < 0, "2 g beli 5.050.000 harus RUGI pada buyback 2 g");

    // Edit (id sama, mode total) mengubah modal tanpa menyisipkan baris baru.
    let e2 = emas::simpan(
        &conn,
        &InputEmas { id: Some(e.id), gram: "0,5".into(), mode: "total".into(), harga: 1_000_000, tanggal_beli: "2026-12-20".into(), ..Default::default() },
    )
    .unwrap();
    assert_eq!((e2.id, e2.gram_mg, e2.modal_total, e2.harga_per_gram), (e.id, 500, 1_000_000, 2_000_000));
    assert_eq!(emas::list(&conn).unwrap().len(), 1);
    // Hapus → daftar kosong, hapus id yang sama dua kali = NOT_FOUND.
    assert_eq!(emas::hapus(&conn, e.id).unwrap(), e.id);
    assert!(emas::list(&conn).unwrap().is_empty());
    assert!(emas::hapus(&conn, e.id).is_err());
}

// ═══════════════════════════ M1b ═══════════════════════════════════════════

fn usul(teks: &str, waktu: &str) -> notif::InputNotif {
    notif::InputNotif {
        package: "com.jago.digitalBanking".into(),
        judul: Some("Jago".into()),
        teks: teks.into(),
        waktu_notif: waktu.into(),
        tanggal_usulan: "2026-12-19".into(),
        ..Default::default()
    }
}

// ── notif ─────────────────────────────────────────────────────────────────

#[test]
fn notif_terima_simpan_mentah_dan_field_opsional() {
    let conn = db_test();
    let h = notif::terima(&conn, &usul("Dana masuk Rp126.000", "2026-12-19T10:00:00Z")).unwrap();
    assert!(!h.duplikat);
    assert_eq!((h.usulan.app.as_str(), h.usulan.status.as_str()), ("Jago", "menunggu"));
    assert_eq!(h.usulan.teks_mentah, "Jago\nDana masuk Rp126.000");
    // Parser generik (M4b): arah/nominal dari teks, akun dari label app.
    assert_eq!(
        (h.usulan.arah.as_deref(), h.usulan.nominal, h.usulan.akun_id),
        (Some("masuk"), Some(126_000), Some(2))
    );

    // Field parse generik dari pemanggil disimpan apa adanya.
    let mut input = usul("Kamu bayar Rp45.000", "2026-12-19T11:00:00Z");
    input.arah = Some("keluar".into());
    input.nominal = Some(45_000);
    input.akun_id = Some(2);
    input.kategori = Some("Belanja".into());
    input.merchant = Some("Warung".into());
    let h2 = notif::terima(&conn, &input).unwrap();
    assert_eq!(
        (h2.usulan.arah.as_deref(), h2.usulan.nominal, h2.usulan.akun_id, h2.usulan.merchant.as_deref()),
        (Some("keluar"), Some(45_000), Some(2), Some("Warung"))
    );

    // Package asing / teks kosong / waktu salah → INVALID_INPUT, 0 baris.
    let jumlah = |c: &Connection| -> i64 {
        c.query_row("SELECT COUNT(*) FROM notif_usulan", [], |r| r.get(0)).unwrap()
    };
    let n0 = jumlah(&conn);
    let mut asing = usul("x", "2026-12-19T12:00:00Z");
    asing.package = "com.contoh.lain".into();
    assert!(matches!(notif::terima(&conn, &asing), Err(e) if e.code == INVALID_INPUT));
    let mut kosong = usul("   ", "2026-12-19T12:00:00Z");
    kosong.judul = None;
    assert!(matches!(notif::terima(&conn, &kosong), Err(e) if e.code == INVALID_INPUT));
    assert!(matches!(notif::terima(&conn, &usul("y", "19-12-2026")), Err(e) if e.code == INVALID_INPUT));
    assert_eq!(jumlah(&conn), n0);
}

#[test]
fn notif_dedupe_hash_jendela_10_menit_1_baris() {
    let conn = db_test();
    let a = notif::terima(&conn, &usul("Transfer masuk Rp10.000", "2026-12-19T10:00:00Z")).unwrap();
    // Sama, 5 menit kemudian (masih dalam jendela) → duplikat, tidak ada baris baru.
    let b = notif::terima(&conn, &usul("Transfer masuk Rp10.000", "2026-12-19T10:05:00Z")).unwrap();
    assert!(b.duplikat);
    assert_eq!((b.id, b.usulan.id), (a.id, a.id));
    assert_eq!(notif::list(&conn, None).unwrap().len(), 1);

    // Hash sama persis (waktu dalam bucket sama) → UNIQUE hash menahan juga.
    let c = notif::terima(&conn, &usul("Transfer masuk Rp10.000", "2026-12-19T10:09:59Z")).unwrap();
    assert!(c.duplikat);
    assert_eq!(notif::list(&conn, None).unwrap().len(), 1);

    // 11 menit kemudian = di luar jendela → baris baru.
    let d = notif::terima(&conn, &usul("Transfer masuk Rp10.000", "2026-12-19T10:11:00Z")).unwrap();
    assert!(!d.duplikat);
    assert_eq!(notif::list(&conn, None).unwrap().len(), 2);

    // Teks beda di jendela sama → baris baru.
    notif::terima(&conn, &usul("Transfer masuk Rp20.000", "2026-12-19T10:12:00Z")).unwrap();
    assert_eq!(notif::list(&conn, None).unwrap().len(), 3);

    // hash = sha256(package␟judul␟teks␟bucket-10-menit), deterministik.
    let h1 = notif::hash("com.jago.digitalBanking", "Jago", "x", 0);
    assert_eq!(h1, notif::hash("com.jago.digitalBanking", "Jago", "x", 599));
    assert_eq!(h1.len(), 64);
    assert_ne!(h1, notif::hash("com.jago.digitalBanking", "Jago", "x", 600));
    assert_ne!(h1, notif::hash("com.bcadigital.blu", "Jago", "x", 0));
}

#[test]
fn notif_list_filter_dan_abaikan() {
    let conn = db_test();
    let a = notif::terima(&conn, &usul("satu", "2026-12-19T10:00:00Z")).unwrap();
    let b = notif::terima(&conn, &usul("dua", "2026-12-19T11:00:00Z")).unwrap();
    notif::abaikan(&conn, a.id).unwrap();
    assert!(matches!(notif::abaikan(&conn, a.id), Err(e) if e.code == "NOT_FOUND"));
    assert!(matches!(notif::abaikan(&conn, 999), Err(e) if e.code == "NOT_FOUND"));

    let menunggu = notif::list(&conn, Some("menunggu")).unwrap();
    assert_eq!(menunggu.iter().map(|u| u.id).collect::<Vec<_>>(), [b.id]);
    let diabaikan = notif::list(&conn, Some("diabaikan")).unwrap();
    assert_eq!(diabaikan[0].id, a.id);
    assert!(diabaikan[0].decided_at.is_some());
    assert_eq!(notif::list(&conn, None).unwrap().len(), 2);
    // urut waktu DESC
    assert_eq!(notif::list(&conn, None).unwrap()[0].id, b.id);
    assert!(matches!(notif::list(&conn, Some("lain")), Err(e) if e.code == INVALID_INPUT));
}

// ── rekonsiliasi transfer antar dompet (notif masuk + keluar = satu transfer) ─

/// Usulan dengan field eksplisit (arah/nominal/akun/waktu) untuk menguji aturan
/// pasangan tanpa bergantung pada hasil parser.
fn usul_dari(package: &str, arah: &str, nominal: i64, akun: i64, waktu: &str) -> notif::InputNotif {
    notif::InputNotif {
        package: package.into(),
        judul: None,
        teks: format!("Transfer Rp{nominal}"),
        waktu_notif: waktu.into(),
        tanggal_usulan: waktu[..10].into(),
        arah: Some(arah.into()),
        nominal: Some(nominal),
        akun_id: Some(akun),
        ..Default::default()
    }
}

#[test]
fn notif_pasangan_transfer_cocok_dua_arah() {
    let conn = db_test();
    // Urutan kedatangan bebas: masuk Jago dulu, keluar blu 1 menit sesudahnya.
    let masuk = notif::terima(&conn, &usul_dari("com.jago.digitalBanking", "masuk", 200_000, 2, "2026-12-20T03:00:00Z")).unwrap();
    assert_eq!(masuk.usulan.pasangan_id, None);
    let keluar = notif::terima(&conn, &usul_dari("com.bcadigital.blu", "keluar", 200_000, 1, "2026-12-20T03:01:00Z")).unwrap();
    assert_eq!(keluar.usulan.pasangan_id, Some(masuk.id));
    // Kedua baris saling menunjuk.
    assert_eq!(notif::ambil(&conn, masuk.id).unwrap().pasangan_id, Some(keluar.id));
}

#[test]
fn notif_pasangan_transfer_tidak_cocok() {
    // Tiap kasus: usulan dasar (keluar blu 200.000, 03:00) + satu kandidat yang
    // TIDAK boleh dipasangkan.
    let kasus = [
        ("beda nominal", usul_dari("com.jago.digitalBanking", "masuk", 199_000, 2, "2026-12-20T03:01:00Z")),
        ("searah", usul_dari("com.jago.digitalBanking", "keluar", 200_000, 2, "2026-12-20T03:01:00Z")),
        ("akun sama", usul_dari("com.jago.digitalBanking", "masuk", 200_000, 1, "2026-12-20T03:01:00Z")),
        ("lebih 10 menit", usul_dari("com.jago.digitalBanking", "masuk", 200_000, 2, "2026-12-20T03:10:01Z")),
    ];
    for (nama, kandidat) in kasus {
        let conn = db_test();
        let dasar = notif::terima(&conn, &usul_dari("com.bcadigital.blu", "keluar", 200_000, 1, "2026-12-20T03:00:00Z")).unwrap();
        let u = notif::terima(&conn, &kandidat).unwrap();
        assert_eq!(u.usulan.pasangan_id, None, "{nama}");
        assert_eq!(notif::ambil(&conn, dasar.id).unwrap().pasangan_id, None, "{nama}");
    }
}

#[test]
fn notif_pasangan_transfer_batas_jendela_10_menit() {
    let conn = db_test();
    let dasar = notif::terima(&conn, &usul_dari("com.bcadigital.blu", "keluar", 200_000, 1, "2026-12-20T03:00:00Z")).unwrap();
    // Tepat 10 menit masih satu kejadian (jendela inklusif).
    let pas = notif::terima(&conn, &usul_dari("com.jago.digitalBanking", "masuk", 200_000, 2, "2026-12-20T03:10:00Z")).unwrap();
    assert_eq!(pas.usulan.pasangan_id, Some(dasar.id));
}

#[test]
fn notif_dua_masuk_nominal_sama_tidak_dipasangkan() {
    let conn = db_test();
    let a = notif::terima(&conn, &usul_dari("com.jago.digitalBanking", "masuk", 50_000, 2, "2026-12-20T05:00:00Z")).unwrap();
    let b = notif::terima(&conn, &usul_dari("com.gojek.gopay", "masuk", 50_000, 3, "2026-12-20T05:02:00Z")).unwrap();
    assert_eq!((a.usulan.pasangan_id, b.usulan.pasangan_id), (None, None));
}

#[test]
fn notif_tiga_usulan_nominal_sama_pilih_terdekat() {
    let conn = db_test();
    // Dua kandidat masuk sudah ada sebelum keluar datang: yang terdekat menang.
    let jauh = notif::terima(&conn, &usul_dari("com.gojek.gopay", "masuk", 75_000, 3, "2026-12-20T06:04:00Z")).unwrap();
    let dekat = notif::terima(&conn, &usul_dari("com.jago.digitalBanking", "masuk", 75_000, 2, "2026-12-20T06:00:30Z")).unwrap();
    assert_eq!((jauh.usulan.pasangan_id, dekat.usulan.pasangan_id), (None, None));
    let keluar = notif::terima(&conn, &usul_dari("com.bcadigital.blu", "keluar", 75_000, 1, "2026-12-20T06:00:00Z")).unwrap();
    assert_eq!(keluar.usulan.pasangan_id, Some(dekat.id)); // 30 detik < 4 menit
    assert_eq!(notif::ambil(&conn, jauh.id).unwrap().pasangan_id, None);
    // Keluar kedua (bucket waktu beda → bukan duplikat): kandidat terdekat
    // (dekat) sudah berpasangan → dilewati, kandidat berikutnya (jauh, 7 menit)
    // yang dipakai.
    let keluar2 = notif::terima(&conn, &usul_dari("com.bcadigital.blu", "keluar", 75_000, 1, "2026-12-20T06:11:00Z")).unwrap();
    assert_eq!(keluar2.usulan.pasangan_id, Some(jauh.id));
}

#[test]
fn notif_fixture_asli_transfer_blu_jago_berpasangan() {
    let conn = db_test();
    let terima = |nama: &str| {
        let j = fixture_notif(nama);
        let input = notif::InputNotif {
            package: j["package"].as_str().unwrap().into(),
            judul: j["judul"].as_str().map(str::to_string),
            teks: j["teks"].as_str().unwrap().into(),
            waktu_notif: j["waktu_notif"].as_str().unwrap().into(),
            tanggal_usulan: j["tanggal_usulan"].as_str().unwrap().into(),
            ..Default::default()
        };
        notif::terima(&conn, &input).unwrap()
    };
    // Kejadian nyata Sir: transfer blu→Jago Rp200.000 menghasilkan notif keluar
    // (blu, 03:01) dan masuk (Jago, 03:00) → satu transfer.
    let masuk = terima("jago_mengirim_asli.json");
    let keluar = terima("blu_transfer_ke_asli.json");
    assert_eq!((keluar.usulan.arah.as_deref(), keluar.usulan.nominal), (Some("keluar"), Some(200_000)));
    assert_eq!(keluar.usulan.pasangan_id, Some(masuk.id));
    assert_eq!(notif::ambil(&conn, masuk.id).unwrap().pasangan_id, Some(keluar.id));
}

#[test]
fn notif_catat_transfer_dua_transaksi_netral() {
    let conn = db_test();
    let sebelum = akun::list(&conn).unwrap();
    let masuk = notif::terima(&conn, &usul_dari("com.jago.digitalBanking", "masuk", 200_000, 2, "2026-12-20T03:00:00Z")).unwrap();
    let keluar = notif::terima(&conn, &usul_dari("com.bcadigital.blu", "keluar", 200_000, 1, "2026-12-20T03:01:00Z")).unwrap();
    let h = notif::catat_transfer(&conn, keluar.id).unwrap();
    assert_eq!((h.keluar.jenis.as_str(), h.keluar.akun.as_str(), h.keluar.nominal), ("keluar", "blu", 200_000));
    assert_eq!((h.masuk.jenis.as_str(), h.masuk.akun.as_str(), h.masuk.nominal), ("masuk", "Jago", 200_000));
    assert_eq!((h.keluar.kategori.as_str(), h.masuk.kategori.as_str()), ("Transfer", "Transfer"));
    // Saldo tiap dompet benar, total aset TIDAK berubah (transfer netral).
    let sesudah = akun::list(&conn).unwrap();
    let saldo = |d: &[keuangan_core::model::Akun], id: i64| d.iter().find(|a| a.id == id).unwrap().saldo;
    let total = |d: &[keuangan_core::model::Akun]| d.iter().map(|a| a.saldo).sum::<i64>();
    assert_eq!(saldo(&sesudah, 1), saldo(&sebelum, 1) - 200_000);
    assert_eq!(saldo(&sesudah, 2), saldo(&sebelum, 2) + 200_000);
    assert_eq!(total(&sesudah), total(&sebelum));
    // Kedua usulan tercatat dan menunjuk transaksinya.
    let u1 = notif::ambil(&conn, masuk.id).unwrap();
    let u2 = notif::ambil(&conn, keluar.id).unwrap();
    assert_eq!((u1.status.as_str(), u1.transaksi_id), ("dicatat", Some(h.masuk.id)));
    assert_eq!((u2.status.as_str(), u2.transaksi_id), ("dicatat", Some(h.keluar.id)));
    // Sekali saja: usulan yang sudah dicatat tidak bisa dicatat transfer lagi.
    assert!(matches!(notif::catat_transfer(&conn, keluar.id), Err(e) if e.code == "DUPLICATE"));
    // Usulan tunggal (tanpa pasangan) ditolak.
    let tunggal = notif::terima(&conn, &usul_dari("com.gojek.gopay", "keluar", 10_000, 3, "2026-12-21T01:00:00Z")).unwrap();
    assert!(matches!(notif::catat_transfer(&conn, tunggal.id), Err(e) if e.code == INVALID_INPUT));
}

#[test]
fn notif_lepas_pasangan_kembali_tunggal() {
    let conn = db_test();
    let masuk = notif::terima(&conn, &usul_dari("com.jago.digitalBanking", "masuk", 200_000, 2, "2026-12-20T03:00:00Z")).unwrap();
    let keluar = notif::terima(&conn, &usul_dari("com.bcadigital.blu", "keluar", 200_000, 1, "2026-12-20T03:01:00Z")).unwrap();
    assert!(masuk.usulan.pasangan_id.is_none());
    notif::lepas(&conn, keluar.id).unwrap();
    assert_eq!(notif::ambil(&conn, masuk.id).unwrap().pasangan_id, None);
    assert_eq!(notif::ambil(&conn, keluar.id).unwrap().pasangan_id, None);
    notif::lepas(&conn, keluar.id).unwrap(); // idempoten
}

#[test]
fn bridge_notif_transfer_dan_lepas() {
    let mut conn = db_test();
    let terima = |conn: &mut Connection, pkg: &str, teks: &str, arah: &str, akun: i64, waktu: &str| {
        let payload = format!(
            r#"{{"aksi":"terima","package":"{pkg}","teks":"{teks}","waktu_notif":"{waktu}","tanggal_usulan":"2026-12-20","arah":"{arah}","nominal":200000,"akun_id":{akun}}}"#
        );
        let v = amplop(&bridge::call(conn, "notif", &payload));
        assert_eq!(v["ok"], true, "{v}");
        v["data"]["id"].as_i64().unwrap()
    };
    let masuk = terima(&mut conn, "com.jago.digitalBanking", "Dana masuk Rp200.000", "masuk", 2, "2026-12-20T03:00:00Z");
    let keluar = terima(&mut conn, "com.bcadigital.blu", "Transfer Rp200.000 berhasil", "keluar", 1, "2026-12-20T03:01:00Z");
    // Lepas → tunggal lagi.
    let lp = data(&bridge::call(&mut conn, "notif", &format!(r#"{{"aksi":"lepas","id":{keluar}}}"#)));
    assert_eq!((lp["id"].as_i64(), lp["pasangan_id"].as_i64()), (Some(keluar), None));
    // Notif keluar berikutnya (teks beda → bukan duplikat) berpasangan lagi.
    let keluar2 = terima(&mut conn, "com.bcadigital.blu", "Transfer Rp200.000 ke BUDI berhasil", "keluar", 1, "2026-12-20T03:02:00Z");
    let daftar = data(&bridge::call(&mut conn, "notif", r#"{"aksi":"list","status":"menunggu"}"#));
    let pasangan = |id: i64| {
        daftar.as_array().unwrap().iter().find(|u| u["id"].as_i64() == Some(id)).unwrap()["pasangan_id"].as_i64()
    };
    assert_eq!(pasangan(keluar2), Some(masuk));
    // Catat transfer lewat bridge → 2 transaksi berkategori Transfer.
    let t = data(&bridge::call(&mut conn, "notif", &format!(r#"{{"aksi":"transfer","id":{keluar2}}}"#)));
    assert_eq!(t["keluar"]["kategori"], "Transfer");
    assert_eq!(t["masuk"]["kategori"], "Transfer");
    assert_eq!((t["keluar"]["akun"].as_str(), t["masuk"]["akun"].as_str()), (Some("blu"), Some("Jago")));
}

// ── M4b: parser generik dari fixture ────────────────────────────────────────

fn fixture_notif(nama: &str) -> serde_json::Value {
    serde_json::from_str(&fixture(&format!("notif/{nama}"))).expect("JSON fixture notif")
}

/// Setiap fixture notif/*.json → terima → bandingkan arah/nominal/akun/ditolak.
#[test]
fn notif_parser_fixture_generik() {
    let nama = ["jago_masuk_asli.json", "jago_mengirim_asli.json", "blu_transfer_ke_asli.json",
        "teks_tanpa_nominal.json", "bayar_sisa.json",
        "blu_sintetis.json", "gopay_topup_sintetis.json", "gojek_sintetis.json", "package_asing.json",
        "gojek_promo_goride.json", "gojek_promo_gofood.json", "blu_promo_bluextracash.json"];
    for f in nama {
        let j = fixture_notif(f);
        let conn = db_test();
        let input = notif::InputNotif {
            package: j["package"].as_str().unwrap_or_default().into(),
            judul: j["judul"].as_str().map(str::to_string),
            teks: j["teks"].as_str().unwrap_or_default().into(),
            waktu_notif: j["waktu_notif"].as_str().unwrap_or_default().into(),
            tanggal_usulan: j["tanggal_usulan"].as_str().unwrap_or_default().into(),
            ..Default::default()
        };
        let h = notif::terima(&conn, &input);
        if j["harap"]["ditolak"].as_bool().unwrap_or(false) {
            assert!(matches!(h, Err(ref e) if e.code == INVALID_INPUT), "{f}: harus ditolak");
            assert_eq!(notif::list(&conn, None).unwrap().len(), 0, "{f}: 0 baris");
            continue;
        }
        let h = h.unwrap_or_else(|e| panic!("{f}: {e}"));
        let u = &h.usulan;
        let harap = &j["harap"];
        assert_eq!(u.arah.as_deref(), harap["arah"].as_str(), "{f}: arah");
        assert_eq!(u.nominal, harap["nominal"].as_i64(), "{f}: nominal");
        let akun = u.akun_id.map(|id| akun::list(&conn).unwrap().into_iter()
            .find(|a| a.id == id).unwrap().nama);
        assert_eq!(akun.as_deref(), harap["akun"].as_str(), "{f}: akun");
        let judul = j["judul"].as_str().unwrap_or_default().trim();
        let teks = j["teks"].as_str().unwrap_or_default().trim();
        let mentah = if judul.is_empty() { teks.to_string() } else { format!("{judul}\n{teks}") };
        assert_eq!(u.teks_mentah, mentah, "{f}: teks mentah utuh");
    }
}

/// Aturan saring promosi: promosi tanpa nominal & tanpa kata mutasi ditolak;
/// promosi yang punya nominal atau kata mutasi tetap diterima; bukan promosi
/// tanpa nominal tetap disimpan (R1).
#[test]
fn notif_saring_promosi() {
    use notif::{kata_mutasi_dari, promosi_dari};
    let j = |judul: &str, teks: &str| {
        notif::InputNotif {
            package: "com.gojek.app".into(),
            judul: Some(judul.into()),
            teks: teks.into(),
            waktu_notif: "2026-12-20T06:23:00Z".into(),
            tanggal_usulan: "2026-12-20".into(),
            ..Default::default()
        }
    };
    let jumlah = |c: &Connection| -> i64 {
        c.query_row("SELECT COUNT(*) FROM notif_usulan", [], |r| r.get(0)).unwrap()
    };

    // Penanda promosi dikenali (case-insensitive, batas kata).
    for teks in ["GoRide weekend promo", "GoFood Sec Bowl B1G1 promo", "bluExtraCash",
                 "Diskon 50% makan", "Cashback masuk", "Voucher baru", "BONUS poin", "Penawaran spesial"] {
        assert!(promosi_dari("", teks).is_some(), "{teks:?} harus dikenali promosi");
    }
    assert!(promosi_dari("", "Transfer Rp200.000 ke Budi berhasil").is_none());
    assert!(kata_mutasi_dari("", "GoRide weekend promo").is_none());
    assert_eq!(kata_mutasi_dari("", "Transfer Rp200.000 ke Budi"), Some("transfer"));
    assert_eq!(kata_mutasi_dari("", "Muhammad Dasril Asdar mengirim Rp200.000"), Some("mengirim"));
    assert_eq!(kata_mutasi_dari("", "You've received Rp126.000"), Some("received"));

    // Promosi murni → ditolak, 0 baris (bukan disimpan lalu diabaikan).
    let conn = db_test();
    for teks in ["GoRide weekend promo", "GoFood Sec Bowl B1G1 promo", "bluExtraCash"] {
        assert!(matches!(notif::terima(&conn, &j("Gojek", teks)), Err(e) if e.code == INVALID_INPUT),
            "{teks:?} harus ditolak");
    }
    assert_eq!(jumlah(&conn), 0);

    // Promosi DENGAN nominal / kata mutasi → tetap diterima.
    for (teks, harap_nominal) in [("Promo cashback Rp5.000 diterima", 5_000),
                                 ("Pembayaran GoFood Rp25.000 dapat promo", 25_000)] {
        let h = notif::terima(&conn, &j("Gojek", teks)).unwrap_or_else(|e| panic!("{teks}: {e}"));
        assert_eq!(h.usulan.nominal, Some(harap_nominal), "{teks:?}");
    }
    assert_eq!(jumlah(&conn), 2);

    // Bukan promosi tanpa nominal → tetap disimpan (R1).
    let h = notif::terima(&conn, &j("Jago", "Ada aktivitas baru di rekeningmu")).unwrap();
    assert_eq!((h.usulan.arah, h.usulan.nominal), (None, None));
    assert_eq!(jumlah(&conn), 3);
}

/// Notifikasi identik dua kali dalam 10 menit → tetap 1 baris.
#[test]
fn notif_fixture_sama_2x_10_menit_1_baris() {
    let conn = db_test();
    let j = fixture_notif("jago_masuk_asli.json");
    let dasar = notif::InputNotif {
        package: j["package"].as_str().unwrap().into(),
        judul: j["judul"].as_str().map(str::to_string),
        teks: j["teks"].as_str().unwrap().into(),
        waktu_notif: j["waktu_notif"].as_str().unwrap().into(),
        tanggal_usulan: j["tanggal_usulan"].as_str().unwrap().into(),
        ..Default::default()
    };
    let a = notif::terima(&conn, &dasar).unwrap();
    let mut lima_menit = dasar.clone();
    lima_menit.waktu_notif = "2026-12-19T10:05:00Z".into();
    let b = notif::terima(&conn, &lima_menit).unwrap();
    assert!(b.duplikat);
    assert_eq!((a.id, b.id), (a.id, a.id));
    assert_eq!(notif::list(&conn, None).unwrap().len(), 1);
}

/// Aturan nominal & arah parser generik (tanpa DB).
#[test]
fn notif_parser_nominal_dan_arah() {
    use notif::{arah_dari, nominal_dari};
    // Format ribuan Indonesia & variasi awalan.
    assert_eq!(nominal_dari("You've received Rp126.000 from PT BUZZER"), Some(126_000));
    assert_eq!(nominal_dari("Masuk Rp 1.037"), Some(1_037));
    assert_eq!(nominal_dari("IDR 45,000"), Some(45_000));
    assert_eq!(nominal_dari("bayar rp.5.000 ya"), Some(5_000));
    assert_eq!(nominal_dari("total Rp2.303.400"), Some(2_303_400));
    // Sen dibuang.
    assert_eq!(nominal_dari("Rp45.000,00 berhasil"), Some(45_000));
    // "sisa" = saldo → nominal = angka sebelum "sisa".
    assert_eq!(nominal_dari("bayar Rp45.000 ke toko, sisa Rp328.000"), Some(45_000));
    // Tanpa awalan Rp/IDR atau tanpa angka → None.
    assert_eq!(nominal_dari("45.000 tanpa rp"), None);
    assert_eq!(nominal_dari("Ada aktivitas baru"), None);
    assert_eq!(nominal_dari("Rp0"), None);
    // Arah ID/EN, judul ikut dibaca.
    assert_eq!(arah_dari("", "You've received Rp126.000").as_deref(), Some("masuk"));
    assert_eq!(arah_dari("", "Pembayaran berhasil").as_deref(), Some("keluar"));
    assert_eq!(arah_dari("blu", "Masuk Rp5.000").as_deref(), Some("masuk"));
    assert_eq!(arah_dari("GoPay", "Top up saldo berhasil").as_deref(), Some("masuk"));
    assert_eq!(arah_dari("", "Pembayaran diterima Rp10.000").as_deref(), None, "seri → jangan menebak");
    assert_eq!(arah_dari("", "Ada aktivitas baru").as_deref(), None);
    // Frasa spesifik menang atas kata tunggal.
    // Jago asli: orang lain mengirim → MASUK (dulu salah: keluar karena kata "mengirim").
    assert_eq!(arah_dari("", "Muhammad Dasril Asdar mengirim Rp200.000").as_deref(), Some("masuk"));
    assert_eq!(arah_dari("", "Kamu mengirim Rp50.000 ke Budi").as_deref(), Some("keluar"));
    // blu asli: Transfer … ke … berhasil → KELUAR (dulu: tidak diketahui).
    assert_eq!(
        arah_dari("", "Transfer Rp200.000 ke MUHAMMAD DASRIL ASDAR berhasil").as_deref(),
        Some("keluar")
    );
    assert_eq!(arah_dari("", "Transfer masuk Rp10.000 dari Budi").as_deref(), Some("masuk"));
    assert_eq!(arah_dari("", "You've sent Rp20.000 to Budi").as_deref(), Some("keluar"));
    // Parser gabungan: judul kosong (kasus Jago asli) tetap terbaca.
    let p = notif::parse_notif("", "You've received Rp126.000 from PT BUZZER INDONESIA.");
    assert_eq!((p.arah.as_deref(), p.nominal), (Some("masuk"), Some(126_000)));
}

#[test]
fn transaksi_simpan_usul_id_atomik_1_transaksi_db() {
    let conn = db_test();
    let u = notif::terima(&conn, &usul("Masuk Rp100.000", "2026-12-19T10:00:00Z")).unwrap();
    let t = transaksi::simpan(
        &conn,
        &InputTransaksi {
            jenis: "masuk".into(),
            nominal: 100_000,
            kategori: "Transfer".into(),
            akun_id: 2,
            tanggal: "2026-12-19".into(),
            usul_id: Some(u.id),
            sumber: Some("notif".into()),
            ..Default::default()
        },
    )
    .unwrap();
    let usulan = notif::ambil(&conn, u.id).unwrap();
    assert_eq!((usulan.status.as_str(), usulan.transaksi_id), ("dicatat", Some(t.id)));
    assert!(usulan.decided_at.is_some());
    assert_eq!(t.sumber, "notif");
    assert_eq!(akun::list(&conn).unwrap()[1].saldo, 100_000);

    // Usulan yang sudah dicatat tidak bisa dicatat ulang; tidak ada transaksi setengah jadi.
    let r = transaksi::simpan(
        &conn,
        &InputTransaksi {
            jenis: "masuk".into(),
            nominal: 100_000,
            kategori: "Transfer".into(),
            akun_id: 2,
            tanggal: "2026-12-19".into(),
            usul_id: Some(u.id),
            ..Default::default()
        },
    );
    assert!(matches!(r, Err(e) if e.code == "DUPLICATE"));
    assert_eq!(transaksi::list(&conn, &Filter { bulan: None, akun_id: None }).unwrap().len(), 1);
    // Usulan tak dikenal → NOT_FOUND, juga tanpa transaksi yatim.
    let r = transaksi::simpan(
        &conn,
        &InputTransaksi {
            jenis: "masuk".into(),
            nominal: 1000,
            kategori: "X".into(),
            akun_id: 1,
            tanggal: "2026-12-19".into(),
            usul_id: Some(999),
            ..Default::default()
        },
    );
    assert!(matches!(r, Err(e) if e.code == "NOT_FOUND"));
    assert_eq!(transaksi::list(&conn, &Filter { bulan: None, akun_id: None }).unwrap().len(), 1);
}

// ── exportCsv ────────────────────────────────────────────────────────────

#[test]
fn export_csv_5_blok_jumlah_baris_sama_db() {
    let conn = db_test();
    // 4 akun (seed), 3 transaksi, 2 emas, 2 harga, 2 usulan.
    for i in 0..3 {
        transaksi::simpan(&conn, &trx("masuk", 1000 + i, 1, "2026-12-01", "Uji, \"quote\"")).unwrap();
    }
    for i in 0..2 {
        emas::simpan(&conn, &InputEmas { gram: "1".into(), mode: "total".into(), harga: 2_000_000 + i, tanggal_beli: "2026-12-01".into(), ..Default::default() }).unwrap();
    }
    sisip_harga(&conn, "2026-12-18T10:00:00Z", 1_000_000);
    sisip_harga(&conn, "2026-12-19T10:00:00Z", 1_100_000);
    notif::terima(&conn, &usul("baris satu\nbaris dua", "2026-12-19T10:00:00Z")).unwrap();
    notif::terima(&conn, &usul("lain", "2026-12-19T11:00:00Z")).unwrap();
    anggaran::simpan(&conn, &in_anggaran("Makan", 1_500_000, None)).unwrap();

    let dir = std::env::temp_dir().join(format!("keuangan-csv-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let dest = dir.join("keuangan-2026-12-19.csv");
    let dest_str = dest.to_str().unwrap();
    let hasil = csv::export_csv(&conn, dest_str).unwrap();
    assert_eq!(hasil.path, dest_str);
    assert_eq!(
        hasil.rows,
        csv::JumlahBaris { akun: 4, transaksi: 3, emas: 2, harga_emas: 2, notif_usulan: 2, anggaran: 1 }
    );

    let isi = std::fs::read_to_string(&dest).unwrap();
    for blok in ["#akun", "#transaksi", "#emas", "#harga_emas", "#notif_usulan", "#anggaran"] {
        assert_eq!(isi.matches(blok).count(), 1, "blok {blok} tepat sekali");
    }
    // Hitung baris data per blok di file = jumlah baris DB. Record CSV dipisah
    // newline DI LUAR quote (nilai ber-newline tetap 1 record, RFC 4180).
    let mut per_blok: std::collections::BTreeMap<String, i64> = Default::default();
    let mut aktif = String::new();
    let mut record = String::new();
    let mut dalam_quote = false;
    let mut records: Vec<String> = Vec::new();
    for c in isi.chars() {
        match c {
            '"' => {
                dalam_quote = !dalam_quote;
                record.push(c);
            }
            '\n' if !dalam_quote => records.push(std::mem::take(&mut record)),
            _ => record.push(c),
        }
    }
    if !record.is_empty() {
        records.push(record);
    }
    for rec in records {
        if let Some(nama) = rec.strip_prefix('#') {
            aktif = nama.to_string();
        } else if !aktif.is_empty() && !rec.starts_with("id,") {
            *per_blok.entry(aktif.clone()).or_default() += 1;
        }
    }
    assert_eq!(per_blok.get("akun"), Some(&4));
    assert_eq!(per_blok.get("transaksi"), Some(&3));
    assert_eq!(per_blok.get("emas"), Some(&2));
    assert_eq!(per_blok.get("harga_emas"), Some(&2));
    assert_eq!(per_blok.get("notif_usulan"), Some(&2));
    assert_eq!(per_blok.get("anggaran"), Some(&1));

    // RFC 4180: nilai berkoma/quote di-quote, quote ganda; newline tetap di dalam quote.
    assert!(isi.contains("\"Uji, \"\"quote\"\"\""));
    assert!(isi.contains("\"baris satu\nbaris dua\""));
    assert_eq!(csv::sel("a,b"), "\"a,b\"");
    assert_eq!(csv::sel("polos"), "polos");
    assert_eq!(csv::sel("ka\"ta"), "\"ka\"\"ta\"");
    assert_eq!(csv::sel(""), "");

    // Path relatif ditolak; direktori tidak ada → IO_ERROR.
    assert!(matches!(csv::export_csv(&conn, "relatif.csv"), Err(e) if e.code == INVALID_INPUT));
    assert!(matches!(csv::export_csv(&conn, "/tidak/ada/dir/x.csv"), Err(e) if e.code == "IO_ERROR"));
    std::fs::remove_dir_all(&dir).ok();
}

// ── hargaEmas (cache DB saja) ────────────────────────────────────────────

#[test]
fn harga_cache_status_segar_basi_kosong() {
    let conn = db_test();
    assert_eq!(
        harga::cache(&conn).unwrap(),
        harga::HasilHarga { status: "gagal".into(), harga: None, pesan: Some("Belum ada harga emas tersimpan".into()) }
    );
    sisip_harga(&conn, "2026-12-19T10:00:00Z", 1_100_000);
    let t = |s: &str| db::parse_iso_utc(s).unwrap();
    let jam10 = t("2026-12-19T10:00:00Z");
    // 119 menit → segar
    let segar = harga::cache_pada(&conn, jam10 + 119 * 60).unwrap();
    assert_eq!(segar.status, "segar");
    assert_eq!(segar.harga.as_ref().unwrap().harga_buyback, 1_100_000);
    assert!(segar.pesan.is_none());
    // 121 menit → basi, harga terakhir tetap dikirim
    let basi = harga::cache_pada(&conn, jam10 + 121 * 60).unwrap();
    assert_eq!(basi.status, "basi");
    assert_eq!(basi.harga.unwrap().harga_buyback, 1_100_000);
    assert!(basi.pesan.is_some());
    assert!(harga::sudah_basi(0, harga::CACHE_MENIT * 60 + 1));
    assert!(!harga::sudah_basi(0, harga::CACHE_MENIT * 60));
}

// ── hargaEmas (fetch, fallback, cache) ──────────────────────────────────

/// Jaringan palsu untuk test: URL → jawaban berurutan; mencatat request dan tidur.
struct JaringanPalsu {
    jawab: Vec<(&'static str, Result<String, String>)>,
    diminta: Vec<String>,
    tidur: Vec<i64>,
    jam: i64,
}

impl JaringanPalsu {
    fn baru(jawab: Vec<(&'static str, Result<String, String>)>, jam: i64) -> Self {
        Self { jawab, diminta: Vec::new(), tidur: Vec::new(), jam }
    }
    /// Jalankan `harga::ambil_dengan` dengan jam palsu yang maju saat tidur/get.
    fn ambil(&mut self, conn: &Connection, paksa: bool) -> harga::HasilHarga {
        let jawab = std::mem::take(&mut self.jawab);
        let mut diminta = Vec::new();
        let mut tidur = Vec::new();
        let jam = std::cell::Cell::new(self.jam);
        let mut get = |url: &str, t: i64| {
            diminta.push(url.to_string());
            let jawab_ini = match jawab.iter().find(|(u, _)| *u == url) {
                Some((_, r)) => r.clone(),
                None => Err(format!("tidak ada jawaban untuk {url}")),
            };
            // Request yang timeout memakai seluruh jatah waktunya; yang lain 1 dtk.
            jam.set(jam.get() + if jawab_ini == Err("timeout".to_string()) { t } else { 1 });
            jawab_ini
        };
        let mut tidur_fn = |d: i64| { tidur.push(d); jam.set(jam.get() + d); };
        let mut jam_fn = || jam.get();
        let hasil = harga::ambil_dengan(
            conn,
            paksa,
            &mut harga::Jaringan { get: &mut get, tidur: &mut tidur_fn, jam: &mut jam_fn },
        )
        .unwrap();
        self.diminta = diminta;
        self.tidur = tidur;
        self.jam = jam.get();
        self.jawab = jawab;
        hasil
    }
}

fn fixture(nama: &str) -> String {
    let p = format!("{}/tests/fixtures/{nama}", env!("CARGO_MANIFEST_DIR"));
    std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("baca {p}: {e}"))
}

#[test]
fn harga_parse_fixture_ubslifestyle_dan_pantauemas() {
    let ubs = harga::parse_ubslifestyle(&fixture("ubs.html")).expect("tabel harga ter-parse");
    assert_eq!(ubs.sumber, "ubslifestyle");
    assert_eq!(ubs.halaman_tanggal.as_deref(), Some("19 December 2026"));
    // Semua pecahan halaman tersimpan, gram terbesar dulu, 13 baris.
    assert_eq!(ubs.pecahan.len(), 13);
    assert_eq!(ubs.pecahan[0].gram_mg, 100_000);
    let harga_pecahan = |daftar: &[keuangan_core::model::Pecahan], g: i64| {
        daftar.iter().find(|p| p.gram_mg == g).map(|p| (p.harga_beli, p.harga_buyback)).unwrap()
    };
    assert_eq!(harga_pecahan(&ubs.pecahan, 1000), (2_303_400, Some(2_162_000)));
    // Fixture: 1 g ≠ 2 g (2 g bukan 2× harga 1 g).
    assert_eq!(harga_pecahan(&ubs.pecahan, 2000), (4_594_500, Some(4_325_000)));
    assert_ne!(harga_pecahan(&ubs.pecahan, 2000).1.unwrap(), 2 * harga_pecahan(&ubs.pecahan, 1000).1.unwrap());
    // Valuasi 2,5 g dari fixture: 2 g + 0,5 g.
    let tabel: Vec<(i64, i64)> = ubs.pecahan.iter().filter_map(|p| p.harga_buyback.map(|b| (p.gram_mg, b))).collect();
    let (k, pr) = emas::dekomposisi(2500, &tabel);
    assert!(!pr);
    assert_eq!(k.iter().map(|x| (x.gram_mg, x.harga_buyback)).collect::<Vec<_>>(), [(2000, 4_325_000), (500, 1_081_000)]);

    let pantau = harga::parse_pantauemas(&fixture("pantauemas.json")).expect("JSON pantauemas");
    // Fixture pantauemas 19 Des 2026 (ts 1797660301 = 2026-12-19 06:05 UTC / 14:05 WITA): nilai = UBS saat itu.
    // API hanya memberi buyback 1 g; pecahan lain tersimpan tanpa buyback → fallback pro-rata.
    assert_eq!(harga_pecahan(&pantau.pecahan, 1000), (2_303_400, Some(2_162_000)));
    assert_eq!(harga_pecahan(&pantau.pecahan, 2000), (4_594_500, None));
    let tabel_p: Vec<(i64, i64)> = pantau.pecahan.iter().filter_map(|p| p.harga_buyback.map(|b| (p.gram_mg, b))).collect();
    let (k, pr) = emas::dekomposisi(2500, &tabel_p);
    assert!(pr, "hanya 1 g → pro-rata, wajib ditandai");
    assert_eq!(emas::nilai_komponen(&k), (2500 * 2_162_000) / 1000);

    // HTML rusak / tanpa baris 1 Gram → None (bukan panic).
    assert!(harga::parse_ubslifestyle("<html><tr class=\"table-price\"><td>rusak").is_none());
    assert!(harga::parse_ubslifestyle("<html><tr class=\"table-price\"><td>1 Gram</td><td>Rp1</td></tr>").is_none());
    assert!(harga::parse_pantauemas("{\"1\": {}}").is_none());
    assert!(harga::parse_pantauemas("bukan json").is_none());
}

#[test]
fn harga_fetch_utama_lalu_fallback() {
    let conn = db_test();
    let ubs = fixture("ubs.html");
    // UBS OK → 1 request, sumber ubslifestyle, tersimpan UTC.
    let mut j = JaringanPalsu::baru(vec![(harga::URL_UBS, Ok(ubs.clone()))], 1_800_000_000);
    let h = j.ambil(&conn, true);
    assert_eq!(h.status, "diambil");
    let harga = h.harga.unwrap();
    assert_eq!((harga.harga_beli, harga.harga_buyback), (2_303_400, 2_162_000));
    assert_eq!(harga.sumber, "ubslifestyle");
    assert_eq!(harga.diambil_at, db::format_epoch_utc(db::parse_iso_utc(&harga.diambil_at).unwrap()));
    assert!(harga.diambil_at.ends_with('Z') && harga.diambil_at >= db::format_epoch_utc(1_800_000_000));
    assert_eq!(j.diminta.len(), 1);
    assert!(j.tidur.is_empty(), "sukses percobaan pertama tanpa jeda");

    // HTTP 500 di UBS → retry 1x (jeda 2 dtk) → masih gagal → fallback pantauemas 1 request.
    let mut j = JaringanPalsu::baru(
        vec![(harga::URL_UBS, Err("HTTP 500".into())), (harga::URL_PANTAU, Ok(fixture("pantauemas.json")))],
        1_800_000_000,
    );
    let h = j.ambil(&conn, true);
    assert_eq!(h.status, "diambil");
    assert_eq!(h.harga.unwrap().sumber, "pantauemas");
    assert_eq!(j.diminta, [harga::URL_UBS, harga::URL_UBS, harga::URL_PANTAU]);
    assert_eq!(j.tidur, [harga::JEDA_DETIK, harga::JEDA_DETIK]);

    // HTML UBS rusak (struktur berubah) → tanpa retry, langsung fallback.
    let mut j = JaringanPalsu::baru(
        vec![(harga::URL_UBS, Ok("<html>berubah</html>".into())), (harga::URL_PANTAU, Ok(fixture("pantauemas.json")))],
        1_800_000_000,
    );
    assert_eq!(j.ambil(&conn, true).harga.unwrap().sumber, "pantauemas");
    assert_eq!(j.diminta, [harga::URL_UBS, harga::URL_PANTAU]);

    // Keduanya gagal → status gagal + harga terakhir dari DB.
    let terakhir = harga::terakhir(&conn).unwrap().unwrap();
    let mut j = JaringanPalsu::baru(
        vec![(harga::URL_UBS, Err("offline".into())), (harga::URL_PANTAU, Err("HTTP 503".into()))],
        1_800_000_000,
    );
    let h = j.ambil(&conn, true);
    assert_eq!(h.status, "gagal");
    assert_eq!(h.harga.unwrap().id, terakhir.id);
    assert!(h.pesan.unwrap().contains("pantauemas"));

    // 0 harga di DB + gagal → harga null.
    let conn2 = db_test();
    let mut j = JaringanPalsu::baru(vec![(harga::URL_UBS, Err("offline".into()))], 1_800_000_000);
    let h = j.ambil(&conn2, true);
    assert_eq!(h.status, "gagal");
    assert!(h.harga.is_none());
}

#[test]
fn harga_cache_120_menit_dan_timeout_8_detik() {
    let conn = db_test();
    let ubs = fixture("ubs.html");
    let t0 = 1_800_000_000;
    let mut j = JaringanPalsu::baru(vec![(harga::URL_UBS, Ok(ubs.clone()))], t0);
    j.ambil(&conn, false);
    assert_eq!(j.diminta.len(), 1);
    // 119 menit kemudian, paksa:false → 0 request (cache segar).
    j.jam = t0 + 119 * 60;
    assert_eq!(j.ambil(&conn, false).status, "segar");
    assert_eq!(j.diminta.len(), 0);
    // 121 menit → basi → 1 request baru.
    j.jawab = vec![(harga::URL_UBS, Ok(ubs.clone()))];
    j.jam = t0 + 121 * 60;
    assert_eq!(j.ambil(&conn, false).status, "diambil");
    assert_eq!(j.diminta.len(), 1);
    // paksa:true dalam cache segar → tetap 1 request.
    j.jawab = vec![(harga::URL_UBS, Ok(ubs))];
    assert_eq!(j.ambil(&conn, true).status, "diambil");
    assert_eq!(j.diminta.len(), 1);

    // Timeout total 8 dtk: request pertama makan seluruh anggaran → tanpa retry/fallback.
    let mut j = JaringanPalsu::baru(vec![(harga::URL_UBS, Err("timeout".into()))], t0);
    let asli = j.jam;
    let h = j.ambil(&conn, true);
    assert_eq!(h.status, "gagal");
    assert_eq!(j.diminta.len(), 1, "tanpa retry bila anggaran 8 dtk habis: {:?}", j.diminta);
    assert!(j.jam - asli <= harga::TIMEOUT_DETIK, "total {} dtk", j.jam - asli);
}

// ── bridge 10 method ────────────────────────────────────────────────────

fn amplop(j: &str) -> serde_json::Value {
    let v: serde_json::Value = serde_json::from_str(j).expect("amplop JSON valid");
    assert!(v.get("ok").and_then(|o| o.as_bool()).is_some(), "wajib ada ok: {j}");
    v
}

fn data(j: &str) -> serde_json::Value {
    let v = amplop(j);
    assert_eq!(v["ok"], true, "harus sukses: {j}");
    v["data"].clone()
}

fn kode(j: &str) -> String {
    let v = amplop(j);
    assert_eq!(v["ok"], false, "harus error: {j}");
    v["error"]["code"].as_str().unwrap().to_string()
}

#[test]
fn bridge_33_method_amplop_json_valid() {
    let mut conn = db_test();
    assert_eq!(bridge::METHODS.len(), 42);

    // 1 ringkasan
    let r = data(&bridge::call(&mut conn, "ringkasan", r#"{"bulan":"2026-12"}"#));
    assert_eq!(r["saldo"].as_array().unwrap().len(), 4);
    // 2 akunList
    let a = data(&bridge::call(&mut conn, "akunList", "{}"));
    assert_eq!(a.as_array().unwrap().len(), 4);
    assert_eq!(a[0]["nama"], "blu");
    // 3 transaksiList
    let t = data(&bridge::call(&mut conn, "transaksiSimpan", r#"{"jenis":"keluar","nominal":25000,"kategori":"Makan","akun_id":1,"tanggal":"2026-12-19","catatan":"siang"}"#));
    let tid = t["id"].as_i64().unwrap();
    let l = data(&bridge::call(&mut conn, "transaksiList", r#"{"bulan":"2026-12"}"#));
    assert_eq!(l.as_array().unwrap().len(), 1);
    assert_eq!(l[0]["akun"], "blu");
    // 4 transaksiSimpan (sudah di atas) + 5 transaksiHapus
    assert_eq!(data(&bridge::call(&mut conn, "transaksiHapus", &format!(r#"{{"id":{tid}}}"#)))["id"], tid);
    // 6 emasList (kosong) & 7 emasSimpan
    let e = data(&bridge::call(&mut conn, "emasSimpan", r#"{"gram":"0,5","mode":"per_gram","harga":2000000,"tanggal_beli":"2026-12-19"}"#));
    assert_eq!((e["gram_mg"].as_i64(), e["modal_total"].as_i64()), (Some(500), Some(1_000_000)));
    let el = data(&bridge::call(&mut conn, "emasList", "{}"));
    assert_eq!(el["items"].as_array().unwrap().len(), 1);
    assert_eq!(el["total"]["gram_mg"], 500);
    // 8 emasHapus: id yang sama hilang dari daftar.
    let eid = e["id"].as_i64().unwrap();
    assert_eq!(data(&bridge::call(&mut conn, "emasHapus", &format!(r#"{{"id":{eid}}}"#)))["id"], eid);
    assert_eq!(data(&bridge::call(&mut conn, "emasList", "{}"))["items"].as_array().unwrap().len(), 0);
    // 9 hargaEmas: cache segar baru disimpan → paksa:false membaca cache, 0 request jaringan.
    let baru = harga::parse_ubslifestyle(&fixture("ubs.html")).unwrap();
    harga::simpan(&conn, &baru, db::now_epoch()).unwrap();
    let h = data(&bridge::call(&mut conn, "hargaEmas", r#"{"paksa":false}"#));
    assert_eq!(h["status"], "segar");
    assert_eq!(h["harga"]["harga_buyback"], 2_162_000);
    assert_eq!(h["harga"]["pecahan"].as_array().unwrap().len(), 13);
    // 10 notif: terima → list → abaikan
    let n = data(&bridge::call(&mut conn, "notif", r#"{"aksi":"terima","package":"com.bcadigital.blu","judul":"blu","teks":"Masuk Rp5.000","waktu_notif":"2026-12-19T10:00:00Z","tanggal_usulan":"2026-12-19"}"#));
    assert_eq!(n["duplikat"], false);
    let nid = n["id"].as_i64().unwrap();
    assert_eq!(data(&bridge::call(&mut conn, "notif", r#"{"aksi":"list","status":"menunggu"}"#)).as_array().unwrap().len(), 1);
    let ab = data(&bridge::call(&mut conn, "notif", &format!(r#"{{"aksi":"abaikan","id":{nid}}}"#)));
    assert_eq!((ab["id"].as_i64(), ab["status"].as_str()), (Some(nid), Some("diabaikan")));
    // 11 exportCsv
    let dest = std::env::temp_dir().join(format!("bridge-{}.csv", std::process::id()));
    let x = data(&bridge::call(&mut conn, "exportCsv", &format!(r#"{{"dest":"{}"}}"#, dest.display())));
    assert_eq!(x["rows"]["akun"], 4);
    assert_eq!(x["rows"]["notif_usulan"], 1);
    assert!(dest.exists());
    std::fs::remove_file(&dest).ok();

    // 12 simpananSimpan, 13 simpananList, 14 simpananBunga, 15 simpananHapus
    let s = data(&bridge::call(&mut conn, "simpananSimpan",
        r#"{"nama":"bluSaving","jenis":"tabungan","akun_id":1,"pokok":"10.000.000","bunga":"2,75","tanggal_mulai":"2026-01-01"}"#));
    assert_eq!(s["bunga_bp"], 275);
    let sid = s["id"].as_i64().unwrap();
    let sl = data(&bridge::call(&mut conn, "simpananList", r#"{"tanggal":"2026-04-01"}"#));
    assert_eq!(sl["items"].as_array().unwrap().len(), 1);
    assert_eq!(sl["ringkasan"]["jumlah"], 1);
    let sb = data(&bridge::call(&mut conn, "simpananBunga", &format!(r#"{{"id":{sid},"tanggal":"2026-04-01"}}"#)));
    assert_eq!(sb["berjalan"]["hari"], 90);
    assert_eq!(data(&bridge::call(&mut conn, "simpananHapus", &format!(r#"{{"id":{sid}}}"#)))[ "id"], sid);

    // 16–19 anggaran: simpan → list → status → hapus
    let ag = data(&bridge::call(&mut conn, "anggaranSimpan",
        r#"{"kategori":"Makan","batas":"1.500.000"}"#));
    assert_eq!((ag["kategori"].as_str(), ag["batas"].as_i64()), (Some("Makan"), Some(1_500_000)));
    let agid = ag["id"].as_i64().unwrap();
    assert_eq!(data(&bridge::call(&mut conn, "anggaranList", "{}")).as_array().unwrap().len(), 1);
    let st = data(&bridge::call(&mut conn, "statusAnggaran", r#"{"bulan":"2026-12"}"#));
    assert_eq!(st.as_array().unwrap().len(), 1);
    assert_eq!((st[0]["terpakai"].as_i64(), st[0]["status"].as_str()), (Some(0), Some("aman")));
    assert_eq!(data(&bridge::call(&mut conn, "anggaranHapus", &format!(r#"{{"id":{agid}}}"#)))["id"], agid);

    // 24–25 laporan: laporanBulan → laporanCsv
    let lap = data(&bridge::call(&mut conn, "laporanBulan", r#"{"bulan":"2026-12"}"#));
    assert_eq!(lap["bulan"], "2026-12");
    assert_eq!(lap["tren"].as_array().unwrap().len(), 6);
    let dest2 = std::env::temp_dir().join(format!("bridge-laporan-{}.csv", std::process::id()));
    let lx = data(&bridge::call(&mut conn, "laporanCsv",
        &format!(r#"{{"bulan":"2026-12","dest":"{}"}}"#, dest2.display())));
    assert_eq!((lx["kategori"].as_i64(), lx["tren"].as_i64()), (Some(0), Some(6)));
    assert!(dest2.exists());
    std::fs::remove_file(&dest2).ok();

    // 26–28 aturan auto-kategori: simpan → list → hapus
    let at = data(&bridge::call(&mut conn, "aturanSimpan",
        r#"{"pola":"Warung Bu Sri","kategori":"Makan","prioritas":5}"#));
    assert_eq!((at["pola"].as_str(), at["kategori"].as_str(), at["prioritas"].as_i64()),
        (Some("Warung Bu Sri"), Some("Makan"), Some(5)));
    let atid = at["id"].as_i64().unwrap();
    assert_eq!(data(&bridge::call(&mut conn, "aturanList", "{}")).as_array().unwrap().len(), 1);
    assert_eq!(data(&bridge::call(&mut conn, "aturanHapus", &format!(r#"{{"id":{atid}}}"#)))["id"], atid);

    // 29–33 berulang: simpan → list → jatuh tempo → catat → hapus
    let bu = data(&bridge::call(&mut conn, "berulangSimpan",
        r#"{"nama":"Listrik PLN","nominal":"285.000","arah":"keluar","akun_id":2,"kategori":"Tagihan","jadwal":"bulanan","tanggal_berikutnya":"2027-01-31"}"#));
    assert_eq!((bu["nama"].as_str(), bu["hari_patokan"].as_i64()), (Some("Listrik PLN"), Some(31)));
    assert_eq!(bu["aktif"], true);
    let buid = bu["id"].as_i64().unwrap();
    let bl = data(&bridge::call(&mut conn, "berulangList", r#"{"tanggal":"2027-01-20"}"#));
    assert_eq!((bl["items"].as_array().unwrap().len(), bl["items"][0]["hari_lagi"].as_i64()), (1, Some(11)));
    let bt = data(&bridge::call(&mut conn, "berulangJatuhTempo", r#"{"tanggal":"2027-01-20"}"#));
    assert_eq!((bt["batas"].as_str(), bt["items"].as_array().unwrap().len()), (Some("2027-02-03"), 1));
    let bc = data(&bridge::call(&mut conn, "berulangCatat", &format!(r#"{{"id":{buid}}}"#)));
    assert_eq!((bc["transaksi"]["tanggal"].as_str(), bc["transaksi"]["nominal"].as_i64()),
        (Some("2027-01-31"), Some(285_000)));
    // 31 Jan + 1 bulan → 28 Feb (2027 bukan kabisat), patokan 31 tetap disimpan.
    assert_eq!((bc["berulang"]["tanggal_berikutnya"].as_str(), bc["berulang"]["hari_patokan"].as_i64()),
        (Some("2027-02-28"), Some(31)));
    assert_eq!(kode(&bridge::call(&mut conn, "berulangCatat", &format!(r#"{{"id":{buid},"tanggal":"2027-01-31"}}"#))), "DUPLICATE");
    assert_eq!(data(&bridge::call(&mut conn, "berulangHapus", &format!(r#"{{"id":{buid}}}"#)))["id"], buid);
    assert_eq!(kode(&bridge::call(&mut conn, "berulangHapus", &format!(r#"{{"id":{buid}}}"#))), "NOT_FOUND");

    // backupBuat/backupDaftar/backupPulihkan/backupHapus diuji siklus penuhnya
    // di tests/backup.rs (butuh file DB nyata, bukan DB memori).
    assert_eq!(bridge::METHODS.iter().filter(|m| bridge::method_dikenal(m)).count(), 42);
}

#[test]
fn bridge_error_code_kontrak() {
    let mut conn = db_test();
    assert_eq!(kode(&bridge::call(&mut conn, "tidakAda", "{}")), "UNKNOWN_METHOD");
    assert_eq!(kode(&bridge::call(&mut conn, "akunList", "{bukan json")), "INVALID_INPUT");
    assert_eq!(kode(&bridge::call(&mut conn, "akunList", "[1,2]")), "INVALID_INPUT");
    assert_eq!(kode(&bridge::call(&mut conn, "ringkasan", "{}")), "INVALID_INPUT");
    assert_eq!(kode(&bridge::call(&mut conn, "transaksiHapus", r#"{"id":999}"#)), "NOT_FOUND");
    assert_eq!(kode(&bridge::call(&mut conn, "transaksiSimpan", r#"{"jenis":"masuk","nominal":0,"kategori":"X","akun_id":1,"tanggal":"2026-12-19"}"#)), "INVALID_INPUT");
    assert_eq!(kode(&bridge::call(&mut conn, "transaksiSimpan", r#"{"jenis":"masuk","nominal":1000,"kategori":"X","akun_id":99,"tanggal":"2026-12-19"}"#)), "INVALID_INPUT");
    assert_eq!(kode(&bridge::call(&mut conn, "notif", r#"{"aksi":"terima","package":"com.contoh.lain","teks":"x","waktu_notif":"2026-12-19T10:00:00Z","tanggal_usulan":"2026-12-19"}"#)), "INVALID_INPUT");
    assert_eq!(kode(&bridge::call(&mut conn, "exportCsv", r#"{"dest":"relatif.csv"}"#)), "INVALID_INPUT");
    // DB_ERROR: tabel dibuang di bawah kaki.
    conn.execute("DROP TABLE emas", []).unwrap();
    assert_eq!(kode(&bridge::call(&mut conn, "emasList", "{}")), "DB_ERROR");

    // Payload kosong = objek kosong (diterima untuk method tanpa field wajib).
    let mut conn = db_test();
    assert!(amplop(&bridge::call(&mut conn, "akunList", ""))["ok"].as_bool().unwrap());
}

// ── JNI entry tanpa Android (symbol + init/call lewat Rust) ─────────────

#[test]
fn jni_symbol_terekspor_dan_call_lewat_koneksi_global() {
    // Symbol Java_... harus ada & bisa ditautkan (nm -D pada .so dicek terpisah).
    let _init = keuangan_core::Java_com_liinz_keuangan_NativeBridge_nativeInit;
    let _call = keuangan_core::Java_com_liinz_keuangan_NativeBridge_nativeCall;

    // Tanpa init → DB_ERROR dengan pesan jelas (bukan panic).
    assert_eq!(kode(&keuangan_core::call_global("akunList", "{}")), "DB_ERROR");

    // Init ke file sementara → 15 method menjawab lewat koneksi global.
    let dir = std::env::temp_dir().join(format!("jni-global-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("keuangan.db");
    keuangan_core::init(path.to_str().unwrap()).expect("init pertama");
    keuangan_core::init(path.to_str().unwrap()).expect("init kedua idempoten");
    let a = data(&keuangan_core::call_global("akunList", "{}"));
    assert_eq!(a.as_array().unwrap().len(), 4);
    let r = data(&keuangan_core::call_global("ringkasan", r#"{"bulan":"2026-12"}"#));
    assert_eq!(r["bulan"], "2026-12");
    assert_eq!(kode(&keuangan_core::call_global("tidakAda", "{}")), "UNKNOWN_METHOD");
    assert!(path.exists(), "nativeInit membuat file DB");
    std::fs::remove_dir_all(&dir).ok();
}


// ── nominal dari teks: tanpa pemisah, titik ribuan, koma desimal ───────────

#[test]
fn nominal_teks_format_diterima() {
    // (teks, harap) — rupiah integer, half up untuk desimal.
    let kasus: &[(&str, i64)] = &[
        ("5050000", 5_050_000),
        ("5.050.000", 5_050_000),
        ("5.050.000,50", 5_050_001), // ,50 → half up naik
        ("5.050.000,49", 5_050_000), // ,49 → turun
        ("5050000,5", 5_050_001),    // ,5 = 50 sen → naik
        ("5050000,05", 5_050_000),   // 5 sen → turun
        ("Rp5.050.000", 5_050_000),
        ("rp 5.050.000", 5_050_000),
        ("Rp.5.050.000", 5_050_000),
        (" 45.000 ", 45_000),
        ("0", 0),
        ("999.999.999.999", 999_999_999_999),
    ];
    for (teks, harap) in kasus {
        assert_eq!(validate::parse_nominal_teks(teks).unwrap(), *harap, "teks {teks:?}");
    }
}

#[test]
fn nominal_teks_format_ditolak() {
    for teks in ["", "   ", "abc", "-500", "-5.000", "5.05.0", "5,000,000", "5,123", "5.000.00",
                 "12.34", ".500", "5.", "5.000,", "Rp", "1e6", "5 000", "9223372036854775808"] {
        assert!(validate::parse_nominal_teks(teks).is_err(), "teks {teks:?} harus ditolak");
    }
    // Pesan error jelas, bukan "invalid number".
    let e = validate::parse_nominal_teks("abc").unwrap_err();
    assert_eq!(e.code, INVALID_INPUT);
    assert!(e.message.contains("Nominal"), "{}", e.message);
}

#[test]
fn bridge_terima_nominal_teks_dan_number() {
    let mut conn = db_test();
    // Teks bertitik & berkoma lewat payload langsung → tersimpan sebagai integer.
    let t = data(&bridge::call(&mut conn, "transaksiSimpan",
        r#"{"jenis":"keluar","nominal":"5.050.000,50","kategori":"Makan","akun_id":1,"tanggal":"2026-12-19"}"#));
    assert_eq!(t["nominal"], 5_050_001);
    // Number tetap jalan.
    let t2 = data(&bridge::call(&mut conn, "transaksiSimpan",
        r#"{"jenis":"masuk","nominal":25000,"kategori":"Gaji","akun_id":1,"tanggal":"2026-12-19"}"#));
    assert_eq!(t2["nominal"], 25_000);
    // Teks tanpa pemisah.
    let t3 = data(&bridge::call(&mut conn, "transaksiSimpan",
        r#"{"jenis":"masuk","nominal":"5050000","kategori":"Gaji","akun_id":1,"tanggal":"2026-12-19"}"#));
    assert_eq!(t3["nominal"], 5_050_000);
    // Teks salah → INVALID_INPUT, tidak ada yang tersimpan.
    for salah in ["abc", "5.05.0", "5,000,000", "-500", ""] {
        let payload = format!(r#"{{"jenis":"masuk","nominal":"{salah}","kategori":"X","akun_id":1,"tanggal":"2026-12-19"}}"#);
        assert_eq!(kode(&bridge::call(&mut conn, "transaksiSimpan", &payload)), INVALID_INPUT, "nominal {salah:?}");
    }
    assert_eq!(transaksi::list(&conn, &Filter { bulan: None, akun_id: None }).unwrap().len(), 3);
}

#[test]
fn bridge_emas_terima_harga_teks() {
    let mut conn = db_test();
    let e = data(&bridge::call(&mut conn, "emasSimpan",
        r#"{"gram":"2","mode":"total","harga":"5.050.000","tanggal_beli":"2026-12-19"}"#));
    assert_eq!(e["modal_total"], 5_050_000);
    assert_eq!(e["harga_per_gram"], 2_525_000);
    let e2 = data(&bridge::call(&mut conn, "emasSimpan",
        r#"{"gram":"1","mode":"per_gram","harga":"2.293.800","tanggal_beli":"2026-12-19"}"#));
    assert_eq!(e2["harga_per_gram"], 2_293_800);
    assert_eq!(kode(&bridge::call(&mut conn, "emasSimpan",
        r#"{"gram":"2","mode":"total","harga":"5.05.0","tanggal_beli":"2026-12-19"}"#)), INVALID_INPUT);
}

#[test]
fn nominal_teks_ekstrem_tidak_overflow() {
    // i64::MAX + 1 (dari half up) harus error, bukan panic/overflow.
    assert!(validate::parse_nominal_teks("9223372036854775807,50").is_err());
    assert_eq!(validate::parse_nominal_teks("9223372036854775807,49").unwrap(), i64::MAX);
}

// ── M7: simpanan berbunga ───────────────────────────────────────────────────

fn input_simpanan(nama: &str, jenis: &str, pokok: i64, bunga: &str, mulai: &str) -> InputSimpanan {
    InputSimpanan {
        id: None,
        nama: nama.into(),
        jenis: jenis.into(),
        akun_id: 1,
        pokok,
        bunga: bunga.into(),
        tanggal_mulai: mulai.into(),
        tenor_bulan: None,
        jatuh_tempo: None,
        catatan: None,
    }
}

#[test]
fn bunga_harian_rumus_365() {
    // 10 jt × 2,75% × 90/365 = 67.808,22 → 67.808 (half up sekali di akhir).
    assert_eq!(simpanan::bunga_kotor(10_000_000, 275, 90), 67_808);
    // 1 jt × 4% × 365/365 = 40.000 tepat.
    assert_eq!(simpanan::bunga_kotor(1_000_000, 400, 365), 40_000);
    // Per hari 10 jt × 3% / 365 = 821,92 → 822.
    assert_eq!(simpanan::bunga_kotor(10_000_000, 300, 1), 822);
}

#[test]
fn bunga_kabisat_tetap_365() {
    // 2024 kabisat: 1 Feb–1 Mar = 29 hari, 1 Jan–31 Des = 366 hari; pembagi 365.
    assert_eq!(simpanan::hari_antara("2024-02-01", "2024-03-01"), 29);
    assert_eq!(simpanan::hari_antara("2024-01-01", "2025-01-01"), 366);
    assert_eq!(simpanan::hari_antara("2025-01-01", "2026-01-01"), 365);
    // 1 jt × 4% × 366/365 = 40.109,59 → 40.110 (satu hari lebih tetap dibayar).
    assert_eq!(simpanan::bunga_kotor(1_000_000, 400, 366), 40_110);
}

#[test]
fn bunga_pokok_atau_bunga_0_nol() {
    assert_eq!(simpanan::bunga_kotor(0, 275, 100), 0);
    assert_eq!(simpanan::bunga_kotor(1_000_000, 0, 100), 0);
    assert_eq!(simpanan::bunga_kotor(1_000_000, 275, 0), 0);
    assert_eq!(simpanan::pajak(0), 0);
}

#[test]
fn pajak_20_persen_half_up() {
    assert_eq!(simpanan::pajak(67_808), 13_562); // 13.561,6 → naik
    assert_eq!(simpanan::pajak(40_000), 8_000);
    assert_eq!(simpanan::pajak(5), 1); // 1 tepat
    assert_eq!(simpanan::pajak(2), 0); // 0,4 → turun
}

#[test]
fn bunga_berjalan_bulan_ini_dan_nilai_sekarang() {
    let conn = db_test();
    let s = simpanan::simpan(&conn, &input_simpanan("bluSaving", "tabungan", 10_000_000, "2,75", "2026-01-01")).unwrap();
    let b = simpanan::hitung_bunga(&s, "2026-04-10");
    assert_eq!(b.berjalan.hari, 99);
    assert_eq!(b.berjalan.kotor, simpanan::bunga_kotor(10_000_000, 275, 99));
    assert_eq!(b.berjalan.pajak, simpanan::pajak(b.berjalan.kotor));
    assert_eq!(b.berjalan.bersih, b.berjalan.kotor - b.berjalan.pajak);
    assert_eq!(b.nilai_sekarang, 10_000_000 + b.berjalan.bersih);
    // Bulan ini: 1–10 April = 9 hari penuh (irisan awal bulan, bukan 31).
    assert_eq!(b.bulan_ini.hari, 9);
    assert_eq!(b.bulan_ini.kotor, simpanan::bunga_kotor(10_000_000, 275, 9));
    // Tanggal 1 = awal bulan, belum ada hari bunga bulan ini.
    assert_eq!(simpanan::hitung_bunga(&s, "2026-04-01").bulan_ini.hari, 0);
    assert!(b.proyeksi.is_none(), "tabungan tanpa jatuh tempo tanpa proyeksi");
}

#[test]
fn bunga_31_hari_di_3_bulan_selaras() {
    // Jan+Feb+Mar 2026 (bukan kabisat) = 31+28+31 = 90 hari, sama dengan 1 Jan–1 Apr.
    let a: i64 = [("2026-01-01", "2026-02-01"), ("2026-02-01", "2026-03-01"), ("2026-03-01", "2026-04-01")]
        .iter().map(|(d, s)| simpanan::hari_antara(d, s)).sum();
    assert_eq!(a, 90);
    assert_eq!(simpanan::hari_antara("2026-01-01", "2026-04-01"), 90);
    // Bunga 3 potong = bunga 90 hari sekali hitung (tanpa akumulasi galat pembulatan).
    let per = simpanan::bunga_kotor(10_000_000, 275, 31)
        + simpanan::bunga_kotor(10_000_000, 275, 28)
        + simpanan::bunga_kotor(10_000_000, 275, 31);
    let sekali = simpanan::bunga_kotor(10_000_000, 275, 90);
    assert!((per - sekali).abs() <= 2, "beda {per} vs {sekali} hanya galat pembulatan");
}

#[test]
fn deposito_tenor_jatuh_tempo_dan_proyeksi() {
    let conn = db_test();
    let mut in_ = input_simpanan("bluDeposit", "deposito", 5_000_000, "4", "2026-01-31");
    in_.tenor_bulan = Some(1);
    let s = simpanan::simpan(&conn, &in_).unwrap();
    // 31 Jan + 1 bulan → 28 Feb (dijepit ke akhir bulan).
    assert_eq!(s.jatuh_tempo.as_deref(), Some("2026-02-28"));
    let b = simpanan::hitung_bunga(&s, "2026-02-10");
    let p = b.proyeksi.as_ref().unwrap();
    assert_eq!(p.tanggal, "2026-02-28");
    assert_eq!(p.hari, 28);
    assert_eq!(p.kotor, simpanan::bunga_kotor(5_000_000, 400, 28));
    assert_eq!(p.total, 5_000_000 + p.bersih);
    // Lewat jatuh tempo: bunga berhenti di jatuh tempo, bukan terus jalan.
    let lewat = simpanan::hitung_bunga(&s, "2026-03-31");
    assert_eq!(lewat.berjalan.hari, 28);
    assert_eq!(lewat.berjalan.kotor, p.kotor);
}

#[test]
fn simpan_edit_pokok_bunga_dan_hapus() {
    let conn = db_test();
    let s = simpanan::simpan(&conn, &input_simpanan("Jago", "tabungan", 1_000_000, "3", "2026-01-01")).unwrap();
    let id = s.id;
    let mut e = input_simpanan("Jago", "tabungan", 2_000_000, "3,5", "2026-01-01");
    e.id = Some(id);
    let s2 = simpanan::simpan(&conn, &e).unwrap();
    assert_eq!((s2.id, s2.pokok, s2.bunga_bp), (id, 2_000_000, 350));
    assert_eq!(simpanan::list(&conn).unwrap().len(), 1, "edit tidak menambah baris");
    assert_eq!(simpanan::hapus(&conn, id).unwrap(), id);
    assert!(simpanan::hapus(&conn, id).is_err(), "hapus dua kali → NOT_FOUND");
}

#[test]
fn simpanan_validasi_isian() {
    let conn = db_test();
    for (in_, pesan) in [
        (input_simpanan("", "tabungan", 1_000_000, "3", "2026-01-01"), "nama kosong"),
        (input_simpanan("X", "saham", 1_000_000, "3", "2026-01-01"), "jenis asing"),
        (input_simpanan("X", "tabungan", 0, "3", "2026-01-01"), "pokok 0"),
        (input_simpanan("X", "tabungan", 1_000_000, "abc", "2026-01-01"), "bunga huruf"),
        (input_simpanan("X", "tabungan", 1_000_000, "101", "2026-01-01"), "bunga > 100"),
        (input_simpanan("X", "tabungan", 1_000_000, "3", "2026-02-30"), "tanggal mustahil"),
    ] {
        let r = simpanan::simpan(&conn, &in_);
        assert!(is_invalid_input(r.map(|_| ())), "{pesan} harus ditolak");
    }
    let mut asing = input_simpanan("X", "tabungan", 1_000_000, "3", "2026-01-01");
    asing.akun_id = 99;
    assert!(is_invalid_input(simpanan::simpan(&conn, &asing).map(|_| ())), "akun asing");
    assert!(simpanan::list(&conn).unwrap().is_empty(), "tidak ada yang tersimpan");
}

#[test]
fn ringkasan_beranda_dengan_simpanan() {
    let conn = db_test();
    simpanan::simpan(&conn, &input_simpanan("bluSaving", "tabungan", 10_000_000, "2,75", "2026-01-01")).unwrap();
    let mut dep = input_simpanan("bluDeposit", "deposito", 5_000_000, "4", "2026-01-01");
    dep.tenor_bulan = Some(3);
    simpanan::simpan(&conn, &dep).unwrap();
    let r = ringkasan::hitung(&conn, "2026-12", Some("2026-03-15")).unwrap();
    assert_eq!(r.simpanan.jumlah, 2);
    assert_eq!(r.simpanan.pokok, 15_000_000);
    assert_eq!(r.simpanan.bunga_kotor, r.simpanan.pajak + r.simpanan.bunga_bersih);
    assert_eq!(r.simpanan.nilai, r.simpanan.pokok + r.simpanan.bunga_bersih);
    assert!(r.simpanan.bunga_bulan_ini > 0);
    // Deposito jatuh tempo 1 Apr → 17 hari lagi: masuk tanda ≤ 30 hari.
    assert_eq!(r.simpanan.jatuh_tempo.len(), 1);
    assert_eq!(r.simpanan.jatuh_tempo[0].nama, "bluDeposit");
    assert_eq!(r.simpanan.jatuh_tempo[0].hari_lagi, 17);
    // Jauh sebelum jatuh tempo → tidak masuk tanda.
    assert!(ringkasan::hitung(&conn, "2026-03", Some("2026-01-05")).unwrap().simpanan.jatuh_tempo.is_empty());
}

// ── total kekayaan = dompet + emas + simpanan ─────────────────────────────

/// Menyiapkan emas 1 g (harga buyback 1 jt) + 1 transaksi masuk 500 rb.
fn siap_total(conn: &Connection) {
    emas::simpan(
        conn,
        &InputEmas { gram: "1".into(), mode: "total".into(), harga: 900_000, tanggal_beli: "2026-12-01".into(), ..Default::default() },
    )
    .unwrap();
    sisip_harga(conn, "2026-12-19T10:00:00Z", 1_000_000);
    transaksi::simpan(conn, &trx("masuk", 500_000, 1, "2026-12-05", "Gaji")).unwrap();
}

#[test]
fn total_kekayaan_masuk_simpanan_aktif() {
    let conn = db_test();
    siap_total(&conn);
    let s = simpanan::simpan(&conn, &input_simpanan("bluSaving", "tabungan", 10_000_000, "2,75", "2026-01-01")).unwrap();
    let hari = "2026-03-15";
    let r = ringkasan::hitung(&conn, "2026-12", Some(hari)).unwrap();

    // Angka yang sama dengan layar Simpanan: pokok + bunga bersih berjalan.
    let b = simpanan::hitung_bunga(&s, hari);
    assert_eq!(r.simpanan.nilai, b.nilai_sekarang);
    assert_eq!(r.simpanan.pokok, 10_000_000);
    assert_eq!(r.simpanan.bunga_bersih, b.berjalan.bersih);
    assert!(r.simpanan.bunga_bersih > 0, "bunga berjalan harus ada supaya selisih terlihat");

    // Total = dompet 500 rb + emas 1 jt + simpanan (bukan dompet + emas saja).
    assert_eq!(r.dompet_total, 500_000);
    assert_eq!(r.emas.nilai, 1_000_000);
    assert_eq!(r.total_kekayaan, 500_000 + 1_000_000 + b.nilai_sekarang);
    assert_ne!(r.total_kekayaan, 500_000 + 1_000_000, "tanpa simpanan = bug laporan Sir");
}

#[test]
fn total_kekayaan_simpanan_nonaktif_tidak_dihitung() {
    let conn = db_test();
    siap_total(&conn);
    let s = simpanan::simpan(&conn, &input_simpanan("nonaktif", "tabungan", 7_000_000, "3", "2026-01-01")).unwrap();
    conn.execute("UPDATE simpanan SET aktif = 0 WHERE id = ?1", [s.id]).unwrap();
    let r = ringkasan::hitung(&conn, "2026-12", Some("2026-03-15")).unwrap();
    assert_eq!(r.simpanan.jumlah, 0);
    assert_eq!(r.simpanan.nilai, 0);
    assert_eq!(r.total_kekayaan, 500_000 + 1_000_000);
}

#[test]
fn total_kekayaan_simpanan_nol() {
    let conn = db_test();
    siap_total(&conn);
    let r = ringkasan::hitung(&conn, "2026-12", Some("2026-03-15")).unwrap();
    assert_eq!(r.simpanan, simpanan::RingkasanSimpanan::default());
    assert_eq!(r.total_kekayaan, 500_000 + 1_000_000);
}

#[test]
fn total_kekayaan_simpanan_konsisten_dengan_simpanan_bunga() {
    let conn = db_test();
    let mut dep = input_simpanan("bluDeposit", "deposito", 5_000_000, "4", "2026-01-01");
    dep.tenor_bulan = Some(3);
    let s = simpanan::simpan(&conn, &dep).unwrap();
    let hari = "2026-03-15";
    let r = ringkasan::hitung(&conn, "2026-12", Some(hari)).unwrap();
    // bridge simpananBunga dan kartu Beranda memakai fungsi hitung yang sama.
    let b = simpanan::bunga_simpanan(&conn, s.id, hari).unwrap();
    assert_eq!(r.simpanan.nilai, b.nilai_sekarang);
    assert_eq!(r.total_kekayaan, r.dompet_total + r.emas.nilai + r.simpanan.nilai);
}

// ── anggaran per kategori ─────────────────────────────────────────────────

fn in_anggaran(kategori: &str, batas: i64, bulan: Option<&str>) -> InputAnggaran {
    InputAnggaran { id: None, kategori: kategori.into(), batas, bulan: bulan.map(Into::into) }
}

/// Cari status satu kategori (kategori unik per bulan efektif).
fn status_kat(conn: &Connection, bulan: &str, kategori: &str) -> anggaran::StatusAnggaran {
    anggaran::status(conn, bulan)
        .unwrap()
        .into_iter()
        .find(|s| s.kategori == kategori)
        .unwrap_or_else(|| panic!("status {kategori} tidak ada"))
}

#[test]
fn anggaran_crud_dan_satu_per_kategori_bulan() {
    let conn = db_test();
    let a = anggaran::simpan(&conn, &in_anggaran("Makan", 1_000_000, None)).unwrap();
    assert_eq!((a.kategori.as_str(), a.batas, a.bulan.as_deref()), ("Makan", 1_000_000, None));
    assert!(a.created_at.ends_with('Z') && a.created_at == a.updated_at);

    // Edit lewat id: tidak menambah baris.
    let mut e = in_anggaran("Makan", 1_200_000, None);
    e.id = Some(a.id);
    let a2 = anggaran::simpan(&conn, &e).unwrap();
    assert_eq!((a2.id, a2.batas), (a.id, 1_200_000));
    assert_eq!(anggaran::list(&conn).unwrap().len(), 1);

    // Kategori beda huruf besar kecil = sama → ditolak, bukan baris kedua.
    let dup = anggaran::simpan(&conn, &in_anggaran("makan", 500_000, None));
    assert!(is_invalid_input(dup.map(|_| ())), "kategori sama beda huruf");
    // Baris khusus bulan beda dari baris umum → boleh.
    anggaran::simpan(&conn, &in_anggaran("Makan", 800_000, Some("2026-12"))).unwrap();
    assert_eq!(anggaran::list(&conn).unwrap().len(), 2);
    // Bulan sama dengan kategori sama → ditolak.
    assert!(is_invalid_input(
        anggaran::simpan(&conn, &in_anggaran("MAKAN", 700_000, Some("2026-12"))).map(|_| ())
    ));

    assert_eq!(anggaran::hapus(&conn, a.id).unwrap(), a.id);
    assert!(matches!(anggaran::hapus(&conn, a.id), Err(e) if e.code == "NOT_FOUND"));
}

#[test]
fn anggaran_validasi_isian() {
    let conn = db_test();
    for (in_, pesan) in [
        (in_anggaran("", 1_000, None), "kategori kosong"),
        (in_anggaran(&"x".repeat(61), 1_000, None), "kategori > 60"),
        (in_anggaran("Makan", -1, None), "batas negatif"),
        (in_anggaran("Makan", anggaran::BATAS_MAX + 1, None), "batas > maks"),
        (in_anggaran("Makan", 1_000, Some("2026-13")), "bulan 13"),
        (in_anggaran("Makan", 1_000, Some("2026-1")), "bulan pendek"),
        (in_anggaran("Makan", 1_000, Some("202612")), "bulan tanpa strip"),
    ] {
        assert!(is_invalid_input(anggaran::simpan(&conn, &in_).map(|_| ())), "{pesan} harus ditolak");
    }
    assert!(anggaran::list(&conn).unwrap().is_empty(), "tidak ada yang tersimpan");
    // Batas 0 diizinkan (batas ketat, langsung lewat saat ada pengeluaran).
    assert_eq!(anggaran::simpan(&conn, &in_anggaran("Jajan", 0, None)).unwrap().batas, 0);
}

#[test]
fn anggaran_terpakai_hanya_keluar_bulan_itu_kategori_sama() {
    let conn = db_test();
    anggaran::simpan(&conn, &in_anggaran("Makan", 100_000, None)).unwrap();
    anggaran::simpan(&conn, &in_anggaran("Transport", 100_000, None)).unwrap();
    // Des: Makan keluar 40 rb + 20 rb (kategori beda huruf), masuk 500 rb (bukan pengeluaran).
    transaksi::simpan(&conn, &trx("keluar", 40_000, 1, "2026-12-05", "Makan")).unwrap();
    transaksi::simpan(&conn, &trx("keluar", 20_000, 2, "2026-12-06", "makan")).unwrap();
    transaksi::simpan(&conn, &trx("masuk", 500_000, 1, "2026-12-06", "Makan")).unwrap();
    // Transport beda kategori, Nov Makan beda bulan.
    transaksi::simpan(&conn, &trx("keluar", 99_000, 1, "2026-12-07", "Transport")).unwrap();
    transaksi::simpan(&conn, &trx("keluar", 77_000, 1, "2026-11-30", "Makan")).unwrap();

    let des = status_kat(&conn, "2026-12", "Makan");
    assert_eq!((des.terpakai, des.persen, des.sisa, des.status.as_str()), (60_000, Some(60), 40_000, "aman"));
    assert_eq!(status_kat(&conn, "2026-12", "Transport").terpakai, 99_000);
    // Nov: 77 rb dari transaksi Nov saja.
    assert_eq!(status_kat(&conn, "2026-11", "Makan").terpakai, 77_000);
    // Kategori tanpa transaksi tetap muncul dengan terpakai 0.
    anggaran::simpan(&conn, &in_anggaran("Kopi", 50_000, None)).unwrap();
    assert_eq!(status_kat(&conn, "2026-12", "Kopi").terpakai, 0);
}

#[test]
fn anggaran_ambang_80_dan_lewat_batas() {
    let conn = db_test();
    let a = anggaran::simpan(&conn, &in_anggaran("Makan", 100_000, None)).unwrap();
    let kasus = |nominal: i64| {
        transaksi::simpan(&conn, &trx("keluar", nominal, 1, "2026-12-10", "Makan")).unwrap();
        let s = status_kat(&conn, "2026-12", "Makan");
        (s.terpakai, s.persen, s.status)
    };
    assert_eq!(kasus(79_999), (79_999, Some(79), "aman".to_string()), "79% masih aman");
    assert_eq!(kasus(1), (80_000, Some(80), "peringatan".to_string()), "80% mulai peringatan");
    assert_eq!(kasus(20_000), (100_000, Some(100), "peringatan".to_string()), "pas 100% belum lewat");
    assert_eq!(kasus(50_000), (150_000, Some(150), "lewat".to_string()));
    // Sisa negatif bila lewat.
    assert_eq!(status_kat(&conn, "2026-12", "Makan").sisa, -50_000);
    assert_eq!(a.batas, 100_000);
}

#[test]
fn anggaran_batas_0_persen_null_dan_langsung_lewat() {
    let conn = db_test();
    anggaran::simpan(&conn, &in_anggaran("Jajan", 0, None)).unwrap();
    let kosong = status_kat(&conn, "2026-12", "Jajan");
    assert_eq!((kosong.persen, kosong.status.as_str()), (None, "aman"), "batas 0 tanpa pengeluaran");
    transaksi::simpan(&conn, &trx("keluar", 1, 1, "2026-12-10", "Jajan")).unwrap();
    let ada = status_kat(&conn, "2026-12", "Jajan");
    assert_eq!((ada.terpakai, ada.persen, ada.status.as_str()), (1, None, "lewat"));
}

#[test]
fn anggaran_bulan_khusus_menimpa_bulan_umum() {
    let conn = db_test();
    let umum = anggaran::simpan(&conn, &in_anggaran("Makan", 500_000, None)).unwrap();
    transaksi::simpan(&conn, &trx("keluar", 100_000, 1, "2026-12-05", "Makan")).unwrap();

    let des = status_kat(&conn, "2026-12", "Makan");
    assert_eq!((des.id, des.batas), (umum.id, 500_000));

    // Baris Desember 300 rb menimpa baris umum untuk Desember saja.
    let khusus = anggaran::simpan(&conn, &in_anggaran("Makan", 300_000, Some("2026-12"))).unwrap();
    let des = status_kat(&conn, "2026-12", "Makan");
    assert_eq!((des.id, des.batas, des.terpakai), (khusus.id, 300_000, 100_000));
    assert_eq!(des.bulan.as_deref(), Some("2026-12"));
    // Bulan lain tetap memakai baris umum.
    let jan = status_kat(&conn, "2027-01", "Makan");
    assert_eq!((jan.id, jan.batas, jan.terpakai), (umum.id, 500_000, 0));
    // Hanya satu baris per kategori di daftar status (yang menimpa menggantikan).
    assert_eq!(anggaran::status(&conn, "2026-12").unwrap().iter().filter(|s| s.kategori == "Makan").count(), 1);
}

#[test]
fn anggaran_bulan_wajib_valid_di_status() {
    let conn = db_test();
    for bulan in ["", "2026", "2026-13", "2026-00", "desember"] {
        assert!(anggaran::status(&conn, bulan).is_err(), "bulan {bulan:?} harus ditolak");
    }
    assert!(anggaran::status(&conn, "2026-12").unwrap().is_empty());
}

// ── laporan bulanan ────────────────────────────────────────────────────────

#[test]
fn laporan_bulan_kosong_tetap_6_bulan_tren() {
    let conn = db_test();
    let l = laporan::hitung(&conn, "2026-12").unwrap();
    assert_eq!((l.bulan.as_str(), l.pemasukan, l.pengeluaran, l.saldo), ("2026-12", 0, 0, 0));
    assert_eq!((l.persen_keluar, l.kategori.len()), (None, 0), "pemasukan 0 → persen NULL");
    let bulan: Vec<&str> = l.tren.iter().map(|t| t.bulan.as_str()).collect();
    assert_eq!(bulan, ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    assert!(l.tren.iter().all(|t| t.pemasukan == 0 && t.pengeluaran == 0));
}

#[test]
fn laporan_kategori_tanpa_transaksi_tidak_muncul() {
    let conn = db_test();
    // Kategori hanya ada di bulan lain / sebagai pemasukan / sebagai anggaran.
    transaksi::simpan(&conn, &trx("keluar", 10_000, 1, "2026-11-30", "Makan")).unwrap();
    transaksi::simpan(&conn, &trx("masuk", 900_000, 1, "2026-12-01", "Gaji")).unwrap();
    anggaran::simpan(&conn, &in_anggaran("Kopi", 50_000, None)).unwrap();

    let l = laporan::hitung(&conn, "2026-12").unwrap();
    assert_eq!(l.kategori.len(), 0, "tak ada pengeluaran Desember");
    assert_eq!((l.pemasukan, l.pengeluaran), (900_000, 0));
    assert_eq!(l.persen_keluar, Some(0));
}

#[test]
fn laporan_per_kategori_persen_dan_urutan() {
    let conn = db_test();
    transaksi::simpan(&conn, &trx("masuk", 1_000_000, 1, "2026-12-01", "Gaji")).unwrap();
    transaksi::simpan(&conn, &trx("keluar", 300_000, 1, "2026-12-05", "Makan")).unwrap();
    transaksi::simpan(&conn, &trx("keluar", 100_000, 2, "2026-12-06", "makan")).unwrap(); // beda huruf = sama
    transaksi::simpan(&conn, &trx("keluar", 150_000, 1, "2026-12-07", "Transport")).unwrap();
    transaksi::simpan(&conn, &trx("masuk", 50_000, 1, "2026-12-08", "Makan")).unwrap(); // masuk bukan pengeluaran

    let l = laporan::hitung(&conn, "2026-12").unwrap();
    assert_eq!((l.pemasukan, l.pengeluaran, l.saldo), (1_050_000, 550_000, 500_000));
    // 550.000 / 1.050.000 = 52,38% → ke bawah 52.
    assert_eq!(l.persen_keluar, Some(52));
    let k: Vec<(&str, i64, i64, Option<i64>)> =
        l.kategori.iter().map(|k| (k.kategori.as_str(), k.jumlah, k.n, k.persen)).collect();
    assert_eq!(k[0].0, "Makan");
    assert_eq!((k[0].1, k[0].2), (400_000, 2), "dua transaksi gabung satu kategori");
    assert_eq!(k[0].3, Some(38), "400.000×100/1.050.000 = 38,09 → 38");
    assert_eq!((k[1].0, k[1].1, k[1].3), ("Transport", 150_000, Some(14)));
}

#[test]
fn laporan_batas_bulan_wita_tepat_di_tanggal_transaksi() {
    let conn = db_test();
    // Tanggal transaksi = tanggal lokal WITA (disimpan apa adanya), jadi
    // 31 Des masuk Desember dan 1 Jan masuk Januari tanpa konversi zona waktu.
    transaksi::simpan(&conn, &trx("masuk", 100_000, 1, "2026-12-31", "Gaji")).unwrap();
    transaksi::simpan(&conn, &trx("keluar", 40_000, 1, "2026-12-31", "Makan")).unwrap();
    transaksi::simpan(&conn, &trx("keluar", 70_000, 1, "2027-01-01", "Makan")).unwrap();
    transaksi::simpan(&conn, &trx("masuk", 200_000, 1, "2026-12-01", "Bonus")).unwrap();

    let des = laporan::hitung(&conn, "2026-12").unwrap();
    assert_eq!((des.pemasukan, des.pengeluaran), (300_000, 40_000));
    assert_eq!(des.kategori[0].jumlah, 40_000);
    let jan = laporan::hitung(&conn, "2027-01").unwrap();
    assert_eq!((jan.pemasukan, jan.pengeluaran), (0, 70_000));
    assert_eq!(jan.persen_keluar, None, "pemasukan Januari 0");
    // Tren Desember: Nov..Des pola, Jan belum masuk.
    assert_eq!(des.tren.last().unwrap().bulan, "2026-12");
    assert_eq!((des.tren.last().unwrap().pemasukan, des.tren.last().unwrap().pengeluaran), (300_000, 40_000));
    // Tren Januari menggeser jendela: Desember kini bulan kedua terakhir.
    assert_eq!(jan.tren.last().unwrap().bulan, "2027-01");
    assert_eq!(jan.tren[4].bulan, "2026-12");
    assert_eq!(jan.tren[4].pemasukan, 300_000);
}

#[test]
fn laporan_pembanding_isi_bulan_lalu() {
    let conn = db_test();
    transaksi::simpan(&conn, &trx("masuk", 800_000, 1, "2026-11-10", "Gaji")).unwrap();
    transaksi::simpan(&conn, &trx("keluar", 600_000, 1, "2026-11-20", "Makan")).unwrap();
    transaksi::simpan(&conn, &trx("masuk", 1_000_000, 1, "2026-12-01", "Gaji")).unwrap();
    transaksi::simpan(&conn, &trx("keluar", 750_000, 1, "2026-12-05", "Makan")).unwrap();

    let l = laporan::hitung(&conn, "2026-12").unwrap();
    assert_eq!(
        (l.sebelum.bulan.as_str(), l.sebelum.pemasukan, l.sebelum.pengeluaran, l.sebelum.saldo),
        ("2026-11", 800_000, 600_000, 200_000)
    );
    assert_eq!((l.pemasukan, l.pengeluaran), (1_000_000, 750_000));
}

#[test]
fn laporan_pembanding_bulan_lalu_kosong_nol() {
    let conn = db_test();
    transaksi::simpan(&conn, &trx("masuk", 500_000, 1, "2026-12-01", "Gaji")).unwrap();
    let l = laporan::hitung(&conn, "2026-12").unwrap();
    assert_eq!(
        (l.sebelum.bulan.as_str(), l.sebelum.pemasukan, l.sebelum.pengeluaran, l.sebelum.saldo),
        ("2026-11", 0, 0, 0),
        "tanpa transaksi bulan lalu → 0, bukan null"
    );
}

#[test]
fn laporan_pembanding_januari_ke_desember_tahun_lalu() {
    let conn = db_test();
    transaksi::simpan(&conn, &trx("masuk", 300_000, 1, "2026-12-15", "Bonus")).unwrap();
    transaksi::simpan(&conn, &trx("keluar", 120_000, 1, "2026-12-16", "Makan")).unwrap();
    transaksi::simpan(&conn, &trx("masuk", 50_000, 1, "2027-01-03", "Gaji")).unwrap();

    let jan = laporan::hitung(&conn, "2027-01").unwrap();
    assert_eq!(
        (jan.sebelum.bulan.as_str(), jan.sebelum.pemasukan, jan.sebelum.pengeluaran, jan.sebelum.saldo),
        ("2026-12", 300_000, 120_000, 180_000)
    );
    assert_eq!((jan.pemasukan, jan.pengeluaran), (50_000, 0));
}

#[test]
fn laporan_pembanding_bulan_lalu_tanpa_pemasukan() {
    let conn = db_test();
    transaksi::simpan(&conn, &trx("keluar", 90_000, 1, "2026-11-04", "Makan")).unwrap();
    transaksi::simpan(&conn, &trx("masuk", 200_000, 1, "2026-12-01", "Gaji")).unwrap();
    let l = laporan::hitung(&conn, "2026-12").unwrap();
    assert_eq!(
        (l.sebelum.pemasukan, l.sebelum.pengeluaran, l.sebelum.saldo),
        (0, 90_000, -90_000),
        "pemasukan 0 bulan lalu, saldo negatif"
    );
}

#[test]
fn laporan_geser_bulan_lintas_tahun() {
    assert_eq!(laporan::geser_bulan("2026-01", -1), "2025-12");
    assert_eq!(laporan::geser_bulan("2026-12", 1), "2027-01");
    assert_eq!(laporan::geser_bulan("2026-03", -14), "2025-01");
    assert_eq!(laporan::geser_bulan("2026-07", 0), "2026-07");
}

#[test]
fn laporan_bulan_salah_ditolak() {
    let conn = db_test();
    for bulan in ["", "2026", "2026-13", "2026-00", "desember", "2026-1"] {
        assert!(laporan::hitung(&conn, bulan).is_err(), "bulan {bulan:?} harus ditolak");
    }
}

#[test]
fn laporan_csv_blok_dan_quote_rfc4180() {
    let conn = db_test();
    transaksi::simpan(&conn, &trx("masuk", 500_000, 1, "2026-12-01", "Gaji")).unwrap();
    transaksi::simpan(&conn, &trx("keluar", 30_000, 1, "2026-12-05", "Makan, Minum")).unwrap();

    let dest = std::env::temp_dir().join(format!("laporan-{}.csv", std::process::id()));
    let dest_s = dest.to_str().unwrap().to_string();
    let h = laporan::export_csv(&conn, "2026-12", &dest_s).unwrap();
    assert_eq!((h.kategori, h.tren), (1, 6));

    let isi = std::fs::read_to_string(&dest).unwrap();
    std::fs::remove_file(&dest).ok();
    let baris: Vec<&str> = isi.lines().collect();
    assert_eq!(baris[0], "#laporan_bulanan");
    assert_eq!(baris[1], "bulan,pemasukan,pengeluaran,saldo,persen_keluar");
    // 30.000×100/500.000 = 6%.
    assert_eq!(baris[2], "2026-12,500000,30000,470000,6");
    assert_eq!(baris[3], "#pembanding");
    assert_eq!(baris[4], "bulan,pemasukan,pengeluaran,saldo");
    assert_eq!(baris[5], "2026-11,0,0,0", "bulan lalu tanpa transaksi → 0");
    assert_eq!(baris[6], "#kategori");
    assert_eq!(baris[7], "kategori,jumlah,n,persen");
    assert_eq!(baris[8], "\"Makan, Minum\",30000,1,6", "koma di kategori di-quote");
    assert_eq!(baris[9], "#tren");
    assert_eq!(baris[10], "bulan,pemasukan,pengeluaran");
    assert_eq!(baris[11], "2026-07,0,0");
    assert_eq!(baris[16], "2026-12,500000,30000");

    // Path relatif ditolak, file tidak dibuat.
    assert!(is_invalid_input(laporan::export_csv(&conn, "2026-12", "relatif.csv").map(|_| ())));
}

// ── aturan auto-kategori dari notifikasi ───────────────────────────────────

fn in_aturan(pola: &str, kategori: &str, prioritas: i64) -> aturan::InputAturan {
    aturan::InputAturan { id: None, pola: pola.into(), kategori: kategori.into(), prioritas, aktif: true }
}

#[test]
fn aturan_crud_dan_pola_unik_beda_huruf() {
    let conn = db_test();
    let a = aturan::simpan(&conn, &in_aturan("Kopi Kenangan", "Makan", 5)).unwrap();
    assert_eq!((a.pola.as_str(), a.kategori.as_str(), a.prioritas, a.aktif), ("Kopi Kenangan", "Makan", 5, true));
    assert!(a.created_at.ends_with('Z') && a.created_at == a.updated_at);

    // Edit lewat id: tidak menambah baris.
    let mut e = in_aturan("Kopi Kenangan", "Jajan", 7);
    e.id = Some(a.id);
    let a2 = aturan::simpan(&conn, &e).unwrap();
    assert_eq!((a2.id, a2.kategori.as_str(), a2.prioritas), (a.id, "Jajan", 7));
    assert_eq!(aturan::list(&conn).unwrap().len(), 1);

    // Pola sama beda huruf besar/kecil = aturan yang sama → ditolak.
    let dup = aturan::simpan(&conn, &in_aturan("kopi kenangan", "Makan", 1));
    assert!(is_invalid_input(dup.map(|_| ())), "pola sama beda huruf");

    assert_eq!(aturan::hapus(&conn, a.id).unwrap(), a.id);
    assert!(matches!(aturan::hapus(&conn, a.id), Err(e) if e.code == "NOT_FOUND"));
    assert!(matches!(aturan::hapus(&conn, 999), Err(e) if e.code == "NOT_FOUND"));
}

#[test]
fn aturan_validasi_isian() {
    let conn = db_test();
    for (in_, pesan) in [
        (in_aturan("  ", "Makan", 0), "pola kosong"),
        (in_aturan(&"x".repeat(61), "Makan", 0), "pola > 60"),
        (in_aturan("Warung", "", 0), "kategori kosong"),
        (in_aturan("Warung", &"k".repeat(61), 0), "kategori > 60"),
        (in_aturan("Warung", "Makan", -1), "prioritas negatif"),
        (in_aturan("Warung", "Makan", aturan::PRIORITAS_MAX + 1), "prioritas > maks"),
    ] {
        assert!(is_invalid_input(aturan::simpan(&conn, &in_).map(|_| ())), "{pesan} harus ditolak");
    }
    assert!(aturan::list(&conn).unwrap().is_empty(), "tidak ada yang tersimpan");
    // Pola di-trim; prioritas 0 dan aktif false sah.
    let mut a = in_aturan("  Warung Bu Sri  ", "Makan", 0);
    a.aktif = false;
    let s = aturan::simpan(&conn, &a).unwrap();
    assert_eq!((s.pola.as_str(), s.prioritas, s.aktif), ("Warung Bu Sri", 0, false));
}

#[test]
fn aturan_cocok_case_insensitive_prioritas_tertinggi_menang() {
    let conn = db_test();
    // Pola ganda: "indomaret" ada di dalam "indomaret pontianak".
    aturan::simpan(&conn, &in_aturan("Indomaret", "Belanja", 1)).unwrap();
    aturan::simpan(&conn, &in_aturan("Indomaret Pontianak", "Makan", 9)).unwrap();
    assert_eq!(aturan::cocok(&conn, "INDOMARET PONTIANAK Rp45.000").unwrap().as_deref(), Some("Makan"),
        "prioritas 9 menang walau pola lebih panjang/lebih dulu dibuat");
    assert_eq!(aturan::cocok(&conn, "Belanja di Indomaret Rp10.000").unwrap().as_deref(), Some("Belanja"));

    // Prioritas menang mutlak, bukan urutan id: aturan lama dengan prioritas tinggi tetap dipakai.
    aturan::simpan(&conn, &in_aturan("kopi", "Minum", 100)).unwrap();
    aturan::simpan(&conn, &in_aturan("kopi susu", "Jajan", 50)).unwrap();
    assert_eq!(aturan::cocok(&conn, "Kopi Susu Gula Aren").unwrap().as_deref(), Some("Minum"));

    // Seri prioritas → id terkecil (aturan tertua).
    aturan::simpan(&conn, &in_aturan("parkir", "Transport", 3)).unwrap();
    aturan::simpan(&conn, &in_aturan("Parkir", "Lainnya", 3)).unwrap_err(); // pola sama NOCASE ditolak
    aturan::simpan(&conn, &in_aturan("parkir bandara", "Lainnya", 3)).unwrap();
    assert_eq!(aturan::cocok(&conn, "Parkir Bandara").unwrap().as_deref(), Some("Transport"));

    // Tanpa pola cocok → None.
    assert_eq!(aturan::cocok(&conn, "Transfer masuk Rp1.000").unwrap(), None);
    // List urut prioritas DESC, id ASC (urutan evaluasi sama dengan cocok).
    let p: Vec<i64> = aturan::list(&conn).unwrap().iter().map(|a| a.prioritas).collect();
    let mut urut = p.clone();
    urut.sort_by(|a, b| b.cmp(a));
    assert_eq!(p, urut);
    // Nonaktif dilewati walau prioritas tertinggi.
    let kopi = aturan::list(&conn).unwrap().into_iter().find(|a| a.pola == "kopi").unwrap();
    let mut off = in_aturan("kopi", "Minum", 100);
    off.id = Some(kopi.id);
    off.aktif = false;
    aturan::simpan(&conn, &off).unwrap();
    assert_eq!(aturan::cocok(&conn, "Kopi Susu Gula Aren").unwrap().as_deref(), Some("Jajan"));
}

#[test]
fn aturan_mengisi_kategori_usulan_kecuali_eksplisit() {
    let conn = db_test();
    aturan::simpan(&conn, &in_aturan("Warung Bu Sri", "Makan", 5)).unwrap();
    aturan::simpan(&conn, &in_aturan("GoPay", "Transport", 1)).unwrap();

    // Pola cocok di judul/teks → kategori usulan terisi otomatis.
    let h = notif::terima(&conn, &usul("Bayar QRIS Warung Bu Sri Rp45.000", "2026-12-19T10:00:00Z")).unwrap();
    assert_eq!(h.usulan.kategori.as_deref(), Some("Makan"));
    // Pola case-insensitive.
    let h2 = notif::terima(&conn, &usul("WARUNG BU SRI Rp20.000", "2026-12-19T11:00:00Z")).unwrap();
    assert_eq!(h2.usulan.kategori.as_deref(), Some("Makan"));
    // Tanpa pola cocok → kategori NULL (perilaku lama).
    let h3 = notif::terima(&conn, &usul("Transfer masuk Rp10.000", "2026-12-19T12:00:00Z")).unwrap();
    assert_eq!(h3.usulan.kategori, None);

    // Kategori eksplisit dari pemanggil menang atas aturan.
    let mut eks = usul("Warung Bu Sri Rp30.000", "2026-12-19T13:00:00Z");
    eks.kategori = Some("Jajan".into());
    let h4 = notif::terima(&conn, &eks).unwrap();
    assert_eq!(h4.usulan.kategori.as_deref(), Some("Jajan"));

    // Aturan nonaktif tidak mengisi.
    let w = aturan::list(&conn).unwrap().into_iter().find(|a| a.pola == "Warung Bu Sri").unwrap();
    let mut off = in_aturan("Warung Bu Sri", "Makan", 5);
    off.id = Some(w.id);
    off.aktif = false;
    aturan::simpan(&conn, &off).unwrap();
    let h5 = notif::terima(&conn, &usul("Warung Bu Sri Rp15.000", "2026-12-19T14:00:00Z")).unwrap();
    assert_eq!(h5.usulan.kategori, None);
}


// ── berulang: aturan jadwal + catat sekali klik ───────────────────────────

#[test]
fn berulang_jadwal_bulanan_di_31_hari_tetap_di_31() {
    // Patokan 31: Feb dipotong ke akhir bulan, Maret kembali ke 31.
    assert_eq!(berulang::maju_jadwal("bulanan", "2026-01-31", 31).unwrap(), "2026-02-28");
    assert_eq!(berulang::maju_jadwal("bulanan", "2026-02-28", 31).unwrap(), "2026-03-31");
    // Kabisat: 31 Jan 2028 → 29 Feb 2028 → 31 Mar 2028.
    assert_eq!(berulang::maju_jadwal("bulanan", "2028-01-31", 31).unwrap(), "2028-02-29");
    assert_eq!(berulang::maju_jadwal("bulanan", "2028-02-29", 31).unwrap(), "2028-03-31");
    // Patokan 30 juga dipotong di Februari lalu kembali.
    assert_eq!(berulang::maju_jadwal("bulanan", "2026-01-30", 30).unwrap(), "2026-02-28");
    assert_eq!(berulang::maju_jadwal("bulanan", "2026-02-28", 30).unwrap(), "2026-03-30");
    // Desember → Januari tahun berikutnya; tanggal 1 aman.
    assert_eq!(berulang::maju_jadwal("bulanan", "2026-12-31", 31).unwrap(), "2027-01-31");
    assert_eq!(berulang::maju_jadwal("bulanan", "2026-01-01", 1).unwrap(), "2026-02-01");
}

#[test]
fn berulang_jadwal_mingguan_dan_tahunan() {
    // Mingguan: selalu +7 hari, lewat batas bulan/tahun.
    assert_eq!(berulang::maju_jadwal("mingguan", "2026-12-28", 28).unwrap(), "2027-01-04");
    assert_eq!(berulang::maju_jadwal("mingguan", "2028-02-26", 26).unwrap(), "2028-03-04");
    // Tahunan: 29 Feb dipotong ke 28 Feb di tahun bukan kabisat, lalu pulih ke 29.
    assert_eq!(berulang::maju_jadwal("tahunan", "2028-02-29", 29).unwrap(), "2029-02-28");
    assert_eq!(berulang::maju_jadwal("tahunan", "2029-02-28", 29).unwrap(), "2030-02-28");
    assert_eq!(berulang::maju_jadwal("tahunan", "2027-12-31", 31).unwrap(), "2028-12-31");
    // Jadwal tak dikenal ditolak.
    assert!(berulang::maju_jadwal("harian", "2026-01-01", 1).is_err());
}

fn in_berulang(nama: &str, jadwal: &str, tanggal: &str) -> InputBerulang {
    InputBerulang {
        nama: nama.into(),
        nominal: 285_000,
        arah: "keluar".into(),
        akun_id: 2,
        kategori: "Tagihan".into(),
        jadwal: jadwal.into(),
        tanggal_berikutnya: tanggal.into(),
        ..Default::default()
    }
}

#[test]
fn berulang_simpan_catat_sekali_dan_jadwal_maju() {
    let conn = db_test();
    let b = berulang::simpan(&conn, &in_berulang("Listrik", "bulanan", "2026-01-31")).unwrap();
    assert_eq!((b.hari_patokan, b.aktif), (31, true));

    // Catat sekali: transaksi dibuat bertanggal jatuh tempo, jadwal maju 1 periode.
    let h = berulang::catat(&conn, b.id, None).unwrap();
    assert_eq!((h.transaksi.tanggal.as_str(), h.transaksi.nominal), ("2026-01-31", 285_000));
    assert_eq!((h.transaksi.jenis.as_str(), h.transaksi.sumber.as_str()), ("keluar", "manual"));
    assert_eq!(h.berulang.tanggal_berikutnya, "2026-02-28");
    assert_eq!(h.berulang.terakhir_dibuat.as_deref(), Some("2026-01-31"));
    assert_eq!(h.berulang.hari_patokan, 31, "patokan tetap 31 setelah Februari");

    // Catat berikutnya: 28 Feb → 31 Mar (tanggal tidak melenceng).
    let h2 = berulang::catat(&conn, b.id, None).unwrap();
    assert_eq!((h2.transaksi.tanggal.as_str(), h2.berulang.tanggal_berikutnya.as_str()),
        ("2026-02-28", "2026-03-31"));

    // Kemunculan yang sama tidak bisa dicatat dua kali.
    let h3 = berulang::catat(&conn, b.id, Some("2026-03-31")).unwrap();
    assert_eq!(h3.berulang.tanggal_berikutnya, "2026-04-30", "31 Mar + 1 bulan = 30 Apr");
    assert_eq!(h3.berulang.hari_patokan, 31);
    let e = berulang::catat(&conn, b.id, Some("2026-03-31")).unwrap_err();
    assert_eq!(e.code, keuangan_core::error::DUPLICATE);
    // Tiga transaksi saja yang masuk.
    let n: i64 = conn.query_row("SELECT count(*) FROM transaksi", [], |r| r.get(0)).unwrap();
    assert_eq!(n, 3);

    // Nonaktif: tidak bisa dicatat, tidak muncul di jatuh tempo.
    let mut off = in_berulang("Listrik", "bulanan", "2026-04-30");
    off.id = Some(b.id);
    off.aktif = Some(false);
    berulang::simpan(&conn, &off).unwrap();
    assert!(berulang::catat(&conn, b.id, None).is_err());
    let jt = berulang::jatuh_tempo(&conn, "2026-04-01", berulang::JENDELA_HARI).unwrap();
    assert!(jt.items.is_empty());
}

#[test]
fn berulang_jatuh_tempo_jendela_14_hari() {
    let conn = db_test();
    berulang::simpan(&conn, &in_berulang("Netflix", "bulanan", "2026-12-30")).unwrap(); // 10 hari
    berulang::simpan(&conn, &in_berulang("Kos", "bulanan", "2026-12-25")).unwrap(); // 5 hari
    berulang::simpan(&conn, &in_berulang("Pajak", "tahunan", "2027-01-10")).unwrap(); // 21 hari → di luar
    berulang::simpan(&conn, &in_berulang("Telat", "mingguan", "2026-12-01")).unwrap(); // lewat → tetap tampil
    let jt = berulang::jatuh_tempo(&conn, "2026-12-20", berulang::JENDELA_HARI).unwrap();
    assert_eq!((jt.tanggal.as_str(), jt.batas.as_str()), ("2026-12-20", "2027-01-03"));
    // Urut tanggal terdekat dulu; yang lewat ikut muncul di depan.
    let nama: Vec<&str> = jt.items.iter().map(|i| i.berulang.nama.as_str()).collect();
    assert_eq!(nama, ["Telat", "Kos", "Netflix"]);
    assert_eq!(jt.items[0].hari_lagi, -19, "yang lewat bernilai negatif");
    assert_eq!(jt.items[2].hari_lagi, 10);

    // Hari tepat di batas jendela (14 hari) masuk; 15 hari tidak.
    berulang::simpan(&conn, &in_berulang("Tepat", "mingguan", "2027-01-03")).unwrap();
    berulang::simpan(&conn, &in_berulang("LewatSehari", "mingguan", "2027-01-04")).unwrap();
    let jt2 = berulang::jatuh_tempo(&conn, "2026-12-20", berulang::JENDELA_HARI).unwrap();
    let ada = |n: &str| jt2.items.iter().any(|i| i.berulang.nama == n);
    assert!(ada("Tepat"));
    assert!(!ada("LewatSehari"));
}


// ── M8: utang/piutang ───────────────────────────────────────────────────────

use keuangan_core::utang::{self, InputUtang};

fn input_utang(pihak: &str, arah: &str, nominal: i64, tanggal: &str) -> InputUtang {
    InputUtang {
        id: None,
        nama_pihak: pihak.into(),
        arah: arah.into(),
        nominal,
        tanggal: tanggal.into(),
        jatuh_tempo: None,
        catatan: None,
    }
}

#[test]
fn utang_simpan_list_validasi() {
    let conn = db_test();
    let u = utang::simpan(&conn, &input_utang("Budi", "piutang", 250_000, "2026-12-01")).unwrap();
    assert_eq!((u.nama_pihak.as_str(), u.arah.as_str(), u.nominal), ("Budi", "piutang", 250_000));
    assert!(!u.lunas);
    assert!(u.tanggal_lunas.is_none());

    // Nominal wajib > 0 dan ≤ batas.
    assert!(is_invalid_input(utang::simpan(&conn, &input_utang("Budi", "piutang", 0, "2026-12-01")).map(|_| ())));
    assert!(is_invalid_input(utang::simpan(&conn, &input_utang("Budi", "piutang", -5, "2026-12-01")).map(|_| ())));
    // Pihak wajib & maksimal 60 karakter.
    assert!(is_invalid_input(utang::simpan(&conn, &input_utang("   ", "utang", 1000, "2026-12-01")).map(|_| ())));
    let panjang = "x".repeat(61);
    assert!(is_invalid_input(utang::simpan(&conn, &input_utang(&panjang, "utang", 1000, "2026-12-01")).map(|_| ())));
    // Arah tertutup.
    assert!(is_invalid_input(utang::simpan(&conn, &input_utang("Budi", "hutang", 1000, "2026-12-01")).map(|_| ())));
    // Tanggal valid, jatuh tempo tidak boleh sebelum tanggal.
    assert!(is_invalid_input(utang::simpan(&conn, &input_utang("Budi", "utang", 1000, "2026-02-30")).map(|_| ())));
    let mut d = input_utang("Budi", "utang", 1000, "2026-12-10");
    d.jatuh_tempo = Some("2026-12-09".into());
    assert!(is_invalid_input(utang::simpan(&conn, &d).map(|_| ())));
}

#[test]
fn utang_lunas_idempoten_dan_batal() {
    let conn = db_test();
    let u = utang::simpan(&conn, &input_utang("Sari", "utang", 500_000, "2026-12-01")).unwrap();
    let l = utang::lunasi(&conn, u.id, true, Some("2026-12-20")).unwrap();
    assert!(l.lunas);
    assert_eq!(l.tanggal_lunas.as_deref(), Some("2026-12-20"));
    // Lunas dua kali: tanggal_lunas tidak berubah.
    let l2 = utang::lunasi(&conn, u.id, true, Some("2026-12-25")).unwrap();
    assert_eq!(l2.tanggal_lunas.as_deref(), Some("2026-12-20"));
    // Batal lunas → tanggal_lunas kosong lagi.
    let b = utang::lunasi(&conn, u.id, false, None).unwrap();
    assert!(!b.lunas);
    assert!(b.tanggal_lunas.is_none());
    // Id tidak ada → NOT_FOUND.
    let e = utang::lunasi(&conn, 999, true, None).unwrap_err();
    assert_eq!(e.code, keuangan_core::error::NOT_FOUND);
}

#[test]
fn utang_jatuh_tempo_status_dan_total() {
    let conn = db_test();
    let mk = |pihak: &str, arah: &str, nominal: i64, jt: Option<&str>| {
        let mut i = input_utang(pihak, arah, nominal, "2026-12-01");
        i.jatuh_tempo = jt.map(str::to_string);
        utang::simpan(&conn, &i).unwrap()
    };
    let lewat = mk("A", "piutang", 100_000, Some("2026-12-10"));
    let dekat = mk("B", "piutang", 50_000, Some("2026-12-20")); // tepat 7 hari
    let aman = mk("C", "utang", 30_000, Some("2027-01-01"));
    let tanpa = mk("D", "utang", 20_000, None);
    let lunas = mk("E", "piutang", 999_000, Some("2026-12-11"));
    utang::lunasi(&conn, lunas.id, true, Some("2026-12-12")).unwrap();

    let hari = "2026-12-13";
    let items = utang::list_tampil(&conn, hari).unwrap();
    let cari = |id: i64| items.iter().find(|x| x.utang.id == id).unwrap();
    assert_eq!(cari(lewat.id).hari_ke_jatuh_tempo, Some(-3));
    assert_eq!(cari(lewat.id).status_jatuh_tempo.as_deref(), Some("lewat"));
    assert_eq!(cari(dekat.id).hari_ke_jatuh_tempo, Some(7));
    assert_eq!(cari(dekat.id).status_jatuh_tempo.as_deref(), Some("dekat"));
    assert_eq!(cari(aman.id).status_jatuh_tempo.as_deref(), Some("aman"));
    assert_eq!(cari(tanpa.id).hari_ke_jatuh_tempo, None);
    // Lunas: tidak dihitung jatuh tempo walau tanggalnya lewat.
    assert_eq!(cari(lunas.id).status_jatuh_tempo, None);
    // Urutan: belum lunas dulu, jatuh tempo terdekat di atas.
    assert_eq!(items.last().unwrap().utang.id, lunas.id);

    // Total hanya yang belum lunas: piutang 100k+50k, utang 30k+20k.
    let r = utang::ringkas(&conn, hari).unwrap();
    assert_eq!((r.piutang, r.utang, r.saldo), (150_000, 50_000, 100_000));
    assert_eq!(r.dekat_jatuh_tempo, 2); // lewat + dekat, bukan aman/tanpa/lunas
}

#[test]
fn utang_hapus_dan_edit() {
    let conn = db_test();
    let u = utang::simpan(&conn, &input_utang("Budi", "piutang", 100_000, "2026-12-01")).unwrap();
    let mut e = input_utang("Budi Santoso", "utang", 75_000, "2026-12-02");
    e.id = Some(u.id);
    e.jatuh_tempo = Some("2026-12-31".into());
    e.catatan = Some("bayar setelah gajian".into());
    let ubah = utang::simpan(&conn, &e).unwrap();
    assert_eq!((ubah.id, ubah.nama_pihak.as_str(), ubah.arah.as_str(), ubah.nominal), (u.id, "Budi Santoso", "utang", 75_000));
    assert_eq!(ubah.jatuh_tempo.as_deref(), Some("2026-12-31"));
    assert_eq!(ubah.catatan, "bayar setelah gajian");

    assert_eq!(utang::hapus(&conn, u.id).unwrap(), u.id);
    assert!(utang::list(&conn).unwrap().is_empty());
    let e = utang::hapus(&conn, u.id).unwrap_err();
    assert_eq!(e.code, keuangan_core::error::NOT_FOUND);
}

#[test]
fn ringkasan_beranda_memuat_utang_tanpa_mengubah_total_kekayaan() {
    let conn = db_test();
    utang::simpan(&conn, &input_utang("Budi", "piutang", 400_000, "2026-12-01")).unwrap();
    utang::simpan(&conn, &input_utang("Sari", "utang", 150_000, "2026-12-02")).unwrap();
    let r = ringkasan::hitung(&conn, "2026-12", Some("2026-12-13")).unwrap();
    assert_eq!((r.utang.piutang, r.utang.utang, r.utang.saldo), (400_000, 150_000, 250_000));
    // Utang bukan kekayaan: total tidak berubah oleh catatan utang.
    assert_eq!(r.total_kekayaan, 0);
}

#[test]
fn bridge_utang_4_method() {
    let mut conn = db_test();
    let u = data(&bridge::call(&mut conn, "utangSimpan",
        r#"{"nama_pihak":"Budi","arah":"piutang","nominal":"250.000","tanggal":"2026-12-01","jatuh_tempo":"2026-12-20"}"#));
    assert_eq!(u["nominal"], 250_000);
    let uid = u["id"].as_i64().unwrap();
    let l = data(&bridge::call(&mut conn, "utangList", r#"{"tanggal":"2026-12-13"}"#));
    assert_eq!(l["items"].as_array().unwrap().len(), 1);
    assert_eq!(l["items"][0]["status_jatuh_tempo"], "dekat");
    assert_eq!(l["ringkasan"]["piutang"], 250_000);
    let ln = data(&bridge::call(&mut conn, "utangLunasi", &format!(r#"{{"id":{uid},"tanggal":"2026-12-14"}}"#)));
    assert_eq!((ln["lunas"].as_bool(), ln["tanggal_lunas"].as_str()), (Some(true), Some("2026-12-14")));
    assert_eq!(data(&bridge::call(&mut conn, "utangHapus", &format!(r#"{{"id":{uid}}}"#)))["id"], uid);

    // Method baru terdaftar di kontrak tertutup.
    for m in ["utangList", "utangSimpan", "utangHapus", "utangLunasi"] {
        assert!(bridge::method_dikenal(m), "{m} harus dikenal");
    }
}

// ── M9: target tabungan (progres otomatis) ───────────────────────────────────

use keuangan_core::target::{self, InputTarget};

fn input_target(nama: &str, nominal_target: i64) -> InputTarget {
    InputTarget {
        id: None,
        nama: nama.into(),
        nominal_target,
        tanggal_target: None,
        simpanan_id: None,
        aktif: None,
    }
}

#[test]
fn target_simpan_list_validasi() {
    let conn = db_test();
    let t = target::simpan(&conn, &input_target("Dana darurat", 3_000_000)).unwrap();
    assert_eq!((t.nama.as_str(), t.nominal_target, t.aktif), ("Dana darurat", 3_000_000, true));
    assert_eq!((t.tanggal_target, t.simpanan_id, t.simpanan), (None, None, None));

    // Nama wajib, maks 60; nominal > 0 & ≤ batas; tanggal valid bila diisi.
    assert!(is_invalid_input(target::simpan(&conn, &input_target("  ", 1000)).map(|_| ())));
    let panjang = "x".repeat(61);
    assert!(is_invalid_input(target::simpan(&conn, &input_target(&panjang, 1000)).map(|_| ())));
    assert!(is_invalid_input(target::simpan(&conn, &input_target("X", 0)).map(|_| ())));
    assert!(is_invalid_input(target::simpan(&conn, &input_target("X", 1_000_000_000_000)).map(|_| ())));
    let mut d = input_target("Liburan", 2_000_000);
    d.tanggal_target = Some("2026-02-30".into());
    assert!(is_invalid_input(target::simpan(&conn, &d).map(|_| ())));
    // Simpanan sumber harus ada.
    let mut s = input_target("Laptop", 5_000_000);
    s.simpanan_id = Some(999);
    assert!(is_invalid_input(target::simpan(&conn, &s).map(|_| ())));

    // Edit: aktif None dipertahankan; nonaktif dihormati; tanggal_target bisa diisi.
    let mut e = input_target("Dana darurat 6 bln", 4_000_000);
    e.id = Some(t.id);
    e.tanggal_target = Some("2027-06-30".into());
    let ubah = target::simpan(&conn, &e).unwrap();
    assert_eq!((ubah.id, ubah.aktif, ubah.nominal_target), (t.id, true, 4_000_000));
    assert_eq!(ubah.tanggal_target.as_deref(), Some("2027-06-30"));
    e.aktif = Some(false);
    assert!(!target::simpan(&conn, &e).unwrap().aktif);

    // list: aktif dulu.
    let lain = target::simpan(&conn, &input_target("Motor", 10_000_000)).unwrap();
    let daftar = target::list(&conn).unwrap();
    assert_eq!(daftar.iter().map(|x| x.id).collect::<Vec<_>>(), [lain.id, t.id]);

    assert_eq!(target::hapus(&conn, t.id).unwrap(), t.id);
    let err = target::hapus(&conn, t.id).unwrap_err();
    assert_eq!(err.code, keuangan_core::error::NOT_FOUND);
}

#[test]
fn target_progres_manual_kosong_tercapai_dan_dicap() {
    let conn = db_test();
    let hari = "2026-12-21";

    // Tanpa setoran: 0, belum tercapai, tanpa perkiraan.
    let kosong = target::simpan(&conn, &input_target("Dana darurat", 3_000_000)).unwrap();
    let k = target::tampil(&conn, kosong.clone(), hari).unwrap();
    assert_eq!((k.tersimpan, k.sisa, k.persen, k.tercapai), (0, 3_000_000, 0.0, false));
    assert_eq!((k.perkiraan_tanggal, k.hari_lagi), (None, None));

    // Dua setoran 600rb (1 Des & 11 Des), hari ini 21 Des:
    // laju = 1.200.000 / 20 hari = 60rb/hari; sisa 1,8jt → 30 hari → 2027-01-20.
    let s1 = target::simpan_setoran(&conn, kosong.id, 600_000, Some("2026-12-01")).unwrap();
    target::simpan_setoran(&conn, kosong.id, 600_000, Some("2026-12-11")).unwrap();
    let p = target::tampil(&conn, target::ambil(&conn, kosong.id).unwrap(), hari).unwrap();
    assert_eq!((p.tersimpan, p.terkumpul, p.sisa), (1_200_000, 1_200_000, 1_800_000));
    assert_eq!((p.persen, p.tercapai), (40.0, false));
    assert_eq!(p.perkiraan_tanggal.as_deref(), Some("2027-01-20"));
    assert_eq!(p.hari_lagi, Some(30));
    assert_eq!(p.setoran.len(), 2);
    // Urut setoran: terbaru dulu.
    assert_eq!(p.setoran[0].tanggal, "2026-12-11");

    // Setoran melebihi target: di-cap (tersimpan = nominal_target, persen 100).
    let cap = target::simpan(&conn, &input_target("HP baru", 1_000_000)).unwrap();
    target::simpan_setoran(&conn, cap.id, 600_000, Some("2026-12-01")).unwrap();
    target::simpan_setoran(&conn, cap.id, 700_000, Some("2026-12-10")).unwrap();
    let c = target::tampil(&conn, cap.clone(), hari).unwrap();
    assert_eq!((c.tersimpan, c.terkumpul, c.sisa), (1_000_000, 1_300_000, 0));
    assert_eq!((c.persen, c.tercapai), (100.0, true));
    assert_eq!((c.perkiraan_tanggal, c.hari_lagi), (None, None));

    // Setoran tanggal default = hari ini (UTC); hapus setoran mengembalikan progres.
    let hari_ini_utc = db::format_epoch_utc(db::now_epoch())[..10].to_string();
    let baru = target::simpan_setoran(&conn, cap.id, 50_000, None).unwrap();
    assert_eq!(baru.tanggal, hari_ini_utc);
    assert_eq!(target::hapus_setoran(&conn, s1.id).unwrap(), s1.id);
    assert_eq!(target::hapus_setoran(&conn, s1.id).unwrap_err().code, keuangan_core::error::NOT_FOUND);
    let k2 = target::tampil(&conn, kosong.clone(), hari).unwrap();
    assert_eq!((k2.tersimpan, k2.setoran.len()), (600_000, 1));
    // Tersisa setoran 11 Des 600rb: 600rb/10 hari = 60rb/hari; sisa 2,4jt → 40 hari → 2027-01-30.
    assert_eq!(k2.perkiraan_tanggal.as_deref(), Some("2027-01-30"));
    assert_eq!(k2.hari_lagi, Some(40));

    // Hapus target ikut menghapus setorannya (FK cascade).
    assert_eq!(target::hapus(&conn, cap.id).unwrap(), cap.id);
    let sisa_setoran: i64 = conn
        .query_row("SELECT count(*) FROM target_setoran WHERE target_id = ?1", [cap.id], |r| r.get(0))
        .unwrap();
    assert_eq!(sisa_setoran, 0);
}

#[test]
fn target_progres_dari_simpanan_terkait() {
    let conn = db_test();
    let sp = simpanan::simpan(&conn, &input_simpanan("bluSaving", "tabungan", 4_000_000, "2,75", "2026-01-01")).unwrap();
    let mut input = input_target("Dana darurat", 5_000_000);
    input.simpanan_id = Some(sp.id);
    let t = target::simpan(&conn, &input).unwrap();
    assert_eq!((t.simpanan_id, t.simpanan.as_deref()), (Some(sp.id), Some("bluSaving")));

    let p = target::tampil(&conn, t.clone(), "2026-12-21").unwrap();
    assert_eq!((p.tersimpan, p.sisa, p.persen), (4_000_000, 1_000_000, 80.0));
    assert!(!p.tercapai);
    // Sumber simpanan: tanpa laju → tanpa perkiraan.
    assert_eq!(p.perkiraan_tanggal, None);

    // Manual setoran tidak menambah total saat sumber simpanan terisi.
    target::simpan_setoran(&conn, t.id, 500_000, Some("2026-12-15")).unwrap();
    let p2 = target::tampil(&conn, target::ambil(&conn, t.id).unwrap(), "2026-12-21").unwrap();
    assert_eq!(p2.tersimpan, 4_000_000);

    // Pokok ≥ target → tercapai (cap 100).
    let mut i2 = input.clone();
    i2.id = Some(t.id);
    i2.nominal_target = 3_000_000;
    assert_eq!(target::simpan(&conn, &i2).unwrap().simpanan_id, Some(sp.id));

    // Simpanan dihapus → simpanan_id NULL (FK SET NULL), progres jatuh ke setoran manual.
    assert_eq!(simpanan::hapus(&conn, sp.id).unwrap(), sp.id);
    let t3 = target::ambil(&conn, t.id).unwrap();
    assert_eq!(t3.simpanan_id, None);
    let p3 = target::tampil(&conn, t3, "2026-12-21").unwrap();
    assert_eq!((p3.tersimpan, p3.tercapai), (500_000, false));
}

#[test]
fn bridge_target_5_method() {
    let mut conn = db_test();
    let t = data(&bridge::call(&mut conn, "targetSimpan",
        r#"{"nama":"Laptop","nominal_target":"7.500.000","tanggal_target":"2027-03-31"}"#));
    assert_eq!((t["nama"].as_str(), t["nominal_target"].as_i64()), (Some("Laptop"), Some(7_500_000)));
    let tid = t["id"].as_i64().unwrap();

    let s = data(&bridge::call(&mut conn, "targetSetor",
        &format!(r#"{{"target_id":{tid},"nominal":"750.000","tanggal":"2026-12-11"}}"#)));
    let sid = s["id"].as_i64().unwrap();
    assert_eq!(s["nominal"], 750_000);

    let l = data(&bridge::call(&mut conn, "targetList", r#"{"tanggal":"2026-12-21"}"#));
    assert_eq!(l["hari_ini"], "2026-12-21");
    let item = &l["items"][0];
    assert_eq!((item["tersimpan"].as_i64(), item["persen"].as_f64()), (Some(750_000), Some(10.0)));
    assert_eq!(item["perkiraan_tanggal"].as_str(), Some("2027-03-21"));
    assert_eq!(item["setoran"].as_array().unwrap().len(), 1);

    assert_eq!(data(&bridge::call(&mut conn, "targetSetorHapus", &format!(r#"{{"id":{sid}}}"#)))["id"], sid);
    assert_eq!(data(&bridge::call(&mut conn, "targetHapus", &format!(r#"{{"id":{tid}}}"#)))["id"], tid);
    assert_eq!(kode(&bridge::call(&mut conn, "targetHapus", &format!(r#"{{"id":{tid}}}"#))), "NOT_FOUND");
    assert_eq!(kode(&bridge::call(&mut conn, "targetSimpan", r#"{"nama":"X","nominal_target":0}"#)), "INVALID_INPUT");

    for m in ["targetList", "targetSimpan", "targetHapus", "targetSetor", "targetSetorHapus"] {
        assert!(bridge::method_dikenal(m), "{m} harus dikenal");
    }
}
