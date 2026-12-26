package com.xo.axdio.playback

import android.content.ComponentName
import android.content.Context
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.MoreExecutors
import com.xo.axdio.data.Api
import com.xo.axdio.data.Track
import com.xo.axdio.party.Party
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import com.xo.axdio.AxdioApp

data class PlayerState(
    val connected: Boolean = false,
    val current: String? = null,       // rel path of the current song
    val playing: Boolean = false,
    val buffering: Boolean = false,
    val durationMs: Long = 0,
    val shuffle: Boolean = false,
    val repeat: Int = Player.REPEAT_MODE_OFF,
    val queue: List<String> = emptyList(),   // rel paths, in play order as shown
    val index: Int = 0,
    val hasNext: Boolean = false,
    val sleepAt: Long = 0,                   // System.currentTimeMillis() the sleep timer ends, 0 = off
    val sleepEndOfSong: Boolean = false,
    val error: String? = null,
    // Showing (and controlling) another device that's playing (Connect): its name and id, and its volume (0..1).
    val remote: String? = null,
    val remoteId: String? = null,
    val remoteVolume: Float = 1f,
)

/** The app's handle on [PlaybackService]: commands go in, a [PlayerState] comes out. */
class PlayerConnection(activityContext: Context, private val api: Api) {
    // Bound with the application context: an Activity's bindings are torn down when it's destroyed,
    // and unbinding after that throws "Service not registered".
    private val context: Context = activityContext.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var controller: MediaController? = null
    private val _local = MutableStateFlow(PlayerState())        // this phone's player
    private val _state = MutableStateFlow(PlayerState())        // what the app shows: this phone's, or another device's
    val state: StateFlow<PlayerState> = _state.asStateFlow()
    private var sleepJob: Job? = null
    private var released = false

    init {
        val token = SessionToken(context, ComponentName(context, PlaybackService::class.java))
        val future = MediaController.Builder(context, token).buildAsync()
        future.addListener({
            val c = runCatching { future.get() }.getOrNull() ?: return@addListener
            if (released) { c.release(); return@addListener }
            controller = c
            c.addListener(object : Player.Listener {
                override fun onEvents(player: Player, events: Player.Events) = publish(events)
            })
            publish()
        }, MoreExecutors.directExecutor())
        scope.launch { Connect.view.collect { refresh() } }
        Connect.onLocal = { leaveRemote() }
    }

    val positionMs: Long get() = shown?.let { (Connect.posOf(it.st) * 1000).toLong() } ?: controller?.currentPosition ?: 0
    val bufferedMs: Long get() = controller?.bufferedPosition ?: 0

    private var order: List<String> = emptyList()
    private var orderIdx = 0

    /** Told the next songs up whenever the song changes (for warming them on the server). */
    var onUpcoming: ((List<String>) -> Unit)? = null

    private fun publish(events: Player.Events? = null) {
        val c = controller ?: return
        // The queue (up to 2000 songs) only changes with these; playing, pausing and buffering leave it as it was.
        if (events == null || events.containsAny(Player.EVENT_TIMELINE_CHANGED, Player.EVENT_MEDIA_ITEM_TRANSITION,
                Player.EVENT_SHUFFLE_MODE_ENABLED_CHANGED, Player.EVENT_POSITION_DISCONTINUITY)) {
            rebuildOrder(c)
            onUpcoming?.invoke(order.drop(orderIdx + 1).take(2))
        }
        _local.value = _local.value.copy(
            connected = true,
            current = c.currentMediaItem?.mediaId,
            playing = c.isPlaying || (c.playWhenReady && c.playbackState == Player.STATE_BUFFERING),
            buffering = c.playbackState == Player.STATE_BUFFERING,
            durationMs = c.duration.takeIf { it > 0 } ?: 0,
            shuffle = c.shuffleModeEnabled,
            repeat = c.repeatMode,
            queue = order, index = orderIdx,
            hasNext = c.hasNextMediaItem(),
            error = c.playerError?.let {
                if (Recover.kind(it.errorCode, 0) == Recover.Kind.RETRY && c.playWhenReady) "Lost the connection. Trying again…"
                else "Couldn't play this song (${it.errorCodeName.removePrefix("ERROR_CODE_").lowercase().replace('_', ' ')})"
            },
        )
        refresh()
    }

    // --- Connect: showing and controlling another of the account's devices while it plays ---
    private var shown: Device? = null
    private var holdUntil = 0L

    private fun refresh() {
        val local = _local.value
        val d = pickRemote(local)
        shown = d
        Connect.showingOther = d != null
        _state.value = if (d == null) local else {
            val s = d.st
            val rel = Connect.trackOf(s)?.rel ?: s.rel
            local.copy(current = rel, playing = s.playing, buffering = false, durationMs = (s.dur * 1000).toLong(), shuffle = s.shuffle,
                repeat = when (s.repeat) { 1 -> Player.REPEAT_MODE_ALL; 2 -> Player.REPEAT_MODE_ONE; else -> Player.REPEAT_MODE_OFF },
                queue = listOf(rel), index = 0, hasNext = true, error = null,
                remote = d.name, remoteId = d.id, remoteVolume = if (s.muted) 0f else s.volume.toFloat())
        }
    }

    /** The device to show: one that plays (the account's active one first); one shown stays a while once it pauses. */
    private fun pickRemote(local: PlayerState): Device? {
        if (local.playing || System.currentTimeMillis() < holdUntil) return null
        val v = Connect.view.value
        val others = v.devices.filter { !it.me && !it.st.remote && it.st.rel.isNotEmpty() }
        val d = others.firstOrNull { it.id == v.active && it.st.playing } ?: others.firstOrNull { it.st.playing }
            ?: shown?.let { cur -> others.firstOrNull { it.id == cur.id && Connect.serverNow() - it.st.at < 900 } }
        return d?.takeIf { Connect.trackOf(it.st) != null }
    }

    /** Playing here: stop showing another device for a moment (until this phone's player has started). */
    private fun leaveRemote() { holdUntil = System.currentTimeMillis() + 5_000; refresh() }

    private fun remoteCmd(type: String, args: JSONObject = JSONObject(), expect: (DevState) -> DevState = { it }) {
        val d = shown ?: return
        if (d.st.can.isNotEmpty() && type !in d.st.can) { AxdioApp.instance.repo.toast("${d.name} can't do that"); return }
        Connect.expect(d.id, expect)
        scope.launch { Connect.command(d.id, type, args)?.let { AxdioApp.instance.repo.toast(it) } }
    }

    private fun DevState.now(playing: Boolean = this.playing) = copy(pos = Connect.posOf(this), at = Connect.serverNow(), playing = playing)

    private var volJob: Job? = null
    /** The volume of the device shown (0..1). */
    fun setRemoteVolume(v: Float) {
        val d = shown ?: return
        Connect.expect(d.id) { it.copy(volume = v.toDouble(), muted = false) }
        volJob?.cancel()
        volJob = scope.launch { delay(120); Connect.command(d.id, "volume", JSONObject().put("volume", v.toDouble())) }
    }

    /** Bring what the device shown plays here. */
    fun playHere() {
        val d = shown ?: return
        val c = controller ?: return
        val t = Connect.trackOf(d.st) ?: return
        val pos = (Connect.posOf(d.st) * 1000).toLong()
        scope.launch { Connect.command(d.id, "pause") }
        leaveRemote()
        val repo = AxdioApp.instance.repo
        val list = (if (t.src == null) repo.library.value.album(t.albumKey)?.tracks else null)?.takeIf { l -> l.any { it.rel == t.rel } } ?: listOf(t)
        c.setMediaItems(list.map { it.toMediaItem(api) }, list.indexOfFirst { it.rel == t.rel }.coerceAtLeast(0), pos)
        c.prepare(); c.play()
    }

    /** Move what's playing (here, or on the device shown) to another device. */
    fun transferTo(target: String, name: String) {
        val d = shown
        val repo = AxdioApp.instance.repo
        val t = (if (d != null) Connect.trackOf(d.st) else repo.trackFor(_local.value.current)) ?: run { repo.toast("Play something first"); return }
        val pos = if (d != null) Connect.posOf(d.st) else (controller?.currentPosition ?: 0) / 1000.0
        scope.launch {
            if (!Connect.transfer(target, t, pos)) { repo.toast("Couldn't connect to $name"); return@launch }
            if (d != null) Connect.command(d.id, "pause") else controller?.pause()
            repo.toast("Playing on $name")
        }
    }

    private fun rebuildOrder(c: MediaController) {
        val timeline = c.currentTimeline
        val order = ArrayList<String>()
        var idx = 0
        if (!timeline.isEmpty) {
            // Walk the play order (it differs from the list order while shuffling).
            var i = timeline.getFirstWindowIndex(c.shuffleModeEnabled)
            while (i != C.INDEX_UNSET && order.size < 2000) {
                if (i == c.currentMediaItemIndex) idx = order.size
                val it = c.getMediaItemAt(i)
                order += it.mediaId
                // Songs from sources the app hasn't seen this time (it restarted while they were queued).
                if (it.mediaId.startsWith("@")) com.xo.axdio.AxdioApp.instance.repo.sources.remember(it.mediaId,
                    it.mediaMetadata.title?.toString().orEmpty(), it.mediaMetadata.artist?.toString().orEmpty(), it.mediaMetadata.albumTitle?.toString().orEmpty())
                i = timeline.getNextWindowIndex(i, Player.REPEAT_MODE_OFF, c.shuffleModeEnabled)
            }
        }
        this.order = order
        orderIdx = idx
    }

    fun play(tracks0: List<Track>, start0: Int = 0, shuffle: Boolean = false, mode: String = "") {
        if (tracks0.isEmpty()) return
        // Hidden songs ("Hide song") stay out of the list; the song the list starts on still plays (picked by hand),
        // unless shuffle picks the start. A list of only hidden songs plays as it is.
        val hidden = com.xo.axdio.AxdioApp.instance.repo.user.value.hidden
        val keep = if (shuffle && start0 == 0) null else tracks0.getOrNull(start0)
        val tracks = if (hidden.isEmpty()) tracks0 else tracks0.filter { it === keep || it.rel !in hidden }.ifEmpty { tracks0 }
        val start = if (tracks === tracks0) start0 else keep?.let { k -> tracks.indexOfFirst { it === k } }?.coerceAtLeast(0) ?: 0
        if (shown != null) { playThere(tracks, start, shuffle); return }
        if (Party.active) { (if (shuffle && start == 0) tracks.random() else tracks.getOrNull(start))?.let { Party.playRel(it.rel) }; return }
        val c = controller ?: return
        holdUntil = System.currentTimeMillis() + 5_000
        PlaybackService.noteNewList(mode)
        c.shuffleModeEnabled = shuffle
        c.playWhenReady = true
        val first = if (shuffle && start == 0) tracks.indices.random() else start
        c.setMediaItems(tracks.map { it.toMediaItem(api) }, first, 0)
        c.prepare()
    }

    /** Start an endless Song Radio from a library or external song (strictly similar library + external mix). */
    fun startSongRadio(track: Track) {
        if (Party.active) { Party.playRel(track.rel); return }
        if (shown != null) {
            AxdioApp.instance.repo.toast("Starting ${track.title} radio…")
            scope.launch {
                val more = AxdioApp.instance.repo.sources.similarQueue(track, mode = "song", exclude = listOf(track.rel), excludeTitles = listOf(track.title), count = 25)
                playThere(listOf(track) + more.filter { it.rel != track.rel }, 0, false)
            }
            return
        }
        holdUntil = System.currentTimeMillis() + 5_000
        AxdioApp.instance.repo.toast("Starting ${track.title} radio…")
        PlaybackService.startSongRadio(track)
    }

    /** Podcast episodes: in the order given (no shuffle), the first from where the listener was. */
    fun playEpisodes(tracks: List<Track>, start: Int = 0) {
        if (tracks.isEmpty()) return
        val pods = com.xo.axdio.AxdioApp.instance.repo.podcasts
        val at = pods.startMs(tracks[start.coerceIn(0, tracks.size - 1)].rel)
        if (shown != null) { playThere(tracks, start, false); if (at > 0) scope.launch { delay(1500); seekTo(at) }; return }
        if (Party.active) { AxdioApp.instance.repo.toast("Podcasts can't play in a party"); return }
        val c = controller ?: return
        holdUntil = System.currentTimeMillis() + 5_000
        c.shuffleModeEnabled = false
        c.playWhenReady = true
        c.setMediaItems(tracks.map { it.toMediaItem(api) }, start.coerceIn(0, tracks.size - 1), at)
        c.prepare()
    }

    /** Back or ahead by some seconds (episodes: back 15, ahead 30). */
    fun skipBy(sec: Int) {
        val pos = positionMs + sec * 1000L
        val dur = _state.value.durationMs
        seekTo(if (dur > 0) pos.coerceIn(0, dur - 1000) else pos.coerceAtLeast(0))
    }

    fun playNext(tracks: List<Track>) {
        if (Party.active) { Party.addRels(tracks.map { it.rel }, next = true); return }
        val c = controller ?: return
        if (c.mediaItemCount == 0) { play(tracks); return }
        c.addMediaItems(c.currentMediaItemIndex + 1, tracks.map { it.toMediaItem(api) })
    }

    fun addToQueue(tracks: List<Track>) {
        if (Party.active) { Party.addRels(tracks.map { it.rel }, next = false); return }
        val c = controller ?: return
        if (c.mediaItemCount == 0) { play(tracks); return }
        c.addMediaItems(tracks.map { it.toMediaItem(api) })
    }

    /** Play a list on the device shown instead of here. */
    private fun playThere(all: List<Track>, start0: Int, shuffle: Boolean) {
        val from = if (all.size > 500) (start0 - 100).coerceIn(0, all.size - 500) else 0
        val tracks = all.subList(from, minOf(all.size, from + 500))
        val start = if (shuffle && start0 == 0) -1 else start0 - from
        val items = JSONObject()
        tracks.filter { it.item != null }.take(100).forEach { t -> runCatching { items.put(t.rel, JSONObject(t.item!!)) } }
        val first = tracks.getOrNull(start)
        remoteCmd("play_rels", JSONObject().put("rels", JSONArray(tracks.map { it.rel })).put("index", start).put("shuffle", shuffle).put("items", items)
            .put("ctx", JSONObject().put("type", "list").put("name", first?.album ?: ""))) { s ->
            if (first == null) s else s.copy(rel = first.rel, pos = 0.0, dur = first.durationSec, playing = true, at = Connect.serverNow(),
                title = first.title, artist = first.displayArtist, album = first.album, item = null)
        }
    }

    fun toggle() {
        shown?.let { d -> remoteCmd(if (d.st.playing) "pause" else "play") { it.now(!d.st.playing) }; return }
        if (Party.active) { Party.toggle(); return }
        controller?.let { if (it.playbackState == Player.STATE_ENDED) { it.seekTo(0, 0); it.play() } else if (it.isPlaying) it.pause() else { if (it.playbackState == Player.STATE_IDLE) it.prepare(); it.play() } } }
    fun next() { if (shown != null) remoteCmd("next") else if (Party.active) Party.next() else controller?.seekToNext() }
    fun prev() { if (shown != null) remoteCmd("prev") else if (Party.active) Party.prev() else controller?.seekToPrevious() }
    fun seekTo(ms: Long) {
        if (shown != null) { val sec = ms.coerceAtLeast(0) / 1000.0; remoteCmd("seek", JSONObject().put("pos", sec)) { it.copy(pos = sec, at = Connect.serverNow()) }; return }
        if (Party.active) Party.seek(ms / 1000.0) else controller?.seekTo(ms)
    }
    fun setShuffle(on: Boolean) {
        if (shown != null) { remoteCmd("shuffle", JSONObject().put("on", on)) { it.copy(shuffle = on) }; return }
        if (Party.active) AxdioApp.instance.repo.toast("The party plays its queue in order") else controller?.shuffleModeEnabled = on
    }
    fun cycleRepeat() {
        shown?.let { d -> val m = (d.st.repeat + 1) % 3; remoteCmd("repeat", JSONObject().put("mode", m)) { it.copy(repeat = m) }; return }
        if (Party.active) { AxdioApp.instance.repo.toast("The party plays its queue in order"); return }
        val c = controller ?: return
        c.repeatMode = when (c.repeatMode) { Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL; Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE; else -> Player.REPEAT_MODE_OFF }
    }

    /** Jump to a position in the play order shown in the queue. */
    fun jumpTo(orderPos: Int) {
        if (shown != null) return                       // the queue shown is the other device's song
        if (Party.active) { Party.jumpAt(orderPos); return }
        val c = controller ?: return
        val t = c.currentTimeline; if (t.isEmpty) return
        var i = t.getFirstWindowIndex(c.shuffleModeEnabled); var n = 0
        while (i != C.INDEX_UNSET) {
            if (n == orderPos) { c.seekTo(i, 0); c.play(); return }
            i = t.getNextWindowIndex(i, Player.REPEAT_MODE_OFF, c.shuffleModeEnabled); n++
        }
    }

    fun removeAt(orderPos: Int) {
        if (Party.active) { Party.removeAt(orderPos); return }
        val c = controller ?: return
        val t = c.currentTimeline; if (t.isEmpty) return
        var i = t.getFirstWindowIndex(c.shuffleModeEnabled); var n = 0
        while (i != C.INDEX_UNSET) {
            if (n == orderPos) { if (i != c.currentMediaItemIndex) c.removeMediaItem(i); return }
            i = t.getNextWindowIndex(i, Player.REPEAT_MODE_OFF, c.shuffleModeEnabled); n++
        }
    }

    /** Move a song in the queue (positions in the play order shown; only while not shuffling, when that's the list's order). */
    fun move(from: Int, to: Int) {
        if (Party.active) { Party.moveAt(from, to); return }
        val c = controller ?: return
        if (c.shuffleModeEnabled || from == to || from !in 0 until c.mediaItemCount || to !in 0 until c.mediaItemCount) return
        c.moveMediaItem(from, to)
    }

    /** Everything after the song that's playing leaves the queue. */
    fun clearUpcoming() {
        if (Party.active) { AxdioApp.instance.repo.toast("The party's queue belongs to everyone"); return }
        val c = controller ?: return
        val t = c.currentTimeline; if (t.isEmpty) return
        val after = ArrayList<Int>()
        var i = t.getNextWindowIndex(c.currentMediaItemIndex, Player.REPEAT_MODE_OFF, c.shuffleModeEnabled)
        while (i != C.INDEX_UNSET && after.size < 5000) { after += i; i = t.getNextWindowIndex(i, Player.REPEAT_MODE_OFF, c.shuffleModeEnabled) }
        after.sortedDescending().forEach { c.removeMediaItem(it) }
    }

    fun clear() { if (Party.active) return; controller?.run { stop(); clearMediaItems() } }

    /** minutes > 0: pause after that long; minutes == -1: at the end of this song; 0: off. */
    fun sleep(minutes: Int) {
        sleepJob?.cancel()
        _local.value = _local.value.copy(sleepAt = 0, sleepEndOfSong = false); refresh()
        if (minutes == 0) return
        if (minutes == -1) {
            _local.value = _local.value.copy(sleepEndOfSong = true); refresh()
            sleepJob = scope.launch {
                val start = controller?.currentMediaItem?.mediaId
                while (true) {
                    delay(500)
                    val c = controller ?: continue
                    if (c.currentMediaItem?.mediaId != start || c.duration > 0 && c.duration - c.currentPosition < 700) { if (Party.active) Party.hold() else c.pause(); break }
                }
                _local.value = _local.value.copy(sleepEndOfSong = false); refresh()
            }
            return
        }
        val end = System.currentTimeMillis() + minutes * 60_000L
        _local.value = _local.value.copy(sleepAt = end); refresh()
        sleepJob = scope.launch {
            while (System.currentTimeMillis() < end) delay(1000)
            if (Party.active) Party.hold() else controller?.pause()      // asleep here; the others listen on
            _local.value = _local.value.copy(sleepAt = 0); refresh()
        }
    }

    fun release() {
        released = true
        Connect.onLocal = null
        sleepJob?.cancel()
        controller?.release(); controller = null
        scope.coroutineContext[Job]?.cancel()
    }
}
