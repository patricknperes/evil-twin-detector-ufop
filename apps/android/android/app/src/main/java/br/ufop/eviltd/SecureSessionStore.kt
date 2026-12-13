package br.ufop.eviltd

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Token storage uses hardware-backed AndroidKeyStore where the device supports it. */
class SecureSessionStore(private val context: Context) {
    private val alias = "br.ufop.eviltd.auth.v1"
    private val prefs = context.getSharedPreferences("etd_auth_private", Context.MODE_PRIVATE)
    private val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    private fun validKey(key: String, native: Boolean = false): Boolean = key.length in 4..128 &&
        (key.startsWith("sb-") || key.startsWith("etd:") || (native && key.startsWith("native:"))) &&
        key.all { it.isLetterOrDigit() || it in "_-:." }

    private fun secretKey(): SecretKey {
        val existing = keyStore.getKey(alias, null) as? SecretKey
        if (existing != null) return existing
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }
    @Synchronized fun set(key: String, value: String, native: Boolean = false) {
        require(validKey(key,native)) { "AUTH_STORAGE_KEY_INVALID" }
        require(value.length <= 65536) { "AUTH_STORAGE_VALUE_TOO_LARGE" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, secretKey())
        val iv = Base64.encodeToString(cipher.iv, Base64.NO_WRAP)
        val encrypted = Base64.encodeToString(cipher.doFinal(value.toByteArray(StandardCharsets.UTF_8)), Base64.NO_WRAP)
        check(prefs.edit().putString(key, "$iv.$encrypted").commit()) { "AUTH_STORAGE_UNAVAILABLE" }
    }
    @Synchronized fun get(key: String, native: Boolean = false): String? {
        require(validKey(key,native)) { "AUTH_STORAGE_KEY_INVALID" }
        val stored = prefs.getString(key, null) ?: return null
        val parts = stored.split('.', limit=2)
        require(parts.size == 2) { "AUTH_STORAGE_UNAVAILABLE" }
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, secretKey(),
            GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)))
        return String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8)
    }
    @Synchronized fun remove(key: String, native: Boolean = false) {
        require(validKey(key,native)) { "AUTH_STORAGE_KEY_INVALID" }
        check(prefs.edit().remove(key).commit()) { "AUTH_STORAGE_UNAVAILABLE" }
    }
    @Synchronized fun clear() {
        check(prefs.edit().clear().commit()) { "AUTH_STORAGE_UNAVAILABLE" }
    }
}
