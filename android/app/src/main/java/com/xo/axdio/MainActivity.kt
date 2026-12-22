package com.xo.axdio

import android.Manifest
import android.content.pm.PackageManager
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.LibraryBooks
import androidx.compose.material.icons.automirrored.rounded.Chat
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.automirrored.outlined.LibraryBooks
import androidx.compose.material.icons.automirrored.outlined.Chat
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.LifecycleEventObserver
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.xo.axdio.playback.PlayerConnection
import com.xo.axdio.ui.AppState
import com.xo.axdio.ui.LocalApp
import com.xo.axdio.ui.components.SharedSheets
import com.xo.axdio.ui.screens.AlbumScreen
import com.xo.axdio.ui.screens.AllAlbumsScreen
import com.xo.axdio.ui.screens.AllArtistsScreen
import com.xo.axdio.ui.screens.ArtistScreen
import com.xo.axdio.ui.screens.Collection
import com.xo.axdio.ui.screens.CollectionScreen
import com.xo.axdio.ui.screens.HomeScreen
import com.xo.axdio.ui.screens.LibraryScreen
import com.xo.axdio.ui.screens.MiniPlayer
import com.xo.axdio.ui.screens.NowPlaying
import com.xo.axdio.ui.screens.SearchScreen
import com.xo.axdio.ui.screens.SettingsScreen
import com.xo.axdio.ui.screens.SetupScreen
import com.xo.axdio.ui.theme.AxdioTheme
import com.xo.axdio.ui.theme.Bg
import com.xo.axdio.ui.theme.TextMid
import com.xo.axdio.ui.theme.parseAccent
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private lateinit var player: PlayerConnection
    private val opening = androidx.compose.runtime.mutableStateOf(true)
    private val openPlayer = androidx.compose.runtime.mutableStateOf(false)   // opened from the widget: show the player
    private val openChat = androidx.compose.runtime.mutableStateOf("")        // opened from a chat shortcut: show that chat

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(SystemBarStyle.dark(android.graphics.Color.TRANSPARENT), SystemBarStyle.dark(android.graphics.Color.TRANSPARENT))
        volumeControlStream = AudioManager.STREAM_MUSIC   // volume keys change music volume, even when paused
        val app = application as AxdioApp
        player = PlayerConnection(this, app.api).also { p -> p.onUpcoming = { rels -> app.repo.warm(rels) } }

        // Android 13+: the playback notification needs this permission.
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            registerForActivityResult(ActivityResultContracts.RequestPermission()) {}.launch(Manifest.permission.POST_NOTIFICATIONS)

        if (savedInstanceState == null) {
            openPlayer.value = intent?.getBooleanExtra(OPEN_PLAYER, false) == true
            openChat.value = chatOf(intent)
        }
        // The opening picture: when the app really starts, not when it's opened on the player or a chat.
        if (opened || openPlayer.value || openChat.value.isNotEmpty()) opening.value = false
        opened = true

        setContent {
            val signedIn by app.repo.signedIn.collectAsState()
            AxdioTheme(parseAccent(app.prefs.accent)) {
                Box(Modifier.fillMaxSize().background(Bg)) {
                    if (!signedIn) SetupScreen(app.repo) else {
                        AxdioRoot(player, openPlayer, openChat)
                        if (opening.value) com.xo.axdio.ui.screens.Opening(app.repo) { opening.value = false }
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        if (intent.getBooleanExtra(OPEN_PLAYER, false)) openPlayer.value = true
        chatOf(intent).takeIf { it.isNotEmpty() }?.let { openChat.value = it }
    }

    override fun onDestroy() {
        player.release()
        super.onDestroy()
    }

    companion object {
        private var opened = false                    // since the app's process started
        const val OPEN_PLAYER = "com.xo.axdio.OPEN_PLAYER"
        const val OPEN_CHAT = "com.xo.axdio.OPEN_CHAT"
        private val CID = Regex("^[A-Za-z0-9_-]{1,80}$")
        private fun chatOf(i: android.content.Intent?): String = i?.getStringExtra(OPEN_CHAT)?.takeIf { CID.matches(it) }.orEmpty()
    }
}

private data class Tab(val route: String, val label: String, val icon: androidx.compose.ui.graphics.vector.ImageVector, val selected: androidx.compose.ui.graphics.vector.ImageVector)

private val TABS = listOf(
    Tab("home", "Home", Icons.Outlined.Home, Icons.Rounded.Home),
    Tab("search", "Search", Icons.Outlined.Search, Icons.Rounded.Search),
    Tab("library", "Your Library", Icons.AutoMirrored.Outlined.LibraryBooks, Icons.AutoMirrored.Rounded.LibraryBooks),
    Tab("chats", "Messages", Icons.AutoMirrored.Outlined.Chat, Icons.AutoMirrored.Rounded.Chat),
)

@Composable
private fun AxdioRoot(player: PlayerConnection, openPlayer: androidx.compose.runtime.MutableState<Boolean>, openChat: androidx.compose.runtime.MutableState<String>) {
    val ctx = LocalContext.current
    val repo = (ctx.applicationContext as AxdioApp).repo
    val nav = rememberNavController()
    val app = remember(nav) { AppState(repo, player, nav) }
    val snack = remember { SnackbarHostState() }
    // Only whether something's playing (for the mini player): the whole app isn't redrawn on every player event.
    val hasSong by remember(player) { player.state.map { it.current != null }.distinctUntilChanged() }.collectAsState(player.state.value.current != null)
    LaunchedEffect(openPlayer.value, hasSong) { if (openPlayer.value && hasSong) { app.playerOpen = true; openPlayer.value = false } }
    LaunchedEffect(openChat.value) { openChat.value.takeIf { it.isNotEmpty() }?.let { cid -> openChat.value = ""; app.go("chat/$cid") } }
    val entry by nav.currentBackStackEntryAsState()
    val route = entry?.destination?.route
    // The tab whose pages are showing (an album opened from Home is still Home), so its button stays lit and tapping it
    // goes back to the tab's first page.
    var currentTab by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableStateOf("home") }
    LaunchedEffect(route) { if (TABS.any { it.route == route }) currentTab = route!! }

    LaunchedEffect(Unit) { repo.messages.collect { launch { snack.currentSnackbarData?.dismiss(); snack.showSnackbar(it) } } }
    // Coming back to the app picks up library changes made elsewhere (new music, likes on another device).
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    DisposableEffect(lifecycle) {
        // While it's on screen, likes and playlists changed on another device show up at once (Repository.live).
        val obs = LifecycleEventObserver { _, e ->
            if (e == Lifecycle.Event.ON_START) { scope.launch { repo.refresh() }; repo.live(true); scope.launch { com.xo.axdio.party.Party.refresh() } }
            if (e == Lifecycle.Event.ON_STOP) repo.live(false)
        }
        lifecycle.addObserver(obs)
        onDispose { lifecycle.removeObserver(obs) }
    }

    CompositionLocalProvider(LocalApp provides app) {
        Box(Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize()) {
                NavHost(nav, startDestination = "home", modifier = Modifier.weight(1f)) {
                    composable("home") { HomeScreen() }
                    composable("search") { SearchScreen() }
                    composable("library") { LibraryScreen() }
                    composable("album/{k}") { AlbumScreen(it.arguments?.getString("k").orEmpty()) }
                    composable("artist/{k}") { ArtistScreen(it.arguments?.getString("k").orEmpty()) }
                    composable("playlist/{k}") { CollectionScreen(Collection.PLAYLIST, it.arguments?.getString("k")) }
                    composable("liked") { CollectionScreen(Collection.LIKED) }
                    composable("history") { CollectionScreen(Collection.HISTORY) }
                    composable("downloads") { CollectionScreen(Collection.DOWNLOADS) }
                    composable("src/album/{s}/{k}") { com.xo.axdio.ui.screens.SrcAlbumScreen(it.arguments?.getString("s").orEmpty(), it.arguments?.getString("k").orEmpty()) }
                    composable("src/artist/{s}/{k}") { com.xo.axdio.ui.screens.SrcArtistScreen(it.arguments?.getString("s").orEmpty(), it.arguments?.getString("k").orEmpty()) }
                    composable("podcasts") { com.xo.axdio.ui.screens.PodcastsScreen() }
                    composable("podcast/{k}/{f}") { com.xo.axdio.ui.screens.PodcastScreen(it.arguments?.getString("k").orEmpty(), it.arguments?.getString("f").orEmpty()) }
                    composable("albums") { AllAlbumsScreen() }
                    composable("artists") { AllArtistsScreen() }
                    composable("settings") { SettingsScreen() }
                    composable("sound") { com.xo.axdio.ui.screens.SoundScreen() }
                    composable("alarm") { com.xo.axdio.ui.screens.AlarmScreen() }
                    composable("party") { com.xo.axdio.ui.screens.PartyScreen() }
                    composable("chats") { com.xo.axdio.ui.screens.ChatsScreen() }
                    composable("chat/{c}") { com.xo.axdio.ui.screens.ThreadScreen(it.arguments?.getString("c").orEmpty()) }
                }
                // Mini player sits on top of the tab bar, over a fade so content scrolls under it cleanly.
                Box(Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(Color.Transparent, Bg.copy(alpha = 0.92f), Bg)))) {
                    Column {
                        if (hasSong) MiniPlayer(Modifier.padding(top = 4.dp, bottom = 2.dp))
                        NavigationBar(containerColor = Color.Transparent, tonalElevation = 0.dp, modifier = Modifier.navigationBarsPadding(), windowInsets = androidx.compose.foundation.layout.WindowInsets(0)) {
                            // Messages only when the server has private messages; its icon carries the unread count.
                            val chatSvc = com.xo.axdio.AxdioApp.instance.chat
                            val chatState by chatSvc.state.collectAsState()
                            val unread by chatSvc.unread.collectAsState()
                            LaunchedEffect(chatState) { if (chatState == com.xo.axdio.chat.E2State.READY) com.xo.axdio.party.Party.chatReady() }
                            LaunchedEffect(Unit) { runCatching { chatSvc.init() }; while (true) { runCatching { chatSvc.pulse() }; kotlinx.coroutines.delay(30_000) } }
                            TABS.filter { it.route != "chats" || chatState != com.xo.axdio.chat.E2State.OFF }.forEach { tab ->
                                val sel = currentTab == tab.route
                                NavigationBarItem(
                                    selected = sel,
                                    onClick = {
                                        app.playerOpen = false
                                        when {
                                            // Its own tab: back to the tab's first page, or to the top when already there.
                                            sel && route == tab.route -> app.reselect.tryEmit(tab.route)
                                            sel && nav.popBackStack(tab.route, inclusive = false) -> Unit
                                            else -> {
                                                currentTab = tab.route
                                                nav.navigate(tab.route) {
                                                    popUpTo(nav.graph.findStartDestination().id) { saveState = true }
                                                    launchSingleTop = true; restoreState = true
                                                }
                                            }
                                        }
                                    },
                                    icon = {
                                        if (tab.route == "chats" && unread > 0) androidx.compose.material3.BadgedBox(badge = { androidx.compose.material3.Badge { Text(if (unread > 99) "99+" else unread.toString()) } }) {
                                            Icon(if (sel) tab.selected else tab.icon, null)
                                        } else Icon(if (sel) tab.selected else tab.icon, null)
                                    },
                                    label = { Text(tab.label) },
                                    colors = NavigationBarItemDefaults.colors(
                                        selectedIconColor = Color.White, selectedTextColor = Color.White, indicatorColor = Color.Transparent,
                                        unselectedIconColor = TextMid, unselectedTextColor = TextMid,
                                    ),
                                )
                            }
                        }
                    }
                }
            }

            AnimatedVisibility(app.playerOpen && hasSong, enter = slideInVertically { it } + fadeIn(), exit = slideOutVertically { it } + fadeOut()) {
                NowPlaying()
            }
            SnackbarHost(snack, Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = 140.dp)) {
                Snackbar(it, containerColor = Color.White, contentColor = Color.Black, shape = MaterialTheme.shapes.medium)
            }
            SharedSheets()
            // The party planet, over everything; it goes when the party does.
            val party by com.xo.axdio.party.Party.view.collectAsState()
            LaunchedEffect(party == null) { if (party == null) app.planetOpen = false }
            if (app.planetOpen && party != null) com.xo.axdio.ui.screens.PlanetScreen()
            // Another of this account's devices asking for the message keys: answered from wherever the app is.
            com.xo.axdio.ui.screens.LinkRequestDialog()
        }
    }
}
