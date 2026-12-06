package com.xo.axdio.chat

import java.math.BigInteger
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.PublicKey
import java.security.SecureRandom
import java.security.Signature
import java.security.interfaces.ECPrivateKey
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPrivateKeySpec
import java.security.spec.ECPublicKeySpec
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/*
 * End-to-end encrypted private messages, the same protocol as the web player (web/app/social.js and chatmedia.js;
 * SECURITY.md describes it): P-256 ECDH and ECDSA, HKDF-SHA-256, AES-256-GCM. Everything here works on bytes and
 * maps and never talks to the server, so it can be checked against the web code (see the tests). Nothing in here
 * logs, and nothing sends keys or plaintext anywhere: callers post only what these functions return.
 */

/** Base64url without padding, like b64u()/unb64u() in social.js. */
object B64 {
    private val enc = Base64.getUrlEncoder().withoutPadding()
    private val dec = Base64.getUrlDecoder()
    fun enc(b: ByteArray): String = enc.encodeToString(b)
    fun dec(s: String): ByteArray = dec.decode(s.replace('+', '-').replace('/', '_').trimEnd('='))
}

/** An AES-GCM box as the protocol stores it: { iv, ct }, both base64url (the 16-byte tag is at the end of ct). */
data class Box(val iv: String, val ct: String) {
    fun toMap(): LinkedHashMap<String, Any?> = linkedMapOf("iv" to iv, "ct" to ct)
    companion object {
        fun of(m: Map<String, Any?>?): Box = Box(m?.str("iv") ?: throw CryptoError("bad box"), m.str("ct") ?: throw CryptoError("bad box"))
    }
}

class CryptoError(msg: String) : Exception(msg)

object Crypto {
    private val rng = SecureRandom()
    fun rand(n: Int): ByteArray = ByteArray(n).also { rng.nextBytes(it) }
    fun utf8(s: String): ByteArray = s.toByteArray(Charsets.UTF_8)
    fun sha256(b: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(b)
    fun sha512(b: ByteArray): ByteArray = MessageDigest.getInstance("SHA-512").digest(b)
    fun hex(b: ByteArray): String = b.joinToString("") { "%02x".format(it.toInt() and 0xff) }

    private fun hmac(key: ByteArray, data: ByteArray): ByteArray =
        // HMAC treats a short key as zero-padded, so an empty salt is the same as HashLen zero bytes (RFC 5869).
        Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(if (key.isEmpty()) ByteArray(32) else key, "HmacSHA256")) }.doFinal(data)

    /** HKDF-SHA-256 to a 256-bit AES key, as WebCrypto's deriveKey({name:'HKDF'}) → AES-GCM 256. */
    fun hkdf(secret: ByteArray, salt: ByteArray, info: String, len: Int = 32): ByteArray {
        val prk = hmac(salt, secret)
        val out = java.io.ByteArrayOutputStream()
        var t = ByteArray(0)
        var n = 1
        while (out.size() < len) {
            t = hmac(prk, t + utf8(info) + byteArrayOf(n.toByte()))
            out.write(t)
            n++
        }
        return out.toByteArray().copyOf(len)
    }

    fun aesEncrypt(key: ByteArray, iv: ByteArray, plain: ByteArray, aad: ByteArray): ByteArray =
        Cipher.getInstance("AES/GCM/NoPadding").run { init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, iv)); updateAAD(aad); doFinal(plain) }

    fun aesDecrypt(key: ByteArray, iv: ByteArray, ct: ByteArray, aad: ByteArray): ByteArray = try {
        Cipher.getInstance("AES/GCM/NoPadding").run { init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, iv)); updateAAD(aad); doFinal(ct) }
    } catch (e: Exception) { throw CryptoError("decrypt") }

    /** seal() in social.js: a fresh 12-byte IV, the AAD as UTF-8. */
    fun seal(key: ByteArray, plain: ByteArray, aad: String): Box {
        val iv = rand(12)
        return Box(B64.enc(iv), B64.enc(aesEncrypt(key, iv, plain, utf8(aad))))
    }
    fun seal(key: ByteArray, plain: String, aad: String): Box = seal(key, utf8(plain), aad)
    fun unseal(key: ByteArray, box: Box, aad: String): ByteArray =
        aesDecrypt(key, runCatching { B64.dec(box.iv) }.getOrElse { throw CryptoError("decrypt") }, runCatching { B64.dec(box.ct) }.getOrElse { throw CryptoError("decrypt") }, utf8(aad))

    /* ---- P-256 keys ---- */
    val P256: ECParameterSpec by lazy {
        AlgorithmParameters.getInstance("EC").apply { init(ECGenParameterSpec("secp256r1")) }.getParameterSpec(ECParameterSpec::class.java)
    }
    fun newKeyPair(): KeyPair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1"), rng) }.generateKeyPair()

    private fun fixed32(n: BigInteger): ByteArray {
        val b = n.toByteArray()
        return when {
            b.size == 32 -> b
            b.size > 32 -> b.copyOfRange(b.size - 32, b.size)   // a leading sign byte
            else -> ByteArray(32 - b.size) + b
        }
    }
    /** The 65-byte uncompressed point, as WebCrypto's exportKey('raw'). */
    fun rawPub(pub: PublicKey): ByteArray {
        val w = (pub as? ECPublicKey ?: throw CryptoError("not an EC key")).w
        return byteArrayOf(4) + fixed32(w.affineX) + fixed32(w.affineY)
    }
    fun rawPubB64(pub: PublicKey): String = B64.enc(rawPub(pub))

    fun pubFromRaw(raw: ByteArray): PublicKey {
        if (raw.size != 65 || raw[0] != 4.toByte()) throw CryptoError("bad key")
        val pt = ECPoint(BigInteger(1, raw.copyOfRange(1, 33)), BigInteger(1, raw.copyOfRange(33, 65)))
        return try { KeyFactory.getInstance("EC").generatePublic(ECPublicKeySpec(pt, P256)) } catch (e: Exception) { throw CryptoError("bad key") }
    }
    private val pubCache = object : LinkedHashMap<String, PublicKey>(64, .75f, true) {
        override fun removeEldestEntry(e: MutableMap.MutableEntry<String, PublicKey>?) = size > 256
    }
    fun pub(b64: String): PublicKey = synchronized(pubCache) { pubCache.getOrPut(b64) { pubFromRaw(runCatching { B64.dec(b64) }.getOrElse { throw CryptoError("bad key") }) } }

    /** 32 bytes of ECDH shared secret (the x coordinate), as deriveBits(…, 256). Works with Android Keystore keys too. */
    fun ecdhBits(priv: PrivateKey, peerRawB64: String): ByteArray {
        val ka = if (priv is ECPrivateKey) KeyAgreement.getInstance("ECDH") else KeyAgreement.getInstance("ECDH", "AndroidKeyStore")
        ka.init(priv)
        ka.doPhase(pub(peerRawB64), true)
        return ka.generateSecret()
    }
    /** ecdh() in social.js: ECDH, then HKDF with the given salt and info. */
    fun ecdh(priv: PrivateKey, peerRawB64: String, salt: String, info: String): ByteArray = hkdf(ecdhBits(priv, peerRawB64), utf8(salt), info)

    /** ECDSA P-256 / SHA-256, with the 64-byte r‖s signature WebCrypto uses (Java's is DER). */
    fun sign(priv: PrivateKey, data: String): String {
        val der = Signature.getInstance("SHA256withECDSA").run { initSign(priv); update(utf8(data)); sign() }
        return B64.enc(derToRaw(der))
    }
    fun verify(pubRawB64: String?, sigB64: String?, data: String): Boolean = try {
        if (pubRawB64 == null || sigB64 == null) false
        else {
            val raw = B64.dec(sigB64)
            raw.size == 64 && Signature.getInstance("SHA256withECDSA").run { initVerify(pub(pubRawB64)); update(utf8(data)); verify(rawToDer(raw)) }
        }
    } catch (e: Exception) { false }

    internal fun derToRaw(der: ByteArray): ByteArray {
        var i = 0
        fun len(): Int { var l = der[i++].toInt() and 0xff; if (l and 0x80 != 0) { val n = l and 0x7f; l = 0; repeat(n) { l = (l shl 8) or (der[i++].toInt() and 0xff) } }; return l }
        if (der[i++] != 0x30.toByte()) throw CryptoError("bad signature")
        len()
        fun int(): BigInteger { if (der[i++] != 0x02.toByte()) throw CryptoError("bad signature"); val l = len(); val v = BigInteger(1, der.copyOfRange(i, i + l)); i += l; return v }
        val r = int(); val s = int()
        return fixed32(r) + fixed32(s)
    }
    internal fun rawToDer(raw: ByteArray): ByteArray {
        fun int(b: ByteArray): ByteArray {
            var v = b.dropWhile { it == 0.toByte() }.toByteArray()
            if (v.isEmpty()) v = byteArrayOf(0)
            if (v[0].toInt() and 0x80 != 0) v = byteArrayOf(0) + v
            return byteArrayOf(2, v.size.toByte()) + v
        }
        val body = int(raw.copyOfRange(0, 32)) + int(raw.copyOfRange(32, 64))
        return byteArrayOf(0x30, body.size.toByte()) + body
    }

    /* ---- JWK private keys (the identity backup and device linking carry these) ---- */
    fun jwk(kp: KeyPair, ops: List<String>): LinkedHashMap<String, Any?> {
        val raw = rawPub(kp.public)
        val d = (kp.private as? ECPrivateKey ?: throw CryptoError("This key can't be exported")).s
        return linkedMapOf("kty" to "EC", "crv" to "P-256", "x" to B64.enc(raw.copyOfRange(1, 33)), "y" to B64.enc(raw.copyOfRange(33, 65)),
            "d" to B64.enc(fixed32(d)), "ext" to true, "key_ops" to ops)
    }
    fun fromJwk(j: Map<String, Any?>?): KeyPair {
        if (j == null || j.str("kty") != "EC" || j.str("crv") != "P-256") throw CryptoError("bad key")
        val x = B64.dec(j.str("x") ?: throw CryptoError("bad key")); val y = B64.dec(j.str("y") ?: throw CryptoError("bad key"))
        val d = B64.dec(j.str("d") ?: throw CryptoError("bad key"))
        if (x.size != 32 || y.size != 32 || d.size != 32) throw CryptoError("bad key")
        val kf = KeyFactory.getInstance("EC")
        val pub = pubFromRaw(byteArrayOf(4) + x + y)
        val priv = kf.generatePrivate(ECPrivateKeySpec(BigInteger(1, d), P256))
        return KeyPair(pub, priv)
    }
}

/** The account's public keys as the server lists them: { enc, sig, fp }. */
data class Bundle(val enc: String, val sig: String, val fp: String) {
    fun toMap(): LinkedHashMap<String, Any?> = linkedMapOf("enc" to enc, "sig" to sig, "fp" to fp)
    companion object {
        fun of(e: ByteArray, s: ByteArray) = Bundle(B64.enc(e), B64.enc(s), Crypto.hex(Crypto.sha256(Crypto.utf8("axdio-id-v1") + e + s)))
        fun of(m: Map<String, Any?>?): Bundle? = m?.let { Bundle(it.str("enc") ?: return null, it.str("sig") ?: return null, it.str("fp") ?: return null) }
    }
}

/** The account's identity: an ECDH key pair for receiving, an ECDSA pair for signing. [rk] is the recovery key, when this device knows it. */
class Identity(val enc: KeyPair, val sig: KeyPair, var rk: String = "") {
    val pub: Bundle = Bundle.of(Crypto.rawPub(enc.public), Crypto.rawPub(sig.public))
    fun sign(data: String): String = Crypto.sign(sig.private, data)
    /** exportIdentity() in social.js. */
    fun export(): LinkedHashMap<String, Any?> = linkedMapOf("enc" to Crypto.jwk(enc, listOf("deriveBits")), "sig" to Crypto.jwk(sig, listOf("sign")))
    companion object {
        fun create() = Identity(Crypto.newKeyPair(), Crypto.newKeyPair())
        fun import(j: Map<String, Any?>, rk: String = "") = Identity(Crypto.fromJwk(j.map("enc")), Crypto.fromJwk(j.map("sig")), rk)
    }
}

/** Recovery keys: 20 random bytes as 32 base32 characters, in groups of four. */
object RecoveryKey {
    private const val B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
    fun create(): String = encode(Crypto.rand(20))
    fun encode(b: ByteArray): String {
        var bits = 0; var v = 0
        val out = StringBuilder()
        for (x in b) {
            v = ((v and 31) shl 8) or (x.toInt() and 0xff); bits += 8
            while (bits >= 5) { out.append(B32[(v ushr (bits - 5)) and 31]); bits -= 5 }
        }
        return out.chunked(4).joinToString("-")
    }
    fun decode(text: String?): ByteArray? {
        val s = (text ?: "").uppercase().replace('0', 'O').replace('1', 'I').replace('8', 'B').filter { it in 'A'..'Z' || it in '2'..'7' }
        if (s.length != 32) return null
        var bits = 0; var v = 0
        val out = java.io.ByteArrayOutputStream()
        for (ch in s) {
            v = ((v and 255) shl 5) or B32.indexOf(ch); bits += 5
            if (bits >= 8) { out.write((v ushr (bits - 8)) and 255); bits -= 8 }
        }
        return out.toByteArray()
    }
}

object E2ee {
    private fun aadStr(vararg parts: Any?) = parts.joinToString("|")

    /* ---- Recovery backup ---- */
    /** makeBackup(): the identity sealed with a key derived from the recovery key. Returns { salt, iv, ct }. */
    fun makeBackup(rk: String, id: Identity, username: String): LinkedHashMap<String, Any?> {
        val salt = Crypto.rand(16)
        val key = Crypto.hkdf(RecoveryKey.decode(rk) ?: throw CryptoError("bad recovery key"), salt, "axdio-backup-v1")
        return linkedMapOf<String, Any?>("salt" to B64.enc(salt)).apply { putAll(Crypto.seal(key, Json.stringify(id.export()), aadStr("axdio-backup-v1", username, id.pub.fp)).toMap()) }
    }
    /** unlock(): the identity from the backup, or a [CryptoError] when the recovery key doesn't fit or is for older keys. */
    fun openBackup(rkText: String, backup: Map<String, Any?>, username: String, fp: String): Identity {
        val key = RecoveryKey.decode(rkText) ?: throw CryptoError("not a recovery key")
        val id = try {
            val k = Crypto.hkdf(key, B64.dec(backup.str("salt") ?: ""), "axdio-backup-v1")
            Identity.import(Json.obj(String(Crypto.unseal(k, Box.of(backup), aadStr("axdio-backup-v1", username, fp)), Charsets.UTF_8)), RecoveryKey.encode(key))
        } catch (e: Exception) { throw CryptoError("wrong recovery key") }
        if (id.pub.fp != fp) throw CryptoError("older keys")
        return id
    }

    /* ---- Linking a new device ---- */
    /** The 6 digits both screens show while linking ("123 456"). */
    fun linkCode(pubB64: String): String {
        val h = Crypto.sha256(B64.dec(pubB64))
        val n = ((h[0].toLong() and 0xff) shl 24) or ((h[1].toLong() and 0xff) shl 16) or ((h[2].toLong() and 0xff) shl 8) or (h[3].toLong() and 0xff)
        return (n % 1_000_000).toString().padStart(6, '0').let { it.substring(0, 3) + " " + it.substring(3) }
    }
    /** approve(): seal this identity (and its recovery key) to the asking device's ephemeral key. Returns { x, blob }. */
    fun approveLink(me: Identity, linkId: String, linkPub: String, username: String): LinkedHashMap<String, Any?> {
        val x = Crypto.newKeyPair()
        val body = me.export().apply { put("rk", me.rk) }
        val blob = Crypto.seal(Crypto.ecdh(x.private, linkPub, linkId, "axdio-link-v1"), Json.stringify(body), aadStr("axdio-link-v1", linkId, username))
        return linkedMapOf("x" to Crypto.rawPubB64(x.public), "blob" to blob.toMap())
    }
    /** checkLink() once approved: the identity from the approving device. The caller still checks its fp against the server's. */
    fun openLink(eph: PrivateKey, linkId: String, x: String, blob: Map<String, Any?>, username: String): Identity {
        val j = Json.obj(String(Crypto.unseal(Crypto.ecdh(eph, x, linkId, "axdio-link-v1"), Box.of(blob), aadStr("axdio-link-v1", linkId, username)), Charsets.UTF_8))
        return Identity.import(j, j.str("rk") ?: "")
    }

    /* ---- Contacts ---- */
    /** 60 digits both people see the same way round. */
    fun safetyNumber(me: String, myFp: String, user: String, theirFp: String): String {
        val pair = listOf(me to myFp, user to theirFp).sortedWith { a, b -> if (a.first < b.first) -1 else 1 }
        val h = Crypto.sha512(Crypto.utf8("axdio-safety-v1|${pair[0].first}|${pair[0].second}|${pair[1].first}|${pair[1].second}"))
        return (0 until 12).joinToString(" ") { i ->
            var n = 0L
            for (j in 0 until 5) n = n * 256 + (h[i * 5 + j].toLong() and 0xff)
            (n % 100000).toString().padStart(5, '0')
        }
    }

    /* ---- Device keys (secret chats) ---- */
    fun devFp(enc: String, sig: String): String = Crypto.hex(Crypto.sha256(Crypto.utf8("axdio-dev-v1") + B64.dec(enc) + B64.dec(sig)))
    fun certData(user: String, dev: Map<String, Any?>): String = Json.canon(mapOf("t" to "device", "user" to user, "id" to dev["id"], "enc" to dev["enc"], "sig" to dev["sig"]))

    /* ---- Conversation keys ---- */
    private fun pick(m: Map<String, Any?>, vararg keys: String): LinkedHashMap<String, Any?> =
        LinkedHashMap<String, Any?>().apply { for (k in keys) if (m.containsKey(k)) put(k, m[k]) }
    fun keyData(rec: Map<String, Any?>): String = Json.canon(LinkedHashMap<String, Any?>().apply { put("t", "key"); putAll(pick(rec, "conv", "v", "by", "ts", "ev", "members", "wraps", "fps")) })
    fun dkeyData(rec: Map<String, Any?>): String = Json.canon(LinkedHashMap<String, Any?>().apply { put("t", "dkey"); put("key", keyData(rec)); putAll(pick(rec, "dev")) })

    /** One member's wrap of a conversation key: { e, iv, ct }, sealed to their public ECDH key. */
    fun wrapKey(raw: ByteArray, cid: String, v: Long, member: String, theirEnc: String): LinkedHashMap<String, Any?> {
        val eph = Crypto.newKeyPair()
        return linkedMapOf<String, Any?>("e" to Crypto.rawPubB64(eph.public)).apply {
            putAll(Crypto.seal(Crypto.ecdh(eph.private, theirEnc, "$cid|$v", "axdio-convkey-v1"), raw, aadStr("axdio-convkey-v1", cid, v, member)).toMap())
        }
    }
    fun unwrapKey(myEnc: PrivateKey, w: Map<String, Any?>, cid: String, v: Long, me: String): ByteArray =
        Crypto.unseal(Crypto.ecdh(myEnc, w.str("e") ?: throw CryptoError("nokey"), "$cid|$v", "axdio-convkey-v1"), Box.of(w), aadStr("axdio-convkey-v1", cid, v, me))

    /** A member to seal a new key version to: their encryption key and the fingerprint recorded for it. */
    data class Recipient(val enc: String, val fp: String)

    /**
     * rotate(): a new key version for exactly these members, signed by the account (and, in secret chats, by this
     * device). Returns the record to post and the raw key. [ev] is the number of group events so far.
     */
    fun newKeyRecord(cid: String, v: Long, me: String, id: Identity, recipients: Map<String, Recipient>, ev: Int,
                     device: DeviceKeys? = null, ts: Long = System.currentTimeMillis()): Pair<LinkedHashMap<String, Any?>, ByteArray> {
        val raw = Crypto.rand(32)
        val wraps = LinkedHashMap<String, Any?>(); val fps = LinkedHashMap<String, Any?>()
        for ((m, r) in recipients) { wraps[m] = wrapKey(raw, cid, v, m, r.enc); fps[m] = r.fp }
        val rec = linkedMapOf<String, Any?>("conv" to cid, "v" to v, "by" to me, "ts" to ts, "ev" to ev.toLong(), "members" to recipients.keys.sorted(), "wraps" to wraps, "fps" to fps)
        rec["sig"] = id.sign(keyData(rec))
        if (device != null) { rec["dev"] = device.id; rec["dsig"] = device.sign(dkeyData(rec)) }
        return rec to raw
    }

    /* ---- Messages ---- */
    fun msgAad(cid: String, id: String, sender: String, v: Long) = aadStr("axdio-msg-v1", cid, id, sender, v)
    fun msgData(cid: String, id: String, from: String, v: Long, iv: String, ct: String): String =
        Json.canon(mapOf("t" to "msg", "conv" to cid, "id" to id, "from" to from, "v" to v, "iv" to iv, "ct" to ct))
    fun newMessageId(): String = B64.enc(Crypto.rand(16))

    /** post(): what goes to POST /api/chat/<cid>/messages: { id, v, sig, iv, ct }. [body] gets "at" first, like the web. */
    fun encryptMessage(key: ByteArray, cid: String, me: String, v: Long, id: Identity, body: Map<String, Any?>,
                       msgId: String = newMessageId(), at: Long = System.currentTimeMillis()): LinkedHashMap<String, Any?> {
        val full = linkedMapOf<String, Any?>("at" to at).apply { putAll(body) }
        val box = Crypto.seal(key, Json.stringify(full), msgAad(cid, msgId, me, v))
        val sig = id.sign(msgData(cid, msgId, me, v, box.iv, box.ct))
        return linkedMapOf("id" to msgId, "v" to v, "sig" to sig, "iv" to box.iv, "ct" to box.ct)
    }
    /** The message body, or a [CryptoError]. Check the signature separately with [msgData] and the sender's pinned keys. */
    fun decryptMessage(key: ByteArray, cid: String, m: Map<String, Any?>): Map<String, Any?> {
        val id = m.str("id") ?: throw CryptoError("decrypt"); val sender = m.str("sender") ?: throw CryptoError("decrypt")
        val v = m.long("v") ?: throw CryptoError("decrypt")
        return Json.obj(String(Crypto.unseal(key, Box.of(m), msgAad(cid, id, sender, v)), Charsets.UTF_8))
    }

    /* ---- Groups ---- */
    fun eventHash(ev: Map<String, Any?>): String = B64.enc(Crypto.sha256(Crypto.utf8(Json.canon(ev))))
    /** event(): a signed group change chained to the one before. [fields] has t and whatever the change needs. */
    fun newEvent(cid: String, events: List<Map<String, Any?>>, me: String, id: Identity, fields: Map<String, Any?>, ts: Long = System.currentTimeMillis()): LinkedHashMap<String, Any?> {
        val e = linkedMapOf<String, Any?>("conv" to cid, "by" to me, "n" to events.size.toLong(), "prev" to (events.lastOrNull()?.let { eventHash(it) } ?: ""), "ts" to ts)
        e.putAll(fields)
        e["sig"] = id.sign(Json.canon(e))
        return e
    }
    fun titleAad(cid: String, n: Long) = aadStr("axdio-title-v1", cid, n)

    data class GroupState(val members: List<String>, val ok: Boolean, val problem: String, val title: Map<String, Any?>?, val admin: String)

    /**
     * groupState(): who's in a group according to its signed, hash-chained history. [check] says whether a user's
     * pinned keys made a signature ("ok"), as [Pins.check]; pass null when this device can't check (locked).
     */
    fun groupState(cid: String, events: List<Map<String, Any?>>, serverMembers: List<String>, check: ((String, String?, String) -> String)?): GroupState {
        var members = ArrayList<String>()
        var ok = true; var problem = ""; var title: Map<String, Any?>? = null
        var prev = ""
        for ((i, ev) in events.withIndex()) {
            val t = ev.str("t")
            if (t == "gone") { val u = ev.str("user"); members.removeAll { it == u }; prev = eventHash(ev); continue }
            val signed = Json.canon(ev.filterKeys { it != "sig" })
            val by = ev.str("by") ?: ""
            val who = check?.invoke(by, ev.str("sig"), signed) ?: "unknown"
            val chained = ev.long("n") == i.toLong() && (ev.str("prev") ?: "") == prev && ev.str("conv") == cid
            if (!chained) { ok = false; problem = "This group's history has been changed on the server, so it can't be trusted."; break }
            if (t == "create") {
                @Suppress("UNCHECKED_CAST") val ms = (ev["members"] as? List<Any?>)?.map { it.toString() }
                if (i != 0 || ms == null || ms.firstOrNull() != by || who != "ok") { ok = false; problem = "This group's members can't be verified on this device." }
                members = ArrayList(ms ?: emptyList())
            } else if (by !in members) { ok = false; problem = "Someone outside this group changed it." }
            else when (t) {
                "add" -> {
                    if (who != "ok") { ok = false; problem = "Someone was added to this group by a key this device doesn't know." }
                    val u = ev.str("user"); if (u != null && u !in members) members.add(u)
                }
                "remove" -> if (by == members.firstOrNull()) { val u = ev.str("user"); members.removeAll { it == u } }
                "leave" -> members.removeAll { it == by }
                "title" -> title = ev
            }
            prev = eventHash(ev)
        }
        if (ok && serverMembers.sorted() != members.sorted()) { ok = false; problem = "This group's member list on the server doesn't match its history." }
        return GroupState(members, ok, problem, title, members.firstOrNull() ?: "")
    }

    /* ---- Keys sealed for one person (the party chat key; Sealer in social.js) ---- */
    fun pkeyData(ctx: String, to: String, w: Map<String, Any?>): String =
        Json.canon(mapOf("t" to "pkey", "ctx" to ctx, "to" to to, "e" to w["e"], "iv" to w["iv"], "ct" to w["ct"]))
    fun sealFor(me: String, id: Identity, user: String, theirEnc: String, raw: ByteArray, ctx: String): LinkedHashMap<String, Any?> {
        val eph = Crypto.newKeyPair()
        val w = linkedMapOf<String, Any?>("e" to Crypto.rawPubB64(eph.public), "by" to me)
        w.putAll(Crypto.seal(Crypto.ecdh(eph.private, theirEnc, ctx, "axdio-party-v1"), raw, aadStr("axdio-party-v1", ctx, user)).toMap())
        w["sig"] = id.sign(pkeyData(ctx, user, w))
        return w
    }
    /** Sealer.unwrap(): [check] must say "ok" for the sender's signature. */
    fun openSealed(me: String, id: Identity, w: Map<String, Any?>, ctx: String, check: (String, String?, String) -> String): ByteArray {
        if (check(w.str("by") ?: "", w.str("sig"), pkeyData(ctx, me, w)) != "ok") throw CryptoError("unverified")
        return Crypto.unseal(Crypto.ecdh(id.enc.private, w.str("e") ?: throw CryptoError("decrypt"), ctx, "axdio-party-v1"), Box.of(w), aadStr("axdio-party-v1", ctx, me))
    }
}

/** This device's own keys for secret chats. Their private halves never leave the device (see KeyVault). */
class DeviceKeys(val id: String, val enc: PrivateKey, val encPub: String, val sigKey: PrivateKey, val sigPub: String) {
    val fp: String get() = E2ee.devFp(encPub, sigPub)
    fun sign(data: String): String = Crypto.sign(sigKey, data)
    /** card(): what this device tells the server and the other person, vouched for by the account's signing key. */
    fun card(user: String, id: Identity, label: String): LinkedHashMap<String, Any?> {
        val c = linkedMapOf<String, Any?>("id" to this.id, "enc" to encPub, "sig" to sigPub, "label" to label)
        c["cert"] = id.sign(E2ee.certData(user, c))
        return c
    }
}

/** Attachments: AES-256-GCM in numbered chunks, as in chatmedia.js. */
object FileCrypto {
    fun aad(fid: String, i: Int, n: Int) = Crypto.utf8("axdio-file-v1|$fid|$i|$n")
    fun iv(nb: ByteArray, i: Int): ByteArray = ByteArray(12).also { nb.copyInto(it, 0, 0, 8); it[8] = (i ushr 24).toByte(); it[9] = (i ushr 16).toByte(); it[10] = (i ushr 8).toByte(); it[11] = i.toByte() }
    /** A fresh key and nonce base for one file. */
    class Sender(val raw: ByteArray = Crypto.rand(32), val nb: ByteArray = Crypto.rand(8)) {
        fun chunk(fid: String, i: Int, n: Int, plain: ByteArray): ByteArray = Crypto.aesEncrypt(raw, iv(nb, i), plain, aad(fid, i, n))
        /** The { id, k, nb, n, c, size } that goes into the message body's "f" (plus kind/mime/thumb from the caller). */
        fun ref(fid: String, n: Int, chunkSize: Int, size: Long): LinkedHashMap<String, Any?> =
            linkedMapOf("id" to fid, "k" to B64.enc(raw), "nb" to B64.enc(nb), "n" to n.toLong(), "c" to chunkSize.toLong(), "size" to size)
    }
    fun decryptChunk(f: Map<String, Any?>, i: Int, ct: ByteArray): ByteArray {
        val n = (f.long("n") ?: throw CryptoError("decrypt")).toInt()
        val fid = f.str("id") ?: throw CryptoError("decrypt")
        if (i < 0 || i >= n) throw CryptoError("decrypt")
        return Crypto.aesDecrypt(B64.dec(f.str("k") ?: ""), iv(B64.dec(f.str("nb") ?: ""), i), ct, aad(fid, i, n))
    }
}

/**
 * Contacts' keys as this device first saw them (trust on first use), as E2EE.pin() in social.js.
 * A pin: { fp, enc, sig, verified, t, old: [{fp, sig}], changed?: { t, wasVerified, seen } }.
 */
object Pins {
    /** The pin after seeing [keys] for the user: new, unchanged, or changed (the old key kept for checking old signatures). */
    @Suppress("UNCHECKED_CAST")
    fun update(p: Map<String, Any?>?, keys: Bundle, now: Long): Map<String, Any?> {
        if (p == null) return linkedMapOf("fp" to keys.fp, "enc" to keys.enc, "sig" to keys.sig, "verified" to false, "t" to now, "old" to emptyList<Any?>())
        if (p.str("fp") == keys.fp) return p
        val old = (listOf(mapOf("fp" to p["fp"], "sig" to p["sig"])) + ((p["old"] as? List<Any?>) ?: emptyList())).take(10)
        return LinkedHashMap(p).apply {
            put("old", old)
            put("changed", linkedMapOf("t" to now, "wasVerified" to (p["verified"] == true), "seen" to false))
            put("fp", keys.fp); put("enc", keys.enc); put("sig", keys.sig); put("verified", false)
        }
    }
    /** check(): "ok" when the pinned key (current or earlier) made the signature, else "unknown". */
    @Suppress("UNCHECKED_CAST")
    fun check(p: Map<String, Any?>?, sig: String?, data: String): String {
        if (p == null) return "unknown"
        if (Crypto.verify(p.str("sig"), sig, data)) return "ok"
        for (o in (p["old"] as? List<Any?>) ?: emptyList()) if (Crypto.verify((o as? Map<String, Any?>)?.str("sig"), sig, data)) return "ok"
        return "unknown"
    }
    /** blocked(): someone you had verified changed keys, and you haven't looked at the new safety number yet. */
    @Suppress("UNCHECKED_CAST")
    fun blocked(p: Map<String, Any?>?): Boolean {
        val ch = p?.get("changed") as? Map<String, Any?> ?: return false
        return ch["wasVerified"] == true && p["verified"] != true && ch["ok"] != true
    }
}
