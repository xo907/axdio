package com.xo.axdio.data

import android.net.Uri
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
import java.text.Normalizer
import java.util.concurrent.ConcurrentHashMap

/** A plugin's catalog of music from outside the library (see "Library sources" in PLUGINS.md). */
data class Source(val id: String, val name: String, val canGet: Boolean, val album: Boolean, val artist: Boolean, val radio: Boolean)

/** An album or artist on a source. `item` is it as the source described it (JSON), given back to Get. */
data class SrcAlbum(val src: String, val id: String, val title: String, val artist: String, val artistId: String, val year: String,
                    val type: String, val cover: String?, val rels: List<String>, val item: String) {
    val kindKey get() = "album:$id"
}

data class SrcArtist(val src: String, val id: String, val name: String, val cover: String?, val listeners: String, val item: String) {
    val kindKey get() = "artist:$id"
}

/** What one source has for a search, less what the library has already. */
data class SrcResult(val source: Source, val error: String?, val songs: List<Track>, val albums: List<SrcAlbum>, val artists: List<SrcArtist>) {
    val isEmpty get() = songs.isEmpty() && albums.isEmpty() && artists.isEmpty()
}

data class SrcAlbumPage(val album: SrcAlbum, val songs: List<Track>)
data class SrcArtistPage(val artist: SrcArtist, val songs: List<Track>, val albums: List<SrcAlbum>, val singles: List<SrcAlbum>)

fun norm(s: String): String = Normalizer.normalize(s.lowercase(), Normalizer.Form.NFD)
    .replace(Regex("\\p{M}+"), "").replace(Regex("[^\\p{L}\\p{N}]+"), " ").trim()

/**
 * External music, as the website's player has it: search beyond the library, source album and artist pages, songs
 * played straight from the source, likes kept until a song arrives, and Get to bring things into the library.
 */
class Sources(private val repo: Repository) {
    private val api get() = repo.api
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    companion object { const val LENT = "_party" }

    private val _list = MutableStateFlow<List<Source>>(emptyList())
    val list: StateFlow<List<Source>> = _list.asStateFlow()
    val on get() = _list.value.isNotEmpty()

    /** Songs from sources the app has seen, by path, so the player, queue and lock screen can show them. */
    private val tracks = ConcurrentHashMap<String, Track>()
    private val _version = MutableStateFlow(0)
    val version: StateFlow<Int> = _version.asStateFlow()

    /** Songs liked before they're in the library (path → the song as the source gave it), kept with the account. */
    private val _likes = MutableStateFlow<Map<String, JSONObject>>(emptyMap())
    val likes: StateFlow<Map<String, JSONObject>> = _likes.asStateFlow()

    /** What was asked for with Get this session ("song:<id>", "album:<id>", …). */
    private val _asked = MutableStateFlow<Set<String>>(emptySet())
    val asked: StateFlow<Set<String>> = _asked.asStateFlow()

    private val searches = object : LinkedHashMap<String, List<SrcResult>>(32, 0.75f, true) {
        override fun removeEldestEntry(e: MutableMap.MutableEntry<String, List<SrcResult>>?) = size > 30
    }
    private val pages = ConcurrentHashMap<String, Any>()
    private val warmed = ConcurrentHashMap.newKeySet<String>()
    private val preloaded = ConcurrentHashMap.newKeySet<String>()

    fun source(id: String?) = _list.value.firstOrNull { it.id == id }
    fun name(id: String?) = source(id)?.name ?: "elsewhere"
    fun canGet(id: String?) = source(id)?.canGet == true

    fun track(rel: String): Track? = tracks[rel]

    suspend fun load() {
        val l = runCatching { api.getPath("/api/sources").optJSONArray("sources") }.getOrNull() ?: return
        val out = (0 until l.length()).mapNotNull { i -> l.optJSONObject(i)?.let {
            Source(it.optString("id"), it.optString("name"), it.optBoolean("get"), it.optBoolean("album"), it.optBoolean("artist"), it.optBoolean("radio"))
        } }
        if (out != _list.value) { synchronized(searches) { searches.clear() }; pages.clear() }
        _list.value = out
    }

    fun clear() {
        _list.value = emptyList(); tracks.clear(); _likes.value = emptyMap(); _asked.value = emptySet()
        synchronized(searches) { searches.clear() }; pages.clear(); api.extCovers.clear()
    }

    // --- What the library has already ---

    private var idx: Pair<Library, Map<String, List<Track>>>? = null

    /** The library's own copy of a source's song, if it has one (by path, else by title and artist). */
    fun libSong(o: JSONObject): Track? {
        val lib = repo.library.value
        o.optString("rel").takeIf { it.isNotEmpty() }?.let { r -> lib.byRel[r]?.let { return it } }
        val byTitle = idx?.takeIf { it.first === lib }?.second ?: lib.tracks.groupBy { norm(it.title) }.also { idx = lib to it }
        val a = norm(o.optJSONArray("artists")?.optString(0) ?: o.optString("artist"))
        return byTitle[norm(o.optString("title"))]?.firstOrNull { a.isEmpty() || norm(it.displayArtist).contains(a) || norm(it.artist).contains(a) }
    }

    fun libAlbum(a: SrcAlbum): Album? {
        val lib = repo.library.value
        a.rels.firstNotNullOfOrNull { lib.byRel[it] }?.let { return lib.album(it.albumKey) }
        return null
    }

    fun libArtist(name: String): Artist? = repo.library.value.artist(name)?.takeIf { it.tracks.isNotEmpty() }

    // --- Parsing what sources say ---

    private fun song(o: JSONObject): Track {
        val path = o.optString("path")
        (if (o.optString("src") == LENT) repo.library.value.byRel[path] else libSong(o))?.let { return it }
        tracks[path]?.let { return it }
        val arts = o.optJSONArray("artists")?.let { a -> (0 until a.length()).map { a.optString(it) }.filter { it.isNotEmpty() } }.orEmpty()
        val cover = o.optString("cover").takeIf { it.isNotEmpty() }
        if (cover != null) api.extCovers[path] = cover
        val t = Track(
            rel = path, title = o.optString("title").ifEmpty { "Untitled" },
            artist = arts.firstOrNull() ?: "Unknown Artist", displayArtist = arts.joinToString(", ").ifEmpty { "Unknown Artist" },
            album = o.optString("album").ifEmpty { o.optString("title") }, trackNo = o.optInt("track", 0),
            durationSec = o.optDouble("duration", 0.0).takeIf { !it.isNaN() } ?: 0.0, added = 0.0,
            src = o.optString("src"), item = o.toString(), cover = cover,
        )
        tracks[path] = t
        _version.value++
        return t
    }

    private fun album(o: JSONObject) = SrcAlbum(
        o.optString("src"), o.optString("id"), o.optString("title"), o.optString("artist"), o.optString("artist_id"),
        o.opt("year")?.toString()?.takeIf { it != "null" }.orEmpty(), o.optString("type").ifEmpty { "Album" },
        o.optString("cover").takeIf { it.isNotEmpty() },
        o.optJSONArray("rels")?.let { a -> (0 until a.length()).map { a.optString(it) } }.orEmpty(), o.toString(),
    )

    private fun artist(o: JSONObject) = SrcArtist(
        o.optString("src"), o.optString("id"), o.optString("name"), o.optString("cover").takeIf { it.isNotEmpty() },
        o.opt("listeners")?.toString()?.takeIf { it != "null" }.orEmpty(), o.toString(),
    )

    private fun JSONArray?.objs(): List<JSONObject> = this?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) } }.orEmpty()

    /** A source's song as another device described it (Connect): the same as one from a search here. */
    fun fromItem(o: JSONObject): Track? = if (o.optString("path").startsWith("@") || (o.optString("src") == LENT && o.optString("path").isNotEmpty())) song(o) else null

    /** Whether a song is one of this server's library that a listening party lends: this listener doesn't have it, and
     *  hears it while they're in the party (PARTY_LENT in server.py). */
    fun isLent(rel: String) = tracks[rel]?.src == LENT && rel !in repo.library.value.byRel

    /** Out of the party: its songs aren't this listener's any more. */
    fun unlend() { if (tracks.values.removeAll { it.src == LENT }) _version.value++ }

    /** A song registered from the player's own record of it (after the app restarts mid-queue). */
    fun remember(rel: String, title: String, artist: String, album: String) {
        if (Podcasts.isPod(rel)) { repo.podcasts.rememberRel(rel, title, artist, album); return }
        if (tracks.containsKey(rel) || !rel.startsWith("@")) return
        tracks[rel] = Track(rel, title, artist.split(", ").first(), artist, album, 0, 0.0, 0.0, src = rel.substring(1).substringBefore('/'))
        _version.value++
    }

    // --- Search and pages ---

    fun cachedSearch(q: String): List<SrcResult>? = synchronized(searches) { searches[q.trim()] }

    /** What every source has for `q`, less what the library has. Null when there are no sources or `q` is too short. */
    /** `onStep(stage, detail)` reports "asked", "received" (what came back) and "matched" (what's new) as they happen. */
    suspend fun search(q0: String, onStep: (String, String) -> Unit = { _, _ -> }): List<SrcResult>? {
        val q = q0.trim()
        if (!on || q.length < 2) return null
        cachedSearch(q)?.let { return it }
        onStep("asked", "")
        val d = api.getPath("/api/sources/search?c=2&q=" + Uri.encode(q))
        val raw = d.optJSONArray("sources").objs()
        fun count(k: String) = raw.sumOf { it.optJSONArray(k)?.length() ?: 0 }
        onStep("received", listOf(count("songs") to "song", count("albums") to "album", count("artists") to "artist")
            .filter { it.first > 0 }.joinToString(" · ") { (n, w) -> "$n ${if (n == 1) w else w + "s"}" }.ifEmpty { "Nothing more found" })
        val out = raw.mapNotNull { s ->
            val src = source(s.optString("id")) ?: Source(s.optString("id"), s.optString("name"), s.optBoolean("get"), false, false, false)
            val songs = s.optJSONArray("songs").objs().filter { libSong(it) == null }.map { song(it) }
            val albums = s.optJSONArray("albums").objs().map { album(it) }.filter { libAlbum(it) == null }
            val artists = s.optJSONArray("artists").objs().map { artist(it) }
            SrcResult(src, s.optString("error").takeIf { it.isNotEmpty() && it != "null" }, songs, albums, artists)
        }
        if (out.none { it.error != null }) synchronized(searches) { searches[q] = out }
        val newSongs = out.sumOf { r -> r.songs.count { it.isExt } }
        val skipped = count("songs") - newSongs
        onStep("matched", listOfNotNull(
            "$newSongs new ${if (newSongs == 1) "song" else "songs"}",
            out.sumOf { it.albums.size }.takeIf { it > 0 }?.let { "$it ${if (it == 1) "album" else "albums"}" },
            skipped.takeIf { it > 0 }?.let { "$it already in your library" },
        ).joinToString(" · "))
        // The first songs shown start without waiting; a search that's a link to something gets it all ready.
        val fresh = out.flatMap { it.songs }.filter { it.isExt }.take(3)
        warm(fresh)
        if (Regex("""^\s*(https?://|[\w-]+\.[a-z]{2,}/)""", RegexOption.IGNORE_CASE).containsMatchIn(q))
            fresh.forEach { preload(it) }
        return out
    }

    suspend fun albumPage(src: String, id: String): SrcAlbumPage {
        (pages["album:$src:$id"] as? SrcAlbumPage)?.let { return it }
        val d = api.getPath("/api/sources/$src/album/" + Uri.encode(id))
        val p = SrcAlbumPage(album(d.getJSONObject("album")), d.optJSONArray("songs").objs().map { song(it) })
        pages["album:$src:$id"] = p
        return p
    }

    suspend fun artistPage(src: String, id: String): SrcArtistPage {
        (pages["artist:$src:$id"] as? SrcArtistPage)?.let { return it }
        val d = api.getPath("/api/sources/$src/artist/" + Uri.encode(id))
        val p = SrcArtistPage(artist(d.getJSONObject("artist")), d.optJSONArray("songs").objs().map { song(it) },
            d.optJSONArray("albums").objs().map { album(it) }, d.optJSONArray("singles").objs().map { album(it) })
        pages["artist:$src:$id"] = p
        return p
    }

    /** The artist of that name on a source, for "More releases" on a library artist's page. */
    suspend fun findArtist(name: String): SrcArtist? {
        val n = norm(name)
        val r = runCatching { search(name) }.getOrNull() ?: return null
        // Search results drop what the library has; artists aren't dropped, so they're found here.
        return r.flatMap { it.artists }.firstOrNull { norm(it.name) == n }
    }

    /** Strictly similar library + external songs for Song Radio, infinite Autoplay, album end, or search playback. */
    suspend fun similarQueue(
        seed: Track,
        mode: String = "song",
        exclude: List<String> = emptyList(),
        excludeTitles: List<String> = emptyList(),
        albumRels: List<String> = emptyList(),
        albumTitles: List<String> = emptyList(),
        offset: Int = 0,
        count: Int = 20,
    ): List<Track> {
        val seedObj = JSONObject()
            .put("rel", seed.rel)
            .put("title", seed.title)
            .put("artist", seed.displayArtist.ifEmpty { seed.artist })
            .put("album", seed.album)
        seed.item?.let { raw -> runCatching { JSONObject(raw) }.getOrNull()?.let { seedObj.put("item", it) } }
        val body = JSONObject()
            .put("seed", seedObj)
            .put("mode", mode)
            .put("album_rels", JSONArray(albumRels))
            .put("album_titles", JSONArray(albumTitles))
            .put("exclude", JSONArray(exclude))
            .put("exclude_titles", JSONArray(excludeTitles))
            .put("count", count)
            .put("offset", offset)
            .put("include_external", on)
        val res = runCatching { api.postPath("/api/similar/queue", body) }.getOrNull() ?: return emptyList()
        val lib = repo.library.value
        val hidden = repo.user.value.hidden
        val seen = HashSet<String>()
        val out = ArrayList<Track>()
        for (row in res.optJSONArray("tracks").objs()) {
            val t = when (row.optString("kind")) {
                "external" -> row.optJSONObject("item")?.let { fromItem(it) }
                else -> row.optString("rel").takeIf { it.isNotEmpty() }?.let { lib.byRel[it] }
            } ?: continue
            if (t.rel in hidden || !seen.add(t.rel)) continue
            out += t
        }
        return out
    }

    /** Albums the library doesn't have, like a song (the source's radio of it), for Home. */
    suspend fun recommend(seed: Track, n: Int = 8): List<SrcAlbum> {
        val src = _list.value.firstOrNull { it.radio && (seed.src == null || it.id == seed.src) } ?: return emptyList()
        val key = "radio:${src.id}:${seed.rel}"
        @Suppress("UNCHECKED_CAST")
        (pages[key] as? List<SrcAlbum>)?.let { return it }
        val id = if (seed.isExt) idOf(seed) else {
            val r = runCatching { api.getPath("/api/sources/search?c=2&q=" + Uri.encode("${seed.artist} ${seed.title}")) }.getOrNull()
            val songs = r?.optJSONArray("sources").objs().firstOrNull { it.optString("id") == src.id }?.optJSONArray("songs").objs()
            val wantA = norm(seed.artist)
            val wantT = norm(seed.title)
            songs.firstOrNull { s ->
                val a = norm(s.optJSONArray("artists")?.optString(0) ?: s.optString("artist"))
                (wantA.isEmpty() || a == wantA || (wantA.length >= 4 && (a.contains(wantA) || wantA.contains(a)))) && norm(s.optString("title")) == wantT
            }?.optString("id")
        } ?: return emptyList()
        val items = runCatching { api.getPath("/api/sources/${src.id}/radio/" + Uri.encode(id)).optJSONArray("songs").objs() }.getOrDefault(emptyList())
        val seen = HashSet<String>(); val out = ArrayList<SrcAlbum>()
        for (x in items) {
            val aid = x.optString("album_id"); if (aid.isEmpty() || !seen.add(aid) || libSong(x) != null) continue
            val a = SrcAlbum(src.id, aid, x.optString("album").ifEmpty { x.optString("title") }, x.optJSONArray("artists")?.optString(0).orEmpty(),
                x.optString("artist_id"), "", "Album", x.optString("cover").takeIf { it.isNotEmpty() }, emptyList(),
                JSONObject().put("kind", "album").put("src", src.id).put("id", aid).put("title", x.optString("album")).toString())
            if (libAlbum(a) == null) out += a
            if (out.size >= n) break
        }
        pages[key] = out
        return out
    }

    fun idOf(t: Track) = t.rel.substringAfter('/')

    /** A song all ready to play: the server saves it ahead of time (the next song up, a link searched for). */
    fun preload(t: Track) {
        if (!t.isExt || !preloaded.add(t.rel)) return
        warmed.add(t.rel)
        scope.launch { runCatching { api.postPath("/api/sources/${t.src}/preload", JSONObject().put("id", idOf(t))) }.onFailure { preloaded.remove(t.rel) } }
    }

    /** Get songs ready to start without waiting (the first results shown, the next song up): at most 3 per source. */
    fun warm(songs: List<Track>) {
        songs.filter { it.isExt && warmed.add(it.rel) }.groupBy { it.src!! }.forEach { (sid, ts) ->
            scope.launch { runCatching { api.postPath("/api/sources/$sid/warm", JSONObject().put("ids", JSONArray(ts.take(3).map { idOf(it) }))) } }
        }
    }

    // --- Get ---

    fun wasAsked(kindKey: String) = kindKey in _asked.value

    /** Ask a source's plugin to bring a song, album or artist into the library. */
    fun get(src: String, item: String) {
        val o = runCatching { JSONObject(item) }.getOrNull() ?: return
        val kind = o.optString("kind").ifEmpty { "song" }
        val arts = o.optJSONArray("artists")?.let { a -> (0 until a.length()).joinToString(", ") { a.optString(it) } }.orEmpty()
        val label = when (kind) {
            "song" -> "$arts - ${o.optString("title")}"
            "album" -> (o.optString("artist").takeIf { it.isNotEmpty() }?.let { "$it - " } ?: "") + o.optString("title")
            else -> o.optString("name")
        }
        o.put("kind", kind).put("label", label)
        scope.launch {
            try {
                val r = api.postPath("/api/sources/$src/get", o)
                _asked.value = _asked.value + "$kind:${o.optString("id")}"
                repo.toast(when (kind) { "song" -> "Adding ${o.optString("title")} to your library"; "album" -> "Adding ${o.optString("title")} to your library"; else -> "Adding ${o.optString("name")}'s music to your library" })
                follow()
            } catch (e: Exception) { repo.toast("Couldn't add it to your library. Try again in a moment.") }
        }
    }

    private var followJob: Job? = null
    /** After a Get, read the library again when it changes (for half an hour). */
    private fun follow() {
        followJob?.cancel()
        followJob = scope.launch {
            val until = System.currentTimeMillis() + 30 * 60_000
            while (System.currentTimeMillis() < until) { delay(12_000); runCatching { repo.refresh() } }
        }
    }

    // --- Likes of songs not in the library yet ---

    fun isLiked(rel: String) = rel in _likes.value

    fun toggleLike(t: Track): Boolean {
        val on = !isLiked(t.rel)
        val o = runCatching { JSONObject(t.item ?: "{}") }.getOrDefault(JSONObject())
        _likes.value = if (on) _likes.value + (t.rel to o) else _likes.value - t.rel
        saveLikes()
        return on
    }

    /** From the account's preferences (sync). */
    fun likesFrom(prefs: JSONObject?) {
        val o = prefs?.optJSONObject("external_likes") ?: return
        _likes.value = o.keys().asSequence().mapNotNull { k -> o.optJSONObject(k)?.let { k to it } }.toMap()
        _likes.value.forEach { (_, v) -> if (v.optString("path").isNotEmpty()) song(v) }
    }

    private fun saveLikes() {
        if (repo.prefs.guest) return
        val o = JSONObject()
        _likes.value.forEach { (k, v) ->
            val keep = JSONObject(v.toString()); keep.remove("link"); keep.remove("rel"); keep.remove("explicit"); o.put(k, keep)
        }
        scope.launch { runCatching { api.postPath("/api/user/profile", JSONObject().put("preferences", JSONObject().put("external_likes", o))) } }
    }

    /** Songs liked before they were in the library: liked for real once they are. Returns their library paths. */
    fun arrived(): List<String> {
        val got = _likes.value.mapNotNull { (path, it) -> libSong(it)?.let { path to it.rel } }
        if (got.isEmpty()) return emptyList()
        _likes.value = _likes.value - got.map { it.first }.toSet()
        saveLikes()
        return got.map { it.second }
    }

    /** Liked songs not in the library yet, newest first. */
    fun likedTracks(): List<Track> = _likes.value.values.reversed().map { song(it) }.filter { it.isExt }
}
