// Draws share.png, the preview people see when the app's link is posted: the headline beside the app's own sample sheet.
//   node web/share.mjs     (after npm install; uses the installed Chrome)
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { chromium } from "playwright-core";

const site = join(import.meta.dirname, "site");
const types = { ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const html = `<!doctype html><link rel="stylesheet" href="css/sheet.css"><style>
  body { position: relative; width: 1200px; height: 630px; margin: 0; overflow: hidden; background: #9a3412; color: #fffbf7; }
  .words { position: absolute; left: 72px; top: 72px; width: 480px; }
  .name { display: flex; align-items: center; gap: 14px; margin: 0; font: 650 34px/1 "Inter"; letter-spacing: -0.01em; }
  .name img { width: 76px; height: 76px; margin: -8px -4px -8px -10px; }
  .words h1 { margin: 74px 0 0; font: 600 92px/0.98 "Source Serif 4"; letter-spacing: -0.025em; }
  .words h1 + p { margin: 30px 0 0; font: 450 29px/1.35 "Inter"; }
  .sheet { position: absolute; left: 604px; top: 72px; width: 524px; padding: 44px 44px 0; box-sizing: border-box; box-shadow: 0 24px 60px -12px rgb(0 0 0 / 0.45); --col-ingredients: 196px; --gutter: 26px; }
</style>
<div class="words"><p class="name"><img src="icon.svg" alt="">Recipe Printer</p><h1>Just the recipe, on&nbsp;paper.</h1><p>No ads. No life story.</p></div>
<article class="sheet"></article>
<script type="module">
  import { fillSheet, DEFAULTS } from "./js/sheet.js";
  import { SAMPLE } from "./js/sample.js";
  const sheet = document.querySelector(".sheet");
  fillSheet(sheet, { ...SAMPLE, siteName: null, servings: "4" }, { ...DEFAULTS, binder: false });
  sheet.style.setProperty("--size", 1.12);
  await document.fonts.ready;
  document.body.dataset.ready = "yes";
</script>`;

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.route("http://share.test/**", async (route) => {
  const path = new URL(route.request().url()).pathname;
  if (path === "/") return route.fulfill({ contentType: "text/html", body: html });
  await route.fulfill({ contentType: types[extname(path)], body: await readFile(join(site, path)) });
});
await page.goto("http://share.test/");
await page.waitForSelector("body[data-ready]");
await page.screenshot({ path: join(site, "share.png") });
await browser.close();
