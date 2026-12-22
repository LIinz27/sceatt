//! Error terstruktur → amplop JSON `{ok:false, error:{code, message}}`.

use serde_json::json;

pub const INVALID_INPUT: &str = "INVALID_INPUT";
pub const NOT_FOUND: &str = "NOT_FOUND";
pub const DUPLICATE: &str = "DUPLICATE";
pub const IO_ERROR: &str = "IO_ERROR";
pub const DB_ERROR: &str = "DB_ERROR";
pub const NETWORK_ERROR: &str = "NETWORK_ERROR";
pub const UNKNOWN_METHOD: &str = "UNKNOWN_METHOD";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Error {
    pub code: &'static str,
    pub message: String,
}

pub type Result<T> = std::result::Result<T, Error>;

impl Error {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self { code, message: message.into() }
    }

    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new(INVALID_INPUT, message)
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new(NOT_FOUND, message)
    }

    pub fn db(message: impl Into<String>) -> Self {
        Self::new(DB_ERROR, message)
    }

    /// Amplop error sesuai kontrak bridge (architecture §4).
    pub fn envelope(&self) -> String {
        json!({"ok": false, "error": {"code": self.code, "message": self.message}}).to_string()
    }
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for Error {}

impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        Error::db(e.to_string())
    }
}

/// Amplop sukses `{ok:true, data:<...>}`.
pub fn ok_envelope(data: serde_json::Value) -> String {
    json!({"ok": true, "data": data}).to_string()
}
