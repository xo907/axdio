package com.xo.axdio.share

import android.content.ContentResolver
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Bundle
import android.util.Base64
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.IntentCompat
import androidx.core.content.pm.ShortcutManagerCompat
import coil3.compose.AsyncImage
import com.xo.axdio.AxdioApp
import com.xo.axdio.chat.Conv
import com.xo.axdio.chat.E2State
import com.xo.axdio.chat.MediaRules
import com.xo.axdio.chat.Outgoing
import com.xo.axdio.chat.Person
import com.xo.axdio.chat.ShareRules
import com.xo.axdio.data.ApiException
import com.xo.axdio.ui.screens.Avatar
import com.xo.axdio.ui.screens.ConvAvatar
import com.xo.axdio.ui.screens.SelfAvatar
import com.xo.axdio.ui.screens.SetupGate
import com.xo.axdio.ui.screens.SetupScreen
import com.xo.axdio.ui.screens.UnlockGate
import com.xo.axdio.ui.theme.AxdioTheme
import com.xo.axdio.ui.theme.Bg
import com.xo.axdio.ui.theme.Surface2
import com.xo.axdio.ui.theme.Surface3
import com.xo.axdio.ui.theme.TextHi
import com.xo.axdio.ui.theme.TextLo
import com.xo.axdio.ui.theme.TextMid
import com.xo.axdio.ui.theme.onAccent
import com.xo.axdio.ui.theme.parseAccent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.atomic.AtomicInteger

/*
 * "Share" from another app → Axdio → "Send to…": pick one or more chats (recent ones first, or a friend you haven't
 * chatted with yet), add a message if you like, and send. Photos, videos, audio files and text go out exactly like
 * attachments and messages sent inside a chat: encrypted on this phone (ChatMedia / ChatStore), within the server's
 * limits for chats. Videos and audio are copied into the app's private cache first, so they can finish sending after
 * this screen closes; the copy is deleted once sent. Only content:// files from other apps are accepted, never a
 * path into this app's own storage.
 */
class ShareActivity : ComponentActivity() {
    private lateinit var shared: Shared

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(SystemBarStyle.dark(android.graphics.Color.TRANSPARENT), SystemBarStyle.dark(android.graphics.Color.TRANSPARENT))
        val app = application as AxdioApp
        shared = Shared.from(intent, packageName)
        setContent {
            val signedIn by app.repo.signedIn.collectAsState()
            AxdioTheme(parseAccent(app.prefs.accent)) {
                Box(Modifier.fillMaxSize().background(Bg)) {
                    // Not signed in: sign in first, then this screen carries on with what was shared.
                    if (!signedIn) SetupScreen(app.repo) else ShareScreen(shared) { msg -> if (msg.isNotEmpty()) Toast.makeText(this@ShareActivity, msg, Toast.LENGTH_SHORT).show(); finish() }
                }
            }
        }
    }

    override fun onDestroy() {
        // Closed without sending: nothing will read the copies or prepared files any more.
        if (isFinishing && !shared.sent) shared.discard()
        super.onDestroy()
    }
}

/** What another app shared: files (content:// only), text, and the chat picked in the share sheet, if any. */
class Shared(val uris: List<Uri>, val type: String, val text: String, val chat: String, val refused: Int) {
    @Volatile var sent = false
    /** Prepared items, kept so they can be thrown away if nothing is sent. */
    val items = MutableStateFlow<List<Item>?>(null)
    fun discard() { items.value?.forEach { it.out?.cleanup?.invoke() } }

    companion object {
        fun from(i: Intent?, ownPackage: String): Shared {
            if (i == null) return Shared(emptyList(), "", "", "", 0)
            val raw: List<Uri> = when (i.action) {
                Intent.ACTION_SEND -> listOfNotNull(IntentCompat.getParcelableExtra(i, Intent.EXTRA_STREAM, Uri::class.java))
                Intent.ACTION_SEND_MULTIPLE -> IntentCompat.getParcelableArrayListExtra(i, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
                else -> emptyList()
            }
            // A file:// path or a link into Axdio's own files could make it send its own private data (keys): refused.
            val ok = raw.filter { it.scheme == ContentResolver.SCHEME_CONTENT && it.authority?.startsWith(ownPackage) != true }
            val text = ShareRules.text(i.getStringExtra(Intent.EXTRA_SUBJECT), i.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString())
            return Shared(ok.distinct(), i.type.orEmpty(), text, ShareRules.cidOf(i.getStringExtra(ShortcutManagerCompat.EXTRA_SHORTCUT_ID)), raw.size - ok.size)
        }
    }
}

/** One shared file, ready to send ([out]) or with the reason it can't be ([problem]). */
class Item(val uri: Uri, val kind: String, val out: Outgoing?, val problem: String, val name: String)

/** A chat to send to: a conversation, or a friend there's no chat with yet (started when Send is tapped). */
private data class Target(val key: String, val conv: Conv?, val friend: Person?)

/** Sending outlives the screen (Hide), so it runs here and the screen only watches. */
private object Sender {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
}

private val chat get() = AxdioApp.instance.chat

@Composable
private fun ShareScreen(shared: Shared, close: (String) -> Unit) {
    val app = AxdioApp.instance
    val state by chat.state.collectAsState()
    val online by app.downloads.online.collectAsState()
    var tried by remember { mutableStateOf(false) }   // asked the server once: still "loading" then means it can't be reached
    LaunchedEffect(Unit) { runCatching { chat.init() }; tried = true }
    LaunchedEffect(state) { if (state == E2State.READY && !chat.listReady.value) runCatching { chat.refresh() } }
    Column(Modifier.fillMaxSize().imePadding()) {
        Top("Send to…", what(shared)) { close("") }
        when {
            shared.uris.isEmpty() && shared.text.isBlank() -> Message(if (shared.refused > 0) "Axdio can't send that file." else "There's nothing to send.")
            state == E2State.OFF -> Message(if (app.prefs.guest) "Sign in with your account to send things to your friends." else "Messages are turned off on this server.")
            state == E2State.LOADING -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                if (online && !tried) CircularProgressIndicator() else Text(if (online) "Couldn't reach your Axdio server. Check the connection and try again." else "You're offline. Connect to send this to a chat.", color = TextMid, textAlign = TextAlign.Center, modifier = Modifier.padding(24.dp))
            }
            state == E2State.NONE -> SetupGate()
            state == E2State.LOCKED -> UnlockGate()
            else -> Picker(shared, online, close)
        }
    }
}

@Composable
private fun Top(title: String, sub: String, onClose: () -> Unit) {
    Row(Modifier.fillMaxWidth().statusBarsPadding().height(56.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = onClose, modifier = Modifier.padding(start = 4.dp)) { Icon(Icons.Rounded.Close, "Close") }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleLarge, maxLines = 1)
            if (sub.isNotEmpty()) Text(sub, style = MaterialTheme.typography.bodySmall, color = TextMid, maxLines = 1)
        }
    }
}

@Composable
private fun Message(text: String) {
    Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
        Text(text, style = MaterialTheme.typography.bodyLarge, color = TextMid, textAlign = TextAlign.Center)
    }
}

private fun what(s: Shared): String {
    if (s.uris.isEmpty()) return if (s.text.startsWith("http://") || s.text.startsWith("https://")) "A link" else if (s.text.isNotBlank()) "Text" else ""
    val n = minOf(s.uris.size, ShareRules.MAX_FILES)
    val noun = when (ShareRules.kindOf(s.type)) { "image" -> "photo"; "video" -> "video"; "voice" -> "audio file"; else -> "file" }
    return if (n == 1) "1 $noun" else "$n ${noun}s"
}

@Composable
private fun ColumnScope.Picker(shared: Shared, online: Boolean, close: (String) -> Unit) {
    val app = AxdioApp.instance
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val convs by chat.convs.collectAsState()
    val listReady by chat.listReady.collectAsState()
    val friends by chat.friends.collectAsState()
    val items by shared.items.collectAsState()
    val me = chat.user
    var q by remember { mutableStateOf("") }
    var picked by remember { mutableStateOf(if (shared.chat.isNotEmpty()) listOf(shared.chat) else emptyList()) }
    var caption by remember { mutableStateOf(shared.text) }
    var sending by remember { mutableStateOf<Sending?>(null) }
    LaunchedEffect(Unit) { runCatching { chat.loadFriends() } }
    // Get the files ready (size, length, a picture for the preview) and check them against the server's limits.
    LaunchedEffect(Unit) {
        if (shared.items.value != null) return@LaunchedEffect
        val l = chat.mediaLimits
        shared.items.value = shared.uris.take(ShareRules.MAX_FILES).map { u ->
            val mime = ctx.contentResolver.getType(u) ?: shared.type.takeIf { !it.endsWith("/*") }.orEmpty()
            val kind = ShareRules.kindOf(mime.ifEmpty { shared.type })
            val name = u.lastPathSegment.orEmpty().substringAfterLast('/').take(60)
            runCatching {
                val problem = when {
                    kind.isEmpty() -> "This kind of file can't be sent in a chat"
                    l == null || !l.allows(kind) -> (when (kind) { "image" -> "Photos"; "video" -> "Videos"; else -> "Audio files" }) + " can't be sent in chats on this server"
                    else -> ""
                }
                if (problem.isNotEmpty()) return@runCatching Item(u, kind, null, problem, name)
                val o = when (kind) { "image" -> chat.media.prepImage(u); "video" -> chat.media.prepVideo(u); else -> chat.media.prepAudio(u, mime) }
                if (o.size > l!!.max) { o.cleanup(); Item(u, kind, null, "Too big: attachments can be up to ${MediaRules.size(l.max)} here", o.name.ifEmpty { name }) }
                else Item(u, kind, o, "", o.name.ifEmpty { name })
            }.getOrElse { Item(u, kind, null, (it as? ApiException)?.message ?: "This file can't be opened here", name) }
        }
    }

    val s = sending
    if (s != null) { SendingView(s, close); return }

    val sendable = items.orEmpty().filter { it.out != null }
    val dmWith = remember(convs, me) { convs.filter { it.kind == "dm" && !it.secret }.map { it.peer(me) }.toSet() }
    val hasSelf = remember(convs) { convs.any { it.kind == "self" } }
    val needle = q.trim().lowercase()
    val showSelf = !hasSelf && (needle.isEmpty() || needle in "note to self")
    val targets = remember(convs, friends, dmWith, needle, me) {
        val cs = convs.filter { it.id.isNotEmpty() && (needle.isEmpty() || needle in it.title(me).lowercase()) }.map { Target(it.id, it, null) }
        val fs = friends.filter { it.username !in dmWith && (needle.isEmpty() || needle in it.name.lowercase() || needle in it.username.lowercase()) }.map { Target("@" + it.username, null, it) }
        cs to fs
    }
    val withFiles = shared.uris.isNotEmpty()
    val noneSendable = withFiles && items != null && sendable.isEmpty() && caption.isBlank()

    Preview(shared, items)
    if (shared.refused > 0) Text("${shared.refused} of the shared files can't be sent from here.", color = TextMid, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(horizontal = 16.dp))
    items.orEmpty().filter { it.problem.isNotEmpty() }.forEach {
        Text((if (it.name.isNotEmpty()) it.name + ": " else "") + it.problem, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall,
            maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(horizontal = 16.dp, vertical = 2.dp))
    }
    if (convs.size + friends.size > 6) TextField(q, { q = it }, Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp), singleLine = true,
        placeholder = { Text("Search chats and friends") }, leadingIcon = { Icon(Icons.Rounded.Search, null) }, shape = RoundedCornerShape(12.dp), colors = fieldColors())
    Box(Modifier.weight(1f)) {
        when {
            !listReady -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            !showSelf && targets.first.isEmpty() && targets.second.isEmpty() -> Message(if (needle.isNotEmpty()) "No chats or friends match \"$q\"." else "No chats yet. Add friends under Friends in the web player, then you can send them things from here.")
            else -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(vertical = 4.dp)) {
                if (showSelf) {
                    item(key = SELF_KEY) {
                        TargetRow(SELF_KEY in picked, true, { SelfAvatar(44) }, "Note to Self", "Private encrypted notes", false) {
                            picked = if (SELF_KEY in picked) picked - SELF_KEY else picked + SELF_KEY
                        }
                    }
                }
                if (targets.first.isNotEmpty()) item { Label("Recent chats") }
                items(targets.first, key = { it.key }) { t ->
                    val c = t.conv!!
                    val problem = remember(c) { chat.sendProblem(c) }
                    val sub = problem.ifEmpty { if (c.secret) "Secret chat" else if (c.kind == "self") "Private notes" else if (c.kind == "group") "${c.st.members.size} people" else "" }
                    TargetRow(t.key in picked, problem.isEmpty(), { ConvAvatar(c, 44) }, c.title(me), sub, c.secret) {
                        picked = if (t.key in picked) picked - t.key else picked + t.key
                    }
                }
                if (targets.second.isNotEmpty()) item { Label("Friends") }
                items(targets.second, key = { it.key }) { t ->
                    val f = t.friend!!
                    TargetRow(t.key in picked, true, { Avatar(f, 44) }, f.name, "@" + f.username, false) {
                        picked = if (t.key in picked) picked - t.key else picked + t.key
                    }
                }
            }
        }
    }
    Column(Modifier.fillMaxWidth().background(Bg).navigationBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp)) {
        if (withFiles && !online) Text("You're offline. Files can be sent once you're connected.", color = TextMid, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(bottom = 6.dp))
        TextField(caption, { if (it.length <= 4000) caption = it }, Modifier.fillMaxWidth().heightIn(max = 140.dp),
            placeholder = { Text(if (withFiles) "Add a message (optional)" else "Message") }, shape = RoundedCornerShape(12.dp), colors = fieldColors(),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
        Spacer(Modifier.height(8.dp))
        val busy = withFiles && items == null
        Button(onClick = {
            val run = Sending(picked.size)
            sending = run
            shared.sent = true
            run.start(picked, convs, friends, sendable, caption.trim(), app)
        }, enabled = picked.isNotEmpty() && !busy && !noneSendable && (sendable.isNotEmpty() || caption.isNotBlank()) && (online || sendable.isEmpty()),
            modifier = Modifier.fillMaxWidth()) {
            Text(when { busy -> "Getting it ready…"; picked.size > 1 -> "Send to ${picked.size} chats"; else -> "Send" })
        }
    }
}

@Composable
private fun fieldColors() = TextFieldDefaults.colors(focusedContainerColor = Surface2, unfocusedContainerColor = Surface2, focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent)

@Composable
private fun Label(text: String) {
    Text(text, style = MaterialTheme.typography.labelLarge, color = TextMid, modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 12.dp, bottom = 4.dp))
}

@Composable
private fun TargetRow(on: Boolean, enabled: Boolean, avatar: @Composable () -> Unit, title: String, sub: String, secret: Boolean, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(enabled = enabled, onClick = onClick).padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.alpha(if (enabled) 1f else 0.45f)) { avatar() }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (secret) { Icon(Icons.Rounded.Lock, "Secret chat", Modifier.size(14.dp), tint = TextMid); Spacer(Modifier.width(4.dp)) }
                Text(title, style = MaterialTheme.typography.titleSmall, color = if (enabled) TextHi else TextLo, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (sub.isNotEmpty()) Text(sub, style = MaterialTheme.typography.bodySmall, color = if (enabled) TextMid else TextLo, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        if (enabled) Box(Modifier.size(24.dp).clip(CircleShape).background(if (on) MaterialTheme.colorScheme.primary else Surface3), contentAlignment = Alignment.Center) {
            if (on) Icon(Icons.Rounded.Check, "Picked", Modifier.size(16.dp), tint = onAccent(MaterialTheme.colorScheme.primary))
        }
    }
}

/** What's being sent: the photos themselves, a video's poster, an audio file's length, or the start of the text. */
@Composable
private fun Preview(shared: Shared, items: List<Item>?) {
    if (shared.uris.isEmpty()) return
    if (items == null) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp); Spacer(Modifier.width(10.dp)); Text("Getting it ready…", color = TextMid)
        }
        return
    }
    LazyRow(Modifier.fillMaxWidth(), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        items(items, key = { it.uri.toString() }) { item ->
            Box(Modifier.size(76.dp).clip(RoundedCornerShape(12.dp)).background(Surface2), contentAlignment = Alignment.Center) {
                when (item.kind) {
                    "image" -> AsyncImage(item.uri, item.name, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                    "video" -> {
                        val poster = remember(item.out) { item.out?.thumb?.let(::dataImage) }
                        if (poster != null) Image(poster, item.name, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                        Icon(Icons.Rounded.PlayArrow, null, Modifier.size(28.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.45f)), tint = Color.White)
                    }
                    else -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(Icons.Rounded.Mic, null, tint = TextHi)
                        if ((item.out?.dur ?: 0.0) > 0) Text(MediaRules.dur(item.out!!.dur), style = MaterialTheme.typography.labelSmall, color = TextMid)
                    }
                }
                if (item.problem.isNotEmpty()) Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.6f)), contentAlignment = Alignment.Center) {
                    Icon(Icons.Rounded.Close, "Can't be sent", tint = Color.White)
                }
            }
        }
    }
}

private fun dataImage(url: String): ImageBitmap? = if (url.isEmpty()) null else runCatching {
    val b = Base64.decode(url.substringAfter(","), Base64.DEFAULT)
    BitmapFactory.decodeByteArray(b, 0, b.size)?.asImageBitmap()
}.getOrNull()

/* ---------- Sending ---------- */

private const val SELF_KEY = "\$self"

/** One Send: which uploads and messages it started, and what went wrong. Runs in [Sender]'s scope. */
private class Sending(val chats: Int) {
    val lids = MutableStateFlow<List<String>>(emptyList())
    val texts = MutableStateFlow<List<String>>(emptyList())        // conversations a text message was queued in
    val problems = MutableStateFlow<List<String>>(emptyList())
    val started = MutableStateFlow(false)                          // everything has been handed over

    fun start(picked: List<String>, convs: List<Conv>, friends: List<Person>, files: List<Item>, text: String, app: AxdioApp) = Sender.scope.launch {
        val me = app.chat.user
        // Each chat gets its own encrypted copy, so each file is shared out; its copy on disk goes when the last is done.
        val outs = try { files.map { fanOut(keep(app, it.out!!), picked.size) } } catch (e: Exception) {
            problems.value = problems.value + ((e as? ApiException)?.message ?: "Couldn't read the shared file"); files.forEach { it.out?.cleanup?.invoke() }; started.value = true; return@launch
        }
        for ((ti, key) in picked.withIndex()) {
            var name = if (key == SELF_KEY) "Note to Self" else key.removePrefix("@")
            val problem = runCatching {
                val c = when {
                    key == SELF_KEY -> app.chat.self().also { name = it.title(me) }
                    key.startsWith("@") -> app.chat.dm(key.removePrefix("@")).also { name = it.title(me) }
                    else -> (app.chat.conv(key) ?: convs.firstOrNull { it.id == key } ?: throw ApiException("That conversation is gone.")).also { name = it.title(me) }
                }
                friends.firstOrNull { "@" + it.username == key }?.let { name = it.name }
                app.chat.sendProblem(c).takeIf { it.isNotEmpty() }?.let { throw ApiException(it) }
                if (outs.isEmpty()) { app.chat.send(c.id, text); texts.value = texts.value + c.id }
                else outs.forEachIndexed { i, o ->
                    app.chat.media.send(c.id, o[ti], if (i == 0) text else "") { lid -> lids.value = lids.value + lid }
                        ?.let { p -> problems.value = problems.value + "$name: $p" }
                }
            }.exceptionOrNull()
            if (problem != null) {
                outs.forEach { it[ti].cleanup() }   // this chat won't read its copies
                problems.value = problems.value + "$name: " + ((problem as? ApiException)?.message ?: "Couldn't send it there")
            }
        }
        started.value = true
    }

    /** Copies a video or audio file into the app's cache, so it can keep sending after the other app takes its file back. */
    private suspend fun keep(app: AxdioApp, o: Outgoing): Outgoing {
        if (o.bytes != null) return o   // photos are already in memory
        return withContext(Dispatchers.IO) {
            val dir = app.cacheDir.resolve("share").apply { mkdirs() }
            val f = File.createTempFile("s", ".part", dir)
            try { o.open().use { input -> f.outputStream().use { input.copyTo(it) } } }
            catch (e: Exception) { f.delete(); throw ApiException("Couldn't read the shared file") }
            finally { o.cleanup() }
            Outgoing(o.kind, o.mime, f.length(), { f.inputStream() }, o.w, o.h, o.dur, o.thumb, o.wave, o.name, null, cleanup = { f.delete() })
        }
    }

    private fun fanOut(o: Outgoing, n: Int): List<Outgoing> {
        val left = AtomicInteger(n)
        return List(n) { Outgoing(o.kind, o.mime, o.size, o.open, o.w, o.h, o.dur, o.thumb, o.wave, o.name, o.bytes, cleanup = { if (left.decrementAndGet() == 0) o.cleanup() }) }
    }
}

@Composable
private fun SendingView(s: Sending, close: (String) -> Unit) {
    val started by s.started.collectAsState()
    val lids by s.lids.collectAsState()
    val texts by s.texts.collectAsState()
    val problems by s.problems.collectAsState()
    val uploads by chat.media.uploads.collectAsState()
    val mine = uploads.filter { it.lid in lids }
    val failed = mine.filter { it.err.isNotEmpty() }
    val going = mine.filter { it.err.isEmpty() }
    // Text messages: gone from the chat's outbox once sent; "failed" without a reason means waiting for a connection.
    var textsLeft by remember { mutableStateOf(0) }
    var textsWaiting by remember { mutableStateOf(0) }
    var textErrors by remember { mutableStateOf(listOf<String>()) }
    LaunchedEffect(texts, started) {
        while (true) {
            val boxes = texts.map { chat.outbox(it).value }
            textsLeft = boxes.count { b -> b.any { !it.failed } }
            textsWaiting = boxes.count { b -> b.isNotEmpty() && b.all { it.failed && it.err.isEmpty() } }
            textErrors = boxes.flatMap { b -> b.filter { it.failed && it.err.isNotEmpty() }.map { it.err } }
            delay(250)
        }
    }
    val done = started && going.isEmpty() && textsLeft == 0
    val allProblems = problems + failed.map { it.err } + textErrors
    LaunchedEffect(done, allProblems.size) {
        if (done && allProblems.isEmpty()) close(if (textsWaiting > 0) "It'll be sent when you're back online" else if (s.chats > 1) "Sent to ${s.chats} chats" else "Sent")
    }
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        if (!done) {
            Text("Sending…", style = MaterialTheme.typography.headlineSmall)
            Spacer(Modifier.height(16.dp))
            val p = if (going.isEmpty()) null else going.map { it.progress }.average().toFloat()
            if (p == null) LinearProgressIndicator(Modifier.fillMaxWidth().clip(CircleShape)) else LinearProgressIndicator(progress = { p }, modifier = Modifier.fillMaxWidth().clip(CircleShape))
            Spacer(Modifier.height(12.dp))
            Text(if (started) "Encrypted on this phone before it's sent. You can hide this: it keeps sending in the background." else "Encrypted on this phone before it's sent.", color = TextMid, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodySmall)
        } else Text(if (allProblems.isEmpty()) "Sent" else "Some of it wasn't sent", style = MaterialTheme.typography.headlineSmall)
        allProblems.distinct().forEach { Text(it, color = MaterialTheme.colorScheme.error, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 8.dp)) }
        Spacer(Modifier.height(20.dp))
        // Hide only once everything is handed over: until then the shared files may still be being read.
        if (started) TextButton(onClick = { close("") }) { Text(if (done) "Close" else "Hide") }
        if (done && failed.isNotEmpty()) Text("Failed files are also shown in the chat, where you can dismiss them.", color = TextLo, style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center)
    }
}
