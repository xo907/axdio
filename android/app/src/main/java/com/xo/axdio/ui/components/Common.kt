package com.xo.axdio.ui.components

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.QueueMusic
import androidx.compose.material.icons.rounded.AddCircleOutline
import androidx.compose.material.icons.rounded.ArrowCircleDown
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DownloadForOffline
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.MusicNote
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Shuffle
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarBorder
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil3.compose.SubcomposeAsyncImage
import com.xo.axdio.data.Album
import com.xo.axdio.data.Artist
import com.xo.axdio.data.Track
import com.xo.axdio.playback.DlState
import com.xo.axdio.ui.LocalApp
import com.xo.axdio.ui.theme.SectionTitle
import com.xo.axdio.ui.theme.Surface2
import com.xo.axdio.ui.theme.Surface3
import com.xo.axdio.ui.theme.TextLo
import com.xo.axdio.ui.theme.TextMid

fun fmtTime(sec: Double): String {
    val s = sec.toLong().coerceAtLeast(0)
    return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, s / 60 % 60, s % 60) else "%d:%02d".format(s / 60, s % 60)
}

fun fmtTotal(sec: Double): String {
    val m = (sec / 60).toInt().let { if (it == 0 && sec > 0) 1 else it }
    return if (m >= 60) "${m / 60} hr ${m % 60} min" else "$m min"
}

fun plural(n: Int, one: String) = "$n ${if (n == 1) one else one + "s"}"

/** Share a link to something on the server (a song, album or artist page) through Android's share sheet. */
fun shareLink(ctx: android.content.Context, url: String, text: String, title: String) {
    val send = android.content.Intent(android.content.Intent.ACTION_SEND).setType("text/plain")
        .putExtra(android.content.Intent.EXTRA_TEXT, "$text\n$url")
    ctx.startActivity(android.content.Intent.createChooser(send, title))
}

/** The ids in share links: the server's keys for an album ("artist\u0001album") and an artist (lower case). */
fun albumShareKey(artist: String, album: String) = "${artist.trim().lowercase()}\u0001${album.trim().lowercase()}"
fun artistShareKey(artist: String) = artist.trim().lowercase()

/** Cover art for a song; a quiet placeholder while it loads or when the song has none. */
@Composable
fun Cover(rel: String?, modifier: Modifier = Modifier, shape: Shape = RoundedCornerShape(6.dp), icon: ImageVector = Icons.Rounded.MusicNote) {
    val app = LocalApp.current
    BoxWithConstraints(modifier.clip(shape).background(Surface2), contentAlignment = Alignment.Center) {
        // A copy as big as it's shown (a row gets a small one, not the whole embedded art); Now Playing gets the full art.
        val w = constraints.maxWidth
        val size = when { w <= 96 -> 96; w <= 192 -> 192; w <= 384 -> 384; else -> null }
        if (rel != null) SubcomposeAsyncImage(
            model = app.api.coverUrl(rel, size),
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize(),
            loading = { Placeholder(icon) },
            error = { Placeholder(icon) },
        ) else Placeholder(icon)
    }
}

/** An artist's picture (or their first album's cover when the server has none for them), as big as it's shown. */
@Composable
fun ArtistCover(artist: com.xo.axdio.data.Artist, modifier: Modifier = Modifier, shape: Shape = CircleShape) {
    if (artist.pic == null) return Cover(artist.cover.rel, modifier, shape, Icons.Rounded.Person)
    val app = LocalApp.current
    BoxWithConstraints(modifier.clip(shape).background(Surface2), contentAlignment = Alignment.Center) {
        val w = constraints.maxWidth
        val size = when { w <= 96 -> 96; w <= 192 -> 192; w <= 384 -> 384; else -> null }
        SubcomposeAsyncImage(
            model = app.api.artistCoverUrl(artist, size),
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize(),
            loading = { Placeholder(Icons.Rounded.Person) },
            error = { Placeholder(Icons.Rounded.Person) },
        )
    }
}

@Composable
private fun Placeholder(icon: ImageVector) {
    Box(Modifier.fillMaxSize().background(Surface2), contentAlignment = Alignment.Center) {
        Icon(icon, null, tint = TextLo, modifier = Modifier.fillMaxSize(0.4f))
    }
}

/** Three bouncing bars beside the song that's playing. */
@Composable
fun PlayingBars(playing: Boolean, color: Color = MaterialTheme.colorScheme.primary, modifier: Modifier = Modifier) {
    val t = rememberInfiniteTransition(label = "bars")
    val h = listOf(0, 180, 360).map { d ->
        t.animateFloat(0.3f, 1f, infiniteRepeatable(tween(420, delayMillis = d), RepeatMode.Reverse), label = "b$d")
    }
    Row(modifier.size(14.dp), horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.Bottom) {
        h.forEach { v ->
            Box(Modifier.width(3.dp).fillMaxHeightFraction(if (playing) v.value else 0.35f).background(color, RoundedCornerShape(1.dp)))
        }
    }
}

private fun Modifier.fillMaxHeightFraction(f: Float) = this.then(Modifier.height((14 * f).dp))

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun TrackRow(
    track: Track,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    number: Int? = null,
    showCover: Boolean = true,
    playlist: String? = null,
) {
    val app = LocalApp.current
    // Only what concerns this row (it's redrawn when that changes, not on every player event or download tick):
    // 0 not the song playing, 1 the current song, paused, 2 playing; and this song's download.
    val mine by remember(track.rel) { app.player.state.map { if (it.current != track.rel) 0 else if (it.playing) 2 else 1 }.distinctUntilChanged() }
        .collectAsState(app.player.state.value.let { if (it.current != track.rel) 0 else if (it.playing) 2 else 1 })
    val current = mine != 0
    val accent = MaterialTheme.colorScheme.primary
    val state by remember(track.rel) { app.downloads.states.map { it[track.rel] }.distinctUntilChanged() }.collectAsState(app.downloads.states.value[track.rel])
    val online by app.downloads.online.collectAsState()
    Row(
        modifier
            .fillMaxWidth()
            .alpha(if (!online && state != DlState.Done) 0.4f else 1f)
            .combinedClickable(onClick = onClick, onLongClick = { app.trackMenu = com.xo.axdio.ui.TrackMenuRequest(track, playlist) })
            .padding(start = 16.dp, end = 4.dp, top = 7.dp, bottom = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (number != null && !showCover) {
            Box(Modifier.width(28.dp), contentAlignment = Alignment.CenterStart) {
                if (current) PlayingBars(mine == 2) else Text("$number", color = TextMid, style = MaterialTheme.typography.bodyMedium)
            }
        }
        if (showCover) {
            Box {
                Cover(track.rel, Modifier.size(48.dp), RoundedCornerShape(4.dp))
                if (current) Box(Modifier.size(48.dp).clip(RoundedCornerShape(4.dp)).background(Color.Black.copy(alpha = 0.45f)), contentAlignment = Alignment.Center) { PlayingBars(mine == 2) }
            }
            Spacer(Modifier.width(12.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(track.title, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyLarge,
                color = if (current) accent else MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.Medium)
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (!track.isExt) DownloadBadge(state)
                Text(track.displayArtist, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium)
            }
        }
        IconButton(onClick = { app.trackMenu = com.xo.axdio.ui.TrackMenuRequest(track, playlist) }) {
            Icon(Icons.Rounded.MoreVert, "More", tint = TextMid)
        }
    }
}

@Composable
fun AlbumCard(album: Album, modifier: Modifier = Modifier, width: Dp = 148.dp, subtitle: String? = null) {
    val app = LocalApp.current
    Column(modifier.width(width).clip(RoundedCornerShape(8.dp)).clickable { app.openAlbum(album) }.padding(bottom = 4.dp)) {
        Cover(album.cover.rel, Modifier.fillMaxWidth().aspectRatio(1f), RoundedCornerShape(8.dp))
        Spacer(Modifier.height(8.dp))
        Text(album.title, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.titleSmall)
        Text(subtitle ?: album.artist, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
fun ArtistCard(artist: Artist, modifier: Modifier = Modifier, width: Dp = 120.dp) {
    val app = LocalApp.current
    Column(modifier.width(width).clip(RoundedCornerShape(8.dp)).clickable { app.openArtist(artist.name) }.padding(bottom = 4.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        ArtistCover(artist, Modifier.fillMaxWidth().aspectRatio(1f))
        Spacer(Modifier.height(8.dp))
        Text(artist.name, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.titleSmall)
        Text("Artist", style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
fun Section(title: String, action: String? = null, onAction: (() -> Unit)? = null, content: @Composable () -> Unit) {
    Column(Modifier.padding(top = 22.dp)) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(title, style = SectionTitle, modifier = Modifier.weight(1f))
            if (action != null && onAction != null) Text(action, style = MaterialTheme.typography.labelLarge, color = TextMid,
                modifier = Modifier.clip(RoundedCornerShape(50)).clickable(onClick = onAction).padding(horizontal = 8.dp, vertical = 4.dp))
        }
        Spacer(Modifier.height(12.dp))
        content()
    }
}

@Composable
fun AlbumShelf(albums: List<Album>, subtitle: (Album) -> String? = { null }) {
    LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        items(albums, key = { it.key }) { AlbumCard(it, subtitle = subtitle(it)) }
    }
}

@Composable
fun ArtistShelf(artists: List<Artist>) {
    LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        items(artists, key = { it.name }) { ArtistCard(it) }
    }
}

/** The big round play button and a shuffle button, as on album, artist and playlist pages. */
@Composable
fun PlayButtons(onPlay: () -> Unit, onShuffle: () -> Unit, modifier: Modifier = Modifier, extra: @Composable () -> Unit = {}) {
    Row(modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        extra()
        Spacer(Modifier.weight(1f))
        IconButton(onClick = onShuffle, modifier = Modifier.size(48.dp)) { Icon(Icons.Rounded.Shuffle, "Shuffle", tint = TextMid, modifier = Modifier.size(26.dp)) }
        Spacer(Modifier.width(8.dp))
        FilledIconButton(onClick = onPlay, modifier = Modifier.size(56.dp), colors = IconButtonDefaults.filledIconButtonColors(containerColor = MaterialTheme.colorScheme.primary)) {
            Icon(Icons.Rounded.PlayArrow, "Play", modifier = Modifier.size(32.dp))
        }
    }
}

@Composable
fun EmptyState(icon: ImageVector, title: String, body: String, modifier: Modifier = Modifier, action: @Composable () -> Unit = {}) {
    Column(modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 48.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(72.dp).clip(CircleShape).background(Surface3), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = TextMid, modifier = Modifier.size(34.dp))
        }
        Spacer(Modifier.height(16.dp))
        Text(title, style = MaterialTheme.typography.titleLarge)
        Spacer(Modifier.height(6.dp))
        Text(body, style = MaterialTheme.typography.bodyMedium, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        Spacer(Modifier.height(16.dp))
        action()
    }
}

/** A small green arrow before the artist name once a song is on the phone (a spinner while it downloads). */
@Composable
fun DownloadBadge(state: DlState?) {
    when (state) {
        DlState.Done -> Icon(androidx.compose.material.icons.Icons.Rounded.DownloadForOffline, "Downloaded", tint = MaterialTheme.colorScheme.primary,
            modifier = Modifier.padding(end = 5.dp).size(15.dp))
        is DlState.Running, DlState.Queued -> androidx.compose.material3.CircularProgressIndicator(
            progress = { (state as? DlState.Running)?.percent?.div(100f) ?: 0f },
            modifier = Modifier.padding(end = 5.dp).size(13.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.primary, trackColor = Surface3)
        else -> {}
    }
}

/**
 * Download button for a whole album or playlist: an outline arrow, a ring that fills as songs arrive,
 * and a filled green arrow once all of them are on the phone (tap again to remove them).
 */
@Composable
fun DownloadAllButton(tracks: List<Track>) {
    val app = LocalApp.current
    val dl by app.downloads.states.collectAsState()
    val rels = tracks.filter { !it.isExt }.map { it.rel }   // songs from sources aren't in the library, so can't be saved
    if (rels.isEmpty()) return
    val done = rels.count { dl[it] == DlState.Done }
    val busy = rels.any { dl[it] is DlState.Running || dl[it] == DlState.Queued }
    var confirm by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf(false) }
    IconButton(onClick = {
        when {
            done == rels.size -> confirm = true
            busy -> app.downloads.remove(rels.filter { dl[it] != DlState.Done })
            else -> { app.downloads.download(rels); app.repo.toast(if (app.repo.prefs.downloadWifiOnly && !app.downloads.onWifi()) "Downloads will start on Wi-Fi" else "Downloading ${plural(rels.size - done, "song")}") }
        }
    }) {
        when {
            done == rels.size -> Icon(androidx.compose.material.icons.Icons.Rounded.DownloadForOffline, "Remove download", tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(30.dp))
            busy -> Box(contentAlignment = Alignment.Center) {
                val frac = (done + rels.sumOf { (dl[it] as? DlState.Running)?.percent ?: 0 } / 100f) / rels.size
                androidx.compose.material3.CircularProgressIndicator(progress = { frac }, modifier = Modifier.size(26.dp), strokeWidth = 2.5.dp,
                    color = MaterialTheme.colorScheme.primary, trackColor = Surface3)
                Icon(androidx.compose.material.icons.Icons.Rounded.Close, "Cancel download", tint = TextMid, modifier = Modifier.size(14.dp))
            }
            else -> Icon(androidx.compose.material.icons.Icons.Rounded.ArrowCircleDown, "Download", tint = TextMid, modifier = Modifier.size(30.dp))
        }
    }
    if (confirm) androidx.compose.material3.AlertDialog(
        onDismissRequest = { confirm = false }, containerColor = com.xo.axdio.ui.theme.Surface1,
        title = { Text("Remove from downloads?") },
        text = { Text("You won't be able to play ${if (rels.size == 1) "this song" else "these songs"} offline any more.") },
        confirmButton = { androidx.compose.material3.TextButton(onClick = { confirm = false; app.downloads.remove(rels); app.repo.toast("Removed from downloads") }) { Text("Remove", color = MaterialTheme.colorScheme.error) } },
        dismissButton = { androidx.compose.material3.TextButton(onClick = { confirm = false }) { Text("Cancel", color = TextMid) } },
    )
}

/** Whether a song is liked: the account's likes, or, for a song from a source, its likes kept until it arrives. */
@Composable
fun rememberLiked(t: Track): Boolean {
    val app = LocalApp.current
    val user by app.repo.user.collectAsState()
    val ext by app.repo.sources.likes.collectAsState()
    return if (t.isExt && t.src != com.xo.axdio.data.Sources.LENT) t.rel in ext else t.rel in user.likedSet
}

/** A source's album as a card; opens its page. */
@Composable
fun SrcAlbumCard(a: com.xo.axdio.data.SrcAlbum, modifier: Modifier = Modifier, width: Dp = 148.dp) {
    val app = LocalApp.current
    Column(modifier.width(width).clip(RoundedCornerShape(8.dp)).clickable { app.openSrcAlbum(a.src, a.id) }.padding(bottom = 4.dp)) {
        CoverUrl(a.cover?.let { app.api.artUrl(it) }, Modifier.fillMaxWidth().aspectRatio(1f), RoundedCornerShape(8.dp))
        Spacer(Modifier.height(8.dp))
        Text(a.title, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.titleSmall)
        Text(listOf(a.year, a.artist).filter { it.isNotEmpty() }.joinToString(" · ").ifEmpty { a.type }, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
fun SrcArtistCard(a: com.xo.axdio.data.SrcArtist, modifier: Modifier = Modifier, width: Dp = 120.dp) {
    val app = LocalApp.current
    Column(modifier.width(width).clip(RoundedCornerShape(8.dp)).clickable { app.openSrcArtist(a.src, a.id) }.padding(bottom = 4.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        CoverUrl(a.cover?.let { app.api.artUrl(it) }, Modifier.fillMaxWidth().aspectRatio(1f), CircleShape, Icons.Rounded.Person)
        Spacer(Modifier.height(8.dp))
        Text(a.name, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.titleSmall)
        Text("Artist", style = MaterialTheme.typography.bodySmall, maxLines = 1)
    }
}

@Composable
fun SrcAlbumShelf(albums: List<com.xo.axdio.data.SrcAlbum>) {
    LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        items(albums, key = { it.src + it.id }) { SrcAlbumCard(it) }
    }
}

/** Artwork from an address (or a placeholder). */
@Composable
fun CoverUrl(url: String?, modifier: Modifier = Modifier, shape: Shape = RoundedCornerShape(6.dp), icon: ImageVector = Icons.Rounded.MusicNote) {
    Box(modifier.clip(shape).background(Surface2), contentAlignment = Alignment.Center) {
        if (url != null) SubcomposeAsyncImage(model = url, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize(),
            loading = { Placeholder(icon) }, error = { Placeholder(icon) })
        else Placeholder(icon)
    }
}

/** A playlist's cover: the picture chosen for it in the web player, else its first song's cover. */
@Composable
fun PlaylistCover(name: String, rels: List<String>, modifier: Modifier = Modifier, shape: Shape = RoundedCornerShape(6.dp)) {
    val app = LocalApp.current
    val user by app.repo.user.collectAsState()
    val own = user.playlistCover(name)
    if (own == null) return Cover(rels.firstOrNull(), modifier, shape, Icons.AutoMirrored.Rounded.QueueMusic)
    BoxWithConstraints(modifier.clip(shape).background(Surface2), contentAlignment = Alignment.Center) {
        val w = constraints.maxWidth
        val size = when { w <= 96 -> 96; w <= 192 -> 192; w <= 384 -> 384; else -> null }
        SubcomposeAsyncImage(model = app.api.url(own + if (size != null) "?s=$size" else ""), contentDescription = null, contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize(), loading = { Placeholder(Icons.AutoMirrored.Rounded.QueueMusic) }, error = { Placeholder(Icons.AutoMirrored.Rounded.QueueMusic) })
    }
}

/** A song's rating as five stars: tap one to rate the song that many stars, tap the star it's on again to take the
 *  rating off. Synced with the account like the web player's stars. */
@Composable
fun RatingStars(rel: String, modifier: Modifier = Modifier, size: Dp = 22.dp, box: Dp = 40.dp, off: Color = TextMid) {
    val app = LocalApp.current
    val user by app.repo.user.collectAsState()
    val n = user.ratings[rel] ?: 0
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        for (i in 1..5) {
            IconButton(onClick = {
                val to = if (n == i) 0 else i
                app.repo.setRating(rel, to)
                if (to == 0) app.repo.toast("Rating removed")
            }, modifier = Modifier.size(box)) {
                Icon(if (i <= n) Icons.Rounded.Star else Icons.Rounded.StarBorder, if (i == 1) "1 star" else "$i stars",
                    tint = if (i <= n) MaterialTheme.colorScheme.primary else off, modifier = Modifier.size(size))
            }
        }
    }
}
