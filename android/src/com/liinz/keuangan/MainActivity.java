package com.liinz.keuangan;

import android.app.Activity;
import android.os.Bundle;
import android.view.Window;
import android.webkit.WebSettings;
import android.webkit.WebView;

/**
 * Satu activity: WebView memuat assets/index.html dan memasang jembatan NativeBridge (architecture §5).
 */
public class MainActivity extends Activity {

    private WebView web;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Tanpa theme, Android memasang ActionBar berjudul "Keuangan" di atas appbar web.
        // Diminta SEBELUM setContentView (syarat requestWindowFeature) agar tidak ada
        // title bar native sama sekali: appbar web yang menyediakan header + safe-area.
        requestWindowFeature(Window.FEATURE_NO_TITLE);

        NativeBridge.nativeInit(getFilesDir().getAbsolutePath() + "/keuangan.db");
        NativeBridge.pasangContext(this);

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setSupportZoom(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);

        web.addJavascriptInterface(new NativeBridge(), "NativeBridge");
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) {
            web.evaluateJavascript("window.onResume && window.onResume()", null);
        }
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
