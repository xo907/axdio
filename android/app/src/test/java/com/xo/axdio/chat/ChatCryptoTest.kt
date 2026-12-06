package com.xo.axdio.chat

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * The Android app's private-message encryption against the web player's.
 *
 * - [savedWebVectorsOpen]: what the web code made (android/tools/e2ee/webcheck.mjs gen, saved in test resources)
 *   opens here: recovery backups, one-to-one and group messages, reactions, the group's name and history, a photo,
 *   a device link, a secret chat's device keys, a sealed party key and the safety number.
 * - [freshWebVectorsOpen]: the same, made just now from the web code as it is (needs node).
 * - [webOpensKotlinOutput]: everything the other way round, opened by the web code (needs node).
 */
class ChatCryptoTest {
    private val repo: File? = generateSequence(File("").absoluteFile) { it.parentFile }.firstOrNull { File(it, "web/app/social.js").isFile }
    private val tool get() = File(repo, "android/tools/e2ee/webcheck.mjs")

    private fun node(vararg args: String): Pair<Int, String>? = try {
        val p = ProcessBuilder(listOf("node", tool.path) + args).redirectErrorStream(true).start()
        val out = p.inputStream.bufferedReader().readText()
        if (!p.waitFor(120, TimeUnit.SECONDS)) { p.destroy(); null } else p.exitValue() to out
    } catch (e: java.io.IOException) { null }   // no node here

    private fun nodeOk(): Boolean = repo != null && runCatching { ProcessBuilder("node", "--version").start().waitFor() == 0 }.getOrDefault(false)

    @Suppress("UNCHECKED_CAST")
    private fun Any?.m() = this as Map<String, Any?>
    @Suppress("UNCHECKED_CAST")
    private fun Any?.l() = this as List<Any?>

    /* ---- Small pieces ---- */
    @Test fun recoveryKeysRoundTrip() {
        val raw = ByteArray(20) { (it * 13 + 7).toByte() }
        val rk = RecoveryKey.encode(raw)
        assertEquals(39, rk.length)
        assertTrue(RecoveryKey.decode(rk)!!.contentEquals(raw))
        assertTrue(RecoveryKey.decode(rk.lowercase().replace("-", " ").replace('O', '0'))!!.contentEquals(raw))
        assertEquals(null, RecoveryKey.decode("ABCD"))
    }

    @Test fun canonicalJsonMatchesJavaScript() {
        assertEquals("""{"a":[1,"x",null,true],"b":{"c":"\"\\\n\u0001é🎵/"},"z":-5}""",
            Json.canon(linkedMapOf("z" to -5L, "b" to mapOf("c" to "\"\\\n\u0001é🎵/"), "a" to listOf(1L, "x", null, true))))
        val text = """{"b":1,"a":{"y":[2.5,1e-7,1E21],"x":"🎵é"}}"""
        assertEquals("""{"a":{"x":"🎵é","y":[2.5,1e-7,1e+21]},"b":1}""", Json.canon(Json.parse(text)))
        assertEquals("""{"b":1,"a":{"y":[2.5,1e-7,1e+21],"x":"🎵é"}}""", Json.stringify(Json.parse(text)))
    }

    @Test fun signaturesUseWebCryptoFormat() {
        val kp = Crypto.newKeyPair()
        repeat(20) {
            val sig = Crypto.sign(kp.private, "data $it")
            assertEquals(64, B64.dec(sig).size)
            assertTrue(Crypto.verify(Crypto.rawPubB64(kp.public), sig, "data $it"))
            assertFalse(Crypto.verify(Crypto.rawPubB64(kp.public), sig, "data ${it + 1}"))
        }
    }

    @Test fun hkdfMatchesRfc5869() {
        // RFC 5869, test case 3 (no salt, no info), which also covers the empty salt.
        val okm = Crypto.hkdf(ByteArray(22) { 0x0b }, ByteArray(0), "", 42)
        assertEquals("8da4e775a563c18f715f802a063c5a31b8a11f5c5ee1879ec3454e5f3c738d2d9d201395faa4b61a96c8", Crypto.hex(okm))
    }

    @Test fun backupAndLinkRoundTrip() {
        val id = Identity.create().apply { rk = RecoveryKey.create() }
        val b = E2ee.makeBackup(id.rk, id, "kim")
        val back = E2ee.openBackup(id.rk, b, "kim", id.pub.fp)
        assertEquals(id.pub, back.pub)
        assertEquals(id.rk, back.rk)
        assertTrue(runCatching { E2ee.openBackup(RecoveryKey.create(), b, "kim", id.pub.fp) }.isFailure)
        assertTrue(runCatching { E2ee.openBackup(id.rk, b, "lee", id.pub.fp) }.isFailure)
        val eph = Crypto.newKeyPair()
        val r = E2ee.approveLink(id, "L1", Crypto.rawPubB64(eph.public), "kim")
        val got = E2ee.openLink(eph.private, "L1", r.str("x")!!, r.map("blob")!!, "kim")
        assertEquals(id.pub, got.pub)
        assertEquals(id.rk, got.rk)
    }

    /* ---- Web → Android ---- */
    @Test fun savedWebVectorsOpen() {
        val f = javaClass.classLoader!!.getResource("e2ee/web-vectors.json")
        assertNotNull("saved web vectors", f)
        openWebVectors(Json.obj(f!!.readText()))
    }

    @Test fun freshWebVectorsOpen() {
        assumeTrue("node isn't installed", nodeOk())
        val out = File.createTempFile("axdio-web-vectors", ".json").apply { deleteOnExit() }
        val (code, log) = node("gen", out.path)!!
        assertEquals(log, 0, code)
        openWebVectors(Json.obj(out.readText()))
    }

    private fun openWebVectors(v: Map<String, Any?>) {
        val ids = HashMap<String, Identity>(); val pins = HashMap<String, Map<String, Any?>>()
        for ((u, p0) in v.map("people")!!) {
            val p = p0.m()
            val pub = Bundle.of(p.map("pub"))!!
            val id = E2ee.openBackup(p.str("rk")!!, p.map("backup")!!, u, pub.fp)
            assertEquals("$u's identity", pub, id.pub)
            assertEquals(p.str("rk"), id.rk)
            ids[u] = id; pins[u] = Pins.update(null, pub, 0)
        }
        val check = { u: String, sig: String?, data: String -> Pins.check(pins[u], sig, data) }
        val convs = v.map("convs")!!
        val me = "bob"

        fun keyFor(c: Map<String, Any?>, ver: Long): ByteArray {
            val rec = c.list("keys")!!.map { it.m() }.first { it.long("v") == ver }
            assertEquals("key record signed by ${rec.str("by")}", "ok", check(rec.str("by")!!, rec.str("sig"), E2ee.keyData(rec)))
            assertEquals(ids[me]!!.pub.fp, rec.map("fps")!!.str(me))
            return E2ee.unwrapKey(ids[me]!!.enc.private, rec.map("wraps")!!.map(me)!!, c.str("id")!!, ver, me)
        }

        for ((cid, want0) in v.map("expect")!!) {
            val c = convs.map(cid)!!
            if (c.str("kind") == "group") {
                val st = E2ee.groupState(cid, c.list("events")!!.map { it.m() }, c.list("members")!!.map { it.toString() }, check)
                assertTrue(st.problem, st.ok)
                assertEquals(v.list("group_members"), st.members.sorted())
                val t = st.title!!
                val name = String(Crypto.unseal(keyFor(c, t.long("v")!!), Box.of(t.map("title")), E2ee.titleAad(cid, t.long("n")!!)), Charsets.UTF_8)
                assertEquals(v.str("group_name"), name)
                assertEquals("unchained", false, E2ee.groupState(cid, c.list("events")!!.map { it.m() }.drop(1), c.list("members")!!.map { it.toString() }, check).ok)
            }
            val got = ArrayList<Map<String, Any?>>()
            for (m0 in c.list("messages")!!) {
                val m = m0.m()
                val body = E2ee.decryptMessage(keyFor(c, m.long("v")!!), cid, m)
                val data = E2ee.msgData(cid, m.str("id")!!, m.str("sender")!!, m.long("v")!!, m.str("iv")!!, m.str("ct")!!)
                assertEquals("message signature", "ok", check(m.str("sender")!!, m.str("sig"), data))
                assertEquals("someone else's key", "unknown", check(if (m.str("sender") == "alice") "bob" else "alice", m.str("sig"), data))
                assertTrue(body["at"] is Long)
                if (body.containsKey("re")) { assertEquals("🔥", body.map("re")!!.str("e")); continue }
                got.add(linkedMapOf("id" to m["id"], "from" to m["sender"], "body" to body.filterKeys { it != "at" }))
            }
            val want = want0.l().map { w -> w.m().let { linkedMapOf("id" to it["id"], "from" to it["from"], "body" to it["body"]) } }
            assertEquals(Json.canon(want), Json.canon(got))
            // A tampered message doesn't open.
            val m = c.list("messages")!!.first().m()
            assertTrue(runCatching { E2ee.decryptMessage(keyFor(c, m.long("v")!!), cid, m + ("sender" to "carol")) }.isFailure)
        }

        // The photo.
        val file = v.map("file")!!; val ref = file.map("ref")!!
        val bytes = file.list("chunks")!!.mapIndexed { i, ch -> FileCrypto.decryptChunk(ref, i, B64.dec(ch as String)) }.reduce { a, b -> a + b }
        assertEquals(file.long("size")!!.toInt(), bytes.size)
        assertEquals(file.str("sha256"), Crypto.hex(Crypto.sha256(bytes)))
        assertTrue(runCatching { FileCrypto.decryptChunk(ref, 1, B64.dec(file.list("chunks")!![0] as String)) }.isFailure)

        // Device linking.
        val link = v.map("link")!!
        assertEquals(link.str("code"), E2ee.linkCode(link.str("pub")!!))
        val eph = Crypto.fromJwk(link.map("eph"))
        assertEquals(link.str("pub"), Crypto.rawPubB64(eph.public))
        val linked = E2ee.openLink(eph.private, link.str("id")!!, link.str("x")!!, link.map("blob")!!, "alice")
        assertEquals(ids["alice"]!!.pub, linked.pub)
        assertEquals(ids["alice"]!!.rk, linked.rk)

        // Safety number, both ways round.
        val sn = v.map("safety")!!.str("alice_bob")
        assertEquals(sn, E2ee.safetyNumber("alice", ids["alice"]!!.pub.fp, "bob", ids["bob"]!!.pub.fp))
        assertEquals(sn, E2ee.safetyNumber("bob", ids["bob"]!!.pub.fp, "alice", ids["alice"]!!.pub.fp))

        // The party key sealed for bob.
        val sealed = v.map("sealed")!!
        assertEquals(sealed.str("raw"), B64.enc(E2ee.openSealed("bob", ids["bob"]!!, sealed.map("w")!!, sealed.str("ctx")!!, check)))
        assertTrue(runCatching { E2ee.openSealed("bob", ids["bob"]!!, sealed.map("w")!!, "pt_other|1", check) }.isFailure)

        // The secret chat: each browser's device card is vouched for by its account, the key record by the sender's device.
        val sc = convs.map(v.str("secret")!!)!!
        val devs = sc.map("devices")!!
        for ((u, d) in devs) assertEquals("$u's device card", "ok", check(u, d.m().str("cert"), E2ee.certData(u, d.m())))
        val rec = sc.list("keys")!!.first().m()
        val dev = devs.map(rec.str("by")!!)!!
        assertEquals(dev.str("id"), rec.str("dev"))
        assertTrue("device signature", Crypto.verify(dev.str("sig"), rec.str("dsig"), E2ee.dkeyData(rec)))
        assertEquals("ok", check(rec.str("by")!!, rec.str("sig"), E2ee.keyData(rec)))
        for ((u, d) in devs) assertEquals(E2ee.devFp(d.m().str("enc")!!, d.m().str("sig")!!), rec.map("fps")!!.str(u))
    }

    /* ---- Android → web ---- */
    @Test fun webOpensKotlinOutput() {
        assumeTrue("node isn't installed", nodeOk())
        val out = File.createTempFile("axdio-kotlin-vectors", ".json").apply { deleteOnExit() }
        out.writeText(Json.stringify(kotlinVectors()))
        val (code, log) = node("verify", out.path)!!
        assertEquals(log, 0, code)
        assertTrue(log, log.contains("checks passed"))
    }

    private fun kotlinVectors(): Map<String, Any?> {
        val names = listOf("kim", "lee", "max")
        val ids = names.associateWith { Identity.create().apply { rk = RecoveryKey.create() } }
        val people = names.associateWith { u -> linkedMapOf("rk" to ids[u]!!.rk, "backup" to E2ee.makeBackup(ids[u]!!.rk, ids[u]!!, u), "pub" to ids[u]!!.pub.toMap()) }
        fun rcpt(vararg us: String) = us.associateWith { E2ee.Recipient(ids[it]!!.pub.enc, ids[it]!!.pub.fp) }
        fun msg(key: ByteArray, cid: String, from: String, v: Long, body: Map<String, Any?>) =
            E2ee.encryptMessage(key, cid, from, v, ids[from]!!, body).apply { put("sender", from) }
        fun body(m: Map<String, Any?>, b: Map<String, Any?>) = linkedMapOf("id" to m["id"], "body" to b)

        // One to one, with a song, a reaction, a reply and a photo.
        val dm = "dm_k1"
        val (dkRec, dk) = E2ee.newKeyRecord(dm, 1, "kim", ids["kim"]!!, rcpt("kim", "lee"), 0)
        // lee opens the key kim made and replies with it.
        val leeKey = E2ee.unwrapKey(ids["lee"]!!.enc.private, dkRec.map("wraps")!!.map("lee")!!, dm, 1, "lee")
        assertTrue(leeKey.contentEquals(dk))
        val b1 = mapOf("t" to "Hello from the Android app ✓ \"quoted\" \\ and\nnew lines, emoji 🎶 ünïcödé")
        val b2 = linkedMapOf("t" to "This one", "a" to linkedMapOf("k" to "album", "key" to "neon coast|night drive", "title" to "Night Drive"))
        val m1 = msg(dk, dm, "kim", 1, b1); val m2 = msg(dk, dm, "kim", 1, b2)
        val re = msg(dk, dm, "kim", 1, mapOf("re" to mapOf("id" to m1["id"], "e" to "🔥")))
        val b3 = mapOf("t" to "Got it")
        val m3 = msg(leeKey, dm, "lee", 1, b3)
        val photo = ByteArray(2500) { (it * 7 + 3).toByte() }
        val fid = "fk" + "x".repeat(20)
        val snd = FileCrypto.Sender()
        val n = 3
        val chunks = (0 until n).map { i -> B64.enc(snd.chunk(fid, i, n, photo.copyOfRange(i * 1000, minOf(photo.size, (i + 1) * 1000)))) }
        val ref = snd.ref(fid, n, 1000, photo.size.toLong())
        val b4 = mapOf("t" to "", "f" to LinkedHashMap(ref).apply { put("kind", "image"); put("mime", "image/jpeg"); put("w", 10L); put("h", 10L) })
        val m4 = msg(dk, dm, "kim", 1, b4)

        // A group: kim makes it with lee and max and names it, max leaves, lee makes the next key and writes.
        val gid = "gr_" + B64.enc(Crypto.rand(16))
        val events = ArrayList<Map<String, Any?>>()
        events += E2ee.newEvent(gid, events, "kim", ids["kim"]!!, mapOf("t" to "create", "members" to listOf("kim", "lee", "max")))
        val (g1, gk1) = E2ee.newKeyRecord(gid, 1, "kim", ids["kim"]!!, rcpt("kim", "lee", "max"), events.size)
        events += E2ee.newEvent(gid, events, "kim", ids["kim"]!!, mapOf("t" to "title", "v" to 1L, "title" to Crypto.seal(gk1, "Kotlin crew", E2ee.titleAad(gid, events.size.toLong())).toMap()))
        val gm1 = msg(gk1, gid, "kim", 1, mapOf("t" to "Group hello from Kotlin"))
        events += E2ee.newEvent(gid, events, "max", ids["max"]!!, mapOf("t" to "leave"))
        val (g2, gk2) = E2ee.newKeyRecord(gid, 2, "lee", ids["lee"]!!, rcpt("kim", "lee"), events.size)
        val gm2 = msg(gk2, gid, "lee", 2, mapOf("t" to "Lee, after Max left"))
        assertTrue(E2ee.groupState(gid, events, listOf("kim", "lee")) { u, s, d -> Pins.check(Pins.update(null, ids[u]!!.pub, 0), s, d) }.ok)
        // The app's group changes (ChatStore.addMember/removeMember): lee adds max back, a "remove" by lee (not the
        // admin) changes nothing, kim (the admin) removes max. Kept to this phone's check, the web cross-check stays as it is.
        run {
            val chk: (String, String?, String) -> String = { u, s, d -> Pins.check(Pins.update(null, ids[u]!!.pub, 0), s, d) }
            val ev = ArrayList(events)
            ev += E2ee.newEvent(gid, ev, "lee", ids["lee"]!!, mapOf("t" to "add", "user" to "max"))
            assertEquals(listOf("kim", "lee", "max"), E2ee.groupState(gid, ev, listOf("kim", "lee", "max"), chk).members)
            ev += E2ee.newEvent(gid, ev, "lee", ids["lee"]!!, mapOf("t" to "remove", "user" to "max"))
            assertTrue(E2ee.groupState(gid, ev, listOf("kim", "lee", "max"), chk).ok)
            ev += E2ee.newEvent(gid, ev, "kim", ids["kim"]!!, mapOf("t" to "remove", "user" to "max"))
            val st = E2ee.groupState(gid, ev, listOf("kim", "lee"), chk)
            assertTrue(st.ok); assertEquals("kim", st.admin); assertEquals(listOf("kim", "lee"), st.members)
            // An add signed with the wrong key isn't trusted.
            val forged = LinkedHashMap(E2ee.newEvent(gid, ev, "lee", ids["kim"]!!, mapOf("t" to "add", "user" to "max")))
            assertEquals(false, E2ee.groupState(gid, ev + forged, listOf("kim", "lee", "max"), chk).ok)
        }

        // Linking: a new browser for kim made this key pair; kim's phone approves.
        val eph = Crypto.newKeyPair()
        val approved = E2ee.approveLink(ids["kim"]!!, "lnkK", Crypto.rawPubB64(eph.public), "kim")
        // A party key kim seals for lee; kim's phone's device card for secret chats.
        val praw = Crypto.rand(32)
        val sealed = E2ee.sealFor("kim", ids["kim"]!!, "lee", ids["lee"]!!.pub.enc, praw, "pt_k|1")
        val d = Crypto.newKeyPair(); val ds = Crypto.newKeyPair()
        val dev = DeviceKeys("devK", d.private, Crypto.rawPubB64(d.public), ds.private, Crypto.rawPubB64(ds.public))

        val groupExpect = linkedMapOf("name" to "Kotlin crew", "members" to listOf("kim", "lee"), "messages" to listOf(body(gm1, mapOf("t" to "Group hello from Kotlin")), body(gm2, mapOf("t" to "Lee, after Max left"))))
        return linkedMapOf(
            "people" to people,
            "convs" to linkedMapOf(
                dm to linkedMapOf("id" to dm, "kind" to "dm", "members" to listOf("kim", "lee"), "keys" to listOf(dkRec), "messages" to listOf(m1, m2, re, m3, m4)),
                gid to linkedMapOf("id" to gid, "kind" to "group", "members" to listOf("kim", "lee"), "events" to events, "keys" to listOf(g1, g2), "messages" to listOf(gm1, gm2)),
            ),
            "expect" to linkedMapOf(
                "lee" to linkedMapOf(
                    dm to linkedMapOf("messages" to listOf(body(m1, b1), body(m2, b2), body(m3, b3), body(m4, b4)), "reactions" to listOf(mapOf("id" to m1["id"], "from" to "kim", "e" to "🔥"))),
                    gid to groupExpect),
                "kim" to linkedMapOf(gid to groupExpect),
            ),
            "file" to linkedMapOf("ref" to ref, "chunks" to chunks, "sha256" to Crypto.hex(Crypto.sha256(photo)), "conv" to dm, "reader" to "lee"),
            "sealed" to linkedMapOf("to" to "lee", "ctx" to "pt_k|1", "w" to sealed, "raw" to B64.enc(praw)),
            "safety" to linkedMapOf("lee" to mapOf("kim" to E2ee.safetyNumber("lee", ids["lee"]!!.pub.fp, "kim", ids["kim"]!!.pub.fp))),
            "device" to linkedMapOf("user" to "kim", "reader" to "lee", "card" to dev.card("kim", ids["kim"]!!, KeyVault.DEVICE_LABEL)),
            "link" to linkedMapOf("user" to "kim", "id" to "lnkK", "pub" to Crypto.rawPubB64(eph.public), "eph" to Crypto.jwk(eph, listOf("deriveBits")),
                "x" to approved["x"], "blob" to approved["blob"]),
        )
    }
}
