package com.skrabek.recipeprinter.ui

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.outlined.Print
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.BottomAppBar
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FloatingActionButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.skrabek.recipeprinter.model.Recipe
import com.skrabek.recipeprinter.parse.UnitSystem
import com.skrabek.recipeprinter.print.LayoutBridge
import com.skrabek.recipeprinter.print.PrintOptions
import com.skrabek.recipeprinter.print.PrintSupport
import com.skrabek.recipeprinter.print.RecipeHtmlRenderer
import com.skrabek.recipeprinter.print.TextSize

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RecipeScreen(recipe: Recipe, state: UiState, viewModel: RecipeViewModel) {
    val context = LocalContext.current
    val options = state.options
    val html = remember(recipe, options) {
        RecipeHtmlRenderer.render(recipe, options, PrintSupport.assets(context))
    }
    var webView by remember { mutableStateOf<WebView?>(null) }
    var showOptions by remember { mutableStateOf(false) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(recipe.title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                navigationIcon = {
                    IconButton(onClick = viewModel::close) {
                        Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    IconButton(onClick = {
                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(recipe.sourceUrl)))
                    }) { Icon(Icons.AutoMirrored.Outlined.OpenInNew, contentDescription = "Open original page") }
                },
            )
        },
        bottomBar = {
            BottomAppBar(
                actions = {
                    TextButton(onClick = { showOptions = true }) {
                        Icon(Icons.Outlined.Tune, contentDescription = null)
                        Text("  Layout")
                    }
                    Text(
                        when (val pages = state.pages) {
                            null -> "Laying out…"
                            1 -> "Fits on 1 page"
                            else -> "$pages pages"
                        },
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(start = 8.dp),
                    )
                },
                floatingActionButton = {
                    ExtendedFloatingActionButton(
                        onClick = { webView?.let { PrintSupport.print(context, it, recipe, options) } },
                        icon = { Icon(Icons.Outlined.Print, contentDescription = null) },
                        text = { Text("Print") },
                        elevation = FloatingActionButtonDefaults.bottomAppBarFabElevation(),
                    )
                },
            )
        },
    ) { padding ->
        Column(Modifier.padding(padding).fillMaxSize()) {
            QuantityControls(options, viewModel::updateOptions)
            PrintPreview(
                html = html,
                onLayout = { pages -> viewModel.onLayout(pages) },
                onWebView = { webView = it },
                modifier = Modifier.weight(1f).fillMaxWidth(),
            )
        }
    }

    if (showOptions) {
        ModalBottomSheet(onDismissRequest = { showOptions = false }) {
            LayoutOptions(recipe, options, viewModel::updateOptions)
        }
    }
}

/** Batch size and measurement units: the two things people change on most recipes, kept in view. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun QuantityControls(options: PrintOptions, onChange: (PrintOptions) -> Unit) {
    Surface(color = MaterialTheme.colorScheme.surfaceContainerLow) {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            ControlRow("Batch") {
                val batches = listOf(0.5 to "½×", 1.0 to "1×", 2.0 to "2×", 3.0 to "3×")
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                    batches.forEachIndexed { index, (value, label) ->
                        SegmentedButton(
                            selected = options.batch == value,
                            onClick = { onChange(options.copy(batch = value)) },
                            shape = SegmentedButtonDefaults.itemShape(index, batches.size),
                            icon = {},
                        ) { Text(label) }
                    }
                }
            }
            ControlRow("Units") {
                val systems = UnitSystem.entries
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                    systems.forEachIndexed { index, system ->
                        SegmentedButton(
                            selected = options.units == system,
                            onClick = { onChange(options.copy(units = system)) },
                            shape = SegmentedButtonDefaults.itemShape(index, systems.size),
                            icon = {},
                        ) { Text(system.label, maxLines = 1) }
                    }
                }
            }
        }
    }
}

@Composable
private fun ControlRow(label: String, content: @Composable () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(
            label,
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.width(56.dp),
        )
        Box(Modifier.weight(1f)) { content() }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun PrintPreview(
    html: String,
    onLayout: (Int) -> Unit,
    onWebView: (WebView) -> Unit,
    modifier: Modifier = Modifier,
) {
    val latestOnLayout by rememberUpdatedState(onLayout)
    AndroidView(
        factory = { ctx ->
            WebView(ctx).apply {
                settings.javaScriptEnabled = true
                settings.useWideViewPort = true
                settings.loadWithOverviewMode = true
                settings.builtInZoomControls = true
                settings.displayZoomControls = false
                settings.allowContentAccess = false
                setBackgroundColor(0xFFE7E5E4.toInt())
                addJavascriptInterface(LayoutBridge { pages, _ -> latestOnLayout(pages) }, "LayoutBridge")
                // The preview is a document, not a browser: ignore any attempt to navigate away.
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
                }
                onWebView(this)
            }
        },
        update = { view ->
            if (view.tag != html) {
                view.tag = html
                view.loadDataWithBaseURL(PrintSupport.BASE_URL, html, "text/html", "utf-8", null)
            }
        },
        onRelease = { it.destroy() },
        modifier = modifier,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun LayoutOptions(recipe: Recipe, options: PrintOptions, onChange: (PrintOptions) -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .navigationBarsPadding()
            .padding(bottom = 16.dp),
    ) {
        Text(
            "Layout",
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.padding(horizontal = 24.dp, vertical = 8.dp),
        )

        OptionLabel("Text size")
        val sizes = TextSize.entries
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 24.dp)) {
            sizes.forEachIndexed { index, size ->
                SegmentedButton(
                    selected = options.textSize == size,
                    onClick = { onChange(options.copy(textSize = size)) },
                    shape = SegmentedButtonDefaults.itemShape(index, sizes.size),
                ) { Text(size.name) }
            }
        }

        Column(Modifier.padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(0.dp)) {
            Toggle("Fit to one page", "Tighten type slightly when a recipe just spills over", options.fitToOnePage) {
                onChange(options.copy(fitToOnePage = it))
            }
            Toggle("Binder margin", "Wider left margin for 3-hole punching", options.binderMargin) {
                onChange(options.copy(binderMargin = it))
            }
            Toggle("Photo",if (recipe.imageUrl == null) "This recipe has no photo" else null, options.showPhoto, enabled = recipe.imageUrl != null) {
                onChange(options.copy(showPhoto = it))
            }
            Toggle("Ink saver", "Black accents and a grayscale photo", options.inkSaver) {
                onChange(options.copy(inkSaver = it))
            }
            Toggle("Ingredient checkboxes", "Tick items off as you gather them", options.checkboxes) {
                onChange(options.copy(checkboxes = it))
            }
            Toggle("Notes", if (recipe.notes.isEmpty()) "None published for this recipe" else null, options.showNotes, enabled = recipe.notes.isNotEmpty()) {
                onChange(options.copy(showNotes = it))
            }
            Toggle("Nutrition", if (recipe.nutrition.isEmpty()) "None published for this recipe" else null, options.showNutrition, enabled = recipe.nutrition.isNotEmpty()) {
                onChange(options.copy(showNutrition = it))
            }
        }
    }
}

@Composable
private fun OptionLabel(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.labelLarge,
        color = MaterialTheme.colorScheme.primary,
        modifier = Modifier.padding(start = 24.dp, end = 24.dp, top = 16.dp, bottom = 8.dp),
    )
}

@Composable
private fun Toggle(
    title: String,
    subtitle: String?,
    checked: Boolean,
    enabled: Boolean = true,
    onChange: (Boolean) -> Unit,
) {
    ListItem(
        headlineContent = { Text(title) },
        supportingContent = subtitle?.let { { Text(it) } },
        trailingContent = { Switch(checked = checked && enabled, onCheckedChange = onChange, enabled = enabled) },
        colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
        modifier = Modifier.padding(horizontal = 8.dp),
    )
}
