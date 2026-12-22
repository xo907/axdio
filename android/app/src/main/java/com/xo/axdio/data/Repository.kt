package com.xo.axdio.data

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

enum class LoadState { IDLE, LOADING, READY, ERROR }

/** What Repository.live fetches the account again for (the parts of it this app shows). */
private val LIVE_KINDS = setOf("liked", "playlists", "prefs", "history", "profile")

/**
 * The library and the account's own data. The library is cached on disk so the app opens instantly
 * and works with a flaky connection; changes to likes and playlists are sent to the server right away.
 */
class Repository(private val context: Context, val prefs: Prefs, val api: Api) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val libFile get() = File(context.filesDir, "library.json")
    private val userFile get() = File(context.filesDir, "user.json")

    private val _library = MutableStateFlow(Library.EMPTY)
    val library: StateFlow<Library> = _library.asStateFlow()
    private val _libState = MutableStateFlow(LoadState.IDLE)
    val libState: StateFlow<LoadState> = _libState.asStateFlow()
    private val _user = MutableStateFlow(UserData())
    val user: StateFlow<UserData> = _user.asStateFlow()
    private val _signedIn = MutableStateFlow(prefs.signedIn)
    val signedIn: StateFlow<Boolean> = _signedIn.asStateFlow()
    private val _messages = MutableSharedFlow<String>(extraBufferCapacity = 8)
    val messages = _messages.asSharedFlow()

    private var libVersion = 0L
    /** Music from outside the library (plugin sources), as the website's player has it. */
    val sources = Sources(this)
    /** Followed podcasts and where the listener is in their episodes (see Podcasts.kt). */
    val podcasts = Podcasts(api, prefs, scope, context.filesDir)
    var onSignOut: () -> Unit = {}
    private val lyricsCache = HashMap<String, Lyrics?>()

    fun toast(msg: String) { _messages.tryEmit(msg) }

    /** Show what's on disk, then fetch fresh copies. */
    fun start() {
        if (!prefs.signedIn) return
        scope.launch {
            withContext(Dispatchers.IO) {
                runCatching {
                    if (libFile.exists()) {
                        val o = JSONObject(libFile.readText())
                        _library.value = Library.parse(o.getJSONArray("library"))
                        libVersion = o.optLong("version", 0L)   // the same version on the server: nothing to download
                    }
                }
                runCatching { if (userFile.exists()) _user.value = UserData.parse(JSONObject(userFile.readText())) }
            }
            userRead.value = true
            refresh()
        }
    }

    /** What the first load of the library is doing, step by step (shown while the library is empty). */
    val loadSteps = Steps()

    private val refreshing = Mutex()

    /** Reads the library again when it changed on the server. One at a time: the app starting and coming to the front
     *  ask at the same moment, and the second isn't needed (a forced one waits for the one running, then goes ahead). */
    suspend fun refresh(force: Boolean = false) {
        if (force) { refreshing.withLock { refreshNow(true) }; return }
        if (!refreshing.tryLock()) return
        try { refreshNow(false) } finally { refreshing.unlock() }
        // Podcasts set to download new episodes look for them whenever the app starts or comes to the front.
        if (podcasts.autoIds.value.isNotEmpty() && !prefs.guest) scope.launch { podcasts.load() }
    }

    private suspend fun refreshNow(force: Boolean) {
        if (!prefs.signedIn) return
        val first = _library.value.tracks.isEmpty()
        val host = runCatching { android.net.Uri.parse(prefs.server).host }.getOrNull() ?: prefs.server
        if (first) {
            _libState.value = LoadState.LOADING
            loadSteps.set(listOf(
                Step("connect", "Connecting to $host", slowAfterMs = 5000, slowNote = "the server is slow to answer"),
                Step("download", "Downloading your library", slowAfterMs = 15000, slowNote = "large libraries take a while"),
                Step("read", "Reading songs, albums and artists"),
                Step("sync", if (prefs.guest) "Getting things ready" else "Syncing your likes, playlists and history"),
            ))
            loadSteps.start("connect")
        }
        var stage = "connect"
        try {
            val t0 = System.currentTimeMillis()
            val v = try { api.libraryVersion() } catch (e: ApiException) { throw e } catch (e: Exception) { if (first) throw e else -1L }
            if (first) loadSteps.done("connect", "Answered in ${System.currentTimeMillis() - t0} ms")
            if (force || v != libVersion || first) {
                stage = "download"
                if (first) loadSteps.start("download", "Waiting for the server to send it…")
                val o = api.libraryCache(libFile) { read, total ->
                    if (first) loadSteps.update("download",
                        if (total > 0) "${fmtSize(read)} of ${fmtSize(total)}" else "${fmtSize(read)} received",
                        if (total > 0) (read.toFloat() / total).coerceIn(0f, 1f) else null)
                }
                if (first) { loadSteps.done("download", loadSteps.value.first { it.id == "download" }.detail.substringBefore(" of ").let { "$it received" }); stage = "read"; loadSteps.start("read") }
                val lib = withContext(Dispatchers.Default) { Library.parse(o.optJSONArray("library") ?: JSONArray()) }
                if (first) loadSteps.done("read", "${"%,d".format(lib.tracks.size)} songs · ${"%,d".format(lib.albums.size)} albums · ${"%,d".format(lib.artists.size)} artists")
                o.optJSONObject("settings")?.let { st ->
                    st.optString("accent_color").takeIf { it.isNotEmpty() }?.let { prefs.accent = it }
                    st.optString("site_title").takeIf { it.isNotEmpty() }?.let { prefs.siteTitle = it }
                }
                if (first) { stage = "sync"; loadSteps.start("sync") }
                sources.load()
                refreshUser()
                if (first) {
                    val u = _user.value
                    loadSteps.done("sync", if (prefs.guest) "Ready" else "${plural(u.liked.size, "liked song")} · ${plural(u.playlists.size, "playlist")}")
                }
                _library.value = lib
                libVersion = o.optLong("version", v)
            } else {
                sources.load()
                refreshUser()
            }
            _libState.value = LoadState.READY
            // Songs liked before they were in the library go into Liked Songs once they arrive.
            val arrived = sources.arrived()
            if (arrived.isNotEmpty()) { _user.update { u -> u.copy(liked = u.liked + arrived.filter { it !in u.likedSet }) }; push() }
        } catch (e: ApiException) {
            if (e.status == 401) { expired(); return }
            if (first) loadSteps.fail(stage, e.message ?: "The server said no")
            _libState.value = if (_library.value.tracks.isEmpty()) LoadState.ERROR else LoadState.READY
        } catch (e: Exception) {
            if (first) loadSteps.fail(stage, when (e) {
                is java.net.UnknownHostException -> "Can't find $host. Check your connection."
                is java.net.ConnectException -> "$host isn't answering. Is the server running?"
                is java.net.SocketTimeoutException -> "$host took too long to answer"
                is org.json.JSONException -> "The server sent something unexpected"
                else -> e.message ?: "Something went wrong"
            })
            _libState.value = if (_library.value.tracks.isEmpty()) LoadState.ERROR else LoadState.READY
        }
    }

    private fun fmtSize(b: Long) = if (b >= 1048576) "%.1f MB".format(b / 1048576.0) else "${b / 1024} KB"
    private fun plural(n: Int, one: String) = "$n ${if (n == 1) one else one + "s"}"

    private suspend fun refreshUser() {
        if (prefs.guest || prefs.token.isEmpty()) return
        if (pushJob?.isActive == true) return   // our own unsent changes win
        val o = runCatching { api.sync() }.getOrNull() ?: return
        if (!o.optBoolean("authenticated", false)) { expired(); return }
        _user.value = UserData.parse(o)
        sources.likesFrom(o.optJSONObject("preferences"))
        withContext(Dispatchers.IO) { runCatching { userFile.writeText(o.toString()) } }
    }

    // --- Live: likes, playlists and settings changed on another device show up here at once ---
    // While the app is on screen it waits for the account's next change (a long poll, GET /api/changes/wait, the same
    // way Connect waits for its devices) and fetches the account again when the change is one it shows. Its own
    // changes (sent with X-Axdio-Device) don't come back. Coming back to the app reads everything anyway (refresh).

    private var liveJob: Job? = null

    fun live(on: Boolean) {
        if (!on) { liveJob?.cancel(); liveJob = null; return }
        if (liveJob?.isActive == true || prefs.guest || prefs.token.isEmpty()) return
        liveJob = scope.launch {
            var seq = -1L
            var fails = 0
            while (true) {
                try {
                    val d = api.getPath("/api/changes/wait?since=$seq&device=" + android.net.Uri.encode(com.xo.axdio.playback.Connect.id))
                    val first = seq < 0
                    seq = d.optLong("seq", -1L)
                    fails = 0
                    val kinds = d.optJSONArray("kinds")?.let { a -> (0 until a.length()).map { a.optString(it) } }.orEmpty()
                    if (!first && kinds.any { it in LIVE_KINDS }) {
                        while (pushJob?.isActive == true) delay(200)   // our own unsent changes go first
                        refreshUser()
                    }
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e
                } catch (e: ApiException) {
                    if (e.status == 401 || e.status == 403 || e.status == 404) return@launch   // signed out, or a server from before 2.44
                    delay(minOf(15_000L, 1000L shl minOf(4, fails++)))
                } catch (e: Exception) {
                    delay(minOf(15_000L, 1000L shl minOf(4, fails++)))
                }
            }
        }
    }

    private fun expired() {
        toast("Your session expired. Please sign in again.")
        signOut()
    }

    // --- Sign in ---

    suspend fun signIn(info: ServerInfo, username: String, password: String, create: Boolean, invite: String) {
        val r = if (create) api.register(info.url, username.trim().lowercase(), password, invite.trim())
        else api.login(info.url, username.trim().lowercase(), password)
        finishSignIn(info, r, username)
    }

    /** Signed in by the server's answer to a login (a password, or another device approving this one). */
    fun finishSignIn(info: ServerInfo, r: org.json.JSONObject, username: String = "") {
        val token = r.optString("token").ifEmpty { throw ApiException("The server didn't sign you in") }
        prefs.server = info.url; prefs.token = token; prefs.username = r.optString("username", username)
        prefs.guest = false; prefs.accent = info.accent; prefs.siteTitle = info.title
        _signedIn.value = true
        start()
        live(true)
    }

    fun continueAsGuest(info: ServerInfo) {
        prefs.server = info.url; prefs.token = ""; prefs.guest = true; prefs.accent = info.accent; prefs.siteTitle = info.title
        _signedIn.value = true
        start()
    }

    fun signOut() {
        live(false)
        onSignOut()
        prefs.clearSession()
        libFile.delete(); userFile.delete()
        _library.value = Library.EMPTY; _user.value = UserData(); libVersion = 0
        sources.clear()
        podcasts.clear()
        _libState.value = LoadState.IDLE
        _signedIn.value = false
    }

    // --- Likes & playlists ---

    private var pushJob: Job? = null

    private val userRead = MutableStateFlow(false)

    /** Waits for the likes and playlists kept on the phone (the app may have just started): changing them before
     *  they're read would send the server a list without them. False if they aren't there in time. */
    suspend fun awaitUser(): Boolean = withTimeoutOrNull(5_000) { userRead.first { it } } != null

    /** Waits for changes to likes and playlists to reach the server (the app may be closed once they have). */
    suspend fun awaitPush() { pushJob?.join() }
    private fun push() {
        if (prefs.guest) return
        pushJob?.cancel()
        pushJob = scope.launch {
            delay(600)
            val u = _user.value
            try {
                api.pushLibrary(u.liked, u.playlists)
                withContext(Dispatchers.IO) {
                    runCatching {
                        val o = if (userFile.exists()) JSONObject(userFile.readText()) else JSONObject()
                        val pl = JSONObject(); u.playlists.forEach { (k, v) -> pl.put(k, JSONArray(v)) }
                        userFile.writeText(o.put("liked_songs", JSONArray(u.liked)).put("playlists", pl).toString())
                    }
                }
            } catch (e: Exception) { toast("Couldn't save your changes. Check your connection.") }
        }
    }

    /** A song of the library or of a source, by path. */
    fun trackFor(rel: String?): Track? = rel?.let { _library.value.byRel[it] ?: if (Podcasts.isPod(it)) podcasts.track(it) else sources.track(it) }

    fun isLiked(rel: String) = if (Podcasts.isPod(rel)) false else if (rel.startsWith("@")) sources.isLiked(rel) else rel in _user.value.likedSet

    fun toggleLike(rel: String): Boolean {
        if (prefs.guest) { toast("Sign in to like songs"); return false }
        if (Podcasts.isPod(rel)) return false   // episodes aren't songs: no likes
        if (rel.startsWith("@")) return trackFor(rel)?.let { sources.toggleLike(it) } ?: false
        val on = !isLiked(rel)
        _user.update { u -> u.copy(liked = if (on) u.liked + rel else u.liked - rel) }
        push()
        return on
    }

    fun isHidden(rel: String) = rel in _user.value.hidden

    /** Hide song / Unhide song: kept in the account's preferences.hidden (newest 5000), like the web player. */
    fun setHidden(rel: String, on: Boolean) {
        if (prefs.guest) { toast("Sign in to hide songs"); return }
        if (rel.startsWith("@") || isHidden(rel) == on) return
        _user.update { u -> u.copy(hidden = if (on) u.hidden + rel else u.hidden - rel) }
        val list = _user.value.hidden.toList().takeLast(5000)
        scope.launch { runCatching { api.postPath("/api/user/profile", JSONObject().put("preferences", JSONObject().put("hidden", org.json.JSONArray(list)))) } }
    }

    /** Whether a song can have a rating: library songs only (not External songs or podcast episodes), signed in. */
    fun canRate(rel: String) = !prefs.guest && !rel.startsWith("@") && !Podcasts.isPod(rel) && !sources.isLent(rel)

    fun rating(rel: String) = _user.value.ratings[rel] ?: 0

    /** Rates a song 1 to 5 stars (0 takes the rating off). Kept in the account's preferences.ratings like the web
     *  player, so every device, smart playlists and Subsonic apps have it; the newest 20000 are kept. */
    fun setRating(rel: String, n: Int) {
        if (!canRate(rel) || n !in 0..5 || rating(rel) == n) return
        _user.update { u ->
            val m = LinkedHashMap(u.ratings); m.remove(rel)
            if (n > 0) m[rel] = n
            u.copy(ratings = m)
        }
        val o = JSONObject()
        _user.value.ratings.entries.toList().takeLast(20000).forEach { (k, v) -> o.put(k, v) }
        scope.launch { runCatching { api.postPath("/api/user/profile", JSONObject().put("preferences", JSONObject().put("ratings", o))) } }
    }

    fun createPlaylist(name: String, rels: List<String> = emptyList()): String? {
        val n = name.trim()
        if (n.isEmpty()) return "Give your playlist a name"
        if (_user.value.playlists.containsKey(n)) return "You already have a playlist with that name"
        _user.update { u -> u.copy(playlists = u.playlists + (n to rels.distinct())) }
        push(); return null
    }

    fun addToPlaylist(name: String, rels: List<String>) {
        var added = 0
        _user.update { u ->
            val cur = u.playlists[name].orEmpty()
            val add = rels.filter { it !in cur }.distinct(); added = add.size
            u.copy(playlists = u.playlists + (name to cur + add))
        }
        push()
        toast(if (added == 0) "Already in $name" else "Added to $name")
    }

    fun removeFromPlaylist(name: String, rel: String) {
        _user.update { u -> u.copy(playlists = u.playlists + (name to u.playlists[name].orEmpty().filter { it != rel })) }
        push()
    }

    fun deletePlaylist(name: String) {
        _user.update { u -> u.copy(playlists = u.playlists - name, plCovers = u.plCovers - "playlist:$name") }
        push()
    }

    fun renamePlaylist(old: String, new: String): String? {
        val n = new.trim()
        if (n.isEmpty()) return "Give your playlist a name"
        if (n != old && _user.value.playlists.containsKey(n)) return "You already have a playlist with that name"
        // The server moves the playlist's cover to the new name too (it sees the same songs under a new name).
        _user.update { u ->
            val cover = u.plCovers["playlist:$old"]
            u.copy(playlists = LinkedHashMap<String, List<String>>().apply { u.playlists.forEach { (k, v) -> put(if (k == old) n else k, v) } },
                plCovers = if (cover == null || n == old) u.plCovers else u.plCovers - "playlist:$old" + ("playlist:$n" to cover))
        }
        push(); return null
    }

    /** Change cover / Use the album covers: [image] a picture for playlist [name] (the server keeps a 768 px square
     *  JPEG of it, shown on every device), or null for the covers of its songs again. */
    fun setPlaylistCover(name: String, image: ByteArray?, mime: String = "image/jpeg") {
        if (prefs.guest) return
        scope.launch {
            try {
                awaitPush()   // a playlist made a moment ago has to be on the server first
                val o = api.setPlaylistCover("playlist:$name", image, mime)
                val covers = LinkedHashMap<String, String>()
                o.optJSONObject("pl_covers")?.let { c -> c.keys().forEach { k -> covers[k] = c.optString(k) } }
                _user.update { u -> u.copy(plCovers = covers.filterValues { UserData.isCoverUrl(it) }) }
                toast(if (image == null) "Using the album covers" else "Cover changed")
            } catch (e: ApiException) { toast(e.message ?: "Couldn't change the cover")
            } catch (e: Exception) { toast("Couldn't change the cover. Check your connection.") }
        }
    }

    private val warmed = java.util.Collections.synchronizedSet(HashSet<String>())

    /** Songs likely to play soon (the next in the queue, the first of a page): the server keeps their starts on its
     *  own disk (Axdio 2.21), so they start at once even when its music folder is a network share. */
    fun warm(rels: List<String>) {
        val want = rels.filter { it.isNotEmpty() && !it.startsWith("@") && warmed.add(it) }.take(12)
        if (want.isEmpty()) return
        scope.launch { runCatching { api.postPath("/api/library/warm", org.json.JSONObject().put("rels", org.json.JSONArray(want))) } }
    }

    fun recordPlay(rel: String) {
        if (prefs.guest || prefs.token.isEmpty() || rel.startsWith("@") || sources.isLent(rel)) return   // songs of sources, or lent by a party, aren't in the library
        _user.update { u ->
            val now = java.time.LocalDateTime.now().toString()
            val prev = u.history.firstOrNull { it.rel == rel }
            val sk = u.skips[rel] ?: 0
            u.copy(history = listOf(HistoryItem(rel, (prev?.count ?: 0) + 1, now)) + u.history.filter { it.rel != rel },
                skips = if (sk == 0) u.skips else LinkedHashMap(u.skips).apply { if (sk > 1) put(rel, sk - 1) else remove(rel) })
        }
        scope.launch { runCatching { api.recordPlay(rel) } }
    }

    /** A library song skipped early (the listener moved on in its first seconds, before it counted as played): counted
     *  with the account (Axdio 2.48), so smarter shuffle plays it later. Not for External songs or podcast episodes. */
    fun recordSkip(rel: String) {
        if (prefs.guest || prefs.token.isEmpty() || rel.startsWith("@")) return
        _user.update { u -> u.copy(skips = LinkedHashMap(u.skips).apply { val n = minOf((remove(rel) ?: 0) + 1, 99); put(rel, n) }) }
        scope.launch { runCatching { api.postPath("/api/user/record_skip", JSONObject().put("rel_path", rel)) } }
    }

    /** Tells the server an External song, album or artist was shared, so its link opens (Axdio 2.19). */
    fun sharedExternal(src: String, kind: String, id: String) {
        scope.launch { runCatching { api.postPath("/api/sources/$src/share", org.json.JSONObject().put("kind", kind).put("id", id)) } }
    }

    suspend fun lyrics(t: Track): Lyrics? {
        lyricsCache[t.rel]?.let { return it }
        if (lyricsCache.containsKey(t.rel)) return null
        val o = runCatching { api.lyrics(t) }.getOrNull() ?: return null
        val l = Lyrics.parse(o.optString("synced").takeIf { !o.isNull("synced") }, o.optString("plain").takeIf { !o.isNull("plain") })
        lyricsCache[t.rel] = l
        return l
    }
}
