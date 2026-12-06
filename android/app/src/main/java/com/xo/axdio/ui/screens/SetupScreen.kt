package com.xo.axdio.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Devices
import androidx.compose.material.icons.rounded.Dns
import androidx.compose.material.icons.rounded.MusicNote
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import com.xo.axdio.data.Repository
import com.xo.axdio.data.ServerInfo
import com.xo.axdio.ui.theme.Bg
import com.xo.axdio.ui.theme.TextMid
import kotlinx.coroutines.launch

/** First run: find the server, then sign in (or create an account, or listen as a guest where the server allows it). */
@Composable
fun SetupScreen(repo: Repository) {
    val scope = rememberCoroutineScope()
    var server by remember { mutableStateOf(repo.prefs.server.removePrefix("https://").removePrefix("http://")) }
    var info by remember { mutableStateOf<ServerInfo?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var user by remember { mutableStateOf(repo.prefs.username) }
    var pass by remember { mutableStateOf("") }
    var invite by remember { mutableStateOf("") }
    var create by remember { mutableStateOf(false) }
    var showPass by remember { mutableStateOf(false) }
    var quick by remember { mutableStateOf(false) }
    val accent = MaterialTheme.colorScheme.primary

    BackHandler(enabled = info != null) { if (quick) quick = false else { info = null; error = null } }

    // Each address tried, live: which one, and why it didn't work.
    val steps = remember { com.xo.axdio.data.Steps() }
    val stepList by steps.flow.collectAsState()
    fun connect() {
        if (busy) return
        busy = true; error = null
        steps.set(emptyList())
        scope.launch {
            try {
                val found = repo.api.probe(server) { addr, err ->
                    val id = addr
                    if (err == null) {
                        steps.set(steps.value + com.xo.axdio.data.Step(id, "Trying $addr", slowAfterMs = 4000, slowNote = "waiting for an answer"))
                        steps.start(id, "Looking for an Axdio server")
                    } else steps.fail(id, err.replaceFirstChar { it.uppercase() })
                }
                steps.done(found.url, "Found ${found.title}")
                kotlinx.coroutines.delay(400)
                info = found
            } catch (e: Exception) { error = e.message }
            busy = false
        }
    }
    fun signIn() {
        val i = info ?: return
        if (busy) return
        if (user.isBlank() || pass.isEmpty()) { error = "Enter your username and password"; return }
        busy = true; error = null
        steps.set(listOf(com.xo.axdio.data.Step("auth", if (create) "Creating your account" else "Signing in as ${user.trim().lowercase()}", slowAfterMs = 5000, slowNote = "the server is slow to answer")))
        steps.start("auth", i.url.removePrefix("https://").removePrefix("http://"))
        scope.launch {
            try { repo.signIn(i, user, pass, create, invite); steps.done("auth", "Signed in") }
            catch (e: Exception) { error = e.message ?: "Couldn't sign in"; steps.fail("auth", error!!) }
            busy = false
        }
    }

    Box(
        Modifier.fillMaxSize()
            .background(Brush.verticalGradient(0f to accent.copy(alpha = 0.28f), 0.45f to Bg))
            .systemBarsPadding().imePadding(),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            Modifier.widthIn(max = 440.dp).fillMaxWidth().verticalScroll(rememberScrollState()).padding(28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(Modifier.size(72.dp).clip(CircleShape).background(accent), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.MusicNote, null, tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(40.dp))
            }
            Spacer(Modifier.height(20.dp))
            AnimatedContent(info, transitionSpec = { fadeIn() togetherWith fadeOut() }, label = "step") { i ->
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    if (i == null) {
                        Text("Welcome to Axdio", style = MaterialTheme.typography.headlineMedium)
                        Text("Connect to your Axdio server to stream your music library.", style = MaterialTheme.typography.bodyLarge, color = TextMid,
                            textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                        Spacer(Modifier.height(6.dp))
                        Field(server, { server = it; error = null }, "Server address", "music.example.com or 192.168.1.10:7865",
                            KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go, autoCorrectEnabled = false), KeyboardActions(onGo = { connect() }),
                            leading = { Icon(Icons.Rounded.Dns, null) })
                        if (stepList.isNotEmpty()) com.xo.axdio.ui.components.StatusSteps(stepList, Modifier.fillMaxWidth())
                        else Error(error)
                        Primary(if (busy) null else "Continue", ::connect)
                    } else if (quick) {
                        QuickSignIn(repo, i, onBack = { quick = false })
                    } else {
                        Text(if (create) "Create your account" else "Sign in to ${i.title}", style = MaterialTheme.typography.headlineMedium,
                            textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                        Text(i.url.removePrefix("https://").removePrefix("http://"), style = MaterialTheme.typography.bodyMedium, color = TextMid)
                        Spacer(Modifier.height(6.dp))
                        Field(user, { user = it; error = null }, "Username", null,
                            KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Next, autoCorrectEnabled = false))
                        Field(pass, { pass = it; error = null }, "Password", null,
                            KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = if (create && i.registration == "invite") ImeAction.Next else ImeAction.Done),
                            KeyboardActions(onDone = { signIn() }),
                            visual = if (showPass) VisualTransformation.None else PasswordVisualTransformation(),
                            trailing = { IconButton(onClick = { showPass = !showPass }) { Icon(if (showPass) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility, if (showPass) "Hide password" else "Show password") } })
                        if (create && i.registration == "invite") Field(invite, { invite = it.uppercase(); error = null }, "Invite code", null,
                            KeyboardOptions(imeAction = ImeAction.Done, autoCorrectEnabled = false), KeyboardActions(onDone = { signIn() }))
                        if (busy && stepList.isNotEmpty()) com.xo.axdio.ui.components.StatusSteps(stepList, Modifier.fillMaxWidth())
                        Error(error)
                        Primary(if (busy) null else if (create) "Create account" else "Sign in", ::signIn)
                        if (!create && i.quickSignIn && !busy) OutlinedButton(onClick = { error = null; quick = true }, shape = RoundedCornerShape(50),
                            modifier = Modifier.fillMaxWidth().height(52.dp)) {
                            Icon(Icons.Rounded.Devices, null, modifier = Modifier.size(20.dp))
                            Spacer(Modifier.size(10.dp))
                            Text("Sign in with another device", fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            if (i.registration != "closed") TextButton(onClick = { create = !create; error = null }) {
                                Text(if (create) "I already have an account" else "Create an account", color = TextMid)
                            }
                            if (!i.requireLogin) TextButton(onClick = { repo.continueAsGuest(i) }) { Text("Listen as guest", color = TextMid) }
                        }
                        TextButton(onClick = { info = null; error = null }) { Text("Use a different server", color = TextMid) }
                    }
                }
            }
        }
    }
}

@Composable
private fun Field(
    value: String, onChange: (String) -> Unit, label: String, placeholder: String?,
    keyboard: KeyboardOptions, actions: KeyboardActions = KeyboardActions.Default,
    visual: VisualTransformation = VisualTransformation.None,
    leading: (@Composable () -> Unit)? = null, trailing: (@Composable () -> Unit)? = null,
) {
    OutlinedTextField(
        value, onChange, label = { Text(label) }, placeholder = if (placeholder != null) { { Text(placeholder, color = TextMid.copy(alpha = 0.6f)) } } else null,
        singleLine = true, keyboardOptions = keyboard, keyboardActions = actions, visualTransformation = visual,
        leadingIcon = leading, trailingIcon = trailing, shape = RoundedCornerShape(12.dp),
        colors = OutlinedTextFieldDefaults.colors(unfocusedBorderColor = MaterialTheme.colorScheme.outline),
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun Error(msg: String?) {
    if (msg != null) Text(msg, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.fillMaxWidth())
}

@Composable
private fun Primary(label: String?, onClick: () -> Unit) {
    Button(onClick = onClick, shape = RoundedCornerShape(50), modifier = Modifier.fillMaxWidth().height(52.dp)) {
        if (label == null) CircularProgressIndicator(Modifier.size(22.dp), color = MaterialTheme.colorScheme.onPrimary, strokeWidth = 2.5.dp)
        else Text(label, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
    }
}
