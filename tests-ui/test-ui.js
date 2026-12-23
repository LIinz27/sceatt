#!/usr/bin/env node
/* Uji headless UI Keuangan (M3a): Beranda + kerangka + token, bridge di-mock.
   Jalankan: NODE_PATH=<playwright> node test-ui.js <folder-aset> [--verbose] */
'use strict';

const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const DIR = path.resolve(process.argv[2] || '.');
const VERBOSE = process.argv.includes('--verbose');
const INDEX = 'file://' + path.join(DIR, 'index.html');

/* Versi Playwright dan cache browser bisa tidak cocok; pakai headless shell yang benar-benar ada. */
function cariChrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const cache = path.join(process.env.HOME || '', '.cache/ms-playwright');
  if (!fs.existsSync(cache)) return undefined;
  const kandidat = [];
  for (const nama of fs.readdirSync(cache)) {
    if (nama.startsWith('chromium_headless_shell-')) {
      kandidat.push(path.join(cache, nama, 'chrome-headless-shell-linux64/chrome-headless-shell'));
    } else if (nama.startsWith('chromium-')) {
      kandidat.push(path.join(cache, nama, 'chrome-linux/chrome'));
    }
  }
  kandidat.sort().reverse();
  return kandidat.find((p) => fs.existsSync(p));
}

let lulus = 0, gagal = 0;
const pesanGagal = [];

function ok(nama, syarat, detail) {
  if (syarat) { lulus++; if (VERBOSE) console.log('  LULUS ' + nama); }
  else { gagal++; pesanGagal.push(nama + (detail ? ' — ' + detail : '')); console.log('  GAGAL ' + nama + (detail ? ' — ' + detail : '')); }
}

function sama(nama, dapat, harap) {
  const sen = (x) => (typeof x === 'object' && x !== null ? JSON.stringify(x) : String(x));
  const a = sen(dapat), b = sen(harap);
  ok(nama, a === b, 'dapat ' + a + ', harap ' + b);
}

// ── data contoh ────────────────────────────────────────────────────────────
const HARGA = { id: 1, diambil_at: '2026-12-18T10:12:00Z', harga_beli: 2293800, harga_buyback: 2155000, sumber: 'UBS Lifestyle', halaman_tanggal: '2026-12-18', url: 'https://ubslifestyle.com' };
const RINGKASAN = {
  bulan: '2026-12',
  // 22.095.000 dompet + 36.635.000 emas + 15.208.800 simpanan
  total_kekayaan: 73938800,
  dompet_total: 22095000,
  saldo: [
    { akun_id: 1, nama: 'blu', saldo: 12345000 },
    { akun_id: 2, nama: 'Jago', saldo: 5000000 },
    { akun_id: 3, nama: 'GoPay', saldo: 550000 },
    { akun_id: 4, nama: 'Tunai', saldo: 4200000 },
  ],
  emas: { gram_mg: 17000, nilai: 36635000, modal: 35270000, selisih: 1365000, persen: 3.87 },
  simpanan: {
    jumlah: 2, pokok: 15000000, bunga_kotor: 261000, pajak: 52200, bunga_bersih: 208800,
    nilai: 15208800, bunga_bulan_ini: 21100, jatuh_tempo: [],
  },
  bulan_ini: { pemasukan: 12376000, pengeluaran: 4461000, sisa: 7915000 },
  notif_menunggu: 3,
  harga: HARGA,
};

const SKENARIO = {
  data: RINGKASAN,
  'notif-0': Object.assign({}, RINGKASAN, { notif_menunggu: 0 }),
  'tanpa-harga': Object.assign({}, RINGKASAN, {
    harga: null,
    total_kekayaan: 22095000 + 15208800,
    emas: { gram_mg: 17000, nilai: 0, modal: 35270000, selisih: -35270000, persen: null },
  }),
  kosong: {
    bulan: '2026-12', total_kekayaan: 0, dompet_total: 0,
    saldo: [{ akun_id: 1, nama: 'blu', saldo: 0 }, { akun_id: 2, nama: 'Jago', saldo: 0 }],
    emas: { gram_mg: 0, nilai: 0, modal: 0, selisih: 0, persen: null },
    bulan_ini: { pemasukan: 0, pengeluaran: 0, sisa: 0 }, notif_menunggu: 0, harga: null,
  },
  error: null, // dibalas amplop error
};

// ── data contoh Dompet (M3b) ──────────────────────────────────────────────
// ── data contoh Simpanan (M4) ────────────────────────────────────────────
// Bunga berjalan dihitung mock dengan rumus yang sama seperti Rust:
// pokok × bp × hari / (10.000 × 365), dibulatkan half up sekali di akhir.
const HARI_INI_SP = '2026-12-20';
// Geser tanggal relatif HARI_INI_SP supaya uji jatuh tempo tidak rapuh.
const geserHari = (n) => {
  const d = new Date(HARI_INI_SP + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const UTANG = [
  { id: 1, nama_pihak: 'Budi', arah: 'piutang', nominal: 250000, tanggal: geserHari(-20), jatuh_tempo: geserHari(-3), catatan: 'pinjam motor', lunas: false, tanggal_lunas: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
  { id: 2, nama_pihak: 'Sari', arah: 'utang', nominal: 150000, tanggal: geserHari(-10), jatuh_tempo: geserHari(7), catatan: '', lunas: false, tanggal_lunas: null, created_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-02T00:00:00Z' },
  { id: 3, nama_pihak: 'Toko Bangunan', arah: 'utang', nominal: 900000, tanggal: geserHari(-40), jatuh_tempo: geserHari(30), catatan: 'material', lunas: false, tanggal_lunas: null, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' },
  { id: 4, nama_pihak: 'Andi', arah: 'piutang', nominal: 500000, tanggal: geserHari(-60), jatuh_tempo: geserHari(-30), catatan: '', lunas: true, tanggal_lunas: geserHari(-25), created_at: '2026-10-01T00:00:00Z', updated_at: '2026-11-20T00:00:00Z' },
];
// Tanggal uji yang dipasang ke window.__TANGGAL_UJI__ selama blok Simpanan:
// app.js memakai tanggal ini untuk semua perhitungan, bukan tanggal sistem.
let TANGGAL_UJI = null;
const SIMPANAN = [
  { id: 1, nama: 'bluSaving', jenis: 'tabungan', akun_id: 1, akun: 'blu', pokok: 10000000, bunga_bp: 275, tanggal_mulai: '2026-01-01', tenor_bulan: null, jatuh_tempo: null, catatan: 'BCA Digital', aktif: 1, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
  { id: 2, nama: 'bluDeposit 3 bln', jenis: 'deposito', akun_id: 1, akun: 'blu', pokok: 5000000, bunga_bp: 400, tanggal_mulai: '2026-10-20', tenor_bulan: 3, jatuh_tempo: '2027-01-20', catatan: null, aktif: 1, created_at: '2026-10-20T00:00:00Z', updated_at: '2026-10-20T00:00:00Z' },
];

// ── data contoh Target tabungan (M9) ───────────────────────────────────────
// Hari uji 2026-12-21 (lihat ujiTarget):
//   id 2 "Laptop baru" : target 1jt, setoran 600rb (1 Des) + 700rb (10 Des) = 1,3jt → di-cap 100%, terkumpul 1,3jt
//   id 1 "Dana darurat": target 3jt, setoran 600rb (1 Des) + 600rb (11 Des) = 1,2jt → 40%, laju 60rb/hari, sisa 1,8jt → 30 hari → 2027-01-20
//   id 3 "HP"          : target 6jt, sumber simpanan id 2 (pokok 5jt), nonaktif → 83,3%, tanpa perkiraan
const TARGET = [
  { id: 1, nama: 'Dana darurat', nominal_target: 3000000, tanggal_target: '2027-06-30', simpanan_id: null, aktif: true, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
    setoran: [
      { id: 11, target_id: 1, nominal: 600000, tanggal: '2026-12-11', created_at: '2026-12-11T00:00:00Z' },
      { id: 12, target_id: 1, nominal: 600000, tanggal: '2026-12-01', created_at: '2026-12-01T00:00:00Z' }
    ] },
  { id: 2, nama: 'Laptop baru', nominal_target: 1000000, tanggal_target: null, simpanan_id: null, aktif: true, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
    setoran: [
      { id: 21, target_id: 2, nominal: 600000, tanggal: '2026-12-01', created_at: '2026-12-01T00:00:00Z' },
      { id: 22, target_id: 2, nominal: 700000, tanggal: '2026-12-10', created_at: '2026-12-10T00:00:00Z' }
    ] },
  { id: 3, nama: 'HP', nominal_target: 6000000, tanggal_target: null, simpanan_id: 2, aktif: false, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
    setoran: [] },
];

// ── data contoh Anggaran (M5) ──────────────────────────────────────────────
// Terpakai per kategori pada Desember 2026 (mock memakai peta ini apa adanya,
// seperti hasil SUM di Rust):
//   Makan 850.000 / 1.000.000 = 85% → peringatan
//   Transport 150.000 / 300.000 = 50% → aman
//   Tagihan 500.000 / 400.000 = 125% → lewat
//   Hiburan 0 / 0 → batas 0, tanpa transaksi: persen NULL, aman
const PAKAI = { Makan: 850000, Transport: 150000, Tagihan: 500000 };
const ANGGARAN = [
  { id: 1, kategori: 'Makan', batas: 1000000, bulan: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
  { id: 2, kategori: 'Transport', batas: 300000, bulan: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
  { id: 3, kategori: 'Tagihan', batas: 400000, bulan: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
  { id: 4, kategori: 'Hiburan', batas: 0, bulan: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
];


// ── data contoh Transaksi berulang (M7) ─────────────────────────────────────
// Hari uji 2026-12-20: jendela 14 hari → batas 2027-01-03.
const BERULANG = [
  { id: 1, nama: 'Listrik PLN', nominal: 285000, arah: 'keluar', akun_id: 2, akun: 'Jago', kategori: 'Tagihan', jadwal: 'bulanan', tanggal_berikutnya: '2026-12-22', hari_patokan: 22, aktif: true, terakhir_dibuat: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
  { id: 2, nama: 'Netflix', nominal: 186000, arah: 'keluar', akun_id: 1, akun: 'blu', kategori: 'Hiburan', jadwal: 'bulanan', tanggal_berikutnya: '2026-12-31', hari_patokan: 31, aktif: true, terakhir_dibuat: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
  { id: 3, nama: 'Kos', nominal: 1500000, arah: 'keluar', akun_id: 2, akun: 'Jago', kategori: 'Tagihan', jadwal: 'bulanan', tanggal_berikutnya: '2027-02-01', hari_patokan: 1, aktif: true, terakhir_dibuat: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
  { id: 4, nama: 'Gaji', nominal: 8000000, arah: 'masuk', akun_id: 1, akun: 'blu', kategori: 'Gaji', jadwal: 'bulanan', tanggal_berikutnya: '2026-12-15', hari_patokan: 15, aktif: true, terakhir_dibuat: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
  { id: 5, nama: 'Asuransi', nominal: 500000, arah: 'keluar', akun_id: 1, akun: 'blu', kategori: 'Kesehatan', jadwal: 'tahunan', tanggal_berikutnya: '2026-12-25', hari_patokan: 25, aktif: false, terakhir_dibuat: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
];

const AKUN = [
  { id: 1, nama: 'blu', saldo_awal: 1000000, urutan: 1, aktif: 1, saldo: 12345000 },
  { id: 2, nama: 'Jago', saldo_awal: 4000000, urutan: 2, aktif: 1, saldo: 5000000 },
  { id: 3, nama: 'GoPay', saldo_awal: 500000, urutan: 3, aktif: 1, saldo: 550000 },
  { id: 4, nama: 'Tunai', saldo_awal: 600000, urutan: 4, aktif: 1, saldo: 4200000 },
];
const TX = [
  { id: 11, jenis: 'keluar', nominal: 45000, kategori: 'Makan', akun_id: 1, akun: 'blu', tanggal: '2026-12-18', catatan: 'QRIS Warung Bu Sri', sumber: 'manual', created_at: '2026-12-18 10:00:00', updated_at: '2026-12-18 10:00:00' },
  { id: 12, jenis: 'masuk', nominal: 8500000, kategori: 'Gaji', akun_id: 1, akun: 'blu', tanggal: '2026-12-17', catatan: 'Gaji Desember', sumber: 'manual', created_at: '2026-12-17 09:00:00', updated_at: '2026-12-17 09:00:00' },
  { id: 13, jenis: 'keluar', nominal: 285000, kategori: 'Tagihan', akun_id: 2, akun: 'Jago', tanggal: '2026-12-16', catatan: 'Listrik PLN', sumber: 'manual', created_at: '2026-12-16 08:00:00', updated_at: '2026-12-16 08:00:00' },
  { id: 14, jenis: 'keluar', nominal: 52000, kategori: 'Transport', akun_id: 3, akun: 'GoPay', tanggal: '2026-11-30', catatan: 'Gojek ke kantor', sumber: 'manual', created_at: '2026-11-30 07:00:00', updated_at: '2026-11-30 07:00:00' },
];
const DOMPET_DATA = Object.assign({}, RINGKASAN, { akun: AKUN, tx: TX });

// Menu fitur Dompet (varian A): angka ringkas dari enam sumber bridge.
// target: 2 aktif dari 3; berulang: 4 aktif dari 5; utang: neto piutang − utang.
const MENU_FITUR = {
  simpanan: { hari_ini: '2026-12-20', items: SIMPANAN,
    ringkasan: { jumlah: 2, pokok: 15000000, bunga_kotor: 261000, pajak: 52200, bunga_bersih: 208800, nilai: 15208800, bunga_bulan_ini: 21100, jatuh_tempo: [] } },
  anggaran: [
    { id: 1, kategori: 'Makan', batas: 2000000, terpakai: 800000, sisa: 1200000, status: 'aman', bulan: null },
    { id: 2, kategori: 'Transport', batas: 500000, terpakai: 500000, sisa: 0, status: 'aman', bulan: null },
  ],
  target: { items: TARGET },
  berulang: { hari_ini: '2026-12-20', items: BERULANG },
  utang: { hari_ini: '2026-12-20', items: [], ringkasan: { piutang: 1050000, utang: 250000, saldo: 800000, dekat_jatuh_tempo: 0 } },
};

// ── data contoh M3c: Emas, Notifikasi, Pengaturan ────────────────────────
const EMAS = [
  { id: 1, gram_mg: 5000, harga_per_gram: 2293800, modal_total: 11469000, tanggal_beli: '2026-12-01', catatan: 'Antam 5 g' },
  { id: 2, gram_mg: 12000, harga_per_gram: 1983416, modal_total: 23801000, tanggal_beli: '2026-11-10', catatan: null },
];
const USULAN = [
  { id: 7, package: 'com.bca.blu', app: 'blu', judul: 'Mutasi', teks_mentah: 'Transfer masuk Rp250.000 dari BUDI', arah: 'masuk', nominal: 250000, akun_id: 1, kategori: 'Transfer', merchant: 'BUDI', waktu_notif: '2026-12-18 09:00:00', tanggal_usulan: '2026-12-18', status: 'menunggu', transaksi_id: null, decided_at: null },
  { id: 8, package: 'com.gojek.gopay', app: 'GoPay', judul: 'Pembayaran', teks_mentah: 'Pembayaran Rp45.000 di WARUNG BU SRI', arah: 'keluar', nominal: 45000, akun_id: 3, kategori: 'Makan', merchant: 'WARUNG BU SRI', waktu_notif: '2026-12-18 12:30:00', tanggal_usulan: '2026-12-18', status: 'menunggu', transaksi_id: null, decided_at: null },
  { id: 9, package: 'com.jago.digitalBanking', app: 'Jago', judul: 'Mutasi', teks_mentah: 'Kredit Rp8.500.000 GAJI DESEMBER', arah: 'masuk', nominal: 8500000, akun_id: 2, kategori: 'Gaji', merchant: 'GAJI DESEMBER', waktu_notif: '2026-12-17 08:00:00', tanggal_usulan: '2026-12-17', status: 'dicatat', transaksi_id: 12, decided_at: '2026-12-17 08:05:00' },
  { id: 10, package: 'com.gojek.gopay', app: 'GoPay', judul: 'Pembayaran', teks_mentah: 'Pembayaran Rp20.000', arah: 'keluar', nominal: 20000, akun_id: 3, kategori: 'Lainnya', merchant: null, waktu_notif: '2026-12-16 19:00:00', tanggal_usulan: '2026-12-16', status: 'diabaikan', transaksi_id: null, decided_at: '2026-12-16 19:10:00' },
];


// ── helper di halaman ─────────────────────────────────────────────────────
const CEK_HALAMAN = () => {
  const gelap = (el) => {
    // elemen atau leluhurnya hidden?
    for (let n = el; n; n = n.parentElement) {
      const st = getComputedStyle(n);
      if (n.hidden || st.display === 'none' || st.visibility === 'hidden') return true;
    }
    return false;
  };
  const rect = (el) => el.getBoundingClientRect();
  const terlihat = (el) => !gelap(el) && rect(el).width > 0 && rect(el).height > 0;

  const hasil = { overflow: [], sentuh: [], font: [], radius: [], shadow: [], kontras: [], teksKecil: [] };

  // overflow horizontal
  if (document.documentElement.scrollWidth > document.documentElement.clientWidth) {
    hasil.overflow.push('documentElement ' + document.documentElement.scrollWidth + ' > ' + document.documentElement.clientWidth);
  }
  document.querySelectorAll('body *').forEach((el) => {
    if (!terlihat(el)) return;
    const r = rect(el);
    if (r.right > window.innerWidth + 0.5 || r.left < -0.5) {
      hasil.overflow.push((el.id || el.className || el.tagName) + ' [' + Math.round(r.left) + ',' + Math.round(r.right) + ']');
    }
  });

  // target sentuh
  document.querySelectorAll('a, button, select, input, [role="button"], .chip').forEach((el) => {
    if (!terlihat(el)) return;
    const r = rect(el);
    if (r.width < 44 || r.height < 44) hasil.sentuh.push((el.id || el.className || el.tagName) + ' ' + Math.round(r.width) + '×' + Math.round(r.height));
  });

  // font, radius, shadow
  const fontSet = new Set(), radiusSet = new Set(), shadowSet = new Set();
  document.querySelectorAll('body *').forEach((el) => {
    if (!terlihat(el)) return;
    const st = getComputedStyle(el);
    if (el.textContent.trim()) {
      fontSet.add(st.fontSize);
      if (parseFloat(st.fontSize) < 15) hasil.teksKecil.push((el.id || el.className) + ' ' + st.fontSize);
    }
    if (st.borderRadius && st.borderRadius !== '0px') radiusSet.add(st.borderRadius);
    if (st.boxShadow && st.boxShadow !== 'none') shadowSet.add(st.boxShadow);
  });
  hasil.font = [...fontSet].sort();
  hasil.radius = [...radiusSet].sort();
  hasil.shadow = [...shadowSet];

  // kontras teks
  const rgba = (s) => {
    const m = s.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(',').map((x) => parseFloat(x));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const rasio = (a, b) => {
    const la = lum(a), lb = lum(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  };
  document.querySelectorAll('body *').forEach((el) => {
    if (!terlihat(el)) return;
    const punyaTeks = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!punyaTeks) return;
    const st = getComputedStyle(el);
    if (st.opacity !== '' && parseFloat(st.opacity) < 0.5) return;
    let bg = null;
    for (let n = el; n && !bg; n = n.parentElement) {
      const c = rgba(getComputedStyle(n).backgroundColor);
      if (c && c.a > 0.05) bg = c;
    }
    const fg = rgba(st.color);
    if (!fg || !bg) return;
    const r = rasio(fg, bg);
    if (r < 4.5) hasil.kontras.push((el.id || el.className || el.tagName) + ' ' + r.toFixed(2) + ':1');
  });

  return hasil;
};

const ambil = (page, id) => page.evaluate((x) => {
  const el = document.getElementById(x);
  return el ? { teks: el.textContent.trim(), tampil: !!(el.offsetWidth || el.offsetHeight) && !el.closest('[hidden]'), kelas: el.className } : null;
}, id);

// ── mock bridge dengan Dompet (M3b) ───────────────────────────────────────
// db adalah objek yang hidup di halaman; simpanTx/hapusTx mengubahnya supaya
// daftar setelah simpan ikut berubah, seperti DB asli.
const MOCK_DOMPET = (sk) => {
  const db = { akun: sk.akun || [], tx: (sk.tx || []).slice() };
  window.__db = db;
  window.__nextId = 100;
  window.NativeBridge = {
    call: function (method, payload) {
      const p = JSON.parse(payload || '{}');
      window.__panggilan = (window.__panggilan || []).concat([[method, p]]);
      const balas = (data) => JSON.stringify({ ok: true, data: data });
      const gagal = (code, message) => JSON.stringify({ ok: false, error: { code: code, message: message } });
      if (sk.error && method !== 'ringkasan') return gagal('DB_ERROR', sk.error);
      if (method === 'ringkasan') return balas(sk.ringkasan || {});
      if (sk.menu) {
        if (method === 'simpananList') return balas(sk.menu.simpanan);
        if (method === 'statusAnggaran') return balas(sk.menu.anggaran);
        if (method === 'targetList') return balas(sk.menu.target);
        if (method === 'berulangList') return balas(sk.menu.berulang);
        if (method === 'utangList') return balas(sk.menu.utang);
      }
      if (method === 'akunList') return balas(db.akun.map((a) => Object.assign({}, a)));
      if (method === 'transaksiList') {
        let arr = db.tx.slice();
        if (p.bulan) arr = arr.filter((t) => String(t.tanggal).slice(0, 7) === p.bulan);
        if (p.akun_id != null) arr = arr.filter((t) => t.akun_id === p.akun_id);
        arr.sort((a, b) => (a.tanggal === b.tanggal ? b.id - a.id : (a.tanggal < b.tanggal ? 1 : -1)));
        return balas(arr);
      }
      if (method === 'transaksiSimpan') {
        if (!(p.nominal > 0)) return gagal('VALIDASI', 'Nominal harus lebih dari 0');
        if (!p.kategori) return gagal('VALIDASI', 'Kategori wajib diisi');
        if (p.akun_id == null) return gagal('VALIDASI', 'Akun wajib diisi');
        const akun = db.akun.find((a) => a.id === p.akun_id);
        if (p.id != null) {
          const t = db.tx.find((x) => x.id === p.id);
          Object.assign(t, p, { akun: akun ? akun.nama : '', updated_at: '2026-12-19 10:00:00' });
          return balas(t);
        }
        const t = Object.assign({ id: window.__nextId++, sumber: 'manual', akun: akun ? akun.nama : '', created_at: '2026-12-19 10:00:00', updated_at: '2026-12-19 10:00:00' }, p);
        db.tx.push(t);
        return balas(t);
      }
      if (method === 'transaksiHapus') {
        const i = db.tx.findIndex((t) => t.id === p.id);
        if (i < 0) return gagal('TIDAK_ADA', 'Transaksi tidak ditemukan');
        db.tx.splice(i, 1);
        return balas({ id: p.id });
      }
      return gagal('UNKNOWN_METHOD', 'mock: ' + method);
    },
  };
};

async function halamanBaru(browser, skenario, viewport) {
  const page = await browser.newPage({ viewport: viewport || { width: 360, height: 640 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript((sk) => {
    const data = sk.data;
    window.NativeBridge = {
      call: function (method, payload) {
        window.__panggilan = (window.__panggilan || []).concat([[method, payload]]);
        if (sk.error) return JSON.stringify({ ok: false, error: { code: 'DB_ERROR', message: sk.error } });
        if (method === 'ringkasan') return JSON.stringify({ ok: true, data: data });
        return JSON.stringify({ ok: false, error: { code: 'UNKNOWN_METHOD', message: 'mock: ' + method } });
      },
    };
    const asli = window.setTimeout;
    window.setTimeout = function (fn, ms) {
      if (ms === 30) { window.__pendingMuat = fn; return 0; }
      return asli.apply(window, arguments);
    };
    window.__jalankanMuat = function () {
      const f = window.__pendingMuat;
      window.__pendingMuat = null;
      if (f) f();
    };
  }, { data: skenario === 'error' ? null : SKENARIO[skenario], error: skenario === 'error' ? 'Gagal baca database' : null });
  await page.goto(INDEX);
  await page.waitForLoadState('load');
  return { page, errors };
}

// ── mock bridge M3c: emas, harga, notif, export ─────────────────────────
// Berjalan di halaman: hanya boleh memakai `sk` (argumen), bukan variabel modul Node.
const MOCK_M3C = (sk) => {
  const db = {
    harga: sk.harga,
    emas: (sk.emas || []).slice(),
    usulan: (sk.usulan || []).map((u) => Object.assign({}, u)),
    simpanan: (sk.simpanan || []).map((s) => Object.assign({}, s)),
    utang: (sk.utang || []).map((u) => Object.assign({}, u)),
    target: (sk.target || []).map((t) => Object.assign({}, t, { setoran: (t.setoran || []).map((s) => Object.assign({}, s)) })),
    backup: (sk.backup || []).map((b) => Object.assign({}, b)),
    anggaran: (sk.anggaran || []).map((a) => Object.assign({}, a)),
    aturan: (sk.aturan || []).map((a) => Object.assign({}, a)),
    berulang: (sk.berulang || []).map((b) => Object.assign({}, b)),
    tx: [],
  };
  const tambahHari = (t, n) => new Date(Date.parse(t + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const majuJadwal = (jadwal, tanggal, patokan) => {
    if (jadwal === 'mingguan') return tambahHari(tanggal, 7);
    const d = new Date(tanggal + 'T00:00:00Z');
    const t = new Date(Date.UTC(d.getUTCFullYear() + (jadwal === 'tahunan' ? 1 : 0), d.getUTCMonth() + (jadwal === 'tahunan' ? 0 : 1), 1));
    const akhir = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
    return t.getUTCFullYear() + '-' + ('0' + (t.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + Math.min(patokan, akhir)).slice(-2);
  };
  window.__db = db;
  window.__nextId = 100;
  window.__izinNotif = !!sk.izin;
  window.__bukaPengaturan = 0;
  // Bunga simpanan di halaman: rumus sama seperti Rust (pokok × bp × hari / (10.000 × 365),
  // dibulatkan half up sekali di akhir), supaya angka mock bisa dicek di test.
  const bagi = (a, b) => Math.floor((a + b / 2) / b);
  const kotorHari = (pokok, bp, hari) => (pokok <= 0 || bp <= 0 || hari <= 0 ? 0 : bagi(pokok * bp * hari, 10000 * 365));
  const pajakBunga = (k) => (k <= 0 ? 0 : bagi(k * 2000, 10000));
  const bedaHari = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
  const hitungSp = (s, hariIni) => {
    const akhir = s.jatuh_tempo && hariIni > s.jatuh_tempo ? s.jatuh_tempo : hariIni;
    const hBerjalan = Math.max(0, bedaHari(s.tanggal_mulai, akhir));
    const k = kotorHari(s.pokok, s.bunga_bp, hBerjalan);
    const pj = pajakBunga(k);
    const awal = hariIni.slice(0, 7) + '-01';
    const dari = s.tanggal_mulai > awal ? s.tanggal_mulai : awal;
    const hBulan = Math.min(Math.max(0, bedaHari(dari, akhir)), Math.max(0, bedaHari(dari, hariIni)));
    const kb = kotorHari(s.pokok, s.bunga_bp, hBulan);
    let proyeksi = null;
    if (s.jatuh_tempo && s.jatuh_tempo > s.tanggal_mulai) {
      const hp = bedaHari(s.tanggal_mulai, s.jatuh_tempo);
      const kp = kotorHari(s.pokok, s.bunga_bp, hp);
      const pp = pajakBunga(kp);
      proyeksi = { tanggal: s.jatuh_tempo, hari: hp, kotor: kp, pajak: pp, bersih: kp - pp, total: s.pokok + kp - pp };
    }
    return { berjalan: { hari: hBerjalan, kotor: k, pajak: pj, bersih: k - pj }, bulan_ini: { hari: hBulan, kotor: kb, pajak: pajakBunga(kb), bersih: kb - pajakBunga(kb) }, nilai_sekarang: s.pokok + k - pj, proyeksi: proyeksi };
  };
  window.NativeBridge = {
    izinNotifAktif: function () { return window.__izinNotif; },
    bukaPengaturanNotif: function () { window.__bukaPengaturan++; },
    pathExportCsv: function () { return sk.pathExport == null ? '/sdcard/Download/keuangan.csv' : sk.pathExport; },
    pathBackupDir: function () { return sk.pathBackup === undefined ? '/sdcard/Android/data/com.liinz.keuangan/files/backup' : sk.pathBackup; },
    call: function (method, payload) {
      const p = JSON.parse(payload || '{}');
      window.__panggilan = (window.__panggilan || []).concat([[method, p]]);
      const balas = (data) => JSON.stringify({ ok: true, data: data });
      const gagal = (code, message) => JSON.stringify({ ok: false, error: { code: code, message: message } });
      if (method === 'ringkasan') {
        // ringkasanDinamis: hitung komponen dari db (seperti Rust) supaya angka
        // Beranda benar-benar berubah setelah simpanan ditambahkan lewat form.
        const r = Object.assign({}, sk.ringkasan || {});
        if (sk.ringkasanDinamis) {
          const hariIni = window.__TANGGAL_UJI__ || '2026-12-20';
          const sp = { jumlah: 0, pokok: 0, bunga_kotor: 0, pajak: 0, bunga_bersih: 0, nilai: 0, bunga_bulan_ini: 0, jatuh_tempo: [] };
          db.simpanan.forEach((s) => {
            const b = hitungSp(s, hariIni);
            sp.jumlah++; sp.pokok += s.pokok;
            sp.bunga_kotor += b.berjalan.kotor; sp.pajak += b.berjalan.pajak; sp.bunga_bersih += b.berjalan.bersih;
            sp.nilai += b.nilai_sekarang; sp.bunga_bulan_ini += b.bulan_ini.kotor;
          });
          r.simpanan = sp;
          r.total_kekayaan = (r.dompet_total || 0) + ((r.emas && r.emas.nilai) || 0) + sp.nilai;
        }
        return balas(r);
      }
      if (method === 'akunList') return balas(sk.akun || []);
      if (method === 'emasList') {
        if (sk.emasError) return gagal('DB_ERROR', sk.emasError);
        const perGram = db.harga ? db.harga.harga_buyback : 0;
        const items = db.emas.map((e) => {
          // Mock hanya punya harga 1 g: pecahan 1 g dulu, sisa di bawahnya pro-rata.
          const n = Math.floor(e.gram_mg / 1000);
          const sisa = e.gram_mg - n * 1000;
          const komponen = [];
          if (n > 0) komponen.push({ gram_mg: n * 1000, harga_buyback: n * perGram, pro_rata: false });
          if (sisa > 0) komponen.push({ gram_mg: sisa, harga_buyback: Math.round((sisa * perGram) / 1000), pro_rata: true });
          const nilai = komponen.reduce((s, k) => s + k.harga_buyback, 0);
          return Object.assign({}, e, {
            nilai_sekarang: nilai,
            selisih: nilai - e.modal_total,
            pro_rata: komponen.some((k) => k.pro_rata),
            komponen: komponen,
          });
        });
        const gram = items.reduce((s, e) => s + e.gram_mg, 0);
        const modal = items.reduce((s, e) => s + e.modal_total, 0);
        const nilai = items.reduce((s, e) => s + e.nilai_sekarang, 0);
        return balas({ harga: db.harga, items: items, total: { gram_mg: gram, modal: modal, nilai: nilai, selisih: nilai - modal, persen: modal ? Math.round(((nilai - modal) / modal) * 10000) / 100 : null } });
      }
      if (method === 'hargaEmas') {
        if (sk.hargaGagal) return balas({ status: 'gagal', harga: db.harga, pesan: 'Jaringan tidak tersedia' });
        db.harga = Object.assign({}, db.harga, { diambil_at: '2026-12-19T03:00:00Z' });
        return balas({ status: 'diambil', harga: db.harga });
      }
      if (method === 'emasSimpan') {
        if (!(parseFloat(String(p.gram).replace(',', '.')) > 0)) return gagal('INVALID_INPUT', 'Gram harus lebih dari 0');
        if (!(p.harga > 0)) return gagal('INVALID_INPUT', 'Harga harus lebih dari 0');
        if (p.mode !== 'total' && p.mode !== 'per_gram') return gagal('INVALID_INPUT', "Mode harus 'total' atau 'per_gram'");
        const gramMg = Math.round(parseFloat(String(p.gram).replace(',', '.')) * 1000);
        const perGram = p.mode === 'total' ? Math.round((p.harga * 1000) / gramMg) : p.harga;
        const modal = p.mode === 'total' ? p.harga : Math.round((p.harga * gramMg) / 1000);
        if (p.id != null) {
          const lama = db.emas.find((x) => x.id === p.id);
          if (!lama) return gagal('NOT_FOUND', 'Emas tidak ditemukan');
          Object.assign(lama, p, { gram_mg: gramMg, harga_per_gram: perGram, modal_total: modal });
          return balas(lama);
        }
        const e = Object.assign({ id: window.__nextId++, gram_mg: gramMg, harga_per_gram: perGram, modal_total: modal, harga_input: p.harga, mode_input: p.mode }, p);
        db.emas.push(e);
        return balas(e);
      }
      if (method === 'emasHapus') {
        const i = db.emas.findIndex((x) => x.id === p.id);
        if (i < 0) return gagal('NOT_FOUND', 'Emas tidak ditemukan');
        db.emas.splice(i, 1);
        return balas({ id: p.id });
      }
      if (method === 'notif') {
        if (p.aksi === 'list') {
          const arr = db.usulan.filter((u) => !p.status || u.status === p.status);
          return balas(arr.map((u) => Object.assign({}, u)));
        }
        if (p.aksi === 'abaikan') {
          const u = db.usulan.find((x) => x.id === p.id);
          if (!u) return gagal('NOT_FOUND', 'Usulan tidak ditemukan');
          u.status = 'diabaikan';
          return balas({ id: p.id, status: 'diabaikan' });
        }
        if (p.aksi === 'lepas') {
          db.usulan.forEach((u) => {
            if (u.id === p.id || u.pasangan_id === p.id) u.pasangan_id = null;
          });
          return balas({ id: p.id, pasangan_id: null });
        }
        if (p.aksi === 'transfer') {
          const u = db.usulan.find((x) => x.id === p.id);
          if (!u || u.pasangan_id == null) return gagal('INVALID_INPUT', 'Bukan pasangan transfer');
          const w = db.usulan.find((x) => x.id === u.pasangan_id);
          if (!w || u.status !== 'menunggu' || w.status !== 'menunggu') return gagal('DUPLICATE', 'Sudah diputuskan');
          const keluar = u.arah === 'keluar' ? u : w;
          const masuk = keluar === u ? w : u;
          const buat = (x) => {
            x.status = 'dicatat';
            x.transaksi_id = window.__nextId++;
            return { id: x.transaksi_id, jenis: x.arah, nominal: x.nominal, kategori: 'Transfer', akun: x.akun_id === 1 ? 'blu' : x.akun_id === 2 ? 'Jago' : 'GoPay', akun_id: x.akun_id };
          };
          return balas({ keluar: buat(keluar), masuk: buat(masuk) });
        }
        return gagal('INVALID_INPUT', 'Aksi notif tidak dikenal: ' + p.aksi);
      }
      if (method === 'transaksiSimpan') {
        if (p.usul_id != null) {
          const u = db.usulan.find((x) => x.id === p.usul_id);
          if (!u || u.status !== 'menunggu') return gagal('INVALID_INPUT', 'Usulan harus menunggu');
          u.status = 'dicatat';
          u.transaksi_id = window.__nextId++;
          return balas(Object.assign({ id: u.transaksi_id, sumber: 'notif' }, p));
        }
        if (!(p.nominal > 0)) return gagal('VALIDASI', 'Nominal harus lebih dari 0');
        return balas(Object.assign({ id: window.__nextId++, sumber: 'manual' }, p));
      }
      // Simpanan (M4): rumus sama seperti Rust agar angkanya bisa dicek di test.
      if (method === 'simpananList' || method === 'simpananBunga') {
        const hariIni = p.tanggal || '2026-12-20';
        const hitung = (s) => hitungSp(s, hariIni);
        const item = (s) => {
          const b = hitung(s);
          const hke = s.jatuh_tempo ? bedaHari(hariIni, s.jatuh_tempo) : null;
          return Object.assign({}, s, {
            bunga_persen: s.bunga_bp / 100,
            hari_berjalan: b.berjalan.hari,
            bunga_kotor: b.berjalan.kotor,
            pajak: b.berjalan.pajak,
            bunga_bersih: b.berjalan.bersih,
            nilai_sekarang: b.nilai_sekarang,
            hari_ke_jatuh_tempo: hke,
            status_jatuh_tempo: hke === null ? null : hke < 0 ? 'lewat' : hke <= 30 ? 'dekat' : 'aman',
          });
        };
        if (method === 'simpananBunga') {
          const s = db.simpanan.find((x) => x.id === p.id);
          if (!s) return gagal('NOT_FOUND', 'Simpanan tidak ditemukan');
          const b = hitung(s);
          return balas(Object.assign({ id: s.id, hari_ini: hariIni, bunga_persen: s.bunga_bp / 100 }, b));
        }
        if (sk.simpananError) return gagal('DB_ERROR', sk.simpananError);
        const items = db.simpanan.map(item);
        const ringkasan = { jumlah: items.length, pokok: 0, bunga_kotor: 0, pajak: 0, bunga_bersih: 0, nilai: 0, bunga_bulan_ini: 0, jatuh_tempo: [] };
        db.simpanan.forEach((s) => {
          const b = hitung(s);
          ringkasan.pokok += s.pokok;
          ringkasan.bunga_kotor += b.berjalan.kotor;
          ringkasan.pajak += b.berjalan.pajak;
          ringkasan.bunga_bersih += b.berjalan.bersih;
          ringkasan.nilai += b.nilai_sekarang;
          ringkasan.bunga_bulan_ini += b.bulan_ini.kotor;
          if (s.jatuh_tempo) {
            const hl = bedaHari(hariIni, s.jatuh_tempo);
            if (hl <= 30) ringkasan.jatuh_tempo.push({ id: s.id, nama: s.nama, tanggal: s.jatuh_tempo, hari_lagi: hl });
          }
        });
        ringkasan.jatuh_tempo.sort((a, b) => a.hari_lagi - b.hari_lagi);
        return balas({ hari_ini: hariIni, items: items, ringkasan: ringkasan });
      }
      if (method === 'simpananSimpan') {
        if (!p.nama) return gagal('INVALID_INPUT', 'Nama simpanan wajib diisi');
        if (!(p.pokok > 0)) return gagal('INVALID_INPUT', 'Pokok harus lebih dari 0');
        if (!/^\d{1,3}(,\d{1,2})?$/.test(String(p.bunga))) return gagal('INVALID_INPUT', 'Bunga harus angka persen, mis. 2,75');
        const akun = (sk.akun || []).find((a) => a.id === p.akun_id);
        if (!akun) return gagal('INVALID_INPUT', 'Akun tidak ditemukan');
        const bp = Math.round(parseFloat(String(p.bunga).replace(',', '.')) * 100);
        if (p.id != null) {
          const s = db.simpanan.find((x) => x.id === p.id);
          if (!s) return gagal('NOT_FOUND', 'Simpanan tidak ditemukan');
          Object.assign(s, p, { akun: akun.nama, bunga_bp: bp });
          return balas(s);
        }
        const s = Object.assign({ id: window.__nextId++, aktif: 1, akun: akun.nama, bunga_bp: bp }, p);
        db.simpanan.push(s);
        return balas(s);
      }
      if (method === 'simpananHapus') {
        const i = db.simpanan.findIndex((x) => x.id === p.id);
        if (i < 0) return gagal('NOT_FOUND', 'Simpanan tidak ditemukan');
        db.simpanan.splice(i, 1);
        return balas({ id: p.id });
      }
      // Anggaran (M5): terpakai per kategori dari sk.pakai (peta kategori → total
      // pengeluaran bulan ini). Rumus sama seperti Rust: persen ke bawah, lewat
      // hanya bila terpakai > batas, baris bulan khusus menimpa baris umum.
      if (method === 'anggaranList') {
        if (sk.anggaranError) return gagal('DB_ERROR', sk.anggaranError);
        return balas(db.anggaran.map((a) => Object.assign({}, a)));
      }
      if (method === 'statusAnggaran') {
        const pakai = (k) => {
          const hit = Object.keys(sk.pakai || {}).find((k2) => k2.toLowerCase() === k.toLowerCase());
          return hit ? sk.pakai[hit] : 0;
        };
        const efektif = db.anggaran.filter((a) => a.bulan === p.bulan);
        db.anggaran.filter((a) => a.bulan == null).forEach((a) => {
          if (!efektif.some((e) => e.kategori.toLowerCase() === a.kategori.toLowerCase())) efektif.push(a);
        });
        const hasil = efektif.map((a) => {
          const t = pakai(a.kategori);
          const persen = a.batas > 0 ? Math.floor((t * 100) / a.batas) : null;
          const status = t > a.batas ? 'lewat' : a.batas > 0 && t * 100 >= a.batas * 80 ? 'peringatan' : 'aman';
          return { id: a.id, kategori: a.kategori, batas: a.batas, bulan: a.bulan, terpakai: t, persen: persen, sisa: a.batas - t, status: status };
        });
        hasil.sort((x, y) => x.kategori.toLowerCase().localeCompare(y.kategori.toLowerCase()) || x.id - y.id);
        return balas(hasil);
      }
      if (method === 'anggaranSimpan') {
        if (!p.kategori || !String(p.kategori).trim()) return gagal('INVALID_INPUT', 'Kategori wajib diisi');
        if (!(p.batas >= 0)) return gagal('INVALID_INPUT', 'Batas anggaran harus 0 atau lebih');
        if (p.bulan != null && !/^\d{4}-\d{2}$/.test(p.bulan)) return gagal('INVALID_INPUT', 'Bulan harus berformat YYYY-MM');
        const bentrok = db.anggaran.find((a) => a.kategori.toLowerCase() === String(p.kategori).trim().toLowerCase() && (a.bulan || null) === (p.bulan || null));
        if (bentrok && bentrok.id !== p.id) return gagal('INVALID_INPUT', 'Anggaran ' + p.kategori + ' untuk bulan itu sudah ada');
        if (p.id != null) {
          const a = db.anggaran.find((x) => x.id === p.id);
          if (!a) return gagal('NOT_FOUND', 'Anggaran tidak ditemukan');
          Object.assign(a, { kategori: String(p.kategori).trim(), batas: p.batas, bulan: p.bulan || null });
          return balas(a);
        }
        const a = { id: window.__nextId++, kategori: String(p.kategori).trim(), batas: p.batas, bulan: p.bulan || null, created_at: '2026-12-21 10:00:00', updated_at: '2026-12-21 10:00:00' };
        db.anggaran.push(a);
        return balas(a);
      }
      if (method === 'anggaranHapus') {
        const i = db.anggaran.findIndex((x) => x.id === p.id);
        if (i < 0) return gagal('NOT_FOUND', 'Anggaran tidak ditemukan');
        db.anggaran.splice(i, 1);
        return balas({ id: p.id });
      }
      if (method === 'aturanList') {
        // Urutan evaluasi sama seperti Rust: prioritas DESC, id ASC.
        const arr = db.aturan.slice().sort((x, y) => y.prioritas - x.prioritas || x.id - y.id);
        return balas(arr.map((a) => Object.assign({}, a)));
      }
      if (method === 'aturanSimpan') {
        if (!p.pola || !String(p.pola).trim()) return gagal('INVALID_INPUT', 'Pola wajib diisi');
        if (!p.kategori || !String(p.kategori).trim()) return gagal('INVALID_INPUT', 'Kategori wajib diisi');
        if (p.prioritas != null && (p.prioritas < 0 || p.prioritas > 9999)) return gagal('INVALID_INPUT', 'Prioritas harus 0–9999');
        const pola = String(p.pola).trim();
        const bentrok = db.aturan.find((a) => a.pola.toLowerCase() === pola.toLowerCase());
        if (bentrok && bentrok.id !== p.id) return gagal('INVALID_INPUT', 'Aturan untuk pola ' + pola + ' sudah ada');
        if (p.id != null) {
          const a = db.aturan.find((x) => x.id === p.id);
          if (!a) return gagal('NOT_FOUND', 'Aturan tidak ditemukan');
          Object.assign(a, { pola: pola, kategori: String(p.kategori).trim(), prioritas: p.prioritas || 0, aktif: p.aktif !== false });
          return balas(a);
        }
        const a = { id: window.__nextId++, pola: pola, kategori: String(p.kategori).trim(), prioritas: p.prioritas || 0, aktif: p.aktif !== false, created_at: '2026-12-21 10:00:00', updated_at: '2026-12-21 10:00:00' };
        db.aturan.push(a);
        return balas(a);
      }
      if (method === 'aturanHapus') {
        const i = db.aturan.findIndex((x) => x.id === p.id);
        if (i < 0) return gagal('NOT_FOUND', 'Aturan tidak ditemukan');
        db.aturan.splice(i, 1);
        return balas({ id: p.id });
      }
      if (method === 'backupDaftar') {
        if (!p.dir) return gagal('INVALID_INPUT', 'Direktori backup harus path absolut');
        if (sk.backupError) return gagal('IO_ERROR', sk.backupError);
        return balas(db.backup.slice());
      }
      if (method === 'backupBuat') {
        if (!p.dir) return gagal('INVALID_INPUT', 'Direktori backup harus path absolut');
        if (sk.backupError) return gagal('IO_ERROR', sk.backupError);
        const b = { nama: 'keuangan-20261221-1000.db', ukuran: 40960, waktu: 1797843600 };
        db.backup.unshift(b);
        return balas(b);
      }
      if (method === 'backupPulihkan') {
        if (!db.backup.some((b) => b.nama === p.nama)) return gagal('NOT_FOUND', 'Backup tidak ditemukan');
        if (sk.pulihError) return gagal('INVALID_INPUT', sk.pulihError);
        return balas({ nama: p.nama, ukuran: 40960, waktu: 1797843600 });
      }
      if (method === 'backupHapus') {
        const i = db.backup.findIndex((b) => b.nama === p.nama);
        if (i < 0) return gagal('NOT_FOUND', 'Backup tidak ditemukan');
        return balas(db.backup.splice(i, 1)[0]);
      }
      // Target tabungan: rumus sama seperti Rust (tersimpan di-cap, persen 1 desimal half up).
      if (method === 'targetList' || method === 'targetSimpan' || method === 'targetHapus' || method === 'targetSetor' || method === 'targetSetorHapus') {
        const hariIni = p.tanggal || window.__TANGGAL_UJI__ || '2026-12-20';
        const tampilTg = (t) => {
          const setoran = t.setoran.slice().sort((a, b) => String(b.tanggal).localeCompare(String(a.tanggal)) || b.id - a.id);
          let mentah = 0;
          if (t.simpanan_id != null) {
            const sp = db.simpanan.find((s) => s.id === t.simpanan_id);
            mentah = sp ? sp.pokok : 0;
          } else {
            mentah = setoran.reduce((a, s) => a + s.nominal, 0);
          }
          const tersimpan = Math.min(mentah, t.nominal_target);
          const tercapai = tersimpan >= t.nominal_target;
          const sisa = t.nominal_target - tersimpan;
          const sepuluh = Math.floor((tersimpan * 1000 + Math.floor(t.nominal_target / 2)) / t.nominal_target);
          const persen = Math.min(1000, sepuluh) / 10;
          let perkiraan = null, hariLagi = null;
          if (!tercapai && t.simpanan_id == null && mentah > 0) {
            const pertama = setoran.map((s) => s.tanggal).sort()[0] || hariIni;
            const berlalu = Math.max(1, bedaHari(pertama, hariIni));
            const laju = mentah / berlalu;
            hariLagi = Math.max(1, Math.ceil(sisa / laju));
            perkiraan = tambahHari(hariIni, hariLagi);
          }
          const sp = t.simpanan_id != null ? db.simpanan.find((s) => s.id === t.simpanan_id) : null;
          return Object.assign({}, t, { simpanan: sp ? sp.nama : null, tersimpan, terkumpul: mentah, sisa, persen, tercapai, perkiraan_tanggal: perkiraan, hari_lagi: hariLagi, setoran });
        };
        if (method === 'targetList') {
          if (sk.targetError) return gagal('DB_ERROR', sk.targetError);
          const urut = db.target.slice().sort((a, b) => (b.aktif ? 1 : 0) - (a.aktif ? 1 : 0) || b.id - a.id);
          return balas({ hari_ini: hariIni, items: urut.map(tampilTg) });
        }
        if (method === 'targetSimpan') {
          if (!String(p.nama || '').trim()) return gagal('INVALID_INPUT', 'Nama target wajib diisi');
          if (!(p.nominal_target > 0)) return gagal('INVALID_INPUT', 'Nominal target harus lebih dari 0');
          if (p.simpanan_id != null && !db.simpanan.some((s) => s.id === p.simpanan_id)) return gagal('INVALID_INPUT', 'Simpanan sumber tidak ditemukan');
          if (p.id != null) {
            const t = db.target.find((x) => x.id === p.id);
            if (!t) return gagal('NOT_FOUND', 'Target tidak ditemukan');
            Object.assign(t, {
              nama: String(p.nama).trim(), nominal_target: p.nominal_target,
              tanggal_target: p.tanggal_target || null, simpanan_id: p.simpanan_id == null ? null : p.simpanan_id,
              aktif: p.aktif === undefined ? t.aktif : !!p.aktif
            });
            return balas(t);
          }
          const t = {
            id: window.__nextId++, nama: String(p.nama).trim(), nominal_target: p.nominal_target,
            tanggal_target: p.tanggal_target || null, simpanan_id: p.simpanan_id == null ? null : p.simpanan_id,
            aktif: p.aktif === undefined ? true : !!p.aktif,
            created_at: '2026-12-21T00:00:00Z', updated_at: '2026-12-21T00:00:00Z', setoran: []
          };
          db.target.push(t);
          return balas(t);
        }
        if (method === 'targetHapus') {
          const i = db.target.findIndex((x) => x.id === p.id);
          if (i < 0) return gagal('NOT_FOUND', 'Target tidak ditemukan');
          db.target.splice(i, 1);
          return balas({ id: p.id });
        }
        if (method === 'targetSetor') {
          const t = db.target.find((x) => x.id === p.target_id);
          if (!t) return gagal('NOT_FOUND', 'Target tidak ditemukan');
          if (!(p.nominal > 0)) return gagal('INVALID_INPUT', 'Nominal harus lebih dari 0');
          const s = { id: window.__nextId++, target_id: t.id, nominal: p.nominal, tanggal: p.tanggal || hariIni, created_at: '2026-12-21T00:00:00Z' };
          t.setoran.push(s);
          return balas(s);
        }
        const pemilik = db.target.find((t) => t.setoran.some((s) => s.id === p.id));
        if (!pemilik) return gagal('NOT_FOUND', 'Setoran tidak ditemukan');
        pemilik.setoran = pemilik.setoran.filter((s) => s.id !== p.id);
        return balas({ id: p.id });
      }
      // Utang/piutang: aturan sama dengan Rust (belum lunas dulu, total hanya belum lunas).
      if (method === 'utangList' || method === 'utangSimpan' || method === 'utangHapus' || method === 'utangLunasi') {
        // Mock hidup di halaman: tidak boleh menyentuh variabel modul Node.
        const hariIni = p.tanggal || sk.hariIni || window.__TANGGAL_UJI__ || '2026-12-20';
        const statusJatuh = (u) => {
          if (u.lunas || !u.jatuh_tempo) return { hari_ke_jatuh_tempo: null, status_jatuh_tempo: null };
          const h = bedaHari(hariIni, u.jatuh_tempo);
          return { hari_ke_jatuh_tempo: h, status_jatuh_tempo: h < 0 ? 'lewat' : h <= 7 ? 'dekat' : 'aman' };
        };
        const urut = (a, b) => (a.lunas - b.lunas) || ((a.jatuh_tempo === null) - (b.jatuh_tempo === null)) ||
          String(a.jatuh_tempo || '').localeCompare(String(b.jatuh_tempo || '')) || b.id - a.id;
        if (method === 'utangList') {
          if (sk.utangError) return gagal('DB_ERROR', sk.utangError);
          const semua = db.utang.slice().sort(urut);
          const items = semua.map((u) => Object.assign({}, u, statusJatuh(u)));
          const r = { piutang: 0, utang: 0, saldo: 0, dekat_jatuh_tempo: 0 };
          semua.filter((u) => !u.lunas).forEach((u) => {
            if (u.arah === 'piutang') r.piutang += u.nominal; else r.utang += u.nominal;
            const st = statusJatuh(u);
            if (st.hari_ke_jatuh_tempo !== null && st.hari_ke_jatuh_tempo <= 7) r.dekat_jatuh_tempo++;
          });
          r.saldo = r.piutang - r.utang;
          return balas({ hari_ini: hariIni, items: items, ringkasan: r });
        }
        if (method === 'utangSimpan') {
          if (!String(p.nama_pihak || '').trim()) return gagal('INVALID_INPUT', 'Nama pihak wajib diisi');
          if (!(p.nominal > 0)) return gagal('INVALID_INPUT', 'Nominal harus lebih dari 0');
          if (p.arah !== 'piutang' && p.arah !== 'utang') return gagal('INVALID_INPUT', "Arah harus 'piutang' atau 'utang'");
          if (p.jatuh_tempo && p.jatuh_tempo < p.tanggal) return gagal('INVALID_INPUT', 'Jatuh tempo tidak boleh sebelum tanggal');
          if (p.id != null) {
            const u = db.utang.find((x) => x.id === p.id);
            if (!u) return gagal('NOT_FOUND', 'Utang tidak ditemukan');
            Object.assign(u, p, { catatan: p.catatan || '' });
            return balas(u);
          }
          const u = Object.assign({ lunas: false, tanggal_lunas: null, catatan: '' }, p, { id: window.__nextId++ });
          db.utang.push(u);
          return balas(u);
        }
        if (method === 'utangLunasi') {
          const u = db.utang.find((x) => x.id === p.id);
          if (!u) return gagal('NOT_FOUND', 'Utang tidak ditemukan');
          const mau = p.lunas !== false;
          if (u.lunas !== mau) {
            u.lunas = mau;
            u.tanggal_lunas = mau ? (p.tanggal || hariIni) : null;
          }
          return balas(u);
        }
        const i = db.utang.findIndex((x) => x.id === p.id);
        if (i < 0) return gagal('NOT_FOUND', 'Utang tidak ditemukan');
        db.utang.splice(i, 1);
        return balas({ id: p.id });
      }
      if (method === 'exportCsv') {
        if (sk.exportError) return gagal('IO_ERROR', sk.exportError);
        if (!p.dest || p.dest.charAt(0) !== '/') return gagal('INVALID_INPUT', 'Path harus absolut');
        return balas({ path: p.dest, rows: { akun: 4, transaksi: 15, emas: db.emas.length, harga_emas: 1, notif_usulan: db.usulan.length } });
      }
      // Laporan bulanan (M6): angka dari sk.laporan (per bulan) atau dihitung
      // dari sk.laporanKat/sk.laporanTren. Rumus sama seperti Rust: persen ke
      // bawah, pemasukan 0 → persen null.
      if (method === 'laporanBulan') {
        if (sk.laporanError) return gagal('DB_ERROR', sk.laporanError);
        if (!/^\d{4}-\d{2}$/.test(String(p.bulan))) return gagal('INVALID_INPUT', 'Bulan wajib berformat YYYY-MM');
        if (sk.laporan && sk.laporan[p.bulan]) return balas(sk.laporan[p.bulan]);
        const kat = (sk.laporanKat || []).map((k) => Object.assign({}, k));
        const masuk = sk.laporanMasuk || 0;
        const keluar = kat.reduce((t, k) => t + k.jumlah, 0);
        const persen = (n) => (masuk > 0 ? Math.floor((n * 100) / masuk) : null);
        kat.forEach((k) => { k.persen = persen(k.jumlah); });
        kat.sort((a, b) => b.jumlah - a.jumlah || a.kategori.toLowerCase().localeCompare(b.kategori.toLowerCase()));
        const tren = [];
        let b = p.bulan;
        for (let i = 5; i >= 0; i--) {
          const d = new Date(Date.UTC(parseInt(b.slice(0, 4), 10), parseInt(b.slice(5, 7), 10) - 1 - i, 1));
          tren.push({ bulan: d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2), pemasukan: 0, pengeluaran: 0 });
        }
        const akhir = tren[tren.length - 1];
        akhir.pemasukan = masuk;
        akhir.pengeluaran = keluar;
        const pd = new Date(Date.UTC(parseInt(p.bulan.slice(0, 4), 10), parseInt(p.bulan.slice(5, 7), 10) - 2, 1));
        const bulanLalu = pd.getUTCFullYear() + '-' + ('0' + (pd.getUTCMonth() + 1)).slice(-2);
        const se = sk.laporanSebelum || {};
        const seMasuk = se.pemasukan || 0;
        const seKeluar = se.pengeluaran || 0;
        return balas({ bulan: p.bulan, pemasukan: masuk, pengeluaran: keluar, saldo: masuk - keluar,
          sebelum: { bulan: bulanLalu, pemasukan: seMasuk, pengeluaran: seKeluar, saldo: seMasuk - seKeluar },
          persen_keluar: persen(keluar), kategori: kat, tren: tren });
      }
      if (method === 'laporanCsv') {
        if (sk.laporanCsvError) return gagal('IO_ERROR', sk.laporanCsvError);
        if (!p.dest || p.dest.charAt(0) !== '/') return gagal('INVALID_INPUT', 'Path harus absolut');
        if (!/^\d{4}-\d{2}$/.test(String(p.bulan))) return gagal('INVALID_INPUT', 'Bulan wajib berformat YYYY-MM');
        return balas({ path: p.dest, kategori: (sk.laporanKat || []).length, tren: 6 });
      }
      if (method === 'berulangList' || method === 'berulangJatuhTempo') {
        if (sk.berulangError) return gagal('DB_ERROR', sk.berulangError);
        const hari = p.tanggal || '2026-12-20';
        const beda = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
        const daftar = () => db.berulang.map((b) => Object.assign({}, b, { hari_lagi: beda(hari, b.tanggal_berikutnya) }));
        if (method === 'berulangList') return balas({ hari_ini: hari, items: daftar() });
        const batas = tambahHari(hari, 14);
        const items = daftar().filter((b) => b.aktif && b.tanggal_berikutnya <= batas)
          .sort((a, b) => (a.tanggal_berikutnya === b.tanggal_berikutnya ? a.id - b.id : (a.tanggal_berikutnya < b.tanggal_berikutnya ? -1 : 1)));
        return balas({ tanggal: hari, batas: batas, jendela_hari: 14, items: items });
      }
      if (method === 'berulangSimpan') {
        if (!p.nama) return gagal('INVALID_INPUT', 'Nama template wajib diisi');
        if (!(p.nominal > 0)) return gagal('INVALID_INPUT', 'Nominal harus lebih dari 0');
        if (['bulanan', 'mingguan', 'tahunan'].indexOf(p.jadwal) < 0) return gagal('INVALID_INPUT', "Jadwal harus 'bulanan', 'mingguan', atau 'tahunan'");
        const akun = (sk.akun || []).find((a) => a.id === p.akun_id);
        if (!akun) return gagal('INVALID_INPUT', 'Akun tidak ditemukan');
        const patokan = parseInt(String(p.tanggal_berikutnya).slice(8, 10), 10);
        if (p.id != null) {
          const b = db.berulang.find((x) => x.id === p.id);
          if (!b) return gagal('NOT_FOUND', 'Template tidak ditemukan');
          Object.assign(b, p, { akun: akun.nama, hari_patokan: patokan });
          return balas(Object.assign({}, b));
        }
        const b = Object.assign({ id: window.__nextId++, hari_patokan: patokan, terakhir_dibuat: null, created_at: '2026-12-21 10:00:00', updated_at: '2026-12-21 10:00:00', akun: akun.nama }, p, { aktif: p.aktif !== false });
        db.berulang.push(b);
        return balas(Object.assign({}, b));
      }
      if (method === 'berulangHapus') {
        const i = db.berulang.findIndex((x) => x.id === p.id);
        if (i < 0) return gagal('NOT_FOUND', 'Template tidak ditemukan');
        db.berulang.splice(i, 1);
        return balas({ id: p.id });
      }
      if (method === 'berulangCatat') {
        const b = db.berulang.find((x) => x.id === p.id);
        if (!b) return gagal('NOT_FOUND', 'Template tidak ditemukan');
        if (!b.aktif) return gagal('INVALID_INPUT', 'Template berulang tidak aktif');
        const tanggal = p.tanggal || b.tanggal_berikutnya;
        if (b.terakhir_dibuat === tanggal) return gagal('DUPLICATE', 'Tagihan ' + tanggal + ' untuk "' + b.nama + '" sudah dicatat');
        const tx = { id: window.__nextId++, jenis: b.arah, nominal: b.nominal, kategori: b.kategori, akun_id: b.akun_id, tanggal: tanggal, catatan: b.nama, sumber: 'manual' };
        db.tx.push(tx);
        b.tanggal_berikutnya = majuJadwal(b.jadwal, tanggal, b.hari_patokan);
        b.terakhir_dibuat = tanggal;
        return balas({ transaksi: tx, berulang: Object.assign({}, b) });
      }
      return gagal('UNKNOWN_METHOD', 'mock: ' + method);
    },
  };
  // Build lama tanpa helper Java: method memang tidak ada.
  if (sk.pathBackup === false) delete window.NativeBridge.pathBackupDir;
  const asli = window.setTimeout;
  window.setTimeout = function (fn, ms) {
    if (ms === 30) { (window.__antre = window.__antre || []).push(fn); return 0; }
    return asli.apply(window, arguments);
  };
  window.__jalankanMuat = function () {
    // Antrean bisa berisi callback lama (mis. muat Beranda yang sudah dibatalkan
    // clearTimeout): jalankan semuanya berurutan sampai habis.
    for (let i = 0; i < 20; i++) {
      const f = (window.__antre || []).shift();
      if (!f) return;
      f();
    }
  };
};

async function halamanM3c(browser, sk, viewport) {
  sk = Object.assign({ harga: HARGA, emas: EMAS, usulan: USULAN, akun: AKUN, ringkasan: RINGKASAN, simpanan: SIMPANAN, utang: UTANG, target: [], anggaran: ANGGARAN, pakai: PAKAI }, sk || {});
  const page = await browser.newPage({ viewport: viewport || { width: 360, height: 640 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  // Tanggal "hari ini" dikunci lewat window.__TANGGAL_UJI__ (dibaca app.js di hariIni()),
  // supaya test tidak bergantung tanggal sistem. Blok Simpanan memakainya (TANGGAL_UJI).
  const tanggal = sk.tanggalUji !== undefined ? sk.tanggalUji : TANGGAL_UJI;
  if (tanggal) await page.addInitScript((t) => { window.__TANGGAL_UJI__ = t; }, tanggal);
  await page.addInitScript(MOCK_M3C, sk);
  await page.goto(INDEX);
  await page.waitForLoadState('load');
  return { page, errors };
}

async function ujiBeranda(browser) {
  console.log('\n== Beranda: data lengkap (360×640) ==');
  {
    const { page, errors } = await halamanBaru(browser, 'data');
    await page.evaluate(() => window.__jalankanMuat());

    sama('total kekayaan', (await ambil(page, 'totalKekayaan')).teks, 'Rp73.938.800');
    sama('meta total', (await ambil(page, 'totalMeta')).teks.split(', per ')[0], 'Dompet + emas + simpanan');
    sama('rincian total', (await ambil(page, 'totalRincian')).teks,
      'Dompet Rp22.095.000 · Emas Rp36.635.000 · Simpanan Rp15.208.800');
    ok('rincian tampil', (await ambil(page, 'totalRincian')).tampil);
    const akun = await page.evaluate(() => [...document.querySelectorAll('#acctRows .acct__row')].map((r) => [...r.children].map((c) => c.textContent.trim()).join(' ')));
    sama('jumlah akun', akun.length, 4);
    sama('akun 1', akun[0], 'blu Rp12.345.000');
    sama('akun 4', akun[3], 'Tunai Rp4.200.000');
    sama('saldo total', (await ambil(page, 'dompetTotal')).teks, 'Rp22.095.000');
    sama('gram emas', (await ambil(page, 'emasGram')).teks, '17 g');
    sama('nilai emas', (await ambil(page, 'emasNilai')).teks, 'Rp36.635.000');
    sama('modal emas', (await ambil(page, 'emasModal')).teks, 'Rp35.270.000');
    const sel = await ambil(page, 'emasSelisih');
    sama('selisih emas', sel.teks, '+Rp1.365.000 (+3,87%)');
    ok('selisih berwarna naik', /(^| )up( |$)/.test(sel.kelas), sel.kelas);
    const harga = await ambil(page, 'emasHarga');
    ok('harga tampil', harga.tampil);
    ok('harga beli/buyback', harga.teks.includes('Rp2.293.800') && harga.teks.includes('Rp2.155.000'), harga.teks);
    ok('sumber harga', (await ambil(page, 'emasSumber')).teks.includes('UBS Lifestyle'));
    ok('alert tanpa harga sembunyi', !(await ambil(page, 'emasTanpaHarga')).tampil);
    sama('pemasukan', (await ambil(page, 'sumMasuk')).teks, '+Rp12.376.000');
    sama('pengeluaran', (await ambil(page, 'sumKeluar')).teks, '−Rp4.461.000');
    sama('sisa', (await ambil(page, 'sumSisa')).teks, '+Rp7.915.000');
    sama('judul bulan', (await ambil(page, 'bulanJudul')).teks, 'Desember 2026');
    const strip = await ambil(page, 'notifStrip');
    ok('strip notif tampil', strip.tampil);
    ok('isi strip 3', strip.teks.includes('3 usulan transaksi'), strip.teks);
    sama('badge appbar', (await ambil(page, 'bellBadge')).teks, '3');
    sama('badge tab', (await ambil(page, 'tabBadge')).teks, '3');
    // Judul "Keuangan" di appbar Beranda TAMPIL (koreksi 22 Des: yang dihapus title bar
    // native Android, bukan judul appbar web). Tata letak: judul kiri, ikon kanan.
    const bar = await page.evaluate(() => {
      const b = document.querySelector('#scr-beranda .appbar');
      const t = b ? b.querySelector('.appbar__title') : null;
      const ikon = b ? [...b.querySelectorAll('.iconbtn')] : [];
      const rb = b ? b.getBoundingClientRect() : null;
      return {
        judul: t ? t.textContent : null,
        jumlahJudul: document.querySelectorAll('#scr-beranda .appbar__title, #scr-beranda h1').length,
        urutan: b ? [...b.children].map((el) => el.tagName.toLowerCase()) : [],
        tautan: ikon.map((a) => a.getAttribute('href')),
        label: document.getElementById('scr-beranda').getAttribute('aria-label'),
        judulKiri: t ? t.getBoundingClientRect().left : null,
        ikonKiri: ikon.length ? Math.min(...ikon.map((a) => a.getBoundingClientRect().left)) : null,
        ikonKanan: ikon.length ? Math.max(...ikon.map((a) => a.getBoundingClientRect().right)) : null,
        appbarKanan: rb ? rb.right : null,
      };
    });
    sama('judul appbar Beranda', [bar.judul, bar.jumlahJudul], ['Sceatt', 1]);
    sama('urutan appbar: judul lalu ikon', bar.urutan, ['h1', 'a', 'a']);
    sama('ikon appbar tetap', bar.tautan, ['#/notifikasi', '#/pengaturan']);
    sama('label layar Beranda', bar.label, 'Beranda');
    ok('judul di kiri, ikon di kanan', bar.judulKiri < bar.ikonKiri && Math.abs(bar.appbarKanan - bar.ikonKanan) <= 8, JSON.stringify(bar));
    const pos = await page.evaluate(() => {
      const b = document.querySelector('#scr-beranda .appbar').getBoundingClientRect();
      const h = document.querySelector('#scr-beranda .hero').getBoundingClientRect();
      return { appbarTinggi: b.height, appbarBawah: b.bottom, heroAtas: h.top };
    });
    ok('appbar Beranda 56 px', Math.abs(pos.appbarTinggi - 56) <= 0.6, JSON.stringify(pos));
    ok('konten mulai tepat di bawah appbar (16 px)', Math.abs(pos.heroAtas - pos.appbarBawah - 16) <= 0.6, JSON.stringify(pos));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));

    const cek = await page.evaluate(CEK_HALAMAN);
    ok('overflow horizontal 0', cek.overflow.length === 0, cek.overflow.join('; '));
    ok('target sentuh ≥44', cek.sentuh.length === 0, cek.sentuh.join('; '));
    ok('font ≤4 ukuran', cek.font.length <= 4, cek.font.join(','));
    ok('font dari skala', cek.font.every((f) => ['15px', '18px', '22px', '27px'].includes(f)), cek.font.join(','));
    ok('radius ≤3', cek.radius.length <= 3, cek.radius.join(','));
    ok('shadow ≤1', cek.shadow.length <= 1, cek.shadow.join('; '));
    ok('kontras teks ≥4,5', cek.kontras.length === 0, cek.kontras.join('; '));
    ok('teks ≥15px', cek.teksKecil.length === 0, cek.teksKecil.join('; '));
    await page.close();
  }

  console.log('\n== Beranda: notif 0 ==');
  {
    const { page, errors } = await halamanBaru(browser, 'notif-0');
    await page.evaluate(() => window.__jalankanMuat());
    ok('strip notif sembunyi', !(await ambil(page, 'notifStrip')).tampil);
    ok('badge appbar sembunyi', !(await ambil(page, 'bellBadge')).tampil);
    ok('badge tab sembunyi', !(await ambil(page, 'tabBadge')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Beranda: banner izin notifikasi belum aktif ==');
  {
    // NativeBridge tanpa helper izin = izinNotifAktif() false (seperti HP yang belum mengaktifkan).
    const { page, errors } = await halamanBaru(browser, 'data');
    await page.evaluate(() => window.__jalankanMuat());
    const iz = await ambil(page, 'izinStrip');
    ok('banner izin tampil', iz.tampil);
    ok('banner izin menyebut akses notifikasi', iz.teks.includes('Akses notifikasi'), iz.teks);
    sama('banner izin menuju layar notifikasi', await page.evaluate(() => document.getElementById('izinStrip').getAttribute('href')), '#/notifikasi');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Beranda: emas tanpa harga ==');
  {
    const { page, errors } = await halamanBaru(browser, 'tanpa-harga');
    await page.evaluate(() => window.__jalankanMuat());
    ok('alert harga tampil', (await ambil(page, 'emasTanpaHarga')).tampil);
    sama('nilai emas kosong', (await ambil(page, 'emasNilai')).teks, '—');
    ok('selisih sembunyi', !(await ambil(page, 'emasSelisih')).tampil);
    ok('harga sembunyi', !(await ambil(page, 'emasHarga')).tampil);
    sama('gram tetap', (await ambil(page, 'emasGram')).teks, '17 g');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Beranda: kosong ==');
  {
    const { page, errors } = await halamanBaru(browser, 'kosong');
    await page.evaluate(() => window.__jalankanMuat());
    ok('state kosong tampil', (await ambil(page, 'berandaKosong')).tampil);
    ok('kartu data sembunyi', !(await ambil(page, 'berandaData')).tampil);
    sama('total Rp0', (await ambil(page, 'totalKekayaan')).teks, 'Rp0');
    sama('meta kosong', (await ambil(page, 'totalMeta')).teks, 'Dompet, emas, dan simpanan belum diisi');
    ok('rincian sembunyi saat kosong', !(await ambil(page, 'totalRincian')).tampil);
    ok('quick action tampil', (await ambil(page, 'berandaQuick')).tampil);
    const cek = await page.evaluate(CEK_HALAMAN);
    ok('overflow 0 (kosong)', cek.overflow.length === 0, cek.overflow.join('; '));
    ok('target sentuh ≥44 (kosong)', cek.sentuh.length === 0, cek.sentuh.join('; '));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Beranda: loading lalu error ==');
  {
    const { page } = await halamanBaru(browser, 'data');
    const awal = await page.evaluate(() => ({
      loading: !!document.getElementById('berandaLoading').offsetHeight,
      data: !!document.getElementById('berandaData').offsetHeight,
      skel: !!document.querySelector('#totalKekayaan .skel'),
      meta: document.getElementById('totalMeta').textContent,
    }));
    ok('loading tampil', awal.loading);
    ok('data belum tampil', !awal.data);
    ok('skeleton total', awal.skel);
    sama('meta memuat', awal.meta, 'Memuat…');
    await page.evaluate(() => window.__jalankanMuat());
    ok('data tampil setelah muat', !!(await ambil(page, 'berandaData')).tampil);
    await page.close();
  }
  {
    const { page, errors } = await halamanBaru(browser, 'error');
    await page.evaluate(() => window.__jalankanMuat());
    const err = await ambil(page, 'berandaError');
    ok('error tampil', err.tampil);
    ok('pesan error', err.teks.includes('Gagal baca database'), err.teks);
    sama('total saat error', (await ambil(page, 'totalKekayaan')).teks, '—');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
}

async function halamanDompet(browser, opsi, viewport) {
  opsi = opsi || {};
  const page = await browser.newPage({ viewport: viewport || { width: 360, height: 640 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(MOCK_DOMPET, {
    akun: opsi.akun || AKUN,
    tx: opsi.tx || TX,
    ringkasan: RINGKASAN,
    error: opsi.error || null,
    menu: opsi.menu || null,
  });
  await page.goto(INDEX);
  await page.waitForLoadState('load');
  return { page, errors };
}

const barisTx = (page) => page.evaluate(() => [...document.querySelectorAll('#txList .row')].map((r) => ({
  judul: r.querySelector('.row__title').textContent,
  meta: [...r.querySelectorAll('.row__meta span')].map((s) => s.textContent),
  amt: r.querySelector('.row__amt').textContent,
  kelas: r.querySelector('.row__amt').className,
  href: r.getAttribute('href'),
})));

const panggilan = (page) => page.evaluate(() => window.__panggilan || []);

const klikChip = (page, grup, teks) => page.evaluate(([g, t]) => {
  const c = [...document.querySelectorAll('#' + g + ' .chip')].find((x) => x.textContent.trim() === t);
  if (!c) throw new Error('chip tidak ada: ' + t);
  c.click();
}, [grup, teks]);

const bukaRute = async (page, hash) => {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForTimeout(30);
};

// Layar Emas saat dibuka memanggil hargaEmas {paksa:false} lewat setTimeout(30).
// Jalankan antrean itu dulu lalu bersihkan log supaya hitungan panggilan per aksi bersih.
const bukaEmas = async (page) => {
  await bukaRute(page, '#/emas');
  await page.evaluate(() => window.__jalankanMuat());
  await page.evaluate(() => { window.__panggilan = []; });
};

async function ujiDompet(browser) {
  console.log('\n== Dompet: daftar + saldo akun ==');
  {
    const { page, errors } = await halamanDompet(browser);
    await bukaRute(page, '#/domota');
    await bukaRute(page, '#/dompet');
    await page.selectOption('#fBulan', '2026-12');

    sama('saldo total akun', (await ambil(page, 'dompetSaldoTotal')).teks, 'Rp22.095.000');
    const akun = await page.evaluate(() => [...document.querySelectorAll('#dompetAcctRows .acct__row')].map((r) => r.textContent.trim()));
    sama('jumlah akun', akun.length, 4);
    sama('akun 1', akun[0], 'bluRp12.345.000');
    sama('akun 3', akun[2], 'GoPayRp550.000');

    const baris = await barisTx(page);
    sama('jumlah baris Desember', baris.length, 3);
    sama('baris 1 judul', baris[0].judul, 'Makan');
    sama('baris 1 meta', baris[0].meta, ['blu', '18 Des 2026']);
    sama('baris 1 nominal', baris[0].amt, '−Rp45.000');
    ok('baris 1 warna keluar', /(^| )down( |$)/.test(baris[0].kelas), baris[0].kelas);
    sama('baris 1 tautan', baris[0].href, '#/dompet/11');
    sama('baris 2 nominal', baris[1].amt, '+Rp8.500.000');
    ok('baris 2 warna masuk', /(^| )up( |$)/.test(baris[1].kelas), baris[1].kelas);
    ok('state kosong sembunyi', !(await ambil(page, 'txKosong')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Dompet: menu fitur (varian A) ==');
  {
    const { page, errors } = await halamanDompet(browser, { menu: MENU_FITUR });
    await page.evaluate(() => { window.__TANGGAL_UJI__ = '2026-12-20'; });
    await bukaRute(page, '#/dompet');
    const kartu = await page.evaluate(() => [...document.querySelectorAll('#menuFitur .va-tile')].map((a) => ({
      judul: a.querySelector('.va-tile__t').textContent,
      angka: a.querySelector('.va-tile__m').textContent,
      kelas: a.querySelector('.va-tile__m').className,
      href: a.getAttribute('href'),
      pelat: !!a.querySelector('.plate svg'),
      chev: !!a.querySelector('.va-tile__chev'),
    })));
    sama('6 kartu', kartu.length, 6);
    sama('judul kartu', kartu.map((k) => k.judul), ['Simpanan', 'Anggaran', 'Target', 'Berulang', 'Utang & piutang', 'Laporan']);
    sama('tautan kartu', kartu.map((k) => k.href), ['#/simpanan', '#/anggaran', '#/target', '#/berulang', '#/utang', '#/laporan']);
    sama('angka kartu', kartu.map((k) => k.angka),
      ['Rp15.208.800', 'Sisa Rp1.200.000', '2 aktif', '4 aktif', 'Neto +Rp800.000', 'Desember 2026']);
    ok('Simpanan emas', /(^| )gold( |$)/.test(kartu[0].kelas), kartu[0].kelas);
    ok('neto positif hijau', /(^| )up( |$)/.test(kartu[4].kelas), kartu[4].kelas);
    ok('semua kartu berpelat ikon', kartu.every((k) => k.pelat));
    ok('semua kartu berchevron', kartu.every((k) => k.chev));

    const panggil = await panggilan(page);
    const isi = (m) => (panggil.filter((p) => p[0] === m).pop() || [])[1];
    sama('payload simpananList', isi('simpananList'), { tanggal: '2026-12-20' });
    sama('payload statusAnggaran', isi('statusAnggaran'), { bulan: '2026-12' });
    sama('payload targetList', isi('targetList'), { tanggal: '2026-12-20' });
    sama('payload berulangList', isi('berulangList'), { tanggal: '2026-12-20' });
    sama('payload utangList', isi('utangList'), { tanggal: '2026-12-20' });

    for (const h of ['#/simpanan', '#/anggaran', '#/target', '#/berulang', '#/utang', '#/laporan']) {
      await bukaRute(page, '#/dompet');
      await page.evaluate((x) => document.querySelector('#menuFitur .va-tile[href="' + x + '"]').click(), h);
      await page.waitForTimeout(30);
      sama('tap kartu → ' + h, await page.evaluate(() => location.hash), h);
    }
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Dompet: menu fitur tanpa sumber data → "-" ==');
  {
    const { page, errors } = await halamanDompet(browser);
    await page.evaluate(() => { window.__TANGGAL_UJI__ = '2026-12-20'; });
    await bukaRute(page, '#/dompet');
    const angka = await page.evaluate(() => [...document.querySelectorAll('#menuFitur .va-tile__m')].map((m) => m.textContent));
    sama('enam kartu tetap tampil', angka.length, 6);
    sama('sumber gagal → "-"', angka, ['-', '-', '-', '-', '-', 'Desember 2026']);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Dompet: menu fitur anggaran lewat + neto negatif ==');
  {
    const menu = Object.assign({}, MENU_FITUR, {
      anggaran: [{ id: 1, kategori: 'Makan', batas: 100000, terpakai: 150000, sisa: -50000, status: 'lewat', bulan: null }],
      utang: { hari_ini: '2026-12-20', items: [], ringkasan: { piutang: 0, utang: 200000, saldo: -200000, dekat_jatuh_tempo: 0 } },
    });
    const { page, errors } = await halamanDompet(browser, { menu });
    await page.evaluate(() => { window.__TANGGAL_UJI__ = '2026-12-20'; });
    await bukaRute(page, '#/dompet');
    const m = await page.evaluate(() => [...document.querySelectorAll('#menuFitur .va-tile__m')].map((x) => ({ teks: x.textContent, kelas: x.className })));
    sama('anggaran lewat', m[1].teks, 'Lewat Rp50.000');
    ok('kelas anggaran lewat merah', /(^| )down( |$)/.test(m[1].kelas), m[1].kelas);
    sama('neto negatif', m[4].teks, 'Neto −Rp200.000');
    ok('kelas neto negatif merah', /(^| )down( |$)/.test(m[4].kelas), m[4].kelas);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Dompet: filter akun ==');
  {
    const { page, errors } = await halamanDompet(browser);
    await bukaRute(page, '#/dompet');
    await page.selectOption('#fBulan', '2026-12');
    await klikChip(page, 'fAkun', 'Jago');
    const baris = await barisTx(page);
    sama('baris akun Jago', baris.length, 1);
    sama('judul baris Jago', baris[0].judul, 'Tagihan');
    const panggil = await panggilan(page);
    const terakhir = panggil.filter((p) => p[0] === 'transaksiList').pop();
    sama('payload filter akun', terakhir[1], { bulan: '2026-12', akun_id: 2 });

    await klikChip(page, 'fAkun', 'Semua');
    sama('kembali semua akun', (await barisTx(page)).length, 3);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Dompet: state kosong ==');
  {
    const { page, errors } = await halamanDompet(browser);
    await bukaRute(page, '#/dompet');
    await klikChip(page, 'fAkun', 'Tunai');
    sama('tidak ada baris', (await barisTx(page)).length, 0);
    ok('state kosong tampil', (await ambil(page, 'txKosong')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Dompet: form masuk valid → transaksiSimpan ==');
  {
    const { page, errors } = await halamanDompet(browser);
    await bukaRute(page, '#/dompet/baru/masuk');
    sama('judul form masuk', (await ambil(page, 'txFormTitle')).teks, 'Catat pemasukan');
    sama('seg masuk aktif', await page.evaluate(() => document.getElementById('segMasuk').getAttribute('aria-pressed')), 'true');
    await page.fill('#inNominal', '250000');
    await page.fill('#inKat', 'Bonus');
    await page.fill('#inTgl', '2026-12-15');
    await page.fill('#inCatatan', 'Bonus proyek');
    await klikChip(page, 'chipsAkun', 'blu');
    await page.click('#btnSimpanTx');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'transaksiSimpan');
    sama('sekali transaksiSimpan', simpan.length, 1);
    sama('payload simpan masuk', simpan[0][1], {
      jenis: 'masuk', nominal: 250000, kategori: 'Bonus', akun_id: 1,
      tanggal: '2026-12-15', catatan: 'Bonus proyek',
    });
    sama('kembali ke dompet', await page.evaluate(() => location.hash), '#/dompet');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Dompet: form keluar ==');
  {
    const { page, errors } = await halamanDompet(browser);
    await bukaRute(page, '#/dompet/baru/keluar');
    sama('judul form keluar', (await ambil(page, 'txFormTitle')).teks, 'Catat pengeluaran');
    await page.fill('#inNominal', '15000');
    await page.fill('#inKat', 'Makan');
    await klikChip(page, 'chipsAkun', 'GoPay');
    await page.click('#btnSimpanTx');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'transaksiSimpan');
    sama('payload keluar', simpan[0][1].jenis, 'keluar');
    sama('akun keluar', simpan[0][1].akun_id, 3);
    sama('nominal keluar', simpan[0][1].nominal, 15000);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Dompet: validasi klien ==');
  {
    const { page, errors } = await halamanDompet(browser);
    await bukaRute(page, '#/dompet/baru/keluar');

    await page.fill('#inNominal', '0');
    await page.fill('#inKat', 'Makan');
    await klikChip(page, 'chipsAkun', 'blu');
    await page.click('#btnSimpanTx');
    ok('nominal 0 → error', (await ambil(page, 'errNominal')).tampil);
    sama('pesan nominal 0', (await ambil(page, 'errNominalTxt')).teks, 'Nominal wajib angka dan lebih dari 0.');

    await page.fill('#inNominal', '-500');
    await page.click('#btnSimpanTx');
    ok('nominal negatif → error', (await ambil(page, 'errNominal')).tampil);

    await page.fill('#inNominal', '1000');
    await page.fill('#inKat', '   ');
    await page.click('#btnSimpanTx');
    ok('kategori kosong → error', (await ambil(page, 'errKat')).tampil);
    sama('pesan kategori', (await ambil(page, 'errKatTxt')).teks, 'Kategori wajib diisi.');

    await page.fill('#inKat', 'Makan');
    // form baru lagi supaya pilihan akun benar-benar kosong (state, bukan DOM)
    await bukaRute(page, '#/dompet');
    await bukaRute(page, '#/dompet/baru/keluar');
    // Isian sebelumnya masih ada sebagai draft dan memulihkan chip akun;
    // buang dulu supaya kasus "akun belum dipilih" benar-benar teruji.
    await page.evaluate(() => document.querySelector('#draftTx button').click());
    await page.fill('#inNominal', '1000');
    await page.fill('#inKat', 'Makan');
    await page.click('#btnSimpanTx');
    ok('akun kosong → error', (await ambil(page, 'errAkun')).tampil);
    sama('pesan akun', (await ambil(page, 'errAkunTxt')).teks, 'Pilih akun dulu.');

    const simpan = (await panggilan(page)).filter((p) => p[0] === 'transaksiSimpan');
    sama('tidak ada simpan saat tidak valid', simpan.length, 0);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Nominal: format diterima (tanpa pemisah, titik, koma desimal) ==');
  {
    const { page, errors } = await halamanDompet(browser);
    const kasus = [
      // [diketik, tampil di field, payload]
      ['5050000', '5.050.000', 5050000],
      ['5.050.000', '5.050.000', 5050000],
      ['5.050.000,50', '5.050.000,50', 5050001], // half up
      ['5050000,5', '5.050.000,5', 5050001],    // ,5 = 50 sen → naik
      ['5050000,49', '5.050.000,49', 5050000],  // ,49 → turun
      ['Rp5.050.000', '5.050.000', 5050000],
      ['45000,05', '45.000,05', 45000],
    ];
    for (const [ketik, tampil, nominal] of kasus) {
      await bukaRute(page, '#/dompet/baru/keluar');
      await page.fill('#inNominal', ketik);
      sama('tampil ' + ketik, await page.inputValue('#inNominal'), tampil);
      await page.fill('#inKat', 'Makan');
      await klikChip(page, 'chipsAkun', 'blu');
      await page.click('#btnSimpanTx');
      const simpan = (await panggilan(page)).filter((p) => p[0] === 'transaksiSimpan');
      sama('payload ' + ketik, simpan[simpan.length - 1][1].nominal, nominal);
      // angka yang dikirim integer, bukan string bertitik
      sama('payload bertipe number ' + ketik, typeof simpan[simpan.length - 1][1].nominal, 'number');
    }
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Nominal: format ditolak + pesan jelas ==');
  {
    const { page, errors } = await halamanDompet(browser);
    for (const salah of ['', 'abc', '-500', '5.05.0', '5,000,000', '5,123', '5.000,']) {
      await bukaRute(page, '#/dompet/baru/keluar');
      await page.fill('#inNominal', salah);
      await page.fill('#inKat', 'Makan');
      await klikChip(page, 'chipsAkun', 'blu');
      await page.click('#btnSimpanTx');
      ok('ditolak ' + JSON.stringify(salah), (await ambil(page, 'errNominal')).tampil);
      sama('tidak ada simpan ' + JSON.stringify(salah),
        (await panggilan(page)).filter((p) => p[0] === 'transaksiSimpan').length, 0);
    }
    sama('pesan error nominal', (await ambil(page, 'errNominalTxt')).teks, 'Nominal wajib angka dan lebih dari 0.');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Nominal: format hidup saat mengetik (titik ribuan otomatis) ==');
  {
    const { page, errors } = await halamanDompet(browser);
    await bukaRute(page, '#/dompet/baru/keluar');
    await page.click('#inNominal');
    // Ketik satu per satu, seperti pengguna.
    await page.type('#inNominal', '5050000');
    sama('ketik 5050000 → tampil', await page.inputValue('#inNominal'), '5.050.000');
    await page.type('#inNominal', ',5');
    sama('ketik ,5 → tampil', await page.inputValue('#inNominal'), '5.050.000,5');
    await page.fill('#inKat', 'Makan');
    await klikChip(page, 'chipsAkun', 'blu');
    await page.click('#btnSimpanTx');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'transaksiSimpan');
    sama('payload 5.050.000,5', simpan[0][1].nominal, 5050001);

    // Backspace: hapus 1 digit terakhir → format tetap benar.
    await bukaRute(page, '#/dompet/baru/keluar');
    await page.fill('#inNominal', '5050000');
    sama('isi awal', await page.inputValue('#inNominal'), '5.050.000');
    await page.press('#inNominal', 'Backspace');
    sama('backspace 1 digit', await page.inputValue('#inNominal'), '505.000');
    await page.press('#inNominal', 'Backspace');
    sama('backspace 2 digit', await page.inputValue('#inNominal'), '50.500');
    await page.press('#inNominal', 'Backspace');
    await page.press('#inNominal', 'Backspace');
    await page.press('#inNominal', 'Backspace');
    await page.press('#inNominal', 'Backspace');
    await page.press('#inNominal', 'Backspace');
    sama('backspace habis', await page.inputValue('#inNominal'), '');

    // Kursor di tengah: sisip "9" setelah digit pertama → tetap di posisi yang relevan.
    await page.fill('#inNominal', '1234567');
    sama('isi 7 digit', await page.inputValue('#inNominal'), '1.234.567');
    await page.press('#inNominal', 'Home');
    await page.press('#inNominal', 'ArrowRight');
    await page.type('#inNominal', '9');
    sama('sisip di tengah', await page.inputValue('#inNominal'), '19.234.567');

    // Tempel: "5050000" → diformat juga.
    await bukaRute(page, '#/dompet/baru/keluar');
    await page.evaluate(() => {
      const i = document.getElementById('inNominal');
      i.focus();
      i.value = '5050000';
      i.dispatchEvent(new Event('input', { bubbles: true }));
    });
    sama('tempel 5050000 → tampil', await page.inputValue('#inNominal'), '5.050.000');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Nominal: harga emas (form emas) ikut format yang sama ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/emas/baru');
    await page.fill('#inGram', '2');
    await page.type('#inHargaE', '5050000,50');
    sama('harga tampil', await page.inputValue('#inHargaE'), '5.050.000,50');
    await page.click('#btnSimpanEmas');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'emasSimpan');
    sama('harga payload (half up)', simpan[0][1].harga, 5050001);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Dompet: edit terisi ==');
  {
    const { page, errors } = await halamanDompet(browser);
    await bukaRute(page, '#/dompet/11');
    sama('judul edit', (await ambil(page, 'txFormTitle')).teks, 'Ubah transaksi');
    sama('nominal terisi', await page.inputValue('#inNominal'), '45.000');
    sama('kategori terisi', await page.inputValue('#inKat'), 'Makan');
    sama('tanggal terisi', await page.inputValue('#inTgl'), '2026-12-18');
    sama('catatan terisi', await page.inputValue('#inCatatan'), 'QRIS Warung Bu Sri');
    const chipAktif = await page.evaluate(() => {
      const a = [...document.querySelectorAll('#chipsAkun .chip[aria-pressed="true"]')].map((c) => c.textContent);
      const k = [...document.querySelectorAll('#chipsKat .chip[aria-pressed="true"]')].map((c) => c.textContent);
      return { a, k };
    });
    sama('chip akun terisi', chipAktif.a, ['blu']);
    sama('chip kategori terisi', chipAktif.k, ['Makan']);
    ok('tombol hapus tampil', (await ambil(page, 'txHapus')).tampil);

    await page.fill('#inNominal', '55000');
    await page.click('#btnSimpanTx');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'transaksiSimpan');
    sama('id ikut saat edit', simpan[0][1].id, 11);
    sama('nominal hasil edit', simpan[0][1].nominal, 55000);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Dompet: hapus dengan konfirmasi ==');
  {
    const { page, errors } = await halamanDompet(browser);
    await bukaRute(page, '#/dompet/11');
    ok('dialog tersembunyi awal', !(await ambil(page, 'dialog')).tampil);
    await page.click('#txHapus');
    ok('dialog konfirmasi tampil', (await ambil(page, 'dialog')).tampil);
    ok('judul dialog', (await ambil(page, 'dlgTitle')).teks.indexOf('Hapus') === 0);
    const belum = (await panggilan(page)).filter((p) => p[0] === 'transaksiHapus');
    sama('belum ada hapus sebelum konfirmasi', belum.length, 0);

    await page.evaluate(() => { [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent === 'Batal').click(); });
    ok('batal menutup dialog', !(await ambil(page, 'dialog')).tampil);

    await page.click('#txHapus');
    await page.evaluate(() => { [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent === 'Hapus').click(); });
    const hapus = (await panggilan(page)).filter((p) => p[0] === 'transaksiHapus');
    sama('sekali transaksiHapus', hapus.length, 1);
    sama('payload hapus', hapus[0][1], { id: 11 });
    sama('kembali ke dompet', await page.evaluate(() => location.hash), '#/dompet');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Dompet: error bridge ==');
  {
    const { page, errors } = await halamanDompet(browser, { error: 'Gagal baca database' });
    await bukaRute(page, '#/dompet');
    const err = await ambil(page, 'dompetError');
    ok('alert error tampil', err.tampil);
    ok('pesan error bridge', err.teks.includes('Gagal baca database'), err.teks);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  for (const [w, h] of [[360, 640], [412, 915]]) {
    console.log('\n== Dompet layout ' + w + '×' + h + ' ==');
    const { page, errors } = await halamanDompet(browser, { menu: MENU_FITUR }, { width: w, height: h });
    await bukaRute(page, '#/dompet');
    const cek = await page.evaluate(CEK_HALAMAN);
    ok('overflow 0', cek.overflow.length === 0, cek.overflow.join('; '));
    ok('sentuh ≥44', cek.sentuh.length === 0, cek.sentuh.join('; '));
    ok('kontras ≥4,5', cek.kontras.length === 0, cek.kontras.join('; '));
    ok('font dari skala', cek.font.every((f) => ['15px', '18px', '22px', '27px'].includes(f)), cek.font.join(','));
    ok('radius ≤3', cek.radius.length <= 3, cek.radius.join(','));
    ok('shadow ≤1', cek.shadow.length <= 1, cek.shadow.join('; '));
    ok('teks ≥15px', cek.teksKecil.length === 0, cek.teksKecil.join('; '));

    await bukaRute(page, '#/dompet/baru/masuk');
    const cekForm = await page.evaluate(CEK_HALAMAN);
    ok('form overflow 0', cekForm.overflow.length === 0, cekForm.overflow.join('; '));
    ok('form sentuh ≥44', cekForm.sentuh.length === 0, cekForm.sentuh.join('; '));
    ok('form kontras ≥4,5', cekForm.kontras.length === 0, cekForm.kontras.join('; '));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
}

async function ujiEmas(browser) {
  console.log('\n== Emas: daftar, total, harga UBS ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/emas');
    sama('harga beli UBS', (await ambil(page, 'hargaBeli')).teks, 'Rp2.293.800');
    sama('harga buyback UBS', (await ambil(page, 'hargaBuyback')).teks, 'Rp2.155.000');
    ok('sumber UBS Lifestyle', (await ambil(page, 'hargaSumber')).teks.includes('UBS Lifestyle'));
    ok('waktu ambil terisi', (await ambil(page, 'hargaWaktu')).teks.includes('Diambil'));
    sama('total gram', (await ambil(page, 'emasTotalGram')).teks, '17 g');
    sama('total modal', (await ambil(page, 'emasTotalModal')).teks, 'Rp35.270.000');
    sama('total nilai (buyback)', (await ambil(page, 'emasTotalNilai')).teks, 'Rp36.635.000');
    sama('total selisih', (await ambil(page, 'emasTotalSelisih')).teks, '+Rp1.365.000 (+3,87%)');
    const kartu = await page.evaluate(() => document.querySelectorAll('#emasList .card').length);
    sama('jumlah kartu kepemilikan', kartu, 2);
    ok('state kosong sembunyi', !(await ambil(page, 'emasKosong')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Emas: daftar kosong ==');
  {
    const { page, errors } = await halamanM3c(browser, { emas: [] });
    await bukaRute(page, '#/emas');
    ok('state kosong tampil', (await ambil(page, 'emasKosong')).tampil);
    sama('total gram 0', (await ambil(page, 'emasTotalGram')).teks, '0 g');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Emas: buka layar → hargaEmas {paksa:false}, Perbarui → {paksa:true} ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/emas');
    await page.evaluate(() => window.__jalankanMuat());
    let panggil = (await panggilan(page)).filter((p) => p[0] === 'hargaEmas');
    sama('buka layar sekali hargaEmas', panggil.length, 1);
    sama('payload buka layar tanpa paksa', panggil[0][1], { paksa: false });
    await page.evaluate(() => { window.__panggilan = []; });
    await page.click('#btnRefreshEmas');
    ok('tombol sibuk saat memanggil', await page.evaluate(() => document.getElementById('btnRefreshEmas').disabled));
    await page.evaluate(() => window.__jalankanMuat());
    panggil = (await panggilan(page)).filter((p) => p[0] === 'hargaEmas');
    sama('sekali hargaEmas', panggil.length, 1);
    sama('payload paksa', panggil[0][1], { paksa: true });
    const staleSetelah = await ambil(page, 'priceStale');
    ok('alert basi sembunyi setelah sukses', !staleSetelah.tampil, JSON.stringify({ stale: staleSetelah, antre: await page.evaluate(() => (window.__antre || []).length), panggil: (await panggilan(page)).map((x) => x[0]) }));
    ok('tombol aktif lagi', !(await page.evaluate(() => document.getElementById('btnRefreshEmas').disabled)));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Emas: harga gagal → pakai harga terakhir + label ==');
  {
    const { page, errors } = await halamanM3c(browser, { hargaGagal: true });
    await bukaRute(page, '#/emas');
    await page.evaluate(() => window.__jalankanMuat());
    await page.click('#btnRefreshEmas');
    await page.evaluate(() => window.__jalankanMuat());
    const stale = await ambil(page, 'priceStale');
    ok('alert basi tampil', stale.tampil);
    ok('pesan pakai harga terakhir', (await ambil(page, 'priceStaleTxt')).teks.includes('Memakai harga terakhir'), (await ambil(page, 'priceStaleTxt')).teks);
    sama('judul kartu jadi terakhir', (await ambil(page, 'priceTitle')).teks, 'Harga UBS terakhir');
    sama('harga beli tetap harga terakhir', (await ambil(page, 'hargaBeli')).teks, 'Rp2.293.800');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Emas: form mode total → payload ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/emas/baru');
    await page.fill('#inGram', '2,515');
    await page.fill('#inHargaE', '5.000.000');
    await page.fill('#inTglE', '2026-12-10');
    await page.fill('#inCatE', 'Cincin');
    await page.click('#btnSimpanEmas');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'emasSimpan');
    sama('sekali emasSimpan', simpan.length, 1);
    sama('payload mode total', simpan[0][1], { gram: '2,515', mode: 'total', harga: 5000000, tanggal_beli: '2026-12-10', catatan: 'Cincin' });
    sama('kembali ke daftar emas', await page.evaluate(() => location.hash), '#/emas');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('== Emas: bug modal 2 g Rp5.050.000 (dari HP Sir) ==');
  {
    // Dulu simpanEmas membaca #inNominal milik form transaksi → 38.598/g, modal 77.195.
    const { page, errors } = await halamanM3c(browser, { emas: [] });
    await bukaRute(page, '#/dompet/baru/masuk');
    await page.fill('#inNominal', '77195');
    await bukaRute(page, '#/emas/baru');
    await page.fill('#inGram', '2');
    await page.fill('#inHargaE', '5.050.000');
    await page.click('#btnSimpanEmas');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'emasSimpan');
    sama('sekali emasSimpan', simpan.length, 1);
    sama('nominal bertitik dibaca total', simpan[0][1].harga, 5050000);
    sama('mode total', simpan[0][1].mode, 'total');
    const masuk = await page.evaluate(() => window.__db.emas[window.__db.emas.length - 1]);
    sama('modal_total', masuk.modal_total, 5050000);
    sama('harga_per_gram', masuk.harga_per_gram, 2525000);
    // Tanda di layar: 2 g × buyback 1 g (mock) = 4.310.000 → RUGI, bukan +5501%.
    await bukaRute(page, '#/emas'); // hashchange render asinkron; bukaRute menunggu
    const total = await ambil(page, 'emasTotalSelisih');
    sama('total selisih negatif', total.teks, '−Rp740.000 (−14,65%)');
    ok('selisih berwarna turun', /(^| )down( |$)/.test(total.kelas), total.kelas);
    // Harga yang dipakai per baris ikut tampil (bukan hanya total).
    const baris = await page.evaluate(() => document.querySelector('#emasList .card').textContent);
    ok('baris menyebut harga yang dipakai', baris.includes('Nilai sekarang Rp4.310.000 (2 g × Rp4.310.000)'), baris);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('== Emas: baris bisa diubah (form terisi) ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/emas');
    await page.evaluate(() => { [...document.querySelectorAll('#emasList .card .link')][0].click(); });
    sama('rute form ubah', await page.evaluate(() => location.hash), '#/emas/1');
    sama('judul ubah', (await ambil(page, 'emasFormTitle')).teks, 'Ubah emas');
    sama('gram terisi', await page.inputValue('#inGram'), '5');
    sama('harga terisi (modal)', await page.inputValue('#inHargaE'), '11.469.000');
    sama('tanggal terisi', await page.inputValue('#inTglE'), '2026-12-01');
    sama('catatan terisi', await page.inputValue('#inCatE'), 'Antam 5 g');
    ok('tombol hapus tampil', (await ambil(page, 'emasHapus')).tampil);
    await page.fill('#inHargaE', '3.000.000');
    await page.click('#btnSimpanEmas');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'emasSimpan');
    sama('id ikut saat edit', simpan[0][1].id, 1);
    sama('harga hasil edit', simpan[0][1].harga, 3000000);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('== Emas: hapus dengan konfirmasi ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/emas/2');
    ok('dialog tersembunyi awal', !(await ambil(page, 'dialog')).tampil);
    await page.click('#emasHapus');
    ok('dialog konfirmasi tampil', (await ambil(page, 'dialog')).tampil);
    ok('judul dialog', (await ambil(page, 'dlgTitle')).teks.indexOf('Hapus') === 0);
    sama('belum ada hapus sebelum konfirmasi', (await panggilan(page)).filter((p) => p[0] === 'emasHapus').length, 0);
    await page.evaluate(() => { [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent === 'Batal').click(); });
    ok('batal menutup dialog', !(await ambil(page, 'dialog')).tampil);
    await page.click('#emasHapus');
    await page.evaluate(() => { [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent === 'Hapus').click(); });
    const hapus = (await panggilan(page)).filter((p) => p[0] === 'emasHapus');
    sama('sekali emasHapus', hapus.length, 1);
    sama('payload hapus', hapus[0][1], { id: 2 });
    sama('kembali ke daftar emas', await page.evaluate(() => location.hash), '#/emas');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Emas: form mode per gram → payload ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/emas/baru');
    await page.click('#segPer');
    sama('seg per gram aktif', await page.evaluate(() => document.getElementById('segPer').getAttribute('aria-pressed')), 'true');
    ok('helper berubah', (await ambil(page, 'hargaEHelp')).teks.includes('per gram'));
    await page.fill('#inGram', '5');
    await page.fill('#inHargaE', '2293800');
    await page.click('#btnSimpanEmas');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'emasSimpan');
    sama('mode per gram', simpan[0][1].mode, 'per_gram');
    sama('harga per gram', simpan[0][1].harga, 2293800);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Emas: validasi form ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/emas/baru');
    await page.fill('#inGram', '0');
    await page.fill('#inHargaE', '0');
    await page.click('#btnSimpanEmas');
    ok('gram 0 → error', (await ambil(page, 'errGram')).tampil);
    ok('harga 0 → error', (await ambil(page, 'errHargaE')).tampil);
    await page.fill('#inGram', '1,2345');
    await page.click('#btnSimpanEmas');
    ok('gram 4 desimal → error', (await ambil(page, 'errGram')).tampil);
    sama('tidak ada emasSimpan', (await panggilan(page)).filter((p) => p[0] === 'emasSimpan').length, 0);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Emas: error bridge ==');
  {
    const { page, errors } = await halamanM3c(browser, { emasError: 'Gagal baca emas' });
    await bukaRute(page, '#/emas');
    const err = await ambil(page, 'emasError');
    ok('alert error tampil', err.tampil);
    ok('pesan error', err.teks.includes('Gagal baca emas'), err.teks);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  for (const [w, h] of [[360, 640], [412, 915]]) {
    console.log('\n== Emas layout ' + w + '×' + h + ' ==');
    const { page, errors } = await halamanM3c(browser, {}, { width: w, height: h });
    await bukaRute(page, '#/emas');
    const cek = await page.evaluate(CEK_HALAMAN);
    ok('overflow 0', cek.overflow.length === 0, cek.overflow.join('; '));
    ok('sentuh ≥44', cek.sentuh.length === 0, cek.sentuh.join('; '));
    ok('kontras ≥4,5', cek.kontras.length === 0, cek.kontras.join('; '));
    ok('teks ≥15px', cek.teksKecil.length === 0, cek.teksKecil.join('; '));
    await bukaRute(page, '#/emas/baru');
    const cekForm = await page.evaluate(CEK_HALAMAN);
    ok('form overflow 0', cekForm.overflow.length === 0, cekForm.overflow.join('; '));
    ok('form sentuh ≥44', cekForm.sentuh.length === 0, cekForm.sentuh.join('; '));
    ok('form kontras ≥4,5', cekForm.kontras.length === 0, cekForm.kontras.join('; '));
    ok('form teks ≥15px', cekForm.teksKecil.length === 0, cekForm.teksKecil.join('; '));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
}

async function ujiNotif(browser) {
  console.log('\n== Notifikasi: izin belum aktif ==');
  {
    const { page, errors } = await halamanM3c(browser, { izin: false });
    await bukaRute(page, '#/notifikasi');
    ok('kartu izin tampil', (await ambil(page, 'permCard')).tampil);
    ok('daftar notif sembunyi', !(await ambil(page, 'notifWrap')).tampil);
    ok('tidak panggil notif list tanpa izin', (await panggilan(page)).filter((p) => p[0] === 'notif').length === 0);
    ok('tombol buka pengaturan ada', (await ambil(page, 'btnOpenPerm')).tampil);
    await page.click('#btnOpenPerm');
    sama('helper bukaPengaturanNotif dipanggil', await page.evaluate(() => window.__bukaPengaturan), 1);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Beranda: banner izin mengikuti izinNotifAktif ==');
  {
    const { page, errors } = await halamanM3c(browser, { izin: false });
    await page.evaluate(() => window.__jalankanMuat());
    ok('banner izin tampil saat izin false', (await ambil(page, 'izinStrip')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  {
    const { page, errors } = await halamanM3c(browser, { izin: true });
    await page.evaluate(() => window.__jalankanMuat());
    ok('banner izin sembunyi saat izin true', !(await ambil(page, 'izinStrip')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Notifikasi: daftar menunggu ==');
  {
    const { page, errors } = await halamanM3c(browser, { izin: true });
    await bukaRute(page, '#/notifikasi');
    ok('kartu izin sembunyi', !(await ambil(page, 'permCard')).tampil);
    ok('daftar notif tampil', (await ambil(page, 'notifWrap')).tampil);
    const kartu = await page.evaluate(() => document.querySelectorAll('#notifList .card').length);
    sama('2 usulan menunggu', kartu, 2);
    const mentah = await page.evaluate(() => [...document.querySelectorAll('#notifList .notif__raw')].map((x) => x.textContent));
    ok('teks mentah tampil', mentah[0].includes('Transfer masuk Rp250.000'), mentah[0]);
    const parse = await page.evaluate(() => [...document.querySelectorAll('#notifList .notif__parse')].map((x) => x.textContent));
    ok('arah + nominal usulan 1', parse[0].includes('Masuk') && parse[0].includes('Rp250.000'), parse[0]);
    ok('arah + nominal usulan 2', parse[1].includes('Keluar') && parse[1].includes('Rp45.000'), parse[1]);
    const meta = await page.evaluate(() => [...document.querySelectorAll('#notifList .card__meta')].map((x) => x.textContent));
    ok('akun & kategori tampil', meta[0].includes('Akun: blu') && meta[0].includes('Kategori: Transfer'), meta[0]);
    ok('state kosong sembunyi', !(await ambil(page, 'notifKosong')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Notifikasi: catat usulan → transaksiSimpan {usul_id} ==');
  {
    const { page, errors } = await halamanM3c(browser, { izin: true });
    await bukaRute(page, '#/notifikasi');
    await page.evaluate(() => [...document.querySelectorAll('#notifList .card')][0].querySelector('.btn--primary').click());
    ok('dialog catat tampil', (await ambil(page, 'dialog')).tampil);
    const isiDlg = await ambil(page, 'dlgBody');
    ok('dialog berisi teks mentah', isiDlg.teks.includes('Transfer masuk Rp250.000 dari BUDI'), isiDlg.teks.slice(0, 80));
    sama('dialog berisi nominal', await page.evaluate(() => document.getElementById('dlgNominal').value), '250000');
    ok('dialog berisi arah terpilih', await page.evaluate(() => [...document.querySelectorAll('#dlgBody .chip[aria-pressed="true"]')].map((c) => c.textContent).includes('Masuk')));
    ok('dialog berisi akun terpilih', await page.evaluate(() => [...document.querySelectorAll('#dlgBody .chip[aria-pressed="true"]')].map((c) => c.textContent).includes('blu')));
    sama('belum ada simpan sebelum konfirmasi', (await panggilan(page)).filter((p) => p[0] === 'transaksiSimpan').length, 0);
    await page.evaluate(() => [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent === 'Catat').click());
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'transaksiSimpan');
    sama('sekali transaksiSimpan', simpan.length, 1);
    sama('usul_id ikut', simpan[0][1].usul_id, 7);
    sama('jenis dari arah', simpan[0][1].jenis, 'masuk');
    sama('nominal usulan', simpan[0][1].nominal, 250000);
    ok('dialog tertutup', !(await ambil(page, 'dialog')).tampil);
    sama('daftar menunggu berkurang', await page.evaluate(() => document.querySelectorAll('#notifList .card').length), 1);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Notifikasi: dialog catat validasi + koreksi sebelum simpan ==');
  {
    const { page, errors } = await halamanM3c(browser, {
      izin: true,
      usulan: [{ id: 20, package: 'com.jago.digitalBanking', app: 'Jago', judul: '', teks_mentah: 'Ada aktivitas baru di rekeningmu.', arah: null, nominal: null, akun_id: null, kategori: null, merchant: null, waktu_notif: '2026-12-18 09:00:00', tanggal_usulan: '2026-12-18', status: 'menunggu', transaksi_id: null, decided_at: null }],
    });
    await bukaRute(page, '#/notifikasi');
    await page.evaluate(() => [...document.querySelectorAll('#notifList .card')][0].querySelector('.btn--primary').click());
    const isiDlg = await ambil(page, 'dlgBody');
    ok('nominal tak terbaca tampil kosong', await page.evaluate(() => document.getElementById('dlgNominal').value === ''), isiDlg.teks.slice(0, 80));
    ok('tanpa arah terpilih', await page.evaluate(() => document.querySelectorAll('#dlgBody .chip[aria-pressed="true"]').length === 0));
    // Catat tanpa mengisi → pesan error, tidak memanggil bridge.
    await page.evaluate(() => [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent === 'Catat').click());
    ok('ditolak tanpa arah', (await ambil(page, 'dlgBody')).teks.includes('Pilih arah'));
    sama('tidak ada transaksiSimpan', (await panggilan(page)).filter((p) => p[0] === 'transaksiSimpan').length, 0);
    // Koreksi manual: arah Keluar, nominal 45.000, akun Jago → tersimpan dengan nilai koreksi.
    await page.evaluate(() => [...document.querySelectorAll('#dlgBody .chip')].find((c) => c.textContent === 'Keluar').click());
    await page.fill('#dlgNominal', '45.000');
    await page.evaluate(() => [...document.querySelectorAll('#dlgBody .chip')].find((c) => c.textContent === 'Jago').click());
    await page.evaluate(() => [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent === 'Catat').click());
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'transaksiSimpan');
    sama('sekali transaksiSimpan setelah koreksi', simpan.length, 1);
    sama('jenis koreksi', simpan[0][1].jenis, 'keluar');
    sama('nominal koreksi (titik dibuang)', simpan[0][1].nominal, 45000);
    sama('akun koreksi', simpan[0][1].akun_id, 2);
    ok('dialog tertutup setelah sukses', !(await ambil(page, 'dialog')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Notifikasi: abaikan usulan ==');
  {
    const { page, errors } = await halamanM3c(browser, { izin: true });
    await bukaRute(page, '#/notifikasi');
    await page.evaluate(() => [...document.querySelectorAll('#notifList .card')][1].querySelector('.btn--secondary').click());
    const abai = (await panggilan(page)).filter((p) => p[0] === 'notif' && p[1].aksi === 'abaikan');
    sama('sekali abaikan', abai.length, 1);
    sama('payload abaikan', abai[0][1], { aksi: 'abaikan', id: 8 });
    sama('daftar menunggu berkurang', await page.evaluate(() => document.querySelectorAll('#notifList .card').length), 1);
    await klikChip(page, 'notifTabs', 'Diabaikan');
    const kartu = await page.evaluate(() => document.querySelectorAll('#notifList .card').length);
    sama('tab diabaikan berisi 2', kartu, 2);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('');
  console.log('== Notifikasi: kartu gabungan transfer ==');
  {
    // Dua usulan berpasangan (keluar blu 03:01, masuk Jago 03:00) → satu kartu.
    const pasangan = [
      { id: 30, package: 'com.bcadigital.blu', app: 'blu', judul: 'Transfer', teks_mentah: 'Transfer Rp200.000 berhasil', arah: 'keluar', nominal: 200000, akun_id: 1, kategori: null, merchant: null, waktu_notif: '2026-12-20 03:01:00', tanggal_usulan: '2026-12-20', status: 'menunggu', transaksi_id: null, pasangan_id: 31, decided_at: null },
      { id: 31, package: 'com.jago.digitalBanking', app: 'Jago', judul: 'Mutasi', teks_mentah: 'Muhammad Dasril Asdar mengirim Rp200.000', arah: 'masuk', nominal: 200000, akun_id: 2, kategori: null, merchant: null, waktu_notif: '2026-12-20 03:00:00', tanggal_usulan: '2026-12-20', status: 'menunggu', transaksi_id: null, pasangan_id: 30, decided_at: null },
    ];
    const { page, errors } = await halamanM3c(browser, { izin: true, usulan: pasangan });
    await bukaRute(page, '#/notifikasi');
    sama('dua usulan berpasangan = satu kartu', await page.evaluate(() => document.querySelectorAll('#notifList .card').length), 1);
    const teks = await page.evaluate(() => document.querySelector('#notifList .card').textContent);
    ok('judul transfer sumber → tujuan nominal', teks.includes('Transfer: blu → Jago Rp200.000'), teks.slice(0, 120));
    const tombol = await page.evaluate(() => [...document.querySelectorAll('#notifList .card button')].map((b) => b.textContent));
    ok('tiga pilihan aksi', ['Abaikan', 'Catat terpisah', 'Catat sebagai transfer'].every((t) => tombol.includes(t)), tombol.join(' | '));
    // Catat sebagai transfer → satu panggilan {aksi:'transfer', id: keluar}.
    await page.evaluate(() => [...document.querySelectorAll('#notifList .card button')].find((b) => b.textContent === 'Catat sebagai transfer').click());
    const trf = (await panggilan(page)).filter((p) => p[0] === 'notif' && p[1].aksi === 'transfer');
    sama('sekali aksi transfer', trf.length, 1);
    sama('payload transfer id keluar', trf[0][1], { aksi: 'transfer', id: 30 });
    sama('kartu hilang setelah dicatat', await page.evaluate(() => document.querySelectorAll('#notifList .card').length), 0);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  {
    // Catat terpisah → lepas pasangan, dua kartu tunggal kembali.
    const { page, errors } = await halamanM3c(browser, {
      izin: true,
      usulan: [
        { id: 32, package: 'com.bcadigital.blu', app: 'blu', judul: 'Transfer', teks_mentah: 'Transfer Rp200.000 berhasil', arah: 'keluar', nominal: 200000, akun_id: 1, kategori: null, merchant: null, waktu_notif: '2026-12-20 03:01:00', tanggal_usulan: '2026-12-20', status: 'menunggu', transaksi_id: null, pasangan_id: 33, decided_at: null },
        { id: 33, package: 'com.jago.digitalBanking', app: 'Jago', judul: 'Mutasi', teks_mentah: 'Muhammad Dasril Asdar mengirim Rp200.000', arah: 'masuk', nominal: 200000, akun_id: 2, kategori: null, merchant: null, waktu_notif: '2026-12-20 03:00:00', tanggal_usulan: '2026-12-20', status: 'menunggu', transaksi_id: null, pasangan_id: 32, decided_at: null },
      ],
    });
    await bukaRute(page, '#/notifikasi');
    await page.evaluate(() => [...document.querySelectorAll('#notifList .card button')].find((b) => b.textContent === 'Catat terpisah').click());
    const lp = (await panggilan(page)).filter((p) => p[0] === 'notif' && p[1].aksi === 'lepas');
    sama('sekali aksi lepas', lp.length, 1);
    sama('payload lepas id', lp[0][1], { aksi: 'lepas', id: 32 });
    sama('kembali dua kartu tunggal', await page.evaluate(() => document.querySelectorAll('#notifList .card').length), 2);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  {
    // Regresi: usulan tunggal (tanpa pasangan) tetap kartu biasa, tanpa tombol transfer.
    const { page, errors } = await halamanM3c(browser, { izin: true });
    await bukaRute(page, '#/notifikasi');
    sama('usulan tunggal tetap dua kartu', await page.evaluate(() => document.querySelectorAll('#notifList .card').length), 2);
    sama('tanpa tombol transfer', await page.evaluate(() => [...document.querySelectorAll('#notifList button')].filter((b) => b.textContent === 'Catat sebagai transfer').length), 0);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Notifikasi: tab dicatat + daftar kosong ==');
  {
    const { page, errors } = await halamanM3c(browser, { izin: true });
    await bukaRute(page, '#/notifikasi');
    await klikChip(page, 'notifTabs', 'Dicatat');
    const panggil = (await panggilan(page)).filter((p) => p[0] === 'notif' && p[1].aksi === 'list').pop();
    sama('payload list status', panggil[1], { aksi: 'list', status: 'dicatat' });
    sama('1 usulan dicatat', await page.evaluate(() => document.querySelectorAll('#notifList .card').length), 1);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  {
    const { page, errors } = await halamanM3c(browser, { izin: true, usulan: [] });
    await bukaRute(page, '#/notifikasi');
    ok('state kosong tampil', (await ambil(page, 'notifKosong')).tampil);
    sama('tidak ada kartu', await page.evaluate(() => document.querySelectorAll('#notifList .card').length), 0);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  for (const [w, h] of [[360, 640], [412, 915]]) {
    console.log('\n== Notifikasi layout ' + w + '×' + h + ' ==');
    const { page, errors } = await halamanM3c(browser, { izin: true }, { width: w, height: h });
    await bukaRute(page, '#/notifikasi');
    const cek = await page.evaluate(CEK_HALAMAN);
    ok('overflow 0', cek.overflow.length === 0, cek.overflow.join('; '));
    ok('sentuh ≥44', cek.sentuh.length === 0, cek.sentuh.join('; '));
    ok('kontras ≥4,5', cek.kontras.length === 0, cek.kontras.join('; '));
    ok('teks ≥15px', cek.teksKecil.length === 0, cek.teksKecil.join('; '));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
}

async function ujiPengaturan(browser) {
  console.log('\n== Pengaturan: izin, harga, versi ==');
  {
    const { page, errors } = await halamanM3c(browser, { izin: true });
    await bukaRute(page, '#/pengaturan');
    sama('tag izin aktif', (await ambil(page, 'setIzinTag')).teks, 'Aktif');
    ok('teks izin aktif', (await ambil(page, 'setIzinTxt')).teks.includes('membaca notifikasi'), (await ambil(page, 'setIzinTxt')).teks);
    ok('harga emas tampil', (await ambil(page, 'setHarga')).teks.includes('Rp2.293.800'), (await ambil(page, 'setHarga')).teks);
    ok('sumber harga', (await ambil(page, 'setHargaTime')).teks.includes('UBS Lifestyle'));
    ok('versi app tampil', (await page.evaluate(() => document.body.textContent)).includes('Versi 1.0 (1)'));
    await page.click('#btnSetIzin');
    sama('helper buka pengaturan dari Pengaturan', await page.evaluate(() => window.__bukaPengaturan), 1);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  {
    const { page, errors } = await halamanM3c(browser, { izin: false });
    await bukaRute(page, '#/pengaturan');
    sama('tag izin belum aktif', (await ambil(page, 'setIzinTag')).teks, 'Belum aktif');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Pengaturan: perbarui harga emas ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/pengaturan');
    await page.click('#btnSetRefresh');
    await page.evaluate(() => window.__jalankanMuat());
    const panggil = (await panggilan(page)).filter((p) => p[0] === 'hargaEmas');
    sama('sekali hargaEmas', panggil.length, 1);
    sama('payload paksa', panggil[0][1], { paksa: true });
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Pengaturan: ekspor CSV sukses ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/pengaturan');
    await page.click('#btnExport');
    await page.evaluate(() => window.__jalankanMuat());
    const panggil = (await panggilan(page)).filter((p) => p[0] === 'exportCsv');
    sama('sekali exportCsv', panggil.length, 1);
    sama('dest absolut dari helper', panggil[0][1], { dest: '/sdcard/Download/keuangan.csv' });
    ok('alert sukses tampil', (await ambil(page, 'exportOk')).tampil);
    ok('jumlah baris', (await ambil(page, 'exportCount')).teks.includes('15 transaksi'), (await ambil(page, 'exportCount')).teks);
    sama('path hasil', (await ambil(page, 'exportPath')).teks, '/sdcard/Download/keuangan.csv');
    ok('alert error sembunyi', !(await ambil(page, 'exportError')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Pengaturan: ekspor CSV error ==');
  {
    const { page, errors } = await halamanM3c(browser, { exportError: 'Penyimpanan penuh' });
    await bukaRute(page, '#/pengaturan');
    await page.click('#btnExport');
    await page.evaluate(() => window.__jalankanMuat());
    const err = await ambil(page, 'exportError');
    ok('alert error tampil', err.tampil);
    ok('pesan error tampil', err.teks.includes('Penyimpanan penuh'), err.teks);
    ok('alert sukses sembunyi', !(await ambil(page, 'exportOk')).tampil);
    ok('tombol aktif lagi', !(await page.evaluate(() => document.getElementById('btnExport').disabled)));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Pengaturan: ekspor CSV tanpa pathExportCsv (fallback) ==');
  {
    // HP/build lama tanpa helper Java: jangan menebak path akar filesystem,
    // tampilkan error jelas dan jangan panggil exportCsv sama sekali.
    const { page, errors } = await halamanM3c(browser);
    await page.evaluate(() => { delete window.NativeBridge.pathExportCsv; window.__panggilan = []; });
    await bukaRute(page, '#/pengaturan');
    await page.click('#btnExport');
    await page.evaluate(() => window.__jalankanMuat());
    const panggil = (await panggilan(page)).filter((p) => p[0] === 'exportCsv');
    sama('exportCsv tidak dipanggil', panggil.length, 0);
    const err = await ambil(page, 'exportError');
    ok('alert error tampil', err.tampil);
    ok('pesan penyimpanan tampil', err.teks.includes('Penyimpanan ekspor tidak tersedia'), err.teks);
    ok('alert sukses sembunyi', !(await ambil(page, 'exportOk')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Pengaturan: path dari helper Java dipakai apa adanya ==');
  {
    // Path nyata dari getExternalFilesDir("export") (bisa panjang): UI harus
    // memakai path itu untuk exportCsv dan menampilkannya utuh.
    const panjang = '/storage/emulated/0/Android/data/com.liinz.keuangan/files/export/keuangan-2026-12-20.csv';
    const { page, errors } = await halamanM3c(browser, { pathExport: panjang });
    await bukaRute(page, '#/pengaturan');
    await page.click('#btnExport');
    await page.evaluate(() => window.__jalankanMuat());
    const panggil = (await panggilan(page)).filter((p) => p[0] === 'exportCsv');
    sama('sekali exportCsv', panggil.length, 1);
    sama('dest = path helper', panggil[0][1], { dest: panjang });
    sama('path ditampilkan utuh', (await ambil(page, 'exportPath')).teks, panjang);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Pengaturan: ekspor CSV pathExportCsv null ==');
  {
    // Helper ada tapi mengembalikan null (storage eksternal tidak tersedia).
    const { page, errors } = await halamanM3c(browser);
    await page.evaluate(() => { window.NativeBridge.pathExportCsv = function () { return null; }; window.__panggilan = []; });
    await bukaRute(page, '#/pengaturan');
    await page.click('#btnExport');
    await page.evaluate(() => window.__jalankanMuat());
    const panggil = (await panggilan(page)).filter((p) => p[0] === 'exportCsv');
    sama('exportCsv tidak dipanggil', panggil.length, 0);
    ok('alert error tampil', (await ambil(page, 'exportError')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Pengaturan: backup daftar + buat + pulihkan + hapus ==');
  {
    const { page, errors } = await halamanM3c(browser, {
      backup: [{ nama: 'keuangan-20261220-0900.db', ukuran: 40960, waktu: Math.floor(Date.now() / 1000) - 60 }],
    });
    await page.evaluate(() => { window.__panggilan = []; });
    await bukaRute(page, '#/pengaturan');
    let panggil = (await panggilan(page)).filter((p) => p[0] === 'backupDaftar');
    sama('daftar dimuat saat halaman dibuka', panggil.length, 1);
    sama('dir dari helper Java', panggil[0][1], { dir: '/sdcard/Android/data/com.liinz.keuangan/files/backup' });
    ok('1 backup tersimpan', (await ambil(page, 'backupMeta')).teks.includes('1 backup'), (await ambil(page, 'backupMeta')).teks);
    ok('nama backup tampil', (await page.evaluate(() => document.getElementById('backupList').textContent)).includes('keuangan-20261220-0900.db'));
    ok('tombol pulihkan ada', (await page.evaluate(() => [...document.querySelectorAll('#backupList button')].map((b) => b.textContent))).includes('Pulihkan'));

    // Buat backup: tombol → setTimeout(30) → backupBuat + daftar dimuat ulang.
    await page.evaluate(() => { window.__panggilan = []; });
    await page.click('#btnBackupBuat');
    await page.evaluate(() => window.__jalankanMuat());
    panggil = (await panggilan(page)).filter((p) => p[0] === 'backupBuat');
    sama('sekali backupBuat', panggil.length, 1);
    sama('backupBuat payload', panggil[0][1], { dir: '/sdcard/Android/data/com.liinz.keuangan/files/backup' });
    ok('alert sukses backup', (await ambil(page, 'backupOk')).tampil);
    ok('2 backup setelah buat', (await ambil(page, 'backupMeta')).teks.includes('2 backup'), (await ambil(page, 'backupMeta')).teks);

    // Pulihkan: dialog konfirmasi dulu, baru backupPulihkan saat dikonfirmasi.
    await page.evaluate(() => { window.__panggilan = []; });
    await page.evaluate(() => [...document.querySelectorAll('#backupList button')].find((b) => b.textContent === 'Pulihkan').click());
    ok('dialog konfirmasi pulihkan', (await ambil(page, 'dialog')).tampil);
    ok('judul dialog pulihkan', (await ambil(page, 'dlgTitle')).teks.includes('Pulihkan'), (await ambil(page, 'dlgTitle')).teks);
    sama('belum ada backupPulihkan', (await panggilan(page)).filter((p) => p[0] === 'backupPulihkan').length, 0);
    await page.evaluate(() => [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent === 'Pulihkan').click());
    panggil = (await panggilan(page)).filter((p) => p[0] === 'backupPulihkan');
    sama('sekali backupPulihkan', panggil.length, 1);
    sama('backupPulihkan payload', panggil[0][1], { dir: '/sdcard/Android/data/com.liinz.keuangan/files/backup', nama: 'keuangan-20261221-1000.db' });
    ok('dialog tertutup', !(await ambil(page, 'dialog')).tampil);
    ok('alert sukses pulihkan', (await ambil(page, 'backupOk')).tampil);
    sama('tetap di pengaturan', await page.evaluate(() => location.hash), '#/pengaturan');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Pengaturan: backup hapus + batal ==');
  {
    const { page, errors } = await halamanM3c(browser, {
      backup: [{ nama: 'keuangan-20261220-0900.db', ukuran: 40960, waktu: Math.floor(Date.now() / 1000) - 60 }],
    });
    await bukaRute(page, '#/pengaturan');
    // Batal: tidak ada panggilan.
    await page.evaluate(() => { window.__panggilan = []; });
    await page.evaluate(() => [...document.querySelectorAll('#backupList button')].find((b) => b.textContent === 'Hapus').click());
    ok('dialog konfirmasi hapus', (await ambil(page, 'dialog')).tampil);
    await page.evaluate(() => [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent === 'Batal').click());
    sama('batal = tanpa backupHapus', (await panggilan(page)).filter((p) => p[0] === 'backupHapus').length, 0);
    ok('dialog tertutup setelah batal', !(await ambil(page, 'dialog')).tampil);
    // Konfirmasi: file dihapus dan daftar kosong.
    await page.evaluate(() => [...document.querySelectorAll('#backupList button')].find((b) => b.textContent === 'Hapus').click());
    await page.evaluate(() => [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent === 'Hapus').click());
    sama('sekali backupHapus', (await panggilan(page)).filter((p) => p[0] === 'backupHapus').length, 1);
    ok('daftar kosong setelah hapus', (await ambil(page, 'backupKosong')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Pengaturan: backup tanpa pathBackupDir / error =');
  {
    // Helper tidak ada (build lama): tampil error jelas, tidak menebak path.
    const { page, errors } = await halamanM3c(browser, { pathBackup: false });
    await page.evaluate(() => { window.__panggilan = []; });
    await bukaRute(page, '#/pengaturan');
    sama('tanpa panggilan backupDaftar', (await panggilan(page)).filter((p) => p[0] === 'backupDaftar').length, 0);
    const err = await ambil(page, 'backupError');
    ok('alert error tampil', err.tampil);
    ok('pesan penyimpanan backup', err.teks.includes('Penyimpanan backup tidak tersedia'), err.teks);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  {
    // backupDaftar gagal: pesan dari Rust ditampilkan apa adanya.
    const { page, errors } = await halamanM3c(browser, { backupError: 'Penyimpanan penuh' });
    await bukaRute(page, '#/pengaturan');
    const err = await ambil(page, 'backupError');
    ok('alert error daftar tampil', err.tampil);
    ok('pesan error daftar', err.teks.includes('Penyimpanan penuh'), err.teks);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  {
    // File backup rusak: pulihkan gagal → error tampil, tidak pindah halaman.
    const { page, errors } = await halamanM3c(browser, {
      backup: [{ nama: 'keuangan-20261220-0900.db', ukuran: 40960, waktu: Math.floor(Date.now() / 1000) - 60 }],
      pulihError: 'File backup tidak valid: integrity_check gagal',
    });
    await bukaRute(page, '#/pengaturan');
    await page.evaluate(() => [...document.querySelectorAll('#backupList button')].find((b) => b.textContent === 'Pulihkan').click());
    await page.evaluate(() => [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent === 'Pulihkan').click());
    const err = await ambil(page, 'backupError');
    ok('alert error pulihkan tampil', err.tampil);
    ok('pesan file tidak valid', err.teks.includes('tidak valid'), err.teks);
    sama('tetap di pengaturan', await page.evaluate(() => location.hash), '#/pengaturan');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Backup otomatis saat app dibuka (> 24 jam) ==');
  {
    // Backup terakhir 2 hari lalu → dibuat otomatis sekali; tidak mengganggu layar.
    const lama = Math.floor(Date.now() / 1000) - 2 * 24 * 60 * 60;
    const { page, errors } = await halamanM3c(browser, {
      backup: [{ nama: 'keuangan-20261219-0900.db', ukuran: 40960, waktu: lama }],
    });
    await page.evaluate(() => window.__jalankanMuat()); // muat beranda
    await page.evaluate(() => window.__jalankanMuat()); // backup otomatis
    const panggil = (await panggilan(page)).filter((p) => p[0] === 'backupBuat');
    sama('backup otomatis sekali', panggil.length, 1);
    ok('beranda tetap tampil', (await ambil(page, 'scr-beranda')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  {
    // Backup terakhir baru saja → tidak ada backup otomatis.
    const baru = Math.floor(Date.now() / 1000) - 60;
    const { page, errors } = await halamanM3c(browser, {
      backup: [{ nama: 'keuangan-20261221-0900.db', ukuran: 40960, waktu: baru }],
    });
    await page.evaluate(() => window.__jalankanMuat());
    sama('backup baru = tanpa backupBuat', (await panggilan(page)).filter((p) => p[0] === 'backupBuat').length, 0);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  {
    // Belum ada backup sama sekali → dibuat otomatis.
    const { page, errors } = await halamanM3c(browser);
    await page.evaluate(() => window.__jalankanMuat());
    await page.evaluate(() => window.__jalankanMuat());
    sama('belum ada backup = backupBuat', (await panggilan(page)).filter((p) => p[0] === 'backupBuat').length, 1);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  for (const [w, h] of [[360, 640], [412, 915]]) {
    console.log('\n== Pengaturan layout ' + w + '×' + h + ' ==');
    const { page, errors } = await halamanM3c(browser, {}, { width: w, height: h });
    await bukaRute(page, '#/pengaturan');
    const cek = await page.evaluate(CEK_HALAMAN);
    ok('overflow 0', cek.overflow.length === 0, cek.overflow.join('; '));
    ok('sentuh ≥44', cek.sentuh.length === 0, cek.sentuh.join('; '));
    ok('kontras ≥4,5', cek.kontras.length === 0, cek.kontras.join('; '));
    ok('teks ≥15px', cek.teksKecil.length === 0, cek.teksKecil.join('; '));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
}

// ── aturan auto-kategori dari notifikasi ─────────────────────────────────
const ATURAN_CONTOH = [
  { id: 1, pola: 'Warung Bu Sri', kategori: 'Makan', prioritas: 5, aktif: true, created_at: '2026-12-21T00:00:00Z', updated_at: '2026-12-21T00:00:00Z' },
  { id: 2, pola: 'Indomaret', kategori: 'Belanja', prioritas: 1, aktif: true, created_at: '2026-12-21T00:00:00Z', updated_at: '2026-12-21T00:00:00Z' },
  { id: 3, pola: 'Starbucks', kategori: 'Hiburan', prioritas: 0, aktif: false, created_at: '2026-12-21T00:00:00Z', updated_at: '2026-12-21T00:00:00Z' },
];

async function ujiAturan(browser) {
  console.log('\n== Aturan: daftar di Pengaturan (urutan prioritas) ==');
  {
    const { page, errors } = await halamanM3c(browser, { izin: true, aturan: ATURAN_CONTOH });
    await bukaRute(page, '#/pengaturan');
    const kartu = await page.evaluate(() => [...document.querySelectorAll('#aturanList .card')].map((c) => c.textContent));
    sama('tiga aturan', kartu.length, 3);
    ok('prioritas tertinggi dulu', kartu[0].includes('Warung Bu Sri') && kartu[2].includes('Starbucks'), kartu.join(' | '));
    ok('pola → kategori tampil', kartu[0].includes('Warung Bu Sri') && kartu[0].includes('Makan'), kartu[0]);
    ok('prioritas tampil', kartu[0].includes('Prioritas 5'), kartu[0]);
    const tag = await page.evaluate(() => [...document.querySelectorAll('#aturanList .tag')].map((t) => t.textContent));
    sama('tag aktif/nonaktif', tag, ['Aktif', 'Aktif', 'Nonaktif']);
    ok('state kosong sembunyi', !(await ambil(page, 'aturanKosong')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Aturan: tambah → aturanSimpan ==');
  {
    const { page, errors } = await halamanM3c(browser, { izin: true, aturan: [] });
    await bukaRute(page, '#/pengaturan');
    ok('state kosong tampil', (await ambil(page, 'aturanKosong')).tampil);
    await page.click('#btnAturanTambah');
    ok('dialog aturan tampil', (await ambil(page, 'dialog')).tampil);
    // Simpan tanpa pola → error lokal, bridge tidak dipanggil.
    await page.evaluate(() => [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent === 'Simpan').click());
    ok('ditolak tanpa pola', (await ambil(page, 'dlgBody')).teks.includes('Pola teks wajib diisi'));
    sama('belum ada aturanSimpan', (await panggilan(page)).filter((p) => p[0] === 'aturanSimpan').length, 0);
    await page.fill('#dlgPola', 'Kopi Kenangan');
    await page.fill('#dlgPolaKat', 'Makan');
    await page.fill('#dlgPrioritas', '7');
    await page.evaluate(() => [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent === 'Simpan').click());
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'aturanSimpan');
    sama('sekali aturanSimpan', simpan.length, 1);
    sama('payload aturanSimpan', simpan[0][1], { pola: 'Kopi Kenangan', kategori: 'Makan', prioritas: 7, aktif: true });
    ok('dialog tertutup', !(await ambil(page, 'dialog')).tampil);
    sama('daftar bertambah', await page.evaluate(() => document.querySelectorAll('#aturanList .card').length), 1);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Aturan: ubah + nonaktif → aturanSimpan {id} ==');
  {
    const { page, errors } = await halamanM3c(browser, { izin: true, aturan: ATURAN_CONTOH });
    await bukaRute(page, '#/pengaturan');
    await page.evaluate(() => [...document.querySelectorAll('#aturanList .card')][0].querySelector('.btn--secondary').click());
    ok('judul dialog ubah', (await ambil(page, 'dlgTitle')).teks === 'Ubah aturan', (await ambil(page, 'dlgTitle')).teks);
    sama('prefill pola', await page.evaluate(() => document.getElementById('dlgPola').value), 'Warung Bu Sri');
    sama('prefill kategori', await page.evaluate(() => document.getElementById('dlgPolaKat').value), 'Makan');
    sama('prefill prioritas', await page.evaluate(() => document.getElementById('dlgPrioritas').value), '5');
    await page.evaluate(() => [...document.querySelectorAll('#dlgBody .chip')].find((c) => c.textContent === 'Nonaktif').click());
    await page.fill('#dlgPrioritas', '9');
    await page.evaluate(() => [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent === 'Simpan').click());
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'aturanSimpan');
    sama('payload ubah', simpan[0][1], { pola: 'Warung Bu Sri', kategori: 'Makan', prioritas: 9, aktif: false, id: 1 });
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Aturan: hapus butuh konfirmasi ==');
  {
    const { page, errors } = await halamanM3c(browser, { izin: true, aturan: ATURAN_CONTOH });
    await bukaRute(page, '#/pengaturan');
    await page.evaluate(() => [...document.querySelectorAll('#aturanList .card')][1].querySelector('.btn--danger-ghost').click());
    ok('dialog konfirmasi hapus', (await ambil(page, 'dlgBody')).teks.includes('Indomaret'));
    sama('belum ada aturanHapus', (await panggilan(page)).filter((p) => p[0] === 'aturanHapus').length, 0);
    await page.evaluate(() => [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent === 'Hapus').click());
    const hapus = (await panggilan(page)).filter((p) => p[0] === 'aturanHapus');
    sama('sekali aturanHapus', hapus.length, 1);
    sama('payload aturanHapus', hapus[0][1], { id: 2 });
    sama('daftar berkurang', await page.evaluate(() => document.querySelectorAll('#aturanList .card').length), 2);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Aturan: dari kartu notifikasi (prefill pola) ==');
  {
    const { page, errors } = await halamanM3c(browser, { izin: true });
    await bukaRute(page, '#/notifikasi');
    await page.evaluate(() => [...document.querySelectorAll('#notifList .card')][1]
      .querySelectorAll('button')[1].click()); // [Abaikan, Buat aturan, Catat]
    ok('dialog aturan dari notif', (await ambil(page, 'dlgTitle')).teks === 'Aturan baru');
    sama('pola prefill dari merchant', await page.evaluate(() => document.getElementById('dlgPola').value), 'WARUNG BU SRI');
    sama('kategori prefill dari usulan', await page.evaluate(() => document.getElementById('dlgPolaKat').value), 'Makan');
    await page.evaluate(() => [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent === 'Simpan').click());
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'aturanSimpan');
    sama('tersimpan dari notif', simpan[0][1], { pola: 'WARUNG BU SRI', kategori: 'Makan', prioritas: 0, aktif: true });
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Aturan: error list tampil, form tetap bisa dipakai ==');
  {
    const { page, errors } = await halamanM3c(browser, { izin: true, aturan: [] });
    await bukaRute(page, '#/pengaturan');
    await page.evaluate(() => {
      const asli = window.NativeBridge.call;
      window.NativeBridge.call = function (m, p) {
        if (m === 'aturanList') return JSON.stringify({ ok: false, error: { code: 'DB_ERROR', message: 'DB terkunci' } });
        return asli.call(window.NativeBridge, m, p);
      };
      location.hash = '#/beranda';
    });
    await bukaRute(page, '#/pengaturan');
    ok('alert error tampil', (await ambil(page, 'aturanError')).tampil);
    sama('pesan error', (await ambil(page, 'aturanErrorTxt')).teks, 'DB terkunci');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  for (const [w, h] of [[360, 640], [412, 915]]) {
    console.log('\n== Aturan layout ' + w + '×' + h + ' ==');
    const { page, errors } = await halamanM3c(browser, { izin: true, aturan: ATURAN_CONTOH }, { width: w, height: h });
    await bukaRute(page, '#/pengaturan');
    const cek = await page.evaluate(CEK_HALAMAN);
    ok('overflow 0', cek.overflow.length === 0, cek.overflow.join('; '));
    ok('sentuh ≥44', cek.sentuh.length === 0, cek.sentuh.join('; '));
    ok('kontras ≥4,5', cek.kontras.length === 0, cek.kontras.join('; '));
    ok('teks ≥15px', cek.teksKecil.length === 0, cek.teksKecil.join('; '));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
}

async function ujiRouter(browser) {
  console.log('\n== Router hash + stub layar ==');
  const { page, errors } = await halamanBaru(browser, 'data');
  await page.evaluate(() => window.__jalankanMuat());

  const tabAktif = () => page.evaluate(() => {
    const t = [...document.querySelectorAll('.tab')].filter((x) => x.getAttribute('aria-current') === 'page').map((x) => x.dataset.tab);
    return { aktif: t, tabbar: !!document.getElementById('tabbar').offsetHeight };
  });
  sama('default = beranda', (await tabAktif()).aktif, ['beranda']);

  await page.evaluate(() => { location.hash = '#/dompet'; });
  await page.evaluate(() => window.__jalankanMuat && window.__jalankanMuat());
  let s = await tabAktif();
  ok('tabbar tampil di dompet', s.tabbar);
  sama('tab dompet aktif', s.aktif, ['dompet']);
  ok('layar dompet tampil', !!(await page.evaluate(() => document.getElementById('scr-dompet').offsetHeight)));
  ok('beranda sembunyi', !(await ambil(page, 'scr-beranda')).tampil);

  await page.evaluate(() => { location.hash = '#/emas/baru'; });
  sama('judul form emas', (await ambil(page, 'emasFormTitle')).teks, 'Tambah emas');
  sama('back ke emas', await page.evaluate(() => document.querySelector('#scr-emasform .appbar .iconbtn').getAttribute('href')), '#/emas');
  sama('tab emas aktif', (await tabAktif()).aktif, ['emas']);

  await page.evaluate(() => { location.hash = '#/notifikasi'; });
  sama('judul notifikasi', (await ambil(page, 'h-notif')).teks, 'Notifikasi');
  sama('tab notifikasi aktif', (await tabAktif()).aktif, ['notifikasi']);

  await page.evaluate(() => { location.hash = '#/pengaturan'; });
  sama('judul pengaturan', (await ambil(page, 'h-set')).teks, 'Pengaturan');
  ok('tabbar sembunyi di pengaturan', !(await tabAktif()).tabbar);
  sama('back ke beranda', await page.evaluate(() => document.querySelector('#scr-set .appbar .iconbtn').getAttribute('href')), '#/beranda');

  await page.evaluate(() => { location.hash = '#/tidak-ada'; });
  sama('rute asing → beranda', (await tabAktif()).aktif, ['beranda']);

  ok('tanpa console.error (router)', errors.length === 0, errors.join(' | '));
  await page.close();
}

async function ujiViewport(browser, lebar, tinggi) {
  console.log('\n== Layout ' + lebar + '×' + tinggi + ' ==');
  const { page, errors } = await halamanBaru(browser, 'data', { width: lebar, height: tinggi });
  await page.evaluate(() => window.__jalankanMuat());
  const cek = await page.evaluate(CEK_HALAMAN);
  ok('overflow 0', cek.overflow.length === 0, cek.overflow.join('; '));
  ok('sentuh ≥44', cek.sentuh.length === 0, cek.sentuh.join('; '));
  ok('kontras ≥4,5', cek.kontras.length === 0, cek.kontras.join('; '));
  const dalam = await page.evaluate(() => {
    const f = document.querySelector('.frame').getBoundingClientRect();
    return { lebar: f.width, kanan: f.right };
  });
  ok('frame muat viewport', dalam.kanan <= lebar + 0.5, JSON.stringify(dalam));
  ok('tanpa console.error', errors.length === 0, errors.join(' | '));
  await page.close();
}

/* ── Gerbang mock ↔ Java ─────────────────────────────────────────────────
   Mock bridge bisa menyimpang dari NativeBridge.java tanpa ketahuan (bug
   pathExportCsv dulu lolos begitu: mock punya method, Java tidak). Di sini
   daftar method di mock dibandingkan dengan yang benar-benar diekspor Java
   (javap, classpath android.jar dari scripts/env.sh). Tanpa javac/javap
   gerbang dilewati dengan pesan, bukan diam-diam lulus. */
async function ujiMockSamaDenganJava(browser) {
  console.log('\n== Gerbang: method mock = method Java (@JavascriptInterface) ==');
  const akar = path.resolve(DIR, '..', '..'); // DIR = <repo>/android/assets
  const java = path.join(akar, 'android/src/com/liinz/keuangan/NativeBridge.java');
  if (!fs.existsSync(java)) {
    ok('NativeBridge.java ada', false, java);
    return;
  }
  const sumber = fs.readFileSync(java, 'utf8');
  const javaMethod = [];
  for (const baris of sumber.split('\n')) {
    const m = baris.match(/^\s*public\s+(?!static)[\w.$<>\[\]]+\s+(\w+)\(/);
    if (m && m[1] !== 'NativeBridge') javaMethod.push(m[1]);
  }
  javaMethod.sort();
  const page = await browser.newPage();
  await page.addInitScript(MOCK_M3C, {});
  await page.goto('about:blank');
  const mockMethod = await page.evaluate(() => Object.keys(window.NativeBridge).sort());
  await page.close();
  sama('mock punya semua method Java', javaMethod.filter((m) => !mockMethod.includes(m)), []);
  sama('mock tidak punya method ekstra', mockMethod.filter((m) => !javaMethod.includes(m)), []);
  sama('daftar method Java', javaMethod, ['bukaPengaturanNotif', 'call', 'izinNotifAktif', 'pathBackupDir', 'pathExportCsv']);
}

// ── uji Transaksi berulang (M7) ────────────────────────────────────────────
async function ujiBerulang(browser) {
  TANGGAL_UJI = HARI_INI_SP; // 2026-12-20 → jendela 14 hari berakhir 2027-01-03
  try {
  console.log('\n== Berulang: kartu tagihan mendatang di Beranda ==');
  {
    const { page, errors } = await halamanM3c(browser, { berulang: BERULANG });
    await bukaRute(page, '#/beranda');
    await page.evaluate(() => window.__jalankanMuat());
    ok('kartu tagihan tampil', (await ambil(page, 'tagihanCard')).tampil);
    const isi = await page.evaluate(() => [...document.querySelectorAll('#tagihanList .ang')].map((b) => b.textContent));
    sama('3 tagihan dalam jendela', isi.length, 3);
    ok('urut terdekat: Gaji lewat 5 hari', isi[0].includes('Gaji') && isi[0].includes('lewat 5 hari'), isi[0]);
    ok('Listrik 2 hari lagi + nominal', isi[1].includes('Listrik PLN') && isi[1].includes('2 hari lagi') && isi[1].includes('Rp285.000'), isi[1]);
    ok('Netflix 11 hari lagi', isi[2].includes('Netflix') && isi[2].includes('11 hari lagi'), isi[2]);
    ok('Kos di luar jendela tidak tampil', !isi.some((t) => t.includes('Kos')), isi.join(' | '));
    ok('template nonaktif tidak tampil', !isi.some((t) => t.includes('Asuransi')), isi.join(' | '));

    // Tombol hanya membuka konfirmasi; transaksi dibuat setelah "Catat".
    await page.evaluate(() => { window.__panggilan = []; });
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('#tagihanList .ang')].find((x) => x.textContent.includes('Listrik PLN'));
      b.querySelector('button').click();
    });
    ok('dialog konfirmasi terbuka', !(await page.evaluate(() => document.getElementById('dialog').hidden)));
    sama('belum ada berulangCatat sebelum konfirmasi', (await panggilan(page)).filter((p) => p[0] === 'berulangCatat').length, 0);
    await page.evaluate(() => {
      [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent.trim() === 'Catat').click();
    });
    const catat = (await panggilan(page)).filter((p) => p[0] === 'berulangCatat');
    sama('sekali berulangCatat', catat.length, 1);
    sama('payload catat', catat[0][1], { id: 1 });
    sama('transaksi tercatat', await page.evaluate(() => window.__db.tx.length), 1);
    sama('transaksi bertanggal jatuh tempo', await page.evaluate(() => window.__db.tx[0].tanggal), '2026-12-22');
    sama('jadwal maju satu bulan', await page.evaluate(() => window.__db.berulang.find((b) => b.id === 1).tanggal_berikutnya), '2027-01-22');
    sama('terakhir_dibuat terisi', await page.evaluate(() => window.__db.berulang.find((b) => b.id === 1).terakhir_dibuat), '2026-12-22');
    await page.evaluate(() => window.__jalankanMuat());
    sama('kartu menyusut setelah dicatat', (await page.evaluate(() => document.querySelectorAll('#tagihanList .ang').length)), 2);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  {
    const { page, errors } = await halamanM3c(browser, { berulang: [] });
    await bukaRute(page, '#/beranda');
    await page.evaluate(() => window.__jalankanMuat());
    ok('kartu Beranda sembunyi bila tidak ada tagihan', !(await ambil(page, 'tagihanCard')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Berulang: daftar template ==');
  {
    const { page, errors } = await halamanM3c(browser, { berulang: BERULANG });
    await bukaRute(page, '#/berulang');
    const kartu = await page.evaluate(() => [...document.querySelectorAll('#berulangList .card')].map((c) => c.textContent));
    sama('5 template', kartu.length, 5);
    const cari = (n) => kartu.find((k) => k.includes(n)) || '';
    ok('yang masuk bertanda +', cari('Gaji').includes('+Rp8.000.000'), cari('Gaji'));
    ok('yang keluar bertanda −', cari('Listrik PLN').includes('−Rp285.000'), cari('Listrik PLN'));
    ok('urut aktif + tanggal: Listrik PLN pertama', kartu[0].includes('Listrik PLN'), kartu[0]);
    ok('nonaktif di akhir dengan tag', kartu[4].includes('Asuransi') && kartu[4].includes('Nonaktif'), kartu[4]);
    ok('state kosong sembunyi', !(await ambil(page, 'berulangKosong')).tampil);

    await page.evaluate(() => { window.__panggilan = []; });
    await page.evaluate(() => {
      const k = [...document.querySelectorAll('#berulangList .card')].find((c) => c.textContent.includes('Netflix'));
      [...k.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Hapus').click();
    });
    ok('dialog hapus terbuka', !(await page.evaluate(() => document.getElementById('dialog').hidden)));
    await page.evaluate(() => {
      [...document.querySelectorAll('#dlgActions button')].find((b) => b.textContent.trim() === 'Hapus').click();
    });
    const hapus = (await panggilan(page)).filter((p) => p[0] === 'berulangHapus');
    sama('berulangHapus id 2', hapus[0][1], { id: 2 });
    sama('daftar memuat ulang jadi 4', (await page.evaluate(() => document.querySelectorAll('#berulangList .card').length)), 4);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Berulang: form baru → payload berulangSimpan ==');
  {
    const { page, errors } = await halamanM3c(browser, { berulang: BERULANG });
    await bukaRute(page, '#/berulang/baru');
    sama('judul form tambah', (await ambil(page, 'brFormTitle')).teks, 'Tambah transaksi berulang');
    sama('chip akun semua akun', (await page.evaluate(() => document.querySelectorAll('#chipsBrAkun .chip').length)), 4);
    sama('chip jadwal 3', (await page.evaluate(() => document.querySelectorAll('#chipsBrJadwal .chip').length)), 3);
    ok('bulanan terpilih', await page.evaluate(() => [...document.querySelectorAll('#chipsBrJadwal .chip')].find((c) => c.textContent === 'Bulanan').getAttribute('aria-pressed') === 'true'));
    ok('tanpa tombol hapus di form baru', !(await ambil(page, 'brHapus')).tampil);
    await page.fill('#inBrNama', 'Spotify');
    await page.fill('#inBrNominal', '55000');
    await page.fill('#inBrKat', 'Hiburan');
    await page.fill('#inBrTanggal', '2027-01-15');
    await page.click('#btnSimpanBr');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'berulangSimpan');
    sama('sekali berulangSimpan', simpan.length, 1);
    sama('payload template baru', simpan[0][1], { nama: 'Spotify', nominal: 55000, arah: 'keluar', akun_id: 1, kategori: 'Hiburan', jadwal: 'bulanan', tanggal_berikutnya: '2027-01-15', aktif: true });
    sama('kembali ke daftar', await page.evaluate(() => location.hash), '#/berulang');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Berulang: form edit terisi + validasi ==');
  {
    const { page, errors } = await halamanM3c(browser, { berulang: BERULANG });
    await bukaRute(page, '#/berulang/1');
    sama('judul form ubah', (await ambil(page, 'brFormTitle')).teks, 'Ubah transaksi berulang');
    sama('nama terisi', await page.inputValue('#inBrNama'), 'Listrik PLN');
    sama('nominal terformat', await page.inputValue('#inBrNominal'), '285.000');
    sama('tanggal terisi', await page.inputValue('#inBrTanggal'), '2026-12-22');
    ok('tombol hapus tampil', (await ambil(page, 'brHapus')).tampil);
    await page.fill('#inBrNama', '');
    await page.click('#btnSimpanBr');
    sama('tidak ada simpan saat tidak valid', (await panggilan(page)).filter((p) => p[0] === 'berulangSimpan').length, 0);
    ok('error form tampil', (await ambil(page, 'brFormError')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Berulang: kosong & error daftar ==');
  {
    const { page, errors } = await halamanM3c(browser, { berulang: [] });
    await bukaRute(page, '#/berulang');
    ok('state kosong tampil', (await ambil(page, 'berulangKosong')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  {
    const { page, errors } = await halamanM3c(browser, { berulang: BERULANG, berulangError: 'Gagal baca template' });
    await bukaRute(page, '#/berulang');
    ok('alert error tampil', (await ambil(page, 'berulangError')).tampil);
    sama('pesan error dari bridge', (await ambil(page, 'berulangErrorTxt')).teks, 'Gagal baca template');
    ok('state kosong tidak menutupi error', !(await ambil(page, 'berulangKosong')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  } finally {
    TANGGAL_UJI = null;
  }
}

// ── uji Simpanan (M4) ────────────────────────────────────────────────────
async function ujiSimpanan(browser) {
  // Semua angka harapan di blok ini dihitung untuk HARI_INI_SP: kunci tanggal
  // selama blok berjalan supaya tidak bergantung tanggal sistem.
  TANGGAL_UJI = HARI_INI_SP;
  try {
  console.log('\n== Simpanan: daftar + ringkasan (bunga dihitung di Rust) ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/simpanan');
    // bluSaving 20 Des 2026 − 1 Jan 2026 = 353 hari: 10 jt × 2,75% × 353/365 = 265.958,90 → 265.959;
    // pajak 53.192 → bersih 212.767. Deposito 61 hari: 33.424,66 → 33.425; pajak 6.685 → 26.740.
    sama('total nilai sekarang', (await ambil(page, 'spTotalNilai')).teks, 'Rp15.239.507');
    sama('total pokok', (await ambil(page, 'spTotalPokok')).teks, 'Rp15.000.000');
    sama('bunga berjalan bersih', (await ambil(page, 'spTotalBunga')).teks, '+Rp239.507');
    const kartu = await page.evaluate(() => [...document.querySelectorAll('#spList .card')].map((c) => c.textContent));
    sama('jumlah kartu simpanan', kartu.length, 2);
    ok('kartu tabungan menyebut nama + bunga', kartu[0].includes('bluSaving') && kartu[0].includes('bunga 2,75% p.a.'), kartu[0]);
    ok('deposito 31 hari tanpa badge (>30)', !kartu[1].includes('Jatuh tempo'), kartu[1]);
    ok('state kosong sembunyi', !(await ambil(page, 'spKosong')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Simpanan: kosong ==');
  {
    const { page, errors } = await halamanM3c(browser, { simpanan: [] });
    await bukaRute(page, '#/simpanan');
    ok('state kosong tampil', (await ambil(page, 'spKosong')).tampil);
    sama('ringkas kosong', (await ambil(page, 'spRingkas')).teks, '');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Simpanan: error list ==');
  {
    const { page, errors } = await halamanM3c(browser, { simpananError: 'Gagal baca simpanan' });
    await bukaRute(page, '#/simpanan');
    ok('alert error tampil', (await ambil(page, 'spError')).tampil);
    sama('pesan error dari bridge', (await ambil(page, 'spErrorTxt')).teks, 'Gagal baca simpanan');
    ok('state kosong tidak menutupi error', !(await ambil(page, 'spKosong')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Simpanan: form baru → payload simpananSimpan ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/simpanan/baru');
    sama('judul form tambah', (await ambil(page, 'spFormTitle')).teks, 'Tambah simpanan');
    ok('tanpa tombol hapus di form baru', !(await ambil(page, 'spHapus')).tampil);
    sama('saran bunga tabungan default', await page.inputValue('#inSpBunga'), '2,75');
    sama('tanggal mulai default hari ini', await page.inputValue('#inSpMulai'), '2026-12-20');
    await page.fill('#inSpNama', 'bluSaving baru');
    await page.fill('#inSpPokok', '12500000');
    await page.fill('#inSpBunga', '3');
    await page.fill('#inSpCatatan', 'dari Sir');
    await page.click('#btnSimpanSp');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'simpananSimpan');
    sama('sekali simpananSimpan', simpan.length, 1);
    sama('payload simpanan baru', simpan[0][1], {
      nama: 'bluSaving baru', jenis: 'tabungan', akun_id: 1, pokok: 12500000, bunga: '3',
      tanggal_mulai: '2026-12-20', tenor_bulan: null, catatan: 'dari Sir',
    });
    sama('kembali ke daftar', await page.evaluate(() => location.hash), '#/simpanan');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Simpanan: form edit terisi + simpan dengan id ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/simpanan/2');
    sama('judul form ubah', (await ambil(page, 'spFormTitle')).teks, 'Ubah simpanan');
    sama('nama terisi', await page.inputValue('#inSpNama'), 'bluDeposit 3 bln');
    sama('pokok terformat', await page.inputValue('#inSpPokok'), '5.000.000');
    sama('bunga terisi', await page.inputValue('#inSpBunga'), '4');
    sama('tenor terisi', await page.inputValue('#inSpTenor'), '3');
    ok('tombol hapus tampil di edit', (await ambil(page, 'spHapus')).tampil);
    ok('kartu bunga tampil (detail)', (await ambil(page, 'spBungaCard')).tampil);
    ok('proyeksi jatuh tempo tampil', (await ambil(page, 'spBProyeksiWrap')).tampil);
    ok('proyeksi menyebut tanggal', (await ambil(page, 'spBProyeksiMeta')).teks.includes('20 Jan 2027'), (await ambil(page, 'spBProyeksiMeta')).teks);
    await page.fill('#inSpPokok', '5.500.000');
    await page.click('#btnSimpanSp');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'simpananSimpan');
    sama('payload edit punya id', simpan[0][1].id, 2);
    sama('payload edit pokok baru', simpan[0][1].pokok, 5500000);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Simpanan: validasi form (pokok & bunga) ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/simpanan/baru');
    await page.fill('#inSpNama', 'X');
    await page.fill('#inSpPokok', '');
    await page.fill('#inSpBunga', 'abc');
    await page.click('#btnSimpanSp');
    sama('tidak ada panggilan simpan saat tidak valid', (await panggilan(page)).filter((p) => p[0] === 'simpananSimpan').length, 0);
    ok('error pokok tampil', (await ambil(page, 'errSpPokok')).tampil);
    ok('error bunga tampil', (await ambil(page, 'errSpBunga')).tampil);
    ok('field pokok ditandai', (await ambil(page, 'fldSpPokok')).kelas.includes('is-error'));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Simpanan: hapus → dialog konfirmasi ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/simpanan/1');
    await page.click('#spHapus');
    ok('dialog konfirmasi tampil', (await ambil(page, 'dialog')).tampil);
    sama('tidak ada hapus sebelum konfirmasi', (await panggilan(page)).filter((p) => p[0] === 'simpananHapus').length, 0);
    await page.click('#dlgActions .btn--danger');
    const hapus = (await panggilan(page)).filter((p) => p[0] === 'simpananHapus');
    sama('sekali simpananHapus dengan id', hapus.map((p) => p[1]), [{ id: 1 }]);
    sama('kembali ke daftar', await page.evaluate(() => location.hash), '#/simpanan');
    ok('dialog tertutup', !(await ambil(page, 'dialog')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Simpanan: deposito jatuh tempo (batas 30 hari, lewat, aman) ==');
  {
    const { page, errors } = await halamanM3c(browser, { simpanan: [
      Object.assign({}, SIMPANAN[1], { id: 3, nama: 'dep lewat', jatuh_tempo: '2026-12-01' }),
      Object.assign({}, SIMPANAN[1], { id: 4, nama: 'dep 30 hari', jatuh_tempo: '2027-01-19' }),
      Object.assign({}, SIMPANAN[1], { id: 5, nama: 'dep jauh', jatuh_tempo: '2027-06-01' }),
    ] });
    await bukaRute(page, '#/simpanan');
    const kartu = await page.evaluate(() => [...document.querySelectorAll('#spList .card')].map((c) => c.textContent));
    ok('badge lewat jatuh tempo', kartu[0].includes('Lewat jatuh tempo 19 hari'), kartu[0]);
    ok('bunga berhenti di jatuh tempo', kartu[0].includes('(42 hari)'), kartu[0]);
    ok('badge tepat 30 hari', kartu[1].includes('Jatuh tempo 30 hari lagi'), kartu[1]);
    ok('31+ hari tanpa badge', !kartu[2].includes('jatuh tempo'), kartu[2]);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Simpanan: kartu Beranda + tanda deposito ==');
  {
    const ringkasanSp = Object.assign({}, RINGKASAN, {
      simpanan: {
        jumlah: 2, pokok: 15000000, bunga_kotor: 261000, pajak: 52200, bunga_bersih: 208800,
        nilai: 15208800, bunga_bulan_ini: 21100,
        jatuh_tempo: [{ id: 2, nama: 'bluDeposit 3 bln', tanggal: '2027-01-20', hari_lagi: 31 }],
      },
    });
    const { page, errors } = await halamanM3c(browser, { ringkasan: ringkasanSp });
    await page.evaluate(() => window.__jalankanMuat());
    sama('nilai simpanan di beranda', (await ambil(page, 'simpananNilai')).teks, 'Rp15.208.800');
    sama('bunga bulan ini di beranda', (await ambil(page, 'simpananBungaBulan')).teks, 'Rp21.100');
    sama('pokok di beranda', (await ambil(page, 'simpananPokok')).teks, 'Rp15.000.000');
    sama('bunga berjalan di beranda', (await ambil(page, 'simpananBungaBerjalan')).teks, 'Rp208.800');
    ok('strip jatuh tempo tampil', (await ambil(page, 'simpananJatuhStrip')).tampil);
    ok('strip menyebut nama deposito', (await ambil(page, 'simpananJatuhTxt')).teks.includes('bluDeposit 3 bln 31 hari lagi'), (await ambil(page, 'simpananJatuhTxt')).teks);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Simpanan: angka Beranda berubah setelah simpanan ditambahkan ==');
  {
    // ringkasanDinamis: mock menghitung total = dompet + emas + simpanan dari db,
    // seperti Rust. Sebelum ada simpanan total = 22.095.000 + 36.635.000.
    const { page, errors } = await halamanM3c(browser, { ringkasanDinamis: true, simpanan: [] });
    await bukaRute(page, '#/beranda');
    await page.evaluate(() => window.__jalankanMuat());
    sama('total sebelum simpanan', (await ambil(page, 'totalKekayaan')).teks, 'Rp58.730.000');
    sama('rincian sebelum simpanan', (await ambil(page, 'totalRincian')).teks,
      'Dompet Rp22.095.000 · Emas Rp36.635.000 · Simpanan Rp0');

    await bukaRute(page, '#/simpanan/baru');
    await page.fill('#inSpNama', 'bluSaving');
    await page.fill('#inSpPokok', '10000000');
    await page.fill('#inSpBunga', '2,75');
    await page.fill('#inSpMulai', '2026-01-01');
    await page.click('#btnSimpanSp');

    await bukaRute(page, '#/beranda');
    await page.evaluate(() => window.__jalankanMuat());
    // 353 hari: bunga bersih 212.767 (sama dengan angka layar Simpanan) → 10.212.767.
    sama('total sesudah simpanan', (await ambil(page, 'totalKekayaan')).teks, 'Rp68.942.767');
    sama('rincian sesudah simpanan', (await ambil(page, 'totalRincian')).teks,
      'Dompet Rp22.095.000 · Emas Rp36.635.000 · Simpanan Rp10.212.767');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Simpanan: belum ada simpanan (field kosong) → total tetap dompet + emas ==');
  {
    // ringkasan lama tanpa field simpanan sama sekali: UI tidak boleh error, tampil Rp0.
    const { page, errors } = await halamanM3c(browser, {
      simpanan: [],
      ringkasan: Object.assign({}, RINGKASAN, { total_kekayaan: 22095000 + 36635000, simpanan: undefined }),
    });
    await page.evaluate(() => window.__jalankanMuat());
    sama('total tanpa simpanan', (await ambil(page, 'totalKekayaan')).teks, 'Rp58.730.000');
    sama('rincian simpanan Rp0', (await ambil(page, 'totalRincian')).teks,
      'Dompet Rp22.095.000 · Emas Rp36.635.000 · Simpanan Rp0');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Simpanan: segmen jenis deposito → payload ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/simpanan/baru');
    await page.click('#segDeposito');
    sama('segmen deposito aktif', await page.getAttribute('#segDeposito', 'aria-pressed'), 'true');
    sama('segmen tabungan nonaktif', await page.getAttribute('#segTabungan', 'aria-pressed'), 'false');
    await page.fill('#inSpNama', 'Dep baru');
    await page.fill('#inSpPokok', '5.000.000');
    await page.fill('#inSpBunga', '4');
    await page.fill('#inSpTenor', '3');
    await page.click('#btnSimpanSp');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'simpananSimpan');
    sama('payload jenis deposito + tenor', [simpan[0][1].jenis, simpan[0][1].tenor_bulan], ['deposito', 3]);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  } finally {
    TANGGAL_UJI = null;
  }
}


// ── uji Utang/piutang ───────────────────────────────────────────────────
async function ujiUtang(browser) {
  // Fixture UTANG bertanggal relatif HARI_INI_SP; kunci tanggal selama blok.
  TANGGAL_UJI = HARI_INI_SP;
  try {
  const kartuUtang = (page) => page.evaluate(() => [...document.querySelectorAll('#utList .card')].map((c) => c.textContent));

  console.log('\n== Utang: daftar + total (hanya belum lunas) ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/utang');
    // piutang belum lunas 250.000 (Andi 500.000 sudah lunas), utang 150.000 + 900.000.
    sama('total piutang', (await ambil(page, 'utTotalPiutang')).teks, 'Rp250.000');
    sama('total utang', (await ambil(page, 'utTotalUtang')).teks, 'Rp1.050.000');
    sama('selisih bertanda minus', (await ambil(page, 'utTotalSaldo')).teks, '−Rp800.000');
    ok('selisih diberi warna turun', (await ambil(page, 'utTotalSaldo')).kelas.includes('down'));
    const kartu = await kartuUtang(page);
    sama('jumlah kartu', kartu.length, 4);
    ok('belum lunas di atas, lunas di bawah', kartu[3].includes('Andi'), kartu[3]);
    ok('jatuh tempo lewat ditandai', kartu[0].includes('Lewat 3 hari'), kartu[0]);
    ok('piutang bertanda plus', kartu[0].includes('+Rp250.000'), kartu[0]);
    ok('utang bertanda minus', kartu.some((k) => k.includes('Sari') && k.includes('−Rp150.000')), kartu[1]);
    sama('ringkas jumlah belum lunas', (await ambil(page, 'utRingkas')).teks, '3 belum lunas dari 4 catatan');
    ok('state kosong sembunyi', !(await ambil(page, 'utKosong')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Utang: kosong ==');
  {
    const { page, errors } = await halamanM3c(browser, { utang: [] });
    await bukaRute(page, '#/utang');
    ok('state kosong tampil', (await ambil(page, 'utKosong')).tampil);
    sama('total nol', (await ambil(page, 'utTotalPiutang')).teks, 'Rp0');
    sama('ringkas kosong', (await ambil(page, 'utRingkas')).teks, '');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Utang: error list ==');
  {
    const { page, errors } = await halamanM3c(browser, { utangError: 'Gagal baca utang' });
    await bukaRute(page, '#/utang');
    ok('alert error tampil', (await ambil(page, 'utError')).tampil);
    sama('pesan error dari bridge', (await ambil(page, 'utErrorTxt')).teks, 'Gagal baca utang');
    ok('state kosong tidak menutupi error', !(await ambil(page, 'utKosong')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Utang: form baru → payload utangSimpan ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/utang/baru');
    sama('judul form tambah', (await ambil(page, 'utFormTitle')).teks, 'Tambah utang');
    ok('tanpa tombol hapus di form baru', !(await ambil(page, 'utHapus')).tampil);
    sama('arah default piutang', await page.getAttribute('#segPiutang', 'aria-pressed'), 'true');
    sama('tanggal default hari ini', await page.inputValue('#inUtTanggal'), HARI_INI_SP);
    await page.fill('#inUtPihak', 'Rina');
    await page.fill('#inUtNominal', '1250000');
    await page.click('#segUtang');
    sama('arah jadi utang', await page.getAttribute('#segUtang', 'aria-pressed'), 'true');
    await page.fill('#inUtJatuh', geserHari(14));
    await page.fill('#inUtCatatan', 'bayar gajian');
    await page.click('#btnSimpanUt');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'utangSimpan');
    sama('sekali utangSimpan', simpan.length, 1);
    sama('payload utang baru', simpan[0][1], {
      nama_pihak: 'Rina', arah: 'utang', nominal: 1250000, tanggal: HARI_INI_SP,
      jatuh_tempo: geserHari(14), catatan: 'bayar gajian',
    });
    sama('kembali ke daftar', await page.evaluate(() => location.hash), '#/utang');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Utang: form edit terisi + simpan dengan id ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/utang/2');
    sama('judul form ubah', (await ambil(page, 'utFormTitle')).teks, 'Ubah utang');
    sama('pihak terisi', await page.inputValue('#inUtPihak'), 'Sari');
    sama('nominal terformat', await page.inputValue('#inUtNominal'), '150.000');
    sama('arah utang aktif', await page.getAttribute('#segUtang', 'aria-pressed'), 'true');
    sama('jatuh tempo terisi', await page.inputValue('#inUtJatuh'), geserHari(7));
    ok('tombol hapus tampil di edit', (await ambil(page, 'utHapus')).tampil);
    await page.fill('#inUtNominal', '175.000');
    await page.click('#btnSimpanUt');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'utangSimpan');
    sama('payload edit punya id', simpan[0][1].id, 2);
    sama('payload edit nominal baru', simpan[0][1].nominal, 175000);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Utang: validasi nominal ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/utang/baru');
    await page.fill('#inUtPihak', 'X');
    await page.fill('#inUtNominal', '');
    await page.click('#btnSimpanUt');
    sama('tidak ada panggilan simpan saat nominal kosong', (await panggilan(page)).filter((p) => p[0] === 'utangSimpan').length, 0);
    ok('error nominal tampil', (await ambil(page, 'errUtNominal')).tampil);
    ok('field nominal ditandai', (await ambil(page, 'fldUtNominal')).kelas.includes('is-error'));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Utang: tombol lunas → utangLunasi, lalu batal lunas ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/utang');
    const klikLunas = (pihak) => page.evaluate((x) => [...document.querySelectorAll('#utList .card')]
      .find((c) => c.textContent.includes(x)).querySelectorAll('button')[1].click(), pihak);
    await klikLunas('Sari');
    const lunasi = (await panggilan(page)).filter((p) => p[0] === 'utangLunasi');
    sama('sekali utangLunasi', lunasi.length, 1);
    sama('lunasi membawa id + lunas true', [lunasi[0][1].id, lunasi[0][1].lunas], [2, true]);
    // Setelah dimuat ulang, saldo total berubah: utang Sari hilang dari total.
    sama('total utang berkurang', (await ambil(page, 'utTotalUtang')).teks, 'Rp900.000');
    await klikLunas('Sari');
    const batal = (await panggilan(page)).filter((p) => p[0] === 'utangLunasi');
    sama('batal lunas mengirim lunas false', batal[1][1].lunas, false);
    sama('total utang pulih', (await ambil(page, 'utTotalUtang')).teks, 'Rp1.050.000');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Utang: hapus → dialog konfirmasi ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/utang/1');
    await page.click('#utHapus');
    ok('dialog konfirmasi tampil', (await ambil(page, 'dialog')).tampil);
    sama('tidak ada hapus sebelum konfirmasi', (await panggilan(page)).filter((p) => p[0] === 'utangHapus').length, 0);
    await page.click('#dlgActions .btn--danger');
    const hapus = (await panggilan(page)).filter((p) => p[0] === 'utangHapus');
    sama('sekali utangHapus dengan id', hapus.map((p) => p[1]), [{ id: 1 }]);
    sama('kembali ke daftar', await page.evaluate(() => location.hash), '#/utang');
    ok('dialog tertutup', !(await ambil(page, 'dialog')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Utang: kartu di Beranda (bukan bagian kekayaan) ==');
  {
    const ringkasan = Object.assign({}, RINGKASAN, { utang: { piutang: 250000, utang: 1050000, saldo: -800000, dekat_jatuh_tempo: 2 } });
    const { page, errors } = await halamanM3c(browser, { ringkasan: ringkasan });
    await bukaRute(page, '#/beranda');
    await page.evaluate(() => window.__jalankanMuat());
    ok('kartu utang tampil', (await ambil(page, 'berandaUtang')).tampil);
    sama('piutang di beranda', (await ambil(page, 'utBerPiutang')).teks, 'Rp250.000');
    sama('utang di beranda', (await ambil(page, 'utBerUtang')).teks, 'Rp1.050.000');
    const meta = (await ambil(page, 'utBerMeta')).teks;
    ok('meta menyebut selisih + jatuh tempo', meta.includes('−Rp800.000') && meta.includes('2 mendekati'), meta);
    sama('total kekayaan tidak berubah', (await ambil(page, 'totalKekayaan')).teks, 'Rp73.938.800');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Utang: tanpa catatan → kartu Beranda sembunyi ==');
  {
    const { page } = await halamanM3c(browser, { utang: [] }); // RINGKASAN tanpa field utang
    await bukaRute(page, '#/beranda');
    await page.evaluate(() => window.__jalankanMuat());
    ok('kartu utang sembunyi', !(await ambil(page, 'berandaUtang')).tampil);
    await page.close();
  }

  for (const [w, h] of [[360, 640], [412, 915]]) {
    console.log('\n== Utang layout ' + w + '×' + h + ' ==');
    const { page, errors } = await halamanM3c(browser, {}, { width: w, height: h });
    await bukaRute(page, '#/utang');
    const cek = await page.evaluate(CEK_HALAMAN);
    ok('overflow 0', cek.overflow.length === 0, cek.overflow.join('; '));
    ok('sentuh ≥44', cek.sentuh.length === 0, cek.sentuh.join('; '));
    ok('kontras ≥4,5', cek.kontras.length === 0, cek.kontras.join('; '));
    ok('teks ≥15px', cek.teksKecil.length === 0, cek.teksKecil.join('; '));
    await bukaRute(page, '#/utang/baru');
    const cekForm = await page.evaluate(CEK_HALAMAN);
    ok('overflow 0 (form)', cekForm.overflow.length === 0, cekForm.overflow.join('; '));
    ok('sentuh ≥44 (form)', cekForm.sentuh.length === 0, cekForm.sentuh.join('; '));
    ok('kontras ≥4,5 (form)', cekForm.kontras.length === 0, cekForm.kontras.join('; '));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  } finally {
    TANGGAL_UJI = null;
  }
}

// ── uji Target tabungan (M9) ───────────────────────────────────────────────
async function ujiTarget(browser) {
  TANGGAL_UJI = '2026-12-21'; // angka contoh TARGET dihitung dari tanggal ini
  try {
  console.log('\n== Target: kartu Beranda (aktif saja, progres + perkiraan) ==');
  {
    const { page, errors } = await halamanM3c(browser, { target: TARGET });
    await bukaRute(page, '#/beranda');
    await page.evaluate(() => window.__jalankanMuat());
    ok('kartu target tampil', (await ambil(page, 'targetCard')).tampil);
    const baris = await page.evaluate(() => [...document.querySelectorAll('#targetRingkas .ang')].map((b) => b.textContent));
    sama('hanya target aktif', baris.length, 2);
    ok('urut aktif terbaru dulu', baris[0].includes('Laptop baru') && baris[1].includes('Dana darurat'), baris.join(' | '));
    ok('nonaktif tidak di Beranda', !baris.join(' ').includes('HP'), baris.join(' | '));
    ok('Dana darurat: 40% + sisa', baris[1].includes('Rp1.200.000 dari Rp3.000.000') && baris[1].includes('40%') && baris[1].includes('sisa Rp1.800.000'), baris[1]);
    ok('Dana darurat: perkiraan 20 Jan 2027 (30 hari)', baris[1].includes('20 Jan 2027') && baris[1].includes('30 hari lagi'), baris[1]);
    ok('Laptop di-cap 100% + tercapai', baris[0].includes('Rp1.000.000 dari Rp1.000.000') && baris[0].includes('100%') && baris[0].includes('Tercapai'), baris[0]);
    ok('Laptop: kelebihan dilaporkan', baris[0].includes('Total setoran Rp1.300.000'), baris[0]);
    const lebar = await page.evaluate(() => [...document.querySelectorAll('#targetRingkas .prog__isi')].map((b) => b.style.width));
    sama('lebar bar di-cap 100', lebar, ['100%', '40%']);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Target: daftar lengkap (tanpa setoran, sumber simpanan, nonaktif) ==');
  {
    const { page, errors } = await halamanM3c(browser, { target: TARGET });
    await bukaRute(page, '#/target');
    const kartu = await page.evaluate(() => [...document.querySelectorAll('#targetList .card')].map((c) => c.textContent));
    sama('3 kartu target', kartu.length, 3);
    ok('Laptop tercapai', kartu[0].includes('Laptop baru') && kartu[0].includes('Tercapai') && kartu[0].includes('Target tercapai.'), kartu[0]);
    ok('Dana darurat: tenggat + laju setoran', kartu[1].includes('Tenggat rencana 30 Jun 2027') && kartu[1].includes('Perkiraan tercapai 20 Jan 2027 (30 hari lagi)'), kartu[1]);
    ok('HP: sumber simpanan + nonaktif', kartu[2].includes('Nonaktif') && kartu[2].includes('Sumber: simpanan bluDeposit 3 bln'), kartu[2]);
    ok('HP: tanpa perkiraan tanggal', !kartu[2].includes('Perkiraan tercapai'), kartu[2]);
    ok('HP: persen 1 desimal (koma)', kartu[2].includes('83,3%'), kartu[2]);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Target: form tambah → validasi → targetSimpan ==');
  {
    const { page, errors } = await halamanM3c(browser, { target: TARGET });
    await bukaRute(page, '#/target/baru');
    sama('judul form', (await ambil(page, 'tgFormTitle')).teks, 'Tambah target');
    ok('seg manual aktif', await page.evaluate(() => document.getElementById('segTgManual').getAttribute('aria-pressed') === 'true'));
    ok('pilihan simpanan sembunyi', !(await ambil(page, 'fldTgSimpanan')).tampil);
    ok('seksi setoran sembunyi (target baru)', !(await ambil(page, 'tgSetorSec')).tampil);
    await page.click('#btnSimpanTg');
    sama('tidak ada targetSimpan saat kosong', (await panggilan(page)).filter((p) => p[0] === 'targetSimpan').length, 0);
    ok('error nama tampil', (await ambil(page, 'errTgNama')).tampil);
    ok('error nominal tampil', (await ambil(page, 'errTgNominal')).tampil);
    await page.fill('#inTgNama', '  Motor  ');
    await page.fill('#inTgNominal', '12.500.000');
    await page.fill('#inTgTanggal', '2027-03-01');
    await page.click('#btnSimpanTg');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'targetSimpan');
    sama('sekali targetSimpan', simpan.length, 1);
    sama('payload target baru', simpan[0][1], { nama: 'Motor', nominal_target: 12500000, tanggal_target: '2027-03-01', simpanan_id: null, aktif: true });
    sama('kembali ke daftar', await page.evaluate(() => location.hash), '#/target');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Target: sumber simpanan ==');
  {
    const { page, errors } = await halamanM3c(browser, { target: TARGET });
    await bukaRute(page, '#/target/baru');
    await page.click('#segTgSimpanan');
    ok('pilihan simpanan tampil', (await ambil(page, 'fldTgSimpanan')).tampil);
    const opsi = await page.evaluate(() => [...document.querySelectorAll('#inTgSimpanan option')].map((o) => o.textContent));
    sama('opsi simpanan dari simpananList', opsi, ['Pilih simpanan', 'bluSaving · Rp10.000.000', 'bluDeposit 3 bln · Rp5.000.000']);
    await page.fill('#inTgNama', 'Dana pendidikan');
    await page.fill('#inTgNominal', '5.000.000');
    await page.click('#btnSimpanTg');
    ok('error simpanan tampil', (await ambil(page, 'errTgSimpanan')).tampil);
    await page.selectOption('#inTgSimpanan', '1');
    await page.click('#btnSimpanTg');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'targetSimpan');
    sama('sekali targetSimpan', simpan.length, 1);
    sama('payload simpanan_id 1', [simpan[0][1].simpanan_id, simpan[0][1].tanggal_target], [1, null]);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Target: form edit → setoran manual + hapus setoran ==');
  {
    const { page, errors } = await halamanM3c(browser, { target: TARGET });
    await bukaRute(page, '#/target/1');
    sama('judul ubah', (await ambil(page, 'tgFormTitle')).teks, 'Ubah target');
    sama('nama terisi', await page.inputValue('#inTgNama'), 'Dana darurat');
    sama('nominal terformat', await page.inputValue('#inTgNominal'), '3.000.000');
    sama('tanggal target terisi', await page.inputValue('#inTgTanggal'), '2027-06-30');
    ok('tombol hapus tampil', (await ambil(page, 'tgHapus')).tampil);
    ok('seksi setoran tampil', (await ambil(page, 'tgSetorSec')).tampil);
    const setoran = await page.evaluate(() => [...document.querySelectorAll('#tgSetoranList .row2')].map((r) => r.textContent));
    sama('2 setoran', setoran.length, 2);
    ok('setoran terbaru dulu', setoran[0].includes('11 Des 2026') && setoran[0].includes('Rp600.000'), setoran[0]);
    sama('tanggal setoran default hari ini', await page.inputValue('#inTgSetorTanggal'), '2026-12-21');
    await page.fill('#inTgSetorNominal', '500.000');
    await page.click('#btnTambahSetor');
    const setor = (await panggilan(page)).filter((p) => p[0] === 'targetSetor');
    sama('sekali targetSetor', setor.map((p) => p[1]), [{ target_id: 1, nominal: 500000, tanggal: '2026-12-21' }]);
    sama('daftar setoran ikut diperbarui', await page.evaluate(() => document.querySelectorAll('#tgSetoranList .row2').length), 3);
    await page.evaluate(() => [...document.querySelectorAll('#tgSetoranList .row2 button')][0].click());
    ok('dialog hapus setoran tampil', (await ambil(page, 'dialog')).tampil);
    sama('belum ada targetSetorHapus sebelum konfirmasi', (await panggilan(page)).filter((p) => p[0] === 'targetSetorHapus').length, 0);
    await page.click('#dlgActions .btn--danger');
    const hapus = (await panggilan(page)).filter((p) => p[0] === 'targetSetorHapus');
    sama('sekali targetSetorHapus', hapus.map((p) => p[1]), [{ id: 100 }]);
    sama('daftar setoran berkurang', await page.evaluate(() => document.querySelectorAll('#tgSetoranList .row2').length), 2);
    await page.fill('#inTgNominal', '3.500.000');
    await page.click('#btnSimpanTg');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'targetSimpan');
    sama('payload ubah id 1', [simpan[0][1].id, simpan[0][1].nominal_target, simpan[0][1].aktif], [1, 3500000, true]);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Target: status nonaktif di form edit ==');
  {
    const { page, errors } = await halamanM3c(browser, { target: TARGET });
    await bukaRute(page, '#/target/3');
    ok('seg nonaktif terpilih', await page.evaluate(() => document.getElementById('segTgNonaktif').getAttribute('aria-pressed') === 'true'));
    ok('sumber simpanan terpilih', await page.evaluate(() => document.getElementById('segTgSimpanan').getAttribute('aria-pressed') === 'true'));
    sama('simpanan edit terpilih', await page.inputValue('#inTgSimpanan'), '2');
    ok('seksi setoran sembunyi untuk sumber simpanan', !(await ambil(page, 'tgSetorSec')).tampil);
    await page.click('#segTgAktif');
    await page.click('#btnSimpanTg');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'targetSimpan');
    sama('aktif true + simpanan tetap', [simpan[0][1].aktif, simpan[0][1].simpanan_id], [true, 2]);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Target: hapus → dialog konfirmasi ==');
  {
    const { page, errors } = await halamanM3c(browser, { target: TARGET });
    await bukaRute(page, '#/target/1');
    await page.click('#tgHapus');
    ok('dialog konfirmasi tampil', (await ambil(page, 'dialog')).tampil);
    sama('tidak ada hapus sebelum konfirmasi', (await panggilan(page)).filter((p) => p[0] === 'targetHapus').length, 0);
    await page.click('#dlgActions .btn--danger');
    sama('sekali targetHapus dengan id', (await panggilan(page)).filter((p) => p[0] === 'targetHapus').map((p) => p[1]), [{ id: 1 }]);
    sama('kembali ke daftar', await page.evaluate(() => location.hash), '#/target');
    ok('dialog tertutup', !(await ambil(page, 'dialog')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Target: kosong + error muat ==');
  {
    const { page } = await halamanM3c(browser, { target: [] });
    await bukaRute(page, '#/beranda');
    await page.evaluate(() => window.__jalankanMuat());
    ok('kartu Beranda sembunyi', !(await ambil(page, 'targetCard')).tampil);
    await bukaRute(page, '#/target');
    ok('state kosong tampil', (await ambil(page, 'targetKosong')).tampil);
    ok('daftar sembunyi', !(await ambil(page, 'targetList')).tampil);
    await page.close();
  }
  {
    const { page, errors } = await halamanM3c(browser, { targetError: 'Gagal baca target' });
    await bukaRute(page, '#/target');
    ok('alert error tampil', (await ambil(page, 'targetError')).tampil);
    ok('pesan error dari bridge', (await ambil(page, 'targetErrorTxt')).teks.includes('Gagal baca target'));
    ok('state kosong sembunyi saat error', !(await ambil(page, 'targetKosong')).tampil);
    await page.click('#btnTargetLagi');
    sama('coba lagi memanggil ulang', (await panggilan(page)).filter((p) => p[0] === 'targetList').length, 2);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  for (const [w, h] of [[360, 640], [412, 915]]) {
    console.log('\n== Target layout ' + w + '×' + h + ' ==');
    const { page, errors } = await halamanM3c(browser, { target: TARGET }, { width: w, height: h });
    await bukaRute(page, '#/target');
    const cek = await page.evaluate(CEK_HALAMAN);
    ok('overflow 0', cek.overflow.length === 0, cek.overflow.join('; '));
    ok('sentuh ≥44', cek.sentuh.length === 0, cek.sentuh.join('; '));
    ok('kontras ≥4,5', cek.kontras.length === 0, cek.kontras.join('; '));
    ok('teks ≥15px', cek.teksKecil.length === 0, cek.teksKecil.join('; '));
    await bukaRute(page, '#/target/1');
    const cekForm = await page.evaluate(CEK_HALAMAN);
    ok('overflow 0 (form)', cekForm.overflow.length === 0, cekForm.overflow.join('; '));
    ok('sentuh ≥44 (form)', cekForm.sentuh.length === 0, cekForm.sentuh.join('; '));
    ok('kontras ≥4,5 (form)', cekForm.kontras.length === 0, cekForm.kontras.join('; '));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  } finally {
    TANGGAL_UJI = null;
  }
}

// ── uji Anggaran (M5) ────────────────────────────────────────────────────
async function ujiAnggaran(browser) {
  TANGGAL_UJI = HARI_INI_SP; // status memakai bulan berjalan (2026-12)
  try {
  console.log('\n== Anggaran: daftar status bulan ini (persen, peringatan, lewat, batas 0) ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/anggaran');
    ok('meta bulan tampil', (await ambil(page, 'anggaranBulanMeta')).teks.includes('Desember 2026'), (await ambil(page, 'anggaranBulanMeta')).teks);
    const kartu = await page.evaluate(() => [...document.querySelectorAll('#anggaranList .card')].map((c) => c.textContent));
    sama('jumlah kartu anggaran', kartu.length, 4);
    // Urut kategori: Hiburan, Makan, Tagihan, Transport.
    ok('Makan 85% peringatan', kartu[1].includes('Hampir penuh') && kartu[1].includes('85%'), kartu[1]);
    ok('Makan terpakai/batas/sisa', kartu[1].includes('Rp850.000 dari Rp1.000.000') && kartu[1].includes('sisa Rp150.000'), kartu[1]);
    ok('Transport 50% aman', kartu[3].includes('Aman') && kartu[3].includes('50%'), kartu[3]);
    ok('Tagihan lewat batas + selisih', kartu[2].includes('Lewat batas') && kartu[2].includes('125%') && kartu[2].includes('lewat Rp100.000'), kartu[2]);
    ok('Hiburan batas 0 → persen —', kartu[0].includes('Aman') && kartu[0].includes('· —'), kartu[0]);
    const lebar = await page.evaluate(() => [...document.querySelectorAll('#anggaranList .prog__isi')].map((b) => b.style.width));
    sama('lebar bar: batas 0 tanpa transaksi = 0%', lebar[0], '0%');
    sama('lebar bar Makan', lebar[1], '85%');
    sama('lebar bar Tagihan dibatasi 100%', lebar[2], '100%');
    sama('lebar bar Transport', lebar[3], '50%');
    const warna = await page.evaluate(() => [...document.querySelectorAll('#anggaranList .prog__isi')].map((b) => b.className));
    ok('bar Makan peringatan', /prog__isi--warn/.test(warna[1]), warna[1]);
    ok('bar Tagihan lewat', /prog__isi--lewat/.test(warna[2]), warna[2]);
    ok('bar Transport aman', warna[3].trim() === 'prog__isi', warna[3]);
    ok('state kosong sembunyi', !(await ambil(page, 'anggaranKosong')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Anggaran: kosong ==');
  {
    const { page, errors } = await halamanM3c(browser, { anggaran: [], pakai: {} });
    await bukaRute(page, '#/anggaran');
    ok('state kosong tampil', (await ambil(page, 'anggaranKosong')).tampil);
    sama('daftar kosong', (await page.evaluate(() => document.querySelectorAll('#anggaranList .card').length)), 0);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Anggaran: error list ==');
  {
    const { page, errors } = await halamanM3c(browser, { anggaranError: 'Gagal baca anggaran' });
    await bukaRute(page, '#/anggaran');
    ok('alert error tampil', (await ambil(page, 'anggaranError')).tampil);
    sama('pesan error dari bridge', (await ambil(page, 'anggaranErrorTxt')).teks, 'Gagal baca anggaran');
    ok('state kosong tidak menutupi error', !(await ambil(page, 'anggaranKosong')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Anggaran: baris khusus bulan menimpa baris umum ==');
  {
    const { page, errors } = await halamanM3c(browser, {
      anggaran: [
        Object.assign({}, ANGGARAN[0]),
        Object.assign({}, ANGGARAN[0], { id: 7, batas: 500000, bulan: '2026-12' }),
      ],
      pakai: { Makan: 850000 },
    });
    await bukaRute(page, '#/anggaran');
    const kartu = await page.evaluate(() => [...document.querySelectorAll('#anggaranList .card')].map((c) => c.textContent));
    sama('satu kartu Makan', kartu.filter((k) => k.includes('Makan')).length, 1);
    ok('batas khusus Desember dipakai', kartu[0].includes('dari Rp500.000') && kartu[0].includes('Lewat batas'), kartu[0]);
    ok('kartu menyebut batas khusus', kartu[0].includes('Batas khusus Desember 2026'), kartu[0]);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Anggaran: kartu ringkas Beranda ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/beranda');
    await page.evaluate(() => window.__jalankanMuat());
    ok('kartu anggaran tampil', (await ambil(page, 'anggaranCard')).tampil);
    const baris = await page.evaluate(() => [...document.querySelectorAll('#anggaranRingkas .ang')].map((b) => b.textContent));
    sama('4 baris ringkas', baris.length, 4);
    ok('ringkas Makan menyebut persen', baris[1].includes('Makan') && baris[1].includes('85%'), baris[1]);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  {
    const { page, errors } = await halamanM3c(browser, { anggaran: [], pakai: {} });
    await bukaRute(page, '#/beranda');
    await page.evaluate(() => window.__jalankanMuat());
    ok('kartu anggaran sembunyi bila kosong', !(await ambil(page, 'anggaranCard')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Anggaran: form baru → payload anggaranSimpan ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/anggaran/baru');
    sama('judul form tambah', (await ambil(page, 'angFormTitle')).teks, 'Tambah anggaran');
    ok('tanpa tombol hapus di form baru', !(await ambil(page, 'angHapus')).tampil);
    await page.fill('#inAngKat', 'Belanja');
    await page.fill('#inAngBatas', '1500000');
    await page.selectOption('#inAngBulan', '');
    await page.click('#btnSimpanAng');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'anggaranSimpan');
    sama('sekali anggaranSimpan', simpan.length, 1);
    sama('payload anggaran baru', simpan[0][1], { kategori: 'Belanja', batas: 1500000, bulan: null });
    sama('kembali ke daftar', await page.evaluate(() => location.hash), '#/anggaran');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Anggaran: form edit terisi + simpan dengan id ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/anggaran/2');
    sama('judul form ubah', (await ambil(page, 'angFormTitle')).teks, 'Ubah anggaran');
    sama('kategori terisi', await page.inputValue('#inAngKat'), 'Transport');
    sama('batas terformat', await page.inputValue('#inAngBatas'), '300.000');
    sama('bulan terpilih', await page.inputValue('#inAngBulan'), '');
    ok('tombol hapus tampil di edit', (await ambil(page, 'angHapus')).tampil);
    await page.fill('#inAngBatas', '350000');
    await page.click('#btnSimpanAng');
    const simpan = (await panggilan(page)).filter((p) => p[0] === 'anggaranSimpan');
    sama('payload edit punya id', simpan[0][1].id, 2);
    sama('payload edit batas baru', simpan[0][1].batas, 350000);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Anggaran: validasi form ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/anggaran/baru');
    await page.fill('#inAngKat', '');
    await page.fill('#inAngBatas', 'abc');
    await page.click('#btnSimpanAng');
    sama('tidak ada panggilan simpan saat tidak valid', (await panggilan(page)).filter((p) => p[0] === 'anggaranSimpan').length, 0);
    ok('error kategori tampil', (await ambil(page, 'errAngKat')).tampil);
    ok('error batas tampil', (await ambil(page, 'errAngBatas')).tampil);
    ok('field kategori ditandai', (await ambil(page, 'fldAngKat')).kelas.includes('is-error'));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Anggaran: hapus → dialog konfirmasi ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/anggaran/1');
    await page.click('#angHapus');
    ok('dialog konfirmasi tampil', (await ambil(page, 'dialog')).tampil);
    sama('tidak ada hapus sebelum konfirmasi', (await panggilan(page)).filter((p) => p[0] === 'anggaranHapus').length, 0);
    await page.click('#dlgActions .btn--danger');
    const hapus = (await panggilan(page)).filter((p) => p[0] === 'anggaranHapus');
    sama('sekali anggaranHapus dengan id', hapus.map((p) => p[1]), [{ id: 1 }]);
    sama('kembali ke daftar', await page.evaluate(() => location.hash), '#/anggaran');
    ok('dialog tertutup', !(await ambil(page, 'dialog')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Anggaran: rute + layout 360×640 ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/anggaran');
    sama('tab dompet aktif', await page.evaluate(() => [...document.querySelectorAll('.tab')].filter((t) => t.getAttribute('aria-current') === 'page').map((t) => t.dataset.tab)), ['dompet']);
    ok('layar anggaran tampil', !!(await page.evaluate(() => document.getElementById('scr-anggaran').offsetHeight)));
    const cek = await page.evaluate(CEK_HALAMAN);
    ok('overflow horizontal 0', cek.overflow.length === 0, cek.overflow.join('; '));
    ok('target sentuh ≥44', cek.sentuh.length === 0, cek.sentuh.join('; '));
    ok('font dari skala', cek.font.every((f) => ['15px', '18px', '22px', '27px'].includes(f)), cek.font.join(','));
    ok('kontras teks ≥4,5', cek.kontras.length === 0, cek.kontras.join('; '));
    await bukaRute(page, '#/anggaran/baru');
    const cek2 = await page.evaluate(CEK_HALAMAN);
    ok('overflow 0 (form)', cek2.overflow.length === 0, cek2.overflow.join('; '));
    ok('target sentuh ≥44 (form)', cek2.sentuh.length === 0, cek2.sentuh.join('; '));
    ok('kontras ≥4,5 (form)', cek2.kontras.length === 0, cek2.kontras.join('; '));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  } finally {
    TANGGAL_UJI = null;
  }
}

// ── uji Laporan (M6) ────────────────────────────────────────────────────
async function ujiLaporan(browser) {
  TANGGAL_UJI = HARI_INI_SP; // bulan berjalan = 2026-12
  const KAT = [
    { kategori: 'Makan', jumlah: 400000, n: 3 },
    { kategori: 'Tagihan', jumlah: 250000, n: 1 },
    { kategori: 'Transport', jumlah: 100000, n: 2 },
  ];
  const sk = { laporanMasuk: 1000000, laporanKat: KAT };
  try {
  console.log('\n== Laporan: isi layar (total, persen, kategori, tren) ==');
  {
    const { page, errors } = await halamanM3c(browser, sk);
    await bukaRute(page, '#/laporan');
    sama('judul bulan', (await ambil(page, 'lapBulan')).teks, 'Desember 2026');
    sama('pemasukan', (await ambil(page, 'lapMasuk')).teks, '+Rp1.000.000');
    sama('pengeluaran', (await ambil(page, 'lapKeluar')).teks, '−Rp750.000');
    sama('saldo bulan', (await ambil(page, 'lapSaldo')).teks, 'Rp250.000');
    sama('persen dari pemasukan', (await ambil(page, 'lapPersenMeta')).teks, 'Pengeluaran 75% dari pemasukan');
    const baris = await page.evaluate(() => [...document.querySelectorAll('#lapKatList .ang')].map((b) => b.textContent));
    sama('3 kategori', baris.length, 3);
    ok('urutan terbesar dulu', baris[0].includes('Makan') && baris[1].includes('Tagihan') && baris[2].includes('Transport'), baris.join(' | '));
    ok('Makan jumlah + n + persen', baris[0].includes('Rp400.000') && baris[0].includes('3 transaksi') && baris[0].includes('40% dari pemasukan'), baris[0]);
    const lebar = await page.evaluate(() => [...document.querySelectorAll('#lapKatList .prog__isi')].map((b) => b.style.width));
    sama('lebar bar = persen', lebar, ['40%', '25%', '10%']);
    sama('meta kategori', (await ambil(page, 'lapKatMeta')).teks, '3 kategori');
    ok('state kosong sembunyi', !(await ambil(page, 'lapKatKosong')).tampil);
    const tren = await page.evaluate(() => [...document.querySelectorAll('#lapTren .tren__col')].map((c) => c.querySelector('.tren__label').textContent));
    sama('6 kolom tren', tren, ['07/26', '08/26', '09/26', '10/26', '11/26', '12/26']);
    const tinggi = await page.evaluate(() => [...document.querySelectorAll('#lapTren .tren__col')].map((c) => [...c.querySelectorAll('.tren__bar')].map((b) => b.style.height)));
    sama('bar bulan terpilih penuh (100%)', tinggi[5], ['100%', '75%']);
    sama('bulan kosong bar 0%', tinggi[0], ['0%', '0%']);
    const panggil = (await panggilan(page)).filter((p) => p[0] === 'laporanBulan');
    sama('sekali laporanBulan bulan ini', panggil.map((p) => p[1]), [{ bulan: '2026-12' }]);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Laporan: bulan kosong (pemasukan 0 → persen tanpa angka) ==');
  {
    const { page, errors } = await halamanM3c(browser, { laporanMasuk: 0, laporanKat: [] });
    await bukaRute(page, '#/laporan');
    sama('persen meta kosong', (await ambil(page, 'lapPersenMeta')).teks, 'Pengeluaran dari pemasukan: — (pemasukan 0)');
    ok('state kosong tampil', (await ambil(page, 'lapKatKosong')).tampil);
    sama('meta kategori 0', (await ambil(page, 'lapKatMeta')).teks, '0 kategori');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Laporan: pembanding vs bulan lalu — naik (pemasukan hijau, pengeluaran merah) ==');
  {
    const { page, errors } = await halamanM3c(browser, Object.assign({}, sk, { laporanSebelum: { pemasukan: 800000, pengeluaran: 600000 } }));
    await bukaRute(page, '#/laporan');
    sama('judul pembanding', (await ambil(page, 'lapBandingJudul')).teks, 'Vs bulan lalu (November 2026)');
    const item = await page.evaluate(() => [...document.querySelectorAll('#lapBandingList .banding__item')].map((b) => {
      const d = b.querySelector('.banding__delta');
      return {
        kat: b.querySelector('.banding__kat').textContent,
        delta: d.textContent,
        cls: d.className,
        arah: d.getAttribute('data-arah'),
        meta: b.querySelector('.card__meta').textContent,
      };
    }));
    sama('2 baris pembanding', item.length, 2);
    sama('pemasukan naik: panah + selisih + persen', item[0].delta, '▲ +Rp200.000 · +25,0%');
    sama('pemasukan naik: kelas hijau', [item[0].cls, item[0].arah], ['banding__delta up', 'naik']);
    sama('pemasukan: bulan ini & bulan lalu', item[0].meta, 'Bulan ini Rp1.000.000 · bulan lalu Rp800.000');
    sama('pengeluaran naik: panah + selisih + persen', item[1].delta, '▲ +Rp150.000 · +25,0%');
    sama('pengeluaran naik: kelas merah (bahaya)', [item[1].kat, item[1].cls, item[1].arah], ['Pengeluaran', 'banding__delta down', 'naik']);
    sama('pengeluaran: bulan ini & bulan lalu', item[1].meta, 'Bulan ini Rp750.000 · bulan lalu Rp600.000');
    ok('catatan bulan lalu sembunyi', !(await ambil(page, 'lapBandingKosong')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Laporan: pembanding — turun (pemasukan merah, pengeluaran hijau) ==');
  {
    const { page, errors } = await halamanM3c(browser, Object.assign({}, sk, { laporanSebelum: { pemasukan: 1250000, pengeluaran: 1000000 } }));
    await bukaRute(page, '#/laporan');
    const item = await page.evaluate(() => [...document.querySelectorAll('#lapBandingList .banding__item')].map((b) => {
      const d = b.querySelector('.banding__delta');
      return { delta: d.textContent, cls: d.className, arah: d.getAttribute('data-arah') };
    }));
    sama('pemasukan turun: teks + persen negatif', item[0].delta, '▼ −Rp250.000 · −20,0%');
    sama('pemasukan turun: kelas merah', [item[0].cls, item[0].arah], ['banding__delta down', 'turun']);
    sama('pengeluaran turun: teks + persen negatif', item[1].delta, '▼ −Rp250.000 · −25,0%');
    sama('pengeluaran turun: kelas hijau', [item[1].cls, item[1].arah], ['banding__delta up', 'turun']);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Laporan: pembanding — bulan lalu kosong (dasar 0 → persen \"—\") ==');
  {
    const { page, errors } = await halamanM3c(browser, sk);
    await bukaRute(page, '#/laporan');
    ok('catatan "bulan lalu belum ada data" tampil', (await ambil(page, 'lapBandingKosong')).tampil);
    sama('teks catatan', (await ambil(page, 'lapBandingKosong')).teks, 'Bulan lalu belum ada data');
    const item = await page.evaluate(() => [...document.querySelectorAll('#lapBandingList .banding__delta')].map((d) => d.textContent));
    sama('persen tanpa dasar → —', item, ['▲ +Rp1.000.000 · —', '▲ +Rp750.000 · —']);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  {
    const { page, errors } = await halamanM3c(browser, { laporanMasuk: 0, laporanKat: [] });
    await bukaRute(page, '#/laporan');
    ok('catatan kosong tetap tampil', (await ambil(page, 'lapBandingKosong')).tampil);
    const item = await page.evaluate(() => [...document.querySelectorAll('#lapBandingList .banding__item')].map((b) => {
      const d = b.querySelector('.banding__delta');
      return { delta: d.textContent, cls: d.className, arah: d.getAttribute('data-arah') };
    }));
    sama('dua-duanya 0: tanda = + Netral', item.map((x) => [x.delta, x.cls, x.arah]), [
      ['= Rp0 · —', 'banding__delta banding__delta--rata', 'sama'],
      ['= Rp0 · —', 'banding__delta banding__delta--rata', 'sama'],
    ]);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Laporan: pembanding panjang di 360 px tanpa overflow ==');
  {
    const { page, errors } = await halamanM3c(browser, {
      laporanMasuk: 987654321,
      laporanKat: [{ kategori: 'Makan', jumlah: 999999999, n: 12 }],
      laporanSebelum: { pemasukan: 123456789, pengeluaran: 888888888 },
    });
    await bukaRute(page, '#/laporan');
    const item = await page.evaluate(() => [...document.querySelectorAll('#lapBandingList .banding__delta')].map((d) => d.textContent));
    sama('selisih + persen angka besar', item, ['▲ +Rp864.197.532 · +700,0%', '▲ +Rp111.111.111 · +12,5%']);
    const cek = await page.evaluate(CEK_HALAMAN);
    ok('overflow horizontal 0', cek.overflow.length === 0, cek.overflow.join('; '));
    ok('kontras teks ≥4,5', cek.kontras.length === 0, cek.kontras.join('; '));
    ok('font dari skala', cek.font.every((f) => ['15px', '18px', '22px', '27px'].includes(f)), cek.font.join(','));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Laporan: prev/next ganti bulan ==');
  {
    const { page, errors } = await halamanM3c(browser, sk);
    await bukaRute(page, '#/laporan');
    await page.click('#lapPrev');
    sama('mundur ke November', (await ambil(page, 'lapBulan')).teks, 'November 2026');
    await page.click('#lapPrev');
    await page.click('#lapNext');
    sama('maju lagi ke November', (await ambil(page, 'lapBulan')).teks, 'November 2026');
    const panggil = (await panggilan(page)).filter((p) => p[0] === 'laporanBulan').map((p) => p[1].bulan);
    sama('urutan bulan diminta', panggil, ['2026-12', '2026-11', '2026-10', '2026-11']);
    await page.click('#lapNext');
    await page.click('#lapNext');
    sama('lintas tahun maju', (await ambil(page, 'lapBulan')).teks, 'Januari 2027');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Laporan: error muat → alert + coba lagi ==');
  {
    const { page, errors } = await halamanM3c(browser, { laporanError: 'Gagal baca transaksi' });
    await bukaRute(page, '#/laporan');
    ok('alert error tampil', (await ambil(page, 'laporanError')).tampil);
    ok('pesan error dari bridge', (await ambil(page, 'laporanErrorTxt')).teks.includes('Gagal baca transaksi'));
    ok('data sembunyi saat error', !(await ambil(page, 'lapData')).tampil);
    await page.click('#btnLaporanLagi');
    sama('coba lagi memanggil ulang', (await panggilan(page)).filter((p) => p[0] === 'laporanBulan').length, 2);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Laporan: ekspor CSV sukses + pakai bulan terpilih ==');
  {
    const { page, errors } = await halamanM3c(browser, sk);
    await bukaRute(page, '#/laporan');
    await page.click('#lapPrev');
    await page.click('#btnLapExport');
    await page.evaluate(() => window.__jalankanMuat());
    const panggil = (await panggilan(page)).filter((p) => p[0] === 'laporanCsv');
    sama('sekali laporanCsv', panggil.length, 1);
    sama('payload bulan + dest', panggil[0][1], { bulan: '2026-11', dest: '/sdcard/Download/keuangan.csv' });
    ok('alert sukses tampil', (await ambil(page, 'lapExportOk')).tampil);
    ok('jumlah kategori + tren', (await ambil(page, 'lapExportCount')).teks.includes('3 kategori, 6 bulan tren'), (await ambil(page, 'lapExportCount')).teks);
    sama('path hasil', (await ambil(page, 'lapExportPath')).teks, '/sdcard/Download/keuangan.csv');
    ok('alert error sembunyi', !(await ambil(page, 'lapExportError')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Laporan: ekspor CSV error ==');
  {
    const { page, errors } = await halamanM3c(browser, Object.assign({}, sk, { laporanCsvError: 'Penyimpanan penuh' }));
    await bukaRute(page, '#/laporan');
    await page.click('#btnLapExport');
    await page.evaluate(() => window.__jalankanMuat());
    const err = await ambil(page, 'lapExportError');
    ok('alert error tampil', err.tampil);
    ok('pesan error tampil', err.teks.includes('Penyimpanan penuh'), err.teks);
    ok('alert sukses sembunyi', !(await ambil(page, 'lapExportOk')).tampil);
    ok('tombol aktif lagi', !(await page.evaluate(() => document.getElementById('btnLapExport').disabled)));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Laporan: ekspor tanpa pathExportCsv ==');
  {
    const { page, errors } = await halamanM3c(browser, sk);
    await page.evaluate(() => { delete window.NativeBridge.pathExportCsv; window.__panggilan = []; });
    await bukaRute(page, '#/laporan');
    await page.click('#btnLapExport');
    await page.evaluate(() => window.__jalankanMuat());
    sama('laporanCsv tidak dipanggil', (await panggilan(page)).filter((p) => p[0] === 'laporanCsv').length, 0);
    ok('alert error tampil', (await ambil(page, 'lapExportError')).tampil);
    ok('pesan penyimpanan tampil', (await ambil(page, 'lapExportErrorTxt')).teks.includes('Penyimpanan ekspor tidak tersedia'));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Laporan: rute + layout 360×640 ==');
  {
    const { page, errors } = await halamanM3c(browser, sk);
    await bukaRute(page, '#/laporan');
    sama('tab dompet aktif', await page.evaluate(() => [...document.querySelectorAll('.tab')].filter((t) => t.getAttribute('aria-current') === 'page').map((t) => t.dataset.tab)), ['dompet']);
    ok('layar laporan tampil', !!(await page.evaluate(() => document.getElementById('scr-laporan').offsetHeight)));
    const cek = await page.evaluate(CEK_HALAMAN);
    ok('overflow horizontal 0', cek.overflow.length === 0, cek.overflow.join('; '));
    ok('target sentuh ≥44', cek.sentuh.length === 0, cek.sentuh.join('; '));
    ok('font dari skala', cek.font.every((f) => ['15px', '18px', '22px', '27px'].includes(f)), cek.font.join(','));
    ok('kontras teks ≥4,5', cek.kontras.length === 0, cek.kontras.join('; '));
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }
  } finally {
    TANGGAL_UJI = null;
  }
}

// ── uji draft form (isi selamat saat pindah aplikasi / proses dimatikan) ──
// Simulasi "app dibunuh Android saat di background" = page.reload(): JS state
// hilang, localStorage tetap, bridge di-mock ulang oleh addInitScript.
async function ujiDraft(browser) {
  const kunci = (page, k) => page.evaluate((x) => localStorage.getItem(x), k);

  console.log('\n== Draft: transaksi baru dipulihkan setelah reload ==');
  {
    const { page, errors } = await halamanDompet(browser);
    await bukaRute(page, '#/dompet/baru/keluar');
    await page.fill('#inNominal', '45000');
    await page.fill('#inKat', 'Makan');
    await page.fill('#inCatatan', 'bakso');
    await klikChip(page, 'chipsAkun', 'Jago');
    ok('draft tersimpan saat mengetik', (await kunci(page, 'keuangan.draft.tx.baru')) !== null);

    // Proses dimatikan Android = WebView memuat index.html dari nol (tanpa hash).
    await page.goto(INDEX);
    await page.waitForLoadState('load');
    sama('rute terakhir dipulihkan', await page.evaluate(() => location.hash), '#/dompet/baru/keluar');
    sama('nominal pulih', await page.inputValue('#inNominal'), '45.000');
    sama('kategori pulih', await page.inputValue('#inKat'), 'Makan');
    sama('catatan pulih', await page.inputValue('#inCatatan'), 'bakso');
    sama('akun pulih', await page.evaluate(() => [...document.querySelectorAll('#chipsAkun .chip[aria-pressed="true"]')].map((c) => c.textContent)), ['Jago']);
    ok('strip draft tampil', (await ambil(page, 'draftTx')).tampil);
    ok('teks strip menyebut dipulihkan', (await ambil(page, 'draftTxTxt')).teks.indexOf('Draft dipulihkan') === 0);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Draft: tombol buang draft mengosongkan form ==');
  {
    const { page, errors } = await halamanDompet(browser);
    await bukaRute(page, '#/dompet/baru/keluar');
    await page.fill('#inNominal', '12000');
    await page.fill('#inKat', 'Parkir');
    await page.reload();
    await page.waitForLoadState('load');
    await page.evaluate(() => document.querySelector('#draftTx button').click());
    await page.waitForTimeout(30);
    sama('nominal kosong setelah buang', await page.inputValue('#inNominal'), '');
    sama('kategori kosong setelah buang', await page.inputValue('#inKat'), '');
    ok('strip sembunyi setelah buang', !(await ambil(page, 'draftTx')).tampil);
    sama('kunci draft terhapus', await kunci(page, 'keuangan.draft.tx.baru'), null);
    await page.reload();
    await page.waitForLoadState('load');
    sama('tidak dipulihkan lagi', await page.inputValue('#inNominal'), '');
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Draft: simpan sukses menghapus draft ==');
  {
    const { page, errors } = await halamanDompet(browser);
    await bukaRute(page, '#/dompet/baru/masuk');
    await page.fill('#inNominal', '100000');
    await page.fill('#inKat', 'Bonus');
    await klikChip(page, 'chipsAkun', 'blu');
    ok('draft ada sebelum simpan', (await kunci(page, 'keuangan.draft.tx.baru')) !== null);
    await page.click('#btnSimpanTx');
    sama('kembali ke dompet', await page.evaluate(() => location.hash), '#/dompet');
    sama('draft terhapus setelah simpan', await kunci(page, 'keuangan.draft.tx.baru'), null);
    await bukaRute(page, '#/dompet/baru/masuk');
    sama('form baru kosong', await page.inputValue('#inNominal'), '');
    ok('strip tidak tampil', !(await ambil(page, 'draftTx')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Draft: kedaluwarsa 24 jam tidak dipulihkan ==');
  {
    const { page, errors } = await halamanDompet(browser);
    await bukaRute(page, '#/dompet/baru/keluar');
    await page.fill('#inNominal', '999');
    await page.fill('#inKat', 'Lama');
    // Umur draft dimundurkan 25 jam.
    await page.evaluate(() => {
      const k = 'keuangan.draft.tx.baru';
      const d = JSON.parse(localStorage.getItem(k));
      d.waktu = Date.now() - 25 * 60 * 60 * 1000;
      localStorage.setItem(k, JSON.stringify(d));
    });
    await page.reload();
    await page.waitForLoadState('load');
    sama('nominal tidak pulih', await page.inputValue('#inNominal'), '');
    ok('strip tidak tampil', !(await ambil(page, 'draftTx')).tampil);
    sama('draft kedaluwarsa dibuang', await kunci(page, 'keuangan.draft.tx.baru'), null);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Draft: 23 jam masih dipulihkan (batas 24 jam) ==');
  {
    const { page } = await halamanDompet(browser);
    await bukaRute(page, '#/dompet/baru/keluar');
    await page.fill('#inNominal', '7777');
    await page.fill('#inKat', 'Baru');
    await page.evaluate(() => {
      const k = 'keuangan.draft.tx.baru';
      const d = JSON.parse(localStorage.getItem(k));
      d.waktu = Date.now() - 23 * 60 * 60 * 1000;
      localStorage.setItem(k, JSON.stringify(d));
    });
    await page.reload();
    await page.waitForLoadState('load');
    sama('nominal pulih', await page.inputValue('#inNominal'), '7.777');
    ok('teks strip jam lalu', (await ambil(page, 'draftTxTxt')).teks.indexOf('jam lalu') > 0);
    await page.close();
  }

  console.log('\n== Draft: ubah transaksi punya kunci sendiri ==');
  {
    const { page } = await halamanDompet(browser);
    await bukaRute(page, '#/dompet/11');
    await page.fill('#inNominal', '55000');
    ok('draft ubah tersimpan', (await kunci(page, 'keuangan.draft.tx.11')) !== null);
    sama('draft baru tidak ikut', await kunci(page, 'keuangan.draft.tx.baru'), null);
    await page.reload();
    await page.waitForLoadState('load');
    sama('rute ubah dipulihkan', await page.evaluate(() => location.hash), '#/dompet/11');
    sama('nominal ubah pulih', await page.inputValue('#inNominal'), '55.000');
    await page.close();
  }

  console.log('\n== Draft: emas dipulihkan setelah reload ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/emas/baru');
    await page.fill('#inGram', '2,5');
    await page.fill('#inHargaE', '5.000.000');
    await page.fill('#inCatE', 'Cincin');
    await page.reload();
    await page.waitForLoadState('load');
    sama('rute emas dipulihkan', await page.evaluate(() => location.hash), '#/emas/baru');
    sama('gram pulih', await page.inputValue('#inGram'), '2,5');
    sama('harga pulih', await page.inputValue('#inHargaE'), '5.000.000');
    sama('catatan emas pulih', await page.inputValue('#inCatE'), 'Cincin');
    ok('strip emas tampil', (await ambil(page, 'draftEmas')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Draft: simpanan dipulihkan setelah reload ==');
  {
    const { page, errors } = await halamanM3c(browser);
    await bukaRute(page, '#/simpanan/baru');
    await page.fill('#inSpNama', 'Dep baru');
    await page.fill('#inSpPokok', '5.000.000');
    await page.fill('#inSpTenor', '3');
    await page.click('#segDeposito');
    await page.reload();
    await page.waitForLoadState('load');
    sama('rute simpanan dipulihkan', await page.evaluate(() => location.hash), '#/simpanan/baru');
    sama('nama pulih', await page.inputValue('#inSpNama'), 'Dep baru');
    sama('pokok pulih', await page.inputValue('#inSpPokok'), '5.000.000');
    sama('tenor pulih', await page.inputValue('#inSpTenor'), '3');
    sama('jenis deposito pulih', await page.getAttribute('#segDeposito', 'aria-pressed'), 'true');
    ok('strip simpanan tampil', (await ambil(page, 'draftSp')).tampil);
    ok('tanpa console.error', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  console.log('\n== Draft: halaman baru tanpa riwayat tetap ke beranda ==');
  {
    const { page } = await halamanDompet(browser); // context baru = localStorage kosong
    sama('default beranda', await page.evaluate(() => location.hash), '');
    await page.close();
  }
}

(async () => {
  if (!fs.existsSync(path.join(DIR, 'index.html'))) {
    console.error('index.html tidak ada di ' + DIR);
    process.exit(2);
  }
  const browser = await chromium.launch({ headless: true, executablePath: cariChrome() });
  try {
    await ujiBeranda(browser);
    await ujiDompet(browser);
    await ujiEmas(browser);
    await ujiNotif(browser);
    await ujiSimpanan(browser);
    await ujiUtang(browser);
    await ujiTarget(browser);
    await ujiAnggaran(browser);
    await ujiBerulang(browser);
    await ujiLaporan(browser);
    await ujiDraft(browser);
    await ujiMockSamaDenganJava(browser);
    await ujiPengaturan(browser);
    await ujiAturan(browser);
    await ujiRouter(browser);
    await ujiViewport(browser, 360, 640);
    await ujiViewport(browser, 412, 915);
  } finally {
    await browser.close();
  }
  console.log('\nHASIL: ' + lulus + ' lulus, ' + gagal + ' gagal');
  if (gagal) {
    console.log('Gagal:');
    pesanGagal.forEach((p) => console.log(' - ' + p));
    process.exit(1);
  }
})();
