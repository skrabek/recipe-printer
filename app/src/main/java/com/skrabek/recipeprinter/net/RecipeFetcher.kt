package com.skrabek.recipeprinter.net

import com.skrabek.recipeprinter.model.Recipe
import com.skrabek.recipeprinter.parse.RecipeParser
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.jsoup.Jsoup

class NoRecipeFoundException(message: String) : Exception(message)

/**
 * Downloads a page and extracts its recipe.
 *
 * A plain HTTP fetch handles most sites. Pages that build their markup with JavaScript, or that
 * turn away non-browser clients (Cloudflare and similar bot checks), get a second attempt in a
 * real browser: [renderInBrowser] shows the page in an on-screen WebView and returns its HTML
 * once a recipe appears, or null if it never does.
 */
class RecipeFetcher {

    suspend fun fetch(
        url: String,
        onStatus: (String) -> Unit = {},
        renderInBrowser: suspend (String) -> String?,
    ): Recipe {
        onStatus("Downloading page…")
        val direct = runCatching { withContext(Dispatchers.IO) { fetchDirect(url) } }
        direct.getOrNull()?.let { return it }

        onStatus("Opening page in browser…")
        val html = renderInBrowser(url)
        val recipe = html?.let { withContext(Dispatchers.Default) { RecipeParser.parse(it, url) } }
        if (recipe != null) return recipe

        val cause = direct.exceptionOrNull()
        throw NoRecipeFoundException(
            when {
                html == null && cause != null -> "Couldn't load that page (${cause.message ?: cause.javaClass.simpleName})."
                html != null && PageSignals.isBotCheck(html) -> "The site kept asking to verify you're human. Try again, or open it in Chrome and share it here."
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

    private companion object {
        const val DESKTOP_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
    }
}

/** What a rendered page's HTML says about whether it's ready to parse. */
object PageSignals {
    private val recipeType = Regex(""""@type"\s*:\s*(?:\[[^\]]*)?"(?:[a-z]+:)?Recipe"""", RegexOption.IGNORE_CASE)

    private val botCheckMarkers = listOf(
        "challenges.cloudflare.com", "_cf_chl_opt", "cf-chl-", // Cloudflare
        "captcha-delivery.com", // DataDome
        "px-captcha", // PerimeterX
    )

    fun looksLikeRecipe(html: String) = recipeType.containsMatchIn(html) || html.contains("schema.org/Recipe", ignoreCase = true)

    /** An interstitial that clears itself, or waits for the reader to tap a checkbox, before showing the page. */
    fun isBotCheck(html: String) =
        !looksLikeRecipe(html) && (botCheckMarkers.any { html.contains(it, ignoreCase = true) } || html.contains("<title>Just a moment", ignoreCase = true))
}
