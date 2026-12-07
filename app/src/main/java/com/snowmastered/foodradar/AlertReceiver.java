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

/** Posts "you're near a place you saved" when Android reports entering an alert radius. */
public class AlertReceiver extends BroadcastReceiver {
    static final String ACTION = "com.snowmastered.foodradar.NEAR.";
    static final String EXTRA_PLACE = "snowfood.place";
    static final String CHANNEL = "nearby";
    private static final long COOLDOWN_MS = 8L * 60 * 60 * 1000;

    @Override
    public void onReceive(Context c, Intent intent) {
        if (!intent.getBooleanExtra(LocationManager.KEY_PROXIMITY_ENTERING, false)) return;
        String id = intent.getStringExtra(EXTRA_PLACE);
        if (id == null) return;
        SharedPreferences p = Alerts.prefs(c);
        long now = System.currentTimeMillis();
        if (now - p.getLong("last." + id, 0) < COOLDOWN_MS) return;
        p.edit().putLong("last." + id, now).apply();

        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Saved spots nearby", NotificationManager.IMPORTANCE_DEFAULT));

        String name = intent.getStringExtra("name");
        String emoji = intent.getStringExtra("emoji");
        String dish = intent.getStringExtra("dish");
        int videos = intent.getIntExtra("videos", 1);
        String title = (emoji == null || emoji.isEmpty() ? "🍽️" : emoji) + " " + (name == null ? "A saved spot" : name) + " is nearby";
        String body = dish != null && !dish.isEmpty()
                ? "You saved it for the " + dish + ". Want to swing by?"
                : "You saved this from " + videos + (videos == 1 ? " video" : " videos") + ". Want to swing by?";

        Intent open = new Intent(c, MainActivity.class).putExtra(EXTRA_PLACE, id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(c, id.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_radar)
                .setColor(0xff62dfb2)
                .setSubText("SnowFood Radar")
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(tap)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_RECOMMENDATION)
                .build();
        nm.notify(id.hashCode(), n);
    }
}
