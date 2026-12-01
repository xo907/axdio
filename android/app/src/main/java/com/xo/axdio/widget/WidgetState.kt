package com.xo.axdio.widget

import org.json.JSONArray
import org.json.JSONObject

/** The widget's layouts, by the room it has on the home screen. */
enum class WidgetSize { MINI, COMPACT, SQUARE, WIDE, LARGE }

fun widgetSize(widthDp: Int, heightDp: Int): WidgetSize = when {
    heightDp < 110 -> if (widthDp < 200) WidgetSize.MINI else WidgetSize.COMPACT
    widthDp < 230 -> WidgetSize.SQUARE
    heightDp < 128 -> WidgetSize.COMPACT
    heightDp < 230 -> WidgetSize.WIDE
    else -> WidgetSize.LARGE
}

/** "3:07", or "1:02:09" past an hour; nothing while the length isn't known. */
fun widgetTime(ms: Long): String {
    if (ms <= 0) return ""
    val s = ms / 1000
    return if (s >= 3600) "%d:%02d:%02d".format(java.util.Locale.ROOT, s / 3600, s / 60 % 60, s % 60)
    else "%d:%02d".format(java.util.Locale.ROOT, s / 60, s % 60)
}

/** What the widget shows, kept so it can be drawn when the app isn't running. */
data class WidgetState(
    val rel: String = "", val title: String = "", val artist: String = "", val playing: Boolean = false,
    val posMs: Long = 0, val durMs: Long = 0, val shuffle: Boolean = false, val repeat: Int = 0,
) {
    val empty get() = rel.isEmpty()

    fun toJson(): String = JSONObject().put("r", rel).put("t", title).put("a", artist).put("pos", posMs).put("dur", durMs)
        .put("s", shuffle).put("rp", repeat).toString()

    companion object {
        /** What was saved, paused: it's only read when the player isn't running. */
        fun fromJson(s: String?): WidgetState? = runCatching {
            val o = JSONObject(s ?: return null)
            WidgetState(o.optString("r"), o.optString("t"), o.optString("a"), false, o.optLong("pos"), o.optLong("dur"), o.optBoolean("s"), o.optInt("rp"))
        }.getOrNull()

        /** From the queue kept for next time (the widget's first drawing after updating from an older version). */
        fun fromQueue(items: String?, index: Int, posMs: Long): WidgetState? = runCatching {
            val o = JSONArray(items ?: return null).optJSONObject(index) ?: return null
            WidgetState(o.optString("r"), o.optString("t"), o.optString("a"), posMs = posMs)
        }.getOrNull()
    }
}
