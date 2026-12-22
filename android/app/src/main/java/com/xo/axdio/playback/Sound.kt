package com.xo.axdio.playback

import android.content.Context
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.pow

/**
 * Settings → Sound: the equalizer, volume boost, normalization and matching volume between songs, kept on this phone
 * (the web player keeps them per device too) under the web player's names.
 */
class Sound(context: Context) {
    private val sp = context.getSharedPreferences("sound", Context.MODE_PRIVATE)
    private val lufs = context.getSharedPreferences("loudness", Context.MODE_PRIVATE)
    private val _s = MutableStateFlow(load())
    val settings: StateFlow<FxSettings> = _s
    /** Read by the audio thread for every buffer. */
    @Volatile var now: FxSettings = _s.value; private set

    private fun load() = FxSettings(
        eqOn = sp.getBoolean("eqOn", false),
        eqPreset = sp.getString("eqPreset", "flat") ?: "flat",
        eq = (sp.getString("eq", null)?.split(',')?.mapNotNull { it.toFloatOrNull() }?.takeIf { it.size == Eq.BANDS.size }) ?: List(Eq.BANDS.size) { 0f },
        boost = sp.getFloat("boost", 1f).coerceIn(1f, 6f),
        normalize = sp.getBoolean("normalize", false),
        matchVol = sp.getBoolean("matchVol", false),
    )

    /** Changes apply to what's playing at once; [save] = false while a band is being dragged (saved when let go). */
    fun update(save: Boolean = true, f: (FxSettings) -> FxSettings) {
        val v = f(_s.value)
        _s.value = v; now = v
        if (save) sp.edit().putBoolean("eqOn", v.eqOn).putString("eqPreset", v.eqPreset).putString("eq", v.eq.joinToString(","))
            .putFloat("boost", v.boost).putBoolean("normalize", v.normalize).putBoolean("matchVol", v.matchVol).apply()
    }

    fun setPreset(key: String) { val p = Eq.preset(key) ?: return; update { it.copy(eqOn = true, eqPreset = key, eq = p.gains.toList()) } }
    fun setBand(i: Int, db: Float, save: Boolean) = update(save) { s ->
        s.copy(eqPreset = "custom", eq = s.eq.toMutableList().also { it[i] = (Math.round(db * 2) / 2f).coerceIn(-Eq.MAX_DB, Eq.MAX_DB) })
    }

    // --- Match volume between songs: each song's loudness as the server measured it (GET /api/analysis) ---
    fun loudness(rel: String): Float? = lufs.getFloat(rel, Float.NaN).takeUnless { it.isNaN() }
    fun rememberLoudness(rel: String, v: Float) {
        if (lufs.all.size > 5000) lufs.edit().clear().apply()   // a few hundred KB at most; measured again when needed
        lufs.edit().putFloat(rel, v).apply()
    }

    companion object {
        /** As on the web: louder than about -14 LUFS comes down to match, quieter stays as it is (never louder). */
        fun levelFor(lufs: Float?): Float = if (lufs == null) 1f else 10f.pow((-14f - lufs) / 20f).coerceIn(0.25f, 1f)
    }
}

/**
 * Runs [FxChain] inside the player, after decoding and before the sound goes out, so it works the same for streams,
 * Data saver streams and downloads, and carries across gapless song changes. 16-bit and float audio; anything else
 * passes by untouched. With every effect off, audio is copied straight through without any processing.
 */
@OptIn(UnstableApi::class)
class SoundProcessor(private val sound: Sound) : BaseAudioProcessor() {
    private var chain: FxChain? = null
    private var distance: com.xo.axdio.party.Distance? = null      // only while someone walks about on the party planet
    private var work = FloatArray(0)
    private var wasActive = false

    override fun onConfigure(f: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat =
        if ((f.encoding == C.ENCODING_PCM_16BIT || f.encoding == C.ENCODING_PCM_FLOAT) && f.channelCount in 1..8 && f.sampleRate > 0) f
        else AudioProcessor.AudioFormat.NOT_SET

    override fun onFlush() {
        val f = inputAudioFormat
        chain = if (f.sampleRate > 0) FxChain(f.sampleRate, f.channelCount) else null
        distance = null
        com.xo.axdio.party.Party.flushed(f.sampleRate)
    }

    override fun onReset() { chain = null; distance = null; work = FloatArray(0) }

    /** The planet of a listening party moves to the music: it looks on here, without touching the sound. */
    private fun look(input: ByteBuffer) {
        val spec = com.xo.axdio.party.Party.spectrum
        if (!spec.on) return
        val f = inputAudioFormat; val fl = f.encoding == C.ENCODING_PCM_FLOAT; val ch = f.channelCount
        val b = input.duplicate().order(ByteOrder.nativeOrder())
        repeat(b.remaining() / f.bytesPerFrame) {
            var v = 0f
            repeat(ch) { v += if (fl) b.getFloat() else b.getShort() / 32768f }
            spec.feed(v / ch)
        }
    }

    override fun queueInput(input: ByteBuffer) {
        val size = input.remaining()
        if (size == 0) return
        val out = replaceOutputBuffer(size)
        look(input)
        val s = sound.now
        val ch = chain
        val far = com.xo.axdio.party.Party.far
        if (far > 0f && distance == null && ch != null) distance = com.xo.axdio.party.Distance(ch.rate, ch.channels)
        else if (far <= 0f && distance?.idle == true) distance = null
        val dist = distance
        if (ch == null || (!s.active && dist == null)) {
            if (wasActive) { ch?.reset(); wasActive = false }
            out.put(input); out.flip(); return
        }
        if (s.active) wasActive = true else if (wasActive) { ch.reset(); wasActive = false }
        val fl = inputAudioFormat.encoding == C.ENCODING_PCM_FLOAT
        val frames = size / inputAudioFormat.bytesPerFrame
        val n = frames * ch.channels
        if (work.size < n) work = FloatArray(n)
        val inp = input.order(ByteOrder.nativeOrder())
        if (fl) for (i in 0 until n) work[i] = inp.getFloat() else for (i in 0 until n) work[i] = inp.getShort() / 32768f
        input.position(input.limit())
        if (s.active) ch.process(work, frames, s)
        dist?.process(work, frames, far)
        if (fl) for (i in 0 until n) out.putFloat(work[i])
        else for (i in 0 until n) out.putShort((work[i] * 32767f).toInt().coerceIn(-32768, 32767).toShort())
        out.flip()
    }
}
