package com.xo.axdio.playback

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSourceBitmapLoader
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import androidx.media3.exoplayer.source.ShuffleOrder
import androidx.media3.session.CacheBitmapLoader
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaSession
import androidx.media3.session.CommandButton
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.SettableFuture
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import com.xo.axdio.AxdioApp
import com.xo.axdio.MainActivity
import com.xo.axdio.R
import com.xo.axdio.data.Api
import com.xo.axdio.data.Prefs
import com.xo.axdio.data.Quality
import com.xo.axdio.data.Track
import com.xo.axdio.party.Party
import com.xo.axdio.party.PartyPlayer
import java.util.concurrent.Executors
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/** A song as a playable item. The stream URL is filled in by the service (see [resolve]). */
fun Track.toMediaItem(api: Api): MediaItem = MediaItem.Builder()
    .setMediaId(rel)
    .setMediaMetadata(
        MediaMetadata.Builder()
            .setTitle(title)
            .setArtist(displayArtist)
            .setAlbumTitle(album)
            .setAlbumArtist(artist)
            .setTrackNumber(trackNo.takeIf { it > 0 })
            .setArtworkUri(Uri.parse(api.coverUrl(rel, 384)))   // the notification and lock screen: no need for the full art
            .setIsPlayable(true)
            .setIsBrowsable(false)
            .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
            .build()
    )
    .build()

/** Lossless on Wi-Fi and the chosen data-saver quality on metered connections (both set in Settings). */
fun currentQuality(context: Context, prefs: Prefs): Quality {
    val cm = context.getSystemService(ConnectivityManager::class.java)
    return if (cm?.isActiveNetworkMetered == true) prefs.qualityCell else prefs.qualityWifi
}

/**
 * Plays music in the background with a media notification, lock-screen and Bluetooth controls.
 * Streams go through a 1 GB on-disk cache, so replays and seeking back don't download again.
 */
@OptIn(UnstableApi::class)
class PlaybackService : MediaLibraryService() {
    private var session: MediaLibrarySession? = null
    private lateinit var player: ExoPlayer
    private val app get() = AxdioApp.instance

    override fun onCreate() {
        super.onCreate()
        instance = this
        val upstream = app.downloads.http
        val dataSource = app.downloads.playbackDataSource()

        // Settings → Sound: the equalizer, boost and normalization run inside the player (see Sound.kt).
        val fx = SoundProcessor(app.sound)
        val renderers = object : DefaultRenderersFactory(this) {
            override fun buildAudioSink(context: Context, enableFloatOutput: Boolean, enableAudioTrackPlaybackParams: Boolean): AudioSink =
                DefaultAudioSink.Builder(context).setAudioProcessors(arrayOf(fx))
                    .setEnableFloatOutput(enableFloatOutput).setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams).build()
        }
        player = ExoPlayer.Builder(this, renderers)
            // A dropped connection is tried again six times (over about 15 s) before the song counts as failed; the
            // music read ahead plays on meanwhile, so a short drop isn't heard at all. A song that isn't there: at once.
            .setMediaSourceFactory(DefaultMediaSourceFactory(dataSource).setLoadErrorHandlingPolicy(object : DefaultLoadErrorHandlingPolicy(6) {
                override fun getRetryDelayMsFor(info: LoadErrorHandlingPolicy.LoadErrorInfo): Long =
                    if (Recover.kind(0, Recover.httpStatus(info.exception)) == Recover.Kind.RETRY) super.getRetryDelayMsFor(info) else C.TIME_UNSET
            }))
            // Start once a second of audio is in (instead of 2.5 s; 2 s instead of 5 after running dry), still reading
            // up to 50 s ahead.
            .setLoadControl(DefaultLoadControl.Builder().setBufferDurationsMs(
                DefaultLoadControl.DEFAULT_MIN_BUFFER_MS, DefaultLoadControl.DEFAULT_MAX_BUFFER_MS, 1_000, 2_000).build())
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
        // The next song's first seconds are read while this one plays, so it starts at once (and gaplessly).
        player.preloadConfiguration = ExoPlayer.PreloadConfiguration(10_000_000L)
        player.addListener(object : Player.Listener {
            override fun onEvents(p: Player, events: Player.Events) {
                if (events.containsAny(Player.EVENT_TIMELINE_CHANGED, Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_IS_PLAYING_CHANGED,
                        Player.EVENT_SHUFFLE_MODE_ENABLED_CHANGED, Player.EVENT_REPEAT_MODE_CHANGED)) saveQueue()
                // Shuffle turned on, or a new list started while it's on: the smarter order, the song playing first.
                val newList = events.contains(Player.EVENT_TIMELINE_CHANGED) && freshList && p.mediaItemCount > 0
                if (newList) freshList = false
                if (newList || (events.contains(Player.EVENT_SHUFFLE_MODE_ENABLED_CHANGED) && p.shuffleModeEnabled)) applyShuffle()
                if (newList) maybeTopUpRadio()
            }
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                val now = android.os.SystemClock.elapsedRealtime()
                if (isPlaying) playingSince = now else if (playingSince > 0) { listenedMs += now - playingSince; playingSince = 0 }
                if (!isPlaying) podSave()
                main.removeCallbacks(playedFine); if (isPlaying) main.postDelayed(playedFine, 10_000)
            }
            override fun onPlayerError(error: PlaybackException) = recoverFrom(error)
            override fun onPlaybackStateChanged(state: Int) {
                if (state == Player.STATE_ENDED) {
                    podSave(ended = true)
                    maybeTopUpRadio(force = true, resumeOnEnd = true)
                }
            }
            override fun onMediaItemTransition(item: MediaItem?, reason: Int) {
                podLeft(reason)
                countNext(item, reason)
                showLike()
                matchVolume()
                // The next songs up, when they're from a source: the next one saved by the server ahead of time (it then
                // starts at once, seeking included), the one after that looked up.
                val tl = player.currentTimeline
                var i = if (player.hasNextMediaItem()) player.nextMediaItemIndex else C.INDEX_UNSET
                var n = 0
                while (i != C.INDEX_UNSET && n < 2) {
                    val id = player.getMediaItemAt(i).mediaId
                    if (id.startsWith("@")) app.repo.trackFor(id)?.let { t -> if (n == 0) app.repo.sources.preload(t) else app.repo.sources.warm(listOf(t)) }
                    i = tl.getNextWindowIndex(i, Player.REPEAT_MODE_OFF, player.shuffleModeEnabled); n++
                }
                maybeTopUpRadio()
            }
        })

        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val bitmaps = CacheBitmapLoader(DataSourceBitmapLoader(MoreExecutors.listeningDecorator(Executors.newSingleThreadExecutor()), upstream))
        // A library session: Android Auto, car screens and other media browsers can look through the library too (see Browse.kt).
        // In a listening party the buttons out there are the party's (see party/PartyPlayer.kt).
        val shared = PartyPlayer(player)
        session = MediaLibrarySession.Builder(this, shared, object : MediaLibrarySession.Callback {
                // Every controller (the notification, lock screen, car, watch) may use the like button.
                override fun onConnect(s: MediaSession, c: MediaSession.ControllerInfo): MediaSession.ConnectionResult =
                    MediaSession.ConnectionResult.AcceptedResultBuilder(s)
                        .setAvailableSessionCommands(MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS.buildUpon().add(LIKE).build())
                        .setCustomLayout(likeLayout())
                        .build()
                override fun onCustomCommand(s: MediaSession, c: MediaSession.ControllerInfo, cmd: SessionCommand, args: android.os.Bundle): ListenableFuture<SessionResult> {
                    if (cmd.customAction != LIKE.customAction) return super.onCustomCommand(s, c, cmd, args)
                    player.currentMediaItem?.mediaId?.let { app.repo.toggleLike(it) }
                    showLike()
                    return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
                }
                // Android asks to resume (the play button of headphones or the car, the media controls) after the app was closed.
                override fun onPlaybackResumption(s: MediaSession, c: MediaSession.ControllerInfo): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
                    val saved = savedQueue() ?: return Futures.immediateFailedFuture(UnsupportedOperationException("Nothing to resume"))
                    return Futures.immediateFuture(saved)
                }
                // Items sent from the app (or Bluetooth / Android Auto) arrive without their URL; add it here.
                override fun onAddMediaItems(s: MediaSession, c: MediaSession.ControllerInfo, items: MutableList<MediaItem>): ListenableFuture<MutableList<MediaItem>> =
                    later { items.map { resolve(Browse.plain(it)) }.toMutableList() }
                // A song picked in the car plays its list (album, playlist, Liked…) from that song.
                override fun onSetMediaItems(s: MediaSession, c: MediaSession.ControllerInfo, items: MutableList<MediaItem>, startIndex: Int, startPositionMs: Long): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
                    freshList = true
                    resetRadio()
                    if (items.size != 1) return super.onSetMediaItems(s, c, items, startIndex, startPositionMs)
                    return later {
                        val (list, at) = Browse.expand(items, startIndex) ?: (items to startIndex)
                        MediaSession.MediaItemsWithStartPosition(list.map { resolve(it) }, if (list === items) startIndex else at,
                            if (list === items) startPositionMs else C.TIME_UNSET)
                    }
                }

                override fun onGetLibraryRoot(s: MediaLibrarySession, b: MediaSession.ControllerInfo, params: LibraryParams?): ListenableFuture<LibraryResult<MediaItem>> =
                    Futures.immediateFuture(LibraryResult.ofItem(Browse.rootItem(), params))
                override fun onGetItem(s: MediaLibrarySession, b: MediaSession.ControllerInfo, mediaId: String): ListenableFuture<LibraryResult<MediaItem>> =
                    later { Browse.item(mediaId)?.let { LibraryResult.ofItem(it, null) } ?: LibraryResult.ofError(LibraryResult.RESULT_ERROR_BAD_VALUE) }
                override fun onGetChildren(s: MediaLibrarySession, b: MediaSession.ControllerInfo, parentId: String, page: Int, pageSize: Int, params: LibraryParams?): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> =
                    later {
                        if (!app.prefs.signedIn) return@later LibraryResult.ofError(LibraryResult.RESULT_ERROR_SESSION_AUTHENTICATION_EXPIRED)
                        val all = Browse.children(parentId) ?: return@later LibraryResult.ofError(LibraryResult.RESULT_ERROR_BAD_VALUE)
                        LibraryResult.ofItemList(paged(all, page, pageSize), params)
                    }
                override fun onSearch(s: MediaLibrarySession, b: MediaSession.ControllerInfo, query: String, params: LibraryParams?): ListenableFuture<LibraryResult<Void>> =
                    later { s.notifySearchResultChanged(b, query, Browse.search(query).size, params); LibraryResult.ofVoid() }
                override fun onGetSearchResult(s: MediaLibrarySession, b: MediaSession.ControllerInfo, query: String, page: Int, pageSize: Int, params: LibraryParams?): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> =
                    later { LibraryResult.ofItemList(paged(Browse.search(query), page, pageSize), params) }
            })
            .setSessionActivity(open)
            .setBitmapLoader(bitmaps)
            .build()
        setMediaNotificationProvider(DefaultMediaNotificationProvider.Builder(this).build().apply { setSmallIcon(R.drawable.ic_stat_axdio) })
        // What was playing when the app was last closed, paused where it was (it starts with the play button).
        if (player.mediaItemCount == 0) savedQueue()?.let { q ->
            player.setMediaItems(q.mediaItems, q.startIndex, q.startPositionMs)
            player.shuffleModeEnabled = resume.getBoolean("shuffle", false)
            player.repeatMode = resume.getInt("repeat", Player.REPEAT_MODE_OFF)
        }
        main.postDelayed(keepPosition, 15_000)
        main.postDelayed(podTick, 5_000)
        main.postDelayed(countTick, 1_000)
        podRel = player.currentMediaItem?.mediaId?.takeIf { com.xo.axdio.data.Podcasts.isPod(it) }
        scope.launch { app.repo.podcasts.speed.collect { applySpeed() } }
        scope.launch { app.sound.settings.collect { matchVolume() } }   // turning it on or off applies at once
        // A like from the app, the widget or another device turns the notification's heart too.
        scope.launch { app.repo.user.collect { showLike() } }
        scope.launch { app.repo.sources.likes.collect { showLike() } }
        com.xo.axdio.widget.Widget.attach(player)   // the home screen widget
        Party.attach(player, ::resolve)
        runCatching { getSystemService(ConnectivityManager::class.java)?.registerDefaultNetworkCallback(online) }
        Connect.start(shared, ::resolve)          // the account's other devices see this phone, and can control it
    }

    // --- Podcast episodes: they play like audiobooks (their own speed, where you were kept on the server) ---
    private var podRel: String? = null      // the episode playing, and how far it got (for when it's left)
    private var podPos = 0L
    private var podDur = 0L

    /** Sends where the listener is in the episode playing (when pausing, every half minute, when it ends). */
    private fun podSave(ended: Boolean = false) {
        val rel = player.currentMediaItem?.mediaId?.takeIf { com.xo.axdio.data.Podcasts.isPod(it) } ?: return
        val dur = player.duration.takeIf { it > 0 } ?: 0L
        val pos = if (ended) dur else player.currentPosition
        if (pos < 5_000 && !ended) return
        app.repo.podcasts.save(rel, pos / 1000.0, dur / 1000.0, done = ended || (dur > 0 && dur - pos < 10_000))
    }

    /** Another item started: the episode left keeps its place (finished when it played to its end), an episode that
     *  starts on its own picks up where the listener was, and the speed follows what plays (songs always at 1x). */
    private fun podLeft(reason: Int) {
        val pods = app.repo.podcasts
        podRel?.let { rel ->
            if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO) pods.save(rel, podDur / 1000.0, podDur / 1000.0, done = true)
            else if (podPos >= 5_000) pods.save(rel, podPos / 1000.0, podDur / 1000.0, done = podDur > 0 && podDur - podPos < 10_000)
        }
        val cur = player.currentMediaItem?.mediaId
        podRel = cur?.takeIf { com.xo.axdio.data.Podcasts.isPod(it) }
        podPos = 0; podDur = 0
        if (podRel != null && reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO) pods.startMs(podRel!!).takeIf { it > 0 }?.let { player.seekTo(it) }
        applySpeed()
    }

    private fun applySpeed() {
        if (Party.active) return                          // it nudges the speed to stay with the others
        val v = if (com.xo.axdio.data.Podcasts.isPod(player.currentMediaItem?.mediaId)) app.repo.podcasts.speed.value else 1f
        if (player.playbackParameters.speed != v) player.setPlaybackSpeed(v)
    }

    private val podTick = object : Runnable {
        override fun run() {
            if (podRel != null && podRel == player.currentMediaItem?.mediaId) {
                podPos = player.currentPosition; podDur = player.duration.takeIf { it > 0 } ?: podDur
                if (player.isPlaying && ++podTicks % 6 == 0) podSave()
            }
            main.postDelayed(this, 5_000)
        }
    }
    private var podTicks = 0

    // --- Match volume between songs (Settings → Sound): loud masters come down to about -14 LUFS, as on the web ---
    private val scope = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + kotlinx.coroutines.Dispatchers.Main)
    private val asked = HashMap<String, Long>()

    private fun matchVolume() {
        if (!::player.isInitialized) return
        val sound = app.sound
        if (!sound.now.matchVol) { setLevel(1f); return }
        val cur = player.currentMediaItem?.mediaId
        setLevel(cur?.let { Sound.levelFor(sound.loudness(it)) } ?: 1f)
        // This song and the next few, measured by the server once (songs from other sources aren't).
        val want = ArrayList<String>()
        var i = player.currentMediaItemIndex
        val tl = player.currentTimeline
        while (i != C.INDEX_UNSET && want.size < 4 && !tl.isEmpty) {
            val id = player.getMediaItemAt(i).mediaId
            val t = System.currentTimeMillis()
            if (!id.startsWith("@") && sound.loudness(id) == null && t - (asked[id] ?: 0L) > 60_000) { want += id; asked[id] = t }
            i = tl.getNextWindowIndex(i, Player.REPEAT_MODE_OFF, player.shuffleModeEnabled)
        }
        if (want.isEmpty()) return
        scope.launch {
            val d = runCatching { app.api.getPath("/api/analysis?" + want.joinToString("&") { "rel=" + Uri.encode(it) }) }.getOrNull() ?: return@launch
            val a = d.optJSONObject("analysis") ?: return@launch
            want.forEach { r -> a.optJSONObject(r)?.let { o -> if (o.has("lufs") && !o.optBoolean("failed")) sound.rememberLoudness(r, o.optDouble("lufs").toFloat()) } }
            if (sound.now.matchVol) player.currentMediaItem?.mediaId?.let { setLevel(Sound.levelFor(sound.loudness(it))) }
        }
    }

    // --- The like button in the notification, on the lock screen and in the car ---
    private fun likeLayout(): List<CommandButton> {
        val rel = if (::player.isInitialized) player.currentMediaItem?.mediaId else null
        if (rel == null || app.prefs.guest || !app.prefs.signedIn) return emptyList()
        val on = app.repo.isLiked(rel)
        return listOf(CommandButton.Builder(if (on) CommandButton.ICON_HEART_FILLED else CommandButton.ICON_HEART_UNFILLED)
            .setCustomIconResId(if (on) R.drawable.widget_liked else R.drawable.widget_like)
            .setDisplayName(if (on) "Remove from Liked Songs" else "Add to Liked Songs")
            .setSessionCommand(LIKE)
            .build())
    }
    private var shownLike: Pair<String?, Boolean>? = null
    private fun showLike() {
        val s = session ?: return
        val rel = player.currentMediaItem?.mediaId
        val now = rel to (rel != null && !app.prefs.guest && app.prefs.signedIn && app.repo.isLiked(rel))
        if (now == shownLike) return
        shownLike = now
        s.setCustomLayout(likeLayout())
    }

    // The song's level (matched volume) times the alarm's fade-in (1 when no alarm is going off).
    private var level = 1f
    private fun setLevel(v: Float) { level = v; applyVolume() }
    private fun applyVolume() { if (::player.isInitialized) player.volume = level * alarmGain }

    companion object {
        private var instance: PlaybackService? = null
        private val LIKE = SessionCommand("com.xo.axdio.LIKE", android.os.Bundle.EMPTY)
        /** The alarm's gentle start (0..1), set while it fades the music in; see alarm/WakeUp.kt. */
        var alarmGain = 1f
            set(v) { field = v.coerceIn(0f, 1f); instance?.applyVolume() }
        /** A new list is about to be set on the player directly (not through the session): shuffle it the smarter way. */
        fun newList() { instance?.freshList = true; instance?.resetRadio() }
        /** Note what kind of new list is starting ("search", "album", etc.) for Autoplay continuation. */
        fun noteNewList(mode: String) { instance?.let { it.pendingRadioMode = mode } }
        /** Start an endless Song Radio from a library or external track (mixes library + external when active). */
        fun startSongRadio(track: Track) { instance?.beginSongRadio(track) }
    }

    // --- Infinite Song Radio & Autoplay (server-powered high-similarity mix of library + external music) ---
    private var radioSeed: Track? = null
    private var radioMode: String = "autoplay"
    private var pendingRadioMode: String = ""
    private var radioAlbumRels: List<String> = emptyList()
    private var radioAlbumTitles: List<String> = emptyList()
    private var radioBatch: Int = 0
    private var radioActive: Boolean = false
    private var radioGen: Int = 0
    private var radioJob: kotlinx.coroutines.Job? = null

    private fun resetRadio() {
        radioGen++
        radioJob?.cancel(); radioJob = null
        radioSeed = null
        radioMode = pendingRadioMode.ifEmpty { "autoplay" }
        pendingRadioMode = ""
        radioAlbumRels = emptyList()
        radioAlbumTitles = emptyList()
        radioBatch = 0
        radioActive = false
    }

    private fun beginSongRadio(t: Track) {
        if (!::player.isInitialized || Party.active) return
        radioGen++
        radioJob?.cancel(); radioJob = null
        radioSeed = t
        radioMode = "song"
        pendingRadioMode = ""
        radioAlbumRels = emptyList()
        radioAlbumTitles = emptyList()
        radioBatch = 0
        radioActive = true
        player.shuffleModeEnabled = false
        player.playWhenReady = true
        player.setMediaItems(listOf(resolve(t.toMediaItem(app.api))), 0, 0)
        player.prepare()
        maybeTopUpRadio(force = true)
    }

    private fun maybeTopUpRadio(force: Boolean = false, resumeOnEnd: Boolean = false) {
        if (!::player.isInitialized || Party.active || !app.downloads.online.value) return
        if (player.repeatMode != Player.REPEAT_MODE_OFF || player.mediaItemCount == 0) return
        if (!radioActive && !app.prefs.autoplay) return
        val curRel = player.currentMediaItem?.mediaId ?: return
        if (com.xo.axdio.data.Podcasts.isPod(curRel)) return
        val tl = player.currentTimeline
        var rem = 0
        var idx = if (!tl.isEmpty && player.currentMediaItemIndex in 0 until player.mediaItemCount)
            tl.getNextWindowIndex(player.currentMediaItemIndex, Player.REPEAT_MODE_OFF, player.shuffleModeEnabled)
        else C.INDEX_UNSET
        while (idx != C.INDEX_UNSET && rem < 10) {
            rem++
            idx = tl.getNextWindowIndex(idx, Player.REPEAT_MODE_OFF, player.shuffleModeEnabled)
        }
        if (!force && rem > (if (radioActive) 5 else 0)) return
        if (radioJob?.isActive == true) return
        val seed = radioSeed ?: (app.repo.trackFor(curRel) ?: return).also { s ->
            radioSeed = s
            val count = player.mediaItemCount
            if (count > 1) {
                val albums = (0 until minOf(count, 60)).map { player.getMediaItemAt(it).mediaMetadata.albumTitle?.toString().orEmpty() }.filter { it.isNotEmpty() }.toSet()
                if (albums.size == 1) {
                    radioMode = "album"
                    radioAlbumRels = (0 until minOf(count, 60)).map { player.getMediaItemAt(it).mediaId }
                    radioAlbumTitles = (0 until minOf(count, 60)).mapNotNull { player.getMediaItemAt(it).mediaMetadata.title?.toString()?.takeIf { x -> x.isNotEmpty() } }
                }
            }
        }
        val n = player.mediaItemCount
        val from = (n - 200).coerceAtLeast(0)
        val exclude = (from until n).map { player.getMediaItemAt(it).mediaId }
        val titleFrom = (n - 40).coerceAtLeast(0)
        val excludeTitles = (titleFrom until n).mapNotNull { player.getMediaItemAt(it).mediaMetadata.title?.toString()?.takeIf { x -> x.isNotEmpty() } }
        val gen = radioGen
        val batch = radioBatch++
        radioJob = scope.launch {
            val more = app.repo.sources.similarQueue(
                seed = seed, mode = radioMode, exclude = exclude, excludeTitles = excludeTitles,
                albumRels = radioAlbumRels, albumTitles = radioAlbumTitles, offset = batch, count = 20,
            )
            if (gen != radioGen || more.isEmpty()) return@launch
            val before = player.mediaItemCount
            val existing = HashSet<String>().apply {
                for (k in (before - 20).coerceAtLeast(0) until before) add(player.getMediaItemAt(k).mediaId)
            }
            val add = more.filter { it.rel !in existing }
            if (add.isEmpty()) return@launch
            player.addMediaItems(add.map { resolve(it.toMediaItem(app.api)) })
            radioActive = true
            add.firstOrNull { it.isExt }?.let { app.repo.sources.preload(it) }
            add.filter { it.isExt }.drop(1).take(2).takeIf { it.isNotEmpty() }?.let { app.repo.sources.warm(it) }
            if (resumeOnEnd || player.playbackState == Player.STATE_ENDED) {
                player.seekTo(before, 0)
                player.prepare()
                player.play()
            }
        }
    }

    // --- Smarter shuffle (see SmartShuffle.kt) ---
    private var freshList = false

    private fun applyShuffle() {
        if (Party.active) return
        if (!player.shuffleModeEnabled) return
        val n = player.mediaItemCount
        if (n < 2) return
        val u = app.repo.user.value
        val plays = HashMap<String, Int>(u.history.size * 2).apply { u.history.forEach { put(it.rel, it.count) } }
        val songs = (0 until n).map { i ->
            val m = player.getMediaItemAt(i); val md = m.mediaMetadata
            val artist = md.albumArtist?.toString().orEmpty().ifEmpty { md.artist?.toString().orEmpty() }
            val album = md.albumTitle?.toString().orEmpty()
            SmartShuffle.Song(artist, if (album.isEmpty()) "" else "$artist\u0000$album",
                SmartShuffle.skipRate(u.skips[m.mediaId] ?: 0, plays[m.mediaId] ?: 0))
        }
        val order = SmartShuffle.order(songs, player.currentMediaItemIndex, app.prefs.smartShuffle)
        player.setShuffleOrder(ShuffleOrder.DefaultShuffleOrder(order, System.nanoTime()))
    }

    // --- Plays and skips ---
    // A song counts as played (History, Rewind, charts) after 30 seconds of listening, or half of a shorter song, like
    // the web player. Moving on to the next song before that (after at least a second) counts as a skip, which
    // smarter shuffle uses; podcast episodes and External songs are never counted as skips.
    private var countItem: String? = null
    private var countIndex = -1
    private var counted = false
    private var listenedMs = 0L
    private var playingSince = 0L

    private fun listened(): Long = listenedMs + if (playingSince > 0) android.os.SystemClock.elapsedRealtime() - playingSince else 0

    private val countTick = object : Runnable {
        override fun run() {
            val rel = countItem
            if (rel != null && !counted) {
                val dur = player.duration
                if (listened() >= if (dur > 0) minOf(30_000L, dur / 2) else 30_000L) { counted = true; app.repo.recordPlay(rel) }
            }
            main.postDelayed(this, 1_000)
        }
    }

    private fun countNext(item: MediaItem?, reason: Int) {
        val prev = countItem; val prevIndex = countIndex
        if (prev != null && !counted && !Party.active && reason == Player.MEDIA_ITEM_TRANSITION_REASON_SEEK && listened() >= 1_000
            && !com.xo.axdio.data.Podcasts.isPod(prev) && prevIndex in 0 until player.mediaItemCount
            && player.currentTimeline.getNextWindowIndex(prevIndex, Player.REPEAT_MODE_ALL, player.shuffleModeEnabled) == player.currentMediaItemIndex
            && player.getMediaItemAt(prevIndex).mediaId == prev) app.repo.recordSkip(prev)
        countItem = item?.mediaId; countIndex = player.currentMediaItemIndex; counted = false; listenedMs = 0
        playingSince = if (player.isPlaying) android.os.SystemClock.elapsedRealtime() else 0
    }

    // --- When a song can't be played (see Recover.kt) ---
    private val recover = Recover()
    private var retry: Runnable? = null
    private val playedFine = Runnable { if (player.isPlaying) recover.fine() }
    private val online = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: android.net.Network) { main.post { if (retry != null) retryNow() } }
    }

    private fun recoverFrom(e: PlaybackException) {
        retry?.let(main::removeCallbacks); retry = null
        // In a party it follows the party by itself; paused, it's up to whoever holds the phone.
        if (Party.active || !player.playWhenReady || player.mediaItemCount == 0) return
        when (val d = recover.decide(e.errorCode, Recover.httpStatus(e), player.hasNextMediaItem(), android.os.SystemClock.elapsedRealtime())) {
            is Recover.Do.Retry -> Runnable { retryNow() }.let { retry = it; main.postDelayed(it, d.inMs) }
            Recover.Do.Skip -> {
                app.repo.toast("Couldn't play ${player.currentMediaItem?.mediaMetadata?.title ?: "a song"}, so on to the next")
                player.seekToNextMediaItem(); player.prepare()
            }
            Recover.Do.Stop -> player.pause()            // given up: says what went wrong, and play tries again
        }
    }

    private fun retryNow() {
        retry?.let(main::removeCallbacks); retry = null
        // Pressed play (or another song) meanwhile, or paused: nothing to do.
        if (Party.active || !player.playWhenReady || player.playbackState != Player.STATE_IDLE || player.playerError == null) return
        player.prepare()                                  // from where it stopped
    }

    // --- The queue, kept for next time ---
    private val resume by lazy { getSharedPreferences("resume", MODE_PRIVATE) }
    private val main = android.os.Handler(android.os.Looper.getMainLooper())
    private val keepPosition = object : Runnable {
        override fun run() {
            if (player.isPlaying && !Party.active) resume.edit().putLong("pos", player.currentPosition).putInt("index", player.currentMediaItemIndex).apply()
            main.postDelayed(this, 15_000)
        }
    }

    private fun saveQueue() {
        if (Party.active) return                          // the party's songs aren't this phone's queue
        val n = player.mediaItemCount
        if (n == 0) { resume.edit().clear().apply(); return }
        // Up to 500 songs around the one playing.
        val from = (player.currentMediaItemIndex - 100).coerceAtLeast(0)
        val to = minOf(n, from + 500)
        val items = org.json.JSONArray()
        for (i in from until to) {
            val m = player.getMediaItemAt(i); val md = m.mediaMetadata
            items.put(org.json.JSONObject().put("r", m.mediaId).put("t", md.title?.toString().orEmpty()).put("a", md.artist?.toString().orEmpty())
                .put("l", md.albumTitle?.toString().orEmpty()).put("aa", md.albumArtist?.toString().orEmpty()).put("n", md.trackNumber ?: 0))
        }
        resume.edit().putString("items", items.toString()).putInt("index", player.currentMediaItemIndex - from)
            .putLong("pos", player.currentPosition.coerceAtLeast(0)).putBoolean("shuffle", player.shuffleModeEnabled).putInt("repeat", player.repeatMode).apply()
    }

    private fun savedQueue(): MediaSession.MediaItemsWithStartPosition? {
        val arr = runCatching { org.json.JSONArray(resume.getString("items", null) ?: return null) }.getOrNull() ?: return null
        val items = (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            val rel = o.optString("r").ifEmpty { return@mapNotNull null }
            resolve(MediaItem.Builder().setMediaId(rel).setMediaMetadata(MediaMetadata.Builder()
                .setTitle(o.optString("t")).setArtist(o.optString("a")).setAlbumTitle(o.optString("l")).setAlbumArtist(o.optString("aa"))
                .setTrackNumber(o.optInt("n").takeIf { it > 0 }).setArtworkUri(Uri.parse(app.api.coverUrl(rel, 384)))
                .setIsPlayable(true).setIsBrowsable(false).setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC).build()).build())
        }
        if (items.isEmpty()) return null
        val idx = resume.getInt("index", 0).coerceIn(0, items.size - 1)
        return MediaSession.MediaItemsWithStartPosition(items, idx, resume.getLong("pos", 0L))
    }

    // A downloaded song plays from the phone; anything else streams (through the playback cache).
    private fun resolve(item: MediaItem): MediaItem {
        // A podcast episode: from the phone when it's downloaded, else its audio passed through by the server.
        if (com.xo.axdio.data.Podcasts.isPod(item.mediaId)) app.downloads.offlineSource(item.mediaId)?.let { (uri, key) -> return item.buildUpon().setUri(uri).setCustomCacheKey(key).build() }
        if (com.xo.axdio.data.Podcasts.isPod(item.mediaId))
            return item.buildUpon().setUri(app.api.url(com.xo.axdio.data.Podcasts.streamPath(item.mediaId))).setCustomCacheKey("pod|${item.mediaId}").build()
        app.downloads.offlineSource(item.mediaId)?.let { (uri, key) -> return item.buildUpon().setUri(uri).setCustomCacheKey(key).build() }
        val q = currentQuality(this, app.prefs)
        return item.buildUpon().setUri(app.api.streamUrl(item.mediaId, q)).setCustomCacheKey("${q.key}|${item.mediaId}").build()
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? = session

    /** Answers once the library and likes kept on the phone are read (the car may wake the app up from cold). */
    private fun <T> later(work: () -> T): ListenableFuture<T> {
        val f = SettableFuture.create<T>()
        scope.launch {
            app.repo.awaitUser()
            try { f.set(work()) } catch (e: Exception) { f.setException(e) }
        }
        return f
    }

    private fun paged(all: List<MediaItem>, page: Int, size: Int): List<MediaItem> {
        if (size <= 0 || size == Int.MAX_VALUE) return all
        val from = page.toLong() * size
        return if (from >= all.size) emptyList() else all.subList(from.toInt(), minOf(all.size, (from + size).toInt()))
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        // Swiping the app away keeps the music going; if nothing is playing, stop the service too.
        val p = session?.player
        if (p != null && p.mediaItemCount > 0) saveQueue()
        if (p == null || !p.playWhenReady || p.mediaItemCount == 0 || p.playbackState == Player.STATE_ENDED) stopSelf()
    }

    override fun onDestroy() {
        instance = null
        Party.detach()
        Connect.stop()
        scope.cancel()
        com.xo.axdio.widget.Widget.detach()
        main.removeCallbacks(keepPosition)
        main.removeCallbacks(podTick)
        main.removeCallbacks(countTick)
        main.removeCallbacks(playedFine); retry?.let(main::removeCallbacks)
        runCatching { getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(online) }
        podSave()
        if (player.mediaItemCount > 0) saveQueue()
        session?.run { player.release(); release() }
        session = null
        super.onDestroy()
    }
}
