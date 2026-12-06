package com.xo.axdio.playback

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.sin
import kotlin.math.sqrt

class FxTest {
    private val rate = 44100

    private fun sine(freq: Double, amp: Double, frames: Int, ch: Int = 2) =
        FloatArray(frames * ch) { i -> (amp * sin(2 * PI * freq * (i / ch) / rate)).toFloat() }

    private fun rms(b: FloatArray, from: Int = b.size / 2) = sqrt((from until b.size).sumOf { b[it].toDouble() * b[it] } / (b.size - from))

    @Test fun peakingBandHitsItsGainAtItsFrequency() {
        val b = Biquad(1)
        b.set(1, 1000.0, Eq.Q.toDouble(), 6f, rate)
        assertEquals(6.0, b.responseDb(1000.0, rate), 0.01)
        assertTrue(abs(b.responseDb(60.0, rate)) < 0.3)
        assertTrue(abs(b.responseDb(15000.0, rate)) < 0.3)
    }

    @Test fun shelvesReachFullGainAtTheirEnd() {
        val lo = Biquad(1).apply { set(0, 60.0, 1.05, 6f, rate) }
        assertEquals(6.0, lo.responseDb(10.0, rate), 0.2)
        assertEquals(3.0, lo.responseDb(60.0, rate), 0.05)     // a shelf is half way at its frequency
        assertTrue(abs(lo.responseDb(5000.0, rate)) < 0.1)
        val hi = Biquad(1).apply { set(2, 15000.0, 1.05, -3f, rate) }
        assertEquals(-1.5, hi.responseDb(15000.0, rate), 0.05)
        assertTrue(abs(hi.responseDb(200.0, rate)) < 0.05)
    }

    @Test fun flatEqLeavesSoundUntouched() {
        val s = FxSettings(eqOn = true, eq = List(6) { 0f })
        val buf = sine(440.0, 0.5, 4096)
        val copy = buf.copyOf()
        FxChain(rate, 2).process(buf, 4096, s)
        assertTrue(buf.indices.all { buf[it] == copy[it] })
        assertTrue(!s.active)
    }

    @Test fun bassPresetRaisesBassNotTreble() {
        val s = FxSettings(eqOn = true, eqPreset = "bass", eq = Eq.preset("bass")!!.gains.toList())
        val low = sine(60.0, 0.1, 44100); val high = sine(8000.0, 0.1, 44100)
        val before = rms(low); val beforeHi = rms(high)
        FxChain(rate, 2).process(low, 44100, s); FxChain(rate, 2).process(high, 44100, s)
        // +3.8 dB at 60 Hz: the shelf is half way there and the 150 Hz band adds the rest, as in Web Audio.
        assertEquals(3.83, 20 * log10(rms(low) / before), 0.15)
        assertTrue(abs(20 * log10(rms(high) / beforeHi)) < 0.5)
    }

    @Test fun boostNeverClips() {
        val s = FxSettings(boost = 6f, eqOn = true, eq = listOf(12f, 12f, 0f, 0f, 0f, 0f))
        val buf = sine(80.0, 0.9, 44100)
        FxChain(rate, 2).process(buf, 44100, s)
        val peak = buf.fold(0f) { m, v -> max(m, abs(v)) }
        assertTrue("peak $peak", peak <= 0.892f)     // -1 dBFS
    }

    @Test fun boostMakesQuietSoundLouder() {
        val buf = sine(440.0, 0.01, 44100)
        FxChain(rate, 2).process(buf, 44100, FxSettings(boost = 2f))
        assertEquals(2.0, rms(buf) / (0.01 / sqrt(2.0)), 0.05)
    }

    @Test fun normalizationBringsLoudAndQuietCloser() {
        val s = FxSettings(normalize = true)
        val loud = sine(440.0, 0.8, 44100); val quiet = sine(440.0, 0.02, 44100)
        val gapBefore = 20 * log10(0.8 / 0.02)
        FxChain(rate, 2).process(loud, 44100, s); FxChain(rate, 2).process(quiet, 44100, s)
        val gapAfter = 20 * log10(rms(loud) / rms(quiet))
        assertTrue("gap $gapAfter", gapAfter < gapBefore - 10)
    }

    @Test fun compressorCurveMatchesWebAudioSettings() {
        val c = FxChain(rate, 2)
        assertEquals(0.0, c.curve(-60.0), 1e-9)              // well under the knee: untouched
        assertEquals(-26 + 26 / 4.0 - 0.0, c.curve(0.0) + 0.0, 1e-9)   // above: ratio 4 from -26 dB
    }

    @Test fun matchVolumeOnlyBringsLoudSongsDown() {
        assertEquals(1f, Sound.levelFor(null), 0f)
        assertEquals(1f, Sound.levelFor(-20f), 0f)
        assertEquals(0.5012f, Sound.levelFor(-8f), 0.001f)
        assertEquals(0.25f, Sound.levelFor(0f), 0f)
    }

    @Test fun presetsMatchTheWebPlayer() {
        assertEquals(12, Eq.PRESETS.size)
        assertEquals(listOf(60f, 150f, 400f, 1000f, 2400f, 15000f), Eq.BANDS.toList())
        assertEquals(listOf(-2f, -1f, 2f, 4f, 3f, 0f), Eq.preset("vocal")!!.gains.toList())
        assertEquals("Custom", FxSettings(eqOn = true, eqPreset = "custom").label)
        assertEquals("Off", FxSettings().label)
    }
}
