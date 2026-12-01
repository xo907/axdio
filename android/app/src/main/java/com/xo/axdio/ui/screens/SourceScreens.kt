package com.xo.axdio.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.AddCircleOutline
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.xo.axdio.data.SrcAlbumPage
import com.xo.axdio.data.SrcArtistPage
import com.xo.axdio.ui.AppState
import com.xo.axdio.ui.LocalApp
import com.xo.axdio.ui.components.DetailPage
import com.xo.axdio.ui.components.EmptyState
import com.xo.axdio.ui.components.PlayButtons
import com.xo.axdio.ui.components.TrackRow
import com.xo.axdio.ui.components.plural
import com.xo.axdio.ui.theme.Bg
import com.xo.axdio.ui.theme.SectionTitle
import com.xo.axdio.ui.theme.TextMid

/** Loads a source's page, with a spinner meanwhile and a way back when it isn't available. */
@Composable
private fun <T> SourcePage(key: String, what: String, load: suspend () -> T, content: @Composable (T) -> Unit) {
    val app = LocalApp.current
    var page by remember(key) { mutableStateOf<T?>(null) }
    var error by remember(key) { mutableStateOf<String?>(null) }
    val steps = remember(key) { com.xo.axdio.data.Steps(listOf(
        com.xo.axdio.data.Step("fetch", "Loading this $what", slowAfterMs = 4000, slowNote = "the server is taking longer than usual"),
        com.xo.axdio.data.Step("prep", "Preparing songs and artwork"),
    )) }
    val stepList by steps.flow.collectAsState()
    LaunchedEffect(key) {
        steps.start("fetch", "Asking the server")
        runCatching { load() }
            .onSuccess { steps.done("fetch"); steps.start("prep"); page = it }
            .onFailure { steps.fail("fetch", when (it) {
                is java.net.SocketTimeoutException -> "No answer in time"
                is java.io.IOException -> "Connection problem"
                else -> "The server couldn't load it"
            }); error = "Check your connection, then try again." }
    }
    val p = page
    if (p != null) { content(p); return }
    Box(Modifier.fillMaxSize().background(Bg)) {
        IconButton(onClick = { app.nav.popBackStack() }, modifier = Modifier.statusBarsPadding().padding(4.dp)) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, "Back") }
        if (error != null) Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            EmptyState(Icons.Rounded.CloudOff, "This isn't available", error!!) { TextButton(onClick = { app.nav.popBackStack() }) { Text("Go back") } }
        } else com.xo.axdio.ui.components.StatusSteps(stepList, Modifier.align(Alignment.Center).padding(24.dp).fillMaxWidth())
    }
}

/** Get, Get the rest or Get everything for a source's album or artist; "Asked for" once it was. */
@Composable
private fun GetPill(src: String, item: String, kindKey: String, label: String) {
    val app = LocalApp.current
    val asked by app.repo.sources.asked.collectAsState()
    if (!app.repo.sources.canGet(src) || app.repo.prefs.guest || label.isEmpty()) return
    val done = kindKey in asked
    OutlinedButton(onClick = { app.repo.sources.get(src, item) }, enabled = !done, shape = RoundedCornerShape(50),
        contentPadding = ButtonDefaults.TextButtonContentPadding, modifier = Modifier.padding(start = 4.dp)) {
        Icon(if (done) Icons.Rounded.CheckCircle else Icons.Rounded.AddCircleOutline, null, Modifier.size(18.dp))
        Spacer(Modifier.width(6.dp))
        Text(if (done) "Adding" else label, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
fun SrcAlbumScreen(src: String, idArg: String) {
    val app = LocalApp.current
    val id = AppState.dec(idArg)
    SourcePage("album:$src:$id", "album", { app.repo.sources.albumPage(src, id) }) { d: SrcAlbumPage ->
        val a = d.album
        val songs = d.songs
        val have = songs.count { !it.isExt }
        val ctx = androidx.compose.ui.platform.LocalContext.current
        DetailPage(
            title = a.title, coverRel = songs.firstOrNull()?.rel, coverUrl = a.cover?.let { app.api.artUrl(it) },
            share = {
                // The server is told it was shared, so the link opens (its id is a hash of the album's key).
                app.repo.sharedExternal(src, "album", id)
                com.xo.axdio.ui.components.shareLink(ctx, app.api.url("/album/" + com.xo.axdio.data.shareId("a", "@$src-album:$id")),
                    "${a.title} · ${a.artist}", "Share album")
            },
            header = {
                Row(Modifier.padding(top = 10.dp).clickable(enabled = a.artistId.isNotEmpty()) { app.openSrcArtist(src, a.artistId) }.padding(horizontal = 10.dp, vertical = 4.dp)) {
                    Text(a.artist, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                }
                Text(listOf(a.type, a.year, plural(songs.size, "song")).filter { it.isNotEmpty() }.joinToString(" · "),
                    style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 6.dp, start = 20.dp, end = 20.dp))
                Spacer(Modifier.height(8.dp))
                if (songs.isNotEmpty()) PlayButtons({ app.play(songs) }, { app.shuffle(songs) }) {
                    GetPill(src, a.item, a.kindKey, if (have == songs.size) "" else if (have > 0) "Add the rest" else "Add to library")
                }
            },
        ) {
            itemsIndexed(songs, key = { i, t -> "$i/${t.rel}" }) { i, t -> TrackRow(t, { app.play(songs, i) }, number = i + 1, showCover = false) }
        }
    }
}

@Composable
fun SrcArtistScreen(src: String, idArg: String) {
    val app = LocalApp.current
    val id = AppState.dec(idArg)
    SourcePage("artist:$src:$id", "artist", { app.repo.sources.artistPage(src, id) }) { d: SrcArtistPage ->
        val a = d.artist
        val lib = app.repo.sources.libArtist(a.name)
        var more by remember { mutableStateOf(false) }
        val releases = d.albums.size + d.singles.size
        val ctx = androidx.compose.ui.platform.LocalContext.current
        DetailPage(
            title = a.name, coverRel = d.songs.firstOrNull()?.rel, coverUrl = a.cover?.let { app.api.artUrl(it) }, coverShape = CircleShape,
            share = {
                app.repo.sharedExternal(src, "artist", id)
                com.xo.axdio.ui.components.shareLink(ctx, app.api.url("/artist/" + com.xo.axdio.data.shareId("r", "@$src-artist:$id")), a.name, "Share artist")
            },
            coverIcon = Icons.Rounded.Person, coverSize = 200.dp,
            header = {
                Text(listOf(a.listeners.takeIf { it.isNotEmpty() }?.let { "$it monthly listeners" }.orEmpty(), if (releases > 0) plural(releases, "release") else "")
                    .filter { it.isNotEmpty() }.joinToString(" · "),
                    style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 6.dp, start = 20.dp, end = 20.dp))
                Spacer(Modifier.height(4.dp))
                if (d.songs.isNotEmpty()) PlayButtons({ app.play(d.songs) }, { app.shuffle(d.songs) }) {
                    GetPill(src, a.item, a.kindKey, if (lib != null) "Add the rest" else "Add to library")
                }
            },
        ) {
            if (d.songs.isNotEmpty()) {
                item { Text("Popular", style = SectionTitle, modifier = Modifier.padding(start = 16.dp, top = 12.dp, bottom = 6.dp)) }
                val shown = d.songs.take(if (more) 10 else 5)
                itemsIndexed(shown, key = { i, t -> "p$i/${t.rel}" }) { i, t -> TrackRow(t, { app.play(d.songs, i) }) }
                if (d.songs.size > 5) item {
                    Text(if (more) "Show less" else "See more", style = MaterialTheme.typography.labelLarge, color = TextMid,
                        modifier = Modifier.padding(start = 16.dp, top = 4.dp).clickable { more = !more }.padding(horizontal = 8.dp, vertical = 6.dp))
                }
            }
            if (d.albums.isNotEmpty()) item { com.xo.axdio.ui.components.Section("Albums") { com.xo.axdio.ui.components.SrcAlbumShelf(d.albums) } }
            if (d.singles.isNotEmpty()) item { com.xo.axdio.ui.components.Section("Singles and EPs") { com.xo.axdio.ui.components.SrcAlbumShelf(d.singles) } }
        }
    }
}
