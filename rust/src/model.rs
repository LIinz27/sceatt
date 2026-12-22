//! Struct data yang diserialisasi ke JSON di bridge.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Akun {
    pub id: i64,
    pub nama: String,
    pub saldo_awal: i64,
    pub urutan: i64,
    pub aktif: bool,
    pub created_at: String,
    /// saldo_awal + Σ masuk − Σ keluar (tidak disimpan di DB).
    pub saldo: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Transaksi {
    pub id: i64,
    pub jenis: String,
    pub nominal: i64,
    pub kategori: String,
    pub akun_id: i64,
    pub akun: String,
    pub tanggal: String,
    pub catatan: String,
    pub sumber: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Emas {
    pub id: i64,
    pub gram_mg: i64,
    pub harga_per_gram: i64,
    pub modal_total: i64,
    pub tanggal_beli: String,
    pub catatan: String,
    pub created_at: String,
    pub updated_at: String,
}

/// Harga satu pecahan (mis. 2 g): harga beli & buyback untuk pecahan itu,
/// bukan per gram. 2× beli 1 g tidak sama dengan 1× beli 2 g.
/// `harga_buyback` None = sumber tidak punya buyback pecahan itu (mis. pantauemas
/// hanya 1 g) → valuasi memakai pro-rata dari pecahan terkecil yang ada.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Pecahan {
    pub gram_mg: i64,
    pub harga_beli: i64,
    pub harga_buyback: Option<i64>,
}

/// Satu potong nilai buyback untuk sebuah kepemilikan, mis. 2,5 g = 2 g + 0,5 g.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct KomponenNilai {
    pub gram_mg: i64,
    /// Rupiah untuk `gram_mg` ini (bukan harga per gram).
    pub harga_buyback: i64,
    /// true = harga dihitung pro-rata, bukan dari tabel pecahan asli.
    pub pro_rata: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct HargaEmas {
    pub id: i64,
    pub diambil_at: String,
    /// Harga 1 gram (headline kartu).
    pub harga_beli: i64,
    pub harga_buyback: i64,
    pub sumber: String,
    pub halaman_tanggal: Option<String>,
    pub url: String,
    /// Tabel semua pecahan, gram terbesar dulu (minimal 1 g).
    pub pecahan: Vec<Pecahan>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Simpanan {
    pub id: i64,
    pub nama: String,
    /// "tabungan" | "deposito".
    pub jenis: String,
    pub akun_id: i64,
    pub akun: String,
    pub pokok: i64,
    /// Bunga % per tahun dalam basis poin (275 = 2,75%).
    pub bunga_bp: i64,
    pub tanggal_mulai: String,
    pub tenor_bulan: Option<i64>,
    pub jatuh_tempo: Option<String>,
    pub catatan: String,
    pub aktif: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct NotifUsulan {
    pub id: i64,
    pub package: String,
    pub app: String,
    pub judul: String,
    pub teks: String,
    pub teks_mentah: String,
    pub waktu_notif: String,
    pub tanggal_usulan: String,
    pub arah: Option<String>,
    pub nominal: Option<i64>,
    pub akun_id: Option<i64>,
    pub kategori: Option<String>,
    pub merchant: Option<String>,
    pub status: String,
    pub transaksi_id: Option<i64>,
    /// Id usulan pasangan transfer (dua arah), NULL bila tunggal.
    pub pasangan_id: Option<i64>,
    pub hash: String,
    pub created_at: String,
    pub decided_at: Option<String>,
}

/// Utang/piutang: siapa berutang ke saya ("piutang") atau saya berutang
/// ke siapa ("utang"). Satu nominal per catatan; lunas menandai terbayar.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Utang {
    pub id: i64,
    pub nama_pihak: String,
    /// "piutang" | "utang".
    pub arah: String,
    pub nominal: i64,
    pub tanggal: String,
    pub jatuh_tempo: Option<String>,
    pub catatan: String,
    pub lunas: bool,
    pub tanggal_lunas: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// Target tabungan (dana darurat, beli X). Progres dihitung terpisah di
/// `target::TargetTampil`: pokok simpanan terkait atau Σ setoran manual.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Target {
    pub id: i64,
    pub nama: String,
    pub nominal_target: i64,
    pub tanggal_target: Option<String>,
    /// Sumber progres dari simpanan; NULL = setoran manual.
    pub simpanan_id: Option<i64>,
    /// Nama simpanan terkait (JOIN), NULL bila manual.
    pub simpanan: Option<String>,
    pub aktif: bool,
    pub created_at: String,
    pub updated_at: String,
}
