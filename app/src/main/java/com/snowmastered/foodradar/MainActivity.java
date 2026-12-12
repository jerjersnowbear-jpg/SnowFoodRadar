package com.snowmastered.foodradar;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.ConsoleMessage;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Hosts the SnowFood Radar interface (HTML/JS in assets/www) in a WebView and
 * receives videos, links and screenshots shared from TikTok, Instagram,
 * Facebook, YouTube and Google Maps.
 */
public class MainActivity extends Activity {
    static final String TAG = "SnowFoodRadar";
    static final String START_URL = AssetServer.ORIGIN + "/www/index.html";

    WebView web;
    Bridge bridge;
    private FrameLayout root;
    private boolean pageReady = false;
    private final List<String> pending = new ArrayList<>();
    private final List<String> pendingDebugJs = new ArrayList<>();

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(0xFF0E1A21);
        web = new WebView(this);
        web.setBackgroundColor(0xFF0E1A21);
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        MediaWork.warmUpOcr(this);
        applyInsets(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setUserAgentString(s.getUserAgentString() + " SnowFoodRadar/" + Bridge.versionName(this));
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);

        bridge = new Bridge(this);
        web.addJavascriptInterface(bridge, "SnowNative");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return AssetServer.serve(MainActivity.this, request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (AssetServer.isOurs(u)) return false;
                bridge.openExternal(u.toString());
                return true;
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                Log.w(TAG, "WebView renderer gone; restarting");
                recreate();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                Log.d(TAG, m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
                return true;
            }
        });
        web.loadUrl(START_URL);
        handleIntent(getIntent());
    }

    /** Android 15 draws apps edge to edge; keep the UI clear of the status bar, nav bar and keyboard. */
    private void applyInsets(View root) {
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            int top, bottom, left, right;
            if (Build.VERSION.SDK_INT >= 30) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                top = bars.top; bottom = bars.bottom; left = bars.left; right = bars.right;
            } else {
                top = insets.getSystemWindowInsetTop(); bottom = insets.getSystemWindowInsetBottom();
                left = insets.getSystemWindowInsetLeft(); right = insets.getSystemWindowInsetRight();
            }
            v.setPadding(left, top, right, bottom);
            return insets;
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    private void handleIntent(Intent i) {
        if (i == null) return;
        String action = i.getAction();
        // Debug builds only: automated device tests can drive the interface.
        String debugJs = i.getStringExtra("snowfood.debug.eval");
        String debugB64 = i.getStringExtra("snowfood.debug.b64");
        if (debugJs == null && debugB64 != null) {
            try { debugJs = new String(android.util.Base64.decode(debugB64, android.util.Base64.DEFAULT), java.nio.charset.StandardCharsets.UTF_8); } catch (Exception ignored) { }
            i.removeExtra("snowfood.debug.b64");
        }
        i.removeExtra("snowfood.debug.eval");
        if (debugJs != null && (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            // Run by the WebView itself, so the page never needs eval() and its
            // Content-Security-Policy can forbid it. Release builds ignore this.
            runDebugJs(debugJs);
            return;
        }
        String openPlace = i.getStringExtra(AlertReceiver.EXTRA_PLACE);
        if (openPlace != null) {
            try { deliver(new JSONObject().put("type", "openPlace").put("id", openPlace).toString()); } catch (Exception ignored) { }
            i.removeExtra(AlertReceiver.EXTRA_PLACE);
            return;
        }
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) return;
        final CharSequence text = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
        final String subject = i.getStringExtra(Intent.EXTRA_SUBJECT);
        final String type = i.getType();
        final ArrayList<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(action)) {
            Uri u = streamExtra(i);
            if (u != null) uris.add(u);
        } else {
            ArrayList<Parcelable> list = parcelableList(i);
            if (list != null) for (Parcelable p : list) if (p instanceof Uri) uris.add((Uri) p);
        }
        if (uris.isEmpty() && i.getClipData() != null) {
            for (int k = 0; k < i.getClipData().getItemCount(); k++) {
                Uri u = i.getClipData().getItemAt(k).getUri();
                if (u != null) uris.add(u);
            }
        }
        // Mark as consumed so a rotation does not import it twice.
        i.setAction(Intent.ACTION_MAIN);
        // Copy shared files now, while we still hold the read permission.
        Bridge.IO.execute(() -> {
            JSONObject payload = new JSONObject();
            try {
                payload.put("type", "share");
                payload.put("text", text == null ? "" : text.toString());
                payload.put("subject", subject == null ? "" : subject);
                JSONArray media = new JSONArray();
                for (Uri u : uris) {
                    JSONObject m = MediaWork.importUri(this, u, type);
                    if (m != null) media.put(m);
                }
                payload.put("media", media);
            } catch (Exception e) {
                Log.w(TAG, "share import failed", e);
            }
            runOnUiThread(() -> deliver(payload.toString()));
        });
    }

    @SuppressWarnings("deprecation")
    private static Uri streamExtra(Intent i) {
        if (Build.VERSION.SDK_INT >= 33) return i.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
        Parcelable p = i.getParcelableExtra(Intent.EXTRA_STREAM);
        return p instanceof Uri ? (Uri) p : null;
    }

    @SuppressWarnings("deprecation")
    private static ArrayList<Parcelable> parcelableList(Intent i) {
        if (Build.VERSION.SDK_INT >= 33) return i.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Parcelable.class);
        return i.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
    }

    /** Hidden helper views (the page reader) sit behind the app and are never shown. */
    void addHiddenView(View v) {
        root.addView(v, 0, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
    }

    /** Send an event to the page, or hold it until the page says it is ready. */
    void deliver(String json) {
        if (!pageReady) { pending.add(json); return; }
        web.evaluateJavascript("window.SnowApp&&SnowApp.onNative(" + Bridge.jsString(json) + ")", null);
    }

    /** Debug builds only (checked by the caller): run a device-test script in the page. */
    private void runDebugJs(String js) {
        if (!pageReady) { pendingDebugJs.add(js); return; }
        web.evaluateJavascript("try{" + js + "\n}catch(e){console.error('debug script',e)}", null);
    }

    void onPageReady() {
        pageReady = true;
        for (String p : pending) deliver(p);
        pending.clear();
        for (String js : pendingDebugJs) runDebugJs(js);
        pendingDebugJs.clear();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.SnowApp?SnowApp.onBack():false", value -> {
            if (!"true".equals(value)) finish();
        });
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (pageReady) web.evaluateJavascript("window.SnowApp&&SnowApp.onPause()", null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (pageReady) web.evaluateJavascript("window.SnowApp&&SnowApp.onResume()", null);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        bridge.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        bridge.onPermissionsResult(requestCode, permissions, results);
    }

    boolean has(String permission) {
        return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.removeJavascriptInterface("SnowNative");
            web.destroy();
        }
        super.onDestroy();
    }
}
