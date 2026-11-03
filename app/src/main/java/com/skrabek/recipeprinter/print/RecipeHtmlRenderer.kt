package com.skrabek.recipeprinter.print

import com.skrabek.recipeprinter.model.Recipe
import com.skrabek.recipeprinter.parse.IngredientScaler
import com.skrabek.recipeprinter.parse.UnitConverter
import com.skrabek.recipeprinter.parse.UnitSystem
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

/** The stylesheet and layout script from assets/print, injected inline. */
data class PrintAssets(val css: String, val script: String)

/**
 * Renders a [Recipe] as a single self-contained HTML document styled by assets/print/recipe.css.
 * All recipe text is escaped; the only script on the page is our own fit.js.
 */
object RecipeHtmlRenderer {

    fun render(
        recipe: Recipe,
        options: PrintOptions,
        assets: PrintAssets,
        printedOn: LocalDate = LocalDate.now(),
        baseHref: String? = null,
    ): String {
        val batch = options.batch
        val bodyClasses = listOfNotNull(
            "ink-saver".takeIf { options.inkSaver },
            "no-checkboxes".takeIf { !options.checkboxes },
        ).joinToString(" ")
        val photo = recipe.imageUrl?.takeIf { options.showPhoto && (it.startsWith("http") || it.startsWith("data:image/")) }

        return buildString {
            val margins = if (options.binderMargin) BINDER_MARGINS else STANDARD_MARGINS
            // Size and margin tokens live on <html> because the type and geometry tokens are computed on :root.
            append("<!doctype html><html lang=\"en\" style=\"--size: ").append(options.textSize.factor)
                .append("; --margin-left: ").append(margins.left).append("; --margin-right: ").append(margins.right).append("\">")
            append("<head><meta charset=\"utf-8\">")
            append("<meta name=\"viewport\" content=\"width=864\">")
            baseHref?.let { append("<base href=\"").append(esc(it)).append("\">") }
            append("<title>").append(esc(recipe.title)).append("</title>")
            append("<style>").append(assets.css).append(pageRule(recipe, margins)).append("</style>")
            append("</head><body class=\"").append(bodyClasses).append("\">")
            append("<main class=\"sheet\"><div class=\"sheet-inner\">")
            if (options.binderMargin) {
                // Standard 3-hole punch positions (1.25in, 5.5in, 9.75in from the top edge), relative to the live area.
                listOf("0.75in", "5in", "9.25in").forEach {
                    append("<div class=\"punch-hole\" style=\"top: ").append(it).append("\"></div>")
                }
            }

            // Masthead
            append("<header class=\"masthead").append(if (photo != null) " has-photo" else "").append("\"><div>")
            val kicker = listOfNotNull(recipe.category, recipe.cuisine).distinct().joinToString(" · ")
            if (kicker.isNotEmpty()) append("<p class=\"kicker\">").append(esc(kicker)).append("</p>")
            val titleClass = when {
                recipe.title.length > 60 -> "title xlong"
                recipe.title.length > 34 -> "title long"
                else -> "title"
            }
            append("<h1 class=\"").append(titleClass).append("\">").append(esc(recipe.title)).append("</h1>")
            recipe.description?.let { append("<p class=\"dek\">").append(esc(it)).append("</p>") }
            byline(recipe)?.let { append("<p class=\"byline\">").append(esc(it)).append("</p>") }
            append("</div>")
            photo?.let { append("<figure class=\"photo\"><img src=\"").append(esc(it)).append("\" alt=\"\"></figure>") }
            append("</header>")

            // Facts
            val facts = buildList {
                recipe.prepTime?.let { add("Prep" to it) }
                recipe.cookTime?.let { add("Cook" to it) }
                recipe.totalTime?.let { add("Total" to it) }
                recipe.servings?.let { s ->
                    val scaled = IngredientScaler.scaleServings(s, batch)
                    val label = if (s.all(Char::isDigit) || s.contains("serv", ignoreCase = true)) "Serves" else "Makes"
                    add(label to if (batch != 1.0) "$scaled (${batchLabel(batch)})" else scaled)
                }
            }
            if (facts.isNotEmpty()) {
                append("<dl class=\"facts\">")
                facts.forEach { (label, value) ->
                    append("<div class=\"fact\"><dt>").append(label).append("</dt><dd>").append(esc(value)).append("</dd></div>")
                }
                append("</dl>")
            }

            // Ingredients + method
            val stacked = recipe.ingredientCount >= 20 ||
                recipe.ingredientGroups.flatMap { it.items }.let { items -> items.isNotEmpty() && items.sumOf { it.length } / items.size > 58 }
            append("<div class=\"body").append(if (stacked) " stacked" else "").append("\">")
            if (recipe.ingredientGroups.isNotEmpty()) {
                append("<section class=\"ingredients\"><h2 class=\"section-label\">Ingredients")
                val asides = listOfNotNull(
                    "${batchLabel(batch)} batch".takeIf { batch != 1.0 },
                    options.units.label.takeIf { options.units != UnitSystem.AsWritten },
                )
                if (asides.isNotEmpty()) append("<span class=\"aside\">").append(asides.joinToString(" · ")).append("</span>")
                append("</h2><div class=\"ingredient-list\">")
                recipe.ingredientGroups.forEach { group ->
                    group.name?.let { append("<h3 class=\"group-label\">").append(esc(it)).append("</h3>") }
                    append("<ul>")
                    group.items.forEach { line ->
                        val split = IngredientScaler.split(UnitConverter.ingredient(line, batch, options.units))
                        append("<li><span class=\"box\"></span>")
                        if (split.quantity.isNotEmpty()) {
                            append("<span class=\"qty\">").append(esc(split.quantity)).append("</span> ")
                        }
                        append(esc(split.rest)).append("</li>")
                    }
                    append("</ul>")
                }
                append("</div></section>")
            }
            if (recipe.instructionSections.isNotEmpty()) {
                append("<section class=\"method\"><h2 class=\"section-label\">Method</h2><div class=\"method-steps\">")
                recipe.instructionSections.forEach { section ->
                    section.name?.let { append("<h3 class=\"group-label\">").append(esc(it)).append("</h3>") }
                    append("<ol>")
                    section.steps.forEach { append("<li>").append(esc(UnitConverter.text(it, options.units))).append("</li>") }
                    append("</ol>")
                }
                append("</div></section>")
            }
            append("</div>")

            // Notes
            if (options.showNotes && recipe.notes.isNotEmpty()) {
                val long = recipe.notes.sumOf { it.length } > 160
                append("<section class=\"notes").append(if (long) " long" else "").append("\">")
                append("<h2 class=\"section-label\">Notes</h2><div class=\"notes-body\">")
                recipe.notes.forEach { append("<p>").append(esc(UnitConverter.text(it, options.units))).append("</p>") }
                append("</div></section>")
            }

            // Nutrition
            if (options.showNutrition && recipe.nutrition.isNotEmpty()) {
                append("<section class=\"nutrition\"><span><b>Per serving</b></span>")
                recipe.nutrition.forEach { append("<span>").append(esc(it.label)).append(" ").append(esc(it.value)).append("</span>") }
                append("</section>")
            }

            // Colophon
            append("<footer class=\"colophon\"><span class=\"source\">").append(esc(displayUrl(recipe.sourceUrl))).append("</span>")
            append("<span class=\"printed\">Printed ").append(esc(formatDate(printedOn))).append("</span></footer>")

            append("</div></main>")
            append("<script>window.__fit = {enabled: ").append(options.fitToOnePage).append("};</script>")
            append("<script>").append(assets.script).append("</script>")
            append("</body></html>")
        }
    }

    private data class SideMargins(val left: String, val right: String)

    private val STANDARD_MARGINS = SideMargins("0.55in", "0.55in")

    /** 1in clears 3-hole punches (5/16in holes centered 0.5in from the edge) with room to spare. */
    private val BINDER_MARGINS = SideMargins("1in", "0.5in")

    /** Page margins plus a running footer in the margin: recipe title left, page count right. */
    private fun pageRule(recipe: Recipe, margins: SideMargins): String {
        val label = cssString(listOfNotNull(recipe.title, recipe.siteName).joinToString("  ·  "))
        val box = "font-family: Inter, Roboto, sans-serif; font-size: 6.75pt; color: #78716c; letter-spacing: 0.02em;"
        return "\n@page { margin: 0.5in ${margins.right} 0.65in ${margins.left}; " +
            "@bottom-left { content: $label; $box } " +
            "@bottom-right { content: counter(page) \" / \" counter(pages); $box } }\n"
    }

    private fun byline(recipe: Recipe): String? {
        val parts = listOfNotNull(
            recipe.author?.let { "By $it" },
            recipe.siteName?.takeIf { site -> recipe.author == null || !recipe.author.equals(site, ignoreCase = true) },
        )
        return parts.joinToString("  ·  ").ifEmpty { null }
    }

    private fun batchLabel(batch: Double): String = when (batch) {
        0.5 -> "½×"
        else -> if (batch == Math.floor(batch)) "${batch.toInt()}×" else "$batch×"
    }

    private fun displayUrl(url: String): String =
        url.removePrefix("https://").removePrefix("http://").removePrefix("www.").substringBefore('#').trimEnd('/')

    private fun formatDate(date: LocalDate): String =
        date.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(Locale.getDefault()))

    private fun cssString(text: String): String =
        "\"" + text.replace("\\", "\\\\").replace("\"", "\\\"").replace("<", "\\3C ").replace(Regex("[\\r\\n]+"), " ") + "\""

    private fun esc(text: String): String = buildString(text.length) {
        for (c in text) when (c) {
            '&' -> append("&amp;")
            '<' -> append("&lt;")
            '>' -> append("&gt;")
            '"' -> append("&quot;")
            '\'' -> append("&#39;")
            else -> append(c)
        }
    }
}
