package com.skrabek.recipeprinter

import com.skrabek.recipeprinter.parse.UnitConverter
import com.skrabek.recipeprinter.parse.UnitSystem
import org.junit.Assert.assertEquals
import org.junit.Test

class UnitConverterTest {
    private fun metric(line: String, factor: Double = 1.0) = UnitConverter.ingredient(line, factor, UnitSystem.Metric)
    private fun us(line: String, factor: Double = 1.0) = UnitConverter.ingredient(line, factor, UnitSystem.US)
    private fun asWritten(line: String, factor: Double) = UnitConverter.ingredient(line, factor, UnitSystem.AsWritten)

    @Test
    fun `converts US ingredients to metric`() {
        assertEquals("240 ml whole milk", metric("1 cup whole milk"))
        assertEquals("360 ml water", metric("1 ½ cups water"))
        assertEquals("450 g ground beef", metric("1 lb ground beef"))
        assertEquals("1.35 kg pork shoulder", metric("3 lbs pork shoulder"))
        assertEquals("480–720 ml stock", metric("2-3 cups stock"))
        assertEquals("2 tsp salt", metric("2 tsp salt")) // spoons are metric-friendly
        assertEquals("1 (400 g) can tomatoes", metric("1 (14 oz) can tomatoes"))
        assertEquals("2 large eggs", metric("2 large eggs"))
    }

    @Test
    fun `weighs common dry ingredients in metric`() {
        assertEquals("180 g all-purpose flour", metric("1 ½ cups all-purpose flour"))
        assertEquals("100 g granulated sugar", metric("½ cup granulated sugar"))
        assertEquals("230 g unsalted butter, softened", metric("1 cup unsalted butter, softened"))
        assertEquals("240 ml buttermilk", metric("1 cup buttermilk"))
        assertEquals("240 ml sugar snap peas", metric("1 cup sugar snap peas"))
        assertEquals("2 tbsp flour", metric("2 tbsp flour"))
        assertEquals("360 g bread flour", metric("1 ½ cups bread flour", 2.0))
    }

    @Test
    fun `converts metric ingredients to US`() {
        assertEquals("1 cup milk", us("250 ml milk"))
        assertEquals("2 tbsp oil", us("30 ml oil"))
        assertEquals("1 tsp vanilla", us("5ml vanilla"))
        assertEquals("1 lb chicken thighs", us("450 g chicken thighs"))
        assertEquals("3½ oz chocolate", us("100g chocolate"))
        assertEquals("2¼ lb potatoes", us("1 kg potatoes"))
        assertEquals("4¼ cups water", us("1 litre water"))
    }

    @Test
    fun `keeps the stated equivalent that matches the chosen system`() {
        assertEquals("360 g bread flour", metric("3 cups (360g) bread flour"))
        assertEquals("3 cups bread flour", us("3 cups (360g) bread flour"))
        assertEquals("240 ml buttermilk", metric("1 cup / 240 ml buttermilk"))
    }

    @Test
    fun `batch scaling applies to the leading amount and its equivalent only`() {
        assertEquals("6 cups (720 g) flour", asWritten("3 cups (360g) flour", 2.0))
        assertEquals("2 (14 oz) can tomatoes", asWritten("1 (14 oz) can tomatoes", 2.0))
        assertEquals("480 ml milk", metric("1 cup milk", 2.0))
        assertEquals("¾ cup sugar", asWritten("1 ½ cups sugar", 0.5))
        assertEquals("1 lb beef", us("225 g beef", 2.0))
    }

    @Test
    fun `converts oven temperatures in text`() {
        assertEquals("Heat the oven to 180°C.", UnitConverter.text("Heat the oven to 350°F.", UnitSystem.Metric))
        assertEquals("Bake at 400°F for 20 min.", UnitConverter.text("Bake at 200°C for 20 min.", UnitSystem.US))
        assertEquals("Heat to 220°C and roast.", UnitConverter.text("Heat to 425°F (220°C) and roast.", UnitSystem.Metric))
        assertEquals("Heat to 425°F and roast.", UnitConverter.text("Heat to 425°F (220°C) and roast.", UnitSystem.US))
        assertEquals("Heat to 190°C.", UnitConverter.text("Heat to 375 degrees F.", UnitSystem.Metric))
        assertEquals("Add 240 ml water.", UnitConverter.text("Add 1 cup water.", UnitSystem.Metric))
        assertEquals("Use a 9x13-inch pan.", UnitConverter.text("Use a 9x13-inch pan.", UnitSystem.Metric))
    }
}
