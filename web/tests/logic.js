// The Android app's unit tests, for the JavaScript versions. run.mjs runs these inside a real browser.
import { convertIngredient, convertText, humanizeDuration, scaleIngredient, scaleServings, splitQuantity } from "../js/amounts.js";
import { carryAddress, readCarried } from "../js/carry.js";
import { findLink, fromBookmark, fromDocument, fromHelper } from "../js/parse.js";
import { SAMPLE } from "../js/sample.js";
import { DEFAULTS, pageRule, sheetHtml } from "../js/sheet.js";

const same = (actual, expected) => {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== b) throw new Error(`expected ${b}\n      but got ${a}`);
};
const has = (text, part, wanted = true) => {
  if (text.includes(part) !== wanted) throw new Error(`${wanted ? "missing" : "should not contain"}: ${part}`);
};
const page = (head, body = "") => new DOMParser().parseFromString(`<html><head><title>Page</title>${head}</head><body>${body}</body></html>`, "text/html");
const ld = (json) => `<script type="application/ld+json">${typeof json === "string" ? json : JSON.stringify(json)}</script>`;
const metric = (line, factor = 1) => convertIngredient(line, factor, "metric");
const us = (line, factor = 1) => convertIngredient(line, factor, "us");
const original = (line, factor) => convertIngredient(line, factor, "original");
const names = (list) => list.map((item) => item.name);

export const tests = {
  "durations"() {
    same(humanizeDuration("PT45M"), "45 min");
    same(humanizeDuration("PT90M"), "1 hr 30 min");
    same(humanizeDuration("pt2h"), "2 hr");
    same(humanizeDuration("P1DT4H"), "1 day 4 hr");
    same(humanizeDuration("PT0M"), null);
    same(humanizeDuration(""), null);
    same(humanizeDuration("about 20 minutes"), "about 20 minutes");
  },
  "finds links in shared text"() {
    same(findLink("Great soup!\nhttps://x.com/r/1"), "https://x.com/r/1");
    same(findLink("see (https://x.com/a?b=1)."), "https://x.com/a?b=1");
    same(findLink("www.food.com/recipe/5"), "https://www.food.com/recipe/5");
    same(findLink("chicken soup"), null);
  },
  "splits leading quantity"() {
    same(splitQuantity("1 ½ cups flour"), { quantity: "1 ½", rest: "cups flour" });
    same(splitQuantity("2-3 cloves garlic"), { quantity: "2-3", rest: "cloves garlic" });
    same(splitQuantity("Salt, to taste"), { quantity: "", rest: "Salt, to taste" });
    same(splitQuantity("2 tomatoes"), { quantity: "2", rest: "tomatoes" });
  },
  "scales quantities to kitchen fractions"() {
    same(scaleIngredient("1 ½ cups flour", 2), "3 cups flour");
    same(scaleIngredient("1½ cup milk", 0.5), "¾ cup milk");
    same(scaleIngredient("1/3 tsp salt", 3), "1 tsp salt");
    same(scaleIngredient("2-3 cloves garlic", 2), "4–6 cloves garlic");
    same(scaleIngredient("1 (14 oz) can tomatoes", 2), "2 (14 oz) can tomatoes");
    same(scaleIngredient("1.5 kg potatoes", 0.5), "0.75 kg potatoes");
    same(scaleIngredient("1,000 g water", 2), "1,000 g water");
    same(scaleIngredient("Salt", 2), "Salt");
    same(scaleIngredient("1 eggs", 2), "2 eggs");
  },
  "scales servings"() {
    same(scaleServings("4 servings", 2), "8 servings");
    same(scaleServings("Serves 4", 0.5), "Serves 2");
    same(scaleServings("1 loaf", 1), "1 loaf");
  },
  "converts US ingredients to metric"() {
    same(metric("1 cup whole milk"), "240 ml whole milk");
    same(metric("1 ½ cups water"), "360 ml water");
    same(metric("1 lb ground beef"), "450 g ground beef");
    same(metric("3 lbs pork shoulder"), "1.35 kg pork shoulder");
    same(metric("2-3 cups stock"), "480–720 ml stock");
    same(metric("2 tsp salt"), "2 tsp salt"); // spoons are metric-friendly
    same(metric("1 (14 oz) can tomatoes"), "1 (400 g) can tomatoes");
    same(metric("2 large eggs"), "2 large eggs");
  },
  "weighs common dry ingredients in metric"() {
    same(metric("1 ½ cups all-purpose flour"), "180 g all-purpose flour");
    same(metric("½ cup granulated sugar"), "100 g granulated sugar");
    same(metric("1 cup unsalted butter, softened"), "230 g unsalted butter, softened");
    same(metric("1 cup buttermilk"), "240 ml buttermilk");
    same(metric("1 cup sugar snap peas"), "240 ml sugar snap peas");
    same(metric("2 tbsp flour"), "2 tbsp flour");
    same(metric("1 ½ cups bread flour", 2), "360 g bread flour");
  },
  "converts metric ingredients to US"() {
    same(us("250 ml milk"), "1 cup milk");
    same(us("30 ml oil"), "2 tbsp oil");
    same(us("5ml vanilla"), "1 tsp vanilla");
    same(us("450 g chicken thighs"), "1 lb chicken thighs");
    same(us("100g chocolate"), "3½ oz chocolate");
    same(us("1 kg potatoes"), "2¼ lb potatoes");
    same(us("1 litre water"), "4¼ cups water");
  },
  "keeps the stated equivalent that matches the chosen units"() {
    same(metric("3 cups (360g) bread flour"), "360 g bread flour");
    same(us("3 cups (360g) bread flour"), "3 cups bread flour");
    same(metric("1 cup / 240 ml buttermilk"), "240 ml buttermilk");
  },
  "batch scaling applies to the leading amount and its equivalent only"() {
    same(original("3 cups (360g) flour", 2), "6 cups (720 g) flour");
    same(original("1 (14 oz) can tomatoes", 2), "2 (14 oz) can tomatoes");
    same(metric("1 cup milk", 2), "480 ml milk");
    same(original("1 ½ cups sugar", 0.5), "¾ cup sugar");
    same(us("225 g beef", 2), "1 lb beef");
  },
  "converts oven temperatures in text"() {
    same(convertText("Heat the oven to 350°F.", "metric"), "Heat the oven to 180°C.");
    same(convertText("Bake at 200°C for 20 min.", "us"), "Bake at 400°F for 20 min.");
    same(convertText("Heat to 425°F (220°C) and roast.", "metric"), "Heat to 220°C and roast.");
    same(convertText("Heat to 425°F (220°C) and roast.", "us"), "Heat to 425°F and roast.");
    same(convertText("Heat to 375 degrees F.", "metric"), "Heat to 190°C.");
    same(convertText("Add 1 cup water.", "metric"), "Add 240 ml water.");
    same(convertText("Use a 9x13-inch pan.", "metric"), "Use a 9x13-inch pan.");
  },
  "reads Yoast-style data with sections, durations and nutrition"() {
    const r = fromDocument(page(`<meta property="og:site_name" content="Weeknight Kitchen">${ld(`{"@context":"https://schema.org","@graph":[
      {"@type":"WebSite","name":"Fallback Name"},
      {"@type":["Recipe","NewsArticle"],"name":"Lemon &amp; Herb Chicken","description":"Bright, <em>quick</em> roast chicken.",
       "author":[{"@type":"Person","name":"Ana Cook"}],"image":["https://example.com/a.jpg","https://example.com/b.jpg"],
       "recipeYield":["4","4 servings"],"prepTime":"PT15M","cookTime":"PT1H5M","totalTime":"P0DT1H20M","recipeCategory":["Dinner"],"recipeCuisine":"Mediterranean",
       "recipeIngredient":["2 lemons","1&nbsp;½ tsp salt"],
       "recipeInstructions":[{"@type":"HowToSection","name":"Marinade","itemListElement":[{"@type":"HowToStep","text":"Zest the lemons."},{"@type":"HowToStep","text":"Mix with salt."}]},
         {"@type":"HowToSection","name":"Roast","itemListElement":[{"@type":"HowToStep","text":"Roast 1 hour."}]}],
       "nutrition":{"@type":"NutritionInformation","calories":"420 kcal","proteinContent":"38 g","fatContent":""}}]}`)}`), "https://example.com/chicken");
    const { ingredientGroups, instructionSections, nutrition, notes, sourceUrl, ...facts } = r;
    same(facts, { title: "Lemon & Herb Chicken", siteName: "Weeknight Kitchen", description: "Bright, quick roast chicken.", author: "Ana Cook", imageUrl: "https://example.com/a.jpg", servings: "4 servings", prepTime: "15 min", cookTime: "1 hr 5 min", totalTime: "1 hr 20 min", category: "Dinner", cuisine: "Mediterranean" });
    same(ingredientGroups, [{ name: null, items: ["2 lemons", "1 ½ tsp salt"] }]);
    same(instructionSections, [{ name: "Marinade", steps: ["Zest the lemons.", "Mix with salt."] }, { name: "Roast", steps: ["Roast 1 hour."] }]);
    same(nutrition, [{ label: "Calories", value: "420 kcal" }, { label: "Protein", value: "38 g" }]);
  },
  "reads a method in one string with numbered lines"() {
    const r = fromDocument(page(ld([{ "@type": "Recipe", name: "Toast", recipeIngredient: ["1 slice bread"], recipeInstructions: "1. Toast the bread.\n2. Butter it." }])), "https://example.com/toast");
    same(r.instructionSections[0].steps, ["Toast the bread.", "Butter it."]);
    same(r.siteName, "example.com");
  },
  "tolerates raw line breaks inside the data"() {
    const r = fromDocument(page(ld('{"@type":"Recipe","name":"Soup",\n"description":"Line one\nline two","recipeIngredient":["water"],"recipeInstructions":["Boil."]}')), "https://example.com/soup");
    same(r.description, "Line one line two");
  },
  "falls back to microdata"() {
    const r = fromDocument(page("", `<div itemscope itemtype="http://schema.org/Recipe"><h1 itemprop="name">Pancakes</h1><meta itemprop="totalTime" content="PT20M"><span itemprop="recipeYield">8 pancakes</span>
      <ul><li itemprop="recipeIngredient">1 cup flour</li><li itemprop="recipeIngredient">1 egg</li></ul><ol itemprop="recipeInstructions"><li>Whisk.</li><li>Fry.</li></ol></div>`), "https://example.com/pancakes");
    same([r.title, r.totalTime, r.servings], ["Pancakes", "20 min", "8 pancakes"]);
    same(r.ingredientGroups[0].items, ["1 cup flour", "1 egg"]);
    same(r.instructionSections[0].steps, ["Whisk.", "Fry."]);
  },
  "borrows WP Recipe Maker ingredient headings and notes"() {
    const r = fromDocument(page(ld({ "@type": "Recipe", name: "Tacos", recipeIngredient: ["1 lb beef", "1 tsp cumin", "2 limes"], recipeInstructions: ["Cook."] }), `
      <div class="wprm-recipe-ingredient-group"><h4 class="wprm-recipe-group-name">Filling</h4><ul><li class="wprm-recipe-ingredient">1 lb beef</li><li class="wprm-recipe-ingredient">1 tsp cumin</li></ul></div>
      <div class="wprm-recipe-ingredient-group"><h4 class="wprm-recipe-group-name">To serve</h4><ul><li class="wprm-recipe-ingredient">2 limes</li></ul></div>
      <div class="wprm-recipe-notes"><p>Freezes well.</p><p>Use chuck.</p></div>`), "https://example.com/tacos");
    same(names(r.ingredientGroups), ["Filling", "To serve"]);
    same(r.ingredientGroups[1].items, ["2 limes"]);
    same(r.notes, ["Freezes well.", "Use chuck."]);
  },
  "resolves author references and strips note bullets"() {
    const r = fromDocument(page(ld({ "@graph": [{ "@type": "Recipe", name: "Rice", author: { "@id": "#/person/1" }, recipeIngredient: ["1 cup rice"], recipeInstructions: ["Cook."] }, { "@type": "Person", "@id": "#/person/1", name: "Beth M" }] }), '<div class="wprm-recipe-notes"><p>* Rinse first.</p></div>'), "https://example.com/rice");
    same([r.author, r.notes], ["Beth M", ["Rinse first."]]);
  },
  "returns nothing when the page has no recipe"() {
    same(fromDocument(page(ld({ "@type": "Article", name: "News" })), "https://example.com/news"), null);
  },
  "reads the helper's answer"() {
    const answer = { url: "https://example.com/t", siteName: "Example", recipe: { name: "Tacos", recipeIngredient: ["1 lb beef", "2 limes"], recipeInstructions: [{ name: "Cook", steps: ["Brown the beef."] }, "Serve."] }, groups: [{ name: "Filling", count: 1 }, { name: "To serve", count: 1 }], notes: ["* Freezes well."] };
    const r = fromHelper(answer);
    same(names(r.ingredientGroups), ["Filling", "To serve"]);
    same(r.instructionSections, [{ name: "Cook", steps: ["Brown the beef."] }, { name: null, steps: ["Serve."] }]);
    same(r.notes, ["Freezes well."]);
    same(fromHelper({ ...answer, url: "javascript:alert(1)" }), null);
  },
  "refuses odd data from a crafted address"() {
    same(fromBookmark({}), null);
    same(fromBookmark({ url: "javascript:alert(1)", data: [] }), null);
    same(fromBookmark({ url: "https://x.com/", data: [5, null, "{", "null", "[]"], parts: 7 }), null);
  },
  "escapes recipe text and scales quantities on the page"() {
    const html = sheetHtml({ ...SAMPLE, title: 'Fish <script>alert(1)</script> & "Chips"' }, { ...DEFAULTS, batch: 2 });
    has(html, "<script>alert", false);
    has(html, "Fish &lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Chips&quot;");
    has(html, '<span class="qty">3</span> cups bread flour');
    has(html, "2× batch");
    has(html, "8 servings (2×)");
  },
  "binder margin widens the left page margin"() {
    has(pageRule(SAMPLE, { ...DEFAULTS, binder: true }), "margin: 0.5in 0.5in 0.65in 1in;");
    has(sheetHtml(SAMPLE, { ...DEFAULTS, binder: true }), 'class="punch-hole"');
    has(pageRule(SAMPLE, { ...DEFAULTS, binder: false }), "margin: 0.5in 0.55in 0.65in 0.55in;");
    has(sheetHtml(SAMPLE, { ...DEFAULTS, binder: false }), 'class="punch-hole"', false);
  },
  "a recipe carried to Safari arrives unchanged"() {
    const options = { ...DEFAULTS, batch: 2, units: "metric", size: "large", notes: false };
    const { hash } = new URL(carryAddress("https://x.example/app/", SAMPLE, options));
    const arrived = readCarried(hash);
    same(arrived.options, options);
    same(sheetHtml(arrived.recipe, options), sheetHtml(SAMPLE, options));
  },
  "a damaged or made-up carried recipe does no harm"() {
    const read = (sent) => readCarried(`#print=${encodeURIComponent(JSON.stringify(sent))}`);
    same(readCarried("#recipe=sample"), null);
    same(readCarried("#print=%7Bhalf"), null);
    same(readCarried("#print=%"), null);
    same(read(null), null);
    same(read({ recipe: { title: "Soup", sourceUrl: "javascript:alert(1)" } }), null);
    const odd = read({ recipe: { title: "<img src=x>", sourceUrl: "https://a.example/", servings: 4, notes: "no", ingredientGroups: [null, { items: [1, "salt"] }], instructionSections: 7 }, options: { size: "constructor", units: "x", batch: 99, notes: "yes" } });
    same(odd.options, DEFAULTS);
    has(sheetHtml(odd.recipe, odd.options), "salt");
    has(sheetHtml(odd.recipe, odd.options), "<img", false);
  },
  "a title can't break out of the footer"() {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(pageRule({ ...SAMPLE, title: 'A "quoted" \\ title</style>; } body { display: none }\nx' }, DEFAULTS));
    same(sheet.cssRules.length, 1);
    same(sheet.cssRules[0].constructor.name, "CSSPageRule");
  },
};
