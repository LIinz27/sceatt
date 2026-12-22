package com.liinz.keuangan;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Membaca notifikasi mutasi dari app whitelist lalu mengirimnya ke Rust sebagai
 * usulan transaksi (architecture §5). Callback tidak menahan kerja DB: isi notifikasi
 * diambil di callback, payload dibangun + dikirim di executor satu thread.
 *
 * minSdk 24: onListenerConnected (API 21) dan EXTRA_BIG_TEXT (API 16) tersedia di
 * semua perangkat; tidak ada API yang perlu guard Build.VERSION di kelas ini.
 */
public class NotifListener extends NotificationListenerService {

    private static final String TAG = "NotifListener";

    /** Package → label app. Harus sama dengan notif::PACKAGE di rust/src/notif.rs. */
    private static final Map<String, String> APP = new HashMap<>();
    static {
        APP.put("com.bcadigital.blu", "blu");
        APP.put("com.jago.digitalBanking", "Jago");
        APP.put("com.gojek.gopay", "GoPay");
        APP.put("com.gojek.app", "Gojek");
    }

    private final ExecutorService kerja = Executors.newSingleThreadExecutor();

    /** Label app untuk package whitelist; null bila bukan. Murni Java → bisa diuji di JVM. */
    static String labelApp(String pkg) {
        return pkg == null ? null : APP.get(pkg);
    }

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        try {
            // Helper izin juga dipakai dari sini: listener hidup tanpa Activity.
            NativeBridge.pasangContext(this);
            // Sama dengan MainActivity.onCreate; init di Rust idempoten (lib.rs OnceLock).
            NativeBridge.nativeInit(getFilesDir().getAbsolutePath() + "/keuangan.db");
        } catch (Throwable t) {
            tulisLog(t);
        }
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null || labelApp(sbn.getPackageName()) == null) return;
        Notification n = sbn.getNotification();
        // FLAG_GROUP_SUMMARY = ringkasan grup; isinya duplikat dari anggota grup.
        if (n == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        Bundle x = n.extras;
        if (x == null) return;

        final String pkg = sbn.getPackageName();
        final String judul = teks(x.getCharSequence(Notification.EXTRA_TITLE));
        String isi = teks(x.getCharSequence(Notification.EXTRA_BIG_TEXT));
        // BigTextStyle menyimpan teks penuh di EXTRA_BIG_TEXT; EXTRA_TEXT bisa terpotong.
        if (isi.isEmpty()) isi = teks(x.getCharSequence(Notification.EXTRA_TEXT));
        if (isi.isEmpty()) return;
        final String teks = isi;
        // Notification.when bisa 0 (notifikasi berjalan) → pakai jam sekarang.
        final long waktu = n.when != 0 ? n.when : System.currentTimeMillis();

        kerja.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    NativeBridge.nativeCall("notif", muatan(pkg, judul, teks, waktu));
                } catch (Throwable t) {
                    tulisLog(t);
                }
            }
        });
    }

    @Override
    public void onDestroy() {
        kerja.shutdown();
        super.onDestroy();
    }

    private static String teks(CharSequence cs) {
        return cs == null ? "" : cs.toString().trim();
    }

    /** Payload JSON `notif` aksi terima (architecture §4 method 9). */
    static String muatan(String pkg, String judul, String isi, long waktu) {
        return "{\"aksi\":\"terima\",\"package\":" + jstr(pkg)
            + ",\"judul\":" + (judul == null || judul.isEmpty() ? "null" : jstr(judul))
            + ",\"teks\":" + jstr(isi)
            + ",\"waktu_notif\":" + jstr(isoUtc(waktu))
            + ",\"tanggal_usulan\":" + jstr(tanggalLokal(waktu)) + "}";
    }

    /** String → literal JSON (tanpa pustaka org.json; bisa diuji di JVM biasa). */
    static String jstr(String s) {
        StringBuilder b = new StringBuilder((s == null ? 0 : s.length()) + 2);
        if (s == null) return "null";
        b.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"':  b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                case '\b': b.append("\\b"); break;
                case '\f': b.append("\\f"); break;
                default:
                    if (c < 0x20) {
                        b.append(String.format("\\u%04x", (int) c));
                    } else {
                        b.append(c);
                    }
            }
        }
        return b.append('"').toString();
    }

    /** Milidetik → ISO-8601 UTC `YYYY-MM-DDTHH:MM:SSZ` (format yang diterima Rust). */
    static String isoUtc(long millis) {
        return format("yyyy-MM-dd'T'HH:mm:ss'Z'", TimeZone.getTimeZone("UTC"))
            .format(new Date(millis));
    }

    /** Milidetik → tanggal lokal HP `YYYY-MM-DD` (untuk `tanggal_usulan`). */
    static String tanggalLokal(long millis) {
        return format("yyyy-MM-dd", TimeZone.getDefault()).format(new Date(millis));
    }

    private static SimpleDateFormat format(String pola, TimeZone zona) {
        SimpleDateFormat f = new SimpleDateFormat(pola, Locale.US);
        f.setTimeZone(zona);
        return f;
    }

    /** Exception ditulis ke file lokal + logcat; service tidak pernah crash karena notifikasi. */
    private void tulisLog(Throwable t) {
        Log.w(TAG, "gagal proses notifikasi", t);
        try {
            File f = new File(getFilesDir(), "notif-error.log");
            Writer w = new OutputStreamWriter(new FileOutputStream(f, true), StandardCharsets.UTF_8);
            try {
                w.write(isoUtc(System.currentTimeMillis()) + " " + t + "\n");
            } finally {
                w.close();
            }
        } catch (Throwable abaikan) {
            // logcat sudah mencatat; jangan lempar dari sini
        }
    }
}
