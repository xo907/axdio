package com.xo.axdio.party

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.log10
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * What the music looks like, for the planet: its record, lights and dancers move to the sound. The player's sound
 * passes by here ([feed], on the audio thread) and [bins] answers what a browser's AnalyserNode would (fftSize 2048,
 * the settings of FX.viz in core.js), so the planet's own beat finding works as it does on the web.
 *
 * The audio thread is ahead of what's heard by what the phone has buffered; [heard] says how much of what was fed has
 * been heard, and the picture is of that moment.
 */
class Spectrum {
    /** Only while the planet is open; otherwise [feed] does nothing. */
    @Volatile var on = false
        set(v) { field = v; if (!v) clear() }
    @Volatile private var fed = 0L
    @Volatile var rate = 44100; private set
    private val ring = FloatArray(SIZE)
    private val re = FloatArray(N); private val im = FloatArray(N)
    private val smooth = FloatArray(N / 2)
    private val window = FloatArray(N) { i -> val x = 2 * PI * i / N; (0.42 - 0.5 * cos(x) + 0.08 * cos(2 * x)).toFloat() }
    private val tw = FloatArray(N) { i -> val a = -2 * PI * (i / 2) / N; (if (i % 2 == 0) cos(a) else sin(a)).toFloat() }

    /** Frames fed since the last [flush] (a new position, or the first song). */
    val frames: Long get() = fed

    fun flush(sampleRate: Int) { if (sampleRate > 0) rate = sampleRate; fed = 0; ring.fill(0f) }
    private fun clear() { smooth.fill(0f) }

    /** One frame of sound, already mixed down to one channel. */
    fun feed(v: Float) { ring[(fed and (SIZE - 1L)).toInt()] = v; fed++ }

    /** Bytes 0..255 for the first [count] frequencies at the frame [heard]. */
    fun bins(heard: Long, count: Int = BINS): ByteArray {
        val out = ByteArray(count)
        val end = heard.coerceIn(0, fed)
        if (end < N || fed - end > SIZE - N) { for (k in smooth.indices) smooth[k] *= 0.72f }
        else {
            for (i in 0 until N) { re[i] = ring[((end - N + i) and (SIZE - 1L)).toInt()] * window[i]; im[i] = 0f }
            fft()
            for (k in smooth.indices) smooth[k] = smooth[k] * 0.72f + sqrt(re[k] * re[k] + im[k] * im[k]) / N * 0.28f
        }
        for (k in 0 until count) {
            val db = if (smooth[k] > 1e-9f) 20 * log10(smooth[k]) else -180f
            out[k] = ((db + 90f) / 68f * 255f).toInt().coerceIn(0, 255).toByte()
        }
        return out
    }

    private fun fft() {
        var j = 0
        for (i in 1 until N) {
            var bit = N shr 1
            while (j and bit != 0) { j = j xor bit; bit = bit shr 1 }
            j = j xor bit
            if (i < j) { val t = re[i]; re[i] = re[j]; re[j] = t }
        }
        var len = 2
        while (len <= N) {
            val half = len / 2; val step = N / len
            for (i in 0 until N step len) for (k in 0 until half) {
                val c = tw[2 * k * step]; val s = tw[2 * k * step + 1]
                val a = i + k; val b = a + half
                val xr = re[b] * c - im[b] * s; val xi = re[b] * s + im[b] * c
                re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi
            }
            len = len shl 1
        }
    }

    companion object {
        const val N = 2048
        /** As many as the planet looks at (a third of the analyser's 1024). */
        const val BINS = 342
        private const val SIZE = 1 shl 17      // about 3 seconds at 44.1 kHz
    }
}
