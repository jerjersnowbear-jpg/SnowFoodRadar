package com.snowmastered.foodradar;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.HapticFeedbackConstants;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Everything the web interface can ask the phone to do. Each async method takes
 * a callback id; results return through window.__snowResolve(id, json).
 */
public class Bridge {
    static final ExecutorService IO = Executors.newFixedThreadPool(3);
    private static final ExecutorService HEAVY = Executors.newSingleThreadExecutor();
    private static final ExecutorService ALERT_IO = Executors.newSingleThreadExecutor();
    private static final int RC_SAVE = 41, RC_OPEN = 42, RC_PICK = 43, RC_VIEWER = 44;
    private static final int RC_LOC = 51, RC_ALERT_FINE = 52, RC_ALERT_BG = 53, RC_ALERT_NOTIF = 54;

    private final MainActivity act;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final SharedPreferences secrets;
    /** Opened secrets, so the Keystore is asked once per key per app run, not on every screen draw. */
    private final Map<String, String> secretCache = new HashMap<>();

    private int saveCb = -1, openCb = -1, pickCb = -1, viewerCb = -1;
    private String saveText;
    private final List<Integer> locCallbacks = new ArrayList<>();
    private String alertPlaces;
    private int alertRadius = 400, alertCb = -1;

    Bridge(MainActivity a) {
        act = a;
        secrets = a.getSharedPreferences("secrets", Context.MODE_PRIVATE);
        IO.execute(() -> MediaWork.sweep(a));
    }

    static String versionName(Context c) {
        try {
            PackageInfo p = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            return p.versionName;
        } catch (Exception e) {
            return "?";
        }
    }

    /** Encode a string as a JavaScript string literal. */
    static String jsString(String s) {
        return JSONObject.quote(s).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
    }

    private void resolve(int cb, JSONObject result) {
        final String js = "window.__snowResolve&&window.__snowResolve(" + cb + "," + jsString(result.toString()) + ")";
        main.post(() -> { if (!act.isDestroyed()) act.web.evaluateJavascript(js, null); });
    }

    private static JSONObject err(String msg) {
        JSONObject o = new JSONObject();
        try { o.put("ok", false).put("error", msg); } catch (Exception ignored) { }
        return o;
    }

    private static JSONObject ok() {
        JSONObject o = new JSONObject();
        try { o.put("ok", true); } catch (Exception ignored) { }
        return o;
    }

    // ---------- lifecycle & storage ----------

    @JavascriptInterface
    public void ready() { main.post(act::onPageReady); }

    @JavascriptInterface
    public String appInfo() {
        JSONObject o = new JSONObject();
        try {
            PackageInfo p = act.getPackageManager().getPackageInfo(act.getPackageName(), 0);
            o.put("version", p.versionName);
            o.put("versionCode", Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode);
            o.put("platform", "android");
            o.put("sdk", Build.VERSION.SDK_INT);
            o.put("device", Build.MANUFACTURER + " " + Build.MODEL);
        } catch (Exception ignored) { }
        return o.toString();
    }

    @JavascriptInterface
    public String loadData() { return DataFile.load(act); }

    @JavascriptInterface
    public boolean saveData(String json) { return json != null && DataFile.save(act, json); }

    // Secrets (the Gemini API key) are stored encrypted with a key held by the
    // Android Keystore (see SecretBox). Values saved by older versions as plain
    // text are encrypted the first time they are read.

    @JavascriptInterface
    public synchronized String getSecret(String key) {
        if (key == null) return "";
        String cached = secretCache.get(key);
        if (cached != null) return cached;
        String stored = secrets.getString("k." + key, "");
        String value;
        if (stored == null || stored.isEmpty()) {
            value = "";
        } else if (stored.startsWith(SecretBox.PREFIX)) {
            String opened = SecretBox.open(stored);
            value = opened == null ? "" : opened;
        } else {
            value = stored;
            String sealed = SecretBox.seal(stored);
            if (sealed != null) secrets.edit().putString("k." + key, sealed).apply();
        }
        secretCache.put(key, value);
        return value;
    }

    @JavascriptInterface
    public synchronized boolean setSecret(String key, String value) {
        if (key == null) return false;
        String v = value == null ? "" : value;
        if (v.isEmpty()) {
            secrets.edit().remove("k." + key).apply();
        } else {
            String sealed = SecretBox.seal(v);
            // If this phone's Keystore is unusable, keep the app working (app-private storage).
            secrets.edit().putString("k." + key, sealed != null ? sealed : v).apply();
        }
        secretCache.put(key, v);
        return true;
    }

    @JavascriptInterface
    public void exitApp() { main.post(act::finish); }

    // ---------- network ----------

    @JavascriptInterface
    public void http(String reqJson, int cb) {
        IO.execute(() -> {
            try { resolve(cb, Net.request(new JSONObject(reqJson))); } catch (Exception e) { resolve(cb, err(e.getMessage())); }
        });
    }

    // ---------- reading posts like a browser ----------

    @JavascriptInterface
    public void renderPage(String reqJson, int cb) {
        try {
            JSONObject r = new JSONObject(reqJson);
            String url = r.getString("url");
            int settle = Math.max(500, Math.min(r.optInt("settleMs", 3500), 15000));
            int timeout = Math.max(3000, Math.min(r.optInt("timeoutMs", 15000), 40000));
            main.post(() -> {
                if (act.isDestroyed()) { resolve(cb, err("closed")); return; }
                PageReader.read(act, url, settle, timeout, res -> resolve(cb, res));
            });
        } catch (Exception e) { resolve(cb, err(e.getMessage())); }
    }

    @JavascriptInterface
    public void openViewer(String reqJson, int cb) {
        main.post(() -> {
            try {
                JSONObject r = new JSONObject(reqJson);
                Intent i = new Intent(act, PostViewerActivity.class)
                        .putExtra(PostViewerActivity.EXTRA_URL, r.getString("url"))
                        .putExtra(PostViewerActivity.EXTRA_MODE, r.optString("mode", "capture"));
                viewerCb = cb;
                act.startActivityForResult(i, RC_VIEWER);
            } catch (Exception e) { viewerCb = -1; resolve(cb, err(e.getMessage())); }
        });
    }

    @JavascriptInterface
    public String signinStatus() {
        JSONObject o = new JSONObject();
        try {
            android.webkit.CookieManager cm = android.webkit.CookieManager.getInstance();
            String ig = cm.getCookie("https://www.instagram.com");
            String fb = cm.getCookie("https://www.facebook.com");
            o.put("instagram", ig != null && ig.contains("sessionid="));
            o.put("facebook", fb != null && fb.contains("c_user="));
        } catch (Exception ignored) { }
        return o.toString();
    }

    @JavascriptInterface
    public void clearSignins(int cb) {
        main.post(() -> {
            android.webkit.CookieManager cm = android.webkit.CookieManager.getInstance();
            cm.removeAllCookies(done -> { cm.flush(); resolve(cb, ok()); });
        });
    }

    // ---------- media ----------

    @JavascriptInterface
    public void ocrImage(String b64, int cb) {
        HEAVY.execute(() -> {
            try {
                String text = MediaWork.ocrBytes(Base64.decode(b64, Base64.DEFAULT));
                resolve(cb, ok().put("text", text));
            } catch (Throwable e) { resolve(cb, err("On-device text reading failed: " + e.getMessage())); }
        });
    }

    @JavascriptInterface
    public void ocrMedia(String token, int cb) {
        HEAVY.execute(() -> {
            try { resolve(cb, ok().put("text", MediaWork.ocrMedia(act, token))); }
            catch (Throwable e) { resolve(cb, err("Could not read the video: " + e.getMessage())); }
        });
    }

    @JavascriptInterface
    public boolean speechReady() { return SpeechWork.ready(act); }
    @JavascriptInterface
    public void prepareSpeech(int cb) {
        IO.execute(() -> {try{SpeechWork.prepare(act);resolve(cb,ok());}catch(Throwable e){resolve(cb,err("Offline speech model: "+e.getMessage()));}});
    }
    @JavascriptInterface
    public void removeSpeech(int cb) {
        HEAVY.execute(() -> {try{SpeechWork.remove(act);resolve(cb,ok());}catch(Throwable e){resolve(cb,err(e.getMessage()));}});
    }
    @JavascriptInterface
    public void transcribeMedia(String token,int cb) {
        HEAVY.execute(() -> {try{resolve(cb,ok().put("text",SpeechWork.transcribe(act,token)));}catch(Throwable e){resolve(cb,err("Offline voice reading failed: "+e.getMessage()));}});
    }

    @JavascriptInterface
    public void saveThumb(String id, String b64, int cb) {
        IO.execute(() -> {
            try { resolve(cb, ok().put("url", MediaWork.saveThumbBytes(act, id, Base64.decode(b64, Base64.DEFAULT)))); }
            catch (Throwable e) { resolve(cb, err(e.getMessage())); }
        });
    }

    @JavascriptInterface
    public void mediaThumb(String token, int cb) {
        IO.execute(() -> {
            try { resolve(cb, ok().put("url", MediaWork.mediaThumb(act, token))); }
            catch (Throwable e) { resolve(cb, err(e.getMessage())); }
        });
    }

    @JavascriptInterface
    public void uploadMedia(String reqJson, int cb) {
        HEAVY.execute(() -> {
            try { resolve(cb, MediaWork.upload(act, new JSONObject(reqJson))); } catch (Exception e) { resolve(cb, err(e.getMessage())); }
        });
    }

    @JavascriptInterface
    public void releaseMedia(String token) { IO.execute(() -> MediaWork.release(act, token)); }

    @JavascriptInterface
    public void pickMedia(int cb) {
        main.post(() -> {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"});
            i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            pickCb = cb;
            try { act.startActivityForResult(i, RC_PICK); } catch (ActivityNotFoundException e) { pickCb = -1; resolve(cb, err("No file picker on this phone")); }
        });
    }

    // ---------- files ----------

    @JavascriptInterface
    public void saveFile(String name, String mime, String text, int cb) {
        main.post(() -> {
            Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, name);
            saveCb = cb;
            saveText = text;
            try { act.startActivityForResult(i, RC_SAVE); } catch (ActivityNotFoundException e) { saveCb = -1; saveText = null; resolve(cb, err("No file app available")); }
        });
    }

    @JavascriptInterface
    public void openFile(String mime, int cb) {
        main.post(() -> {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            openCb = cb;
            try { act.startActivityForResult(i, RC_OPEN); } catch (ActivityNotFoundException e) { openCb = -1; resolve(cb, err("No file app available")); }
        });
    }

    void onActivityResult(int rc, int result, Intent data) {
        if (rc == RC_SAVE && saveCb >= 0) {
            final int cb = saveCb;
            final String text = saveText;
            saveCb = -1;
            saveText = null;
            if (result != Activity.RESULT_OK || data == null || data.getData() == null) { resolve(cb, err("cancelled")); return; }
            final Uri uri = data.getData();
            IO.execute(() -> {
                try (OutputStream os = act.getContentResolver().openOutputStream(uri, "wt")) {
                    if (os == null) throw new IllegalStateException("Could not open file");
                    os.write(text.getBytes(StandardCharsets.UTF_8));
                    resolve(cb, ok());
                } catch (Exception e) { resolve(cb, err("Could not write the file: " + e.getMessage())); }
            });
        } else if (rc == RC_OPEN && openCb >= 0) {
            final int cb = openCb;
            openCb = -1;
            if (result != Activity.RESULT_OK || data == null || data.getData() == null) { resolve(cb, err("cancelled")); return; }
            final Uri uri = data.getData();
            IO.execute(() -> {
                try (InputStream in = act.getContentResolver().openInputStream(uri)) {
                    if (in == null) throw new IllegalStateException("Could not open file");
                    String text = new String(Net.readCapped(in, 60_000_000L), StandardCharsets.UTF_8);
                    resolve(cb, ok().put("text", text).put("name", uri.getLastPathSegment()));
                } catch (Exception e) { resolve(cb, err("Could not read the file: " + e.getMessage())); }
            });
        } else if (rc == RC_VIEWER && viewerCb >= 0) {
            final int cb = viewerCb;
            viewerCb = -1;
            if (result != Activity.RESULT_OK) { resolve(cb, err("cancelled")); return; }
            try {
                JSONObject o = ok();
                String page = data == null ? null : data.getStringExtra(PostViewerActivity.EXTRA_RESULT);
                if (page != null) o.put("page", new JSONObject(page));
                resolve(cb, o);
            } catch (Exception e) { resolve(cb, err(e.getMessage())); }
        } else if (rc == RC_PICK && pickCb >= 0) {
            final int cb = pickCb;
            pickCb = -1;
            if (result != Activity.RESULT_OK || data == null) { resolve(cb, err("cancelled")); return; }
            final List<Uri> uris = new ArrayList<>();
            if (data.getClipData() != null) for (int i = 0; i < data.getClipData().getItemCount(); i++) uris.add(data.getClipData().getItemAt(i).getUri());
            else if (data.getData() != null) uris.add(data.getData());
            IO.execute(() -> {
                try {
                    JSONArray items = new JSONArray();
                    for (Uri u : uris) {
                        JSONObject m = MediaWork.importUri(act, u, null);
                        if (m != null) items.put(m);
                    }
                    resolve(cb, ok().put("items", items));
                } catch (Exception e) { resolve(cb, err(e.getMessage())); }
            });
        }
    }

    // ---------- outside apps ----------

    @JavascriptInterface
    public void openExternal(String url) {
        if (url == null) return;
        Uri u = Uri.parse(url);
        String s = u.getScheme() == null ? "" : u.getScheme();
        if (!(s.equals("https") || s.equals("http") || s.equals("geo") || s.equals("google.navigation") || s.equals("tel"))) return;
        main.post(() -> {
            try { act.startActivity(new Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
            catch (ActivityNotFoundException ignored) { }
        });
    }

    @JavascriptInterface
    public void shareText(String text, String subject) {
        main.post(() -> {
            Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
            if (subject != null && !subject.isEmpty()) i.putExtra(Intent.EXTRA_SUBJECT, subject);
            act.startActivity(Intent.createChooser(i, "Share"));
        });
    }

    @JavascriptInterface
    public void haptic(String kind) {
        main.post(() -> {
            int c = HapticFeedbackConstants.KEYBOARD_TAP;
            if ("success".equals(kind)) c = Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.LONG_PRESS;
            else if ("heavy".equals(kind)) c = HapticFeedbackConstants.LONG_PRESS;
            act.web.performHapticFeedback(c);
        });
    }

    // ---------- location ----------

    @JavascriptInterface
    public void getLocation(String optsJson, int cb) {
        boolean prompt = true;
        try { prompt = new JSONObject(optsJson).optBoolean("prompt", true); } catch (Exception ignored) { }
        final boolean ask = prompt;
        main.post(() -> {
            if (act.has(Manifest.permission.ACCESS_FINE_LOCATION) || act.has(Manifest.permission.ACCESS_COARSE_LOCATION)) {
                locate(cb);
            } else if (ask) {
                locCallbacks.add(cb);
                if (locCallbacks.size() == 1) act.requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, RC_LOC);
            } else {
                resolve(cb, err("permission"));
            }
        });
    }

    @SuppressWarnings({"MissingPermission", "deprecation"})
    private void locate(int cb) {
        LocationManager lm = (LocationManager) act.getSystemService(Context.LOCATION_SERVICE);
        Location best = null;
        try {
            for (String p : lm.getProviders(true)) {
                Location l = lm.getLastKnownLocation(p);
                if (l != null && (best == null || l.getTime() > best.getTime())) best = l;
            }
        } catch (SecurityException e) { resolve(cb, err("permission")); return; }
        if (usableFix(best)) { resolve(cb, loc(best)); return; }
        String provider = lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) ? LocationManager.NETWORK_PROVIDER
                : lm.isProviderEnabled(LocationManager.GPS_PROVIDER) ? LocationManager.GPS_PROVIDER : null;
        if (Build.VERSION.SDK_INT >= 31 && lm.isProviderEnabled(LocationManager.FUSED_PROVIDER)) provider = LocationManager.FUSED_PROVIDER;
        if (provider == null) { resolve(cb, err("Location is turned off")); return; }
        final Location fallback = usableFix(best)?best:null;
        final AtomicBoolean done = new AtomicBoolean(false);
        main.postDelayed(() -> { if (done.compareAndSet(false, true)) resolve(cb, usableFix(fallback) ? loc(fallback) : err("Could not get a recent accurate location fix")); }, 12000);
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                lm.getCurrentLocation(provider, null, act.getMainExecutor(), l -> {
                    if (done.compareAndSet(false, true)) resolve(cb, usableFix(l) ? loc(l) : usableFix(fallback) ? loc(fallback) : err("No recent accurate location"));
                });
            } else {
                lm.requestSingleUpdate(provider, new LocationListener() {
                    @Override public void onLocationChanged(Location l) { if (done.compareAndSet(false, true)) resolve(cb, usableFix(l)?loc(l):err("No recent accurate location")); }
                    @Override public void onStatusChanged(String p, int s, Bundle b) { }
                    @Override public void onProviderEnabled(String p) { }
                    @Override public void onProviderDisabled(String p) { }
                }, Looper.getMainLooper());
            }
        } catch (SecurityException e) {
            if (done.compareAndSet(false, true)) resolve(cb, err("permission"));
        }
    }

    private static boolean usableFix(Location l) {
        return l!=null && l.hasAccuracy() && l.getAccuracy()<=1000 && Math.abs(System.currentTimeMillis()-l.getTime())<=30000;
    }

    private static JSONObject loc(Location l) {
        JSONObject o = ok();
        try { o.put("lat", l.getLatitude()).put("lng", l.getLongitude()).put("accuracy", l.getAccuracy()).put("time", l.getTime()); } catch (Exception ignored) { }
        return o;
    }

    // ---------- nearby alerts ----------

    @JavascriptInterface
    public void setAlerts(String placesJson, int radiusM, int cb) {
        main.post(() -> {
            if(alertCb>=0){resolve(cb,err("Alert permission setup already in progress"));return;}
            alertPlaces = placesJson;
            alertRadius = radiusM;
            alertCb = cb;
            continueAlerts(0);
        });
    }

    @JavascriptInterface
    public void driveRadar(boolean on,int cb){main.post(()->{try{Intent i=new Intent(act,DriveRadarService.class);if(on){if(!Alerts.canUse(act)||!Alerts.notifications(act)){resolve(cb,err("Allow precise location and notifications first"));return;}act.startForegroundService(i);}else act.stopService(i);JSONObject r=new JSONObject();r.put("ok",true);resolve(cb,r);}catch(Exception e){resolve(cb,err(e.getMessage()));}});}
    @JavascriptInterface
    public void alertSettings(){main.post(()->{try{act.startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,android.net.Uri.parse("package:"+act.getPackageName())));}catch(Exception ignored){}});}
    @JavascriptInterface
    public void alertsStatus(int cb) { resolve(cb, Alerts.status(act)); }

    /** Walk the permission steps (precise location, all-the-time location, notifications), then arm the alerts. */
    private void continueAlerts(int step) {
        boolean off = alertPlaces == null || alertPlaces.equals("[]");
        if (!off && step <= 0 && !act.has(Manifest.permission.ACCESS_FINE_LOCATION)) {
            act.requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, RC_ALERT_FINE);
            return;
        }
        if (!off && step <= 1 && Build.VERSION.SDK_INT >= 29 && act.has(Manifest.permission.ACCESS_FINE_LOCATION) && !act.has(Manifest.permission.ACCESS_BACKGROUND_LOCATION)) {
            act.requestPermissions(new String[]{Manifest.permission.ACCESS_BACKGROUND_LOCATION}, RC_ALERT_BG);
            return;
        }
        if (!off && step <= 2 && Build.VERSION.SDK_INT >= 33 && !act.has(Manifest.permission.POST_NOTIFICATIONS)) {
            act.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, RC_ALERT_NOTIF);
            return;
        }
        final String places = alertPlaces;
        final int radius = alertRadius, cb = alertCb;
        alertPlaces = null;
        alertCb = -1;
        ALERT_IO.execute(() -> {
            try {
                int n = Alerts.register(act, new JSONArray(places == null ? "[]" : places), radius);
                JSONObject s = Alerts.status(act);
                s.put("registered", n);
                resolve(cb, s);
            } catch (Exception e) { resolve(cb, err(e.getMessage())); }
        });
    }

    void onPermissionsResult(int rc, String[] perms, int[] results) {
        if (rc == RC_LOC) {
            boolean granted = false;
            for (int r : results) granted |= r == PackageManager.PERMISSION_GRANTED;
            List<Integer> cbs = new ArrayList<>(locCallbacks);
            locCallbacks.clear();
            for (int cb : cbs) { if (granted) locate(cb); else resolve(cb, err("permission")); }
        } else if (rc == RC_ALERT_FINE) {
            if (!act.has(Manifest.permission.ACCESS_FINE_LOCATION)) {
                int cb = alertCb;
                alertPlaces = null;
                alertCb = -1;
                resolve(cb, err("Nearby alerts need precise location"));
            } else continueAlerts(1);
        } else if (rc == RC_ALERT_BG) {
            continueAlerts(2);
        } else if (rc == RC_ALERT_NOTIF) {
            continueAlerts(3);
        }
    }
}
