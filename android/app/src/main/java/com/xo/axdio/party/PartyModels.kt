package com.xo.axdio.party

import com.xo.axdio.chat.Json
import com.xo.axdio.chat.list
import com.xo.axdio.chat.long
import com.xo.axdio.chat.map
import com.xo.axdio.chat.str
import kotlin.math.abs

/*
 * Listening parties as the server describes them (party_view in server.py), and the arithmetic of staying together:
 * what time it is on the server, and what to do about being a little ahead or behind. No Android in here, so the unit
 * tests cover it (PartyTest).
 */

data class PartyMember(val user: String, val name: String, val avatar: String, val host: Boolean, val keys: Map<String, Any?>?)
/** A song in the party's queue. [id] is the party's own: the same song can be in there twice. */
/** [auto]: similar music that plays when the queue runs out; nobody picked it. */
data class PartyItem(val id: String, val rel: String, val by: String, val auto: Boolean = false)
/** Something that happened: join, leave, play, add, react, chat (encrypted) or system. */
data class PartyEvent(val id: String, val kind: String, val user: String, val at: Double, val emoji: String = "", val rel: String = "", val count: Int = 1,
                      val text: String = "", val v: Long = 0, val iv: String = "", val ct: String = "")
data class PartyState(val rel: String?, val item: String?, val by: String, val playing: Boolean, val pos: Double, val at: Double, val dur: Double) {
    /** Where the song is at a time on the server's clock. */
    fun posAt(now: Double): Double = (pos + if (playing) now - at else 0.0).coerceAtLeast(0.0)
    /** The same for as long as nobody pauses or seeks (the server sends a fresh pos and at every time). */
    val start: Double get() = if (playing) at - pos else -pos
}
/** Votes to skip the song playing: half the party ([need]) skips it. [on]: the host allows voting. */
data class PartySkip(val votes: Int, val need: Int, val mine: Boolean, val on: Boolean) {
    /** How full the Skip button is, 0 to 1. */
    val part: Float get() = if (need <= 0) 0f else (votes.toFloat() / need).coerceIn(0f, 1f)
}
data class LiveParty(val id: String, val code: String, val name: String, val host: String, val members: Int, val rel: String?)

data class PartyView(
    val id: String, val code: String, val name: String, val host: String, val rev: Long, val now: Double, val ended: Boolean, val visible: Boolean,
    val guestsAdd: Boolean, val guestsControl: Boolean, val canControl: Boolean, val canAdd: Boolean, val isHost: Boolean,
    val members: List<PartyMember>, val keyv: Long, val myWrap: Map<String, Any?>?, val wrapped: List<String>, val state: PartyState,
    val planet: List<String>, val queue: List<PartyItem>, val queueLen: Int, val feed: List<PartyEvent>, val reactions: List<String>,
    /** The External songs among them, and the library's that this listener doesn't have, as the server describes them (JSON). */
    val items: Map<String, String>,
    /** Similar music plays when the queue runs out; null on a server that can't (before 2.64). */
    val keepGoing: Boolean? = null,
    /** Voting to skip; null on a server that can't (before 2.101). */
    val skip: PartySkip? = null,
) {
    /** This listener can't skip the song but may vote to. */
    val canVote: Boolean get() = !canControl && state.rel != null && skip?.on == true

    fun member(u: String) = members.firstOrNull { it.user == u }
    fun nameOf(u: String) = member(u)?.name ?: u

    companion object {
        private fun Map<String, Any?>.num(k: String) = (this[k] as? Number)?.toDouble() ?: 0.0
        private fun List<Any?>?.maps(): List<Map<String, Any?>> = @Suppress("UNCHECKED_CAST") (this?.mapNotNull { it as? Map<String, Any?> } ?: emptyList())
        private fun List<Any?>?.strings() = this?.mapNotNull { it as? String } ?: emptyList()

        fun event(f: Map<String, Any?>) = PartyEvent(f.str("id").orEmpty(), f.str("kind").orEmpty(), f.str("user").orEmpty(), f.num("at"), f.str("emoji").orEmpty(),
            f.str("rel").orEmpty(), f.num("count").toInt().coerceAtLeast(1), f.str("text").orEmpty(), f.long("v") ?: 0, f.str("iv").orEmpty(), f.str("ct").orEmpty())

        fun events(m: Map<String, Any?>, key: String): List<PartyEvent> = m.list(key).maps().map(::event)

        fun live(m: Map<String, Any?>): List<LiveParty> = m.list("live").maps().map { p ->
            LiveParty(p.str("id").orEmpty(), p.str("code").orEmpty(), p.str("name").orEmpty(), p.map("host")?.str("display_name").orEmpty(),
                p.num("members").toInt(), p.map("now")?.str("rel"))
        }

        /** A party, or null when the answer isn't one ("left", "ended"). */
        fun of(m: Map<String, Any?>?): PartyView? {
            val id = m?.str("id") ?: return null
            val s = m.map("state") ?: return null
            val perm = m.map("perm") ?: emptyMap()
            return PartyView(id, m.str("code").orEmpty(), m.str("name").orEmpty(), m.str("host").orEmpty(), m.long("rev") ?: 0, m.num("now"), m["ended"] == true, m["visible"] == true,
                perm["add"] == true, perm["control"] == true, m["can_control"] == true, m["can_add"] == true, m["is_host"] == true,
                m.list("members").maps().map { PartyMember(it.str("username").orEmpty(), it.str("display_name") ?: it.str("username").orEmpty(), it.str("avatar").orEmpty(), it["host"] == true, it.map("keys")) },
                m.long("keyv") ?: 0, m.map("my_wrap"), m.list("wrapped").strings(),
                PartyState(s.str("rel"), s.str("item"), s.str("by").orEmpty(), s["playing"] == true, s.num("pos"), s.num("at"), s.num("dur")),
                m.list("planet").strings(), m.list("queue").maps().map { PartyItem(it.str("id").orEmpty(), it.str("r").orEmpty(), it.str("by").orEmpty(), it["auto"] == true) },
                m.num("queue_len").toInt(), events(m, "feed"), m.list("reactions").strings(),
                (m.map("items") ?: emptyMap()).mapNotNull { (k, v) -> if (v is Map<*, *>) k to Json.stringify(v) else null }.toMap(),
                perm["auto"] as? Boolean,
                m.map("skip")?.let { k -> PartySkip(k.num("votes").toInt(), k.num("need").toInt().coerceAtLeast(1), k["mine"] == true, k["on"] != false) })
        }

        private val LINK = Regex("/party/([A-Za-z0-9]{6})(?![A-Za-z0-9])")
        /** The code in what somebody typed or pasted: the code itself, or an invite link. "" when there's none. */
        fun codeIn(text: String): String {
            LINK.find(text)?.let { return it.groupValues[1].uppercase() }
            val c = text.filter { it.isLetterOrDigit() }.uppercase()
            return if (c.length == 6 && c.all { it in 'A'..'Z' || it in '0'..'9' }) c else ""
        }
    }
}

/** The server's clock: of the last answers, the one that came back quickest is the most accurate. Times in milliseconds. */
class PartyClock {
    private val samples = ArrayDeque<Pair<Long, Double>>()
    private var offset = 0.0
    fun add(serverSec: Double, sentMs: Long, gotMs: Long) {
        if (serverSec <= 0) return
        samples.addLast((gotMs - sentMs) to (serverSec * 1000 - (sentMs + gotMs) / 2.0))
        if (samples.size > 12) samples.removeFirst()
        offset = samples.minBy { it.first }.second
    }
    fun now(ms: Long): Double = (ms + offset) / 1000.0
}

/**
 * Keeps the phone's player with the party. A few hundredths of a second are made up by playing very slightly faster or
 * slower (nobody hears it); more than that by jumping. Jumping takes a moment to start sounding, so it aims a little
 * ahead, and learns how much from how it went the last time.
 */
class PartyFollower {
    sealed interface Do {
        data object Nothing : Do
        data class Speed(val v: Float) : Do
        data class Jump(val to: Double) : Do
    }
    var lead = 0.3; private set
    private var speed = 1f
    private var jumpedAt = 0L
    private var learning = false

    /** Where to start or jump to for the party to be heard at [target] once sound comes out. */
    fun aim(target: Double, nowMs: Long): Double { jumpedAt = nowMs; learning = true; speed = 1f; return if (target < 0.5) 0.0 else target + lead }
    fun reset() { speed = 1f; learning = false }

    /** Asked a few times a second while the song is sounding: [pos] is where the phone is, [target] where the party is. */
    fun tick(pos: Double, target: Double, nowMs: Long): Do {
        val off = pos - target
        if (learning) {
            if (nowMs - jumpedAt < 700) return Do.Nothing          // the first moments of a new position aren't reliable
            learning = false
            if (abs(off) < 5) lead = (lead - off * 0.7).coerceIn(0.0, 3.0)
        }
        if (abs(off) > 0.6) {
            if (nowMs - jumpedAt < 2500) return Do.Nothing
            return Do.Jump(aim(target, nowMs))
        }
        val want = when {
            speed != 1f && (abs(off) < 0.015 || (off > 0) == (speed > 1f)) -> 1f       // there, or just past it
            speed == 1f && abs(off) < 0.045 -> 1f
            else -> 1f - (off * 0.4).coerceIn(-0.05, 0.05).let { if (abs(it) < 0.02) (if (it < 0) -0.02 else 0.02) else it }.let { Math.round(it * 50) / 50f }
        }
        if (want == speed) return Do.Nothing
        speed = want
        return Do.Speed(want)
    }
}
