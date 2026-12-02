package com.xo.axdio.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.os.PowerManager
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import coil3.SingletonImageLoader
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.toBitmap
import com.google.common.util.concurrent.ListenableFuture
import com.xo.axdio.AxdioApp
import com.xo.axdio.MainActivity
import com.xo.axdio.R
import com.xo.axdio.playback.PlaybackService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** The home screen widget: what's playing on this phone, with its controls. */
class NowPlayingWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = hold(Widget.redraw())
    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) = hold(Widget.redraw())

    // Keeps the app alive until the artwork is drawn (a receiver's process may be stopped as soon as it returns).
    private fun hold(job: Job) {
        val pending = goAsync() ?: return
        job.invokeOnCompletion { runCatching { pending.finish() } }
    }
}

/** The widget's buttons. They work with the app closed too: the player then starts with the queue it had. */
class WidgetCommands : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val what = intent.action ?: return
        val pending = goAsync()
        CoroutineScope(Dispatchers.Main).launch {
            try { withTimeoutOrNull(8_000) { run(context.applicationContext, what) } } finally { pending.finish() }
        }
    }

    private suspend fun run(ctx: Context, what: String) {
        val future: ListenableFuture<MediaController> =
            MediaController.Builder(ctx, SessionToken(ctx, ComponentName(ctx, PlaybackService::class.java))).buildAsync()
        try {
            val c = runCatching { future.await() }.getOrNull() ?: return
            if (c.mediaItemCount == 0) return
            when (what) {
                Widget.TOGGLE -> if (c.playWhenReady && c.playbackState != Player.STATE_ENDED && c.playbackState != Player.STATE_IDLE) c.pause() else {
                    if (c.playbackState == Player.STATE_ENDED) c.seekTo(0, 0)
                    if (c.playbackState == Player.STATE_IDLE) c.prepare()
                    c.play()
                }
                Widget.NEXT -> { c.seekToNext(); if (c.playWhenReady && c.playbackState == Player.STATE_IDLE) c.prepare() }
                Widget.PREV -> { c.seekToPrevious(); if (c.playWhenReady && c.playbackState == Player.STATE_IDLE) c.prepare() }
                Widget.LIKE -> {
                    val rel = c.currentMediaItem?.mediaId ?: return
                    val repo = AxdioApp.instance.repo
                    if (!repo.awaitUser()) return
                    repo.toggleLike(rel)
                    repo.awaitPush()
                }
                Widget.SHUFFLE -> c.shuffleModeEnabled = !c.shuffleModeEnabled
                Widget.REPEAT -> c.repeatMode = when (c.repeatMode) {
                    Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL
                    Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE
                    else -> Player.REPEAT_MODE_OFF
                }
            }
            // The service lives on its own once it plays; until then, only this connection keeps it.
            delay(1_500)
        } finally {
            MediaController.releaseFuture(future)
        }
    }
}

/** Draws the widget: [PlaybackService] says what changed, and between its runs the last state is shown, paused. */
object Widget {
    const val TOGGLE = "com.xo.axdio.widget.TOGGLE"
    const val NEXT = "com.xo.axdio.widget.NEXT"
    const val PREV = "com.xo.axdio.widget.PREV"
    const val SHUFFLE = "com.xo.axdio.widget.SHUFFLE"
    const val REPEAT = "com.xo.axdio.widget.REPEAT"
    const val LIKE = "com.xo.axdio.widget.LIKE"

    private val app get() = AxdioApp.instance
    private val sp by lazy { app.getSharedPreferences("widget", Context.MODE_PRIVATE) }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val manager get() = AppWidgetManager.getInstance(app)

    private var player: Player? = null
    private var state: WidgetState? = null
    private var art: WidgetArt? = null
    private var artOf = ""
    private var drawing: Job? = null
    private var ticking: Job? = null
    private var drawnLiked: Boolean? = null

    private fun liked(s: WidgetState) = !s.empty && !app.prefs.guest && app.repo.isLiked(s.rel)

    /** Likes change in the app, from the widget and from other devices: the heart follows. */
    fun watchLikes() {
        scope.launch {
            combine(app.repo.user, app.repo.sources.likes) { _, _ -> }.collect {
                if (ids().isEmpty()) return@collect
                val s = current()
                if (!s.empty && liked(s) != drawnLiked) redraw()
            }
        }
    }

    private val listener = object : Player.Listener {
        override fun onEvents(p: Player, events: Player.Events) {
            if (events.containsAny(Player.EVENT_TIMELINE_CHANGED, Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_IS_PLAYING_CHANGED,
                    Player.EVENT_PLAY_WHEN_READY_CHANGED, Player.EVENT_PLAYBACK_STATE_CHANGED, Player.EVENT_POSITION_DISCONTINUITY,
                    Player.EVENT_SHUFFLE_MODE_ENABLED_CHANGED, Player.EVENT_REPEAT_MODE_CHANGED)) take(p)
        }
    }

    /** The player is there: follow it. */
    fun attach(p: Player) {
        current()                // the length saved last time: the player only knows it once it has loaded the song
        player = p
        p.addListener(listener)
        take(p)
        ticking?.cancel()
        ticking = scope.launch {
            val power = app.getSystemService(PowerManager::class.java)
            while (true) { delay(2_000); if (player?.isPlaying == true && power?.isInteractive != false) tick() }
        }
    }

    /** The player goes away (call it before releasing the player): what it had stays on the widget, paused. */
    fun detach() {
        val p = player ?: return
        ticking?.cancel()
        p.removeListener(listener)
        val last = read(p)
        player = null
        if (last.empty) return
        state = last.copy(playing = false)
        save(); redraw()
    }

    /** Signed out: nothing of the account stays on the home screen. */
    fun clear() {
        state = WidgetState(); art = null; artOf = ""
        sp.edit().clear().apply()
        redraw()
    }

    private fun read(p: Player): WidgetState {
        if (!app.prefs.signedIn) return WidgetState()      // signed out while the player still has a song
        val m = p.currentMediaItem ?: return WidgetState()
        val dur = p.duration.takeIf { it > 0 } ?: state?.takeIf { it.rel == m.mediaId }?.durMs ?: 0
        return WidgetState(m.mediaId, m.mediaMetadata.title?.toString().orEmpty(), m.mediaMetadata.artist?.toString().orEmpty(),
            p.playWhenReady && (p.playbackState == Player.STATE_READY || p.playbackState == Player.STATE_BUFFERING),
            p.currentPosition.coerceAtLeast(0), dur, p.shuffleModeEnabled, p.repeatMode)
    }

    private fun take(p: Player) {
        val new = read(p)
        val old = state
        state = new
        save()
        // The clock runs by itself, so a position is news only when it isn't where the clock already is.
        if (old == null || old.copy(posMs = 0) != new.copy(posMs = 0) || kotlin.math.abs(expected() - new.posMs) > 1_200) redraw()
    }

    private var drawnPos = 0L
    private var drawnAt = 0L
    private var drawnPlaying = false
    private fun expected() = if (drawnPlaying) drawnPos + SystemClock.elapsedRealtime() - drawnAt else drawnPos

    private fun save() { state?.let { sp.edit().putString("state", it.toJson()).apply() } }

    private fun current(): WidgetState {
        if (!app.prefs.signedIn) return WidgetState()
        state?.let { return it }
        val r = app.getSharedPreferences("resume", Context.MODE_PRIVATE)
        val s = WidgetState.fromJson(sp.getString("state", null))?.takeIf { !it.empty }
            ?: WidgetState.fromQueue(r.getString("items", null), r.getInt("index", 0), r.getLong("pos", 0)) ?: WidgetState()
        state = s
        return s
    }

    private fun ids(): IntArray = runCatching { manager.getAppWidgetIds(ComponentName(app, NowPlayingWidget::class.java)) }.getOrNull() ?: IntArray(0)

    /** Draws every widget: at once with what's known, then again when the artwork has come. */
    fun redraw(): Job {
        drawing?.cancel()
        return scope.launch {
            if (ids().isEmpty()) return@launch
            val s = current()
            val url = if (s.empty) "" else app.api.coverUrl(s.rel, 384)
            if (url == artOf && (art != null || url.isEmpty())) { draw(s, art); return@launch }
            val load = async { if (url.isEmpty()) null else load(url) }
            // Artwork that's on the phone is there in a moment: no need to show the widget without it first.
            if (withTimeoutOrNull(300) { load.join() } == null) draw(s, null)
            val got = withTimeoutOrNull(7_000) { load.await() }
            load.cancel()
            art = got
            artOf = url
            draw(state ?: s, art)
        }.also { drawing = it }
    }

    private suspend fun load(url: String): WidgetArt? = withContext(Dispatchers.Default) {
        runCatching {
            val req = ImageRequest.Builder(app).data(url).size(384).allowHardware(false).build()
            val res = SingletonImageLoader.get(app).execute(req) as? SuccessResult ?: return@runCatching null
            WidgetArt.of(res.image.toBitmap(), accent())
        }.getOrNull()
    }

    private fun accent(): Int = runCatching { android.graphics.Color.parseColor(app.prefs.accent) }.getOrDefault(0xFF1ED760.toInt())

    private suspend fun draw(s0: WidgetState, art: WidgetArt?) {
        val s = player?.let { read(it) } ?: s0
        drawnPos = s.posMs; drawnAt = SystemClock.elapsedRealtime(); drawnPlaying = player?.isPlaying == true
        val running = drawnPlaying
        val liked = liked(s)
        drawnLiked = liked
        for (id in ids()) {
            val views = withContext(Dispatchers.Default) { runCatching { build(id, s, art, running, liked) }.getOrNull() } ?: continue
            runCatching { manager.updateAppWidget(id, views) }
        }
    }

    /** Only the progress bar, while playing with the screen on. */
    private fun tick() {
        val s = player?.let { read(it) } ?: return
        if (s.durMs <= 0) return
        for (id in ids()) {
            val v = RemoteViews(app.packageName, layout(size(id).first))
            v.setProgressBar(R.id.w_progress, 1000, permille(s), false)
            runCatching { manager.partiallyUpdateAppWidget(id, v) }
        }
    }

    private fun permille(s: WidgetState) = if (s.durMs > 0) (s.posMs * 1000 / s.durMs).toInt().coerceIn(0, 1000) else 0

    private fun layout(s: WidgetSize) = when (s) {
        WidgetSize.MINI, WidgetSize.COMPACT -> R.layout.widget_compact
        WidgetSize.SQUARE -> R.layout.widget_square
        WidgetSize.WIDE -> R.layout.widget_wide
        WidgetSize.LARGE -> R.layout.widget_large
    }

    /** A widget's layout and its size in dp: launchers give both orientations' sizes as a range. */
    private fun size(id: Int): Triple<WidgetSize, Int, Int> {
        val o = manager.getAppWidgetOptions(id)
        val land = app.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
        val w = o.getInt(if (land) AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH else AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH).takeIf { it > 0 } ?: 300
        val h = o.getInt(if (land) AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT else AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT).takeIf { it > 0 } ?: 140
        return Triple(widgetSize(w, h), w, h)
    }

    private fun build(id: Int, s: WidgetState, art: WidgetArt?, running: Boolean, liked: Boolean): RemoteViews {
        val (size, w, h) = size(id)
        val accent = art?.accent ?: accent()
        val v = RemoteViews(app.packageName, layout(size))

        // The card: drawn no bigger than it needs to be (it's a blur), with its corners at the right size on screen.
        val k = minOf(1.5f, 480f / w, 480f / h)
        v.setImageViewBitmap(R.id.w_bg, WidgetArt.card(art, (w * k).toInt().coerceAtLeast(1), (h * k).toInt().coerceAtLeast(1), 24 * k, accent))
        if (art != null) {
            val px = if (size == WidgetSize.LARGE || size == WidgetSize.WIDE) 384 else 192
            v.setImageViewBitmap(R.id.w_art, WidgetArt.rounded(art.cover, px, px * 0.09f))
        } else v.setImageViewResource(R.id.w_art, R.drawable.widget_no_art)

        v.setTextViewText(R.id.w_title, if (s.empty) app.getString(R.string.widget_empty) else s.title)
        v.setTextViewText(R.id.w_artist, if (s.empty) app.getString(R.string.widget_empty_hint) else s.artist)
        v.setViewVisibility(R.id.w_artist, if (!s.empty && s.artist.isEmpty()) View.GONE else View.VISIBLE)

        // Two cells wide: only the artwork and play fit.
        if (size == WidgetSize.MINI) { v.setViewVisibility(R.id.w_title, View.GONE); v.setViewVisibility(R.id.w_artist, View.GONE) }
        else v.setViewVisibility(R.id.w_title, View.VISIBLE)

        v.setProgressBar(R.id.w_progress, 1000, permille(s), false)
        v.setChronometer(R.id.w_elapsed, SystemClock.elapsedRealtime() - s.posMs, null, running)
        v.setTextViewText(R.id.w_total, widgetTime(s.durMs))
        // The 4×2 widget has room for the times from a little taller than its smallest.
        v.setViewVisibility(R.id.w_times, if (size == WidgetSize.WIDE && h < 160) View.GONE else if (s.empty) View.INVISIBLE else View.VISIBLE)

        v.setImageViewResource(R.id.w_play, if (s.playing) R.drawable.widget_pause else R.drawable.widget_play)
        v.setContentDescription(R.id.w_play, app.getString(if (s.playing) R.string.widget_pause else R.string.widget_play))
        v.setInt(R.id.w_play_bg, "setColorFilter", accent)
        v.setInt(R.id.w_play, "setColorFilter", WidgetArt.on(accent))
        v.setInt(R.id.w_shuffle, "setColorFilter", if (s.shuffle) accent else IDLE)
        v.setImageViewResource(R.id.w_repeat, if (s.repeat == Player.REPEAT_MODE_ONE) R.drawable.widget_repeat_one else R.drawable.widget_repeat)
        v.setInt(R.id.w_repeat, "setColorFilter", if (s.repeat != Player.REPEAT_MODE_OFF) accent else IDLE)
        v.setContentDescription(R.id.w_shuffle, app.getString(if (s.shuffle) R.string.widget_shuffle_on else R.string.widget_shuffle_off))
        v.setContentDescription(R.id.w_repeat, app.getString(when (s.repeat) {
            Player.REPEAT_MODE_ONE -> R.string.widget_repeat_one; Player.REPEAT_MODE_ALL -> R.string.widget_repeat_all; else -> R.string.widget_repeat_off }))
        // The heart, and shuffle and repeat, wherever they fit beside the other controls.
        val like = !s.empty && !app.prefs.guest && when (size) {
            WidgetSize.MINI -> false; WidgetSize.COMPACT -> w >= 320; else -> true }
        v.setViewVisibility(R.id.w_like, if (like) View.VISIBLE else View.GONE)
        v.setViewVisibility(R.id.w_like_gap, if (like) View.VISIBLE else View.GONE)
        v.setImageViewResource(R.id.w_like, if (liked) R.drawable.widget_liked else R.drawable.widget_like)
        v.setInt(R.id.w_like, "setColorFilter", if (liked) accent else IDLE)
        v.setContentDescription(R.id.w_like, app.getString(if (liked) R.string.widget_unlike else R.string.widget_like))
        val modes = when (size) {
            WidgetSize.MINI -> false; WidgetSize.COMPACT -> w >= 400; WidgetSize.SQUARE -> w >= 210; else -> true }
        v.setViewVisibility(R.id.w_shuffle, if (modes) View.VISIBLE else View.GONE)
        v.setViewVisibility(R.id.w_repeat, if (modes) View.VISIBLE else View.GONE)
        val skips = if (size == WidgetSize.MINI) View.GONE else View.VISIBLE
        v.setViewVisibility(R.id.w_prev, skips)
        v.setViewVisibility(R.id.w_next, skips)

        val open = open(!s.empty)
        v.setOnClickPendingIntent(android.R.id.background, open)
        for ((view, what) in listOf(R.id.w_play to TOGGLE, R.id.w_next to NEXT, R.id.w_prev to PREV, R.id.w_shuffle to SHUFFLE, R.id.w_repeat to REPEAT, R.id.w_like to LIKE))
            v.setOnClickPendingIntent(view, if (s.empty) open else command(what))
        return v
    }

    private const val IDLE = 0xB3FFFFFF.toInt()

    private fun open(player: Boolean): PendingIntent = PendingIntent.getActivity(app, if (player) 11 else 10,
        Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(MainActivity.OPEN_PLAYER, player), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun command(what: String): PendingIntent = PendingIntent.getBroadcast(app, 0,
        Intent(app, WidgetCommands::class.java).setAction(what).addFlags(Intent.FLAG_RECEIVER_FOREGROUND),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
}
