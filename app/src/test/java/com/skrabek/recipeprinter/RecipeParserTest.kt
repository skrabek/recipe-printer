package com.skrabek.recipeprinter

import com.skrabek.recipeprinter.parse.RecipeParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class RecipeParserTest {

    private fun page(head: String, body: String = "") =
        "<html><head><title>Page</title>$head</head><body>$body</body></html>"

    @Test
    fun `parses Yoast-style @graph with sections, durations and nutrition`() {
        val html = page(
            """
            <meta property="og:site_name" content="Weeknight Kitchen">
            <script type="application/ld+json">
            {"@context":"https://schema.org","@graph":[
              {"@type":"WebSite","name":"Fallback Name"},
              {"@type":["Recipe","NewsArticle"],
               "name":"Lemon &amp; Herb Chicken",
               "description":"Bright, <em>quick</em> roast chicken.",
               "author":[{"@type":"Person","name":"Ana Cook"}],
               "image":["https://example.com/a.jpg","https://example.com/b.jpg"],
               "recipeYield":["4","4 servings"],
               "prepTime":"PT15M","cookTime":"PT1H5M","totalTime":"P0DT1H20M",
               "recipeCategory":["Dinner"],"recipeCuisine":"Mediterranean",
               "recipeIngredient":["2 lemons","1&nbsp;½ tsp salt"],
               "recipeInstructions":[
                 {"@type":"HowToSection","name":"Marinade","itemListElement":[
                   {"@type":"HowToStep","text":"Zest the lemons."},
                   {"@type":"HowToStep","text":"Mix with salt."}]},
                 {"@type":"HowToSection","name":"Roast","itemListElement":[
                   {"@type":"HowToStep","text":"Roast 1 hour."}]}
               ],
               "nutrition":{"@type":"NutritionInformation","calories":"420 kcal","proteinContent":"38 g","fatContent":""}
              }]}
            </script>
            """,
        )
        val r = RecipeParser.parse(html, "https://example.com/chicken")!!
        assertEquals("Lemon & Herb Chicken", r.title)
        assertEquals("Bright, quick roast chicken.", r.description)
        assertEquals("Ana Cook", r.author)
        assertEquals("Weeknight Kitchen", r.siteName)
        assertEquals("https://example.com/a.jpg", r.imageUrl)
        assertEquals("4 servings", r.servings)
        assertEquals("15 min", r.prepTime)
        assertEquals("1 hr 5 min", r.cookTime)
        assertEquals("1 hr 20 min", r.totalTime)
        assertEquals("Dinner", r.category)
        assertEquals("Mediterranean", r.cuisine)
        assertEquals(listOf("2 lemons", "1 ½ tsp salt"), r.ingredientGroups.single().items)
        assertEquals(listOf("Marinade", "Roast"), r.instructionSections.map { it.name })
        assertEquals(listOf("Zest the lemons.", "Mix with salt."), r.instructionSections[0].steps)
        assertEquals(listOf("Calories" to "420 kcal", "Protein" to "38 g"), r.nutrition.map { it.label to it.value })
    }

    @Test
    fun `parses a plain instructions string with numbered lines`() {
        val html = page(
            """<script type="application/ld+json">
            [{"@type":"Recipe","name":"Toast","recipeIngredient":["1 slice bread"],
              "recipeInstructions":"1. Toast the bread.\n2. Butter it."}]
            </script>""",
        )
        val r = RecipeParser.parse(html, "https://example.com/toast")!!
        assertEquals(listOf("Toast the bread.", "Butter it."), r.instructionSections.single().steps)
        assertEquals("example.com", r.siteName)
    }

    @Test
    fun `tolerates raw newlines inside JSON strings`() {
        val html = page(
            "<script type=\"application/ld+json\">{\"@type\":\"Recipe\",\"name\":\"Soup\",\n" +
                "\"description\":\"Line one\nline two\",\"recipeIngredient\":[\"water\"],\"recipeInstructions\":[\"Boil.\"]}</script>",
        )
        val r = RecipeParser.parse(html, "https://example.com/soup")!!
        assertEquals("Line one line two", r.description)
    }

    @Test
    fun `falls back to microdata`() {
        val html = page(
            "",
            """
            <div itemscope itemtype="http://schema.org/Recipe">
              <h1 itemprop="name">Pancakes</h1>
              <meta itemprop="totalTime" content="PT20M">
              <span itemprop="recipeYield">8 pancakes</span>
              <ul><li itemprop="recipeIngredient">1 cup flour</li><li itemprop="recipeIngredient">1 egg</li></ul>
              <ol itemprop="recipeInstructions"><li>Whisk.</li><li>Fry.</li></ol>
            </div>
            """,
        )
        val r = RecipeParser.parse(html, "https://example.com/pancakes")!!
        assertEquals("Pancakes", r.title)
        assertEquals("20 min", r.totalTime)
        assertEquals("8 pancakes", r.servings)
        assertEquals(listOf("1 cup flour", "1 egg"), r.ingredientGroups.single().items)
        assertEquals(listOf("Whisk.", "Fry."), r.instructionSections.single().steps)
    }

    @Test
    fun `borrows WP Recipe Maker ingredient groups and notes`() {
        val html = page(
            """<script type="application/ld+json">{"@type":"Recipe","name":"Tacos",
              "recipeIngredient":["1 lb beef","1 tsp cumin","2 limes"],"recipeInstructions":["Cook."]}</script>""",
            """
            <div class="wprm-recipe-ingredient-group"><h4 class="wprm-recipe-group-name">Filling</h4>
              <ul><li class="wprm-recipe-ingredient">1 lb beef</li><li class="wprm-recipe-ingredient">1 tsp cumin</li></ul></div>
            <div class="wprm-recipe-ingredient-group"><h4 class="wprm-recipe-group-name">To serve</h4>
              <ul><li class="wprm-recipe-ingredient">2 limes</li></ul></div>
            <div class="wprm-recipe-notes"><p>Freezes well.</p><p>Use chuck.</p></div>
            """,
        )
        val r = RecipeParser.parse(html, "https://example.com/tacos")!!
        assertEquals(listOf("Filling", "To serve"), r.ingredientGroups.map { it.name })
        assertEquals(listOf("2 limes"), r.ingredientGroups[1].items)
        assertEquals(listOf("Freezes well.", "Use chuck."), r.notes)
    }

    @Test
    fun `resolves author references and strips note bullets`() {
        val html = page(
            """<script type="application/ld+json">{"@context":"https://schema.org","@graph":[
              {"@type":"Recipe","name":"Rice","author":{"@id":"#/schema/person/1"},
               "recipeIngredient":["1 cup rice"],"recipeInstructions":["Cook."]},
              {"@type":"Person","@id":"#/schema/person/1","name":"Beth M"}]}</script>""",
            """<div class="wprm-recipe-notes"><p>* Rinse first.</p></div>""",
        )
        val r = RecipeParser.parse(html, "https://example.com/rice")!!
        assertEquals("Beth M", r.author)
        assertEquals(listOf("Rinse first."), r.notes)
    }

    @Test
    fun `returns null when the page has no recipe`() {
        val html = page("""<script type="application/ld+json">{"@type":"Article","name":"News"}</script>""")
        assertNull(RecipeParser.parse(html, "https://example.com/news"))
    }
}
