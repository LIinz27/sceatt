//! Aturan isian (spec §4): nominal, tanggal, kategori, gram, akun FK.

use rusqlite::Connection;

use crate::error::{Error, Result};

pub const NOMINAL_MAX: i64 = 999_999_999_999;
pub const GRAM_MG_MAX: i64 = 10_000_000; // 10.000 g
pub const KATEGORI_MAX: usize = 60;
pub const CATATAN_MAX: usize = 200;

/// Nominal rupiah dari teks: integer rupiah penuh, dibulatkan half up bila ada
/// desimal. Titik = pemisah ribuan (hanya grup 3 digit), koma = desimal (maks 2).
/// `"5050000"` → 5050000 · `"5.050.000"` → 5050000 · `"5.050.000,50"` → 5050001 ·
/// `"5050000,5"` → 5050001 · `"Rp5.050.000"` → 5050000. Tolak `"5.05.0"`,
/// `"5,000,000"`, `"5,123"`, kosong, huruf, negatif.
pub fn parse_nominal_teks(teks: &str) -> Result<i64> {
    let salah = || Error::invalid("Nominal harus angka, mis. 45000 atau 5.050.000,50");
    let mut s = teks.trim();
    if s.len() >= 2 && s.as_bytes()[..2].eq_ignore_ascii_case(b"rp") {
        s = s[2..].trim_start_matches(|c: char| c == '.' || c.is_whitespace());
    }
    let s = s.trim();
    if s.is_empty() || s.chars().any(char::is_whitespace) {
        return Err(salah()); // spasi di tengah angka ambigu ("5 000")
    }
    if !s.starts_with(|c: char| c.is_ascii_digit()) {
        return Err(salah());
    }
    if !s.chars().all(|c| c.is_ascii_digit() || c == '.' || c == ',') {
        return Err(salah());
    }
    let mut bagian = s.split(',');
    let bulat = bagian.next().unwrap_or("");
    let desimal = bagian.next();
    if bagian.next().is_some() {
        return Err(salah());
    }
    // Koma harus diikuti 1..=2 digit; "5.000," (koma tanpa digit) ditolak.
    if let Some(d) = desimal {
        if d.is_empty() || d.len() > 2 || !d.chars().all(|c| c.is_ascii_digit()) {
            return Err(salah());
        }
    }
    // Titik hanya sebagai pemisah ribuan: tanpa titik bebas panjang; dengan titik,
    // grup pertama 1..=3 digit dan tiap grup berikutnya tepat 3.
    let grup: Vec<&str> = bulat.split('.').collect();
    let grup_ok = grup.iter().all(|g| g.chars().all(|c| c.is_ascii_digit()))
        && (grup.len() == 1
            || ((1..=3).contains(&grup[0].len()) && grup[1..].iter().all(|g| g.len() == 3)));
    if !grup_ok {
        return Err(salah());
    }
    let ringgit: i64 = grup.concat().parse().map_err(|_| salah())?;
    // Half up: ",5" = 50 sen → naik; ",49" → turun. checked_add: angka ekstrem
    // (i64::MAX + 1) ditolak, bukan overflow.
    let sen: i64 = desimal.map(|d| format!("{d:0<2}").parse().unwrap_or(0)).unwrap_or(0);
    ringgit
        .checked_add(i64::from(sen >= 50))
        .ok_or_else(|| Error::invalid("Nominal terlalu besar"))
}

/// Nominal rupiah dari payload bridge: JSON number (integer rupiah) atau teks
/// yang dinormalisasi `parse_nominal_teks`. `None`/tidak ada = None.
pub fn nominal_payload(v: &serde_json::Value) -> Result<Option<i64>> {
    match v {
        serde_json::Value::Null => Ok(None),
        serde_json::Value::Number(n) => n
            .as_i64()
            .map(Some)
            .ok_or_else(|| Error::invalid("Nominal harus bilangan bulat")),
        serde_json::Value::String(s) => parse_nominal_teks(s).map(Some),
        _ => Err(Error::invalid("Nominal harus angka atau teks angka")),
    }
}

/// Nominal rupiah penuh: 1 ..= 999.999.999.999.
pub fn parse_nominal(n: i64) -> Result<i64> {
    if n <= 0 {
        return Err(Error::invalid("Nominal harus lebih dari 0"));
    }
    if n > NOMINAL_MAX {
        return Err(Error::invalid("Nominal maksimal 999.999.999.999"));
    }
    Ok(n)
}

/// Tanggal `YYYY-MM-DD` yang valid (format + tanggal benar di kalender).
pub fn parse_tanggal(t: &str) -> Result<String> {
    let salah = || Error::invalid("Tanggal harus berformat YYYY-MM-DD dan valid");
    let b = t.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return Err(salah());
    }
    if !b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit()) {
        return Err(salah());
    }
    let num = |a: usize, z: usize| -> i64 { t[a..z].parse::<i64>().unwrap_or(-1) };
    let (y, m, d) = (num(0, 4), num(5, 7), num(8, 10));
    if !(1..=12).contains(&m) || d < 1 || d > days_in_month(y, m) {
        return Err(salah());
    }
    Ok(t.to_string())
}

pub fn is_kabisat(y: i64) -> bool {
    (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
}

pub fn days_in_month(y: i64, m: i64) -> i64 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if is_kabisat(y) => 29,
        2 => 28,
        _ => 0,
    }
}

/// Kategori: wajib, di-trim, 1..=60 karakter.
pub fn parse_kategori(k: &str) -> Result<String> {
    let k = k.trim();
    if k.is_empty() {
        return Err(Error::invalid("Kategori wajib diisi"));
    }
    if k.chars().count() > KATEGORI_MAX {
        return Err(Error::invalid("Kategori maksimal 60 karakter"));
    }
    Ok(k.to_string())
}

/// Catatan: opsional, maks 200 karakter.
pub fn parse_catatan(c: Option<&str>) -> Result<String> {
    let c = c.unwrap_or("").trim();
    if c.chars().count() > CATATAN_MAX {
        return Err(Error::invalid("Catatan maksimal 200 karakter"));
    }
    Ok(c.to_string())
}

pub fn parse_jenis(j: &str) -> Result<String> {
    match j {
        "masuk" | "keluar" => Ok(j.to_string()),
        _ => Err(Error::invalid("Jenis harus 'masuk' atau 'keluar'")),
    }
}

pub fn parse_sumber(s: &str) -> Result<String> {
    match s {
        "manual" | "notif" => Ok(s.to_string()),
        _ => Err(Error::invalid("Sumber harus 'manual' atau 'notif'")),
    }
}

/// akun_id wajib menunjuk akun yang ada (FK).
pub fn pastikan_akun(conn: &Connection, akun_id: i64) -> Result<()> {
    let ada: Option<i64> = conn
        .query_row("SELECT id FROM akun WHERE id = ?1", [akun_id], |r| r.get(0))
        .ok();
    match ada {
        Some(_) => Ok(()),
        None => Err(Error::invalid(format!("Akun {akun_id} tidak ditemukan"))),
    }
}

/// Gram (teks, boleh koma/titik) → milligram. 3 desimal, dibulatkan.
/// Tolak ≤ 0 atau > 10.000 g.
pub fn parse_gram_mg(s: &str) -> Result<i64> {
    let g = parse_desimal(s).ok_or_else(|| Error::invalid("Gram harus berupa angka"))?;
    if g <= 0.0 {
        return Err(Error::invalid("Gram harus lebih dari 0"));
    }
    let mg = (g * 1000.0).round() as i64;
    if mg < 1 {
        return Err(Error::invalid("Gram minimal 0,001"));
    }
    if mg > GRAM_MG_MAX {
        return Err(Error::invalid("Gram maksimal 10.000"));
    }
    Ok(mg)
}

/// Angka desimal dari teks: titik/koma sebagai pemisah desimal.
pub fn parse_desimal(s: &str) -> Option<f64> {
    let t = s.trim().replace(',', ".");
    if t.is_empty() || t.chars().filter(|c| *c == '.').count() > 1 {
        return None;
    }
    if !t.bytes().all(|b| b.is_ascii_digit() || b == b'.') {
        return None;
    }
    t.parse::<f64>().ok().filter(|v| v.is_finite())
}

/// Harga (total atau per gram): integer rupiah penuh > 0.
pub fn parse_harga(n: i64) -> Result<i64> {
    if n <= 0 {
        return Err(Error::invalid("Harga harus lebih dari 0"));
    }
    Ok(n)
}

/// Normalisasi mode emas: kembalikan (gram_mg, harga_per_gram, modal_total).
pub fn normalisasi_emas(gram_mg: i64, mode: &str, harga: i64) -> Result<(i64, i64, i64)> {
    match mode {
        "total" => {
            let modal = harga;
            let per_gram = (modal as f64 * 1000.0 / gram_mg as f64).round() as i64;
            Ok((gram_mg, per_gram.max(1), modal))
        }
        "per_gram" => {
            let per_gram = harga;
            let modal = (per_gram as f64 * gram_mg as f64 / 1000.0).round() as i64;
            Ok((gram_mg, per_gram, modal.max(1)))
        }
        _ => Err(Error::invalid("Mode harus 'total' atau 'per_gram'")),
    }
}

/// Bulan `YYYY-MM` untuk filter; `None`/kosong = tanpa filter.
pub fn parse_bulan(b: Option<&str>) -> Result<Option<String>> {
    match b {
        None | Some("") => Ok(None),
        Some(s) => {
            let ok = s.len() == 7
                && s.as_bytes()[4] == b'-'
                && s[..4].bytes().all(|c| c.is_ascii_digit())
                && s[5..].bytes().all(|c| c.is_ascii_digit())
                && (1..=12).contains(&s[5..].parse::<i64>().unwrap_or(0));
            if !ok {
                return Err(Error::invalid("Bulan harus berformat YYYY-MM"));
            }
            Ok(Some(s.to_string()))
        }
    }
}
