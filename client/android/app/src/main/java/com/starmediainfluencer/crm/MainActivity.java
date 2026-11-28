package com.starmediainfluencer.crm;

import android.graphics.Color;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

/**
 * Capacitor BridgeActivity loading https://www.smcs.digital (Remote URL mode).
 * Hardware back is handled by @capacitor/app in the web layer once the CRM loads.
 */
public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Local plugins must register before Bridge init.
        registerPlugin(ScreenSharePlugin.class);

        super.onCreate(savedInstanceState);

        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        getWindow().setStatusBarColor(Color.parseColor("#FFFFFF"));
        getWindow().setNavigationBarColor(Color.parseColor("#FFFFFF"));
        // Avoid a pure-white flash before remote CRM paints
        getWindow().getDecorView().setBackgroundColor(Color.parseColor("#F4F5F7"));
        WindowInsetsControllerCompat insets =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (insets != null) {
            insets.setAppearanceLightStatusBars(true);
            insets.setAppearanceLightNavigationBars(true);
        }

        configureWebView();
    }

    @Override
    public void onResume() {
        super.onResume();
        WebView webView = getBridgeWebView();
        if (webView != null) {
            webView.onResume();
            webView.resumeTimers();
            // Kick a layout pass — Android WebView sometimes stays blank after background
            webView.requestLayout();
            webView.invalidate();
        }
    }

    @Override
    public void onPause() {
        WebView webView = getBridgeWebView();
        if (webView != null) {
            // Do NOT call pauseTimers() — it is a common cause of blank white screens on resume
            webView.onPause();
        }
        super.onPause();
    }

    private WebView getBridgeWebView() {
        return this.bridge != null ? this.bridge.getWebView() : null;
    }

    private void configureWebView() {
        WebView webView = getBridgeWebView();
        if (webView == null) return;

        webView.setBackgroundColor(Color.parseColor("#F4F5F7"));
        WebSettings settings = webView.getSettings();
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setJavaScriptEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // Keep pages in memory longer across brief backgrounding
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
    }
}
