# Sketsa ikon launcher APK Keuangan

Tahap 1: **sketsa saja**, belum masuk ke build. Tema Doctor Doom MCU, dark theme.
Semua warna diambil dari token `docs/design.md` §2 (8 token), tanpa warna di luar palet.
Dibuat vektor dengan PIL pada 2048 px lalu di-downsample LANCZOS ke 512/192/48 px.
Tidak memakai font, foto, atau aset berlisensi apa pun.

Sumber bisa di-generate ulang: `python3 scripts/gen-ikon.py` (gambar) dan
`python3 scripts/audit-ikon.py` (angka di bawah).

## Lembar banding

![Semua opsi](preview-semua.png)

Setiap opsi ditampilkan 192 px dan 48 px (ukuran nyata di launcher), di atas wallpaper abu.

## Opsi

### 1. K Pelat Baja — `sketsa-1.png`

![Opsi 1](preview-1-192.png) ![48 px](preview-1-48.png)

Monogram **K** emas di atas pelat besi berbingkai dan empat baut sudut, dengan bilah hijau
jubah di bawahnya. Paling langsung menyuarakan nama aplikasi dan paling terbaca di 48 px;
pelat memberi kesan armor Doom tanpa harus menggambar wajah. Paling aman untuk APK pribadi.

### 2. Topeng Doom — `sketsa-2.png`

![Opsi 2](preview-2-192.png) ![48 px](preview-2-48.png)

Emblem topeng besi ber-outline baja dengan mata emas menyudut dan kisi mulut, di depan
kerudung hijau jubah. Paling kuat menyuarakan tema Doom; risikonya paling banyak detail,
jadi di 48 px identitas "Doom" melemah dan lebih terbaca sebagai "topeng bertudung" umum.

### 3. Dompet Besi — `sketsa-3.png`

![Opsi 3](preview-3-192.png) ![48 px](preview-3-48.png)

Dompet pelat besi dengan uang kertas hijau menyembul dan kancing emas. Paling jelas
menyuarakan fungsi (uang/dompet); di 48 px sempat terbaca seperti koper/brankas,
bukan khusus dompet. Siluet kotaknya tetap kokoh.

### 4. Buku Kas — `sketsa-4.png`

![Opsi 4](preview-4-192.png) ![48 px](preview-4-48.png)

Buku kas dengan punggung emas, tiga baris catatan abu, dan koin hijau saldo masuk.
Netral dan tenang — paling sedikit "Doom", paling banyak "pencatatan". Cocok kalau
ikon ingin terlihat seperti alat kerja, bukan lencana karakter.

## Spesifikasi berkas

Semua PNG RGB, 8-bit, latar penuh (tidak transparan).

| Berkas | Dimensi | Byte | KB |
|---|---|---|---|
| `sketsa-1.png` | 512×512 | 10.974 | 10,72 |
| `sketsa-2.png` | 512×512 | 19.448 | 18,99 |
| `sketsa-3.png` | 512×512 | 10.832 | 10,58 |
| `sketsa-4.png` | 512×512 | 5.447 | 5,32 |
| `preview-1-48.png` | 48×48 | 1.497 | 1,46 |
| `preview-1-192.png` | 192×192 | 5.055 | 4,94 |
| `preview-2-48.png` | 48×48 | 1.520 | 1,48 |
| `preview-2-192.png` | 192×192 | 7.519 | 7,34 |
| `preview-3-48.png` | 48×48 | 1.100 | 1,07 |
| `preview-3-192.png` | 192×192 | 4.028 | 3,93 |
| `preview-4-48.png` | 48×48 | 910 | 0,89 |
| `preview-4-192.png` | 192×192 | 2.471 | 2,41 |
| `preview-semua.png` | 976×346 | 30.278 | 29,57 |

Ukuran 192 px = ikon launcher di layar xxhdpi (ukuran tampil paling umum), 48 px = mdpi.

## Hasil ukur (bukan klaim)

Diukur dengan `scripts/audit-ikon.py` dari piksel PNG 512 px.

| Opsi | Warna unik | Piksel tepat token | Radius elemen terjauh | Lingkar aman 66dp (156 px) |
|---|---|---|---|---|
| 1 K Pelat Baja | 352 | 91,81% | 150,2 px = 29,3% | masuk |
| 2 Topeng Doom | 791 | 95,35% | 147,5 px = 28,8% | masuk |
| 3 Dompet Besi | 607 | 94,10% | 141,9 px = 27,7% | masuk |
| 4 Buku Kas | 485 | 95,63% | 147,5 px = 28,8% | masuk |

- Keempatnya masuk safe zone adaptive icon (batas 30,6% sisi) dan jauh di dalam mask
  circle launcher legacy (33,3%).
- "Piksel tepat token" < 100% karena antialias tepi (LANCZOS) menghasilkan warna campuran;
  jarak warna terburuk ke token terdekat 76,9/441 (≈ 17%), semuanya di tepi bentuk.
- Warna unik tinggi (352–791) juga akibat antialias; tidak ada warna dasar di luar palet.

## Catatan teknis untuk tahap implementasi

- **Adaptive icon** (Android 8+, `res/mipmap-anydpi-v26/ic_launcher.xml`):
  layer foreground/background 108×108 dp, isi penting di dalam **safe zone lingkaran 66 dp**
  (61% sisi) karena launcher memotong dengan bentuk sendiri (circle, squircle, rounded square).
  Keempat sketsa sudah lolos batas itu.
- Rencana termudah: latar `--bg` (#0E1211) sebagai `background`, simbol sebagai `foreground`
  vector drawable. Simbol opsi 1–4 bisa langsung dipakai ulang karena skalanya sudah kecil.
- **Legacy** (Android 7 ke bawah): PNG 48/72/96/144/192 px di `res/mipmap-{m,h,xh,xxh,xxxh}dpi`.
  `preview-XX-48.png` dan `-192.png` sudah siap; 72/96/144 dibuat dari 512 px yang sama.
- **Play Store** butuh 512×512 PNG 32-bit (boleh transparan) — `sketsa-XX.png` dipakai apa adanya.
- Monokrom (Android 13 themed icon) sebaiknya memakai siluet K atau topeng saja, tanpa warna.

## Keputusan

Sir memilih **opsi 4 "Buku Kas"** (20 Des 2026). Ikon launcher sudah terpasang di sumber:

- `android/res/mipmap-{m,h,xh,xxh,xxxh}dpi/ic_launcher.png` (48/72/96/144/192 px),
  dibuat oleh `scripts/gen-ikon.py` (`IKON_TERPILIH = "sketsa-4"`) — satu sumber, bukan file tempelan.
- `AndroidManifest.xml`: `android:icon="@mipmap/ic_launcher"` (tanpa `roundIcon`;
  launcher memotong sendiri bentuk ikonnya).
- Adaptive icon (`mipmap-anydpi-v26`) belum dipakai: simbol digambar langsung di atas
  latar `--bg`, sesuai safe zone 66 dp. Bisa ditambah nanti tanpa mengubah sumber gambar.
- APK di `dist/` belum di-build ulang (ditunda Sir) — ikon baru masuk APK pada build berikutnya.
