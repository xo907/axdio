package com.xo.axdio.ui.components

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.xo.axdio.data.Step
import com.xo.axdio.data.StepState
import com.xo.axdio.ui.theme.Surface1
import com.xo.axdio.ui.theme.Surface3
import com.xo.axdio.ui.theme.TextLo
import com.xo.axdio.ui.theme.TextMid
import kotlinx.coroutines.delay

fun fmtElapsed(ms: Long): String = if (ms < 10_000) "%.1fs".format(ms / 1000.0) else "${ms / 1000}s"

fun fmtBytes(b: Long): String = when {
    b >= 1024L * 1024 -> "%.1f MB".format(b / 1048576.0)
    b >= 1024 -> "${b / 1024} KB"
    else -> "$b B"
}

/**
 * What's happening, step by step and as it happens: each step with what it's doing, what it found so far, a timer
 * while it runs, and a bar when the amount of work is known. A step running unusually long says so.
 */
@Composable
fun StatusSteps(steps: List<Step>, modifier: Modifier = Modifier, title: String? = null, card: Boolean = true) {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    val running = steps.any { it.state == StepState.RUNNING }
    LaunchedEffect(running) { while (running) { now = System.currentTimeMillis(); delay(100) } }
    Column(
        (if (card) modifier.clip(RoundedCornerShape(14.dp)).background(Surface1).padding(16.dp) else modifier).animateContentSize(),
    ) {
        if (title != null) { Text(title, style = MaterialTheme.typography.titleMedium); Spacer(Modifier.size(10.dp)) }
        steps.forEachIndexed { i, s ->
            val end = s.endedAt ?: if (s.state == StepState.RUNNING) now else null
            val took = if (s.startedAt > 0 && end != null) end - s.startedAt else null
            Row(Modifier.fillMaxWidth().padding(vertical = 5.dp), verticalAlignment = Alignment.Top) {
                StepIcon(s.state)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(s.label, style = MaterialTheme.typography.bodyMedium, fontWeight = if (s.state == StepState.RUNNING) FontWeight.SemiBold else FontWeight.Normal,
                            color = when (s.state) { StepState.PENDING -> TextLo; StepState.FAILED -> MaterialTheme.colorScheme.error; else -> MaterialTheme.colorScheme.onSurface },
                            modifier = Modifier.weight(1f))
                        if (took != null && s.state != StepState.PENDING) Text(fmtElapsed(took), style = MaterialTheme.typography.labelSmall, color = TextLo)
                    }
                    val slow = s.state == StepState.RUNNING && took != null && s.slowAfterMs > 0 && took > s.slowAfterMs
                    val detail = listOfNotNull(s.detail.takeIf { it.isNotEmpty() }, if (slow) s.slowNote else null).joinToString(" · ")
                    if (detail.isNotEmpty()) Text(detail, style = MaterialTheme.typography.bodySmall, color = if (s.state == StepState.FAILED) MaterialTheme.colorScheme.error else TextMid)
                    s.progress?.let { p ->
                        LinearProgressIndicator(progress = { p }, modifier = Modifier.padding(top = 6.dp).fillMaxWidth().clip(RoundedCornerShape(2.dp)),
                            color = MaterialTheme.colorScheme.primary, trackColor = Surface3, drawStopIndicator = {})
                    }
                }
            }
            if (i < steps.lastIndex) Spacer(Modifier.size(2.dp))
        }
    }
}

@Composable
private fun StepIcon(state: StepState) {
    Box(Modifier.padding(top = 1.dp).size(18.dp), contentAlignment = Alignment.Center) {
        when (state) {
            StepState.RUNNING -> CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
            StepState.DONE -> Box(Modifier.size(18.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.Check, null, tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(13.dp))
            }
            StepState.FAILED -> Box(Modifier.size(18.dp).clip(CircleShape).background(MaterialTheme.colorScheme.error), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.Close, null, tint = MaterialTheme.colorScheme.onError, modifier = Modifier.size(13.dp))
            }
            StepState.PENDING -> Box(Modifier.size(10.dp).clip(CircleShape).background(Surface3))
        }
    }
}
