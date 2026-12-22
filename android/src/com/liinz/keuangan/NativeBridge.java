package com.liinz.keuangan;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.provider.Settings;
import android.webkit.JavascriptInterface;

import java.io.File;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Satu pintu JS ↔ Rust (architecture §4) + helper izin notifikasi (architecture §4, §5).
 * JS: window.NativeBridge.call(method, payloadJson) -> String amplop JSON.
 * JS: window.NativeBridge.izinNotifAktif() -> boolean, bukaPengaturanNotif().
 * JS: window.NativeBridge.pathExportCsv(), pathBackupDir() -> String path.
 */
public class NativeBridge {

    static {
        System.loadLibrary("keuangan_core");
    }

    /** Context aplikasi untuk helper izin; dipasang MainActivity dan NotifListener. */
    private static Context konteks;

    /**
     * Simpan context untuk helper izin. Selalu application context (tidak bocor,
     * tidak bergantung activity hidup), jadi aman dipanggil dari service juga.
     */
    public static void pasangContext(Context c) {
        if (c != null) konteks = c.getApplicationContext();
    }

    private static Context ctx() {
        return konteks;
    }

    /** static native void nativeInit(String dbPath) */
    public static native void nativeInit(String dbPath);

    /** static native String nativeCall(String method, String payload) */
    public static native String nativeCall(String method, String payload);

    @JavascriptInterface
    public String call(String method, String payloadJson) {
        try {
            String jawab = nativeCall(method, payloadJson == null ? "{}" : payloadJson);
            // Tulis DB berhasil (mis. transaksiSimpan) → minta widget Beranda membaca ulang.
            if (jawab != null && jawab.startsWith("{\"ok\":true")) WidgetProvider.mintaSegar(konteks);
            return jawab;
        } catch (Throwable t) {
            return "{\"ok\":false,\"error\":{\"code\":\"DB_ERROR\",\"message\":\""
                    + escape(t.getClass().getSimpleName() + ": " + t.getMessage())
                    + "\"}}";
        }
    }

    /**
     * Apakah akses notifikasi untuk app ini aktif. Sumber kebenaran sistem:
     * Settings.Secure "enabled_notification_listeners" berisi komponen listener kita.
     */
    @JavascriptInterface
    public boolean izinNotifAktif() {
        Context c = ctx();
        if (c == null) return false;
        try {
            String daftar = Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners");
            if (daftar == null) return false;
            String pkg = c.getPackageName();
            for (String bagian : daftar.split(":")) {
                ComponentName cn = ComponentName.unflattenFromString(bagian);
                if (cn != null && pkg.equals(cn.getPackageName())) return true;
            }
        } catch (Throwable abaikan) {
            // Settings tidak terbaca → anggap belum aktif
        }
        return false;
    }

    /** Buka layar Pengaturan HP untuk akses notifikasi. */
    @JavascriptInterface
    public void bukaPengaturanNotif() {
        Context c = ctx();
        if (c == null) return;
        try {
            Intent i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            // Application context selalu butuh NEW_TASK.
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(i);
        } catch (Throwable abaikan) {
            // tidak ada activity setelan di perangkat ini → jangan crash
        }
    }

    /**
     * Path absolut file CSV tujuan ekspor (architecture §8.E):
     * getExternalFilesDir("export")/keuangan-YYYY-MM-DD.csv, tanggal waktu lokal.
     * Direktori dibuat bila belum ada; null bila storage eksternal tidak tersedia
     * atau gagal dibuat (UI lalu tampilkan error, bukan menebak path).
     * Bisa disalin keluar lewat USB/MTP dari Android/data/<pkg>/files/export/.
     */
    @JavascriptInterface
    public String pathExportCsv() {
        Context c = ctx();
        if (c == null) return null;
        try {
            File dir = c.getExternalFilesDir("export");
            if (dir == null) return null;
            if (!dir.isDirectory() && !dir.mkdirs()) return null;
            String tanggal = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
            return new File(dir, "keuangan-" + tanggal + ".csv").getAbsolutePath();
        } catch (Throwable abaikan) {
            return null;
        }
    }

    /**
     * Direktori backup lokal (architecture §4 helper Java):
     * getExternalFilesDir("backup") dibuat bila belum ada. Null bila storage
     * eksternal tidak tersedia (UI lalu tampilkan error, bukan menebak path).
     * Terlihat lewat USB/MTP di Android/data/<pkg>/files/backup/, jadi salinan
     * bisa diselamatkan keluar HP.
     */
    @JavascriptInterface
    public String pathBackupDir() {
        Context c = ctx();
        if (c == null) return null;
        try {
            File dir = c.getExternalFilesDir("backup");
            if (dir == null) return null;
            if (!dir.isDirectory() && !dir.mkdirs()) return null;
            return dir.getAbsolutePath();
        } catch (Throwable abaikan) {
            return null;
        }
    }

    private static String escape(String s) {
        if (s == null) return "";
        StringBuilder b = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"':  b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                default:
                    if (c < 0x20) {
                        b.append(String.format("\\u%04x", (int) c));
                    } else {
                        b.append(c);
                    }
            }
        }
        return b.toString();
    }
}
