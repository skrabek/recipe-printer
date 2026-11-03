package com.skrabek.recipeprinter.parse

/** Pulls a usable web URL out of whatever the user typed or shared ("Title\nhttps://…"). */
object UrlExtractor {
    private val url = Regex("""https?://[^\s<>"']+""", RegexOption.IGNORE_CASE)
    private val bareDomain = Regex("""^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:/\S*)?$""", RegexOption.IGNORE_CASE)

    fun extract(text: String?): String? {
        val input = text?.trim().orEmpty()
        if (input.isEmpty()) return null
        url.find(input)?.let { return it.value.trimEnd('.', ',', ')', ']', '!', '?', ';') }
        if (bareDomain.matches(input)) return "https://$input"
        return null
    }
}
