package com.snowmastered.foodradar;

import android.content.Context;
import android.net.Uri;
import android.webkit.WebResourceResponse;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Serves the bundled web interface from a fixed https origin so modules, web
 * workers and fetch() behave like a normal secure site. /www/* comes from APK
 * assets; /local/thumbs/* comes from app-private storage (saved video covers).
 */
final class AssetServer {
    static final String HOST = "appassets.androidplatform.net";
    static final String ORIGIN = "https://" + HOST;

    private AssetServer() { }

    static boolean isOurs(Uri u) {
        return u != null && "https".equals(u.getScheme()) && HOST.equals(u.getHost());
    }

    static WebResourceResponse serve(Context ctx, Uri u) {
        if (!isOurs(u)) return null;
        String path = u.getPath();
        if (path == null || path.contains("..") || path.contains("\\")) return notFound();
        try {
            InputStream in;
            if (path.startsWith("/www/")) {
                in = ctx.getAssets().open(path.substring(1));
            } else if (path.startsWith("/local/thumbs/")) {
                String name = path.substring("/local/thumbs/".length());
                if (!name.matches("[A-Za-z0-9_-]{1,80}\\.jpg")) return notFound();
                File f = new File(MediaWork.thumbDir(ctx), name);
                if (!f.isFile()) return notFound();
                in = new FileInputStream(f);
            } else {
                return notFound();
            }
            String mime = mime(path);
            WebResourceResponse r = new WebResourceResponse(mime, mime.startsWith("text/") || mime.contains("json") || mime.contains("javascript") ? "utf-8" : null, in);
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", path.startsWith("/local/") ? "max-age=86400" : "no-cache");
            headers.put("X-Content-Type-Options", "nosniff");
            r.setResponseHeaders(headers);
            return r;
        } catch (Exception e) {
            return notFound();
        }
    }

    private static WebResourceResponse notFound() {
        WebResourceResponse r = new WebResourceResponse("text/plain", "utf-8", new java.io.ByteArrayInputStream(new byte[0]));
        r.setStatusCodeAndReasonPhrase(404, "Not Found");
        return r;
    }

    static String mime(String path) {
        String p = path.toLowerCase(Locale.ROOT);
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json") || p.endsWith(".geojson")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }
}
