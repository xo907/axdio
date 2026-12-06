package com.xo.axdio.ui.screens

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.xo.axdio.AxdioApp
import com.xo.axdio.playback.Biquad
import com.xo.axdio.playback.Eq
import com.xo.axdio.ui.theme.Surface1
import com.xo.axdio.ui.theme.Surface2
import com.xo.axdio.ui.theme.Surface3
import com.xo.axdio.ui.theme.TextLo
import com.xo.axdio.ui.theme.TextMid
import kotlin.math.abs
import kotlin.math.ln

private fun bandLabel(f: Float) = if (f >= 1000) (f / 1000).let { if (it % 1f == 0f) "${it.toInt()}k" else "${it}k" } else f.toInt().toString()
private fun dbText(v: Float) = (if (v > 0) "+" else "") + (if (v % 1f == 0f) v.toInt().toString() else v.toString()) + " dB"

/** Settings → Sound: the web player's equalizer, volume boost and normalization, on this phone. */
@Composable
fun SoundScreen() {
    val sound = AxdioApp.instance.sound
    val s by sound.settings.collectAsState()
    SubPage("Sound") {
        LazyColumn(contentPadding = PaddingValues(bottom = 32.dp)) {
            item {
                Toggle("Equalizer", "Applies to everything you play on this phone", s.eqOn) { on -> sound.update { it.copy(eqOn = on) } }
            }
            item {
                LazyRow(contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val sel = if (s.eqOn) s.eqPreset else ""
                    items(Eq.PRESETS, key = { it.key }) { p -> Chip(p.label, sel == p.key) { sound.setPreset(p.key) } }
                    if (s.eqPreset == "custom") item(key = "custom") { Chip("Custom", s.eqOn) { sound.update { it.copy(eqOn = true) } } }
                }
            }
            item { EqEditor(s.eq, s.eqOn) }
            item {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Drag the points to shape the sound. Changes play right away.", style = MaterialTheme.typography.bodySmall, color = TextMid, modifier = Modifier.weight(1f))
                    if (s.eq.any { it != 0f }) TextButton(onClick = { sound.setPreset("flat") }) { Text("Reset", color = TextMid) }
                }
            }
            item { SoundHeader("Volume") }
            item {
                Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                    Text("Volume boost", style = MaterialTheme.typography.bodyLarge)
                    Text("Louder output for quiet tracks or weak speakers. Very high boost can distort loud songs.", style = MaterialTheme.typography.bodySmall, color = TextMid)
                    Row(Modifier.padding(top = 10.dp).fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Surface2)) {
                        Eq.BOOSTS.forEach { v ->
                            val on = s.boost == v
                            Box(Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).background(if (on) MaterialTheme.colorScheme.primary else Surface2)
                                .clickable { sound.update { it.copy(boost = v) } }.padding(vertical = 10.dp), contentAlignment = Alignment.Center) {
                                Text("${(v * 100).toInt()}%", style = MaterialTheme.typography.labelLarge,
                                    color = if (on) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface)
                            }
                        }
                    }
                }
            }
            item { Toggle("Volume normalization", "Even out loudness between songs", s.normalize) { on -> sound.update { it.copy(normalize = on) } } }
            item {
                Toggle("Match volume between songs", "Bring loud recordings down to the level of the rest, so nothing jumps out. Uses your server's measurements of each song.", s.matchVol) { on ->
                    sound.update { it.copy(matchVol = on) }
                }
            }
            item {
                Text("Effects run on this phone, so they work with downloads and Data saver too. With everything off, the sound is left untouched.",
                    style = MaterialTheme.typography.bodySmall, color = TextLo, modifier = Modifier.padding(16.dp))
            }
        }
    }
}

@Composable
private fun SoundHeader(t: String) {
    Text(t.uppercase(), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(start = 16.dp, top = 20.dp, bottom = 6.dp))
}

@Composable
private fun Toggle(title: String, sub: String, on: Boolean, set: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().clickable { set(!on) }.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            Text(sub, style = MaterialTheme.typography.bodySmall, color = TextMid)
        }
        Switch(on, set)
    }
}

@Composable
private fun Chip(label: String, on: Boolean, onClick: () -> Unit) {
    FilterChip(on, onClick, { Text(label) }, shape = RoundedCornerShape(50),
        colors = FilterChipDefaults.filterChipColors(containerColor = Surface2, selectedContainerColor = MaterialTheme.colorScheme.primary, selectedLabelColor = MaterialTheme.colorScheme.onPrimary),
        border = null)
}

/**
 * The 6 bands as points on the curve the filters really make (computed from the same filters the player runs).
 * Drag a point up or down (±12 dB, half-dB steps); a tap sets it to where you tapped. Touching it turns the equalizer on.
 */
@Composable
private fun EqEditor(eq: List<Float>, on: Boolean) {
    val sound = AxdioApp.instance.sound
    var active by remember { mutableIntStateOf(-1) }
    val accent = MaterialTheme.colorScheme.primary
    val measurer = rememberTextMeasurer()
    val labelStyle = MaterialTheme.typography.labelSmall.merge(TextStyle(color = TextMid))
    val rate = 48000
    val bands = remember { Array(Eq.BANDS.size) { Biquad(1) } }
    val curve = remember(eq) {
        bands.forEachIndexed { i, b -> b.set(if (i == 0) 0 else if (i == bands.size - 1) 2 else 1, Eq.BANDS[i].toDouble(), Eq.Q.toDouble(), eq[i], rate) }
        val lo = ln(30.0); val hi = ln(20000.0)
        FloatArray(120) { k -> val f = kotlin.math.exp(lo + (hi - lo) * k / 119); bands.sumOf { it.responseDb(f, rate) }.toFloat() }
    }
    Column(Modifier.padding(16.dp, 8.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Surface1).padding(vertical = 12.dp)
        .alpha(if (on) 1f else 0.5f)) {
        Text(if (active >= 0) "${bandLabel(Eq.BANDS[active])} Hz  ${dbText(eq[active])}" else " ",
            style = MaterialTheme.typography.labelLarge, color = TextMid, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
        val desc = Eq.BANDS.indices.joinToString(", ") { "${bandLabel(Eq.BANDS[it])} Hz ${dbText(eq[it])}" }
        Canvas(Modifier.fillMaxWidth().height(210.dp).padding(horizontal = 8.dp).semantics { contentDescription = "Equalizer: $desc" }
            .pointerInput(Unit) {
                val pad = 18.dp.toPx()
                fun xOf(i: Int) = pad + i * (size.width - 2 * pad) / (Eq.BANDS.size - 1)
                val mid = (size.height - 22.dp.toPx()) / 2
                fun dbAt(y: Float) = (mid - y) / (mid - pad) * Eq.MAX_DB
                fun nearest(x: Float) = Eq.BANDS.indices.minBy { abs(xOf(it) - x) }
                detectDragGestures(
                    onDragStart = { p -> active = nearest(p.x); if (!sound.now.eqOn) sound.update { it.copy(eqOn = true) } },
                    onDragEnd = { if (active >= 0) sound.setBand(active, sound.now.eq[active], true); active = -1 },
                    onDragCancel = { if (active >= 0) sound.setBand(active, sound.now.eq[active], true); active = -1 },
                ) { ch, _ -> if (active >= 0) sound.setBand(active, dbAt(ch.position.y), false) }
            }
            .pointerInput(Unit) {
                val pad = 18.dp.toPx()
                detectTapGestures { p ->
                    val i = Eq.BANDS.indices.minBy { abs(pad + it * (size.width - 2 * pad) / (Eq.BANDS.size - 1) - p.x) }
                    if (!sound.now.eqOn) sound.update { it.copy(eqOn = true) }
                    val mid = (size.height - 22.dp.toPx()) / 2
                    sound.setBand(i, (mid - p.y) / (mid - pad) * Eq.MAX_DB, true)
                }
            }) {
            val pad = 18.dp.toPx()
            val plotH = size.height - 22.dp.toPx()
            val mid = plotH / 2
            val yOf = { db: Float -> mid - db / Eq.MAX_DB * (mid - pad) }
            val xOf = { i: Int -> pad + i * (size.width - 2 * pad) / (Eq.BANDS.size - 1) }
            // Grid: 0 dB and ±6 / ±12, and a line per band.
            listOf(-12f, -6f, 0f, 6f, 12f).forEach { d -> drawLine(if (d == 0f) Surface3 else Surface2, Offset(0f, yOf(d)), Offset(size.width, yOf(d)), 1.dp.toPx()) }
            Eq.BANDS.indices.forEach { i -> drawLine(Surface2, Offset(xOf(i), pad / 2), Offset(xOf(i), plotH - pad / 2), 1.dp.toPx()) }
            // The real response, drawn on the same log-frequency spacing the points use (60 Hz … 15 kHz evenly apart).
            val lf = Eq.BANDS.map { ln(it.toDouble()) }
            fun xFreq(f: Double): Float {
                val l = ln(f)
                val k = lf.indexOfLast { it <= l }.coerceIn(0, lf.size - 2)
                return (xOf(k) + (xOf(k + 1) - xOf(k)) * ((l - lf[k]) / (lf[k + 1] - lf[k]))).toFloat()
            }
            val lo = ln(30.0); val hi = ln(20000.0)
            val path = Path()
            curve.forEachIndexed { k, db ->
                val f = kotlin.math.exp(lo + (hi - lo) * k / 119)
                val x = xFreq(f).coerceIn(0f, size.width); val y = yOf(db.coerceIn(-15f, 15f))
                if (k == 0) path.moveTo(x, y) else path.lineTo(x, y)
            }
            drawPath(path, accent, style = Stroke(2.5.dp.toPx()))
            eq.forEachIndexed { i, d ->
                val c = Offset(xOf(i), yOf(d))
                drawCircle(accent, if (i == active) 9.dp.toPx() else 7.dp.toPx(), c)
                drawCircle(Surface1, 3.dp.toPx(), c)
                val t = measurer.measure(bandLabel(Eq.BANDS[i]), labelStyle)
                drawText(t, topLeft = Offset(xOf(i) - t.size.width / 2f, size.height - t.size.height))
            }
        }
    }
}

