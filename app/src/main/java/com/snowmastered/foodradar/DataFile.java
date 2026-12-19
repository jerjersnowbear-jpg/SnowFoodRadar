package com.snowmastered.foodradar;

import android.content.Context;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

/** Atomic saved map plus three independently validated rolling backups. */
final class DataFile {
    private static final long BACKUP_EVERY_MS = 30L * 60 * 1000;
    private DataFile() { }

    private static File dir(Context c) { File d = new File(c.getFilesDir(), "data"); d.mkdirs(); return d; }
    private static File main(Context c) { return new File(dir(c), "snowfood.json"); }
    private static File backup(Context c, int n) { return new File(dir(c), "snowfood.bak" + n + ".json"); }

    private static boolean valid(String json) {
        try {
            org.json.JSONObject d = new org.json.JSONObject(json);
            return d.optJSONArray("places") != null && d.optJSONArray("sources") != null
                && (d.isNull("settings") || d.optJSONObject("settings") != null)
                && (d.isNull("lists") || d.optJSONArray("lists") != null);
        } catch (Exception e) { return false; }
    }

    static synchronized String load(Context c) {
        File primary = main(c);
        String current = readValid(primary);
        if (current != null) return current;
        for (int i = 1; i <= 3; i++) {
            String recovered = readValid(backup(c, i));
            if (recovered == null) continue;
            // Restore the validated snapshot atomically before exposing it to
            // the WebView. Leave all backups intact if the write fails.
            try {
                write(primary, recovered);
                android.util.Log.i("FoodRadar", "Recovered saved map from backup " + i);
            } catch (Exception e) {
                android.util.Log.e("FoodRadar", "Restored map in memory; primary repair failed", e);
            }
            return recovered;
        }
        return "";
    }

    static synchronized boolean save(Context c, String json) {
        if (!valid(json)) return false;
        try {
            File m = main(c), b1 = backup(c, 1);
            String old = readValid(m);
            // Never rotate a corrupt primary into the recovery copies.
            if (old != null && (!b1.isFile() || System.currentTimeMillis() - b1.lastModified() > BACKUP_EVERY_MS)) {
                String second = readValid(backup(c, 2));
                String first = readValid(b1);
                if (second != null) write(backup(c, 3), second);
                if (first != null) write(backup(c, 2), first);
                write(b1, old);
            }
            write(m, json);
            return true;
        } catch (Exception e) {
            android.util.Log.e("FoodRadar", "Saved map write failed", e);
            return false;
        }
    }

    private static String readValid(File f) {
        try (FileInputStream in = new AtomicFile(f).openRead()) {
            String s = new String(Net.readCapped(in, 200_000_000L), StandardCharsets.UTF_8);
            return valid(s) ? s : null;
        } catch (Exception e) { return null; }
    }

    private static void write(File f, String json) throws Exception {
        AtomicFile atomic = new AtomicFile(f);
        FileOutputStream os = null;
        try {
            os = atomic.startWrite();
            os.write(json.getBytes(StandardCharsets.UTF_8));
            os.getFD().sync();
            atomic.finishWrite(os);
        } catch (Exception e) {
            if (os != null) atomic.failWrite(os);
            throw e;
        }
    }
}
