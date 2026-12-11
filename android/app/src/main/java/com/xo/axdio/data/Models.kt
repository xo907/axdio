package com.xo.axdio.data

import androidx.compose.runtime.Immutable
import org.json.JSONArray
import org.json.JSONObject

/** One song. `rel` (its path inside the server's music folder) is its id everywhere in Axdio. */
@Immutable
data class Track(
    val rel: String,
    val title: String,
    val artist: String,        // the main artist, used for grouping
    val displayArtist: String, // every credited artist, as tagged
    val album: String,
    val trackNo: Int,
    val durationSec: Double,
    val added: Double,
    // A song from an external source (a plugin's catalog) rather than the library: the source's id, the song as the
    // source described it (JSON), and its artwork. Its `rel` is "@<source>/<id>", which the server streams from there.
    val src: String? = null,
    val item: String? = null,
    val cover: String? = null,
) {
    val albumKey: String get() = albumKey(artist, album)
    val isExt: Boolean get() = src != null
}

// Never changed once made (Compose can skip what shows them when they're the same).
@Immutable
data class Album(
    val key: String,
    val title: String,
    val artist: String,
    val tracks: List<Track>,
    val added: Double,
) {
    val cover: Track get() = tracks.first()
    val durationSec: Double by lazy { tracks.sumOf { it.durationSec } }
    val isSingles: Boolean get() = title.equals("Singles", ignoreCase = true)
}

@Immutable
data class Artist(
    val name: String,
    val albums: List<Album>,
    val pic: String? = null,   // the version of the artist's own picture on the server (/api/artist-picture), if it has one
) {
    val tracks: List<Track> by lazy { albums.flatMap { it.tracks } }
    val cover: Track get() = albums.first().cover
}

fun albumKey(artist: String, album: String) = "${artist.lowercase()}\u0000${album.lowercase()}"

/** The whole library, indexed for the screens. Built from /api/library/cache. */
@Immutable
class Library(val artists: List<Artist>) {
    val albums: List<Album> = artists.flatMap { it.albums }
    val tracks: List<Track> = albums.flatMap { it.tracks }
    val byRel: Map<String, Track> = tracks.associateBy { it.rel }
    val albumsByKey: Map<String, Album> = albums.associateBy { it.key }
    val artistsByName: Map<String, Artist> = artists.associateBy { it.name.lowercase() }

    val recentlyAdded: List<Album> by lazy { albums.sortedByDescending { it.added } }

    fun album(key: String) = albumsByKey[key]
    fun artist(name: String) = artistsByName[name.lowercase()]

    // Names lowercased once (searching runs with every letter typed): artist; album title and artist; song title,
    // credited artists and album.
    private val keys by lazy {
        Triple(Array(artists.size) { artists[it].name.lowercase() },
            Array(albums.size) { arrayOf(albums[it].title.lowercase(), albums[it].artist.lowercase()) },
            Array(tracks.size) { tracks[it].let { t -> arrayOf(t.title.lowercase(), t.displayArtist.lowercase(), t.album.lowercase()) } })
    }

    /** Works out the search names now (on a background thread, as the library is read), not at the first letter typed. */
    fun prepare(): Library = apply { keys }

    fun search(q: String): SearchResults {
        val n = q.trim().lowercase()
        if (n.isEmpty()) return SearchResults(emptyList(), emptyList(), emptyList())
        // 0 the whole name, 1 its start, 2 the start of a word in it, 3 anywhere in it, 99 not in it.
        fun score(l: String): Int {
            if (l == n) return 0
            if (l.startsWith(n)) return 1
            var i = l.indexOf(n)
            if (i < 0) return 99
            while (i >= 0) { if (l[i - 1] in " -([") return 2; i = l.indexOf(n, i + 1) }
            return 3
        }
        val (ak, lk, tk) = keys
        val ar = artists.indices.mapNotNull { i -> score(ak[i]).takeIf { it < 99 }?.let { artists[i] to it } }
            .sortedBy { it.second }.map { it.first }.take(8)
        val al = albums.indices.mapNotNull { i ->
            if (albums[i].isSingles) null else minOf(score(lk[i][0]), score(lk[i][1]) + 2).takeIf { it < 99 }?.let { albums[i] to it }
        }.sortedBy { it.second }.map { it.first }.take(12)
        val tr = tracks.indices.mapNotNull { i ->
            minOf(score(tk[i][0]), score(tk[i][1]) + 2, score(tk[i][2]) + 3).takeIf { it < 99 }?.let { tracks[i] to it }
        }.sortedBy { it.second }.map { it.first }.take(50)
        return SearchResults(tr, al, ar)
    }

    companion object {
        val EMPTY = Library(emptyList())

        fun parse(tree: JSONArray): Library {
            val artists = ArrayList<Artist>(tree.length())
            for (i in 0 until tree.length()) {
                val a = tree.optJSONObject(i) ?: continue
                val artistName = a.optString("artist", "Unknown Artist")
                val albumsJson = a.optJSONArray("albums") ?: continue
                val albums = ArrayList<Album>()
                for (j in 0 until albumsJson.length()) {
                    val al = albumsJson.optJSONObject(j) ?: continue
                    val name = al.optString("name", "Singles")
                    val tj = al.optJSONArray("tracks") ?: continue
                    val tracks = (0 until tj.length()).mapNotNull { k -> tj.optJSONObject(k)?.let { parseTrack(it, artistName, name) } }
                    if (tracks.isNotEmpty()) albums += Album(albumKey(artistName, name), name, artistName, tracks, tracks.maxOf { it.added })
                }
                if (albums.isNotEmpty()) artists += Artist(artistName, albums, a.optString("pic").takeIf { it.isNotEmpty() && it != "null" })
            }
            return Library(artists).prepare()
        }

        private fun parseTrack(o: JSONObject, artist: String, album: String): Track? {
            val rel = o.optString("rel_path").ifEmpty { return null }
            return Track(
                rel = rel,
                title = o.optString("title").ifEmpty { rel.substringAfterLast('/').substringAfterLast('\\').substringBeforeLast('.') },
                artist = artist,
                displayArtist = o.optString("display_artist").ifEmpty { artist },
                album = album,
                trackNo = o.optInt("track_number", 0),
                durationSec = o.optDouble("duration", 0.0).takeIf { !it.isNaN() } ?: 0.0,
                added = o.optDouble("mtime", 0.0).takeIf { !it.isNaN() } ?: 0.0,
            )
        }
    }
}

@Immutable
data class SearchResults(val tracks: List<Track>, val albums: List<Album>, val artists: List<Artist>) {
    val isEmpty get() = tracks.isEmpty() && albums.isEmpty() && artists.isEmpty()
}

data class HistoryItem(val rel: String, val count: Int, val lastPlayed: String)

/** The signed-in person's library: liked songs, playlists (name → song paths) and listening history. */
@Immutable
data class UserData(
    val username: String = "",
    val displayName: String = "",
    val liked: List<String> = emptyList(),
    val playlists: Map<String, List<String>> = emptyMap(),
    val history: List<HistoryItem> = emptyList(),
    /** Songs hidden with "Hide song" (preferences.hidden): left out when a list starts playing. */
    val hidden: Set<String> = emptySet(),
    /** Song ratings (preferences.ratings): song path → 1 to 5 stars, newest last; songs without one aren't in it. */
    val ratings: Map<String, Int> = emptyMap(),
    /** How often each song was skipped early (song path → 1 to 99, newest last), kept with the account like the web
     *  player's; smarter shuffle plays those later. A full play takes one off. */
    val skips: Map<String, Int> = emptyMap(),
    /** Playlist covers chosen in the web player (preferences.pl_covers): "playlist:<name>" → the picture's address. */
    val plCovers: Map<String, String> = emptyMap(),
) {
    /** The address of the picture chosen for a playlist, or null (its first song's cover is shown then). */
    fun playlistCover(name: String): String? = plCovers["playlist:$name"]

    val likedSet: Set<String> by lazy { liked.toSet() }

    companion object {
        private val PL_COVER_URL = Regex("/api/playlist-cover/[0-9a-f]{20}\\.jpg")
        fun isCoverUrl(v: String) = PL_COVER_URL.matches(v)

        fun parse(o: JSONObject): UserData {
            val liked = o.optJSONArray("liked_songs")?.let { a -> (0 until a.length()).mapNotNull { a.opt(it) as? String } }.orEmpty().distinct()
            val pl = LinkedHashMap<String, List<String>>()
            o.optJSONObject("playlists")?.let { p ->
                p.keys().forEach { k -> pl[k] = p.optJSONArray(k)?.let { a -> (0 until a.length()).mapNotNull { a.opt(it) as? String } }.orEmpty() }
            }
            val hist = o.optJSONArray("history")?.let { a ->
                (0 until a.length()).mapNotNull { i ->
                    a.optJSONObject(i)?.let { h -> h.optString("rel_path").takeIf { it.isNotEmpty() }?.let { HistoryItem(it, h.optInt("count", 1), h.optString("last_played")) } }
                }
            }.orEmpty().sortedByDescending { it.lastPlayed }
            val hidden = o.optJSONObject("preferences")?.optJSONArray("hidden")?.let { a -> (0 until a.length()).mapNotNull { a.opt(it) as? String } }.orEmpty().toSet()
            val ratings = LinkedHashMap<String, Int>()
            o.optJSONObject("preferences")?.optJSONObject("ratings")?.let { r ->
                r.keys().forEach { k -> val n = r.optInt(k, 0); if (n in 1..5) ratings[k] = n }
            }
            val skips = LinkedHashMap<String, Int>()
            o.optJSONObject("skips")?.let { r -> r.keys().forEach { k -> val n = r.optInt(k, 0); if (n > 0) skips[k] = minOf(n, 99) } }
            val covers = LinkedHashMap<String, String>()
            o.optJSONObject("preferences")?.optJSONObject("pl_covers")?.let { c ->
                c.keys().forEach { k -> val v = c.optString(k); if (PL_COVER_URL.matches(v)) covers[k] = v }
            }
            return UserData(o.optString("username"), o.optString("display_name").ifEmpty { o.optString("username") }, liked, pl, hist, hidden, ratings, skips, covers)
        }
    }
}

/** A line of synced lyrics (time in ms), or of plain lyrics (time = -1). */
data class LyricLine(val timeMs: Long, val text: String)

data class Lyrics(val lines: List<LyricLine>, val synced: Boolean) {
    companion object {
        private val TAG = Regex("""\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?]""")

        fun parse(synced: String?, plain: String?): Lyrics? {
            if (!synced.isNullOrBlank()) {
                val out = ArrayList<LyricLine>()
                synced.lineSequence().forEach { raw ->
                    val tags = TAG.findAll(raw).toList()
                    if (tags.isEmpty()) return@forEach
                    val text = raw.substring(tags.last().range.last + 1).trim()
                    tags.forEach { m ->
                        val (mm, ss, frac) = m.destructured
                        val ms = when (frac.length) { 0 -> 0L; 1 -> frac.toLong() * 100; 2 -> frac.toLong() * 10; else -> frac.take(3).toLong() }
                        out += LyricLine(mm.toLong() * 60_000 + ss.toLong() * 1000 + ms, text)
                    }
                }
                if (out.isNotEmpty()) return Lyrics(out.sortedBy { it.timeMs }, true)
            }
            if (!plain.isNullOrBlank()) return Lyrics(plain.lines().map { LyricLine(-1, it.trim()) }, false)
            return null
        }
    }
}

enum class Quality(val key: String, val label: String) {
    ORIGINAL("original", "Lossless (original file)"),
    HIGH("high", "High · 320 kbps"),
    NORMAL("normal", "Normal · 192 kbps"),
    LOW("low", "Data saver · 128 kbps");

    companion object { fun of(k: String?) = entries.firstOrNull { it.key == k } ?: ORIGINAL }
}

/** The id in a share link (/track/<id>): FNV-1a over "kind\0ref" in base 62, the same as the server's share_id(). */
fun shareId(kind: String, ref: String): String {
    var h = 0xCBF29CE484222325uL
    for (b in "$kind\u0000$ref".toByteArray(Charsets.UTF_8)) h = (h xor (b.toUByte().toULong())) * 0x100000001B3uL
    val digits = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
    val out = CharArray(11)
    for (i in 10 downTo 0) { out[i] = digits[(h % 62uL).toInt()]; h /= 62uL }
    return String(out)
}
