//! Harga emas 1 gram: fetch ubslifestyle (fallback pantauemas), parse, simpan, cache 120 menit.
//!
//! architecture §4 method `hargaEmas`. HTTP hanya ke dua host itu, HTTPS saja (spec §2).
//! `ambil_dengan` menerima `Jaringan` supaya test tidak butuh internet.

use std::sync::OnceLock;

use rusqlite::{params, Connection};
use serde::Serialize;

use crate::db;
use crate::error::{Error, Result};
use crate::model::{HargaEmas, Pecahan};

/// Cache dianggap segar ≤ 120 menit (spec §4).
pub const CACHE_MENIT: i64 = 120;
/// Sumber utama: halaman harga UBS Lifestyle.
pub const URL_UBS: &str = "https://ubslifestyle.com/harga-buyback-hari-ini/";
/// Cadangan bila halaman UBS gagal.
pub const URL_PANTAU: &str = "https://pantauemas.id/api/latest?location=UBS";
/// Anggaran waktu total satu panggilan (architecture §4: `hargaEmas` bisa memblokir 8 dtk).
pub const TIMEOUT_DETIK: i64 = 8;
/// Jeda sebelum mencoba UBS lagi / pindah ke pantauemas.
pub const JEDA_DETIK: i64 = 2;

/// UA browser biasa: situs UBS di belakang Cloudflare (spec §4).
const USER_AGENT: &str = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 \
(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct HasilHarga {
    /// "segar" | "diambil" | "basi" (cache lama) | "gagal" (fetch gagal, harga terakhir bila ada).
    pub status: String,
    pub harga: Option<HargaEmas>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pesan: Option<String>,
}

/// Harga per pecahan hasil parse, belum tersimpan. `pecahan` selalu memuat 1 g
/// (headline kartu), urut gram terbesar dulu.
#[derive(Debug, Clone, PartialEq)]
pub struct HargaBaru {
    pub pecahan: Vec<Pecahan>,
    pub halaman_tanggal: Option<String>,
    pub sumber: &'static str,
    pub url: &'static str,
}

impl HargaBaru {
    /// Baris 1 g (harga headline). Parser menjamin ada.
    fn satu_gram(&self) -> Option<&Pecahan> {
        self.pecahan.iter().find(|p| p.gram_mg == 1000)
    }
}

/// Sumber waktu dan jaringan yang bisa diganti di test.
pub struct Jaringan<'a> {
    /// GET url dengan timeout detik → body (HTTP 200) atau pesan galat.
    pub get: &'a mut dyn FnMut(&str, i64) -> std::result::Result<String, String>,
    /// Tidur n detik (di test: memajukan jam palsu tanpa menunggu).
    pub tidur: &'a mut dyn FnMut(i64),
    /// Epoch detik sekarang.
    pub jam: &'a mut dyn FnMut() -> i64,
}

// ── cache ──────────────────────────────────────────────────────────────────

/// Baris harga terakhir (baris terbaru = harga terpakai) + tabel pecahannya.
pub fn terakhir(conn: &Connection) -> Result<Option<HargaEmas>> {
    use rusqlite::OptionalExtension;
    let Some(mut h) = conn
        .query_row(
            "SELECT id, diambil_at, harga_beli, harga_buyback, sumber, halaman_tanggal, url
               FROM harga_emas ORDER BY diambil_at DESC, id DESC LIMIT 1",
            [],
            |r| {
                Ok(HargaEmas {
                    id: r.get(0)?,
                    diambil_at: r.get(1)?,
                    harga_beli: r.get(2)?,
                    harga_buyback: r.get(3)?,
                    sumber: r.get(4)?,
                    halaman_tanggal: r.get(5)?,
                    url: r.get(6)?,
                    pecahan: Vec::new(),
                })
            },
        )
        .optional()?
    else {
        return Ok(None);
    };
    let mut stmt = conn.prepare(
        "SELECT gram_mg, harga_beli, harga_buyback FROM harga_emas_pecahan
          WHERE harga_id = ?1 ORDER BY gram_mg DESC",
    )?;
    h.pecahan = stmt
        .query_map([h.id], |r| {
            Ok(Pecahan { gram_mg: r.get(0)?, harga_beli: r.get(1)?, harga_buyback: r.get(2)? })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(Some(h))
}

/// Umur cache melewati batas 120 menit?
pub fn sudah_basi(diambil_at_epoch: i64, now_epoch: i64) -> bool {
    now_epoch.saturating_sub(diambil_at_epoch) > CACHE_MENIT * 60
}

/// Baca cache pada waktu `now_epoch` (deterministik untuk test).
pub fn cache_pada(conn: &Connection, now_epoch: i64) -> Result<HasilHarga> {
    let Some(h) = terakhir(conn)? else {
        return Ok(HasilHarga {
            status: "gagal".into(),
            harga: None,
            pesan: Some("Belum ada harga emas tersimpan".into()),
        });
    };
    let basi = db::parse_iso_utc(&h.diambil_at)
        .map(|e| sudah_basi(e, now_epoch))
        .unwrap_or(true);
    if basi {
        Ok(HasilHarga {
            status: "basi".into(),
            harga: Some(h),
            pesan: Some(format!("Harga terakhir lebih dari {CACHE_MENIT} menit")),
        })
    } else {
        Ok(HasilHarga { status: "segar".into(), harga: Some(h), pesan: None })
    }
}

pub fn cache(conn: &Connection) -> Result<HasilHarga> {
    cache_pada(conn, db::now_epoch())
}

// ── parse ──────────────────────────────────────────────────────────────────

/// Teks polos dari potongan HTML (tag dibuang, spasi dirapikan).
fn teks(frag: &str) -> String {
    let mut out = String::new();
    let mut di_tag = false;
    for c in frag.chars() {
        match c {
            '<' => di_tag = true,
            '>' => di_tag = false,
            _ if !di_tag => out.push(c),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Isi tiap `<td>…</td>` dalam potongan HTML.
fn sel_td(baris: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut rest = baris;
    while let Some(i) = rest.find("<td") {
        let s = &rest[i..];
        let Some(buka) = s.find('>') else { break };
        let isi = &s[buka + 1..];
        let Some(tutup) = isi.find("</td>") else { break };
        out.push(&isi[..tutup]);
        rest = &isi[tutup + 5..];
    }
    out
}

/// "1 Gram" / "0.05 Gram" → 1.0 / 0.05.
fn gram_dari(nama: &str) -> Option<f64> {
    let t = nama.trim();
    let angka = t.strip_suffix("Gram")?.trim();
    angka.parse::<f64>().ok().filter(|g| *g > 0.0)
}

/// "Rp2.303.400" → 2303400 (hanya digit).
fn rupiah_dari(sel: &str) -> Option<i64> {
    let digit: String = sel.chars().filter(char::is_ascii_digit).collect();
    digit.parse::<i64>().ok().filter(|n| *n > 0)
}

/// Tanggal halaman "19 December 2026" (teks bebas di HTML, bukan jam JS).
fn halaman_tanggal(html: &str) -> Option<String> {
    const BULAN: [&str; 12] = [
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December",
    ];
    let t = teks(html);
    let toks: Vec<&str> = t.split(' ').collect();
    for i in 1..toks.len().saturating_sub(1) {
        if !BULAN.contains(&toks[i]) {
            continue;
        }
        let (hari, tahun) = (toks[i - 1], toks[i + 1]);
        let angka = |s: &str, n: usize| s.len() == n && s.chars().all(|c| c.is_ascii_digit());
        if (angka(hari, 1) || angka(hari, 2)) && angka(tahun, 4) {
            return Some(format!("{hari} {} {tahun}", toks[i]));
        }
    }
    None
}

/// Parse halaman ubslifestyle: SEMUA baris tabel harga → (pecahan, beli, buyback).
/// Pecahan tersedia 0,05–100 g dan harganya tidak proporsional (1 g ≠ 2×0,5 g),
/// jadi seluruh tabel disimpan, bukan hanya 1 g. Hasil urut gram terbesar dulu;
/// None bila baris 1 g tidak ada (kontrak: headline selalu 1 g).
pub fn parse_ubslifestyle(html: &str) -> Option<HargaBaru> {
    let mut rest = html;
    let mut pecahan: Vec<Pecahan> = Vec::new();
    while let Some(i) = rest.find("<tr") {
        let s = &rest[i..];
        let Some(akhir) = s.find("</tr>") else { break };
        let baris = &s[..akhir];
        rest = &s[akhir + 5..];
        if !baris.contains("table-price") {
            continue;
        }
        let tds = sel_td(baris);
        if tds.len() < 3 {
            continue;
        }
        let Some(gram) = gram_dari(&teks(tds[0])) else { continue };
        let gram_mg = (gram * 1000.0).round() as i64;
        let (Some(harga_beli), Some(harga_buyback)) =
            (rupiah_dari(&teks(tds[1])), rupiah_dari(&teks(tds[2])))
        else {
            continue;
        };
        if pecahan.iter().any(|p| p.gram_mg == gram_mg) {
            continue;
        }
        pecahan.push(Pecahan { gram_mg, harga_beli, harga_buyback: Some(harga_buyback) });
    }
    pecahan.sort_by(|a, b| b.gram_mg.cmp(&a.gram_mg));
    let h = HargaBaru {
        pecahan,
        halaman_tanggal: halaman_tanggal(html),
        sumber: "ubslifestyle",
        url: URL_UBS,
    };
    h.satu_gram()?;
    Some(h)
}

/// Parse JSON pantauemas: `"<gram>".price_idr` = beli, `_buyback.price_idr` = buyback 1 g.
/// API ini hanya memberi buyback untuk 1 g, jadi pecahan lain disimpan tanpa
/// buyback dan valuasinya nanti pro-rata dari 1 g (ditandai `pro_rata`).
pub fn parse_pantauemas(json: &str) -> Option<HargaBaru> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    let angka = |k: &str| v.get(k)?.get("price_idr")?.as_i64().filter(|n| *n > 0);
    let buyback_1g = angka("_buyback")?;
    let mut pecahan: Vec<Pecahan> = Vec::new();
    for (k, val) in v.as_object()? {
        if k.starts_with('_') || !val.get("available").map(|a| a.as_bool() == Some(true)).unwrap_or(true) {
            continue;
        }
        let Some(gram) = k.parse::<f64>().ok().filter(|g| *g > 0.0) else { continue };
        let Some(harga_beli) = val.get("price_idr").and_then(|n| n.as_i64()).filter(|n| *n > 0) else {
            continue;
        };
        let gram_mg = (gram * 1000.0).round() as i64;
        let harga_buyback = (gram_mg == 1000).then_some(buyback_1g);
        pecahan.push(Pecahan { gram_mg, harga_beli, harga_buyback });
    }
    pecahan.sort_by(|a, b| b.gram_mg.cmp(&a.gram_mg));
    let h = HargaBaru { pecahan, halaman_tanggal: None, sumber: "pantauemas", url: URL_PANTAU };
    h.satu_gram()?;
    Some(h)
}

// ── simpan + ambil ─────────────────────────────────────────────────────────

/// Simpan satu snapshot harga (append-only) pada waktu `diambil_epoch` (UTC):
/// baris headline 1 g ke `harga_emas` + SEMUA pecahan ke `harga_emas_pecahan`,
/// dalam satu transaksi (snapshot tidak boleh setengah tersimpan).
pub fn simpan(conn: &Connection, h: &HargaBaru, diambil_epoch: i64) -> Result<HargaEmas> {
    let satu = h
        .satu_gram()
        .ok_or_else(|| Error::invalid("Harga wajib memuat pecahan 1 g"))?;
    let diambil_at = db::format_epoch_utc(diambil_epoch);
    conn.execute_batch("BEGIN IMMEDIATE")?;
    let hasil = (|| -> Result<i64> {
        conn.execute(
            "INSERT INTO harga_emas (diambil_at, harga_beli, harga_buyback, sumber, halaman_tanggal, url)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![diambil_at, satu.harga_beli, satu.harga_buyback, h.sumber, h.halaman_tanggal, h.url],
        )?;
        let id = conn.last_insert_rowid();
        for p in &h.pecahan {
            conn.execute(
                "INSERT INTO harga_emas_pecahan (harga_id, gram_mg, harga_beli, harga_buyback)
                 VALUES (?1, ?2, ?3, ?4)",
                params![id, p.gram_mg, p.harga_beli, p.harga_buyback],
            )?;
        }
        Ok(id)
    })();
    match hasil {
        Ok(_) => conn.execute_batch("COMMIT")?,
        Err(e) => {
            conn.execute_batch("ROLLBACK").ok();
            return Err(e);
        }
    }
    terakhir(conn)?
        .ok_or_else(|| Error::new(crate::error::DB_ERROR, "Harga yang baru disimpan tidak terbaca"))
}

/// Ambil harga baru bila cache kosong/basi (atau `paksa`), lalu simpan.
///
/// Anggaran 8 dtk untuk seluruh panggilan: tiap request memakai sisa waktu, dan
/// retry/fallback hanya dijalankan bila sisa cukup untuk jeda + 1 dtk request.
pub fn ambil_dengan(conn: &Connection, paksa: bool, j: &mut Jaringan<'_>) -> Result<HasilHarga> {
    let mulai = (j.jam)();
    if !paksa {
        let c = cache_pada(conn, mulai)?;
        if c.status == "segar" {
            return Ok(c);
        }
    }
    let batas = mulai + TIMEOUT_DETIK;
    let sisa = |j: &mut Jaringan<'_>| batas - (j.jam)();
    let mut galat = String::new();

    // 1) ubslifestyle, retry 1x bila permintaannya gagal (jaringan/HTTP).
    for percobaan in 0..2 {
        if percobaan > 0 {
            if sisa(j) <= JEDA_DETIK {
                break;
            }
            (j.tidur)(JEDA_DETIK);
        }
        let t = sisa(j);
        if t < 1 {
            break;
        }
        match (j.get)(URL_UBS, t) {
            Ok(html) => match parse_ubslifestyle(&html) {
                Some(h) => return simpan_hasil(conn, &h, (j.jam)()),
                // Isi halaman salah: percuma diulang 2 dtk kemudian.
                None => {
                    galat = "UBS: halaman tanpa baris 1 Gram".into();
                    break;
                }
            },
            Err(e) => galat = format!("UBS: {e}"),
        }
    }

    // 2) fallback pantauemas, 1x.
    if sisa(j) > JEDA_DETIK {
        (j.tidur)(JEDA_DETIK);
        let t = sisa(j);
        if t >= 1 {
            match (j.get)(URL_PANTAU, t) {
                Ok(json) => match parse_pantauemas(&json) {
                    Some(h) => return simpan_hasil(conn, &h, (j.jam)()),
                    None => galat.push_str("; pantauemas: JSON tanpa harga UBS"),
                },
                Err(e) => galat.push_str(&format!("; pantauemas: {e}")),
            }
        }
    }

    Ok(HasilHarga {
        status: "gagal".into(),
        harga: terakhir(conn)?,
        pesan: Some(format!("Gagal mengambil harga: {galat}")),
    })
}

fn simpan_hasil(conn: &Connection, h: &HargaBaru, sekarang: i64) -> Result<HasilHarga> {
    Ok(HasilHarga { status: "diambil".into(), harga: Some(simpan(conn, h, sekarang)?), pesan: None })
}

/// Agent HTTP bersama (satu pool koneksi untuk UBS + pantauemas).
fn agent() -> ureq::Agent {
    static AGENT: OnceLock<ureq::Agent> = OnceLock::new();
    AGENT
        .get_or_init(|| {
            // rustls butuh crypto provider; pakai ring (tanpa cmake → mudah cross-compile
            // ke Android, .so lebih kecil dari aws-lc-rs). Ring deprecated karena belum
            // punya algoritma post-quantum; bukan kebutuhan HTTPS biasa kita.
            #[allow(deprecated)]
            let _ = rustls::crypto::ring::default_provider().install_default();
            ureq::Agent::config_builder().user_agent(USER_AGENT).build().new_agent()
        })
        .clone()
}

fn get_ureq(
    agent: &ureq::Agent,
    url: &str,
    timeout_detik: i64,
) -> std::result::Result<String, String> {
    let durasi = std::time::Duration::from_secs(timeout_detik.max(1) as u64);
    let mut resp = agent
        .get(url)
        .config()
        .timeout_global(Some(durasi))
        .build()
        .call()
        .map_err(|e| format!("{e}"))?;
    let status = resp.status();
    if status != 200 {
        return Err(format!("HTTP {status}"));
    }
    resp.body_mut().read_to_string().map_err(|e| format!("baca body: {e}"))
}

/// `hargaEmas {paksa}` dengan jaringan sungguhan.
pub fn ambil(conn: &Connection, paksa: bool) -> Result<HasilHarga> {
    let agent = agent();
    let mut get = |url: &str, t: i64| get_ureq(&agent, url, t);
    let mut tidur = |d: i64| std::thread::sleep(std::time::Duration::from_secs(d as u64));
    let mut jam = db::now_epoch;
    ambil_dengan(conn, paksa, &mut Jaringan { get: &mut get, tidur: &mut tidur, jam: &mut jam })
}
