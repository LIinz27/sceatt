package com.liinz.keuangan;

/**
 * Uji JVM biasa untuk logika murni widget (tanpa Android/perangkat):
 * scripts/test-widget.sh. Format harus sama dengan rp() di android/assets/app.js.
 */
public final class WidgetTeksTest {

    private static int lulus;
    private static int gagal;

    private static void sama(String label, Object dapat, Object harus) {
        if (dapat == null ? harus == null : dapat.equals(harus)) {
            lulus++;
        } else {
            gagal++;
            System.out.println("  GAGAL " + label + ": dapat " + dapat + ", harus " + harus);
        }
    }

    public static void main(String[] args) {
        // rupiah: pemisah ribuan titik, minus U+2212 di depan "Rp"
        sama("nol", WidgetTeks.rp(0), "Rp0");
        sama("satuan", WidgetTeks.rp(7), "Rp7");
        sama("ribuan", WidgetTeks.rp(1000), "Rp1.000");
        sama("ratus ribuan", WidgetTeks.rp(285000), "Rp285.000");
        sama("juta", WidgetTeks.rp(5050000), "Rp5.050.000");
        sama("miliar", WidgetTeks.rp(1234567890L), "Rp1.234.567.890");
        sama("negatif", WidgetTeks.rp(-1234567), "\u2212Rp1.234.567");
        sama("negatif kecil", WidgetTeks.rp(-500), "\u2212Rp500");

        // baris rincian per bagian
        sama("rincian", WidgetTeks.rincian(8400000, 2500000, 5000000),
                "Dompet Rp8.400.000 \u00b7 Emas Rp2.500.000 \u00b7 Simpanan Rp5.000.000");
        sama("rincian negatif", WidgetTeks.rincian(-1500, 0, 0),
                "Dompet \u2212Rp1.500 \u00b7 Emas Rp0 \u00b7 Simpanan Rp0");

        // state kosong: hanya bila total dan semua bagian nol
        sama("kosong semua nol", WidgetTeks.kosong(0, 0, 0, 0), Boolean.TRUE);
        sama("tidak kosong bila total ada", WidgetTeks.kosong(100, 100, 0, 0), Boolean.FALSE);
        sama("tidak kosong bila bagian ada", WidgetTeks.kosong(0, 0, 0, 1), Boolean.FALSE);

        System.out.println("HASIL: " + lulus + " lulus, " + gagal + " gagal");
        if (gagal > 0) System.exit(1);
    }
}
