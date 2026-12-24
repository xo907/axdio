package com.xo.axdio.playback

import androidx.media3.common.PlaybackException
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.IOException

class RecoverTest {
    private val net = PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED
    private val bad = PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS

    @Test fun aDroppedConnectionIsTriedAgainLaterAndLater() {
        val r = Recover()
        val waits = (0 until 8).map { (r.decide(net, 0, true, it * 1000L) as Recover.Do.Retry).inMs }
        assertEquals(listOf(1_000L, 2_000, 4_000, 8_000, 15_000, 30_000, 30_000, 30_000), waits)
    }

    @Test fun afterFiveMinutesOfNoConnectionItStops() {
        val r = Recover(giveUpMs = 300_000)
        assertEquals(Recover.Do.Retry(1_000), r.decide(net, 0, true, 10_000))
        assertEquals(Recover.Do.Retry::class, r.decide(net, 0, true, 300_000)::class)
        assertEquals(Recover.Do.Stop, r.decide(net, 0, true, 310_001))
        // Played fine again: it starts over.
        r.fine()
        assertEquals(Recover.Do.Retry(1_000), r.decide(net, 0, true, 900_000))
    }

    @Test fun theServerRestartingIsWaitedFor() {
        assertEquals(Recover.Kind.RETRY, Recover.kind(bad, 502))
        assertEquals(Recover.Kind.RETRY, Recover.kind(bad, 503))
        assertEquals(Recover.Kind.RETRY, Recover.kind(bad, 429))
    }

    @Test fun aSongThatIsGoneOrBrokenIsSkipped() {
        assertEquals(Recover.Kind.SKIP, Recover.kind(bad, 404))
        assertEquals(Recover.Kind.SKIP, Recover.kind(bad, 416))
        assertEquals(Recover.Kind.SKIP, Recover.kind(PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED, 0))
        assertEquals(Recover.Kind.SKIP, Recover.kind(PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED, 0))
        assertEquals(Recover.Kind.SKIP, Recover.kind(PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND, 0))
    }

    @Test fun loadsAreOnlyTriedAgainWhenItCanHelp() {
        // The read-ahead's own retries ask with no player code: only a missing answer or the server's trouble is retried.
        assertEquals(Recover.Kind.RETRY, Recover.kind(0, 0))
        assertEquals(Recover.Kind.RETRY, Recover.kind(0, 503))
        assertEquals(Recover.Kind.SKIP, Recover.kind(0, 404))
        assertEquals(Recover.Kind.STOP, Recover.kind(0, 401))
    }

    @Test fun signedOutStops() {
        assertEquals(Recover.Kind.STOP, Recover.kind(bad, 401))
        assertEquals(Recover.Kind.STOP, Recover.kind(bad, 403))
        assertEquals(Recover.Do.Stop, Recover().decide(bad, 401, true, 0))
    }

    @Test fun skipsStopAtTheEndOrAfterFiveInARow() {
        val r = Recover(maxSkips = 5)
        repeat(5) { assertEquals(Recover.Do.Skip, r.decide(bad, 404, true, 0)) }
        assertEquals(Recover.Do.Stop, r.decide(bad, 404, true, 0))
        r.fine()
        assertEquals(Recover.Do.Skip, r.decide(bad, 404, true, 0))
        assertEquals(Recover.Do.Stop, Recover().decide(bad, 404, false, 0))
    }

    @Test fun aSkipStartsTheConnectionWaitOver() {
        val r = Recover()
        r.decide(net, 0, true, 0); r.decide(net, 0, true, 1)
        r.decide(bad, 404, true, 2)
        assertEquals(Recover.Do.Retry(1_000), r.decide(net, 0, true, 3))
    }

    @Test fun noStatusWithoutAnAnswer() {
        assertEquals(0, Recover.httpStatus(IOException("gone", IOException("deeper"))))
        assertEquals(0, Recover.httpStatus(null))
    }
}
