package com.xo.axdio.playback

import androidx.media3.common.PlaybackException

/**
 * What the player does when a song can't be played, instead of just stopping: the connection dropped or the server
 * is restarting → try again (sooner and sooner back off, at once when the phone is online again); this one song is
 * gone or broken → the next one; signed out or not allowed → stop. Kept apart from the service so it can be tested.
 */
class Recover(private val giveUpMs: Long = 5 * 60_000L, private val maxSkips: Int = 5) {
    sealed class Do {
        data class Retry(val inMs: Long) : Do()
        object Skip : Do()
        object Stop : Do()
    }

    private var tries = 0
    private var skips = 0
    private var failingSince = -1L

    /** A song played properly for a while: everything starts over. */
    fun fine() { tries = 0; skips = 0; failingSince = -1L }

    /** [http] is the server's answer when there was one (0 when not); [hasNext]: a song after this one. */
    fun decide(code: Int, http: Int, hasNext: Boolean, now: Long): Do {
        val kind = kind(code, http)
        if (kind == Kind.STOP) return Do.Stop
        if (kind == Kind.SKIP) {
            tries = 0; failingSince = -1L
            if (!hasNext || skips >= maxSkips) return Do.Stop
            skips++
            return Do.Skip
        }
        if (failingSince < 0) failingSince = now
        if (now - failingSince > giveUpMs) return Do.Stop
        val wait = DELAYS[tries.coerceAtMost(DELAYS.size - 1)]
        tries++
        return Do.Retry(wait)
    }

    enum class Kind { RETRY, SKIP, STOP }

    companion object {
        private val DELAYS = longArrayOf(1_000, 2_000, 4_000, 8_000, 15_000, 30_000)

        fun kind(code: Int, http: Int): Kind = when {
            http == 401 || http == 403 -> Kind.STOP
            http == 404 || http == 410 || http == 416 -> Kind.SKIP
            http >= 500 || http == 408 || http == 429 -> Kind.RETRY
            http in 400..499 -> Kind.SKIP
            code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED ||
                code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT ||
                code == PlaybackException.ERROR_CODE_IO_UNSPECIFIED ||
                code == PlaybackException.ERROR_CODE_TIMEOUT ||
                code == PlaybackException.ERROR_CODE_UNSPECIFIED -> Kind.RETRY
            // The phone's audio output was busy for a moment (a call ending, Bluetooth switching).
            code in 5000..5999 -> Kind.RETRY
            // The file is gone, unreadable, or not audio the phone can play.
            code == PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND || code == PlaybackException.ERROR_CODE_IO_NO_PERMISSION ||
                code == PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE || code == PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS ||
                code in 3000..4999 -> Kind.SKIP
            code == PlaybackException.ERROR_CODE_IO_CLEARTEXT_NOT_PERMITTED -> Kind.STOP
            else -> Kind.RETRY
        }

        /** The HTTP status in the error's causes, or 0. */
        fun httpStatus(e: Throwable?): Int {
            var c = e; var n = 0
            while (c != null && n++ < 8) {
                if (c is androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException) return c.responseCode
                c = c.cause
            }
            return 0
        }
    }
}
