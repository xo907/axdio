package com.xo.axdio.ui.screens

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.exclude
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.union
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.xo.axdio.AxdioApp
import com.xo.axdio.chat.E2State
import com.xo.axdio.chat.Json
import com.xo.axdio.chat.long
import com.xo.axdio.chat.str
import com.xo.axdio.party.Party
import com.xo.axdio.party.PartyEvent
import com.xo.axdio.ui.AppState
import com.xo.axdio.ui.LocalApp
import com.xo.axdio.ui.components.shareLink
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

/**
 * The party planet: the web player's own (web/planet.html on the server), drawn by the phone's WebView over the whole
 * screen. The sound stays the app's; the page is told what's heard, so everything on the planet moves to it. Party chat
 * is decrypted here: the page gets the words, never the keys.
 */
@Composable
fun PlanetScreen() {
    val app = LocalApp.current
    val ctx = LocalContext.current
    var web by remember { mutableStateOf<WebView?>(null) }
    var ready by remember { mutableStateOf(false) }
    val close = { app.planetOpen = false }
    BackHandler { val w = web; if (ready && w != null) w.evaluateJavascript("window.AxNative&&AxNative.back()", null) else close() }

    // The status and navigation bars (and a camera hole) lie over the page: it keeps its buttons clear of them. With the
    // keyboard open the page ends above it, and so above the navigation bar.
    val bars = WindowInsets.systemBars.union(WindowInsets.displayCutout).exclude(WindowInsets.ime)
    val density = LocalDensity.current; val dir = LocalLayoutDirection.current
    val edges = listOf(bars.getTop(density), bars.getRight(density, dir), bars.getBottom(density), bars.getLeft(density, dir)).joinToString(",") { Math.round(it / density.density).toString() }
    pageInsets = edges
    LaunchedEffect(web, ready, edges) { if (ready) web?.evaluateJavascript("window.AxNative&&AxNative.insets&&AxNative.insets($edges)", null) }

    LaunchedEffect(web) {
        val w = web ?: return@LaunchedEffect
        tellPage(w, androidx.compose.runtime.snapshotFlow { ready })
    }
    // What's heard, about 30 times a second while something plays.
    LaunchedEffect(web, ready) {
        val w = web ?: return@LaunchedEffect
        if (!ready) return@LaunchedEffect
        while (true) {
            if (app.player.state.value.playing && Party.view.value?.state?.playing == true) w.evaluateJavascript("AxNative.bins('${Base64.encodeToString(Party.bins(), Base64.NO_WRAP)}')", null)
            delay(33)
        }
    }
    // Off the screen, the planet rests; the screen stays on while one is there.
    val life = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(life, web) {
        val obs = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_PAUSE) web?.onPause() else if (e == Lifecycle.Event.ON_RESUME) web?.onResume() }
        life.addObserver(obs)
        onDispose { life.removeObserver(obs) }
    }
    DisposableEffect(Unit) {
        val win = (ctx as? Activity)?.window
        win?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        Party.spectrum.on = true; Party.reading = true
        onDispose { win?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); Party.spectrum.on = false; Party.reading = false; Party.far = 0f }
    }
    Box(Modifier.fillMaxSize().background(androidx.compose.ui.graphics.Color(0xFF141433)).imePadding()) {
        AndroidView(factory = { c -> planetView(c, app, onReady = { ready = true }, onClose = close).also { web = it } }, modifier = Modifier.fillMaxSize(),
            onRelease = { it.stopLoading(); it.removeJavascriptInterface(BRIDGE); it.destroy() })
    }
}

private const val BRIDGE = "AxdioNative"
/** How much of the top, right, bottom and left edge the phone's bars take, in dp (the page's CSS pixels). */
@Volatile private var pageInsets = "0,0,0,0"
private fun chatState(s: E2State) = when (s) { E2State.READY -> "ready"; E2State.LOCKED -> "locked"; E2State.NONE -> "none"; else -> "off" }

/** Tells the page what changes here: playing or held, and the chat becoming readable. */
private suspend fun tellPage(w: WebView, ready: Flow<Boolean>) = coroutineScope {
    val js = { s: String -> w.evaluateJavascript("window.AxNative&&($s)", null) }
    val chat = AxdioApp.instance.chat
    launch { combine(Party.view, Party.held, ready) { v, h, _ -> (v?.state?.playing == true && !h) to (h && v?.state?.playing == true) }.collect { (p, h) -> js("AxNative.state($p,$h)") } }
    launch { combine(chat.state, Party.keyed, ready) { s, _, _ -> s }.collect { js("AxNative.chat('${chatState(it)}')") } }
}

@SuppressLint("SetJavaScriptEnabled")
private fun planetView(c: android.content.Context, app: AppState, onReady: () -> Unit, onClose: () -> Unit): WebView {
    val here = Uri.parse(app.repo.prefs.server)
    val axdio = AxdioApp.instance
    return WebView(c).apply {
        layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        setBackgroundColor(Color.rgb(20, 20, 51))
        overScrollMode = WebView.OVER_SCROLL_NEVER
        settings.apply {
            javaScriptEnabled = true; domStorageEnabled = true; mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false; allowContentAccess = false; setGeolocationEnabled(false); setSupportMultipleWindows(false)
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW; textZoom = 100; cacheMode = WebSettings.LOAD_DEFAULT
        }
        // Called from the page, on a thread of the WebView's own.
        addJavascriptInterface(object {
            private fun main(f: () -> Unit) { post(f) }
            @JavascriptInterface fun token(): String = app.repo.prefs.token
            @JavascriptInterface fun user(): String = app.repo.prefs.username
            @JavascriptInterface fun insets(): String = pageInsets
            @JavascriptInterface fun chatState(): String = chatState(axdio.chat.state.value)
            @JavascriptInterface fun reveal(json: String): String {
                val m = runCatching { Json.obj(json) }.getOrNull() ?: return "{}"
                val t = Party.reveal(PartyEvent(m.str("id").orEmpty(), "chat", m.str("user").orEmpty(), 0.0, v = m.long("v") ?: 0, iv = m.str("iv").orEmpty(), ct = m.str("ct").orEmpty())) ?: return "{}"
                return Json.stringify(mapOf("t" to t))
            }
            @JavascriptInterface fun say(text: String) = main { Party.say(text) }
            @JavascriptInterface fun rekey() = main { Party.rekey() }
            @JavascriptInterface fun far(v: Double) { Party.far = if (v.isNaN()) 0f else v.toFloat().coerceIn(0f, 1f) }
            @JavascriptInterface fun along() = main { Party.along() }
            @JavascriptInterface fun share(text: String, url: String) = main { shareLink(c, url, text, "Invite to the party") }
            // The planet camera's picture (a PNG, base64): into the phone's Pictures/Axdio, then shared if asked.
            @JavascriptInterface fun pictures(): Boolean = Build.VERSION.SDK_INT >= 29
            @JavascriptInterface fun picture(name: String, b64: String, share: Boolean) {
                Thread {
                    val uri = runCatching { savePicture(c, name, b64) }.getOrNull()
                    val note = { t: String -> evaluateJavascript("window.AX&&AX.UI.toast(${org.json.JSONObject.quote(t)})", null) }
                    main {
                        if (uri == null) note("Couldn't save the picture")
                        else if (!share) note("Picture saved to your phone's pictures")
                        else runCatching { c.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Share the picture")) }
                    }
                }.start()
            }
            @JavascriptInterface fun open(route: String) = main { if (route == "chats") { onClose(); app.go("chats") } }
            @JavascriptInterface fun ready() = main { onReady() }
            @JavascriptInterface fun close() = main { onClose() }
        }, BRIDGE)
        webViewClient = object : WebViewClient() {
            // The page holds the account: nothing but this server is ever opened in here.
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean = r.url.scheme != here.scheme || r.url.encodedAuthority != here.encodedAuthority || r.url.path != "/planet"
            override fun onReceivedHttpError(v: WebView, r: WebResourceRequest, res: WebResourceResponse) {
                if (r.isForMainFrame) { app.repo.toast(if (res.statusCode == 404) "The planet needs a newer Axdio on your server (2.63 or later)" else "The planet couldn't be opened"); onClose() }
            }
            override fun onReceivedError(v: WebView, r: WebResourceRequest, e: WebResourceError) { if (r.isForMainFrame) { app.repo.toast("Couldn't reach the server"); onClose() } }
            override fun onRenderProcessGone(v: WebView, d: RenderProcessGoneDetail): Boolean { app.repo.toast("The planet stopped. Open it again to go back"); onClose(); return true }
        }
        setOnLongClickListener { true }; isHapticFeedbackEnabled = false
        loadUrl(app.api.url("/planet"))
    }
}

/** A PNG from the page into Pictures/Axdio (Android 10 and later: no permission needed), or null. */
private fun savePicture(c: android.content.Context, name: String, b64: String): Uri? {
    if (Build.VERSION.SDK_INT < 29 || b64.length > 48_000_000) return null
    val bytes = Base64.decode(b64, Base64.DEFAULT)
    val png = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47)
    if (bytes.size < 8 || !bytes.copyOfRange(0, 4).contentEquals(png)) return null
    val file = name.replace(Regex("[^A-Za-z0-9._-]"), "").removeSuffix(".png").take(80).ifEmpty { "axdio-planet" } + ".png"
    val r = c.contentResolver
    val v = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, file); put(MediaStore.MediaColumns.MIME_TYPE, "image/png")
        put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Axdio"); put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val uri = r.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v) ?: return null
    return try {
        (r.openOutputStream(uri) ?: error("no place to write")).use { it.write(bytes) }
        r.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null); uri
    } catch (e: Exception) { runCatching { r.delete(uri, null, null) }; null }
}
