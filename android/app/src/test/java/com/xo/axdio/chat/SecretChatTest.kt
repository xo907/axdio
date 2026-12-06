package com.xo.axdio.chat

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SecretChatTest {
    private val members = listOf("kim", "lee")
    private fun dev(id: String) = mapOf<String, Any?>("id" to id, "enc" to "e", "sig" to "s", "cert" to "c", "label" to "Windows PC (Chrome)")
    private val all: (String, Map<String, Any?>?) -> Boolean = { _, _ -> true }

    @Test fun inviteAsksToOpenHere() {
        val st = SecretChat.state("kim", members, "devK", mapOf("lee" to dev("devL")), "Lee", all)
        assertTrue(st.invite); assertFalse(st.ok); assertTrue(st.quiet)
        assertEquals("Lee started a secret chat. Open it to read and reply on this phone.", st.problem)
    }

    @Test fun startedHereWaitsForTheOtherSide() {
        val st = SecretChat.state("kim", members, "devK", mapOf("kim" to dev("devK")), "Lee", all)
        assertTrue(st.here); assertTrue(st.waiting); assertFalse(st.ok); assertTrue(st.quiet)
    }

    @Test fun bothSidesOpenIsUsable() {
        val st = SecretChat.state("kim", members, "devK", mapOf("kim" to dev("devK"), "lee" to dev("devL")), "Lee", all)
        assertTrue(st.ok); assertTrue(st.here); assertEquals("", st.problem)
    }

    @Test fun openOnAnotherDeviceIsHidden() {
        val st = SecretChat.state("kim", members, "devK", mapOf("kim" to dev("devOther"), "lee" to dev("devL")), "Lee", all)
        assertTrue(st.elsewhere); assertFalse(st.here); assertFalse(st.ok); assertFalse(st.quiet)
    }

    @Test fun unverifiedDeviceIsNeverUsable() {
        // Even a chat open on this phone and the other side: a device card not vouched for by its account stops it.
        val st = SecretChat.state("kim", members, "devK", mapOf("kim" to dev("devK"), "lee" to dev("devL")), "Lee") { u, _ -> u != "lee" }
        assertFalse(st.ok); assertFalse(st.quiet)
        assertEquals("This secret chat's device keys can't be verified, so it isn't safe to use.", st.problem)
        // The same for an invite: no "Open here" for keys that can't be checked.
        val inv = SecretChat.state("kim", members, "devK", mapOf("lee" to dev("devL")), "Lee") { _, _ -> false }
        assertFalse(inv.quiet); assertFalse(inv.ok)
    }

    @Test fun lockedPhoneIsNeverHere() {
        val st = SecretChat.state("kim", members, null, mapOf("kim" to dev("devK"), "lee" to dev("devL")), "Lee", null)
        assertFalse(st.here); assertTrue(st.elsewhere)
    }
}
