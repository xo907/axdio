package com.xo.axdio.alarm

import java.time.ZoneId
import java.time.ZonedDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AlarmTest {
    private val zone = ZoneId.of("Europe/Berlin")
    private fun at(y: Int, mo: Int, d: Int, h: Int, mi: Int) = ZonedDateTime.of(y, mo, d, h, mi, 0, 0, zone)

    @Test fun onceLaterToday() {
        val s = AlarmSettings(on = true, hour = 7, minute = 30, days = 0)
        assertEquals(at(2026, 12, 7, 7, 30), AlarmSettings.nextFire(s, at(2026, 12, 7, 6, 0)))
    }

    @Test fun onceAlreadyPassedIsTomorrow() {
        val s = AlarmSettings(on = true, hour = 7, minute = 30, days = 0)
        assertEquals(at(2026, 12, 8, 7, 30), AlarmSettings.nextFire(s, at(2026, 12, 7, 7, 30)))   // never "now" itself
        assertEquals(at(2026, 12, 8, 7, 30), AlarmSettings.nextFire(s, at(2026, 12, 7, 22, 0)))
    }

    @Test fun weekdaysSkipTheWeekend() {
        val s = AlarmSettings(on = true, hour = 6, minute = 45, days = 0b0011111)
        // 2026-12-04 is a Friday: after Friday's alarm, the next is Monday.
        assertEquals(at(2026, 12, 7, 6, 45), AlarmSettings.nextFire(s, at(2026, 12, 4, 7, 0)))
        assertEquals(at(2026, 12, 4, 6, 45), AlarmSettings.nextFire(s, at(2026, 12, 4, 6, 0)))
    }

    @Test fun singleDayAWeekAhead() {
        val s = AlarmSettings(on = true, hour = 9, minute = 0, days = 1 shl 6)   // Sundays
        // Sunday 2026-12-06 after 9:00: next Sunday.
        assertEquals(at(2026, 12, 13, 9, 0), AlarmSettings.nextFire(s, at(2026, 12, 6, 9, 1)))
    }

    @Test fun clocksGoingForward() {
        // 2027-03-28 02:30 doesn't exist in Berlin: it rings just after the gap rather than being skipped.
        val s = AlarmSettings(on = true, hour = 2, minute = 30, days = 0)
        val n = AlarmSettings.nextFire(s, at(2027, 3, 28, 0, 0))!!
        assertEquals(28, n.dayOfMonth)
        assertEquals(3, n.hour)
    }

    @Test fun labels() {
        assertEquals("Once", AlarmSettings.daysLabel(0))
        assertEquals("Every day", AlarmSettings.daysLabel(0x7f))
        assertEquals("Weekdays", AlarmSettings.daysLabel(0b0011111))
        assertEquals("Weekends", AlarmSettings.daysLabel(0b1100000))
        assertEquals("in 7 h 12 min", AlarmSettings.untilLabel(0, (7 * 60 + 12) * 60_000L))
        assertEquals("in 25 min", AlarmSettings.untilLabel(0, 25 * 60_000L + 30_000))
        assertEquals("in less than a minute", AlarmSettings.untilLabel(0, 30_000))
        assertEquals("in 1 d 2 h", AlarmSettings.untilLabel(0, 26 * 3_600_000L))
        assertTrue(AlarmSettings(days = 0).once)
    }
}
