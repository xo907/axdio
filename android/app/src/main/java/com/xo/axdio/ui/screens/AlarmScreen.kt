package com.xo.axdio.ui.screens

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.TimePickerDefaults
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.xo.axdio.alarm.AlarmSettings
import com.xo.axdio.alarm.Alarms
import com.xo.axdio.alarm.WakeKind
import com.xo.axdio.alarm.WakeUp
import com.xo.axdio.ui.LocalApp
import com.xo.axdio.ui.theme.Surface1
import com.xo.axdio.ui.theme.Surface2
import com.xo.axdio.ui.theme.TextMid
import java.time.DayOfWeek
import java.time.format.TextStyle
import java.util.Locale

private fun timeText(ctx: android.content.Context, h: Int, m: Int): String =
    if (android.text.format.DateFormat.is24HourFormat(ctx)) "%d:%02d".format(h, m)
    else "%d:%02d %s".format(if (h % 12 == 0) 12 else h % 12, m, if (h < 12) "AM" else "PM")

/** Settings → Alarm: wake up to your music on this phone. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AlarmScreen() {
    val app = LocalApp.current
    val ctx = LocalContext.current
    LaunchedEffect(Unit) { Alarms.load(ctx) }
    val s by Alarms.settings.collectAsState()
    val next by Alarms.next.collectAsState()
    val ringing by WakeUp.ringing.collectAsState()
    val user by app.repo.user.collectAsState()
    var exact by remember { mutableStateOf(Alarms.canExact(ctx)) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { exact = Alarms.canExact(ctx); if (exact) Alarms.schedule(ctx) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) { while (true) { kotlinx.coroutines.delay(20_000); now = System.currentTimeMillis() } }
    var pickTime by remember { mutableStateOf(false) }
    var pickWake by remember { mutableStateOf(false) }
    var pickRamp by remember { mutableStateOf(false) }
    var pickSnooze by remember { mutableStateOf(false) }
    fun set(f: (AlarmSettings) -> AlarmSettings) = Alarms.update(ctx, f)
    val snoozeAt by Alarms.snoozeAt.collectAsState()
    val snoozed = snoozeAt > now

    SubPage("Alarm") {
        LazyColumn(contentPadding = PaddingValues(bottom = 32.dp)) {
            item {
                Column(Modifier.padding(16.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Surface1).padding(horizontal = 18.dp, vertical = 16.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(timeText(ctx, s.hour, s.minute), fontSize = 48.sp, fontWeight = FontWeight.Light,
                            color = if (s.on) MaterialTheme.colorScheme.onSurface else TextMid,
                            modifier = Modifier.weight(1f).clip(RoundedCornerShape(8.dp)).clickable { pickTime = true }
                                .semantics { contentDescription = "Alarm time ${timeText(ctx, s.hour, s.minute)}, tap to change" })
                        Switch(s.on, { on -> set { it.copy(on = on) }; if (on) app.repo.toast("Alarm set for ${timeText(ctx, s.hour, s.minute)}") })
                    }
                    Text(
                        when {
                            ringing -> "Ringing now"
                            snoozed -> "Snoozed until ${java.text.DateFormat.getTimeInstance(java.text.DateFormat.SHORT).format(java.util.Date(snoozeAt))}"
                            s.on && next > 0 -> "Rings ${AlarmSettings.untilLabel(now, next)} · ${AlarmSettings.daysLabel(s.days)}"
                            else -> "Off · ${AlarmSettings.daysLabel(s.days)}"
                        },
                        style = MaterialTheme.typography.bodyMedium, color = TextMid,
                    )
                    Spacer(Modifier.size(14.dp))
                    // Repeat days, Monday first; none picked = once.
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        DayOfWeek.values().forEach { d ->
                            val on = s.hasDay(d)
                            val bit = 1 shl (d.value - 1)
                            Box(Modifier.size(38.dp).clip(CircleShape).background(if (on) MaterialTheme.colorScheme.primary else Surface2)
                                .clickable { set { it.copy(days = it.days xor bit) } }
                                .semantics { contentDescription = d.getDisplayName(TextStyle.FULL, Locale.getDefault()) + if (on) ", repeats" else ", doesn't repeat" },
                                contentAlignment = Alignment.Center) {
                                Text(d.getDisplayName(TextStyle.NARROW, Locale.getDefault()), style = MaterialTheme.typography.labelLarge,
                                    color = if (on) MaterialTheme.colorScheme.onPrimary else TextMid)
                            }
                        }
                    }
                    if (ringing || snoozed) Row(Modifier.padding(top = 10.dp)) {
                        if (ringing) {
                            TextButton(onClick = { WakeUp.snooze(ctx) }) { Text("Snooze ${s.snoozeMin} min") }
                            TextButton(onClick = { WakeUp.stop(ctx, pause = true) }) { Text("Stop") }
                        } else TextButton(onClick = { Alarms.cancelSnooze(ctx); WakeUp.clearNote(ctx) }) { Text("Cancel snooze") }
                    }
                }
            }
            if (!exact) item {
                Column(Modifier.fillMaxWidth().clickable {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
                        runCatching { ctx.startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + ctx.packageName))) }
                }.padding(horizontal = 16.dp, vertical = 12.dp)) {
                    Text("Allow exact alarms", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.error)
                    Text("Without this, Android may ring a few minutes late. Tap to allow it for Axdio.", style = MaterialTheme.typography.bodySmall, color = TextMid)
                }
            }
            item { AlarmHeader("Wake up to") }
            item { AlarmRow("Music", s.wakeLabel) { pickWake = true } }
            item { AlarmToggle("Shuffle", "Starts with a different song each morning", s.shuffle) { on -> set { it.copy(shuffle = on) } } }
            item { AlarmHeader("Waking up") }
            item { AlarmRow("Gentle start", if (s.rampSec == 0) "Off: full volume at once" else "Gets louder over ${AlarmSettings.rampLabel(s.rampSec)}") { pickRamp = true } }
            item { AlarmRow("Snooze length", "${s.snoozeMin} minutes") { pickSnooze = true } }
            item {
                Text("The alarm plays on this phone through the media volume, and turns it up to a third if it's lower. " +
                    "Snooze, Stop and Keep playing are on the alarm's notification; pausing the music stops the alarm too. " +
                    "Without a connection only downloaded songs play, and if nothing can play, the phone's own alarm sound rings instead.",
                    style = MaterialTheme.typography.bodySmall, color = TextMid, modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp))
            }
        }
    }

    if (pickTime) {
        val st = rememberTimePickerState(s.hour, s.minute, android.text.format.DateFormat.is24HourFormat(ctx))
        AlertDialog(
            onDismissRequest = { pickTime = false }, containerColor = Surface1,
            title = { Text("Alarm time") },
            text = { TimePicker(st, colors = TimePickerDefaults.colors(clockDialColor = Surface2, timeSelectorUnselectedContainerColor = Surface2, periodSelectorUnselectedContainerColor = Surface2)) },
            confirmButton = {
                TextButton(onClick = {
                    pickTime = false
                    set { it.copy(hour = st.hour, minute = st.minute, on = true) }
                    Alarms.next.value.takeIf { it > 0 }?.let { at -> app.repo.toast("Alarm set for ${AlarmSettings.untilLabel(System.currentTimeMillis(), at).removePrefix("in ")} from now") }
                }) { Text("Set") }
            },
            dismissButton = { TextButton(onClick = { pickTime = false }) { Text("Cancel", color = TextMid) } },
        )
    }
    if (pickWake) {
        val opts = buildList {
            add(WakeKind.LIKED to "")
            user.playlists.keys.sortedBy { it.lowercase() }.forEach { add(WakeKind.PLAYLIST to it) }
            add(WakeKind.LIBRARY to "")
            add(WakeKind.LAST to "")
        }
        AlertDialog(
            onDismissRequest = { pickWake = false }, containerColor = Surface1,
            title = { Text("Wake up to") },
            text = {
                Column(Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState())) {
                    opts.forEach { (k, name) ->
                        val sel = s.kind == k && (k != WakeKind.PLAYLIST || s.playlist == name)
                        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable { set { it.copy(kind = k, playlist = name) }; pickWake = false }
                            .padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                            RadioButton(sel, null); Spacer(Modifier.width(8.dp))
                            Text(if (k == WakeKind.PLAYLIST) name else k.label)
                        }
                    }
                }
            },
            confirmButton = {},
        )
    }
    if (pickRamp) Choices("Gentle start", AlarmSettings.RAMPS, s.rampSec, { AlarmSettings.rampLabel(it) }, { v -> set { it.copy(rampSec = v) } }) { pickRamp = false }
    if (pickSnooze) Choices("Snooze length", AlarmSettings.SNOOZES, s.snoozeMin, { "$it minutes" }, { v -> set { it.copy(snoozeMin = v) } }) { pickSnooze = false }
}

@Composable
private fun Choices(title: String, values: List<Int>, cur: Int, label: (Int) -> String, pick: (Int) -> Unit, close: () -> Unit) {
    AlertDialog(
        onDismissRequest = close, containerColor = Surface1,
        title = { Text(title) },
        text = {
            Column {
                values.forEach { v ->
                    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable { pick(v); close() }.padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically) { RadioButton(cur == v, null); Spacer(Modifier.width(8.dp)); Text(label(v)) }
                }
            }
        },
        confirmButton = {},
    )
}

@Composable
private fun AlarmHeader(t: String) {
    Text(t.uppercase(), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(start = 16.dp, top = 20.dp, bottom = 6.dp))
}

@Composable
private fun AlarmRow(title: String, sub: String, onClick: () -> Unit) {
    Column(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp)) {
        Text(title, style = MaterialTheme.typography.bodyLarge)
        Text(sub, style = MaterialTheme.typography.bodySmall, color = TextMid)
    }
}

@Composable
private fun AlarmToggle(title: String, sub: String, on: Boolean, set: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().clickable { set(!on) }.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            Text(sub, style = MaterialTheme.typography.bodySmall, color = TextMid)
        }
        Switch(on, set)
    }
}
