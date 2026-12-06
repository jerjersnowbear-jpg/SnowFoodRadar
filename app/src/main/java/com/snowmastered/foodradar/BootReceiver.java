package com.snowmastered.foodradar;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Proximity alerts do not survive a reboot or app update; re-arm them. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent intent) {
        String a = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) Alerts.restore(c);
    }
}
