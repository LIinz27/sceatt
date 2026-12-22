//! Usulan transaksi dari notifikasi (architecture §4 method `notif`).
//!
//! Parser generik ada di sini (`parse_notif`, M4b): nominal berawalan Rp/IDR,
//! kata arah Indonesia/Inggris, dan aturan "sisa". Notifikasi promosi/marketing
//! tanpa nominal mutasi ditolak (`PROMOSI`), bukan disimpan lalu diabaikan.
//! Rules per-app (blu/GoPay) sengaja belum dikunci: menunggu sampel notifikasi
//! asli (spec §6 backlog).
//! Modul ini juga menyimpan usulan, dedupe berbasis hash + jendela waktu,
//! merekonsiliasi transfer antar dompet (pasangan masuk+keluar nominal sama),
//! menampilkan daftar, dan menandai diabaikan.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::error::{Error, Result, DUPLICATE};
use crate::model::{NotifUsulan, Transaksi};
use crate::{aturan, db, transaksi, validate};

/// Jendela dedupe (detik): isi sama dalam rentang ini = satu baris (spec §4).
pub const JENDELA_DETIK: i64 = 600;

/// Jendela pasangan transfer (detik): selisih `waktu_notif` dua usulan
/// (keluar + masuk, nominal sama) maksimal 10 menit = satu kejadian transfer.
pub const JENDELA_PASANGAN_DETIK: i64 = 600;

/// Whitelist package → label app (spec §4).
pub const PACKAGE: &[(&str, &str)] = &[
    ("com.bcadigital.blu", "blu"),
    ("com.jago.digitalBanking", "Jago"),
    ("com.gojek.gopay", "GoPay"),
    ("com.gojek.app", "Gojek"),
];

pub const STATUS: &[&str] = &["menunggu", "dicatat", "diabaikan"];

pub fn app_dari_package(package: &str) -> Option<&'static str> {
    PACKAGE.iter().find(|(p, _)| *p == package).map(|(_, a)| *a)
}

// ── parser generik (M4b) ───────────────────────────────────────────────────

/// Kata arah uang masuk (ID/EN), dicek case-insensitive di judul + teks.
pub const KATA_MASUK: &[&str] = &[
    "diterima", "menerima", "masuk", "kredit", "kreditkan", "dikreditkan", "bertambah",
    "credit", "credited", "received", "receive", "incoming", "topup",
];

/// Kata arah uang keluar (ID/EN).
/// Catatan: "mengirim" sengaja TIDAK ada di sini — arahnya tergantung pelaku
/// ("X mengirim" dari orang lain = masuk, "kamu mengirim" = keluar), diatur
/// di `FRASA` + `arah_dari`.
pub const KATA_KELUAR: &[&str] = &[
    "bayar", "pembayaran", "membayar", "dikirim", "kirim", "keluar", "debit",
    "didebet", "terdebet", "penarikan", "tarik", "paid", "payment", "sent", "send",
    "withdrawal", "outgoing",
];

/// Aturan frasa spesifik (multi-kata BERSAMBUNG), dicek BERURUTAN sebelum
/// aturan lain: entri pertama yang cocok menang. Frasa spesifik selalu menang
/// atas kata tunggal di `KATA_MASUK`/`KATA_KELUAR`; urutan di sini = prioritas.
pub const FRASA: &[(&str, &str)] = &[
    // Pelaku orang kedua (kamu/anda) atau EN "you sent" = uang keluar.
    ("kamu mengirim", "keluar"),
    ("anda mengirim", "keluar"),
    ("kau mengirim", "keluar"),
    ("you sent", "keluar"),
    ("you've sent", "keluar"),
    // "Transfer masuk/diterima" = masuk; harus dicek sebelum aturan "transfer … ke".
    ("transfer masuk", "masuk"),
    ("transfer diterima", "masuk"),
];

/// Kata pelaku orang kedua sebelum "mengirim" → uang keluar.
const PELAKU_KEDUA: &[&str] = &["kamu", "anda", "kau", "you"];

/// Kata penanda promosi/marketing (bukan mutasi). Notifikasi yang memuat salah
/// satunya ditolak bila tidak ada nominal terbaca DAN tidak ada kata mutasi.
pub const PROMOSI: &[&str] = &[
    "promo", "diskon", "cashback", "voucher", "vouucher", "b1g1", "bonus", "penawaran",
    "bluextracash",
];

/// Hasil parse generik. Field yang tidak terbaca = `None` (usulan tetap disimpan
/// dengan `teks_mentah` utuh supaya Sir bisa mengoreksi di dialog Catat).
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct ParseNotif {
    /// "masuk" | "keluar" | None bila tidak ada kata arah yang jelas.
    pub arah: Option<String>,
    pub nominal: Option<i64>,
}

/// Ambil nominal dari teks: `Rp126.000`, `Rp 1.037`, `IDR 45,000`, `rp.5.000`.
///
/// Aturan pemisah (kebiasaan notifikasi Indonesia):
/// - titik + tepat 3 digit sesudahnya = pemisah ribuan → dibuang;
/// - koma = desimal sen bila diikuti tepat 2 digit di akhir angka → dibuang (`45.000,00`);
/// - selain itu titik/koma = desimal → angka dibulatkan ke bawah.
///
/// Bila ada kata "sisa" (saldo setelah transaksi), angka sesudahnya bukan nominal
/// transaksi: yang dipakai angka TERAKHIR sebelum "sisa". Tanpa "sisa": angka
/// pertama (R5: beberapa nominal → ambil pertama, dikoreksi di dialog Catat).
pub fn nominal_dari(teks: &str) -> Option<i64> {
    let (angka, i_sisa) = kumpulkan_nominal(teks);
    match i_sisa {
        Some(p) => angka.iter().take_while(|(pos, _)| *pos < p).last().map(|(_, n)| *n),
        None => angka.first().map(|(_, n)| *n),
    }
}

/// Semua angka berawalan Rp/IDR: (posisi byte, nilai), + posisi kata "sisa".
fn kumpulkan_nominal(teks: &str) -> (Vec<(usize, i64)>, Option<usize>) {
    let kecil = huruf_kecil(teks);
    let b = kecil.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < b.len() {
        // Cari awalan rp / idr (batas kata: bukan huruf sebelumnya).
        let awal_rp = b[i..].starts_with(b"rp") && (i == 0 || !b[i - 1].is_ascii_alphabetic());
        let awal_idr = b[i..].starts_with(b"idr") && (i == 0 || !b[i - 1].is_ascii_alphabetic());
        if !awal_rp && !awal_idr {
            i += 1;
            continue;
        }
        let mut j = i + if awal_idr { 3 } else { 2 };
        // "rp." / "rp " / "idr " → lewati titik dan spasi.
        while j < b.len() && (b[j] == b'.' || b[j] == b' ') {
            j += 1;
        }
        let mulai = j;
        while j < b.len() && (b[j].is_ascii_digit() || b[j] == b'.' || b[j] == b',') {
            j += 1;
        }
        // Buang pemisah di ujung (mis. "Rp5.000." di akhir kalimat).
        let mut akhir = j;
        while akhir > mulai && !b[akhir - 1].is_ascii_digit() {
            akhir -= 1;
        }
        if akhir > mulai {
            if let Some(n) = nilai_angka(&kecil[mulai..akhir]) {
                out.push((i, n));
            }
        }
        i = j.max(i + 1);
    }
    (out, kecil.find("sisa"))
}

/// Normalisasi "126.000" / "1.037" / "45.000,00" / "328.000" → integer rupiah.
pub fn nilai_angka(s: &str) -> Option<i64> {
    let s = s.trim();
    if s.is_empty() || !s.bytes().any(|c| c.is_ascii_digit()) {
        return None;
    }
    // Koma diikuti tepat 2 digit di akhir = sen → buang.
    let s = match s.rsplit_once(',') {
        Some((depan, belakang)) if belakang.len() == 2 && belakang.bytes().all(|c| c.is_ascii_digit()) => depan,
        _ => s,
    };
    let mut out = String::with_capacity(s.len());
    let t: Vec<char> = s.chars().collect();
    for (i, c) in t.iter().enumerate() {
        match c {
            '0'..='9' => out.push(*c),
            '.' | ',' => {
                // Titik/koma = pemisah ribuan hanya bila diikuti tepat 3 digit
                // (satu grup), mis. 2.303.400; selain itu desimal → berhenti.
                let grup = t[i + 1..].iter().take_while(|x| x.is_ascii_digit()).count();
                if grup == 3 {
                    continue;
                }
                break;
            }
            _ => break,
        }
    }
    let n: i64 = out.parse().ok()?;
    (n > 0).then_some(n)
}

fn huruf_kecil(s: &str) -> String {
    s.to_lowercase()
}

/// Kata penanda promosi pertama yang cocok (batas kata; "promo" tidak cocok di
/// tengah "promosi"… justru sebaliknya: "promosi" memuat kata "promo" di awal,
/// jadi cocok juga), case-insensitive. `None` = bukan promosi.
pub fn promosi_dari(judul: &str, teks: &str) -> Option<&'static str> {
    let gabung = huruf_kecil(&format!("{judul} {teks}"));
    let kata: Vec<&str> = gabung
        .split(|c: char| !c.is_alphanumeric() && c != '_')
        .filter(|k| !k.is_empty())
        .collect();
    PROMOSI
        .iter()
        .copied()
        .find(|p| kata.iter().any(|k| k.starts_with(p)))
}

/// Kata mutasi (masuk/keluar) pertama yang cocok, termasuk "mengirim"/"transfer"
/// yang arahnya diatur `arah_dari`. `None` = tidak ada jejak mutasi.
pub fn kata_mutasi_dari(judul: &str, teks: &str) -> Option<&'static str> {
    let gabung = huruf_kecil(&format!("{judul} {teks}"));
    let kata: Vec<&str> = gabung
        .split(|c: char| !c.is_alphanumeric() && c != '_')
        .filter(|k| !k.is_empty())
        .collect();
    KATA_MASUK
        .iter()
        .chain(KATA_KELUAR)
        .copied()
        .find(|d| kata.contains(d))
        .or_else(|| {
            // "mengirim" dan "transfer" mengatur arah lewat `arah_dari`, bukan daftar kata.
            ["mengirim", "transfer"].into_iter().find(|k| kata.contains(k))
        })
}

/// Kata arah, urutan prioritas eksplisit:
/// 1. `FRASA` (multi-kata bersambung, urut = prioritas): entri pertama menang.
/// 2. "mengirim": pelaku orang kedua (kamu/anda/you) → keluar, selain itu
///    (orang lain mengirim ke kita) → masuk.
/// 3. "transfer" diikuti "ke" (boleh ada nominal di antaranya) → keluar.
/// 4. Hitung kata tunggal `KATA_MASUK` vs `KATA_KELUAR`; skor tertinggi menang,
///    seri/kosong → None (jangan menebak).
pub fn arah_dari(judul: &str, teks: &str) -> Option<String> {
    let gabung = huruf_kecil(&format!("{judul} {teks}"))
        .replace("top up", "topup")
        .replace("top-up", "topup");
    let kata: Vec<&str> = gabung
        .split(|c: char| !c.is_alphanumeric() && c != '_')
        .filter(|k| !k.is_empty())
        .collect();
    // 1. Frasa spesifik: cari sebagai deretan kata utuh, urut = prioritas.
    for (frasa, arah) in FRASA {
        let pola: Vec<&str> = frasa.split_whitespace().collect();
        if !pola.is_empty() && kata.windows(pola.len()).any(|w| w == pola.as_slice()) {
            return Some((*arah).to_string());
        }
    }
    // 2. "mengirim": pelaku orang kedua = keluar, selain itu (tanpa pelaku) = masuk.
    if let Some(i) = kata.iter().position(|k| *k == "mengirim") {
        let orang_kedua = i > 0 && PELAKU_KEDUA.contains(&kata[i - 1]);
        return Some(if orang_kedua { "keluar" } else { "masuk" }.into());
    }
    // 3. "transfer" lalu "ke" sesudahnya (nominal boleh di antaranya) → keluar.
    if let Some(i) = kata.iter().position(|k| *k == "transfer") {
        if kata[i + 1..].contains(&"ke") {
            return Some("keluar".into());
        }
    }
    // 4. Hitung kata tunggal.
    let hitung = |daftar: &[&str]| kata.iter().filter(|k| daftar.contains(k)).count();
    match hitung(KATA_MASUK).cmp(&hitung(KATA_KELUAR)) {
        std::cmp::Ordering::Greater => Some("masuk".into()),
        std::cmp::Ordering::Less => Some("keluar".into()),
        std::cmp::Ordering::Equal => None,
    }
}

/// Parser generik: arah + nominal dari judul + teks notifikasi.
pub fn parse_notif(judul: &str, teks: &str) -> ParseNotif {
    let gabung = if judul.trim().is_empty() { teks.to_string() } else { format!("{judul}\n{teks}") };
    ParseNotif { arah: arah_dari(judul, teks), nominal: nominal_dari(&gabung) }
}

/// Masukan usulan. `teks` = teks notifikasi apa adanya; `judul` boleh kosong.
#[derive(Debug, Clone, Default)]
pub struct InputNotif {
    pub package: String,
    pub judul: Option<String>,
    pub teks: String,
    pub waktu_notif: String,
    pub tanggal_usulan: String,
    pub arah: Option<String>,
    pub nominal: Option<i64>,
    pub akun_id: Option<i64>,
    pub kategori: Option<String>,
    pub merchant: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct HasilTerima {
    pub duplikat: bool,
    pub id: i64,
    pub usulan: NotifUsulan,
}

/// Hash dedupe: sha256(package ␟ judul ␟ teks ␟ bucket 10 menit epoch) (spec §3).
pub fn hash(package: &str, judul: &str, teks: &str, waktu_epoch: i64) -> String {
    let mut h = Sha256::new();
    for bagian in [package, judul, teks] {
        h.update(bagian.as_bytes());
        h.update([0x1f]);
    }
    h.update(waktu_epoch.div_euclid(JENDELA_DETIK).to_string().as_bytes());
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

const KOLOM: &str = "id, package, app, judul, teks, teks_mentah, waktu_notif, tanggal_usulan, \
                     arah, nominal, akun_id, kategori, merchant, status, transaksi_id, pasangan_id, \
                     hash, created_at, decided_at";

fn dari_baris(r: &rusqlite::Row<'_>) -> rusqlite::Result<NotifUsulan> {
    Ok(NotifUsulan {
        id: r.get(0)?,
        package: r.get(1)?,
        app: r.get(2)?,
        judul: r.get(3)?,
        teks: r.get(4)?,
        teks_mentah: r.get(5)?,
        waktu_notif: r.get(6)?,
        tanggal_usulan: r.get(7)?,
        arah: r.get(8)?,
        nominal: r.get(9)?,
        akun_id: r.get(10)?,
        kategori: r.get(11)?,
        merchant: r.get(12)?,
        status: r.get(13)?,
        transaksi_id: r.get(14)?,
        pasangan_id: r.get(15)?,
        hash: r.get(16)?,
        created_at: r.get(17)?,
        decided_at: r.get(18)?,
    })
}

pub fn ambil(conn: &Connection, id: i64) -> Result<NotifUsulan> {
    conn.query_row(&format!("SELECT {KOLOM} FROM notif_usulan WHERE id = ?1"), [id], dari_baris)
        .optional()?
        .ok_or_else(|| Error::not_found(format!("Usulan notifikasi {id} tidak ditemukan")))
}

/// Cari baris dengan isi sama (package+judul+teks) dalam ±JENDELA_DETIK dari `epoch`.
/// Dua arah karena `waktu_notif` berasal dari jam HP yang bisa tidak monoton.
fn cari_duplikat(
    conn: &Connection,
    package: &str,
    judul: &str,
    teks: &str,
    epoch: i64,
) -> Result<Option<i64>> {
    let bawah = db::format_epoch_utc(epoch - JENDELA_DETIK);
    let atas = db::format_epoch_utc(epoch + JENDELA_DETIK);
    Ok(conn
        .query_row(
            "SELECT id FROM notif_usulan
              WHERE package = ?1 AND judul = ?2 AND teks = ?3
                AND waktu_notif BETWEEN ?4 AND ?5
              ORDER BY id LIMIT 1",
            params![package, judul, teks, bawah, atas],
            |r| r.get(0),
        )
        .optional()?)
}

/// Simpan usulan notifikasi; duplikat (hash / isi sama dalam jendela) → 0 baris baru.
pub fn terima(conn: &Connection, input: &InputNotif) -> Result<HasilTerima> {
    let app = app_dari_package(&input.package)
        .ok_or_else(|| Error::invalid(format!("Package {} tidak dikenal", input.package)))?;
    let judul = input.judul.as_deref().unwrap_or("").trim().to_string();
    let teks = input.teks.trim().to_string();
    if teks.is_empty() {
        return Err(Error::invalid("Teks notifikasi kosong"));
    }
    let tanggal_usulan = validate::parse_tanggal(&input.tanggal_usulan)?;
    let epoch = db::parse_iso_utc(&input.waktu_notif)
        .ok_or_else(|| Error::invalid("waktu_notif harus UTC ISO-8601 YYYY-MM-DDTHH:MM:SSZ"))?;
    // Parser generik mengisi yang tidak dikirim pemanggil (NotifListener hanya
    // mengirim teks mentah). Nilai eksplisit dari pemanggil selalu menang; hasil
    // parser yang tidak lolos validasi dibuang (usulan tetap disimpan, R1).
    let parse = parse_notif(&judul, &teks);
    let arah = match input.arah.as_deref() {
        Some(a) => Some(validate::parse_jenis(a)?),
        None => parse.arah.as_deref().and_then(|a| validate::parse_jenis(a).ok()),
    };
    let nominal = match input.nominal {
        Some(n) => Some(validate::parse_nominal(n)?),
        None => parse.nominal.and_then(|n| validate::parse_nominal(n).ok()),
    };
    // Promosi/marketing tanpa nominal terbaca dan tanpa kata mutasi = bukan
    // transaksi: tolak SEBELUM menyimpan (bukan disimpan lalu diabaikan).
    if nominal.is_none() && kata_mutasi_dari(&judul, &teks).is_none() {
        if let Some(penanda) = promosi_dari(&judul, &teks) {
            return Err(Error::invalid(format!(
                "Notifikasi promosi ({penanda}), bukan mutasi — tidak disimpan sebagai usulan"
            )));
        }
    }
    // Akun tebakan dari nama app (blu/Jago/GoPay = akun bawaan); tidak ada = NULL.
    let akun_id = match input.akun_id {
        Some(id) => {
            validate::pastikan_akun(conn, id)?;
            Some(id)
        }
        None => akun_untuk_app(conn, app)?,
    };
    // Kategori eksplisit dari pemanggil/dialog Catat selalu menang; bila kosong,
    // aturan auto-kategori (pola merchant) mengisi default-nya.
    let kategori = match input.kategori.as_deref().map(|k| k.trim().to_string()).filter(|k| !k.is_empty()) {
        Some(k) => Some(k),
        None => aturan::cocok(conn, &format!("{judul}\n{teks}"))?,
    };

    if let Some(id) = cari_duplikat(conn, &input.package, &judul, &teks, epoch)? {
        return Ok(HasilTerima { duplikat: true, id, usulan: ambil(conn, id)? });
    }

    let hash = hash(&input.package, &judul, &teks, epoch);
    let teks_mentah =
        if judul.is_empty() { teks.clone() } else { format!("{judul}\n{teks}") };
    let now = db::now_utc();
    let ins = conn.execute(
        "INSERT INTO notif_usulan
           (package, app, judul, teks, teks_mentah, waktu_notif, tanggal_usulan,
            arah, nominal, akun_id, kategori, merchant, status, hash, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'menunggu', ?13, ?14)",
        params![
            &input.package,
            app,
            &judul,
            &teks,
            &teks_mentah,
            &input.waktu_notif,
            &tanggal_usulan,
            arah,
            nominal,
            akun_id,
            kategori,
            &input.merchant,
            &hash,
            now
        ],
    );
    match ins {
        Ok(_) => {
            let id = conn.last_insert_rowid();
            // Rekonsiliasi transfer: usulan baru mungkin pasangan dari usulan
            // lain (nominal sama, arah berlawanan, akun beda, ≤ 10 menit).
            pasangkan_bila_cocok(conn, id, epoch, nominal, arah.as_deref(), akun_id)?;
            Ok(HasilTerima { duplikat: false, id, usulan: ambil(conn, id)? })
        }
        Err(e) if pelanggaran_unik(&e) => {
            // Balapan: baris dengan hash sama sudah masuk lebih dulu.
            let id: i64 =
                conn.query_row("SELECT id FROM notif_usulan WHERE hash = ?1", [&hash], |r| r.get(0))?;
            Ok(HasilTerima { duplikat: true, id, usulan: ambil(conn, id)? })
        }
        Err(e) => Err(e.into()),
    }
}

/// Aturan pasangan transfer (final): usulan baru dengan `nominal`, `arah`, dan
/// `akun_id` lengkap dipasangkan ke SATU usulan lain yang masih `menunggu`,
/// belum berpasangan, nominal SAMA, arah BERLAWANAN, akun BERBEDA, dan selisih
/// `waktu_notif` ≤ JENDELA_PASANGAN_DETIK. Kandidat terdekat waktunya menang
/// (seri → id terkecil). Dua usulan searah (dua masuk) tidak pernah dipasangkan.
fn pasangkan_bila_cocok(
    conn: &Connection,
    id: i64,
    epoch: i64,
    nominal: Option<i64>,
    arah: Option<&str>,
    akun_id: Option<i64>,
) -> Result<()> {
    let (Some(nominal), Some(arah), Some(akun)) = (nominal, arah, akun_id) else { return Ok(()) };
    let bawah = db::format_epoch_utc(epoch - JENDELA_PASANGAN_DETIK);
    let atas = db::format_epoch_utc(epoch + JENDELA_PASANGAN_DETIK);
    let mut stmt = conn.prepare(
        "SELECT id, waktu_notif FROM notif_usulan
          WHERE status = 'menunggu' AND pasangan_id IS NULL AND id <> ?1
            AND nominal = ?2 AND arah IS NOT NULL AND arah <> ?3
            AND akun_id IS NOT NULL AND akun_id <> ?4
            AND waktu_notif BETWEEN ?5 AND ?6",
    )?;
    let kandidat = stmt
        .query_map(params![id, nominal, arah, akun, bawah, atas], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let Some((pasangan, _)) = kandidat
        .into_iter()
        .filter_map(|(pid, waktu)| db::parse_iso_utc(&waktu).map(|e| (pid, (e - epoch).unsigned_abs())))
        .min_by_key(|(pid, jarak)| (*jarak, *pid))
    else {
        return Ok(());
    };
    conn.execute(
        "UPDATE notif_usulan SET pasangan_id = CASE WHEN id = ?1 THEN ?2 ELSE ?1 END
          WHERE id IN (?1, ?2)",
        params![pasangan, id],
    )?;
    Ok(())
}

/// Lepas pasangan (tombol "Catat terpisah"): kedua baris kembali tunggal.
/// Idempoten: tanpa pasangan = tidak ada yang berubah.
pub fn lepas(conn: &Connection, id: i64) -> Result<()> {
    conn.execute(
        "UPDATE notif_usulan SET pasangan_id = NULL WHERE id = ?1 OR pasangan_id = ?1",
        [id],
    )?;
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct HasilTransfer {
    /// Transaksi keluar di akun sumber.
    pub keluar: Transaksi,
    /// Transaksi masuk di akun tujuan.
    pub masuk: Transaksi,
}

/// Catat sepasang usulan transfer jadi 2 transaksi berpasangan: keluar di akun
/// sumber, masuk di akun tujuan, kategori 'Transfer'. Atomik (2 insert + 2 update
/// usulan dalam satu transaksi DB). Total aset netral: −nominal di sumber
/// +nominal di tujuan = 0.
pub fn catat_transfer(conn: &Connection, id: i64) -> Result<HasilTransfer> {
    let u = ambil(conn, id)?;
    let pid = u
        .pasangan_id
        .ok_or_else(|| Error::invalid("Usulan ini bukan bagian dari pasangan transfer"))?;
    let p = ambil(conn, pid)?;
    for x in [&u, &p] {
        if x.status != "menunggu" {
            return Err(Error::new(
                DUPLICATE,
                format!("Usulan notifikasi {} sudah diputuskan ({})", x.id, x.status),
            ));
        }
    }
    let (keluar, masuk) =
        if u.arah.as_deref() == Some("keluar") { (&u, &p) } else { (&p, &u) };
    let nominal = keluar
        .nominal
        .filter(|n| Some(*n) == masuk.nominal)
        .ok_or_else(|| Error::invalid("Nominal kedua usulan transfer harus ada dan sama"))?;
    validate::parse_nominal(nominal)?;
    let akun_keluar = keluar
        .akun_id
        .ok_or_else(|| Error::invalid("Akun sumber transfer belum diisi"))?;
    let akun_masuk = masuk.akun_id.ok_or_else(|| Error::invalid("Akun tujuan transfer belum diisi"))?;
    if akun_keluar == akun_masuk {
        return Err(Error::invalid("Akun sumber dan tujuan transfer harus berbeda"));
    }
    validate::pastikan_akun(conn, akun_keluar)?;
    validate::pastikan_akun(conn, akun_masuk)?;

    let now = db::now_utc();
    let tx = conn.unchecked_transaction()?;
    let mut ids = Vec::with_capacity(2);
    for (usul, arah, akun) in [(keluar, "keluar", akun_keluar), (masuk, "masuk", akun_masuk)] {
        tx.execute(
            "INSERT INTO transaksi (jenis, nominal, kategori, akun_id, tanggal, catatan, sumber, created_at, updated_at)
             VALUES (?1, ?2, 'Transfer', ?3, ?4, ?5, 'notif', ?6, ?6)",
            params![arah, nominal, akun, usul.tanggal_usulan, usul.teks_mentah, now],
        )?;
        let tid = tx.last_insert_rowid();
        tx.execute(
            "UPDATE notif_usulan SET status = 'dicatat', transaksi_id = ?1, decided_at = ?2
              WHERE id = ?3",
            params![tid, now, usul.id],
        )?;
        ids.push(tid);
    }
    tx.commit()?;
    Ok(HasilTransfer { keluar: transaksi::ambil(conn, ids[0])?, masuk: transaksi::ambil(conn, ids[1])? })
}

fn pelanggaran_unik(e: &rusqlite::Error) -> bool {
    // UNIQUE di hash → extended code SQLITE_CONSTRAINT_UNIQUE (2067).
    matches!(e, rusqlite::Error::SqliteFailure(f, _)
        if f.extended_code.get() == 2067)
}

/// Akun bawaan yang namanya sama dengan label app (blu/Jago/GoPay), bila ada.
/// Gojek tidak punya akun bawaan → None. Tidak pernah gagal: akun tidak dikenal = NULL.
fn akun_untuk_app(conn: &Connection, app: &str) -> Result<Option<i64>> {
    Ok(conn
        .query_row("SELECT id FROM akun WHERE nama = ?1 AND aktif = 1", [app], |r| r.get(0))
        .optional()?)
}

/// Daftar usulan, urut `waktu_notif DESC, id DESC`, filter status (None = semua).
pub fn list(conn: &Connection, status: Option<&str>) -> Result<Vec<NotifUsulan>> {
    if let Some(s) = status {
        if !STATUS.contains(&s) {
            return Err(Error::invalid("Status harus menunggu, dicatat, atau diabaikan"));
        }
    }
    let sql = match status {
        Some(_) => format!(
            "SELECT {KOLOM} FROM notif_usulan WHERE status = ?1 ORDER BY waktu_notif DESC, id DESC"
        ),
        None => format!("SELECT {KOLOM} FROM notif_usulan ORDER BY waktu_notif DESC, id DESC"),
    };
    let mut stmt = conn.prepare(&sql)?;
    let hasil = match status {
        Some(s) => stmt.query_map([s], dari_baris)?.collect::<rusqlite::Result<Vec<_>>>()?,
        None => stmt.query_map([], dari_baris)?.collect::<rusqlite::Result<Vec<_>>>()?,
    };
    Ok(hasil)
}

/// Tandai usulan `diabaikan` (hanya dari status `menunggu`).
pub fn abaikan(conn: &Connection, id: i64) -> Result<()> {
    let n = conn.execute(
        "UPDATE notif_usulan SET status = 'diabaikan', decided_at = ?1
          WHERE id = ?2 AND status = 'menunggu'",
        params![db::now_utc(), id],
    )?;
    if n == 0 {
        return Err(Error::not_found(format!(
            "Usulan notifikasi {id} tidak ada atau sudah diputuskan"
        )));
    }
    Ok(())
}
