package com.xo.axdio.chat

import android.content.Context
import com.xo.axdio.data.Api
import com.xo.axdio.data.ApiException
import com.xo.axdio.data.Prefs
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.security.KeyPair
import java.util.concurrent.ConcurrentHashMap

/*
 * Private messages in the app: the same conversations, keys and messages as the web player (web/app/social.js), using
 * the protocol in E2ee.kt. Everything is encrypted and decrypted on the phone; the server only stores what it can't
 * read. Message text is never written to disk or logs: unsent messages wait in memory (the send queue) and are retried
 * when the connection comes back.
 */

/** off: signed out, a guest, or messages are turned off · loading · none: not set up for this account yet ·
 *  locked: set up, but not on this phone · ready */
enum class E2State { OFF, LOADING, NONE, LOCKED, READY }

/** chat_media from the server's public settings: which kinds may be sent, the largest file and the chunk size. */
data class MediaLimits(val image: Boolean, val video: Boolean, val voice: Boolean, val max: Long, val chunk: Int) {
    fun allows(kind: String) = when (kind) { "image" -> image; "video" -> video; "voice" -> voice; else -> false }
}

data class Safety(val number: String, val verified: Boolean, val changed: Boolean)
data class Person(val username: String, val name: String, val avatar: String, val gone: Boolean = false)

/** One message as the screens show it. [body] is the decrypted content ({ t: text, a: shared music, f: attachment, re: reaction }). */
data class Msg(
    val id: String, val seq: Long, val from: String, val ts: Long, val mine: Boolean,
    val body: Map<String, Any?>? = null, val err: String = "", val trust: String = "", val deleted: Boolean = false,
    val expires: Long = 0, val pending: Boolean = false, val failed: Boolean = false,
) {
    val text: String get() = body?.str("t").orEmpty()
}

/** Who's in a conversation according to what this phone can check, and why it can't be used when it can't. */
data class ConvState(
    val members: List<String>, val ok: Boolean, val problem: String, val admin: String = "", val name: String = "",
    val title: Map<String, Any?>? = null, val here: Boolean = false, val invite: Boolean = false, val elsewhere: Boolean = false, val waiting: Boolean = false,
    /** A secret chat whose own banner says why it can't be used yet (an invite, or waiting for the other side). */
    val quiet: Boolean = false,
)

class Conv(val raw: Map<String, Any?>, val st: ConvState, val people: Map<String, Person>, val preview: Msg?) {
    val id: String = raw.str("id").orEmpty()
    val secret: Boolean = raw.str("kind") == "secret"
    val kind: String = if (secret) "dm" else raw.str("kind").orEmpty()
    val members: List<String> = raw.list("members")?.map { it.toString() } ?: emptyList()
    val unread: Int = (raw.long("unread") ?: 0).toInt()
    val created: Double = (raw["created"] as? Number)?.toDouble() ?: 0.0
    @Suppress("UNCHECKED_CAST") val keys: List<Map<String, Any?>> = (raw.list("keys") ?: emptyList()).mapNotNull { it as? Map<String, Any?> }
    @Suppress("UNCHECKED_CAST") val events: List<Map<String, Any?>> = (raw.list("events") ?: emptyList()).mapNotNull { it as? Map<String, Any?> }
    @Suppress("UNCHECKED_CAST") val devices: Map<String, Map<String, Any?>> = (raw.map("devices") ?: emptyMap()).mapValues { it.value as? Map<String, Any?> ?: emptyMap() }
    val reads: Map<String, Long> = (raw.map("reads") ?: emptyMap()).mapValues { (it.value as? Number)?.toLong() ?: 0L }
    val ttl: Long = raw.long("ttl") ?: 0
    /** Who last changed the disappearing-messages time (web: ttl_log). */
    val ttlBy: String = (raw.list("ttl_log")?.lastOrNull() as? Map<*, *>)?.get("by") as? String ?: ""
    fun person(name: String): Person = people[name] ?: Person(name, if (name.isEmpty()) "Someone" else "Deleted account", "", gone = true)
    fun peer(me: String): String = if (kind == "dm") members.firstOrNull { it != me }.orEmpty() else ""
    fun others(me: String): List<String> = st.members.filter { it != me }
    fun title(me: String): String = when {
        kind == "self" -> "Note to Self"
        kind == "dm" -> person(peer(me)).name
        st.name.isNotEmpty() -> st.name
        else -> others(me).map { person(it).name }.let { n -> if (n.isEmpty()) "Group" else n.take(3).joinToString(", ") + if (n.size > 3) " +${n.size - 3}" else "" }
    }
}

data class Thread(
    val msgs: List<Msg> = emptyList(), val reacts: Map<String, Map<String, String>> = emptyMap(),
    val more: Boolean = true, val loaded: Boolean = false, val top: Long = 0,
)

/** A device of the same account asking for the message keys (this phone, while it's being linked). */
class LinkRequest(val id: String, val eph: KeyPair, val pub: String, val expires: Long, val code: String)

/** A new device of this account asking for the message keys, as a phone that has them sees it. [code] is what the
 *  asking screen shows too; [device] is the server's description of it ("Windows PC (Chrome)"). */
class LinkAsk(val id: String, val pub: String, val device: String, val code: String)

class ChatStore(private val context: Context, private val prefs: Prefs, private val api: Api) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val _state = MutableStateFlow(E2State.OFF)
    val state: StateFlow<E2State> = _state
    private val _convs = MutableStateFlow<List<Conv>>(emptyList())
    val convs: StateFlow<List<Conv>> = _convs
    private val _ready = MutableStateFlow(false)
    /** The conversation list has been loaded at least once. */
    val listReady: StateFlow<Boolean> = _ready
    private val _unread = MutableStateFlow(0)
    val unread: StateFlow<Int> = _unread
    private val threads = ConcurrentHashMap<String, MutableStateFlow<Thread>>()
    private val queue = ConcurrentHashMap<String, MutableStateFlow<List<Msg>>>()   // messages waiting to go out, per conversation
    private val queued = ConcurrentHashMap<String, Map<String, Any?>>()            // their bodies, by local id
    private val keys = ConcurrentHashMap<String, ByteArray>()
    private val lock = Mutex()
    private var vault: KeyVault? = null
    private var me: Identity? = null
    private var pins: MutableMap<String, Map<String, Any?>> = mutableMapOf()
    private var device: DeviceKeys? = null
    private var forUser = ""
    private var pulseC = -1L
    private var pulseL = -1L
    private val seenLinks = mutableSetOf<String>()
    private val _linkAsk = MutableStateFlow<LinkAsk?>(null)
    /** A link request waiting for an answer on this phone (shown wherever the app is), or null. */
    val linkAsk: StateFlow<LinkAsk?> = _linkAsk
    var pending: LinkRequest? = null; private set
    /** What this server lets people send in messages (photos, videos, voice), or null when it allows none. */
    @Volatile var mediaLimits: MediaLimits? = null; private set
    /** Photos, videos and voice messages: encrypted upload, download into memory, and what's on its way out. */
    val media: ChatMedia by lazy { ChatMedia(context, api, this) }

    val user: String get() = prefs.username
    fun thread(cid: String): StateFlow<Thread> = threads.getOrPut(cid) { MutableStateFlow(Thread()) }
    fun outbox(cid: String): StateFlow<List<Msg>> = queue.getOrPut(cid) { MutableStateFlow(emptyList()) }
    fun conv(cid: String): Conv? = _convs.value.firstOrNull { it.id == cid }
    fun recoveryKey(): String = me?.rk.orEmpty()

    private suspend fun get(path: String): Map<String, Any?> = Json.obj(api.rawJson("GET", path))
    private suspend fun post(path: String, body: Map<String, Any?>): Map<String, Any?> = Json.obj(api.rawJson("POST", path, Json.stringify(body)))

    /* ---- Setting up, unlocking and linking ---- */

    /** Works out where this phone stands: called when the Messages screen opens and after signing in. */
    suspend fun init() = withContext(Dispatchers.IO) {
        if (prefs.token.isEmpty() || prefs.guest || prefs.username.isEmpty()) { reset(); _state.value = E2State.OFF; return@withContext }
        if (forUser != prefs.server + "|" + prefs.username) { reset(); forUser = prefs.server + "|" + prefs.username }
        if (_state.value == E2State.OFF) _state.value = E2State.LOADING
        val on = runCatching { Json.obj(api.rawJson("GET", "/api/branding")) }.getOrNull()?.let { b ->
            val s = b.map("settings") ?: b
            val f = s.map("features")
            mediaLimits = s.map("chat_media")?.let { m -> MediaLimits(m["image"] == true, m["video"] == true, m["voice"] == true, m.long("max") ?: 0, (m.long("chunk") ?: 0).toInt()) }
                ?.takeIf { it.chunk > 0 && it.max > 0 }
            f?.get("social") != false && f?.get("chat") == true
        } ?: return@withContext   // offline: keep what we had
        if (!on) { _state.value = E2State.OFF; return@withContext }
        val server = runCatching { get("/api/chat/keys?users=" + android.net.Uri.encode(user)).map("keys")?.map(user) }
            .getOrElse { return@withContext }
        val v = vault ?: KeyVault(context, prefs.server, user).also { vault = it }
        if (server == null) { me = null; _state.value = E2State.NONE; return@withContext }
        val local = me ?: v.identity()
        pins = v.pins()
        if (local != null && local.pub.fp == server.str("fp")) { me = local; pin(user, local.pub); _state.value = E2State.READY }
        else { me = null; _state.value = E2State.LOCKED }
    }

    private fun reset() {
        me = null; vault = null; device = null; pins = mutableMapOf(); pending = null; pulseC = -1; pulseL = -1; seenLinks.clear(); _linkAsk.value = null
        keys.clear(); threads.clear(); queue.clear(); queued.clear(); mediaLimits = null; media.clear()
        _convs.value = emptyList(); _ready.value = false; _unread.value = 0; _friends.value = emptyList()
    }

    /** Signing out: the phone forgets this account's message keys (as the web does when you sign out). */
    fun signOut() {
        runCatching { (vault ?: if (prefs.username.isNotEmpty()) KeyVault(context, prefs.server, prefs.username) else null)?.forget() }
        reset(); forUser = ""; _state.value = E2State.OFF
    }

    private suspend fun adopt(id: Identity) {
        vault?.saveIdentity(id)
        me = id
        keys.clear()
        pin(user, id.pub)
        _state.value = E2State.READY
        refresh()
    }

    /** The first device of an account turns messages on: returns the recovery key to show (once). */
    suspend fun setup(): String = withContext(Dispatchers.IO) {
        val id = Identity.create()
        val rk = RecoveryKey.create()
        id.rk = rk
        try { post("/api/chat/keys", LinkedHashMap(id.pub.toMap()).apply { put("backup", E2ee.makeBackup(rk, id, user)); put("reset", false) }) }
        catch (e: ApiException) {
            if (e.status == 409) { init(); throw ApiException("Private messages were just set up on another of your devices. Unlock them here instead.") }
            throw e
        }
        adopt(id)
        rk
    }

    suspend fun unlock(rkText: String) = withContext(Dispatchers.IO) {
        if (RecoveryKey.decode(rkText) == null) throw ApiException("That isn't a recovery key. It's 32 letters and numbers, like ABCD-EFGH-….")
        val b = get("/api/chat/backup")
        val id = try { E2ee.openBackup(rkText, b.map("backup") ?: emptyMap(), user, b.str("fp").orEmpty()) }
        catch (e: CryptoError) { throw ApiException(if (e.message == "older keys") "That recovery key is for older keys." else "That recovery key doesn't match. Check it and try again.") }
        adopt(id)
    }

    /** Ask another of this account's devices for the keys: show [LinkRequest.code] and wait with [checkLink]. */
    suspend fun requestLink(): LinkRequest = withContext(Dispatchers.IO) {
        val eph = Crypto.newKeyPair()
        val pub = Crypto.rawPubB64(eph.public)
        val r = post("/api/chat/link", mapOf("pub" to pub))
        LinkRequest(r.str("id").orEmpty(), eph, pub, ((r["expires"] as? Number)?.toDouble() ?: 0.0).times(1000).toLong(), E2ee.linkCode(pub)).also { pending = it }
    }

    /** "pending", "approved" (this phone now has the keys), "denied" or "expired". */
    suspend fun checkLink(): String = withContext(Dispatchers.IO) {
        val p = pending ?: return@withContext "expired"
        val r = get("/api/chat/link/" + android.net.Uri.encode(p.id))
        val st = r.str("state") ?: "expired"
        if (st == "approved") {
            val id = E2ee.openLink(p.eph.private, p.id, r.str("x").orEmpty(), r.map("blob") ?: emptyMap(), user)
            val server = get("/api/chat/keys?users=" + android.net.Uri.encode(user)).map("keys")?.map(user)
            if (server == null || server.str("fp") != id.pub.fp) throw ApiException("The keys from your other device don't match this account's.")
            pending = null
            adopt(id)
        } else if (st != "pending") pending = null
        st
    }
    fun cancelLink() { pending = null }

    /** New devices of this account waiting for the keys (web: E2EE.links). Only a phone that has them is asked. */
    private suspend fun links(): List<LinkAsk> = withContext(Dispatchers.IO) {
        if (_state.value != E2State.READY) return@withContext emptyList()
        (get("/api/chat/links").list("links") ?: emptyList()).mapNotNull { l ->
            @Suppress("UNCHECKED_CAST") val m = l as? Map<String, Any?> ?: return@mapNotNull null
            val pub = m.str("pub") ?: return@mapNotNull null
            val code = runCatching { E2ee.linkCode(pub) }.getOrNull() ?: return@mapNotNull null
            LinkAsk(m.str("id") ?: return@mapNotNull null, pub, m.str("device").orEmpty(), code)
        }
    }
    /** Shows the newest request this phone hasn't asked about yet (web: E2EE.checkLinks). */
    private suspend fun checkLinks() {
        val fresh = runCatching { links() }.getOrNull()?.filter { it.id !in seenLinks } ?: return
        fresh.forEach { seenLinks += it.id }
        if (fresh.isNotEmpty() && _linkAsk.value == null) _linkAsk.value = fresh.first()
    }
    /** Approve: the account's keys (and recovery key) go to the asking device, sealed to the key only it holds. */
    suspend fun approveLink(l: LinkAsk) = withContext(Dispatchers.IO) {
        val id = me ?: throw ApiException("Unlock private messages on this phone first.")
        if (_linkAsk.value?.id == l.id) _linkAsk.value = null
        post("/api/chat/link/" + android.net.Uri.encode(l.id) + "/approve", E2ee.approveLink(id, l.id, l.pub, user))
    }
    suspend fun denyLink(l: LinkAsk) = withContext(Dispatchers.IO) {
        if (_linkAsk.value?.id == l.id) _linkAsk.value = null
        post("/api/chat/link/" + android.net.Uri.encode(l.id) + "/deny", emptyMap())
    }
    /** Closed without answering: it stays pending (another device can still answer it) and isn't asked about again here. */
    fun dismissLink() { _linkAsk.value = null }

    /* ---- Contacts' keys ---- */

    private fun pin(name: String, keys: Bundle?): Map<String, Any?>? {
        val p = pins[name]
        if (keys == null) return p
        val next = Pins.update(p, keys, System.currentTimeMillis())
        if (next !== p) { pins[name] = next; runCatching { vault?.savePins(pins) }; _pinsVer.value++ }
        return next
    }
    /** Bumped whenever someone's pin changes here, so screens showing security codes redraw. */
    private val _pinsVer = MutableStateFlow(0)
    val pinsVersion: StateFlow<Int> = _pinsVer
    private fun setPin(name: String, patch: Map<String, Any?>) {
        val p = pins[name] ?: return
        pins[name] = LinkedHashMap(p).apply { patch.forEach { (k, v) -> if (v == null) remove(k) else put(k, v) } }
        runCatching { vault?.savePins(pins) }
        _pinsVer.value++
    }
    /** The 60-digit security code both people see, or null when either side has no keys yet (web: E2EE.safetyNumber). */
    fun safety(name: String): Safety? {
        val mine = me ?: return null
        val p = pins[name] ?: return null
        val fp = p.str("fp") ?: return null
        @Suppress("UNCHECKED_CAST") val ch = p["changed"] as? Map<String, Any?>
        return Safety(E2ee.safetyNumber(user, mine.pub.fp, name, fp), p["verified"] == true, ch != null && ch["seen"] != true)
    }
    /** Mark as verified (also settles a changed code, like the web) or clear it. */
    fun setVerified(name: String, on: Boolean) {
        val p = pins[name] ?: return
        @Suppress("UNCHECKED_CAST") val ch = p["changed"] as? Map<String, Any?>
        if (on) setPin(name, mapOf("verified" to true, "changed" to ch?.let { LinkedHashMap(it).apply { put("ok", true); put("seen", true) } }))
        else setPin(name, mapOf("verified" to false))
    }
    /** "Got it" on a changed-code notice without verifying (web: code-seen). Sending stays held if they had been verified. */
    fun codeSeen(name: String) {
        @Suppress("UNCHECKED_CAST") val ch = pins[name]?.get("changed") as? Map<String, Any?> ?: return
        setPin(name, mapOf("changed" to LinkedHashMap(ch).apply { put("seen", true) }))
    }
    private fun check(name: String, sig: String?, data: String): String = Pins.check(pins[name], sig, data)

    /* ---- Listening parties: their chat key, sealed for each member's message key (party/Party.kt; Sealer on the web) ---- */
    fun partyPin(name: String, keys: Map<String, Any?>?) { if (_state.value == E2State.READY) Bundle.of(keys)?.let { pin(name, it) } }
    fun partySeal(name: String, keys: Map<String, Any?>?, raw: ByteArray, ctx: String): Map<String, Any?>? {
        val id = me ?: return null
        val p = pin(name, Bundle.of(keys)) ?: return null
        return E2ee.sealFor(user, id, name, p.str("enc") ?: return null, raw, ctx)
    }
    /** The party's key as somebody sealed it for this account, or null when it isn't certain who did. */
    fun partyOpen(wrap: Map<String, Any?>, ctx: String): ByteArray? = me?.let { id -> runCatching { E2ee.openSealed(user, id, wrap, ctx, ::check) }.getOrNull() }
    private fun trusted(name: String, dev: Map<String, Any?>?): Boolean =
        dev != null && dev.str("cert") != null && check(name, dev.str("cert"), E2ee.certData(name, dev)) == "ok"
    private fun dev(): DeviceKeys? = device ?: runCatching { vault?.device() }.getOrNull()?.also { device = it }

    /* ---- Conversations ---- */

    private fun prep(raw: Map<String, Any?>): Conv {
        val ready = _state.value == E2State.READY
        val people = LinkedHashMap<String, Person>()
        for ((name, v) in raw.map("people") ?: emptyMap()) {
            @Suppress("UNCHECKED_CAST") val p = v as? Map<String, Any?> ?: continue
            people[name] = Person(name, p.str("display_name") ?: name, p.str("avatar").orEmpty())
            if (ready) Bundle.of(p.map("keys"))?.let { pin(name, it) }
        }
        val cid = raw.str("id").orEmpty()
        val members = raw.list("members")?.map { it.toString() } ?: emptyList()
        @Suppress("UNCHECKED_CAST") val events = (raw.list("events") ?: emptyList()).mapNotNull { it as? Map<String, Any?> }
        var st = when (raw.str("kind")) {
            "secret" -> secretState(raw, members, people)
            "group" -> E2ee.groupState(cid, events, members, if (ready) ::check else null).let { ConvState(it.members, it.ok, it.problem, it.admin, title = it.title) }
            "self" -> ConvState(members, members.size == 1 && members[0] == user, "")
            else -> ConvState(members, members.size == 2 && user in members, "")
        }
        if (!raw.list("gone").isNullOrEmpty()) st = st.copy(problem = "This account no longer exists.")
        val shell = Conv(raw, st, people, null)
        if (shell.kind == "group" && st.title != null && ready) runCatching {
            val t = st.title ?: return@runCatching
            val k = key(shell, t.long("v") ?: 0)
            val name = String(Crypto.unseal(k, Box.of(t.map("title")), E2ee.titleAad(cid, t.long("n") ?: 0)), Charsets.UTF_8).take(100)
            st = st.copy(name = name)
        }
        val c = Conv(raw, st, people, null)
        return Conv(raw, st, people, raw.map("last")?.let { decrypt(c, it) })
    }

    private fun secretState(raw: Map<String, Any?>, members: List<String>, people: Map<String, Person>): ConvState {
        val other = members.firstOrNull { it != user }.orEmpty()
        @Suppress("UNCHECKED_CAST") val devs = (raw.map("devices") ?: emptyMap()).mapValues { it.value as? Map<String, Any?> }
        val ready = _state.value == E2State.READY
        return SecretChat.state(user, members, if (ready) dev()?.id else null, devs, people[other]?.name ?: other, if (ready) ::trusted else null)
    }

    private fun merge(raw: Map<String, Any?>): Conv {
        val c = prep(raw)
        val rest = _convs.value.filter { it.id != c.id }
        _convs.value = if (c.secret && c.st.elsewhere) rest else listOf(c) + rest
        _unread.value = _convs.value.sumOf { it.unread }
        return c
    }

    suspend fun refresh() = withContext(Dispatchers.Default) {
        if (_state.value == E2State.OFF) return@withContext
        lock.withLock {
            val list = runCatching { get("/api/chat/conversations").list("conversations") }.getOrNull() ?: return@withLock
            _convs.value = list.mapNotNull { r -> @Suppress("UNCHECKED_CAST") (r as? Map<String, Any?>)?.let { runCatching { prep(it) }.getOrNull() } }
                .filter { !(it.secret && it.st.elsewhere) }
            _unread.value = _convs.value.sumOf { it.unread }
            _ready.value = true
        }
        retryQueue()
    }

    /** Checks for changes (cheap): the conversation list reloads only when the server says something changed, and the
     *  open conversation [cid] gets its new messages. */
    suspend fun pulse(cid: String? = null) {
        if (_state.value == E2State.OFF) return
        val p = runCatching { withContext(Dispatchers.IO) { get("/api/social/pulse") } }.getOrNull() ?: return
        _unread.value = (p.long("unread") ?: 0).toInt()
        val c = p.long("c") ?: 0
        if (c != pulseC || !_ready.value) { pulseC = c; if (_state.value == E2State.READY) { refresh(); if (cid != null) pull(cid) } }
        else if (queue.values.any { q -> q.value.any { it.failed } }) retryQueue()
        val l = p.long("l") ?: 0
        if (l != pulseL) { pulseL = l; if ((p.long("links") ?: 0) > 0 && _state.value == E2State.READY) checkLinks() }
    }

    /* ---- Keys ---- */

    private fun key(c: Conv, v: Long): ByteArray {
        keys[c.id + "|" + v]?.let { return it }
        val rec = c.keys.firstOrNull { it.long("v") == v }
        val raw = if (c.secret) secretKey(c, v, rec) else {
            val id = me ?: throw CryptoError("nokey")
            val w = rec?.map("wraps")?.map(user) ?: throw CryptoError("nokey")
            if (rec.map("fps")?.str(user) != id.pub.fp) throw CryptoError("oldkey")
            E2ee.unwrapKey(id.enc.private, w, c.id, v, user)
        }
        keys[c.id + "|" + v] = raw
        return raw
    }

    private fun secretKey(c: Conv, v: Long, rec: Map<String, Any?>?): ByteArray {
        val d = dev() ?: throw CryptoError("nokey")
        val w = rec?.map("wraps")?.map(user)
        if (w == null || c.devices[user]?.str("id") != d.id) throw CryptoError("nokey")
        if (rec.map("fps")?.str(user) != d.fp) throw CryptoError("oldkey")
        val by = rec.str("by").orEmpty()
        val signer = c.devices[by]
        if (signer == null || rec.str("dev") != signer.str("id") || !trusted(by, signer) || !Crypto.verify(signer.str("sig"), rec.str("dsig"), E2ee.dkeyData(rec)))
            throw CryptoError("decrypt")
        return E2ee.unwrapKey(d.enc, w, c.id, v, user)
    }

    /** Why this phone can't send here right now, or "". */
    fun sendProblem(c: Conv): String {
        if (_state.value != E2State.READY) return "Unlock private messages on this phone first."
        if (!c.st.ok) return c.st.problem
        val missing = c.st.members.filter { it != user && c.raw.map("people")?.map(it)?.map("keys") == null }
        if (missing.isNotEmpty()) return "Waiting for ${missing.joinToString(", ") { c.person(it).name }} to turn on private messages."
        val held = c.st.members.firstOrNull { it != user && Pins.blocked(pins[it]) }
        if (held != null) return "${c.person(held).name}'s security code changed. Check it before you send anything."
        return ""
    }

    private suspend fun sendKey(c: Conv): Pair<Long, ByteArray> {
        sendProblem(c).takeIf { it.isNotEmpty() }?.let { throw ApiException(it) }
        val members = c.st.members
        val last = c.keys.lastOrNull()
        if (last != null) {
            val v = last.long("v") ?: 0
            val fps = last.map("fps") ?: emptyMap()
            val fresh = if (c.secret) {
                val signer = c.devices[last.str("by")]
                signer != null && last.str("dev") == signer.str("id") && members.all { m -> c.devices[m]?.let { fps.str(m) == E2ee.devFp(it.str("enc").orEmpty(), it.str("sig").orEmpty()) } == true }
            } else {
                val lm = last.list("members")?.map { it.toString() } ?: emptyList()
                lm.size == members.size && lm.containsAll(members) && members.all { m -> pins[m]?.str("fp") == fps.str(m) } &&
                    (last.str("by") == user || check(last.str("by").orEmpty(), last.str("sig"), E2ee.keyData(last)) == "ok")
            }
            if (fresh) runCatching { return v to key(c, v) }
        }
        return rotate(c, members)
    }

    private suspend fun rotate(c: Conv, members: List<String>): Pair<Long, ByteArray> {
        val id = me ?: throw ApiException("Unlock private messages on this phone first.")
        val v = (c.keys.lastOrNull()?.long("v") ?: 0) + 1
        val recipients = LinkedHashMap<String, E2ee.Recipient>()
        for (m in members) {
            if (c.secret) {
                val d = c.devices[m]
                if (d == null || !trusted(m, d)) throw ApiException("This secret chat's device keys can't be verified.")
                recipients[m] = E2ee.Recipient(d.str("enc").orEmpty(), E2ee.devFp(d.str("enc").orEmpty(), d.str("sig").orEmpty()))
            } else {
                val p = pins[m] ?: throw ApiException("Waiting for ${c.person(m).name} to turn on private messages.")
                recipients[m] = E2ee.Recipient(p.str("enc").orEmpty(), p.str("fp").orEmpty())
            }
        }
        val (rec, raw) = E2ee.newKeyRecord(c.id, v, user, id, recipients, c.events.size, if (c.secret) dev() else null)
        val conv = withContext(Dispatchers.IO) { post("/api/chat/${c.id}/keys", mapOf("key" to rec)) }
        keys[c.id + "|" + v] = raw
        val fresh = merge(conv)
        // Carry the group's name over to the new key, so people who just joined can read it.
        val t = fresh.st.title
        if (fresh.kind == "group" && fresh.st.name.isNotEmpty() && t != null && t.long("v") != v) runCatching {
            val n = fresh.events.size.toLong()
            val ev = E2ee.newEvent(c.id, fresh.events, user, id, linkedMapOf("t" to "title", "v" to v, "title" to Crypto.seal(raw, fresh.st.name, E2ee.titleAad(c.id, n)).toMap()))
            withContext(Dispatchers.IO) { post("/api/chat/${c.id}/events", mapOf("event" to ev)) }.let { if (it.containsKey("id")) merge(it) }
        }
        return v to raw
    }

    /* ---- Messages ---- */

    private fun decrypt(c: Conv, m: Map<String, Any?>): Msg {
        val from = m.str("sender").orEmpty()
        val base = Msg(m.str("id").orEmpty(), m.long("seq") ?: 0, from, (((m["ts"] as? Number)?.toDouble() ?: 0.0) * 1000).toLong(), from == user,
            expires = (((m["expires"] as? Number)?.toDouble() ?: 0.0) * 1000).toLong())
        if (m["deleted"] == true) return base.copy(deleted = true)
        if (_state.value != E2State.READY) return base.copy(err = "locked")
        return try {
            val body = E2ee.decryptMessage(key(c, m.long("v") ?: 0), c.id, m)
            val trust = check(from, m.str("sig"), E2ee.msgData(c.id, base.id, from, m.long("v") ?: 0, m.str("iv").orEmpty(), m.str("ct").orEmpty()))
            base.copy(body = body, trust = trust)
        } catch (e: Exception) { base.copy(err = if (e.message == "oldkey" || e.message == "nokey") "keys" else "decrypt") }
    }

    private fun add(c: Conv, flow: MutableStateFlow<Thread>, rows: List<Map<String, Any?>>, older: Boolean, more: Boolean? = null, replace: Boolean = false) {
        val th = if (replace) Thread() else flow.value
        val have = th.msgs.mapTo(HashSet()) { it.id }
        val got = rows.filter { it.str("id") !in have }.map { decrypt(c, it) }
        val reacts = th.reacts.mapValues { HashMap(it.value) }.toMutableMap()
        for (m in got) {
            val re = m.body?.map("re") ?: continue
            val target = re.str("id") ?: continue
            val r = reacts.getOrPut(target) { HashMap() }
            val e = re.str("e").orEmpty()
            if (e.isNotEmpty()) r[m.from] = e else r.remove(m.from)
        }
        val fresh = got.filter { it.body?.map("re") == null }
        var msgs = if (older) fresh + th.msgs else th.msgs + fresh
        val gone = rows.filter { it["deleted"] == true }.mapNotNull { it.str("id") }.toSet()
        if (gone.isNotEmpty()) msgs = msgs.map { if (it.id in gone) it.copy(deleted = true, body = null) else it }
        val top = rows.fold(th.top) { n, r -> maxOf(n, r.long("seq") ?: 0) }
        flow.value = th.copy(msgs = msgs, reacts = reacts, top = top, loaded = true, more = more ?: th.more)
    }

    private fun flowOf(cid: String) = threads.getOrPut(cid) { MutableStateFlow(Thread()) }

    suspend fun load(cid: String) {
        val c = conv(cid) ?: return
        val d = withContext(Dispatchers.IO) { get("/api/chat/$cid/messages?limit=50") }
        @Suppress("UNCHECKED_CAST") val rows = (d.list("messages") ?: emptyList()).mapNotNull { it as? Map<String, Any?> }
        withContext(Dispatchers.Default) { add(c, flowOf(cid), rows, false, more = d["more"] == true, replace = true) }
        markRead(cid)
    }

    suspend fun older(cid: String) {
        val c = conv(cid) ?: return
        val th = flowOf(cid).value
        if (!th.more) return
        val first = th.msgs.firstOrNull()?.seq
        val d = withContext(Dispatchers.IO) { get("/api/chat/$cid/messages?limit=50" + if (first != null) "&before=$first" else "") }
        @Suppress("UNCHECKED_CAST") val rows = (d.list("messages") ?: emptyList()).mapNotNull { it as? Map<String, Any?> }
        withContext(Dispatchers.Default) { add(c, flowOf(cid), rows, true, more = d["more"] == true) }
    }

    suspend fun pull(cid: String) {
        val c = conv(cid) ?: return
        val flow = flowOf(cid)
        if (!flow.value.loaded) return load(cid)
        val last = flow.value.top
        val d = runCatching { withContext(Dispatchers.IO) { get("/api/chat/$cid/messages?after=$last&limit=100") } }.getOrNull() ?: return
        @Suppress("UNCHECKED_CAST") val rows = (d.list("messages") ?: emptyList()).mapNotNull { it as? Map<String, Any?> }
        // Messages unsent since they were shown come back in the conversation's "unsent" list.
        val unsent = (c.raw.list("unsent") ?: emptyList()).map { it.toString() }.toSet()
        withContext(Dispatchers.Default) {
            add(c, flow, rows, false)
            if (unsent.isNotEmpty() && flow.value.msgs.any { it.id in unsent && !it.deleted })
                flow.value = flow.value.copy(msgs = flow.value.msgs.map { if (it.id in unsent) it.copy(deleted = true, body = null) else it })
        }
        if (flow.value.top > last) markRead(cid)
    }

    fun markRead(cid: String) {
        val top = flowOf(cid).value.top
        val c = conv(cid) ?: return
        if (top == 0L || (c.reads[user] ?: 0) >= top) return
        _convs.value = _convs.value.map { if (it.id == cid) Conv(LinkedHashMap(it.raw).apply { put("unread", 0L); put("reads", LinkedHashMap(it.reads).apply { put(user, top) }) }, it.st, it.people, it.preview) else it }
        _unread.value = _convs.value.sumOf { it.unread }
        scope.launch { runCatching { withContext(Dispatchers.IO) { post("/api/chat/$cid/read", mapOf("seq" to top)) } } }
    }

    /** Sends a message carrying encrypted attachments ([files]: their ids, so the server removes them with it). */
    internal suspend fun postWithFiles(cid: String, body: Map<String, Any?>, files: List<String>): Map<String, Any?> = postBody(cid, body, 0, files)

    private suspend fun postBody(cid: String, body: Map<String, Any?>, attempt: Int = 0, files: List<String> = emptyList()): Map<String, Any?> {
        val c = conv(cid) ?: throw ApiException("That conversation is gone.")
        val id = me ?: throw ApiException("Unlock private messages on this phone first.")
        return try {
            val (v, k) = sendKey(c)
            val out = E2ee.encryptMessage(k, cid, user, v, id, body)
            if (files.isNotEmpty()) out["files"] = files
            val m = withContext(Dispatchers.IO) { post("/api/chat/$cid/messages", out) }.map("message") ?: throw ApiException("The server sent something unexpected")
            val now = conv(cid) ?: c
            withContext(Dispatchers.Default) { add(now, flowOf(cid), listOf(m), false) }
            if (body["re"] == null) {
                val raw = LinkedHashMap(now.raw).apply { put("last", m) }
                _convs.value = listOf(Conv(raw, now.st, now.people, decrypt(now, m))) + _convs.value.filter { it.id != cid }
            }
            m
        } catch (e: ApiException) {
            if (e.status == 409 && attempt < 2 && !(e.message ?: "").contains("attachment")) {
                merge(withContext(Dispatchers.IO) { get("/api/chat/$cid") })
                postBody(cid, body, attempt + 1, files)
            } else throw e
        }
    }

    /** Sends a text message. It shows straight away; if the phone is offline it waits and goes out when it can. */
    fun send(cid: String, text: String, extra: Map<String, Any?> = emptyMap()) {
        val t = text.take(4000)
        if (t.isBlank() && extra["a"] == null) return
        val body = LinkedHashMap<String, Any?>().apply { put("t", t); putAll(extra) }
        val local = "local-" + E2ee.newMessageId()
        queued[local] = body
        val q = queue.getOrPut(cid) { MutableStateFlow(emptyList()) }
        q.value = q.value + Msg(local, 0, user, System.currentTimeMillis(), true, body = body, pending = true)
        scope.launch { deliver(cid, local) }
    }

    private suspend fun deliver(cid: String, local: String) {
        val q = queue[cid] ?: return
        val body = queued[local] ?: return
        q.value = q.value.map { if (it.id == local) it.copy(failed = false) else it }
        try {
            postBody(cid, body)
            queued.remove(local)
            q.value = q.value.filter { it.id != local }
        } catch (e: Exception) {
            q.value = q.value.map { if (it.id == local) it.copy(failed = true, err = (e as? ApiException)?.takeIf { x -> x.status in 400..499 }?.message.orEmpty()) else it }
        }
    }

    fun retry(cid: String, local: String) { scope.launch { deliver(cid, local) } }
    fun discard(cid: String, local: String) { queued.remove(local); queue[cid]?.let { q -> q.value = q.value.filter { it.id != local } } }
    private fun retryQueue() {
        for ((cid, q) in queue) for (m in q.value) if (m.failed && m.err.isEmpty()) scope.launch { deliver(cid, m.id) }
    }

    /** A reaction, or taking yours away when it's the same one again. */
    suspend fun react(cid: String, msgId: String, emoji: String) {
        val cur = flowOf(cid).value.reacts[msgId]?.get(user)
        postBody(cid, mapOf("re" to linkedMapOf("id" to msgId, "e" to if (cur == emoji) "" else emoji)))
    }

    suspend fun unsend(cid: String, msgId: String) {
        withContext(Dispatchers.IO) { api.rawJson("DELETE", "/api/chat/$cid/messages/" + android.net.Uri.encode(msgId)) }
        val f = flowOf(cid)
        f.value = f.value.copy(msgs = f.value.msgs.map { if (it.id == msgId) it.copy(deleted = true, body = null) else it })
    }

    /** Disappearing messages: new messages vanish for everyone once they're [ttl] seconds old (0 = off). Anyone in the chat may change it. */
    suspend fun setTtl(cid: String, ttl: Long) { merge(withContext(Dispatchers.IO) { post("/api/chat/$cid/ttl", mapOf("ttl" to ttl)) }) }

    /** Opens (or makes) the listener's own encrypted Note to Self conversation. */
    suspend fun self(): Conv = merge(withContext(Dispatchers.IO) { post("/api/chat/self", emptyMap()) })

    /** Opens (or makes) the conversation with a friend (or Note to Self when [username] is you). */
    suspend fun dm(username: String): Conv = if (username == user) self() else merge(withContext(Dispatchers.IO) { post("/api/chat/dm", mapOf("username" to username)) })

    /* ---- Secret chats: one device on each side, and on this side it's this phone ---- */

    /** What this phone tells the server and the other person about its own keys, vouched for by the account key. */
    private fun deviceCard(): LinkedHashMap<String, Any?> {
        val id = me ?: throw ApiException("Unlock private messages on this phone first.")
        val d = dev() ?: throw ApiException("This phone couldn't make keys for secret chats.")
        return d.card(user, id, KeyVault.DEVICE_LABEL)
    }
    /** Starts a secret chat with a friend: readable only on this phone and on the one device they open it on (web: Chat.secret). */
    suspend fun secret(username: String): Conv = withContext(Dispatchers.IO) {
        if (_state.value != E2State.READY) throw ApiException("Unlock private messages on this phone first.")
        merge(post("/api/chat/secret", mapOf("username" to username, "device" to deviceCard())))
    }
    /** Opens a secret chat someone started, here: from now on it's readable only on this phone on this side (web: Chat.acceptSecret). */
    suspend fun acceptSecret(cid: String): Conv {
        if (_state.value != E2State.READY) throw ApiException("Unlock private messages on this phone first.")
        val raw = try { withContext(Dispatchers.IO) { post("/api/chat/$cid/accept", mapOf("device" to deviceCard())) } }
        catch (e: ApiException) { if (e.status == 409) refresh(); throw e }
        val c = merge(raw)
        runCatching { load(cid) }
        return c
    }

    /* ---- Friends, new groups and group changes ---- */

    private val _friends = MutableStateFlow<List<Person>>(emptyList())
    /** This account's friends, by name (web: Social.friends()). Only friends can be messaged or added to groups. */
    val friends: StateFlow<List<Person>> = _friends
    suspend fun loadFriends() = withContext(Dispatchers.IO) {
        val d = runCatching { get("/api/social/me") }.getOrNull() ?: return@withContext
        _friends.value = (d.list("friends") ?: emptyList()).mapNotNull { f ->
            @Suppress("UNCHECKED_CAST") val m = f as? Map<String, Any?> ?: return@mapNotNull null
            val u = m.str("username") ?: return@mapNotNull null
            Person(u, m.str("display_name") ?: u, m.str("avatar").orEmpty())
        }.sortedBy { it.name.lowercase() }
    }

    /** Makes a group with [members] (friends) and, if given, its [name] (web: Chat.group). The member list is a
     *  signed "create" event; the name is encrypted with the group's first key, so the server never sees it. */
    suspend fun group(members: List<String>, name: String): Conv {
        val id = me ?: throw ApiException("Unlock private messages on this phone first.")
        val cid = "gr_" + B64.enc(Crypto.rand(16))
        val ev = E2ee.newEvent(cid, emptyList(), user, id, linkedMapOf("t" to "create", "members" to listOf(user) + members.filter { it != user }.distinct()))
        val c = merge(withContext(Dispatchers.IO) { post("/api/chat/groups", mapOf("event" to ev)) })
        if (name.isNotBlank()) runCatching { rename(c.id, name) }
        return conv(c.id) ?: c
    }

    /** A signed change to a group, chained to the one before it (web: Chat.change). Returns null when you left it. */
    private suspend fun change(cid: String, fields: Map<String, Any?>, attempt: Int = 0): Conv? {
        val c = conv(cid) ?: throw ApiException("That conversation is gone.")
        val id = me ?: throw ApiException("Unlock private messages on this phone first.")
        return try {
            val ev = E2ee.newEvent(cid, c.events, user, id, LinkedHashMap(fields))
            val r = withContext(Dispatchers.IO) { post("/api/chat/$cid/events", mapOf("event" to ev)) }
            if (r["left"] == true) { forget(cid); null } else merge(r)
        } catch (e: ApiException) {
            if (e.status == 409 && attempt < 2) { merge(withContext(Dispatchers.IO) { get("/api/chat/$cid") }); change(cid, fields, attempt + 1) }
            else throw e
        }
    }
    suspend fun addMember(cid: String, username: String) = change(cid, mapOf("t" to "add", "user" to username))
    /** Only the group's admin can do this; the next message goes out under a new key the removed person can't open. */
    suspend fun removeMember(cid: String, username: String) = change(cid, mapOf("t" to "remove", "user" to username))
    suspend fun leave(cid: String) = change(cid, mapOf("t" to "leave"))

    /** Names (or renames) a group. The name is sealed with the current key for everyone in it (web: Chat.rename). */
    suspend fun rename(cid: String, name: String): Conv? {
        val n = name.trim().take(100)
        if (n.isEmpty()) return conv(cid)
        val (v, k) = sendKey(conv(cid) ?: throw ApiException("That conversation is gone."))
        val fresh = conv(cid) ?: throw ApiException("That conversation is gone.")
        val at = fresh.events.size.toLong()
        return change(cid, mapOf("t" to "title", "v" to v, "title" to Crypto.seal(k, n, E2ee.titleAad(cid, at)).toMap()))
    }

    /** "Clear chat": earlier messages disappear from this account's devices; everyone else keeps theirs. */
    suspend fun hide(cid: String) {
        withContext(Dispatchers.IO) { post("/api/chat/$cid/hide", emptyMap()) }
        forget(cid)
    }

    private fun forget(cid: String) {
        threads.remove(cid)
        _convs.value = _convs.value.filter { it.id != cid }
        _unread.value = _convs.value.sumOf { it.unread }
    }

    companion object {
        /** The times the server accepts (TTL_CHOICES), as the web lists them. */
        val TTLS = listOf(0L to "Off", 3600L to "1 hour", 86400L to "1 day", 604800L to "1 week", 2419200L to "4 weeks")
        fun ttlName(s: Long): String = TTLS.firstOrNull { it.first == s }?.second ?: "Off"
        val REACTIONS = listOf("❤️", "🔥", "😂", "😮", "😢", "👍")

        /** The line under a conversation's name in the list (previewText in social.js). */
        fun previewText(c: Conv, me: String): String {
            val m = c.preview
            if (c.secret && c.st.invite) return "Started a secret chat with you"
            if (m == null) return if (c.secret) "Secret chat" else if (c.kind == "self") "Write a note to yourself" else if (c.kind == "dm") "Say hello" else "New group"
            val who = if (c.kind == "self") "" else if (m.mine) "You: " else if (c.kind == "group") c.person(m.from).name.substringBefore(' ') + ": " else ""
            if (m.deleted) return who + "Unsent a message"
            if (m.err == "locked") return "Encrypted message"
            if (m.err.isNotEmpty()) return "Can't decrypt this message"
            val b = m.body ?: return ""
            b.map("re")?.let { return who + if (!it.str("e").isNullOrEmpty()) "Reacted " + it.str("e") else "Removed a reaction" }
            val f = b.map("f")
            if (m.text.isEmpty() && f != null) return who + when (f.str("kind")) { "voice" -> "Sent a voice message"; "video" -> "Sent a video"; else -> "Sent a photo" }
            val a = b.map("a")
            if (a != null && m.text.isEmpty()) return who + "Sent " + when (a.str("k")) {
                "track" -> if ((a["at"] as? Number)?.toDouble()?.let { it > 0 } == true) "a moment" else "a song"
                "album" -> "an album"; "artist" -> "an artist"; else -> "a playlist"
            }
            return who + m.text
        }
    }
}
