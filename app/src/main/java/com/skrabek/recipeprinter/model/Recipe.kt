package com.skrabek.recipeprinter.model

import kotlinx.serialization.Serializable

@Serializable
data class Recipe(
    val title: String,
    val sourceUrl: String,
    val siteName: String? = null,
    val description: String? = null,
    val author: String? = null,
    val imageUrl: String? = null,
    /** Free-form yield as published, e.g. "4 servings" or "1 loaf". */
    val servings: String? = null,
    val prepTime: String? = null,
    val cookTime: String? = null,
    val totalTime: String? = null,
    val category: String? = null,
    val cuisine: String? = null,
    val ingredientGroups: List<IngredientGroup> = emptyList(),
    val instructionSections: List<InstructionSection> = emptyList(),
    val notes: List<String> = emptyList(),
    val nutrition: List<NutritionFact> = emptyList(),
    val savedAt: Long = 0L,
) {
    val id: String get() = sourceUrl.hashCode().toUInt().toString(16)

    val ingredientCount: Int get() = ingredientGroups.sumOf { it.items.size }
    val stepCount: Int get() = instructionSections.sumOf { it.steps.size }
}

@Serializable
data class IngredientGroup(val name: String? = null, val items: List<String>)

@Serializable
data class InstructionSection(val name: String? = null, val steps: List<String>)

@Serializable
data class NutritionFact(val label: String, val value: String)
