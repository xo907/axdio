package com.xo.axdio.chat

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

/** Attachment rules shared with web/app/chatmedia.js, and a file sent the way ChatMedia uploads it. */
class MediaRulesTest {
    private val fid = "AbCdEfGhIjKlMnOpQrStUv"   // 22 characters, like secrets.token_urlsafe(16)

    private fun ref(extra: Map<String, Any?> = emptyMap()): Map<String, Any?> =
        linkedMapOf<String, Any?>("id" to fid, "k" to "a2V5", "nb" to "bm9uY2U", "n" to 2L, "size" to 900L, "kind" to "image", "mime" to "image/jpeg", "w" to 800L, "h" to 600L) + extra

    @Test fun cleanKeepsAGoodReference() {
        val f = MediaRules.clean(ref(mapOf("thumb" to "data:image/jpeg;base64,AAAA", "dur" to 3.25, "name" to "x".repeat(200))))!!
        assertEquals(fid, f.id); assertEquals(2, f.n); assertEquals("image", f.kind); assertEquals("image/jpeg", f.mime)
        assertEquals(800, f.w); assertEquals(600, f.h); assertEquals(3.25, f.dur, 0.0); assertEquals(120, f.name.length)
        assertEquals("data:image/jpeg;base64,AAAA", f.thumb)
    }

    @Test fun cleanRejectsBrokenReferences() {
        assertNull(MediaRules.clean(null))
        assertNull(MediaRules.clean(ref(mapOf("id" to "short"))))
        assertNull(MediaRules.clean(ref(mapOf("id" to "AbCdEfGhIjKlMnOpQrSt/v"))))
        assertNull(MediaRules.clean(ref(mapOf("k" to ""))))
        assertNull(MediaRules.clean(ref(mapOf("n" to 0L))))
    }

    @Test fun cleanDefangsWhatItShows() {
        val f = MediaRules.clean(ref(mapOf("mime" to "text/html", "kind" to "script", "thumb" to "javascript:alert(1)", "w" to 0L, "h" to -5L,
            "wave" to listOf(-3L, 12L, 99L) + List(70) { 1L })))!!
        assertEquals("application/octet-stream", f.mime)
        assertEquals("file", f.kind)
        assertEquals("", f.thumb)
        assertEquals(4, f.w); assertEquals(1, f.h)
        assertEquals(64, f.wave!!.size); assertEquals(listOf(0, 12, 31), f.wave!!.take(3))
        assertEquals("audio/webm;codecs=opus", MediaRules.safeMime("audio/webm;codecs=opus"))
        assertEquals("application/octet-stream", MediaRules.safeMime("image/svg+xml"))
    }

    @Test fun bubbleSizesMatchTheWeb() {
        assertEquals(260 to 195, MediaRules.fit(800, 600))
        assertEquals(180 to 320, MediaRules.fit(900, 1600))
        assertEquals(260 to 80, MediaRules.fit(4000, 100))   // never thinner than 80
        assertEquals(120 to 320, MediaRules.fit(10, 4000))   // never narrower than 120
    }

    @Test fun voiceWaveform() {
        val w = MediaRules.wave(List(100) { if (it == 50) 0.5 else 0.1 })
        assertEquals(40, w.size)
        assertEquals(31, w.max()); assertEquals(31, w[20])
        assertEquals(6, w[0])
        assertEquals(List(40) { 0 }, MediaRules.wave(emptyList()))
        assertEquals(40, MediaRules.wave(listOf(0.3, 0.6)).size)
    }

    @Test fun labels() {
        assertEquals("0:00", MediaRules.dur(0.0)); assertEquals("1:05", MediaRules.dur(64.6))
        assertEquals("1 KB", MediaRules.size(10)); assertEquals("2.0 MB", MediaRules.size(2L * 1048576)); assertEquals("100 MB", MediaRules.size(100L * 1048576))
        assertEquals("axdio-AbCdEfGh.jpg", MediaRules.saveName(MediaRules.clean(ref())!!))
        assertEquals("a_b.mp4", MediaRules.saveName(MediaRules.clean(ref(mapOf("name" to "a/b.mp4")))!!))
        assertEquals(3, MediaRules.chunks(1025, 512)); assertEquals(2, MediaRules.chunks(1024, 512))
    }

    /** A file cut and encrypted as ChatMedia.upload does, its reference sent inside a message, opened by the receiver. */
    @Test fun sentFileOpensFromItsReference() {
        val chunk = 512
        val file = ByteArray(1300) { (it * 31 + 7).toByte() }
        val n = MediaRules.chunks(file.size.toLong(), chunk)
        val snd = FileCrypto.Sender()
        val cts = (0 until n).map { i -> snd.chunk(fid, i, n, file.copyOfRange(i * chunk, minOf(file.size, (i + 1) * chunk))) }
        assertEquals(chunk + 16, cts[0].size); assertEquals(1300 - 2 * chunk + 16, cts[2].size)   // what the server checks
        val ref = snd.ref(fid, n, chunk, file.size.toLong()).apply { put("kind", "voice"); put("mime", "audio/mp4"); put("dur", 1.5); put("wave", listOf(1L, 2L)) }
        val body = Json.obj(Json.stringify(mapOf("t" to "", "f" to ref)))
        val f = MediaRules.clean(body.map("f"))
        assertNotNull(f)
        val back = (0 until f!!.n).map { FileCrypto.decryptChunk(f.crypt, it, cts[it]) }.reduce { a, b -> a + b }
        assertArrayEquals(file, back)
        assertEquals("voice", f.kind); assertEquals(listOf(1, 2), f.wave)
    }
}
