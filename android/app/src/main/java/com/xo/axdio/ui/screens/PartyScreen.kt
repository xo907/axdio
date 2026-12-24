package com.xo.axdio.ui.screens

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.FavoriteBorder
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.KeyboardArrowUp
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material.icons.rounded.SkipPrevious
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.xo.axdio.chat.E2State
import com.xo.axdio.chat.Person
import com.xo.axdio.party.Party
import com.xo.axdio.party.PartyEvent
import com.xo.axdio.party.PartyMember
import com.xo.axdio.party.PartySkip
import com.xo.axdio.party.PartyView
import com.xo.axdio.ui.LocalApp
import com.xo.axdio.ui.components.Cover
import com.xo.axdio.ui.components.PlayingBars
import com.xo.axdio.ui.components.TextDialog
import com.xo.axdio.ui.components.plural
import com.xo.axdio.ui.components.rememberLiked
import com.xo.axdio.ui.components.shareLink
import com.xo.axdio.ui.theme.Surface1
import com.xo.axdio.ui.theme.Surface2
import com.xo.axdio.ui.theme.Surface3
import com.xo.axdio.ui.theme.TextHi
import com.xo.axdio.ui.theme.TextMid
import java.text.DateFormat
import java.util.Date
import kotlin.math.sin
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

/** Listening parties: start or join one, and everything about the one you're in (party/Party.kt does the work). */
@Composable
fun PartyScreen() {
    val v by Party.view.collectAsState()
    LaunchedEffect(Unit) { while (true) { if (!Party.active) Party.refresh(); delay(12_000) } }
    val party = v
    if (party == null) NoParty() else InParty(party)
}

@Composable
private fun Top(title: String, sub: String = "", action: @Composable () -> Unit = {}) {
    val app = LocalApp.current
    Row(Modifier.fillMaxWidth().statusBarsPadding().height(56.dp).padding(end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = { app.nav.popBackStack() }, modifier = Modifier.padding(start = 4.dp)) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, "Back") }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (sub.isNotEmpty()) Text(sub, style = MaterialTheme.typography.bodySmall, maxLines = 1)
        }
        action()
    }
}

// --- Outside: start one, join one ---

@Composable
private fun NoParty() {
    val app = LocalApp.current
    val live by Party.live.collectAsState()
    val busy by Party.busy.collectAsState()
    val ps by app.player.state.collectAsState()
    var code by rememberSaveable { mutableStateOf("") }
    val join = { PartyView.codeIn(code).let { if (it.isEmpty()) app.repo.toast("A party code has 6 letters and numbers. An invite link works too") else Party.join(it) } }
    Column(Modifier.fillMaxSize().imePadding()) {
        Top("Listening party")
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 32.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item {
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(28.dp)).background(Brush.linearGradient(listOf(Color(0xFF3A2F6E), Color(0xFF1B2A55)))).padding(24.dp)) {
                    Text("Listen together", style = MaterialTheme.typography.headlineMedium, color = Color.White)
                    Text("Everyone in the party hears the same song at the same moment, wherever they are. Pick songs together, react and chat along.",
                        color = Color.White.copy(alpha = 0.82f), modifier = Modifier.padding(top = 8.dp, bottom = 20.dp))
                    Button(onClick = { Party.create() }, enabled = !busy, modifier = Modifier.heightIn(min = 48.dp)) {
                        if (busy) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp) else Text(if (ps.current != null) "Start with this song" else "Start a party")
                    }
                }
            }
            item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextField(code, { code = it }, Modifier.weight(1f), singleLine = true, placeholder = { Text("Party code or invite link") }, shape = RoundedCornerShape(18.dp),
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, autoCorrectEnabled = false, imeAction = ImeAction.Go), keyboardActions = KeyboardActions(onGo = { join() }), colors = fieldColors())
                    Spacer(Modifier.width(10.dp))
                    OutlinedButton(onClick = join, enabled = !busy && code.isNotBlank(), modifier = Modifier.height(52.dp)) { Text("Join") }
                }
            }
            if (live.isNotEmpty()) item { Text("Your friends' parties", style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(top = 10.dp)) }
            items(live, key = { it.id }) { p ->
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Surface1).padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Cover(p.rel, Modifier.size(52.dp), RoundedCornerShape(10.dp))
                    Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                        Text(p.name, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text("${p.host} · ${plural(p.members, "listener")}", style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    Button(onClick = { Party.join("", p.id) }, enabled = !busy) { Text("Join") }
                }
            }
        }
    }
}

@Composable
private fun fieldColors() = TextFieldDefaults.colors(focusedContainerColor = Surface2, unfocusedContainerColor = Surface2, disabledContainerColor = Surface2,
    focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent, disabledIndicatorColor = Color.Transparent)

// --- Inside ---

@Composable
private fun InParty(v: PartyView) {
    val app = LocalApp.current
    val ctx = LocalContext.current
    val unread by Party.unread.collectAsState()
    var tab by rememberSaveable { mutableIntStateOf(0) }
    DisposableEffect(tab) { Party.reading = tab == 1; onDispose { Party.reading = false } }
    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize().imePadding()) {
            Top(v.name, plural(v.members.size, "listener")) {
                TextButton(onClick = { shareLink(ctx, app.api.url("/party/${v.code}"), "Listen with me on Axdio. Party code: ${v.code}", "Invite to the party") }) {
                    Icon(Icons.Rounded.Share, "Invite", Modifier.size(18.dp)); Spacer(Modifier.width(8.dp)); Text(v.code, letterSpacing = 1.sp, fontWeight = FontWeight.Bold)
                }
            }
            if (tab != 1) { NowInParty(v); PlanetCard(v) }
            Reactions(v)
            TabRow(tab, containerColor = Color.Transparent, contentColor = TextHi, divider = {}) {
                listOf("Queue" to v.queueLen, "Chat" to 0, "People" to 0).forEachIndexed { i, (name, n) ->
                    Tab(tab == i, { tab = i }, text = {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(if (n > 0) "$name  $n" else name)
                            if (i == 1 && unread > 0) { Spacer(Modifier.width(6.dp)); Badge { Text(if (unread > 9) "9+" else "$unread") } }
                        }
                    }, unselectedContentColor = TextMid)
                }
            }
            when (tab) { 0 -> QueueTab(v); 1 -> ChatTab(v); else -> PeopleTab(v) }
        }
        Bursts()
    }
}

@Composable
private fun NowInParty(v: PartyView) {
    val app = LocalApp.current
    val held by Party.held.collectAsState()
    val lib by app.repo.library.collectAsState()
    val t = remember(v.state.rel, lib, v.items) { Party.trackOf(v.state.rel) }
    val prog by produceState(0f, v.state.item, v.state.playing) {
        while (true) { val st = Party.view.value?.state; val ps = app.player.state.value; val dur = st?.dur?.takeIf { it > 0 } ?: (ps.durationMs / 1000.0); value = if (dur > 0) (app.player.positionMs / 1000.0 / dur).toFloat().coerceIn(0f, 1f) else 0f; delay(500) }
    }
    Column(Modifier.padding(horizontal = 16.dp).fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Surface1).padding(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Cover(v.state.rel, Modifier.size(72.dp), RoundedCornerShape(14.dp))
            Column(Modifier.weight(1f).padding(horizontal = 14.dp)) {
                Text(t?.title ?: if (v.state.rel == null) "Nothing playing yet" else "A song you can't play here", style = MaterialTheme.typography.titleMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(if (t == null) (if (v.canAdd) "Add a song to start the music" else "The host picks the songs") else t.displayArtist + by(v, v.state.by),
                    style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (t != null) {
                val liked = rememberLiked(t)
                IconButton(onClick = { app.repo.toggleLike(t.rel) }) {
                    Icon(if (liked) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder, if (liked) "Remove from Liked Songs" else "Add to Liked Songs", tint = if (liked) MaterialTheme.colorScheme.primary else TextHi)
                }
            }
        }
        if (t != null) {
            LinearProgressIndicator({ prog }, Modifier.fillMaxWidth().padding(top = 14.dp).height(4.dp).clip(CircleShape), trackColor = Surface3, drawStopIndicator = {}, gapSize = 0.dp)
            if (held && v.state.playing) Button(onClick = { Party.along() }, Modifier.fillMaxWidth().padding(top = 12.dp).heightIn(min = 48.dp)) { Icon(Icons.Rounded.PlayArrow, null); Spacer(Modifier.width(8.dp)); Text("Listen along again") }
            else Box(Modifier.fillMaxWidth().padding(top = 6.dp)) {
                Row(Modifier.align(Alignment.Center), verticalAlignment = Alignment.CenterVertically) {
                    if (v.canControl) IconButton(onClick = { Party.prev() }, Modifier.size(52.dp)) { Icon(Icons.Rounded.SkipPrevious, "Previous", Modifier.size(30.dp)) }
                    IconButton(onClick = { Party.toggle() }, Modifier.size(56.dp)) { Icon(if (v.state.playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow, if (v.state.playing) "Pause" else "Play", Modifier.size(36.dp)) }
                    if (v.canControl) IconButton(onClick = { Party.next() }, Modifier.size(52.dp)) { Icon(Icons.Rounded.SkipNext, "Next", Modifier.size(30.dp)) }
                }
                if (v.canVote) v.skip?.let { SkipVote(it, Modifier.align(Alignment.CenterEnd)) }
            }
            // Whoever can skip sees how the vote stands.
            v.skip?.takeIf { v.canControl && it.on && it.votes > 0 }?.let { k ->
                Row(Modifier.fillMaxWidth().padding(top = 2.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.SkipNext, null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
                    Text(" ${k.votes} of ${k.need} votes to skip this song", style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}

/** For who can't skip: a pill that fills as votes come in. Pressed again, it takes the vote back. */
@Composable
private fun SkipVote(k: PartySkip, modifier: Modifier) {
    val fill by animateFloatAsState(k.part, tween(350), label = "votes")
    val pc = MaterialTheme.colorScheme.primary
    val label = if (k.mine) "Take back your vote to skip" else "Vote to skip this song"
    Box(modifier.heightIn(min = 48.dp).clip(CircleShape).clickable { Party.vote(!k.mine) }.semantics { contentDescription = "$label, ${k.votes} of ${k.need} votes"; selected = k.mine }, contentAlignment = Alignment.Center) {
        Row(Modifier.height(36.dp).clip(CircleShape).border(1.dp, if (k.mine) pc else TextMid.copy(alpha = 0.45f), CircleShape)
            .drawBehind { drawRect(pc.copy(alpha = 0.22f), size = Size(size.width * fill, size.height)) }.padding(start = 10.dp, end = 14.dp),
            verticalAlignment = Alignment.CenterVertically) {
            val tint = if (k.mine) pc else TextHi
            Icon(Icons.Rounded.SkipNext, null, Modifier.size(20.dp), tint = tint)
            Text("Skip", color = tint, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, modifier = Modifier.padding(start = 4.dp))
            if (k.votes > 0) Text("${k.votes}/${k.need}", color = if (k.mine) pc else TextMid, fontWeight = FontWeight.Bold, fontSize = 13.sp, modifier = Modifier.padding(start = 6.dp))
        }
    }
}

@Composable
private fun by(v: PartyView, user: String): String = when (user) { "" -> ""; LocalApp.current.repo.prefs.username -> " · picked by you"; else -> " · picked by ${v.nameOf(user)}" }

/** The way to the planet: a small one, under a sky. */
@Composable
private fun PlanetCard(v: PartyView) {
    val app = LocalApp.current
    val spin = rememberInfiniteTransition(label = "planet").animateFloat(0f, 6.2832f, infiniteRepeatable(tween(9000, easing = LinearEasing), RepeatMode.Restart), label = "bob")
    Row(Modifier.padding(start = 16.dp, end = 16.dp, top = 10.dp).fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Brush.linearGradient(listOf(Color(0xFF2B2A63), Color(0xFF55398A), Color(0xFFB0638F))))
        .clickable { app.planetOpen = true }.heightIn(min = 76.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
        Canvas(Modifier.size(48.dp).graphicsLayer { translationY = sin(spin.value) * 3.dp.toPx() }) {
            drawCircle(Brush.radialGradient(listOf(Color(0x66C8FFD8), Color.Transparent), radius = size.width * 0.72f), size.width * 0.72f)
            drawCircle(Brush.radialGradient(listOf(Color(0xFFC6F2A8), Color(0xFF58B47A), Color(0xFF23626A)), Offset(size.width * 0.34f, size.height * 0.28f), size.width * 0.8f), size.width * 0.44f)
        }
        Column(Modifier.weight(1f).padding(start = 16.dp)) {
            Text("Visit the planet", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 16.sp)
            Text(if (v.planet.isEmpty()) "Walk, dance and hang out in 3D" else if (v.planet.size == 1) "1 person there now" else "${v.planet.size} people there now", color = Color.White.copy(alpha = 0.85f), fontSize = 13.sp)
        }
    }
}

@Composable
private fun Reactions(v: PartyView) {
    LazyRow(Modifier.fillMaxWidth().padding(top = 10.dp), contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        items(v.reactions) { e ->
            Box(Modifier.size(48.dp).clip(CircleShape).background(Surface1).clickable { Party.react(e) }.semantics { contentDescription = "React $e" }, contentAlignment = Alignment.Center) { Text(e, fontSize = 22.sp) }
        }
    }
}

/** Reactions floating up over the screen, from whoever sent them. */
@Composable
private fun Bursts() {
    class B(val id: Long, val emoji: String, val who: String, val x: Float)
    val list = remember { mutableStateListOf<B>() }
    LaunchedEffect(Unit) { var n = 0L; Party.bursts.collect { if (list.size > 14) list.removeAt(0); list += B(n++, it.emoji, it.who, 0.12f + (Math.random() * 0.7).toFloat()) } }
    val w = LocalConfiguration.current.screenWidthDp; val h = LocalConfiguration.current.screenHeightDp
    list.forEach { b ->
        androidx.compose.runtime.key(b.id) {
            var k by remember { mutableFloatStateOf(0f) }
            LaunchedEffect(Unit) { androidx.compose.animation.core.animate(0f, 1f, animationSpec = tween(2800)) { x, _ -> k = x }; list.remove(b) }
            Column(Modifier.offset((b.x * w).dp, (h * (0.78f - 0.5f * k)).dp).graphicsLayer { alpha = (1f - k) * 1.6f; val s = 0.7f + minOf(1f, k * 6) * 0.5f; scaleX = s; scaleY = s }, horizontalAlignment = Alignment.CenterHorizontally) {
                Text(b.emoji, fontSize = 38.sp)
                if (b.who.isNotEmpty()) Text(b.who, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Color.White, modifier = Modifier.clip(CircleShape).background(Color.Black.copy(alpha = 0.6f)).padding(horizontal = 8.dp, vertical = 2.dp))
            }
        }
    }
}

@Composable
private fun QueueTab(v: PartyView) {
    val app = LocalApp.current
    val me = app.repo.prefs.username
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(vertical = 10.dp)) {
        if (v.queue.isEmpty()) item {
            Column(Modifier.fillMaxWidth().padding(28.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(if (v.canAdd) "Nothing up next. Find a song and tap it, or choose Add to queue in its menu." else "The host picks the songs in this party.", textAlign = TextAlign.Center, color = TextMid)
                if (v.canAdd) Button(onClick = { app.go("search") }, Modifier.padding(top = 16.dp)) { Text("Find songs") }
            }
        }
        itemsIndexed(v.queue, key = { _, q -> q.id }) { i, q ->
            val t = Party.trackOf(q.rel)
            Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).clickable(enabled = v.canControl) { Party.jump(q.id) }.padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Cover(q.rel, Modifier.size(44.dp))
                Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                    Text(t?.title ?: "A song you can't play here", maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.SemiBold)
                    Text(listOfNotNull(t?.displayArtist, if (q.auto) "similar music" else if (q.by == me) "you" else v.nameOf(q.by)).joinToString(" · "), style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                if (v.canControl && i > 0) IconButton(onClick = { Party.move(q.id, i - 1) }) { Icon(Icons.Rounded.KeyboardArrowUp, "Move up", tint = TextMid) }
                if (v.canControl || q.by == me) IconButton(onClick = { Party.remove(q.id) }) { Icon(Icons.Rounded.Close, "Remove", tint = TextMid) }
            }
        }
    }
}

@Composable
private fun ChatTab(v: PartyView) {
    val app = LocalApp.current
    val chat by Party.chat.collectAsState()
    val keyed by Party.keyed.collectAsState()
    val e2 by app.repo.let { com.xo.axdio.AxdioApp.instance.chat }.state.collectAsState()
    val me = app.repo.prefs.username
    val list = rememberLazyListState()
    LaunchedEffect(chat.size) { if (chat.isNotEmpty() && (list.firstVisibleItemIndex < 3 || chat.last().user == me)) list.scrollToItem(0) }
    Column(Modifier.fillMaxSize()) {
        if (e2 != E2State.READY) {
            Column(Modifier.weight(1f).fillMaxWidth().padding(28.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                Icon(Icons.Rounded.Lock, null, tint = TextMid, modifier = Modifier.size(34.dp))
                Text("Party chat is private", style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(top = 12.dp))
                Text(if (e2 == E2State.OFF) "Private messages are turned off on this server, and the party chat needs them." else "Only the people here can read it. Turn on private messages on this phone to join in.", textAlign = TextAlign.Center, color = TextMid, modifier = Modifier.padding(top = 6.dp, bottom = 16.dp))
                if (e2 != E2State.OFF) Button(onClick = { app.go("chats") }) { Text("Open Messages") }
            }
            return
        }
        if (chat.isEmpty()) Box(Modifier.weight(1f).fillMaxWidth().padding(28.dp), contentAlignment = Alignment.Center) { Text("Nobody has said anything yet. Say hi to everyone listening.", textAlign = TextAlign.Center, color = TextMid) }
        else LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = list, reverseLayout = true, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp)) {
            itemsIndexed(chat.asReversed(), key = { _, e -> e.id }) { i, e ->
                val older = chat.getOrNull(chat.size - 2 - i); val newer = chat.getOrNull(chat.size - i)
                ChatLine(v, e, e.user == me, first = older == null || older.user != e.user || e.at - older.at > 300, last = newer == null || newer.user != e.user || newer.at - e.at > 300, keyed)
            }
        }
        var text by rememberSaveable { mutableStateOf("") }
        val send = { if (text.isNotBlank()) { if (Party.canSay()) { Party.say(text); text = "" } else Party.say(text) } }
        Row(Modifier.fillMaxWidth().padding(start = 12.dp, end = 8.dp, top = 6.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            TextField(text, { text = it.take(300) }, Modifier.weight(1f), placeholder = { Text("Message") }, maxLines = 4, shape = RoundedCornerShape(24.dp), colors = fieldColors(),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Send), keyboardActions = KeyboardActions(onSend = { send() }))
            IconButton(onClick = send, enabled = text.isNotBlank(), modifier = Modifier.padding(start = 4.dp).size(48.dp)) { Icon(Icons.AutoMirrored.Rounded.Send, "Send", tint = if (text.isNotBlank()) MaterialTheme.colorScheme.primary else TextMid) }
        }
    }
}

@Composable
private fun ChatLine(v: PartyView, e: PartyEvent, mine: Boolean, first: Boolean, last: Boolean, keyed: Int) {
    val text by produceState<String?>(null, e.id, keyed) { value = withContext(Dispatchers.Default) { Party.reveal(e) } }
    Column(Modifier.fillMaxWidth().padding(top = if (first) 12.dp else 3.dp), horizontalAlignment = if (mine) Alignment.End else Alignment.Start) {
        if (first && !mine) Text(v.nameOf(e.user), fontSize = 13.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(start = 14.dp, bottom = 4.dp))
        Text(when { text == null -> "Waiting for the chat key"; text!!.isEmpty() -> "This message can't be read here"; else -> text!! },
            color = if (text.isNullOrEmpty()) TextMid else if (mine) MaterialTheme.colorScheme.onPrimary else TextHi,
            modifier = Modifier.widthIn(max = 300.dp).clip(RoundedCornerShape(20.dp)).background(if (mine && !text.isNullOrEmpty()) MaterialTheme.colorScheme.primary else Surface2).padding(horizontal = 14.dp, vertical = 9.dp))
        if (last) Text(DateFormat.getTimeInstance(DateFormat.SHORT).format(Date((e.at * 1000).toLong())), fontSize = 12.sp, color = TextMid, modifier = Modifier.padding(horizontal = 14.dp, vertical = 4.dp))
    }
}

@Composable
private fun PeopleTab(v: PartyView) {
    val app = LocalApp.current
    val me = app.repo.prefs.username
    var ending by remember { mutableStateOf(false) }
    var removing by remember { mutableStateOf<PartyMember?>(null) }
    var naming by remember { mutableStateOf(false) }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(vertical = 10.dp)) {
        items(v.members, key = { it.user }) { m ->
            Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Avatar(Person(m.user, m.name, m.avatar), 44)
                Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                    Text(m.name + if (m.user == me) " (you)" else "", fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(listOfNotNull(if (m.host) "Host" else null, if (m.user in v.planet) "On the planet" else null, if (m.keys == null) "Can't read the chat" else null).joinToString(" · ").ifEmpty { "Listening" }, style = MaterialTheme.typography.bodySmall)
                }
                if (v.isHost && m.user != me) {
                    var menu by remember { mutableStateOf(false) }
                    Box {
                        IconButton(onClick = { menu = true }) { Icon(Icons.Rounded.MoreVert, "More about ${m.name}", tint = TextMid) }
                        DropdownMenu(menu, { menu = false }) {
                            DropdownMenuItem({ Text("Make host") }, { menu = false; Party.makeHost(m.user) })
                            DropdownMenuItem({ Text("Remove from the party") }, { menu = false; removing = m })
                        }
                    }
                }
            }
        }
        if (v.isHost) {
            item { Text("Party settings", style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(start = 16.dp, top = 20.dp, bottom = 6.dp)) }
            item { Setting("Name", v.name) { naming = true } }
            item { Toggle("Guests add songs", "Anyone can add to the queue", v.guestsAdd) { Party.settings("add", it) } }
            item { Toggle("Guests control playback", "Anyone can pause, skip and seek", v.guestsControl) { Party.settings("control", it) } }
            v.skip?.let { k -> item { Toggle("Vote to skip", "Half the party can skip a song", k.on) { Party.settings("vote", it) } } }
            v.keepGoing?.let { on -> item { Toggle("Keep the music going", "Similar songs play when the queue runs out", on) { Party.settings("auto", it) } } }
            item { Toggle("Visible to friends", "Friends of people here can join", v.visible) { Party.settings("visible", it) } }
        }
        item {
            Column(Modifier.padding(horizontal = 16.dp, vertical = 16.dp)) {
                OutlinedButton(onClick = { Party.leave() }, Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Leave the party") }
                if (v.isHost) TextButton(onClick = { ending = true }, Modifier.fillMaxWidth().padding(top = 4.dp).heightIn(min = 48.dp)) { Text("End the party for everyone", color = MaterialTheme.colorScheme.error) }
            }
        }
    }
    if (naming) TextDialog("Party name", v.name, "Save", { naming = false }) { n -> if (n.isBlank()) "Give it a name" else { Party.settings("name", n.trim().take(60)); naming = false; null } }
    if (ending) Ask("End the party?", "Everyone stops listening together. The music keeps playing for you.", "End party", { ending = false }) { Party.leave(end = true) }
    removing?.let { m -> Ask("Remove ${m.name}?", "They can join again with the code. The chat gets a new key they don't have.", "Remove", { removing = null }) { Party.kick(m.user) } }
}

@Composable
private fun Setting(title: String, sub: String, onClick: () -> Unit) = Row(Modifier.fillMaxWidth().clickable(onClick = onClick).heightIn(min = 60.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
    Column(Modifier.weight(1f)) { Text(title); Text(sub, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis) }
}

@Composable
private fun Toggle(title: String, sub: String, on: Boolean, onChange: (Boolean) -> Unit) = Row(Modifier.fillMaxWidth().clickable { onChange(!on) }.heightIn(min = 60.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
    Column(Modifier.weight(1f).padding(end = 12.dp)) { Text(title); Text(sub, style = MaterialTheme.typography.bodySmall) }
    Switch(on, onChange)
}

@Composable
private fun Ask(title: String, text: String, ok: String, onClose: () -> Unit, onOk: () -> Unit) = AlertDialog(onDismissRequest = onClose, title = { Text(title) }, text = { Text(text) },
    confirmButton = { TextButton(onClick = { onClose(); onOk() }) { Text(ok) } }, dismissButton = { TextButton(onClick = onClose) { Text("Cancel") } })
