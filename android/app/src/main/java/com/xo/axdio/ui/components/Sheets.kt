package com.xo.axdio.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.PlaylistAdd
import androidx.compose.material.icons.automirrored.rounded.QueueMusic
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AddCircleOutline
import androidx.compose.material.icons.rounded.Album
import androidx.compose.material.icons.rounded.Block
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Podcasts
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.DownloadForOffline
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.FavoriteBorder
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Radio
import androidx.compose.material.icons.rounded.RemoveCircleOutline
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material.icons.rounded.StarOutline
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.xo.axdio.ui.LocalApp
import com.xo.axdio.ui.theme.Surface1
import com.xo.axdio.ui.theme.TextMid

/** The sheets and dialogs any screen can open through [com.xo.axdio.ui.AppState]. */
@Composable
fun SharedSheets() {
    val app = LocalApp.current
    app.trackMenu?.let { TrackMenuSheet() }
    app.addToPlaylist?.let { PlaylistPickerSheet(it) }
    app.createPlaylist?.let { CreatePlaylistDialog(it) }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TrackMenuSheet() {
    val app = LocalApp.current
    val req = app.trackMenu ?: return
    val t = req.track
    val liked = rememberLiked(t)
    val asked by app.repo.sources.asked.collectAsState()
    val dl by app.downloads.states.collectAsState()
    val dlState = dl[t.rel]
    val ctx = LocalContext.current
    val close = { app.trackMenu = null }
    ModalBottomSheet(onDismissRequest = close, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Surface1) {
        Column(Modifier.navigationBarsPadding().padding(bottom = 8.dp)) {
            Row(Modifier.padding(horizontal = 20.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Cover(t.rel, Modifier.size(52.dp), RoundedCornerShape(4.dp))
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f)) {
                    Text(t.title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text("${t.displayArtist} · ${t.album}", style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            HorizontalDivider(Modifier.padding(vertical = 10.dp), color = MaterialTheme.colorScheme.outlineVariant)
            // A podcast episode: only what fits an episode (no likes, playlists or sharing).
            if (com.xo.axdio.data.Podcasts.isPod(t.rel)) {
                val places by app.repo.podcasts.places.collectAsState()
                val played = places[t.rel]?.done == true
                if (!app.repo.prefs.guest) MenuItem(Icons.Rounded.CheckCircle, if (played) "Mark as not played" else "Mark as played") { app.repo.podcasts.mark(t.rel, !played); close() }
                if (dlState == null || dlState == com.xo.axdio.playback.DlState.Failed)
                    MenuItem(Icons.Rounded.Download, if (dlState == null) "Download" else "Retry download") { app.repo.podcasts.download(listOf(t.rel)); app.repo.toast("Downloading"); close() }
                else MenuItem(Icons.Rounded.DownloadForOffline, if (dlState == com.xo.axdio.playback.DlState.Done) "Remove download" else "Cancel download",
                    tint = MaterialTheme.colorScheme.primary) { app.repo.podcasts.removeDownload(listOf(t.rel)); close() }
                MenuItem(Icons.Rounded.SkipNext, "Play next") { app.player.playNext(listOf(t)); app.repo.toast("Playing next"); close() }
                MenuItem(Icons.AutoMirrored.Rounded.QueueMusic, "Add to queue") { app.player.addToQueue(listOf(t)); app.repo.toast("Added to queue"); close() }
                MenuItem(Icons.Rounded.Podcasts, "Go to podcast") { close(); app.openTrackAlbum(t) }
                return@Column
            }
            MenuItem(if (liked) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder, if (liked) "Remove from Liked Songs" else "Add to Liked Songs",
                tint = if (liked) MaterialTheme.colorScheme.primary else null) {
                val on = app.repo.toggleLike(t.rel); close()
                if (!app.repo.prefs.guest) app.repo.toast(if (on) "Added to Liked Songs" else "Removed from Liked Songs")
            }
            if (app.repo.canRate(t.rel)) Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 14.dp, top = 2.dp, bottom = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.StarOutline, null, tint = TextMid)
                Spacer(Modifier.width(18.dp))
                Text("Rating", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                RatingStars(t.rel)
            }
            // A song from a source: bring it into the library (it can't be downloaded or put in playlists until then).
            if (t.isExt) {
                val key = "song:" + t.rel.substringAfter('/')
                if (app.repo.sources.canGet(t.src) && !app.repo.prefs.guest && key !in asked)
                    MenuItem(Icons.Rounded.AddCircleOutline, "Add to your library") { close(); app.repo.sources.get(t.src!!, t.item ?: "{}") }
            } else if (dlState == null || dlState == com.xo.axdio.playback.DlState.Failed)
                MenuItem(Icons.Rounded.Download, if (dlState == null) "Download" else "Retry download") { app.downloads.download(listOf(t.rel)); app.repo.toast("Downloading"); close() }
            else MenuItem(Icons.Rounded.DownloadForOffline, if (dlState == com.xo.axdio.playback.DlState.Done) "Remove download" else "Cancel download",
                tint = MaterialTheme.colorScheme.primary) { app.downloads.remove(listOf(t.rel)); close() }
            MenuItem(Icons.Rounded.SkipNext, "Play next") { app.player.playNext(listOf(t)); app.repo.toast("Playing next"); close() }
            MenuItem(Icons.AutoMirrored.Rounded.QueueMusic, "Add to queue") { app.player.addToQueue(listOf(t)); app.repo.toast("Added to queue"); close() }
            MenuItem(Icons.Rounded.Radio, "Start song radio") { close(); app.startSongRadio(t) }
            if (!app.repo.prefs.guest && !t.isExt) MenuItem(Icons.AutoMirrored.Rounded.PlaylistAdd, "Add to playlist") { close(); app.addToPlaylist = listOf(t.rel) }
            if (req.playlist != null) MenuItem(Icons.Rounded.RemoveCircleOutline, "Remove from this playlist") {
                app.repo.removeFromPlaylist(req.playlist, t.rel); close()
            }
            if (!app.repo.prefs.guest && !t.isExt) {
                val hidden = app.repo.isHidden(t.rel)
                MenuItem(Icons.Rounded.Block, if (hidden) "Unhide song" else "Hide song") {
                    app.repo.setHidden(t.rel, !hidden); close()
                    app.repo.toast(if (hidden) "\"${t.title}\" will play again" else "\"${t.title}\" won't play unless you pick it")
                }
            }
            MenuItem(Icons.Rounded.Album, "Go to album") { close(); app.openTrackAlbum(t) }
            MenuItem(Icons.Rounded.Person, "Go to artist") { close(); app.openTrackArtist(t) }
            MenuItem(Icons.Rounded.Share, "Share") {
                close()
                // An External song's link works once the server knows it was shared (its id is a hash of the path).
                if (t.isExt && t.src != com.xo.axdio.data.Sources.LENT) app.repo.sharedExternal(t.src!!, "song", t.rel.substringAfter('/'))
                val link = app.api.url("/track/" + com.xo.axdio.data.shareId("t", t.rel))
                val send = android.content.Intent(android.content.Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(android.content.Intent.EXTRA_TEXT, "${t.title} · ${t.displayArtist}\n$link")
                ctx.startActivity(android.content.Intent.createChooser(send, "Share song"))
            }
        }
    }
}

@Composable
fun MenuItem(icon: ImageVector, label: String, tint: androidx.compose.ui.graphics.Color? = null, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 20.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = tint ?: TextMid)
        Spacer(Modifier.width(18.dp))
        Text(label, style = MaterialTheme.typography.bodyLarge)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PlaylistPickerSheet(rels: List<String>) {
    val app = LocalApp.current
    val user by app.repo.user.collectAsState()
    val close = { app.addToPlaylist = null }
    ModalBottomSheet(onDismissRequest = close, containerColor = Surface1) {
        Column(Modifier.navigationBarsPadding()) {
            Text("Add to playlist", style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp))
            MenuItem(Icons.Rounded.Add, "New playlist") { close(); app.createPlaylist = rels }
            LazyColumn {
                items(user.playlists.keys.toList()) { name ->
                    val n = user.playlists[name]?.size ?: 0
                    Row(Modifier.fillMaxWidth().clickable { app.repo.addToPlaylist(name, rels); close() }.padding(horizontal = 20.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        PlaylistCover(name, user.playlists[name].orEmpty(), Modifier.size(44.dp), RoundedCornerShape(4.dp))
                        Spacer(Modifier.width(14.dp))
                        Column {
                            Text(name, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(plural(n, "song"), style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
            Spacer(Modifier.size(12.dp))
        }
    }
}

@Composable
private fun CreatePlaylistDialog(rels: List<String>) {
    val app = LocalApp.current
    var name by remember { mutableStateOf("") }
    var err by remember { mutableStateOf<String?>(null) }
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    AlertDialog(
        onDismissRequest = { app.createPlaylist = null },
        containerColor = Surface1,
        title = { Text("New playlist") },
        text = {
            OutlinedTextField(name, { name = it; err = null }, singleLine = true, label = { Text("Name") }, isError = err != null,
                supportingText = if (err != null) { { Text(err.orEmpty()) } } else null, modifier = Modifier.fillMaxWidth().focusRequester(focus))
        },
        confirmButton = {
            TextButton(onClick = {
                err = app.repo.createPlaylist(name, rels)
                if (err == null) {
                    app.createPlaylist = null
                    app.repo.toast(if (rels.isEmpty()) "Created ${name.trim()}" else "Added to ${name.trim()}")
                }
            }) { Text("Create") }
        },
        dismissButton = { TextButton(onClick = { app.createPlaylist = null }) { Text("Cancel", color = TextMid) } },
    )
}

/** A small text-input dialog (rename a playlist, and so on). */
@Composable
fun TextDialog(title: String, initial: String, confirm: String, onDismiss: () -> Unit, onConfirm: (String) -> String?) {
    var v by remember { mutableStateOf(initial) }
    var err by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = onDismiss, containerColor = Surface1, title = { Text(title) },
        text = { OutlinedTextField(v, { v = it; err = null }, singleLine = true, isError = err != null, supportingText = if (err != null) { { Text(err.orEmpty()) } } else null, modifier = Modifier.fillMaxWidth()) },
        confirmButton = { TextButton(onClick = { err = onConfirm(v); if (err == null) onDismiss() }) { Text(confirm) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel", color = TextMid) } },
    )
}
