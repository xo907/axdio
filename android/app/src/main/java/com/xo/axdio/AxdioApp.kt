package com.xo.axdio

import android.app.Application
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.disk.DiskCache
import coil3.disk.directory
import coil3.memory.MemoryCache
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.crossfade
import com.xo.axdio.data.Api
import com.xo.axdio.data.Prefs
import com.xo.axdio.data.Repository
import com.xo.axdio.playback.Downloads

class AxdioApp : Application(), SingletonImageLoader.Factory {
    lateinit var prefs: Prefs; private set
    lateinit var api: Api; private set
    lateinit var repo: Repository; private set
    lateinit var downloads: Downloads; private set
    lateinit var chat: com.xo.axdio.chat.ChatStore; private set
    lateinit var updater: com.xo.axdio.update.Updater; private set
    lateinit var sound: com.xo.axdio.playback.Sound; private set

    override fun onCreate() {
        super.onCreate()
        instance = this
        prefs = Prefs(this)
        sound = com.xo.axdio.playback.Sound(this)
        api = Api(prefs)
        repo = Repository(this, prefs, api)
        downloads = Downloads(this, api, prefs)
        repo.podcasts.downloader = { downloads.download(it) }
        repo.podcasts.remover = { downloads.remove(it) }
        repo.podcasts.keepOnly(downloads.states.value.keys)   // episodes removed from the Downloads page since last time
        chat = com.xo.axdio.chat.ChatStore(this, prefs, api)
        updater = com.xo.axdio.update.Updater(this, api)
        repo.onSignOut = {
            com.xo.axdio.party.Party.signOut()
            // downloads, and what was playing, belong to the server they came from
            downloads.removeAll()
            chat.signOut()                           // this phone's message keys for the account, too
            getSharedPreferences("resume", MODE_PRIVATE).edit().clear().apply()
            com.xo.axdio.widget.Widget.clear()
            com.xo.axdio.share.ShareShortcuts.clear(this)   // recent chats in the share sheet
        }
        repo.start()
        // Files shared from other apps are copied here while they're being sent; a fresh start has nothing sending.
        runCatching { cacheDir.resolve("share").deleteRecursively() }
        com.xo.axdio.share.ShareShortcuts.watch(this, kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + kotlinx.coroutines.Dispatchers.Default))
        com.xo.axdio.widget.Widget.watchLikes()
    }

    // Cover art goes through the same HTTP client as everything else, so it carries the account token.
    override fun newImageLoader(context: PlatformContext): ImageLoader = ImageLoader.Builder(context)
        .components { add(OkHttpNetworkFetcherFactory(callFactory = { api.http })) }
        .memoryCache { MemoryCache.Builder().maxSizePercent(context, 0.2).build() }
        .diskCache { DiskCache.Builder().directory(cacheDir.resolve("covers")).maxSizeBytes(150L * 1024 * 1024).build() }
        .crossfade(true)
        .build()

    companion object {
        lateinit var instance: AxdioApp; private set
    }
}
