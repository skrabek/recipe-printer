package com.skrabek.recipeprinter.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// Terracotta brand seed, shared with the print stylesheet's --accent so screen and paper match.
private val Light = lightColorScheme(
    primary = Color(0xFF9A3412),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFFFDBCC),
    onPrimaryContainer = Color(0xFF3A0B00),
    secondary = Color(0xFF57534E),
    secondaryContainer = Color(0xFFE7E5E4),
    onSecondaryContainer = Color(0xFF1C1917),
    background = Color(0xFFFFFBF7),
    surface = Color(0xFFFFFBF7),
    surfaceContainerLowest = Color.White,
    surfaceContainerLow = Color(0xFFF8F2EE),
    surfaceContainer = Color(0xFFF3ECE7),
    surfaceContainerHigh = Color(0xFFEDE6E1),
)

private val Dark = darkColorScheme(
    primary = Color(0xFFFFB596),
    onPrimary = Color(0xFF5A1A00),
    primaryContainer = Color(0xFF7A2A0A),
    onPrimaryContainer = Color(0xFFFFDBCC),
    background = Color(0xFF1C1917),
    surface = Color(0xFF1C1917),
)

@Composable
fun RecipePrinterTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (isSystemInDarkTheme()) Dark else Light, content = content)
}
