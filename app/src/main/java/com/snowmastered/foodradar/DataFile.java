package com.snowmastered.foodradar;

import android.content.Context;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

/** The saved map, written atomically, with three rolling backups for recovery. */
final class DataFile {
    private static final long BACKUP_EVERY_MS = 30L * 60 * 1000;
    private DataFile() { }

    private static File dir(Context c) { File d = new File(c.getFilesDir(), "data"); d.mkdirs(); return d; }
    private static File main(Context c) { return new File(dir(c), "snowfood.json"); }
    private static File backup(Context c, int n) { return new File(dir(c), "snowfood.bak" + n + ".json"); }

    static synchronized String load(Context c) {
        File[] order = { main(c), backup(c, 1), backup(c, 2), backup(c, 3) };
        for (File f : order) {
            try {
                if (!f.isFile() || f.length() == 0) continue;
                String s = read(f);
                new org.json.JSONObject(s); // must parse; otherwise fall back to the next copy
                return s;
            } catch (Exception ignored) { }
        }
        return "";
    }

    static synchronized boolean save(Context c, String json) {
        try {
            File m = main(c);
            File b1 = backup(c, 1);
            if (m.isFile() && m.length() > 2 && (!b1.isFile() || System.currentTimeMillis() - b1.lastModified() > BACKUP_EVERY_MS)) {
                File b3 = backup(c, 3), b2 = backup(c, 2);
                if (b2.isFile()) { b3.delete(); b2.renameTo(b3); }
                if (b1.isFile()) b1.renameTo(b2);
                copy(m, b1);
            }
            File tmp = new File(dir(c), "snowfood.tmp");
            try (FileOutputStream os = new FileOutputStream(tmp)) {
                os.write(json.getBytes(StandardCharsets.UTF_8));
                os.getFD().sync();
            }
            if (!tmp.renameTo(m)) {
                m.delete();
                return tmp.renameTo(m);
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private static String read(File f) throws Exception {
        try (FileInputStream in = new FileInputStream(f)) {
            return new String(Net.readCapped(in, 200_000_000L), StandardCharsets.UTF_8);
        }
    }

    private static void copy(File from, File to) throws Exception {
        try (FileInputStream in = new FileInputStream(from); FileOutputStream os = new FileOutputStream(to)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) != -1) os.write(buf, 0, n);
        }
    }
}
