//! Simpanan berbunga (tabungan/deposito): CRUD, bunga harian, pajak, proyeksi.
//!
//! Rumus (architecture §4): bunga harian = pokok × bunga% / 365 dengan bunga
//! disimpan basis poin (275 = 2,75%). Akumulasi dihitung eksak lalu dibulatkan
//! SEKALI half up ke rupiah (pembulatan per hari menumpuk galat). Pembagi tetap
//! 365 hari, termasuk tahun kabisat (spec). Pajak 20% dari bunga kotor,
//! ditampilkan terpisah (kotor & bersih).

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::error::{Error, Result};
use crate::model::Simpanan;
use crate::{db, validate};

/// Pajak bunga 20% dalam basis poin.
pub const PAJAK_BP: i64 = 2000;
/// Pembagi hari setahun untuk bunga (tetap 365, termasuk kabisat).
pub const HARI_SETAHUN: i64 = 365;
/// Bunga maksimal 100% p.a. (10.000 basis poin).
pub const BUNGA_BP_MAX: i64 = 10_000;
pub const TENOR_MAX: i64 = 120;
pub const NAMA_MAX: usize = 60;
/// Deposito dianggap mendekati jatuh tempo bila ≤ 30 hari lagi.
pub const DEKAT_JATUH_TEMPO_HARI: i64 = 30;

#[derive(Debug, Clone, Default)]
pub struct InputSimpanan {
    pub id: Option<i64>,
    pub nama: String,
    pub jenis: String, // "tabungan" | "deposito"
    pub akun_id: i64,
    pub pokok: i64,
    /// Bunga % per tahun sebagai teks ("2,75" / "2.75"); disimpan basis poin.
    pub bunga: String,
    pub tanggal_mulai: String,
    pub tenor_bulan: Option<i64>,
    pub jatuh_tempo: Option<String>,
    pub catatan: Option<String>,
}

// ── hitungan bunga ─────────────────────────────────────────────────────────

/// Bagi bulat half up (pembilang & penyebut non-negatif).
fn bagi_half_up(pembilang: i128, penyebut: i128) -> i64 {
    if penyebut <= 0 {
        return 0;
    }
    ((pembilang + penyebut / 2) / penyebut) as i64
}

/// Bunga kotor `hari` hari: pokok × bp × hari / (10.000 × 365), dibulatkan
/// half up sekali di akhir.
pub fn bunga_kotor(pokok: i64, bunga_bp: i64, hari: i64) -> i64 {
    if pokok <= 0 || bunga_bp <= 0 || hari <= 0 {
        return 0;
    }
    bagi_half_up(
        pokok as i128 * bunga_bp as i128 * hari as i128,
        (BUNGA_BP_MAX as i128) * (HARI_SETAHUN as i128),
    )
}

/// Pajak 20% dari bunga kotor, half up.
pub fn pajak(kotor: i64) -> i64 {
    if kotor <= 0 {
        return 0;
    }
    bagi_half_up(kotor as i128 * PAJAK_BP as i128, BUNGA_BP_MAX as i128)
}

// ── tanggal ────────────────────────────────────────────────────────────────

fn bagian_tanggal(t: &str) -> (i64, i64, i64) {
    let n = |a: usize, z: usize| t[a..z].parse::<i64>().unwrap_or(0);
    (n(0, 4), n(5, 7), n(8, 10))
}

/// Selisih hari `sampai − dari` (tanggal valid `YYYY-MM-DD`).
pub fn hari_antara(dari: &str, sampai: &str) -> i64 {
    let (y1, m1, d1) = bagian_tanggal(dari);
    let (y2, m2, d2) = bagian_tanggal(sampai);
    db::days_from_civil(y2, m2, d2) - db::days_from_civil(y1, m1, d1)
}

/// Hari ini dari payload (tanggal lokal UI) atau UTC bila tidak dikirim.
pub fn hari_ini(opsional: Option<&str>) -> Result<String> {
    match opsional.map(str::trim).filter(|s| !s.is_empty()) {
        Some(t) => validate::parse_tanggal(t),
        None => Ok(db::format_epoch_utc(db::now_epoch())[..10].to_string()),
    }
}

/// Tambah `n` bulan, hari dijepit ke akhir bulan (31 Jan + 1 bln = 28/29 Feb).
pub fn tambah_bulan(tanggal: &str, n: i64) -> Result<String> {
    let t = validate::parse_tanggal(tanggal)?;
    let (y, m, d) = bagian_tanggal(&t);
    let total = y * 12 + (m - 1) + n;
    let (ny, nm) = (total.div_euclid(12), total.rem_euclid(12) + 1);
    let nd = d.min(validate::days_in_month(ny, nm));
    Ok(format!("{ny:04}-{nm:02}-{nd:02}"))
}

fn awal_bulan(t: &str) -> String {
    format!("{}-01", &t[..7])
}

// ── validasi isian ─────────────────────────────────────────────────────────

fn parse_nama(s: &str) -> Result<String> {
    let s = s.trim();
    if s.is_empty() {
        return Err(Error::invalid("Nama simpanan wajib diisi"));
    }
    if s.chars().count() > NAMA_MAX {
        return Err(Error::invalid("Nama simpanan maksimal 60 karakter"));
    }
    Ok(s.to_string())
}

fn parse_jenis(s: &str) -> Result<String> {
    match s.trim() {
        "tabungan" | "deposito" => Ok(s.trim().to_string()),
        _ => Err(Error::invalid("Jenis harus 'tabungan' atau 'deposito'")),
    }
}

/// Bunga % p.a. dari teks desimal ("2,75") → basis poin (275).
pub fn parse_bunga_bp(s: &str) -> Result<i64> {
    let v = validate::parse_desimal(s)
        .ok_or_else(|| Error::invalid("Bunga harus angka persen, mis. 2,75"))?;
    if !(0.0..=100.0).contains(&v) {
        return Err(Error::invalid("Bunga harus 0–100 % per tahun"));
    }
    Ok((v * 100.0).round() as i64)
}

// ── CRUD ──────────────────────────────────────────────────────────────────

const KOLOM: &str = "s.id, s.nama, s.jenis, s.akun_id, a.nama, s.pokok, s.bunga_bp, \
                     s.tanggal_mulai, s.tenor_bulan, s.jatuh_tempo, s.catatan, s.aktif, \
                     s.created_at, s.updated_at";
const DARI: &str = "FROM simpanan s JOIN akun a ON a.id = s.akun_id";

fn dari_baris(r: &rusqlite::Row<'_>) -> rusqlite::Result<Simpanan> {
    Ok(Simpanan {
        id: r.get(0)?,
        nama: r.get(1)?,
        jenis: r.get(2)?,
        akun_id: r.get(3)?,
        akun: r.get(4)?,
        pokok: r.get(5)?,
        bunga_bp: r.get(6)?,
        tanggal_mulai: r.get(7)?,
        tenor_bulan: r.get(8)?,
        jatuh_tempo: r.get(9)?,
        catatan: r.get(10)?,
        aktif: r.get::<_, i64>(11)? != 0,
        created_at: r.get(12)?,
        updated_at: r.get(13)?,
    })
}

pub fn list(conn: &Connection) -> Result<Vec<Simpanan>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {KOLOM} {DARI} ORDER BY s.aktif DESC, s.tanggal_mulai DESC, s.id DESC"
    ))?;
    let rows = stmt.query_map([], dari_baris)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn ambil(conn: &Connection, id: i64) -> Result<Simpanan> {
    conn.query_row(&format!("SELECT {KOLOM} {DARI} WHERE s.id = ?1"), [id], dari_baris)
        .optional()?
        .ok_or_else(|| Error::not_found(format!("Simpanan {id} tidak ditemukan")))
}

pub fn simpan(conn: &Connection, input: &InputSimpanan) -> Result<Simpanan> {
    let nama = parse_nama(&input.nama)?;
    let jenis = parse_jenis(&input.jenis)?;
    let pokok = validate::parse_nominal(input.pokok)?;
    let bunga_bp = parse_bunga_bp(&input.bunga)?;
    let mulai = validate::parse_tanggal(&input.tanggal_mulai)?;
    validate::pastikan_akun(conn, input.akun_id)?;
    let tenor = match input.tenor_bulan {
        None => None,
        Some(t) if (1..=TENOR_MAX).contains(&t) => Some(t),
        Some(_) => return Err(Error::invalid("Tenor harus 1–120 bulan")),
    };
    // Jatuh tempo eksplisit menang; kalau kosong dan tenor diisi → dihitung.
    let jatuh = match input.jatuh_tempo.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(t) => Some(validate::parse_tanggal(t)?),
        None => tenor.map(|t| tambah_bulan(&mulai, t)).transpose()?,
    };
    if let Some(j) = &jatuh {
        if j < &mulai {
            return Err(Error::invalid("Jatuh tempo tidak boleh sebelum tanggal mulai"));
        }
    }
    let catatan = validate::parse_catatan(input.catatan.as_deref())?;
    let now = db::now_utc();

    let id = match input.id {
        Some(id) => {
            let n = conn.execute(
                "UPDATE simpanan SET nama = ?1, jenis = ?2, akun_id = ?3, pokok = ?4,
                        bunga_bp = ?5, tanggal_mulai = ?6, tenor_bulan = ?7, jatuh_tempo = ?8,
                        catatan = ?9, updated_at = ?10 WHERE id = ?11",
                params![nama, jenis, input.akun_id, pokok, bunga_bp, mulai, tenor, jatuh, catatan, now, id],
            )?;
            if n == 0 {
                return Err(Error::not_found(format!("Simpanan {id} tidak ditemukan")));
            }
            id
        }
        None => {
            conn.execute(
                "INSERT INTO simpanan (nama, jenis, akun_id, pokok, bunga_bp, tanggal_mulai,
                        tenor_bulan, jatuh_tempo, catatan, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)",
                params![nama, jenis, input.akun_id, pokok, bunga_bp, mulai, tenor, jatuh, catatan, now],
            )?;
            conn.last_insert_rowid()
        }
    };
    ambil(conn, id)
}

pub fn hapus(conn: &Connection, id: i64) -> Result<i64> {
    let n = conn.execute("DELETE FROM simpanan WHERE id = ?1", [id])?;
    if n == 0 {
        return Err(Error::not_found(format!("Simpanan {id} tidak ditemukan")));
    }
    Ok(id)
}

// ── bunga berjalan, bulan ini, proyeksi ───────────────────────────────────

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BungaPeriode {
    pub hari: i64,
    pub kotor: i64,
    pub pajak: i64,
    pub bersih: i64,
}

fn periode(pokok: i64, bp: i64, hari: i64) -> BungaPeriode {
    let kotor = bunga_kotor(pokok, bp, hari);
    let p = pajak(kotor);
    BungaPeriode { hari, kotor, pajak: p, bersih: kotor - p }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ProyeksiJatuhTempo {
    pub tanggal: String,
    pub hari: i64,
    pub kotor: i64,
    pub pajak: i64,
    pub bersih: i64,
    /// Pokok + bunga bersih saat jatuh tempo.
    pub total: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BungaSimpanan {
    pub id: i64,
    pub hari_ini: String,
    pub bunga_persen: f64,
    pub berjalan: BungaPeriode,
    pub bulan_ini: BungaPeriode,
    /// Pokok + bunga bersih berjalan.
    pub nilai_sekarang: i64,
    /// Deposito: bunga penuh sampai jatuh tempo; tabungan tanpa proyeksi.
    pub proyeksi: Option<ProyeksiJatuhTempo>,
}

/// Hitung bunga satu simpanan pada `hari_ini`. Deposito yang sudah lewat
/// jatuh tempo berhenti berbunga di jatuh tempo.
pub fn hitung_bunga(s: &Simpanan, hari_ini: &str) -> BungaSimpanan {
    let akhir = match s.jatuh_tempo.as_deref() {
        Some(j) if hari_ini > j => j.to_string(),
        _ => hari_ini.to_string(),
    };
    let berjalan_hari = hari_antara(&s.tanggal_mulai, &akhir).max(0);
    let berjalan = periode(s.pokok, s.bunga_bp, berjalan_hari);

    // Bulan ini: irisan [max(mulai, awal bulan), min(akhir, hari ini)].
    let mulai_bulan = awal_bulan(hari_ini);
    let dari = if s.tanggal_mulai > mulai_bulan { s.tanggal_mulai.clone() } else { mulai_bulan };
    let bulan_hari = if akhir > dari { hari_antara(&dari, &akhir) } else { 0 };
    // 31 hari penuh bisa melebihi bulan berjalan (mis. hari ini 10 Feb): potong ke hari ini.
    let bulan_hari = bulan_hari.min(hari_antara(&dari, hari_ini).max(0));
    let bulan_ini = periode(s.pokok, s.bunga_bp, bulan_hari);

    let proyeksi = s.jatuh_tempo.as_deref().filter(|j| *j > s.tanggal_mulai.as_str()).map(|j| {
        let hari = hari_antara(&s.tanggal_mulai, j);
        let kotor = bunga_kotor(s.pokok, s.bunga_bp, hari);
        let p = pajak(kotor);
        ProyeksiJatuhTempo {
            tanggal: j.to_string(),
            hari,
            kotor,
            pajak: p,
            bersih: kotor - p,
            total: s.pokok + (kotor - p),
        }
    });

    BungaSimpanan {
        id: s.id,
        hari_ini: hari_ini.to_string(),
        bunga_persen: s.bunga_bp as f64 / 100.0,
        nilai_sekarang: s.pokok + berjalan.bersih,
        berjalan,
        bulan_ini,
        proyeksi,
    }
}

pub fn bunga_simpanan(conn: &Connection, id: i64, hari_ini: &str) -> Result<BungaSimpanan> {
    let hari_ini = validate::parse_tanggal(hari_ini)?;
    Ok(hitung_bunga(&ambil(conn, id)?, &hari_ini))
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

/// Baris daftar: data simpanan + bunga berjalan (satu hitungan dengan detail).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SimpananTampil {
    #[serde(flatten)]
    pub simpanan: Simpanan,
    pub bunga_persen: f64,
    pub hari_berjalan: i64,
    pub bunga_kotor: i64,
    pub pajak: i64,
    pub bunga_bersih: i64,
    pub nilai_sekarang: i64,
    pub hari_ke_jatuh_tempo: Option<i64>,
    pub status_jatuh_tempo: Option<String>,
}

pub fn list_tampil(conn: &Connection, hari_ini: &str) -> Result<Vec<SimpananTampil>> {
    let hari_ini = validate::parse_tanggal(hari_ini)?;
    Ok(list(conn)?
        .into_iter()
        .map(|s| {
            let b = hitung_bunga(&s, &hari_ini);
            let hari_ke = s.jatuh_tempo.as_deref().map(|j| hari_antara(&hari_ini, j));
            SimpananTampil {
                bunga_persen: b.bunga_persen,
                hari_berjalan: b.berjalan.hari,
                bunga_kotor: b.berjalan.kotor,
                pajak: b.berjalan.pajak,
                bunga_bersih: b.berjalan.bersih,
                nilai_sekarang: b.nilai_sekarang,
                hari_ke_jatuh_tempo: hari_ke,
                status_jatuh_tempo: hari_ke.map(|h| status_jatuh_tempo(h).to_string()),
                simpanan: s,
            }
        })
        .collect())
}

// ── ringkasan Beranda ─────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct JatuhTempo {
    pub id: i64,
    pub nama: String,
    pub tanggal: String,
    /// Hari lagi sampai jatuh tempo; negatif = sudah lewat.
    pub hari_lagi: i64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct RingkasanSimpanan {
    pub jumlah: i64,
    pub pokok: i64,
    pub bunga_kotor: i64,
    pub pajak: i64,
    pub bunga_bersih: i64,
    /// Pokok + bunga bersih berjalan.
    pub nilai: i64,
    /// Bunga kotor yang berjalan bulan ini (semua simpanan).
    pub bunga_bulan_ini: i64,
    /// Deposito ≤ 30 hari lagi (termasuk yang sudah lewat), terdekat dulu.
    pub jatuh_tempo: Vec<JatuhTempo>,
}

/// Total semua simpanan aktif pada `hari_ini`.
pub fn ringkas(conn: &Connection, hari_ini: &str) -> Result<RingkasanSimpanan> {
    let hari = validate::parse_tanggal(hari_ini)?;
    let mut r = RingkasanSimpanan::default();
    for s in list(conn)?.into_iter().filter(|s| s.aktif) {
        let b = hitung_bunga(&s, &hari);
        r.jumlah += 1;
        r.pokok += s.pokok;
        r.bunga_kotor += b.berjalan.kotor;
        r.pajak += b.berjalan.pajak;
        r.bunga_bersih += b.berjalan.bersih;
        r.nilai += b.nilai_sekarang;
        r.bunga_bulan_ini += b.bulan_ini.kotor;
        if let Some(j) = s.jatuh_tempo.as_deref() {
            let hari_lagi = hari_antara(&hari, j);
            if hari_lagi <= DEKAT_JATUH_TEMPO_HARI {
                r.jatuh_tempo.push(JatuhTempo { id: s.id, nama: s.nama.clone(), tanggal: j.to_string(), hari_lagi });
            }
        }
    }
    r.jatuh_tempo.sort_by_key(|j| j.hari_lagi);
    Ok(r)
}
