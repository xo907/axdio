package com.xo.axdio.chat

/*
 * The rules the web player's chatmedia.js uses for attachments in private messages, without anything Android:
 * which references to trust, which file types may be shown, how big a bubble is, and how a voice message's
 * waveform is made. Kept here so they can be checked by plain JVM tests.
 */

/** An attachment reference from inside a decrypted message (the message body's "f"), checked like clean() in chatmedia.js. */
data class FileRef(
    val id: String, val k: String, val nb: String, val n: Int, val size: Long, val kind: String, val mime: String,
    val w: Int, val h: Int, val dur: Double, val thumb: String, val wave: List<Int>?, val name: String,
) {
    /** What [FileCrypto.decryptChunk] needs. */
    val crypt: Map<String, Any?> get() = mapOf("id" to id, "k" to k, "nb" to nb, "n" to n.toLong())
}

object MediaRules {
    private val ID = Regex("^[0-9A-Za-z_-]{22}$")
    // Only types that are safe to hand to an image decoder or the media player. Anything else is plain bytes.
    private val SAFE_MIME = Regex("^(image/(jpeg|png|gif|webp|avif)|video/(mp4|webm|quicktime)|audio/(webm|ogg|mp4|mpeg|aac|wav)(;\\s*codecs=[\\w.,\"' -]+)?)$", RegexOption.IGNORE_CASE)
    private val THUMB = Regex("^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$")
    const val KINDS_IMAGE = "image"
    const val KINDS_VIDEO = "video"
    const val KINDS_VOICE = "voice"
    /** Longest voice message, as on the web. */
    const val VOICE_MAX_S = 300

    fun safeMime(m: String?): String = if (m != null && SAFE_MIME.matches(m)) m else "application/octet-stream"
    fun isSafeMime(m: String?): Boolean = m != null && SAFE_MIME.matches(m)

    fun clean(f: Map<String, Any?>?): FileRef? {
        if (f == null) return null
        val id = f["id"] as? String ?: return null
        val k = f["k"] as? String; val nb = f["nb"] as? String
        val n = (f["n"] as? Number)?.toInt() ?: 0
        if (!ID.matches(id) || k.isNullOrEmpty() || nb.isNullOrEmpty() || n <= 0) return null
        fun num(key: String) = (f[key] as? Number)?.toDouble() ?: 0.0
        val kind = (f["kind"] as? String).takeIf { it == KINDS_IMAGE || it == KINDS_VIDEO || it == KINDS_VOICE } ?: "file"
        val thumb = (f["thumb"] as? String).takeIf { it != null && it.length < 200_000 && THUMB.matches(it) }.orEmpty()
        val wave = (f["wave"] as? List<*>)?.take(64)?.map { ((it as? Number)?.toInt() ?: 0).coerceIn(0, 31) }
        return FileRef(id, k, nb, n, num("size").toLong().coerceAtLeast(0), kind, safeMime(f["mime"] as? String),
            dim(num("w"), 4), dim(num("h"), 3),
            num("dur").coerceAtLeast(0.0), thumb, wave, (f["name"] as? String).orEmpty().take(120))
    }

    private fun dim(v: Double, fallback: Int): Int = if (v == 0.0 || v.isNaN()) fallback else maxOf(1, minOf(100_000.0, v).toInt())

    /** A bubble's size for a picture of w×h, fitting [maxW]×[maxH] but never smaller than 120×80 (dims() on the web). */
    fun fit(w: Int, h: Int, maxW: Int = 260, maxH: Int = 320): Pair<Int, Int> {
        val ww = if (w > 0) w else 4; val hh = if (h > 0) h else 3
        val s = minOf(maxW.toDouble() / ww, maxH.toDouble() / hh)
        return maxOf(120, Math.round(ww * s).toInt()) to maxOf(80, Math.round(hh * s).toInt())
    }

    fun chunks(size: Long, chunk: Int): Int = ((size + chunk - 1) / chunk).toInt()

    /** Levels sampled while recording (0..1) as the 40 bars a voice message carries (0..31), like Rec.stop() on the web. */
    fun wave(levels: List<Double>, n: Int = 40): List<Int> {
        if (levels.isEmpty()) return List(n) { 0 }
        val top = maxOf(0.04, levels.max())
        val w = levels.map { it / top }
        return List(n) { i ->
            val a = i * w.size / n; val b = maxOf(a + 1, (i + 1) * w.size / n)
            var m = 0.0
            for (k in a until b) m = maxOf(m, w.getOrElse(k) { 0.0 })
            Math.round(m * 31).toInt().coerceIn(0, 31)
        }
    }

    /** The bars to draw when a voice message didn't carry any (the web's placeholder). */
    val PLACEHOLDER_WAVE: List<Int> = List(40) { 8 + (it * 7) % 13 }

    fun dur(s: Double): String { val t = Math.round(maxOf(0.0, s)).toInt(); return "${t / 60}:${"%02d".format(t % 60)}" }
    fun size(b: Long): String = if (b >= 1_048_576) (if (b >= 10_485_760) "%.0f" else "%.1f").format(b / 1_048_576.0) + " MB" else "${maxOf(1, Math.round(b / 1024.0))} KB"

    /** File name for saving: the sender's name for it when there is one, else axdio-<id>.<ext>. */
    fun saveName(f: FileRef): String {
        val clean = f.name.replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), "_").trim()
        if (clean.isNotEmpty()) return clean
        val ext = f.mime.substringAfter('/', "bin").substringBefore(';').replace("jpeg", "jpg").replace("quicktime", "mov")
        return "axdio-${f.id.take(8)}.$ext"
    }
}
