package com.skrabek.recipeprinter

import com.skrabek.recipeprinter.net.PageSignals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PageSignalsTest {
    private val cloudflare = """
        <!DOCTYPE html><html lang="en-US"><head><title>Just a moment...</title></head>
        <body><script>window._cf_chl_opt = {cvId: '3'};</script>
        <script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script></body></html>
    """.trimIndent()

    private val recipePage = """
        <html><head><title>Creamy Tomato Pasta</title>
        <script type="application/ld+json">{"@graph":[{"@type":"Recipe","name":"Creamy Tomato Pasta"}]}</script>
        <script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script></head></html>
    """.trimIndent()

    @Test
    fun `recognizes a Cloudflare challenge`() {
        assertTrue(PageSignals.isBotCheck(cloudflare))
        assertFalse(PageSignals.looksLikeRecipe(cloudflare))
    }

    @Test
    fun `a page with recipe data is never a bot check`() {
        // Sites behind Cloudflare can embed Turnstile on the real page too, e.g. for the comment form.
        assertTrue(PageSignals.looksLikeRecipe(recipePage))
        assertFalse(PageSignals.isBotCheck(recipePage))
    }

    @Test
    fun `an ordinary page is neither`() {
        val page = "<html><head><title>Best weeknight dinners</title></head><body><h1>Our picks</h1></body></html>"
        assertFalse(PageSignals.isBotCheck(page))
        assertFalse(PageSignals.looksLikeRecipe(page))
    }
}
