package com.xo.axdio.ui

import android.util.Base64
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.navigation.NavHostController
import com.xo.axdio.data.Album
import com.xo.axdio.data.Repository
import com.xo.axdio.data.Track
import com.xo.axdio.playback.PlayerConnection

/** What a song's ⋮ menu was opened for; `playlist` is set when it was opened inside one of your playlists. */
data class TrackMenuRequest(val track: Track, val playlist: String? = null)

/** App-wide things every screen reaches for: data, the player, navigation and the shared sheets. */
class AppState(val repo: Repository, val player: PlayerConnection, val nav: NavHostController) {
    var playerOpen by mutableStateOf(false)
    var planetOpen by mutableStateOf(false)                    // the party planet, over everything
    var trackMenu by mutableStateOf<TrackMenuRequest?>(null)
    var addToPlaylist by mutableStateOf<List<String>?>(null)   // song paths waiting for a playlist choice
    var createPlaylist by mutableStateOf<List<String>?>(null)  // song paths for a new playlist (may be empty)
    /** A tab's button tapped while its first page shows: that page scrolls back to the top. */
    val reselect = kotlinx.coroutines.flow.MutableSharedFlow<String>(extraBufferCapacity = 1)
    /** For work that must finish even when the sheet or screen that started it closes (starting a chat, adding people). */
    val scope = kotlinx.coroutines.MainScope()

    val api get() = repo.api
    val downloads get() = com.xo.axdio.AxdioApp.instance.downloads
    val updater get() = com.xo.axdio.AxdioApp.instance.updater

    // Offline, only downloaded songs can play, so the rest are left out of the queue.
    private fun playable(tracks: List<Track>, start: Int): Pair<List<Track>, Int>? {
        if (downloads.online.value) return tracks to start
        val ok = tracks.filter { downloads.isDownloaded(it.rel) }
        if (ok.isEmpty()) { repo.toast("You're offline. Download songs to play them without a connection."); return null }
        val want = tracks.getOrNull(start)
        if (want != null && start > 0 && !downloads.isDownloaded(want.rel)) { repo.toast("That song isn't downloaded, and you're offline."); return null }
        return ok to (want?.let { ok.indexOf(it) }?.coerceAtLeast(0) ?: 0)
    }

    fun play(tracks: List<Track>, start: Int = 0) { playable(tracks, start)?.let { (t, s) -> player.play(t, s) } }
    fun playSearchSong(track: Track) { playable(listOf(track), 0)?.let { (t, _) -> player.play(t, 0, mode = "search") } }
    fun startSongRadio(track: Track) { playable(listOf(track), 0)?.let { (t, _) -> player.startSongRadio(t.first()) } }
    fun shuffle(tracks: List<Track>) { playable(tracks, 0)?.let { (t, _) -> player.play(t, 0, shuffle = true) } }

    fun openAlbum(a: Album) = go("album/" + enc(a.key))
    fun openAlbum(t: Track) = go("album/" + enc(t.albumKey))
    fun openArtist(name: String) = go("artist/" + enc(name))
    fun openPlaylist(name: String) = go("playlist/" + enc(name))
    fun openSrcAlbum(src: String, id: String) = go("src/album/$src/" + enc(id))
    fun openSrcArtist(src: String, id: String) = go("src/artist/$src/" + enc(id))

    /** A song's album or artist: the library's, or the source's page for a song from outside the library. */
    fun openTrackAlbum(t: Track) {
        if (com.xo.axdio.data.Podcasts.isPod(t.rel)) return go("podcast/" + enc(com.xo.axdio.data.Podcasts.showOf(t.rel)) + "/" + enc(""))
        if (!t.isExt) return openAlbum(t)
        val o = runCatching { org.json.JSONObject(t.item ?: "{}") }.getOrNull()
        val id = o?.optString("album_id").orEmpty()
        if (id.isNotEmpty() && repo.sources.source(t.src)?.album == true) openSrcAlbum(t.src!!, id) else repo.toast("This song's album isn't available")
    }

    fun openTrackArtist(t: Track) {
        if (com.xo.axdio.data.Podcasts.isPod(t.rel)) return openTrackAlbum(t)
        if (!t.isExt) return openArtist(t.artist)
        val o = runCatching { org.json.JSONObject(t.item ?: "{}") }.getOrNull()
        val id = o?.optString("artist_id").orEmpty()
        when {
            id.isNotEmpty() && repo.sources.source(t.src)?.artist == true -> openSrcArtist(t.src!!, id)
            repo.library.value.artist(t.artist) != null -> openArtist(t.artist)
            else -> repo.toast("This artist isn't available")
        }
    }

    fun go(route: String) {
        playerOpen = false; planetOpen = false
        nav.navigate(route) { launchSingleTop = true }
    }

    companion object {
        fun enc(s: String): String = Base64.encodeToString(s.toByteArray(), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        fun dec(s: String?): String = runCatching { String(Base64.decode(s.orEmpty(), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)) }.getOrDefault("")
    }
}

val LocalApp = staticCompositionLocalOf<AppState> { error("AppState not provided") }
