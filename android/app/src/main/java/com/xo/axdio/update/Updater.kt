package com.xo.axdio.update

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.xo.axdio.BuildConfig
import com.xo.axdio.data.Api
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/** A newer Axdio for Android: where its APK is, how big it is, its SHA-256 (when known) and the release notes. */
data class AppRelease(val version: String, val file: String, val size: Long, val sha256: String, val notes: String) {
    fun toJson(): JSONObject = JSONObject().put("version", version).put("file", file).put("size", size).put("sha256", sha256).put("notes", notes)

    companion object {
        fun of(o: JSONObject?): AppRelease? {
            o ?: return null
            val v = o.optString("version"); val f = o.optString("file")
            if (v.isEmpty() || !(f.startsWith("https://") || f.startsWith("http://"))) return null
            return AppRelease(v, f, o.optLong("size"), o.optString("sha256").lowercase(), o.optString("notes"))
        }
    }
}

sealed interface UpdateState {
    data object Idle : UpdateState
    data object Checking : UpdateState
    data object UpToDate : UpdateState
    data class Available(val rel: AppRelease) : UpdateState
    data class Downloading(val rel: AppRelease, val done: Long, val total: Long) : UpdateState
    data class Ready(val rel: AppRelease, val file: File) : UpdateState
    data class Installing(val rel: AppRelease) : UpdateState
    data class Failed(val message: String, val rel: AppRelease?) : UpdateState
}

/**
 * "Check for updates" for the app itself. Asks the Axdio server which Android release is newest (/api/apps, which the
 * server looks up on GitHub at most once an hour) and, for servers before 2.36, GitHub's releases directly. An update
 * is only downloaded and installed when the user taps Update: the APK is checked against its size and SHA-256, then
 * handed to Android's package installer, which asks the user to confirm. It installs over this app only if it is
 * signed with the same key.
 */
class Updater(private val ctx: Context, private val api: Api) {
    private val sp = ctx.getSharedPreferences("update", Context.MODE_PRIVATE)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val _state = MutableStateFlow<UpdateState>(UpdateState.Idle)
    val state: StateFlow<UpdateState> = _state
    private var job: Job? = null

    // A plain client for the APK itself: the file lives on GitHub, and the account token must never go there.
    private val plain = OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS).readTimeout(60, TimeUnit.SECONDS).build()

    var autoCheck: Boolean
        get() = sp.getBoolean("auto", true)
        set(v) = sp.edit().putBoolean("auto", v).apply()
    /** The version whose note on Home was closed with "Not now". */
    var dismissed: String
        get() = sp.getString("dismissed", "") ?: ""
        set(v) = sp.edit().putString("dismissed", v).apply()

    val current: String get() = BuildConfig.VERSION_NAME

    init {
        // What the last check found, so the note shows from the start, until the app is updated.
        AppRelease.of(sp.getString("found", null)?.let { runCatching { JSONObject(it) }.getOrNull() })
            ?.takeIf { newer(it.version, current) }?.let { _state.value = UpdateState.Available(it) }
        dir().listFiles()?.forEach { f -> if (!f.name.startsWith("Axdio-") || !newer(f.name.removePrefix("Axdio-").removeSuffix(".apk"), current)) f.delete() }
    }

    /** On start: at most once a day, and only when "Check for updates automatically" is on. Quiet when it fails. */
    fun checkDaily() {
        if (!autoCheck || System.currentTimeMillis() - sp.getLong("checked", 0) < 24 * 3600_000L) return
        check(quiet = true)
    }

    fun check(quiet: Boolean = false) {
        if (job?.isActive == true) return
        val before = _state.value
        if (!quiet) _state.value = UpdateState.Checking
        job = scope.launch {
            try {
                val rel = withContext(Dispatchers.IO) { fromServer() ?: fromGitHub() }
                sp.edit().putLong("checked", System.currentTimeMillis()).apply()
                if (rel != null && newer(rel.version, current)) {
                    sp.edit().putString("found", rel.toJson().toString()).apply()
                    val keep = before as? UpdateState.Ready
                    _state.value = if (keep != null && keep.rel.version == rel.version && keep.file.exists()) keep else UpdateState.Available(rel)
                } else {
                    sp.edit().remove("found").apply()
                    _state.value = UpdateState.UpToDate
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.value = if (quiet) before else UpdateState.Failed("Couldn't check for updates. Check your connection and try again.", null)
            }
        }
    }

    private suspend fun fromServer(): AppRelease? = runCatching {
        val o = api.getPath("/api/apps")
        AppRelease.of(o.optJSONObject("android"))
    }.getOrNull()

    private fun fromGitHub(): AppRelease? {
        val req = Request.Builder().url("https://api.github.com/repos/xo907/axdio/releases?per_page=30")
            .header("Accept", "application/vnd.github+json").header("User-Agent", "Axdio-Android/$current").build()
        val rels = plain.newCall(req).execute().use { r ->
            if (!r.isSuccessful) throw java.io.IOException("GitHub answered ${r.code}")
            JSONArray(r.body?.string().orEmpty())
        }
        var best: AppRelease? = null
        for (i in 0 until rels.length()) {
            val rel = rels.optJSONObject(i) ?: continue
            if (rel.optBoolean("draft")) continue
            val ver = Regex("android-v(\\d[\\d.]*)").matchEntire(rel.optString("tag_name"))?.groupValues?.get(1) ?: continue
            val assets = rel.optJSONArray("assets") ?: continue
            val a = (0 until assets.length()).mapNotNull { assets.optJSONObject(it) }.firstOrNull { Regex("Axdio-[\\d.]+\\.apk").matches(it.optString("name")) } ?: continue
            val dg = a.optString("digest")
            val r = AppRelease(ver, a.optString("browser_download_url"), a.optLong("size"),
                if (Regex("sha256:[0-9a-fA-F]{64}").matches(dg)) dg.substring(7).lowercase() else "", rel.optString("body").trim())
            if (best == null || newer(r.version, best.version)) best = r
        }
        return best
    }

    /** Downloads the APK (with progress), checks its size and SHA-256, then installs it. */
    fun download(rel: AppRelease) {
        if (job?.isActive == true && _state.value is UpdateState.Downloading) return
        job?.cancel()
        _state.value = UpdateState.Downloading(rel, 0, rel.size)
        job = scope.launch {
            val out = File(dir(), "Axdio-${rel.version}.apk")
            val part = File(dir(), "Axdio-${rel.version}.apk.part")
            try {
                withContext(Dispatchers.IO) {
                    val res = plain.newCall(Request.Builder().url(rel.file).header("User-Agent", "Axdio-Android/$current").build()).execute()
                    res.use { r ->
                        if (!r.isSuccessful) throw java.io.IOException("download failed (${r.code})")
                        val body = r.body ?: throw java.io.IOException("empty download")
                        val total = if (rel.size > 0) rel.size else body.contentLength()
                        val md = MessageDigest.getInstance("SHA-256")
                        var done = 0L; var shown = 0L
                        part.outputStream().use { o ->
                            body.byteStream().use { i ->
                                val buf = ByteArray(64 * 1024)
                                while (true) {
                                    if (!isActive) throw kotlinx.coroutines.CancellationException()
                                    val n = i.read(buf); if (n < 0) break
                                    o.write(buf, 0, n); md.update(buf, 0, n); done += n
                                    if (done - shown > 128 * 1024) { shown = done; _state.value = UpdateState.Downloading(rel, done, total) }
                                }
                            }
                        }
                        if (rel.size > 0 && done != rel.size) throw java.io.IOException("the download was incomplete")
                        val hex = md.digest().joinToString("") { "%02x".format(it) }
                        if (rel.sha256.isNotEmpty() && hex != rel.sha256) throw SecurityException("checksum")
                    }
                    out.delete(); part.renameTo(out)
                }
                _state.value = UpdateState.Ready(rel, out)
                install()
            } catch (e: kotlinx.coroutines.CancellationException) {
                part.delete(); _state.value = UpdateState.Available(rel); throw e
            } catch (e: SecurityException) {
                part.delete(); _state.value = UpdateState.Failed("The download didn't match the release's checksum, so it wasn't installed. Try again.", rel)
            } catch (e: Exception) {
                part.delete(); _state.value = UpdateState.Failed("Couldn't download the update: ${e.message ?: "no connection"}.", rel)
            }
        }
    }

    fun cancel() { if (_state.value is UpdateState.Downloading) job?.cancel() }

    /** Whether Android lets Axdio install apps ("Install unknown apps" for Axdio). */
    fun canInstall(): Boolean = Build.VERSION.SDK_INT < 26 || ctx.packageManager.canRequestPackageInstalls()

    fun openInstallPermission(from: Context) {
        runCatching {
            from.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${ctx.packageName}")))
        }.onFailure { runCatching { from.startActivity(Intent(Settings.ACTION_SECURITY_SETTINGS)) } }
    }

    /** Hands the downloaded APK to Android's installer, which shows its own "Update this app?" confirmation. */
    fun install() {
        val ready = _state.value as? UpdateState.Ready ?: return
        if (!canInstall()) return       // the dialog explains and opens the setting; Install again afterwards
        try {
            val pi = ctx.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                setAppPackageName(ctx.packageName)
                setSize(ready.file.length())
            }
            val id = pi.createSession(params)
            pi.openSession(id).use { s ->
                s.openWrite("axdio.apk", 0, ready.file.length()).use { o -> ready.file.inputStream().use { it.copyTo(o) }; s.fsync(o) }
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                val pending = PendingIntent.getBroadcast(ctx, id, Intent(ctx, UpdateReceiver::class.java).setPackage(ctx.packageName), flags)
                s.commit(pending.intentSender)
            }
            _state.value = UpdateState.Installing(ready.rel)
        } catch (e: Exception) {
            _state.value = UpdateState.Failed("Android couldn't start the update: ${e.message ?: "unknown error"}.", ready.rel)
        }
    }

    internal fun installResult(status: Int, message: String?) {
        val rel = (_state.value as? UpdateState.Installing)?.rel ?: (_state.value as? UpdateState.Ready)?.rel
        val file = rel?.let { File(dir(), "Axdio-${it.version}.apk") }
        _state.value = when (status) {
            PackageInstaller.STATUS_SUCCESS -> UpdateState.UpToDate
            PackageInstaller.STATUS_FAILURE_ABORTED -> if (rel != null && file?.exists() == true) UpdateState.Ready(rel, file) else UpdateState.Idle
            PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE ->
                UpdateState.Failed("Android didn't install the update: it isn't signed like the app on this phone. Download it from your server's Install app page instead.", rel)
            PackageInstaller.STATUS_FAILURE_STORAGE -> UpdateState.Failed("There isn't enough free space on this phone for the update.", rel)
            else -> UpdateState.Failed("Android didn't install the update" + (message?.takeIf { it.isNotBlank() }?.let { ": $it" } ?: "."), rel)
        }
    }

    private fun dir(): File = File(ctx.cacheDir, "update").apply { mkdirs() }

    companion object {
        /** True when version a is newer than b ("1.10.0" > "1.9.2"). */
        fun newer(a: String, b: String): Boolean {
            val x = a.split('.').map { it.toIntOrNull() ?: 0 }; val y = b.split('.').map { it.toIntOrNull() ?: 0 }
            for (i in 0 until maxOf(x.size, y.size)) {
                val d = x.getOrElse(i) { 0 } - y.getOrElse(i) { 0 }
                if (d != 0) return d > 0
            }
            return false
        }
    }
}

/** Android's answer to an install: asks the user to confirm (the system dialog), or tells how it went. */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            @Suppress("DEPRECATION")
            val confirm = (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java) else intent.getParcelableExtra(Intent.EXTRA_INTENT)) ?: return
            runCatching { context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            return
        }
        com.xo.axdio.AxdioApp.instance.updater.installResult(status, intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE))
    }
}
