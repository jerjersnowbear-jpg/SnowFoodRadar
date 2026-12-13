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
    static final String STOP="com.snowmastered.foodradar.STOP_RADAR";
    private LocationManager lm;
    private long lastScan=0;
    private long lastPing=0;
    @Override public IBinder onBind(Intent i){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        if(intent!=null&&STOP.equals(intent.getAction())){stopSelf();return START_NOT_STICKY;}
        if(!Alerts.canUse(this)||!Alerts.notifications(this)){stopSelf();return START_NOT_STICKY;}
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
                try{if(lm.isProviderEnabled(provider)){lm.requestLocationUpdates(provider,5000,25,this,Looper.getMainLooper());providers++;}}catch(Exception e){Log.w("FoodRadar","Provider unavailable",e);}
            }
            if(providers==0){stopSelf();return START_NOT_STICKY;}
            running=true;
            for(String provider:new String[]{LocationManager.GPS_PROVIDER,LocationManager.NETWORK_PROVIDER}){
                try{Location fix=lm.getLastKnownLocation(provider);if(fix!=null)onLocationChanged(fix);}catch(Exception ignored){}
            }
        }catch(Exception e){Log.e("FoodRadar","Driving radar could not start",e);stopSelf();}
        return running?START_STICKY:START_NOT_STICKY;
    }
    @Override public void onLocationChanged(Location loc){
        long now=System.currentTimeMillis();
        if(!running||!Alerts.canUse(this)||!Alerts.notifications(this)){stopSelf();return;}
        if(loc==null||Math.abs(now-loc.getTime())>30000||!loc.hasAccuracy()||loc.getAccuracy()>250)return;
        lastFix=now;
        if(now-lastScan<4000)return;lastScan=now;
        if(now-lastPing<45000)return;
        try{
            JSONArray points=new JSONArray(Alerts.prefs(this).getString("places","[]"));
            int radius=Alerts.prefs(this).getInt("radius",1600);
            JSONObject best=null;float nearest=Float.MAX_VALUE;
            for(int i=0;i<points.length();i++){
                JSONObject p=points.optJSONObject(i);if(p==null)continue;
                double lat=p.optDouble("lat",Double.NaN),lng=p.optDouble("lng",Double.NaN);
                if(!Double.isFinite(lat)||!Double.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)continue;
                float[] out=new float[1];Location.distanceBetween(loc.getLatitude(),loc.getLongitude(),lat,lng,out);
                if(out[0]<=radius&&out[0]<nearest&&Alerts.eligible(this,p.optString("id"),now)){nearest=out[0];best=p;}
            }
            if(best!=null&&AlertReceiver.post(this,best.optString("id"),best.optString("name"),best.optString("emoji"),best.optString("dish"),best.optInt("videos",0),nearest))lastPing=now;
        }catch(Exception e){Log.w("FoodRadar","Nearby scan failed",e);}
    }
    @Override public void onProviderEnabled(String p){}
    @Override public void onProviderDisabled(String p){}
    @Override public void onStatusChanged(String p,int s,Bundle b){}
    @Override public void onDestroy(){running=false;lastFix=0;if(lm!=null)try{lm.removeUpdates(this);}catch(Exception ignored){}stopForeground(STOP_FOREGROUND_REMOVE);super.onDestroy();}
}
