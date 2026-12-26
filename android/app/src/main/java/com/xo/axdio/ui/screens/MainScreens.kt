package com.xo.axdio.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.QueueMusic
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Podcasts
import androidx.compose.material.icons.rounded.Album
import androidx.compose.material.icons.automirrored.rounded.Chat
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.SearchOff
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Shuffle
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.xo.axdio.BuildConfig
import com.xo.axdio.data.Album
import com.xo.axdio.data.LoadState
import com.xo.axdio.data.Quality
import com.xo.axdio.ui.LocalApp
import com.xo.axdio.ui.components.AlbumCard
import com.xo.axdio.ui.components.AlbumShelf
import com.xo.axdio.ui.components.ArtistCard
import com.xo.axdio.ui.components.ArtistShelf
import com.xo.axdio.ui.components.Cover
import com.xo.axdio.ui.components.EmptyState
import com.xo.axdio.ui.components.Section
import com.xo.axdio.ui.components.SrcAlbumCard
import com.xo.axdio.ui.components.SrcAlbumShelf
import com.xo.axdio.ui.components.SrcArtistCard
import com.xo.axdio.ui.components.TrackRow
import com.xo.axdio.ui.components.plural
import com.xo.axdio.ui.theme.SectionTitle
import com.xo.axdio.ui.theme.Surface1
import com.xo.axdio.ui.theme.Surface2
import com.xo.axdio.ui.theme.TextMid
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalTime

@Composable
private fun PageTitle(title: String, actions: @Composable () -> Unit = {}) {
    Row(Modifier.fillMaxWidth().statusBarsPadding().padding(start = 16.dp, end = 4.dp, top = 12.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = MaterialTheme.typography.headlineMedium, modifier = Modifier.weight(1f))
        actions()
    }
}

@Composable
private fun LibraryLoading() {
    val app = LocalApp.current
    val state by app.repo.libState.collectAsState()
    val scope = rememberCoroutineScope()
    val steps by app.repo.loadSteps.flow.collectAsState()
    if (state == LoadState.READY) {
        Box(Modifier.fillMaxWidth().padding(top = 80.dp), contentAlignment = Alignment.Center) {
            EmptyState(Icons.Rounded.Album, "Your library is empty", "Add music to the server's music folder and it will show up here.")
        }
        return
    }
    // Loading (or failed): exactly what's happening, step by step.
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 24.dp)) {
        com.xo.axdio.ui.components.StatusSteps(steps, title = if (state == LoadState.ERROR) "Couldn't load your library" else "Loading your library")
        if (state == LoadState.ERROR) Button(onClick = { scope.launch { app.repo.refresh(force = true) } }, modifier = Modifier.padding(top = 16.dp)) { Text("Try again") }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen() {
    val app = LocalApp.current
    val lib by app.repo.library.collectAsState()
    val user by app.repo.user.collectAsState()
    val scope = rememberCoroutineScope()
    var refreshing by remember { mutableStateOf(false) }
    val online by app.downloads.online.collectAsState()
    // From the sources: albums the library doesn't have, like something played lately.
    val sources by app.repo.sources.list.collectAsState()
    val seed = remember(user.history, lib) { user.history.firstNotNullOfOrNull { lib.byRel[it.rel] } }
    var recs by remember { mutableStateOf<List<com.xo.axdio.data.SrcAlbum>>(emptyList()) }
    LaunchedEffect(seed, sources, online) { recs = if (seed != null && sources.isNotEmpty() && online) runCatching { app.repo.sources.recommend(seed) }.getOrDefault(emptyList()) else emptyList() }
    val greeting = when (LocalTime.now().hour) { in 5..11 -> "Good morning"; in 12..17 -> "Good afternoon"; else -> "Good evening" }

    val recentAlbums = remember(user.history, lib) {
        user.history.asSequence().mapNotNull { lib.byRel[it.rel]?.albumKey }.distinct().mapNotNull { lib.album(it) }.take(12).toList()
    }
    // A stable daily pick: the same "for you" albums all day, new ones tomorrow.
    val picks = remember(lib) { lib.albums.shuffled(java.util.Random(LocalDate.now().toEpochDay())).take(12) }
    val topArtists = remember(user.history, lib) {
        val plays = HashMap<String, Int>()
        user.history.forEach { h -> lib.byRel[h.rel]?.let { plays.merge(it.artist, h.count, Int::plus) } }
        val ranked = plays.entries.sortedByDescending { it.value }.mapNotNull { lib.artist(it.key) }
        (ranked + lib.artists.shuffled(java.util.Random(LocalDate.now().toEpochDay() + 7))).distinct().take(12)
    }
    val quick = (recentAlbums.ifEmpty { lib.recentlyAdded }).take(if (app.repo.prefs.guest) 5 else 4)

    val list = androidx.compose.foundation.lazy.rememberLazyListState()
    LaunchedEffect(Unit) { app.reselect.collect { if (it == "home") list.animateScrollToItem(0) } }
    LaunchedEffect(Unit) { app.updater.checkDaily() }
    PullToRefreshBox(refreshing, { scope.launch { refreshing = true; app.repo.refresh(force = true); refreshing = false } }, Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), state = list, contentPadding = PaddingValues(bottom = 24.dp)) {
            item { PageTitle(greeting) {
                if (!app.repo.prefs.guest) { PartyButton(); MessagesButton() }
                IconButton(onClick = { app.go("settings") }) { Icon(Icons.Rounded.Settings, "Settings") }
            } }
            item { HomeUpdateNote() }
            if (!online) item {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp).clip(RoundedCornerShape(12.dp)).background(Surface2)
                    .clickable { app.go("downloads") }.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.CloudOff, null, tint = TextMid)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text("You're offline", style = MaterialTheme.typography.titleSmall)
                        Text("Only downloaded songs can play. Tap to see your downloads.", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            if (lib.tracks.isEmpty()) { item { LibraryLoading() }; return@LazyColumn }
            // Quick tiles: Liked Songs + recent albums, two per row.
            item {
                val tiles = buildList<@Composable (Modifier) -> Unit> {
                    if (!app.repo.prefs.guest) add { m -> QuickTile("Liked Songs", m, { GradientTile(Collection.LIKED, Modifier.size(56.dp)) }) { app.go("liked") } }
                    quick.forEach { a -> add { m -> QuickTile(a.title, m, { Cover(a.cover.rel, Modifier.size(56.dp), RoundedCornerShape(topStart = 6.dp, bottomStart = 6.dp)) }) { app.openAlbum(a) } } }
                    if (size < 6) add { m -> QuickTile("Shuffle everything", m, { Box(Modifier.size(56.dp).background(MaterialTheme.colorScheme.primary), contentAlignment = Alignment.Center) { Icon(Icons.Rounded.Shuffle, null, tint = MaterialTheme.colorScheme.onPrimary) } }) { app.shuffle(lib.tracks) } }
                }
                Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    tiles.chunked(2).forEach { row ->
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            row.forEach { it(Modifier.weight(1f)) }
                            if (row.size == 1) Spacer(Modifier.weight(1f))
                        }
                    }
                }
            }
            if (recentAlbums.isNotEmpty()) item { Section("Recently played", "Show all", { app.go("history") }) { AlbumShelf(recentAlbums) } }
            item { Section("Picked for today") { AlbumShelf(picks) } }
            if (recs.isNotEmpty() && seed != null) item { Section("More like ${seed.artist}") { SrcAlbumShelf(recs) } }
            item { Section("Recently added", "Show all", { app.go("albums") }) { AlbumShelf(lib.recentlyAdded.take(15)) } }
            if (topArtists.isNotEmpty()) item { Section(if (user.history.isEmpty()) "Artists" else "Your artists", "Show all", { app.go("artists") }) { ArtistShelf(topArtists) } }
            item {
                Row(Modifier.fillMaxWidth().padding(16.dp).padding(top = 12.dp).clip(RoundedCornerShape(12.dp)).background(Surface1).padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Your library", style = MaterialTheme.typography.titleMedium)
                        Text("${plural(lib.tracks.size, "song")} · ${plural(lib.artists.size, "artist")} · ${plural(lib.albums.size, "release")}", style = MaterialTheme.typography.bodySmall)
                    }
                    Button(onClick = { app.shuffle(lib.tracks) }, shape = RoundedCornerShape(50)) {
                        Icon(Icons.Rounded.Shuffle, null, Modifier.size(18.dp)); Spacer(Modifier.width(6.dp)); Text("Shuffle", fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}

@Composable
private fun QuickTile(title: String, modifier: Modifier, art: @Composable () -> Unit, onClick: () -> Unit) {
    Row(modifier.height(56.dp).clip(RoundedCornerShape(6.dp)).background(Surface2).clickable(onClick = onClick), verticalAlignment = Alignment.CenterVertically) {
        art()
        Text(title, style = MaterialTheme.typography.labelLarge, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(horizontal = 10.dp))
    }
}

@Composable
fun SearchScreen() {
    val app = LocalApp.current
    val lib by app.repo.library.collectAsState()
    var q by rememberSaveable { mutableStateOf("") }
    val res = remember(q, lib) { lib.search(q) }
    val focus = LocalFocusManager.current
    // External sources are asked only when the Search key is pressed (typing searches the library alone), so a
    // search service isn't asked once per word and doesn't turn the server away.
    val sources by app.repo.sources.list.collectAsState()
    var entered by rememberSaveable { mutableStateOf("") }
    var srcRes by remember { mutableStateOf<List<com.xo.axdio.data.SrcResult>?>(null) }
    var srcBusy by remember { mutableStateOf(false) }
    var showAllSongs by remember(q) { mutableStateOf(false) }
    val grid = androidx.compose.foundation.lazy.grid.rememberLazyGridState()
    val results = androidx.compose.foundation.lazy.rememberLazyListState()
    LaunchedEffect(Unit) { app.reselect.collect { if (it == "search") { launch { grid.animateScrollToItem(0) }; launch { results.animateScrollToItem(0) } } } }
    // What the search is doing, step by step and live.
    val steps = remember { com.xo.axdio.data.Steps() }
    val stepList by steps.flow.collectAsState()
    LaunchedEffect(q, sources, lib, entered) {
        val t = q.trim()
        steps.set(emptyList())
        srcRes = app.repo.sources.cachedSearch(t)
        if (sources.isEmpty() || t.length < 2 || srcRes != null || t != entered.trim()) { srcBusy = false; if (t.length < 2) srcRes = null; return@LaunchedEffect }
        val local = lib.search(t)
        steps.set(listOf(
            com.xo.axdio.data.Step("lib", "Searching your library"),
            com.xo.axdio.data.Step("server", "Getting more results from the server", slowAfterMs = 4000, slowNote = "still waiting for an answer"),
            com.xo.axdio.data.Step("match", "Matching against what you already have"),
        ))
        steps.done("lib", listOf(local.tracks.size to "song", local.artists.size to "artist", local.albums.size to "album")
            .filter { it.first > 0 }.joinToString(" · ") { (n, w) -> plural(n, w) }.ifEmpty { "No matches yet" })
        srcBusy = true
        steps.start("server", "Asking for \"$t\"")
        srcRes = try {
            app.repo.sources.search(t) { stage, detail ->
                when (stage) {
                    "received" -> { steps.done("server", "Received $detail"); steps.start("match") }
                    "matched" -> steps.done("match", detail)
                }
            }.also { r -> if (r != null && r.isNotEmpty() && r.all { it.error != null }) steps.fail("server", "Couldn't get more results right now. Showing your library.") }
        } catch (e: kotlinx.coroutines.CancellationException) { throw e
        } catch (e: Exception) {
            steps.fail("server", when (e) {
                is java.net.SocketTimeoutException -> "No answer in time. Showing your library."
                is java.io.IOException -> "Connection problem. Showing your library."
                else -> "Couldn't get more results. Showing your library."
            }); null
        }
        srcBusy = false
    }
    Column(Modifier.fillMaxSize()) {
        PageTitle("Search")
        TextField(
            q, { q = it }, placeholder = { Text("What do you want to listen to?") }, singleLine = true,
            leadingIcon = { Icon(Icons.Rounded.Search, null) },
            trailingIcon = { if (q.isNotEmpty()) IconButton(onClick = { q = "" }) { Icon(Icons.Rounded.Close, "Clear") } },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), keyboardActions = KeyboardActions(onSearch = { entered = q; focus.clearFocus() }),
            shape = RoundedCornerShape(10.dp),
            colors = TextFieldDefaults.colors(focusedContainerColor = Color.White, unfocusedContainerColor = Color.White, focusedTextColor = Color.Black, unfocusedTextColor = Color.Black,
                focusedLeadingIconColor = Color.Black, unfocusedLeadingIconColor = Color.Black, focusedTrailingIconColor = Color.Black, unfocusedTrailingIconColor = Color.Black,
                focusedPlaceholderColor = Color(0xFF52525B), unfocusedPlaceholderColor = Color(0xFF52525B), cursorColor = Color.Black,
                focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
        )
        if (q.isBlank()) {
            if (lib.tracks.isEmpty()) { LibraryLoading(); return@Column }
            Text("Browse artists", style = SectionTitle, modifier = Modifier.padding(16.dp))
            LazyVerticalGrid(GridCells.Adaptive(104.dp), state = grid, contentPadding = PaddingValues(16.dp, 0.dp, 16.dp, 24.dp),
                horizontalArrangement = Arrangement.spacedBy(14.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                items(lib.artists, key = { it.name }) { ArtistCard(it, Modifier.fillMaxWidth()) }
            }
        } else {
            // One set of results, as if everything were in the library: the sources' songs, artists and albums
            // join the library's own (as on the website).
            val m = remember(res, srcRes) { mergeResults(app, q, res, srcRes) }
            // Not looked beyond the library yet for this search: say how (and tapping the line does it).
            val canLook = sources.isNotEmpty() && q.trim().length >= 2 && srcRes == null && !srcBusy && q.trim() != entered.trim()
            val lookHint: @Composable () -> Unit = {
                Row(Modifier.padding(horizontal = 16.dp, vertical = 6.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp))
                    .background(Color.White.copy(alpha = .06f)).clickable { entered = q; focus.clearFocus() }.padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.Search, null, tint = Color.White.copy(alpha = .7f), modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(12.dp))
                    Text("Tap Search to look beyond your library", color = Color.White.copy(alpha = .75f), style = MaterialTheme.typography.bodyMedium)
                }
            }
            if (m.isEmpty && canLook) Column { lookHint(); EmptyState(Icons.Rounded.SearchOff, "Nothing in your library for \"$q\"", "Tap Search on the keyboard to look beyond it.") }
            else if (m.isEmpty && !srcBusy) EmptyState(Icons.Rounded.SearchOff, "No results for \"$q\"", "Check the spelling, or try fewer words.")
            else if (m.isEmpty) Column(Modifier.fillMaxWidth().padding(16.dp)) {
                com.xo.axdio.ui.components.StatusSteps(stepList, title = "Searching for \"${q.trim()}\"")
            } else LazyColumn(state = results, contentPadding = PaddingValues(bottom = 24.dp)) {
                m.top?.let { top -> item { TopResult(top) } }
                if (canLook) item { lookHint() }
                if (srcBusy || stepList.any { it.state == com.xo.axdio.data.StepState.FAILED }) item {
                    com.xo.axdio.ui.components.StatusSteps(stepList, Modifier.padding(horizontal = 16.dp, vertical = 8.dp).fillMaxWidth())
                }
                if (m.songs.isNotEmpty()) {
                    item { SectionHead("Songs", if (m.songs.size > 5) (if (showAllSongs) "Show less" else "Show all") else null) { showAllSongs = !showAllSongs } }
                    val shown = if (showAllSongs) m.songs else m.songs.take(5)
                    val isLink = Regex("""^\s*(https?://|[\w-]+\.[a-z]{2,}/)""", RegexOption.IGNORE_CASE).containsMatchIn(q)
                    itemsIndexed(shown, key = { _, t -> "s:" + t.rel }) { i, t -> TrackRow(t, { focus.clearFocus(); if (isLink) app.play(m.songs, i) else app.playSearchSong(t) }) }
                }
                if (m.artists.isNotEmpty() || m.srcArtists.isNotEmpty()) item {
                    Column {
                        SectionHead("Artists")
                        LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            items(m.artists, key = { "a:" + it.name }) { ArtistCard(it, width = 104.dp) }
                            items(m.srcArtists, key = { "x:" + it.src + it.id }) { SrcArtistCard(it, width = 104.dp) }
                        }
                    }
                }
                if (m.albums.isNotEmpty() || m.srcAlbums.isNotEmpty()) item {
                    Column {
                        SectionHead("Albums")
                        LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            items(m.albums, key = { "l:" + it.key }) { AlbumCard(it) }
                            items(m.srcAlbums, key = { "y:" + it.src + it.id }) { SrcAlbumCard(it) }
                        }
                    }
                }
            }
        }
    }
}

/** Search results with the sources' mixed in. */
private data class Merged(
    val songs: List<com.xo.axdio.data.Track>,
    val artists: List<com.xo.axdio.data.Artist>, val srcArtists: List<com.xo.axdio.data.SrcArtist>,
    val albums: List<com.xo.axdio.data.Album>, val srcAlbums: List<com.xo.axdio.data.SrcAlbum>,
    val top: Any?,
) { val isEmpty get() = songs.isEmpty() && artists.isEmpty() && srcArtists.isEmpty() && albums.isEmpty() && srcAlbums.isEmpty() }

private fun mergeResults(app: com.xo.axdio.ui.AppState, q: String, res: com.xo.axdio.data.SearchResults, src: List<com.xo.axdio.data.SrcResult>?): Merged {
    val norm: (String) -> String = { com.xo.axdio.data.norm(it) }
    val nq = norm(q)
    val ok = src.orEmpty().filter { it.error == null }
    val songs = (res.tracks + ok.flatMap { it.songs }).distinctBy { it.rel }
    val libNames = res.artists.map { norm(it.name) }.toSet()
    // An artist the library has is shown as the library's (its page has their other releases too).
    val srcArtists = ok.flatMap { it.artists }.filter { a -> norm(a.name) !in libNames && app.repo.sources.libArtist(a.name) == null }
        .distinctBy { norm(it.name) }
    val srcAlbums = ok.flatMap { it.albums }
    // What the search is most likely for, as the website works it out: an artist of that name, else a song of that name,
    // else the library's best match.
    val libArtist = res.artists.firstOrNull { norm(it.name) == nq }
    val srcArtist = srcArtists.firstOrNull { norm(it.name) == nq }
    val song = songs.firstOrNull { norm(it.title) == nq }
    val top: Any? = libArtist ?: srcArtist?.takeIf { a -> song == null || ok.flatMap { it.songs }.take(5).count { norm(it.artist) == nq } >= 2 }
        ?: song ?: res.artists.firstOrNull() ?: songs.firstOrNull()
    return Merged(songs, res.artists, srcArtists, res.albums, srcAlbums, top)
}

@Composable
private fun TopResult(top: Any) {
    val app = LocalApp.current
    val (title, sub, shape) = when (top) {
        is com.xo.axdio.data.Artist -> Triple(top.name, "Artist", CircleShape)
        is com.xo.axdio.data.SrcArtist -> Triple(top.name, "Artist", CircleShape)
        is com.xo.axdio.data.Track -> Triple(top.title, "Song \u00b7 ${top.displayArtist}", RoundedCornerShape(6.dp))
        else -> return
    }
    Column {
        SectionHead("Top result")
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp).clip(RoundedCornerShape(12.dp)).background(Surface1)
            .clickable {
                when (top) {
                    is com.xo.axdio.data.Artist -> app.openArtist(top.name)
                    is com.xo.axdio.data.SrcArtist -> app.openSrcArtist(top.src, top.id)
                    is com.xo.axdio.data.Track -> app.playSearchSong(top)
                }
            }.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            when (top) {
                is com.xo.axdio.data.Artist -> com.xo.axdio.ui.components.ArtistCover(top, Modifier.size(84.dp), shape)
                is com.xo.axdio.data.SrcArtist -> com.xo.axdio.ui.components.CoverUrl(top.cover?.let { app.api.artUrl(it) }, Modifier.size(84.dp), shape, Icons.Rounded.Person)
                is com.xo.axdio.data.Track -> Cover(top.rel, Modifier.size(84.dp), shape)
            }
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.headlineSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(sub, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

@Composable
private fun SectionHead(title: String, action: String? = null, onAction: () -> Unit = {}) {
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 22.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = SectionTitle, modifier = Modifier.weight(1f))
        if (action != null) Text(action, style = MaterialTheme.typography.labelLarge, color = TextMid,
            modifier = Modifier.clip(RoundedCornerShape(50)).clickable(onClick = onAction).padding(horizontal = 8.dp, vertical = 4.dp))
    }
}

private enum class LibTab(val label: String) { PLAYLISTS("Playlists"), ALBUMS("Albums"), ARTISTS("Artists") }

@Composable
fun LibraryScreen() {
    val app = LocalApp.current
    val lib by app.repo.library.collectAsState()
    val user by app.repo.user.collectAsState()
    var tab by rememberSaveable { mutableStateOf(LibTab.PLAYLISTS) }
    val dl by app.downloads.states.collectAsState()
    val extLikes by app.repo.sources.likes.collectAsState()
    val guest = app.repo.prefs.guest
    val playlists = androidx.compose.foundation.lazy.rememberLazyListState()
    val artists = androidx.compose.foundation.lazy.rememberLazyListState()
    LaunchedEffect(Unit) { app.reselect.collect { if (it == "library") { launch { playlists.animateScrollToItem(0) }; launch { artists.animateScrollToItem(0) } } } }
    Column(Modifier.fillMaxSize()) {
        PageTitle("Your Library") { if (!guest) IconButton(onClick = { app.createPlaylist = emptyList() }) { Icon(Icons.Rounded.Add, "New playlist") } }
        Row(Modifier.padding(horizontal = 16.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            LibTab.entries.forEach { t ->
                FilterChip(tab == t, { tab = t }, { Text(t.label) }, shape = RoundedCornerShape(50),
                    colors = FilterChipDefaults.filterChipColors(containerColor = Surface2, selectedContainerColor = MaterialTheme.colorScheme.primary, selectedLabelColor = MaterialTheme.colorScheme.onPrimary),
                    border = null)
            }
        }
        when (tab) {
            LibTab.PLAYLISTS -> LazyColumn(state = playlists, contentPadding = PaddingValues(vertical = 8.dp)) {
                item {
                    val done = dl.filterValues { it == com.xo.axdio.playback.DlState.Done }.keys
                    val eps = done.count { com.xo.axdio.data.Podcasts.isPod(it) }
                    LibRow("Downloads", listOfNotNull(plural(done.size - eps, "song"), if (eps > 0) plural(eps, "episode") else null).joinToString(", ") + " on this phone", { GradientTile(Collection.DOWNLOADS, Modifier.size(56.dp)) }) { app.go("downloads") }
                }
                if (!guest) {
                    item { LibRow("Liked Songs", "Playlist · ${plural(user.liked.size + extLikes.size, "song")}", { GradientTile(Collection.LIKED, Modifier.size(56.dp)) }) { app.go("liked") } }
                    item {
                        val podsOn by app.repo.podcasts.available.collectAsState()
                        val shows by app.repo.podcasts.shows.collectAsState()
                        LaunchedEffect(Unit) { app.repo.podcasts.load() }
                        if (podsOn) LibRow("Podcasts", shows?.let { if (it.isEmpty()) "Find and follow podcasts" else plural(it.size, "podcast") + " you follow" } ?: "Find and follow podcasts", {
                            Box(Modifier.size(56.dp).clip(RoundedCornerShape(6.dp)).background(Surface2), contentAlignment = Alignment.Center) { Icon(Icons.Rounded.Podcasts, null) }
                        }) { app.go("podcasts") }
                    }
                    item { LibRow("Recently played", "${plural(user.history.size, "song")}", { GradientTile(Collection.HISTORY, Modifier.size(56.dp)) }) { app.go("history") } }
                }
                items(user.playlists.keys.toList(), key = { "pl:$it" }) { name ->
                    val rels = user.playlists[name].orEmpty()
                    LibRow(name, "Playlist · ${plural(rels.size, "song")}", { com.xo.axdio.ui.components.PlaylistCover(name, rels, Modifier.size(56.dp), RoundedCornerShape(6.dp)) }) { app.openPlaylist(name) }
                }
                if (guest) item { EmptyState(Icons.AutoMirrored.Rounded.QueueMusic, "Sign in for playlists", "Liked songs and playlists are saved to your account.") }
                else item {
                    LibRow("Create playlist", "Build a playlist with songs you love", {
                        Box(Modifier.size(56.dp).clip(RoundedCornerShape(6.dp)).background(Surface2), contentAlignment = Alignment.Center) { Icon(Icons.Rounded.Add, null) }
                    }) { app.createPlaylist = emptyList() }
                }
            }
            LibTab.ALBUMS -> AlbumGrid(lib.albums.sortedBy { it.title.lowercase() })
            LibTab.ARTISTS -> LazyColumn(state = artists, contentPadding = PaddingValues(vertical = 8.dp)) {
                items(lib.artists, key = { it.name }) { a ->
                    LibRow(a.name, "Artist · ${plural(a.tracks.size, "song")}", { com.xo.axdio.ui.components.ArtistCover(a, Modifier.size(56.dp)) }) { app.openArtist(a.name) }
                }
            }
        }
    }
}

@Composable
private fun LibRow(title: String, sub: String, art: @Composable () -> Unit, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        art()
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(sub, style = MaterialTheme.typography.bodySmall, maxLines = 1)
        }
    }
}

@Composable
private fun AlbumGrid(albums: List<Album>) {
    LazyVerticalGrid(GridCells.Adaptive(150.dp), contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, 24.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
        items(albums, key = { it.key }) { AlbumCard(it, Modifier.fillMaxWidth(), width = 400.dp) }
    }
}

@Composable
internal fun SubPage(title: String, content: @Composable () -> Unit) {
    val app = LocalApp.current
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().statusBarsPadding().height(56.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { app.nav.popBackStack() }, modifier = Modifier.padding(start = 4.dp)) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, "Back") }
            Text(title, style = MaterialTheme.typography.titleLarge)
        }
        content()
    }
}

@Composable
fun AllAlbumsScreen() {
    val lib by LocalApp.current.repo.library.collectAsState()
    SubPage("Recently added") { AlbumGrid(lib.recentlyAdded) }
}

@Composable
fun AllArtistsScreen() {
    val lib by LocalApp.current.repo.library.collectAsState()
    SubPage("Artists") {
        LazyVerticalGrid(GridCells.Adaptive(110.dp), contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, 24.dp),
            horizontalArrangement = Arrangement.spacedBy(14.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            items(lib.artists, key = { it.name }) { ArtistCard(it, Modifier.fillMaxWidth()) }
        }
    }
}

@Composable
fun SettingsScreen() {
    val app = LocalApp.current
    val prefs = app.repo.prefs
    val lib by app.repo.library.collectAsState()
    val user by app.repo.user.collectAsState()
    var qWifi by remember { mutableStateOf(prefs.qualityWifi) }
    var qCell by remember { mutableStateOf(prefs.qualityCell) }
    var pick by remember { mutableStateOf<Boolean?>(null) }   // true = Wi-Fi, false = mobile data
    var qDl by remember { mutableStateOf(prefs.qualityDownload) }
    var pickDl by remember { mutableStateOf(false) }
    var wifiOnly by remember { mutableStateOf(prefs.downloadWifiOnly) }
    var confirmRemove by remember { mutableStateOf(false) }
    var signOut by remember { mutableStateOf(false) }
    val dl by app.downloads.states.collectAsState()
    val used = remember(dl) { app.downloads.bytesUsed() }
    val ctx = androidx.compose.ui.platform.LocalContext.current
    var showUpdate by remember { mutableStateOf(false) }
    var autoUpd by remember { mutableStateOf(app.updater.autoCheck) }
    var shareChats by remember { mutableStateOf(com.xo.axdio.share.ShareShortcuts.enabled(ctx)) }
    var smartShuffle by remember { mutableStateOf(prefs.smartShuffle) }
    var autoplay by remember { mutableStateOf(prefs.autoplay) }
    if (showUpdate) UpdateDialog { showUpdate = false }
    SubPage("Settings") {
        LazyColumn(contentPadding = PaddingValues(bottom = 32.dp)) {
            item {
                Row(Modifier.padding(16.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Surface1).padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(52.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary), contentAlignment = Alignment.Center) {
                        Text((user.displayName.ifEmpty { prefs.username }.ifEmpty { "G" }).take(1).uppercase(), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onPrimary)
                    }
                    Spacer(Modifier.width(14.dp))
                    Column {
                        Text(if (prefs.guest) "Guest" else user.displayName.ifEmpty { prefs.username }, style = MaterialTheme.typography.titleMedium)
                        Text(prefs.server.removePrefix("https://").removePrefix("http://"), style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            item { Header("Audio quality") }
            item { SettingRow("Streaming on Wi-Fi", qWifi.label) { pick = true } }
            item { SettingRow("Streaming on mobile data", qCell.label) { pick = false } }
            item { Text("Lower qualities are converted to MP3 by your server and use less data. Changes apply from the next song.", style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) }
            item { Header("Playback") }
            item {
                Row(Modifier.fillMaxWidth().clickable { autoplay = !autoplay; prefs.autoplay = autoplay }.padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Autoplay", style = MaterialTheme.typography.bodyLarge)
                        Text("Keep listening to similar songs when your music ends", style = MaterialTheme.typography.bodySmall, color = TextMid)
                    }
                    androidx.compose.material3.Switch(autoplay, { autoplay = it; prefs.autoplay = it })
                }
            }
            item {
                Row(Modifier.fillMaxWidth().clickable { smartShuffle = !smartShuffle; prefs.smartShuffle = smartShuffle }.padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Smarter shuffle", style = MaterialTheme.typography.bodyLarge)
                        Text("Spread out songs by the same artist and play songs you often skip less", style = MaterialTheme.typography.bodySmall, color = TextMid)
                    }
                    androidx.compose.material3.Switch(smartShuffle, { smartShuffle = it; prefs.smartShuffle = it })
                }
            }
            item { Header("Sound") }
            item {
                val fx by com.xo.axdio.AxdioApp.instance.sound.settings.collectAsState()
                val on = listOfNotNull(if (fx.eqOn) "Equalizer: ${fx.label}" else null, if (fx.boost > 1f) "Boost ${(fx.boost * 100).toInt()}%" else null,
                    if (fx.normalize) "Normalization" else null, if (fx.matchVol) "Matched volume" else null)
                SettingRow("Equalizer and volume", on.joinToString(" · ").ifEmpty { "Presets, your own curve, volume boost and normalization" }) { app.go("sound") }
            }
            item { Header("Alarm") }
            item {
                val al by com.xo.axdio.alarm.Alarms.settings.collectAsState()
                LaunchedEffect(Unit) { com.xo.axdio.alarm.Alarms.load(ctx) }
                val t = if (android.text.format.DateFormat.is24HourFormat(ctx)) "%d:%02d".format(al.hour, al.minute)
                    else "%d:%02d %s".format(if (al.hour % 12 == 0) 12 else al.hour % 12, al.minute, if (al.hour < 12) "AM" else "PM")
                SettingRow("Wake up to music", if (al.on) "$t · ${com.xo.axdio.alarm.AlarmSettings.daysLabel(al.days)} · ${al.wakeLabel}" else "Off") { app.go("alarm") }
            }
            item { Header("Downloads") }
            item { SettingRow("Download quality", qDl.label) { pickDl = true } }
            item {
                Row(Modifier.fillMaxWidth().clickable { wifiOnly = !wifiOnly; app.downloads.setWifiOnly(wifiOnly) }.padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Download using Wi-Fi only", style = MaterialTheme.typography.bodyLarge)
                        Text("Downloads wait for Wi-Fi instead of using mobile data", style = MaterialTheme.typography.bodySmall, color = TextMid)
                    }
                    androidx.compose.material3.Switch(wifiOnly, { wifiOnly = it; app.downloads.setWifiOnly(it) })
                }
            }
            item {
                val n = dl.values.count { it == com.xo.axdio.playback.DlState.Done }
                SettingRow("Remove all downloads", "${plural(n, "song")} · ${android.text.format.Formatter.formatShortFileSize(ctx, used)}") { if (n > 0) confirmRemove = true }
            }
            item { Header("Storage") }
            item {
                SettingRow("Clear cached music and covers", "Songs you've played are kept for faster replays") {
                    app.player.clear()
                    runCatching { ctx.cacheDir.resolve("covers").deleteRecursively() }
                    runCatching { com.xo.axdio.AxdioApp.instance.downloads.streamCache.let { c -> c.keys.toList().forEach { k -> c.removeResource(k) } } }
                    app.repo.toast("Cache cleared")
                }
            }
            if (!prefs.guest) {
                item { Header("Sharing") }
                item {
                    Row(Modifier.fillMaxWidth().clickable { shareChats = !shareChats; com.xo.axdio.share.ShareShortcuts.setEnabled(ctx, shareChats) }.padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("Recent chats in the share menu", style = MaterialTheme.typography.bodyLarge)
                            Text("When you share a photo, video, audio file or link from another app, your latest chats show up there so one tap picks them. Turn off to keep their names out of the share menu.",
                                style = MaterialTheme.typography.bodySmall, color = TextMid)
                        }
                        androidx.compose.material3.Switch(shareChats, { shareChats = it; com.xo.axdio.share.ShareShortcuts.setEnabled(ctx, it) })
                    }
                }
            }
            item { Header("About") }
            item { SettingRow("Library", "${plural(lib.tracks.size, "song")} on ${prefs.siteTitle}") {} }
            item {
                val us by app.updater.state.collectAsState()
                SettingRow("App version", updateLine(us, BuildConfig.VERSION_NAME)) {
                    val has = us is com.xo.axdio.update.UpdateState.Available || us is com.xo.axdio.update.UpdateState.Ready ||
                        us is com.xo.axdio.update.UpdateState.Downloading || us is com.xo.axdio.update.UpdateState.Installing
                    if (!has) app.updater.check()
                    showUpdate = true
                }
            }
            item {
                Row(Modifier.fillMaxWidth().clickable { autoUpd = !autoUpd; app.updater.autoCheck = autoUpd }.padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Check for updates automatically", style = MaterialTheme.typography.bodyLarge)
                        Text("Once a day when the app starts. Updates are only installed when you tap Update.", style = MaterialTheme.typography.bodySmall, color = TextMid)
                    }
                    androidx.compose.material3.Switch(autoUpd, { autoUpd = it; app.updater.autoCheck = it })
                }
            }
            item { HorizontalDivider(Modifier.padding(vertical = 12.dp), color = MaterialTheme.colorScheme.outlineVariant) }
            item {
                Text(if (prefs.guest) "Leave server" else "Sign out", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.titleMedium,
                    modifier = Modifier.fillMaxWidth().clickable { signOut = true }.padding(16.dp))
            }
        }
    }
    if (pickDl) androidx.compose.material3.AlertDialog(
        onDismissRequest = { pickDl = false }, containerColor = Surface1,
        title = { Text("Download quality") },
        text = {
            Column {
                Quality.entries.forEach { q ->
                    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable { prefs.qualityDownload = q; qDl = q; pickDl = false }.padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically) { RadioButton(qDl == q, null); Spacer(Modifier.width(8.dp)); Text(q.label) }
                }
                Text("Applies to new downloads. Lossless files can be 5–10 times larger.", style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 8.dp))
            }
        },
        confirmButton = {},
    )
    if (signOut) androidx.compose.material3.AlertDialog(
        onDismissRequest = { signOut = false }, containerColor = Surface1,
        title = { Text(if (prefs.guest) "Leave this server?" else "Sign out?") },
        text = { Text(if (dl.isEmpty()) "You can sign back in any time." else "Your downloads from this server will be removed from this phone.") },
        confirmButton = { androidx.compose.material3.TextButton(onClick = { signOut = false; app.player.clear(); app.repo.signOut() }) { Text(if (prefs.guest) "Leave" else "Sign out", color = MaterialTheme.colorScheme.error) } },
        dismissButton = { androidx.compose.material3.TextButton(onClick = { signOut = false }) { Text("Cancel", color = TextMid) } },
    )
    if (confirmRemove) androidx.compose.material3.AlertDialog(
        onDismissRequest = { confirmRemove = false }, containerColor = Surface1,
        title = { Text("Remove all downloads?") },
        text = { Text("This frees ${android.text.format.Formatter.formatShortFileSize(ctx, used)} on this phone. You can download songs again any time.") },
        confirmButton = { androidx.compose.material3.TextButton(onClick = { confirmRemove = false; app.downloads.removeAll(); app.repo.toast("Downloads removed") }) { Text("Remove", color = MaterialTheme.colorScheme.error) } },
        dismissButton = { androidx.compose.material3.TextButton(onClick = { confirmRemove = false }) { Text("Cancel", color = TextMid) } },
    )
    pick?.let { wifi ->
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { pick = null }, containerColor = Surface1,
            title = { Text(if (wifi) "Quality on Wi-Fi" else "Quality on mobile data") },
            text = {
                Column {
                    Quality.entries.forEach { q ->
                        val sel = if (wifi) qWifi == q else qCell == q
                        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable {
                            if (wifi) { prefs.qualityWifi = q; qWifi = q } else { prefs.qualityCell = q; qCell = q }; pick = null
                        }.padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                            RadioButton(sel, null); Spacer(Modifier.width(8.dp)); Text(q.label)
                        }
                    }
                }
            },
            confirmButton = {},
        )
    }
}

@Composable
private fun Header(t: String) {
    Text(t.uppercase(), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(start = 16.dp, top = 20.dp, bottom = 6.dp))
}

@Composable
private fun SettingRow(title: String, sub: String, onClick: () -> Unit) {
    Column(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp)) {
        Text(title, style = MaterialTheme.typography.bodyLarge)
        Text(sub, style = MaterialTheme.typography.bodySmall, color = TextMid)
    }
}

/** Messages, with the number of unread ones (the web player's chat button). Checks now and then while Home shows. */
/** Listening parties; lit while you're in one, with a dot when friends have one going. */
@Composable
private fun PartyButton() {
    val app = LocalApp.current
    val v by com.xo.axdio.party.Party.view.collectAsState()
    val live by com.xo.axdio.party.Party.live.collectAsState()
    IconButton(onClick = { app.go("party") }) {
        androidx.compose.material3.BadgedBox(badge = { if (v == null && live.isNotEmpty()) androidx.compose.material3.Badge() }) {
            Icon(Icons.Rounded.Groups, if (v != null) "Your listening party" else "Listening party", tint = if (v != null) MaterialTheme.colorScheme.primary else androidx.compose.material3.LocalContentColor.current)
        }
    }
}

@Composable
private fun MessagesButton() {
    val app = LocalApp.current
    val chat = com.xo.axdio.AxdioApp.instance.chat
    val unread by chat.unread.collectAsState()
    val state by chat.state.collectAsState()
    LaunchedEffect(Unit) { chat.init(); while (true) { chat.pulse(); kotlinx.coroutines.delay(30_000) } }
    if (state == com.xo.axdio.chat.E2State.OFF || state == com.xo.axdio.chat.E2State.LOADING) return
    IconButton(onClick = { app.go("chats") }) {
        androidx.compose.material3.BadgedBox(badge = { if (unread > 0) androidx.compose.material3.Badge { Text(if (unread > 99) "99+" else unread.toString()) } }) {
            Icon(Icons.AutoMirrored.Rounded.Chat, "Messages")
        }
    }
}
