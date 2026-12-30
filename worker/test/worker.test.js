// Runs the Worker in Cloudflare's own runtime, on this computer, with a pretend internet. Nothing here goes online.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { convertV4MiniflareOptions, Miniflare, Response } from "miniflare";
import { checkLink, visitorKey } from "../src/links.js";

const SITE = "https://projects.skrabek.com";
const RECIPE = { "@type": "Recipe", name: "Toast", recipeIngredient: ["1 slice bread", "butter"], recipeInstructions: ["Toast it.", "Butter it."] };
const page = (data, body = "", head = "") => `<html><head><title>Page</title>${head}<script type="application/ld+json">${typeof data === "string" ? data : JSON.stringify(data)}</script></head><body>${body}</body></html>`;
const html = (body, init = {}) => new Response(body, { ...init, headers: { "content-type": "text/html; charset=utf-8", ...init.headers } });

let pages = {};
let visits = [];
const online = {};

function start(vars = {}, limits = {}) {
  const limiter = (namespace_id, limit) => ({ namespace_id, simple: { limit, period: 60 } });
  return new Miniflare(convertV4MiniflareOptions({
    modules: ["index.js", "extract.js", "links.js"].map((path) => ({ type: "ESModule", path, contents: readFileSync(`src/${path}`, "utf8") })),
    compatibilityDate: "2026-12-01",
    bindings: { ENABLED: "yes", ALLOWED_ORIGINS: SITE, BLOCKED_SITES: "left-out.com", ...vars },
    ratelimits: { PER_VISITOR: limiter("1", limits.visitor ?? 1000), PER_SITE: limiter("2", limits.site ?? 1000), TOTAL: limiter("3", limits.total ?? 1000) },
    outboundService(request) {
      visits.push(request);
      const answer = pages[request.url];
      return answer ? answer(request) : html("gone", { status: 404 });
    },
  }));
}

async function ask(url, { worker = online.main, origin = SITE, ip = "203.0.113.5", method = "POST", body = JSON.stringify({ url }) } = {}) {
  const headers = { "CF-Connecting-IP": ip, ...(origin && { Origin: origin }) };
  const response = await worker.dispatchFetch("https://recipe-printer.test.workers.dev/", { method, headers, ...(method === "POST" && { body }) });
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text.startsWith("{") ? JSON.parse(text) : text };
}
const reason = async (url, options) => (await ask(url, options)).body.reason;

before(() => { online.main = start(); });
beforeEach(() => { pages = {}; visits = []; });
after(() => Promise.all(Object.values(online).map((worker) => worker.dispose())));

test("returns a recipe, and only recipe fields", async () => {
  pages["https://food.com/toast"] = () => html(page({ "@graph": [{ "@type": "WebSite", name: "Food Site" }, { ...RECIPE, secret: "no", review: [{ text: "nice" }] }] }, "<p>My life story</p>"));
  const { status, headers, body } = await ask("https://food.com/toast#comments");
  assert.equal(status, 200);
  assert.equal(headers.get("cache-control"), "no-store");
  assert.equal(headers.get("access-control-allow-origin"), SITE);
  assert.deepEqual(body, { ok: true, url: "https://food.com/toast", siteName: "Food Site", recipe: { name: "Toast", author: [], recipeIngredient: ["1 slice bread", "butter"], recipeInstructions: ["Toast it.", "Butter it."] }, groups: [], notes: [] });
});

test("reads sections, times, people, pictures and nutrition", async () => {
  pages["https://food.com/chicken"] = () => html(page({ "@graph": [
    { "@type": ["Recipe", "NewsArticle"], name: "Lemon &amp; Herb Chicken", author: { "@id": "#/person/1" }, image: [{ url: "/a.jpg" }], recipeYield: ["4", "4 servings"], prepTime: "PT15M",
      recipeIngredient: ["2 lemons"], nutrition: { "@type": "NutritionInformation", calories: "420 kcal", fatContent: "" },
      recipeInstructions: [{ "@type": "HowToSection", name: "Marinade", itemListElement: [{ "@type": "HowToStep", text: "Zest." }, { "@type": "HowToStep", name: "Mix." }] }, { "@type": "HowToStep", text: "Roast." }] },
    { "@type": "Person", "@id": "#/person/1", name: "Ana Cook" }] }, "", '<meta content="Weeknight Kitchen" property="og:site_name">'));
  const { body } = await ask("https://food.com/chicken");
  assert.equal(body.siteName, "Weeknight Kitchen");
  assert.deepEqual(body.recipe, { name: "Lemon &amp; Herb Chicken", recipeYield: ["4", "4 servings"], prepTime: "PT15M", author: ["Ana Cook"], image: "https://food.com/a.jpg", recipeIngredient: ["2 lemons"],
    recipeInstructions: [{ name: "Marinade", steps: ["Zest.", "Mix."] }, "Roast."], nutrition: { calories: "420 kcal" } });
});

test("copes with line breaks inside the data", async () => {
  pages["https://food.com/soup"] = () => html(page('{"@type":"Recipe","name":"Soup","description":"one\ntwo","recipeIngredient":["water"],"recipeInstructions":"Boil."}'));
  assert.equal((await ask("https://food.com/soup")).body.recipe.description, "one two");
});

test("falls back to microdata", async () => {
  pages["https://food.com/pancakes"] = () => html(`<html><body><div itemscope itemtype="http://schema.org/Recipe"><h1 itemprop="name">Pancakes</h1><meta itemprop="totalTime" content="PT20M">
    <span itemprop="recipeYield">8 pancakes</span><ul><li itemprop="recipeIngredient">1 cup flour</li><li itemprop="recipeIngredient">1 egg</li></ul><ol itemprop="recipeInstructions"><li>Whisk.</li><li>Fry.</li></ol></div><p itemprop="name">Someone else</p></body></html>`);
  const { recipe } = (await ask("https://food.com/pancakes")).body;
  assert.deepEqual(recipe, { name: "Pancakes", totalTime: "PT20M", recipeYield: ["8 pancakes"], author: [], recipeIngredient: ["1 cup flour", "1 egg"], recipeInstructions: ["Whisk.", "Fry."] });
});

test("finds ingredient headings and notes from WP Recipe Maker and Tasty Recipes", async () => {
  const data = { ...RECIPE, recipeIngredient: ["beef", "cumin", "limes"] };
  pages["https://food.com/tacos"] = () => html(page(data, `<div class="wprm-recipe-ingredient-group"><h4 class="wprm-recipe-group-name x">Filling</h4><ul><li class="wprm-recipe-ingredient">beef</li><li class="wprm-recipe-ingredient">cumin</li></ul></div>
    <div class="wprm-recipe-ingredient-group"><h4 class="wprm-recipe-group-name">To serve</h4><ul><li class="wprm-recipe-ingredient">limes</li></ul></div><div class="wprm-recipe-notes"><p>* Freezes <b>well</b>.</p><p>Use chuck.</p></div>`));
  const wprm = (await ask("https://food.com/tacos")).body;
  assert.deepEqual(wprm.groups, [{ name: "Filling", count: 2 }, { name: "To serve", count: 1 }]);
  assert.deepEqual(wprm.notes, ["Freezes well.", "Use chuck."]);
  pages["https://food.com/tasty"] = () => html(page(data, `<div class="tasty-recipes-ingredients"><h4>Filling</h4><ul><li>beef</li><li>cumin</li></ul><h4>To serve</h4><ul><li>limes</li></ul></div>`));
  assert.deepEqual((await ask("https://food.com/tasty")).body.groups, wprm.groups);
  // Headings that don't account for every ingredient are dropped.
  pages["https://food.com/odd"] = () => html(page({ ...data, recipeIngredient: ["beef"] }, `<div class="tasty-recipes-ingredients"><h4>A</h4><ul><li>beef</li></ul><h4>B</h4><ul><li>cumin</li></ul></div>`));
  assert.deepEqual((await ask("https://food.com/odd")).body.groups, []);
});

test("reads pages in older character sets", async () => {
  const bytes = Buffer.from(page({ ...RECIPE, name: "Crème brûlée" }), "latin1");
  pages["https://food.com/creme"] = () => new Response(bytes, { headers: { "content-type": "text/html; charset=iso-8859-1" } });
  assert.equal((await ask("https://food.com/creme")).body.recipe.name, "Crème brûlée");
});

test("asks once, under its own name, and takes no for an answer", async () => {
  pages["https://food.com/check"] = () => html("<title>Just a moment...</title>", { status: 403, headers: { "cf-mitigated": "challenge" } });
  assert.equal(await reason("https://food.com/check"), "refused");
  assert.equal(visits.length, 1);
  assert.match(visits[0].headers.get("user-agent"), /^RecipePrinter\//);
  assert.equal(visits[0].headers.get("cookie"), null);
  for (const [status, expected] of [[401, "refused"], [402, "refused"], [429, "refused"], [404, "not-found"], [410, "not-found"], [500, "site-error"]]) {
    pages["https://food.com/status"] = () => html("no", { status });
    assert.equal(await reason("https://food.com/status"), expected, String(status));
  }
});

test("follows three redirects at most, and checks each one", async () => {
  const to = (location) => () => new Response(null, { status: 301, headers: { location } });
  pages["https://food.com/1"] = to("/2");
  pages["https://food.com/2"] = to("https://www.food.com/3");
  pages["https://www.food.com/3"] = to("https://www.food.com/4");
  pages["https://www.food.com/4"] = () => html(page(RECIPE));
  assert.equal((await ask("https://food.com/1")).body.url, "https://www.food.com/4");
  pages["https://food.com/0"] = to("/1");
  assert.equal(await reason("https://food.com/0"), "unreachable");
  visits = [];
  for (const target of ["http://127.0.0.1/", "http://169.254.169.254/latest/meta-data", "http://[::1]/", "file:///etc/passwd", "http://router.local/", "https://food.com:8443/"]) {
    pages["https://food.com/trick"] = to(target);
    assert.equal(await reason("https://food.com/trick"), "bad-link", target);
  }
  assert.equal(visits.length, 6, "only the first address was visited each time");
  pages["https://food.com/away"] = to("https://www.left-out.com/r");
  assert.equal(await reason("https://food.com/away"), "left-out");
});

test("refuses links that aren't public web pages, without visiting them", async () => {
  for (const link of ["", "soup", "ftp://food.com/a", "javascript:alert(1)", "http://localhost/", "http://10.0.0.1/", "http://2130706433/", "http://0x7f.1/", "http://0177.0.0.1/", "http://[::ffff:127.0.0.1]/", "http://127.0.0.1./", "http://intranet/", "http://db.internal/", "http://db.internal./", "https://me:pw@food.com/", "https://food.com:22/", "https://recipe-printer.test.workers.dev/", `https://food.com/${"a".repeat(3000)}`, 7, null])
    assert.equal(await reason(link), "bad-link", String(link).slice(0, 60));
  assert.equal(await reason("https://left-out.com/r"), "left-out");
  assert.equal(visits.length, 0);
  assert.equal(checkLink("https://food.com:443/a#b").href, "https://food.com/a");
  assert.equal(checkLink("https://notleft-out.com/").hostname, "notleft-out.com");
});

test("refuses files, huge pages and pages with no recipe", async () => {
  pages["https://food.com/pdf"] = () => new Response("x", { headers: { "content-type": "application/pdf" } });
  assert.equal(await reason("https://food.com/pdf"), "not-a-page");
  pages["https://food.com/huge"] = () => html("x".repeat(5 * 1024 * 1024 + 1));
  assert.equal(await reason("https://food.com/huge"), "too-big");
  // No length given, so it has to notice while reading.
  pages["https://food.com/unsaid"] = () => {
    let left = 24;
    return html(new ReadableStream({ pull: (stream) => (left-- ? stream.enqueue(new Uint8Array(256 * 1024)) : stream.close()) }));
  };
  assert.equal(await reason("https://food.com/unsaid"), "too-big");
  pages["https://food.com/news"] = () => html(page({ "@type": "Article", name: "News" }));
  assert.equal(await reason("https://food.com/news"), "no-recipe");
});

test("gives up on a slow site after ten seconds", { timeout: 20_000 }, async () => {
  pages["https://food.com/slow"] = () => new Promise((done) => setTimeout(() => done(html(page(RECIPE))), 13_000).unref());
  const began = Date.now();
  assert.equal(await reason("https://food.com/slow"), "too-slow");
  assert.ok(Date.now() - began < 12_000);
});

test("only answers the app's own site", async () => {
  for (const origin of [null, "https://evil.example", "https://projects.skrabek.com.evil.example", "null"]) {
    const { status, headers } = await ask("https://food.com/toast", { origin });
    assert.equal(status, 403);
    assert.equal(headers.get("access-control-allow-origin"), null);
  }
  assert.equal((await ask("", { method: "OPTIONS" })).status, 204);
  assert.equal((await ask("", { method: "GET" })).status, 405);
  assert.equal(await reason("", { body: "not json" }), "bad-request");
  assert.equal(await reason("", { body: "x".repeat(10_000) }), "bad-request");
  assert.equal(visits.length, 0);
});

test("limits each visitor, each site and everyone together", async () => {
  for (const host of ["a.com", "b.com", "c.com"]) pages[`https://${host}/`] = () => html(page(RECIPE));
  online.visitor = start({}, { visitor: 2 });
  const visitor = { worker: online.visitor };
  assert.deepEqual([await reason("https://a.com/", visitor), await reason("https://b.com/", visitor), await reason("https://c.com/", visitor)], [undefined, undefined, "busy"]);
  assert.equal(await reason("https://a.com/", { ...visitor, ip: "203.0.113.6" }), undefined);
  online.site = start({}, { site: 1 });
  const site = { worker: online.site };
  assert.deepEqual([await reason("https://a.com/", site), await reason("https://a.com/", { ...site, ip: "203.0.113.7" }), await reason("https://b.com/", site)], [undefined, "busy", undefined]);
  online.total = start({}, { total: 1 });
  const total = { worker: online.total };
  assert.deepEqual([await reason("https://a.com/", total), await reason("https://b.com/", { ...total, ip: "203.0.113.8" })], [undefined, "busy"]);
});

test("counts an IPv6 home as one visitor", () => {
  assert.equal(visitorKey("2001:db8:1:2:aaaa::1"), visitorKey("2001:0db8:0001:0002:bbbb:cccc:dddd:eeee"));
  assert.notEqual(visitorKey("2001:db8:1:2::1"), visitorKey("2001:db8:1:3::1"));
  assert.equal(visitorKey("2001:db8::1"), "2001:db8:0:0");
  assert.equal(visitorKey("203.0.113.5"), "203.0.113.5");
});

test("has an off switch", async () => {
  online.off = start({ ENABLED: "no" });
  const { status, body } = await ask("https://food.com/toast", { worker: online.off });
  assert.deepEqual([status, body.reason, visits.length], [503, "off", 0]);
});
