package com.xo.axdio.ui.screens

import android.graphics.BitmapFactory
import android.net.Uri
import android.view.SurfaceView
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.OptIn
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.ByteArrayDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import com.xo.axdio.AxdioApp
import com.xo.axdio.chat.FileRef
import com.xo.axdio.chat.MediaRules
import com.xo.axdio.chat.Upload
import com.xo.axdio.playback.PlayerConnection
import com.xo.axdio.ui.LocalApp
import com.xo.axdio.ui.theme.Surface2
import com.xo.axdio.ui.theme.Surface3
import com.xo.axdio.ui.theme.TextHi
import com.xo.axdio.ui.theme.TextLo
import com.xo.axdio.ui.theme.TextMid
import com.xo.axdio.ui.theme.onAccent
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/*
 * Photos, videos and voice messages in a chat (chat/ChatMedia.kt does the encrypting and fetching). Decrypted files
 * are only ever in memory here: pictures are decoded from bytes, videos and voice messages play from bytes.
 */

private val media get() = AxdioApp.instance.chat.media

/** Voice messages, videos and recording pause the music, and it carries on when they're done (duck() on the web). */
internal object Duck {
    private val holders = HashSet<String>()
    private var paused = false
    fun hold(who: String, p: PlayerConnection) {
        if (holders.isEmpty() && p.state.value.playing) { p.toggle(); paused = true }
        holders.add(who)
    }
    fun release(who: String, p: PlayerConnection) {
        if (!holders.remove(who) || holders.isNotEmpty()) return
        if (paused) { paused = false; if (!p.state.value.playing) p.toggle() }
    }
}

@OptIn(UnstableApi::class)
private fun ExoPlayer.playBytes(bytes: ByteArray) {
    val factory = DataSource.Factory { ByteArrayDataSource(bytes) }
    setMediaSource(ProgressiveMediaSource.Factory(factory).createMediaSource(MediaItem.fromUri(Uri.parse("axdio-chat://file"))))
    prepare()
}

private fun bitmapOf(bytes: ByteArray, maxSide: Int): ImageBitmap? {
    val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, o)
    if (o.outWidth <= 0) return null
    var s = 1
    while (maxOf(o.outWidth, o.outHeight) / (s * 2) >= maxSide) s *= 2
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = s })?.asImageBitmap()
}

private fun thumbBitmap(dataUrl: String): ImageBitmap? = if (dataUrl.isEmpty()) null else runCatching {
    val b = android.util.Base64.decode(dataUrl.substringAfter(','), android.util.Base64.DEFAULT)
    BitmapFactory.decodeByteArray(b, 0, b.size)?.asImageBitmap()
}.getOrNull()

/* ---------- In the thread ---------- */

/** A message's attachment. Tapping a photo or video opens it full screen ([onOpen]); long-press is the message menu. */
@kotlin.OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun Attachment(cid: String, raw: Map<String, Any?>, mine: Boolean, onOpen: (FileRef) -> Unit, onLong: () -> Unit) {
    val f = remember(raw) { MediaRules.clean(raw) }
    if (f == null || f.kind == "file") {
        Row(Modifier.clip(RoundedCornerShape(18.dp)).background(Surface2).combinedClickable(onClick = {}, onLongClick = onLong).padding(horizontal = 14.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.Lock, null, Modifier.size(14.dp), tint = TextMid); Spacer(Modifier.width(6.dp))
            Text("An attachment this app can't show", color = TextMid)
        }
        return
    }
    if (f.kind == "voice") { VoiceBubble(cid, f, mine, onLong); return }
    val (w, h) = MediaRules.fit(f.w, f.h)
    val thumb = remember(f.thumb) { thumbBitmap(f.thumb) }
    Box(Modifier.padding(bottom = 4.dp).size(w.dp, h.dp).clip(RoundedCornerShape(16.dp)).background(Surface2)
        .combinedClickable(onClick = { onOpen(f) }, onLongClick = onLong), contentAlignment = Alignment.Center) {
        if (thumb != null) Image(thumb, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        if (f.kind == "image") {
            var img by remember(f.id) { mutableStateOf<ImageBitmap?>(null) }
            var failed by remember(f.id) { mutableStateOf(false) }
            LaunchedEffect(f.id) {
                runCatching { val b = media.fetch(cid, f); img = withContext(Dispatchers.Default) { bitmapOf(b, 900) }; if (img == null) failed = true }
                    .onFailure { failed = true }
            }
            img?.let { Image(it, f.name.ifEmpty { "Photo" }, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
            if (img == null && !failed) CircularProgressIndicator(Modifier.size(26.dp), strokeWidth = 2.5.dp, color = Color.White)
            if (failed) Text("Couldn't load this photo", color = TextMid, style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center, modifier = Modifier.padding(8.dp))
        } else {
            Box(Modifier.size(52.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.55f)), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.PlayArrow, "Play video", Modifier.size(32.dp), tint = Color.White)
            }
            Text((if (f.dur > 0) MediaRules.dur(f.dur) + " · " else "") + MediaRules.size(f.size), color = Color.White, style = MaterialTheme.typography.labelSmall,
                modifier = Modifier.align(Alignment.BottomStart).padding(8.dp).clip(RoundedCornerShape(8.dp)).background(Color.Black.copy(alpha = 0.55f)).padding(horizontal = 6.dp, vertical = 2.dp))
        }
    }
}

/** One voice message plays at a time, across the whole thread. */
internal object VoicePlayer {
    data class S(val id: String = "", val playing: Boolean = false, val loading: Boolean = false, val pos: Long = 0, val dur: Long = 0)
    val state = MutableStateFlow(S())
    private var player: ExoPlayer? = null
    private var music: PlayerConnection? = null

    fun toggle(scope: kotlinx.coroutines.CoroutineScope, cid: String, f: FileRef, music: PlayerConnection) {
        val p = player
        if (state.value.id == f.id && p != null) {
            if (p.isPlaying) { p.pause(); Duck.release("voice", music) }
            else { if (p.playbackState == Player.STATE_ENDED) p.seekTo(0); Duck.hold("voice", music); p.play() }
            return
        }
        if (state.value.id == f.id && state.value.loading) return
        stop()
        this.music = music
        state.value = S(f.id, loading = true, dur = (f.dur * 1000).toLong())
        scope.launch {
            val bytes = runCatching { media.fetch(cid, f) }.getOrElse {
                if (state.value.id == f.id) state.value = S()
                AxdioApp.instance.repo.toast("Couldn't load this voice message"); return@launch
            }
            if (state.value.id != f.id) return@launch
            val x = ExoPlayer.Builder(AxdioApp.instance).build()
            x.addListener(object : Player.Listener {
                override fun onIsPlayingChanged(isPlaying: Boolean) { tick() }
                override fun onPlaybackStateChanged(s: Int) {
                    if (s == Player.STATE_ENDED) { x.pause(); x.seekTo(0); Duck.release("voice", music); tick() }
                }
            })
            player = x
            x.playBytes(bytes)
            Duck.hold("voice", music)
            x.play()
            state.value = state.value.copy(loading = false)
        }
    }

    fun seek(frac: Float) { player?.let { p -> if (p.duration > 0) { p.seekTo((p.duration * frac).toLong()); tick() } } }

    /** Called while something is playing, to move the waveform along. */
    fun tick() {
        val p = player ?: return
        state.value = state.value.copy(playing = p.isPlaying, pos = p.currentPosition, dur = if (p.duration > 0) p.duration else state.value.dur)
    }

    fun stop() {
        player?.release(); player = null
        music?.let { Duck.release("voice", it) }
        state.value = S()
    }
}

@kotlin.OptIn(ExperimentalFoundationApi::class)
@Composable
private fun VoiceBubble(cid: String, f: FileRef, mine: Boolean, onLong: () -> Unit) {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    val vp by VoicePlayer.state.collectAsState()
    val on = vp.id == f.id
    LaunchedEffect(on, vp.playing) { while (on && vp.playing) { VoicePlayer.tick(); delay(100) } }
    val accent = MaterialTheme.colorScheme.primary
    val fg = if (mine) onAccent(accent) else TextHi
    val dim = if (mine) fg.copy(alpha = 0.45f) else TextLo
    val total = if (on && vp.dur > 0) vp.dur / 1000.0 else f.dur
    val frac = if (on && vp.dur > 0) (vp.pos.toFloat() / vp.dur).coerceIn(0f, 1f) else 0f
    val wave = f.wave?.takeIf { it.isNotEmpty() } ?: MediaRules.PLACEHOLDER_WAVE
    Row(Modifier.padding(bottom = 4.dp).width(236.dp).clip(RoundedCornerShape(20.dp)).background(if (mine) accent else Surface2)
        .combinedClickable(onClick = {}, onLongClick = onLong).padding(start = 6.dp, end = 14.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(36.dp).clip(CircleShape).background(if (mine) fg.copy(alpha = 0.18f) else Surface3).clickable { VoicePlayer.toggle(scope, cid, f, app.player) },
            contentAlignment = Alignment.Center) {
            if (on && vp.loading) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = fg)
            else Icon(if (on && vp.playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow, if (on && vp.playing) "Pause voice message" else "Play voice message", tint = fg)
        }
        Spacer(Modifier.width(10.dp))
        Canvas(Modifier.weight(1f).height(30.dp).pointerInput(f.id, on) {
            detectTapGestures { if (on) VoicePlayer.seek((it.x / size.width).coerceIn(0f, 1f)) else VoicePlayer.toggle(scope, cid, f, app.player) }
        }) {
            val n = wave.size; val gap = 2.dp.toPx(); val bw = ((size.width - gap * (n - 1)) / n).coerceAtLeast(1f)
            wave.forEachIndexed { i, v ->
                val bh = size.height * (0.12f + v / 31f * 0.88f)
                val x = i * (bw + gap)
                drawRoundRect(if ((i + 0.5f) / n <= frac) fg else dim, Offset(x, (size.height - bh) / 2), Size(bw, bh), CornerRadius(bw / 2))
            }
        }
        Spacer(Modifier.width(10.dp))
        Text(MediaRules.dur(if (on && (vp.playing || vp.pos > 0)) vp.pos / 1000.0 else total), color = fg, style = MaterialTheme.typography.labelMedium)
    }
}

/** An attachment on its way: the poster or a microphone, progress, and Cancel (or the error and Dismiss). */
@Composable
internal fun UploadRow(u: Upload) {
    val accent = MaterialTheme.colorScheme.primary
    Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.End) {
        Column(horizontalAlignment = Alignment.End) {
            val width: Int
            if (u.kind == "voice") {
                width = 236
                Row(Modifier.width(width.dp).clip(RoundedCornerShape(20.dp)).background(accent.copy(alpha = 0.6f)).padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.Mic, null, Modifier.size(18.dp), tint = onAccent(accent)); Spacer(Modifier.width(8.dp))
                    Text(u.err.ifEmpty { "Sending voice message…" }, color = onAccent(accent), style = MaterialTheme.typography.bodyMedium)
                }
            } else {
                val (w, h) = MediaRules.fit(u.w, u.h)
                width = w
                val thumb = remember(u.thumb) { thumbBitmap(u.thumb) }
                Box(Modifier.size(w.dp, h.dp).clip(RoundedCornerShape(16.dp)).background(Surface2), contentAlignment = Alignment.Center) {
                    if (thumb != null) Image(thumb, null, Modifier.fillMaxSize().graphicsLayer { alpha = 0.6f }, contentScale = ContentScale.Crop)
                    if (u.err.isNotEmpty()) Text(u.err, color = TextHi, style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center,
                        modifier = Modifier.padding(10.dp).clip(RoundedCornerShape(8.dp)).background(Color.Black.copy(alpha = 0.6f)).padding(8.dp))
                    else CircularProgressIndicator(Modifier.size(26.dp), strokeWidth = 2.5.dp, color = Color.White)
                }
            }
            if (u.err.isEmpty()) LinearProgressIndicator(progress = { u.progress }, modifier = Modifier.padding(top = 4.dp).width(width.dp).height(3.dp).clip(CircleShape))
            TextButton(onClick = { media.cancel(u.lid) }) { Text(if (u.err.isNotEmpty()) "Dismiss" else "Cancel") }
        }
    }
}

/* ---------- Full screen ---------- */

@Composable
internal fun MediaViewer(cid: String, f: FileRef, onClose: () -> Unit) {
    val app = LocalApp.current
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var bytes by remember(f.id) { mutableStateOf(media.cached(f.id)) }
    var failed by remember(f.id) { mutableStateOf("") }
    val loading by media.loading.collectAsState()
    LaunchedEffect(f.id) { if (bytes == null) runCatching { bytes = media.fetch(cid, f) }.onFailure { failed = it.message ?: "Couldn't load this" } }
    val save = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument(f.mime)) { uri ->
        val b = bytes ?: return@rememberLauncherForActivityResult
        if (uri != null) scope.launch {
            val ok = withContext(Dispatchers.IO) { runCatching { ctx.contentResolver.openOutputStream(uri)?.use { it.write(b) } != null }.getOrDefault(false) }
            app.repo.toast(if (ok) "Saved" else "Couldn't save that")
        }
    }
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Box(Modifier.fillMaxSize().background(Color.Black)) {
            val b = bytes
            when {
                failed.isNotEmpty() -> Text(failed, color = Color.White, textAlign = TextAlign.Center, modifier = Modifier.align(Alignment.Center).padding(32.dp))
                b == null -> Column(Modifier.align(Alignment.Center), horizontalAlignment = Alignment.CenterHorizontally) {
                    val p = loading[f.id] ?: 0f
                    CircularProgressIndicator(progress = { p }, color = Color.White, trackColor = Color.White.copy(alpha = 0.2f))
                    Spacer(Modifier.height(12.dp))
                    Text("Decrypting on this phone…", color = Color.White.copy(alpha = 0.7f), style = MaterialTheme.typography.bodySmall)
                }
                f.kind == "video" -> VideoView(f, b)
                else -> ZoomImage(f, b)
            }
            Row(Modifier.fillMaxWidth().statusBarsPadding().padding(4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                IconButton(onClick = onClose) { Icon(Icons.Rounded.Close, "Close", tint = Color.White) }
                if (b != null) IconButton(onClick = { save.launch(MediaRules.saveName(f)) }) { Icon(Icons.Rounded.Download, "Save", tint = Color.White) }
            }
        }
    }
}

@Composable
private fun ZoomImage(f: FileRef, bytes: ByteArray) {
    var img by remember(f.id) { mutableStateOf<ImageBitmap?>(null) }
    LaunchedEffect(f.id) { img = withContext(Dispatchers.Default) { bitmapOf(bytes, 2560) } }
    var scale by remember { mutableFloatStateOf(1f) }
    var off by remember { mutableStateOf(Offset.Zero) }
    val i = img ?: return Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Color.White) }
    Image(i, f.name.ifEmpty { "Photo" }, Modifier.fillMaxSize()
        .pointerInput(Unit) { detectTapGestures(onDoubleTap = { if (scale > 1f) { scale = 1f; off = Offset.Zero } else scale = 2.5f }) }
        .pointerInput(Unit) { detectTransformGestures { _, pan, zoom, _ -> scale = (scale * zoom).coerceIn(1f, 6f); off = if (scale == 1f) Offset.Zero else off + pan } }
        .graphicsLayer { scaleX = scale; scaleY = scale; translationX = off.x; translationY = off.y },
        contentScale = ContentScale.Fit)
}

@Composable
private fun VideoView(f: FileRef, bytes: ByteArray) {
    val app = LocalApp.current
    val ctx = LocalContext.current
    val player = remember(f.id) { ExoPlayer.Builder(ctx).build().apply { playBytes(bytes); playWhenReady = true } }
    var playing by remember { mutableStateOf(true) }
    var pos by remember { mutableLongStateOf(0L) }
    var dur by remember { mutableLongStateOf((f.dur * 1000).toLong()) }
    var ratio by remember { mutableFloatStateOf(f.w.toFloat() / f.h) }
    DisposableEffect(player) {
        VoicePlayer.stop()
        Duck.hold("video", app.player)
        val l = object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) { playing = isPlaying }
            override fun onVideoSizeChanged(v: androidx.media3.common.VideoSize) {
                if (v.width > 0 && v.height > 0) ratio = v.width * v.pixelWidthHeightRatio / v.height
            }
        }
        player.addListener(l)
        onDispose { player.removeListener(l); player.release(); Duck.release("video", app.player) }
    }
    LaunchedEffect(player) { while (true) { pos = player.currentPosition; if (player.duration > 0) dur = player.duration; delay(200) } }
    Box(Modifier.fillMaxSize().pointerInput(Unit) { detectTapGestures { if (player.isPlaying) player.pause() else { if (player.playbackState == Player.STATE_ENDED) player.seekTo(0); player.play() } } },
        contentAlignment = Alignment.Center) {
        AndroidView({ c -> SurfaceView(c).also { player.setVideoSurfaceView(it) } }, Modifier.fillMaxWidth().aspectRatio(ratio.coerceIn(0.2f, 5f), matchHeightConstraintsFirst = ratio < 1f))
        if (!playing) Box(Modifier.size(64.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.55f)), contentAlignment = Alignment.Center) {
            Icon(Icons.Rounded.PlayArrow, "Play", Modifier.size(40.dp), tint = Color.White)
        }
        Row(Modifier.align(Alignment.BottomCenter).fillMaxWidth().navigationBarsPadding().padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(MediaRules.dur(pos / 1000.0), color = Color.White, style = MaterialTheme.typography.labelMedium)
            Slider(value = if (dur > 0) (pos.toFloat() / dur).coerceIn(0f, 1f) else 0f, onValueChange = { pos = (it * dur).toLong(); player.seekTo(pos) },
                modifier = Modifier.weight(1f).padding(horizontal = 10.dp),
                colors = SliderDefaults.colors(thumbColor = Color.White, activeTrackColor = Color.White, inactiveTrackColor = Color.White.copy(alpha = 0.3f)))
            Text(MediaRules.dur(dur / 1000.0), color = Color.White, style = MaterialTheme.typography.labelMedium)
        }
    }
}

/* ---------- Recording ---------- */

/** Shown in place of the composer while recording: throw away, time, live level, send. Stops by itself at 5 minutes. */
@Composable
internal fun RecordingBar(rec: com.xo.axdio.chat.ChatMedia.Recorder, onDone: (Boolean) -> Unit) {
    val accent = MaterialTheme.colorScheme.primary
    var secs by remember { mutableFloatStateOf(0f) }
    val levels = remember { mutableStateListOf<Float>() }
    var peak by remember { mutableFloatStateOf(0.04f) }
    LaunchedEffect(rec) {
        while (true) {
            delay(100)
            val v = rec.level().toFloat()
            peak = maxOf(peak * 0.995f, v, 0.04f)
            levels.add(v); while (levels.size > 60) levels.removeAt(0)
            secs = rec.seconds.toFloat()
            if (secs >= MediaRules.VOICE_MAX_S) { onDone(true); break }
        }
    }
    Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp).clip(RoundedCornerShape(24.dp)).background(Surface2).padding(4.dp),
        verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = { onDone(false) }) { Icon(Icons.Rounded.Delete, "Delete recording", tint = TextMid) }
        Text(MediaRules.dur(secs.toDouble()), style = MaterialTheme.typography.labelLarge, color = TextHi, modifier = Modifier.width(44.dp))
        Canvas(Modifier.weight(1f).height(28.dp).padding(horizontal = 6.dp)) {
            val n = 60; val gap = 2.dp.toPx(); val bw = ((size.width - gap * (n - 1)) / n).coerceAtLeast(1f)
            val start = n - levels.size
            levels.forEachIndexed { i, v ->
                val bh = size.height * (0.1f + minOf(1f, v / peak) * 0.9f)
                drawRoundRect(accent, Offset((start + i) * (bw + gap), (size.height - bh) / 2), Size(bw, bh), CornerRadius(bw / 2))
            }
        }
        IconButton(onClick = { onDone(true) }, modifier = Modifier.size(44.dp).clip(CircleShape).background(accent)) {
            Icon(Icons.AutoMirrored.Rounded.Send, "Send voice message", tint = onAccent(accent))
        }
    }
}
