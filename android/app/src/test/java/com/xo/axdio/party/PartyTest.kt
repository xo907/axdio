package com.xo.axdio.party

import com.xo.axdio.chat.Box
import com.xo.axdio.chat.Crypto
import com.xo.axdio.chat.E2ee
import com.xo.axdio.chat.Identity
import com.xo.axdio.chat.Json
import com.xo.axdio.chat.Pins
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PartyTest {
    private val json = """{"id":"pty_a","code":"ABC234","name":"Friday","host":"ann","me":"ben","rev":7,"now":1000.5,"ended":false,"visible":true,
        "perm":{"add":true,"control":false},"can_control":false,"can_add":true,"is_host":false,
        "members":[{"username":"ann","display_name":"Ann","avatar":"","host":true,"joined":1,"keys":{"enc":"e","sig":"s","fp":"f","v":1}},{"username":"ben","display_name":"Ben","avatar":"","host":false,"joined":2,"keys":null}],
        "keyv":1,"my_wrap":null,"wrapped":["ann"],"state":{"rel":"a/b.flac","item":"i1","by":"ann","playing":true,"pos":12.0,"at":1000.0,"dur":200},"planet":["ann"],
        "queue":[{"id":"i2","r":"@src/9","by":"ben"}],"queue_len":1,"feed":[{"id":"f1","kind":"chat","user":"ann","at":999,"v":1,"iv":"x","ct":"y"},{"id":"f2","kind":"react","user":"ann","at":999.5,"emoji":"🔥"}],
        "reactions":["🔥"],"items":{"@src/9":{"path":"@src/9","title":"Nine"}}}"""

    @Test fun readsAParty() {
        val v = PartyView.of(Json.obj(json))!!
        assertEquals("Ann", v.nameOf("ann")); assertEquals("gone", v.nameOf("gone")); assertNull(v.member("ben")!!.keys)
        assertEquals(14.5, v.state.posAt(1002.5), 1e-9)
        assertEquals(12.0, v.state.copy(playing = false).posAt(1002.5), 1e-9)
        assertEquals(listOf("chat", "react"), v.feed.map { it.kind })
        assertEquals("@src/9", v.queue[0].rel); assertTrue(v.items.getValue("@src/9").contains("Nine"))
        assertTrue(v.canAdd && !v.canControl && !v.isHost)
        // A library song this listener doesn't have comes along the same way.
        val lent = PartyView.of(Json.obj(json.replace("\"items\":{", "\"items\":{\"a/b.flac\":{\"src\":\"_party\",\"lib\":true,\"path\":\"a/b.flac\",\"title\":\"Bee\"},")))!!
        assertEquals(setOf("a/b.flac", "@src/9"), lent.items.keys); assertTrue(lent.items.getValue(lent.state.rel!!).contains("Bee"))
        assertNull(v.keepGoing); assertEquals(false, v.queue[0].auto)
        val auto = PartyView.of(Json.obj(json.replace("\"control\":false}", "\"control\":false,\"auto\":true}").replace("\"by\":\"ben\"}]", "\"by\":\"\",\"auto\":true}]")))!!
        assertEquals(true, auto.keepGoing); assertTrue(auto.queue[0].auto)
        assertNull(PartyView.of(Json.obj("""{"left":true}""")))
    }

    @Test fun readsTheVoteToSkip() {
        val old = PartyView.of(Json.obj(json))!!
        assertNull(old.skip); assertTrue(!old.canVote)          // a server before 2.101: no voting, Next says the host controls playback
        val v = PartyView.of(Json.obj(json.replace("\"items\":{", "\"skip\":{\"votes\":1,\"need\":2,\"mine\":true,\"on\":true},\"items\":{")))!!
        assertEquals(PartySkip(1, 2, true, true), v.skip); assertTrue(v.canVote); assertEquals(0.5f, v.skip!!.part, 1e-6f)
        assertTrue(!v.copy(canControl = true).canVote)          // whoever can skip just skips
        assertTrue(!v.copy(skip = v.skip!!.copy(on = false)).canVote)
        assertTrue(!v.copy(state = v.state.copy(rel = null)).canVote)
        assertEquals(1f, PartySkip(3, 2, false, true).part, 1e-6f); assertEquals(0f, PartySkip(0, 0, false, true).part, 1e-6f)
    }

    @Test fun findsTheCode() {
        assertEquals("ABC234", PartyView.codeIn(" abc 234 "))
        assertEquals("ABC234", PartyView.codeIn("Listen with me https://music.example.com/party/abc234 now"))
        assertEquals("", PartyView.codeIn("ABC")); assertEquals("", PartyView.codeIn("https://example.com/")); assertEquals("", PartyView.codeIn("/party/abcdefgh"))
    }

    @Test fun clockTrustsTheQuickestAnswer() {
        val c = PartyClock()
        c.add(105.0, 100_000, 100_900)      // slow, and lopsided: 450 ms off
        c.add(105.02, 100_000, 100_040)
        assertEquals(106.0, c.now(101_000), 0.001)
    }

    /** A pretend phone: jumping takes [delay] s to sound, and its clock runs at the speed it's told. */
    private fun follow(startOff: Double, delay: Double, seconds: Int): Pair<Double, Int> {
        val f = PartyFollower(); var now = 100_000L; var pos = 50.0 + startOff; var target = 50.0; var speed = 1.0; var silent = 0.0; var jumps = 0
        repeat(seconds * 4) {
            now += 250; target += 0.25
            if (silent > 0) silent -= 0.25 else pos += 0.25 * speed
            if (silent <= 0) when (val d = f.tick(pos, target, now)) {
                is PartyFollower.Do.Speed -> speed = d.v.toDouble()
                is PartyFollower.Do.Jump -> { pos = d.to; silent = delay; speed = 1.0; jumps++ }
                PartyFollower.Do.Nothing -> Unit
            }
        }
        return (pos - target) to jumps
    }

    @Test fun catchesUp() {
        for (off in listOf(0.2, -0.2, 0.5, -0.5, 0.05, -0.05)) { val (left, jumps) = follow(off, 0.5, 40); assertTrue("$off left $left", abs(left) < 0.045); assertEquals(0, jumps) }
        for (delay in listOf(0.25, 1.0, 1.75)) { val (left, jumps) = follow(-20.0, delay, 60); assertTrue("delay $delay left $left", abs(left) < 0.05); assertTrue("$jumps jumps", jumps in 1..3) }
    }

    @Test fun seesTheMusic() {
        val s = Spectrum(); s.on = true; s.flush(44100)
        repeat(44100) { s.feed((sin(2 * PI * 1000 * it / 44100) * 0.5).toFloat()) }
        repeat(8) { s.bins(40000) }
        val b = s.bins(40000).map { it.toInt() and 255 }
        assertEquals((1000 * 2048 / 44100.0).toInt(), b.indexOf(b.max()))
        assertTrue(b.max() > 200 && b[200] < 20)
        repeat(60) { s.bins(0) }
        assertTrue(s.bins(0).all { it.toInt() == 0 })
    }

    @Test fun chatKeyGoesRound() {
        val a = Identity.create(); val b = Identity.create(); val raw = Crypto.rand(32); val ctx = "pty_a|1"
        val wrap = Json.obj(Json.stringify(E2ee.sealFor("ann", a, "ben", b.pub.enc, raw, ctx)))
        val pin = Pins.update(null, a.pub, 1)
        assertTrue(raw.contentEquals(E2ee.openSealed("ben", b, wrap, ctx) { _, sig, data -> Pins.check(pin, sig, data) }))
        val box = Crypto.seal(raw, "hello", "axdio-pchat-v1|pty_a|1|ann")
        assertEquals("hello", String(Crypto.unseal(raw, Box(box.iv, box.ct), "axdio-pchat-v1|pty_a|1|ann")))
    }
}
