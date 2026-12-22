//! keuangan_core — inti aplikasi Keuangan (Rust, dipakai lewat JNI dari Android).
//!
//! Entry JNI di `lib.rs`; logika per fitur di modul. Semua kesalahan menyeberang
//! ke Java sebagai amplop JSON `{ok:false,error:{code,message}}` — panic ditangkap
//! supaya tidak pernah menyeberang batas FFI.

pub mod akun;
pub mod anggaran;
pub mod aturan;
pub mod backup;
pub mod berulang;
pub mod bridge;
pub mod csv;
pub mod db;
pub mod emas;
pub mod error;
pub mod harga;
pub mod laporan;
pub mod model;
pub mod notif;
pub mod ringkasan;
pub mod simpanan;
pub mod target;
pub mod transaksi;
pub mod utang;
pub mod validate;

pub use error::{Error, Result};

use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::{Mutex, OnceLock};

use rusqlite::Connection;

static KONEKSI: OnceLock<Mutex<Connection>> = OnceLock::new();

/// Buka DB di `path` (sekali; panggilan berikutnya idempoten) dan pasang koneksi global.
pub fn init(path: &str) -> std::result::Result<(), String> {
    if KONEKSI.get().is_some() {
        return Ok(());
    }
    let conn = db::init(path).map_err(|e| format!("{}: {}", e.code, e.message))?;
    // Bisa kalah balapan dengan nativeInit lain; yang menang tetap satu koneksi.
    let _ = KONEKSI.set(Mutex::new(conn));
    Ok(())
}

/// Koneksi global (setelah `init`).
pub fn koneksi() -> std::result::Result<&'static Mutex<Connection>, String> {
    KONEKSI.get().ok_or_else(|| {
        "Belum diinisialisasi: panggil nativeInit(dbPath) lebih dulu".to_string()
    })
}

/// Panggil bridge pada koneksi global.
pub fn call_global(method: &str, payload: &str) -> String {
    match koneksi() {
        Ok(m) => match m.lock() {
            Ok(mut conn) => bridge::call(&mut conn, method, payload),
            Err(_) => error::Error::db("Koneksi DB terkunci rusak").envelope(),
        },
        Err(msg) => error::Error::new(error::DB_ERROR, msg).envelope(),
    }
}

/// Tangkap panic → amplop error (panic tidak boleh menyeberang JNI).
fn panik_tertangkap() -> String {
    error::Error::new(error::DB_ERROR, "Terjadi kesalahan internal").envelope()
}

// ── Entry JNI ───────────────────────────────────────────────────────────────

/// `static native void nativeInit(String dbPath)` (architecture §4).
#[no_mangle]
pub extern "system" fn Java_com_liinz_keuangan_NativeBridge_nativeInit(
    mut env: jni::JNIEnv<'_>,
    _class: jni::objects::JClass<'_>,
    db_path: jni::objects::JString<'_>,
) {
    let hasil = catch_unwind(AssertUnwindSafe(|| {
        let path: String = match env.get_string(&db_path) {
            Ok(s) => s.into(),
            Err(e) => return Err(format!("dbPath tidak terbaca: {e}")),
        };
        init(&path)
    }));
    match hasil {
        Ok(Ok(())) => {}
        Ok(Err(msg)) => {
            let _ = env.throw_new("java/lang/RuntimeException", msg);
        }
        Err(_) => {
            let _ = env.throw_new("java/lang/RuntimeException", "init gagal: panic tertangkap");
        }
    }
}

/// `static native String nativeCall(String method, String payload)` (architecture §4).
#[no_mangle]
pub extern "system" fn Java_com_liinz_keuangan_NativeBridge_nativeCall(
    mut env: jni::JNIEnv<'_>,
    _class: jni::objects::JClass<'_>,
    method: jni::objects::JString<'_>,
    payload: jni::objects::JString<'_>,
) -> jni::sys::jstring {
    let jawab = catch_unwind(AssertUnwindSafe(|| {
        let method: String = match env.get_string(&method) {
            Ok(s) => s.into(),
            Err(_) => return error::Error::invalid("method tidak terbaca").envelope(),
        };
        let payload: String = match env.get_string(&payload) {
            Ok(s) => s.into(),
            Err(_) => return error::Error::invalid("payload tidak terbaca").envelope(),
        };
        call_global(&method, &payload)
    }))
    .unwrap_or_else(|_| panik_tertangkap());

    match env.new_string(jawab) {
        Ok(s) => s.into_raw(),
        Err(_) => std::ptr::null_mut(),
    }
}
