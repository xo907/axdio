package com.xo.axdio

import com.xo.axdio.data.Lyrics
import com.xo.axdio.data.shareId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ModelsTest {
    @Test fun shareIdMatchesServer() {
        // Values from server.py's share_id().
        assertEquals("7CbmfPSRf7A", shareId("t", "Test Artist\\Test Album\\01 Song 1.wav"))
        assertEquals("DRn2t3joEYR", shareId("t", "Ünïcødé/Ñ.flac"))
        assertEquals("7Q3hXVPi34q", shareId("t", "a"))
    }

    @Test fun parsesSyncedLyrics() {
        val l = Lyrics.parse("[ar: x]\n[00:01.50]Hello\n[00:03.2]World\n[01:00.123][01:05.00]Twice", null)!!
        assertTrue(l.synced)
        assertEquals(listOf(1500L, 3200L, 60123L, 65000L), l.lines.map { it.timeMs })
        assertEquals("Hello", l.lines[0].text)
        assertEquals("Twice", l.lines[3].text)
    }

    @Test fun fallsBackToPlainLyrics() {
        val l = Lyrics.parse(null, "one\ntwo")!!
        assertFalse(l.synced)
        assertEquals(2, l.lines.size)
        assertNull(Lyrics.parse("", " "))
    }
}
