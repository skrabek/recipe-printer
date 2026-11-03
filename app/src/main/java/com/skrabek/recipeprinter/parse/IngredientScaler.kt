package com.skrabek.recipeprinter.parse

import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.roundToInt

/**
 * Finds and rescales the leading quantity of an ingredient line ("1 ½ cups flour", "2-3 cloves").
 * Only the leading amount is touched, so package sizes like "1 (14 oz) can" keep their 14 oz.
 */
object IngredientScaler {
    private const val VULGAR = "½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞"
    internal const val NUMBER =
        // A comma only counts as a decimal mark for 1–2 digits, so "1,000 g" is left alone.
        """(?:\d+\s+\d+\s*/\s*\d+|\d+\s*/\s*\d+|\d+(?:\.\d+|,\d{1,2}(?!\d))?\s*[$VULGAR]?|[$VULGAR])"""
    private val leading = Regex("""^\s*($NUMBER)(?:\s*(?:-|–|—|to)\s*($NUMBER))?(?=\s|$|[a-zA-Z(])""")

    private val vulgarValues = mapOf(
        '½' to 1.0 / 2, '⅓' to 1.0 / 3, '⅔' to 2.0 / 3, '¼' to 1.0 / 4, '¾' to 3.0 / 4,
        '⅕' to 1.0 / 5, '⅖' to 2.0 / 5, '⅗' to 3.0 / 5, '⅘' to 4.0 / 5, '⅙' to 1.0 / 6,
        '⅚' to 5.0 / 6, '⅛' to 1.0 / 8, '⅜' to 3.0 / 8, '⅝' to 5.0 / 8, '⅞' to 7.0 / 8,
    )

    // Fractions cooks actually measure with, nearest-match targets for scaled output.
    private val niceFractions = listOf(
        0.0 to "", 1.0 / 8 to "⅛", 1.0 / 4 to "¼", 1.0 / 3 to "⅓", 3.0 / 8 to "⅜", 1.0 / 2 to "½",
        5.0 / 8 to "⅝", 2.0 / 3 to "⅔", 3.0 / 4 to "¾", 7.0 / 8 to "⅞", 1.0 to "",
    )

    data class Split(val quantity: String, val rest: String)

    /** Splits "1½ cups flour" into ("1½", "cups flour"); quantity is empty when there isn't one. */
    fun split(line: String): Split {
        val match = leading.find(line) ?: return Split("", line.trim())
        return Split(match.value.trim(), line.substring(match.range.last + 1).trim())
    }

    fun scale(line: String, factor: Double): String {
        if (factor == 1.0) return line
        val match = leading.find(line) ?: return line
        val first = parse(match.groupValues[1]) ?: return line
        val usesDecimal = match.value.contains('.') || match.value.contains(',')
        val scaledFirst = format(first * factor, usesDecimal)
        val second = match.groupValues[2].takeIf { it.isNotEmpty() }?.let(::parse)
        val amount = if (second != null) "$scaledFirst–${format(second * factor, usesDecimal)}" else scaledFirst
        val rest = line.substring(match.range.last + 1)
        val separator = if (rest.isNotEmpty() && !rest.first().isWhitespace()) " " else ""
        return amount + separator + rest
    }

    /** Scales the first number in a yield string: "Serves 4" × 2 → "Serves 8". */
    fun scaleServings(servings: String, factor: Double): String {
        if (factor == 1.0) return servings
        val number = Regex("""\d+(?:\.\d+)?""").find(servings) ?: return servings
        val value = number.value.toDouble() * factor
        val text = if (value == floor(value)) value.toInt().toString() else format(value, decimal = false)
        return servings.replaceRange(number.range, text)
    }

    internal fun parse(token: String): Double? {
        val t = token.trim().replace(',', '.')
        t.singleOrNull()?.let { c -> vulgarValues[c]?.let { return it } }
        Regex("""^(\d+)\s+(\d+)\s*/\s*(\d+)$""").matchEntire(t)?.let { m ->
            val (w, n, d) = m.destructured
            return if (d.toDouble() == 0.0) null else w.toDouble() + n.toDouble() / d.toDouble()
        }
        Regex("""^(\d+)\s*/\s*(\d+)$""").matchEntire(t)?.let { m ->
            val (n, d) = m.destructured
            return if (d.toDouble() == 0.0) null else n.toDouble() / d.toDouble()
        }
        Regex("""^(\d+(?:\.\d+)?)\s*([$VULGAR])?$""").matchEntire(t)?.let { m ->
            val whole = m.groupValues[1].toDouble()
            val frac = m.groupValues[2].firstOrNull()?.let { vulgarValues[it] } ?: 0.0
            return whole + frac
        }
        return null
    }

    internal fun format(value: Double, decimal: Boolean): String {
        if (decimal) {
            val rounded = (value * 100).roundToInt() / 100.0
            return if (rounded == floor(rounded)) rounded.toInt().toString()
            else rounded.toString().trimEnd('0').trimEnd('.')
        }
        var whole = floor(value).toInt()
        val remainder = value - whole
        val (fracValue, glyph) = niceFractions.minBy { abs(it.first - remainder) }
        if (fracValue == 1.0) whole += 1
        return when {
            whole == 0 && glyph.isEmpty() -> "⅛" // never round a real amount down to nothing
            whole == 0 -> glyph
            else -> "$whole$glyph"
        }
    }
}
