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
class Podcasts(private val api: Api, private val prefs: Prefs, private val scope: CoroutineScope) {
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
        scope.launch {
            runCatching { api.postPath("/api/podcasts/progress", o) }.getOrNull()?.optJSONObject("progress")?.let { setPlaces(it, replace = false) }
        }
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
    }

    // --- Reading the server's answers ---

    private fun setPlaces(o: JSONObject, replace: Boolean) {
        val m = if (replace) HashMap() else HashMap(_places.value)
        for (k in o.keys()) {
            val p = o.optJSONObject(k)
            if (p == null) { m.remove(k); continue }
            m[k] = PodPlace(p.optDouble("pos", 0.0), p.optDouble("dur", 0.0).takeIf { !it.isNaN() } ?: 0.0, p.optBoolean("done"))
            lastAt[k] = p.optLong("at")
        }
        _places.value = m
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
        return PodPage(s, eps).also { pages[s.id] = it }
    }

    private fun JSONArray?.objs(): List<JSONObject> = this?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) } }.orEmpty()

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
