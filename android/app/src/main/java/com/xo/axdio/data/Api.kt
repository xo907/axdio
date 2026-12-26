package com.xo.axdio.data

import android.content.Context
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Where the server is and who is signed in. Stored in the app's private preferences. */
class Prefs(context: Context) {
    private val sp = context.getSharedPreferences("axdio", Context.MODE_PRIVATE)

    var server: String
        get() = sp.getString("server", "") ?: ""
        set(v) = sp.edit().putString("server", v).apply()
    var token: String
        get() = sp.getString("token", "") ?: ""
        set(v) = sp.edit().putString("token", v).apply()
    var username: String
        get() = sp.getString("username", "") ?: ""
        set(v) = sp.edit().putString("username", v).apply()
    var guest: Boolean
        get() = sp.getBoolean("guest", false)
        set(v) = sp.edit().putBoolean("guest", v).apply()
    var qualityWifi: Quality
        get() = Quality.of(sp.getString("q_wifi", null))
        set(v) = sp.edit().putString("q_wifi", v.key).apply()
    var qualityCell: Quality
        get() = Quality.of(sp.getString("q_cell", Quality.HIGH.key))
        set(v) = sp.edit().putString("q_cell", v.key).apply()
    var qualityDownload: Quality
        get() = Quality.of(sp.getString("q_dl", Quality.HIGH.key))
        set(v) = sp.edit().putString("q_dl", v.key).apply()
    var downloadWifiOnly: Boolean
        get() = sp.getBoolean("dl_wifi", true)
        set(v) = sp.edit().putBoolean("dl_wifi", v).apply()
    var accent: String
        get() = sp.getString("accent", "#1ed760") ?: "#1ed760"
        set(v) = sp.edit().putString("accent", v).apply()
    var siteTitle: String
        get() = sp.getString("site_title", "Axdio") ?: "Axdio"
        set(v) = sp.edit().putString("site_title", v).apply()

    /** Podcast episodes' playing speed (0.5 to 3). */
    var podSpeed: Float
        get() = sp.getFloat("pod_speed", 1f)
        set(v) = sp.edit().putFloat("pod_speed", v).apply()

    /** Smarter shuffle (Settings → Playback): artists and albums spread out, often-skipped songs later. */
    var smartShuffle: Boolean
        get() = sp.getBoolean("smart_shuffle", true)
        set(v) = sp.edit().putBoolean("smart_shuffle", v).apply()

    /** Autoplay (Settings → Playback): keep playing similar music (library + external) when a list or song ends. */
    var autoplay: Boolean
        get() = sp.getBoolean("autoplay", true)
        set(v) = sp.edit().putBoolean("autoplay", v).apply()

    val signedIn get() = server.isNotEmpty() && (token.isNotEmpty() || guest)

    fun clearSession() = sp.edit().remove("token").remove("username").remove("guest").apply()
}

class ApiException(message: String, val status: Int = 0) : IOException(message)

data class ServerInfo(val url: String, val title: String, val accent: String, val requireLogin: Boolean, val registration: String, val quickSignIn: Boolean = false)

/**
 * Axdio's own HTTP API. Every request to the configured server carries the account token
 * (X-Auth-Token), so streams and cover art work on private servers too.
 */
class Api(private val prefs: Prefs) {
    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .addInterceptor { chain ->
            val req = chain.request()
            val base = prefs.server.toHttpUrlOrNull()
            val tok = prefs.token
            val ours = base != null && req.url.host == base.host && req.url.port == base.port
            val authed = if (tok.isNotEmpty() && ours && req.header("X-Auth-Token") == null)
                // With this phone's Connect id, so its own changes to the account don't come back to it (Repository.live).
                req.newBuilder().header("X-Auth-Token", tok).header("X-Axdio-Device", com.xo.axdio.playback.Connect.id).build() else req
            chain.proceed(authed.newBuilder().header("User-Agent", "Axdio-Android/1.0").build())
        }
        .build()

    fun url(path: String, base: String = prefs.server) = base.trimEnd('/') + path

    fun streamUrl(rel: String, q: Quality): String =
        url("/api/stream_path?path=" + Uri.encode(rel) + if (q == Quality.ORIGINAL) "" else "&q=" + q.key)

    /** Artwork of external songs, by path: the address the source gave (on this server). */
    val extCovers = java.util.concurrent.ConcurrentHashMap<String, String>()

    /** A song's cover. `size` (96, 192 or 384 pixels) asks for a small copy, for rows and cards (servers before 2.16 send
     *  the full art either way); without it, the full art. */
    fun coverUrl(rel: String, size: Int? = null): String =
        extCovers[rel]?.let { artUrl(it) + if (size != null && it.startsWith("/api/sources/")) "&px=$size" else "" }
            ?: url("/api/cover?path=" + Uri.encode(rel) + if (size != null) "&s=$size" else "")

    /** An artist's own picture (newer servers name one in the library for artists that have it), else their first album's cover. */
    fun artistCoverUrl(a: Artist, size: Int? = null): String =
        a.pic?.let { url("/api/artist-picture?name=" + Uri.encode(a.name) + "&v=" + Uri.encode(it) + if (size != null) "&s=$size" else "") }
            ?: coverUrl(a.cover.rel, size)

    /** An artwork address a source gave ("/api/sources/…/art?u=…"), made absolute. */
    fun artUrl(path: String): String = if (path.startsWith("http")) path else url(path)

    /** Accepts "music.example.com", "192.168.1.10:7865" or a full URL, and checks that an Axdio server answers there. */
    /** `onTry(address, error)` is called as each address is tried (error null when it's being tried, else why it failed). */
    suspend fun probe(input: String, onTry: (String, String?) -> Unit = { _, _ -> }): ServerInfo {
        val raw = input.trim().trimEnd('/')
        if (raw.isEmpty()) throw ApiException("Enter your server's address")
        val candidates = if (raw.startsWith("http://") || raw.startsWith("https://")) listOf(raw)
        else listOf("https://$raw", "http://$raw")
        var last: Exception? = null
        for (base in candidates) {
            if (base.toHttpUrlOrNull() == null) { last = ApiException("That doesn't look like a web address"); continue }
            onTry(base, null)
            try {
                val o = getJson(url("/api/branding", base))
                val s = o.optJSONObject("settings") ?: o
                return ServerInfo(
                    url = base,
                    title = s.optString("site_title").ifEmpty { "Axdio" },
                    accent = s.optString("accent_color").ifEmpty { "#1ed760" },
                    requireLogin = s.optBoolean("require_login", false),
                    registration = s.optString("registration", "open"),
                    quickSignIn = s.optJSONObject("features")?.optBoolean("quick_signin", false) ?: false,
                )
            } catch (e: Exception) {
                last = e
                onTry(base, when (e) {
                    is ApiException -> if (e.status == 404) "answered, but isn't an Axdio server" else e.message ?: "failed"
                    is java.net.UnknownHostException -> "no server by that name"
                    is java.net.ConnectException -> "nothing answered (connection refused)"
                    is java.net.SocketTimeoutException -> "no answer in time"
                    is javax.net.ssl.SSLException -> "secure connection failed"
                    else -> e.message ?: e.javaClass.simpleName
                })
            }
        }
        throw ApiException(
            when (last) {
                is ApiException -> if (last.status == 404) "That server doesn't look like Axdio" else last.message ?: "Couldn't reach the server"
                else -> "Couldn't reach the server. Check the address and that your phone can reach it."
            }
        )
    }

    suspend fun login(base: String, username: String, password: String): JSONObject =
        postJson(url("/api/auth/login", base), JSONObject().put("username", username).put("password", password), withToken = false)

    /** Sign in with another device: a code and QR code to show (see quickSignIn on ServerInfo). */
    suspend fun deviceStart(base: String): JSONObject =
        postJson(url("/api/auth/device/start", base), JSONObject().put("app", "Axdio for Android"), withToken = false)

    /** "pending", "denied", or "approved" with a login token; an ApiException with status 410 once the code has expired. */
    suspend fun devicePoll(base: String, id: String, poll: String): JSONObject =
        postJson(url("/api/auth/device/poll", base), JSONObject().put("id", id).put("poll", poll), withToken = false)

    suspend fun register(base: String, username: String, password: String, invite: String): JSONObject =
        postJson(url("/api/auth/register", base), JSONObject().put("username", username).put("password", password).put("invite_code", invite), withToken = false)

    /** The whole library, reporting (bytes read, total bytes or -1) as it downloads; kept as it came in `saveTo`. */
    suspend fun libraryCache(saveTo: java.io.File? = null, onProgress: (Long, Long) -> Unit = { _, _ -> }): JSONObject = withContext(Dispatchers.IO) {
        val res = http.newCall(Request.Builder().url(url("/api/library/cache")).header("Cache-Control", "no-store").build()).await()
        res.use { r ->
            val body = r.body ?: throw ApiException("The server sent nothing", r.code)
            if (!r.isSuccessful) throw ApiException(runCatching { JSONObject(body.string()).optString("error") }.getOrNull()?.ifEmpty { null } ?: "Request failed (${r.code})", r.code)
            val total = body.contentLength()
            val out = java.io.ByteArrayOutputStream(if (total > 0) total.toInt() else 1 shl 16)
            val buf = ByteArray(64 * 1024)
            var read = 0L; var lastReport = 0L
            body.byteStream().use { input ->
                while (true) {
                    val n = input.read(buf); if (n < 0) break
                    out.write(buf, 0, n); read += n
                    val t = System.currentTimeMillis()
                    if (t - lastReport > 80) { onProgress(read, total); lastReport = t }
                }
            }
            onProgress(read, total)
            val o = JSONObject(out.toString(Charsets.UTF_8.name()))
            // Kept as it is (with its version): the next start shows it straight away, and downloads it again only
            // when the server's library has changed.
            if (saveTo != null) runCatching {
                val tmp = java.io.File(saveTo.path + ".tmp")
                tmp.writeBytes(out.toByteArray())
                if (!tmp.renameTo(saveTo)) { saveTo.delete(); tmp.renameTo(saveTo) }
            }
            o
        }
    }
    suspend fun libraryVersion(): Long = getJson(url("/api/library/version")).optLong("version")
    suspend fun sync(): JSONObject = getJson(url("/api/user/sync"))
    suspend fun pushLibrary(liked: List<String>, playlists: Map<String, List<String>>) {
        val pl = JSONObject(); playlists.forEach { (k, v) -> pl.put(k, org.json.JSONArray(v)) }
        postJson(url("/api/user/sync"), JSONObject().put("liked_songs", org.json.JSONArray(liked)).put("playlists", pl))
    }
    suspend fun recordPlay(rel: String) { postJson(url("/api/user/record_play"), JSONObject().put("rel_path", rel)) }
    suspend fun lyrics(t: Track): JSONObject = getJson(
        url("/api/lyrics?artist=" + Uri.encode(t.displayArtist) + "&title=" + Uri.encode(t.title) + "&album=" + Uri.encode(t.album)
            + "&path=" + Uri.encode(t.rel))
    )

    /** Any other endpoint of the server, as JSON (used for external sources). */
    suspend fun getPath(path: String): JSONObject = getJson(url(path))
    suspend fun postPath(path: String, body: JSONObject): JSONObject = postJson(url(path), body)

    /** Raw JSON text to and from the server (the chat code reads it with its own JSON reader, see chat/Json.kt).
     *  [method] GET, POST or DELETE; a failed request throws an [ApiException] with the server's message and status. */
    suspend fun rawJson(method: String, path: String, body: String? = null): String = withContext(Dispatchers.IO) {
        val b = Request.Builder().url(url(path)).header("Cache-Control", "no-store")
        when (method) {
            "POST" -> b.post((body ?: "{}").toRequestBody("application/json".toMediaType()))
            "DELETE" -> b.delete()
            else -> b.get()
        }
        http.newCall(b.build()).await().use { r ->
            val text = r.body?.string().orEmpty()
            if (!r.isSuccessful) throw ApiException(runCatching { JSONObject(text).optString("error") }.getOrNull()?.ifEmpty { null } ?: "Request failed (${r.code})", r.code)
            text
        }
    }

    /** A playlist's own cover ([key] "playlist:<name>"): [image] the picture's bytes, or null to go back to the covers
     *  of its songs. The server cuts it to a square JPEG; answers the account's whole pl_covers list. */
    suspend fun setPlaylistCover(key: String, image: ByteArray?, mime: String = "image/jpeg"): JSONObject {
        val u = url("/api/user/playlist-cover?key=" + Uri.encode(key))
        val b = Request.Builder().url(u)
        return call(if (image == null) b.delete().build() else b.post(image.toRequestBody(mime.toMediaType())).build(), true)
    }

    // --- plumbing ---

    private suspend fun getJson(u: String): JSONObject = call(Request.Builder().url(u).header("Cache-Control", "no-store").build(), true)

    private suspend fun postJson(u: String, body: JSONObject, withToken: Boolean = true): JSONObject =
        call(Request.Builder().url(u).post(body.toString().toRequestBody("application/json".toMediaType())).build(), withToken)

    private suspend fun call(req0: Request, withToken: Boolean): JSONObject = withContext(Dispatchers.IO) {
        val req = if (withToken) req0 else req0.newBuilder().header("X-Auth-Token", "").build()
        val res = http.newCall(req).await()
        res.use { r ->
            val text = r.body?.string().orEmpty()
            val json = runCatching { JSONObject(text) }.getOrNull()
            if (!r.isSuccessful) throw ApiException(json?.optString("error")?.takeIf { it.isNotEmpty() } ?: "Request failed (${r.code})", r.code)
            json ?: throw ApiException("The server sent something unexpected", r.code)
        }
    }
}

private suspend fun Call.await(): Response = suspendCancellableCoroutine { cont ->
    enqueue(object : Callback {
        override fun onResponse(call: Call, response: Response) = cont.resume(response)
        override fun onFailure(call: Call, e: IOException) { if (!cont.isCancelled) cont.resumeWithException(e) }
    })
    cont.invokeOnCancellation { runCatching { cancel() } }
}
