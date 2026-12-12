package com.snowmastered.foodradar;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Log;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.Key;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Encrypts small secrets (the user's Gemini API key) with an AES-256-GCM key that
 * is created inside the Android Keystore and can never be read out of it.
 *
 * Stored form: "enc1:" + base64( ivLength(1 byte) | iv | ciphertext+tag ).
 */
final class SecretBox {
    static final String PREFIX = "enc1:";
    private static final String STORE = "AndroidKeyStore";
    private static final String ALIAS = "snowfood.secrets.v1";
    private static final String TRANSFORM = "AES/GCM/NoPadding";
    private static final int TAG_BITS = 128;

    private SecretBox() { }

    private static synchronized SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance(STORE);
        ks.load(null);
        Key existing = ks.getKey(ALIAS, null);
        if (existing instanceof SecretKey) return (SecretKey) existing;
        KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
        gen.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return gen.generateKey();
    }

    /** Encrypts plain text. Returns null if the Keystore cannot be used on this phone. */
    static String seal(String plain) {
        if (plain == null) return null;
        try {
            Cipher c = Cipher.getInstance(TRANSFORM);
            c.init(Cipher.ENCRYPT_MODE, key());
            byte[] iv = c.getIV();
            byte[] ct = c.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            ByteBuffer out = ByteBuffer.allocate(1 + iv.length + ct.length);
            out.put((byte) iv.length).put(iv).put(ct);
            return PREFIX + Base64.encodeToString(out.array(), Base64.NO_WRAP);
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "Keystore encrypt failed: " + e.getClass().getSimpleName());
            return null;
        }
    }

    /** Decrypts a value made by seal(). Returns null if it cannot be opened. */
    static String open(String stored) {
        if (stored == null || !stored.startsWith(PREFIX)) return null;
        try {
            byte[] all = Base64.decode(stored.substring(PREFIX.length()), Base64.NO_WRAP);
            if (all.length < 2) return null;
            int ivLen = all[0] & 0xFF;
            if (ivLen < 12 || ivLen > 16 || all.length <= 1 + ivLen) return null;
            Cipher c = Cipher.getInstance(TRANSFORM);
            c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(TAG_BITS, all, 1, ivLen));
            byte[] plain = c.doFinal(all, 1 + ivLen, all.length - 1 - ivLen);
            return new String(plain, StandardCharsets.UTF_8);
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "Keystore decrypt failed: " + e.getClass().getSimpleName());
            return null;
        }
    }
}
