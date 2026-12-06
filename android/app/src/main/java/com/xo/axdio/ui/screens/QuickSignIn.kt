package com.xo.axdio.ui.screens

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.xo.axdio.data.ApiException
import com.xo.axdio.data.Repository
import com.xo.axdio.data.ServerInfo
import com.xo.axdio.ui.theme.TextMid
import kotlinx.coroutines.delay

/**
 * Sign in with another device: this phone shows a code and a QR code (drawn from the server's module rows), someone
 * signed in approves it (Settings → Sign in a device in the player, or by scanning the QR code), and the app signs in.
 */
@Composable
fun QuickSignIn(repo: Repository, info: ServerInfo, onBack: () -> Unit) {
    var attempt by remember { mutableIntStateOf(0) }
    var code by remember { mutableStateOf("") }
    var qr by remember { mutableStateOf<List<String>>(emptyList()) }
    var status by remember { mutableStateOf("Getting a code…") }
    var ended by remember { mutableStateOf(false) }

    LaunchedEffect(attempt) {
        ended = false; code = ""; qr = emptyList(); status = "Getting a code…"
        val s = try { repo.api.deviceStart(info.url) } catch (e: Exception) {
            status = e.message ?: "Couldn't get a code"; ended = true; return@LaunchedEffect
        }
        code = s.optString("code")
        qr = s.optJSONArray("qr")?.let { a -> List(a.length()) { a.optString(it) } } ?: emptyList()
        val until = System.currentTimeMillis() + s.optLong("expires_in", 300) * 1000
        var nextPoll = System.currentTimeMillis() + 2000
        while (true) {
            val left = ((until - System.currentTimeMillis()) / 1000).coerceAtLeast(0)
            if (left == 0L) { status = "This code expired."; ended = true; return@LaunchedEffect }
            status = "Waiting for approval · expires in ${left / 60}:${(left % 60).toString().padStart(2, '0')}"
            if (System.currentTimeMillis() >= nextPoll) {
                nextPoll = System.currentTimeMillis() + 2000
                try {
                    val d = repo.api.devicePoll(info.url, s.optString("id"), s.optString("poll"))
                    when (d.optString("state")) {
                        "approved" -> { status = "Approved. Signing in…"; repo.finishSignIn(info, d); return@LaunchedEffect }
                        "denied" -> { status = "The sign-in was turned down on the other device."; ended = true; return@LaunchedEffect }
                    }
                } catch (e: ApiException) {
                    if (e.status == 410) { status = "This code expired."; ended = true; return@LaunchedEffect }
                    if (e.status != 429 && e.status != 0) { status = e.message ?: "Couldn't sign in"; ended = true; return@LaunchedEffect }
                } catch (_: Exception) { /* offline for a moment: keep trying until the code expires */ }
            }
            delay(1000)
        }
    }

    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Text("Sign in with another device", style = MaterialTheme.typography.headlineMedium, textAlign = TextAlign.Center)
        if (qr.isNotEmpty()) QrCode(qr, Modifier.alpha(if (ended) 0.12f else 1f))
        if (code.isNotEmpty()) {
            Text(
                "On a phone or computer where you're signed in to ${info.title}, scan the QR code with the camera, or open Settings → Sign in a device and enter this code:",
                style = MaterialTheme.typography.bodyMedium, color = TextMid, textAlign = TextAlign.Center,
            )
            Text(
                code, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, fontSize = 30.sp, letterSpacing = 4.sp,
                modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(Color.White.copy(alpha = 0.07f))
                    .padding(horizontal = 18.dp, vertical = 10.dp).alpha(if (ended) 0.3f else 1f)
                    .semantics { contentDescription = "Code " + code.toList().joinToString(" ") },
            )
        }
        Text(status, style = MaterialTheme.typography.bodySmall, color = TextMid, textAlign = TextAlign.Center)
        if (ended) OutlinedButton(onClick = { attempt++ }, shape = RoundedCornerShape(50), modifier = Modifier.fillMaxWidth().height(48.dp)) {
            Text("Get a new code", fontWeight = FontWeight.Bold)
        }
        TextButton(onClick = onBack) { Text("Use a password instead", color = TextMid) }
    }
}

/** A QR code from rows of "0"/"1" (1 = dark), on white with a quiet zone. */
@Composable
private fun QrCode(rows: List<String>, modifier: Modifier = Modifier) {
    Box(modifier.size(200.dp).clip(RoundedCornerShape(12.dp)).background(Color.White), contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(200.dp).semantics { contentDescription = "QR code" }) {
            val n = rows.size + 8
            val cell = size.minDimension / n
            rows.forEachIndexed { y, row ->
                row.forEachIndexed { x, c ->
                    if (c == '1') drawRect(Color.Black, Offset((x + 4) * cell, (y + 4) * cell), Size(cell + 0.5f, cell + 0.5f))
                }
            }
        }
    }
}
