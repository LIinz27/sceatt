package com.liinz.keuangan;

/**
 * Logika murni widget Beranda (tanpa kelas Android) supaya bisa diuji di JVM biasa:
 * scripts/test-widget.sh. Aturan format sama dengan rp() di android/assets/app.js.
 */
final class WidgetTeks {

    private WidgetTeks() {}

    /** Rupiah: "Rp1.234.567"; negatif "−Rp1.234.567" ('−' U+2212, seperti app.js). */
    static String rp(long n) {
        long abs = n < 0 ? -n : n;
        StringBuilder s = new StringBuilder(Long.toString(abs));
        for (int i = s.length() - 3; i > 0; i -= 3) s.insert(i, '.');
        return (n < 0 ? "\u2212" : "") + "Rp" + s;
    }

    /** Baris kecil per bagian: "Dompet Rp… · Emas Rp… · Simpanan Rp…" (sama dengan Beranda). */
    static String rincian(long dompet, long emas, long simpanan) {
        return "Dompet " + rp(dompet) + " \u00b7 Emas " + rp(emas) + " \u00b7 Simpanan " + rp(simpanan);
    }

    /** Total 0 dan semua bagian 0 → belum ada data (widget menampilkan ajakan, bukan Rp0). */
    static boolean kosong(long total, long dompet, long emas, long simpanan) {
        return total == 0 && dompet == 0 && emas == 0 && simpanan == 0;
    }
}
