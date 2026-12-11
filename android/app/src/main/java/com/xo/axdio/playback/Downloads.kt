package com.xo.axdio.playback

import android.app.Notification
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.NoOpCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadManager
import androidx.media3.exoplayer.offline.DownloadNotificationHelper
import androidx.media3.exoplayer.offline.DownloadRequest
import androidx.media3.exoplayer.offline.DownloadService
import androidx.media3.exoplayer.scheduler.Requirements
import androidx.media3.exoplayer.scheduler.Scheduler
import coil3.SingletonImageLoader
import coil3.request.ImageRequest
import com.xo.axdio.AxdioApp
import com.xo.axdio.MainActivity
import com.xo.axdio.R
import com.xo.axdio.data.Api
import com.xo.axdio.data.Prefs
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.io.File
import java.util.concurrent.Executors

/** Where a song stands with downloads: not downloaded, waiting, downloading (0–100), done or failed. */
sealed interface DlState {
    data object Queued : DlState
    data class Running(val percent: Int) : DlState
    data object Done : DlState
    data object Failed : DlState
}

/**
 * Songs saved on the phone for offline listening. They live in their own store (files/downloads),
 * apart from the playback cache, so nothing evicts them; each is keyed "dl|<song path>" and played
 * straight from there (see [PlaybackService]).
 */
@OptIn(UnstableApi::class)
class Downloads(private val context: Context, private val api: Api, private val prefs: Prefs) {
    private val db = StandaloneDatabaseProvider(context)

    /** Songs you've played, for faster replays and seeking. Evicted oldest-first past 1 GB. */
    val streamCache = SimpleCache(File(context.cacheDir, "audio"), LeastRecentlyUsedCacheEvictor(1024L * 1024 * 1024), db)
    /** Downloaded songs. Never evicted; removed only when you remove them. */
    val downloadCache = SimpleCache(File(context.filesDir, "downloads"), NoOpCacheEvictor(), db)

    val http: DataSource.Factory = OkHttpDataSource.Factory(api.http)

    val manager = DownloadManager(context, db, downloadCache, http, Executors.newFixedThreadPool(2)).apply {
        maxParallelDownloads = 2
        requirements = requirementsFor(prefs.downloadWifiOnly)
    }

    private val _states = MutableStateFlow<Map<String, DlState>>(emptyMap())
    val states: StateFlow<Map<String, DlState>> = _states.asStateFlow()
    private val _online = MutableStateFlow(true)
    val online: StateFlow<Boolean> = _online.asStateFlow()

    private val main = Handler(Looper.getMainLooper())
    private val poll = object : Runnable {
        override fun run() {
            if (publishActive()) main.postDelayed(this, 700)
        }
    }

    init {
        // What's already downloaded, from the download index.
        val m = HashMap<String, DlState>()
        runCatching {
            manager.downloadIndex.getDownloads().use { c -> while (c.moveToNext()) stateOf(c.download)?.let { m[c.download.request.id] = it } }
        }
        _states.value = m
        manager.addListener(object : DownloadManager.Listener {
            override fun onDownloadChanged(dm: DownloadManager, d: Download, e: Exception?) {
                set(d.request.id, stateOf(d))
                if (d.state == Download.STATE_COMPLETED) prefetchCover(d.request.id)
                main.removeCallbacks(poll); main.post(poll)
            }
            override fun onDownloadRemoved(dm: DownloadManager, d: Download) = set(d.request.id, null)
        })
        watchNetwork()
    }

    private fun stateOf(d: Download): DlState? = when (d.state) {
        Download.STATE_COMPLETED -> DlState.Done
        Download.STATE_DOWNLOADING -> DlState.Running(d.percentDownloaded.toInt().coerceIn(0, 100))
        Download.STATE_QUEUED, Download.STATE_RESTARTING, Download.STATE_STOPPED -> DlState.Queued
        Download.STATE_FAILED -> DlState.Failed
        else -> null   // being removed
    }

    private fun set(rel: String, s: DlState?) {
        val m = _states.value.toMutableMap()
        if (s == null) m.remove(rel) else m[rel] = s
        _states.value = m
    }

    /** Refreshes progress of running downloads; true while any are running. */
    private fun publishActive(): Boolean {
        val active = manager.currentDownloads
        if (active.isEmpty()) return false
        val m = _states.value.toMutableMap()
        active.forEach { d -> stateOf(d)?.let { m[d.request.id] = it } }
        _states.value = m
        return active.any { it.state == Download.STATE_DOWNLOADING || it.state == Download.STATE_QUEUED }
    }

    fun onWifi(): Boolean = context.getSystemService(ConnectivityManager::class.java)?.isActiveNetworkMetered == false

    fun isDownloaded(rel: String) = _states.value[rel] == DlState.Done

    /** The stored copy of a downloaded song: (url it was fetched from, cache key), or null. */
    fun offlineSource(rel: String): Pair<Uri, String>? {
        if (!isDownloaded(rel)) return null
        val d = runCatching { manager.downloadIndex.getDownload(rel) }.getOrNull() ?: return null
        return d.request.uri to (d.request.customCacheKey ?: return null)
    }

    fun download(rels: List<String>) {
        // Library songs, and podcast episodes (as the server passes them through; see Podcasts.download for their details).
        rels.filter { (!it.startsWith("@") || com.xo.axdio.data.Podcasts.isPod(it)) && (_states.value[it] == null || _states.value[it] == DlState.Failed) }.forEach { rel ->
            val url = if (com.xo.axdio.data.Podcasts.isPod(rel)) api.url(com.xo.axdio.data.Podcasts.streamPath(rel)) else api.streamUrl(rel, prefs.qualityDownload)
            val req = DownloadRequest.Builder(rel, Uri.parse(url))
                .setCustomCacheKey("dl|$rel")
                .build()
            set(rel, DlState.Queued)
            DownloadService.sendAddDownload(context, AxdioDownloadService::class.java, req, false)
        }
    }

    fun remove(rels: List<String>) {
        rels.filter { _states.value.containsKey(it) }.forEach { DownloadService.sendRemoveDownload(context, AxdioDownloadService::class.java, it, false) }
    }

    fun removeAll() = DownloadService.sendRemoveAllDownloads(context, AxdioDownloadService::class.java, false)

    fun setWifiOnly(on: Boolean) {
        prefs.downloadWifiOnly = on
        DownloadService.sendSetRequirements(context, AxdioDownloadService::class.java, requirementsFor(on), false)
    }

    fun bytesUsed(): Long = runCatching { downloadCache.cacheSpace }.getOrDefault(0L)

    /** Plays from the download store first, then the playback cache, then the network. Never writes into downloads. */
    fun playbackDataSource(): DataSource.Factory {
        val streaming = CacheDataSource.Factory().setCache(streamCache).setUpstreamDataSourceFactory(http).setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
        return CacheDataSource.Factory().setCache(downloadCache).setUpstreamDataSourceFactory(streaming).setCacheWriteDataSinkFactory(null)
    }

    // The cover goes into the image cache so downloaded songs keep their artwork offline.
    private fun prefetchCover(rel: String) {
        // The sizes the screens ask for (rows, cards, Now Playing), so all of them are there offline.
        for (size in listOf(192, 384, null)) SingletonImageLoader.get(context).enqueue(ImageRequest.Builder(context).data(api.coverUrl(rel, size)).build())
    }

    private fun watchNetwork() {
        val cm = context.getSystemService(ConnectivityManager::class.java) ?: return
        fun check() {
            val caps = cm.activeNetwork?.let { cm.getNetworkCapabilities(it) }
            _online.value = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
        }
        check()
        // Use what each callback is given: looking the active network up again inside a callback can still give the
        // old answer (it made the app think it was offline on a working connection).
        cm.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) { _online.value = true }
            override fun onLost(network: Network) { _online.value = false }
            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                _online.value = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            }
        })
    }

    companion object {
        fun requirementsFor(wifiOnly: Boolean) = Requirements(if (wifiOnly) Requirements.NETWORK_UNMETERED else Requirements.NETWORK)
    }
}

/** Runs downloads in the background with a progress notification. */
@OptIn(UnstableApi::class)
class AxdioDownloadService : DownloadService(
    2001, DEFAULT_FOREGROUND_NOTIFICATION_UPDATE_INTERVAL, CHANNEL, R.string.downloads_channel, R.string.downloads_channel_desc,
) {
    private val helper by lazy { DownloadNotificationHelper(this, CHANNEL) }

    override fun getDownloadManager(): DownloadManager = AxdioApp.instance.downloads.manager

    override fun getScheduler(): Scheduler? = null

    override fun getForegroundNotification(downloads: MutableList<Download>, notMetRequirements: Int): Notification {
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val left = downloads.filter { it.state != Download.STATE_COMPLETED }
        val eps = left.count { com.xo.axdio.data.Podcasts.isPod(it.request.id) }
        val what = when {
            eps == 0 -> if (left.size == 1) "1 song" else "${left.size} songs"
            eps == left.size -> if (eps == 1) "1 episode" else "$eps episodes"
            else -> "${left.size}"
        }
        val msg = when {
            notMetRequirements and Requirements.NETWORK_UNMETERED != 0 -> "Waiting for Wi-Fi"
            notMetRequirements != 0 -> "Waiting for a connection"
            else -> "Downloading $what"
        }
        return helper.buildProgressNotification(this, R.drawable.ic_stat_axdio, open, msg, downloads, notMetRequirements)
    }

    companion object { const val CHANNEL = "downloads" }
}
