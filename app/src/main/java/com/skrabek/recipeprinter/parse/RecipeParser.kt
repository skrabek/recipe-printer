package com.skrabek.recipeprinter.parse

import com.skrabek.recipeprinter.model.IngredientGroup
import com.skrabek.recipeprinter.model.InstructionSection
import com.skrabek.recipeprinter.model.NutritionFact
import com.skrabek.recipeprinter.model.Recipe
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.jsoup.Jsoup
import org.jsoup.nodes.Document
import org.jsoup.nodes.Element

/**
 * Extracts a [Recipe] from a web page.
 *
 * Nearly every recipe site publishes schema.org/Recipe structured data for search engines, so that
 * is the primary source (JSON-LD first, then microdata). Popular WordPress recipe plugins are
 * consulted afterwards to recover ingredient group headings and notes, which schema.org omits.
 */
object RecipeParser {
    private val json = Json { isLenient = true; ignoreUnknownKeys = true }

    fun parse(html: String, url: String): Recipe? = parse(Jsoup.parse(html, url), url)

    fun parse(doc: Document, url: String): Recipe? {
        val recipe = fromJsonLd(doc, url) ?: fromMicrodata(doc, url) ?: return null
        if (recipe.ingredientGroups.isEmpty() && recipe.instructionSections.isEmpty()) return null
        return enrichFromPlugins(recipe, doc)
    }

    // ---------------------------------------------------------------- JSON-LD

    private fun fromJsonLd(doc: Document, url: String): Recipe? {
        for (script in doc.select("script[type*=ld+json]")) {
            val raw = script.data().trim().ifEmpty { script.html().trim() }
            val root = parseJson(raw) ?: continue
            val node = findRecipe(root, depth = 0) ?: continue
            return recipeFromNode(node, root, doc, url)
        }
        return null
    }

    private fun parseJson(raw: String): JsonElement? =
        runCatching { json.parseToJsonElement(raw) }.getOrNull()
            // Some sites emit raw newlines/tabs inside strings, which strict JSON forbids.
            ?: runCatching { json.parseToJsonElement(raw.replace(Regex("[\\u0000-\\u001F]"), " ")) }.getOrNull()

    private fun findRecipe(element: JsonElement, depth: Int): JsonObject? {
        if (depth > 8) return null
        return when (element) {
            is JsonArray -> element.firstNotNullOfOrNull { findRecipe(it, depth + 1) }
            is JsonObject -> when {
                isRecipeType(element["@type"]) -> element
                else -> sequenceOf("@graph", "mainEntity", "mainEntityOfPage", "itemListElement", "item")
                    .mapNotNull { element[it] }
                    .firstNotNullOfOrNull { findRecipe(it, depth + 1) }
            }
            else -> null
        }
    }

    private fun isRecipeType(type: JsonElement?): Boolean = strings(type).any {
        it.substringAfterLast('/').substringAfterLast(':').equals("Recipe", ignoreCase = true)
    }

    private fun recipeFromNode(node: JsonObject, root: JsonElement, doc: Document, url: String): Recipe {
        val refs = indexById(root)
        val ingredients = strings(node["recipeIngredient"] ?: node["ingredients"])
            .map(::clean).filter { it.isNotEmpty() }
        return Recipe(
            title = clean(text(node["name"]) ?: text(node["headline"]) ?: doc.title()),
            sourceUrl = url,
            siteName = siteName(doc, node, root),
            description = text(node["description"])?.let(::clean)?.takeIf { it.isNotEmpty() },
            author = names(node["author"], refs),
            imageUrl = image(node["image"])?.let { doc.absUrlOf(it) } ?: metaImage(doc),
            servings = servings(node["recipeYield"]),
            prepTime = Durations.humanize(text(node["prepTime"])),
            cookTime = Durations.humanize(text(node["cookTime"])),
            totalTime = Durations.humanize(text(node["totalTime"])),
            category = strings(node["recipeCategory"]).map(::clean).distinct().take(2).joinToString(", ").ifEmpty { null },
            cuisine = strings(node["recipeCuisine"]).map(::clean).distinct().take(2).joinToString(", ").ifEmpty { null },
            ingredientGroups = if (ingredients.isEmpty()) emptyList() else listOf(IngredientGroup(items = ingredients)),
            instructionSections = instructions(node["recipeInstructions"]),
            nutrition = nutrition(node["nutrition"]),
        )
    }

    private fun instructions(element: JsonElement?): List<InstructionSection> {
        val sections = mutableListOf<InstructionSection>()
        val loose = mutableListOf<String>()

        fun flushLoose() {
            if (loose.isNotEmpty()) {
                sections += InstructionSection(steps = loose.toList())
                loose.clear()
            }
        }

        fun stepsOf(e: JsonElement?): List<String> = when (e) {
            null, JsonNull -> emptyList()
            is JsonPrimitive -> splitInstructionText(e.content)
            is JsonArray -> e.flatMap { stepsOf(it) }
            is JsonObject -> when {
                e["itemListElement"] != null -> stepsOf(e["itemListElement"])
                else -> listOfNotNull(
                    (text(e["text"]) ?: text(e["name"]) ?: text(e["description"]))?.let(::clean)?.takeIf { it.isNotEmpty() },
                )
            }
        }

        fun visit(e: JsonElement?) {
            when (e) {
                null, JsonNull -> Unit
                is JsonPrimitive -> loose += splitInstructionText(e.content)
                is JsonArray -> e.forEach { visit(it) }
                is JsonObject -> {
                    val isSection = strings(e["@type"]).any { it.endsWith("HowToSection") }
                    if (isSection) {
                        flushLoose()
                        val steps = stepsOf(e["itemListElement"])
                        if (steps.isNotEmpty()) {
                            sections += InstructionSection(text(e["name"])?.let(::clean)?.ifEmpty { null }, steps)
                        }
                    } else {
                        loose += stepsOf(e)
                    }
                }
            }
        }

        visit(element)
        flushLoose()
        return sections
    }

    /** A single instructions string may be HTML, or plain text with one step per line. */
    private fun splitInstructionText(raw: String): List<String> {
        if (raw.contains('<')) {
            val fragment = Jsoup.parseBodyFragment(raw)
            val blocks = fragment.select("li, p").map { clean(it.text()) }.filter { it.isNotEmpty() }
            if (blocks.isNotEmpty()) return blocks
        }
        return raw.split(Regex("""\r?\n+""")).map(::clean).filter { it.isNotEmpty() }
            .map { it.replace(Regex("""^(?:step\s*)?\d+[.):]\s+""", RegexOption.IGNORE_CASE), "") }
    }

    private fun nutrition(element: JsonElement?): List<NutritionFact> {
        val obj = element as? JsonObject ?: return emptyList()
        return NUTRITION_LABELS.mapNotNull { (key, label) ->
            text(obj[key])?.let(::clean)?.takeIf { it.isNotEmpty() && it.any(Char::isDigit) }?.let { NutritionFact(label, it) }
        }
    }

    private val NUTRITION_LABELS = listOf(
        "calories" to "Calories",
        "fatContent" to "Fat",
        "saturatedFatContent" to "Sat. fat",
        "carbohydrateContent" to "Carbs",
        "fiberContent" to "Fiber",
        "sugarContent" to "Sugar",
        "proteinContent" to "Protein",
        "sodiumContent" to "Sodium",
    )

    private fun servings(element: JsonElement?): String? {
        val options = strings(element).map(::clean).filter { it.isNotEmpty() }
        // Sites often publish ["4", "4 servings"]; prefer the descriptive form.
        return options.firstOrNull { it.any(Char::isLetter) } ?: options.firstOrNull()
    }

    private fun image(element: JsonElement?): String? = when (element) {
        is JsonPrimitive -> element.content.takeIf { it.isNotBlank() }
        is JsonArray -> element.firstNotNullOfOrNull { image(it) }
        is JsonObject -> text(element["url"]) ?: text(element["contentUrl"]) ?: text(element["@id"])?.takeIf { it.startsWith("http") }
        else -> null
    }

    private fun names(element: JsonElement?, refs: Map<String, JsonObject> = emptyMap()): String? {
        val list = when (element) {
            is JsonArray -> element.mapNotNull { names(it, refs) }
            // Yoast and others publish {"@id": "#/schema/person/…"} and define the person elsewhere in @graph.
            is JsonObject -> listOfNotNull(text(element["name"]) ?: text(element["@id"])?.let { refs[it] }?.let { text(it["name"]) })
            is JsonPrimitive -> listOf(element.content)
            else -> emptyList()
        }
        return list.map(::clean).filter { it.isNotEmpty() && !it.startsWith("http") }.distinct()
            .joinToString(", ").ifEmpty { null }
    }

    private fun indexById(root: JsonElement): Map<String, JsonObject> {
        val index = mutableMapOf<String, JsonObject>()
        fun walk(e: JsonElement, depth: Int) {
            if (depth > 6) return
            when (e) {
                is JsonArray -> e.forEach { walk(it, depth + 1) }
                is JsonObject -> {
                    val id = (e["@id"] as? JsonPrimitive)?.content
                    if (id != null && e.size > 1) index.putIfAbsent(id, e)
                    e.values.forEach { walk(it, depth + 1) }
                }
                else -> Unit
            }
        }
        walk(root, 0)
        return index
    }

    private fun siteName(doc: Document, node: JsonObject, root: JsonElement): String? =
        doc.selectFirst("meta[property=og:site_name]")?.attr("content")?.let(::clean)?.ifEmpty { null }
            ?: names((node["publisher"] as? JsonObject)?.get("name"))
            ?: findWebsiteName(root)
            ?: runCatching { java.net.URI(doc.location()).host?.removePrefix("www.") }.getOrNull()

    private fun findWebsiteName(root: JsonElement): String? {
        val graph = ((root as? JsonObject)?.get("@graph") as? JsonArray) ?: return null
        return graph.filterIsInstance<JsonObject>()
            .firstOrNull { o -> strings(o["@type"]).any { it == "WebSite" || it == "Organization" } }
            ?.let { text(it["name"]) }?.let(::clean)
    }

    // -------------------------------------------------------------- Microdata

    private fun fromMicrodata(doc: Document, url: String): Recipe? {
        val scope = doc.selectFirst("[itemtype~=(?i)schema.org/Recipe]") ?: return null
        fun prop(name: String): Element? = scope.selectFirst("[itemprop=$name]")
        fun propValue(name: String): String? = prop(name)?.let { el ->
            el.attr("content").ifEmpty { el.attr("datetime") }.ifEmpty { el.text() }
        }?.let(::clean)?.ifEmpty { null }

        val ingredients = scope.select("[itemprop=recipeIngredient], [itemprop=ingredients]")
            .map { clean(it.text()) }.filter { it.isNotEmpty() }
        val instructionEls = scope.select("[itemprop=recipeInstructions]")
        val steps = instructionEls.flatMap { el ->
            val items = el.select("li, [itemprop=text], p")
            if (items.isNotEmpty()) items.map { clean(it.text()) } else splitInstructionText(el.wholeText())
        }.filter { it.isNotEmpty() }.distinct()

        return Recipe(
            title = propValue("name") ?: clean(doc.title()),
            sourceUrl = url,
            siteName = doc.selectFirst("meta[property=og:site_name]")?.attr("content")?.ifEmpty { null },
            description = propValue("description"),
            author = prop("author")?.let { a -> a.selectFirst("[itemprop=name]")?.text() ?: a.text() }?.let(::clean)?.ifEmpty { null },
            imageUrl = prop("image")?.let { it.absUrl("src").ifEmpty { it.absUrl("content") }.ifEmpty { it.attr("content") } }?.ifEmpty { null }
                ?: metaImage(doc),
            servings = propValue("recipeYield"),
            prepTime = Durations.humanize(propValue("prepTime")),
            cookTime = Durations.humanize(propValue("cookTime")),
            totalTime = Durations.humanize(propValue("totalTime")),
            category = propValue("recipeCategory"),
            cuisine = propValue("recipeCuisine"),
            ingredientGroups = if (ingredients.isEmpty()) emptyList() else listOf(IngredientGroup(items = ingredients)),
            instructionSections = if (steps.isEmpty()) emptyList() else listOf(InstructionSection(steps = steps)),
        )
    }

    // ------------------------------------------------------ Plugin enrichment

    /**
     * WP Recipe Maker and Tasty Recipes render ingredient group headings ("For the sauce") and recipe
     * notes in their HTML but not in schema.org data. Use them when they line up with the structured data.
     */
    private fun enrichFromPlugins(recipe: Recipe, doc: Document): Recipe {
        var result = recipe
        val flat = recipe.ingredientGroups.flatMap { it.items }

        val wprmGroups = doc.select(".wprm-recipe-ingredient-group").mapNotNull { group ->
            val items = group.select(".wprm-recipe-ingredient").map { clean(it.text()) }.filter { it.isNotEmpty() }
            if (items.isEmpty()) null
            else IngredientGroup(group.selectFirst(".wprm-recipe-group-name")?.text()?.let(::clean)?.ifEmpty { null }, items)
        }
        val tastyGroups = doc.select(".tasty-recipes-ingredients-body h4, .tasty-recipes-ingredients h4").mapNotNull { heading ->
            val list = heading.nextElementSiblings().firstOrNull { it.tagName() == "ul" || it.tagName() == "ol" }
            val items = list?.select("li")?.map { clean(it.text()) }?.filter { it.isNotEmpty() }.orEmpty()
            if (items.isEmpty()) null else IngredientGroup(clean(heading.text()).ifEmpty { null }, items)
        }
        val groups = listOf(wprmGroups, tastyGroups).firstOrNull { candidate ->
            candidate.size > 1 && candidate.any { it.name != null } &&
                candidate.sumOf { it.items.size } == flat.size
        }
        if (groups != null) {
            // Keep the schema.org text (usually cleaner) but borrow the plugin's grouping.
            var index = 0
            result = result.copy(ingredientGroups = groups.map { g ->
                IngredientGroup(g.name, g.items.map { flat[index++] })
            })
        }

        if (result.notes.isEmpty()) {
            val notesEl = doc.selectFirst(".wprm-recipe-notes, .tasty-recipes-notes-body, .tasty-recipes-notes, .recipe-notes")
            val notes = notesEl?.let { el ->
                val blocks = el.select("li, p").map { clean(it.text()) }.filter { it.isNotEmpty() }
                blocks.ifEmpty { listOf(clean(el.text())).filter { it.isNotEmpty() } }
            }.orEmpty()
                .map { it.replace(Regex("""^[*•·\-–]\s*"""), "") }
                .filterNot { it.isEmpty() || it.equals("notes", ignoreCase = true) }
                .distinct()
            if (notes.isNotEmpty()) result = result.copy(notes = notes)
        }
        return result
    }

    // ---------------------------------------------------------------- helpers

    private fun metaImage(doc: Document): String? =
        doc.selectFirst("meta[property=og:image], meta[name=twitter:image]")?.attr("abs:content")?.ifEmpty { null }

    private fun Document.absUrlOf(url: String): String =
        if (url.startsWith("//")) "https:$url"
        else runCatching { java.net.URI(location()).resolve(url).toString() }.getOrDefault(url)

    private fun text(element: JsonElement?): String? = when (element) {
        is JsonPrimitive -> element.content.takeIf { element !is JsonNull && it.isNotBlank() }
        is JsonArray -> element.firstNotNullOfOrNull { text(it) }
        is JsonObject -> text(element["name"]) ?: text(element["text"]) ?: text(element["@value"])
        else -> null
    }

    private fun strings(element: JsonElement?): List<String> = when (element) {
        is JsonPrimitive -> if (element is JsonNull) emptyList()
            else element.content.takeIf { it.isNotBlank() }?.let { listOf(it) }.orEmpty()
        is JsonArray -> element.flatMap { strings(it) }
        is JsonObject -> listOfNotNull(text(element))
        else -> emptyList()
    }

    /** Decodes entities, strips stray tags, and normalizes whitespace. */
    internal fun clean(raw: String): String {
        val decoded = if (raw.contains('&') || raw.contains('<')) Jsoup.parseBodyFragment(raw).text() else raw
        return decoded.replace(Regex("""[\s\p{Z}]+"""), " ").trim()
    }
}
