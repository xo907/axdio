package com.xo.axdio.chat

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.spec.ECGenParameterSpec
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Where this phone keeps its private-message keys, per server and account.
 *
 * - The account identity has to be exportable (it goes into the recovery backup and to devices you link), so it
 *   can't live inside the Android Keystore itself: it's stored encrypted with an AES key that does, and that key
 *   never leaves the Keystore. The same goes for contacts' pinned keys.
 * - This device's own keys for secret chats are made inside the Keystore and can't be exported, not even by the
 *   app: the signing key always, the ECDH key on Android 12 and later (older Android can't do ECDH in the
 *   Keystore, so there it's an encrypted software key like the identity).
 * Signing out of an account calls [forget], which deletes all of it.
 */
class KeyVault(context: Context, server: String, private val username: String) {
    private val sp = context.getSharedPreferences("e2ee", Context.MODE_PRIVATE)
    private val acct = Crypto.hex(Crypto.sha256(Crypto.utf8(server.trimEnd('/') + "|" + username))).take(20)
    private val ks: KeyStore by lazy { KeyStore.getInstance(KS).apply { load(null) } }
    private val sigAlias = "axdio-dev-sig-$acct"
    private val encAlias = "axdio-dev-enc-$acct"

    /* ---- Sealing with the Keystore's AES key ---- */
    private fun wrapKey(): SecretKey {
        (ks.getKey(WRAP_ALIAS, null) as? SecretKey)?.let { return it }
        val g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KS)
        g.init(KeyGenParameterSpec.Builder(WRAP_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
        return g.generateKey()
    }
    private fun put(name: String, plain: String?) {
        val k = "$acct.$name"
        if (plain == null) { sp.edit().remove(k).apply(); return }
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, wrapKey()) }
        c.updateAAD(Crypto.utf8("axdio-vault-v1|$k"))
        val ct = c.doFinal(Crypto.utf8(plain))
        sp.edit().putString(k, B64.enc(c.iv) + "." + B64.enc(ct)).apply()
    }
    private fun get(name: String): String? {
        val k = "$acct.$name"
        val v = sp.getString(k, null) ?: return null
        return runCatching {
            val (iv, ct) = v.split('.', limit = 2)
            val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, wrapKey(), GCMParameterSpec(128, B64.dec(iv))) }
            c.updateAAD(Crypto.utf8("axdio-vault-v1|$k"))
            String(c.doFinal(B64.dec(ct)), Charsets.UTF_8)
        }.getOrNull()
    }

    /* ---- The account identity ---- */
    fun identity(): Identity? = get("id")?.let { runCatching { val j = Json.obj(it); Identity.import(j, j.str("rk") ?: "") }.getOrNull() }
    fun saveIdentity(id: Identity) = put("id", Json.stringify(id.export().apply { put("rk", id.rk) }))
    fun forgetIdentity() = put("id", null)

    /* ---- Contacts' pinned keys ---- */
    @Suppress("UNCHECKED_CAST")
    fun pins(): MutableMap<String, Map<String, Any?>> =
        (get("pins")?.let { runCatching { Json.obj(it) }.getOrNull() } ?: emptyMap()).mapValues { it.value as Map<String, Any?> }.toMutableMap()
    fun savePins(pins: Map<String, Map<String, Any?>>) = put("pins", Json.stringify(pins))

    /* ---- This device's keys for secret chats ---- */
    fun device(): DeviceKeys {
        loadDevice()?.let { return it }
        forgetDevice()
        val id = B64.enc(Crypto.rand(12))
        val sigPub = Crypto.rawPubB64(KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, KS).apply {
            initialize(KeyGenParameterSpec.Builder(sigAlias, KeyProperties.PURPOSE_SIGN)
                .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1")).setDigests(KeyProperties.DIGEST_SHA256).build())
        }.generateKeyPair().public)
        if (Build.VERSION.SDK_INT >= 31) {
            KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, KS).apply {
                initialize(KeyGenParameterSpec.Builder(encAlias, KeyProperties.PURPOSE_AGREE_KEY).setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1")).build())
            }.generateKeyPair()
        } else {
            put("devenc", Json.stringify(Crypto.jwk(Crypto.newKeyPair(), listOf("deriveBits"))))
        }
        sp.edit().putString("$acct.dev", Json.stringify(linkedMapOf("id" to id, "sig" to sigPub, "created" to System.currentTimeMillis()))).apply()
        return loadDevice() ?: throw IllegalStateException("This phone couldn't make keys for secret chats.")
    }
    private fun loadDevice(): DeviceKeys? = runCatching {
        val d = Json.obj(sp.getString("$acct.dev", null) ?: return null)
        val sigKey = ks.getKey(sigAlias, null) as? PrivateKey ?: return null
        val (encKey, encPub) = if (ks.containsAlias(encAlias)) (ks.getKey(encAlias, null) as PrivateKey) to Crypto.rawPubB64(ks.getCertificate(encAlias).publicKey)
            else Crypto.fromJwk(Json.obj(get("devenc") ?: return null)).let { it.private to Crypto.rawPubB64(it.public) }
        DeviceKeys(d.str("id")!!, encKey, encPub, sigKey, d.str("sig")!!)
    }.getOrNull()
    fun forgetDevice() {
        runCatching { ks.deleteEntry(sigAlias) }; runCatching { ks.deleteEntry(encAlias) }
        put("devenc", null)
        sp.edit().remove("$acct.dev").apply()
    }

    /** Signing out: this phone forgets the identity, the pins and its secret-chat keys (those chats end here). */
    fun forget() { forgetIdentity(); put("pins", null); forgetDevice() }

    companion object {
        private const val KS = "AndroidKeyStore"
        private const val WRAP_ALIAS = "axdio-e2ee-vault"
        /** What the other person sees as this device's name in a secret chat (the web says "Android phone (Chrome)"). */
        const val DEVICE_LABEL = "Android phone (Axdio app)"
    }
}
