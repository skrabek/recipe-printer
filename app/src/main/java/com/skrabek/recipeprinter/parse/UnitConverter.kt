package com.skrabek.recipeprinter.parse

import kotlinx.serialization.Serializable
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.roundToInt

@Serializable
enum class UnitSystem(val label: String) {
    AsWritten("Original"),
    US("US"),
    Metric("Metric"),
}

/**
 * Rewrites measurements in ingredient lines and recipe text between US customary and metric units,
 * and applies the batch multiplier to an ingredient's leading amount.
 *
 * Conversion is volume-to-volume and weight-to-weight only (no guessing densities). Teaspoons and
 * tablespoons are left alone in metric, as metric recipes use them too. When a page already gives
 * both systems ("1 cup (240 ml)", "350°F (175°C)"), the one matching the chosen system is kept.
 */
object UnitConverter {

    private enum class Kind { Volume, Mass }
    private enum class Family { US, Metric, Both }

    private class MeasureUnit(
        val kind: Kind,
        val family: Family,
        /** Size in ml (volume) or g (mass). */
        val base: Double,
        val singular: String,
        val plural: String,
        pattern: String,
    ) {
        val regex = Regex(pattern, RegexOption.IGNORE_CASE)
        fun fits(system: UnitSystem) = family == Family.Both ||
            (family == Family.US && system == UnitSystem.US) ||
            (family == Family.Metric && system == UnitSystem.Metric)
    }

    private val UNITS = listOf(
        MeasureUnit(Kind.Volume, Family.US, 29.5735, "fl oz", "fl oz", """fl\.?\s*oz\.?|fluid\s+ounces?"""),
        MeasureUnit(Kind.Volume, Family.Both, 14.7868, "tbsp", "tbsp", """tablespoons?|tbsps?\.?|tbs\.?|tbl\.?"""),
        MeasureUnit(Kind.Volume, Family.Both, 4.92892, "tsp", "tsp", """teaspoons?|tsps?\.?"""),
        // The US labeling cup (240 ml), which is what recipe sites use when they give both.
        MeasureUnit(Kind.Volume, Family.US, 240.0, "cup", "cups", """cups?"""),
        MeasureUnit(Kind.Volume, Family.US, 473.176, "pint", "pints", """pints?|pts?\.?"""),
        MeasureUnit(Kind.Volume, Family.US, 946.353, "qt", "qt", """quarts?|qts?\.?"""),
        MeasureUnit(Kind.Volume, Family.US, 3785.41, "gal", "gal", """gallons?|gal\.?"""),
        MeasureUnit(Kind.Volume, Family.Metric, 1.0, "ml", "ml", """millilit(?:er|re)s?|mls?"""),
        MeasureUnit(Kind.Volume, Family.Metric, 100.0, "dl", "dl", """decilit(?:er|re)s?|dl"""),
        MeasureUnit(Kind.Volume, Family.Metric, 1000.0, "l", "l", """lit(?:er|re)s?|l"""),
        MeasureUnit(Kind.Mass, Family.US, 453.592, "lb", "lb", """pounds?|lbs?\.?"""),
        MeasureUnit(Kind.Mass, Family.US, 28.3495, "oz", "oz", """ounces?|oz\.?"""),
        MeasureUnit(Kind.Mass, Family.Metric, 1000.0, "kg", "kg", """kilograms?|kilos?|kgs?"""),
        MeasureUnit(Kind.Mass, Family.Metric, 1.0, "g", "g", """grams?|gr\.?|g"""),
    )
    private val ML = UNITS.first { it.singular == "ml" }
    private val L = UNITS.first { it.singular == "l" }
    private val G = UNITS.first { it.singular == "g" }
    private val KG = UNITS.first { it.singular == "kg" }
    private val TSP = UNITS.first { it.singular == "tsp" }
    private val TBSP = UNITS.first { it.singular == "tbsp" }
    private val CUP = UNITS.first { it.singular == "cup" }
    private val QT = UNITS.first { it.singular == "qt" }
    private val OZ = UNITS.first { it.singular == "oz" }
    private val LB = UNITS.first { it.singular == "lb" }

    private val NUMBER = IngredientScaler.NUMBER
    private val measureRegex = Regex(
        """(?<![\w.])($NUMBER)(?:\s*(?:-|–|—|to)\s*($NUMBER))?\s*-?\s*(""" +
            UNITS.joinToString("|") { it.regex.pattern } + """)(?![A-Za-z])""",
        RegexOption.IGNORE_CASE,
    )

    private class Measure(
        val range: IntRange,
        val text: String,
        val low: Double,
        val high: Double?,
        val unit: MeasureUnit,
        val decimal: Boolean,
    )

    /** Scales an ingredient line by [factor] and rewrites its measurements into [system]. */
    fun ingredient(line: String, factor: Double, system: UnitSystem): String {
        val measures = findMeasures(line)
        val leadsWithMeasure = measures.firstOrNull()?.let { line.substring(0, it.range.first).isBlank() } == true
        // A bare count ("2 eggs", "1 (14 oz) can") is scaled first; any package size stays as is.
        return if (leadsWithMeasure) rewrite(line, measures, factor, system, gramsPerCup(line))
        else IngredientScaler.scale(line, factor).let { rewrite(it, findMeasures(it), 1.0, system) }
    }

    /** Rewrites measurements and oven temperatures in running text (steps, notes). Nothing is scaled. */
    fun text(text: String, system: UnitSystem): String {
        if (system == UnitSystem.AsWritten) return text
        return temperatures(rewrite(text, findMeasures(text), 1.0, system), system)
    }

    // ------------------------------------------------------------------ measures

    private fun findMeasures(text: String): List<Measure> = measureRegex.findAll(text).mapNotNull { m ->
        val unitText = m.groupValues[3]
        val unit = UNITS.firstOrNull { it.regex.matches(unitText) } ?: return@mapNotNull null
        val low = IngredientScaler.parse(m.groupValues[1]) ?: return@mapNotNull null
        val high = m.groupValues[2].takeIf { it.isNotEmpty() }?.let(IngredientScaler::parse)
        val numbers = m.groupValues[1] + m.groupValues[2]
        Measure(m.range, m.value, low, high, unit, decimal = numbers.contains('.') || numbers.contains(','))
    }.toList()

    private fun rewrite(
        text: String,
        measures: List<Measure>,
        factor: Double,
        system: UnitSystem,
        gramsPerCup: Double? = null,
    ): String {
        if (measures.isEmpty() || (factor == 1.0 && system == UnitSystem.AsWritten)) return text
        val edits = mutableListOf<Pair<IntRange, String>>()
        var i = 0
        while (i < measures.size) {
            val m = measures[i]
            // Only the leading amount (and its stated equivalent) is multiplied by the batch factor.
            val leading = i == 0 && text.substring(0, m.range.first).isBlank()
            val f = if (leading) factor else 1.0
            val density = gramsPerCup.takeIf { leading }
            val next = measures.getOrNull(i + 1)
            val pairEnd = next?.let { equivalentEnd(text, m, it) }
            if (next != null && pairEnd != null) {
                if (system == UnitSystem.AsWritten) {
                    edits += m.range to render(m, f, system)
                    edits += next.range to render(next, f, system)
                } else {
                    val keep = if (next.unit.fits(system) && !m.unit.fits(system)) next else m
                    edits += (m.range.first until pairEnd) to render(keep, f, system, normalize = true, gramsPerCup = density)
                }
                i += 2
            } else {
                edits += m.range to render(m, f, system, gramsPerCup = density)
                i++
            }
        }
        val out = StringBuilder(text)
        edits.sortedByDescending { it.first.first }.forEach { (range, replacement) ->
            out.replace(range.first, range.last + 1, replacement)
        }
        return out.toString()
    }

    /**
     * "1 cup (240 ml)", "3 cups (360 g)" or "1 cup / 240 ml": the same amount stated twice. Returns the
     * end index (exclusive) of the pair, else null.
     */
    private fun equivalentEnd(text: String, a: Measure, b: Measure): Int? {
        val between = text.substring(a.range.last + 1, b.range.first)
        if (between.matches(Regex("""\s*/\s*"""))) return b.range.last + 1
        if (between.matches(Regex("""\s*\(\s*"""))) {
            val close = Regex("""^\s*\)""").find(text.substring(b.range.last + 1)) ?: return null
            return b.range.last + 1 + close.range.last + 1
        }
        return null
    }

    private fun render(
        m: Measure,
        factor: Double,
        system: UnitSystem,
        normalize: Boolean = false,
        gramsPerCup: Double? = null,
    ): String {
        val keepUnit = system == UnitSystem.AsWritten || m.unit.fits(system)
        if (factor == 1.0 && keepUnit && !normalize) return m.text
        val low = m.low * factor
        val high = m.high?.times(factor)
        if (keepUnit) {
            val number = { v: Double -> IngredientScaler.format(v, m.decimal) }
            return amount(low, high, number).let { "$it ${name(m.unit, it)}" }
        }
        if (system == UnitSystem.Metric && gramsPerCup != null && m.unit === CUP) {
            // Metric cooks weigh dry goods, so cups of flour, sugar, butter… become grams.
            return convert(low * gramsPerCup, high?.times(gramsPerCup), Kind.Mass, system)
        }
        return convert(low * m.unit.base, high?.times(m.unit.base), m.unit.kind, system)
    }

    /** Standard cup weights (King Arthur Baking's ingredient chart) for ingredients usually weighed in metric. */
    private val CUP_WEIGHTS = listOf(
        Regex("""almond (?:flour|meal)""", RegexOption.IGNORE_CASE) to 96.0,
        Regex("""whole[- ]wheat flour""", RegexOption.IGNORE_CASE) to 113.0,
        Regex("""\bflour\b""", RegexOption.IGNORE_CASE) to 120.0,
        Regex("""powdered sugar|confectioners'?s? sugar|icing sugar""", RegexOption.IGNORE_CASE) to 113.0,
        Regex("""brown sugar""", RegexOption.IGNORE_CASE) to 213.0,
        Regex("""\bsugar\b(?! snap)""", RegexOption.IGNORE_CASE) to 198.0,
        Regex("""peanut butter""", RegexOption.IGNORE_CASE) to 270.0,
        Regex("""\bbutter\b(?! ?beans?)""", RegexOption.IGNORE_CASE) to 227.0,
        Regex("""cocoa""", RegexOption.IGNORE_CASE) to 84.0,
        Regex("""\boats\b""", RegexOption.IGNORE_CASE) to 89.0,
        Regex("""chocolate chips""", RegexOption.IGNORE_CASE) to 170.0,
        Regex("""\brice\b(?! vinegar| wine)""", RegexOption.IGNORE_CASE) to 198.0,
        Regex("""cornmeal""", RegexOption.IGNORE_CASE) to 138.0,
    )

    private fun gramsPerCup(line: String): Double? = CUP_WEIGHTS.firstOrNull { it.first.containsMatchIn(line) }?.second

    private fun convert(base: Double, baseHigh: Double?, kind: Kind, system: UnitSystem): String {
        val (unit, format) = when {
            system == UnitSystem.Metric && kind == Kind.Volume ->
                if (base >= 1000) L to { v: Double -> decimal(roundTo(v, 0.1)) } else ML to { v: Double -> decimal(roundMetric(v)) }
            system == UnitSystem.Metric ->
                if (base >= 1000) KG to { v: Double -> decimal(roundTo(v, 0.05)) } else G to { v: Double -> decimal(roundMetric(v)) }
            kind == Kind.Volume -> when {
                base < 14.2 -> TSP to { v: Double -> fraction(v, TSP_STEPS) }
                base < 59 -> TBSP to { v: Double -> fraction(v, TBSP_STEPS) }
                base < 1890 -> CUP to { v: Double -> fraction(v, CUP_STEPS) }
                else -> QT to { v: Double -> fraction(v, QUARTER_STEPS) }
            }
            else -> when {
                base < 0.95 * LB.base -> OZ to { v: Double -> if (v < 2) fraction(v, QUARTER_STEPS) else fraction(v, HALF_STEPS) }
                else -> LB to { v: Double -> fraction(v, QUARTER_STEPS) }
            }
        }
        val low = base / unit.base
        val high = baseHigh?.div(unit.base)
        return amount(low, high, format).let { "$it ${name(unit, it)}" }
    }

    private fun amount(low: Double, high: Double?, format: (Double) -> String): String {
        val a = format(low)
        val b = high?.let(format)
        return if (b == null || b == a) a else "$a–$b"
    }

    /** Singular for "1" and plain fractions ("½ cup"), judged on the printed amount (a range uses its top end). */
    private fun name(unit: MeasureUnit, amount: String): String {
        val top = amount.substringAfter('–')
        return if (top == "1" || top.all { it in FRACTION_GLYPHS }) unit.singular else unit.plural
    }

    private const val FRACTION_GLYPHS = "½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞"

    // ------------------------------------------------------------- temperatures

    private val tempRegex = Regex(
        """(?<![\d.])(\d{2,3})\s*(?:°|º|degrees?\s+)\s*(F|C|Fahrenheit|Celsius)\b|(?<![\d.])(\d{3})(F|C)\b""",
    )

    private class Temp(val range: IntRange, val value: Int, val celsius: Boolean)

    private fun temperatures(text: String, system: UnitSystem): String {
        val temps = tempRegex.findAll(text).map { m ->
            val value = (m.groupValues[1].ifEmpty { m.groupValues[3] }).toInt()
            val scale = m.groupValues[2].ifEmpty { m.groupValues[4] }
            Temp(m.range, value, scale.startsWith("C", ignoreCase = true))
        }.toList()
        if (temps.isEmpty()) return text
        val wantCelsius = system == UnitSystem.Metric
        val edits = mutableListOf<Pair<IntRange, String>>()
        var i = 0
        while (i < temps.size) {
            val t = temps[i]
            val next = temps.getOrNull(i + 1)
            val between = next?.let { text.substring(t.range.last + 1, it.range.first) }
            val closing = next?.let { Regex("""^\s*\)""").find(text.substring(it.range.last + 1)) }
            val pairEnd = when {
                next == null || next.celsius == t.celsius -> null
                between!!.matches(Regex("""\s*/\s*""")) -> next.range.last + 1
                between.matches(Regex("""\s*\(\s*""")) && closing != null -> next.range.last + 1 + closing.range.last + 1
                else -> null
            }
            if (next != null && pairEnd != null) {
                val keep = if (next.celsius == wantCelsius) next else t
                edits += (t.range.first until pairEnd) to formatTemp(keep, wantCelsius)
                i += 2
            } else {
                if (t.celsius != wantCelsius) edits += t.range to formatTemp(t, wantCelsius)
                i++
            }
        }
        val out = StringBuilder(text)
        edits.sortedByDescending { it.first.first }.forEach { (r, s) -> out.replace(r.first, r.last + 1, s) }
        return out.toString()
    }

    private fun formatTemp(t: Temp, celsius: Boolean): String = when {
        t.celsius == celsius -> "${t.value}°${if (celsius) "C" else "F"}"
        celsius -> {
            val c = (t.value - 32) * 5.0 / 9
            "${if (c >= 100) roundTo(c, 10.0).roundToInt() else c.roundToInt()}°C"
        }
        else -> {
            val f = t.value * 9.0 / 5 + 32
            // Ovens are set in 25°F steps.
            "${if (f >= 200) roundTo(f, 25.0).roundToInt() else f.roundToInt()}°F"
        }
    }

    // ---------------------------------------------------------------- numbers

    private val TSP_STEPS = listOf(0.0 to "", 0.125 to "⅛", 0.25 to "¼", 0.5 to "½", 0.75 to "¾", 1.0 to "")
    private val TBSP_STEPS = listOf(0.0 to "", 0.5 to "½", 1.0 to "")
    private val CUP_STEPS = listOf(0.0 to "", 0.25 to "¼", 1.0 / 3 to "⅓", 0.5 to "½", 2.0 / 3 to "⅔", 0.75 to "¾", 1.0 to "")
    private val QUARTER_STEPS = listOf(0.0 to "", 0.25 to "¼", 0.5 to "½", 0.75 to "¾", 1.0 to "")
    private val HALF_STEPS = listOf(0.0 to "", 0.5 to "½", 1.0 to "")

    private fun fraction(value: Double, steps: List<Pair<Double, String>>): String {
        var whole = floor(value).toInt()
        val (frac, glyph) = steps.minBy { abs(it.first - (value - whole)) }
        if (frac == 1.0) whole += 1
        return when {
            whole == 0 && glyph.isEmpty() -> steps[1].second // never round a real amount down to nothing
            whole == 0 -> glyph
            else -> "$whole$glyph"
        }
    }

    /** Kitchen-friendly metric rounding: 7 g, 45 ml, 230 g. */
    private fun roundMetric(v: Double): Double = when {
        v < 20 -> roundTo(v, 1.0).coerceAtLeast(1.0)
        v < 100 -> roundTo(v, 5.0)
        else -> roundTo(v, 10.0)
    }

    private fun roundTo(v: Double, step: Double) = (v / step).roundToInt() * step

    private fun decimal(v: Double): String {
        val r = (v * 100).roundToInt() / 100.0
        return if (r == floor(r)) r.toInt().toString() else r.toString().trimEnd('0').trimEnd('.')
    }
}
