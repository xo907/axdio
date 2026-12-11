package com.xo.axdio.playback

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

class SmartShuffleTest {
    private fun songs(): List<SmartShuffle.Song> =
        (0 until 10).map { SmartShuffle.Song("A", "A1", 0.0) } +
        (0 until 10).map { SmartShuffle.Song("B", "B1", 0.0) } +
        (0 until 10).map { SmartShuffle.Song("C", if (it < 5) "C1" else "C2", 0.0) }

    @Test fun everySongOnceAndTheFirstFirst() {
        for (seed in 0 until 50) {
            val o = SmartShuffle.order(songs(), 7, rand = Random(seed))
            assertEquals(7, o[0])
            assertEquals((0 until 30).toList(), o.sorted())
        }
        val plain = SmartShuffle.order(songs(), -1, smart = false, rand = Random(1))
        assertEquals((0 until 30).toList(), plain.sorted())
        assertEquals(listOf(0, 1), SmartShuffle.order(songs().take(2), 0).toList())
    }

    @Test fun artistsSpreadOut() {
        // A plain shuffle of 3 artists x 10 songs often puts 3+ songs by one artist in a row; the smarter one rarely does.
        fun longestRun(o: IntArray, s: List<SmartShuffle.Song>) = o.toList().zipWithNext().fold(1 to 1) { (best, cur), (a, b) ->
            val c = if (s[a].artist == s[b].artist) cur + 1 else 1; maxOf(best, c) to c }.first
        val s = songs()
        var smart = 0; var plain = 0
        for (seed in 0 until 200) {
            smart += longestRun(SmartShuffle.order(s, -1, rand = Random(seed)), s)
            plain += longestRun(SmartShuffle.order(s, -1, smart = false, rand = Random(seed)), s)
        }
        assertTrue("smart $smart vs plain $plain", smart < plain)
        assertTrue("smart runs average ${smart / 200.0}", smart / 200.0 < 2.6)
    }

    @Test fun oftenSkippedSongsComeLater() {
        val s = (0 until 40).map { SmartShuffle.Song("Artist $it", "", if (it < 10) SmartShuffle.skipRate(9, 0) else 0.0) }
        var skipped = 0.0; var others = 0.0
        for (seed in 0 until 200) {
            val o = SmartShuffle.order(s, -1, rand = Random(seed))
            o.forEachIndexed { pos, i -> if (i < 10) skipped += pos else others += pos }
        }
        assertTrue(skipped / (200 * 10) > others / (200 * 30))
        assertEquals(0.0, SmartShuffle.skipRate(0, 5), 0.0)
        assertEquals(0.5, SmartShuffle.skipRate(3, 2), 1e-9)
    }
}
