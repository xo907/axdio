package com.xo.axdio.share

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Shader
import androidx.core.app.Person
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import coil3.SingletonImageLoader
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.toBitmap
import com.xo.axdio.AxdioApp
import com.xo.axdio.MainActivity
import com.xo.axdio.chat.Conv
import com.xo.axdio.chat.E2State
import com.xo.axdio.chat.ShareRules
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/*
 * Direct Share: the few most recent chats this phone can send to are published as sharing shortcuts, so they show
 * up in Android's share sheet with the friend's picture; picking one opens ShareActivity with that chat chosen. The
 * same shortcuts open the chat from a long press on the app icon. Only names and pictures the share sheet shows are
 * handed to Android, never messages. They're removed when the listener signs out, when messages are off or locked
 * on this phone, or when "Recent chats in the share menu" is turned off in Settings.
 */
object ShareShortcuts {
    const val CATEGORY = "com.xo.axdio.category.CHAT_SHARE"
    @Volatile private var published = ""

    fun enabled(ctx: Context): Boolean = ctx.getSharedPreferences("axdio", Context.MODE_PRIVATE).getBoolean("share_shortcuts", true)
    fun setEnabled(ctx: Context, on: Boolean) {
        ctx.getSharedPreferences("axdio", Context.MODE_PRIVATE).edit().putBoolean("share_shortcuts", on).apply()
        if (!on) clear(ctx)
        else {
            published = ""
            val app = AxdioApp.instance
            if (app.chat.state.value == E2State.READY && app.chat.listReady.value) CoroutineScope(Dispatchers.Default).launch { runCatching { publish(app, app.chat.convs.value) } }
        }
    }

    /** Keeps the shortcuts in step with the conversation list (a moment after it settles). The state starts as "off"
     *  before the app has asked the server anything, so only an "off" that follows a check takes them away. */
    @OptIn(FlowPreview::class)
    fun watch(app: AxdioApp, scope: CoroutineScope) {
        scope.launch {
            var prev = E2State.OFF
            app.chat.state.collect { st ->
                if (st == E2State.NONE || st == E2State.LOCKED || (st == E2State.OFF && prev != E2State.OFF)) clear(app)
                prev = st
            }
        }
        scope.launch {
            combine(app.chat.state, app.chat.convs, app.chat.listReady) { st, convs, ready -> if (st == E2State.READY && ready) convs else null }
                .debounce(1_500)
                .collect { convs -> if (convs != null) runCatching { publish(app, convs) } }
        }
    }

    private suspend fun publish(app: AxdioApp, convs: List<Conv>) {
        if (!enabled(app) || !app.prefs.signedIn || app.prefs.guest) { clear(app); return }
        val me = app.chat.user
        val pick = convs.filter { it.id.isNotEmpty() && app.chat.sendProblem(it).isEmpty() }.take(ShareRules.SHORTCUTS)
        val sig = pick.joinToString("|") { c -> c.id + "/" + c.title(me) + "/" + c.others(me).take(2).joinToString(",") { c.person(it).avatar } }
        if (sig == published) return
        val list = pick.mapIndexed { rank, c ->
            val others = c.others(me).map { c.person(it) }
            val face = others.firstOrNull()
            val icon = IconCompat.createWithBitmap(picture(app, face?.avatar.orEmpty(), c.title(me)))
            ShortcutInfoCompat.Builder(app, ShareRules.shortcutId(c.id))
                .setShortLabel(c.title(me).take(24).ifEmpty { "Chat" })
                .setLongLabel(c.title(me).take(60).ifEmpty { "Chat" })
                .setIcon(icon)
                .setLongLived(true)
                .setRank(rank)
                .setCategories(setOf(CATEGORY))
                .setPersons(others.take(3).map { p -> Person.Builder().setName(p.name).setKey(p.username).build() }.toTypedArray())
                .setIntent(Intent(app, MainActivity::class.java).setAction(Intent.ACTION_VIEW).putExtra(MainActivity.OPEN_CHAT, c.id))
                .build()
        }
        withContext(Dispatchers.Main) {
            ShortcutManagerCompat.removeAllDynamicShortcuts(app)
            if (list.isNotEmpty()) ShortcutManagerCompat.addDynamicShortcuts(app, list)
        }
        published = sig
    }

    /** Takes every chat shortcut away (signing out, messages turned off, the switch turned off). */
    fun clear(ctx: Context) {
        published = ""
        runCatching {
            val ids = ShortcutManagerCompat.getDynamicShortcuts(ctx).map { it.id }
            ShortcutManagerCompat.removeAllDynamicShortcuts(ctx)
            if (ids.isNotEmpty()) ShortcutManagerCompat.removeLongLivedShortcuts(ctx, ids)
        }
    }

    /** The friend's picture, round, or their first letter when they have none. */
    private suspend fun picture(app: AxdioApp, avatar: String, title: String): Bitmap {
        val px = 144
        if (avatar.isNotEmpty()) runCatching {
            val req = ImageRequest.Builder(app).data(app.api.artUrl(avatar)).size(px).allowHardware(false).build()
            val r = SingletonImageLoader.get(app).execute(req)
            if (r is SuccessResult) return round(r.image.toBitmap(), px)
        }
        val b = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888)
        val c = Canvas(b)
        c.drawCircle(px / 2f, px / 2f, px / 2f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF2A2A2E.toInt() })
        val t = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFFF4F4F5.toInt(); textSize = px * 0.42f; textAlign = Paint.Align.CENTER; isFakeBoldText = true }
        c.drawText(title.take(1).uppercase().ifEmpty { "?" }, px / 2f, px / 2f - (t.descent() + t.ascent()) / 2, t)
        return b
    }

    private fun round(src: Bitmap, px: Int): Bitmap {
        val s = Bitmap.createScaledBitmap(src, px, px, true)
        val out = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888)
        Canvas(out).drawCircle(px / 2f, px / 2f, px / 2f, Paint(Paint.ANTI_ALIAS_FLAG).apply { shader = BitmapShader(s, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP) })
        return out
    }
}
