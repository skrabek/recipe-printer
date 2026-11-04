package com.skrabek.recipeprinter.ui

import android.app.Application
import android.content.Context
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.skrabek.recipeprinter.data.RecipeStore
import com.skrabek.recipeprinter.model.Recipe
import com.skrabek.recipeprinter.net.RecipeFetcher
import com.skrabek.recipeprinter.parse.UrlExtractor
import com.skrabek.recipeprinter.print.PrintOptions
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json

data class UiState(
    val urlInput: String = "",
    val loading: Boolean = false,
    val status: String? = null,
    val error: String? = null,
    val recipe: Recipe? = null,
    val options: PrintOptions = PrintOptions(),
    val recents: List<Recipe> = emptyList(),
    /** Page count reported by the laid-out preview; null while it is laying out. */
    val pages: Int? = null,
    /** A page being loaded in the on-screen browser because the direct download was refused. */
    val browserUrl: String? = null,
)

class RecipeViewModel(app: Application) : AndroidViewModel(app) {
    private val fetcher = RecipeFetcher()
    private val store = RecipeStore(app)
    private val prefs = app.getSharedPreferences("print_options", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }
    private var fetchJob: Job? = null
    private var browserPage: CompletableDeferred<String?>? = null

    private val _state = MutableStateFlow(UiState(options = loadOptions()))
    val state: StateFlow<UiState> = _state.asStateFlow()

    init {
        refreshRecents()
    }

    fun onUrlChange(text: String) = _state.update { it.copy(urlInput = text, error = null) }

    fun submit(text: String = _state.value.urlInput) {
        val url = UrlExtractor.extract(text)
        if (url == null) {
            _state.update { it.copy(urlInput = text, error = "That doesn't look like a web address. Paste the full recipe link.") }
            return
        }
        fetchJob?.cancel()
        _state.update { it.copy(urlInput = url, loading = true, error = null, status = null) }
        fetchJob = viewModelScope.launch {
            try {
                val recipe = fetcher.fetch(url, onStatus = { status -> _state.update { it.copy(status = status) } }, renderInBrowser = ::renderInBrowser)
                val saved = store.save(recipe)
                _state.update {
                    it.copy(loading = false, status = null, recipe = saved, urlInput = "", pages = null, options = it.options.copy(batch = 1.0))
                }
                refreshRecents()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(loading = false, status = null, error = e.message ?: "Something went wrong loading that page.") }
            }
        }
    }

    /** Called by the on-screen browser with the page's HTML, or null if it gave up. */
    fun onBrowserPage(html: String?) {
        browserPage?.complete(html)
    }

    private suspend fun renderInBrowser(url: String): String? {
        val page = CompletableDeferred<String?>().also { browserPage = it }
        _state.update { it.copy(browserUrl = url) }
        try {
            return withTimeoutOrNull(BROWSER_TIMEOUT_MS) { page.await() }
        } finally {
            browserPage = null
            _state.update { it.copy(browserUrl = null) }
        }
    }

    fun cancel() {
        fetchJob?.cancel()
        _state.update { it.copy(loading = false, status = null) }
    }

    fun open(recipe: Recipe) = _state.update { it.copy(recipe = recipe, pages = null, options = it.options.copy(batch = 1.0)) }

    fun close() = _state.update { it.copy(recipe = null, pages = null) }

    fun delete(recipe: Recipe) {
        viewModelScope.launch {
            store.delete(recipe)
            refreshRecents()
        }
    }

    fun updateOptions(options: PrintOptions) {
        if (options == _state.value.options) return
        _state.update { it.copy(options = options, pages = null) }
        prefs.edit().putString(KEY_OPTIONS, json.encodeToString(PrintOptions.serializer(), options.copy(batch = 1.0))).apply()
    }

    fun onLayout(pages: Int) = _state.update { it.copy(pages = pages) }

    private fun refreshRecents() {
        viewModelScope.launch {
            val recents = store.all()
            _state.update { it.copy(recents = recents) }
        }
    }

    private fun loadOptions(): PrintOptions =
        prefs.getString(KEY_OPTIONS, null)
            ?.let { runCatching { json.decodeFromString(PrintOptions.serializer(), it) }.getOrNull() }
            ?: PrintOptions()

    private companion object {
        const val KEY_OPTIONS = "options"

        /** Long enough to tap through a "verify you're human" check. */
        const val BROWSER_TIMEOUT_MS = 90_000L
    }
}
