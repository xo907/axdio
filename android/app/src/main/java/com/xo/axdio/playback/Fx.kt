package com.xo.axdio.playback

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Sound effects, the same as the web player's (web/app/core.js, FX): a 6-band equalizer (low shelf, four peaks,
 * high shelf at the web's frequencies and Q), "Volume normalization" (a gentle compressor that evens out loud and
 * quiet parts, with the web's settings), volume boost, and a limiter after them so nothing clips.
 * Plain Kotlin with no Android parts, so the unit tests can run it.
 */
object Eq {
    val BANDS = floatArrayOf(60f, 150f, 400f, 1000f, 2400f, 15000f)
    const val Q = 1.05f
    const val MAX_DB = 12f
    val BOOSTS = floatArrayOf(1f, 1.5f, 2f, 3f, 4f, 6f)

    class Preset(val key: String, val label: String, val gains: FloatArray)

    /** Same keys, names and curves as the web player, so the setting means the same everywhere. */
    val PRESETS = listOf(
        Preset("flat", "Flat", floatArrayOf(0f, 0f, 0f, 0f, 0f, 0f)),
        Preset("bass", "Bass Booster", floatArrayOf(6f, 4.5f, 2f, 0f, 0f, 0f)),
        Preset("bassdown", "Bass Reducer", floatArrayOf(-6f, -4f, -2f, 0f, 0f, 0f)),
        Preset("treble", "Treble Booster", floatArrayOf(0f, 0f, 0f, 1.5f, 4f, 6f)),
        Preset("vocal", "Vocal Booster", floatArrayOf(-2f, -1f, 2f, 4f, 3f, 0f)),
        Preset("hiphop", "Hip-Hop", floatArrayOf(5f, 4f, 1f, -1f, 1f, 3f)),
        Preset("electronic", "Electronic", floatArrayOf(4.5f, 3f, 0f, -2f, 2f, 4.5f)),
        Preset("rock", "Rock", floatArrayOf(4f, 2.5f, -1f, -1f, 2f, 4f)),
        Preset("pop", "Pop", floatArrayOf(-1f, 1.5f, 3f, 3f, 1f, -1f)),
        Preset("acoustic", "Acoustic", floatArrayOf(3f, 2f, 1f, 1.5f, 2f, 2.5f)),
        Preset("loud", "Loudness", floatArrayOf(5f, 3f, 0f, -1f, 2.5f, 5f)),
        Preset("night", "Late Night", floatArrayOf(2.5f, 1.5f, 0f, 0f, -1.5f, -3f)),
    )
    fun preset(key: String) = PRESETS.firstOrNull { it.key == key }
}

/** What the effects are set to. Names match the web player's settings (eqOn, eqPreset, eq, boost, normalize, matchVol). */
data class FxSettings(
    val eqOn: Boolean = false,
    val eqPreset: String = "flat",
    val eq: List<Float> = List(6) { 0f },
    val boost: Float = 1f,
    val normalize: Boolean = false,
    val matchVol: Boolean = false,
) {
    val eqActive get() = eqOn && eq.any { it != 0f }
    /** Anything to do at all? When not, audio passes straight through. */
    val active get() = eqActive || boost > 1f || normalize
    val label get() = if (!eqOn) "Off" else Eq.preset(eqPreset)?.label ?: "Custom"
}

/** One biquad filter (Audio EQ Cookbook, as Web Audio defines its BiquadFilterNode), per channel state. */
class Biquad(private val channels: Int) {
    private var b0 = 1.0; private var b1 = 0.0; private var b2 = 0.0; private var a1 = 0.0; private var a2 = 0.0
    private val z1 = DoubleArray(channels); private val z2 = DoubleArray(channels)
    var gain = Float.NaN; private set

    /** kind: 0 = low shelf, 1 = peaking, 2 = high shelf. */
    fun set(kind: Int, freq: Double, q: Double, db: Float, rate: Int) {
        gain = db
        val f = min(freq, rate * 0.45)                     // keep below the top of the range at low sample rates
        val a = 10.0.pow(db / 40.0)
        val w0 = 2 * PI * f / rate
        val cw = cos(w0); val sw = sin(w0)
        val a0: Double
        when (kind) {
            1 -> {
                val al = sw / (2 * q)
                a0 = 1 + al / a
                b0 = (1 + al * a) / a0; b1 = -2 * cw / a0; b2 = (1 - al * a) / a0
                a1 = -2 * cw / a0; a2 = (1 - al / a) / a0
            }
            else -> {
                val al = sw / 2 * sqrt(2.0)                    // shelf slope 1, as in Web Audio
                val sa = 2 * sqrt(a) * al
                val s = if (kind == 0) 1 else -1
                a0 = (a + 1) + s * (a - 1) * cw + sa
                b0 = a * ((a + 1) - s * (a - 1) * cw + sa) / a0
                b1 = s * 2 * a * ((a - 1) - s * (a + 1) * cw) / a0
                b2 = a * ((a + 1) - s * (a - 1) * cw - sa) / a0
                a1 = -s * 2 * ((a - 1) + s * (a + 1) * cw) / a0
                a2 = ((a + 1) + s * (a - 1) * cw - sa) / a0
            }
        }
    }

    fun reset() { z1.fill(0.0); z2.fill(0.0) }

    /** Filters interleaved samples in place. */
    fun run(buf: FloatArray, frames: Int) {
        for (c in 0 until channels) {
            var s1 = z1[c]; var s2 = z2[c]
            var i = c
            repeat(frames) {
                val x = buf[i].toDouble()
                val y = b0 * x + s1
                s1 = b1 * x - a1 * y + s2
                s2 = b2 * x - a2 * y
                buf[i] = y.toFloat()
                i += channels
            }
            // Denormals and runaway state (e.g. after a NaN from a broken decoder) are cleared.
            z1[c] = if (s1.isFinite() && abs(s1) > 1e-25) s1 else 0.0
            z2[c] = if (s2.isFinite() && abs(s2) > 1e-25) s2 else 0.0
        }
    }

    /** Gain of this filter at a frequency, in dB (for the tests and the curve on screen). */
    fun responseDb(freq: Double, rate: Int): Double {
        val w = 2 * PI * freq / rate
        val c1 = cos(w); val s1 = sin(w); val c2 = cos(2 * w); val s2 = sin(2 * w)
        val nr = b0 + b1 * c1 + b2 * c2; val ni = -(b1 * s1 + b2 * s2)
        val dr = 1 + a1 * c1 + a2 * c2; val di = -(a1 * s1 + a2 * s2)
        return 10 * log10((nr * nr + ni * ni) / (dr * dr + di * di))
    }
}

/**
 * The whole chain for one stream format: EQ → (compressor) → gain → limiter. Feed it interleaved float samples
 * (-1..1). Settings can change between calls; the filters keep their state, so changes are smooth enough to drag.
 */
class FxChain(val rate: Int, val channels: Int) {
    val bands = Array(Eq.BANDS.size) { Biquad(channels) }
    private var env = 0.0            // compressor: gain reduction so far, in dB (<= 0)
    private var lim = 1.0            // limiter: current gain (<= 1)
    private var gainNow = Double.NaN // the output gain, eased towards the target so boost changes don't click

    // Compressor as the web player sets up Web Audio's DynamicsCompressor for "Volume normalization": threshold -26 dB,
    // 24 dB knee, ratio 4, 5 ms attack, 300 ms release, with its automatic make-up gain.
    private val thr = -26.0; private val knee = 24.0; private val ratio = 4.0
    private val att = exp(-1.0 / (0.005 * rate)); private val rel = exp(-1.0 / (0.3 * rate))
    private val makeup = 10.0.pow(-(curve(0.0)) * 0.6 / 20)   // Web Audio: (1 / gain at full scale) ^ 0.6
    // Limiter: never above -1 dBFS. Instant attack (no overshoot), 120 ms release like the web's limiter.
    private val ceil = 10.0.pow(-1.0 / 20)
    private val limRel = 1 - exp(-1.0 / (0.12 * rate))
    private val ease = 1 - exp(-1.0 / (0.02 * rate))

    /** The compressor's static curve: output level (dB) minus input level, for an input level in dB. */
    fun curve(x: Double): Double {
        val lo = thr - knee / 2; val hi = thr + knee / 2
        val y = when {
            x <= lo -> x
            x >= hi -> thr + (x - thr) / ratio
            else -> { val d = x - lo; x + (1 / ratio - 1) * d * d / (2 * knee) }
        }
        return y - x
    }

    fun reset() { bands.forEach { it.reset() }; env = 0.0; lim = 1.0; gainNow = Double.NaN }

    fun process(buf: FloatArray, frames: Int, s: FxSettings) {
        val n = frames * channels
        if (s.eqOn || bands.any { it.gain != 0f && !it.gain.isNaN() }) for (i in bands.indices) {
            val db = if (s.eqOn) s.eq.getOrElse(i) { 0f }.coerceIn(-Eq.MAX_DB, Eq.MAX_DB) else 0f
            val b = bands[i]
            if (b.gain != db) b.set(if (i == 0) 0 else if (i == bands.size - 1) 2 else 1, Eq.BANDS[i].toDouble(), Eq.Q.toDouble(), db, rate)
            if (db != 0f) b.run(buf, frames)
        }
        val target = s.boost.coerceIn(1f, 6f) * if (s.normalize) 1.35 else 1.0
        if (gainNow.isNaN()) gainNow = target
        val limit = s.boost > 1f || s.normalize || (s.eqOn && s.eq.any { it > 0f })
        var i = 0
        while (i < n) {
            var peak = 0.0
            for (c in 0 until channels) peak = max(peak, abs(buf[i + c].toDouble()))
            var g = gainNow
            if (s.normalize) {
                val lvl = if (peak > 1e-6) 20 * log10(peak) else -120.0
                val want = curve(lvl)
                env = if (want < env) att * env + (1 - att) * want else rel * env + (1 - rel) * want
                g *= 10.0.pow(env / 20) * makeup
            }
            if (limit) {
                val p = peak * g
                val t = if (p > ceil) ceil / p else 1.0
                lim = if (t < lim) t else lim + (t - lim) * limRel
                g *= lim
            }
            for (c in 0 until channels) buf[i + c] = (buf[i + c] * g).toFloat().coerceIn(-1f, 1f)
            gainNow += (target - gainNow) * ease
            i += channels
        }
    }
}
