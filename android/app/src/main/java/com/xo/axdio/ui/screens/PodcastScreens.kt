package com.xo.axdio.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.xo.axdio.data.ApiException
import com.xo.axdio.data.PodEpisode
import com.xo.axdio.data.PodPage
import com.xo.axdio.data.PodPlace
import com.xo.axdio.data.PodShow
import com.xo.axdio.data.Podcasts
import com.xo.axdio.data.Track
import com.xo.axdio.playback.DlState
import com.xo.axdio.ui.AppState
import com.xo.axdio.ui.LocalApp
import com.xo.axdio.ui.components.CoverUrl
import com.xo.axdio.ui.components.DetailPage
import com.xo.axdio.ui.components.EmptyState
import com.xo.axdio.ui.components.plural
import com.xo.axdio.ui.theme.SectionTitle
import com.xo.axdio.ui.theme.Surface2
import com.xo.axdio.ui.theme.TextMid
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

private fun errText(e: Throwable) = when (e) {
    is ApiException -> e.message ?: "The server couldn't do that"
    is java.io.IOException -> "Connection problem. Try again."
    else -> "Something went wrong"
}

/** "3 Dec 2026" (this year: "3 Dec"). */
private fun podDate(sec: Double): String {
    if (sec <= 0) return ""
    val d = java.util.Date((sec * 1000).toLong())
    val sameYear = java.text.SimpleDateFormat("yyyy", java.util.Locale.getDefault()).let { it.format(d) == it.format(java.util.Date()) }
    return java.text.SimpleDateFormat(if (sameYear) "d MMM" else "d MMM yyyy", java.util.Locale.getDefault()).format(d)
}

/** "1 hr 5 min", "42 min". */
private fun podLength(sec: Double): String {
    if (sec <= 0) return ""
    val m = Math.round(sec / 60).toInt().coerceAtLeast(1)
    return if (m >= 60) "${m / 60} hr" + (if (m % 60 > 0) " ${m % 60} min" else "") else "$m min"
}

fun AppState.openPodcast(id: String, feed: String? = null) = go("podcast/" + AppState.enc(id) + "/" + AppState.enc(feed.orEmpty()))

/** Followed podcasts, episodes in progress, and finding new podcasts by name or feed address. */
@Composable
fun PodcastsScreen() {
    val app = LocalApp.current
    val pods = app.repo.podcasts
    val shows by pods.shows.collectAsState()
    val places by pods.places.collectAsState()
    val available by pods.available.collectAsState()
    val focus = LocalFocusManager.current
    var q by rememberSaveable { mutableStateOf("") }
    var results by remember { mutableStateOf<List<PodShow>?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var going by remember { mutableStateOf<List<Track>>(emptyList()) }
    val dl by app.downloads.states.collectAsState()
    val online by app.downloads.online.collectAsState()
    // Episodes on the phone, newest first.
    val saved = remember(dl) { dl.keys.filter { Podcasts.isPod(it) }.mapNotNull { pods.track(it) }.sortedByDescending { it.added } }
    val scope = rememberCoroutineScope()
    LaunchedEffect(online) { if (online) pods.load() }
    LaunchedEffect(shows, places) { if (shows != null) going = pods.inProgress() }
    fun find() {
        val t = q.trim(); if (t.isEmpty()) return
        focus.clearFocus(); busy = true; error = null
        scope.launch {
            runCatching { pods.search(t) }.onSuccess { results = it; if (it.isEmpty()) error = "No podcasts found for \"$t\"." }
                .onFailure { error = errText(it); results = null }
            busy = false
        }
    }
    SubPage("Podcasts") {
        if (!available) {
            EmptyState(Icons.Rounded.Podcasts, "Podcasts are off", "Podcasts are turned off on this server.")
            return@SubPage
        }
        LazyColumn(contentPadding = PaddingValues(bottom = 24.dp)) {
            item {
                TextField(
                    q, { q = it; if (it.isBlank()) { results = null; error = null } }, placeholder = { Text("Find a podcast or paste its feed") }, singleLine = true,
                    leadingIcon = { Icon(Icons.Rounded.Search, null) },
                    trailingIcon = { if (q.isNotEmpty()) IconButton(onClick = { q = ""; results = null; error = null }) { Icon(Icons.Rounded.Close, "Clear") } },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), keyboardActions = KeyboardActions(onSearch = { find() }),
                    shape = RoundedCornerShape(10.dp),
                    colors = TextFieldDefaults.colors(focusedContainerColor = Color.White, unfocusedContainerColor = Color.White, focusedTextColor = Color.Black, unfocusedTextColor = Color.Black,
                        focusedLeadingIconColor = Color.Black, unfocusedLeadingIconColor = Color.Black, focusedTrailingIconColor = Color.Black, unfocusedTrailingIconColor = Color.Black,
                        focusedPlaceholderColor = Color(0xFF52525B), unfocusedPlaceholderColor = Color(0xFF52525B), cursorColor = Color.Black,
                        focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }
            if (busy) item { Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 3.dp) } }
            error?.let { e -> item { Text(e, style = MaterialTheme.typography.bodyMedium, color = TextMid, modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp)) } }
            val res = results
            if (res != null && q.isNotBlank()) {
                if (res.isNotEmpty()) item { Text("Results", style = SectionTitle, modifier = Modifier.padding(start = 16.dp, top = 12.dp, bottom = 6.dp)) }
                items(res, key = { "r" + it.id }) { s ->
                    ShowRow(s, listOf(s.author, if (s.count > 0) plural(s.count, "episode") else "", if (s.subscribed) "Following" else "")
                        .filter { it.isNotEmpty() }.joinToString(" · ")) { app.openPodcast(s.id, s.feed) }
                }
                return@LazyColumn
            }
            if (going.isNotEmpty()) {
                item { Text("Continue listening", style = SectionTitle, modifier = Modifier.padding(start = 16.dp, top = 12.dp, bottom = 6.dp)) }
                items(going, key = { "c" + it.rel }) { t ->
                    val p = places[t.rel]
                    Row(Modifier.fillMaxWidth().clickable { app.player.playEpisodes(listOf(t)) }.padding(horizontal = 16.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        CoverUrl(t.cover?.let { app.api.artUrl(it) }, Modifier.size(56.dp), RoundedCornerShape(6.dp), Icons.Rounded.Podcasts)
                        Spacer(Modifier.width(14.dp))
                        Column(Modifier.weight(1f)) {
                            Text(t.title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(listOf(t.album, leftText(t.durationSec, p)).filter { it.isNotEmpty() }.joinToString(" · "), style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            PlaceBar(t.durationSec, p)
                        }
                    }
                }
            }
            if (saved.isNotEmpty()) {
                item { Text("Downloaded", style = SectionTitle, modifier = Modifier.padding(start = 16.dp, top = 12.dp, bottom = 6.dp)) }
                items(saved, key = { "d" + it.rel }) { t ->
                    val p = places[t.rel]
                    val st = dl[t.rel]
                    Row(Modifier.fillMaxWidth().clickable { app.player.playEpisodes(listOf(t)) }.padding(horizontal = 16.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        CoverUrl(t.cover?.let { app.api.artUrl(it) }, Modifier.size(56.dp), RoundedCornerShape(6.dp), Icons.Rounded.Podcasts)
                        Spacer(Modifier.width(14.dp))
                        Column(Modifier.weight(1f)) {
                            Text(t.title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis,
                                color = if (p?.done == true) TextMid else Color.Unspecified)
                            Text(listOf(t.album, dlText(st) ?: leftText(t.durationSec, p)).filter { it.isNotEmpty() }.joinToString(" · "),
                                style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            PlaceBar(t.durationSec, p)
                        }
                    }
                }
            }
            item { Text("Your podcasts", style = SectionTitle, modifier = Modifier.padding(start = 16.dp, top = 12.dp, bottom = 6.dp)) }
            val mine = shows
            when {
                mine == null && !online -> item { Text(if (saved.isEmpty()) "You're offline. Download episodes to listen without a connection." else "You're offline. Downloaded episodes still play.",
                    style = MaterialTheme.typography.bodyMedium, color = TextMid, modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp)) }
                mine == null -> item { Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 3.dp) } }
                mine.isEmpty() -> item { EmptyState(Icons.Rounded.Podcasts, "No podcasts yet", "Find one by name above, or paste the address of its feed, then follow it.") }
                else -> items(mine, key = { "s" + it.id }) { s ->
                    ShowRow(s, listOf(s.author, if (s.latest > 0) "Latest ${podDate(s.latest)}" else "").filter { it.isNotEmpty() }.joinToString(" · ")) { app.openPodcast(s.id) }
                }
            }
        }
    }
}

@Composable
private fun ShowRow(s: PodShow, sub: String, onClick: () -> Unit) {
    val app = LocalApp.current
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        CoverUrl(s.image?.let { app.api.artUrl(it) }, Modifier.size(56.dp), RoundedCornerShape(6.dp), Icons.Rounded.Podcasts)
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text(s.title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (sub.isNotEmpty()) Text(sub, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** While an episode is on its way to the phone: "Downloading 40%", "Waiting to download", "Download failed". */
private fun dlText(s: DlState?): String? = when (s) {
    is DlState.Running -> "Downloading ${s.percent}%"
    DlState.Queued -> "Waiting to download"
    DlState.Failed -> "Download failed"
    else -> null
}

private fun leftText(durSec: Double, p: PodPlace?): String {
    if (p == null) return podLength(durSec)
    if (p.done) return "Played"
    val dur = if (p.dur > 0) p.dur else durSec
    if (dur <= 0 || p.pos < 5) return podLength(durSec)
    return podLength(dur - p.pos) + " left"
}

@Composable
private fun PlaceBar(durSec: Double, p: PodPlace?) {
    val dur = p?.dur?.takeIf { it > 0 } ?: durSec
    if (p == null || p.done || p.pos < 5 || dur <= 0) return
    LinearProgressIndicator(progress = { (p.pos / dur).toFloat().coerceIn(0f, 1f) },
        modifier = Modifier.padding(top = 5.dp).width(120.dp).height(3.dp), color = MaterialTheme.colorScheme.primary, trackColor = Surface2, drawStopIndicator = {})
}

/** One podcast: follow it, its episodes newest first (played marks, notes, where you were). */
@Composable
fun PodcastScreen(idArg: String, feedArg: String) {
    val app = LocalApp.current
    val id = AppState.dec(idArg)
    val feed = AppState.dec(feedArg).ifEmpty { null }
    val pods = app.repo.podcasts
    var page by remember(id) { mutableStateOf(pods.cachedPage(id)) }
    var error by remember(id) { mutableStateOf<String?>(null) }
    val places by pods.places.collectAsState()
    val scope = rememberCoroutineScope()
    LaunchedEffect(id) {
        if (pods.shows.value == null) launch { pods.load() }
        runCatching { pods.page(id, feed) }.onSuccess { page = it }.onFailure { if (page == null) error = errText(it) }
    }
    val p = page
    if (p == null) {
        Box(Modifier.fillMaxSize()) {
            IconButton(onClick = { app.nav.popBackStack() }, modifier = Modifier.statusBarsPadding().padding(4.dp)) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, "Back") }
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                if (error != null) EmptyState(Icons.Rounded.CloudOff, "This podcast isn't available", error!!) { TextButton(onClick = { app.nav.popBackStack() }) { Text("Go back") } }
                else CircularProgressIndicator(Modifier.size(32.dp), strokeWidth = 3.dp)
            }
        }
        return
    }
    val s = p.show
    var busy by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    var showAll by remember(id) { mutableStateOf(false) }
    var aboutOpen by remember(id) { mutableStateOf(false) }
    val autoIds by pods.autoIds.collectAsState()
    val autoOn = s.id in autoIds
    val tracks = remember(p) { p.episodes.mapNotNull { pods.track(it.rel) } }
    fun act(what: suspend () -> Unit) { busy = true; scope.launch { runCatching { what() }.onFailure { app.repo.toast(errText(it)) }; busy = false } }
    val guest = app.repo.prefs.guest
    DetailPage(
        title = s.title, coverRel = null, coverUrl = s.image?.let { app.api.artUrl(it) }, coverIcon = Icons.Rounded.Podcasts,
        header = {
            if (s.author.isNotEmpty()) Text(s.author, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 10.dp, start = 20.dp, end = 20.dp))
            Text(listOf(plural(p.episodes.size, "episode"), if (s.latest > 0) "Latest ${podDate(s.latest)}" else "").filter { it.isNotEmpty() }.joinToString(" · "),
                style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 6.dp, start = 20.dp, end = 20.dp))
            if (autoOn) Text("New episodes download to this phone. Played ones that came down by themselves are removed again.", style = MaterialTheme.typography.bodySmall, color = TextMid,
                modifier = Modifier.padding(top = 6.dp, start = 20.dp, end = 20.dp))
            if (s.about.isNotEmpty()) Text(s.about, style = MaterialTheme.typography.bodySmall, color = TextMid, maxLines = if (aboutOpen) 40 else 3, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 8.dp, start = 20.dp, end = 20.dp).clickable { aboutOpen = !aboutOpen })
            Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                if (!guest) OutlinedButton(enabled = !busy, shape = RoundedCornerShape(50), contentPadding = ButtonDefaults.TextButtonContentPadding, modifier = Modifier.padding(start = 4.dp), onClick = {
                    if (s.subscribed) act { pods.unfollow(s.id); page = p.copy(show = s.copy(subscribed = false)); app.repo.toast("Unfollowed ${s.title}") }
                    else act { val f = feed ?: s.feed ?: throw ApiException("Search for this podcast again to follow it"); page = pods.follow(f); app.repo.toast("Following ${s.title}") }
                }) { Text(if (s.subscribed) "Following" else "Follow") }
                Spacer(Modifier.weight(1f))
                if (s.subscribed) Box {
                    IconButton(onClick = { menu = true }) { Icon(Icons.Rounded.MoreVert, "More") }
                    DropdownMenu(menu, { menu = false }) {
                        DropdownMenuItem({ Text("Mark all as played") }, { menu = false; act { pods.markAll(s.id, true) } })
                        DropdownMenuItem({ Text("Mark all as not played") }, { menu = false; act { pods.markAll(s.id, false) } })
                        DropdownMenuItem({ Text("Check for new episodes") }, { menu = false; act { page = pods.page(s.id, fresh = true); app.repo.toast("Up to date") } })
                        DropdownMenuItem({ Text("Download new episodes") }, {
                            menu = false; val on = !autoOn; pods.setAuto(s.id, on)
                            app.repo.toast(if (!on) "New episodes won't download" else if (app.repo.prefs.downloadWifiOnly && !app.downloads.onWifi()) "New episodes will download on Wi-Fi" else "New episodes will download")
                        }, trailingIcon = { Checkbox(autoOn, null) })
                        DropdownMenuItem({ Text("Unfollow") }, { menu = false; act { pods.unfollow(s.id); page = p.copy(show = s.copy(subscribed = false)) } })
                    }
                }
                if (tracks.isNotEmpty()) {
                    // Plays the newest episode not finished yet (from where you were).
                    val next = tracks.indexOfFirst { places[it.rel]?.done != true }.takeIf { it >= 0 } ?: 0
                    Box(Modifier.padding(start = 8.dp).size(56.dp).background(MaterialTheme.colorScheme.primary, androidx.compose.foundation.shape.CircleShape)
                        .clickable { app.player.playEpisodes(listOf(tracks[next])) }, contentAlignment = Alignment.Center) {
                        Icon(Icons.Rounded.PlayArrow, "Play", tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(32.dp))
                    }
                }
            }
        },
    ) {
        if (p.episodes.isEmpty()) item { Text("No episodes yet.", style = MaterialTheme.typography.bodyMedium, color = TextMid, modifier = Modifier.padding(20.dp)) }
        val shown = if (showAll) p.episodes else p.episodes.take(30)
        items(shown, key = { it.rel }) { e -> EpisodeRow(e, places[e.rel], s.subscribed && !guest) { pods.track(e.rel)?.let { app.player.playEpisodes(listOf(it)) } } }
        if (!showAll && p.episodes.size > 30) item {
            Text("Show all ${p.episodes.size} episodes", style = MaterialTheme.typography.labelLarge, color = TextMid,
                modifier = Modifier.padding(start = 16.dp, top = 4.dp).clickable { showAll = true }.padding(horizontal = 8.dp, vertical = 6.dp))
        }
    }
}

@Composable
private fun EpisodeRow(e: PodEpisode, place: PodPlace?, canMark: Boolean, onPlay: () -> Unit) {
    val app = LocalApp.current
    val ps by app.player.state.collectAsState()
    var notesOpen by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    val current = ps.current == e.rel
    val played = place?.done == true
    val dl by remember(e.rel) { app.downloads.states.map { it[e.rel] }.distinctUntilChanged() }.collectAsState(app.downloads.states.value[e.rel])
    Column(Modifier.fillMaxWidth().clickable(onClick = onPlay).padding(start = 20.dp, end = 8.dp, top = 10.dp, bottom = 10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(e.title, style = MaterialTheme.typography.titleMedium, maxLines = 2, overflow = TextOverflow.Ellipsis,
                    color = if (current) MaterialTheme.colorScheme.primary else if (played) TextMid else Color.Unspecified)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (played) { Icon(Icons.Rounded.CheckCircle, null, Modifier.size(14.dp), tint = MaterialTheme.colorScheme.primary); Spacer(Modifier.width(4.dp)) }
                    if (dl == DlState.Done) { Icon(Icons.Rounded.DownloadForOffline, "Downloaded", Modifier.size(14.dp), tint = MaterialTheme.colorScheme.primary); Spacer(Modifier.width(4.dp)) }
                    Text(listOf(podDate(e.date), dlText(dl) ?: leftText(e.durSec, place)).filter { it.isNotEmpty() }.joinToString(" · "), style = MaterialTheme.typography.bodySmall)
                }
                PlaceBar(e.durSec, place)
            }
            Box {
                IconButton(onClick = { menu = true }) { Icon(Icons.Rounded.MoreVert, "More") }
                DropdownMenu(menu, { menu = false }) {
                    DropdownMenuItem({ Text(if (current && ps.playing) "Playing" else "Play") }, { menu = false; onPlay() })
                    if (e.notes.isNotEmpty()) DropdownMenuItem({ Text(if (notesOpen) "Hide notes" else "Show notes") }, { menu = false; notesOpen = !notesOpen })
                    if (canMark) DropdownMenuItem({ Text(if (played) "Mark as not played" else "Mark as played") }, { menu = false; app.repo.podcasts.mark(e.rel, !played) })
                    when (dl) {
                        null, DlState.Failed -> DropdownMenuItem({ Text(if (dl == null) "Download" else "Retry download") }, {
                            menu = false; app.repo.podcasts.download(listOf(e.rel))
                            app.repo.toast(if (app.repo.prefs.downloadWifiOnly && !app.downloads.onWifi()) "Downloads will start on Wi-Fi" else "Downloading")
                        })
                        DlState.Done -> DropdownMenuItem({ Text("Remove download") }, { menu = false; app.repo.podcasts.removeDownload(listOf(e.rel)) })
                        else -> DropdownMenuItem({ Text("Cancel download") }, { menu = false; app.repo.podcasts.removeDownload(listOf(e.rel)) })
                    }
                    app.repo.podcasts.track(e.rel)?.let { t ->
                        DropdownMenuItem({ Text("Play next") }, { menu = false; app.player.playNext(listOf(t)); app.repo.toast("Playing next") })
                        DropdownMenuItem({ Text("Add to queue") }, { menu = false; app.player.addToQueue(listOf(t)); app.repo.toast("Added to queue") })
                    }
                }
            }
        }
        if (e.notes.isNotEmpty()) Text(e.notes, style = MaterialTheme.typography.bodySmall, color = TextMid, maxLines = if (notesOpen) 200 else 2, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(top = 6.dp, end = 12.dp).clickable { notesOpen = !notesOpen })
    }
}
