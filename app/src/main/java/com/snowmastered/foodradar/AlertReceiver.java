package com.snowmastered.foodradar;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.car.app.notification.CarAppExtender;
import androidx.car.app.notification.CarNotificationManager;
import androidx.car.app.notification.CarPendingIntent;

/** Posts "you're near a place you saved" when Android reports entering an alert radius. */
public class AlertReceiver extends BroadcastReceiver {
    static final String ACTION = "com.snowmastered.foodradar.NEAR.";
    static final String EXTRA_PLACE = "snowfood.place";
    static final String CHANNEL = "nearby";
    // Only one car pop-up per three minutes; subsequent alerts remain in the car notification center.
    private static final long CAR_POPUP_INTERVAL_MS = 180_000L;
    private static final java.util.concurrent.ExecutorService WORK = java.util.concurrent.Executors.newSingleThreadExecutor();

    @Override
    public void onReceive(Context c, Intent intent) {
        if (Alerts.MOVE.equals(intent.getAction())) {
            android.location.Location fix = intent.getParcelableExtra(LocationManager.KEY_LOCATION_CHANGED);
            PendingResult pending = goAsync();
            WORK.execute(() -> {
                try { Alerts.refresh(c,fix); } finally { pending.finish(); }
            });
            return;
        }
        if (!intent.getBooleanExtra(LocationManager.KEY_PROXIMITY_ENTERING, false)) return;
        String id = intent.getStringExtra(EXTRA_PLACE);
        if (id == null) return;
        // Ignore delayed broadcasts from geofences which have since been removed.
        try {
            org.json.JSONArray points=new org.json.JSONArray(Alerts.prefs(c).getString("places","[]"));
            for(int i=0;i<points.length();i++){
                org.json.JSONObject p=points.optJSONObject(i);
                if(p!=null&&id.equals(p.optString("id"))){post(c,id,p.optString("name"),p.optString("emoji"),p.optString("dish"),p.optInt("videos",0),-1);break;}
            }
        } catch(Exception e){android.util.Log.w("FoodRadar","Invalid saved alert list",e);}
    }
    static synchronized boolean post(Context c,String id,String name,String emoji,String dish,int videos,float distance) {
        long now=System.currentTimeMillis();
        if(!Alerts.eligible(c,id,now)||!Alerts.notifications(c))return false;
        NotificationManager nm=c.getSystemService(NotificationManager.class);
        if(nm==null)return false;
        nm.createNotificationChannel(new NotificationChannel(CHANNEL,"Saved spots nearby",NotificationManager.IMPORTANCE_DEFAULT));
        if(nm.getNotificationChannel(CHANNEL).getImportance()==NotificationManager.IMPORTANCE_NONE)return false;
        String title = (emoji == null || emoji.isEmpty() ? "🍽️" : emoji) + " " + (name == null ? "A saved spot" : name) + " is nearby";
        String body = dish != null && !dish.isEmpty()
                ? "You saved it for the " + dish + ". Want to swing by?"
                : "A restaurant on your saved food map. Want to swing by?";
        if(distance>=0)body=String.format(java.util.Locale.US,"%.1f mi away (straight line). ",distance/1609.344)+body;

        Intent open = new Intent(c, MainActivity.class).putExtra(EXTRA_PLACE, id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(c, id.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder phone = new NotificationCompat.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_radar)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setContentIntent(tap)
                .setAutoCancel(true)
                .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION);
        try {
            // Keep the existing phone alert independent of Android Auto. The same notification
            // gets a native car extension, not a fabricated text message or navigation turn.
            boolean carPopup = distance >= 0 && now - Alerts.prefs(c).getLong("lastCarPopup", 0) >= CAR_POPUP_INTERVAL_MS;
            boolean extended = false;
            try {
                Intent carIntent = new Intent(Intent.ACTION_VIEW, null, c, CraveCarAppService.class)
                        .putExtra(EXTRA_PLACE, id);
                PendingIntent carTap = CarPendingIntent.getCarApp(c, id.hashCode(), carIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT);
                String carName = name == null || name.trim().isEmpty() ? "Saved restaurant" : name;
                String detail = distance >= 0
                        ? String.format(java.util.Locale.US, "%.1f mi away (straight line)", distance / 1609.344)
                        : "On your saved food map";
                Notification car = new NotificationCompat.Builder(c, CHANNEL)
                        .setSmallIcon(R.drawable.ic_stat_radar)
                        .setContentTitle(title)
                        .setContentText(body)
                        .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                        .setContentIntent(tap)
                        .setAutoCancel(true)
                        .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
                        .extend(new CarAppExtender.Builder()
                                .setContentTitle(carName + " nearby")
                                .setContentText(detail)
                                .setSmallIcon(R.drawable.ic_stat_radar)
                                .setContentIntent(carTap)
                                .setImportance(carPopup ? NotificationManager.IMPORTANCE_HIGH
                                        : NotificationManager.IMPORTANCE_DEFAULT)
                                .build())
                        .build();
                CarNotificationManager.from(c).notify(id.hashCode(), car);
                extended = true;
            } catch (RuntimeException carUnavailable) {
                android.util.Log.w("FoodRadar", "Car notification unavailable; delivering phone alert", carUnavailable);
                nm.notify(id.hashCode(), phone.build());
            }
            if (extended && carPopup) Alerts.prefs(c).edit().putLong("lastCarPopup", now).apply();
            org.json.JSONArray old = new org.json.JSONArray(Alerts.prefs(c).getString("history","[]"));
            org.json.JSONArray history = new org.json.JSONArray();
            history.put(new org.json.JSONObject().put("name",name).put("time",now)
                .put("mode",distance>=0?"Driving":"Passive"));
            for(int i=0;i<Math.min(9,old.length());i++) history.put(old.get(i));
            Alerts.prefs(c).edit().putString("history",history.toString()).putLong("last."+id,now).putLong("lastDelivered",now).putString("lastDeliveredName",name==null?"":name).apply();return true;}catch(Exception e){return false;}
    }
}

