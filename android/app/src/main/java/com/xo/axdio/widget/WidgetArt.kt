package com.xo.axdio.widget

import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import androidx.core.graphics.ColorUtils
import androidx.core.graphics.scale
import androidx.palette.graphics.Palette

/** A song's artwork, ready to draw on the widget, with the colours taken from it. */
class WidgetArt(val cover: Bitmap, val tint: Int, val accent: Int) {
    /** The artwork, shrunk until only its colours are left: scaled back up, it's a soft blur (on every Android version). */
    val blur: Bitmap = soften(cover)

    companion object {
        fun of(art: Bitmap, fallbackAccent: Int): WidgetArt {
            val p = runCatching { Palette.from(art).maximumColorCount(16).generate() }.getOrNull()
            val dark = (p?.darkVibrantSwatch ?: p?.darkMutedSwatch ?: p?.dominantSwatch)?.rgb ?: BG
            val bright = (p?.vibrantSwatch ?: p?.lightVibrantSwatch)?.rgb
            return WidgetArt(art, ColorUtils.blendARGB(dark, Color.BLACK, 0.45f), bright?.let(::lively) ?: fallbackAccent)
        }

        const val BG = 0xFF151517.toInt()

        /** Bright enough to stand out on the dark card. */
        private fun lively(c: Int): Int {
            val h = FloatArray(3); ColorUtils.colorToHSL(c, h)
            h[2] = h[2].coerceIn(0.58f, 0.78f)
            return ColorUtils.HSLToColor(h)
        }

        private fun soften(b: Bitmap): Bitmap {
            var out = b.scale(24, 24)
            for (px in intArrayOf(12, 24, 48, 96)) out = out.scale(px, px)
            return out
        }

        /** Dark or white, whichever reads better on [c]. */
        fun on(c: Int): Int = if (ColorUtils.calculateLuminance(c) > 0.36) 0xFF0B0B0C.toInt() else Color.WHITE

        /** The artwork as a square with round corners. */
        fun rounded(src: Bitmap, px: Int, radius: Float): Bitmap {
            val out = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888)
            val side = minOf(src.width, src.height)
            val from = Rect((src.width - side) / 2, (src.height - side) / 2, (src.width + side) / 2, (src.height + side) / 2)
            fill(out, radius) { c, p -> c.drawBitmap(src, from, RectF(0f, 0f, px.toFloat(), px.toFloat()), p) }
            return out
        }

        /** The card behind everything, at the widget's own proportions: the blurred artwork (or a plain gradient), darkened
         *  so the text on it always reads. */
        fun card(art: WidgetArt?, w: Int, h: Int, radius: Float, accent: Int): Bitmap {
            val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            val full = RectF(0f, 0f, w.toFloat(), h.toFloat())
            fill(out, radius) { c, p ->
                if (art != null) {
                    val b = art.blur
                    val k = minOf(b.width.toFloat() / w, b.height.toFloat() / h)
                    val sw = (w * k).toInt().coerceAtLeast(1); val sh = (h * k).toInt().coerceAtLeast(1)
                    c.drawBitmap(b, Rect((b.width - sw) / 2, (b.height - sh) / 2, (b.width + sw) / 2, (b.height + sh) / 2), full, p)
                } else {
                    c.drawColor(BG)
                }
                val tint = art?.tint ?: ColorUtils.blendARGB(BG, accent, 0.18f)
                val shade = Paint(Paint.ANTI_ALIAS_FLAG or Paint.DITHER_FLAG)
                shade.shader = LinearGradient(0f, 0f, w.toFloat(), h.toFloat(), ColorUtils.setAlphaComponent(tint, 150),
                    ColorUtils.setAlphaComponent(ColorUtils.blendARGB(tint, Color.BLACK, 0.5f), 235), Shader.TileMode.CLAMP)
                c.drawRect(full, shade)
                shade.shader = null; shade.color = 0x66000000
                c.drawRect(full, shade)
            }
            return out
        }

        /** Draws, then keeps only what's inside a round-cornered rectangle. */
        private fun fill(out: Bitmap, radius: Float, draw: (Canvas, Paint) -> Unit) {
            val tmp = Bitmap.createBitmap(out.width, out.height, Bitmap.Config.ARGB_8888)
            draw(Canvas(tmp), Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
            val p = Paint(Paint.ANTI_ALIAS_FLAG)
            p.shader = BitmapShader(tmp, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
            Canvas(out).drawRoundRect(RectF(0f, 0f, out.width.toFloat(), out.height.toFloat()), radius, radius, p)
        }
    }
}
