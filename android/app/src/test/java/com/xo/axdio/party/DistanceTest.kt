package com.xo.axdio.party

import org.junit.Assert.*
import org.junit.Test
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import kotlin.math.sqrt

/** The music fading with distance on the party planet. */
class DistanceTest {
    private val rate = 44100
    private fun tone(hz: Double, frames: Int, ch: Int = 2) = FloatArray(frames * ch) { i -> (0.5 * sin(2 * PI * hz * (i / ch) / rate)).toFloat() }
    private fun rms(b: FloatArray, from: Int = 0) = sqrt(b.drop(from).sumOf { (it * it).toDouble() } / (b.size - from))
    private fun after(hz: Double, far: Float): Double { val b = tone(hz, rate * 3); Distance(rate, 2).process(b, rate * 3, far); return rms(b, rate * 4) }

    @Test fun nearIsUntouched() {
        val b = tone(440.0, 4096); val was = b.copyOf(); val d = Distance(rate, 2)
        d.process(b, 4096, 0f); assertArrayEquals(was, b, 1e-6f); assertTrue(d.idle)
    }

    @Test fun furtherIsQuieterAndDullerButNeverSilent() {
        val lows = listOf(0f, .33f, .66f, 1f).map { after(220.0, it) }; val highs = listOf(0f, .33f, .66f, 1f).map { after(8000.0, it) }
        println("low $lows high $highs")
        assertTrue(lows.zipWithNext().all { (a, b) -> b < a }); assertTrue(highs.zipWithNext().all { (a, b) -> b < a })
        assertTrue("still there", lows[3] > lows[0] * 0.25); assertTrue("duller", highs[3] / highs[0] < 0.3 * lows[3] / lows[0])
    }

    @Test fun echoesAndDiesAway() {
        val d = Distance(rate, 2); d.process(FloatArray(rate * 2), rate, 1f); d.process(tone(440.0, rate), rate, 1f)
        val quiet = FloatArray(rate * 8); d.process(quiet, rate * 4, 1f)
        val early = rms(quiet.copyOfRange(rate / 5, rate / 2)); val late = rms(quiet.copyOfRange(rate * 7, rate * 8)); println("echo $early then $late")
        assertTrue("an echo", early > 0.005); assertTrue("that ends", late < early / 50)
    }

    @Test fun noClicksAndNoRunaway() {
        val d = Distance(rate, 2); val b = tone(200.0, rate * 2); var last = 0f; var step = 0f
        for (k in 0 until 20) { val part = b.copyOfRange(k * b.size / 20 / 2 * 2, (k + 1) * b.size / 20 / 2 * 2); d.process(part, part.size / 2, if (k % 2 == 0) 1f else 0f)
            for (i in part.indices step 2) { step = maxOf(step, abs(part[i] - last)); last = part[i]; assertTrue(abs(part[i]) < 1f) } }
        assertTrue("jump of $step", step < 0.05f)
        val loud = FloatArray(rate * 20) { if ((it / 200) % 2 == 0) 0.9f else -0.9f }; d.process(loud, rate * 10, 1f); assertTrue(loud.all { it.isFinite() && abs(it) < 1.5f })
        val mono = tone(300.0, 2000, 1); Distance(rate, 1).process(mono, 2000, .5f); val six = tone(300.0, 2000, 6); Distance(48000, 6).process(six, 2000, .5f); assertTrue(six.all { it.isFinite() })
    }
}
