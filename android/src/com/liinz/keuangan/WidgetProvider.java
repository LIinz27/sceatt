package com.liinz.keuangan;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Widget Beranda (2x1): total aset (dompet + emas + simpanan) di layar utama.
 *
 * Jalur data: nativeInit (idempoten) → nativeCall("ringkasan", {bulan, tanggal})
 * → WidgetTeks (format) → RemoteViews. Kerja DB di thread latar (goAsync) supaya
 * antrean main thread tidak tertahan.
 *
 * Pembaruan: onUpdate (widget ditambah, HP reboot, resize) + broadcast
 * ACTION_REFRESH yang dikirim NativeBridge paling sering 1×/detik setiap
 * panggilan bridge berhasil (mis. setelah transaksi disimpan).
 */
public class WidgetProvider extends AppWidgetProvider {

    /** Broadcast internal dari NativeBridge → perbarui semua widget. */
    static final String ACTION_REFRESH = "com.liinz.keuangan.ACTION_WIDGET_REFRESH";

    /** Waktu broadcast terakhir (ms); dibatasi 1×/detik. */
    private static volatile long terakhir;

    /**
     * Minta widget membaca ulang total (dipanggil NativeBridge setelah panggilan
     * bridge berhasil). Tanpa context / terlalu rapat / gagal = diam saja.
     */
    static void mintaSegar(Context c) {
        if (c == null) return;
        try {
            long now = System.currentTimeMillis();
            if (now - terakhir < 1000) return;
            terakhir = now;
            Intent i = new Intent(ACTION_REFRESH);
            i.setPackage(c.getPackageName());
            c.sendBroadcast(i);
        } catch (Throwable abaikan) {
            // widget opsional: jangan gagalkan panggilan bridge karenanya
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent); // ACTION_APPWIDGET_UPDATE → onUpdate
        if (intent != null && ACTION_REFRESH.equals(intent.getAction())) {
            onUpdate(context, AppWidgetManager.getInstance(context), null);
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        final Context app = context.getApplicationContext();
        final PendingResult hasil = goAsync();
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    segarkan(app);
                } catch (Throwable abaikan) {
                    // widget tidak boleh membuat proses app crash
                } finally {
                    hasil.finish();
                }
            }
        }, "widget-beranda").start();
    }

    /** Baca ringkasan dari DB lalu perbarui semua widget (thread latar). */
    static void segarkan(Context app) {
        AppWidgetManager manager = AppWidgetManager.getInstance(app);
        int[] ids = manager.getAppWidgetIds(new ComponentName(app, WidgetProvider.class));
        if (ids == null || ids.length == 0) return;

        String total = app.getString(R.string.widget_memuat);
        String rincian = app.getString(R.string.widget_rincian_kosong);
        try {
            NativeBridge.pasangContext(app);
            // Idempoten (OnceLock di Rust): aman dari proses widget yang baru bangun.
            NativeBridge.nativeInit(app.getFilesDir().getAbsolutePath() + "/keuangan.db");
            long sekarang = System.currentTimeMillis();
            String bulan = new SimpleDateFormat("yyyy-MM", Locale.US).format(new Date(sekarang));
            String tanggal = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date(sekarang));
            String jawab = NativeBridge.nativeCall("ringkasan",
                    "{\"bulan\":\"" + bulan + "\",\"tanggal\":\"" + tanggal + "\"}");
            JSONObject data = new JSONObject(jawab == null ? "{}" : jawab).optJSONObject("data");
            if (data != null) {
                long dTotal = data.optLong("total_kekayaan", 0);
                long dDompet = data.optLong("dompet_total", 0);
                JSONObject emas = data.optJSONObject("emas");
                JSONObject simpanan = data.optJSONObject("simpanan");
                long dEmas = emas == null ? 0 : emas.optLong("nilai", 0);
                long dSimpanan = simpanan == null ? 0 : simpanan.optLong("nilai", 0);
                total = WidgetTeks.rp(dTotal);
                rincian = WidgetTeks.kosong(dTotal, dDompet, dEmas, dSimpanan)
                        ? app.getString(R.string.widget_rincian_kosong)
                        : WidgetTeks.rincian(dDompet, dEmas, dSimpanan);
            }
        } catch (Throwable abaikan) {
            // DB belum siap / .so gagal dimuat: placeholder tetap tampil, widget tidak crash
        }

        RemoteViews tampil = new RemoteViews(app.getPackageName(), R.layout.widget_beranda);
        tampil.setTextViewText(R.id.widgetTotal, total);
        tampil.setTextViewText(R.id.widgetRincian, rincian);

        // Ketuk widget → buka app (PendingIntent immutable wajib sejak Android 12).
        Intent buka = new Intent(app, MainActivity.class);
        buka.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(app, 0, buka,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        tampil.setOnClickPendingIntent(R.id.widgetAkar, pi);

        manager.updateAppWidget(ids, tampil);
    }
}
