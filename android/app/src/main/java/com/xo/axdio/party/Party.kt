package com.xo.axdio.party

import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import com.xo.axdio.AxdioApp
import com.xo.axdio.chat.Box
import com.xo.axdio.chat.Crypto
import com.xo.axdio.chat.E2State
import com.xo.axdio.chat.Json
import com.xo.axdio.chat.map
import com.xo.axdio.data.ApiException
import com.xo.axdio.data.Podcasts
import com.xo.axdio.data.Track
import com.xo.axdio.playback.toMediaItem
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.abs
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** An emoji somebody sent, to float up the screen. [who] is "" for your own. */
data class PartyBurst(val emoji: String, val who: String)

/**
 * Listening parties, as web/app/party.js: everyone hears the same moment of the same song. The server keeps the party's
 * clock; this follows it with the phone's player, and sends the player's buttons to the party ([PartyPlayer] and
 * PlayerConnection route them here). Everything runs on the main thread, except decrypting.
 */
@OptIn(UnstableApi::class)
object Party {
    private val app get() = AxdioApp.instance
    private val me get() = app.prefs.username
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val _view = MutableStateFlow<PartyView?>(null)
    val view: StateFlow<PartyView?> = _view
    private val _live = MutableStateFlow<List<LiveParty>>(emptyList())
    /** Friends' parties one can join. */
    val live: StateFlow<List<LiveParty>> = _live
    private val _held = MutableStateFlow(false)
    /** Not listening along on this phone (paused here, a call, headphones pulled out), while the party goes on. */
    val held: StateFlow<Boolean> = _held
    private val _chat = MutableStateFlow<List<PartyEvent>>(emptyList())
    /** Everything said while the party lasts, oldest first (encrypted; see [reveal]). */
    val chat: StateFlow<List<PartyEvent>> = _chat
    private val _unread = MutableStateFlow(0)
    val unread: StateFlow<Int> = _unread
    private val _keyed = MutableStateFlow(0)
    /** Goes up when a chat key arrives: messages that couldn't be read may be readable now. */
    val keyed: StateFlow<Int> = _keyed
    private val _busy = MutableStateFlow(false)
    val busy: StateFlow<Boolean> = _busy
    private val _bursts = MutableSharedFlow<PartyBurst>(extraBufferCapacity = 16)
    val bursts: SharedFlow<PartyBurst> = _bursts

    val active: Boolean get() = _view.value != null
    /** The chat is on screen: nothing there counts as unread. */
    var reading = false
        set(v) { field = v; if (v) _unread.value = 0 }

    val spectrum = Spectrum()
    /** How far from the speakers you are on the planet, 0 to 1 (see [Distance]); read by the audio thread. */
    @Volatile var far = 0f
    private val clock = PartyClock()
    private val follower = PartyFollower()
    private var exo: ExoPlayer? = null
    private var resolve: (MediaItem) -> MediaItem = { it }
    private var loopJob: Job? = null
    private var tickJob: Job? = null
    private val seen = HashSet<String>()
    private var ids: List<String> = emptyList()          // the party's item ids, as they are in the player's list
    private var start = 0.0                              // PartyState.start last followed: another one is a seek
    private var missing: String? = null
    private var retriedAt = 0L

    private fun now() = clock.now(System.currentTimeMillis())
    private fun toast(s: String) = app.repo.toast(s)

    // --- The player (from PlaybackService) ---

    private val listener = object : Player.Listener {
        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            // The phone paused by itself (another app plays, a call, headphones pulled out): the party goes on without it,
            // and starting again here is up to whoever holds the phone.
            if (active && !playWhenReady && (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS || reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY)) _held.value = true
        }
        override fun onPlaybackStateChanged(state: Int) {
            val v = _view.value ?: return; val st = v.state; val p = exo ?: return
            // The server moves on by itself when it knows a song's length; otherwise the first player to know says so.
            if (state == Player.STATE_READY && st.dur <= 0 && p.duration > 1000 && ids.getOrNull(p.currentMediaItemIndex) == st.item) send("duration", "item" to st.item, "dur" to p.duration / 1000.0)
            if (state == Player.STATE_ENDED && st.dur <= 0 && st.playing) send("ended", "item" to st.item)
        }
    }

    fun attach(p: ExoPlayer, resolver: (MediaItem) -> MediaItem) {
        exo = p; resolve = resolver; ids = emptyList()
        p.addListener(listener)
        if (active) follow()
    }
    fun detach() { exo?.removeListener(listener); exo = null; ids = emptyList() }

    // --- Joining and leaving ---

    /** Whether there's a party already (the app was restarted, or it began on another device), and friends' parties. */
    suspend fun refresh() {
        if (app.prefs.guest || !app.prefs.signedIn) return
        try {
            val t0 = System.currentTimeMillis()
            val d = Json.obj(app.api.rawJson("GET", "/api/party"))
            _live.value = PartyView.live(d)
            val v = PartyView.of(d.map("party"))
            if (v != null) { clock.add(v.now, t0, System.currentTimeMillis()); enter(v) } else if (active) left("")
        } catch (e: CancellationException) { throw e } catch (e: Exception) { /* offline, or parties are off */ }
    }

    fun create() = begin {
        // With what's playing here, and what comes after it.
        val p = exo
        val rels = ArrayList<String>()
        if (p != null && !p.currentTimeline.isEmpty) {
            var i = p.currentMediaItemIndex
            while (i != C.INDEX_UNSET && rels.size < 50) { rels += p.getMediaItemAt(i).mediaId; i = p.currentTimeline.getNextWindowIndex(i, Player.REPEAT_MODE_OFF, p.shuffleModeEnabled) }
        }
        val songs = rels.filter { !Podcasts.isPod(it) }
        val pos = if (songs.isNotEmpty() && songs[0] == rels[0]) p!!.currentPosition / 1000.0 else 0.0
        ask("/api/party", JSONObject().put("queue", JSONArray(songs)).put("items", itemsOf(songs)).put("pos", pos))?.let { enter(it); toast("Your listening party is on. Invite your friends!") }
    }

    fun join(code: String, id: String = "") = begin {
        ask("/api/party/join", if (code.isNotEmpty()) JSONObject().put("code", code) else JSONObject().put("id", id))?.let { enter(it); toast("You joined ${it.name}") }
    }

    private fun begin(work: suspend () -> Unit) {
        if (_busy.value) return
        _busy.value = true
        scope.launch {
            try { work() } catch (e: CancellationException) { throw e } catch (e: ApiException) {
                toast(if (e.status == 404 && e.message?.startsWith("Request failed") == true) "Listening parties aren't available on this server" else e.message ?: "That didn't work")
            } catch (e: Exception) { toast("Couldn't reach the server") } finally { _busy.value = false }
        }
    }

    private suspend fun ask(path: String, body: JSONObject): PartyView? {
        val t0 = System.currentTimeMillis()
        val v = PartyView.of(Json.obj(app.api.rawJson("POST", path, body.toString())))
        if (v != null) clock.add(v.now, t0, System.currentTimeMillis())
        return v
    }

    fun leave(end: Boolean = false, say: Boolean = true) {
        val v = _view.value ?: return
        left(if (!say) "" else if (end) "You ended the party" else "You left the party")
        scope.launch { runCatching { app.api.rawJson("POST", "/api/party/${v.id}", JSONObject().put("op", if (end) "end" else "leave").toString()) } }
    }

    /** Signed out: the party belongs to the account. */
    fun signOut() { scope.launch { left(""); _live.value = emptyList() } }

    private fun enter(v: PartyView) {
        if (_view.value?.id != v.id) {
            left("")
            seen.clear(); v.feed.forEach { seen += it.id }
            _chat.value = v.feed.filter { it.kind == "chat" }
            _view.value = v
            loopJob = scope.launch { loop(v.id) }
            tickJob = scope.launch { while (true) { delay(250); tick() } }
            scope.launch { runCatching { keep(PartyView.events(Json.obj(app.api.rawJson("GET", "/api/party/${v.id}/chat")), "chat")) } }    // an older server doesn't have it
            scope.launch { if (app.chat.state.value.let { it == E2State.OFF || it == E2State.LOADING }) runCatching { app.chat.init() }; syncKey() }
        }
        apply(v)
    }

    private fun left(msg: String) {
        if (!active) return
        loopJob?.cancel(); tickJob?.cancel()
        _view.value = null; _held.value = false; _unread.value = 0; _chat.value = emptyList()
        ids = emptyList(); keys.clear(); plain.clear(); start = 0.0; missing = null; follower.reset()
        exo?.let { p ->
            if (p.playbackParameters.speed != 1f) p.setPlaybackSpeed(1f)
            // Library songs this listener doesn't have were theirs to hear in the party only.
            for (i in p.mediaItemCount - 1 downTo 0) if (app.repo.sources.isLent(p.getMediaItemAt(i).mediaId)) {
                if (i == p.currentMediaItemIndex) p.pause()
                p.removeMediaItem(i)
            }
        }
        app.repo.sources.unlend()
        if (msg.isNotEmpty()) toast(msg)
    }

    private suspend fun loop(id: String) {
        var fails = 0
        while (true) {
            try {
                val v = PartyView.of(Json.obj(app.api.rawJson("GET", "/api/party/$id/wait?rev=${_view.value?.rev ?: -1}")))
                fails = 0
                if (v != null) apply(v)
            } catch (e: CancellationException) { throw e } catch (e: Exception) {
                when ((e as? ApiException)?.status) {
                    410, 404 -> { left(if (_busy.value) "" else "The party has ended"); return }      // busy: on the way into another one
                    401, 403 -> { left(""); return }
                }
                delay(minOf(10_000L, 1000L * ++fails))
            }
        }
    }

    private fun apply(v: PartyView) {
        val old = _view.value ?: return
        if (old.id != v.id || v.rev < old.rev) return
        _view.value = v
        val fresh = v.feed.filter { seen.add(it.id) }
        keep(fresh)
        fresh.forEach { f ->
            when (f.kind) {
                "react" -> _bursts.tryEmit(PartyBurst(f.emoji, if (f.user == me) "" else v.nameOf(f.user)))
                "join" -> if (f.user != me) toast("${v.nameOf(f.user)} joined the party")
                "chat" -> if (f.user != me && !reading) _unread.value++
            }
        }
        follow()
        syncKey()
    }

    private fun keep(more: List<PartyEvent>) {
        val have = _chat.value.mapTo(HashSet()) { it.id }
        val add = more.filter { it.kind == "chat" && it.id !in have }
        if (add.isNotEmpty()) _chat.value = (_chat.value + add).sortedBy { it.at }
    }

    // --- Following ---

    /** A party's song: the library's, or one the party sent along (an External song, or one this library doesn't have). */
    fun trackOf(rel: String?): Track? {
        if (rel.isNullOrEmpty()) return null
        app.repo.trackFor(rel)?.let { return it }
        val it = _view.value?.items?.get(rel) ?: return null
        return runCatching { app.repo.sources.fromItem(JSONObject(it)) }.getOrNull()
    }

    private fun follow() {
        val p = exo ?: return; val v = _view.value ?: return; val st = v.state
        if (st.rel == null || st.item == null) { if (p.playWhenReady) p.pause(); return }
        if (trackOf(st.rel) == null) {
            if (missing != st.item) { missing = st.item; toast("This party's song isn't in the library here") }
            if (p.playWhenReady) p.pause()
            return
        }
        val target = st.posAt(now())
        val list = (listOf(PartyItem(st.item, st.rel, st.by)) + v.queue.take(60)).mapNotNull { q -> trackOf(q.rel)?.let { q to it } }
        val want = list.map { it.first.id }
        val item = { i: Int -> resolve(list[i].second.toMediaItem(app.api)) }
        val at = ids.indexOf(st.item)
        val seeked = abs(st.start - start) > 0.3
        start = st.start
        if (at < 0 || ids.size != p.mediaItemCount) {
            p.shuffleModeEnabled = false; p.repeatMode = Player.REPEAT_MODE_OFF
            if (p.playbackParameters.speed != 1f) p.setPlaybackSpeed(1f)
            p.setMediaItems(list.indices.map(item), 0, ms(if (st.playing) follower.aim(target, tick0()) else target))
            ids = want
            p.prepare()
        } else {
            // The player may already be on the next song, a moment before the party is.
            val early = p.currentMediaItemIndex == at + 1 && st.playing && st.dur > 0 && st.dur - target < 1.5
            if (!early) {
                if (p.currentMediaItemIndex != at) p.seekTo(at, ms(if (st.playing) follower.aim(target, tick0()) else target))
                else if ((seeked && abs(p.currentPosition / 1000.0 - target) > 0.35) || p.playbackState == Player.STATE_ENDED) jump(p, if (st.playing) follower.aim(target, tick0()) else target)
                if (at > 0) { p.removeMediaItems(0, at); ids = ids.drop(at) }
            }
            // What comes next changed: the same songs at the front stay (the next one is already being read).
            val base = ids.indexOf(st.item)
            val tail = ids.drop(base)
            var same = 0
            while (same < tail.size && same < want.size && tail[same] == want[same]) same++
            if (same >= 1 && !(early && same < 2)) {
                if (same < tail.size) p.removeMediaItems(base + same, p.mediaItemCount)
                if (same < want.size) p.addMediaItems((same until want.size).map(item))
                ids = ids.take(base) + want
            }
            if (p.playbackState == Player.STATE_IDLE) p.prepare()
        }
        val play = st.playing && !_held.value
        if (play && !p.playWhenReady) {
            if (abs(p.currentPosition / 1000.0 - target) > 0.35) jump(p, follower.aim(target, tick0()))
            p.play()
        } else if (!play && p.playWhenReady) { p.pause(); follower.reset(); if (!st.playing && abs(p.currentPosition / 1000.0 - target) > 0.35) jump(p, target) }
    }

    private fun ms(sec: Double) = (sec * 1000).toLong().coerceAtLeast(0)
    private fun tick0() = SystemClock.elapsedRealtime()
    private fun jump(p: ExoPlayer, to: Double) {
        if (p.playbackParameters.speed != 1f) p.setPlaybackSpeed(1f)
        p.seekTo(ms(to).let { if (p.duration > 0) it.coerceAtMost((p.duration - 200).coerceAtLeast(0)) else it })
    }

    private fun tick() {
        val p = exo ?: return; val st = _view.value?.state ?: return
        // A song that couldn't be read (the connection dropped) stops the player: it tries again, where the party is by now.
        if (st.playing && !_held.value && p.playbackState == Player.STATE_IDLE && p.mediaItemCount > 0 && tick0() - retriedAt > 3000) {
            retriedAt = tick0()
            val i = ids.indexOf(st.item)
            if (i >= 0) { p.seekTo(i, ms(follower.aim(st.posAt(now()), tick0()))); p.prepare(); p.play() } else follow()
        }
        if (!st.playing || !p.isPlaying) return
        val at = ids.getOrNull(p.currentMediaItemIndex)
        if (at != st.item) {
            // On the next song already: only while the party's is about to end.
            if (st.dur <= 0 || st.dur - st.posAt(now()) > 2) follow()
            return
        }
        when (val d = follower.tick(p.currentPosition / 1000.0, st.posAt(now()), tick0())) {
            is PartyFollower.Do.Speed -> p.setPlaybackSpeed(d.v)
            is PartyFollower.Do.Jump -> jump(p, d.to)
            PartyFollower.Do.Nothing -> Unit
        }
    }

    // --- The player's buttons, while in a party ---

    private fun control(): PartyView? {
        val v = _view.value ?: return null
        if (!v.canControl) { toast("The host controls playback in this party"); return null }
        return v
    }

    /** Listening along on this phone again. */
    fun along() { if (_held.value) { _held.value = false; follow() } }
    /** Stop listening on this phone only; the party goes on. */
    fun hold() { if (!active) return; _held.value = true; exo?.pause() }

    fun play() {
        val v = _view.value ?: return
        if (_held.value) { along(); if (v.state.playing || !v.canControl) return }
        if (v.state.playing) follow() else if (control() != null) send("resume")
    }
    fun pause() {
        val v = _view.value ?: return
        if (_held.value) return
        if (v.canControl) { if (v.state.playing) send("pause") }
        else { hold(); toast("Paused on this phone. The party goes on") }
    }
    fun toggle() { val v = _view.value ?: return; if (!v.state.playing || _held.value) play() else pause() }
    fun next() {
        val v = _view.value ?: return
        if (v.canControl || !v.canVote) { control()?.let { send("next") }; return }
        if (v.skip?.mine == true) toast("You voted to skip this song already") else vote(true)
    }
    /** A vote to skip the song playing, or [on] false to take it back. The server skips it once half the party voted. */
    fun vote(on: Boolean) {
        val v = _view.value ?: return
        val item = v.state.item ?: return
        send("skip", "item" to item, "on" to on) {
            val now = _view.value ?: return@send
            val k = now.skip
            when {
                now.state.item != item -> toast("Skipped")
                on && k != null -> toast(if (k.need > k.votes) "You voted to skip. ${k.need - k.votes} more and it's skipped" else "You voted to skip")
            }
        }
    }
    fun prev() { control()?.let { send("prev") } }
    fun seek(sec: Double) { control()?.let { send("seek", "pos" to sec) } }
    fun jump(id: String) { control()?.let { if (id != it.state.item) send("jump", "id" to id) } }
    fun remove(id: String) = send("remove", "id" to id)
    fun move(id: String, to: Int) { control()?.let { send("move", "id" to id, "to" to to) } }
    // By place in the player's list: 0 is what's playing.
    fun jumpAt(i: Int) { ids.getOrNull(i)?.let { jump(it) } }
    fun removeAt(i: Int) { ids.getOrNull(i)?.takeIf { it != _view.value?.state?.item }?.let { remove(it) } }
    fun moveAt(from: Int, to: Int) { ids.getOrNull(from)?.takeIf { it != _view.value?.state?.item }?.let { move(it, (to - 1).coerceAtLeast(0)) } }

    /** Play a song for everyone; add it when that's all one may do. */
    fun playRel(rel: String) {
        val v = _view.value ?: return
        if (Podcasts.isPod(rel)) { toast("Podcasts can't play in a party"); return }
        if (!v.canControl && v.canAdd) { addRels(listOf(rel), false); return }
        if (control() == null) return
        _held.value = false
        val title = trackOf(rel)?.title
        send("play", "rel" to rel, "items" to itemsOf(listOf(rel))) { if (title != null) toast("Playing \"$title\" for everyone") }
    }

    fun addRels(rels: List<String>, next: Boolean) {
        val v = _view.value ?: return
        if (!v.canAdd) { toast("The host is choosing the songs in this party"); return }
        val songs = rels.filter { !Podcasts.isPod(it) }.take(500)
        if (songs.isEmpty()) { toast("Podcasts can't play in a party"); return }
        send("add", "rels" to JSONArray(songs), "items" to itemsOf(songs), "next" to next) { toast(if (songs.size == 1) "Added to the party queue" else "${songs.size} songs added to the party queue") }
    }

    fun react(emoji: String) = send("react", "emoji" to emoji)
    fun settings(key: String, value: Any) = send("settings", key to value)
    fun makeHost(user: String) = send("host", "user" to user)
    fun kick(user: String) = send("kick", "user" to user) { rekey() }      // whoever left doesn't get to read on

    /** What the server needs to know about the External songs among some songs. */
    private fun itemsOf(rels: List<String>) = JSONObject().apply {
        rels.forEach { r -> trackOf(r)?.item?.let { runCatching { put(r, JSONObject(it)) } } }
    }

    private fun send(op: String, vararg data: Pair<String, Any?>, ok: () -> Unit = {}) {
        val v = _view.value ?: return
        val body = JSONObject().put("op", op)
        data.forEach { (k, x) -> body.put(k, x) }
        scope.launch {
            try { ask("/api/party/${v.id}", body)?.let { apply(it) }; ok() }
            catch (e: CancellationException) { throw e }
            catch (e: ApiException) { if (e.status == 410) { if (_view.value?.id == v.id) left("The party has ended") } else if (op != "duration" && op != "ended") toast(e.message ?: "That didn't work") }
            catch (e: Exception) { toast("Couldn't reach the server") }
        }
    }

    // --- The chat: end-to-end encrypted, as in party.js ---
    // The key is made by the host (or the first member with private messages turned on), sealed for every member, and
    // passed on to newcomers by whoever has it. A removed member means a new key.

    private val keys = ConcurrentHashMap<String, ByteArray>()
    private val plain = ConcurrentHashMap<String, String>()
    private var keying = false
    private var again = false
    private fun ctx(id: String, v: Long) = "$id|$v"
    private fun aad(id: String, v: Long, user: String) = "axdio-pchat-v1|$id|$v|$user"

    /** Whether this phone can write now: private messages are on, and the party's key is here. */
    fun canSay(): Boolean = _view.value?.let { keys.containsKey(ctx(it.id, it.keyv)) } == true

    private fun syncKey() {
        if (app.chat.state.value != E2State.READY || !active) return
        if (keying) { again = true; return }
        keying = true
        scope.launch {
            try {
                val v = _view.value ?: return@launch
                withContext(Dispatchers.Default) { v.members.forEach { app.chat.partyPin(it.user, it.keys) } }
                if (v.keyv == 0L) { if (v.isHost || v.members.none { it.host && it.keys != null }) newKey(1); return@launch }
                val c = ctx(v.id, v.keyv)
                if (!keys.containsKey(c) && v.myWrap != null) {
                    withContext(Dispatchers.Default) { app.chat.partyOpen(v.myWrap, c) }?.let { keys[c] = it; _keyed.value++ }
                }
                val raw = keys[c] ?: return@launch
                val need = v.members.filter { it.keys != null && it.user !in v.wrapped }
                if (need.isNotEmpty()) sendKey(v, v.keyv, raw, need)
            } catch (e: CancellationException) { throw e } catch (e: Exception) { /* tried again on the next update */ }
            finally { keying = false; if (again) { again = false; syncKey() } }
        }
    }

    private suspend fun newKey(ver: Long) {
        val v = _view.value ?: return
        if (v.member(me)?.keys == null) return
        val raw = Crypto.rand(32)
        keys[ctx(v.id, ver)] = raw
        sendKey(v, ver, raw, v.members.filter { it.keys != null })
        _keyed.value++
    }

    private suspend fun sendKey(v: PartyView, ver: Long, raw: ByteArray, to: List<PartyMember>) {
        val wraps = withContext(Dispatchers.Default) { to.mapNotNull { m -> app.chat.partySeal(m.user, m.keys, raw, ctx(v.id, ver))?.let { m.user to it } }.toMap() }
        if (wraps.isEmpty()) return
        try { ask("/api/party/${v.id}", JSONObject().put("op", "keys").put("v", ver).put("wraps", JSONObject(Json.stringify(wraps))))?.let { apply(it) } }
        catch (e: ApiException) { if (e.status == 409) keys.remove(ctx(v.id, ver)) }                // somebody else was faster: theirs comes with the next update
    }

    fun rekey() { scope.launch { val v = _view.value ?: return@launch; if (v.isHost && v.keyv > 0 && app.chat.state.value == E2State.READY) runCatching { newKey(v.keyv + 1) } } }

    /** Private messages were just turned on or unlocked. */
    fun chatReady() = syncKey()

    /** A message's text; null when this phone hasn't the key (yet), "" when it can't be read with it. Any thread. */
    fun reveal(e: PartyEvent): String? {
        plain[e.id]?.let { return it }
        val v = _view.value ?: return null
        val raw = keys[ctx(v.id, e.v)] ?: return null
        val text = runCatching { String(Crypto.unseal(raw, Box(e.iv, e.ct), aad(v.id, e.v, e.user)), Charsets.UTF_8).take(300) }.getOrDefault("")
        plain[e.id] = text
        return text
    }

    fun say(text: String) {
        val v = _view.value ?: return
        val t = text.trim().take(300)
        if (t.isEmpty()) return
        val raw = keys[ctx(v.id, v.keyv)]
        if (raw == null) { toast(if (app.chat.state.value == E2State.READY) "Getting the chat key from the party. Try again in a moment" else "Party chat is private: turn on private messages in Messages to join in"); return }
        val box = Crypto.seal(raw, t, aad(v.id, v.keyv, me))
        send("chat", "v" to v.keyv, "iv" to box.iv, "ct" to box.ct)
    }

    // --- For the planet ---

    /** How much of what the player has read out is heard by now, in frames (see [Spectrum]). */
    private var lag = 0.35
    private var lagItem = -1
    fun bins(): ByteArray {
        val s = spectrum; val p = exo
        if (p != null && p.isPlaying) {
            // Since the last jump: what went through the player, less how far the song has got.
            val from = flushedAt
            if (from != null && lagItem == p.currentMediaItemIndex) (s.frames.toDouble() / s.rate - (p.currentPosition / 1000.0 - from)).let { if (it in 0.0..1.5) lag += (it - lag) * 0.1 }
        }
        return s.bins(if (p?.isPlaying == true) s.frames - (lag * s.rate).toLong() else 0L)
    }
    private var flushedAt: Double? = null
    fun flushed(sampleRate: Int) {
        spectrum.flush(sampleRate)
        flushedAt = null
        scope.launch { exo?.let { flushedAt = it.currentPosition / 1000.0; lagItem = it.currentMediaItemIndex } }
    }
}
