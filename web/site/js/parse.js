// Finds a recipe in a page. Ported from RecipeParser.kt in the Android app.
//
// A page comes in one of three ways, and all of them end up in the same place:
//   fromDocument(document, url)   a whole page
//   fromBookmark(data)            the parts the "Print this recipe" button picked up (bookmark.js)
//   fromHelper(answer)            what the link box's helper sent back (../../worker)
// Everything in them was written by someone else, so it is cleaned to plain text here and escaped again in sheet.js.
import { humanizeDuration } from "./amounts.js";

/** @returns {object|null} a recipe: title, sourceUrl, siteName, description, author, imageUrl, servings, times, ingredientGroups, instructionSections, notes, nutrition */
export function fromDocument(doc, url) {
  return find({
    url,
    title: doc.title,
    siteName: doc.querySelector('meta[property="og:site_name"]')?.getAttribute("content"),
    image: doc.querySelector('meta[property="og:image"], meta[name="twitter:image"]')?.getAttribute("content"),
    data: [...doc.querySelectorAll('script[type*="ld+json"]')].map((script) => script.textContent),
    parts: doc,
  });
}

export function fromBookmark(data) {
  const text = (value) => (typeof value === "string" ? value : "");
  if (!isWebAddress(data?.url)) return null;
  return find({
    url: data.url,
    title: text(data.title),
    siteName: text(data.site),
    image: text(data.image),
    data: Array.isArray(data.data) ? data.data.filter((item) => typeof item === "string") : [],
    parts: new DOMParser().parseFromString(text(data.parts), "text/html"), // inert: no scripts run and nothing loads
  });
}

export function fromHelper(answer) {
  if (!isWebAddress(answer?.url) || !answer.recipe) return null;
  const steps = answer.recipe.recipeInstructions ?? [];
  // The helper has already separated the steps. Only a method sent as one string still needs splitting.
  const separate = steps.length > 1;
  const asStep = (step) => (typeof step !== "string" ? { "@type": "HowToSection", name: step.name, itemListElement: step.steps.map((text) => ({ text })) } : separate ? { text: step } : step);
  const node = { ...answer.recipe, recipeInstructions: steps.map(asStep) };
  const recipe = fromNode(node, node, { url: answer.url, title: "", siteName: answer.siteName });
  if (!hasContent(recipe)) return null;
  const items = recipe.ingredientGroups.flatMap((group) => group.items);
  const groups = answer.groups ?? [];
  if (groups.length && groups.reduce((sum, group) => sum + group.count, 0) === items.length) {
    let at = 0;
    recipe.ingredientGroups = groups.map(({ name, count }) => ({ name: clean(name) || null, items: items.slice(at, (at += count)) }));
  }
  recipe.notes = tidyNotes((answer.notes ?? []).map(clean));
  return recipe;
}

function find(page) {
  const recipe = fromJsonLd(page) ?? fromMicrodata(page);
  return recipe && hasContent(recipe) ? addFromPlugins(recipe, page.parts) : null;
}

const hasContent = (recipe) => recipe.ingredientGroups.length > 0 || recipe.instructionSections.length > 0;

// ------------------------------------------------------------------ JSON-LD

function fromJsonLd(page) {
  for (const raw of page.data) {
    const root = parseJson(raw.trim());
    const node = findRecipe(root);
    if (node) return fromNode(node, root, page);
  }
  return null;
}

function parseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    try {
      return JSON.parse(raw.replace(/[\u0000-\u001f]/g, " ")); // some sites put raw line breaks inside strings
    } catch {
      return null;
    }
  }
}

function findRecipe(value, depth = 0) {
  if (!value || typeof value !== "object" || depth > 8) return null;
  if (Array.isArray(value)) return first(value, (item) => findRecipe(item, depth + 1));
  if (strings(value["@type"]).some((type) => type.split(/[/:]/).pop().toLowerCase() === "recipe")) return value;
  return first(["@graph", "mainEntity", "mainEntityOfPage", "itemListElement", "item"], (key) => findRecipe(value[key], depth + 1));
}

function fromNode(node, root, page) {
  const ingredients = strings(node.recipeIngredient ?? node.ingredients).map(clean).filter(Boolean);
  const joined = (value) => [...new Set(strings(value).map(clean))].filter(Boolean).slice(0, 2).join(", ") || null;
  return {
    title: clean(text(node.name) ?? text(node.headline) ?? page.title) || "Untitled recipe",
    sourceUrl: page.url,
    siteName: clean(page.siteName) || names(node.publisher?.name) || websiteName(root) || new URL(page.url).hostname.replace(/^www\./, ""),
    description: clean(text(node.description)) || null,
    author: names(node.author, root),
    imageUrl: absolute(image(node.image) ?? page.image, page.url),
    servings: servings(node.recipeYield),
    prepTime: humanizeDuration(text(node.prepTime)),
    cookTime: humanizeDuration(text(node.cookTime)),
    totalTime: humanizeDuration(text(node.totalTime)),
    category: joined(node.recipeCategory),
    cuisine: joined(node.recipeCuisine),
    ingredientGroups: ingredients.length ? [{ name: null, items: ingredients }] : [],
    instructionSections: instructions(node.recipeInstructions),
    notes: [],
    nutrition: nutrition(node.nutrition),
  };
}

function instructions(value) {
  const sections = [];
  let loose = [];
  const flush = () => {
    if (loose.length) sections.push({ name: null, steps: loose });
    loose = [];
  };
  const stepsOf = (item) => {
    if (item == null) return [];
    if (Array.isArray(item)) return item.flatMap(stepsOf);
    if (typeof item !== "object") return splitMethod(String(item));
    if (item.itemListElement != null) return stepsOf(item.itemListElement);
    return [clean(text(item.text) ?? text(item.name) ?? text(item.description))].filter(Boolean);
  };
  const visit = (item) => {
    if (Array.isArray(item)) item.forEach(visit);
    else if (item && typeof item === "object" && strings(item["@type"]).some((type) => type.endsWith("HowToSection"))) {
      flush();
      const steps = stepsOf(item.itemListElement);
      if (steps.length) sections.push({ name: clean(text(item.name)) || null, steps });
    } else loose.push(...stepsOf(item));
  };
  visit(value);
  flush();
  return sections;
}

/** A method in one string is either HTML, or plain text with a step on each line. */
function splitMethod(raw) {
  if (raw.includes("<")) {
    const blocks = [...new DOMParser().parseFromString(raw, "text/html").querySelectorAll("li, p")].map(textIn).filter(Boolean);
    if (blocks.length) return blocks;
  }
  return raw.split(/\r?\n+/).map(clean).filter(Boolean).map((step) => step.replace(/^(?:step\s*)?\d+[.):]\s+/i, ""));
}

const NUTRITION = { calories: "Calories", fatContent: "Fat", saturatedFatContent: "Sat. fat", carbohydrateContent: "Carbs", fiberContent: "Fiber", sugarContent: "Sugar", proteinContent: "Protein", sodiumContent: "Sodium" };

function nutrition(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.entries(NUTRITION).map(([key, label]) => ({ label, value: clean(text(value[key])) })).filter((fact) => /\d/.test(fact.value));
}

/** Sites often publish ["4", "4 servings"]; the one with words is better. */
function servings(value) {
  const options = strings(value).map(clean).filter(Boolean);
  return options.find((option) => /\p{L}/u.test(option)) ?? options[0] ?? null;
}

function image(value) {
  if (Array.isArray(value)) return first(value, image);
  if (value && typeof value === "object") return text(value.url) ?? text(value.contentUrl) ?? text(value["@id"]);
  return text(value);
}

function names(value, root) {
  const list = [value].flat(3).map((who) => (who && typeof who === "object" ? text(who.name) ?? text(lookUp(root, who["@id"])?.name) : text(who)));
  return [...new Set(list.map(clean))].filter((name) => name && !name.startsWith("http")).join(", ") || null;
}

/** Yoast and others write the author as {"@id": "..."} and describe the person elsewhere. */
function lookUp(value, id, depth = 0) {
  if (!id || !value || typeof value !== "object" || depth > 6) return null;
  if (!Array.isArray(value) && value["@id"] === id && value.name) return value;
  return first(Object.values(value), (item) => lookUp(item, id, depth + 1));
}

function websiteName(root) {
  const graph = Array.isArray(root?.["@graph"]) ? root["@graph"] : [];
  return clean(text(graph.find((node) => strings(node?.["@type"]).some((type) => type === "WebSite" || type === "Organization"))?.name)) || null;
}

// ---------------------------------------------------------------- Microdata

function fromMicrodata(page) {
  const scope = page.parts.querySelector('[itemtype*="schema.org/recipe" i]');
  if (!scope) return null;
  const all = (name) => [...scope.querySelectorAll(`[itemprop~="${name}"]`)];
  const valueOf = (element) => clean(element?.getAttribute("content") || element?.getAttribute("datetime")) || (element ? textIn(element) : "");
  const one = (name) => valueOf(all(name)[0]) || null;
  const ingredients = [...all("recipeIngredient"), ...all("ingredients")].map(textIn).filter(Boolean);
  const steps = [...new Set(all("recipeInstructions").flatMap((element) => {
    const items = [...element.querySelectorAll('li, [itemprop~="text"], p')];
    return items.length ? items.map(textIn) : splitMethod(element.textContent);
  }))].filter(Boolean);
  const author = all("author")[0];
  const picture = all("image")[0];
  return {
    title: one("name") ?? (clean(page.title) || "Untitled recipe"),
    sourceUrl: page.url,
    siteName: clean(page.siteName) || new URL(page.url).hostname.replace(/^www\./, ""),
    description: one("description"),
    author: author ? textIn(author.querySelector('[itemprop~="name"]') ?? author) || null : null,
    imageUrl: absolute(picture?.getAttribute("src") || picture?.getAttribute("content") || page.image, page.url),
    servings: one("recipeYield"),
    prepTime: humanizeDuration(one("prepTime")),
    cookTime: humanizeDuration(one("cookTime")),
    totalTime: humanizeDuration(one("totalTime")),
    category: one("recipeCategory"),
    cuisine: one("recipeCuisine"),
    ingredientGroups: ingredients.length ? [{ name: null, items: ingredients }] : [],
    instructionSections: steps.length ? [{ name: null, steps }] : [],
    notes: [],
    nutrition: [],
  };
}

// ------------------------------------------------------------------ Plugins

/** WP Recipe Maker and Tasty Recipes show ingredient headings and notes on the page but leave them out of the data. */
function addFromPlugins(recipe, parts) {
  const items = recipe.ingredientGroups.flatMap((group) => group.items);
  const wprm = [...parts.querySelectorAll(".wprm-recipe-ingredient-group")].map((group) => ({
    name: textIn(group.querySelector(".wprm-recipe-group-name")) || null,
    count: [...group.querySelectorAll(".wprm-recipe-ingredient")].filter(textIn).length,
  }));
  const tasty = [...parts.querySelectorAll(".tasty-recipes-ingredients-body h4, .tasty-recipes-ingredients h4")].map((heading) => {
    let list = heading.nextElementSibling;
    while (list && list.tagName !== "UL" && list.tagName !== "OL") list = list.nextElementSibling;
    return { name: textIn(heading) || null, count: list ? [...list.querySelectorAll("li")].filter(textIn).length : 0 };
  });
  // Only trust headings that account for every ingredient.
  const groups = [wprm, tasty].map((list) => list.filter((group) => group.count)).find((list) => list.length > 1 && list.some((group) => group.name) && list.reduce((sum, group) => sum + group.count, 0) === items.length);
  if (groups) {
    let at = 0;
    recipe.ingredientGroups = groups.map(({ name, count }) => ({ name, items: items.slice(at, (at += count)) })); // the data's wording is usually cleaner
  }
  const notes = parts.querySelector(".wprm-recipe-notes, .tasty-recipes-notes-body, .tasty-recipes-notes, .recipe-notes");
  if (notes) {
    const blocks = [...notes.querySelectorAll("li, p")].map(textIn).filter(Boolean);
    recipe.notes = tidyNotes(blocks.length ? blocks : [textIn(notes)]);
  }
  return recipe;
}

const tidyNotes = (notes) => [...new Set(notes.map((note) => note.replace(/^[*•·\-–]\s*/, "")))].filter((note) => note && !/^notes$/i.test(note));

// ------------------------------------------------------------------ Helpers

function first(items, pick) {
  for (const item of items) {
    const found = pick(item);
    if (found) return found;
  }
  return null;
}

function text(value) {
  if (value == null) return null;
  if (Array.isArray(value)) return first(value, text);
  if (typeof value === "object") return text(value.name) ?? text(value.text) ?? text(value["@value"]);
  return String(value).trim() ? String(value) : null;
}

const strings = (value) => (Array.isArray(value) ? value.flatMap(strings) : [text(value)].filter((item) => item != null));

/** Decodes entities, drops tags and tidies spaces. Words in neighbouring blocks stay apart. */
function clean(raw) {
  let result = String(raw ?? "");
  if (/[&<]/.test(result)) {
    const spaced = result.replace(/<(script|style)\b[^]*?<\/\1>/gi, " ").replace(/<\/?(?:p|div|li|ul|ol|br|h\d|tr|td|section)\b[^>]*>/gi, " ");
    result = new DOMParser().parseFromString(spaced, "text/html").body.textContent;
  }
  return result.replace(/[\s\p{Z}]+/gu, " ").trim();
}

const textIn = (element) => (element ? clean(element.innerHTML) : "");

function absolute(link, base) {
  if (!link || !URL.canParse(link, base)) return null;
  const url = new URL(link, base).href.replace(/^http:/, "https:"); // a secure page can't show an insecure photo
  return isWebAddress(url) ? url : null;
}

export function isWebAddress(link) {
  return typeof link === "string" && URL.canParse(link) && /^https?:$/.test(new URL(link).protocol);
}

/** Pulls a web address out of whatever was typed or shared ("Great soup! https://..."). */
export function findLink(input) {
  const typed = (input ?? "").trim();
  const link = /https?:\/\/[^\s<>"']+/i.exec(typed)?.[0].replace(/[.,)\]!?;]+$/, "");
  if (link) return link;
  return /^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?$/i.test(typed) ? `https://${typed}` : null;
}
