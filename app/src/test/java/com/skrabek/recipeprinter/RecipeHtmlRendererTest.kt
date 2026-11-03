package com.skrabek.recipeprinter

import com.skrabek.recipeprinter.model.IngredientGroup
import com.skrabek.recipeprinter.model.InstructionSection
import com.skrabek.recipeprinter.model.NutritionFact
import com.skrabek.recipeprinter.model.Recipe
import com.skrabek.recipeprinter.print.PrintAssets
import com.skrabek.recipeprinter.print.PrintOptions
import com.skrabek.recipeprinter.print.RecipeHtmlRenderer
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.LocalDate

class RecipeHtmlRendererTest {
    private val assetsDir = File("src/main/assets")
    private val assets = PrintAssets(
        css = File(assetsDir, "print/recipe.css").readText(),
        script = File(assetsDir, "print/fit.js").readText(),
    )

    @Test
    fun `escapes recipe text and scales quantities`() {
        val html = RecipeHtmlRenderer.render(
            SAMPLE.copy(title = "Fish <script>alert(1)</script> & \"Chips\""),
            PrintOptions(batch = 2.0),
            assets,
            LocalDate.of(2026, 11, 3),
        )
        assertFalse(html.contains("<script>alert"))
        assertTrue(html.contains("Fish &lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Chips&quot;"))
        assertTrue(html.contains("<span class=\"qty\">3</span> cups bread flour"))
        assertTrue(html.contains("2× batch"))
        assertTrue(html.contains("8 servings (2×)"))
    }

    @Test
    fun `binder margin widens the left page margin`() {
        val date = LocalDate.of(2026, 11, 3)
        val binder = RecipeHtmlRenderer.render(SAMPLE, PrintOptions(binderMargin = true), assets, date)
        assertTrue(binder.contains("@page { margin: 0.5in 0.5in 0.65in 1in;"))
        assertTrue(binder.contains("--margin-left: 1in"))
        assertTrue(binder.contains("class=\"punch-hole\""))
        val plain = RecipeHtmlRenderer.render(SAMPLE, PrintOptions(binderMargin = false), assets, date)
        assertTrue(plain.contains("@page { margin: 0.5in 0.55in 0.65in 0.55in;"))
        assertFalse(plain.contains("class=\"punch-hole\""))
    }

    /** Writes preview pages to build/print-preview for checking the layout in a desktop Chromium. */
    @Test
    fun `writes print previews`() {
        val out = File("build/print-preview").apply { mkdirs() }
        val base = assetsDir.absoluteFile.toURI().toString()
        val date = LocalDate.of(2026, 11, 3)
        File(out, "metric-2x.html").writeText(
            RecipeHtmlRenderer.render(SAMPLE, PrintOptions(batch = 2.0, units = com.skrabek.recipeprinter.parse.UnitSystem.Metric), assets, date, base),
        )
        File(out, "one-page.html").writeText(RecipeHtmlRenderer.render(SAMPLE, PrintOptions(showNutrition = true), assets, date, base))
        File(out, "ink-saver-large.html").writeText(
            RecipeHtmlRenderer.render(SAMPLE, PrintOptions(inkSaver = true, textSize = com.skrabek.recipeprinter.print.TextSize.Large, checkboxes = false), assets, date, base),
        )
        val long = SAMPLE.copy(
            title = "Slow-Braised Short Ribs with Red Wine, Charred Shallots and Soft Polenta",
            ingredientGroups = SAMPLE.ingredientGroups + IngredientGroup("For the polenta", List(14) { "${it + 1} tbsp something reasonably long for testing wrap" }),
            instructionSections = SAMPLE.instructionSections + InstructionSection("Braise", List(10) { SAMPLE.instructionSections[0].steps[it % 3] }),
            imageUrl = null,
        )
        File(out, "multi-page.html").writeText(RecipeHtmlRenderer.render(long, PrintOptions(), assets, date, base))
    }

    companion object {
        private const val PHOTO =
            "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 4 3'>" +
                "<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='%23d6a77a'/>" +
                "<stop offset='1' stop-color='%236b3a1e'/></linearGradient></defs><rect width='4' height='3' fill='url(%23g)'/></svg>"

        val SAMPLE = Recipe(
            title = "Weeknight Focaccia",
            sourceUrl = "https://www.example.com/recipes/weeknight-focaccia/",
            siteName = "Example Kitchen",
            description = "A same-day focaccia with a crackly, olive-oil-fried base and an airy crumb. No mixer, no overnight rest.",
            author = "Sam Baker",
            imageUrl = PHOTO,
            servings = "4 servings",
            prepTime = "20 min",
            cookTime = "25 min",
            totalTime = "2 hr 45 min",
            category = "Bread",
            cuisine = "Italian",
            ingredientGroups = listOf(
                IngredientGroup("Dough", listOf("1 ½ cups bread flour", "1 cup all-purpose flour", "2 tsp kosher salt", "1 packet (2 ¼ tsp) instant yeast", "1 ¼ cups warm water", "2 tbsp olive oil")),
                IngredientGroup("Topping", listOf("¼ cup olive oil, divided", "Flaky sea salt", "2 sprigs rosemary, leaves picked", "½ cup cherry tomatoes, halved")),
            ),
            instructionSections = listOf(
                InstructionSection(
                    steps = listOf(
                        "Whisk the flours, salt and yeast in a large bowl. Add the warm water and 2 tbsp oil and stir with a spatula until no dry flour remains; the dough will be shaggy and sticky.",
                        "Cover and rest 30 minutes. With wet hands, stretch and fold the dough over itself four times, turning the bowl between folds. Repeat twice more at 30-minute intervals.",
                        "Pour half the topping oil into a 9×13-inch pan. Tip in the dough, turn to coat, and stretch gently toward the corners. Let rise until puffy and doubled, about 1 hour.",
                        "Heat the oven to 450°F with a rack in the lower third. Drizzle the remaining oil over the dough and dimple deeply with oiled fingertips, all the way to the pan.",
                        "Scatter with rosemary, tomatoes and flaky salt. Bake until deep golden on top and crisp underneath, 22 to 25 minutes. Cool 5 minutes in the pan, then slide onto a rack.",
                    ),
                ),
            ),
            notes = listOf(
                "Make ahead: after step 2 the dough can rest covered in the fridge for up to 24 hours. Let it warm for an hour before pressing into the pan.",
                "A dark metal pan gives the crispest base. In glass, add 5 minutes to the bake.",
            ),
            nutrition = listOf(NutritionFact("Calories", "410"), NutritionFact("Carbs", "52 g"), NutritionFact("Protein", "9 g"), NutritionFact("Fat", "18 g")),
        )
    }
}
