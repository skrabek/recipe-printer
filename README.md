<div align="center">

<img src="web/site/icon.svg" width="88" height="88" alt="">

# Recipe Printer

Turns a recipe web page into a clean, well-set US Letter (8.5 × 11 in) printout: no ads, no life story, just the recipe.

**[Try it live](https://projects.skrabek.com/recipe-printer/)** · [More projects](https://projects.skrabek.com/) · Made by [Skrabek](https://skrabek.com/)

<a href="https://projects.skrabek.com/recipe-printer/"><img src=".github/readme/recipe-tidy.gif" alt="The ads, pop-up and story fall off a cluttered recipe page, a printer prints the clean sheet, and the amounts double"></a>

</div>

<details>
<summary><b>See the app: double it, or switch to metric</b></summary>
<br>

<img src=".github/readme/recipe-app.gif" alt="A focaccia recipe laid out for printing, doubled, switched to metric, then set back">

</details>

There are two versions, with the same page design:

| | Where | How a recipe gets in |
| --- | --- | --- |
| **Web app** | [`web/`](web), with its small link helper in [`worker/`](worker) | Paste a link, or use the “Print this recipe” bookmark button |
| **Android app** | [`app/`](app), described below | Paste a link, or share from Chrome |

Some recipe sites turn the link box away. The bookmark button works on those too, because you’ve already opened the page yourself.

## The Android app

### Using it

- **Paste a link** on the home screen and tap **Get recipe**, or
- **Share from Chrome** (or any app) → **Recipe Printer**. The page is fetched right away.

The recipe opens in a page preview. Two controls sit above it:

- **Batch** (½×, 1×, 2×, 3×) rescales ingredient amounts and the yield, using kitchen fractions (½, ⅓, ¾…).
- **Units** (Original, US, Metric) converts ingredients, measurements in the steps, and oven temperatures.
  Common dry ingredients (flour, sugars, butter, cocoa, oats, rice, chocolate chips) are weighed in grams in
  Metric mode. Teaspoons and tablespoons stay as they are, and when a page already gives both systems
  ("1 cup (240 ml)", "350°F (180°C)") the matching one is kept.

**Layout** has text size, binder margin, fit-to-one-page, photo, ink saver, checkboxes, notes and
nutrition. **Print** opens the Android print dialog with Letter paper preselected. From there you can
pick any installed printer or **Save as PDF**.

Recipes you've opened are kept on the device under **Recent**, so you can reprint them offline.

### How it works

| Piece | Where |
| --- | --- |
| Extraction: schema.org `Recipe` JSON-LD (incl. `@graph`, `HowToSection`, `@id` refs) with microdata fallback; ingredient groups and notes from WP Recipe Maker / Tasty Recipes markup | `parse/RecipeParser.kt` |
| Fetching: plain HTTP first, then an off-screen WebView for script-rendered or bot-protected sites | `net/RecipeFetcher.kt` |
| Quantity scaling to kitchen fractions (½, ⅓, ¾…) | `parse/IngredientScaler.kt` |
| US ↔ metric conversion, cup weights, oven temperatures | `parse/UnitConverter.kt` |
| Print design system: CSS Paged Media stylesheet | `assets/print/recipe.css` |
| One-page fitting and page-break guides | `assets/print/fit.js` |
| HTML renderer | `print/RecipeHtmlRenderer.kt` |
| Android print framework hand-off | `print/PrintSupport.kt` |
| UI (Jetpack Compose, Material 3) | `ui/` |

#### Print design system

Printing goes through Android's print framework (`PrintManager` + WebView's `PrintDocumentAdapter`),
so Chromium's CSS Paged Media engine sets the page:

- **Page:** `@page { size: 8.5in 11in }`. With **Binder margin** on (the default), the left margin is 1 in so the page
  clears a standard 3-hole punch, and the preview marks where the holes land. Off, the side margins are 0.55 in each.
  A running footer in the `@page` margin boxes shows the recipe title and site on the left and the page count on the right.
- **Type:** Source Serif 4 for reading text, Inter for labels and ingredients (both SIL OFL and bundled in
  `assets/fonts`). Sizes are in points on a major-third scale from a 10.25 pt body, and spacing sits on a 4 pt grid.
  Every size is a token scaled by `--size` (the reader's text-size choice) and `--fit` (set by fit.js).
- **Grid:** a 2.3 in ingredient column beside the method, with a 0.3 in gutter. Recipes with 20+ ingredients
  switch to a stacked layout: ingredients, then method, each set in two columns.
- **Fragmentation:** steps, ingredients and notes never split across pages, and headings stay with their content.
- **Fit to one page:** if a recipe overflows one page by a little, fit.js shrinks the scale (to 84% at most)
  until it fits. If it can't fit, the type stays full size.
- **Ink saver:** black accents and a grayscale photo, and the print job defaults to monochrome.

The in-app preview is an approximation. Its dashed page-break guides are estimates, and long two-column
recipes balance differently on screen than on paper. The Android print dialog always shows the exact pages.

### Building

Needs JDK 17 and the Android SDK (platform 35). `local.properties` points Gradle at the SDK, and `JAVA_HOME` at the JDK.

```bash
./gradlew testDebugUnitTest      # parser, scaler and renderer tests
./gradlew assembleRelease        # app/build/outputs/apk/release/app-release.apk (~2 MB)
```

The release build is signed with the debug key, so you can sideload it. Set up a real signing config
before distributing it.

`RecipeHtmlRendererTest` writes sample pages to `app/build/print-preview/`. Open them in desktop Chrome
(or print them to PDF) to iterate on the stylesheet without a phone.

#### Installing on a phone

Turn on **Developer options → USB debugging**, connect the phone, then:

```bash
"$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe" install -r app/build/outputs/apk/release/app-release.apk
```

You can also copy the APK to the phone and open it there, which needs "Install unknown apps" allowed for your file manager.
