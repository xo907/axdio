package com.xo.axdio.ui.theme

import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

val Bg = Color(0xFF0B0B0C)
val Surface1 = Color(0xFF151517)
val Surface2 = Color(0xFF1E1E21)
val Surface3 = Color(0xFF2A2A2E)
val TextHi = Color(0xFFF4F4F5)
val TextMid = Color(0xFFA1A1AA)
val TextLo = Color(0xFF71717A)

fun parseAccent(hex: String): Color = runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrDefault(Color(0xFF1ED760))

/** Readable text on top of the accent: dark on light accents (the default green, white), white on deep ones. */
fun onAccent(c: Color): Color = if (0.2126f * c.red + 0.7152f * c.green + 0.0722f * c.blue > 0.5f) Color(0xFF0B0B0C) else Color.White

private val base = Typography()
private val AppType = Typography(
    displaySmall = base.displaySmall.copy(fontWeight = FontWeight.Black, letterSpacing = (-1).sp),
    headlineLarge = base.headlineLarge.copy(fontWeight = FontWeight.ExtraBold, letterSpacing = (-0.8).sp),
    headlineMedium = base.headlineMedium.copy(fontWeight = FontWeight.ExtraBold, letterSpacing = (-0.6).sp),
    headlineSmall = base.headlineSmall.copy(fontWeight = FontWeight.Bold, letterSpacing = (-0.4).sp),
    titleLarge = base.titleLarge.copy(fontWeight = FontWeight.Bold, letterSpacing = (-0.3).sp),
    titleMedium = base.titleMedium.copy(fontWeight = FontWeight.SemiBold),
    titleSmall = base.titleSmall.copy(fontWeight = FontWeight.SemiBold),
    labelLarge = base.labelLarge.copy(fontWeight = FontWeight.SemiBold),
    bodyMedium = base.bodyMedium.copy(color = TextMid),
    bodySmall = base.bodySmall.copy(color = TextMid),
)

val SectionTitle = TextStyle(fontSize = 21.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = (-0.4).sp, color = TextHi)

@Composable
fun AxdioTheme(accent: Color, content: @Composable () -> Unit) {
    val scheme = darkColorScheme(
        primary = accent,
        onPrimary = onAccent(accent),
        primaryContainer = accent.copy(alpha = 0.18f),
        onPrimaryContainer = accent,
        secondary = accent,
        onSecondary = onAccent(accent),
        background = Bg,
        onBackground = TextHi,
        surface = Bg,
        onSurface = TextHi,
        surfaceVariant = Surface2,
        onSurfaceVariant = TextMid,
        surfaceContainerLowest = Bg,
        surfaceContainerLow = Surface1,
        surfaceContainer = Surface1,
        surfaceContainerHigh = Surface2,
        surfaceContainerHighest = Surface3,
        outline = Color(0xFF3F3F46),
        outlineVariant = Color(0xFF27272A),
        error = Color(0xFFF87171),
    )
    MaterialTheme(colorScheme = scheme, typography = AppType) {
        // Text and icons drawn straight on the app background (not inside a Surface) default to light, not black.
        CompositionLocalProvider(LocalContentColor provides TextHi, content = content)
    }
}
