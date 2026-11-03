package com.skrabek.recipeprinter.print

import com.skrabek.recipeprinter.parse.UnitSystem
import kotlinx.serialization.Serializable

@Serializable
data class PrintOptions(
    val showPhoto: Boolean = true,
    val inkSaver: Boolean = false,
    val fitToOnePage: Boolean = true,
    val showNotes: Boolean = true,
    val showNutrition: Boolean = false,
    val checkboxes: Boolean = true,
    /** Wider left margin so the page can be 3-hole punched for a binder. */
    val binderMargin: Boolean = true,
    val textSize: TextSize = TextSize.Medium,
    /** Measurement system for ingredients, steps and oven temperatures. Remembered between recipes. */
    val units: UnitSystem = UnitSystem.AsWritten,
    /** Batch multiplier applied to ingredient quantities and yield. Not remembered between recipes. */
    val batch: Double = 1.0,
)

@Serializable
enum class TextSize(val factor: Double, val label: String) {
    Small(0.92, "S"),
    Medium(1.0, "M"),
    Large(1.1, "L"),
}
