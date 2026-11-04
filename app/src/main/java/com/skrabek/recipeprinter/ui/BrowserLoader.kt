package com.skrabek.recipeprinter.ui

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.skrabek.recipeprinter.net.PageSignals
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.json.Json
import kotlin.coroutines.resume

/**
 * Loads [url] in an on-screen WebView and reports the page's HTML once a recipe shows up.
 *
 * It has to be visible: bot checks such as Cloudflare's don't finish in a detached, off-screen
 * WebView, and some ask the reader to tap a checkbox. The dialog closes itself when the recipe
 * is found, or reports the page as it stands once it has settled without one.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun BrowserLoader(url: String, onHtml: (String?) -> Unit, onCancel: () -> Unit) {
    val context = LocalContext.current
    val report by rememberUpdatedState(onHtml)
    var loaded by remember { mutableStateOf(false) }
    var botCheck by remember { mutableStateOf(false) }

    val webView = remember {
        WebView(context).apply {
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            // Present as mobile Chrome rather than an embedded WebView, which some bot checks refuse outright.
            settings.userAgentString = settings.userAgentString.replace("; wv)", ")").replace(Regex("""Version/\S+ """), "")
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
            webViewClient = object : WebViewClient() {
                override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                    loaded = false
                }

                override fun onPageFinished(view: WebView, url: String?) {
                    loaded = true
                }
            }
            loadUrl(url)
        }
    }
    DisposableEffect(webView) {
        onDispose {
            webView.stopLoading()
            webView.destroy()
        }
    }

    // Poll the live DOM: structured data is often injected by script, and bot checks reload the page when they clear.
    LaunchedEffect(webView) {
        var idle = 0
        while (true) {
            delay(POLL_MS)
            val html = webView.outerHtml() ?: continue
            botCheck = PageSignals.isBotCheck(html)
            idle = if (botCheck) 0 else idle + 1
            // Give a finished page a few more polls for late scripts; give up on one that never finishes loading.
            val patience = if (loaded) SETTLED_POLLS else STALLED_POLLS
            if (PageSignals.looksLikeRecipe(html) || idle >= patience) {
                report(html)
                return@LaunchedEffect
            }
        }
    }

    Dialog(onDismissRequest = onCancel, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Surface(color = MaterialTheme.colorScheme.surface, modifier = Modifier.fillMaxSize()) {
            Column(Modifier.safeDrawingPadding()) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(start = 20.dp, end = 8.dp, top = 8.dp)) {
                    Column(Modifier.weight(1f).padding(vertical = 8.dp)) {
                        Text("Opening page", style = MaterialTheme.typography.titleMedium)
                        Text(
                            if (botCheck) "The site is checking that you're a person. If a checkbox appears, tap it."
                            else "This closes by itself once the recipe is found.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    TextButton(onClick = onCancel) { Text("Cancel") }
                }
                LinearProgressIndicator(Modifier.fillMaxWidth().padding(top = 8.dp))
                AndroidView(factory = { webView }, modifier = Modifier.weight(1f).fillMaxWidth())
            }
        }
    }
}

private suspend fun WebView.outerHtml(): String? = suspendCancellableCoroutine { cont ->
    evaluateJavascript("document.documentElement.outerHTML") { encoded ->
        cont.resume(runCatching { Json.decodeFromString<String>(encoded) }.getOrNull())
    }
}

private const val POLL_MS = 1_500L
private const val SETTLED_POLLS = 6
private const val STALLED_POLLS = 20
