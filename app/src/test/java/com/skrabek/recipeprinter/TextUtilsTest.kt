package com.skrabek.recipeprinter

import com.skrabek.recipeprinter.parse.Durations
import com.skrabek.recipeprinter.parse.IngredientScaler
import com.skrabek.recipeprinter.parse.UrlExtractor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TextUtilsTest {

    @Test
    fun durations() {
        assertEquals("45 min", Durations.humanize("PT45M"))
        assertEquals("1 hr 30 min", Durations.humanize("PT90M"))
        assertEquals("2 hr", Durations.humanize("pt2h"))
        assertEquals("1 day 4 hr", Durations.humanize("P1DT4H"))
        assertNull(Durations.humanize("PT0M"))
        assertNull(Durations.humanize(""))
        assertEquals("about 20 minutes", Durations.humanize("about 20 minutes"))
    }

    @Test
    fun `extracts urls from shared text`() {
        assertEquals("https://x.com/r/1", UrlExtractor.extract("Great soup!\nhttps://x.com/r/1"))
        assertEquals("https://x.com/a?b=1", UrlExtractor.extract("see (https://x.com/a?b=1)."))
        assertEquals("https://www.food.com/recipe/5", UrlExtractor.extract("www.food.com/recipe/5"))
        assertNull(UrlExtractor.extract("chicken soup"))
    }

    @Test
    fun `splits leading quantity`() {
        assertEquals(IngredientScaler.Split("1 ½", "cups flour"), IngredientScaler.split("1 ½ cups flour"))
        assertEquals(IngredientScaler.Split("2-3", "cloves garlic"), IngredientScaler.split("2-3 cloves garlic"))
        assertEquals(IngredientScaler.Split("", "Salt, to taste"), IngredientScaler.split("Salt, to taste"))
        assertEquals(IngredientScaler.Split("2", "tomatoes"), IngredientScaler.split("2 tomatoes"))
    }

    @Test
    fun `scales quantities to kitchen fractions`() {
        assertEquals("3 cups flour", IngredientScaler.scale("1 ½ cups flour", 2.0))
        assertEquals("¾ cup milk", IngredientScaler.scale("1½ cup milk", 0.5))
        assertEquals("1 tsp salt", IngredientScaler.scale("1/3 tsp salt", 3.0))
        assertEquals("4–6 cloves garlic", IngredientScaler.scale("2-3 cloves garlic", 2.0))
        assertEquals("2 (14 oz) can tomatoes", IngredientScaler.scale("1 (14 oz) can tomatoes", 2.0))
        assertEquals("0.75 kg potatoes", IngredientScaler.scale("1.5 kg potatoes", 0.5))
        assertEquals("1,000 g water", IngredientScaler.scale("1,000 g water", 2.0))
        assertEquals("Salt", IngredientScaler.scale("Salt", 2.0))
        assertEquals("2 eggs", IngredientScaler.scale("1 eggs", 2.0))
    }

    @Test
    fun `scales servings`() {
        assertEquals("8 servings", IngredientScaler.scaleServings("4 servings", 2.0))
        assertEquals("Serves 2", IngredientScaler.scaleServings("Serves 4", 0.5))
        assertEquals("1 loaf", IngredientScaler.scaleServings("1 loaf", 1.0))
    }
}
