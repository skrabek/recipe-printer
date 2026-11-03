package com.skrabek.recipeprinter.net

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.webkit.WebView
import android.webkit.WebViewClient
import com.skrabek.recipeprinter.model.Recipe
import com.skrabek.recipeprinter.parse.RecipeParser
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json
import org.jsoup.Jsoup
import kotlin.coroutines.resume

class NoRecipeFoundException(message: String) : Exception(message)

/**
 * Downloads a page and extracts its recipe.
 *
 * A plain HTTP fetch handles most sites. Pages that build their markup with JavaScript, or that
 * turn away non-browser clients, get a second attempt in an off-screen WebView.
 */
class RecipeFetcher(private val context: Context) {

    suspend fun fetch(url: String, onStatus: (String) -> Unit = {}): Recipe {
        onStatus("Downloading page…")
        val direct = runCatching { withContext(Dispatchers.IO) { fetchDirect(url) } }
        direct.getOrNull()?.let { return it }

        onStatus("Rendering page in browser…")
        val html = renderInWebView(url)
        val recipe = html?.let { withContext(Dispatchers.Default) { RecipeParser.parse(it, url) } }
        if (recipe != null) return recipe

        val cause = direct.exceptionOrNull()
        throw NoRecipeFoundException(
            when {
                html == null && cause != null -> "Couldn't load that page (${cause.message ?: cause.javaClass.simpleName})."
                else -> "No recipe found on that page. Make sure the link goes to a single recipe, not a list or a search page."
            },
        )
    }

    private fun fetchDirect(url: String): Recipe? {
        val doc = Jsoup.connect(url)
            .userAgent(DESKTOP_UA)
            .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
            .header("Accept-Language", "en-US,en;q=0.9")
            .timeout(20_000)
            .maxBodySize(0)
            .followRedirects(true)
            .get()
        return RecipeParser.parse(doc, doc.location().ifEmpty { url })
    }

    @SuppressLint("SetJavaScriptEnabled")
    private suspend fun renderInWebView(url: String): String? = withContext(Dispatchers.Main) {
        withTimeoutOrNull(40_000) {
            suspendCancellableCoroutine { cont ->
                val webView = WebView(context)
                var finished = false
                fun finish(html: String?) {
                    if (finished) return
                    finished = true
                    webView.stopLoading()
                    webView.destroy()
                    if (cont.isActive) cont.resume(html)
                }
                webView.settings.javaScriptEnabled = true
                webView.settings.domStorageEnabled = true
                webView.settings.blockNetworkImage = true
                webView.webViewClient = object : WebViewClient() {
                    private var pendingCapture: Runnable? = null
                    private var attempts = 0

                    override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                        pendingCapture?.let(view::removeCallbacks)
                    }

                    override fun onPageFinished(view: WebView, url: String?) = schedule(view, 1_500)

                    // Give client-side scripts a moment to inject structured data, and keep checking
                    // while bot-check interstitials ("Just a moment…") clear themselves.
                    private fun schedule(view: WebView, delayMs: Long) {
                        val capture = Runnable {
                            view.evaluateJavascript("document.documentElement.outerHTML") { encoded ->
                                val html = runCatching { Json.decodeFromString<String>(encoded) }.getOrNull()
                                attempts++
                                if (html != null && looksLikeRecipe(html) || attempts >= MAX_CAPTURES) finish(html)
                                else schedule(view, 2_000)
                            }
                        }
                        pendingCapture?.let(view::removeCallbacks)
                        pendingCapture = capture
                        view.postDelayed(capture, delayMs)
                    }
                }
                cont.invokeOnCancellation { webView.post { finish(null) } }
                webView.loadUrl(url)
            }
        }
    }

    private companion object {
        const val MAX_CAPTURES = 8

        private val recipeType = Regex(""""@type"\s*:\s*(?:\[[^\]]*)?"(?:[a-z]+:)?Recipe"""", RegexOption.IGNORE_CASE)

        fun looksLikeRecipe(html: String) = recipeType.containsMatchIn(html) || html.contains("schema.org/Recipe", ignoreCase = true)

        const val DESKTOP_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
    }
}
