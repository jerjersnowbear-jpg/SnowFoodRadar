package com.snowmastered.foodradar;

import android.annotation.SuppressLint;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;
import org.json.JSONTokener;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Opens a post in a hidden, sandboxed browser view (no app bridge, images off,
 * no autoplay), lets the page's own scripts run, then reads the caption, tagged
 * location and visible text. This is what lets Instagram and Facebook posts that
 * only show their caption in a real browser be read. If you signed in through
 * Settings, the page sees that session, just like your browser would.
 */
final class PageReader {
    private PageReader() { }

    interface Done { void done(JSONObject result); }

    static final String EXTRACT_JS = "(function(){try{"
            + "function m(p){var e=document.querySelector('meta[property=\"'+p+'\"],meta[name=\"'+p+'\"]');return e?(e.getAttribute('content')||''):'';}"
            + "function t(s){var e=document.querySelector(s);return e?(e.innerText||'').trim():'';}"
            + "var loc=[].slice.call(document.querySelectorAll('a[href*=\"/explore/locations/\"],a[href*=\"/place/\"]')).filter(function(a){var h=a.getAttribute('href')||'';return /\\/explore\\/locations\\/\\d+/.test(h)||/tiktok\\.com\\/place\\/|^\\/place\\//.test(h);})[0];"
            + "var hs=[].slice.call(document.querySelectorAll('h1,h2')).map(function(x){return (x.innerText||'').trim();}).filter(function(x){return x&&x.length<2500;}).slice(0,4);"
            + "return JSON.stringify({url:location.href,title:document.title,ogTitle:m('og:title'),ogDesc:m('og:description'),ogImage:m('og:image'),"
            + "caption:t('.Caption')||t('[data-e2e=\"browse-video-desc\"]')||t('[data-e2e=\"video-desc\"]')||t('[data-ad-preview=\"message\"]')||t('[data-testid=\"post_message\"]')||t('.userContent'),"
            + "author:t('.CaptionUsername')||t('.UsernameText'),location:loc?(loc.innerText||'').trim():'',headings:hs,"
            + "text:(document.body?document.body.innerText:'').slice(0,7000)});"
            + "}catch(e){return JSON.stringify({error:String(e)});}})()";

    static String browserUserAgent(WebSettings s) {
        // Present as Chrome on Android rather than as an embedded app view.
        return s.getUserAgentString().replace("; wv)", ")").replaceAll("Version/\\d+\\.\\d+ ", "");
    }

    static JSONObject parse(String jsValue) {
        try {
            Object v = new JSONTokener(jsValue).nextValue();
            JSONObject o = v instanceof String ? new JSONObject((String) v) : new JSONObject();
            if (!o.has("error")) o.put("ok", true); else o.put("ok", false);
            return o;
        } catch (Exception e) {
            JSONObject o = new JSONObject();
            try { o.put("ok", false).put("error", "Could not read the page"); } catch (Exception ignored) { }
            return o;
        }
    }

    /** Must be called on the UI thread. */
    @SuppressLint("SetJavaScriptEnabled")
    static void read(MainActivity act, String url, int settleMs, int timeoutMs, Done cb) {
        final Handler main = new Handler(Looper.getMainLooper());
        final WebView w = new WebView(act);
        final AtomicBoolean finished = new AtomicBoolean(false);
        final AtomicBoolean scheduled = new AtomicBoolean(false);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setBlockNetworkImage(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUserAgentString(browserUserAgent(s));

        final Runnable[] finish = new Runnable[1];
        final JSONObject[] result = new JSONObject[1];
        finish[0] = () -> {
            if (!finished.compareAndSet(false, true)) return;
            try {
                w.stopLoading();
                ViewGroup parent = (ViewGroup) w.getParent();
                if (parent != null) parent.removeView(w);
                w.destroy();
            } catch (Exception ignored) { }
            JSONObject r = result[0];
            if (r == null) {
                r = new JSONObject();
                try { r.put("ok", false).put("error", "The page took too long"); } catch (Exception ignored) { }
            }
            cb.done(r);
        };
        final Runnable extract = () -> {
            if (finished.get()) return;
            w.evaluateJavascript(EXTRACT_JS, v -> { result[0] = parse(v); finish[0].run(); });
        };

        w.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                String scheme = req.getUrl().getScheme();
                // Stay on the web: block jumps into other apps (intent://, fb://, instagram://).
                return !("https".equals(scheme) || "http".equals(scheme));
            }

            @Override
            public void onPageFinished(WebView view, String u) {
                if (scheduled.compareAndSet(false, true)) main.postDelayed(extract, settleMs);
            }
        });
        act.addHiddenView(w);
        Map<String, String> headers = new HashMap<>();
        headers.put("Accept-Language", "en-US,en;q=0.9");
        Uri u = Uri.parse(url);
        if (!"https".equals(u.getScheme())) {
            try { result[0] = new JSONObject().put("ok", false).put("error", "https only"); } catch (Exception ignored) { }
            finish[0].run();
            return;
        }
        w.loadUrl(url, headers);
        // If the page never says it finished, read whatever is there.
        main.postDelayed(extract, timeoutMs);
        main.postDelayed(finish[0], timeoutMs + 4000);
    }
}
