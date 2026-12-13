package com.snowmastered.foodradar;

import android.Manifest;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * "Nearby" alerts: Android's built-in proximity alerts for the saved restaurants
 * closest to you (up to 40). Android decides how often to check location in the
 * background, so alerts are best-effort and battery friendly rather than instant.
 */
final class Alerts {
    static final String PREFS = "alerts";
    static final int MAX = 100;
    static final long COOLDOWN_MS = 2L*60*60*1000;
    static boolean notifications(Context c) { android.app.NotificationManager nm=c.getSystemService(android.app.NotificationManager.class); return nm!=null&&nm.areNotificationsEnabled()&&(Build.VERSION.SDK_INT<33||c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)==PackageManager.PERMISSION_GRANTED); }
    static boolean eligible(Context c,String id,long now){return id!=null&&!id.isEmpty()&&now-prefs(c).getLong("last."+id,0)>=COOLDOWN_MS;}
    private Alerts() { }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    static boolean canUse(Context c) {
        return c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    static boolean background(Context c) {
        return Build.VERSION.SDK_INT < 29 || c.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    /** Replace all alerts with this list: [{id,name,emoji,dish,lat,lng}]. Empty list turns alerts off. */
    static synchronized int register(Context c, JSONArray places, int radiusM) {
        clear(c);
        SharedPreferences.Editor e = prefs(c).edit();
        e.putString("places", places.toString()).putInt("radius", Math.max(100,Math.min(radiusM,16000))).apply();
        if (places.length() == 0 || !canUse(c) || !background(c)) { e.putInt("count", 0).apply(); return 0; }
        LocationManager lm = (LocationManager) c.getSystemService(Context.LOCATION_SERVICE);
        int n = 0;
        for (int i = 0; i < places.length() && n < MAX; i++) {
            JSONObject p = places.optJSONObject(i);
            if (p == null) continue;
            double lat = p.optDouble("lat", Double.NaN), lng = p.optDouble("lng", Double.NaN);
            if (!Double.isFinite(lat) || !Double.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180) continue;
            try {
                lm.addProximityAlert(lat, lng, Math.max(100, Math.min(radiusM, 16000)), -1, pending(c, n, p));
                n++;
            } catch (RuntimeException se) {
                android.util.Log.w("FoodRadar","Passive geofence registration stopped",se);
                break;
            }
        }
        e.putInt("count", n).apply();
        return n;
    }

    static synchronized void clear(Context c) {
        int count = prefs(c).getInt("count", 0);
        if (count == 0) return;
        LocationManager lm = (LocationManager) c.getSystemService(Context.LOCATION_SERVICE);
        for (int i = 0; i < count; i++) {
            try { lm.removeProximityAlert(pending(c, i, null)); } catch (Exception ignored) { }
        }
        prefs(c).edit().putInt("count", 0).apply();
    }

    /** Re-arm after a reboot or app update. */
    static void restore(Context c) {
        try {
            String s = prefs(c).getString("places", "[]");
            register(c, new JSONArray(s), prefs(c).getInt("radius", 400));
        } catch (Exception ignored) { }
    }

    private static PendingIntent pending(Context c, int slot, JSONObject p) {
        Intent i = new Intent(c, AlertReceiver.class).setAction(AlertReceiver.ACTION + slot);
        if (p != null) {
            i.putExtra(AlertReceiver.EXTRA_PLACE, p.optString("id"));
            i.putExtra("name", p.optString("name"));
            i.putExtra("emoji", p.optString("emoji"));
            i.putExtra("dish", p.optString("dish"));
            i.putExtra("videos", p.optInt("videos", 1));
        }
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        // The location service adds KEY_PROXIMITY_ENTERING, so the intent must stay mutable.
        if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
        return PendingIntent.getBroadcast(c, 7000 + slot, i, flags);
    }

    static JSONObject status(Context c) {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", true);
            o.put("count", prefs(c).getInt("count", 0));
            o.put("fine", canUse(c));
            o.put("background", background(c));
            o.put("notifications", notifications(c));
            o.put("driving",DriveRadarService.running);
            o.put("lastFix",DriveRadarService.lastFix);
            o.put("lastScanAt",DriveRadarService.lastScanAt);
            o.put("scannedPins",DriveRadarService.scannedPins);
            o.put("nearbyPins",DriveRadarService.nearbyPins);
            o.put("coolingPins",DriveRadarService.coolingPins);
            o.put("lastAccuracy",DriveRadarService.lastAccuracy);
            o.put("scanStatus",DriveRadarService.scanStatus);
            o.put("lastDelivered",prefs(c).getLong("lastDelivered",0));
            o.put("lastDeliveredName",prefs(c).getString("lastDeliveredName",""));
            o.put("eligible",new JSONArray(prefs(c).getString("places","[]")).length());
            android.app.NotificationManager nm=c.getSystemService(android.app.NotificationManager.class);
            android.app.NotificationChannel channel=nm==null?null:nm.getNotificationChannel(AlertReceiver.CHANNEL);
            o.put("channel",channel==null||channel.getImportance()!=android.app.NotificationManager.IMPORTANCE_NONE);
        } catch (Exception ignored) { }
        return o;
    }
}
