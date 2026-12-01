package com.xo.axdio.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.MusicNote
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.palette.graphics.Palette
import coil3.SingletonImageLoader
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.toBitmap
import com.xo.axdio.ui.LocalApp
import com.xo.axdio.ui.theme.Bg
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** A color taken from a song's cover art (muted enough for a background), or null while loading / without art. */
@Composable
fun rememberCoverColor(rel: String?, url: String? = null): Color? {
    val app = LocalApp.current
    val ctx = LocalContext.current
    var color by remember(rel, url) { mutableStateOf<Color?>(null) }
    LaunchedEffect(rel, url) {
        val src = url ?: rel?.let { app.api.coverUrl(it, 96) } ?: return@LaunchedEffect   // a small copy is plenty for a colour
        val req = ImageRequest.Builder(ctx).data(src).size(96).allowHardware(false).build()
        val res = SingletonImageLoader.get(ctx).execute(req) as? SuccessResult ?: return@LaunchedEffect
        color = withContext(Dispatchers.Default) {
            runCatching {
                val p = Palette.from(res.image.toBitmap()).maximumColorCount(12).generate()
                val sw = p.darkVibrantSwatch ?: p.vibrantSwatch ?: p.dominantSwatch ?: p.mutedSwatch
                sw?.rgb?.let { lerp(Color(it), Color.Black, 0.25f) }
            }.getOrNull()
        }
    }
    return color
}

/**
 * A page with a big cover at the top (album, artist, playlist): the header scrolls away and a slim
 * bar with the title fades in, all over a gradient tinted from the cover.
 */
@Composable
fun DetailPage(
    title: String,
    coverRel: String?,
    coverShape: Shape = RoundedCornerShape(6.dp),
    coverIcon: ImageVector = Icons.Rounded.MusicNote,
    coverSize: Dp = 228.dp,
    coverUrl: String? = null,   // artwork by address (a source's album or artist) instead of a song's
    share: (() -> Unit)? = null,   // a share button in the top bar
    header: @Composable () -> Unit,
    content: LazyListScope.() -> Unit,
) {
    val app = LocalApp.current
    val tint = rememberCoverColor(coverRel, coverUrl)
    val bg by animateColorAsState(tint ?: Color(0xFF2A2A2E), tween(500), label = "bg")
    val list = rememberLazyListState()
    val barAlpha by remember { derivedStateOf { if (list.firstVisibleItemIndex > 0) 1f else (list.firstVisibleItemScrollOffset / 600f).coerceIn(0f, 1f) } }

    Box(Modifier.fillMaxSize().background(Bg)) {
        LazyColumn(state = list, contentPadding = PaddingValues(bottom = 24.dp), modifier = Modifier.fillMaxSize()) {
            item {
                Column(
                    Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(bg, bg.copy(alpha = 0.55f), Bg))).statusBarsPadding().padding(top = 56.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    val m = Modifier.size(coverSize).shadow(24.dp, coverShape).clip(coverShape)
                    if (coverUrl != null) CoverUrl(coverUrl, m, coverShape, coverIcon) else Cover(coverRel, m, coverShape, coverIcon)
                    Spacer(Modifier.height(20.dp))
                    Text(title, style = MaterialTheme.typography.headlineMedium, textAlign = TextAlign.Center, maxLines = 3, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(horizontal = 20.dp).fillMaxWidth())
                    header()
                }
            }
            content()
        }
        // Top bar: back button always, title once the header has scrolled away.
        Box(Modifier.fillMaxWidth().background(lerp(bg, Bg, 0.35f).copy(alpha = barAlpha)).statusBarsPadding().height(56.dp)) {
            IconButton(onClick = { app.nav.popBackStack() }, modifier = Modifier.align(Alignment.CenterStart).padding(start = 4.dp)
                .clip(CircleShape).background(Color.Black.copy(alpha = 0.35f * (1 - barAlpha)))) {
                Icon(Icons.AutoMirrored.Rounded.ArrowBack, "Back")
            }
            Text(title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.align(Alignment.Center).padding(horizontal = 64.dp).alpha(barAlpha))
            if (share != null) IconButton(onClick = share, modifier = Modifier.align(Alignment.CenterEnd).padding(end = 4.dp)
                .clip(CircleShape).background(Color.Black.copy(alpha = 0.35f * (1 - barAlpha)))) {
                Icon(Icons.Rounded.Share, "Share")
            }
        }
    }
}
