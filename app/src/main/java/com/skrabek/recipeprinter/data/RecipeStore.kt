package com.skrabek.recipeprinter.data

import android.content.Context
import com.skrabek.recipeprinter.model.Recipe
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import java.io.File

/** Keeps recently fetched recipes as small JSON files so they can be reprinted offline. */
class RecipeStore(context: Context) {
    private val dir = File(context.filesDir, "recipes").apply { mkdirs() }
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = false }

    suspend fun all(): List<Recipe> = withContext(Dispatchers.IO) {
        dir.listFiles { f -> f.extension == "json" }.orEmpty()
            .mapNotNull { runCatching { json.decodeFromString<Recipe>(it.readText()) }.getOrNull() }
            .sortedByDescending { it.savedAt }
    }

    suspend fun save(recipe: Recipe): Recipe = withContext(Dispatchers.IO) {
        val stamped = recipe.copy(savedAt = System.currentTimeMillis())
        File(dir, "${stamped.id}.json").writeText(json.encodeToString(Recipe.serializer(), stamped))
        prune()
        stamped
    }

    suspend fun delete(recipe: Recipe) = withContext(Dispatchers.IO) {
        File(dir, "${recipe.id}.json").delete()
    }

    private fun prune() {
        dir.listFiles().orEmpty().sortedByDescending { it.lastModified() }.drop(MAX_RECIPES).forEach { it.delete() }
    }

    private companion object {
        const val MAX_RECIPES = 60
    }
}
