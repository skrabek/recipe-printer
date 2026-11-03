package com.skrabek.recipeprinter.print

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.print.PrintAttributes
import android.print.PrintManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import com.skrabek.recipeprinter.model.Recipe

/** Receives layout results from fit.js. JavaScript calls arrive on a binder thread. */
class LayoutBridge(private val onLayout: (pages: Int, fit: Double) -> Unit) {
    private val main = Handler(Looper.getMainLooper())

    @JavascriptInterface
    fun onLayout(pages: Int, fit: Double) {
        main.post { onLayout.invoke(pages, fit) }
    }
}

object PrintSupport {
    const val BASE_URL = "file:///android_asset/"

    @Volatile private var cached: PrintAssets? = null

    fun assets(context: Context): PrintAssets = cached ?: synchronized(this) {
        cached ?: PrintAssets(
            css = context.assets.open("print/recipe.css").bufferedReader().use { it.readText() },
            script = context.assets.open("print/fit.js").bufferedReader().use { it.readText() },
        ).also { cached = it }
    }

    /**
     * Hands the laid-out preview page to the Android print framework (any installed print service,
     * or "Save as PDF"). Letter paper is preselected; page margins come from the stylesheet's @page rule.
     */
    fun print(activityContext: Context, webView: WebView, recipe: Recipe, options: PrintOptions) {
        val printManager = activityContext.getSystemService(Context.PRINT_SERVICE) as PrintManager
        val jobName = "${recipe.title} — Recipe Printer"
        val attributes = PrintAttributes.Builder()
            .setMediaSize(PrintAttributes.MediaSize.NA_LETTER)
            .setColorMode(if (options.inkSaver) PrintAttributes.COLOR_MODE_MONOCHROME else PrintAttributes.COLOR_MODE_COLOR)
            .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
            .build()
        printManager.print(jobName, webView.createPrintDocumentAdapter(jobName), attributes)
    }
}
