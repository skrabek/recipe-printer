package com.skrabek.recipeprinter.parse

import kotlin.math.roundToInt

/** Turns schema.org ISO-8601 durations ("PT1H30M") into print-friendly text ("1 hr 30 min"). */
object Durations {
    private val iso = Regex(
        """^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$""",
        RegexOption.IGNORE_CASE,
    )

    fun minutes(raw: String?): Int? {
        val text = raw?.trim().orEmpty()
        val match = iso.matchEntire(text) ?: return null
        val (d, h, m, s) = match.destructured
        val total = (d.toDoubleOrNull() ?: 0.0) * 1440 +
            (h.toDoubleOrNull() ?: 0.0) * 60 +
            (m.toDoubleOrNull() ?: 0.0) +
            (s.toDoubleOrNull() ?: 0.0) / 60
        return total.roundToInt().takeIf { it > 0 }
    }

    fun format(minutes: Int): String {
        val days = minutes / 1440
        val hours = (minutes % 1440) / 60
        val mins = minutes % 60
        return buildList {
            if (days > 0) add(if (days == 1) "1 day" else "$days days")
            if (hours > 0) add("$hours hr")
            if (mins > 0) add("$mins min")
        }.joinToString(" ")
    }

    /** ISO durations are formatted; anything else that looks human-readable is passed through. */
    fun humanize(raw: String?): String? {
        val text = raw?.trim().orEmpty()
        if (text.isEmpty()) return null
        minutes(text)?.let { return format(it) }
        if (iso.matches(text)) return null // e.g. "PT0M"
        return text.takeIf { it.any(Char::isDigit) && it.length <= 40 }
    }
}
