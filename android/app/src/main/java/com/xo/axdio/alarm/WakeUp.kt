package com.xo.axdio.alarm

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.xo.axdio.AxdioApp
import com.xo.axdio.MainActivity
import com.xo.axdio.R
import com.xo.axdio.data.Track
import com.xo.axdio.playback.PlaybackService
import com.xo.axdio.playback.toMediaItem
import java.text.DateFormat
import java.util.Date
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/** The alarm going off, its notification buttons, and Android telling Axdio to set it again (restart, clock changes). */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val app = c.applicationContext
        when (i.action) {
            Alarms.ACTION_FIRE -> {
                val snoozed = i.getBooleanExtra(Alarms.EXTRA_SNOOZED, false)
                Alarms.fired(app, snoozed)
                val done = goAsync()
                WakeUp.start(app, snoozed) { runCatching { done.finish() } }
            }
            Alarms.ACTION_SNOOZE -> WakeUp.snooze(app)
            Alarms.ACTION_STOP -> WakeUp.stop(app, pause = true)
            Alarms.ACTION_KEEP -> WakeUp.stop(app, pause = false)
            Alarms.ACTION_CANCEL_SNOOZE -> { Alarms.cancelSnooze(app); WakeUp.clearNote(app) }
            // After a restart, an app update, a clock or time zone change, or the alarm permission being granted.
            else -> Alarms.schedule(app)
        }
    }
}

/**
 * Plays the wake-up music: what the alarm is set to play, starting quietly and getting louder over the chosen time.
 * If the music can't start (signed out, no connection and nothing downloaded, the server down), the phone's own
 * alarm sound plays instead, so the alarm is never silent.
 */
object WakeUp {
    private const val CHANNEL = "alarm"
    private const val NOTE = 3001
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var controller: MediaController? = null
    private var job: Job? = null
    private var ringtone: Ringtone? = null
    private var wake: PowerManager.WakeLock? = null
    private val _ringing = MutableStateFlow(false)
    /** The alarm is going off right now (until Stop, Snooze or Keep playing, or pausing the music). */
    val ringing: StateFlow<Boolean> = _ringing.asStateFlow()

    private val listener = object : Player.Listener {
        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            // Pausing the music (the app, the notification, headphones) counts as being awake.
            if (!playWhenReady && reason == Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST && _ringing.value && ringtone == null) stop(AxdioApp.instance, pause = false)
        }
    }

    fun start(c: Context, snoozed: Boolean, done: () -> Unit) {
        val s = Alarms.load(c)
        job?.cancel(); stopRingtone()
        _ringing.value = true
        notifyRinging(c, s)
        job = scope.launch {
            val ctl = withTimeoutOrNull(8_000) { runCatching { connect(c) }.getOrNull() }
            val started = ctl != null && runCatching { startMusic(c, ctl, s, snoozed) }.getOrDefault(false)
            done()
            if (!started) { fallback(c); return@launch }
            // Waiting for the first song to really play (it may be buffering); the volume comes up from there.
            val playing = withTimeoutOrNull(30_000) { while (!ctl!!.isPlaying) delay(250); true } == true
            if (!playing) { if (_ringing.value) { ctl!!.pause(); fallback(c) }; return@launch }
            ramp(s.rampSec)
        }
    }

    private suspend fun connect(c: Context): MediaController {
        controller?.let { if (it.isConnected) return it }
        val token = SessionToken(c, ComponentName(c, PlaybackService::class.java))
        val ctl = MediaController.Builder(c, token).buildAsync().await()
        ctl.addListener(listener)
        controller = ctl
        return ctl
    }

    private suspend fun startMusic(c: Context, ctl: MediaController, s: AlarmSettings, snoozed: Boolean): Boolean {
        val app = AxdioApp.instance
        val repo = app.repo
        com.xo.axdio.party.Party.leave(say = false)     // waking up isn't for everyone in the party
        raiseVolume(c)
        PlaybackService.alarmGain = if (s.rampSec > 0) 0f else 1f
        // Snoozed (or set to "what you were listening to"): the same queue, from where it was.
        if ((snoozed || s.kind == WakeKind.LAST) && ctl.mediaItemCount > 0) {
            if (ctl.playbackState == Player.STATE_IDLE || ctl.playbackState == Player.STATE_ENDED) ctl.prepare()
            if (ctl.playbackState == Player.STATE_ENDED) ctl.seekTo(0, 0)
            ctl.play()
            return true
        }
        if (!repo.prefs.signedIn) return false
        repo.awaitUser()
        withTimeoutOrNull(10_000) { repo.library.first { it.tracks.isNotEmpty() } }
        val lib = repo.library.value
        val user = repo.user.value
        var tracks: List<Track> = when (s.kind) {
            WakeKind.LIKED -> repo.sources.likedTracks() + user.liked.mapNotNull { lib.byRel[it] }
            WakeKind.PLAYLIST -> user.playlists[s.playlist].orEmpty().mapNotNull { repo.trackFor(it) }
            WakeKind.LIBRARY, WakeKind.LAST -> lib.tracks
        }
        if (tracks.isEmpty()) tracks = lib.tracks   // an empty or deleted playlist: anything is better than nothing
        // Without a connection only downloaded songs can play.
        if (!app.downloads.online.value) tracks = tracks.filter { app.downloads.isDownloaded(it.rel) }
        if (tracks.isEmpty()) return false
        val list = if (tracks.size > 500) (if (s.shuffle) tracks.shuffled() else tracks).take(500) else tracks
        ctl.shuffleModeEnabled = s.shuffle
        ctl.setMediaItems(list.map { it.toMediaItem(app.api) }, if (s.shuffle) list.indices.random() else 0, 0)
        ctl.prepare()
        ctl.play()
        return true
    }

    /** From near silence to full volume over [sec] seconds (on a curve, so it sounds even rather than jumping at the start). */
    private suspend fun ramp(sec: Int) {
        if (sec <= 0) { PlaybackService.alarmGain = 1f; return }
        val t0 = System.currentTimeMillis()
        while (_ringing.value) {
            val f = ((System.currentTimeMillis() - t0) / (sec * 1000f)).coerceIn(0f, 1f)
            PlaybackService.alarmGain = 0.03f + 0.97f * f * f
            if (f >= 1f) break
            delay(250)
        }
        PlaybackService.alarmGain = 1f
    }

    /** Music too quiet to wake anyone: the media volume comes up to at least a third. */
    private fun raiseVolume(c: Context) {
        val am = c.getSystemService(AudioManager::class.java) ?: return
        val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        if (am.getStreamVolume(AudioManager.STREAM_MUSIC) < max / 3) runCatching { am.setStreamVolume(AudioManager.STREAM_MUSIC, max / 3, 0) }
    }

    private fun fallback(c: Context) {
        if (!_ringing.value) return
        PlaybackService.alarmGain = 1f
        val uri = RingtoneManager.getActualDefaultRingtoneUri(c, RingtoneManager.TYPE_ALARM) ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        val r = runCatching { RingtoneManager.getRingtone(c, uri) }.getOrNull() ?: return
        r.audioAttributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
        if (Build.VERSION.SDK_INT >= 28) r.isLooping = true
        runCatching { r.play() }
        ringtone = r
        wake = c.getSystemService(PowerManager::class.java)?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "axdio:alarm")?.apply { acquire(10 * 60_000L) }
        notifyRinging(c, Alarms.load(c), "Your music couldn't start, so this is the phone's alarm sound")
        job = scope.launch { delay(10 * 60_000L); stop(c, pause = false) }   // rings for 10 minutes at most
    }

    private fun stopRingtone() {
        ringtone?.let { runCatching { it.stop() } }
        ringtone = null
        wake?.let { if (it.isHeld) runCatching { it.release() } }
        wake = null
    }

    /** Stop: the music stops ([pause]) or keeps going at full volume (Keep playing, or it was paused by hand). */
    fun stop(c: Context, pause: Boolean) {
        val was = _ringing.value
        _ringing.value = false
        job?.cancel(); job = null
        stopRingtone()
        PlaybackService.alarmGain = 1f
        if (pause && was) controller?.pause()
        clearNote(c)
        release()
    }

    fun snooze(c: Context) {
        val s = Alarms.load(c)
        _ringing.value = false
        job?.cancel(); job = null
        stopRingtone()
        controller?.pause()
        PlaybackService.alarmGain = 1f
        val at = Alarms.snooze(c, s.snoozeMin)
        release()
        val nm = c.getSystemService(NotificationManager::class.java) ?: return
        channel(nm)
        nm.notify(NOTE, base(c).setContentTitle("Snoozed until ${DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(at))}")
            .setContentText(s.wakeLabel).setOngoing(false)
            .addAction(0, "Cancel snooze", action(c, Alarms.ACTION_CANCEL_SNOOZE, 13)).build())
    }

    private fun release() {
        controller?.let { it.removeListener(listener); it.release() }
        controller = null
    }

    fun clearNote(c: Context) { c.getSystemService(NotificationManager::class.java)?.cancel(NOTE) }

    private fun channel(nm: NotificationManager) {
        if (nm.getNotificationChannel(CHANNEL) != null) return
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "Alarm", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "The alarm going off, with Snooze and Stop"
            setSound(null, null)   // the music is the sound
        })
    }

    private fun action(c: Context, a: String, code: Int) =
        PendingIntent.getBroadcast(c, code, Intent(c, AlarmReceiver::class.java).setAction(a), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun base(c: Context) = NotificationCompat.Builder(c, CHANNEL)
        .setSmallIcon(R.drawable.ic_stat_axdio)
        .setCategory(NotificationCompat.CATEGORY_ALARM)
        .setPriority(NotificationCompat.PRIORITY_MAX)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setContentIntent(PendingIntent.getActivity(c, 14, Intent(c, MainActivity::class.java).putExtra(MainActivity.OPEN_PLAYER, true)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))

    private fun notifyRinging(c: Context, s: AlarmSettings, text: String? = null) {
        val nm = c.getSystemService(NotificationManager::class.java) ?: return
        channel(nm)
        val time = DateFormat.getTimeInstance(DateFormat.SHORT).format(Date())
        nm.notify(NOTE, base(c).setContentTitle("Alarm · $time").setContentText(text ?: s.wakeLabel)
            .setOngoing(true).setAutoCancel(false)
            .addAction(0, "Snooze ${s.snoozeMin} min", action(c, Alarms.ACTION_SNOOZE, 10))
            .addAction(0, "Stop", action(c, Alarms.ACTION_STOP, 11))
            .addAction(0, "Keep playing", action(c, Alarms.ACTION_KEEP, 12))
            .build())
    }
}
