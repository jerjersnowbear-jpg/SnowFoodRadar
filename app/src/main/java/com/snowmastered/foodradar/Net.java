package com.snowmastered.foodradar;

import android.util.Base64;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.Locale;

/** Plain HTTPS requests for the web layer (no CORS limits, real redirects, size caps). */
final class Net {
    private Net() { }

    static JSONObject request(JSONObject req) {
        JSONObject out = new JSONObject();
        try {
            String url = req.getString("url");
            String method = req.optString("method", "GET").toUpperCase(Locale.ROOT);
            int timeout = Math.max(3000, Math.min(req.optInt("timeoutMs", 20000), 180000));
            long maxBytes = Math.max(1024, Math.min(req.optLong("maxBytes", 5_000_000L), 30_000_000L));
            boolean follow = req.optBoolean("followRedirects", true);
            boolean asBase64 = "base64".equals(req.optString("as"));
            JSONObject headers = req.optJSONObject("headers");
            String body = req.has("body") && !req.isNull("body") ? req.getString("body") : null;

            HttpURLConnection con = null;
            int hops = 0;
            while (true) {
                URL u = new URL(url);
                if (!"https".equals(u.getProtocol())) throw new IllegalArgumentException("Only https links are allowed");
                con = (HttpURLConnection) u.openConnection();
                con.setInstanceFollowRedirects(false);
                con.setConnectTimeout(Math.min(timeout, 15000));
                con.setReadTimeout(timeout);
                con.setRequestMethod(method);
                boolean hasUa = false;
                if (headers != null) {
                    for (Iterator<String> it = headers.keys(); it.hasNext(); ) {
                        String k = it.next();
                        if (k.equalsIgnoreCase("user-agent")) hasUa = true;
                        con.setRequestProperty(k, headers.getString(k));
                    }
                }
                if (!hasUa) con.setRequestProperty("User-Agent", "SnowFoodRadar/0.5 (Android)");
                if (body != null && !"GET".equals(method)) {
                    byte[] data = body.getBytes(StandardCharsets.UTF_8);
                    con.setDoOutput(true);
                    con.setFixedLengthStreamingMode(data.length);
                    try (OutputStream os = con.getOutputStream()) { os.write(data); }
                }
                int code = con.getResponseCode();
                if (follow && code >= 300 && code < 400 && hops < 8) {
                    String loc = con.getHeaderField("Location");
                    if (loc == null) break;
                    // Some short links bounce into app deep links (snssdk://, intent://); stop at the last web URL.
                    if (loc.matches("^[a-zA-Z][a-zA-Z0-9+.-]*:.*") && !loc.startsWith("https://")) break;
                    url = new URL(u, loc).toString();
                    con.disconnect();
                    hops++;
                    if ("POST".equals(method) && code != 307 && code != 308) { method = "GET"; body = null; }
                    continue;
                }
                break;
            }
            int code = con.getResponseCode();
            InputStream in = code >= 400 ? con.getErrorStream() : con.getInputStream();
            byte[] bytes = in == null ? new byte[0] : readCapped(in, maxBytes);
            boolean truncated = bytes.length >= maxBytes;
            String ct = con.getContentType();
            out.put("ok", code >= 200 && code < 300);
            out.put("status", code);
            out.put("url", con.getURL().toString());
            out.put("contentType", ct == null ? "" : ct);
            out.put("truncated", truncated);
            out.put("body", asBase64 ? Base64.encodeToString(bytes, Base64.NO_WRAP) : new String(bytes, charset(ct)));
            con.disconnect();
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("status", 0);
                out.put("url", req.optString("url"));
                out.put("error", e.getClass().getSimpleName() + ": " + e.getMessage());
            } catch (Exception ignored) { }
        }
        return out;
    }

    static byte[] readCapped(InputStream in, long max) throws java.io.IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        byte[] chunk = new byte[16384];
        int n;
        try {
            while ((n = in.read(chunk)) != -1) {
                long room = max - buf.size();
                if (room <= 0) break;
                buf.write(chunk, 0, (int) Math.min(n, room));
            }
        } finally {
            in.close();
        }
        return buf.toByteArray();
    }

    static Charset charset(String contentType) {
        if (contentType != null) {
            for (String part : contentType.split(";")) {
                String p = part.trim();
                if (p.toLowerCase(Locale.ROOT).startsWith("charset=")) {
                    try { return Charset.forName(p.substring(8).replace("\"", "").trim()); } catch (Exception ignored) { }
                }
            }
        }
        return StandardCharsets.UTF_8;
    }
}
