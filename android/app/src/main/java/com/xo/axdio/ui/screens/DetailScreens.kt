package com.xo.axdio.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.QueueMusic
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.DownloadForOffline
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.HideImage
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Image
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.SearchOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import kotlinx.coroutines.launch
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.xo.axdio.data.Track
import com.xo.axdio.playback.DlState
import com.xo.axdio.ui.AppState
import com.xo.axdio.ui.LocalApp
import com.xo.axdio.ui.components.AlbumShelf
import com.xo.axdio.ui.components.Cover
import com.xo.axdio.ui.components.DetailPage
import com.xo.axdio.ui.components.DownloadAllButton
import com.xo.axdio.ui.components.EmptyState
import com.xo.axdio.ui.components.PlayButtons
import com.xo.axdio.ui.components.Section
import com.xo.axdio.ui.components.TextDialog
import com.xo.axdio.ui.components.TrackRow
import com.xo.axdio.ui.components.fmtTotal
import com.xo.axdio.ui.components.plural
import com.xo.axdio.ui.theme.Bg
import com.xo.axdio.ui.theme.Surface1
import com.xo.axdio.ui.theme.TextMid

@Composable
private fun Meta(text: String) {
    Text(text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 6.dp, start = 20.dp, end = 20.dp))
}

@Composable
private fun NotFound(what: String) {
    val app = LocalApp.current
    Box(Modifier.fillMaxSize().background(Bg), contentAlignment = Alignment.Center) {
        EmptyState(Icons.Rounded.SearchOff, "Not found", "This $what isn't in the library any more.") {
            TextButton(onClick = { app.nav.popBackStack() }) { Text("Go back") }
        }
    }
}

@Composable
fun AlbumScreen(key: String) {
    val app = LocalApp.current
    val lib by app.repo.library.collectAsState()
    val album = lib.album(AppState.dec(key)) ?: return NotFound("album")
    val tracks = album.tracks
    val more = lib.artist(album.artist)?.albums?.filter { it.key != album.key }.orEmpty()
    val ctx = androidx.compose.ui.platform.LocalContext.current
    androidx.compose.runtime.LaunchedEffect(album.key) { app.repo.warm(tracks.take(3).map { it.rel }) }
    DetailPage(
        title = album.title, coverRel = album.cover.rel,
        share = {
            com.xo.axdio.ui.components.shareLink(ctx, app.api.url("/album/" + com.xo.axdio.data.shareId("a", com.xo.axdio.ui.components.albumShareKey(album.artist, album.title))),
                "${album.title} · ${album.artist}", "Share album")
        },
        header = {
            Row(Modifier.padding(top = 10.dp).clip(RoundedCornerShape(50)).clickable { app.openArtist(album.artist) }.padding(horizontal = 10.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically) {
                Cover(album.cover.rel, Modifier.size(22.dp), CircleShape, Icons.Rounded.Person)
                Spacer(Modifier.width(8.dp))
                Text(album.artist, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
            }
            Meta("${if (album.isSingles) "Singles" else "Album"} · ${plural(tracks.size, "song")} · ${fmtTotal(album.durationSec)}")
            Spacer(Modifier.height(8.dp))
            PlayButtons({ app.play(tracks) }, { app.shuffle(tracks) }) {
                DownloadAllButton(tracks)
                IconButton(onClick = { app.addToPlaylist = tracks.map { it.rel } }) { Icon(Icons.AutoMirrored.Rounded.QueueMusic, "Add to playlist", tint = TextMid) }
            }
        },
    ) {
        itemsIndexed(tracks, key = { _, t -> t.rel }) { i, t -> TrackRow(t, { app.play(tracks, i) }, number = if (t.trackNo > 0) t.trackNo else i + 1, showCover = false) }
        if (more.isNotEmpty()) item { Section("More by ${album.artist}") { AlbumShelf(more) } }
    }
}

@Composable
fun ArtistScreen(name: String) {
    val app = LocalApp.current
    val lib by app.repo.library.collectAsState()
    val user by app.repo.user.collectAsState()
    val artist = lib.artist(AppState.dec(name)) ?: return NotFound("artist")
    val all = artist.tracks
    // "Popular": what you've played most, then everything else in album order.
    val plays = remember(user.history) { user.history.associate { it.rel to it.count } }
    val popular = remember(all, plays) { all.sortedByDescending { plays[it.rel] ?: 0 }.take(10) }
    var showAll by remember { mutableStateOf(false) }
    // The same artist on a source, for "More releases".
    val sources by app.repo.sources.list.collectAsState()
    var srcArtist by remember(artist.name) { mutableStateOf<com.xo.axdio.data.SrcArtist?>(null) }
    var srcMore by remember(artist.name) { mutableStateOf<com.xo.axdio.data.SrcArtistPage?>(null) }
    androidx.compose.runtime.LaunchedEffect(artist.name, sources) {
        if (sources.isEmpty()) return@LaunchedEffect
        val a = app.repo.sources.findArtist(artist.name) ?: return@LaunchedEffect
        srcArtist = a
        if (app.repo.sources.source(a.src)?.artist == true) srcMore = runCatching { app.repo.sources.artistPage(a.src, a.id) }.getOrNull()
    }
    val albums = artist.albums.filter { !it.isSingles }
    val singles = artist.albums.filter { it.isSingles }
    val ctx = androidx.compose.ui.platform.LocalContext.current
    androidx.compose.runtime.LaunchedEffect(artist.name) { app.repo.warm(popular.take(3).map { it.rel }) }
    DetailPage(
        title = artist.name, coverRel = artist.cover.rel, coverUrl = artist.pic?.let { app.api.artistCoverUrl(artist) }, coverShape = CircleShape, coverIcon = Icons.Rounded.Person, coverSize = 200.dp,
        share = {
            com.xo.axdio.ui.components.shareLink(ctx, app.api.url("/artist/" + com.xo.axdio.data.shareId("r", com.xo.axdio.ui.components.artistShareKey(artist.name))),
                artist.name, "Share artist")
        },
        header = {
            Meta("${plural(artist.albums.size, "release")} · ${plural(all.size, "song")}")
            Spacer(Modifier.height(8.dp))
            PlayButtons({ app.play(popular + all.filter { it !in popular }) }, { app.shuffle(all) }) {
                if (srcArtist != null) androidx.compose.material3.OutlinedButton(onClick = { app.openSrcArtist(srcArtist!!.src, srcArtist!!.id) }, shape = RoundedCornerShape(50)) { Text("More releases") }
            }
        },
    ) {
        item { Text("Popular", style = com.xo.axdio.ui.theme.SectionTitle, modifier = Modifier.padding(start = 16.dp, top = 12.dp, bottom = 6.dp)) }
        val shown = if (showAll) popular else popular.take(5)
        itemsIndexed(shown, key = { _, t -> "p" + t.rel }) { i, t -> TrackRow(t, { app.play(popular, i) }) }
        if (popular.size > 5) item {
            Text(if (showAll) "Show less" else "See more", style = MaterialTheme.typography.labelLarge, color = TextMid,
                modifier = Modifier.padding(start = 16.dp, top = 4.dp).clip(RoundedCornerShape(50)).clickable { showAll = !showAll }.padding(horizontal = 8.dp, vertical = 6.dp))
        }
        if (albums.isNotEmpty()) item { Section("Albums") { AlbumShelf(albums) { plural(it.tracks.size, "song") } } }
        if (singles.isNotEmpty()) item { Section("Singles") { AlbumShelf(singles) { plural(it.tracks.size, "song") } } }
        // What they made that the library doesn't have, from a source.
        srcMore?.let { m ->
            val songs = m.songs.filter { it.isExt }
            val rels = (m.albums + m.singles).filter { app.repo.sources.libAlbum(it) == null }
            if (songs.isNotEmpty()) {
                item { Text("More songs by ${artist.name}", style = com.xo.axdio.ui.theme.SectionTitle, modifier = Modifier.padding(start = 16.dp, top = 22.dp, bottom = 6.dp)) }
                itemsIndexed(songs.take(10), key = { _, t -> "m" + t.rel }) { i, t -> TrackRow(t, { app.play(songs, i) }) }
            }
            if (rels.isNotEmpty()) item { Section("More releases by ${artist.name}") { com.xo.axdio.ui.components.SrcAlbumShelf(rels) } }
        }
    }
}

enum class Collection { LIKED, HISTORY, PLAYLIST, DOWNLOADS }

/** Liked Songs, History, or one of your playlists. */
@Composable
fun CollectionScreen(kind: Collection, nameArg: String? = null) {
    val app = LocalApp.current
    val lib by app.repo.library.collectAsState()
    val user by app.repo.user.collectAsState()
    val dl by app.downloads.states.collectAsState()
    val name = nameArg?.let { AppState.dec(it) }
    val rels: List<String> = when (kind) {
        Collection.LIKED -> user.liked.asReversed()
        Collection.HISTORY -> user.history.map { it.rel }
        Collection.PLAYLIST -> user.playlists[name] ?: return NotFound("playlist")
        Collection.DOWNLOADS -> lib.tracks.map { it.rel }.filter { dl[it] != null }   // in library order: artist, album, track
    }
    val extLikes by app.repo.sources.likes.collectAsState()
    // Liked Songs also has songs liked on a source, until they're in the library (newest first, as on the website).
    val tracks: List<Track> = remember(rels, lib, extLikes) {
        (if (kind == Collection.LIKED) app.repo.sources.likedTracks() else emptyList()) + rels.mapNotNull { lib.byRel[it] }
    }
    // On Downloads, podcast episodes saved on the phone come after the songs.
    val episodes = remember(dl, kind) {
        if (kind != Collection.DOWNLOADS) emptyList()
        else dl.keys.filter { com.xo.axdio.data.Podcasts.isPod(it) }.mapNotNull { app.repo.podcasts.track(it) }.sortedByDescending { it.added }
    }
    val title = when (kind) { Collection.LIKED -> "Liked Songs"; Collection.HISTORY -> "Recently played"; Collection.PLAYLIST -> name!!; Collection.DOWNLOADS -> "Downloads" }
    var menu by remember { mutableStateOf(false) }
    var rename by remember { mutableStateOf(false) }
    var delete by remember { mutableStateOf(false) }
    val pickCtx = androidx.compose.ui.platform.LocalContext.current
    val coverScope = androidx.compose.runtime.rememberCoroutineScope()
    // Change cover: the picture goes to the server as it is (up to 10 MB); the server cuts it to a square JPEG.
    val coverPicker = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null && name != null) coverScope.launch {
            val got = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                runCatching {
                    pickCtx.contentResolver.openInputStream(uri)?.use { inp ->
                        val buf = java.io.ByteArrayOutputStream(); val chunk = ByteArray(64 * 1024); var total = 0
                        while (true) { val n = inp.read(chunk); if (n < 0) break; total += n; if (total > 10 * 1024 * 1024) return@runCatching ByteArray(0); buf.write(chunk, 0, n) }
                        buf.toByteArray()
                    }
                }.getOrNull()
            }
            when {
                got == null -> app.repo.toast("Couldn't open that picture")
                got.isEmpty() -> app.repo.toast("That image is over 10 MB.")
                else -> app.repo.setPlaylistCover(name, got, pickCtx.contentResolver.getType(uri) ?: "image/jpeg")
            }
        }
    }

    DetailPage(
        title = title,
        coverRel = if (kind == Collection.PLAYLIST) tracks.firstOrNull()?.rel else null,
        coverUrl = if (kind == Collection.PLAYLIST) user.playlistCover(name!!)?.let { app.api.url(it) } else null,
        coverIcon = when (kind) { Collection.LIKED -> Icons.Rounded.Favorite; Collection.HISTORY -> Icons.Rounded.History; Collection.DOWNLOADS -> Icons.Rounded.DownloadForOffline; else -> Icons.AutoMirrored.Rounded.QueueMusic },
        header = {
            val ctx = androidx.compose.ui.platform.LocalContext.current
            val used = if (kind == Collection.DOWNLOADS) remember(dl) { app.downloads.bytesUsed() } else 0L
            Meta(listOfNotNull(if (kind == Collection.PLAYLIST) "Playlist" else null, plural(tracks.size, "song"), if (episodes.isNotEmpty()) plural(episodes.size, "episode") else null,
                tracks.takeIf { it.isNotEmpty() }?.let { fmtTotal(it.sumOf { t -> t.durationSec }) },
                if (used > 0) android.text.format.Formatter.formatShortFileSize(ctx, used) else null).joinToString(" · "))
            if (kind == Collection.DOWNLOADS) DownloadStatus(rels + episodes.map { it.rel }, dl)
            Spacer(Modifier.height(8.dp))
            if (tracks.isNotEmpty()) PlayButtons({ app.play(tracks) }, { app.shuffle(tracks) }) {
                if (kind != Collection.HISTORY) DownloadAllButton(tracks)
                if (kind == Collection.PLAYLIST) Box {
                    IconButton(onClick = { menu = true }) { Icon(Icons.Rounded.MoreVert, "Playlist options", tint = TextMid) }
                    DropdownMenu(menu, { menu = false }, containerColor = Surface1) {
                        DropdownMenuItem({ Text("Rename") }, { menu = false; rename = true }, leadingIcon = { Icon(Icons.Rounded.Edit, null) })
                        DropdownMenuItem({ Text("Change cover") }, { menu = false; coverPicker.launch(androidx.activity.result.PickVisualMediaRequest(androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                            leadingIcon = { Icon(Icons.Rounded.Image, null) })
                        if (user.playlistCover(name!!) != null) DropdownMenuItem({ Text("Use the album covers") }, { menu = false; app.repo.setPlaylistCover(name, null) },
                            leadingIcon = { Icon(Icons.Rounded.HideImage, null) })
                        DropdownMenuItem({ Text("Delete playlist") }, { menu = false; delete = true }, leadingIcon = { Icon(Icons.Rounded.Delete, null) })
                    }
                }
            } else if (kind == Collection.PLAYLIST) Row(Modifier.padding(top = 4.dp)) {
                TextButton(onClick = { rename = true }) { Text("Rename") }
                TextButton(onClick = { delete = true }) { Text("Delete", color = MaterialTheme.colorScheme.error) }
            }
        },
    ) {
        if (tracks.isEmpty() && episodes.isEmpty()) item {
            EmptyState(
                when (kind) { Collection.LIKED -> Icons.Rounded.Favorite; Collection.DOWNLOADS -> Icons.Rounded.DownloadForOffline; else -> Icons.AutoMirrored.Rounded.QueueMusic },
                when (kind) { Collection.LIKED -> "Songs you like will appear here"; Collection.HISTORY -> "Nothing played yet"; Collection.DOWNLOADS -> "No downloads yet"; else -> "This playlist is empty" },
                when (kind) {
                    Collection.LIKED -> "Tap ♥ on any song to save it here."; Collection.HISTORY -> "Songs you play show up here."
                    Collection.DOWNLOADS -> "Tap the download button on an album or playlist to listen without a connection."
                    else -> "Long-press any song and choose Add to playlist."
                },
            )
        }
        itemsIndexed(tracks, key = { i, t -> "$i/${t.rel}" }) { i, t -> TrackRow(t, { app.play(tracks, i) }, playlist = if (kind == Collection.PLAYLIST) name else null) }
        if (episodes.isNotEmpty()) {
            item { Text("Podcast episodes", style = com.xo.axdio.ui.theme.SectionTitle, modifier = Modifier.padding(start = 16.dp, top = 16.dp, bottom = 6.dp)) }
            itemsIndexed(episodes, key = { _, t -> "ep/${t.rel}" }) { i, t -> TrackRow(t, { app.player.playEpisodes(episodes, i) }) }
        }
    }

    if (rename && name != null) TextDialog("Rename playlist", name, "Save", { rename = false }) { v ->
        app.repo.renamePlaylist(name, v).also { if (it == null && v.trim() != name) { app.nav.popBackStack(); app.openPlaylist(v.trim()) } }
    }
    if (delete && name != null) AlertDialog(
        onDismissRequest = { delete = false }, containerColor = Surface1,
        title = { Text("Delete $name?") }, text = { Text("This removes the playlist on all your devices. The songs stay in your library.") },
        confirmButton = { TextButton(onClick = { delete = false; app.nav.popBackStack(); app.repo.deletePlaylist(name); app.repo.toast("Deleted $name") }) { Text("Delete", color = MaterialTheme.colorScheme.error) } },
        dismissButton = { TextButton(onClick = { delete = false }) { Text("Cancel", color = TextMid) } },
    )
}

/** On the Downloads screen: what's still on its way or failed, with Retry and Cancel. Hidden when everything is saved. */
@Composable
private fun DownloadStatus(rels: List<String>, dl: Map<String, DlState>) {
    val app = LocalApp.current
    val failed = rels.filter { dl[it] == DlState.Failed }
    val pending = rels.filter { dl[it] == DlState.Queued || dl[it] is DlState.Running }
    if (failed.isEmpty() && pending.isEmpty()) return
    val online by app.downloads.online.collectAsState()
    val waitWifi = pending.isNotEmpty() && app.repo.prefs.downloadWifiOnly && !app.downloads.onWifi()
    val running = pending.count { dl[it] is DlState.Running }
    val line = listOfNotNull(
        when {
            pending.isEmpty() -> null
            !online -> "${plural(pending.size, "song")} waiting for a connection"
            waitWifi -> "${plural(pending.size, "song")} waiting for Wi-Fi"
            running > 0 -> "Downloading ${plural(pending.size, "song")}"
            else -> "${plural(pending.size, "song")} waiting"
        },
        if (failed.isNotEmpty()) "${failed.size} failed" else null,
    ).joinToString(" · ")
    Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 12.dp, top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(line, style = MaterialTheme.typography.bodySmall, color = TextMid, modifier = Modifier.weight(1f))
        if (failed.isNotEmpty()) TextButton(onClick = { app.downloads.download(failed); app.repo.toast("Trying ${plural(failed.size, "song")} again") }) { Text("Retry") }
        if (pending.isNotEmpty()) TextButton(onClick = { app.downloads.remove(pending); app.repo.toast("Download cancelled") }) { Text("Cancel", color = TextMid) }
    }
}

/** A colourful square tile for Liked Songs and History, used in the library and on Home. */
@Composable
fun GradientTile(kind: Collection, modifier: Modifier = Modifier) {
    val (a, b) = when (kind) {
        Collection.LIKED -> Color(0xFF4F46E5) to Color(0xFFA5B4FC)
        Collection.DOWNLOADS -> Color(0xFF15803D) to Color(0xFF86EFAC)
        else -> Color(0xFF0F766E) to Color(0xFF5EEAD4)
    }
    Box(modifier.clip(RoundedCornerShape(6.dp)).background(Brush.linearGradient(listOf(a, b))), contentAlignment = Alignment.Center) {
        Icon(when (kind) { Collection.LIKED -> Icons.Rounded.Favorite; Collection.DOWNLOADS -> Icons.Rounded.DownloadForOffline; else -> Icons.Rounded.History }, null, tint = Color.White, modifier = Modifier.fillMaxSize(0.45f))
    }
}
