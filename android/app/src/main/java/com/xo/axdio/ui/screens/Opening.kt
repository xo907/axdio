package com.xo.axdio.ui.screens

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.Shader
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.asAndroidPath
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.xo.axdio.data.LoadState
import com.xo.axdio.data.Repository
import com.xo.axdio.data.StepState
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalTime
import kotlin.math.max
import kotlin.math.sin

/** Which sky it is, as on the website (web/app/opening.js). */
fun openingHour(h: Int): String = when { h < 5 || h >= 21 -> "night"; h < 9 -> "dawn"; h < 17 -> "day"; else -> "dusk" }
fun openingGreeting(h: Int): String = when { h < 5 -> "Still up?"; h < 12 -> "Good morning."; h < 17 -> "Good afternoon."; else -> "Good evening." }

private fun c(hex: String, alpha: Float = 1f): Int = android.graphics.Color.parseColor(hex).let { android.graphics.Color.argb((alpha * 255).toInt(), android.graphics.Color.red(it), android.graphics.Color.green(it), android.graphics.Color.blue(it)) }

/** One painted layer: a picture and where on the screen it starts (only the part with something on it is kept). */
private class Layer(val image: ImageBitmap, val top: Float, val left: Float)

/**
 * The valley at one hour, painted once into a few layers that then only move, so it stays smooth while the library is
 * being read. The shapes are the website's own (assets/opening.json, written by android/tools/opening.js). Measures
 * are the scene's: 1600 x 1000, its bottom at the screen's, its middle in the middle.
 */
private class Valley(json: JSONObject, hour: String, val w: Int, val h: Int, accent: Int) {
    val s = max(w / 1600f, h / 1000f)
    val left = (w - 1600 * s) / 2
    val up = h - 1000 * s
    fun x(v: Float) = left + v * s
    fun y(v: Float) = up + v * s

    private val p = json.getJSONObject("hours").getJSONObject(hour)
    private val sky = p.getJSONArray("sky"); private val hills = p.getJSONArray("hills"); private val woods = p.getJSONArray("wood")
    private val starry = p.getDouble("stars").toFloat()
    val mist = Color(c(p.getString("mist")))
    val dark = hour == "night" || hour == "dusk"
    private fun path(d: String): Path = PathParser().parsePathString(d).toPath().asAndroidPath()
    private val ground = json.getJSONArray("ground"); private val wood = json.getJSONArray("wood")
    private val way = path(json.getString("way"))
    private fun fill(color: Int) = Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = color }
    private fun fill(sh: Shader, alpha: Float = 1f) = Paint(Paint.ANTI_ALIAS_FLAG).apply { shader = sh; this.alpha = (alpha * 255).toInt() }
    private fun down(y0: Float, y1: Float, colors: IntArray, at: FloatArray? = null) = LinearGradient(0f, y0, 0f, y1, colors, at, Shader.TileMode.CLAMP)
    private fun glow(x: Float, y: Float, r: Float, colors: IntArray, at: FloatArray? = null) = RadialGradient(x, y, r, colors, at, Shader.TileMode.CLAMP)

    private fun layer(from: Float = Float.NEGATIVE_INFINITY, to: Float = 1000f, wide: Float = 0f, draw: (Canvas) -> Unit): Layer {
        val pad = (wide * s).toInt()                    // painted past the sides, for a layer that moves sideways
        val top = max(0f, if (from.isInfinite()) 0f else y(from)).toInt().coerceAtMost(h - 1)
        val bottom = y(to).toInt().coerceIn(top + 1, h)
        val b = Bitmap.createBitmap(w + 2 * pad, bottom - top, Bitmap.Config.ARGB_8888)
        val cv = Canvas(b)
        cv.translate(left + pad, up - top); cv.scale(s, s)
        draw(cv)
        return Layer(b.asImageBitmap(), top.toFloat(), -pad.toFloat())
    }
    private fun hill(cv: Canvas, i: Int) {
        val d = path(ground.getString(i)); val top = floatArrayOf(610f, 655f, 705f, 752f, 880f)[i]
        cv.drawPath(d, fill(c(hills.getString(i))))
        cv.drawPath(d, fill(down(top, top + floatArrayOf(130f, 140f, 160f, 230f, 130f)[i], intArrayOf(c(hills.getString(i)), if (i < 3) c(p.getString("mist")) else c(hills.getString(4)))), floatArrayOf(.42f, .36f, .26f, .9f, 1f)[i]))
    }
    private fun trees(cv: Canvas, i: Int) = cv.drawPath(path(wood.getString(i - 1)), fill(c(woods.getString(i - 1))))
    private fun stars(cv: Canvas, a: JSONArray) { for (k in 0 until a.length()) { val t = a.getJSONArray(k); cv.drawCircle(t.f(0), t.f(1), t.f(2), fill(c("#e6eeff", t.f(3) * starry))) } }
    private fun clouds(cv: Canvas, a: JSONArray) {
        val o = if (starry == 1f) .16f else .30f
        for (k in 0 until a.length()) {
            val t = a.getJSONArray(k)
            cv.save(); cv.translate(t.f(0), t.f(1)); cv.scale(t.f(2), t.f(3))
            cv.drawCircle(0f, 0f, 1f, fill(glow(0f, 0f, 1f, intArrayOf(c(p.getString("cloud"), o), c(p.getString("cloud"), 0f)))))
            cv.restore()
        }
    }
    private fun JSONArray.f(i: Int) = getDouble(i).toFloat()
    private fun lawn(cv: Canvas, rx: Float, ry: Float, y: Float, a: Float) {
        cv.save(); cv.translate(801f, y); cv.scale(rx, ry)
        cv.drawCircle(0f, 0f, 1f, fill(glow(0f, 0f, 1f, intArrayOf(c("#ffc774", a), c("#ffa24d", 0f)))))
        cv.restore()
    }
    private fun window(cv: Canvas, x: Float) {
        cv.drawRect(x - 7.5f, 721f, x + 7.5f, 739f, fill(c("#ffd98a")))
        val bar = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = c("#4a3018", .75f); strokeWidth = 1.5f }
        cv.drawLine(x, 721f, x, 739f, bar); cv.drawLine(x - 7.5f, 730f, x + 7.5f, 730f, bar)
    }
    private val door = "M793 762V738a7 7 0 0 1 14 0V762Z"

    val back = layer {
        it.drawRect(-9000f, -9000f, 9000f, 1000f, fill(down(40f, 720f, IntArray(4) { k -> c(sky.getString(k)) }, floatArrayOf(0f, .42f, .78f, 1f))))
        p.optJSONObject("sun")?.let { sun ->
            val col = sun.getString("color"); val x = sun.getDouble("x").toFloat(); val y = sun.getDouble("y").toFloat()
            it.drawCircle(x, y, 380f, fill(glow(x, y, 380f, intArrayOf(c(col), c(col), c(col, .5f), c(col, .16f), c(col, 0f)), floatArrayOf(0f, .09f, .13f, .45f, 1f)), sun.getDouble("o").toFloat()))
        }
        if (starry > 0) stars(it, json.getJSONArray("stars").getJSONArray(1))
        clouds(it, json.getJSONArray("clouds").getJSONArray(1))
        hill(it, 0)
    }
    val stars = if (starry > 0) layer(to = 620f) { stars(it, json.getJSONArray("stars").getJSONArray(0)) } else null
    val aurora = if (p.getInt("aurora") == 1) layer(to = 560f, wide = 16f) {
        val a = json.getJSONArray("aurora"); val cols = arrayOf("#1ed78a", "#2fe0a0", "#28b8a8")
        for (k in 0 until a.length()) {
            val t = a.getJSONArray(k); val col = cols[t.getInt(0)]; val y0 = t.f(2); val y1 = y0 + t.f(3)
            it.drawRect(t.f(1), y0, t.f(1) + 30, y1, fill(down(y0, y1, intArrayOf(c(col, 0f), c(col, .30f), c(col, .62f), c(col, 0f)), floatArrayOf(0f, .72f, .93f, 1f)), t.f(4)))
        }
    } else null
    val clouds = layer(from = 240f, to = 540f, wide = 32f) { clouds(it, json.getJSONArray("clouds").getJSONArray(0)) }
    val far = layer(from = 600f) { hill(it, 1); trees(it, 1) }
    val mid = layer(from = 640f) { hill(it, 2); trees(it, 2) }
    val home = layer(from = 600f) {
        val wall = fill(c(p.getString("wall"))); val roof = fill(c(p.getString("roof")))
        it.drawPath(path("M814 652h11v44h-11zM812 650h15v5h-15z"), roof)
        it.drawPath(path("M766 702L800 664L834 702V766H766Z"), wall)
        val board = Paint().apply { color = c("#000000", .22f); strokeWidth = 1f }
        for (y in 712 until 760 step 6) it.drawLine(766f, y.toFloat(), 834f, y.toFloat(), board)
        it.drawPath(path("M800 654L845 705L840 710L800 665L760 710L755 705Z"), roof)
        it.drawPath(path(door), roof); it.drawRect(772.5f, 721f, 787.5f, 739f, roof); it.drawRect(812.5f, 721f, 827.5f, 739f, roof); it.drawCircle(800f, 692f, 6.4f, roof)
        hill(it, 3)
        it.drawPath(way, fill(down(760f, 1010f, intArrayOf(c(p.getString("mist"), .20f), c(p.getString("mist"), .05f)))))
        trees(it, 3)
    }
    /** What lights up, in order: the lamp in the left window, the right one, the attic (in the accent), the open door. */
    val lights = listOf(
        layer(from = 580f, to = 900f) { it.drawCircle(800f, 738f, 148f, fill(glow(800f, 738f, 148f, intArrayOf(c("#ffc066", .5f), c("#ff9d4a", .17f), c("#ff9d4a", 0f)), floatArrayOf(0f, .4f, 1f)))); lawn(it, 88f, 17f, 768f, .32f); window(it, 780f) },
        layer(from = 715f, to = 745f) { window(it, 820f) },
        layer(from = 660f, to = 725f) { it.drawCircle(800f, 692f, 30f, fill(glow(800f, 692f, 30f, intArrayOf(accent and 0x00FFFFFF or (0x80 shl 24), accent and 0x00FFFFFF)))); it.drawCircle(800f, 692f, 6.4f, fill(accent)) },
        layer(from = 725f) {
            lawn(it, 96f, 30f, 776f, .5f)
            it.drawPath(way, fill(down(758f, 960f, intArrayOf(c("#ffdf9e", .95f), c("#ffbe6b", .42f), c("#ffa24d", 0f)), floatArrayOf(0f, .3f, 1f))))
            it.drawPath(path(door), fill(c("#ffe7b0")))
        },
    )
    val near = layer(from = 640f) { hill(it, 4); trees(it, 4) }
}

private val FLIES = java.util.Random(12).let { r -> List(11) { floatArrayOf(620 + r.nextFloat() * 370, 795 + r.nextFloat() * 125, r.nextFloat(), .7f + r.nextFloat() * .6f) } }

/**
 * The opening: what's seen while Axdio starts. A house in a valley at the phone's own hour, with a window lit for each
 * thing that's really ready (the server, the library, reading it, the account). Then the door opens and we go in.
 * A tap goes straight in. If something fails, it steps aside for the page that explains it.
 */
@Composable
fun Opening(repo: Repository, onDone: () -> Unit) {
    val ctx = LocalContext.current
    val hour = remember { LocalTime.now().hour }
    val accent = MaterialTheme.colorScheme.primary.toArgb()
    var lit by remember { mutableIntStateOf(0) }
    var skip by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf("") }
    val go = remember { Animatable(0f) }      // going in
    val rise = remember { Animatable(0f) }    // the valley settling as it appears
    val steps by repo.loadSteps.flow.collectAsState()
    LaunchedEffect(steps) { lit = max(lit, steps.count { it.state == StepState.DONE }.coerceAtMost(3)) }
    LaunchedEffect(Unit) { rise.animateTo(1f, tween(2200, easing = CubicBezierEasing(.12f, .8f, .2f, 1f))) }
    LaunchedEffect(Unit) { delay(3500); note = "Gathering your music." }
    LaunchedEffect(Unit) {
        val t0 = System.currentTimeMillis()
        withTimeoutOrNull(45_000) {
            snapshotFlow { skip }.combineReady(repo)
        }
        if (!skip) delay((900 - (System.currentTimeMillis() - t0)).coerceAtLeast(0))
        if (repo.libState.value != LoadState.ERROR) while (lit < 4) { lit++; delay(110) }
        delay(160)
        go.animateTo(1f, tween(760, easing = CubicBezierEasing(.6f, 0f, .75f, .3f)))
        onDone()
    }
    val move = rememberInfiniteTransition(label = "valley")
    val sway by move.animateFloat(-1f, 1f, infiniteRepeatable(tween(11_000), RepeatMode.Reverse), label = "sway")
    val drift by move.animateFloat(-1f, 1f, infiniteRepeatable(tween(46_000, easing = LinearEasing), RepeatMode.Reverse), label = "drift")
    val twinkle by move.animateFloat(.45f, 1f, infiniteRepeatable(tween(4600), RepeatMode.Reverse), label = "twinkle")
    val time by move.animateFloat(0f, 1f, infiniteRepeatable(tween(9000, easing = LinearEasing)), label = "time")
    val lamps = List(4) { i -> animateFloatAsState(if (lit > i) 1f else 0f, tween(800), label = "lamp$i") }

    BoxWithConstraints(
        Modifier.fillMaxSize()
            .graphicsLayer { alpha = 1f - ((go.value - .35f) / .65f).coerceIn(0f, 1f) }
            .background(Brush.verticalGradient(listOf(Color(0xFF04060F), Color(0xFF142A42))))
            .clickable(remember { MutableInteractionSource() }, indication = null, onClickLabel = "Open Axdio") { skip = true },
        contentAlignment = Alignment.TopCenter,
    ) {
        val w = constraints.maxWidth; val h = constraints.maxHeight
        var valley by remember(w, h) { mutableStateOf<Valley?>(null) }
        LaunchedEffect(w, h) { if (w > 0 && h > 0) valley = withContext(Dispatchers.Default) { runCatching { paint(ctx, hour, w, h, accent) }.getOrNull() } }
        val shown by animateFloatAsState(if (valley != null) 1f else 0f, tween(260), label = "shown")
        valley?.let { v ->
            androidx.compose.foundation.layout.Box(
                Modifier.fillMaxSize()
                    .graphicsLayer { alpha = shown; val z = 1f + go.value * 1.6f; scaleX = z; scaleY = z; transformOrigin = TransformOrigin(.5f, v.y(750f) / v.h) }
                    .drawBehind {
                        fun put(l: Layer?, dx: Float = 0f, dy: Float = 0f, a: Float = 1f) { if (l != null && a > 0f) drawImage(l.image, Offset(l.left + dx, l.top + dy), alpha = a) }
                        val settle = (1f - rise.value) * v.s
                        put(v.back)
                        put(v.stars, a = twinkle)
                        put(v.aurora, dx = sway * 14 * v.s, a = .86f + .14f * sway)
                        put(v.clouds, dx = drift * 30 * v.s)
                        put(v.far, dy = 20 * settle); put(v.mid, dy = 34 * settle)
                        val hy = 52 * settle
                        for (i in 0 until 9) {                                    // smoke from the chimney
                            val k = (time + i / 9f) % 1f; val a = (if (k < .12f) k / .12f else (1 - k) / .88f) * .30f; val r = (11 + 36 * k) * v.s
                            val at = Offset(v.x(820 + 40 * k * k), v.y(644 - 160 * k) + hy)
                            drawCircle(Brush.radialGradient(listOf(v.mist.copy(alpha = a), v.mist.copy(alpha = 0f)), at, r), r, at)
                        }
                        put(v.home, dy = hy)
                        v.lights.forEachIndexed { i, l -> put(l, dy = hy, a = lamps[i].value) }
                        if (v.dark) FLIES.forEach { f ->
                            val k = ((time + f[2]) % 1f) * 6.2832f; val r = 6 * v.s
                            val at = Offset(v.x(f[0] + 10 * sin(k)), v.y(f[1] - 8 * sin(k * 2)) + hy)
                            drawCircle(Brush.radialGradient(0f to Color(0xFFF4FFB8), .24f to Color(0xBFD9F07A), 1f to Color(0x009BE36A), center = at, radius = r), r, at, alpha = (.5f + .5f * sin(k * 3 * f[3])).coerceIn(0f, 1f))
                        }
                        put(v.near, dy = 110 * settle)
                    })
        }
        Column(Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 28.dp).padding(top = maxHeight * .11f).graphicsLayer { alpha = ((rise.value - .15f) / .6f).coerceIn(0f, 1f) * (1f - (go.value * 3f).coerceAtMost(1f)); translationY = (1f - rise.value) * 16.dp.toPx() }, horizontalAlignment = Alignment.CenterHorizontally) {
            Text(openingGreeting(hour), color = Color.White, fontSize = 34.sp, lineHeight = 40.sp, fontWeight = FontWeight.Light, letterSpacing = (-1.2).sp, textAlign = TextAlign.Center)
            Text(note, Modifier.padding(top = 12.dp), color = Color.White.copy(alpha = .84f), fontSize = 15.sp, textAlign = TextAlign.Center)
        }
    }
}

private fun paint(ctx: Context, hour: Int, w: Int, h: Int, accent: Int) =
    Valley(JSONObject(ctx.assets.open("opening.json").bufferedReader().use { it.readText() }), openingHour(hour), w, h, accent)

/** Waits for the library (what's kept on the phone counts), a failure, or a tap. */
private suspend fun kotlinx.coroutines.flow.Flow<Boolean>.combineReady(repo: Repository) {
    kotlinx.coroutines.flow.combine(this, repo.library, repo.libState) { tapped, lib, state -> tapped || lib.tracks.isNotEmpty() || state == LoadState.READY || state == LoadState.ERROR }.first { it }
}
