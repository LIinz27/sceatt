---
tags: [design, aset-android, android, webview]
status: selesai
created: 2026-12-18
judul: "Design aset-android — arah visual, token, 4 layar, state, checklist audit"
jenis: design
project: aset-android
tanggal: 2026-12-18
---

# Design aset-android — UI WebView 360–412 px

Dokumen desain untuk aplikasi Android pencatatan aset pribadi ([spec.md](spec.md), [architecture.md](architecture.md), [plan.md](plan.md)).
**Sumber:** kartu kanban `t_429f8b5f` (desain awal) + kartu `t_a6336dc4` (ganti tema ke Doctor Doom) + skill `ui-ux-design` (checklist audit) + angka kontras yang dihitung ulang 2026-12-18 dengan rumus relative luminance WCAG 2.x.
**Batas dokumen:** ini spesifikasi desain, bukan implementasi. Tidak ada kode aplikasi (HTML/CSS/JS) di sini — blok `:root` di §2 adalah token yang **wajib disalin persis** oleh programmer dan identik dengan `mockup/mockup.html`; mockup adalah acuan render.
**Status keputusan:** §1 arah visual = **DITETAPKAN** oleh Sir lewat kartu `t_a6336dc4` (tema Doctor Doom MCU, menggantikan arah kertas hangat). §2–§7 (token, komponen, layar, state, layout, checklist) = **spesifikasi** yang mengikat implementasi; perubahan hanya lewat kartu desain baru.

> **Status 22 Des 2026 (produk: Sceatt, repo `sceatt`):** produk berubah dari pencatatan aset menjadi **aplikasi keuangan pribadi** (beranda, dompet, emas UBS, notifikasi, pengaturan). §1 dan §2 di bawah sudah disesuaikan dengan `mockup/mockup.html` v2; **§4 di bawah masih teks lama layar aset** (ditandai "Diganti" di awal §4) — acuan yang berlaku adalah `mockup/README.md` + `mockup/mockup.html` v2; §0, §3, §5–§7 juga masih teks lama (aset, scan barcode) dan menunggu kartu penulisan ulang.

## 0. Brief (8 baris)

| # | Butir | Isi |
|---|---|---|
| 1 | Pengguna | Sir, satu orang, satu HP Android; bukan produk publik |
| 2 | Tugas utama | Catat aset (kode, nama, kategori, lokasi, jumlah, foto opsional), cari, ubah, hapus, pindai kode, ekspor CSV |
| 3 | Konteks pemakaian | Berdiri; satu tangan memegang barang, satu tangan memegang HP; cahaya ruangan/gudang; sering berpindah |
| 4 | Data yang tampil | Daftar aset (bisa ratusan baris), form 6 field, preview kamera, path file CSV |
| 5 | Frekuensi | Tambah beberapa aset per sesi; cari sesekali; ekspor jarang (backup) |
| 6 | Perangkat / viewport | HP Android portrait, 360×640 dan 412×915 CSS px; 1 CSS px = 1 dp (WebView, zoom mati) |
| 7 | Batasan teknis | WebView offline penuh, tanpa izin `INTERNET`, tanpa CDN/font eksternal, aset UI <100 KB, APK ≤5 MB |
| 8 | Rasa yang dituju | **Gelap dan berwibawa (Doctor Doom MCU)**: pelat besi gelap, jubah hijau, aksen emas; kontras tinggi, tombol besar, daftar rapat, dekorasi minimal (garis pelat + serif judul) |

Ditolak secara visual: gradien/glow (termasuk efek logam mengkilap), glassmorphism, emoji sebagai ikon, bayangan bertebaran (plafon 1 tingkat elevasi), animasi dekoratif, font eksternal, kartu di dalam kartu, label eyebrow ALL-CAPS, badge kecil di atas judul, sudut bulat besar.

## 1. Arah visual

**Ditetapkan oleh Sir: Doctor Doom (MCU) — pelat besi gelap, jubah hijau, emas.** Dark theme untuk aplikasi keuangan pribadi 5 layar (`mockup/mockup.html` v2). Latar `--bg` charcoal kehijauan hampir hitam; kartu/field/dialog `--surface` pelat besi; teks utama `--text` putih dingin (15,92:1 di `--bg`, 14,15:1 di `--surface`); teks sekunder `--muted` abu besi (6,87:1 di `--surface`). Aksen dibagi per peran: **emas `--primary`** untuk angka total kekayaan & harga emas, tombol utama, fokus, tab aktif, tautan; **hijau jubah `--cloak`** untuk uang masuk, selisih naik, chip terpilih; **merah terang `--danger`** untuk uang keluar, selisih turun, error, alert harga gagal. Garis pelat `--border` 1–1,5 px memisahkan app bar, tab bar, kartu, field (3,12:1 di `--surface`, 3,51:1 di `--bg`).

Bentuk tegas: radius hanya 2 px (`--r-1`) dan 4 px (`--r-2`, dialog); satu tingkat elevasi `--shadow-1` (offset keras 3 px, tanpa blur) hanya untuk dialog dan toast. Judul (app bar, section, kartu, dialog, empty state) dan total kekayaan memakai serif sistem `--font-display` (Noto Serif bawaan Android, bukan file font); body/label/angka memakai sans sistem `--font-ui`. Ikon garis Lucide 24 px (13 ikon, `currentColor`, sprite inline). `color-scheme: dark` agar kontrol native (date/select) ikut gelap. Tanpa animasi, tanpa gradien/glow, tanpa kartu di dalam kartu, tanpa emoji.

**Kenapa cocok untuk dipakai di HP sehari-hari:**

- **Satu jempol:** semua target sentuh ≥44 px (tab 64, tombol 48, chip 44, baris 72); tambah transaksi/emas lewat ikon `+` 44 px di app bar Dompet & Emas dan tombol cepat Beranda; Simpan di action bar bawah 48 px.
- **Gelap & tidak menyilaukan:** 4 langkah teks 15/18/22/27 px; angka uang `tabular-nums`; total kekayaan 27 px serif emas di atas `--bg` (9,06:1).
- **Salah ketuk mahal:** catat dari notifikasi selalu lewat dialog konfirmasi (hasil parse ditampilkan ulang sebelum disimpan); usulan bisa diabaikan.
- **Cepat & hemat:** tanpa animasi, tanpa request jaringan di mockup (0 request non-file), 1 file 66.444 byte.
- **Hierarki dari 3 warna + bentuk:** masuk hijau, keluar merah, angka kekayaan/harga emas emas; sisanya teks/abu besi; pemisah baris memakai garis pelat.

## 2. Token

Salin blok ini apa adanya ke `app.css`. Tidak ada nilai warna di luar `:root` (ikon memakai `currentColor`; scrim dialog memakai `var(--bg)` + `opacity: .72`). Blok ini identik dengan `:root` di `mockup/mockup.html` (v2). Perubahan dari v1: `--fab` dihapus (tambah lewat ikon app bar), `color-scheme:dark` ditambahkan.

```css
:root{
  color-scheme:dark;
  /* warna — 8 token, tema Doctor Doom (MCU): besi gelap, jubah hijau, emas */
  --bg: #0E1211;
  --surface: #181F1D;
  --text: #E9EDE6;
  --muted: #9CA9A2;
  --border: #5F6E66;
  --primary: #D8AE4E;
  --cloak: #5FAE7F;
  --danger: #FF7C6B;
  /* tipografi — 4 langkah, judul serif sistem */
  --fs-sm: 15px;
  --fs-md: 18px;
  --fs-lg: 22px;
  --fs-xl: 27px;
  --lh-tight: 1.25;
  --lh-normal: 1.45;
  --fw-regular: 400;
  --fw-bold: 700;
  --font-ui: system-ui, Roboto, "Noto Sans", sans-serif;
  --font-display: "Noto Serif", serif;
  --font-mono: ui-monospace, monospace;
  /* jarak — basis 4 px */
  --sp-1: 4px;
  --sp-2: 8px;
  --sp-3: 12px;
  --sp-4: 16px;
  --sp-5: 24px;
  --sp-6: 32px;
  --sp-7: 48px;
  /* radius — 2 nilai; sudut tajam pelat besi */
  --r-1: 2px;
  --r-2: 4px;
  /* elevasi — 1 tingkat, offset keras tanpa blur */
  --shadow-1: 0 3px 0 0 #050807;
  /* struktur & target sentuh */
  --touch-min: 44px;
  --control-h: 48px;
  --appbar-h: 56px;
  --pad-x: 16px;
  --ring: 2px;
}
```

### 2.1 Kontras (diukur, bukan diperkirakan)

Rumus relative luminance WCAG 2.x, dihitung ulang dari nilai hex token di atas (18 Des 2026, tema Doctor Doom).

| Pasangan | Nilai | Rasio | Ambang | Status |
|---|---|---|---|---|
| `--text` di `--bg` | #E9EDE6 / #0E1211 | **15,92:1** | ≥4,5:1 | lulus |
| `--text` di `--surface` | #E9EDE6 / #181F1D | **14,15:1** | ≥4,5:1 | lulus |
| `--muted` di `--surface` | #9CA9A2 / #181F1D | **6,87:1** | ≥4,5:1 | lulus |
| `--muted` di `--bg` | #9CA9A2 / #0E1211 | **7,73:1** | ≥4,5:1 | lulus |
| `--surface` di `--primary` (label tombol emas) | #181F1D / #D8AE4E | **8,05:1** | ≥4,5:1 | lulus |
| `--surface` di `--danger` (label badge notifikasi) | #181F1D / #FF7C6B | **6,66:1** | ≥4,5:1 | lulus |
| `--primary` di `--surface` (harga emas, teks aksi, tab/chip aktif) | #D8AE4E / #181F1D | **8,05:1** | ≥4,5:1 | lulus |
| `--primary` di `--bg` (total kekayaan, tab aktif, ikon aksi) | #D8AE4E / #0E1211 | **9,06:1** | ≥4,5:1 | lulus |
| `--cloak` di `--surface` (masuk, selisih naik, chip terpilih, tag) | #5FAE7F / #181F1D | **6,27:1** | ≥4,5:1 | lulus |
| `--cloak` di `--bg` | #5FAE7F / #0E1211 | **7,05:1** | ≥4,5:1 | lulus |
| `--danger` di `--surface` (keluar, selisih turun, error) | #FF7C6B / #181F1D | **6,66:1** | ≥4,5:1 | lulus |
| `--danger` di `--bg` (pesan error di latar) | #FF7C6B / #0E1211 | **7,50:1** | ≥4,5:1 | lulus |
| `--border` di `--surface` sebagai **border kontrol** | #5F6E66 / #181F1D | **3,12:1** | ≥3:1 (non-teks) | lulus |
| `--border` di `--bg` sebagai garis pelat/pemisah | #5F6E66 / #0E1211 | **3,51:1** | ≥3:1 (non-teks) | lulus |
| `--primary` di `--surface` sebagai **focus ring** | #D8AE4E / #181F1D | **8,05:1** | ≥3:1 (non-teks) | lulus |
| `--primary` di `--bg` sebagai focus ring | #D8AE4E / #0E1211 | **9,06:1** | ≥3:1 (non-teks) | lulus |
| `--bg` di `--text` (toast) | #0E1211 / #E9EDE6 | **15,92:1** | ≥4,5:1 | lulus |

Bukti render mockup v2 (Chromium headless, 18 tangkapan: 5 layar × 2 viewport + 8 state 360×640): **11 pasangan warna terukur, 592 elemen teks, minimum 6,27:1, 0 pasangan <4,5:1**. Non-teks: border 3,12/3,51; ring fokus 8,05/9,06; border tag/alert (cloak, danger, primary) ≥6,27. State `disabled` memakai `opacity: .45` (tidak ada warna baru; dikecualikan WCAG 1.4.3, bukan satu-satunya penanda status).

### 2.2 Skala tipografi

| Token | px | Line-height | Weight | Font | Pemakaian |
|---|---|---|---|---|---|
| `--fs-xl` | 27 | 1.25 | 700 | `--font-display` (serif) | Judul layar di app bar; total kekayaan; judul empty state |
| `--fs-lg` | 22 | 1.25 | 700 | `--font-display` (serif) | Judul section, judul kartu, dialog; angka gram/nilai di kartu emas |
| `--fs-md` | 18 | 1.45 | 400 / 700 | `--font-ui` (sans) | Body, isi input, nominal & harga, label tombol (700), judul baris transaksi (700), isi dialog |
| `--fs-sm` | 15 | 1.45 | 400 / 700 | `--font-ui` (sans) | Label field, helper, meta, chip, tab bar, tag, teks notifikasi asli, badge, toast |

Aturan: tidak ada ukuran teks di luar 4 langkah ini; teks terkecil 15 px; body/input 18 px. `--font-display` hanya untuk judul + total kekayaan + gram/nilai emas; semua teks lain `--font-ui`. Lompatan ukuran 20% / 22,2% / 22,7%.

### 2.3 Jarak

Skala 4/8/12/16/24/32/48 px (`--sp-1`…`--sp-7`). Jarak antar blok/section/kartu 16 atau 32 px; jarak antar baris/chip 8 px; padding dalam kartu 16 px; padding layar kiri-kanan 16 px; padding bawah area scroll 24 px + safe-area.

### 2.4 Radius & elevasi

- Radius hanya `--r-1` 2 px (field, tombol, chip, tag, kartu, baris, badge, monogram) dan `--r-2` 4 px (dialog) — 2 nilai, tanpa sudut bulat.
- Elevasi = 1 tingkat: `--shadow-1: 0 3px 0 0 #050807` (offset keras tanpa blur) hanya untuk dialog dan toast. Kartu/baris/field tanpa bayangan — dipisahkan oleh `--surface` vs `--bg` dan border 1 px `--border`. Scrim dialog = `var(--bg)` + `opacity: .72`.

### 2.5 Font & ikon (offline, tanpa CDN)

| Aset | Sumber | Lisensi | Bobot | Catatan |
|---|---|---|---|---|
| Font UI | `system-ui, Roboto, "Noto Sans", sans-serif` — Roboto bawaan Android | Apache 2.0 (sudah di sistem) | 0 KB | Tidak ada `@font-face`, tidak ada file font dibundel, 0 request |
| Font judul | `"Noto Serif", serif` — Noto Serif bawaan Android | OFL (sudah di sistem) | 0 KB | Judul app bar/section/kartu/dialog/empty + total kekayaan. Di Linux headless VM103 tidak ada Noto Serif → fallback DejaVu Serif (terbukti via `CSS.getPlatformFontsForNode`); di Android memakai Noto Serif |
| Font kode | `ui-monospace, monospace` | sistem | 0 KB | Path CSV di alert ekspor |
| Ikon | **Lucide** (lucide.dev), sprite inline SVG di `mockup.html` | ISC | 4,1 KB (4.046 byte) | 13 ikon: home, wallet, coins, bell, settings, plus, chevron-left, chevron-right, alert-circle, check-circle, refresh-cw, download, receipt; grid 24×24, `stroke-width="2"`, `fill="none"`, `stroke="currentColor"`, round cap/join |

State ikon diatur lewat `currentColor` + opacity: Normal `--text` (atau `--surface` di dalam tombol emas); Aktif/selected `--primary`/`--cloak` pada tab, chip, segmen; Error `--danger` (alert-circle); Sukses `--cloak` (check-circle); Disabled `opacity: .45`.

## 3. Komponen inti (6 + 2 struktural)

Tidak ada komponen lain di luar daftar ini tanpa kartu desain baru. Semua state: default, hover (`@media (hover:hover)`), focus-visible, active/pressed, disabled, loading, error.

### 3.1 Button

| Varian | Latar | Teks/ikon | Border | Dipakai untuk |
|---|---|---|---|---|
| Primary | `--primary` | `--surface` | none | aksi utama layar (Simpan, Tambah aset, Ekspor CSV, Ketik manual, Coba lagi saat error kritis) |
| Secondary | `--surface` | `--text` | 1.5 px `--border` | aksi kedua (Batal, Scan ulang, Coba lagi) |
| Ghost | transparan | `--primary` | none | aksi ringan (Hapus foto, Coba lagi di InlineAlert) |
| Danger | `--danger` | `--surface` | none | konfirmasi hapus di dialog |
| Danger-ghost | transparan | `--danger` | 1.5 px `--danger` | tombol "Hapus aset" di form edit (jauh dari Simpan) |

| Ukuran | Tinggi | Padding-x | Font | Catatan |
|---|---|---|---|---|
| Default | **48 px** | 16 px | 18/700 | semua tombol aksi utama |
| Compact | **44 px** | 12 px | 18/700 | tombol sekunder di dalam panel/dialog sempit, ikon-button (`x` clear, back, scan, settings, hapus foto) — lebar ≥44 px |
| FAB | **56×56** | — | ikon 24 | `--r-1` (2 px), `--primary`, ikon `plus` `--surface`, `--shadow-1`, hanya di layar Daftar |

State: default · hover (opacity .92, hover:hover saja) · focus-visible (`outline: 2px solid var(--primary); outline-offset: 2px`) · active (opacity .85) · disabled (`opacity: .45`, `pointer-events: none`, `aria-disabled="true"`) · loading (label berganti "Menyimpan…"/"Mengekspor…", disabled, spinner 16×16 border 2 px) · error tidak melekat di tombol (error tampil di Field/InlineAlert). Tombol ikon tanpa teks wajib `aria-label`.

### 3.2 Field (input + label + helper + error)

- Struktur urut: label 15/700 (`--text`) → kontrol (48 px, `--surface`, border 1.5 px `--border`, radius `--r-1` 2 px, padding-x 12, font 18) → helper 15/400 (`--muted`) → error 15/400 (`--danger`, ikon `alert-circle` 16 px).
- Jarak label→kontrol 4 px; kontrol→helper/error 4 px; antar field 16 px.
- State: default · focus (border 2 px `--primary` **dan** outline `--ring` 2 px offset 2 → ketebalan total sama, tidak menggeser layout karena border dikurangi padding 1 px) · error (border 2 px `--danger`, helper diganti pesan error, `aria-invalid="true"`, `aria-describedby` ke pesan) · disabled (opacity .45) · read-only tidak dipakai di v1 · input jumlah: `inputmode="numeric"`, `pattern="[0-9]*"`.
- Varian **Select** (filter): tinggi 44 px, font 15/700, border 1.5 px `--border`, radius `--r-1`; terpasang = border 2 px `--primary` + teks `--primary` (8,05:1). `<select>` native Android (dialog pilihan bawaan) — 0 komponen JS.
- Varian **Stepper jumlah**: `[−]` 48×48 (secondary) + input 48 tinggi (font 18, rata tengah, `tabular-nums`) + `[+]` 48×48 (secondary); `−` disabled saat nilai 1.
- Varian **Suggestion chip** (`kategori`/`lokasi`): baris chip bisa di-scroll horizontal (di dalam wadahnya sendiri, bukan halaman), tinggi 44 px, padding-x 12, radius `--r-1` 2 px (bukan pill), border 1.5 px `--border`, bg `--surface`, font 15/700; terpilih = border 2 px `--cloak` + teks `--cloak` (6,27:1); ketuk = isi field. Tampil maksimal 6 chip; jika belum ada data lama, baris tidak dirender.
- Varian **Foto**: placeholder 96×96 (`--bg`, border 1.5 px `--border`, radius `--r-2` 4 px, ikon `image` 32 `--muted`, teks "Belum ada foto" 15 `--muted` di bawahnya) atau preview 96×96 (`--surface`, border 1.5 px `--cloak`, radius `--r-2` 4 px, `object-fit: cover`) + tombol "Pilih foto"/"Ganti foto" 48 dan "Hapus foto" ghost 44. `<input type="file" accept="image/*">` disembunyikan.

### 3.3 ListRow (pengganti Table — layar HP tidak memakai tabel)

- Kartu `--surface`, border 1 px `--border`, radius `--r-1` 2 px, padding 12/16, min-height 72 px (terpakai 96 px untuk nama 1 baris), jarak antar kartu 8 px, lebar penuh kontainer.
- Isi kiri→kanan: (thumbnail 48×48 radius `--r-1` 2 px jika ada foto) → kolom teks (nama 18/700 `--text` maks 2 baris; kode 15 `--muted` `--font-mono` 1 baris ellipsis; meta "kategori · lokasi" 15 `--muted` 1 baris ellipsis) → kolom kanan "×N" 15 `--muted` `tabular-nums`, rata atas.
- Seluruh kartu adalah target ketuk (≥44 px, aktual 96 px): `role="button"`/`<a href="#/aset/12">`. State: default · pressed (opacity .85) · focus-visible (ring). Tidak ada state hover khusus di sentuh.

### 3.4 Dialog (konfirmasi hapus, buang perubahan)

- Overlay `var(--bg)` opacity .72; dialog `--surface`, border 1 px `--border`, radius `--r-2` 4 px, `--shadow-1`, padding 20/16, lebar `min(380px, 100% - 32px)`, max-height `100% - 48px`, bisa scroll internal; judul dialog memakai `--font-display` 22/700.
- Urut: judul 22/700 → isi 18/400 `--text` → tombol **ditumpuk vertikal** lebar penuh 48 px, jarak 8 px: "Batal" (secondary) **di atas**, aksi destruktif ("Hapus" danger) **di bawah** — jempol tidak mendarat di tombol hapus; fokus awal pada "Batal"; fokus terperangkap (Tab/Shift+Tab), `Esc`/back menutup.
- State: default · busy (tombol aksi disabled, label "Menghapus…").

### 3.5 InlineAlert (pesan error/info/sukses di dalam alur, bukan overlay)

- Kotak `--surface` (di atas `--bg`) atau `--surface` (di dalam kartu), radius `--r-1` 2 px, border 1.5 px sesuai tone, padding 12/16, ikon 20 + teks 15/400 + tombol teks (44 px) bila ada aksi.
- Tone: **error** (border + ikon + teks `--danger`, 6,66:1), **info/sukses** (border `--cloak`, ikon `check-circle` `--cloak`, teks `--text`), **netral** (border `--border`, teks `--muted`).
- State: default · dengan aksi ("Coba lagi") · busy (aksi disabled). `role="alert"` untuk error.

### 3.6 Toast (hasil sesaat)

- Satu baris, bg `--text`, teks `--bg` 15/700 (15,92:1), radius `--r-1` 2 px, `--shadow-1`, padding 12/16, min-height 44, posisi bawah-tengah di atas safe-area + 16 px, durasi 3 detik, non-interaktif, `role="status"`.
- Dipakai hanya untuk "Aset disimpan." dan "Aset dihapus.". Error **tidak** memakai toast (selalu InlineAlert agar tetap terbaca).

### 3.7 Struktural A — AppBar

Tinggi 56 px + `padding-top: env(safe-area-inset-top)`, bg `--bg`, padding-x 8 px, garis bawah 1 px `--border`, isi: (tombol ikon 44×44 jika ada) + judul `--font-display` `--fs-xl` 27/700 (1 baris, ellipsis) + tombol ikon aksi 44×44 di kanan. Tanpa bayangan.

### 3.8 Struktural B — ActionBar (footer sticky form)

Bg `--bg`, garis atas 1 px `--border`, padding `12px 16px calc(12px + env(safe-area-inset-bottom))`, berisi 1 tombol Primary lebar penuh tinggi 48 px. Berada di luar area scroll (flex item tetap), sehingga tidak pernah tertutup keyboard saat `adjustResize` aktif (§6.5).

## 4. Layar (4)

> **Diganti — lihat mockup v2.** Layar aset di bawah (daftar, form, scan, pengaturan) tidak berlaku lagi. Rute & layar baru: `#/beranda`, `#/dompet`, `#/dompet/baru/masuk|keluar`, `#/dompet/:id`, `#/emas`, `#/emas/baru`, `#/notifikasi`, `#/pengaturan` — lihat `mockup/README.md` + `mockup/mockup.html`. Penulisan ulang penuh §4 menyusul kartu lain.


Rute hash (sama dengan architecture §5): `#/daftar`, `#/aset/baru`, `#/aset/:id`, `#/scan`, `#/pengaturan`. Tanpa bottom navigation; navigasi mundur lewat tombol back Android (hash history) dan tombol back 44 px di app bar. Transisi antar layar: **tanpa animasi**.

### 4.1 Daftar aset — `#/daftar`

```
┌──────────────────────────────────┐
│ Aset                     [scan] [set] │  AppBar 56 (judul 27/700; 2 ikon 44×44)
├──────────────────────────────────┤
│ [cari  Cari kode, nama, lokasi ][x] │  field 48 (ikon 20, clear 44×44)
│ [Kategori ▾      ] [Lokasi ▾     ] │  dua <select> 44 (masing 160 / 186 px)
│ ┌──────────────────────────────┐ │
│ │ Lampu meja                   │ │  ListRow 92–116
│ │ AST-001                   ×3 │ │
│ │ Elektronik · Ruang tamu      │ │
│ └──────────────────────────────┘ │
│  ... daftar scroll ...           │
│                          (( + )) │  FAB 56, kanan 16, bawah 16+safe
└──────────────────────────────────┘
```

| Urut | Elemen | Isi / ukuran | Aksi |
|---|---|---|---|
| 1 | AppBar | judul "Aset" 27/700; kanan: ikon `scan-line` 44×44 (`aria-label="Pindai kode"`), ikon `settings` 44×44 (`aria-label="Pengaturan"`) | scan → `#/scan` (mode tambah); settings → `#/pengaturan` |
| 2 | Search field | 48 px, lebar penuh (328 / 380 px), placeholder "Cari kode, nama, lokasi", ikon `search` 20 kiri, tombol `x` 44×44 muncul saat teks tidak kosong | ketik → debounce 250 ms → `list({q, kategori, lokasi})`; `x` → kosongkan q + fokus kembali |
| 3 | Baris filter | dua `<select>` native 44 px, masing-masing `calc(50% - 4px)` (360: 160 px; 412: 186 px), jarak 8 px, opsi pertama "Semua kategori" / "Semua lokasi" + nilai distinct yang diturunkan dari `list({})` | ubah → `list({q, kategori, lokasi})`; filter terpasang = border 2 px `--primary`, teks `--primary` 700 (8,05:1) |
| 4 | Daftar | ListRow, urut dari Rust (`updated_at DESC, id DESC`), gap 8 px, padding bawah 96 px (agar baris terakhir tidak tertutup FAB) | ketuk baris → `#/aset/:id` |
| 5 | FAB | 56×56, `plus`, `aria-label="Tambah aset"`, `position: absolute` dalam kerangka layar (tidak ikut scroll), disembunyikan saat state kosong total | → `#/aset/baru` |

**Aksi utama layar:** menambah aset (FAB). **Aksi sekunder:** scan (app bar), cari, filter.

Isi baris: nama 18/700 (maks 2 baris), kode 15 `--muted` mono (1 baris, ellipsis), meta "kategori · lokasi" 15 `--muted` (1 baris, ellipsis), "×N" 15 `tabular-nums` kanan atas, thumbnail 48×48 hanya jika `foto_path` tidak null. Satu layar 360×640 menampilkan 4 baris; 412×915 7 baris (terukur di mockup, baris 96 px).

**State** (detail di §5): loading · kosong total · kosong hasil cari/filter · error muat · terisi.

### 4.2 Tambah / ubah aset — `#/aset/baru`, `#/aset/:id`

Satu layar untuk tambah dan ubah (judul "Tambah aset" / "Ubah aset"). Form di dalam area scroll; tombol Simpan di ActionBar (di luar scroll).

```
┌──────────────────────────────────┐
│ [<] Tambah aset                   │  AppBar 56 (back 44×44)
├──────────────────────────────────┤
│ Kode *                            │
│ [ AST-001                  ][scan]│  field 48 + ikon-button 44×44
│ 1–64 karakter: A–Z a–z 0–9 . _ -  │  helper 15 --muted
│                                   │
│ Nama *                            │
│ [ Lampu meja                     ]│  field 48
│                                   │
│ Kategori *                        │
│ [ Elektronik                     ]│  field 48
│ ( Elektronik ) ( Furnitur )       │  chip saran 44, scroll-x dalam wadah
│                                   │
│ Lokasi *                          │
│ [ Ruang tamu                     ]│  field 48
│ ( Ruang tamu ) ( Gudang )         │  chip saran 44
│                                   │
│ Jumlah *                          │
│ [ − ] [     3       ] [ + ]       │  48 / 48 / 48 (stepper)
│                                   │
│ Foto (opsional)                   │
│ [ placeholder 96×96 ]             │
│ [ Pilih foto 48 ] [ Hapus foto 44 ]│
│                                   │
│ [ Hapus aset ]  (hanya saat ubah) │  48, danger-ghost
├──────────────────────────────────┤
│ [            Simpan           ]   │  ActionBar 72+safe, tombol 48
└──────────────────────────────────┘
```

| Urut | Field | Aturan klien (samakan dengan Rust `validate.rs`) | Pesan error (Indonesia) |
|---|---|---|---|
| 1 | **Kode** (wajib) | trim ujung; 1–64 karakter; hanya `A-Z a-z 0-9 . _ -`; tanpa spasi; disimpan apa adanya (tidak di-uppercase); keunikan case-insensitive dicek Rust (`DUPLICATE_KODE`) | "Kode wajib diisi." · "Kode maksimal 64 karakter." · "Kode hanya boleh berisi A–Z, a–z, 0–9, titik, garis bawah, dan tanda hubung, tanpa spasi." · duplikat: "Kode \"a-001\" sudah dipakai aset lain. Gunakan kode berbeda." |
| 2 | **Nama** (wajib) | trim; 1–120 karakter | "Nama wajib diisi." · "Nama maksimal 120 karakter." |
| 3 | **Kategori** (wajib, keputusan desain §8) | trim; 1–60 karakter; saran = nilai distinct dari `list({})` (maks 6 chip) | "Kategori wajib diisi." · "Kategori maksimal 60 karakter." |
| 4 | **Lokasi** (wajib) | trim; 1–60 karakter; saran sama | "Lokasi wajib diisi." · "Lokasi maksimal 60 karakter." |
| 5 | **Jumlah** (wajib) | integer ≥1 (default 1); stepper −/+ 1; input manual `inputmode="numeric"` | "Jumlah minimal 1." · "Jumlah harus berupa angka bulat." |
| 6 | **Foto** (opsional) | maks 1 foto; `accept="image/*"`; path dari bridge Rust (`foto_path`); placeholder/preview 96×96 | "Foto gagal diproses. Coba lagi." |
| 7 | **Tombol Simpan** | ActionBar, 48 px penuh, primary, `type="submit"`; aktif hanya saat tidak busy | — |
| 8 | **Tombol Hapus aset** (hanya mode ubah) | danger-ghost 48 px, di akhir isi form (jarak ≥32 px dari Simpan, di bawah lipatan bila form panjang), membuka Dialog konfirmasi | — |

Tombol ikon 44×44 di kanan field Kode (`aria-label="Pindai kode"`) membuka `#/scan` dengan `returnTo=form`; hasil scan mengisi field Kode lalu kembali ke form.

Perilaku keyboard & fokus: `enterkeyhint` next untuk 5 field pertama, done untuk terakhir; setelah simpan sukses → `#/daftar` + refresh `list` + Toast "Aset disimpan."; setelah simpan gagal → tetap di form, field bermasalah difokus, error tampil di Field dan/atau InlineAlert di atas ActionBar. Setelah hasil scan masuk, fokus pindah ke field Nama. Tombol back saat form kotor (ada nilai berbeda dari awal) memunculkan Dialog "Buang perubahan?" ("Perubahan yang belum disimpan akan hilang." — "Buang" danger / "Lanjut mengisi" secondary).

**Aksi utama layar:** Simpan. **Aksi sekunder:** scan kode, pilih/hapus foto, hapus aset (mode ubah).

**State** (detail §5): loading data (mode ubah) · tambah kosong · ubah terisi · simpan berjalan · error validasi klien · error kode duplikat · error simpan lain · dialog buang perubahan · dialog hapus · hapus berjalan · error hapus · foto terpilih.

### 4.3 Scan kamera — `#/scan`

```
┌──────────────────────────────────┐
│ [x] Scan kode                     │  AppBar 56 (tutup 44×44)
├──────────────────────────────────┤
│                                   │
│      ┌──────────────┐             │  preview kamera flex:1
│      │              │             │  frame panduan 240×240, border 2 --surface
│      │   (frame)    │             │  
│      └──────────────┘             │
│  Arahkan kamera ke QR atau barcode│  caption 15 --surface di atas preview
├──────────────────────────────────┤
│ status / pesan 18                 │  panel bawah --surface, padding 16
│ [        Ketik manual           ] │  48, primary, selalu ada
│ [          Coba lagi            ] │  48, secondary, hanya saat error
└──────────────────────────────────┘
```

| Urut | Elemen | Isi / ukuran | Aksi |
|---|---|---|---|
| 1 | AppBar | tombol `x` 44×44 (`aria-label="Tutup scan"`), judul "Scan kode" | tutup → kembali ke asal (form atau daftar) + `stream.getTracks().stop()` |
| 2 | Preview | `<video>` `object-fit: cover`, mengisi sisa tinggi (`flex: 1`, min 240 px), frame panduan kotak 240×240 di tengah (border 2 px `--primary`, radius `--r-2` 4 px, garis tengah `--primary`, latar `--bg` — hanya garis) | — |
| 3 | Caption | "Arahkan kamera ke QR atau barcode." 15/700 `--text` di strip `--surface` (garis atas 1 px `--border`) | — |
| 4 | Panel status + aksi | bg `--surface`, garis atas 1 px `--border`, padding 16, `padding-bottom: calc(16px + env(safe-area-inset-bottom))`; teks status 18/400; tombol aksi bertumpuk 48 px jarak 8 | "Ketik manual" (primary, **selalu ada** di semua state) → kembali ke form tambah/ubah dengan field Kode difokus kosong; "Coba lagi" (secondary, hanya state error) → mulai ulang `getUserMedia` + decoder |
| 5 | Ikon/placeholder di area preview | saat meminta izin: teks "Meminta izin kamera…" 18/400 `--muted` di tengah area preview (`--bg`); saat izin ditolak/kamera tidak tersedia: area preview diganti panel penjelasan (judul 22/700 + isi 15/400 `--muted`) | — |

Ukuran 360×640: AppBar 56 + panel bawah ±110 (1 tombol, status 1 baris) → preview ±474 px; dengan 2 tombol panel 188 → preview 396 px — frame 240×240 tetap muat. 412×915: preview ±640–740 px.

Perilaku scan: kamera `facingMode: "environment"`; frame di-crop area tengah, resolusi ≤640×480 (architecture §10 R2); begitu decode menghasilkan teks → hentikan scan + stop track → validasi aturan kode di klien:
- valid → tulis ke field Kode, kembali ke form, fokus ke Nama;
- tidak valid → tetap di layar scan, panel status menampilkan pesan error `--danger`, tombol "Coba lagi" + "Ketik manual";
- tidak ada kode terbaca setelah **15 detik** → state "scan gagal/timeout" (§5).

**Aksi utama layar:** mengisi field Kode lewat scan. **Fallback yang selalu tampil:** "Ketik manual".

**State** (detail §5): meminta izin · aktif memindai · sukses · kode tidak valid · scan gagal/timeout · izin ditolak · kamera tidak tersedia · kamera gagal dimulai.

### 4.4 Pengaturan — `#/pengaturan`

```
┌──────────────────────────────────┐
│ [<] Pengaturan                    │  AppBar 56
├──────────────────────────────────┤
│ Backup                            │  judul section 22/700
│ ┌──────────────────────────────┐ │
│ │ Semua aset diekspor ke satu  │ │  InlineAlert netral / kartu --surface
│ │ file CSV. Simpan file ini di │ │  isi 15/400 --muted
│ │ luar HP sebagai cadangan.    │ │
│ │ [       Ekspor CSV        ]  │ │  48, primary, lebar penuh
│ │ (hasil / error muncul di sini)│ │  InlineAlert
│ └──────────────────────────────┘ │
│                                   │
│ Tentang                           │  judul section 22/700
│ ┌──────────────────────────────┐ │
│ │ Aset — pencatat aset pribadi │ │  18/700
│ │ Versi 1.0 (1)                │ │  15/400 --muted, tabular-nums
│ │ Data tersimpan hanya di HP   │ │  15/400 --muted
│ │ ini. Aplikasi tidak memakai  │ │
│ │ internet.                    │ │
│ └──────────────────────────────┘ │
└──────────────────────────────────┘
```

| Urut | Elemen | Isi / ukuran | Aksi |
|---|---|---|---|
| 1 | AppBar | back 44×44, judul "Pengaturan" | kembali ke `#/daftar` |
| 2 | Section "Backup" | judul serif 22/700; kartu `--surface` border 1 px `--border` radius `--r-1` 2 px padding 16 berisi penjelasan 15/400 `--muted`, tombol primary "Ekspor CSV" 48 px lebar penuh | `call("exportCsv", {dest})` dengan `dest` absolut dari Java (architecture §6) |
| 3 | Hasil ekspor | InlineAlert info/sukses: ikon `check-circle` `--primary`, "42 aset diekspor ke:" 15/700 + path 15/400 `--font-mono`, `overflow-wrap: anywhere` (path panjang tidak boleh overflow) | — |
| 4 | Error ekspor | InlineAlert error: "Ekspor gagal. \<message\>" + tombol ghost "Coba lagi" 44 px | ulangi `exportCsv` |
| 5 | Section "Tentang" | judul serif 22/700; kartu `--surface` border 1 px `--border` radius `--r-1` 2 px padding 16: nama app 18/700 ("Aset"), versi "Versi 1.0 (1)" 15 `--muted` (angka `tabular-nums`), pernyataan offline 15 `--muted` | — |

**Aksi utama layar:** Ekspor CSV. **State:** default · ekspor berjalan · ekspor sukses · ekspor gagal.

## 5. Matriks state (semua layar)

State wajib ada di implementasi. Teks di bawah adalah copy final (bahasa Indonesia, satu bahasa).

### 5.1 Daftar (`#/daftar`)

| State | Tampilan | Aksi |
|---|---|---|
| Loading awal | 3 skeleton ListRow (blok `--surface` radius `--r-1` 2 px tinggi 96, tanpa shimmer/animasi) + teks sr-only "Memuat aset…"; skeleton baru tampil setelah 150 ms agar tidak berkedip (bridge sinkron biasanya <100 ms); `aria-busy="true"` pada daftar | — |
| Kosong — belum ada aset (0 baris, q kosong, tanpa filter) | Ikon `image` 48 `--muted` → judul "Belum ada aset" 27/700 → isi "Tambahkan aset pertama: pindai kode atau ketik manual." 18/400 `--muted` → tombol primary "Tambah aset" 48 px (lebar maks 240 px). FAB disembunyikan (hindari dua CTA sama) | "Tambah aset" → `#/aset/baru` |
| Kosong — hasil cari/filter | Ikon `search` 48 `--muted` → judul "Tidak ada hasil" 27/700 → isi "Tidak ada aset yang cocok dengan pencarian atau filter ini." 18/400 `--muted` → tombol secondary "Hapus pencarian & filter" 44 px (muncul hanya bila q/filter terpasang) | reset q + kedua select ke "Semua", muat ulang `list({})` |
| Error muat (`list` gagal: `DB_ERROR`/`IO_ERROR`/exception) | InlineAlert error di area daftar: "Gagal memuat aset. \<message\>" + tombol ghost "Coba lagi" 44 px. FAB tetap tampil | `list` ulang |
| Terisi | ListRow; FAB tampil | ketuk baris → `#/aset/:id` |

### 5.2 Form tambah/ubah (`#/aset/baru`, `#/aset/:id`)

| State | Tampilan | Aksi |
|---|---|---|
| Loading data (mode ubah, `get` belum selesai) | 3 skeleton field (blok 48 + label 15) tanpa animasi; skeleton setelah 150 ms; form tidak bisa disubmit | — |
| Tambah kosong | Semua field kosong; Jumlah = 1; stepper `−` disabled; Foto placeholder | — |
| Ubah terisi | Field terisi dari `get({id})`; tombol "Hapus aset" tampil | — |
| Simpan berjalan | Tombol "Simpan" disabled, label "Menyimpan…" + spinner 16 px; semua field disabled; input tidak bisa digandakan | tunggu amplop JSON |
| Error validasi klien | Border field `--danger` 2 px + pesan di bawah field + `aria-invalid`; fokus ke field pertama yang salah; tidak ada request ke Rust | perbaiki field |
| Error kode duplikat (`DUPLICATE_KODE`) | Pesan di bawah field Kode: "Kode \"\<kode\>\" sudah dipakai aset lain. Gunakan kode berbeda."; border Kode `--danger`; **form tetap terbuka, semua nilai dipertahankan**; fokus ke field Kode; tombol Simpan aktif kembali | ubah kode lalu simpan lagi |
| Error simpan lain (`INVALID_KODE`, `INVALID_INPUT`, `IO_ERROR`, `DB_ERROR`, exception) | InlineAlert error tepat di atas ActionBar (di dalam area scroll, terlihat tanpa scroll): "Gagal menyimpan aset. \<message\>" + tombol ghost "Coba lagi" 44 px; nilai form tetap | "Coba lagi" → submit ulang |
| Sukses simpan | Kembali ke `#/daftar`, `list` dimuat ulang, Toast "Aset disimpan." 3 dtk | — |
| Foto gagal diproses | InlineAlert error di bagian Foto: "Foto gagal diproses. Coba lagi."; field lain tidak terpengaruh | pilih ulang |
| Dialog hapus (mode ubah) | Dialog "Hapus aset?" / "Aset \"\<nama\>\" (kode \<kode\>) akan dihapus permanen. Tindakan ini tidak bisa dibatalkan." / "Batal" (secondary 48) lalu "Hapus" (danger 48); fokus awal "Batal", fokus terperangkap, Esc menutup | "Hapus" → `delete({id})` |
| Hapus berjalan | Dialog tetap terbuka; "Hapus" disabled label "Menghapus…" | — |
| Error hapus (`NOT_FOUND`/`DB_ERROR`/`IO_ERROR`) | Dialog tutup; InlineAlert error di atas ActionBar: "Gagal menghapus aset. \<message\>"; tombol "Coba lagi" 44 px | ulangi `delete` |
| Sukses hapus | Kembali ke `#/daftar`, `list` dimuat ulang, Toast "Aset dihapus." | — |
| Dialog buang perubahan (form kotor saat back) | Dialog "Buang perubahan?" / "Perubahan yang belum disimpan akan hilang." / "Lanjut mengisi" (secondary 48) lalu "Buang" (danger 48) | "Buang" → kembali tanpa simpan |

### 5.3 Scan (`#/scan`)

| State | Tampilan area preview | Panel bawah (status + aksi) |
|---|---|---|
| Meminta izin | Teks "Meminta izin kamera…" 18 `--muted` di `--bg` | "Ketik manual" (primary 48); "Coba lagi" tidak tampil |
| Aktif memindai | Preview kamera + frame 240×240 + caption "Arahkan kamera ke QR atau barcode." | Status "Mencari kode…" 18; "Ketik manual" (primary 48) |
| Sukses decode (kode valid) | — (layar ditutup) | — → kembali ke form, field Kode terisi, fokus ke Nama |
| Kode tidak valid (hasil decode di luar aturan) | Preview tetap (scan dihentikan sementara) | InlineAlert error di panel: "Kode tidak valid: hasil scan tidak sesuai aturan kode (A–Z, a–z, 0–9, . _ -, maks 64 karakter)." + tombol "Scan ulang" (primary 48) + "Ketik manual" (secondary 48) |
| **Scan gagal / timeout** (15 dtk tanpa decode) | Preview tetap | Status "Belum ada kode terbaca. Dekatkan kamera ke kode atau perbaiki pencahayaan." + tombol "Coba lagi" (primary 48, reset decoder & timer) + "Ketik manual" (secondary 48) |
| **Izin kamera ditolak** (`NotAllowedError` / `req.deny()`) | Panel penjelasan di area preview: ikon `alert-circle` 48 `--muted` → judul "Izin kamera ditolak" 22/700 → isi "Aplikasi butuh izin Kamera untuk memindai kode. Aktifkan di Setelan Android → Aplikasi → Aset → Izin, lalu coba lagi. Kamu tetap bisa mengetik kode manual." 15/400 `--muted` | "Ketik manual" (primary 48) + "Coba lagi" (secondary 48) |
| **Kamera tidak tersedia** (`NotFoundError`/`OverconstrainedError`/tanpa device) | Panel penjelasan: ikon `alert-circle` 48 `--muted` → judul "Kamera tidak tersedia" 22/700 → isi "Perangkat ini tidak menyediakan kamera yang bisa dipakai. Ketik kode secara manual." | "Ketik manual" (primary 48); "Coba lagi" tidak tampil |
| Kamera gagal dimulai (error lain dari `getUserMedia`/decoder) | Panel penjelasan: judul "Kamera gagal dimulai" 22/700 → isi "Kamera tidak bisa dinyalakan. \<message\>" 15/400 `--muted` | "Coba lagi" (primary 48) + "Ketik manual" (secondary 48) |

Catatan: track kamera selalu dihentikan (`stop()`) saat layar ditutup, saat sukses, dan saat pindah state error — tidak ada kamera menyala di belakang layar lain.

### 5.4 Pengaturan (`#/pengaturan`)

| State | Tampilan | Aksi |
|---|---|---|
| Default | Kartu Backup + Tentang; tombol "Ekspor CSV" aktif | — |
| Ekspor berjalan | Tombol disabled label "Mengekspor…" + spinner 16 | — |
| Ekspor sukses | InlineAlert info/sukses di kartu Backup: "42 aset diekspor ke:" + path `--font-mono` `overflow-wrap: anywhere` | — |
| Ekspor gagal (`IO_ERROR`/`DB_ERROR`/exception) | InlineAlert error: "Ekspor gagal. \<message\>" + tombol ghost "Coba lagi" 44 px | ulangi `exportCsv` |

### 5.5 State global

- Loading: hanya skeleton statis (0 animasi loop); spinner hanya di tombol yang sedang busy (1 spinner maks per layar).
- Error: selalu InlineAlert (bukan toast), selalu punya jalan keluar ("Coba lagi" / "Ketik manual" / "Batal").
- Disabled: `opacity: .45` + `aria-disabled="true"`; tidak bisa difokus.
- Focus-visible: `outline: 2px solid var(--primary); outline-offset: 2px` di semua kontrol yang bisa difokus (gold di atas `--bg` 9,06:1, di atas `--surface` 8,05:1).

## 6. Viewport & aturan layout

### 6.1 Angka per viewport

| Ukuran | 360×640 CSS px | 412×915 CSS px |
|---|---|---|
| Padding kiri-kanan layar | 16 / 16 → konten 328 px | 16 / 16 → konten 380 px |
| AppBar | 56 px (+ safe-area atas) | 56 px (+ safe-area atas) |
| Search field | 48 px, lebar 328 | 48 px, lebar 380 |
| Baris filter (2 `<select>` 44 px) | 160 + 8 + 160 = 328 | 186 + 8 + 186 = 380 |
| Tinggi awal area daftar (di bawah filter) | 640 − 180 = **460 px** | 915 − 180 = **735 px** |
| Baris terlihat (ListRow 96 px, gap 8) | **4 baris** | **7 baris** |
| FAB | 56×56, kanan 16, bawah 16 + safe | 56×56, kanan 16, bawah 16 + safe |
| ActionBar form | 72 px + safe (48 + 12 + 12) | 72 px + safe |
| Preview scan | ≥396 px dengan 2 tombol; ≥474 px dengan 1 tombol | ≥640 px |
| Lebar dialog | min(380, 328) = 328 px | min(380, 380) = 380 px |
| Konten maks | — | max-width 480 px, rata tengah (tablet tidak melebar) |

### 6.2 Kerangka & aturan layout

- `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` — tanpa `maximum-scale=1`/`user-scalable=no`; zoom pinch sudah dimatikan WebView (`setSupportZoom(false)`, architecture §5).
- Kerangka: satu kontainer flex kolom setinggi viewport (`height: 100vh; height: 100dvh`), lebar `100%`, `max-width: 480px`, `margin-inline: auto`, bg `--bg`, `position: relative` (untuk FAB & toast). Anak: AppBar (tetap) → area scroll (`flex: 1; min-height: 0; overflow-y: auto`) → ActionBar (tetap, hanya layar form).
- Semua layar memakai kerangka yang sama; **tidak ada scroll di body/html** (scroll hanya di area tengah), sehingga AppBar dan ActionBar tidak pernah ikut bergeser.
- **Overflow horizontal = 0**: `max-width: 100%` pada semua elemen, `min-width: 0` pada anak flex yang berisi teks, ellipsis 1 baris untuk kode/meta di ListRow, `overflow-wrap: anywhere` untuk path CSV, chip saran di dalam wadah `overflow-x: auto` sendiri (satu-satunya scroll horizontal yang diizinkan).
- **Safe-area:** `padding-top: env(safe-area-inset-top)` di AppBar; `padding-bottom: calc(Xpx + env(safe-area-inset-bottom))` di ActionBar (X=12), panel bawah scan (X=16), toast (bawah 16 + safe), FAB (bawah 16 + safe), padding bawah area scroll (16 + safe). Dengan `viewport-fit=cover`, layar berlekuk/gesture bar tidak memotong kontrol.
- **Daftar scroll:** area daftar `overflow-y: auto; overscroll-behavior: contain`; padding bawah 96 px (FAB 56 + 16 + 16 + 8) agar baris terakhir bisa digulir melewati FAB; `-webkit-overflow-scrolling: touch`.
- **Orientation:** portrait terkunci di manifest (architecture §5). Tidak ada layout landscape di v1.
- **Font scale sistem:** WebView tidak otomatis mengikuti font scale Android kecuali `setTextZoom` diubah; v1 memakai px tetap (token §2.2). Catat sebagai batasan diketahui; bila Sir minta teks mengikuti setelan HP → kartu terpisah (ubah token ke rem + `setTextZoom(100)`).

### 6.3 Keyboard tidak menutupi tombol Simpan

Syarat (wajib, tambahan untuk programmer — architecture §5 belum mencantumkannya):

1. Manifest `MainActivity` memakai `android:windowSoftInputMode="adjustResize"` → WebView menyusut saat keyboard muncul, `100dvh` mengecil, ActionBar tetap di dasar area yang terlihat.
2. ActionBar adalah anak flex **di luar** area scroll (bukan `position: fixed` di dalam area scroll) → tidak pernah tertutup keyboard maupun konten.
3. Area scroll memakai `scroll-padding-bottom: 16px`; field yang difokus memakai `scroll-margin-bottom: 88px` (ActionBar 72 + 16) sehingga field aktif tidak menempel ke ActionBar.
4. Uji headless: di 360×640, fokus tiap field → `textarea/input` + tombol "Simpan" harus punya `rect.bottom ≤ visualViewport.height` (0 occlusion) saat keyboard disimulasikan dengan viewport 360×320.

## 7. Checklist audit berbasis angka (untuk implementasi)

Diisi reviewer dengan angka; "0" berarti tidak ada pelanggaran. Ukur di Chromium headless (Playwright/CDP) dengan `window.NativeBridge` di-mock, viewport 360×640 **dan** 412×915, touch emulation aktif (`Emulation.setTouchEmulationEnabled`) dan `@media (any-pointer: coarse)` berlaku.

| # | Yang diukur | Ambang lulus | Cara ukur |
|---|---|---|---|
| 1 | Kontras teks utama `--text` di `--bg` / `--surface` | ≥4,5:1 (token: 15,92 / 14,15) | hitung relative luminance dari token `:root`; 0 pasangan <4,5 |
| 2 | Kontras teks sekunder `--muted` di `--surface` / `--bg` | ≥4,5:1 (token: 6,87 / 7,73) | sama |
| 3 | Kontras label di atas `--primary` / `--danger` | ≥4,5:1 (token: 8,05 / 6,66) | sama |
| 4 | Kontras non-teks: border kontrol, ikon, focus ring | ≥3:1 (border 3,12 di `--surface` / 3,51 di `--bg`; ring 8,05 / 9,06; sukses 6,27; danger 6,66) | sama |
| 5 | Target sentuh semua elemen interaktif | **≥44×44 px**, 0 pelanggaran di dua viewport | `getBoundingClientRect()` tiap `button, a, select, input, [role=button], .chip`; hitung `w<44 || h<44` = 0 |
| 6 | Tinggi kontrol unik per layar | ≤3 (44 / 48 / 56) | kumpulkan tinggi unik kontrol terlihat |
| 7 | Ukuran font unik seluruh app | ≤4 (15 / 18 / 22 / 27), tiap lompatan ≥15% (20% / 22,2% / 22,7%) | `getComputedStyle().fontSize` semua elemen teks |
| 8 | Nilai radius unik | ≤3 (2 / 4; tanpa sudut bulat) | kumpulkan `borderRadius` |
| 9 | Shadow / elevasi | 1 nilai `--shadow-1` (plafon 2); 0 bayangan di kartu/field; hanya FAB, dialog, toast | `getComputedStyle().boxShadow`: 1 nilai unik di seluruh layar |
| 10 | Warna hardcode di luar `:root` | **0** (hex/rgb/hsl/named color di `app.css`, `app.js`, `ikon.svg` = 0; SVG `currentColor`) | grep + inspeksi; pengecualian: `transparent`, `currentColor` |
| 11 | Overflow horizontal | `scrollWidth ≤ clientWidth` di 360 dan 412; **0** elemen dengan `rect.right > innerWidth + 0.5` atau `rect.left < -0.5` (kecuali isi wadah chip scroll) | `documentElement.scrollWidth`, `getBoundingClientRect` semua elemen |
| 12 | Tumpang tindih sibling | 0 pasangan sibling yang `rect` beririsan di layar yang sama | loop `getBoundingClientRect` per parent |
| 13 | Jarak antar blok | 100% dari {8, 16, 32} px | kumpulkan `row-gap`/`margin` antar section/card/baris |
| 14 | Request jaringan eksternal | **0** — grep `http://`, `https://` di `href=`, `src=`, `url(`, `@import`, `fetch(`, `XMLHttpRequest`, `WebSocket` pada `android/assets` (kecuali `xmlns`, komentar lisensi, dan `vendor/zxing.min.js`) | grep + CDP Network domain selama uji headless: 0 request non-`file://` |
| 15 | Font eksternal / icon font / CDN | **0** file, **0** `@font-face` | grep; `document.fonts.size` = 0 |
| 16 | Ukuran file aset UI total (`index.html` + `app.css` + `app.js` + `ikon.svg`) | **≤71 KB** target (html ≤12, css ≤14, js ≤40, ikon ≤5); keras **<100 KB** (architecture §9) | `ls -l`/`stat` byte; jumlahkan; catat di laporan |
| 17 | Ukuran APK | ≤5 MB target; >8 MB diselidiki (architecture §9) | `ls -l dist/*.apk` |
| 18 | Ikon: grid & stroke konsisten | 14 ikon, `viewBox="0 0 24 24"`, `stroke-width="2"`, `fill="none"`, `stroke="currentColor"`, round cap/join; 0 emoji/0 PNG ikon | grep atribut SVG |
| 19 | Elemen interaktif tanpa nama aksesibel | **0** (setiap tombol ikon punya `aria-label`; setiap kontrol punya label) | accessibility tree (`Accessibility.getFullAXTree`) / axe-core |
| 20 | Bahasa label | **1** bahasa (Indonesia), 0 teks Inggris terlihat user | review teks; daftar string §4–§5 |
| 21 | Angka pakai `tabular-nums` | 100% (`×N` di list, jumlah, versi, baris hasil ekspor) | `getComputedStyle().fontVariantNumeric` |
| 22 | Ukuran teks minimum | 0 teks <15 px; body/input 18 px | `getComputedStyle().fontSize` |
| 23 | Animasi | 0 animasi loop/keyframe dekoratif; maks 1 spinner saat busy | grep `@keyframes`; count elemen beranimasi |
| 24 | Safe-area | semua elemen bawah (FAB, ActionBar, panel scan, toast) punya `padding-bottom`/`bottom` ≥ `env(safe-area-inset-bottom)` + 16 px; 0 kontrol terpotong di layar 360×640 | inspeksi CSS + uji dengan inset disimulasikan (env = 24 px) |
| 25 | Keyboard vs tombol Simpan | tombol "Simpan" `rect.bottom ≤ visualViewport.height` saat tiap field difokus (viewport 360×320); 0 occlusion | CDP viewport resize + `getBoundingClientRect` |
| 26 | Cakupan state | 31 state matriks §5.1–§5.4 (5 + 14 + 8 + 4) ada dan masing-masing punya assert/screenshot; ≥20 test case headless lulus (plan M3), 0 `console.error` | daftar test + output |
| 27 | Focus ring | `outline` 2 px `--primary`, offset 2 px, terlihat pada semua kontrol via Tab nyata (bukan `.focus()` programatik) | `Input.dispatchKeyEvent` Tab → `el.matches(':focus-visible') === true` |
| 28 | Path panjang (CSV) | 0 overflow horizontal pada layar Pengaturan setelah ekspor sukses dengan path panjang (≥120 karakter) | uji mock `exportCsv` dengan path 120 char |

Checklist ini menggantikan "sudah bagus" — laporan review wajib menyebut angka per baris (mis. "5: 0 pelanggaran, kontrol terkecil 44×44 (tombol back)"; "16: 58.312 byte = 57 KB").

## 8. Serah terima ke programmer

### 8.1 File & budget

| File | Isi desain | Budget |
|---|---|---|
| `android/assets/index.html` | kerangka 4 layar + sprite ikon inline (atau `<use>` ke ikon.svg) | ≤12 KB |
| `android/assets/app.css` | blok `:root` §2 disalin persis + komponen §3 + layout §6 | ≤14 KB |
| `android/assets/app.js` | hash router, state, `window.NativeBridge.call`, validasi klien, alur scan | ≤40 KB |
| `android/assets/ikon.svg` | 14 ikon Lucide (ISC), header lisensi, `currentColor` | ≤5 KB |
| `android/assets/vendor/zxing.min.js` | sudah dijadwalkan di M4 — bukan bagian budget UI | ≤350 KB |

### 8.2 Kontrak yang harus diikuti

- **Rute:** `#/daftar`, `#/aset/baru`, `#/aset/:id`, `#/scan`, `#/pengaturan`. Tanpa bottom nav; back = hash history.
- **Bridge:** hanya 6 method architecture §4. Pencarian/filter mengirim `list({q, kategori, lokasi})`; opsi filter (nilai distinct kategori & lokasi) diturunkan di JS dari `list({})` — **0 method bridge baru**. Kode error dipetakan: `DUPLICATE_KODE` → field Kode; `INVALID_KODE`/`INVALID_INPUT` → field terkait; `IO_ERROR`/`DB_ERROR`/lain → InlineAlert.
- **Versi:** tampil dari konstanta `APP_VERSION = "1.0 (1)"` di `app.js`; audit M5/Rilis wajib mencocokkannya dengan `AndroidManifest` (`versionName 1.0`, `versionCode 1`). Alternatif (Java menyuntik versi sebelum load) belum diputuskan — butuh perubahan `MainActivity`, jadi default = konstanta.
- **Manifest:** tambahkan `android:windowSoftInputMode="adjustResize"` pada `MainActivity` (belum ada di architecture §5; wajib untuk §6.3).
- **Scrim & warna:** 1 elevasi `--shadow-1` (hanya FAB/dialog/toast); scrim = `var(--bg)` + `opacity: .72`; tidak boleh ada warna hex/rgb di luar `:root`.
- **Kamera (M4):** `getUserMedia({video:{facingMode:"environment"}})`; crop tengah ≤640×480; stop track saat tutup/sukses/error; timer timeout 15 dtk.
- **Foto:** `<input type="file" accept="image/*">`; salin file oleh bridge/Java atau frame diam `getUserMedia` sebagai cadangan (spec §2).

### 8.3 Keputusan desain yang perlu diketahui direktur

1. **Filter kategori/lokasi di layar Daftar** diminta kartu ini dan sudah didukung architecture §4 (`list({q,kategori,lokasi})`) serta §5, tetapi spec §5 menaruhnya di backlog ("daftar >100 aset; v1 hanya cari teks"). Desain menyiapkan baris filter (§4.1). Rekomendasi: implementasikan sekarang (biaya kecil: dua `<select>` native, 0 method bridge baru); kalau spec diikuti ketat, hapus baris filter — tata letak selebihnya tidak berubah.
2. **Kategori & lokasi wajib diisi** di form (aturan UI, maks 60 karakter) — alasan: aset tanpa kategori/lokasi tidak bisa difilter dan tidak bermakna untuk pencatatan. Rust `validate_input` sebaiknya disamakan (trim → tolak kosong); kalau Rust tetap mengizinkan kosong, UI lebih ketat (aman, tanpa error). Bila direktur mau opsional: hanya 2 aturan validasi berubah.
3. **Dark theme saja** di v1 (tema Doctor Doom, kartu `t_a6336dc4`); light mode tidak dirancang.
4. **Arah visual sudah DITETAPKAN** — §1 dipilih Sir lewat kartu `t_a6336dc4` (tema Doctor Doom menggantikan kertas hangat); mockup + 15 screenshot ada di `docs/mockup/`; token §2 bisa berubah hanya lewat kartu desain baru.
5. **Tanpa navigasi bawah** — back Android + app bar sudah cukup untuk 4 layar; mengurangi satu baris 56 px di layar 640 px.

### 8.4 Sengaja tidak dirancang di v1

Light mode, onboarding/tur, pengaturan bahasa, pengurutan manual, pull-to-refresh (data lokal; daftar di-refresh setelah mutasi), pencarian suara, riwayat perubahan, multi-foto, impor CSV, generator/cetak label, transisi/animasi antar layar.

## 9. Sumber

- `spec.md`, `architecture.md`, `plan.md` — `/home/liinz/projects/sceatt/docs/` (VM103), 2026-12-18.
- Skill `ui-ux-design` (profil rupa): alur brief → arah → token → komponen → mockup → review; checklist audit; daftar ciri AI slop.
- WCAG 2.2: 1.4.3 Contrast (Minimum) 4,5:1 teks / 3:1 non-teks; 2.5.8 Target Size (Minimum) 24 px (ambang proyek ini 44 px, lebih ketat); 1.4.3 exemption untuk kontrol disabled.
- Material Design touch target 48 dp untuk kontrol utama (konsisten dengan 1 CSS px = 1 dp di WebView tanpa zoom).
- Lucide Icons — lisensi ISC (ikon disalin ke sprite lokal, atribusi di header file).
- Roboto — Apache 2.0, font sistem Android, tidak dibundel.
- Doctor Doom (MCU) — referensi visual dari Sir (jubah hijau tua, topeng besi abu gelap dengan pelat & garis engravir, aksen emas/kuningan); hanya prinsip warna/bentuk yang diambil, tidak ada aset berhak cipta yang disalin.
- Rasio kontras dihitung dengan rumus relative luminance WCAG 2.x, dihitung ulang 2026-12-18 untuk palet Doctor Doom (skrip Python di sesi rupa); angka ada di §2.1.
