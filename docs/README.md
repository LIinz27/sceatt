# Indeks dokumen Sceatt

Semua dokumen proyek di `docs/`. Bahasa Indonesia; istilah teknis tetap Inggris. Diperbarui 2026-12-23.

| Dokumen | Isi | Baris |
|---|---|---:|
| [`spec.md`](spec.md) | Spec v1: discovery, PRD ringkas + non-goals (F1–F7), skema, risiko, backlog, gerbang angka §7. Acuan kebutuhan. | 218 |
| [`architecture.md`](architecture.md) | Rancangan sistem: bentuk Rust core + WebView, skema SQLite, kontrak bridge JNI (42 method), service notifikasi, build tanpa Gradle, alur data. | 433 |
| [`adr.md`](adr.md) | 7 ADR (sideload, Rust+WebView, tanpa Gradle, harga UBS, NotificationListenerService, izin INTERNET, tema Doctor Doom) + alasan tiap keputusan. | 152 |
| [`design.md`](design.md) | Arah visual Doctor Doom, token warna, komponen, state layar, layout 360/412 px, checklist audit. Catatan: §4 masih teks lama aset (dinyatakan sendiri di kepala dokumen). | 569 |
| [`plan.md`](plan.md) | Rencana kerja M0 toolchain → M7 uji HP → rilis: isi tiap milestone, kriteria selesai angka, risiko, riwayat nama folder. | 162 |
| [`audit-m6.md`](audit-m6.md) | Audit APK kandidat M6 terhadap 11 gerbang spec §7: putusan LULUS DENGAN CATATAN, tabel bukti per gerbang, 6 catatan. | 122 |
| [`catatan-rilis.md`](catatan-rilis.md) | Catatan rilis v1.1 (2) + riwayat v1.0 (1) + riwayat perubahan terbaru (laporan pembanding bulan lalu, widget, header Beranda, target tabungan, draft form). Kronologis: angka di bagian lama milik build lama. | 167 |
| [`riset/riset-harga-ubs-dan-notifikasi.md`](riset/riset-harga-ubs-dan-notifikasi.md) | Riset 18 Des 2026: sumber harga UBS per gram dan format notifikasi mutasi blu/Jago/GoPay, dengan label bukti TERVERIFIKASI/KLAIM/DUGAAN. | 317 |
| [`mockup/README.md`](mockup/README.md) | Mockup v2 (5 layar, tema Doctor Doom): cara buka `mockup.html`, daftar 18 PNG 360/412 px, angka hasil ukur. | 24 |
| [`mockup-dompet/README.md`](mockup-dompet/README.md) | Studi 3 varian menu fitur Dompet: masalah, data contoh, hasil ukur render, aksesibilitas, rekomendasi (varian C), spesifikasi serah terima. | 127 |
| [`ikon/README.md`](ikon/README.md) | 4 sketsa ikon launcher + hasil ukur; keputusan: opsi 4 "Buku Kas" terpasang di `android/res/mipmap-*`. | 113 |

## Berkas non-Markdown di docs/

- `mockup/mockup.html` + 18 PNG (`01-beranda-*` … `13-dompet-edit-*`) — mockup v2 interaktif dan tangkapannya.
- `mockup-dompet/{varian-a,varian-b,varian-c}.html`, `dompet.css`, `ukur.json`, 10 PNG — studi menu Dompet.
- `ikon/sketsa-1..4.png`, `preview-*-{48,192}.png`, `preview-semua.png` — sketsa ikon.

## Di luar docs/

- [`../README.md`](../README.md) — gambaran proyek, build, uji.
- [`../tests-ui/README.md`](../tests-ui/README.md) — perintah dan cakupan uji UI headless (Playwright).
- [`../rust/tests/fixtures/README.md`](../rust/tests/fixtures/README.md) — fixture uji notifikasi/harga dan label ASLI vs SINTETIS.

## Catatan kebaruan

- Rilis terbaru **v1.1 (2)** (23 Des 2026): `../dist/rilis/keuangan-1.1-2.apk` = 2.499.897 byte, sha256 `3cf2d399f0c7817c197cb8bfba0986b9caf3161cde52dba1a280e489c5dec2fb`, `scripts/audit.sh` LULUS; diterbitkan sebagai aset GitHub release `v1.1`. APK v1.0 (1) diarsipkan di `../dist/rilis/v1.0/`.
- Angka di riwayat `catatan-rilis.md` milik build saat itu (mis. v1.0 20/22 Des: 2.331.410 dan 2.495.801 byte) — bukan APK rilis sekarang. Sumber angka terkini: kepala catatan rilis v1.1 + `dist/rilis/SHA256SUMS`.
- `spec.md`, `architecture.md`, `plan.md`, dan `design.md` ditulis 18 Des 2026 sebagai rancangan; beberapa angkanya (mis. jumlah method bridge "10") sudah dilampaui implementasi (sekarang 42). Implementasi dan `catatan-rilis.md` adalah sumber angka terkini.
- APK di `dist/` dan `dist/rilis/` sudah memakai nama Sceatt: `resources.arsc` memuat `app_name` = Sceatt.
