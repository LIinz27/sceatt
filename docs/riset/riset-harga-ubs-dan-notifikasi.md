# Riset: Sumber Harga Emas UBS per Gram & Format Notifikasi Mutasi blu / Jago / GoPay

- Tanggal riset: 18 Desember 2026, 17:10–17:35 WIB (10:10–10:35 UTC). Semua akses jaringan dilakukan dari VM100 (192.168.11.100).
- Sifat: riset read-only. Tidak ada paket di-install di VM100/VM103, tidak ada service disentuh.
- Label bukti dipakai di seluruh dokumen:
  - **[TERVERIFIKASI]** = diuji sendiri saat riset (respons nyata ada di dokumen ini), atau dibaca langsung dari sumber primer.
  - **[KLAIM]** = pernyataan pihak lain (media, dokumentasi repo, vendor) yang tidak saya uji ulang.
  - **[DUGAAN]** = penalaran saya, bukan fakta terukur.

## Ringkasan jawaban (5 baris)

1. **[TERVERIFIKASI]** Harga UBS per gram bisa diambil otomatis tanpa API key dari halaman resmi UBS Lifestyle `https://ubslifestyle.com/harga-buyback-hari-ini/` (HTML server-rendered, tabel 13 pecahan); akses 18 Des 2026 17:12 WIB: 1 gram **harga beli Rp2.293.800 / buyback Rp2.155.000**.
2. **[TERVERIFIKASI]** Ada endpoint JSON internal situs yang sama (`POST /wp-admin/admin-ajax.php`, `action=get_harga_emas_hari_ini`) yang mengembalikan deret harian; terakhir 17 Des 2026, nilainya cocok dengan buyback 1 gram (Rp2.155.000) — tapi tidak terdokumentasi dan tidak membedakan seri jual/beli dengan andal.
3. **[TERVERIFIKASI]** Alternatif JSON pihak ketiga: `https://pantauemas.id/api/latest?location=UBS` (tanpa key) memuat harga beli + `_buyback` per ukuran; nilainya cocok dengan tabel resmi (1 g Rp2.293.800 / buyback Rp2.155.000), tetapi stempel waktunya 17 Des 19:05 WIB (bukan waktu resmi UBS).
4. **[TERVERIFIKASI/KLAIM]** Format notifikasi: sampel teks **asli** baru ketemu 1 untuk Jago (uang masuk, berbahasa Inggris) dan 1 untuk GoPay (top-up, dari dataset komunitas); GoPay Merchant punya regex yang terbukti dipakai. **Untuk blu tidak ada satu pun sampel teks asli** — baru ilustrasi vendor.
5. Karena itu: harga UBS bisa langsung dipakai (scrape HTML resmi, cache harian, fallback API pantauemas); **parser notifikasi blu/Jago/GoPay belum boleh dikunci** sampai ada screenshot notifikasi asli dari HP Sir (3 pertanyaan sampel ada di bagian B).

---

## Bagian A — Harga emas UBS per gram (bisa diambil otomatis, tanpa API key)

Ada dua "harga UBS" yang berbeda di pasar dan selisihnya besar — jangan tercampur:

| Kanal | 1 gram (18 Des 2026) | Sumber |
|---|---|---|
| **UBS Lifestyle (toko resmi UBS)** — harga beli / buyback | **Rp2.293.800 / Rp2.155.000** | [TERVERIFIKASI] tabel di `ubslifestyle.com` (dibaca 17:12 WIB) |
| **UBS yang dijual di Pegadaian/Galeri24** — harga jual / buyback | Rp2.375.000 / Rp2.191.000 | [KLAIM] Katadata & Periskop (18 Des 2026), belum diuji dari API Galeri24 |

Selisih 1 gram: Rp81.200 (3,5%). Kalau aplikasi menampilkan "harga emas UBS", harus ditulis kanalnya (mis. "UBS Lifestyle") — kalau tidak, angkanya akan dipertanyakan.

### A1. Sumber utama: tabel resmi UBS Lifestyle (terverifikasi)

- **URL:** `https://ubslifestyle.com/harga-buyback-hari-ini/`
- **Method:** `GET` (ikuti redirect `/harga-buyback-hari-ini` → `/harga-buyback-hari-ini/`).
- **Header:** tidak butuh apa pun khusus. Diuji dengan User-Agent Chrome Android dan **tanpa User-Agent** → keduanya HTTP 200, ukuran 188.041 byte. Tidak butuh API key, tidak butuh cookie, tidak butuh Referer.
- **Format:** HTML server-rendered (WordPress), satu tabel; harga ada di HTML awal (bukan diisi JS).
- **Field:** tabel `Pecahan | Harga Beli | Harga Jual (Buyback)`, 13 baris: 0.05, 0.1, 0.25, 0.5, 1, 2, 3, 4, 5, 10, 25, 50, 100 gram. Tidak ada baris "per gram" terpisah; untuk 1 gram nilainya langsung harga per gram.
- **Status akses (respons nyata, 18 Des 2026 10:12 UTC):**

```
HTTP/2 200
date: Fri, 18 Dec 2026 10:12:13 GMT
content-type: text/html; charset=UTF-8
server: cloudflare
cache-control: no-store, no-cache, must-revalidate
x-fastcgi-cache: HIT
cf-cache-status: DYNAMIC
```
  Dengan `?cb=<timestamp>` (cache-bust) hasilnya `x-fastcgi-cache: BYPASS`, isi tabel tetap sama.

- **Isi halaman (potongan, apa adanya; tanggal & angka dari HTML):**

```
<h1 class="title ...">Harga BuyBack UBS Gold Bar</h1>
<p class="text-xs font-semibold">18 December 2026</p>
...
<tr class="product-price table-price">
<td class="sticky-table" width="5%">Pecahan</td><td>Harga Beli</td><td ...>Harga Jual <br/>(Buyback)</td>
</tr>
...
<tr class="table-price">
<td class="sticky-table"><div class="flex">1 Gram</div></td>
<td>Rp2.293.800</td>
<td>Rp2.155.000</td>
</tr>
```

- **Tabel lengkap yang terbaca saat 17:12 WIB** [TERVERIFIKASI]:

| Pecahan | Harga Beli | Buyback |
|---|---|---|
| 0.05 g | Rp199.800 | Rp107.000 |
| 0.1 g | Rp318.600 | Rp215.000 |
| 0.25 g | Rp725.200 | Rp538.000 |
| 0.5 g | Rp1.307.900 | Rp1.077.000 |
| 1 g | Rp2.293.800 | Rp2.155.000 |
| 2 g | Rp4.575.500 | Rp4.311.000 |
| 3 g | Rp6.847.000 | Rp6.467.000 |
| 4 g | Rp9.095.500 | Rp8.622.000 |
| 5 g | Rp11.219.900 | Rp10.778.000 |
| 10 g | Rp22.242.700 | Rp21.557.000 |
| 25 g | Rp55.428.000 | Rp53.893.000 |
| 50 g | Rp110.466.000 | Rp107.786.000 |
| 100 g | Rp220.780.400 | Rp215.572.000 |

- **Cara parse (teruji di Python, 13 baris terbaca):** cari baris `tr.table-price` yang berisi `<td class="sticky-table">...<div class="flex">1 Gram</div>`; `td` ke-2 = harga beli, `td` ke-3 = buyback. Regex yang saya jalankan:

```python
rows = re.findall(r'<tr class="table-price">\s*<td class="sticky-table">\s*<div class="flex">\s*(.*?)\s*</div>\s*</td>\s*<td>(.*?)</td>\s*<td>(.*?)</td>', html_s, re.S)
# -> 13 baris; ('1 Gram', 'Rp2.293.800', 'Rp2.155.000')
```

  Catatan [DUGAAN]: kelas CSS (`table-price`, `sticky-table`) & struktur `div.flex` adalah milik tema WordPress situs itu; bisa berubah saat situs diubah. Aman: fallback "cari `<tr>` yang sel pertamanya cocok `^\d+([.,]\d+)?\s*Gram$` lalu ambil dua sel `Rp...` berikutnya".

- **Frekuensi update:** tidak ada jadwal resmi yang diumumkan. Halaman menampilkan label tanggal (`18 December 2026`) + jam WIB, tetapi jam itu **jam JS live di browser** (`setInterval(updateClock)` pakai `new Date()`), bukan penanda waktu update harga — jangan dipakai sebagai bukti kesegaran data [TERVERIFIKASI dari kode halaman]. Indikasi harian: endpoint grafik (A2) punya 1 titik per hari, dan harga UBS Lifestyle di pemberitaan 17 Des (Rp2.296.000, [KLAIM] snippet Romisaputra) berbeda dari halaman 18 Des (Rp2.293.800). Rekomendasi cache: 1–2 jam sekali, atau 1x sehari pagi.

- **Dari jaringan biasa (bukan Indonesia)?** [BELUM PASTI] Saya mengakses dari VM100 di Indonesia. Uji tidak langsung: `https://r.jina.ai/https://ubslifestyle.com/harga-buyback-hari-ini/` (server perantara di luar kendali kita) berhasil mengambil halaman yang sama, lengkap dengan 2.293.800 / 2.155.000 — jadi tidak terlihat blokir geografis, tapi ini bukan uji langsung dari IP luar negeri. Situs di belakang Cloudflare. `robots.txt` hanya berisi blok penjelasan content-signal (tanpa baris `Disallow` yang bisa dibaca) [TERVERIFIKASI].

### A2. Endpoint JSON internal UBS Lifestyle (terverifikasi, rapuh)

- **URL:** `https://ubslifestyle.com/wp-admin/admin-ajax.php`
- **Method:** `POST`, body form-urlencoded: `action=get_harga_emas_hari_ini&path=ajax/chart_interval/GOLD/10`
- **Header:** hanya `Referer` dari halaman harga (mungkin tidak wajib); tanpa API key.
- **Format:** JSON array; tanpa header CORS khusus (dipanggil oleh halaman sendiri).
- **Respons nyata (18 Des 2026 10:13 UTC, dipotong):**

```
[{"name":"GOLD","data":[[1796601600000,2209000,2209000,2209000,2199000],
 [1796688000000,2209000,2209000,2209000,2199000],
 ... (8 titik lain) ...
 [1797379200000,2157000,2157000,2157000,2147000],
 [1797465600000,2155000,2155000,2155000,2145000]],"source":"local"}]
```

- 10 titik harian, timestamp milidetik UTC (00:00 UTC = 07:00 WIB). Titik terakhir = 17 Des 2026.
- [DUGAAN] Nilai indeks ke-1 (2.155.000) cocok dengan buyback 1 gram hari ini; arti 4 kolom harga tidak terdokumentasi (kemungkinan [open, high, low, close] atau serupa) — jangan andalkan.
- Path `ajax/chart_interval_jual/GOLD/10` dan `ajax/chart_interval/BELI/10` saya coba → mengembalikan **data yang sama persis**, jadi tidak ada cara terpisah untuk seri "harga beli" lewat endpoint ini.
- Risiko: ini action internal tema WordPress (bukan API publik ber-SLA); nama action/path bisa hilang sewaktu-waktu. Pakai hanya sebagai pelengkap (mis. grafik tren harian), bukan sumber utama.

### A3. Alternatif terdekat: API JSON pihak ketiga pantauemas.id (terverifikasi)

- **URL:** `https://pantauemas.id/api/latest?location=UBS` (GET, tanpa key, tanpa UA khusus; HTTP 200, `application/json`).
- **Isi (18 Des 2026 10:13 UTC; dipotong):**

```
{"1":{"ts":1797509101,"available":true,"price_idr":2293800,"prev_price_idr":2296000,"open_price_idr":2293800},
 "2":{"ts":1797509101,"available":true,"price_idr":4575500,...},
 ...
 "_buyback":{"ts":1797491101,"available":true,"price_idr":2155000,"prev_price_idr":2157000,"open_price_idr":2155000}}
```

  Kunci ukuran: `0.1, 0.25, 0.5, 1, 2, 3, 4, 5, 10, 25, 50, 100` + `_buyback`. `ts` = epoch detik; `ts` harga beli 1 g = 1797509101 → **17 Des 2026 19:05 WIB**; `_buyback` = 1797491101 → 17 Des 2026 14:05 WIB. Jadi ini waktu pantauan mereka, bukan waktu resmi UBS.
- **Riwayat buyback:** `https://pantauemas.id/api/history/buyback?location=UBS&days=3` →

```
{"location":"UBS","size":"_buyback","days":3,"points":[
 {"ts":1797401101,"available":true,"price_idr":2157000},
 {"ts":1797491101,"available":true,"price_idr":2155000}]}
```
- **Riwayat harga beli:** `https://pantauemas.id/api/history?location=UBS&size=1&days=3` → `{"location":"UBS","size":"1","days":3,"points":[... 2296000, 2293800]}`.
- **Daftar penyedia:** `https://pantauemas.id/api/providers` (memuat `ubs` dengan sizes + `hasBuyback: true`; juga `antam`, `galeri24`, dll.).
- **Sifat:** pihak ketiga, bukan UBS/Pegadaian resmi; sumber datanya [DUGAAN] hasil scrape (timestamp-nya tertinggal ~1 hari dari label tanggal halaman UBS). `robots.txt` mereka: `User-agent: *` → `Allow: /` dan `Content-Signal: ... use=reference` [TERVERIFIKASI]. Risiko: bisa berhenti/di-rate-limit sewaktu-waktu; jadikan **fallback**, bukan satu-satunya sumber.

### A4. Sumber lain yang dicek dan ditolak (terverifikasi tidak cocok)

| Sumber | Hasil uji 18 Des 2026 | Kesimpulan |
|---|---|---|
| `https://emas.maulanar.my.id/api/prices` | HTTP 401: `"Missing or Invalid API Key. Please register to get one."` | Butuh API key → tidak dipilih |
| `https://logam-mulia-api.iamutaki.workers.dev/api/prices` | HTTP 200; daftar brand: anekalogam, bankbsi, brankaslm, cermati, emasku, galeri24, hargaemas-com, hargaemas-net, hargaemas-org, hartadinataabadi, indogold, kursdolar, lakuemas, logammulia, pegadaian, pluang, sakumas, sampoernagold, treasury | **Tidak ada UBS** |
| `https://kursbank.my.id/api/gold` | HTTP 530 (error code 1033, Cloudflare tunnel down) | Tidak bisa dipakai saat diuji |
| `https://www.ubsgold.com/`, `https://ubsgold.com/` | HTTP 200, situs profil pabrik (PT Untung Bersama Sejahtera); tidak ada tabel harga di halaman itu | Bukan sumber harga |
| `https://www.hargaemas.org/` | Redirect ke domain lain (`citricamultimedia.com`) | Bukan sumber harga |
| `https://www.galeri24.co.id/` | HTTP 200 tapi halaman SPA (Next.js); tidak ada tabel harga UBS di HTML awal; API internal tidak saya telusuri lebih jauh | Perlu kerja ekstra; harga UBS-nya juga kanal berbeda |

### A5. Rekomendasi teknis untuk aplikasi [DUGAAN]

1. Ambil tabel dari `https://ubslifestyle.com/harga-buyback-hari-ini/` (GET, tanpa header khusus). Parse baris 1 Gram → `harga_beli`, `buyback`.
2. Simpan bersama `fetched_at` (waktu HP), `source: "ubslifestyle.com"`, `page_date: "18 December 2026"`.
3. Cache minimal 1 jam; kalau gagal 2x berturut-turut, fallback ke `https://pantauemas.id/api/latest?location=UBS` dan tandai sumbernya di UI.
4. Jangan hardcode angka; jangan pakai jam di halaman sebagai bukti kesegaran.
5. Tampilkan label kanal: "Harga UBS Lifestyle (toko resmi UBS)" — beda dengan harga UBS di Pegadaian.

---

## Bagian B — Format notifikasi mutasi Android: blu, Jago, GoPay

### B0. Nama paket aplikasi (terverifikasi dari kode open-source & halaman vendor)

| App | Package |
|---|---|
| blu by BCA Digital | `com.bcadigital.blu` |
| Bank Jago | `com.jago.digitalBanking` |
| GoPay (aplikasi sendiri) | `com.gojek.gopay` |
| Gojek (GoPay juga muncul dari sini) | `com.gojek.app` |
| GoPay Merchant (aplikasi merchant, beda dari dompet konsumen) | `com.gojek.gopaymerchant` |

Sumber: `Churma16/wallet-notification-forwarder-android` (`PackageWhitelist.kt`), `fathiraz/flowbell` (payload nyata), `KIssShot-Shinobu/mireng` (`PaymentListener.java`), halaman Masareef per bank.

### B1. blu by BCA Digital — **perlu sampel dari HP Sir**

Sampel teks **asli** tidak ketemu di sumber publik yang bisa saya periksa. Yang ada hanya:

- [KLAIM/ILUSTRASI — bukan sampel asli] Moni (vendor) menulis "Contoh ilustrasi" untuk notifikasinya:
  - Notifikasi: `Pembayaran QRIS Rp45.000 ke WARUNG BU SRI berhasil`
  - Email: `Transaksi Rp128.500 di SUPERMARKET`
  - URL: `https://moni.id/catat-otomatis/blu` (halaman itu sendiri memberi label "Contoh ilustrasi"). Jangan dijadikan dasar regex.
- [TERVERIFIKASI dari halaman vendor] Masareef menyebut untuk blu: "Android app whose alert is read: com.bcadigital.blu", "Names it recognises in the message: bca digital". Tidak ada teks notifikasi contoh.
- Capix Pay menyebut blu termasuk bank yang notifikasinya "Lunas otomatis" (sudah dikenali), tanpa memberi contoh teks (`https://capix.id/blog/cara-pakai-capix-pay`).

**Perlu sampel dari HP Sir.** Tiga hal yang harus diambil (screenshot, teks tidak boleh disensor total — nomor rekening boleh disamarkan):
1. Notifikasi **uang masuk** ke blu (transfer dari bank/e-wallet lain atau sesama blu): screenshot penuh (judul + isi + nama app).
2. Notifikasi **uang keluar**: transfer keluar, bayar QRIS, dan (kalau ada) tarik tunai/top up — masing-masing satu.
3. Notifikasi **email blu** (kalau ada aktif): alamat pengirim + subject + isi (mis. "Transaksi Rp… di …"); plus jawaban: apakah nominal masih utuh saat notifikasi muncul di layar kunci / mode terkunci?

### B2. Bank Jago — 1 sampel asli (uang masuk), sisanya belum

- [TERVERIFIKASI sebagai payload yang ditangkap dari Android — sumber: README `fathiraz/flowbell`, dikutip apa adanya]:

```json
"app": { "packageName": "com.jago.digitalBanking", "name": "Jago" },
"notification": { "title": "", "text": "You've received Rp126.000 from PT BUZZER INDONESIA. Need help? Contact Tanya Jago at 1500 746." }
```
  - Berbahasa Inggris, `title` kosong, nominal `Rp126.000` (titik = pemisah ribuan), diikuti nama pengirim + kalimat bantuan.
  - URL: `https://github.com/fathiraz/flowbell` (bagian "Webhook Payload").

- [ILUSTRASI vendor — bukan asli] Moni: notifikasi `Pembayaran QRIS Rp45.000 ke WARUNG BU SRI berhasil`; email `Transaksi Rp128.500 di SUPERMARKET` (`https://moni.id/catat-otomatis/bank-jago`). Sama persis dengan contoh blu — ini template ilustratif, bukan bukti.

- Belum ada sampel untuk: Jago uang keluar, transfer ke bank lain, QRIS, top up, dan versi bahasa Indonesia. **Perlu sampel dari HP Sir**:
1. Screenshot notifikasi **uang masuk** dan **uang keluar** (transfer) dari app Jago, dengan bahasa yang dipakai HP Sir (ID/EN).
2. Screenshot notifikasi **QRIS/pembayaran merchant** dan **top up/tarik tunai** (kalau ada notifikasinya).
3. Apakah `title` notifikasi selalu kosong seperti sampel di atas, dan apakah notifikasi sama juga masuk lewat email Jago (kirimkan pengirim + subject)?

### B3. GoPay — 1 sampel dataset (top-up) + format GoPay Merchant

- [KLAIM — dataset komunitas `moneytoring/moneytoring` README, apa adanya]:

```
GOPAY - IN
Top up saldo sebesar Rp10.000 via ATM Bersama Permata berhasil.
```
  - URL: `https://github.com/moneytoring/moneytoring` (bagian dataset notifikasi). README tidak menjelaskan apakah ini dari push notif GoPay, SMS, atau email; anggap contoh komunitas, belum tentu format 2026.

- [TERVERIFIKASI di kode — aplikasi merchant, bukan dompet konsumen] GoPay Merchant (`com.gojek.gopaymerchant`):
  - `fadzPay` memakai regex judul: `^Pembayaran sebesar Rp[0-9][0-9\.,]* diterima$` (contoh di skrip: `"Pembayaran sebesar Rp2 diterima"` → nominal 2). URL: `https://github.com/Matsumiko/fadzPay` (`install_fadzpay.sh` baris 331, 417–420).
  - `mireng` memakai kata kunci `"Pembayaran QRIS"` dan contoh payload: `"title": "Pembayaran QRIS statis diterima"`, `"text": "Rp 1.037 di Toko Contoh."` (README; dipakai untuk test). URL: `https://github.com/KIssShot-Shinobu/mireng`.
  - [KLAIM] PakQRIS memberi template merchant: `Pembayaran QRIS statis diterima Rp 1 di Rental & Kedai Kiki` (`https://pakqris.web.id/listener-info`).
  - Ini untuk menerima pembayaran sebagai merchant — **bukan** notifikasi dompet GoPay konsumen.

- [ILUSTRASI vendor — bukan asli] Moni: `Pembayaran Rp45.000 ke WARUNG BU SRI berhasil` (notifikasi) dan `Transaksi Rp128.500 di SUPERMARKET` (email) — `https://moni.id/catat-otomatis/gopay`.
- [KLAIM] Masareef: app `com.gojek.gopay`, "SMS sender name: GOPAY" — hanya identitas, tanpa contoh teks.

- Belum ada sampel asli untuk GoPay konsumen: bayar QRIS, kirim ke teman, terima dari teman, top up (versi app sekarang), tarik ke bank. **Perlu sampel dari HP Sir**:
1. Screenshot notifikasi **uang keluar** GoPay (bayar QRIS ke merchant; transfer ke user GoPay lain) dan **uang masuk** (menerima transfer/top up).
2. Dari aplikasi mana notifikasi muncul: GoPay (`com.gojek.gopay`) atau Gojek (`com.gojek.app`) — sebutkan nama app yang tampil.
3. Apakah ada notifikasi email dari GoPay; kalau ada, alamat pengirim + subject + isi.

### B4. Pola parser yang bisa dipakai (terbukti dipakai aplikasi open-source)

Semua regex di bawah adalah kode yang **benar-benar dipakai** di repo sumber (bukan karangan saya):

| Kebutuhan | Pola | Sumber |
|---|---|---|
| Ambil nominal | `(?i)(?:rp\.?\s*|idr\s*)([0-9][0-9.,]*)` | `dioproject/QrisStatic2Dynamic` (`src/services/parser.rs`), `SapaDuit` (strings APK), `yusyfiakira/qris-selfhost-gateway` (`parser.ts`) |
| Normalisasi nominal | buang titik/koma ribuan; buang akhiran `,00` / `.00`; mis. `Rp2.155.000` → `2155000` | `parser.rs`, `parser.ts` |
| Arah masuk | `kredit`, `masuk`, `diterima`, `menerima`, `bertambah`; frasa `uang/dana/saldo … masuk|diterima|bertambah`, `pembayaran … diterima|dikreditkan`, `transfer … masuk|diterima`, `top up … berhasil|sukses` | string regex `SapaDuit` (APK), `dioproject` parser (`has_credit`) |
| Arah keluar | `keluar`, `debit`, `didebet`, `terdebet`, `dikirim`, `terkirim`, `penarikan`, `transfer ke`, `pembayaran ke` | `SapaDuit` (APK), `parser.rs`, `parser.ts` (`OUTGOING_KEYWORDS`) |
| GoPay Merchant | judul cocok `^Pembayaran sebesar Rp[0-9][0-9.,]* diterima$`; atau judul mengandung `Pembayaran QRIS` + teks `Rp <nominal> di <merchant>` | `fadzPay`, `mireng` |
| Filter app | cocokkan `packageName` ke tabel di B0 (jangan andalkan nama app/label notifikasi) | `Churma16` whitelist, `SapaDuit`, `Masareef` |
| Dedupe | nominal + arah sama dalam jendela waktu pendek dianggap satu transaksi (Moni pakai 60 menit [KLAIM]; Nabugo 10 menit [KLAIM]); minimal simpan hash teks+package+waktu notifikasi | `moni.id`, `nabugo.app` |

Peringatan dari bukti:
- `title` notifikasi bisa kosong (sampel Jago) → parser harus membaca gabungan title+text.
- Bahasa bisa Inggris (sampel Jago) atau Indonesia → daftar kata kunci harus dua bahasa.
- Untuk notifikasi ke merchant, teks merchant bukan selalu di field yang sama: pada `fadzPay` nominal ada di judul, pada `mireng` di teks.
- Android 15 punya opsi menyembunyikan konten sensitif di layar kunci; ini bisa membuat teks terpotong — **wajib diuji di HP target** (sumber: catatan troubleshooting `ilramdhan/dompetku` `docs/MACRODROID.md` [KLAIM]).

---

## Daftar sumber (URL + tanggal akses)

Semua diakses 18 Desember 2026, 17:10–17:35 WIB (10:10–10:35 UTC).

| # | URL | Isi yang dipakai | Status |
|---|---|---|---|
| 1 | https://ubslifestyle.com/harga-buyback-hari-ini/ | Tabel harga beli & buyback UBS per pecahan; header HTTP | TERVERIFIKASI (diuji) |
| 2 | https://ubslifestyle.com/wp-admin/admin-ajax.php | JSON deret harian `get_harga_emas_hari_ini` | TERVERIFIKASI (diuji) |
| 3 | https://pantauemas.id/api/latest?location=UBS | JSON harga UBS + `_buyback` | TERVERIFIKASI (diuji) |
| 4 | https://pantauemas.id/api/history/buyback?location=UBS&days=3 | Riwayat buyback | TERVERIFIKASI (diuji) |
| 5 | https://pantauemas.id/api/history?location=UBS&size=1&days=3 | Riwayat harga beli 1 g | TERVERIFIKASI (diuji) |
| 6 | https://pantauemas.id/api/providers | Daftar penyedia (termasuk `ubs`) | TERVERIFIKASI (diuji) |
| 7 | https://emas.maulanar.my.id/api/prices | Uji 401 butuh API key | TERVERIFIKASI (ditolak) |
| 8 | https://logam-mulia-api.iamutaki.workers.dev/api/prices | Daftar brand tanpa UBS | TERVERIFIKASI (ditolak) |
| 9 | https://kursbank.my.id/api/gold | HTTP 530 saat diuji | TERVERIFIKASI (gagal) |
| 10 | https://ubsgold.com/ | Situs pabrik UBS, tanpa tabel harga | TERVERIFIKASI |
| 11 | https://www.hargaemas.org/ | Redirect ke domain lain | TERVERIFIKASI |
| 12 | https://www.galeri24.co.id/ | SPA Next.js, tanpa tabel harga di HTML awal | TERVERIFIKASI |
| 13 | https://katadata.co.id/finansial/keuangan/6b24f538bb16c/harga-emas-hari-ini-18-desember-2026-antam-ubs-galeri24 | UBS di Pegadaian Rp2.375.000 (klaim media) | KLAIM |
| 14 | https://periskop.id/investasi/20261218/harga-emas-ubs-naik-rp2-375-juta-per-gram | UBS di Pegadaian Rp2.375.000 / buyback Rp2.191.000 (klaim media) | KLAIM |
| 15 | https://github.com/fathiraz/flowbell | Payload notifikasi Jago asli (teks + package) | TERVERIFIKASI (dibaca) |
| 16 | https://github.com/moneytoring/moneytoring | Contoh "GOPAY - IN" top up | KLAIM |
| 17 | https://github.com/Matsumiko/fadzPay | Regex judul GoPay Merchant | TERVERIFIKASI (dibaca) |
| 18 | https://github.com/KIssShot-Shinobu/mireng | Package `com.gojek.gopaymerchant`, contoh "Pembayaran QRIS statis diterima" | TERVERIFIKASI (dibaca) |
| 19 | https://github.com/Churma16/wallet-notification-forwarder-android | Daftar package: blu, Jago, GoPay, Gojek, GoPay Merchant | TERVERIFIKASI (dibaca) |
| 20 | https://github.com/almaftuchin-id/SapaDuit | Aplikasi pendukung blu/Jago/GoPay; regex nominal & kata kunci (dari APK) | TERVERIFIKASI (dibaca) |
| 21 | https://github.com/dioproject/QrisStatic2Dynamic | Regex nominal & arah (`parser.rs`) | TERVERIFIKASI (dibaca) |
| 22 | https://github.com/yusyfiakira/qris-selfhost-gateway | `OUTGOING_KEYWORDS`, normalisasi nominal (`parser.ts`) | TERVERIFIKASI (dibaca) |
| 23 | https://moni.id/catat-otomatis/blu | Ilustrasi notifikasi/email blu (label "Contoh ilustrasi") | KLAIM/ILUSTRASI |
| 24 | https://moni.id/catat-otomatis/bank-jago | Ilustrasi notifikasi/email Jago | KLAIM/ILUSTRASI |
| 25 | https://moni.id/catat-otomatis/gopay | Ilustrasi notifikasi/email GoPay | KLAIM/ILUSTRASI |
| 26 | https://mohamedgado.com/projects/masareef/banks/en/blu-id | Package blu, kata "bca digital" | TERVERIFIKASI (dibaca) |
| 27 | https://mohamedgado.com/projects/masareef/banks/en/bank-jago-id | Package Jago, "SMS sender name: JAGO" | TERVERIFIKASI (dibaca) |
| 28 | https://mohamedgado.com/projects/masareef/banks/en/gopay-id | Package GoPay, "SMS sender name: GOPAY" | TERVERIFIKASI (dibaca) |
| 29 | https://nabugo.app/catat-otomatis | Daftar app didukung (termasuk blu, Jago, GoPay); contoh teks ilustratif | KLAIM/ILUSTRASI |
| 30 | https://ebayar.app/docs dan https://ebayar.app/faq | Daftar 75 app didukung, pendekatan filter kata kunci (regex) | KLAIM |
| 31 | https://pakqris.web.id/listener-info | Contoh template notifikasi GoPay Merchant | KLAIM |
| 32 | https://capix.id/blog/cara-pakai-capix-pay | blu/Jago/GoPay "Lunas otomatis" (tanpa contoh teks) | KLAIM |
| 33 | https://github.com/ilramdhan/dompetku/blob/main/docs/MACRODROID.md | Catatan Android 15 menyembunyikan konten sensitif; tips format notifikasi | KLAIM |
| 34 | https://r.jina.ai/https://ubslifestyle.com/harga-buyback-hari-ini/ | Uji akses lewat server luar negeri (indirect) | TERVERIFIKASI (uji tidak langsung) |

Jumlah sumber: 34 URL (9 diuji aktif langsung, sisanya dibaca/dikutip).

---

## Yang belum terjawab

1. **Teks notifikasi asli blu** (masuk & keluar) — tidak ada di sumber publik. Harus dari HP Sir.
2. **Teks notifikasi asli Jago untuk uang keluar/transfer/QRIS** dan versi bahasanya di HP Sir.
3. **Teks notifikasi asli GoPay konsumen** (QRIS, kirim/terima, top up) — sumber yang ada hanya top-up (dataset lama) dan GoPay Merchant.
4. **Jadwal pembaruan resmi harga UBS Lifestyle** — tidak diumumkan; jam di halaman bukan penanda update.
5. **Akses langsung dari luar Indonesia** — belum diuji dari IP luar negeri (hanya via perantara).
6. **Harga UBS versi Pegadaian/Galeri24** — angka dari media, belum diambil dari API Galeri24; dan perlu keputusan Sir: aplikasi memantau harga UBS yang mana (UBS Lifestyle atau UBS di Pegadaian)?
7. **Apakah teks notifikasi penuh masih terbaca di Android versi HP Sir** (kebijakan konten sensitif / layar kunci) — perlu uji di perangkat target.

## Saran cek termurah untuk menutup yang belum terjawab

- Ambil 5–8 screenshot notifikasi dari HP Sir untuk blu (masuk, keluar, QRIS), Jago (masuk, keluar, QRIS), GoPay (QRIS, kirim, terima, top up) — plus satu screenshot email transaksi masing-masing bila aktif. Dengan itu regex bisa dikunci dan diuji di NotificationListenerService.
- Untuk harga: satu kali sehari curl `https://ubslifestyle.com/harga-buyback-hari-ini/` dan bandingkan 2–3 hari untuk memastikan jam update; tidak perlu biaya.
