package com.snowmastered.foodradar;

import android.app.*;
import android.content.*;
import android.location.*;
import android.os.*;
import android.util.Log;
import org.json.*;

public class DriveRadarService extends Service implements LocationListener {
    static final String CHANNEL="drive_radar";
    static final int NOTIFICATION=7920;
    static volatile boolean running=false;
    static volatile long lastFix=0;
    static volatile long lastScanAt=0;
    static volatile int scannedPins=0, nearbyPins=0, coolingPins=0;
    static volatile float lastAccuracy=-1;
    static volatile String scanStatus="Radar stopped";
    private String cachedRaw;
    private JSONArray cachedPoints=new JSONArray();
    private static final long SCAN_INTERVAL_MS=4000, ALERT_INTERVAL_MS=15000;
    static final String STOP="com.snowmastered.foodradar.STOP_RADAR";
    private LocationManager lm;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Location latest;
    private final Runnable retry = () -> {
        if (running && latest != null) onLocationChanged(latest);
    };
    private void retryAfter(long delay) {
        handler.removeCallbacks(retry);
        handler.postDelayed(retry, Math.max(1L,delay));
    }
    private long lastScan=0;
    private long lastPing=0;
    @Override public IBinder onBind(Intent i){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        if(intent!=null&&STOP.equals(intent.getAction())){stopSelf();return START_NOT_STICKY;}
        if(!Alerts.canUse(this)||!Alerts.notifications(this)){scanStatus="Precise location or notifications unavailable";stopSelf();return START_NOT_STICKY;}
        try{
            NotificationManager nm=getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel(CHANNEL,"Driving food radar",NotificationManager.IMPORTANCE_LOW));
            PendingIntent open=PendingIntent.getActivity(this,7920,new Intent(this,MainActivity.class),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
            PendingIntent stop=PendingIntent.getService(this,7921,new Intent(this,DriveRadarService.class).setAction(STOP),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
            Notification n=new Notification.Builder(this,CHANNEL).setSmallIcon(R.drawable.ic_stat_radar).setContentTitle("Food Radar is watching nearby saved spots").setContentText("Location is checked on this phone while driving radar is active.").setContentIntent(open).setOngoing(true).addAction(new Notification.Action.Builder(null,"Stop radar",stop).build()).build();
            if(Build.VERSION.SDK_INT>=29)startForeground(NOTIFICATION,n,android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);else startForeground(NOTIFICATION,n);
            if(running)return START_STICKY;
            lm=getSystemService(LocationManager.class);
            int providers=0;
            for(String provider:new String[]{LocationManager.GPS_PROVIDER,LocationManager.NETWORK_PROVIDER}){
                try{if(lm.isProviderEnabled(provider)){lm.requestLocationUpdates(provider,5000,0f,this,Looper.getMainLooper());providers++;}}catch(Exception e){Log.w("FoodRadar","Provider unavailable",e);}
            }
            if(providers==0){scanStatus="No enabled location provider";stopSelf();return START_NOT_STICKY;}
            running=true;
            scanStatus="Waiting for GPS";
            for(String provider:new String[]{LocationManager.GPS_PROVIDER,LocationManager.NETWORK_PROVIDER}){
                try{Location fix=lm.getLastKnownLocation(provider);if(fix!=null)onLocationChanged(fix);}catch(Exception ignored){}
            }
        }catch(Exception e){Log.e("FoodRadar","Driving radar could not start",e);stopSelf();}
        return running?START_STICKY:START_NOT_STICKY;
    }
    @Override public void onLocationChanged(Location loc){
        long now=System.currentTimeMillis(), tick=SystemClock.elapsedRealtime();
        if(!running||!Alerts.canUse(this)||!Alerts.notifications(this)){scanStatus="Location or notification permission lost";stopSelf();return;}
        if(loc==null||Math.abs(now-loc.getTime())>30000||!loc.hasAccuracy()||loc.getAccuracy()>250){scanStatus="Waiting for fresh accurate GPS";return;}
        if(latest!=null && loc.getElapsedRealtimeNanos()<latest.getElapsedRealtimeNanos()) return;
        latest=new Location(loc);
        handler.removeCallbacks(retry);
        lastFix=loc.getTime();lastAccuracy=loc.getAccuracy();
        if(lastScan!=0&&tick-lastScan<SCAN_INTERVAL_MS){
            retryAfter(SCAN_INTERVAL_MS-(tick-lastScan));
            return;
        }
        lastScan=tick;lastScanAt=now;
        try{
            android.content.SharedPreferences prefs=Alerts.prefs(this);
            String raw=prefs.getString("places","[]");
            if(!raw.equals(cachedRaw)){cachedPoints=new JSONArray(raw);cachedRaw=raw;}
            JSONArray points=cachedPoints;
            int radius=prefs.getInt("radius",1600);
            JSONObject best=null;float nearest=Float.MAX_VALUE;
            int checked=0,inRange=0,cooling=0;
            float[] out=new float[1];
            for(int i=0;i<points.length();i++){
                JSONObject p=points.optJSONObject(i);if(p==null)continue;
                double lat=p.optDouble("lat",Double.NaN),lng=p.optDouble("lng",Double.NaN);
                if(!Double.isFinite(lat)||!Double.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)continue;
                checked++;
                Location.distanceBetween(loc.getLatitude(),loc.getLongitude(),lat,lng,out);
                if(out[0]>radius)continue;
                inRange++;
                if(!Alerts.eligible(this,p.optString("id"),now)){cooling++;continue;}
                if(out[0]<nearest){nearest=out[0];best=p;}
            }
            scannedPins=checked;nearbyPins=inRange;coolingPins=cooling;
            if(checked==0){scanStatus="No eligible mapped restaurants";return;}
            if(best==null){scanStatus=inRange==0?"No saved restaurants inside radius":"Nearby restaurants already alerted";return;}
            if(lastPing!=0&&tick-lastPing<ALERT_INTERVAL_MS){scanStatus="Nearby restaurant waiting for alert interval";retryAfter(ALERT_INTERVAL_MS-(tick-lastPing));return;}
            if(AlertReceiver.post(this,best.optString("id"),best.optString("name"),best.optString("emoji"),best.optString("dish"),best.optInt("videos",0),nearest)){
                lastPing=tick;scanStatus="Nearby alert posted to Android";
            }else scanStatus="Android notification blocked or restaurant cooling down";
        }catch(Exception e){scanStatus="Scan failed; retrying on next GPS fix";Log.w("FoodRadar","Nearby scan failed",e);}
    }
    @Override public void onProviderEnabled(String p){}
    @Override public void onProviderDisabled(String p){}
    @Override public void onStatusChanged(String p,int s,Bundle b){}
    @Override public void onDestroy(){handler.removeCallbacks(retry);latest=null;running=false;lastFix=0;lastAccuracy=-1;lastScanAt=0;scannedPins=0;nearbyPins=0;coolingPins=0;scanStatus="Radar stopped";if(lm!=null)try{lm.removeUpdates(this);}catch(Exception ignored){}stopForeground(STOP_FOREGROUND_REMOVE);super.onDestroy();}
}
