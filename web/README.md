# Recipe Printer for the web

Turns a recipe page into a clean Letter printout, in the browser. It's online, but hidden from search engines for now, at https://projects.skrabek.com/recipe-printer/. The reasons behind it are in [WEB-APP-PLAN.md](../WEB-APP-PLAN.md).

```
cd web
npm start        runs it at http://127.0.0.1:4191/recipe-printer/ (needs only Node)
npm install      once, before testing
npm test         tests every feature in the installed Chrome, in about ten seconds
```

On this computer the link box runs the helper's own code from `../worker`, so pages are fetched from here. On the website it uses the published helper.

| File in `site/` | What it does |
|---|---|
| `index.html`, `css/app.css`, `js/app.js` | The screens |
| `js/bookmark.js` | The "Print this recipe" button |
| `js/helper.js` | Asks the link box's helper, and explains a refusal |
| `js/parse.js` | Finds the recipe (`RecipeParser.kt` in the Android app) |
| `js/amounts.js` | Batch sizes, units, temperatures and times (`IngredientScaler.kt`, `UnitConverter.kt`, `Durations.kt`) |
| `js/sheet.js`, `css/sheet.css` | The printed page (`RecipeHtmlRenderer.kt`, `recipe.css`, `fit.js`) |
| `print.html`, `css/print.css`, `js/print.js`, `js/carry.js` | Printing from an iPhone's home screen, where printing does nothing: Print opens this page in Safari with the recipe, and one large Print button |
| `js/saved.js` | Recent recipes and layout choices, in this browser only |
| `sw.js` | Offline. `stamp.mjs` fills in its file list |
| `icon.svg`, `icon-192.png`, `icon-512.png` | Drawn by `icons.mjs`. Change the icon there, not in the files |
| `share.png` | The preview people see when the link is posted. Drawn by `share.mjs` from the sample recipe and the real sheet |

- The Android app has its own copy of these rules. A fix to one needs the same fix in the other.
- The button copies `pickUp()` into a bookmark, so people who already have it keep the old version after a change. Keep `readBookmark()` and `fromBookmark()` able to read what older buttons send.
- To publish a change, commit it here, then run `bash deploy.sh` in `Documents/projects-site`. That build adds the projects bar and runs `stamp.mjs`.
- `index.html` has a `noindex` tag that keeps the app out of search engines. Remove it at launch.
