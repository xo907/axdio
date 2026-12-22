package com.xo.axdio.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.automirrored.rounded.Notes
import androidx.compose.material.icons.rounded.Replay
import androidx.compose.material3.TextButton
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.QueueMusic
import androidx.compose.material.icons.rounded.Bedtime
import androidx.compose.material.icons.rounded.Computer
import androidx.compose.material.icons.rounded.Devices
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.PhoneAndroid
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.FavoriteBorder
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.Lyrics
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Repeat
import androidx.compose.material.icons.rounded.RepeatOne
import androidx.compose.material.icons.rounded.Shuffle
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material.icons.rounded.SkipPrevious
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.media3.common.Player
import com.xo.axdio.data.Lyrics
import com.xo.axdio.data.Track
import com.xo.axdio.ui.LocalApp
import com.xo.axdio.ui.components.Cover
import com.xo.axdio.ui.components.MenuItem
import com.xo.axdio.ui.components.PlayingBars
import com.xo.axdio.ui.components.fmtTime
import com.xo.axdio.ui.components.rememberLiked
import com.xo.axdio.ui.components.RatingStars
import com.xo.axdio.ui.components.rememberCoverColor
import com.xo.axdio.ui.theme.Bg
import com.xo.axdio.ui.theme.Surface1
import com.xo.axdio.ui.theme.TextMid
import kotlinx.coroutines.delay
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.material.icons.automirrored.rounded.VolumeDown
import androidx.compose.material.icons.automirrored.rounded.VolumeOff
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.DragHandle
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.zIndex
import com.xo.axdio.ui.components.fmtTotal
import com.xo.axdio.ui.components.plural
import kotlin.math.roundToInt
import kotlinx.coroutines.launch

/** The current song as a library [Track], or null. */
@Composable
private fun currentTrack(): Track? {
    val app = LocalApp.current
    val ps by app.player.state.collectAsState()
    val lib by app.repo.library.collectAsState()
    val ext by app.repo.sources.version.collectAsState()
    return remember(ps.current, lib, ext) { app.repo.trackFor(ps.current) }
}

/** Playback position, refreshed while visible. */
@Composable
private fun rememberPosition(): Long {
    val app = LocalApp.current
    var pos by remember { mutableLongStateOf(app.player.positionMs) }
    LaunchedEffect(Unit) { while (true) { pos = app.player.positionMs; delay(200) } }
    return pos
}

/** The same as state, read where it's drawn: only that is redrawn as the song plays, not what's around it. */
@Composable
private fun rememberPositionState(): androidx.compose.runtime.MutableLongState {
    val app = LocalApp.current
    val pos = remember { mutableLongStateOf(app.player.positionMs) }
    LaunchedEffect(Unit) { while (true) { pos.longValue = app.player.positionMs; delay(250) } }
    return pos
}

@Composable
fun MiniPlayer(modifier: Modifier = Modifier) {
    val app = LocalApp.current
    val ps by app.player.state.collectAsState()
    val t = currentTrack() ?: return
    val tint = rememberCoverColor(t.rel)
    val bg by animateColorAsState(lerp(tint ?: Color(0xFF2A2A2E), Bg, 0.35f), tween(500), label = "mini")
    val pos = rememberPositionState()
    Box(modifier.padding(horizontal = 8.dp).clip(RoundedCornerShape(8.dp)).background(bg).clickable { app.playerOpen = true }) {
        Row(Modifier.fillMaxWidth().padding(6.dp), verticalAlignment = Alignment.CenterVertically) {
            Cover(t.rel, Modifier.size(42.dp), RoundedCornerShape(4.dp))
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(t.title, style = MaterialTheme.typography.bodyMedium, color = Color.White, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val on = ps.remote
                Text(if (on != null) "Playing on $on" else t.displayArtist, style = MaterialTheme.typography.bodySmall,
                    color = if (on != null) MaterialTheme.colorScheme.primary else Color.White.copy(alpha = 0.7f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (!app.repo.prefs.guest && !com.xo.axdio.data.Podcasts.isPod(t.rel)) {
                val liked = rememberLiked(t)
                IconButton(onClick = { app.repo.toggleLike(t.rel) }) {
                    Icon(if (liked) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder, if (liked) "Remove from Liked Songs" else "Add to Liked Songs",
                        tint = if (liked) MaterialTheme.colorScheme.primary else Color.White)
                }
            }
            IconButton(onClick = { app.player.toggle() }) {
                if (ps.buffering && ps.playing) CircularProgressIndicator(Modifier.size(22.dp), color = Color.White, strokeWidth = 2.dp)
                else Icon(if (ps.playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow, if (ps.playing) "Pause" else "Play", tint = Color.White, modifier = Modifier.size(30.dp))
            }
        }
        LinearProgressIndicator(
            progress = { if (ps.durationMs > 0) (pos.longValue.toFloat() / ps.durationMs).coerceIn(0f, 1f) else 0f },
            modifier = Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 8.dp).height(2.dp).clip(RoundedCornerShape(1.dp)),
            color = Color.White, trackColor = Color.White.copy(alpha = 0.2f), drawStopIndicator = {},
        )
    }
}

/** Full-screen Now Playing. Swipe down or press back to close. */
@Composable
fun NowPlaying() {
    val app = LocalApp.current
    val ps by app.player.state.collectAsState()
    val t = currentTrack()
    LaunchedEffect(t) { if (t == null) app.playerOpen = false }
    if (t == null) return
    val tint = rememberCoverColor(t.rel)
    val isPod = com.xo.axdio.data.Podcasts.isPod(t.rel)
    val top by animateColorAsState(tint ?: Color(0xFF3F3F46), tween(700), label = "np")
    var showLyrics by remember { mutableStateOf(false) }
    var showQueue by remember { mutableStateOf(false) }
    var showSleep by remember { mutableStateOf(false) }
    var showDevices by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val drag = remember { Animatable(0f) }
    val density = LocalDensity.current

    BackHandler { if (showLyrics) showLyrics = false else app.playerOpen = false }

    Box(
        Modifier.fillMaxSize()
            .offset { IntOffset(0, drag.value.roundToInt()) }
            .background(Brush.verticalGradient(0f to top, 0.75f to lerp(top, Bg, 0.82f), 1f to Bg))
            .pointerInput(Unit) {
                detectVerticalDragGestures(
                    onDragEnd = { scope.launch { if (drag.value > with(density) { 160.dp.toPx() }) { app.playerOpen = false; drag.snapTo(0f) } else drag.animateTo(0f) } },
                    onDragCancel = { scope.launch { drag.animateTo(0f) } },
                ) { _, dy -> scope.launch { drag.snapTo((drag.value + dy).coerceAtLeast(0f)) } }
            }
            .statusBarsPadding().navigationBarsPadding(),
    ) {
        Column(Modifier.fillMaxSize().padding(horizontal = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            // Top bar
            Row(Modifier.fillMaxWidth().padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = { app.playerOpen = false }, modifier = Modifier.offset(x = (-12).dp)) { Icon(Icons.Rounded.KeyboardArrowDown, "Close", Modifier.size(32.dp)) }
                Column(Modifier.weight(1f).clickable { app.openTrackAlbum(t) }, horizontalAlignment = Alignment.CenterHorizontally) {
                    val inParty by com.xo.axdio.party.Party.view.collectAsState()
                    Text(if (ps.remote != null) "PLAYING ON" else if (inParty != null) "LISTENING TOGETHER" else "PLAYING FROM", style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.7f), letterSpacing = 1.sp)
                    Text(ps.remote ?: inParty?.name ?: t.album, style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis,
                        color = if (ps.remote != null) MaterialTheme.colorScheme.primary else Color.Unspecified)
                }
                IconButton(onClick = { app.trackMenu = com.xo.axdio.ui.TrackMenuRequest(t) }, modifier = Modifier.offset(x = 12.dp)) { Icon(Icons.Rounded.MoreVert, "More") }
            }

            // Artwork or lyrics
            Box(Modifier.weight(1f).fillMaxWidth().padding(vertical = 20.dp), contentAlignment = Alignment.Center) {
                AnimatedContent(showLyrics, transitionSpec = { fadeIn(tween(250)) togetherWith fadeOut(tween(200)) }, label = "art") { lyr ->
                    if (lyr && isPod) NotesPanel(t, Modifier.fillMaxSize())
                    else if (lyr) LyricsPanel(t, Modifier.fillMaxSize())
                    else {
                        val scale by animateFloatAsState(if (ps.playing) 1f else 0.88f, tween(400), label = "artScale")
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            Cover(t.rel, Modifier.widthIn(max = 420.dp).fillMaxWidth().aspectRatio(1f).scale(scale).shadow(28.dp, RoundedCornerShape(10.dp)), RoundedCornerShape(10.dp))
                        }
                    }
                }
            }

            // Title, artist, like
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(t.title, style = MaterialTheme.typography.headlineSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(t.displayArtist, style = MaterialTheme.typography.bodyLarge, color = Color.White.copy(alpha = 0.72f), maxLines = 1, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.clickable { app.openTrackArtist(t) })
                    if (app.repo.canRate(t.rel)) RatingStars(t.rel, Modifier.offset(x = (-7).dp), size = 18.dp, box = 30.dp, off = Color.White.copy(alpha = 0.5f))
                }
                if (!app.repo.prefs.guest && !isPod) {
                    val liked = rememberLiked(t)
                    IconButton(onClick = { app.repo.toggleLike(t.rel) }) {
                        Icon(if (liked) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder, if (liked) "Remove from Liked Songs" else "Add to Liked Songs",
                            tint = if (liked) MaterialTheme.colorScheme.primary else Color.White, modifier = Modifier.size(28.dp))
                    }
                }
            }

            SeekBar(ps.durationMs.takeIf { it > 0 } ?: (t.durationSec * 1000).toLong())
            ps.error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }

            // Transport controls (an episode: speed, back 15 s, ahead 30 s, next)
            if (isPod) Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                val speed by app.repo.podcasts.speed.collectAsState()
                TextButton(onClick = {
                    val steps = listOf(1f, 1.25f, 1.5f, 1.75f, 2f, 2.5f, 3f, 0.75f)
                    app.repo.podcasts.setSpeed(steps[(steps.indexOfFirst { kotlin.math.abs(it - speed) < 0.01f } + 1) % steps.size])
                }, modifier = Modifier.width(64.dp)) { Text(speedLabel(speed), color = if (speed != 1f) MaterialTheme.colorScheme.primary else Color.White.copy(alpha = 0.85f), fontWeight = FontWeight.SemiBold) }
                IconButton(onClick = { app.player.skipBy(-15) }, Modifier.size(56.dp)) { SkipIcon(15, back = true) }
                Box(Modifier.size(72.dp).clip(CircleShape).background(Color.White).clickable { app.player.toggle() }, contentAlignment = Alignment.Center) {
                    if (ps.buffering && ps.playing) CircularProgressIndicator(Modifier.size(30.dp), color = Color.Black, strokeWidth = 3.dp)
                    else Icon(if (ps.playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow, if (ps.playing) "Pause" else "Play", tint = Color.Black, modifier = Modifier.size(40.dp))
                }
                IconButton(onClick = { app.player.skipBy(30) }, Modifier.size(56.dp)) { SkipIcon(30, back = false) }
                IconButton(onClick = { app.player.next() }, Modifier.width(64.dp), enabled = ps.hasNext) { Icon(Icons.Rounded.SkipNext, "Next") }
            } else Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = { app.player.setShuffle(!ps.shuffle) }) {
                    Box(contentAlignment = Alignment.BottomCenter) {
                        Icon(Icons.Rounded.Shuffle, if (ps.shuffle) "Shuffle on" else "Shuffle off", tint = if (ps.shuffle) MaterialTheme.colorScheme.primary else Color.White.copy(alpha = 0.85f))
                        if (ps.shuffle) Box(Modifier.offset(y = 8.dp).size(4.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary))
                    }
                }
                IconButton(onClick = { app.player.prev() }, Modifier.size(56.dp)) { Icon(Icons.Rounded.SkipPrevious, "Previous", Modifier.size(40.dp)) }
                Box(Modifier.size(72.dp).clip(CircleShape).background(Color.White).clickable { app.player.toggle() }, contentAlignment = Alignment.Center) {
                    if (ps.buffering && ps.playing) CircularProgressIndicator(Modifier.size(30.dp), color = Color.Black, strokeWidth = 3.dp)
                    else Icon(if (ps.playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow, if (ps.playing) "Pause" else "Play", tint = Color.Black, modifier = Modifier.size(40.dp))
                }
                IconButton(onClick = { app.player.next() }, Modifier.size(56.dp), enabled = ps.hasNext || ps.repeat != Player.REPEAT_MODE_OFF) { Icon(Icons.Rounded.SkipNext, "Next", Modifier.size(40.dp)) }
                IconButton(onClick = { app.player.cycleRepeat() }) {
                    val on = ps.repeat != Player.REPEAT_MODE_OFF
                    Box(contentAlignment = Alignment.BottomCenter) {
                        Icon(if (ps.repeat == Player.REPEAT_MODE_ONE) Icons.Rounded.RepeatOne else Icons.Rounded.Repeat,
                            when (ps.repeat) { Player.REPEAT_MODE_ONE -> "Repeat one"; Player.REPEAT_MODE_ALL -> "Repeat all"; else -> "Repeat off" },
                            tint = if (on) MaterialTheme.colorScheme.primary else Color.White.copy(alpha = 0.85f))
                        if (on) Box(Modifier.offset(y = 8.dp).size(4.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary))
                    }
                }
            }


            if (ps.remote != null) RemoteVolumeRow(ps.remoteVolume) else VolumeRow()

            // Lyrics · sleep timer · queue
            Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = { showLyrics = !showLyrics }) {
                    Icon(if (isPod) Icons.AutoMirrored.Rounded.Notes else Icons.Rounded.Lyrics, if (isPod) "Episode notes" else "Lyrics", tint = if (showLyrics) MaterialTheme.colorScheme.primary else Color.White.copy(alpha = 0.85f))
                }
                IconButton(onClick = { showDevices = true }) {
                    Icon(Icons.Rounded.Devices, "Connect to a device", tint = if (ps.remote != null) MaterialTheme.colorScheme.primary else Color.White.copy(alpha = 0.85f))
                }
                if (!app.repo.prefs.guest) {
                    val party by com.xo.axdio.party.Party.view.collectAsState()
                    IconButton(onClick = { app.go("party") }) { Icon(Icons.Rounded.Groups, "Listening party", tint = if (party != null) MaterialTheme.colorScheme.primary else Color.White.copy(alpha = 0.85f)) }
                }
                IconButton(onClick = { showSleep = true }) {
                    val on = ps.sleepAt > 0 || ps.sleepEndOfSong
                    Icon(Icons.Rounded.Bedtime, "Sleep timer", tint = if (on) MaterialTheme.colorScheme.primary else Color.White.copy(alpha = 0.85f))
                }
                IconButton(onClick = { showQueue = true }) { Icon(Icons.AutoMirrored.Rounded.QueueMusic, "Queue", tint = Color.White.copy(alpha = 0.85f)) }
            }
        }
    }
    if (showQueue) QueueSheet { showQueue = false }
    if (showSleep) SleepSheet { showSleep = false }
    if (showDevices) DevicesSheet { showDevices = false }
}

@Composable
private fun SeekBar(durationMs: Long) {
    val app = LocalApp.current
    val pos = rememberPosition()
    var dragging by remember { mutableStateOf(false) }
    var dragValue by remember { mutableFloatStateOf(0f) }
    val frac = if (dragging) dragValue else if (durationMs > 0) (pos.toFloat() / durationMs).coerceIn(0f, 1f) else 0f
    Column(Modifier.fillMaxWidth().padding(top = 10.dp)) {
        Slider(
            value = frac,
            onValueChange = { dragging = true; dragValue = it },
            onValueChangeFinished = { app.player.seekTo((dragValue * durationMs).toLong()); dragging = false },
            colors = SliderDefaults.colors(thumbColor = Color.White, activeTrackColor = Color.White, inactiveTrackColor = Color.White.copy(alpha = 0.25f)),
            modifier = Modifier.fillMaxWidth().height(28.dp),
        )
        Row(Modifier.fillMaxWidth()) {
            Text(fmtTime(frac * durationMs / 1000.0), style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.7f))
            Spacer(Modifier.weight(1f))
            Text(fmtTime(durationMs / 1000.0), style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.7f))
        }
    }
}

private fun speedLabel(v: Float) = (if (v % 1f == 0f) "%.0f" else if ((v * 10) % 1f == 0f) "%.1f" else "%.2f").format(v) + "\u00d7"

/** Back or ahead by some seconds: the circular arrow with the number inside. */
@Composable
private fun SkipIcon(sec: Int, back: Boolean) {
    Box(contentAlignment = Alignment.Center) {
        Icon(Icons.Rounded.Replay, if (back) "Back $sec seconds" else "Ahead $sec seconds", Modifier.size(40.dp).scale(if (back) 1f else -1f, 1f))
        Text("$sec", fontSize = 10.sp, fontWeight = FontWeight.Bold, modifier = Modifier.offset(y = 2.dp))
    }
}

/** An episode's notes, in place of lyrics. */
@Composable
private fun NotesPanel(t: Track, modifier: Modifier) {
    val app = LocalApp.current
    val notes = remember(t.rel) { app.repo.podcasts.notesOf(t.rel) }
    Box(modifier.clip(RoundedCornerShape(12.dp)).background(Color.Black.copy(alpha = 0.25f))) {
        Text(notes.ifEmpty { "This episode has no notes." }, style = MaterialTheme.typography.bodyLarge, color = Color.White.copy(alpha = 0.9f),
            modifier = Modifier.fillMaxSize().verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(18.dp))
    }
}

@Composable
private fun LyricsPanel(t: Track, modifier: Modifier) {
    val app = LocalApp.current
    var lyrics by remember(t.rel) { mutableStateOf<Lyrics?>(null) }
    var loading by remember(t.rel) { mutableStateOf(true) }
    LaunchedEffect(t.rel) { lyrics = app.repo.lyrics(t); loading = false }
    val pos = rememberPosition()
    val l = lyrics
    Box(modifier, contentAlignment = Alignment.Center) {
        when {
            loading -> CircularProgressIndicator(color = Color.White)
            l == null -> Text("No lyrics for this song", style = MaterialTheme.typography.titleMedium, color = Color.White.copy(alpha = 0.7f))
            else -> {
                val cur = if (l.synced) l.lines.indexOfLast { it.timeMs <= pos + 250 } else -1
                val list = rememberLazyListState()
                LaunchedEffect(cur) { if (cur >= 0) list.animateScrollToItem((cur - 2).coerceAtLeast(0)) }
                LazyColumn(state = list, modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(vertical = 40.dp)) {
                    itemsIndexed(l.lines) { i, line ->
                        val past = l.synced && i < cur
                        val color by animateColorAsState(
                            when { !l.synced -> Color.White; i == cur -> Color.White; past -> Color.White.copy(alpha = 0.55f); else -> Color.White.copy(alpha = 0.32f) }, label = "ly")
                        Text(line.text.ifEmpty { "♪" }, fontSize = if (l.synced) 24.sp else 19.sp, fontWeight = FontWeight.ExtraBold, lineHeight = if (l.synced) 31.sp else 27.sp, color = color,
                            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp))
                                .clickable(enabled = l.synced) { app.player.seekTo(line.timeMs) }.padding(vertical = 7.dp))
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun QueueSheet(onClose: () -> Unit) {
    val app = LocalApp.current
    val ps by app.player.state.collectAsState()
    val density = LocalDensity.current
    ModalBottomSheet(onDismissRequest = onClose, containerColor = Surface1) {
        val cur = ps.index.coerceAtLeast(0)
        val upcoming = ps.queue.drop(cur + 1)
        val tracks = upcoming.map { app.repo.trackFor(it) }
        val total = tracks.sumOf { it?.durationSec ?: 0.0 }
        // Dragging a song by its handle: where it's being dragged to, while the finger moves.
        var dragFrom by remember { mutableStateOf(-1) }
        var dragBy by remember { mutableFloatStateOf(0f) }
        val rowPx = with(density) { 60.dp.toPx() }
        val dragTo = if (dragFrom < 0) -1 else (dragFrom + (dragBy / rowPx).roundToInt()).coerceIn(0, upcoming.size - 1)
        Column(Modifier.navigationBarsPadding()) {
            Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Queue", style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
                IconButton(onClick = { app.player.setShuffle(!ps.shuffle) }) {
                    Icon(Icons.Rounded.Shuffle, if (ps.shuffle) "Shuffle on" else "Shuffle off", tint = if (ps.shuffle) MaterialTheme.colorScheme.primary else TextMid)
                }
                IconButton(onClick = { app.player.cycleRepeat() }) {
                    Icon(if (ps.repeat == Player.REPEAT_MODE_ONE) Icons.Rounded.RepeatOne else Icons.Rounded.Repeat, "Repeat",
                        tint = if (ps.repeat != Player.REPEAT_MODE_OFF) MaterialTheme.colorScheme.primary else TextMid)
                }
                if (upcoming.isNotEmpty()) androidx.compose.material3.TextButton(onClick = { app.player.clearUpcoming(); app.repo.toast("Cleared what's next") }) { Text("Clear") }
            }
            LazyColumn(contentPadding = PaddingValues(bottom = 16.dp)) {
                ps.queue.getOrNull(cur)?.let { rel ->
                    item(key = "now") {
                        Text("Now playing", style = MaterialTheme.typography.labelLarge, color = TextMid, modifier = Modifier.padding(start = 20.dp, top = 4.dp, bottom = 4.dp))
                        app.repo.trackFor(rel)?.let { t -> QueueRow(t, current = true, playing = ps.playing, onClick = { app.player.toggle() }) }
                    }
                }
                item(key = "next-h") {
                    Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 14.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("Next up", style = MaterialTheme.typography.labelLarge, color = TextMid, modifier = Modifier.weight(1f))
                        if (upcoming.isNotEmpty()) Text("${plural(upcoming.size, "song")} · ${fmtTotal(total)}", style = MaterialTheme.typography.labelMedium, color = TextMid)
                    }
                    if (upcoming.isEmpty()) Text(if (ps.repeat == Player.REPEAT_MODE_ALL) "The queue starts again after this song." else "Nothing after this song.",
                        style = MaterialTheme.typography.bodyMedium, color = TextMid, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp))
                    else if (ps.shuffle) Text("Shuffle is on: turn it off to change the order.", style = MaterialTheme.typography.bodySmall, color = TextMid,
                        modifier = Modifier.padding(start = 20.dp, bottom = 4.dp))
                }
                itemsIndexed(upcoming, key = { i, r -> "$i/$r" }) { i, rel ->
                    val t = tracks[i] ?: return@itemsIndexed
                    // The others make room for the song being dragged.
                    val shift = when {
                        dragFrom < 0 || i == dragFrom -> 0f
                        i in (dragFrom + 1)..dragTo -> -rowPx
                        i in dragTo until dragFrom -> rowPx
                        else -> 0f
                    }
                    val anim by animateFloatAsState(shift, tween(150), label = "q")
                    Box(Modifier.zIndex(if (i == dragFrom) 1f else 0f).graphicsLayer { translationY = if (i == dragFrom) dragBy else anim }
                        .background(if (i == dragFrom) Color(0xFF34343A) else Color.Transparent)) {
                        QueueRow(t, current = false, playing = false, onClick = { app.player.jumpTo(cur + 1 + i) },
                            onRemove = { app.player.removeAt(cur + 1 + i) },
                            handle = if (ps.shuffle) null else Modifier.pointerInput(i, upcoming.size) {
                                detectDragGestures(
                                    onDragStart = { dragFrom = i; dragBy = 0f },
                                    onDragEnd = {
                                        val to = (dragFrom + (dragBy / rowPx).roundToInt()).coerceIn(0, upcoming.size - 1)
                                        if (dragFrom >= 0 && to != dragFrom) app.player.move(cur + 1 + dragFrom, cur + 1 + to)
                                        dragFrom = -1; dragBy = 0f
                                    },
                                    onDragCancel = { dragFrom = -1; dragBy = 0f },
                                ) { change, amount -> change.consume(); dragBy += amount.y }
                            })
                    }
                }
            }
        }
    }
}

@Composable
private fun QueueRow(t: Track, current: Boolean, playing: Boolean, onClick: () -> Unit, onRemove: (() -> Unit)? = null, handle: Modifier? = null) {
    Row(Modifier.fillMaxWidth().height(60.dp).clickable(onClick = onClick).padding(start = 20.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(contentAlignment = Alignment.Center) {
            Cover(t.rel, Modifier.size(44.dp), RoundedCornerShape(4.dp))
            if (current) Box(Modifier.size(44.dp).clip(RoundedCornerShape(4.dp)).background(Color.Black.copy(alpha = 0.5f)), contentAlignment = Alignment.Center) { PlayingBars(playing) }
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(t.title, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis,
                color = if (current) MaterialTheme.colorScheme.primary else Color.White)
            Text(t.displayArtist, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (onRemove != null) IconButton(onClick = onRemove) { Icon(Icons.Rounded.Close, "Remove from queue", tint = TextMid) }
        if (handle != null) Box(handle.size(44.dp), contentAlignment = Alignment.Center) {
            Icon(Icons.Rounded.DragHandle, "Drag to move", tint = TextMid)
        }
    }
}

/** The volume of the device the app shows and controls (Connect). */
@Composable
private fun RemoteVolumeRow(volume: Float) {
    val app = LocalApp.current
    var dragging by remember { mutableStateOf<Float?>(null) }
    val v = dragging ?: volume
    Row(Modifier.fillMaxWidth().padding(top = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = { app.player.setRemoteVolume(if (v > 0f) 0f else 0.5f) }) {
            Icon(when { v == 0f -> Icons.AutoMirrored.Rounded.VolumeOff; v < 0.5f -> Icons.AutoMirrored.Rounded.VolumeDown; else -> Icons.AutoMirrored.Rounded.VolumeUp },
                if (v == 0f) "Unmute" else "Mute", tint = MaterialTheme.colorScheme.primary)
        }
        Slider(value = v, onValueChange = { dragging = it; app.player.setRemoteVolume(it) }, onValueChangeFinished = { dragging = null },
            colors = SliderDefaults.colors(thumbColor = Color.White, activeTrackColor = MaterialTheme.colorScheme.primary, inactiveTrackColor = Color.White.copy(alpha = 0.25f)),
            modifier = Modifier.weight(1f).height(28.dp))
        Spacer(Modifier.width(12.dp))
    }
}

/** Where to play: this phone, or another of the account's devices (Connect). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DevicesSheet(onClose: () -> Unit) {
    val app = LocalApp.current
    val ps by app.player.state.collectAsState()
    val view by com.xo.axdio.playback.Connect.view.collectAsState()
    val icon = { kind: String -> if (kind == "desktop" || kind == "windows") Icons.Rounded.Computer else Icons.Rounded.PhoneAndroid }
    ModalBottomSheet(onDismissRequest = onClose, containerColor = Surface1) {
        Column(Modifier.navigationBarsPadding().padding(bottom = 8.dp)) {
            Text(if (ps.remote != null) "Playing on ${ps.remote}" else "Playing on this phone", style = MaterialTheme.typography.titleLarge,
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp))
            Text("Select a device", style = MaterialTheme.typography.bodyMedium, color = Color.White.copy(alpha = 0.7f), modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp))
            if (ps.remote != null) MenuItem(Icons.Rounded.PhoneAndroid, "This phone (${com.xo.axdio.playback.Connect.name})") { app.player.playHere(); onClose() }
            val others = view.devices.filter { !it.me && it.id != ps.remoteId }
            others.forEach { d ->
                val what = when { d.st.playing -> "Playing"; d.st.remote -> "Controlling another device"; d.active -> "Available"; else -> "Idle" }
                MenuItem(icon(d.kind), "${d.name} · $what") { app.player.transferTo(d.id, d.name); onClose() }
            }
            if (others.isEmpty() && ps.remote == null)
                Text(if (view.ok) "No other devices found. Open the player on a computer or another phone signed in to the same account." else "Connect isn't available on this server.",
                    style = MaterialTheme.typography.bodyMedium, color = Color.White.copy(alpha = 0.7f), modifier = Modifier.padding(20.dp))
        }
    }
}

/** The phone's media volume (what its volume buttons change), with mute. */
@Composable
private fun VolumeRow() {
    val ctx = LocalContext.current
    val am = remember { ctx.getSystemService(android.content.Context.AUDIO_SERVICE) as android.media.AudioManager }
    if (remember { am.isVolumeFixed }) return
    val max = remember { am.getStreamMaxVolume(android.media.AudioManager.STREAM_MUSIC).coerceAtLeast(1) }
    var vol by remember { mutableIntStateOf(am.getStreamVolume(android.media.AudioManager.STREAM_MUSIC)) }
    var before by remember { mutableIntStateOf(max / 2) }
    // Follows the volume buttons too.
    DisposableEffect(Unit) {
        val obs = object : android.database.ContentObserver(android.os.Handler(android.os.Looper.getMainLooper())) {
            override fun onChange(selfChange: Boolean) { vol = am.getStreamVolume(android.media.AudioManager.STREAM_MUSIC) }
        }
        ctx.contentResolver.registerContentObserver(android.provider.Settings.System.CONTENT_URI, true, obs)
        onDispose { ctx.contentResolver.unregisterContentObserver(obs) }
    }
    val set = { v: Int -> vol = v.coerceIn(0, max); runCatching { am.setStreamVolume(android.media.AudioManager.STREAM_MUSIC, vol, 0) } }
    Row(Modifier.fillMaxWidth().padding(top = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = { if (vol > 0) { before = vol; set(0) } else set(before.coerceAtLeast(1)) }) {
            Icon(when { vol == 0 -> Icons.AutoMirrored.Rounded.VolumeOff; vol < max / 2 -> Icons.AutoMirrored.Rounded.VolumeDown; else -> Icons.AutoMirrored.Rounded.VolumeUp },
                if (vol == 0) "Unmute" else "Mute", tint = Color.White.copy(alpha = 0.85f))
        }
        Slider(value = vol.toFloat(), onValueChange = { set(it.roundToInt()) }, valueRange = 0f..max.toFloat(),
            colors = SliderDefaults.colors(thumbColor = Color.White, activeTrackColor = Color.White, inactiveTrackColor = Color.White.copy(alpha = 0.25f)),
            modifier = Modifier.weight(1f).height(28.dp))
        Spacer(Modifier.width(12.dp))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SleepSheet(onClose: () -> Unit) {
    val app = LocalApp.current
    val ps by app.player.state.collectAsState()
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) { while (true) { now = System.currentTimeMillis(); delay(1000) } }
    ModalBottomSheet(onDismissRequest = onClose, containerColor = Surface1) {
        Column(Modifier.navigationBarsPadding().padding(bottom = 8.dp)) {
            Text("Sleep timer", style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp))
            val status = when {
                ps.sleepAt > 0 -> "Music pauses in ${((ps.sleepAt - now) / 60000) + 1} min"
                ps.sleepEndOfSong -> "Music pauses at the end of this song"
                else -> "Pause the music after a while"
            }
            Text(status, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp))
            listOf(5, 15, 30, 45, 60, 90).forEach { m -> MenuItem(Icons.Rounded.Bedtime, "$m minutes") { app.player.sleep(m); app.repo.toast("Sleep timer: $m minutes"); onClose() } }
            MenuItem(Icons.Rounded.Bedtime, "End of this song") { app.player.sleep(-1); app.repo.toast("Pausing at the end of this song"); onClose() }
            if (ps.sleepAt > 0 || ps.sleepEndOfSong) MenuItem(Icons.Rounded.Close, "Turn off timer", tint = MaterialTheme.colorScheme.error) { app.player.sleep(0); app.repo.toast("Sleep timer off"); onClose() }
        }
    }
}
