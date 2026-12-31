// Tests Recipe Printer in the Chrome that is already installed.
//   npm install, then npm test, or: node tests/run.mjs [words from a test's name]
// It starts its own copy of the server. Recipe pages and the link box's answers are made up, so no real site is visited.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const require = createRequire(import.meta.url);
const only = process.argv.slice(2).join(" ");
const port = 4192;
const APP = `http://127.0.0.1:${port}/recipe-printer/`;
const shots = join(import.meta.dirname, "shots");
const tests = [];
const test = (name, run, options = {}) => tests.push({ name, run, options });

const step = (text) => ({ "@type": "HowToStep", text });
const SOUP = { "@context": "https://schema.org", "@type": "Recipe", name: "Tomato Soup", author: { name: "Ana Cook" }, image: "https://cook.example/soup.png", description: "Bright and quick.", recipeYield: "4 servings", totalTime: "PT40M", review: [{ text: "x".repeat(5000) }],
  recipeIngredient: ["2 lb tomatoes", "1 cup stock", "Salt"], recipeInstructions: [step("Heat the oven to 400°F & roast."), step("Blend.")], nutrition: { calories: "210 kcal" } };
const PAGE = `<!doctype html><title>Soup page</title><meta property="og:site_name" content="Cook Example"><link rel="canonical" href="https://cook.example/soup"><script type="application/ld+json">${JSON.stringify(SOUP)}</script>
  <h1>My life story</h1><div class="wprm-recipe-notes" onclick="x()"><p>Freezes <b>well</b>.</p><script>1</script></div>`;
const ANSWER = { ok: true, url: "https://cook.example/soup", siteName: "Cook Example", recipe: { ...SOUP, recipeInstructions: ["Heat the oven to 400°F & roast.", "Blend."] }, groups: [], notes: ["Freezes well."] };
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

const helper = (page, answer) => page.route("**/helper", async (route) => {
  page.asked = [...(page.asked ?? []), route.request().postDataJSON()];
  if (answer === "hang") return;
  if (answer === "down") return route.abort();
  await route.fulfill({ json: answer });
});
const paste = async (page, link) => {
  await page.fill("#link", link);
  await page.click("#get");
};
const openSoup = async (page) => {
  await helper(page, ANSWER);
  await paste(page, "https://cook.example/soup");
  await page.waitForSelector("#recipe:not([hidden])");
};
const message = (page) => page.textContent("#message p");
const flip = (page, name) => page.locator(`#layout [name=${name}]`).click();
const pick = (page, name, value) => page.locator(`#quick [name=${name}][value="${value}"], #layout [name=${name}][value="${value}"]`).check();
/** Saves a PDF and returns its page count and paper sizes. */
const pdf = async (page) => {
  const text = (await page.pdf({ preferCSSPageSize: true, printBackground: false })).toString("latin1");
  return { pages: text.match(/\/Type\s*\/Page\b/g).length, sizes: [...new Set(text.match(/\/MediaBox\s*\[[^\]]+\]/g))] };
};

test("logic", async (page) => {
  await page.route("**/tests/logic.js", (route) => route.fulfill({ contentType: "text/javascript", body: readFileSync(join(import.meta.dirname, "logic.js"), "utf8") }));
  const results = await page.evaluate(async (from) => {
    const { tests } = await import(from);
    return Object.entries(tests).map(([name, run]) => {
      try {
        run();
        return { name };
      } catch (error) {
        return { name, error: error.message };
      }
    });
  }, `${APP}tests/logic.js`);
  const failed = results.filter((result) => result.error);
  assert.equal(failed.length, 0, failed.map(({ name, error }) => `${name}: ${error}`).join("\n    "));
  assert.ok(results.length >= 20);
  return `${results.length} inside`;
});

test("link box opens the recipe, and Back returns home", async (page) => {
  await openSoup(page);
  assert.deepEqual(page.asked, [{ url: "https://cook.example/soup" }]);
  assert.equal(await page.textContent("#sheet .title"), "Tomato Soup");
  assert.equal(await page.title(), "Tomato Soup");
  assert.match(await page.textContent("#sheet .byline"), /By Ana Cook\s+·\s+Cook Example/);
  assert.equal(await page.textContent("#pages"), "Fits on 1 page");
  await page.goBack();
  await page.waitForSelector("#home:not([hidden])");
  assert.equal(await page.locator("#recent li").count(), 1);
  await page.click("#recent a");
  await page.reload();
  assert.equal(await page.textContent("#sheet .title"), "Tomato Soup");
});

test("link box explains every kind of no", async (page) => {
  const seen = new Set();
  let answer;
  await page.route("**/helper", (route) => (answer ? route.fulfill({ json: { ok: false, reason: answer } }) : route.abort()));
  const reasons = ["refused", "no-recipe", "site-error", "too-slow", "too-big", "unreachable", "not-found", "not-a-page", "bad-link", "left-out", "busy", "off", null];
  for (answer of reasons) {
    await paste(page, "https://www.cook.example/soup");
    await page.waitForFunction(() => !document.querySelector("#get").disabled);
    seen.add(await message(page));
    assert.equal(await page.locator("#message a").count(), await page.locator("#button-help.suggested").count());
  }
  assert.equal(seen.size, reasons.length - 1); // "off" and an unreachable helper read the same
  await page.fill("#link", "chicken soup");
  await page.press("#link", "Enter");
  assert.match(await message(page), /doesn't look like a link/);
});

test("phones are offered the link box, never the bookmark button", async (page) => {
  assert.equal(await page.isVisible("#button-help"), false);
  assert.ok(await page.isVisible("#phone-title"));
  assert.ok(await page.isVisible("#android"));
  assert.doesNotMatch(await page.innerText("body"), /bookmark/i);
  await helper(page, { ok: false, reason: "refused" });
  await paste(page, "https://www.cook.example/soup");
  await page.waitForFunction(() => !document.querySelector("#get").disabled);
  assert.equal(await message(page), "cook.example doesn't let the link box read its pages. For now, that site only works from a computer.");
}, { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (Linux; Android 16) Chrome/150 Mobile" });

test("link box can be cancelled", async (page) => {
  await helper(page, "hang");
  await paste(page, "https://cook.example/soup");
  await page.click("text=Cancel");
  assert.equal(await page.isDisabled("#get"), false);
  assert.equal(await page.locator("#message p").count(), 0);
});

const button = (csp) => async (page, context) => {
  await context.route("https://cook.example/**", (route) => route.fulfill({ contentType: "text/html", body: PAGE, headers: csp ? { "Content-Security-Policy": csp } : {} }));
  const code = await page.getAttribute("#bookmark", "href");
  assert.ok(code.startsWith("javascript:"));
  await page.goto("https://cook.example/soup?utm=1");
  const before = await page.content();
  const requests = [];
  context.on("request", (request) => requests.push(request.url()));
  const [opened] = await Promise.all([context.waitForEvent("page"), page.evaluate((source) => (0, eval)(source), decodeURIComponent(code.slice(11)))]);
  await opened.waitForSelector("#recipe:not([hidden])");
  assert.equal(await page.content(), before, "the recipe page was changed");
  assert.match(opened.url(), /#recipe=\w+$/);
  assert.equal(await opened.textContent("#sheet .title"), "Tomato Soup");
  assert.equal(await opened.textContent("#sheet .notes-body"), "Freezes well.");
  assert.equal(await opened.textContent("#sheet .source"), "cook.example/soup");
  assert.equal(requests.filter((url) => /helper$|workers\.dev|cook\.example/.test(url)).length, 0, "the button should not use the network");
};
test("bookmark button carries the recipe over", button());

test("bookmark button on a page without a recipe", async (page) => {
  await page.goto(`${APP}#r=${encodeURIComponent(JSON.stringify({ url: "https://cook.example/about", data: [], parts: "" }))}`);
  assert.match(await message(page), /couldn't find a recipe on that page/);
  assert.equal(new URL(page.url()).hash, "");
  await page.goto(`${APP}#r=%7Bbroken`);
  assert.match(await message(page), /couldn't find a recipe/);
});

test("batch, units and layout change the page and are remembered", async (page) => {
  await openSoup(page);
  const sheet = () => page.innerText("#sheet");
  await pick(page, "batch", "2");
  assert.match(await sheet(), /4\s+lb tomatoes/);
  assert.match(await sheet(), /8 servings \(2×\)/);
  await pick(page, "units", "metric");
  assert.match(await sheet(), /1\.8\s+kg tomatoes/);
  assert.match(await sheet(), /200°C/);
  for (const [name, selector] of [["checkboxes", ".sheet:not(.no-checkboxes)"], ["notes", ".notes"], ["binder", ".punch-hole"]]) {
    assert.ok(await page.locator(`#desk ${selector}`).count(), name);
    await flip(page, name);
    assert.equal(await page.locator(`#desk ${selector}`).count(), 0, name);
  }
  for (const [name, selector] of [["description", ".dek"], ["nutrition", ".nutrition"], ["inkSaver", ".ink-saver"]]) {
    assert.equal(await page.locator(`#desk ${selector}`).count(), 0, name);
    await flip(page, name);
    assert.ok(await page.locator(`#desk ${selector}`).count(), name);
  }
  await pick(page, "size", "large");
  await page.reload();
  assert.ok(await page.isChecked("#layout [value=large]"));
  assert.ok(await page.isChecked("#quick [value=metric]"));
  assert.ok(await page.isChecked('#quick [name=batch][value="1"]'), "a batch isn't remembered");
  assert.equal(await page.isChecked("#layout [name=notes]"), false);
});

test("photo is off until asked for, and steps aside if the site refuses it", async (page, context) => {
  let photos = 0;
  let send = true;
  await context.route("https://cook.example/soup.png", (route) => (photos++, send ? route.fulfill({ contentType: "image/png", body: PIXEL }) : route.abort()));
  await openSoup(page);
  assert.equal(photos, 0);
  await flip(page, "photo");
  await page.waitForFunction(() => document.querySelector("#sheet .photo img")?.naturalWidth);
  send = false;
  await page.reload();
  await page.waitForSelector("text=The recipe's site wouldn't send the photo");
  assert.equal(await page.locator("#sheet .photo").count(), 0);
});

test("recent recipes can be removed and put back", async (page) => {
  await openSoup(page);
  await page.goto(APP);
  await page.click("#recent button");
  assert.equal(await page.locator("#recent li").count(), 0);
  await page.click("text=Undo");
  assert.equal(await page.locator("#recent li").count(), 1);
  await openSoup(page);
  await page.goto(APP);
  assert.equal(await page.locator("#recent li").count(), 1, "the same page twice is one entry");
});

test("works when the browser won't store anything", async (page) => {
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get: () => { throw new Error("blocked"); } }));
  await page.reload();
  await openSoup(page);
  await pick(page, "batch", "3");
  assert.match(await page.innerText("#sheet"), /6\s+lb tomatoes/);
});

test("prints Letter paper with only the recipe on it", async (page) => {
  await openSoup(page);
  await page.evaluate(() => document.body.insertAdjacentHTML("afterbegin", '<nav class="sk-bar">skrabek/projects</nav>'));
  await page.emulateMedia({ media: "print" });
  const visible = await page.evaluate(() => document.body.innerText);
  assert.match(visible, /tomato soup/i);
  assert.doesNotMatch(visible, /skrabek|Batch|Layout|Open the original|Skip to/);
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("sheet")).transform), "none");
  await page.emulateMedia({ media: null });
  assert.deepEqual(await pdf(page), { pages: 1, sizes: ["/MediaBox [0 0 612 792]"] });
});

const onHomeScreen = (page) => page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));

/** Makes the soup in a pretend home screen app, taps Print, and returns the tab that opens. */
const handOff = async (page, context, change = async () => {}) => {
  await context.addInitScript(() => (window.print = () => (document.documentElement.dataset.printed = navigator.userActivation.isActive ? "from a tap" : "by itself")));
  await onHomeScreen(page);
  await page.reload();
  await openSoup(page);
  await change();
  const [safari] = await Promise.all([context.waitForEvent("page"), page.click("#print")]);
  await safari.waitForSelector("#print:enabled");
  assert.equal(await page.getAttribute("html", "data-printed"), null, "the app itself shouldn't try to print");
  return safari;
};
const phone = { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true };

test("from an iPhone's home screen, Print opens the same recipe in Safari, and a tap there prints it", async (page, context) => {
  const safari = await handOff(page, context, async () => {
    await pick(page, "batch", "2");
    await page.evaluate(() => document.querySelector("#open-layout").click());
    await flip(page, "notes");
    await page.keyboard.press("Escape");
  });
  const expected = await page.innerText("#sheet");
  assert.match(expected, /4\s+lb tomatoes/);
  assert.equal(await safari.innerText("#sheet"), expected);
  assert.equal(await safari.getAttribute("html", "data-printed"), null);
  await safari.click("#print");
  assert.equal(await safari.getAttribute("html", "data-printed"), "from a tap");
  assert.match(safari.url(), /\/print\.html$/);
  await safari.reload();
  await safari.waitForSelector("#print:enabled");
  assert.equal(await safari.innerText("#sheet"), expected, "a reload keeps the recipe");
  assert.deepEqual(await pdf(safari), await pdf(page));
  await safari.evaluate(() => document.body.insertAdjacentHTML("afterbegin", '<nav class="sk-bar">skrabek/projects</nav>'));
  await safari.emulateMedia({ media: "print" });
  assert.equal(await safari.evaluate(() => document.body.innerText.trim()), await safari.innerText("#sheet"), "only the recipe is on paper");
}, phone);

test("the page Safari prints from copes with a refused photo, no recipe, and an app that hasn't updated", async (page, context) => {
  await context.route("https://cook.example/soup.png", (route) => route.abort());
  const safari = await handOff(page, context, () => page.locator("#layout [name=photo]").evaluate((input) => input.click()));
  assert.equal(await safari.locator("#sheet .photo").count(), 0);
  await page.goto(`${APP}print.html`);
  assert.match(await page.innerText("#main"), /no recipe here to print/);
  const { hash } = new URL(await page.evaluate(async () => {
    const [{ carryAddress }, { SAMPLE }, { DEFAULTS }] = await Promise.all(["carry", "sample", "sheet"].map((name) => import(`./js/${name}.js`)));
    return carryAddress(location.href, SAMPLE, DEFAULTS);
  }));
  await page.goto(APP + hash);
  await page.waitForURL("**/print.html");
  await page.waitForSelector("#print:enabled");
}, phone);

test("the projects bar is left off when opened from a home screen", async (page) => {
  const barShows = async (page) => {
    await page.evaluate(() => document.body.insertAdjacentHTML("afterbegin", '<nav class="sk-bar">skrabek/projects</nav>'));
    return page.isVisible(".sk-bar");
  };
  assert.equal(await barShows(page), true);
  const profile = mkdtempSync(join(tmpdir(), "recipe-printer-"));
  const installed = await chromium.launchPersistentContext(profile, { channel: "chrome", args: [`--app=${APP}`] });
  try {
    const [app] = installed.pages();
    await app.waitForSelector("#home:not([hidden])");
    assert.equal(await barShows(app), false);
  } finally {
    await installed.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("the page count on screen matches the paper", async (page) => {
  const counts = [];
  for (const steps of [8, 14, 22, 40]) {
    const recipe = { ...ANSWER.recipe, name: `Steps ${steps}`, recipeInstructions: Array(steps).fill("Stir the pot slowly over a low heat until the onions are soft and golden, then season well and taste.") };
    await page.unroute("**/helper");
    await helper(page, { ...ANSWER, url: `https://cook.example/${steps}`, recipe });
    await page.goto(APP);
    await paste(page, `https://cook.example/${steps}`);
    await page.waitForFunction((title) => document.title === title, recipe.name);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(50);
    const shown = parseInt((await page.textContent("#pages")).replace("Fits on ", ""));
    const fit = await page.evaluate(() => document.getElementById("sheet").style.getPropertyValue("--fit"));
    const printed = (await pdf(page)).pages;
    counts.push(`${steps} steps: ${shown} at ${fit}`);
    assert.equal(printed, shown, `${steps} steps`);
  }
  return counts.join(", ");
});

test("opens a link from Android's share menu", async (page) => {
  await helper(page, ANSWER);
  await page.goto(`${APP}?title=Soup&text=${encodeURIComponent("Look at this https://cook.example/soup")}`);
  await page.waitForSelector("#recipe:not([hidden])");
  assert.deepEqual(page.asked, [{ url: "https://cook.example/soup" }]);
  assert.equal(new URL(page.url()).search, "");
});

test("works offline once opened", async (page, context) => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(async () => (await (await caches.open((await caches.keys())[0])).keys()).length > 12);
  await openSoup(page);
  await context.setOffline(true);
  await page.goto(APP);
  await page.click("#recent a");
  assert.equal(await page.textContent("#sheet .title"), "Tomato Soup");
  assert.ok(await page.evaluate(async () => (await document.fonts.load('400 10pt "Source Serif 4"')).length === 1));
  await page.goto(APP);
  await paste(page, "https://cook.example/soup");
  assert.match(await message(page), /You're offline/);
}, { offline: true });

test("local link box runs the real helper", async (page) => {
  await paste(page, "http://127.0.0.1/secret");
  await page.waitForFunction(() => !document.querySelector("#get").disabled);
  assert.match(await message(page), /doesn't go to a public web page/);
});

const sizes = { desktop: { width: 1360, height: 900 }, tablet: { width: 820, height: 1100 }, phone: { width: 375, height: 812 }, narrow: { width: 320, height: 640 } };
for (const [size, viewport] of Object.entries(sizes)) for (const colorScheme of size === "desktop" || size === "phone" ? ["light", "dark"] : ["light"])
  test(`looks right and is accessible: ${size} ${colorScheme}`, async (page) => {
    const check = async (name) => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: join(shots, `${name}-${size}-${colorScheme}.png`) });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} scrolls sideways`);
      await page.evaluate(readFileSync(require.resolve("axe-core/axe.min.js"), "utf8"));
      const { violations } = await page.evaluate(() => axe.run(document, { rules: { "page-has-heading-one": { enabled: false } } }));
      assert.deepEqual(violations.map((v) => `${name}: ${v.id} (${v.nodes[0].target}) ${v.nodes[0].failureSummary.split("\n")[1]}`), []);
    };
    await check("home");
    await page.click(".sample");
    await page.waitForSelector("#recipe:not([hidden])");
    await check("recipe");
    if (await page.isVisible("#open-layout")) {
      await page.click("#open-layout");
      await check("layout");
      await page.keyboard.press("Escape");
      assert.equal(await page.isVisible("#layout"), false);
    }
    await page.goto(APP);
    await openSoup(page);
    await page.goto(APP);
    await check("recent");
    await page.evaluate(async () => {
      const [{ carryAddress }, { SAMPLE }, { DEFAULTS }] = await Promise.all(["carry", "sample", "sheet"].map((name) => import(`./js/${name}.js`)));
      location.href = carryAddress(location.href, SAMPLE, DEFAULTS);
    });
    await page.waitForSelector("#print:enabled");
    await check("print");
  }, { viewport, colorScheme, ...(viewport.width < 500 && { isMobile: true, hasTouch: true }) });

// ------------------------------------------------------------------ Running

mkdirSync(shots, { recursive: true });
const server = spawn(process.execPath, [join(import.meta.dirname, "..", "server.mjs")], { env: { ...process.env, PORT: port }, stdio: ["ignore", "pipe", "inherit"] });
await new Promise((ready, failed) => {
  server.stdout.once("data", ready);
  server.once("exit", () => failed(new Error(`Port ${port} may be in use`)));
});
const browser = await chromium.launch({ channel: "chrome" });
const queue = tests.filter(({ name }) => name.includes(only));
let failures = 0;
const work = async () => {
  for (let next; (next = queue.shift()); ) {
    const { name, run, options: { offline, ...options } } = next;
    const context = await browser.newContext({ serviceWorkers: offline ? "allow" : "block", ...options });
    context.setDefaultTimeout(8000);
    const errors = [];
    context.on("page", (page) => page.on("pageerror", (error) => errors.push(error.message)));
    context.on("console", (line) => /Content Security Policy/.test(line.text()) && errors.push(line.text()));
    try {
      const page = await context.newPage();
      await page.goto(APP);
      const note = await run(page, context);
      assert.deepEqual(errors, [], "errors on the page");
      console.log(`ok    ${name}${note ? ` (${note})` : ""}`);
    } catch (error) {
      failures++;
      console.log(`FAIL  ${name}\n    ${error.message.split("\n").slice(0, 14).join("\n    ")}`);
    }
    await context.close();
  }
};
await Promise.all(Array.from({ length: 4 }, work));
await browser.close();
server.kill();
console.log(failures ? `${failures} failed` : "all passed");
process.exitCode = failures ? 1 : 0;
