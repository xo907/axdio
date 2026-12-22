package com.xo.axdio.playback

import android.content.Context
import android.database.ContentObserver
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import com.xo.axdio.AxdioApp
import com.xo.axdio.data.ApiException
import com.xo.axdio.data.Track
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/** What another device (or this one) says it's playing. Times are in seconds; `at` is the server's clock. */
data class DevState(
    val playing: Boolean = false, val rel: String = "", val pos: Double = 0.0, val dur: Double = 0.0, val volume: Double = 1.0,
    val muted: Boolean = false, val shuffle: Boolean = false, val repeat: Int = 0, val remote: Boolean = false, val at: Double = 0.0,
    val can: List<String> = emptyList(), val title: String = "", val artist: String = "", val album: String = "", val item: JSONObject? = null,
)

data class Device(val id: String, val name: String, val kind: String, val me: Boolean, val active: Boolean, val st: DevState)

data class ConnectView(val devices: List<Device> = emptyList(), val active: String = "", val skewMs: Long = 0, val ok: Boolean = false)

/**
 * Connect: the account's phones and computers see each other (Axdio 2.23). This phone reports what it plays (at once
 * when something changes) and hears about the others through a long poll; they can control it (play, pause, skip, seek,
 * volume, or play something else here), and while one of them plays, the app shows it and controls it
 * ([PlayerConnection]). Runs with [PlaybackService], which is there while the app is open or music plays.
 */
object Connect {
    private val CAN = listOf("play", "pause", "toggle", "next", "prev", "seek", "volume", "mute", "shuffle", "repeat", "play_rels", "transfer_playback")
    private val app get() = AxdioApp.instance
    private val sp by lazy { app.getSharedPreferences("connect", Context.MODE_PRIVATE) }
    private val main = Handler(Looper.getMainLooper())
    private var scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    val id: String by lazy { sp.getString("id", null) ?: ("and_" + java.util.UUID.randomUUID().toString().take(10)).also { sp.edit().putString("id", it).apply() } }
    val name: String get() = sp.getString("name", null)?.takeIf { it.isNotBlank() } ?: defaultName()
    fun rename(n: String) { sp.edit().putString("name", n.trim().take(60)).apply(); soon() }
    private fun defaultName(): String {
        val m = Build.MODEL.orEmpty(); val b = Build.MANUFACTURER.orEmpty().replaceFirstChar { it.uppercase() }
        return (if (m.startsWith(b, ignoreCase = true)) m else "$b $m").trim().ifEmpty { "Android phone" }
    }

    private val _view = MutableStateFlow(ConnectView())
    val view: StateFlow<ConnectView> = _view.asStateFlow()

    /** The app is showing (and controlling) another device: this one says it plays nothing. */
    @Volatile var showingOther = false
        set(v) { if (field != v) { field = v; soon() } }

    private var player: Player? = null
    private var resolve: (MediaItem) -> MediaItem = { it }
    private var rev = -1L
    private var running = false
    private var soonJob: Job? = null
    private var beating = false
    private var again = false
    private var lastVolume = -1
    private val am by lazy { app.getSystemService(AudioManager::class.java) }
    private val volumeWatch = object : ContentObserver(main) { override fun onChange(selfChange: Boolean) = soon() }
    private val listener = object : Player.Listener {
        override fun onEvents(p: Player, events: Player.Events) {
            if (events.containsAny(Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_POSITION_DISCONTINUITY,
                    Player.EVENT_SHUFFLE_MODE_ENABLED_CHANGED, Player.EVENT_REPEAT_MODE_CHANGED, Player.EVENT_PLAY_WHEN_READY_CHANGED)) soon()
        }
    }

    fun start(p: Player, resolver: (MediaItem) -> MediaItem) {
        player = p; resolve = resolver
        p.addListener(listener)
        if (running) return
        running = true
        scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
        runCatching { app.contentResolver.registerContentObserver(Settings.System.CONTENT_URI, true, volumeWatch) }
        scope.launch { while (isActive) { beat(); delay(if (player?.isPlaying == true) 5_000 else 15_000) } }
        scope.launch { loop() }
    }

    fun stop() {
        player?.removeListener(listener); player = null
        running = false
        runCatching { app.contentResolver.unregisterContentObserver(volumeWatch) }
        scope.coroutineContext[Job]?.cancel()
        _view.value = ConnectView()
    }

    /** Tell the others soon (changes come in bursts: a new song is a pause, a load and a play). */
    fun soon() {
        if (!running) return
        soonJob?.cancel()
        soonJob = scope.launch { delay(150); beat() }
    }

    private fun canTalk() = app.prefs.signedIn

    private fun volume(): Double {
        val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        return am.getStreamVolume(AudioManager.STREAM_MUSIC).toDouble() / max
    }

    private fun state(): JSONObject {
        val p = player
        val item = p?.currentMediaItem
        val show = p != null && item != null && !showingOther
        val o = JSONObject()
            .put("playing", show && (p!!.isPlaying || (p.playWhenReady && p.playbackState == Player.STATE_BUFFERING)))
            .put("rel_path", if (show) item!!.mediaId else "")
            .put("currentTime", if (show) p!!.currentPosition.coerceAtLeast(0) / 1000.0 else 0.0)
            .put("duration", if (show && p!!.duration > 0) p.duration / 1000.0 else 0.0)
            .put("volume", volume()).put("muted", am.getStreamVolume(AudioManager.STREAM_MUSIC) == 0)
            .put("shuffle", p?.shuffleModeEnabled == true)
            .put("repeat", when (p?.repeatMode) { Player.REPEAT_MODE_ALL -> 1; Player.REPEAT_MODE_ONE -> 2; else -> 0 })
            .put("remote", showingOther).put("can", JSONArray(CAN))
        if (show) {
            val md = item!!.mediaMetadata
            val t = app.repo.trackFor(item.mediaId)
            val tr = JSONObject().put("title", t?.title ?: md.title?.toString().orEmpty()).put("artist", t?.displayArtist ?: md.artist?.toString().orEmpty())
                .put("album", t?.album ?: md.albumTitle?.toString().orEmpty())
            t?.item?.let { runCatching { tr.put("item", JSONObject(it)) } }
            o.put("track", tr)
        }
        return o
    }

    suspend fun beat() {
        if (!running || !canTalk()) return
        if (beating) { again = true; return }
        beating = true
        try {
            val d = app.api.postPath("/api/devices/heartbeat", JSONObject().put("device_id", id).put("device_name", name).put("kind", "android").put("state", state()))
            take(d)
        } catch (e: Exception) { /* offline */ }
        beating = false
        if (again) { again = false; beat() }
    }

    private suspend fun loop() {
        var fails = 0
        while (scope.isActive) {
            if (!canTalk()) { delay(5_000); continue }
            try {
                take(app.api.getPath("/api/devices/wait?device_id=" + Uri.encode(id) + "&rev=$rev"))
                fails = 0
            } catch (e: ApiException) {
                if (e.status == 403 || e.status == 404) { _view.value = ConnectView(); delay(300_000) }    // Connect is off on this server
                else delay(minOf(15_000L, 1000L shl minOf(4, fails++)))
            } catch (e: Exception) {
                delay(minOf(15_000L, 1000L shl minOf(4, fails++)))
            }
        }
    }

    /** A view of the account's devices from the server, with any commands for this one. */
    fun take(d: JSONObject) {
        val now = d.optDouble("now", 0.0)
        val skew = if (now > 0) (now * 1000).toLong() - System.currentTimeMillis() else _view.value.skewMs
        d.optJSONArray("commands")?.let { a -> for (i in 0 until a.length()) a.optJSONObject(i)?.let { run(it, skew) } }
        val arr = d.optJSONArray("devices") ?: return
        if (d.has("rev")) rev = d.optLong("rev")
        _view.value = ConnectView((0 until arr.length()).mapNotNull { i -> arr.optJSONObject(i)?.let(::device) }, d.optString("active"), skew, true)
    }

    private fun device(o: JSONObject): Device {
        val s = o.optJSONObject("state") ?: JSONObject()
        val tr = s.optJSONObject("track") ?: JSONObject()
        val can = s.optJSONArray("can")?.let { a -> (0 until a.length()).map { a.optString(it) } }.orEmpty()
        return Device(o.optString("id"), o.optString("name"), o.optString("kind"), o.optBoolean("me"), o.optBoolean("is_active"),
            DevState(s.optBoolean("playing"), s.optString("rel_path"), s.optDouble("currentTime", 0.0).orZero(), s.optDouble("duration", 0.0).orZero(),
                s.optDouble("volume", 1.0).orZero(), s.optBoolean("muted"), s.optBoolean("shuffle"), s.optInt("repeat"), s.optBoolean("remote"),
                s.optDouble("at", 0.0).orZero(), can, tr.optString("title"), tr.optString("artist"), tr.optString("album"), tr.optJSONObject("item")))
    }
    private fun Double.orZero() = if (isNaN()) 0.0 else this

    /** The server's clock now, in seconds. */
    fun serverNow() = (System.currentTimeMillis() + _view.value.skewMs) / 1000.0

    /** Where a device's song is now. */
    fun posOf(s: DevState): Double {
        var p = s.pos
        if (s.playing) p += maxOf(0.0, serverNow() - s.at)
        return if (s.dur > 0) minOf(p, s.dur) else p
    }

    /** A device's song as a track of the app (a source's song from what the device said about it). */
    fun trackOf(s: DevState): Track? {
        if (s.rel.isEmpty()) return null
        app.repo.trackFor(s.rel)?.let { return it }
        s.item?.let { app.repo.sources.fromItem(it)?.let { t -> return t } }
        if (s.rel.startsWith("@") && s.title.isNotEmpty()) { app.repo.sources.remember(s.rel, s.title, s.artist, s.album); return app.repo.trackFor(s.rel) }
        return null
    }

    /** Shown at once: what a command to a device will do (it says what it really did when it has done it). */
    fun expect(id: String, change: (DevState) -> DevState) {
        val v = _view.value
        _view.value = v.copy(devices = v.devices.map { if (it.id == id) it.copy(st = change(it.st)) else it })
    }

    /** Ask another device to do something. Returns an error to show, or null. */
    suspend fun command(target: String, type: String, args: JSONObject = JSONObject()): String? = try {
        args.put("target", target).put("type", type).put("from", id)
        take(app.api.postPath("/api/devices/command", args)); null
    } catch (e: ApiException) {
        if (e.status == 404) { val v = _view.value; _view.value = v.copy(devices = v.devices.filter { it.id != target }) }
        e.message
    } catch (e: Exception) { "Couldn't reach the server" }

    suspend fun transfer(target: String, t: Track, posSec: Double): Boolean = try {
        val pb = JSONObject().put("playing", true).put("rel_path", t.rel).put("currentTime", posSec)
        t.item?.let { runCatching { pb.put("item", JSONObject(it)) } }
        app.api.postPath("/api/devices/transfer", JSONObject().put("target_device_id", target).put("playback", pb)).optBoolean("success")
    } catch (e: Exception) { false }

    // --- Doing what another device asks ---
    private fun run(c: JSONObject, skew: Long) {
        val p = player ?: return
        val at = c.optDouble("at", 0.0)
        if (at > 0 && System.currentTimeMillis() + skew - at * 1000 > 60_000) return     // waited too long: not what anyone wants now
        val k = c.optString("type")
        if (k == "pause" && showingOther) return
        onLocal?.invoke()
        when (k) {
            "play" -> { if (p.playbackState == Player.STATE_IDLE) p.prepare(); if (p.playbackState == Player.STATE_ENDED) p.seekTo(0); p.play() }
            "pause" -> { if (p.playWhenReady) { if (c.optString("why") == "elsewhere" && com.xo.axdio.party.Party.active) com.xo.axdio.party.Party.hold() else p.pause(); if (c.optString("why") == "elsewhere") app.repo.toast("Playing on ${nameOf(c.optString("from"))} now") } }
            "toggle" -> if (p.playWhenReady) p.pause() else { if (p.playbackState == Player.STATE_IDLE) p.prepare(); p.play() }
            "next" -> p.seekToNext()
            "prev" -> p.seekToPrevious()
            "seek" -> p.seekTo((c.optDouble("pos", 0.0) * 1000).toLong().coerceAtLeast(0))
            "volume" -> setVolume(c.optDouble("volume", 1.0))
            "mute" -> if (c.optBoolean("on")) { lastVolume = am.getStreamVolume(AudioManager.STREAM_MUSIC); setVolume(0.0) }
                      else if (am.getStreamVolume(AudioManager.STREAM_MUSIC) == 0) setVolume(if (lastVolume > 0) lastVolume.toDouble() / am.getStreamMaxVolume(AudioManager.STREAM_MUSIC) else 0.5)
            "shuffle" -> p.shuffleModeEnabled = c.optBoolean("on")
            "repeat" -> p.repeatMode = when (c.optInt("mode")) { 1 -> Player.REPEAT_MODE_ALL; 2 -> Player.REPEAT_MODE_ONE; else -> Player.REPEAT_MODE_OFF }
            "play_rels" -> {
                val items = c.optJSONObject("items")
                val rels = c.optJSONArray("rels")?.let { a -> (0 until a.length()).map { a.optString(it) } }.orEmpty()
                val tracks = rels.mapNotNull { r -> app.repo.trackFor(r) ?: items?.optJSONObject(r)?.let { app.repo.sources.fromItem(it) } }
                if (tracks.isEmpty()) { app.repo.toast("That isn't in the library here"); return }
                val first = c.optInt("index", -1).let { i -> if (i in rels.indices) tracks.indexOfFirst { it.rel == rels[i] } else -1 }
                val shuffle = c.optBoolean("shuffle")
                playList(tracks, if (first >= 0) first else if (shuffle) tracks.indices.random() else 0, 0, shuffle)
            }
            "transfer_playback" -> {
                val pb = c.optJSONObject("playback") ?: return
                val rel = pb.optString("rel_path")
                val t = app.repo.trackFor(rel) ?: pb.optJSONObject("item")?.let { app.repo.sources.fromItem(it) } ?: return
                val album = if (t.src == null) app.repo.library.value.album(t.albumKey)?.tracks else null
                val list = album?.takeIf { l -> l.any { it.rel == t.rel } } ?: listOf(t)
                playList(list, list.indexOfFirst { it.rel == t.rel }.coerceAtLeast(0), (pb.optDouble("currentTime", 0.0) * 1000).toLong(), p.shuffleModeEnabled, pb.optBoolean("playing", true))
                app.repo.toast("Playback moved to this phone")
            }
        }
        soon()
    }

    /** Set by [PlayerConnection]: playing here, so the app stops showing another device. */
    var onLocal: (() -> Unit)? = null

    private fun playList(tracks: List<Track>, start: Int, posMs: Long, shuffle: Boolean, play: Boolean = true) {
        val p = player ?: return
        p.shuffleModeEnabled = shuffle
        PlaybackService.newList()
        p.setMediaItems(tracks.map { resolve(it.toMediaItem(app.api)) }, start, posMs)
        p.prepare()
        p.playWhenReady = play
    }

    private fun setVolume(v: Double) {
        val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        runCatching { am.setStreamVolume(AudioManager.STREAM_MUSIC, Math.round(v.coerceIn(0.0, 1.0) * max).toInt(), 0) }
    }

    private fun nameOf(id: String) = _view.value.devices.firstOrNull { it.id == id }?.name ?: "another device"
}
