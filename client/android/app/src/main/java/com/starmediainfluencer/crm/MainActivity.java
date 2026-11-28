package com.starmediainfluencer.crm;

import android.graphics.Color;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

/**
 * Capacitor BridgeActivity loading https://www.smcs.digital (Remote URL mode).
 * Hardware back recovers from orphaned credit-slip pages that replaced the SPA.
 */
public class MainActivity extends BridgeActivity {
    private static final String CRM_CREDIT = "https://www.smcs.digital/finance/credit";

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
        registerStuckPageBackHandler();
    }

    @Override
    public void onResume() {
        super.onResume();
        WebView webView = getBridgeWebView();
        if (webView != null) {
            webView.onResume();
            webView.resumeTimers();
            webView.requestLayout();
            webView.invalidate();
            // If a credit slip replaced the SPA while backgrounded, bounce home
            if (isStuckSlipUrl(webView.getUrl())) {
                webView.loadUrl(CRM_CREDIT);
            }
        }
    }

    @Override
    public void onPause() {
        WebView webView = getBridgeWebView();
        if (webView != null) {
            // Do NOT call pauseTimers() — common cause of blank white screens on resume
            webView.onPause();
        }
        super.onPause();
    }

    private void registerStuckPageBackHandler() {
        getOnBackPressedDispatcher().addCallback(
            this,
            new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    WebView webView = getBridgeWebView();
                    if (webView != null && isStuckSlipUrl(webView.getUrl())) {
                        webView.loadUrl(CRM_CREDIT);
                        return;
                    }
                    // Let Capacitor / WebView history handle normal back
                    setEnabled(false);
                    try {
                        getOnBackPressedDispatcher().onBackPressed();
                    } finally {
                        setEnabled(true);
                    }
                }
            }
        );
    }

    /** Detect orphaned print-slip pages that wiped the React app. */
    private boolean isStuckSlipUrl(String url) {
        if (url == null || url.isEmpty()) return false;
        String u = url.toLowerCase();
        if (u.startsWith("about:blank") || u.startsWith("about:srcdoc")) return true;
        if (u.contains("facility_statement") || u.contains("credit_statement")) return true;
        // history.replaceState sometimes leaves a fake .pdf path on the CRM host
        if ((u.endsWith(".pdf") || u.contains(".pdf?")) && u.contains("smcs.digital")) return true;
        return false;
    }

    private WebView getBridgeWebView() {
        return this.bridge != null ? this.bridge.getWebView() : null;
    }

    private void configureWebView() {
        WebView webView = getBridgeWebView();
        if (webView == null) return;

        webView.setBackgroundColor(Color.parseColor("#F4F5F7"));
        // Prefer opening popups in the same WebView never — JS now avoids window.open on native
        webView.getSettings().setSupportMultipleWindows(false);
        webView.getSettings().setJavaScriptCanOpenWindowsAutomatically(false);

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
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
    }
}
