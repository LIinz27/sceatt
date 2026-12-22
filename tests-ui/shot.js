#!/usr/bin/env node
/* Tangkap screenshot layar Beranda (data / kosong / tanpa harga) di 360×640 & 412×915. */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const DIR = path.resolve(process.argv[2] || '.');
const OUT = path.resolve(process.argv[3] || 'shot');
const INDEX = 'file://' + path.join(DIR, 'index.html');

function cariChrome() {
  const cache = path.join(process.env.HOME || '', '.cache/ms-playwright');
  if (!fs.existsSync(cache)) return undefined;
  const kandidat = [];
  for (const nama of fs.readdirSync(cache)) {
    if (nama.startsWith('chromium_headless_shell-')) kandidat.push(path.join(cache, nama, 'chrome-headless-shell-linux64/chrome-headless-shell'));
    else if (nama.startsWith('chromium-')) kandidat.push(path.join(cache, nama, 'chrome-linux/chrome'));
  }
  kandidat.sort().reverse();
  return kandidat.find((p) => fs.existsSync(p));
}

const HARGA = { id: 1, diambil_at: '2026-12-18T10:12:00Z', harga_beli: 2293800, harga_buyback: 2155000, sumber: 'UBS Lifestyle', halaman_tanggal: '2026-12-18', url: 'https://ubslifestyle.com' };
const DATA = {
  data: {
    bulan: '2026-12', total_kekayaan: 58730000, dompet_total: 22095000,
    saldo: [
      { akun_id: 1, nama: 'blu', saldo: 12345000 },
      { akun_id: 2, nama: 'Jago', saldo: 5000000 },
      { akun_id: 3, nama: 'GoPay', saldo: 550000 },
      { akun_id: 4, nama: 'Tunai', saldo: 4200000 },
    ],
    emas: { gram_mg: 17000, nilai: 36635000, modal: 35270000, selisih: 1365000, persen: 3.87 },
    bulan_ini: { pemasukan: 12376000, pengeluaran: 4461000, sisa: 7915000 },
    notif_menunggu: 3, harga: HARGA,
  },
  kosong: {
    bulan: '2026-12', total_kekayaan: 0, dompet_total: 0,
    saldo: [{ akun_id: 1, nama: 'blu', saldo: 0 }],
    emas: { gram_mg: 0, nilai: 0, modal: 0, selisih: 0, persen: null },
    bulan_ini: { pemasukan: 0, pengeluaran: 0, sisa: 0 }, notif_menunggu: 0, harga: null,
  },
  'tanpa-harga': {
    bulan: '2026-12', total_kekayaan: 22095000, dompet_total: 22095000,
    saldo: [
      { akun_id: 1, nama: 'blu', saldo: 12345000 },
      { akun_id: 2, nama: 'Jago', saldo: 5000000 },
      { akun_id: 3, nama: 'GoPay', saldo: 450000 },
      { akun_id: 4, nama: 'Tunai', saldo: 4200000 },
    ],
    emas: { gram_mg: 17000, nilai: 0, modal: 35270000, selisih: -35270000, persen: null },
    bulan_ini: { pemasukan: 12376000, pengeluaran: 4461000, sisa: 7915000 },
    notif_menunggu: 0, harga: null,
  },
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: cariChrome() });
  for (const vp of [[360, 640], [412, 915]]) {
    for (const sk of Object.keys(DATA)) {
      const page = await browser.newPage({ viewport: { width: vp[0], height: vp[1] } });
      await page.addInitScript((d) => {
        window.NativeBridge = { call: () => JSON.stringify({ ok: true, data: d }) };
        const asli = window.setTimeout;
        window.setTimeout = function (fn, ms) {
          if (ms === 30) { window.__pendingMuat = fn; return 0; }
          return asli.apply(window, arguments);
        };
      }, DATA[sk]);
      await page.goto(INDEX);
      await page.evaluate(() => window.__pendingMuat && window.__pendingMuat());
      const file = path.join(OUT, `beranda-${sk}-${vp[0]}.png`);
      await page.screenshot({ path: file });
      console.log(file);
      await page.close();
    }
  }
  await browser.close();
})();
