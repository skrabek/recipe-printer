package com.skrabek.recipeprinter

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.skrabek.recipeprinter.ui.BrowserLoader
import com.skrabek.recipeprinter.ui.HomeScreen
import com.skrabek.recipeprinter.ui.RecipeScreen
import com.skrabek.recipeprinter.ui.RecipeViewModel
import com.skrabek.recipeprinter.ui.theme.RecipePrinterTheme

class MainActivity : ComponentActivity() {
    private val viewModel: RecipeViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null) handleShare(intent)

        setContent {
            RecipePrinterTheme {
                val state by viewModel.state.collectAsStateWithLifecycle()
                val recipe = state.recipe
                if (recipe == null) {
                    HomeScreen(state, viewModel)
                } else {
                    BackHandler { viewModel.close() }
                    RecipeScreen(recipe, state, viewModel)
                }
                state.browserUrl?.let { url ->
                    BrowserLoader(url, onHtml = viewModel::onBrowserPage, onCancel = viewModel::cancel)
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleShare(intent)
    }

    /** A page shared from a browser arrives as ACTION_SEND text: fetch it straight away. */
    private fun handleShare(intent: Intent?) {
        if (intent?.action != Intent.ACTION_SEND) return
        val text = intent.getStringExtra(Intent.EXTRA_TEXT) ?: return
        viewModel.close()
        viewModel.submit(text)
    }
}
