package com.xo.axdio.party

import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.pow

/**
 * How far away the music is on the party planet: at the speakers it's as it is, and walking away it gets quieter and
 * duller with more echo, but never silent. The web player does the same with Web Audio (FX.distance in core.js).
 * Runs on the audio thread; the echo is a small Schroeder/Freeverb room (combs side by side, then two all-passes).
 */
class Distance(private val rate: Int, private val channels: Int) {
    private class Comb(size: Int) {
        private val buf = FloatArray(size); private var i = 0; private var damp = 0f
        fun next(x: Float, back: Float): Float { val y = buf[i]; damp = y * 0.62f + damp * 0.38f; buf[i] = x + damp * back; if (++i == buf.size) i = 0; return y }
    }
    private class Pass(size: Int) {
        private val buf = FloatArray(size); private var i = 0
        fun next(x: Float): Float { val b = buf[i]; buf[i] = x + b * 0.5f; if (++i == buf.size) i = 0; return b - x }
    }
    private fun size(at44: Int) = (at44.toLong() * rate / 44100).toInt().coerceAtLeast(1)
    private val sides = minOf(channels, 2)
    private val combs = Array(sides) { s -> intArrayOf(1116, 1277, 1422, 1617).map { Comb(size(it + s * 23)) }.toTypedArray() }
    private val passes = Array(sides) { s -> intArrayOf(556, 225).map { Pass(size(it + s * 23)) }.toTypedArray() }
    private val pre = FloatArray(size(1323)); private var preAt = 0       // 30 ms before the echo starts
    private val low1 = FloatArray(channels); private val low2 = FloatArray(channels)
    private var sendLow = 0f
    private val sendA = 1 - exp(-2 * PI * 3200 / rate).toFloat()
    private val ease = 1 - exp(-1.0 / (0.22 * rate / STEP)).toFloat()     // moves as gently as on the web
    private var now = 0f

    /** Nothing to do: at the speakers, and the echo has been eased out. */
    val idle: Boolean get() = now < 0.0005f

    /** [buf]: interleaved samples; [to]: 0 (at the speakers) to 1 (as far as one can go). */
    fun process(buf: FloatArray, frames: Int, to: Float) {
        var f = 0
        while (f < frames) {
            now += (to.coerceIn(0f, 1f) - now) * ease
            val dry = 1 - 0.62f * now; val wet = 0.5f * now
            // Two gentle low-passes in a row, from "everything" down to about 1 kHz.
            val cut = 20000.0 * 0.05.pow(now.toDouble())
            val a = (1 - exp(-2 * PI * cut * 1.55 / rate)).toFloat(); val open = (now * 12).coerceAtMost(1f)
            val end = minOf(frames, f + STEP)
            while (f < end) {
                val o = f * channels
                var mono = 0f
                for (c in 0 until channels) mono += buf[o + c]
                sendLow += (mono / channels - sendLow) * sendA
                val x = pre[preAt] * 0.11f; pre[preAt] = sendLow; if (++preAt == pre.size) preAt = 0
                for (c in 0 until channels) {
                    val v = buf[o + c]
                    low1[c] += (v - low1[c]) * a; low2[c] += (low1[c] - low2[c]) * a
                    var y = (v + (low2[c] - v) * open) * dry
                    if (c < sides) { var e = 0f; for (k in combs[c]) e += k.next(x, 0.84f); for (k in passes[c]) e = k.next(e); y += e * wet * ECHO }
                    buf[o + c] = y
                }
                f++
            }
        }
    }

    private companion object { const val STEP = 32; const val ECHO = 0.8f }
}
