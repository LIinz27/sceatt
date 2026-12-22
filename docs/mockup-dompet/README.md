# Menu fitur Dompet — 3 varian tata letak (360 px)

Task `t_96919b15` · desain saja, **tidak ada kode aplikasi yang diubah**.

## 1. Masalah

Di `android/assets/index.html` baris 232–249, kartu "Saldo akun" berisi saldo total, daftar akun, lalu **enam `<a class="link">` polos** (baris 243–248: Simpanan, Utang & piutang, Anggaran, Target, Berulang, Laporan) setelah `<hr class="divider">`. Tautan itu 15 px/700 `--primary` tanpa ikon, tanpa angka, tanpa kelompok (`app.css:88`: `.link` = `min-height: 44px`). Keluhan Sir: "aneh, terlalu flat tergeletak".

## 2. Data contoh di mockup

Data statis, sama di ketiga varian (satu sumber: `scripts/gen-mockup-dompet.py`).

| Bagian | Isi |
|---|---|
| Akun | blu Rp3.120.000 · Jago Rp1.480.000 · GoPay Rp250.000 · total Rp4.850.000 |
| Simpanan | Rp15,2 jt |
| Anggaran | Sisa Rp1,2 jt |
| Target | 3 aktif |
| Berulang | 4 aktif |
| Utang & piutang | Neto +Rp800 rb (piutang − utang) |
| Laporan | November |
| Transaksi contoh | Makan −Rp45.000 · Gaji +Rp8.500.000 · Tagihan −Rp285.000 · Transport −Rp52.000 · Transfer +Rp126.000 |

## 3. Tiga varian

| Varian | Nama | 1 kalimat | File |
|---|---|---|---|
| **A** | Grid pelat 2 kolom | Enam fitur jadi enam kartu ikon 2×3, masing-masing dengan angka ringkas, jadi semuanya terlihat sekaligus tanpa membuka apa pun. | `varian-a.html` · `varian-a-360.png` · `varian-a-412.png` · `varian-a-360-menu.png` |
| **B** | Kelompok berjudul | Enam baris list ber-ikon dikelompokkan "Uang / Perencanaan / Catatan" dengan chevron, jadi menu terasa seperti peta fitur, bukan tumpukan tautan. | `varian-b.html` · `varian-b-360.png` · `varian-b-412.png` · `varian-b-360-menu.png` |
| **C** | Kartu ringkasan + Lihat semua fitur | Satu kartu 4 KPI (angka penting) dengan tautan "Lihat semua fitur" yang membuka dialog berisi enam baris lengkap. | `varian-c.html` · `varian-c-360.png` · `varian-c-412.png` · `varian-c-360-menu.png` · `varian-c-buka-360.png` · `varian-c-buka-412.png` |

Alasan desain singkat:

- **A** paling cepat dipindai dan tidak menyembunyikan apa pun; harganya tinggi vertikal 408 px dan judul "Utang & piutang" hampir pas di kartu 158 px (teks ±129,8 px dari 132 px dalam), jadi wrap bila font sistem diperbesar.
- **B** memberi makna kelompok dan baris 64 px yang nyaman, pola `.fb-row` sudah dipakai di layar lain; harganya paling tinggi (528 px) karena tiga judul kelompok + pemisah.
- **C** menjaga kartu saldo tetap hero, menampilkan 4 angka yang paling sering dicek, dan fitur jarang pakai cukup satu ketukan; harganya enam fitur tidak lagi satu ketukan.

## 4. Hasil ukur render (`ukur.json`)

Viewport 360×640 (`--pad-x` 16, area scroll 519 px) dan 412×915 (area scroll 794 px). Angka dibaca dari render Chromium headless, bukan perkiraan.

| Metrik | A | B | C |
|---|---|---|---|
| Tinggi blok menu | **408,2 px** | **528,5 px** | **198,5 px** |
| Mulai (koordinat scroll) | 298,8 | 298,8 | 298,8 |
| Bawah menu | 707,0 | 827,3 | 497,3 |
| Utuh di layar pertama 360×640 | **tidak** (188,0 px di bawah lipatan) | **tidak** (308,3 px) | **ya** (sisa 21,7 px) |
| Utuh di layar pertama 412×915 | ya (sisa 87,0) | **tidak** (33,3 px) | ya (sisa 296,7) |
| Transaksi pertama | 900,5 | 1020,8 | 690,8 |
| Tambahan vs tanpa menu (476,3) | +424,2 | +544,5 | +214,5 |
| Tinggi gulir total | 1350 | 1470 | 1140 |

Sama di ketiga varian (360 dan 412):

- **Target sentuh**: minimum 48×48; target < 48 = **0** dari 21 (A/B) / 16 (C) elemen interaktif.
- **Kontras teks WCAG**: minimum **6,27:1** (`--cloak` di `--surface`, sesuai `design.md` §2); pasangan < 4,5:1 = **0**.
- **Warna**: 8 token Doctor Doom, **0** warna di luar palet.
- **Font**: 7 kombinasi, semua dari skala `design.md` §2.
- **Radius**: hanya 2 px (4 px hanya dialog C, `--r-2`). **Elevasi**: 0 (1 hanya dialog C, `--shadow-1`).
- **Overflow/ellipsis**: 0 teks terpotong, 0 elemen keluar frame horizontal; semua judul 1 baris.

Dialog C (terbuka): 328×534 px di 360 (y=53), 380×534 di 412 (y=191), 6 baris, scrim opacity .72.

## 5. Aksesibilitas

- **Ukuran sentuh 48 dp**: `design.md` §2 menetapkan `--touch-min: 44px`, jadi di mockup ini `.iconbtn` dan `.chip` (chrome lama) dioverride lokal ke 48 px; `.chip` juga `min-width: 48px`. Item menu sendiri ≥ 48: tile A 158×116,3, baris B/C 64, tautan C 48 tinggi, tab 64. **Usulan ke app**: naikkan `--touch-min` 44 → 48 (atau override khusus layar Dompet). Tanpa itu, dua kontrol chrome tetap 44 px.
- **Kontras**: semua teks ≥ 4,5:1 (min 6,27:1); border `--border` 3,12:1 di `--surface` untuk garis non-teks.
- **Keyboard**: C diuji nyata di Chromium — buka → fokus ke "Tutup", Tab 10× **10/10 tetap di dalam dialog** dan semua `:focus-visible`, Esc menutup dan fokus kembali ke "Lihat semua fitur", `aria-expanded` true → false. `aria-modal="true"`, `aria-labelledby` ke judul dialog.
- **Layar kecil / font-scale**: tidak ada tinggi tetap untuk item menu (hanya `min-height`); judul tile A boleh wrap 2 baris (grid stretch), angka memakai `tabular-nums` + ellipsis sebagai jaring aman. Di 360 px C baru terlihat seluruhnya dengan sisa 21,7 px; bila font sistem Android diperbesar, C tetap di atas lipatan jauh lebih lama daripada A/B.
- **Ikon**: semua SVG `aria-hidden="true"` (dekoratif), pelat ikon tidak menambah target terpisah, teks baris menjadi nama aksesibel.

## 6. Rekomendasi

**Pilih C (kartu ringkasan + "Lihat semua fitur").**

- Satu-satunya varian yang seluruh menu muat di layar pertama 360×640 (497,3 dari 519 px) dan menyisakan transaksi pertama 330 px lebih tinggi dari A, 384 px dari B.
- Menjaga hierarki: saldo tetap hero, lalu 4 angka ringkas, lalu transaksi; enam fitur jarang pakai tetap satu ketukan lewat dialog (pola `.dialog`/`.scrim` sudah ada di `app.css` §3.4).
- Trade-off yang diterima: Berulang dan Laporan tidak punya angka di kartu ringkas (hanya di dialog), dan semua fitur butuh satu ketukan ekstra.
- Bila Sir lebih suka semua fitur terlihat sekaligus dan tidak masalah menggulir, A adalah cadangan terbaik (B tidak pernah utuh bahkan di 412×915). A perlu judul tile "Utang/piutang" bila font-scale dinaikkan.

## 7. Spesifikasi serah terima (varian C)

Struktur (memakai kelas yang sudah ada di `app.css` bila mungkin):

```
article.card
  .card__head
    h2.card__title          "Selain saldo"
    button.vc-all           "Lihat semua fitur" + chevron-right 16
  .vc-kpi                   grid 2 kolom, gap 12
    .vc-kpi__i × 4          label 15/400 muted + nilai 18/700 tabular
div.scrim#scrim             (app.css §3.4, opacity .72)
div.dialog#dlgFitur         role=dialog aria-modal=true aria-labelledby
  h2.dialog__title          "Semua fitur"
  .fd-list                  .fb-row × 6 (pelat 36 + judul 18/700 + meta 15 muted + chevron)
  .dialog__actions          button.btn.btn--secondary "Tutup" (48)
```

Angka: kartu `padding: 16`, `gap: 12`; KPI `gap: 12` (antar item 2 px); pelat ikon 36×36 border 1 px `--border` `--bg`, ikon 20 stroke 2; baris dialog 64 px; tautan 15/700 `--primary` `min-height: 48`. Warna meta: `--muted` default, `--primary` untuk Simpanan, `--cloak` untuk neto positif, `--danger` untuk negatif.

Data: 4 KPI = Simpanan total, Sisa anggaran, Target aktif (jumlah), Utang & piutang neto. Nilai kosong tetap tampil "0"/"Rp0"; bila sumber tidak ada, KPI disembunyikan (grid 2 kolom menyisakan sel terakhir selebar 1 kolom). Href baris dialog: `#/simpanan`, `#/utang`, `#/anggaran`, `#/target`, `#/berulang`, `#/laporan`.

## 8. Berkas & ukuran

| Berkas | Byte | Guna |
|---|---:|---|
| `varian-a.html` | 11.662 | mockup A |
| `varian-b.html` | 11.895 | mockup B |
| `varian-c.html` | 14.344 | mockup C + dialog |
| `varian-a-360.png` | 35.680 | A 360×640 |
| `varian-a-412.png` | 50.777 | A 412×915 |
| `varian-a-360-menu.png` | 33.495 | A 360, digulir ke menu |
| `varian-b-360.png` | 37.480 | B 360×640 |
| `varian-b-412.png` | 52.708 | B 412×915 |
| `varian-b-360-menu.png` | 36.712 | B 360, digulir ke menu |
| `varian-c-360.png` | 39.273 | C 360×640 |
| `varian-c-412.png` | 52.111 | C 412×915 |
| `varian-c-360-menu.png` | 35.855 | C 360, digulir ke menu |
| `varian-c-buka-360.png` | 34.757 | C 360, dialog terbuka |
| `varian-c-buka-412.png` | 45.735 | C 412, dialog terbuka |
| `dompet.css` | 13.088 | CSS bersama ketiga varian |
| `ukur.json` | 39.811 | semua angka ukur |
| `README.md` | 8.610 | dokumen ini |

Generator & pengukur (di root proyek): `scripts/gen-mockup-dompet.py` (14.674 B), `scripts/ukur-mockup-dompet.py` (21.850 B).

Ulang: `python3 scripts/gen-mockup-dompet.py && python3 scripts/ukur-mockup-dompet.py` (Chromium `CHROME_BIN` bila perlu).
