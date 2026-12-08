package com.xo.axdio.playback

import android.net.Uri
import android.os.Bundle
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import com.xo.axdio.AxdioApp
import com.xo.axdio.data.Album
import com.xo.axdio.data.Track

/**
 * What Android Auto, car screens and other media browsers see of the library: Recently played, Liked songs,
 * Playlists, Albums and Artists, plus search. Picking a song plays the list it's in from that song.
 *
 * Ids: folders are "recent", "liked", "playlists", "albums", "artists", "pl\u001F<name>", "al\u001F<album key>",
 * "ar\u001F<artist>"; a song in a list is "t\u001F<list id>\u001F<path>" (the player itself only ever holds the path).
 */
object Browse {
    const val ROOT = "root"
    private const val SEP = '\u001F'
    private val app get() = AxdioApp.instance

    // Car screens: lists of folders, albums as a grid of covers.
    private const val STYLE_BROWSABLE = "android.media.browse.CONTENT_STYLE_BROWSABLE_HINT"
    private const val STYLE_PLAYABLE = "android.media.browse.CONTENT_STYLE_PLAYABLE_HINT"
    private const val LIST = 1
    private const val GRID = 2

    fun rootItem(): MediaItem = folder(ROOT, "Axdio", null, MediaMetadata.MEDIA_TYPE_FOLDER_MIXED,
        Bundle().apply { putInt(STYLE_BROWSABLE, LIST); putInt(STYLE_PLAYABLE, LIST) })

    /** The folders and songs under [id], or null when there's no such folder. */
    fun children(id: String): List<MediaItem>? {
        val lib = app.repo.library.value
        val user = app.repo.user.value
        return when {
            id == ROOT -> listOf(
                folder("recent", "Recently played", null, MediaMetadata.MEDIA_TYPE_FOLDER_MIXED),
                folder("liked", "Liked songs", null, MediaMetadata.MEDIA_TYPE_FOLDER_MIXED),
                folder("playlists", "Playlists", null, MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS),
                folder("albums", "Albums", null, MediaMetadata.MEDIA_TYPE_FOLDER_ALBUMS, Bundle().apply { putInt(STYLE_BROWSABLE, GRID) }),
                folder("artists", "Artists", null, MediaMetadata.MEDIA_TYPE_FOLDER_ARTISTS),
            )
            id == "playlists" -> user.playlists.map { (name, rels) ->
                folder("pl$SEP$name", name, "${rels.size} ${if (rels.size == 1) "song" else "songs"}", MediaMetadata.MEDIA_TYPE_PLAYLIST,
                    art = rels.firstNotNullOfOrNull { app.repo.trackFor(it) })
            }
            id == "albums" -> lib.recentlyAdded.filter { !it.isSingles }.map { albumFolder(it) }
            id == "artists" -> lib.artists.map { a ->
                folder("ar$SEP${a.name}", a.name, null, MediaMetadata.MEDIA_TYPE_ARTIST, artUrl = app.api.artistCoverUrl(a, 384))
            }
            id.startsWith("ar$SEP") -> lib.artist(id.substringAfter(SEP))?.albums?.map { albumFolder(it) }
            else -> tracks(id)?.map { song(id, it) }
        }
    }

    /** The songs of a list, in order; null when [id] isn't a list of songs. */
    fun tracks(id: String): List<Track>? {
        val repo = app.repo
        val user = repo.user.value
        return when {
            id == "recent" -> user.history.sortedByDescending { it.lastPlayed }.mapNotNull { repo.trackFor(it.rel) }.take(100)
            id == "liked" -> user.liked.asReversed().mapNotNull { repo.trackFor(it) }   // newest likes first, as in the app
            id.startsWith("pl$SEP") -> user.playlists[id.substringAfter(SEP)]?.mapNotNull { repo.trackFor(it) }
            id.startsWith("al$SEP") -> repo.library.value.album(id.substringAfter(SEP))?.tracks
            else -> null
        }
    }

    fun item(id: String): MediaItem? = when {
        id == ROOT -> rootItem()
        id.startsWith("t$SEP") -> app.repo.trackFor(id.substringAfterLast(SEP))?.let { song(id.substring(2).substringBeforeLast(SEP), it) }
        else -> null
    }

    /** A song from a browser's list as the player holds it (by its path); anything else unchanged. */
    fun plain(item: MediaItem): MediaItem {
        if (!item.mediaId.startsWith("t$SEP")) return item
        return app.repo.trackFor(item.mediaId.substringAfterLast(SEP))?.toMediaItem(app.api) ?: item.buildUpon().setMediaId(item.mediaId.substringAfterLast(SEP)).build()
    }

    /** Songs and albums matching what was said or typed in the car. */
    fun search(q: String): List<MediaItem> {
        val r = app.repo.library.value.search(q)
        return r.tracks.take(30).map { song("search", it) } + r.albums.take(10).map { albumFolder(it) }
    }

    /**
     * What to play for items picked in a browser: one song from a list plays that list from the song; anything else
     * as it is (paths, which the app itself sends). Null when nothing changes.
     */
    fun expand(items: List<MediaItem>, startIndex: Int): Pair<List<MediaItem>, Int>? {
        val one = items.singleOrNull() ?: return null
        val id = one.mediaId
        val api = app.api
        // "Play … on Axdio" said in the car: the best matching song and what's like it in the search, or an album.
        val asked = one.requestMetadata.searchQuery?.toString()
        if (id.isEmpty() && asked != null) {
            val lib = app.repo.library.value
            if (asked.isBlank()) return tracks("liked")?.takeIf { it.isNotEmpty() }?.shuffled()?.let { s -> s.map { it.toMediaItem(api) } to 0 }
            val r = lib.search(asked)
            val album = r.albums.firstOrNull()
            val songs = when {
                album != null && (r.tracks.isEmpty() || album.title.equals(asked.trim(), ignoreCase = true)) -> album.tracks
                r.artists.firstOrNull()?.name?.equals(asked.trim(), ignoreCase = true) == true -> r.artists.first().tracks.shuffled()
                else -> r.tracks
            }
            return if (songs.isEmpty()) emptyList<MediaItem>() to 0 else songs.map { it.toMediaItem(api) } to 0
        }
        if (id.startsWith("t$SEP")) {
            val list = id.substring(2).substringBeforeLast(SEP)
            val rel = id.substringAfterLast(SEP)
            val songs = if (list == "search") null else tracks(list)
            if (songs.isNullOrEmpty()) return app.repo.trackFor(rel)?.let { listOf(it.toMediaItem(api)) to 0 }
            return songs.map { it.toMediaItem(api) } to songs.indexOfFirst { it.rel == rel }.coerceAtLeast(0)
        }
        // A whole album or playlist (e.g. "play" on a folder, or a voice request that matched one).
        if (one.mediaMetadata.isBrowsable == true || id.startsWith("al$SEP") || id.startsWith("pl$SEP") || id == "liked" || id == "recent")
            return tracks(id)?.takeIf { it.isNotEmpty() }?.let { s -> s.map { it.toMediaItem(api) } to 0 }
        return null
    }

    private fun albumFolder(a: Album) = folder("al$SEP${a.key}", a.title, a.artist, MediaMetadata.MEDIA_TYPE_ALBUM, art = a.cover)

    private fun song(list: String, t: Track): MediaItem {
        val base = t.toMediaItem(app.api)
        return base.buildUpon().setMediaId("t$SEP$list$SEP${t.rel}").build()
    }

    private fun folder(id: String, title: String, subtitle: String?, type: Int, extras: Bundle? = null, art: Track? = null,
                       artUrl: String? = art?.let { app.api.coverUrl(it.rel, 384) }): MediaItem =
        MediaItem.Builder().setMediaId(id).setMediaMetadata(
            MediaMetadata.Builder().setTitle(title).setSubtitle(subtitle).setIsBrowsable(true).setIsPlayable(false)
                .setMediaType(type).setExtras(extras)
                .apply { artUrl?.let { setArtworkUri(Uri.parse(it)) } }
                .build()
        ).build()
}
