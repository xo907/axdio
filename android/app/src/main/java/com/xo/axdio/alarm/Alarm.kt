package com.xo.axdio.alarm

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import com.xo.axdio.MainActivity
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** What the alarm plays. [playlist] is the playlist's name when [kind] is PLAYLIST. */
enum class WakeKind(val key: String, val label: String) {
    LIKED("liked", "Liked Songs"),
    PLAYLIST("playlist", "A playlist"),
    LIBRARY("library", "Your whole library"),
    LAST("last", "What you were listening to"),
}

/**
 * The alarm, as set in Settings → Alarm. [days] has a bit per weekday (bit 0 = Monday … bit 6 = Sunday); none = once.
 * [rampSec] is how long the music takes to reach full volume (0 = at once). [snoozeMin] is the snooze length.
 */
data class AlarmSettings(
    val on: Boolean = false,
    val hour: Int = 7,
    val minute: Int = 0,
    val days: Int = 0b0011111,
    val kind: WakeKind = WakeKind.LIKED,
    val playlist: String = "",
    val shuffle: Boolean = true,
    val rampSec: Int = 60,
    val snoozeMin: Int = 9,
) {
    val once get() = (days and 0x7f) == 0
    fun hasDay(d: DayOfWeek) = (days and (1 shl (d.value - 1))) != 0

    /** What it plays, in a few words ("Liked Songs", "Playlist: Morning"). */
    val wakeLabel get() = if (kind == WakeKind.PLAYLIST) "Playlist: $playlist" else kind.label

    companion object {
        val RAMPS = listOf(0, 30, 60, 120, 300, 600)
        val SNOOZES = listOf(5, 9, 10, 15, 20, 30)
        fun rampLabel(s: Int) = when { s == 0 -> "Off"; s < 60 -> "$s seconds"; s == 60 -> "1 minute"; else -> "${s / 60} minutes" }

        /** The next time the alarm goes off after [now] (never [now] itself), or null when no day is left (can't happen). */
        fun nextFire(s: AlarmSettings, now: ZonedDateTime): ZonedDateTime? {
            for (add in 0..7) {
                val day: LocalDate = now.toLocalDate().plusDays(add.toLong())
                if (!s.once && !s.hasDay(day.dayOfWeek)) continue
                // atZone moves a time that doesn't exist (the hour skipped when clocks go forward) to just after the gap.
                val at = LocalDateTime.of(day, java.time.LocalTime.of(s.hour, s.minute)).atZone(now.zone)
                if (at.isAfter(now)) return at
            }
            return null
        }

        /** "Weekdays", "Every day", "Mon, Wed, Fri", "Once". */
        fun daysLabel(days: Int): String = when (days and 0x7f) {
            0 -> "Once"
            0x7f -> "Every day"
            0b0011111 -> "Weekdays"
            0b1100000 -> "Weekends"
            else -> DayOfWeek.values().filter { (days and (1 shl (it.value - 1))) != 0 }
                .joinToString(", ") { it.getDisplayName(java.time.format.TextStyle.SHORT, java.util.Locale.getDefault()) }
        }

        /** "in 7 h 12 min", "in 25 min", "in less than a minute". */
        fun untilLabel(fromMs: Long, toMs: Long): String {
            val min = ((toMs - fromMs) / 60_000).coerceAtLeast(0)
            val h = min / 60; val m = min % 60
            return when {
                min == 0L -> "in less than a minute"
                h == 0L -> "in $m min"
                h >= 24 -> "in ${h / 24} d ${h % 24} h"
                m == 0L -> "in $h h"
                else -> "in $h h $m min"
            }
        }
    }
}

/** Keeps the alarm (on this phone only) and hands it to Android's alarm clock. */
object Alarms {
    const val ACTION_FIRE = "com.xo.axdio.alarm.FIRE"
    const val ACTION_SNOOZE = "com.xo.axdio.alarm.SNOOZE"
    const val ACTION_STOP = "com.xo.axdio.alarm.STOP"
    const val ACTION_KEEP = "com.xo.axdio.alarm.KEEP"
    const val ACTION_CANCEL_SNOOZE = "com.xo.axdio.alarm.CANCEL_SNOOZE"
    const val EXTRA_SNOOZED = "snoozed"

    private val _settings = MutableStateFlow(AlarmSettings())
    val settings: StateFlow<AlarmSettings> = _settings.asStateFlow()
    /** When the alarm next goes off (epoch ms), the snooze included; 0 = not set. */
    private val _next = MutableStateFlow(0L)
    val next: StateFlow<Long> = _next.asStateFlow()
    /** When a snoozed alarm goes off again (epoch ms); 0 = not snoozed. */
    private val _snoozeAt = MutableStateFlow(0L)
    val snoozeAt: StateFlow<Long> = _snoozeAt.asStateFlow()
    private var loaded = false

    private fun sp(c: Context) = c.getSharedPreferences("alarm", Context.MODE_PRIVATE)

    fun load(c: Context): AlarmSettings {
        if (loaded) return _settings.value
        val p = sp(c)
        _settings.value = AlarmSettings(
            on = p.getBoolean("on", false), hour = p.getInt("hour", 7), minute = p.getInt("minute", 0),
            days = p.getInt("days", 0b0011111),
            kind = WakeKind.entries.firstOrNull { it.key == p.getString("kind", null) } ?: WakeKind.LIKED,
            playlist = p.getString("playlist", "").orEmpty(), shuffle = p.getBoolean("shuffle", true),
            rampSec = p.getInt("ramp", 60), snoozeMin = p.getInt("snooze", 9),
        )
        _snoozeAt.value = p.getLong("snoozeAt", 0L).takeIf { it > System.currentTimeMillis() } ?: 0L
        _next.value = _snoozeAt.value.takeIf { it > 0 } ?: p.getLong("next", 0L)
        loaded = true
        return _settings.value
    }

    fun update(c: Context, f: (AlarmSettings) -> AlarmSettings) {
        val s = f(load(c))
        _settings.value = s
        sp(c).edit().putBoolean("on", s.on).putInt("hour", s.hour).putInt("minute", s.minute).putInt("days", s.days)
            .putString("kind", s.kind.key).putString("playlist", s.playlist).putBoolean("shuffle", s.shuffle)
            .putInt("ramp", s.rampSec).putInt("snooze", s.snoozeMin).apply()
        schedule(c)
    }

    /** Exact alarms need a permission on Android 12; on 13 and later Axdio has it as an alarm clock. */
    fun canExact(c: Context): Boolean = Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
        c.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()

    private fun pending(c: Context, snoozed: Boolean): PendingIntent = PendingIntent.getBroadcast(c, if (snoozed) 2 else 1,
        Intent(c, AlarmReceiver::class.java).setAction(ACTION_FIRE).putExtra(EXTRA_SNOOZED, snoozed),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun setAt(c: Context, atMs: Long, snoozed: Boolean) {
        val am = c.getSystemService(AlarmManager::class.java)
        val show = PendingIntent.getActivity(c, 7, Intent(c, MainActivity::class.java).setAction(ACTION_FIRE)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        // The alarm clock kind: exact, wakes the phone from Doze, and shows in the status bar and on the lock screen.
        if (canExact(c)) runCatching { am.setAlarmClock(AlarmManager.AlarmClockInfo(atMs, show), pending(c, snoozed)); return }
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, pending(c, snoozed))   // without the permission: within a few minutes
    }

    /** Sets (or clears) the next alarm from the settings. Called on every change, after it goes off, and after a restart. */
    fun schedule(c: Context) {
        val s = load(c)
        val am = c.getSystemService(AlarmManager::class.java)
        am.cancel(pending(c, false))
        val p = sp(c)
        val next = if (s.on) AlarmSettings.nextFire(s, ZonedDateTime.now(ZoneId.systemDefault()))?.toInstant()?.toEpochMilli() ?: 0L else 0L
        if (next > 0) setAt(c, next, false)
        p.edit().putLong("next", next).apply()
        val snooze = p.getLong("snoozeAt", 0L).takeIf { it > System.currentTimeMillis() }
        if (snooze != null) setAt(c, snooze, true) else p.edit().remove("snoozeAt").apply()
        _snoozeAt.value = snooze ?: 0L
        _next.value = snooze ?: next
    }

    /** A one-off alarm [minutes] from now that picks the music up where it was paused. */
    fun snooze(c: Context, minutes: Int): Long {
        val at = System.currentTimeMillis() + minutes * 60_000L
        sp(c).edit().putLong("snoozeAt", at).apply()
        setAt(c, at, true)
        _snoozeAt.value = at
        _next.value = at
        return at
    }

    fun cancelSnooze(c: Context) {
        c.getSystemService(AlarmManager::class.java).cancel(pending(c, true))
        sp(c).edit().remove("snoozeAt").apply()
        schedule(c)
    }

    /** It went off: a one-time alarm turns itself off, a repeating one is set for its next day. */
    fun fired(c: Context, snoozed: Boolean) {
        if (snoozed) sp(c).edit().remove("snoozeAt").apply()
        else if (load(c).once) update(c) { it.copy(on = false) }
        schedule(c)
    }
}
