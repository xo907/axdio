package com.xo.axdio.data

import androidx.compose.runtime.Immutable
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/** A podcast: one the listener follows, or one found by a search. `image` is an address on the server. */
@Immutable
data class PodShow(val id: String, val title: String, val author: String, val image: String?, val about: String, val link: String,
                   val latest: Double, val count: Int, val subscribed: Boolean, val feed: String?)

@Immutable
data class PodEpisode(val id: String, val rel: String, val title: String, val date: Double, val durSec: Double, val notes: String, val image: String?)

/** Where the listener is in an episode (seconds), and whether they finished it. */
@Immutable
data class PodPlace(val pos: Double, val dur: Double, val done: Boolean)

data class PodPage(val show: PodShow, val episodes: List<PodEpisode>)

/**
 * Podcasts, as the website's player has them: followed podcasts and episodes come from the server, which reads the
 * feeds and passes the audio through (/api/podcasts/<id>/<episode>/stream), so the podcast's host never sees the phone.
 * Episodes play like audiobooks: where you were is kept per account (the same place on every device), with their own
 * speed. An episode's id in the player is "@pod:<podcast>/<episode>", as on the web.
 */
class Podcasts(private val api: Api, private val prefs: Prefs, private val scope: CoroutineScope, private val dir: java.io.File) {
    private val _shows = MutableStateFlow<List<PodShow>?>(null)
    val shows: StateFlow<List<PodShow>?> = _shows.asStateFlow()
    private val _places = MutableStateFlow<Map<String, PodPlace>>(emptyMap())
    val places: StateFlow<Map<String, PodPlace>> = _places.asStateFlow()
    /** False when the server has podcasts turned off (or is too old for them). */
    private val _available = MutableStateFlow(true)
    val available: StateFlow<Boolean> = _available.asStateFlow()
    private val _speed = MutableStateFlow(prefs.podSpeed)
    val speed: StateFlow<Float> = _speed.asStateFlow()
    private val tracks = java.util.concurrent.ConcurrentHashMap<String, Track>()
    private val notes = java.util.concurrent.ConcurrentHashMap<String, String>()
    private val pages = java.util.concurrent.ConcurrentHashMap<String, PodPage>()

    fun track(rel: String): Track? = tracks[rel]
    fun notesOf(rel: String): String = notes[rel].orEmpty()
    fun cachedPage(id: String): PodPage? = pages[id]
    fun place(rel: String): PodPlace? = _places.value[rel]

    fun setSpeed(v: Float) { prefs.podSpeed = v; _speed.value = v }

    /** Followed podcasts and where the listener is in their episodes. */
    suspend fun load() {
        val o = try { api.getPath("/api/podcasts") } catch (e: ApiException) {
            if (e.status == 403 || e.status == 404) _available.value = false
            return
        } catch (_: Exception) { return }
        _available.value = true
        _shows.value = o.optJSONArray("podcasts").objs().map(::show)
        o.optJSONObject("progress")?.let { setPlaces(it, replace = true) }
        sendUnsent()
        // Podcasts with "Download new episodes" that have something newer than last time: read them (which downloads it).
        _shows.value.orEmpty().filter { s -> auto[s.id]?.let { s.latest > it } == true }.forEach { s -> scope.launch { runCatching { page(s.id) } } }
    }

    /** By name (the iTunes podcast directory) or by a feed's address. */
    suspend fun search(q: String): List<PodShow> =
        api.getPath("/api/podcasts/search?q=" + android.net.Uri.encode(q.trim())).optJSONArray("results").objs().map(::show)

    /** A podcast with its episodes. One not followed can be opened once a search found it (`feed` reads it again then). */
    suspend fun page(id: String, feed: String? = null, fresh: Boolean = false): PodPage {
        val o = try { api.getPath("/api/podcasts/" + android.net.Uri.encode(id) + if (fresh) "?fresh=1" else "") }
            catch (e: ApiException) {
                if (e.status != 404 || feed.isNullOrEmpty()) throw e
                search(feed)
                api.getPath("/api/podcasts/" + android.net.Uri.encode(id))
            }
        return remember(o)
    }

    suspend fun follow(feed: String): PodPage {
        val p = remember(api.postPath("/api/podcasts", JSONObject().put("feed", feed)))
        load()
        return p
    }

    suspend fun unfollow(id: String) {
        api.rawJson("DELETE", "/api/podcasts/" + android.net.Uri.encode(id))
        pages.remove(id)
        if (auto.remove(id) != null) { _autoIds.value = auto.keys.toSet(); writeSaved() }
        _shows.value = _shows.value?.filter { it.id != id }
        _places.value = _places.value.filterKeys { !it.startsWith("@pod:$id/") }
    }

    /** Every episode of a followed podcast played (or none). */
    suspend fun markAll(id: String, played: Boolean) {
        val o = api.postPath("/api/podcasts/" + android.net.Uri.encode(id), JSONObject().put("played", played))
        o.optJSONObject("progress")?.let { setPlaces(it, replace = true) }
    }

    /** One episode played, or back to not started. */
    fun mark(rel: String, played: Boolean) {
        val dur = tracks[rel]?.durationSec?.takeIf { it > 0 } ?: place(rel)?.dur ?: 0.0
        send(JSONObject().put("rel", rel).apply { if (played) put("pos", dur).put("dur", dur).put("done", true) else put("clear", true) })
    }

    /** Where the listener is now (the player sends this as it plays). */
    fun save(rel: String, posSec: Double, durSec: Double, done: Boolean = false) {
        if (!isPod(rel) || prefs.guest || prefs.token.isEmpty() || posSec.isNaN()) return
        val o = JSONObject().put("rel", rel).put("pos", posSec)
        if (durSec > 0) o.put("dur", durSec)
        if (done) o.put("done", true)
        send(o)
    }

    private fun send(o: JSONObject) {
        val rel = o.optString("rel")
        // Shown at once; the server's answer replaces it.
        _places.value = if (o.optBoolean("clear")) _places.value - rel
            else _places.value + (rel to PodPlace(o.optDouble("pos", 0.0), o.optDouble("dur", place(rel)?.dur ?: 0.0), o.optBoolean("done")))
        val at = System.currentTimeMillis() / 1000
        if (saved.containsKey(rel)) { lastAt[rel] = at; tidyPlayed(keep = rel); writeSaved() }
        scope.launch {
            try {
                api.postPath("/api/podcasts/progress", o).optJSONObject("progress")?.let { setPlaces(it, replace = false, keep = rel) }
                if (unsent.remove(rel) != null) writeSaved()
                sendUnsent()                                   // the connection is back: what waited goes now
            } catch (e: Exception) {
                if (refused(e)) { if (unsent.remove(rel) != null) writeSaved(); return@launch }   // signed out, not an episode: not kept
                // No connection: kept on the phone with when it happened, and sent once the server can be reached.
                unsent[rel] = JSONObject(o.toString()).put("at", at)
                while (unsent.size > 50) unsent.keys.minByOrNull { unsent[it]?.optLong("at") ?: 0L }?.let { unsent.remove(it) }
                writeSaved()
            }
        }
    }

    // Places saved with no connection (listening to downloaded episodes offline): rel -> what to send, with "at".
    private val unsent = java.util.concurrent.ConcurrentHashMap<String, JSONObject>()
    private val sending = java.util.concurrent.atomic.AtomicBoolean(false)

    // The server answered no (4xx); anything else (no connection, the server down or restarting) is tried again later.
    private fun refused(e: Exception) = e is ApiException && e.status in 400..499

    /** Sends the places kept while offline, all at once; the server keeps a newer place from another device over them. */
    private suspend fun sendUnsent() {
        if (unsent.isEmpty() || prefs.guest || prefs.token.isEmpty() || !sending.compareAndSet(false, true)) return
        try {
            val batch = unsent.toMap()
            val ans = try { api.postPath("/api/podcasts/progress", JSONObject().put("items", JSONArray(batch.values.toList()))) }
                catch (e: Exception) { if (refused(e)) null else return }   // refused: dropped below; offline: try again later
            batch.forEach { (rel, item) -> if (unsent[rel] === item) unsent.remove(rel) }
            ans?.optJSONObject("progress")?.let { setPlaces(it, replace = false) }
            writeSaved()
        } finally { sending.set(false) }
    }

    /** Where to start an episode: a few seconds before where the listener stopped; from the top once it was finished. */
    fun startMs(rel: String): Long {
        val p = place(rel) ?: return 0
        if (p.done || p.pos < 5 || (p.dur > 0 && p.dur - p.pos < 10)) return 0
        return ((p.pos - 3) * 1000).toLong()
    }

    /** Episodes started (on any device) and not finished, newest place first, as far as the episodes are known here. */
    suspend fun inProgress(max: Int = 10): List<Track> {
        val open = _places.value.filter { (rel, p) -> !p.done && p.pos >= 5 && rel.startsWith("@pod:") }
        val want = open.keys.map { it.removePrefix("@pod:").substringBefore('/') }.distinct()
            .filter { id -> pages[id] == null && _shows.value?.any { it.id == id } == true }.take(4)
        if (want.isNotEmpty()) kotlinx.coroutines.coroutineScope { want.map { id -> async { runCatching { page(id) } } }.awaitAll() }
        return open.keys.mapNotNull { tracks[it] }.sortedByDescending { lastAt[it.rel] ?: 0L }.take(max)
    }
    private val lastAt = java.util.concurrent.ConcurrentHashMap<String, Long>()

    /** An episode the player had queued before the app restarted (its title from the player's own record). */
    fun rememberRel(rel: String, title: String, artist: String, album: String) {
        if (tracks.containsKey(rel) || !isPod(rel)) return
        tracks[rel] = Track(rel, title, "Podcasts", artist.ifEmpty { album }, album, 0, 0.0, 0.0)
    }

    fun clear() {
        _shows.value = null; _places.value = emptyMap(); pages.clear(); _available.value = true
        saved.clear(); auto.clear(); fromAuto.clear(); unsent.clear(); _autoIds.value = emptySet()
        runCatching { savedFile.delete() }
    }

    // --- Reading the server's answers ---

    // `keep`: the episode the player is in (it's marked played in its last seconds, so it isn't taken away under it).
    private fun setPlaces(o: JSONObject, replace: Boolean, keep: String? = null) {
        val m = if (replace) HashMap() else HashMap(_places.value)
        for (k in o.keys()) {
            val p = o.optJSONObject(k)
            if (p == null) { m.remove(k); continue }
            m[k] = PodPlace(p.optDouble("pos", 0.0), p.optDouble("dur", 0.0).takeIf { !it.isNaN() } ?: 0.0, p.optBoolean("done"))
            lastAt[k] = p.optLong("at")
        }
        // Places still waiting to be sent are newer than what the server had: they stay until the server has them.
        if (replace) unsent.forEach { (k, u) ->
            if (u.optBoolean("clear")) m.remove(k) else m[k] = PodPlace(u.optDouble("pos", 0.0), u.optDouble("dur", m[k]?.dur ?: 0.0), u.optBoolean("done"))
        }
        _places.value = m
        if (saved.isNotEmpty()) { tidyPlayed(keep); writeSaved() }
    }

    private fun show(o: JSONObject) = PodShow(
        id = o.optString("id"), title = o.optString("title").ifEmpty { "Untitled podcast" }, author = o.optString("author"),
        image = o.optString("image").takeIf { it.isNotEmpty() }, about = o.optString("about"), link = o.optString("link"),
        latest = o.optDouble("latest", 0.0).takeIf { !it.isNaN() } ?: 0.0, count = o.optInt("count"),
        subscribed = o.optBoolean("subscribed"), feed = o.optString("feed").takeIf { it.isNotEmpty() },
    )

    private fun remember(o: JSONObject): PodPage {
        val s = show(o)
        val eps = o.optJSONArray("episodes").objs().map { e ->
            PodEpisode(id = e.optString("id"), rel = e.optString("rel"), title = e.optString("title").ifEmpty { "Untitled episode" },
                date = e.optDouble("date", 0.0).takeIf { !it.isNaN() } ?: 0.0, durSec = e.optDouble("dur", 0.0).takeIf { !it.isNaN() } ?: 0.0,
                notes = e.optString("notes"), image = e.optString("image").takeIf { it.isNotEmpty() })
        }.filter { isPod(it.rel) }
        eps.forEach { e ->
            (e.image ?: s.image)?.let { api.extCovers[e.rel] = it }
            notes[e.rel] = e.notes
            tracks[e.rel] = Track(rel = e.rel, title = e.title, artist = "Podcasts", displayArtist = s.title, album = s.title,
                trackNo = 0, durationSec = e.durSec, added = e.date, cover = e.image ?: s.image)
        }
        return PodPage(s, eps).also { pages[s.id] = it; autoFetch(it) }
    }

    private fun JSONArray?.objs(): List<JSONObject> = this?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) } }.orEmpty()

    // --- Episodes downloaded to the phone ---
    // The audio sits in the app's downloads with the songs (see Downloads.kt); what's kept here is what's needed to show
    // and resume those episodes with no connection: their details, where you were in them, and which podcasts
    // download new episodes by themselves. All of it stays on this phone.

    /** Set by the app: puts episodes in the downloads, and takes them out again. */
    var downloader: ((List<String>) -> Unit)? = null
    var remover: ((List<String>) -> Unit)? = null
    private val savedFile get() = java.io.File(dir, "podcast_episodes.json")
    private val saved = java.util.concurrent.ConcurrentHashMap<String, JSONObject>()
    /** Podcasts set to download new episodes: id -> date of the newest episode already looked at. */
    private val auto = java.util.concurrent.ConcurrentHashMap<String, Double>()
    /** Episodes that came down by themselves (removed again once played). */
    private val fromAuto: MutableSet<String> = java.util.concurrent.ConcurrentHashMap.newKeySet()
    private val _autoIds = MutableStateFlow<Set<String>>(emptySet())
    val autoIds: StateFlow<Set<String>> = _autoIds.asStateFlow()

    init { runCatching { readSaved() } }

    /** Saves episodes on the phone (they must have been seen on their podcast's page). */
    fun download(rels: List<String>, byItself: Boolean = false) {
        val ok = rels.filter { isPod(it) && tracks.containsKey(it) }
        if (ok.isEmpty()) return
        ok.forEach { rel ->
            val t = tracks[rel]!!
            saved[rel] = JSONObject().put("title", t.title).put("show", t.album).put("cover", t.cover.orEmpty())
                .put("date", t.added).put("dur", t.durationSec).put("notes", notes[rel].orEmpty())
            if (byItself) fromAuto.add(rel) else fromAuto.remove(rel)
        }
        writeSaved()
        downloader?.invoke(ok)
    }

    fun removeDownload(rels: List<String>) {
        remover?.invoke(rels)
        rels.forEach { saved.remove(it); fromAuto.remove(it) }
        writeSaved()
    }

    /** Forgets episodes that are no longer in the downloads (removed from the Downloads page, or all at once). */
    fun keepOnly(downloaded: Set<String>) {
        val gone = saved.keys.filter { it !in downloaded }
        if (gone.isEmpty()) return
        gone.forEach { saved.remove(it); fromAuto.remove(it) }
        writeSaved()
    }

    fun autoOn(id: String) = auto.containsKey(id)

    /** "Download new episodes": from now on, new episodes come down by themselves; the newest one now, if it isn't played. */
    fun setAuto(id: String, on: Boolean) {
        if (on) {
            val eps = pages[id]?.episodes.orEmpty()
            auto[id] = eps.maxOfOrNull { it.date } ?: 0.0
            eps.maxByOrNull { it.date }?.takeIf { place(it.rel)?.done != true }?.let { download(listOf(it.rel), byItself = true) }
        } else auto.remove(id)
        _autoIds.value = auto.keys.toSet()
        writeSaved()
    }

    // Up to three episodes newer than last time, not yet played.
    private fun autoFetch(p: PodPage) {
        val since = auto[p.show.id] ?: return
        val newest = p.episodes.maxOfOrNull { it.date } ?: return
        if (newest <= since) return
        auto[p.show.id] = newest
        val fresh = p.episodes.filter { it.date > since && place(it.rel)?.done != true }.sortedByDescending { it.date }.take(3)
        if (fresh.isNotEmpty()) download(fresh.map { it.rel }, byItself = true) else writeSaved()
    }

    // Episodes that came down by themselves go again once they're played.
    private fun tidyPlayed(keep: String? = null) {
        val done = fromAuto.filter { it != keep && _places.value[it]?.done == true }
        if (done.isNotEmpty()) removeDownload(done)
    }

    private fun readSaved() {
        val f = savedFile
        if (!f.exists()) return
        val o = JSONObject(f.readText())
        o.optJSONObject("episodes")?.let { eps ->
            for (rel in eps.keys()) {
                val e = eps.optJSONObject(rel) ?: continue
                if (!isPod(rel)) continue
                saved[rel] = e
                val cover = e.optString("cover").takeIf { it.isNotEmpty() }
                cover?.let { api.extCovers[rel] = it }
                notes[rel] = e.optString("notes")
                val show = e.optString("show")
                tracks[rel] = Track(rel = rel, title = e.optString("title").ifEmpty { "Untitled episode" }, artist = "Podcasts", displayArtist = show,
                    album = show, trackNo = 0, durationSec = e.optDouble("dur", 0.0), added = e.optDouble("date", 0.0), cover = cover)
            }
        }
        o.optJSONObject("auto")?.let { a -> for (k in a.keys()) auto[k] = a.optDouble(k, 0.0) }
        o.optJSONArray("byItself")?.let { a -> for (i in 0 until a.length()) fromAuto.add(a.optString(i)) }
        // Where you were in them, for listening with no connection (the server's places replace these once it answers).
        o.optJSONObject("places")?.let { pl ->
            val m = HashMap<String, PodPlace>()
            for (k in pl.keys()) pl.optJSONObject(k)?.let { p ->
                m[k] = PodPlace(p.optDouble("pos", 0.0), p.optDouble("dur", 0.0), p.optBoolean("done")); lastAt[k] = p.optLong("at")
            }
            _places.value = m
        }
        o.optJSONObject("unsent")?.let { u -> for (k in u.keys()) if (isPod(k)) u.optJSONObject(k)?.let { unsent[k] = it } }
        _autoIds.value = auto.keys.toSet()
    }

    private val writeLock = Any()
    private fun writeSaved() {
        val o = JSONObject()
        val eps = JSONObject(); saved.forEach { (k, v) -> eps.put(k, v) }
        val a = JSONObject(); auto.forEach { (k, v) -> a.put(k, v) }
        val pl = JSONObject()
        saved.keys.forEach { rel -> _places.value[rel]?.let { p -> pl.put(rel, JSONObject().put("pos", p.pos).put("dur", p.dur).put("done", p.done).put("at", lastAt[rel] ?: 0L)) } }
        val un = JSONObject(); unsent.forEach { (k, v) -> un.put(k, v) }
        o.put("episodes", eps).put("auto", a).put("byItself", JSONArray(fromAuto.toList())).put("places", pl).put("unsent", un)
        val text = o.toString()
        scope.launch(kotlinx.coroutines.Dispatchers.IO) {
            synchronized(writeLock) {
                runCatching {
                    val tmp = java.io.File(dir, "podcast_episodes.json.tmp")
                    tmp.writeText(text); tmp.renameTo(savedFile)
                }
            }
        }
    }

    companion object {
        fun isPod(rel: String?) = rel?.startsWith("@pod:") == true
        /** The podcast an episode belongs to. */
        fun showOf(rel: String) = rel.removePrefix("@pod:").substringBefore('/')
        /** Where the server passes an episode's audio through. */
        fun streamPath(rel: String): String {
            val (pid, eid) = rel.removePrefix("@pod:").split('/', limit = 2).let { it[0] to it.getOrElse(1) { "" } }
            return "/api/podcasts/" + android.net.Uri.encode(pid) + "/" + android.net.Uri.encode(eid) + "/stream"
        }
    }
}
