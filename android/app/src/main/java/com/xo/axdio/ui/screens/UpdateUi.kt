package com.xo.axdio.ui.screens

import android.text.format.Formatter
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.xo.axdio.AxdioApp
import com.xo.axdio.update.UpdateState
import com.xo.axdio.ui.theme.Surface1
import com.xo.axdio.ui.theme.Surface2
import com.xo.axdio.ui.theme.TextMid

/** What the Settings row says under "App version". */
fun updateLine(s: UpdateState, current: String): String = "Axdio for Android $current · " + when (s) {
    UpdateState.Idle -> "Tap to check for updates"
    UpdateState.Checking -> "Checking for updates…"
    UpdateState.UpToDate -> "Up to date"
    is UpdateState.Available -> "Version ${s.rel.version} is available"
    is UpdateState.Downloading -> "Downloading ${s.rel.version}…"
    is UpdateState.Ready -> "Version ${s.rel.version} is ready to install"
    is UpdateState.Installing -> "Installing ${s.rel.version}…"
    is UpdateState.Failed -> if (s.rel != null) "Version ${s.rel.version} is available" else "Couldn't check for updates"
}

/** Release notes are short Markdown lists: bullets and **bold** become plain text with bold runs. */
private fun notesText(md: String): AnnotatedString = buildAnnotatedString {
    md.trim().lines().forEachIndexed { i, raw ->
        if (i > 0) append('\n')
        val line = raw.trimEnd().replace(Regex("^\\s*[-*] "), "•  ").replace(Regex("^#+\\s*"), "")
        val parts = line.split("**")
        parts.forEachIndexed { j, p ->
            val t = p.replace(Regex("\\[([^\\]]+)]\\([^)]+\\)"), "$1").replace("`", "")
            if (j % 2 == 1) { pushStyle(SpanStyle(fontWeight = FontWeight.SemiBold)); append(t); pop() } else append(t)
        }
    }
}

/** The update itself: what's new, Update with progress, Android's install permission, and what went wrong. */
@Composable
fun UpdateDialog(onDismiss: () -> Unit) {
    val up = AxdioApp.instance.updater
    val s by up.state.collectAsState()
    val ctx = LocalContext.current
    var allowed by remember { mutableStateOf(up.canInstall()) }
    // Back from Android's "Install unknown apps" screen: check again, and install if it was the only thing missing.
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner) {
        val obs = LifecycleEventObserver { _, e ->
            if (e == Lifecycle.Event.ON_RESUME) {
                val was = allowed; allowed = up.canInstall()
                if (!was && allowed && up.state.value is UpdateState.Ready) up.install()
            }
        }
        owner.lifecycle.addObserver(obs); onDispose { owner.lifecycle.removeObserver(obs) }
    }
    val rel = when (val x = s) {
        is UpdateState.Available -> x.rel; is UpdateState.Downloading -> x.rel; is UpdateState.Ready -> x.rel
        is UpdateState.Installing -> x.rel; is UpdateState.Failed -> x.rel; else -> null
    }
    if (rel == null) {
        if (s is UpdateState.Checking) AlertDialog(
            onDismissRequest = onDismiss, containerColor = Surface1,
            title = { Text("Checking for updates…") },
            text = { LinearProgressIndicator(Modifier.fillMaxWidth()) },
            confirmButton = { TextButton(onClick = onDismiss) { Text("Close", color = TextMid) } },
        )
        if (s is UpdateState.Failed || s is UpdateState.UpToDate) AlertDialog(
            onDismissRequest = onDismiss, containerColor = Surface1,
            title = { Text(if (s is UpdateState.UpToDate) "You're up to date" else "Couldn't check for updates") },
            text = { Text(if (s is UpdateState.UpToDate) "Axdio for Android ${up.current} is the newest version." else (s as UpdateState.Failed).message) },
            confirmButton = { TextButton(onClick = onDismiss) { Text("OK") } },
        )
        return
    }
    val size = if (rel.size > 0) Formatter.formatShortFileSize(ctx, rel.size) else null
    AlertDialog(
        onDismissRequest = { if (s !is UpdateState.Downloading) onDismiss() }, containerColor = Surface1,
        title = { Text("Axdio for Android ${rel.version}") },
        text = {
            Column {
                Text("You have ${up.current}." + (size?.let { " The update is $it." } ?: ""), style = MaterialTheme.typography.bodyMedium, color = TextMid)
                when (val x = s) {
                    is UpdateState.Downloading -> {
                        Spacer(Modifier.padding(top = 14.dp))
                        if (x.total > 0) LinearProgressIndicator(progress = { (x.done.toFloat() / x.total).coerceIn(0f, 1f) }, Modifier.fillMaxWidth())
                        else LinearProgressIndicator(Modifier.fillMaxWidth())
                        Text("Downloading… " + Formatter.formatShortFileSize(ctx, x.done) + (if (x.total > 0) " of " + Formatter.formatShortFileSize(ctx, x.total) else ""),
                            style = MaterialTheme.typography.bodySmall, color = TextMid, modifier = Modifier.padding(top = 6.dp))
                    }
                    is UpdateState.Ready -> if (!allowed) Text(
                        "To update itself, Axdio needs Android's permission to install apps. Turn on \"Allow from this source\" for Axdio, then come back here.",
                        style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 12.dp))
                    is UpdateState.Installing -> Text("Android asks you to confirm the update. The app restarts when it's done; your sign-in and downloads stay.",
                        style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 12.dp))
                    is UpdateState.Failed -> Text(x.message, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 12.dp))
                    else -> {}
                }
                if (rel.notes.isNotBlank()) {
                    Text("What's new", style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 16.dp, bottom = 6.dp))
                    Column(Modifier.heightIn(max = 280.dp).clip(RoundedCornerShape(10.dp)).background(Surface2).verticalScroll(rememberScrollState()).padding(12.dp)) {
                        Text(notesText(rel.notes), style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        },
        confirmButton = {
            when (s) {
                is UpdateState.Downloading -> TextButton(onClick = { up.cancel() }) { Text("Cancel", color = TextMid) }
                is UpdateState.Ready -> if (allowed) TextButton(onClick = { up.install() }) { Text("Install") }
                    else TextButton(onClick = { up.openInstallPermission(ctx) }) { Text("Open settings") }
                is UpdateState.Installing -> TextButton(onClick = onDismiss) { Text("OK") }
                else -> TextButton(onClick = { up.dismissed = ""; up.download(rel) }) { Text(if (s is UpdateState.Failed) "Try again" else "Update") }
            }
        },
        dismissButton = {
            if (s !is UpdateState.Downloading && s !is UpdateState.Installing) TextButton(onClick = onDismiss) { Text("Not now", color = TextMid) }
        },
    )
}

/** A quiet note at the top of Home when an update is ready, until it's installed or closed for this version. */
@Composable
fun HomeUpdateNote() {
    val up = AxdioApp.instance.updater
    val s by up.state.collectAsState()
    var hidden by remember { mutableStateOf(up.dismissed) }
    var open by remember { mutableStateOf(false) }
    val rel = when (val x = s) { is UpdateState.Available -> x.rel; is UpdateState.Ready -> x.rel; is UpdateState.Downloading -> x.rel; else -> null }
    if (rel != null && hidden != rel.version) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp).clip(RoundedCornerShape(12.dp)).background(Surface2)
            .clickable { open = true }.padding(start = 14.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.SystemUpdate, null, tint = TextMid)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f).padding(vertical = 6.dp)) {
                Text("Axdio for Android ${rel.version} is available", style = MaterialTheme.typography.titleSmall)
                Text(if (s is UpdateState.Downloading) "Downloading…" else "Tap to see what's new and update", style = MaterialTheme.typography.bodySmall)
            }
            IconButton(onClick = { up.dismissed = rel.version; hidden = rel.version }) { Icon(Icons.Rounded.Close, "Not now", tint = TextMid) }
        }
    }
    if (open) UpdateDialog { open = false }
}
