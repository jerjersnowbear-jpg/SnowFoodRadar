package com.snowmastered.foodradar;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.Base64OutputStream;

import com.google.android.gms.common.moduleinstall.ModuleInstall;
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

/**
 * Shared screenshots and videos: copied into app cache under a random token,
 * read with on-device text recognition (ML Kit, no account or key), turned into
 * small cover images, or streamed to Gemini when the user has added a key.
 */
final class MediaWork {
    private static final long MAX_IMPORT = 300L * 1024 * 1024;
    private static TextRecognizer recognizer;

    private MediaWork() { }

    static File mediaDir(Context c) { File d = new File(c.getCacheDir(), "shared"); d.mkdirs(); return d; }
    static File thumbDir(Context c) { File d = new File(c.getFilesDir(), "thumbs"); d.mkdirs(); return d; }

    static File file(Context c, String token) {
        if (token == null || !token.matches("[a-f0-9-]{36}")) return null;
        File[] hits = mediaDir(c).listFiles((dir, name) -> name.startsWith(token + "."));
        return hits != null && hits.length > 0 ? hits[0] : null;
    }

    static String mimeOf(Context c, String token) {
        File f = file(c, token);
        if (f == null) return "";
        String n = f.getName().toLowerCase(Locale.ROOT);
        if (n.endsWith(".mp4") || n.endsWith(".m4v")) return "video/mp4";
        if (n.endsWith(".mov")) return "video/quicktime";
        if (n.endsWith(".webm")) return "video/webm";
        if (n.endsWith(".3gp")) return "video/3gpp";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".webp")) return "image/webp";
        if (n.endsWith(".heic")) return "image/heic";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".mp3")) return "audio/mpeg";
        if (n.endsWith(".m4a")) return "audio/mp4";
        return "application/octet-stream";
    }

    /** Copy a shared content:// file into our cache. Returns {token,mime,name,size} or null. */
    static JSONObject importUri(Context c, Uri uri, String typeHint) {
        if (uri == null) return null;
        String scheme = uri.getScheme();
        if (!ContentResolver.SCHEME_CONTENT.equals(scheme)) return null;
        try {
            ContentResolver cr = c.getContentResolver();
            String mime = cr.getType(uri);
            if (mime == null || mime.equals("*/*")) mime = typeHint == null ? "" : typeHint;
            String name = "shared";
            long size = -1;
            try (Cursor q = cr.query(uri, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
                if (q != null && q.moveToFirst()) {
                    int ni = q.getColumnIndex(OpenableColumns.DISPLAY_NAME), si = q.getColumnIndex(OpenableColumns.SIZE);
                    if (ni >= 0 && !q.isNull(ni)) name = q.getString(ni);
                    if (si >= 0 && !q.isNull(si)) size = q.getLong(si);
                }
            } catch (Exception ignored) { }
            if (!(mime.startsWith("image/") || mime.startsWith("video/") || mime.startsWith("audio/"))) return null;
            if (size > MAX_IMPORT) return null;
            String token = UUID.randomUUID().toString();
            File out = new File(mediaDir(c), token + "." + extension(mime, name));
            long copied = 0;
            try (InputStream in = cr.openInputStream(uri); OutputStream os = new FileOutputStream(out)) {
                if (in == null) return null;
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) != -1) {
                    copied += n;
                    if (copied > MAX_IMPORT) { os.close(); out.delete(); return null; }
                    os.write(buf, 0, n);
                }
            }
            JSONObject o = new JSONObject();
            o.put("token", token);
            o.put("mime", mime);
            o.put("name", name);
            o.put("size", copied);
            return o;
        } catch (Exception e) {
            return null;
        }
    }

    private static String extension(String mime, String name) {
        String n = name == null ? "" : name.toLowerCase(Locale.ROOT);
        int dot = n.lastIndexOf('.');
        if (dot > 0 && n.length() - dot <= 5 && n.substring(dot + 1).matches("[a-z0-9]{2,4}")) return n.substring(dot + 1);
        switch (mime) {
            case "video/mp4": return "mp4";
            case "video/quicktime": return "mov";
            case "video/webm": return "webm";
            case "image/png": return "png";
            case "image/webp": return "webp";
            case "image/heic": return "heic";
            case "audio/mpeg": return "mp3";
            case "audio/mp4": return "m4a";
            default: return mime.startsWith("video/") ? "mp4" : mime.startsWith("audio/") ? "m4a" : "jpg";
        }
    }

    static void release(Context c, String token) {
        File f = file(c, token);
        if (f != null) f.delete();
    }

    /** Remove abandoned shared files older than two days. */
    static void sweep(Context c) {
        File[] all = mediaDir(c).listFiles();
        if (all == null) return;
        long cutoff = System.currentTimeMillis() - TimeUnit.DAYS.toMillis(2);
        for (File f : all) if (f.lastModified() < cutoff) f.delete();
    }

    // ---------- text recognition ----------

    private static synchronized TextRecognizer ocr() {
        if (recognizer == null) recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        return recognizer;
    }

    static String ocrBitmap(Bitmap bmp) throws Exception {
        // On a sideloaded install, Google Play services fetches the text reader the first time it is
        // used and answers "waiting for the module to be downloaded" until it arrives. Wait for it.
        long until = System.currentTimeMillis() + 45_000;
        while (true) {
            try {
                Text t = Tasks.await(ocr().process(InputImage.fromBitmap(bmp, 0)), 20, TimeUnit.SECONDS);
                return t == null ? "" : t.getText();
            } catch (Exception e) {
                if (!moduleDownloading(e) || System.currentTimeMillis() > until) throw e;
                Thread.sleep(3000);
            }
        }
    }

    private static boolean moduleDownloading(Throwable e) {
        for (Throwable x = e; x != null; x = x.getCause()) {
            String m = String.valueOf(x.getMessage()).toLowerCase(Locale.US);
            if (m.contains("optional module") || m.contains("to be downloaded")) return true;
        }
        return false;
    }

    /** Ask for the text reader at startup so it is downloaded before the first share needs it. */
    static void warmUpOcr(Context c) {
        try {
            // The official way to request an on-demand Play services module right away.
            ModuleInstall.getClient(c.getApplicationContext())
                    .installModules(ModuleInstallRequest.newBuilder().addApi(ocr()).build());
        } catch (Throwable ignored) {
            // Older Play services: the first real read triggers the download instead.
        }
        new Thread(() -> {
            Bitmap b = null;
            try {
                b = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888);
                Tasks.await(ocr().process(InputImage.fromBitmap(b, 0)), 20, TimeUnit.SECONDS);
            } catch (Throwable ignored) {
                // Not ready yet; the first real read waits for it.
            } finally { if (b != null) b.recycle(); }
        }, "ocr-warmup").start();
    }

    static String ocrBytes(byte[] data) throws Exception {
        Bitmap b = decodeSampled(data, 2048);
        if (b == null) throw new IllegalArgumentException("Not an image");
        try { return ocrBitmap(b); } finally { b.recycle(); }
    }

    /** Read on-screen text from an image or from up to 20 adaptively spaced frames across a video. */
    static String ocrMedia(Context c, String token) throws Exception {
        File f = file(c, token);
        if (f == null) throw new IllegalArgumentException("Shared file is gone; share it again");
        String mime = mimeOf(c, token);
        if (mime.startsWith("image/")) {
            Bitmap b = decodeFileSampled(f, 2048);
            if (b == null) throw new IllegalArgumentException("Could not open the image");
            try { return ocrBitmap(b); } finally { b.recycle(); }
        }
        if (!mime.startsWith("video/")) throw new IllegalArgumentException("Audio has no on-screen text");
        Set<String> lines = new LinkedHashSet<>();
        long deadline = System.currentTimeMillis() + 60_000;
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(f.getAbsolutePath());
            String d = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            long durMs = d == null ? 0 : Long.parseLong(d);
            int samples = durMs <= 0 ? 1 : 20;
            // First eight cover the whole clip, then sample gaps rather than making
            // another expensive pass over the same keyframes.
            double[] anchors={.02,.16,.30,.44,.58,.72,.86,.98,.09,.23,.37,.51,.65,.79,.92,.05,.12,.35,.63,.95};
            int stale=0;
            for (int i = 0; i < samples && System.currentTimeMillis() < deadline; i++) {
                long atUs = durMs <= 0 ? 0 : (long) ((durMs * 1000L) * anchors[i]);
                Bitmap frame = Build.VERSION.SDK_INT >= 27
                        ? r.getScaledFrameAtTime(atUs, MediaMetadataRetriever.OPTION_CLOSEST, 1280, 1280)
                        : r.getFrameAtTime(atUs, MediaMetadataRetriever.OPTION_CLOSEST);
                if (frame == null) continue;
                int previous=lines.size();
                try {
                    for (String line : ocrBitmap(frame).split("\n")) {
                        String l = line.trim();
                        if (l.length() >= 2) lines.add(l);
                    }
                } finally { frame.recycle(); }
                stale=lines.size()==previous?stale+1:0;
                // Keep looking when text is missing. Stop only after an explicit
                // street-like clue and four frames with no new text.
                if(i>=11 && stale>=4 && lines.stream().anyMatch(l->l.matches("(?i).*\\b\\d{1,6}\\s+.*\\b(street|st|road|rd|avenue|ave|drive|dr)\\b.*")))break;
            }
        } finally {
            try { r.release(); } catch (Exception ignored) { }
        }
        StringBuilder sb = new StringBuilder();
        for (String l : lines) { if (sb.length() > 6000) break; sb.append(l).append('\n'); }
        return sb.toString().trim();
    }

    // ---------- images ----------

    static Bitmap decodeSampled(byte[] data, int maxDim) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(data, 0, data.length, o);
        if (o.outWidth <= 0) return null;
        o.inSampleSize = sample(o.outWidth, o.outHeight, maxDim);
        o.inJustDecodeBounds = false;
        return BitmapFactory.decodeByteArray(data, 0, data.length, o);
    }

    static Bitmap decodeFileSampled(File f, int maxDim) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(f.getAbsolutePath(), o);
        if (o.outWidth <= 0) return null;
        o.inSampleSize = sample(o.outWidth, o.outHeight, maxDim);
        o.inJustDecodeBounds = false;
        return BitmapFactory.decodeFile(f.getAbsolutePath(), o);
    }

    private static int sample(int w, int h, int maxDim) {
        int s = 1;
        while (Math.max(w, h) / (s * 2) >= maxDim) s *= 2;
        return s;
    }

    static String safeId(String id) {
        String s = id == null ? "" : id.replaceAll("[^A-Za-z0-9_-]", "");
        return s.isEmpty() ? "x" + System.nanoTime() : s.substring(0, Math.min(s.length(), 70));
    }

    /** Save a small JPEG cover and return the URL the page can show. */
    static String saveThumb(Context c, String id, Bitmap src) throws Exception {
        int w = src.getWidth(), h = src.getHeight();
        float scale = Math.min(1f, 480f / Math.max(w, h));
        Bitmap b = scale < 1f ? Bitmap.createScaledBitmap(src, Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), true) : src;
        String name = safeId(id) + ".jpg";
        File out = new File(thumbDir(c), name);
        try (FileOutputStream os = new FileOutputStream(out)) {
            b.compress(Bitmap.CompressFormat.JPEG, 82, os);
        } finally {
            if (b != src) b.recycle();
        }
        return AssetServer.ORIGIN + "/local/thumbs/" + name + "?v=" + (out.lastModified() / 1000);
    }

    static String saveThumbBytes(Context c, String id, byte[] data) throws Exception {
        Bitmap b = decodeSampled(data, 960);
        if (b == null) throw new IllegalArgumentException("Not an image");
        try { return saveThumb(c, id, b); } finally { b.recycle(); }
    }

    static String mediaThumb(Context c, String token) throws Exception {
        File f = file(c, token);
        if (f == null) throw new IllegalArgumentException("Shared file is gone");
        String mime = mimeOf(c, token);
        Bitmap b;
        if (mime.startsWith("image/")) {
            b = decodeFileSampled(f, 960);
        } else if (mime.startsWith("video/")) {
            MediaMetadataRetriever r = new MediaMetadataRetriever();
            try {
                r.setDataSource(f.getAbsolutePath());
                b = Build.VERSION.SDK_INT >= 27
                        ? r.getScaledFrameAtTime(1_000_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 720, 720)
                        : r.getFrameAtTime(1_000_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
            } finally {
                try { r.release(); } catch (Exception ignored) { }
            }
        } else {
            throw new IllegalArgumentException("No picture in audio");
        }
        if (b == null) throw new IllegalArgumentException("Could not read a frame");
        try { return saveThumb(c, "m" + token.replace("-", ""), b); } finally { b.recycle(); }
    }

    // ---------- Gemini upload ----------

    /**
     * POST prefix + base64(file) + suffix without holding the whole video in
     * memory. The page builds the JSON around a placeholder; we stream the file
     * into that slot.
     */
    static JSONObject upload(Context c, JSONObject req) {
        JSONObject out = new JSONObject();
        HttpURLConnection con = null;
        try {
            File f = file(c, req.getString("token"));
            if (f == null) throw new IllegalArgumentException("Shared file is gone; share it again");
            long max = req.optLong("maxBytes", 19L * 1024 * 1024);
            if (f.length() > max) {
                out.put("ok", false);
                out.put("status", 0);
                out.put("error", "too_large");
                return out;
            }
            URL u = new URL(req.getString("url"));
            if (!"https".equals(u.getProtocol())) throw new IllegalArgumentException("https only");
            byte[] prefix = req.getString("prefix").getBytes(StandardCharsets.UTF_8);
            byte[] suffix = req.getString("suffix").getBytes(StandardCharsets.UTF_8);
            long b64Len = 4L * ((f.length() + 2) / 3);
            con = (HttpURLConnection) u.openConnection();
            con.setRequestMethod("POST");
            con.setDoOutput(true);
            con.setConnectTimeout(15000);
            con.setReadTimeout(Math.max(30000, Math.min(req.optInt("timeoutMs", 180000), 300000)));
            JSONObject headers = req.optJSONObject("headers");
            if (headers != null) for (Iterator<String> it = headers.keys(); it.hasNext(); ) {
                String k = it.next();
                con.setRequestProperty(k, headers.getString(k));
            }
            con.setFixedLengthStreamingMode(prefix.length + b64Len + suffix.length);
            try (OutputStream os = con.getOutputStream()) {
                os.write(prefix);
                Base64OutputStream b64 = new Base64OutputStream(os, Base64.NO_WRAP | Base64.NO_CLOSE);
                try (InputStream in = new FileInputStream(f)) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) != -1) b64.write(buf, 0, n);
                }
                b64.close();
                os.write(suffix);
            }
            int code = con.getResponseCode();
            InputStream in = code >= 400 ? con.getErrorStream() : con.getInputStream();
            byte[] bytes = in == null ? new byte[0] : Net.readCapped(in, 4_000_000L);
            out.put("ok", code >= 200 && code < 300);
            out.put("status", code);
            out.put("body", new String(bytes, StandardCharsets.UTF_8));
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("status", 0);
                out.put("error", e.getClass().getSimpleName() + ": " + e.getMessage());
            } catch (Exception ignored) { }
        } finally {
            if (con != null) con.disconnect();
        }
        return out;
    }
}
