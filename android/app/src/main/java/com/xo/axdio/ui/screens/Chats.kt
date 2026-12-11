package com.xo.axdio.ui.screens

import android.Manifest
import android.content.pm.PackageManager
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.material.icons.rounded.Image
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import com.xo.axdio.chat.ChatMedia
import com.xo.axdio.chat.FileRef
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.Bookmark
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Devices
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.MusicNote
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.Timer
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.PersonAdd
import androidx.compose.material.icons.rounded.PersonRemove
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.RadioButton
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.xo.axdio.AxdioApp
import com.xo.axdio.chat.ChatStore
import com.xo.axdio.chat.Conv
import com.xo.axdio.chat.E2State
import com.xo.axdio.chat.Msg
import com.xo.axdio.chat.Person
import com.xo.axdio.ui.AppState
import com.xo.axdio.ui.LocalApp
import com.xo.axdio.ui.components.Cover
import com.xo.axdio.ui.components.EmptyState
import com.xo.axdio.ui.theme.Surface1
import com.xo.axdio.ui.theme.Surface2
import com.xo.axdio.ui.theme.Surface3
import com.xo.axdio.ui.theme.TextHi
import com.xo.axdio.ui.theme.TextLo
import com.xo.axdio.ui.theme.TextMid
import com.xo.axdio.ui.theme.onAccent
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.text.DateFormat
import java.util.Calendar
import java.util.Date

private val chat get() = AxdioApp.instance.chat

/* ---------- Messages: the conversation list ---------- */

@Composable
fun ChatsScreen() {
    val app = LocalApp.current
    val state by chat.state.collectAsState()
    val convs by chat.convs.collectAsState()
    val ready by chat.listReady.collectAsState()
    LaunchedEffect(Unit) { chat.init() }
    LaunchedEffect(state) { while (state == E2State.READY) { chat.pulse(); delay(5_000) } }
    var picking by remember { mutableStateOf(false) }
    fun openSelf() {
        app.scope.launch {
            runCatching { chat.self() }
                .onSuccess { app.go("chat/" + it.id) }
                .onFailure { app.repo.toast(it.message ?: "Couldn't open Note to Self") }
        }
    }
    Column(Modifier.fillMaxSize()) {
        ChatTop("Messages", action = if (state != E2State.READY) null else { {
            Row(Modifier.padding(end = 4.dp)) {
                IconButton(onClick = { openSelf() }) { Icon(Icons.Rounded.Bookmark, "Note to Self") }
                IconButton(onClick = { picking = true }) { Icon(Icons.Rounded.Edit, "New message") }
            }
        } }) { app.nav.popBackStack() }
        when (state) {
            E2State.OFF -> EmptyState(Icons.Rounded.Lock, "Messages", if (app.repo.prefs.guest) "Sign in to message your friends." else "Messages are turned off on this server.")
            E2State.LOADING -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            E2State.NONE -> SetupGate()
            E2State.LOCKED -> UnlockGate()
            E2State.READY -> when {
                !ready -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                convs.isEmpty() -> EmptyState(Icons.Rounded.Lock, "No messages yet", "Messages here are end-to-end encrypted. Chat with a friend, make a group, or keep notes to yourself.") {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Button(onClick = { picking = true }) { Text("New message") }
                        OutlinedButton(onClick = { openSelf() }) { Text("Note to Self") }
                    }
                }
                else -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
                    items(convs, key = { it.id }) { c -> ConvRow(c) { app.go("chat/" + c.id) } }
                }
            }
        }
    }
    if (picking) NewChat { picking = false }
}

@Composable
private fun ChatTop(title: String, sub: String = "", action: (@Composable () -> Unit)? = null, onBack: () -> Unit) {
    Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.background).statusBarsPadding().height(56.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = onBack, modifier = Modifier.padding(start = 4.dp)) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, "Back") }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (sub.isNotEmpty()) Text(sub, style = MaterialTheme.typography.bodySmall, color = TextMid, maxLines = 1)
        }
        action?.invoke()
    }
}

@Composable
internal fun Avatar(p: Person?, size: Int = 48) {
    val api = AxdioApp.instance.api   // also used by the share screen, which has no LocalApp
    Box(Modifier.size(size.dp).clip(CircleShape).background(Surface3), contentAlignment = Alignment.Center) {
        if (p != null && p.avatar.isNotEmpty()) AsyncImage(api.artUrl(p.avatar), null, Modifier.fillMaxSize())
        else Text((p?.name ?: "?").take(1).uppercase(), color = TextHi, fontWeight = FontWeight.Bold, fontSize = (size / 2.6).sp)
    }
}

@Composable
internal fun SelfAvatar(size: Int = 48) {
    val accent = MaterialTheme.colorScheme.primary
    Box(Modifier.size(size.dp).clip(CircleShape).background(accent), contentAlignment = Alignment.Center) {
        Icon(Icons.Rounded.Bookmark, "Note to Self", Modifier.size((size * 0.52f).dp), tint = onAccent(accent))
    }
}

@Composable
internal fun ConvAvatar(c: Conv, size: Int = 48) {
    val me = chat.user
    when (c.kind) {
        "self" -> SelfAvatar(size)
        "dm" -> Avatar(c.person(c.peer(me)), size)
        else -> Box(Modifier.size(size.dp)) {
            val o = c.others(me)
            Box(Modifier.align(Alignment.TopEnd)) { Avatar(o.getOrNull(0)?.let { c.person(it) }, (size * 0.7).toInt()) }
            Box(Modifier.align(Alignment.BottomStart)) { Avatar(o.getOrNull(1)?.let { c.person(it) }, (size * 0.7).toInt()) }
        }
    }
}

@Composable
private fun ConvRow(c: Conv, onClick: () -> Unit) {
    val me = chat.user
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        ConvAvatar(c)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (c.secret) { Icon(Icons.Rounded.Lock, "Secret chat", Modifier.size(14.dp), tint = TextMid); Spacer(Modifier.width(4.dp)) }
                Text(c.title(me), style = MaterialTheme.typography.titleSmall, fontWeight = if (c.unread > 0) FontWeight.Bold else FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Text(ChatStore.previewText(c, me), style = MaterialTheme.typography.bodySmall, color = if (c.unread > 0) TextHi else TextMid, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Spacer(Modifier.width(8.dp))
        Column(horizontalAlignment = Alignment.End) {
            c.preview?.let { Text(ago(it.ts), style = MaterialTheme.typography.labelSmall, color = TextLo) }
            if (c.unread > 0) {
                Spacer(Modifier.height(4.dp))
                Box(Modifier.clip(CircleShape).background(MaterialTheme.colorScheme.primary).padding(horizontal = 7.dp, vertical = 1.dp)) {
                    Text(if (c.unread > 99) "99+" else c.unread.toString(), color = onAccent(MaterialTheme.colorScheme.primary), fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

internal fun ago(ms: Long): String {
    val s = (System.currentTimeMillis() - ms) / 1000
    return when {
        s < 60 -> "now"
        s < 3600 -> "${s / 60}m"
        s < 86400 -> "${s / 3600}h"
        s < 7 * 86400 -> "${s / 86400}d"
        else -> DateFormat.getDateInstance(DateFormat.SHORT).format(Date(ms))
    }
}

/** "New message": one friend opens your chat with them, two or more make a group (web: newChat). */
@Composable
private fun NewChat(onClose: () -> Unit) {
    val app = LocalApp.current
    // The picker closes as soon as Chat is tapped, taking this composable with it: run in the app's scope, or the
    // request is cancelled ("The coroutine scope left the composition").
    FriendPicker("New message", "Chat", withName = true, onSelf = {
        app.scope.launch {
            runCatching { chat.self() }
                .onSuccess { app.go("chat/" + it.id) }
                .onFailure { app.repo.toast(it.message ?: "Couldn't open Note to Self") }
        }
    }, onClose = onClose) { users, name ->
        app.scope.launch {
            runCatching { if (users.size == 1) chat.dm(users[0]) else chat.group(users, name) }
                .onSuccess { app.go("chat/" + it.id) }
                .onFailure { app.repo.toast(it.message ?: "Couldn't start the chat") }
        }
    }
}

/** Pick friends (web: friendPickerSheet). [withName] asks for a group name once two or more are picked. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FriendPicker(title: String, ok: String, exclude: List<String> = emptyList(), withName: Boolean = false, onSelf: (() -> Unit)? = null, onClose: () -> Unit, onPick: (List<String>, String) -> Unit) {
    val all by chat.friends.collectAsState()
    var loaded by remember { mutableStateOf(all.isNotEmpty()) }
    LaunchedEffect(Unit) { chat.loadFriends(); loaded = true }
    val friends = all.filter { it.username !in exclude }
    var q by remember { mutableStateOf("") }
    var picked by remember { mutableStateOf(listOf<String>()) }
    var name by remember { mutableStateOf("") }
    ModalBottomSheet(onDismissRequest = onClose, containerColor = Surface1) {
        Column(Modifier.fillMaxWidth()) {
            Text(title, style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(horizontal = 24.dp))
            Spacer(Modifier.height(10.dp))
            if (onSelf != null) {
                Row(Modifier.fillMaxWidth().clickable { onClose(); onSelf() }.padding(horizontal = 20.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    SelfAvatar(40)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text("Note to Self", style = MaterialTheme.typography.titleSmall, maxLines = 1)
                        Text("Encrypted notes & media just for you", style = MaterialTheme.typography.bodySmall, color = TextMid, maxLines = 1)
                    }
                }
            }
            when {
                !loaded -> Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                friends.isEmpty() -> Text(if (exclude.isNotEmpty() && all.isNotEmpty()) "All your friends are already here." else "Add friends first: find them under Friends in the web player. You can message them here once they've accepted.",
                    style = MaterialTheme.typography.bodyMedium, color = TextMid, modifier = Modifier.padding(horizontal = 24.dp, vertical = 16.dp))
                else -> {
                    if (friends.size > 6) TextField(q, { q = it }, Modifier.fillMaxWidth().padding(horizontal = 16.dp), singleLine = true, placeholder = { Text("Search friends") },
                        leadingIcon = { Icon(Icons.Rounded.Search, null) }, shape = RoundedCornerShape(12.dp),
                        colors = TextFieldDefaults.colors(focusedContainerColor = Surface2, unfocusedContainerColor = Surface2, focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent))
                    val needle = q.trim().lowercase()
                    val shown = friends.filter { needle.isEmpty() || needle in it.name.lowercase() || needle in it.username.lowercase() }
                    LazyColumn(Modifier.fillMaxWidth().heightIn(max = 420.dp), contentPadding = PaddingValues(vertical = 6.dp)) {
                        items(shown, key = { it.username }) { f ->
                            val on = f.username in picked
                            Row(Modifier.fillMaxWidth().clickable { picked = if (on) picked - f.username else picked + f.username }.padding(horizontal = 20.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically) {
                                Avatar(f, 40)
                                Spacer(Modifier.width(12.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(f.name, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text("@" + f.username, style = MaterialTheme.typography.bodySmall, color = TextMid, maxLines = 1)
                                }
                                Box(Modifier.size(24.dp).clip(CircleShape).background(if (on) MaterialTheme.colorScheme.primary else Surface3), contentAlignment = Alignment.Center) {
                                    if (on) Icon(Icons.Rounded.Check, "Picked", Modifier.size(16.dp), tint = onAccent(MaterialTheme.colorScheme.primary))
                                }
                            }
                        }
                    }
                    if (withName && picked.size >= 2) TextField(name, { if (it.length <= 100) name = it }, Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), singleLine = true,
                        placeholder = { Text("Group name (optional)") }, shape = RoundedCornerShape(12.dp),
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                        colors = TextFieldDefaults.colors(focusedContainerColor = Surface2, unfocusedContainerColor = Surface2, focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent))
                    Button(onClick = { val u = picked; val n = name.trim(); onClose(); onPick(u, n) }, enabled = picked.isNotEmpty(),
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) { Text(ok) }
                }
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

/* ---------- Turning messages on, and bringing the keys to this phone ---------- */

@Composable
private fun Gate(title: String, body: String, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Icon(Icons.Rounded.Lock, null, Modifier.size(40.dp), tint = TextMid)
        Spacer(Modifier.height(12.dp))
        Text(title, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
        Spacer(Modifier.height(8.dp))
        Text(body, style = MaterialTheme.typography.bodyMedium, color = TextMid, textAlign = TextAlign.Center)
        Spacer(Modifier.height(20.dp))
        content()
    }
}

@Composable
internal fun SetupGate() {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf("") }
    var rk by remember { mutableStateOf("") }
    Gate("Private messages", "Chat with friends and send each other music. Messages are end-to-end encrypted: only the people in a conversation can read them. The server and its admins only see scrambled data.") {
        Button(onClick = { busy = true; err = ""; scope.launch { runCatching { rk = chat.setup() }.onFailure { err = it.message ?: "That didn't work" }; busy = false } },
            enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("Turn on private messages") }
        if (err.isNotEmpty()) Text(err, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 12.dp), textAlign = TextAlign.Center)
    }
    if (rk.isNotEmpty()) RecoveryKeyDialog(rk) { rk = "" }
}

@Composable
private fun RecoveryKeyDialog(rk: String, onDone: () -> Unit) {
    val clip = LocalClipboardManager.current
    AlertDialog(onDismissRequest = {}, title = { Text("Save your recovery key") },
        text = {
            Column {
                Text("You need it to read your messages on a new device if none of your devices is at hand. Keep it somewhere safe, like a password manager. Nobody else can get it back for you.", color = TextMid)
                Spacer(Modifier.height(14.dp))
                Text(rk, fontFamily = FontFamily.Monospace, fontSize = 17.sp, color = TextHi, modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(Surface2).padding(14.dp))
            }
        },
        dismissButton = { TextButton(onClick = { clip.setText(AnnotatedString(rk)) }) { Text("Copy") } },
        confirmButton = { TextButton(onClick = onDone) { Text("I've saved it") } })
}

@Composable
internal fun UnlockGate() {
    val scope = rememberCoroutineScope()
    var mode by rememberSaveable { mutableStateOf("") }
    var err by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    when (mode) {
        "rk" -> {
            var text by rememberSaveable { mutableStateOf("") }
            Gate("Use your recovery key", "The 32-character key you saved when you turned on private messages.") {
                TextField(text, { text = it; err = "" }, Modifier.fillMaxWidth(), singleLine = true, placeholder = { Text("ABCD-EFGH-…") },
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, autoCorrectEnabled = false),
                    colors = TextFieldDefaults.colors(focusedContainerColor = Surface2, unfocusedContainerColor = Surface2))
                Spacer(Modifier.height(14.dp))
                Button(onClick = { busy = true; scope.launch { runCatching { chat.unlock(text) }.onFailure { err = it.message ?: "That didn't work" }; busy = false } },
                    enabled = !busy && text.isNotBlank(), modifier = Modifier.fillMaxWidth()) { Text("Unlock") }
                TextButton(onClick = { mode = ""; err = "" }) { Text("Back") }
                if (err.isNotEmpty()) Text(err, color = MaterialTheme.colorScheme.error, textAlign = TextAlign.Center)
            }
        }
        "link" -> {
            var code by remember { mutableStateOf("") }
            LaunchedEffect(Unit) {
                runCatching { code = chat.requestLink().code }.onFailure { err = it.message ?: "That didn't work"; return@LaunchedEffect }
                while (true) {
                    delay(2_000)
                    val st = runCatching { chat.checkLink() }.getOrElse { if (it is java.io.IOException && it !is com.xo.axdio.data.ApiException) "pending" else { err = it.message ?: ""; "error" } }
                    if (st == "approved") break
                    if (st == "denied") { err = "The request was turned down on your other device."; break }
                    if (st == "expired") { err = "The request expired. Try again."; break }
                    if (st == "error") break
                }
            }
            Gate("Approve from another device", "On a device where your messages already work, open Axdio in the browser. It asks whether to share your keys with this phone. Check that it shows this code, then approve.") {
                if (code.isEmpty() && err.isEmpty()) CircularProgressIndicator()
                if (code.isNotEmpty()) Text(code, fontSize = 34.sp, fontWeight = FontWeight.Bold, letterSpacing = 4.sp, fontFamily = FontFamily.Monospace)
                Spacer(Modifier.height(12.dp))
                if (err.isEmpty() && code.isNotEmpty()) Text("Waiting for approval…", color = TextMid)
                if (err.isNotEmpty()) Text(err, color = MaterialTheme.colorScheme.error, textAlign = TextAlign.Center)
                TextButton(onClick = { chat.cancelLink(); mode = ""; err = "" }) { Text(if (err.isEmpty()) "Cancel" else "Back") }
            }
        }
        else -> Gate("Unlock your messages", "Private messages are set up on another of your devices. Bring your keys to this phone:") {
            GateOption(Icons.Rounded.Devices, "Approve from another device", "Confirm a code on a device where messages already work.") { mode = "link" }
            Spacer(Modifier.height(10.dp))
            GateOption(Icons.Rounded.Key, "Use your recovery key", "The 32-character key you saved.") { mode = "rk" }
        }
    }
}

@Composable
private fun GateOption(icon: androidx.compose.ui.graphics.vector.ImageVector, title: String, sub: String, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Surface2).clickable(onClick = onClick).padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = TextHi)
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall)
            Text(sub, style = MaterialTheme.typography.bodySmall, color = TextMid)
        }
    }
}

/* ---------- One conversation ---------- */

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun ThreadScreen(cid: String) {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    val convs by chat.convs.collectAsState()
    val state by chat.state.collectAsState()
    val c = convs.firstOrNull { it.id == cid }
    val th by chat.thread(cid).collectAsState()
    val out by chat.outbox(cid).collectAsState()
    val me = chat.user
    var menu by remember { mutableStateOf<Msg?>(null) }
    var verify by remember { mutableStateOf<String?>(null) }
    var ttlOpen by remember { mutableStateOf(false) }
    var infoOpen by remember { mutableStateOf(false) }
    var text by rememberSaveable { mutableStateOf("") }
    var viewing by remember { mutableStateOf<FileRef?>(null) }
    val allUploads by chat.media.uploads.collectAsState()
    val uploads = remember(allUploads, cid) { allUploads.filter { it.cid == cid } }
    var recorder by remember { mutableStateOf<ChatMedia.Recorder?>(null) }
    val ctx = LocalContext.current
    // Leaving the chat stops a voice message, and throws away a recording that wasn't sent.
    DisposableEffect(cid) { onDispose { VoicePlayer.stop(); recorder?.let { runCatching { it.stop(false) } }; recorder = null; Duck.release("rec", app.player) } }
    fun sendPicked(uris: List<Uri>, caption: String) = scope.launch {
        uris.take(10).forEachIndexed { i, u ->
            val problem = runCatching {
                val o = when (chat.media.kindOf(u)) { "image" -> chat.media.prepImage(u); "video" -> chat.media.prepVideo(u); else -> null }
                if (o == null) "Only photos, videos and voice messages can be sent" else chat.media.send(cid, o, if (i == 0) caption else "")
            }.getOrElse { it.message ?: "Couldn't send that" }
            if (problem != null) app.repo.toast(problem)
        }
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(10)) { uris ->
        if (uris.isNotEmpty()) { val cap = text; text = ""; sendPicked(uris, cap) }
    }
    fun startRecording() {
        val r = chat.media.Recorder()
        runCatching { r.start() }.onSuccess { Duck.hold("rec", app.player); recorder = r }.onFailure { app.repo.toast(it.message ?: "Couldn't start the microphone") }
    }
    val micPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) startRecording() else app.repo.toast("Allow the microphone to record a voice message")
    }
    fun finishRecording(keep: Boolean) {
        val r = recorder ?: return
        recorder = null
        Duck.release("rec", app.player)
        runCatching { r.stop(keep) }.onSuccess { o -> if (o != null) chat.media.send(cid, o)?.let { app.repo.toast(it) } }.onFailure { app.repo.toast(it.message ?: "Couldn't record that") }
    }
    // Disappearing messages drop out of view once their time is up, like the web's 10-second sweep.
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) { while (true) { delay(10_000); now = System.currentTimeMillis() } }
    val pinsVer by chat.pinsVersion.collectAsState()
    var err by remember { mutableStateOf("") }
    LaunchedEffect(cid, state) {
        if (state != E2State.READY) chat.init()
        if (chat.conv(cid) == null) chat.refresh()
        runCatching { chat.load(cid) }.onFailure { err = it.message ?: "" }
        while (true) { delay(3_000); chat.pulse(cid) }
    }
    val list = rememberLazyListState()
    val shown = remember(th, out, now) { th.msgs.filter { it.err != "keys" && (it.expires == 0L || it.expires > now) } + out }
    val lost = remember(th) { th.msgs.count { it.err == "keys" } }
    LaunchedEffect(shown.size) { if (shown.isNotEmpty()) list.animateScrollToItem(0) }
    LaunchedEffect(list.firstVisibleItemIndex, shown.size) { if (th.more && th.loaded && shown.isNotEmpty() && list.layoutInfo.visibleItemsInfo.lastOrNull()?.index == list.layoutInfo.totalItemsCount - 1) runCatching { chat.older(cid) } }

    Column(Modifier.fillMaxSize().imePadding()) {
        val peer = if (c != null && c.kind == "dm") c.peer(me) else ""
        ChatTop(c?.title(me) ?: "Messages", when { c == null -> ""; c.secret -> "Secret chat"; c.kind == "self" -> "Private • encrypted"; c.kind == "group" -> "${c.st.members.size} people"; else -> "" },
            action = if (c == null || state != E2State.READY) null else { {
                Row(Modifier.padding(end = 4.dp)) {
                    IconButton(onClick = { ttlOpen = true }) { Icon(Icons.Rounded.Timer, "Disappearing messages", tint = if (c.ttl > 0) MaterialTheme.colorScheme.primary else TextMid) }
                    if (peer.isNotEmpty()) IconButton(onClick = { verify = peer }) { Icon(Icons.Rounded.Shield, "Verify security code", tint = TextMid) }
                    IconButton(onClick = { infoOpen = true }) { Icon(Icons.Rounded.MoreVert, if (c.kind == "group") "Group info" else "More", tint = TextMid) }
                }
            } }) { app.nav.popBackStack() }
        if (c != null && c.secret && state == E2State.READY) SecretBanner(c, scope)
        Box(Modifier.weight(1f)) {
            if (c == null || !th.loaded) Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                if (err.isNotEmpty()) Text(err, color = TextMid, modifier = Modifier.padding(24.dp), textAlign = TextAlign.Center) else CircularProgressIndicator()
            } else LazyColumn(Modifier.fillMaxSize(), state = list, reverseLayout = true, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)) {
                val rev = shown.asReversed()
                items(uploads.asReversed(), key = { it.lid }) { u -> UploadRow(u) }
                if (c.kind == "dm") {
                    val peer = c.peer(me)
                    val last = shown.lastOrNull()
                    if (last != null && last.mine && !last.pending && !last.deleted && (c.reads[peer] ?: 0) >= last.seq)
                        item(key = "seen") { Text("Seen", style = MaterialTheme.typography.labelSmall, color = TextLo, modifier = Modifier.fillMaxWidth().padding(top = 2.dp, end = 4.dp), textAlign = TextAlign.End) }
                }
                items(rev.size, key = { rev[it].id }) { i ->
                    val m = rev[i]
                    val prev = rev.getOrNull(i + 1)
                    val newDay = prev == null || !sameDay(prev.ts, m.ts)
                    val gap = prev != null && m.ts - prev.ts > 30 * 60_000
                    val grouped = prev != null && !newDay && !gap && prev.from == m.from && m.ts - prev.ts < 5 * 60_000
                    Column {
                        if (newDay || gap) Text(if (newDay) dayLabel(m.ts) + " • " + timeLabel(m.ts) else timeLabel(m.ts), style = MaterialTheme.typography.labelSmall, color = TextLo,
                            modifier = Modifier.fillMaxWidth().padding(vertical = 10.dp), textAlign = TextAlign.Center)
                        MessageRow(c, m, grouped, th.reacts[m.id], onLong = { if (!m.deleted && m.err.isEmpty() && !m.pending) menu = m },
                            onRetry = { if (m.pending) chat.retry(cid, m.id) }, onDiscard = { chat.discard(cid, m.id) }, app = app, onOpen = { viewing = it })
                    }
                }
                if (lost > 0) item(key = "lost") { Note("${lost} earlier ${if (lost == 1) "message" else "messages"} can't be read on this phone") }
                if (!th.more) item(key = "start") {
                    Column(Modifier.fillMaxWidth().padding(vertical = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        ConvAvatar(c, 72)
                        Spacer(Modifier.height(10.dp))
                        Text(c.title(me), style = MaterialTheme.typography.titleLarge)
                        Spacer(Modifier.height(6.dp))
                        Text(if (c.kind == "self") "End-to-end encrypted. Only your devices can read these notes." else "End-to-end encrypted. Only ${if (c.kind == "dm") "the two of you" else "people in this group"} can read these messages.",
                            style = MaterialTheme.typography.bodySmall, color = TextMid, textAlign = TextAlign.Center, modifier = Modifier.padding(horizontal = 32.dp))
                    }
                }
            }
        }
        if (c != null && c.ttl > 0) {
            val by = if (c.ttlBy.isEmpty()) "" else if (c.ttlBy == me) "you" else c.person(c.ttlBy).name
            Row(Modifier.fillMaxWidth().clickable { ttlOpen = true }.padding(horizontal = 16.dp, vertical = 6.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Timer, null, Modifier.size(15.dp), tint = TextMid)
                Spacer(Modifier.width(6.dp))
                Text("Messages disappear after ${ChatStore.ttlName(c.ttl)}" + if (by.isNotEmpty()) " · set by $by" else "",
                    style = MaterialTheme.typography.labelMedium, color = TextMid, textAlign = TextAlign.Center)
            }
        }
        val changed = remember(c, pinsVer, state) { if (c == null || state != E2State.READY) emptyList() else c.others(me).filter { chat.safety(it)?.changed == true } }
        changed.forEach { u ->
            Row(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = 8.dp).clip(RoundedCornerShape(12.dp)).background(Surface2).padding(start = 14.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
                verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Shield, null, Modifier.size(18.dp), tint = TextMid)
                Spacer(Modifier.width(10.dp))
                Text("${c!!.person(u).name}'s security code changed.", style = MaterialTheme.typography.bodyMedium, color = TextHi, modifier = Modifier.weight(1f))
                TextButton(onClick = { verify = u }) { Text("Check") }
            }
        }
        val problem = if (c == null) "" else remember(c, pinsVer, state) { chat.sendProblem(c) }
        val quiet = c != null && c.secret && state == E2State.READY && c.st.quiet
        if (problem.isNotEmpty()) { if (!quiet) Note(problem, Modifier.padding(12.dp)) }
        else if (c != null && recorder != null) RecordingBar(recorder!!) { finishRecording(it) }
        else if (c != null) Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            val lim = chat.mediaLimits
            if (lim != null && (lim.image || lim.video)) {
                IconButton(onClick = {
                    picker.launch(PickVisualMediaRequest(when { lim.image && lim.video -> ActivityResultContracts.PickVisualMedia.ImageAndVideo; lim.image -> ActivityResultContracts.PickVisualMedia.ImageOnly; else -> ActivityResultContracts.PickVisualMedia.VideoOnly }))
                }) { Icon(Icons.Rounded.Image, "Send a photo or video", tint = TextMid) }
                Spacer(Modifier.width(2.dp))
            }
            TextField(text, { if (it.length <= 4000) text = it }, Modifier.weight(1f), placeholder = { Text(if (c.kind == "self") "Write a note to yourself…" else "Message") }, maxLines = 5, shape = RoundedCornerShape(22.dp),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                colors = TextFieldDefaults.colors(focusedContainerColor = Surface2, unfocusedContainerColor = Surface2, focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent))
            Spacer(Modifier.width(8.dp))
            if (text.isBlank() && lim != null && lim.voice) IconButton(onClick = {
                if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) startRecording()
                else micPermission.launch(Manifest.permission.RECORD_AUDIO)
            }, modifier = Modifier.size(48.dp).clip(CircleShape).background(Surface2)) { Icon(Icons.Rounded.Mic, "Record a voice message", tint = TextHi) }
            else IconButton(onClick = { chat.send(cid, text); text = "" }, enabled = text.isNotBlank(),
                modifier = Modifier.size(48.dp).clip(CircleShape).background(if (text.isNotBlank()) MaterialTheme.colorScheme.primary else Surface2)) {
                Icon(Icons.AutoMirrored.Rounded.Send, "Send", tint = if (text.isNotBlank()) onAccent(MaterialTheme.colorScheme.primary) else TextLo)
            }
        }
    }

    viewing?.let { f -> MediaViewer(cid, f) { viewing = null } }
    verify?.let { u -> if (c != null) SafetySheet(u, c.person(u).name, pinsVer) { verify = null } }
    if (ttlOpen && c != null) TtlSheet(c, scope) { ttlOpen = false }
    if (infoOpen && c != null) ChatInfo(c, scope, onVerify = { verify = it }, onGone = { app.nav.popBackStack() }) { infoOpen = false }

    menu?.let { m ->
        val clip = LocalClipboardManager.current
        ModalBottomSheet(onDismissRequest = { menu = null }, containerColor = Surface1) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.SpaceEvenly) {
                ChatStore.REACTIONS.forEach { e ->
                    val mine = th.reacts[m.id]?.get(me) == e
                    Box(Modifier.size(48.dp).clip(CircleShape).background(if (mine) Surface3 else Color.Transparent)
                        .clickable { menu = null; scope.launch { runCatching { chat.react(cid, m.id, e) }.onFailure { app.repo.toast(it.message ?: "Couldn't react") } } },
                        contentAlignment = Alignment.Center) { Text(e, fontSize = 24.sp) }
                }
            }
            if (m.text.isNotEmpty()) SheetItem(Icons.Rounded.ContentCopy, "Copy text") { clip.setText(AnnotatedString(m.text)); menu = null; app.repo.toast("Copied") }
            if (m.mine) SheetItem(Icons.Rounded.Delete, "Unsend", MaterialTheme.colorScheme.error) {
                menu = null; scope.launch { runCatching { chat.unsend(cid, m.id) }.onFailure { app.repo.toast(it.message ?: "Couldn't unsend") } }
            }
            Text(DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(m.ts)), style = MaterialTheme.typography.labelSmall, color = TextLo,
                modifier = Modifier.fillMaxWidth().padding(16.dp), textAlign = TextAlign.Center)
            Spacer(Modifier.height(16.dp))
        }
    }
}

/** A chat's menu: for groups the members (who's admin), adding people, renaming, removing someone (admin only) and
 *  leaving; for every chat, clearing it from this account's devices (web: chatSheet + groupSheet). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ChatInfo(c: Conv, scope: kotlinx.coroutines.CoroutineScope, onVerify: (String) -> Unit, onGone: () -> Unit, onClose: () -> Unit) {
    val app = LocalApp.current
    val me = chat.user
    val group = c.kind == "group"
    val admin = c.st.admin
    var sheet by remember { mutableStateOf(true) }
    var member by remember { mutableStateOf<String?>(null) }
    var adding by remember { mutableStateOf(false) }
    var renaming by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf<Confirm?>(null) }
    fun act(done: String = "", block: suspend () -> Unit) = app.scope.launch {   // outlives the sheet (it closes on Add)
        runCatching { block() }.onSuccess { if (done.isNotEmpty()) app.repo.toast(done) }.onFailure { app.repo.toast(it.message ?: "That didn't work") }
    }
    val ok = c.st.ok   // a group whose history can't be checked can't be changed from here either
    if (sheet) ModalBottomSheet(onDismissRequest = onClose, containerColor = Surface1) {
        Column(Modifier.fillMaxWidth()) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
                ConvAvatar(c, 44)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(c.title(me), style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(when { group -> "${c.st.members.size} ${if (c.st.members.size == 1) "member" else "members"}"; c.secret -> "Secret chat"; c.kind == "self" -> "Private • encrypted"; else -> "@" + c.peer(me) },
                        style = MaterialTheme.typography.bodySmall, color = TextMid)
                }
            }
            Spacer(Modifier.height(8.dp))
            if (group) {
                LazyColumn(Modifier.fillMaxWidth().heightIn(max = 320.dp)) {
                    items(c.st.members, key = { it }) { m ->
                        val p = c.person(m)
                        Row(Modifier.fillMaxWidth().clickable(enabled = m != me) { member = m; sheet = false }.padding(horizontal = 20.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically) {
                            Avatar(p, 36)
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text(if (m == me) "You" else p.name, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(if (m == admin) "Admin" else "@$m", style = MaterialTheme.typography.bodySmall, color = TextMid, maxLines = 1)
                            }
                        }
                    }
                }
                if (ok) {
                    SheetItem(Icons.Rounded.PersonAdd, "Add people") { adding = true; sheet = false }
                    SheetItem(Icons.Rounded.Edit, "Rename group") { renaming = true; sheet = false }
                }
            }
            if (!group && !c.secret && chat.state.value == E2State.READY && c.peer(me).isNotEmpty()) SheetItem(Icons.Rounded.Lock, "Start a secret chat") {
                sheet = false; onClose()
                act { val s = chat.secret(c.peer(me)); app.go("chat/" + s.id) }
            }
            SheetItem(Icons.Rounded.Delete, "Clear chat") {
                sheet = false
                confirm = if (c.kind == "self") Confirm("Clear Note to Self?", "Your notes disappear from all your devices.", "Clear", false) { act { chat.hide(c.id); onGone() } }
                          else Confirm("Clear this chat?", "Messages disappear from your devices. Everyone else keeps theirs.", "Clear", false) { act { chat.hide(c.id); onGone() } }
            }
            if (group) SheetItem(Icons.AutoMirrored.Rounded.Logout, "Leave group", MaterialTheme.colorScheme.error) {
                sheet = false
                confirm = Confirm("Leave this group?", if (admin == me) "You're the admin; whoever joined next becomes admin." else "You won't get its messages anymore.", "Leave", true) {
                    act { chat.leave(c.id); onGone() }
                }
            }
            Spacer(Modifier.height(24.dp))
        }
    }
    member?.let { u ->
        val p = c.person(u)
        ModalBottomSheet(onDismissRequest = onClose, containerColor = Surface1) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Avatar(p, 44)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(p.name, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text("@$u", style = MaterialTheme.typography.bodySmall, color = TextMid)
                }
            }
            Spacer(Modifier.height(8.dp))
            SheetItem(Icons.Rounded.Shield, "Verify security code") { onClose(); onVerify(u) }
            if (admin == me) SheetItem(Icons.Rounded.PersonRemove, "Remove from group", MaterialTheme.colorScheme.error) {
                member = null
                confirm = Confirm("Remove ${p.name}?", "They won't see new messages.", "Remove", true) { act { chat.removeMember(c.id, u) } }
            }
            Spacer(Modifier.height(24.dp))
        }
    }
    if (adding) FriendPicker("Add people", "Add", exclude = c.st.members, onClose = { adding = false; onClose() }) { users, _ ->
        act { for (u in users) runCatching { chat.addMember(c.id, u) }.onFailure { app.repo.toast(it.message ?: "Couldn't add ${u}") } }
    }
    if (renaming) {
        var name by remember { mutableStateOf(c.st.name) }
        AlertDialog(onDismissRequest = onClose, title = { Text("Name this group") },
            text = {
                TextField(name, { if (it.length <= 100) name = it }, Modifier.fillMaxWidth(), singleLine = true,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    colors = TextFieldDefaults.colors(focusedContainerColor = Surface2, unfocusedContainerColor = Surface2))
            },
            dismissButton = { TextButton(onClick = onClose) { Text("Cancel") } },
            confirmButton = { TextButton(enabled = name.isNotBlank(), onClick = { val n = name; onClose(); act("Group renamed") { chat.rename(c.id, n) } }) { Text("Save") } })
    }
    confirm?.let { k ->
        AlertDialog(onDismissRequest = onClose, title = { Text(k.title) }, text = { Text(k.text, color = TextMid) },
            dismissButton = { TextButton(onClick = onClose) { Text("Cancel") } },
            confirmButton = { TextButton(onClick = { onClose(); k.run() }) { Text(k.ok, color = if (k.danger) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary) } })
    }
}

private class Confirm(val title: String, val text: String, val ok: String, val danger: Boolean, val run: () -> Unit)

/** Disappearing messages (web: ttlDialog). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TtlSheet(c: Conv, scope: kotlinx.coroutines.CoroutineScope, onClose: () -> Unit) {
    val app = LocalApp.current
    var pick by remember { mutableLongStateOf(c.ttl) }
    ModalBottomSheet(onDismissRequest = onClose, containerColor = Surface1) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp)) {
            Text("Disappearing messages", style = MaterialTheme.typography.titleLarge)
            Spacer(Modifier.height(8.dp))
            Text(if (c.kind == "self") "New notes here disappear from all your devices once they're this old, photos and videos included."
                 else "New messages in this chat disappear for everyone once they're this old, photos and videos included. Anyone in the chat can change this.",
                style = MaterialTheme.typography.bodyMedium, color = TextMid)
            Spacer(Modifier.height(8.dp))
            ChatStore.TTLS.forEach { (s, name) ->
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable { pick = s }.padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(selected = pick == s, onClick = { pick = s })
                    Text(name, style = MaterialTheme.typography.bodyLarge, color = TextHi)
                }
            }
            Spacer(Modifier.height(12.dp))
            Button(onClick = {
                val v = pick
                onClose()
                if (v != c.ttl) scope.launch {
                    runCatching { chat.setTtl(c.id, v) }
                        .onSuccess { app.repo.toast(if (v > 0) "Messages now disappear after " + ChatStore.ttlName(v).replace(Regex("^1 "), "a ").replace(Regex("^a hour"), "an hour") else "Disappearing messages are off") }
                        .onFailure { app.repo.toast(it.message ?: "Couldn't change it") }
                }
            }, Modifier.fillMaxWidth()) { Text("Save") }
            Spacer(Modifier.height(24.dp))
        }
    }
}

/** Compare the security code with the other person (web: safetySheet). Opening it counts as having seen a changed code. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SafetySheet(user: String, name: String, ver: Int, onClose: () -> Unit) {
    val app = LocalApp.current
    val sn = remember(user, ver) { chat.safety(user) }
    LaunchedEffect(user) { if (sn == null) { app.repo.toast("$name hasn't turned on private messages yet"); onClose() } }
    if (sn == null) return
    ModalBottomSheet(onDismissRequest = { if (sn.changed) chat.codeSeen(user); onClose() }, containerColor = Surface1) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp)) {
            Text("Verify security code", style = MaterialTheme.typography.titleLarge)
            Spacer(Modifier.height(8.dp))
            Text("Compare these numbers with $name's screen, in person or on a call. If they match, nobody has swapped the keys protecting your chats.",
                style = MaterialTheme.typography.bodyMedium, color = TextMid)
            Spacer(Modifier.height(18.dp))
            val g = sn.number.split(" ")
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Surface2).padding(vertical = 14.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                for (r in 0 until 4) Row(horizontalArrangement = Arrangement.spacedBy(18.dp), modifier = Modifier.padding(vertical = 4.dp)) {
                    g.drop(r * 3).take(3).forEach { Text(it, fontFamily = FontFamily.Monospace, fontSize = 20.sp, color = TextHi, letterSpacing = 1.sp) }
                }
            }
            if (sn.verified) Row(Modifier.padding(top = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Shield, null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
                Spacer(Modifier.width(6.dp))
                Text("Verified", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary)
            }
            Spacer(Modifier.height(18.dp))
            if (sn.verified) OutlinedButton(onClick = { chat.setVerified(user, false); app.repo.toast("Verification cleared"); onClose() }, Modifier.fillMaxWidth()) { Text("Clear verification") }
            else Button(onClick = { chat.setVerified(user, true); app.repo.toast("$name is verified"); onClose() }, Modifier.fillMaxWidth()) { Text("Mark as verified") }
            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
private fun SheetItem(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, tint: Color = TextHi, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 20.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = tint)
        Spacer(Modifier.width(16.dp))
        Text(label, color = tint)
    }
}

@Composable
private fun Note(text: String, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth().padding(vertical = 6.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Rounded.Lock, null, Modifier.size(14.dp), tint = TextMid)
        Spacer(Modifier.width(6.dp))
        Text(text, style = MaterialTheme.typography.bodySmall, color = TextMid, textAlign = TextAlign.Center)
    }
}

/** A secret chat's own line under the top bar (web: secretBanner): an invite to open it on this phone, or which two
 *  devices it lives on. */
@Composable
private fun SecretBanner(c: Conv, scope: kotlinx.coroutines.CoroutineScope) {
    val app = LocalApp.current
    val st = c.st
    if (!st.quiet && !(st.here && st.ok)) return   // keys that can't be verified: the note under the chat says so instead
    val peer = c.peer(chat.user)
    val name = c.person(peer).name
    var busy by remember(c.id) { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = 4.dp, bottom = 4.dp).clip(RoundedCornerShape(12.dp)).background(Surface2)
        .padding(start = 14.dp, end = if (st.invite) 4.dp else 14.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Rounded.Lock, null, Modifier.size(18.dp), tint = TextMid)
        Spacer(Modifier.width(10.dp))
        if (st.invite) {
            Text("A secret chat works on one device on each side. Open it here and it will only ever be readable on this phone.",
                style = MaterialTheme.typography.bodySmall, color = TextHi, modifier = Modifier.weight(1f))
            TextButton(enabled = !busy, onClick = {
                busy = true
                scope.launch {
                    runCatching { chat.acceptSecret(c.id) }
                        .onSuccess { app.repo.toast("Opened here. This secret chat now lives on this phone") }
                        .onFailure { app.repo.toast(it.message ?: "Couldn't open it here") }
                    busy = false
                }
            }) { Text("Open here") }
        } else {
            val label = c.devices[peer]?.get("label") as? String
            Text("Secret chat · only on this phone" + (if (c.devices[peer] != null) " and $name's ${label?.takeIf { it.isNotBlank() } ?: "device"}" else ". $name hasn't opened it yet") +
                ". Your other devices can't read it.", style = MaterialTheme.typography.bodySmall, color = TextHi, modifier = Modifier.weight(1f))
        }
    }
}

/** Another of this account's devices asking for the message keys (web: linkRequestDialog). Shown over any screen;
 *  closing it without answering leaves the request for another device to answer. */
@Composable
fun LinkRequestDialog() {
    val app = LocalApp.current
    val ask by chat.linkAsk.collectAsState()
    val l = ask ?: return
    val scope = rememberCoroutineScope()
    AlertDialog(onDismissRequest = { chat.dismissLink() }, containerColor = Surface1,
        title = { Text("Link a new device?") },
        text = {
            Column {
                Text("${l.device.ifBlank { "A device" }} wants to read and send your private messages. Approve only if you're signing in there yourself and it shows:")
                Text(l.code, style = MaterialTheme.typography.headlineMedium, color = TextHi, textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(top = 16.dp, bottom = 4.dp))
            }
        },
        confirmButton = { TextButton(onClick = { scope.launch { runCatching { chat.approveLink(l) }.onSuccess { app.repo.toast("Device approved") }.onFailure { app.repo.toast(it.message ?: "Couldn't approve it") } } }) { Text("Approve") } },
        dismissButton = { TextButton(onClick = { scope.launch { runCatching { chat.denyLink(l) }.onSuccess { app.repo.toast("Request declined") }.onFailure { app.repo.toast(it.message ?: "Couldn't decline it") } } }) { Text("Decline", color = TextMid) } },
    )
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MessageRow(c: Conv, m: Msg, grouped: Boolean, reacts: Map<String, String>?, onLong: () -> Unit, onRetry: () -> Unit, onDiscard: () -> Unit, app: AppState, onOpen: (FileRef) -> Unit = {}) {
    val who = c.person(m.from)
    val accent = MaterialTheme.colorScheme.primary
    Row(Modifier.fillMaxWidth().padding(top = if (grouped) 2.dp else 8.dp), horizontalArrangement = if (m.mine) Arrangement.End else Arrangement.Start, verticalAlignment = Alignment.Bottom) {
        if (!m.mine) { if (grouped) Spacer(Modifier.width(32.dp)) else Avatar(who, 32); Spacer(Modifier.width(8.dp)) }
        Column(Modifier.widthIn(max = 300.dp), horizontalAlignment = if (m.mine) Alignment.End else Alignment.Start) {
            if (!m.mine && !grouped && c.kind == "group") Text(who.name, style = MaterialTheme.typography.labelSmall, color = TextMid, modifier = Modifier.padding(start = 4.dp, bottom = 2.dp))
            val bubble = Modifier.clip(RoundedCornerShape(18.dp)).combinedClickable(onClick = { if (m.failed) onRetry() }, onLongClick = onLong)
            when {
                m.deleted -> Text(if (m.mine) "You unsent a message" else "Message unsent", color = TextLo, modifier = bubble.background(Surface1).padding(horizontal = 14.dp, vertical = 9.dp))
                m.err.isNotEmpty() && !m.pending -> Text("This message can't be decrypted", color = TextLo, modifier = bubble.background(Surface1).padding(horizontal = 14.dp, vertical = 9.dp))
                else -> {
                    m.body?.map("a")?.let { a -> SharedMusic(a, app) }
                    m.body?.map("f")?.let { f -> Attachment(c.id, f, m.mine, onOpen, onLong) }
                    if (m.text.isNotEmpty()) Text(m.text, color = if (m.mine) onAccent(accent) else TextHi,
                        modifier = bubble.background(if (m.mine) accent.copy(alpha = if (m.pending) 0.6f else 1f) else Surface2).padding(horizontal = 14.dp, vertical = 9.dp))
                }
            }
            if (!reacts.isNullOrEmpty()) Row(Modifier.padding(top = 2.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                reacts.values.groupingBy { it }.eachCount().forEach { (e, n) ->
                    Text(if (n > 1) "$e $n" else e, fontSize = 13.sp, modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(if (reacts[chat.user] == e) Surface3 else Surface1).padding(horizontal = 6.dp, vertical = 2.dp))
                }
            }
            if (m.trust == "unknown" && m.err.isEmpty() && !m.mine) Text("Unverified sender", style = MaterialTheme.typography.labelSmall, color = TextLo)
            if (m.pending) Row(verticalAlignment = Alignment.CenterVertically) {
                Text(when { !m.failed -> "Sending…"; m.err.isNotEmpty() -> "Not sent: ${m.err}"; else -> "Not sent. Tap to try again." }, style = MaterialTheme.typography.labelSmall,
                    color = if (m.failed) MaterialTheme.colorScheme.error else TextLo, modifier = Modifier.clickable(enabled = m.failed, onClick = onRetry).padding(top = 2.dp))
                if (m.failed) TextButton(onClick = onDiscard) { Text("Delete", fontSize = 12.sp) }
            }
        }
    }
}

/** A song, album or artist shared in the chat: tap to open, play button for songs (from where the moment starts). */
@Composable
private fun SharedMusic(a: Map<String, Any?>, app: AppState) {
    val lib by app.repo.library.collectAsState()
    val k = a.str("k").orEmpty()
    val track = if (k == "track") lib.byRel[a.str("rel").orEmpty()] else null
    val album = if (k == "album") lib.albums.firstOrNull { it.title.equals(a.str("title"), true) } else null
    val artist = if (k == "artist") lib.artist(a.str("title").orEmpty()) else null
    val at = (a["at"] as? Number)?.toLong() ?: 0
    val found = track != null || album != null || artist != null
    val sub = when (k) { "track" -> track?.artist ?: "Song"; "album" -> "Album" + (album?.artist?.let { " • $it" } ?: ""); "artist" -> "Artist"; else -> "Playlist" } +
        (if (!found) " • not in this library" else "") + (if (at > 0) " • from ${at / 60}:${"%02d".format(at % 60)}" else "")
    Row(Modifier.padding(bottom = 4.dp).widthIn(min = 220.dp, max = 300.dp).clip(RoundedCornerShape(14.dp)).background(Surface2)
        .clickable(enabled = found) { when { track != null -> app.openAlbum(track); album != null -> app.openAlbum(album); artist != null -> app.openArtist(artist.name) } }
        .padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
        val rel = track?.rel ?: album?.tracks?.firstOrNull()?.rel ?: artist?.let { ar -> lib.tracks.firstOrNull { it.artist.equals(ar.name, true) }?.rel }
        if (artist?.pic != null) com.xo.axdio.ui.components.ArtistCover(artist, Modifier.size(48.dp))
        else if (rel != null) Cover(rel, Modifier.size(48.dp), if (k == "artist") CircleShape else RoundedCornerShape(8.dp))
        else Box(Modifier.size(48.dp).clip(RoundedCornerShape(8.dp)).background(Surface3), contentAlignment = Alignment.Center) { Icon(if (k == "artist") Icons.Rounded.Person else Icons.Rounded.MusicNote, null, tint = TextMid) }
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(track?.title ?: a.str("title") ?: "Something", style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(sub, style = MaterialTheme.typography.bodySmall, color = TextMid, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (track != null) IconButton(onClick = { app.play(listOf(track)); if (at > 0) app.player.seekTo(at * 1000) }) { Icon(Icons.Rounded.PlayArrow, "Play") }
    }
}

private fun sameDay(a: Long, b: Long): Boolean {
    val x = Calendar.getInstance().apply { timeInMillis = a }; val y = Calendar.getInstance().apply { timeInMillis = b }
    return x.get(Calendar.YEAR) == y.get(Calendar.YEAR) && x.get(Calendar.DAY_OF_YEAR) == y.get(Calendar.DAY_OF_YEAR)
}
private fun dayLabel(ms: Long): String {
    val now = System.currentTimeMillis()
    return when {
        sameDay(ms, now) -> "Today"
        sameDay(ms, now - 86_400_000) -> "Yesterday"
        else -> DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(ms))
    }
}
private fun timeLabel(ms: Long): String = DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(ms))

private fun Map<String, Any?>.str(k: String): String? = this[k] as? String
@Suppress("UNCHECKED_CAST") private fun Map<String, Any?>.map(k: String): Map<String, Any?>? = this[k] as? Map<String, Any?>
