//! Dispatcher bridge JSON (architecture §4): 42 method → amplop `{ok,data}|{ok,error}`.
//!
//! Fungsi `call` murni Rust (tanpa Android) supaya bisa diuji di host; entry JNI di
//! `lib.rs` hanya mengambil koneksi global lalu memanggil ini.

use rusqlite::Connection;
use serde_json::{json, Value};

use crate::error::{ok_envelope, Error, Result, UNKNOWN_METHOD};
use crate::{akun, anggaran, aturan, backup, berulang, csv, emas, harga, laporan, notif, ringkasan, simpanan, target, transaksi, utang};

/// Nama method kontrak (daftar tertutup). `emasHapus` ditambahkan bersama
/// kemampuan edit/hapus kepemilikan emas; `backup*` untuk backup lokal + restore.
pub const METHODS: &[&str] = &[
    "ringkasan",
    "akunList",
    "transaksiList",
    "transaksiSimpan",
    "transaksiHapus",
    "emasList",
    "emasSimpan",
    "emasHapus",
    "hargaEmas",
    "notif",
    "exportCsv",
    "simpananList",
    "simpananSimpan",
    "simpananHapus",
    "simpananBunga",
    "backupBuat",
    "backupDaftar",
    "backupPulihkan",
    "backupHapus",
    "anggaranList",
    "anggaranSimpan",
    "anggaranHapus",
    "statusAnggaran",
    "laporanBulan",
    "laporanCsv",
    "aturanList",
    "aturanSimpan",
    "aturanHapus",
    "berulangList",
    "berulangSimpan",
    "berulangHapus",
    "berulangJatuhTempo",
    "berulangCatat",
    "utangList",
    "utangSimpan",
    "utangHapus",
    "utangLunasi",
    "targetList",
    "targetSimpan",
    "targetHapus",
    "targetSetor",
    "targetSetorHapus",
];

/// Jalankan satu panggilan bridge; selalu mengembalikan amplop JSON valid.
/// `&mut` karena restore menukar isi koneksi.
pub fn call(conn: &mut Connection, method: &str, payload: &str) -> String {
    match route(conn, method, payload) {
        Ok(data) => ok_envelope(data),
        Err(e) => e.envelope(),
    }
}

fn payload_json(payload: &str) -> Result<Value> {
    if payload.trim().is_empty() {
        return Ok(json!({}));
    }
    let v: Value = serde_json::from_str(payload)
        .map_err(|e| Error::invalid(format!("Payload bukan JSON valid: {e}")))?;
    if !v.is_object() {
        return Err(Error::invalid("Payload harus objek JSON"));
    }
    Ok(v)
}

// ── pembaca field payload ───────────────────────────────────────────────────

fn teks_opsional(v: &Value, k: &str) -> Result<Option<String>> {
    match v.get(k) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => Ok(Some(s.clone())),
        Some(_) => Err(Error::invalid(format!("Field {k} harus teks"))),
    }
}

fn teks_wajib(v: &Value, k: &str) -> Result<String> {
    teks_opsional(v, k)?.ok_or_else(|| Error::invalid(format!("Field {k} wajib diisi")))
}

fn int_opsional(v: &Value, k: &str) -> Result<Option<i64>> {
    match v.get(k) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Number(n)) => n
            .as_i64()
            .map(Some)
            .ok_or_else(|| Error::invalid(format!("Field {k} harus bilangan bulat"))),
        Some(_) => Err(Error::invalid(format!("Field {k} harus bilangan bulat"))),
    }
}

/// Nominal rupiah: terima JSON number atau teks ("5050000", "5.050.000,50", "Rp5.050.000")
/// → integer rupiah (half up). Dipakai transaksiSimpan, emasSimpan, dan notif.
fn nominal_opsional(v: &Value, k: &str) -> Result<Option<i64>> {
    crate::validate::nominal_payload(v.get(k).unwrap_or(&Value::Null))
        .map_err(|e| Error::invalid(format!("Field {k}: {}", e.message)))
}

fn int_wajib(v: &Value, k: &str) -> Result<i64> {
    int_opsional(v, k)?.ok_or_else(|| Error::invalid(format!("Field {k} wajib diisi")))
}

fn bool_opsional(v: &Value, k: &str) -> bool {
    v.get(k).and_then(Value::as_bool).unwrap_or(false)
}

// ── router ────────────────────────────────────────────────────────────────

fn route(conn: &mut Connection, method: &str, payload: &str) -> Result<Value> {
    let p = payload_json(payload)?;
    match method {
        "ringkasan" => {
            let bulan = teks_wajib(&p, "bulan")?;
            // Tanggal lokal dari UI menentukan bunga berjalan; UTC bila tidak dikirim.
            let tanggal = teks_opsional(&p, "tanggal")?;
            Ok(serde_json::to_value(ringkasan::hitung(conn, &bulan, tanggal.as_deref())?).map_err(json_err)?)
        }
        "akunList" => Ok(serde_json::to_value(akun::list(conn)?).map_err(json_err)?),
        "transaksiList" => {
            let filter = transaksi::Filter {
                bulan: teks_opsional(&p, "bulan")?,
                akun_id: int_opsional(&p, "akun_id")?,
            };
            Ok(serde_json::to_value(transaksi::list(conn, &filter)?).map_err(json_err)?)
        }
        "transaksiSimpan" => {
            let usul_id = int_opsional(&p, "usul_id")?;
            let sumber = teks_opsional(&p, "sumber")?
                .or_else(|| usul_id.map(|_| "notif".to_string()));
            let input = transaksi::InputTransaksi {
                id: int_opsional(&p, "id")?,
                jenis: teks_wajib(&p, "jenis")?,
                nominal: nominal_opsional(&p, "nominal")?
                    .ok_or_else(|| Error::invalid("Field nominal wajib diisi"))?,
                kategori: teks_wajib(&p, "kategori")?,
                akun_id: int_wajib(&p, "akun_id")?,
                tanggal: teks_wajib(&p, "tanggal")?,
                catatan: teks_opsional(&p, "catatan")?,
                sumber,
                usul_id,
            };
            Ok(serde_json::to_value(transaksi::simpan(conn, &input)?).map_err(json_err)?)
        }
        "transaksiHapus" => {
            let id = int_wajib(&p, "id")?;
            Ok(json!({ "id": transaksi::hapus(conn, id)? }))
        }
        "emasList" => {
            let h = ringkasan::harga_terakhir(conn)?;
            let tabel = h.as_ref().map(ringkasan::tabel_buyback).unwrap_or_default();
            let items: Vec<Value> = emas::list(conn)?
                .into_iter()
                .map(|e| {
                    let (komponen, pro_rata) = emas::dekomposisi(e.gram_mg, &tabel);
                    let nilai = emas::nilai_komponen(&komponen);
                    json!({
                        "id": e.id,
                        "gram_mg": e.gram_mg,
                        "harga_per_gram": e.harga_per_gram,
                        "modal_total": e.modal_total,
                        "tanggal_beli": e.tanggal_beli,
                        "catatan": e.catatan,
                        "nilai_sekarang": nilai,
                        "selisih": nilai - e.modal_total,
                        "pro_rata": pro_rata,
                        "komponen": komponen,
                    })
                })
                .collect();
            let total = ringkasan::ringkasan_emas(conn, &tabel)?;
            Ok(json!({ "harga": h, "items": items, "total": total }))
        }
        "emasSimpan" => {
            let input = emas::InputEmas {
                id: int_opsional(&p, "id")?,
                gram: teks_wajib(&p, "gram")?,
                mode: teks_wajib(&p, "mode")?,
                harga: nominal_opsional(&p, "harga")?
                    .ok_or_else(|| Error::invalid("Field harga wajib diisi"))?,
                tanggal_beli: teks_wajib(&p, "tanggal_beli")?,
                catatan: teks_opsional(&p, "catatan")?,
            };
            Ok(serde_json::to_value(emas::simpan(conn, &input)?).map_err(json_err)?)
        }
        "emasHapus" => {
            let id = int_wajib(&p, "id")?;
            Ok(json!({ "id": emas::hapus(conn, id)? }))
        }
        "hargaEmas" => {
            let paksa = bool_opsional(&p, "paksa");
            Ok(serde_json::to_value(harga::ambil(conn, paksa)?).map_err(json_err)?)
        }
        "notif" => route_notif(conn, &p),
        "simpananList" => {
            let hari = simpanan::hari_ini(teks_opsional(&p, "tanggal")?.as_deref())?;
            Ok(json!({
                "hari_ini": hari,
                "items": simpanan::list_tampil(conn, &hari)?,
                "ringkasan": simpanan::ringkas(conn, &hari)?,
            }))
        }
        "simpananSimpan" => {
            let input = simpanan::InputSimpanan {
                id: int_opsional(&p, "id")?,
                nama: teks_wajib(&p, "nama")?,
                jenis: teks_wajib(&p, "jenis")?,
                akun_id: int_wajib(&p, "akun_id")?,
                pokok: nominal_opsional(&p, "pokok")?
                    .ok_or_else(|| Error::invalid("Field pokok wajib diisi"))?,
                bunga: teks_wajib(&p, "bunga")?,
                tanggal_mulai: teks_wajib(&p, "tanggal_mulai")?,
                tenor_bulan: int_opsional(&p, "tenor_bulan")?,
                jatuh_tempo: teks_opsional(&p, "jatuh_tempo")?,
                catatan: teks_opsional(&p, "catatan")?,
            };
            Ok(serde_json::to_value(simpanan::simpan(conn, &input)?).map_err(json_err)?)
        }
        "simpananHapus" => {
            let id = int_wajib(&p, "id")?;
            Ok(json!({ "id": simpanan::hapus(conn, id)? }))
        }
        "simpananBunga" => {
            let id = int_wajib(&p, "id")?;
            let hari = simpanan::hari_ini(teks_opsional(&p, "tanggal")?.as_deref())?;
            Ok(serde_json::to_value(simpanan::bunga_simpanan(conn, id, &hari)?).map_err(json_err)?)
        }
        "exportCsv" => {
            let dest = teks_wajib(&p, "dest")?;
            Ok(serde_json::to_value(csv::export_csv(conn, &dest)?).map_err(json_err)?)
        }
        "backupBuat" => {
            let dir = teks_wajib(&p, "dir")?;
            let nama = teks_opsional(&p, "nama")?;
            let sekarang = int_opsional(&p, "sekarang")?.unwrap_or_else(crate::db::now_epoch);
            Ok(serde_json::to_value(backup::buat(conn, &dir, nama.as_deref(), sekarang)?).map_err(json_err)?)
        }
        "backupDaftar" => {
            let dir = teks_wajib(&p, "dir")?;
            Ok(serde_json::to_value(backup::daftar(&dir)?).map_err(json_err)?)
        }
        "backupPulihkan" => {
            let dir = teks_wajib(&p, "dir")?;
            let nama = teks_wajib(&p, "nama")?;
            let sekarang = int_opsional(&p, "sekarang")?.unwrap_or_else(crate::db::now_epoch);
            Ok(serde_json::to_value(backup::pulihkan(conn, &dir, &nama, sekarang)?).map_err(json_err)?)
        }
        "backupHapus" => {
            let dir = teks_wajib(&p, "dir")?;
            let nama = teks_wajib(&p, "nama")?;
            Ok(serde_json::to_value(backup::hapus(&dir, &nama)?).map_err(json_err)?)
        }
        "anggaranList" => Ok(serde_json::to_value(anggaran::list(conn)?).map_err(json_err)?),
        "anggaranSimpan" => {
            let input = anggaran::InputAnggaran {
                id: int_opsional(&p, "id")?,
                kategori: teks_wajib(&p, "kategori")?,
                batas: nominal_opsional(&p, "batas")?
                    .ok_or_else(|| Error::invalid("Field batas wajib diisi"))?,
                bulan: teks_opsional(&p, "bulan")?,
            };
            Ok(serde_json::to_value(anggaran::simpan(conn, &input)?).map_err(json_err)?)
        }
        "anggaranHapus" => {
            let id = int_wajib(&p, "id")?;
            Ok(json!({ "id": anggaran::hapus(conn, id)? }))
        }
        "statusAnggaran" => {
            let bulan = teks_wajib(&p, "bulan")?;
            Ok(serde_json::to_value(anggaran::status(conn, &bulan)?).map_err(json_err)?)
        }
        "laporanBulan" => {
            let bulan = teks_wajib(&p, "bulan")?;
            Ok(serde_json::to_value(laporan::hitung(conn, &bulan)?).map_err(json_err)?)
        }
        "laporanCsv" => {
            let bulan = teks_wajib(&p, "bulan")?;
            let dest = teks_wajib(&p, "dest")?;
            Ok(serde_json::to_value(laporan::export_csv(conn, &bulan, &dest)?).map_err(json_err)?)
        }
        "aturanList" => Ok(serde_json::to_value(aturan::list(conn)?).map_err(json_err)?),
        "aturanSimpan" => {
            let input = aturan::InputAturan {
                id: int_opsional(&p, "id")?,
                pola: teks_wajib(&p, "pola")?,
                kategori: teks_wajib(&p, "kategori")?,
                prioritas: int_opsional(&p, "prioritas")?.unwrap_or(0),
                aktif: p.get("aktif").and_then(Value::as_bool).unwrap_or(true),
            };
            Ok(serde_json::to_value(aturan::simpan(conn, &input)?).map_err(json_err)?)
        }
        "aturanHapus" => {
            let id = int_wajib(&p, "id")?;
            Ok(json!({ "id": aturan::hapus(conn, id)? }))
        }
        "berulangList" => {
            let hari = simpanan::hari_ini(teks_opsional(&p, "tanggal")?.as_deref())?;
            Ok(json!({ "hari_ini": hari, "items": berulang::list_tampil(conn, &hari)? }))
        }
        "berulangSimpan" => {
            let input = berulang::InputBerulang {
                id: int_opsional(&p, "id")?,
                nama: teks_wajib(&p, "nama")?,
                nominal: nominal_opsional(&p, "nominal")?
                    .ok_or_else(|| Error::invalid("Field nominal wajib diisi"))?,
                arah: teks_wajib(&p, "arah")?,
                akun_id: int_wajib(&p, "akun_id")?,
                kategori: teks_wajib(&p, "kategori")?,
                jadwal: teks_wajib(&p, "jadwal")?,
                tanggal_berikutnya: teks_wajib(&p, "tanggal_berikutnya")?,
                aktif: p.get("aktif").and_then(Value::as_bool),
            };
            Ok(serde_json::to_value(berulang::simpan(conn, &input)?).map_err(json_err)?)
        }
        "berulangHapus" => {
            let id = int_wajib(&p, "id")?;
            Ok(json!({ "id": berulang::hapus(conn, id)? }))
        }
        "berulangJatuhTempo" => {
            let hari = simpanan::hari_ini(teks_opsional(&p, "tanggal")?.as_deref())?;
            Ok(serde_json::to_value(berulang::jatuh_tempo(conn, &hari, berulang::JENDELA_HARI)?)
                .map_err(json_err)?)
        }
        "berulangCatat" => {
            let id = int_wajib(&p, "id")?;
            let tanggal = teks_opsional(&p, "tanggal")?;
            Ok(serde_json::to_value(berulang::catat(conn, id, tanggal.as_deref())?).map_err(json_err)?)
        }
        "utangList" => {
            let hari = simpanan::hari_ini(teks_opsional(&p, "tanggal")?.as_deref())?;
            Ok(json!({
                "hari_ini": hari,
                "items": utang::list_tampil(conn, &hari)?,
                "ringkasan": utang::ringkas(conn, &hari)?,
            }))
        }
        "utangSimpan" => {
            let input = utang::InputUtang {
                id: int_opsional(&p, "id")?,
                nama_pihak: teks_wajib(&p, "nama_pihak")?,
                arah: teks_wajib(&p, "arah")?,
                nominal: nominal_opsional(&p, "nominal")?
                    .ok_or_else(|| Error::invalid("Field nominal wajib diisi"))?,
                tanggal: teks_wajib(&p, "tanggal")?,
                jatuh_tempo: teks_opsional(&p, "jatuh_tempo")?,
                catatan: teks_opsional(&p, "catatan")?,
            };
            Ok(serde_json::to_value(utang::simpan(conn, &input)?).map_err(json_err)?)
        }
        "utangHapus" => {
            let id = int_wajib(&p, "id")?;
            Ok(json!({ "id": utang::hapus(conn, id)? }))
        }
        "utangLunasi" => {
            let id = int_wajib(&p, "id")?;
            let lunas = p.get("lunas").and_then(Value::as_bool).unwrap_or(true);
            let tanggal = teks_opsional(&p, "tanggal")?;
            Ok(serde_json::to_value(utang::lunasi(conn, id, lunas, tanggal.as_deref())?).map_err(json_err)?)
        }
        "targetList" => {
            let hari = simpanan::hari_ini(teks_opsional(&p, "tanggal")?.as_deref())?;
            Ok(json!({ "hari_ini": hari, "items": target::list_tampil(conn, &hari)? }))
        }
        "targetSimpan" => {
            let input = target::InputTarget {
                id: int_opsional(&p, "id")?,
                nama: teks_wajib(&p, "nama")?,
                nominal_target: nominal_opsional(&p, "nominal_target")?
                    .ok_or_else(|| Error::invalid("Field nominal_target wajib diisi"))?,
                tanggal_target: teks_opsional(&p, "tanggal_target")?,
                simpanan_id: int_opsional(&p, "simpanan_id")?,
                aktif: p.get("aktif").and_then(Value::as_bool),
            };
            Ok(serde_json::to_value(target::simpan(conn, &input)?).map_err(json_err)?)
        }
        "targetHapus" => {
            let id = int_wajib(&p, "id")?;
            Ok(json!({ "id": target::hapus(conn, id)? }))
        }
        "targetSetor" => {
            let target_id = int_wajib(&p, "target_id")?;
            let nominal = nominal_opsional(&p, "nominal")?
                .ok_or_else(|| Error::invalid("Field nominal wajib diisi"))?;
            let tanggal = teks_opsional(&p, "tanggal")?;
            Ok(serde_json::to_value(target::simpan_setoran(conn, target_id, nominal, tanggal.as_deref())?)
                .map_err(json_err)?)
        }
        "targetSetorHapus" => {
            let id = int_wajib(&p, "id")?;
            Ok(json!({ "id": target::hapus_setoran(conn, id)? }))
        }
        lain => Err(Error::new(UNKNOWN_METHOD, format!("Method {lain} tidak dikenal"))),
    }
}

fn route_notif(conn: &Connection, p: &Value) -> Result<Value> {
    let aksi = teks_wajib(p, "aksi")?;
    match aksi.as_str() {
        "terima" => {
            let input = notif::InputNotif {
                package: teks_wajib(p, "package")?,
                judul: teks_opsional(p, "judul")?,
                teks: teks_wajib(p, "teks")?,
                waktu_notif: teks_wajib(p, "waktu_notif")?,
                tanggal_usulan: teks_wajib(p, "tanggal_usulan")?,
                arah: teks_opsional(p, "arah")?,
                nominal: nominal_opsional(p, "nominal")?,
                akun_id: int_opsional(p, "akun_id")?,
                kategori: teks_opsional(p, "kategori")?,
                merchant: teks_opsional(p, "merchant")?,
            };
            Ok(serde_json::to_value(notif::terima(conn, &input)?).map_err(json_err)?)
        }
        "list" => {
            let status = teks_opsional(p, "status")?;
            Ok(serde_json::to_value(notif::list(conn, status.as_deref())?).map_err(json_err)?)
        }
        "abaikan" => {
            let id = int_wajib(p, "id")?;
            notif::abaikan(conn, id)?;
            Ok(json!({ "id": id, "status": "diabaikan" }))
        }
        "lepas" => {
            let id = int_wajib(p, "id")?;
            notif::lepas(conn, id)?;
            Ok(json!({ "id": id, "pasangan_id": null }))
        }
        "transfer" => {
            let id = int_wajib(p, "id")?;
            Ok(serde_json::to_value(notif::catat_transfer(conn, id)?).map_err(json_err)?)
        }
        lain => Err(Error::invalid(format!(
            "Aksi notif tidak dikenal: {lain} (terima/list/abaikan/lepas/transfer)"
        ))),
    }
}

fn json_err(e: serde_json::Error) -> Error {
    Error::db(format!("Gagal serialisasi JSON: {e}"))
}

/// Method ada di daftar tertutup kontrak?
pub fn method_dikenal(m: &str) -> bool {
    METHODS.contains(&m)
}
