package com.xo.axdio.chat

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.MediaMetadataRetriever
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import com.xo.axdio.data.Api
import com.xo.axdio.data.ApiException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/*
 * Photos, videos and voice messages in private chats, as web/app/chatmedia.js does them. Every attachment is
 * encrypted on this phone with a fresh AES-256-GCM key, in chunks, before it's uploaded; the key travels inside the
 * end-to-end encrypted message, so the server only stores numbered chunks it can't read. Photos are redrawn before
 * sending, which drops their location and camera details. Received files are decrypted into memory to be shown and
 * are never written to the phone's storage unless the listener saves one.
 */

/** An attachment on its way out, shown as a bubble with progress until its message is sent. */
data class Upload(val lid: String, val cid: String, val kind: String, val thumb: String = "", val w: Int = 4, val h: Int = 3, val progress: Float = 0f, val err: String = "")

/** A picked or recorded file, ready to send. The bytes come from [open], so a video isn't held in memory. */
class Outgoing(
    val kind: String, val mime: String, val size: Long, val open: () -> InputStream,
    val w: Int = 0, val h: Int = 0, val dur: Double = 0.0, val thumb: String = "", val wave: List<Int>? = null, val name: String = "",
    /** The whole file when it's already in memory (photos): kept after sending so the bubble shows at once. */
    val bytes: ByteArray? = null, val cleanup: () -> Unit = {},
)

class ChatMedia(private val context: Context, private val api: Api, private val store: ChatStore) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val _uploads = MutableStateFlow<List<Upload>>(emptyList())
    val uploads: StateFlow<List<Upload>> = _uploads
    private val jobs = ConcurrentHashMap<String, Job>()
    private val seq = AtomicInteger()

    /* ---- Received files, in memory only ---- */

    private val cache = LinkedHashMap<String, ByteArray>(16, 0.75f, true)
    private var cacheBytes = 0L
    private val inflight = HashMap<String, Deferred<ByteArray>>()
    private val _loading = MutableStateFlow<Map<String, Float>>(emptyMap())
    /** Downloads under way: file id → how far along (0..1). */
    val loading: StateFlow<Map<String, Float>> = _loading

    fun cached(id: String): ByteArray? = synchronized(cache) { cache[id] }

    private fun remember(id: String, b: ByteArray) = synchronized(cache) {
        if (b.size > CACHE_MAX / 2 || cache.containsKey(id)) return@synchronized
        cache[id] = b; cacheBytes += b.size
        val it = cache.entries.iterator()
        while (cacheBytes > CACHE_MAX && it.hasNext()) { val e = it.next(); if (e.key == id) continue; cacheBytes -= e.value.size; it.remove() }
    }

    /** The decrypted file, downloaded once and shared by everyone asking for it at the same time. */
    suspend fun fetch(cid: String, f: FileRef): ByteArray {
        cached(f.id)?.let { return it }
        if (f.size > OPEN_MAX) throw ApiException("This is too big to open on this phone. Open it in the web player.")
        val d = synchronized(cache) {
            inflight.getOrPut(f.id) {
                scope.async {
                    try { download(cid, f).also { remember(f.id, it) } }
                    finally { synchronized(cache) { inflight.remove(f.id) }; _loading.value = _loading.value - f.id }
                }
            }
        }
        return d.await()
    }

    private suspend fun download(cid: String, f: FileRef): ByteArray = coroutineScope {
        val parts = arrayOfNulls<ByteArray>(f.n)
        val next = AtomicInteger(); val done = AtomicInteger()
        _loading.value = _loading.value + (f.id to 0f)
        List(minOf(4, f.n)) {
            launch(Dispatchers.IO) {
                while (true) {
                    val i = next.getAndIncrement(); if (i >= f.n) break
                    val ct = getChunk(cid, f.id, i)
                    parts[i] = FileCrypto.decryptChunk(f.crypt, i, ct)
                    _loading.value = _loading.value + (f.id to done.incrementAndGet().toFloat() / f.n)
                }
            }
        }.forEach { it.join() }
        val out = ByteArrayOutputStream(parts.sumOf { it?.size ?: 0 })
        parts.forEach { out.write(it!!) }
        out.toByteArray()
    }

    private fun getChunk(cid: String, fid: String, i: Int): ByteArray =
        api.http.newCall(Request.Builder().url(api.url("/api/chat/$cid/files/$fid/$i")).build()).execute().use { r ->
            if (!r.isSuccessful) throw ApiException(errorOf(r.body?.string()) ?: "Couldn't load this attachment (${r.code})", r.code)
            r.body?.bytes() ?: throw ApiException("Couldn't load this attachment")
        }

    /* ---- Sending ---- */

    /** Encrypts and uploads [out] in the background, then sends the message carrying its key (with [caption] as its text). */
    fun send(cid: String, out: Outgoing, caption: String = "", onStart: (String) -> Unit = {}): String? {
        val l = store.mediaLimits
        val c = store.conv(cid)
        val problem = when {
            l == null || !l.allows(out.kind) -> (when (out.kind) { "image" -> "Photos"; "video" -> "Videos"; else -> "Voice messages" }) + " can't be sent on this server"
            out.size > l.max -> "That's too big: attachments can be up to ${MediaRules.size(l.max)} here"
            out.size <= 0 -> "That file is empty"
            c == null -> "That conversation is gone"
            store.state.value != E2State.READY -> "Unlock private messages on this phone first"
            else -> store.sendProblem(c).let { if (it == "locked") "Unlock private messages on this phone first" else it }
        }
        if (problem.isNotEmpty()) { out.cleanup(); return problem }
        val lid = "u" + seq.incrementAndGet()
        _uploads.value = _uploads.value + Upload(lid, cid, out.kind, out.thumb, out.w.coerceAtLeast(1), out.h.coerceAtLeast(1))
        onStart(lid)
        jobs[lid] = scope.launch {
            try {
                val ref = upload(cid, out, l!!) { p -> update(lid) { it.copy(progress = p) } }
                ref["kind"] = out.kind
                ref["mime"] = MediaRules.safeMime(out.mime)
                if (out.w > 0) ref["w"] = out.w.toLong()
                if (out.h > 0) ref["h"] = out.h.toLong()
                if (out.thumb.isNotEmpty()) ref["thumb"] = out.thumb
                if (out.wave != null) ref["wave"] = out.wave.map { it.toLong() }
                if (out.dur > 0) ref["dur"] = Math.round(out.dur * 10) / 10.0
                if (out.kind != "voice" && out.name.isNotEmpty()) ref["name"] = out.name.take(120)
                val fid = ref["id"] as String
                store.postWithFiles(cid, linkedMapOf("t" to caption.take(4000), "f" to ref), listOf(fid))
                out.bytes?.let { remember(fid, it) }   // what was sent is already here: no need to download it back
                _uploads.value = _uploads.value.filter { it.lid != lid }
            } catch (e: CancellationException) {
                _uploads.value = _uploads.value.filter { it.lid != lid }
                throw e
            } catch (e: Exception) {
                update(lid) { it.copy(err = (e as? ApiException)?.message?.takeIf { m -> m.isNotEmpty() } ?: "Couldn't send that. Check the connection.") }
            } finally {
                jobs.remove(lid); out.cleanup()
            }
        }
        return null
    }

    fun cancel(lid: String) { jobs.remove(lid)?.cancel(); _uploads.value = _uploads.value.filter { it.lid != lid } }

    private fun update(lid: String, f: (Upload) -> Upload) { _uploads.value = _uploads.value.map { if (it.lid == lid) f(it) else it } }

    private suspend fun upload(cid: String, out: Outgoing, l: MediaLimits, onProgress: (Float) -> Unit): LinkedHashMap<String, Any?> = withContext(Dispatchers.IO) {
        val made = Json.obj(api.rawJson("POST", "/api/chat/$cid/files", Json.stringify(mapOf("kind" to out.kind, "size" to out.size))))
        val fid = made.str("id") ?: throw ApiException("The server sent something unexpected")
        val chunk = (made.long("chunk") ?: l.chunk.toLong()).toInt()
        val n = (made.long("chunks") ?: MediaRules.chunks(out.size, chunk).toLong()).toInt()
        if (n != MediaRules.chunks(out.size, chunk)) throw ApiException("The server sent something unexpected")
        val snd = FileCrypto.Sender()
        val reading = Mutex()
        var next = 0
        val done = AtomicInteger()
        out.open().use { input ->
            coroutineScope {
                List(minOf(3, n)) {
                    launch {
                        while (true) {
                            ensureActive()
                            // The file is read in order, one chunk at a time; encrypting and uploading run side by side.
                            val (i, plain) = reading.withLock {
                                if (next >= n) null else {
                                    val i = next++
                                    val len = if (i < n - 1) chunk else (out.size - chunk.toLong() * (n - 1)).toInt()
                                    i to readFully(input, len)
                                }
                            } ?: break
                            put(cid, fid, i, snd.chunk(fid, i, n, plain))
                            onProgress(done.incrementAndGet().toFloat() / n)
                        }
                    }
                }.forEach { it.join() }
            }
        }
        api.rawJson("POST", "/api/chat/$cid/files/$fid/done", "{}")
        snd.ref(fid, n, chunk, out.size)
    }

    private fun readFully(input: InputStream, len: Int): ByteArray {
        val b = ByteArray(len); var got = 0
        while (got < len) { val r = input.read(b, got, len - got); if (r < 0) throw IOException("The file changed while it was being sent"); got += r }
        return b
    }

    private suspend fun put(cid: String, fid: String, i: Int, ct: ByteArray) {
        var attempt = 0
        while (true) {
            try {
                api.http.newCall(Request.Builder().url(api.url("/api/chat/$cid/files/$fid/$i"))
                    .put(ct.toRequestBody("application/octet-stream".toMediaType())).build()).execute().use { r ->
                    if (!r.isSuccessful) throw ApiException(errorOf(r.body?.string()) ?: "Upload failed (${r.code})", r.code)
                }
                return
            } catch (e: IOException) {
                val s = (e as? ApiException)?.status ?: 0
                if (attempt >= 3 || (s in 400..499 && s != 408 && s != 429)) throw e
                delay(700L * ++attempt)
            }
        }
    }

    private fun errorOf(text: String?): String? = runCatching { JSONObject(text ?: "").optString("error") }.getOrNull()?.ifEmpty { null }

    fun clear() {
        jobs.values.forEach { it.cancel() }; jobs.clear()
        _uploads.value = emptyList()
        synchronized(cache) { cache.clear(); cacheBytes = 0 }
    }

    /* ---- Getting a picked file ready ---- */

    private fun info(uri: Uri): Pair<String, Long> {
        var name = ""; var size = -1L
        runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    c.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 }?.let { name = c.getString(it).orEmpty() }
                    c.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 && !c.isNull(it) }?.let { size = c.getLong(it) }
                }
            }
        }
        return name to size
    }

    /** Photo or video, by what the phone says the file is. */
    fun kindOf(uri: Uri): String = context.contentResolver.getType(uri).orEmpty().let {
        when { it.startsWith("image/") -> "image"; it.startsWith("video/") -> "video"; else -> "" }
    }

    /** A photo, redrawn (at most 2560 px on its longer side) so nothing but the pixels is sent; GIFs go as they are. */
    suspend fun prepImage(uri: Uri): Outgoing = withContext(Dispatchers.Default) {
        val cr = context.contentResolver
        val mime = cr.getType(uri).orEmpty()
        val (name, size) = info(uri)
        val max = store.mediaLimits?.max ?: Long.MAX_VALUE
        if (size > maxOf(max, 64L * 1024 * 1024)) throw ApiException("That photo is too big to send")
        val raw = cr.openInputStream(uri)?.use { it.readBytes() } ?: throw ApiException("That photo can't be opened here")
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(raw, 0, raw.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw ApiException("That photo can't be opened here")
        if (mime == "image/gif") {
            val small = decode(raw, 160) ?: throw ApiException("That photo can't be opened here")
            return@withContext Outgoing("image", "image/gif", raw.size.toLong(), { raw.inputStream() }, bounds.outWidth, bounds.outHeight,
                thumb = thumbOf(small, 40, 50), name = name, bytes = raw)
        }
        val big = decode(raw, 2560) ?: throw ApiException("That photo can't be opened here")
        val turned = rotate(big, orientation(raw))
        val s = minOf(1.0, 2560.0 / maxOf(turned.width, turned.height))
        val img = if (s < 1.0) Bitmap.createScaledBitmap(turned, Math.round(turned.width * s).toInt(), Math.round(turned.height * s).toInt(), true) else turned
        val png = mime == "image/png" && raw.size < 3 * 1048576
        val bytes = ByteArrayOutputStream().also { img.compress(if (png) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG, 86, it) }.toByteArray()
        Outgoing("image", if (png) "image/png" else "image/jpeg", bytes.size.toLong(), { bytes.inputStream() }, img.width, img.height,
            thumb = thumbOf(img, 40, 50), name = name, bytes = bytes)
    }

    /** A video goes as it is; the phone reads its size, length and a frame for the poster. */
    suspend fun prepVideo(uri: Uri): Outgoing = withContext(Dispatchers.IO) {
        val cr = context.contentResolver
        val (name, size0) = info(uri)
        val size = if (size0 > 0) size0 else cr.openAssetFileDescriptor(uri, "r")?.use { it.length } ?: -1L
        if (size <= 0) throw ApiException("That video can't be opened here")
        val mime = cr.getType(uri).orEmpty().let { if (MediaRules.isSafeMime(it)) it else "video/mp4" }
        var w = 16; var h = 9; var dur = 0.0; var thumb = ""
        val r = MediaMetadataRetriever()
        try {
            r.setDataSource(context, uri)
            dur = (r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L) / 1000.0
            val rot = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
            val vw = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: 0
            val vh = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: 0
            if (vw > 0 && vh > 0) { if (rot % 180 != 0) { w = vh; h = vw } else { w = vw; h = vh } }
            r.getFrameAtTime((minOf(1.0, dur / 3) * 1_000_000).toLong(), MediaMetadataRetriever.OPTION_CLOSEST_SYNC)?.let { frame ->
                if (vw <= 0) { w = frame.width; h = frame.height }
                thumb = thumbOf(frame, 360, 60).let { t -> if (t.length > 14000) thumbOf(frame, 220, 50) else t }
            }
        } catch (_: Exception) { /* a format this phone can't preview: send it without a poster */ }
        finally { runCatching { r.release() } }
        Outgoing("video", mime, size, { cr.openInputStream(uri) ?: throw IOException("That video can't be opened here") }, w, h, dur, thumb, name = name)
    }

    /** An audio file shared from another app, sent as a voice message: up to 5 minutes long, in a type the apps play. */
    suspend fun prepAudio(uri: Uri, typeHint: String = ""): Outgoing = withContext(Dispatchers.IO) {
        val cr = context.contentResolver
        val (name, size0) = info(uri)
        val size = if (size0 > 0) size0 else runCatching { cr.openAssetFileDescriptor(uri, "r")?.use { it.length } }.getOrNull() ?: -1L
        if (size <= 0) throw ApiException("That audio file can't be opened here")
        val mime = ShareRules.audioMime(cr.getType(uri)) ?: ShareRules.audioMime(typeHint) ?: throw ApiException("That kind of audio file can't be sent in a chat")
        var dur = 0.0
        val r = MediaMetadataRetriever()
        try {
            r.setDataSource(context, uri)
            dur = (r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L) / 1000.0
        } catch (_: Exception) { /* no length known: the player works it out */ }
        finally { runCatching { r.release() } }
        ShareRules.audioProblem(dur).takeIf { it.isNotEmpty() }?.let { throw ApiException(it) }
        Outgoing("voice", mime, size, { cr.openInputStream(uri) ?: throw IOException("That audio file can't be opened here") }, dur = dur, name = name)
    }

    private fun decode(raw: ByteArray, maxSide: Int): Bitmap? {
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(raw, 0, raw.size, o)
        var sample = 1
        while (maxOf(o.outWidth, o.outHeight) / (sample * 2) >= maxSide) sample *= 2
        return BitmapFactory.decodeByteArray(raw, 0, raw.size, BitmapFactory.Options().apply { inSampleSize = sample })
    }

    private fun orientation(raw: ByteArray): Int = runCatching {
        android.media.ExifInterface(raw.inputStream()).getAttributeInt(android.media.ExifInterface.TAG_ORIENTATION, android.media.ExifInterface.ORIENTATION_NORMAL)
    }.getOrDefault(android.media.ExifInterface.ORIENTATION_NORMAL)

    private fun rotate(b: Bitmap, o: Int): Bitmap {
        val m = Matrix()
        when (o) {
            android.media.ExifInterface.ORIENTATION_ROTATE_90 -> m.postRotate(90f)
            android.media.ExifInterface.ORIENTATION_ROTATE_180 -> m.postRotate(180f)
            android.media.ExifInterface.ORIENTATION_ROTATE_270 -> m.postRotate(270f)
            android.media.ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> m.postScale(-1f, 1f)
            android.media.ExifInterface.ORIENTATION_FLIP_VERTICAL -> m.postScale(1f, -1f)
            android.media.ExifInterface.ORIENTATION_TRANSPOSE -> { m.postRotate(90f); m.postScale(-1f, 1f) }
            android.media.ExifInterface.ORIENTATION_TRANSVERSE -> { m.postRotate(270f); m.postScale(-1f, 1f) }
            else -> return b
        }
        return Bitmap.createBitmap(b, 0, 0, b.width, b.height, m, true)
    }

    private fun thumbOf(b: Bitmap, width: Int, q: Int): String {
        val w = maxOf(1, minOf(width, b.width)); val h = maxOf(1, Math.round(b.height.toDouble() * w / b.width).toInt())
        val s = Bitmap.createScaledBitmap(b, w, h, true)
        val out = ByteArrayOutputStream().also { s.compress(Bitmap.CompressFormat.JPEG, q, it) }.toByteArray()
        return "data:image/jpeg;base64," + android.util.Base64.encodeToString(out, android.util.Base64.NO_WRAP)
    }

    /* ---- Voice messages ---- */

    /** Records from the microphone into a private temporary file that's deleted once it's sent or thrown away. */
    inner class Recorder {
        private var rec: MediaRecorder? = null
        private var file: File? = null
        private var t0 = 0L
        private val levels = ArrayList<Double>()
        val seconds: Double get() = if (t0 == 0L) 0.0 else (System.currentTimeMillis() - t0) / 1000.0

        fun start() {
            val f = File(context.cacheDir, "voice-" + E2ee.newMessageId() + ".m4a")
            @Suppress("DEPRECATION")
            val r = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else MediaRecorder()
            try {
                r.setAudioSource(MediaRecorder.AudioSource.VOICE_COMMUNICATION)
                r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                r.setAudioChannels(1); r.setAudioSamplingRate(44100); r.setAudioEncodingBitRate(48000)
                r.setOutputFile(f.absolutePath)
                r.prepare(); r.start()
            } catch (e: Exception) { runCatching { r.release() }; f.delete(); throw ApiException("Couldn't start the microphone") }
            rec = r; file = f; t0 = System.currentTimeMillis(); levels.clear()
        }

        /** How loud it is right now (0..1); call it every ~100 ms while recording, it's also what the waveform is made of. */
        fun level(): Double {
            val a = runCatching { rec?.maxAmplitude ?: 0 }.getOrDefault(0)
            val v = minOf(1.0, Math.sqrt(a / 32767.0) * 1.2)
            levels.add(v)
            return v
        }

        /** Stops; returns the recording ready to send, or null when it was thrown away or too short. */
        fun stop(keep: Boolean): Outgoing? {
            val r = rec ?: return null
            val f = file
            val dur = seconds
            rec = null; file = null; t0 = 0
            val ok = runCatching { r.stop() }.isSuccess
            runCatching { r.release() }
            if (!keep || !ok || f == null || dur < 0.8 || f.length() <= 0) { f?.delete(); if (keep && dur < 0.8) throw ApiException("Hold on a little longer to record a voice message"); return null }
            return Outgoing("voice", "audio/mp4", f.length(), { f.inputStream() }, dur = dur, wave = MediaRules.wave(levels.toList()), cleanup = { f.delete() })
        }
    }

    companion object {
        private const val CACHE_MAX = 96L * 1024 * 1024
        private const val OPEN_MAX = 160L * 1024 * 1024
    }
}
