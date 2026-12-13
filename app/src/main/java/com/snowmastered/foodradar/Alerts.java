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
 * closest to you (up to 100). Android decides how often to check location in the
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
        if (places.length()==0) {
            prefs(c).edit().clear().apply();
            c.stopService(new Intent(c, DriveRadarService.class));
            return 0;
        }
        SharedPreferences.Editor e = prefs(c).edit();
        e.putString("places", places.toString()).putInt("radius", Math.max(100,Math.min(radiusM,16000))).apply();
        if (places.length() == 0 || !canUse(c) || !background(c)) { e.putInt("count", 0).apply(); return 0; }
        LocationManager lm = (LocationManager) c.getSystemService(Context.LOCATION_SERVICE);
        if (places.length()>MAX) {
            try {
                lm.requestLocationUpdates(LocationManager.PASSIVE_PROVIDER, 60000L, 500f, movement(c));
            } catch (RuntimeException ex) {
                android.util.Log.w("FoodRadar","Passive refresh unavailable",ex);
            }
        }
        return arm(c, lm, places, radiusM);
    }

    private static int arm(Context c, LocationManager lm, JSONArray places, int radiusM) {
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
        prefs(c).edit().putInt("count", n).putString("zones",zoneKey(places)).apply();
        return n;
    }

    static synchronized void clear(Context c) {
        try { c.getSystemService(LocationManager.class).removeUpdates(movement(c)); }
        catch (RuntimeException ignored) { }
        removeZones(c);
    }

    private static void removeZones(Context c) {
        int count = prefs(c).getInt("count", 0);
        if (count == 0) return;
        LocationManager lm = (LocationManager) c.getSystemService(Context.LOCATION_SERVICE);
        for (int i = 0; i < count; i++) {
            try { lm.removeProximityAlert(pending(c, i, null)); } catch (Exception ignored) { }
        }
        prefs(c).edit().putInt("count", 0).apply();
    }

    static final String MOVE = "com.snowmastered.foodradar.REFRESH_ZONES";
    private static PendingIntent movement(Context c) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
        return PendingIntent.getBroadcast(c, 8100, new Intent(c, AlertReceiver.class).setAction(MOVE), flags);
    }

    // Use fixes already produced by other apps. Never persist the phone's position.
    static synchronized void refresh(Context c, android.location.Location fix) {
        if (fix==null || !canUse(c) || !background(c) || !fix.hasAccuracy() ||
            fix.getAccuracy()>250 || Math.abs(System.currentTimeMillis()-fix.getTime())>30000) return;
        try {
            SharedPreferences data = prefs(c);
            JSONArray all = new JSONArray(data.getString("places","[]"));
            if (all.length()<=MAX) return;
            java.util.List<JSONObject> ranked = new java.util.ArrayList<>();
            java.util.Map<JSONObject,Float> distances = new java.util.IdentityHashMap<>();
            float[] out = new float[1];
            for (int i=0;i<all.length();i++) {
                JSONObject point = all.optJSONObject(i);
                if (point==null) continue;
                double lat=point.optDouble("lat"), lng=point.optDouble("lng");
                if (!(Math.abs(lat)<=90 && Math.abs(lng)<=180)) continue;
                android.location.Location.distanceBetween(fix.getLatitude(),fix.getLongitude(),lat,lng,out);
                distances.put(point,out[0]);
                ranked.add(point);
            }
            ranked.sort(java.util.Comparator.comparingDouble(p -> distances.get(p)));
            JSONArray nearest = new JSONArray();
            for (int i=0;i<Math.min(MAX,ranked.size());i++) nearest.put(ranked.get(i));
            if (nearest.length()==0) return;
            String key=zoneKey(nearest);
            if (data.getInt("count",0)==nearest.length() && key.equals(data.getString("zones",""))) return;
            removeZones(c);
            arm(c,c.getSystemService(LocationManager.class),nearest,data.getInt("radius",1600));
        } catch(Exception ex) { android.util.Log.w("FoodRadar","Zone refresh failed",ex); }
    }

    private static String zoneKey(JSONArray places) {
        java.util.List<String> ids=new java.util.ArrayList<>();
        for(int i=0;i<Math.min(MAX,places.length());i++){
            JSONObject p=places.optJSONObject(i);
            if(p!=null) ids.add(p.optString("id"));
        }
        java.util.Collections.sort(ids);
        return new JSONArray(ids).toString();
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
            o.put("history",new JSONArray(prefs(c).getString("history","[]")));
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
