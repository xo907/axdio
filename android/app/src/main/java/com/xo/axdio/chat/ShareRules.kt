package com.xo.axdio.chat

/*
 * What "Share" from another app may hand to a chat, without anything Android, so plain JVM tests can check it:
 * which kind of attachment a shared file becomes, which audio types a voice message may carry, how shared text is
 * put together, and the ids the share sheet's chat shortcuts use.
 */
object ShareRules {
    /** At most this many files from one share, like the photo picker in a chat. */
    const val MAX_FILES = 10
    /** How many recent chats are offered in the system share sheet. */
    const val SHORTCUTS = 4
    private const val PREFIX = "chat_"

    /** "image", "video", "voice" (any audio file) or "" for something a chat can't carry. */
    fun kindOf(mime: String?): String {
        val m = mime.orEmpty().lowercase()
        return when {
            m.startsWith("image/") -> "image"
            m.startsWith("video/") -> "video"
            m.startsWith("audio/") -> "voice"
            else -> ""
        }
    }

    /** The type a shared audio file is sent as, from the ones the web player and the app will play
     *  (MediaRules' list), or null when it's a kind of audio they can't play. */
    fun audioMime(mime: String?): String? {
        val m = mime.orEmpty().lowercase().substringBefore(';').trim()
        val mapped = when (m) {
            "audio/mp4", "audio/m4a", "audio/x-m4a", "audio/aac-adts" -> "audio/mp4"
            "audio/mpeg", "audio/mp3", "audio/mpeg3", "audio/x-mpeg", "audio/x-mp3" -> "audio/mpeg"
            "audio/ogg", "audio/opus", "audio/x-opus+ogg", "application/ogg", "audio/vorbis" -> "audio/ogg"
            "audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave" -> "audio/wav"
            "audio/aac", "audio/x-aac" -> "audio/aac"
            "audio/webm" -> "audio/webm"
            else -> return null
        }
        return mapped.takeIf { MediaRules.isSafeMime(it) }
    }

    /** Why a shared audio file of [dur] seconds can't go as a voice message, or "". */
    fun audioProblem(dur: Double): String =
        if (dur > MediaRules.VOICE_MAX_S + 0.5) "Audio can be sent if it's up to ${MediaRules.VOICE_MAX_S / 60} minutes long" else ""

    /** The text of a share: its subject (a page title, say) and its text, without saying the same thing twice. */
    fun text(subject: String?, text: String?): String {
        val s = subject.orEmpty().trim()
        val t = text.orEmpty().trim()
        val out = when {
            s.isEmpty() -> t
            t.isEmpty() -> s
            t.contains(s) -> t
            else -> "$s\n$t"
        }
        return out.take(4000)
    }

    fun shortcutId(cid: String): String = PREFIX + cid
    /** The conversation a Direct Share shortcut stands for, or "" for anything else. */
    fun cidOf(shortcutId: String?): String =
        shortcutId.orEmpty().takeIf { it.startsWith(PREFIX) }?.removePrefix(PREFIX)?.takeIf { it.isNotEmpty() && it.length <= 80 }.orEmpty()
}
