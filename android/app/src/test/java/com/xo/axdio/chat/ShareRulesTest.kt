package com.xo.axdio.chat

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What "Share" from other apps may send to a chat (ShareRules). */
class ShareRulesTest {
    @Test fun kindsFollowTheSharedType() {
        assertEquals("image", ShareRules.kindOf("image/jpeg"))
        assertEquals("image", ShareRules.kindOf("IMAGE/PNG"))
        assertEquals("video", ShareRules.kindOf("video/mp4"))
        assertEquals("voice", ShareRules.kindOf("audio/x-m4a"))
        assertEquals("", ShareRules.kindOf("application/pdf"))
        assertEquals("", ShareRules.kindOf(null))
    }

    @Test fun audioGoesAsATypeTheAppsCanPlay() {
        assertEquals("audio/mp4", ShareRules.audioMime("audio/x-m4a"))
        assertEquals("audio/mpeg", ShareRules.audioMime("audio/mp3"))
        assertEquals("audio/ogg", ShareRules.audioMime("audio/opus"))
        assertEquals("audio/wav", ShareRules.audioMime("audio/x-wav"))
        assertEquals("audio/webm", ShareRules.audioMime("audio/webm; codecs=opus"))
        assertNull(ShareRules.audioMime("audio/flac"))
        assertNull(ShareRules.audioMime("audio/amr"))
        assertNull(ShareRules.audioMime(""))
        // Whatever it maps to is on MediaRules' list, so the other side will play it.
        listOf("audio/x-m4a", "audio/mp3", "audio/opus", "audio/x-wav", "audio/aac").forEach { assertTrue(MediaRules.isSafeMime(ShareRules.audioMime(it))) }
    }

    @Test fun longAudioIsRefused() {
        assertEquals("", ShareRules.audioProblem(42.0))
        assertEquals("", ShareRules.audioProblem(MediaRules.VOICE_MAX_S.toDouble()))
        assertTrue(ShareRules.audioProblem(MediaRules.VOICE_MAX_S + 5.0).isNotEmpty())
    }

    @Test fun sharedTextSaysThingsOnce() {
        assertEquals("https://x.example/s/1", ShareRules.text(null, " https://x.example/s/1 "))
        assertEquals("A song\nhttps://x.example/s/1", ShareRules.text("A song", "https://x.example/s/1"))
        assertEquals("Listen: A song https://x", ShareRules.text("A song", "Listen: A song https://x"))
        assertEquals("Only a title", ShareRules.text("Only a title", ""))
        assertEquals(4000, ShareRules.text(null, "x".repeat(5000)).length)
    }

    @Test fun shortcutIdsRoundTrip() {
        assertEquals("dm_abc", ShareRules.cidOf(ShareRules.shortcutId("dm_abc")))
        assertEquals("", ShareRules.cidOf("other_dm_abc"))
        assertEquals("", ShareRules.cidOf("chat_"))
        assertEquals("", ShareRules.cidOf(null))
    }
}
