// Finds the recipe in a page and copies out only the recipe. The rules match RecipeParser.kt in the Android app.
//
// Text is passed on as the site wrote it, so it can hold HTML entities or tags. The app cleans and escapes it.
// Workers have no DOM, and the free plan allows 10 ms of work per page. So the page is searched as text, and only
// the part that holds a recipe plugin or microdata is read tag by tag. (Cloudflare's HTMLRewriter took 12 to 40 ms
// on real pages, because it calls back for every scrap of text.)

const TEXT_LIMIT = 4000;
const LIST_LIMIT = 300;
const PART_LIMIT = 300_000;
const VOID = new Set(["meta", "img", "link", "br", "input", "source", "hr"]);
const SIMPLE_FIELDS = ["name", "headline", "description", "recipeYield", "prepTime", "cookTime", "totalTime", "recipeCategory", "recipeCuisine"];
const NUTRITION = ["calories", "fatContent", "saturatedFatContent", "carbohydrateContent", "fiberContent", "sugarContent", "proteinContent", "sodiumContent"];

export function extract(html, pageUrl) {
  const found = fromJsonLd(html, pageUrl) ?? fromMicrodata(html, pageUrl);
  if (!found) return null;
  const { recipe, siteName } = found;
  if (!recipe.recipeIngredient.length && !recipe.recipeInstructions.length) return null;
  recipe.name ??= short(/<title[^>]*>([^<]*)/i.exec(html)?.[1]);
  recipe.image ??= webAddress(meta(html, "og:image") ?? meta(html, "twitter:image"), pageUrl);
  const { groups, notes } = fromPlugin(html, recipe.recipeIngredient.length);
  return { siteName: meta(html, "og:site_name") ?? siteName ?? new URL(pageUrl).hostname.replace(/^www\./, ""), recipe, groups, notes };
}

// ---------------------------------------------------------------- JSON-LD

function fromJsonLd(html, pageUrl) {
  const open = /<script\b[^>]*ld(?:\+|&#x2b;|&#43;)json[^>]*>/gi;
  const close = /<\/script/gi;
  while (open.exec(html)) {
    close.lastIndex = open.lastIndex;
    const end = close.exec(html)?.index ?? html.length;
    const root = parseJson(html.slice(open.lastIndex, end).trim());
    open.lastIndex = end;
    const node = findRecipe(root);
    if (node) return { recipe: copyRecipe(node, root, pageUrl), siteName: short(textOf(node.publisher)) ?? websiteName(root) };
  }
  return null;
}

function parseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    try {
      // Some sites put raw line breaks inside strings, which strict JSON forbids.
      return JSON.parse(raw.replace(/[\u0000-\u001f]/g, " "));
    } catch {
      return null;
    }
  }
}

function findRecipe(value, depth = 0) {
  if (!value || typeof value !== "object" || depth > 8) return null;
  if (Array.isArray(value)) return first(value, (item) => findRecipe(item, depth + 1));
  if (isType(value, "recipe")) return value;
  return first(["@graph", "mainEntity", "mainEntityOfPage", "itemListElement", "item"], (key) => findRecipe(value[key], depth + 1));
}

/** Copies only named recipe fields, so the Worker can't be used to carry anything else. */
function copyRecipe(node, root, pageUrl) {
  const recipe = {};
  for (const field of SIMPLE_FIELDS) {
    const values = texts(node[field]);
    if (values.length) recipe[field] = field.startsWith("recipe") ? values.slice(0, 10) : values[0];
  }
  recipe.author = [...new Set([node.author].flat().map((who) => short(textOf(who?.name ?? who) ?? textOf(lookUp(root, who?.["@id"])?.name))).filter((who) => who && !who.startsWith("http")))].slice(0, 5);
  recipe.image = webAddress(imageOf(node.image), pageUrl);
  recipe.recipeIngredient = texts(node.recipeIngredient ?? node.ingredients);
  recipe.recipeInstructions = copySteps(node.recipeInstructions, { left: LIST_LIMIT });
  if (node.nutrition && typeof node.nutrition === "object")
    recipe.nutrition = Object.fromEntries(NUTRITION.map((key) => [key, short(textOf(node.nutrition[key]))]).filter(([, value]) => value));
  return recipe;
}

/** Steps as text, or as {name, steps} for a titled section. */
function copySteps(value, budget, depth = 0) {
  if (value == null || depth > 6 || budget.left <= 0) return [];
  if (Array.isArray(value)) return value.flatMap((item) => copySteps(item, budget, depth + 1));
  if (typeof value !== "object") {
    budget.left--;
    // A whole method can be one string, so it gets more room than a single step.
    const text = String(value).trim().slice(0, TEXT_LIMIT * 5);
    return text ? [text] : [];
  }
  if (value.itemListElement) {
    const steps = copySteps(value.itemListElement, budget, depth + 1);
    return isType(value, "howtosection") && steps.length ? [{ name: short(textOf(value.name)), steps }] : steps;
  }
  return copySteps(textOf(value.text) ?? textOf(value.name) ?? textOf(value.description), budget, depth + 1);
}

function websiteName(root) {
  const graph = Array.isArray(root?.["@graph"]) ? root["@graph"] : [];
  return short(textOf(graph.find((node) => isType(node, "website") || isType(node, "organization"))?.name));
}

/** Yoast and others write the author as {"@id": "..."} and describe the person elsewhere. */
function lookUp(value, id, depth = 0) {
  if (!id || !value || typeof value !== "object" || depth > 6) return null;
  if (!Array.isArray(value) && value["@id"] === id && value.name) return value;
  return first(Object.values(value), (item) => lookUp(item, id, depth + 1));
}

// -------------------------------------------------------------- Microdata

function fromMicrodata(html, pageUrl) {
  const at = /itemtype=["']?https?:\/\/schema\.org\/recipe\b/i.exec(html)?.index;
  if (at === undefined) return null;
  const props = {};
  const steps = [];
  let recipeTag = null;
  let methodTag = null;
  walk(html, html.lastIndexOf("<", at), (tag) => {
    if (!recipeTag) {
      recipeTag = tag;
      return;
    }
    if (recipeTag.closed) return "stop";
    const names = (tag.attribute("itemprop") ?? "").split(/\s+/).filter(Boolean);
    const add = (text) => { for (const name of names) (props[name] ??= []).push(text); };
    if (methodTag && !methodTag.closed && (tag.name === "li" || tag.name === "p" || names.includes("text"))) tag.read((text) => steps.push(text));
    if (!names.length) return;
    const written = tag.attribute("content") || tag.attribute("datetime") || (names.includes("image") && tag.attribute("src"));
    if (written) add(written);
    else {
      if (names.includes("recipeInstructions")) methodTag = tag;
      tag.read(add);
    }
  });

  const one = (name) => short(props[name]?.find(Boolean));
  const recipe = {};
  for (const field of SIMPLE_FIELDS) if (one(field)) recipe[field] = field.startsWith("recipe") ? [one(field)] : one(field);
  recipe.author = one("author") ? [one("author")] : [];
  recipe.image = webAddress(one("image"), pageUrl);
  recipe.recipeIngredient = texts(props.recipeIngredient ?? props.ingredients);
  recipe.recipeInstructions = texts(steps.length ? [...new Set(steps)] : props.recipeInstructions);
  return { recipe };
}

// ---------------------------------------------------------------- Plugins

const NOTES = /(?:^|\s)(?:wprm-recipe-notes|tasty-recipes-notes|recipe-notes)(?:\s|$)/;

/**
 * WP Recipe Maker and Tasty Recipes show ingredient headings ("For the sauce") and notes on the page but leave
 * them out of the recipe data. Headings come back as {name, count}: the next `count` ingredients belong to it.
 */
function fromPlugin(html, ingredientCount) {
  const at = /class=["'][^"']*(?:wprm-recipe-ingredient-group|tasty-recipes-ingredients|wprm-recipe-notes|tasty-recipes-notes|recipe-notes)/i.exec(html)?.index;
  if (at === undefined) return { groups: [], notes: [] };
  const wprm = [];
  const tasty = [];
  const blocks = [];
  let whole = null;
  let wprmTag = null;
  let tastyTag = null;
  let notesTag = null;
  const within = (tag) => tag && !tag.closed;
  const newGroup = (groups) => groups[groups.push({ name: null, count: 0 }) - 1];
  walk(html, html.lastIndexOf("<", at), (tag) => {
    if (notesTag?.closed) return "stop"; // notes come last in both plugins
    const classes = tag.attribute("class") ?? "";
    if (within(notesTag)) {
      if (tag.name === "li" || tag.name === "p") tag.read((text) => blocks.push(text));
    } else if (NOTES.test(classes)) {
      notesTag = tag;
      tag.read((text) => { whole = text; });
    } else if (within(wprmTag)) {
      if (/(?:^|\s)wprm-recipe-group-name(?:\s|$)/.test(classes)) tag.read((text) => { wprm.at(-1).name ||= text || null; });
      else if (/(?:^|\s)wprm-recipe-ingredient(?:\s|$)/.test(classes)) wprm.at(-1).count++;
    } else if (within(tastyTag)) {
      if (tag.name === "h4") {
        const group = newGroup(tasty);
        tag.read((text) => { group.name = text || null; });
      } else if (tag.name === "li") (tasty.at(-1) ?? newGroup(tasty)).count++;
    } else if (/(?:^|\s)wprm-recipe-ingredient-group(?:\s|$)/.test(classes)) {
      wprmTag = tag;
      newGroup(wprm);
    } else if (/(?:^|\s)tasty-recipes-ingredients(?:\s|$)/.test(classes)) tastyTag = tag;
  });

  // Only trust headings that account for every ingredient.
  const fits = (groups) => groups.length > 1 && groups.some((group) => group.name) && groups.reduce((sum, group) => sum + group.count, 0) === ingredientCount;
  const groups = [wprm, tasty.filter((group) => group.count)].find(fits) ?? [];
  const notes = [...new Set(texts(blocks.length ? blocks : whole).map((note) => note.replace(/^[*•·\-–]\s*/, "")))].filter((note) => note && !/^notes$/i.test(note));
  return { groups: groups.map(({ name, count }) => ({ name: short(name), count })), notes };
}

// ------------------------------------------------------------ Reading tags

/**
 * Goes through part of a page tag by tag, calling onTag for each opening tag until it returns "stop".
 * tag.read(done) hands over the text inside the tag once it closes; tag.closed says whether it has.
 */
function walk(html, start, onTag) {
  const part = html.slice(start, start + PART_LIMIT);
  // Scripts, styles and comments are skipped whole. Then: closing slash, name, attributes (which may hold a quoted ">").
  const tags = /<(?:(script|style)\b[^]*?<\/\1\s*>|!--[^]*?-->|(\/?)([a-z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>)/gi;
  const open = [];
  const readers = new Set();
  const close = (from) => {
    for (const tag of open.splice(from).reverse()) {
      tag.closed = true;
      for (const reader of tag.readers) {
        readers.delete(reader);
        reader.done(reader.text.replace(/\s+/g, " ").trim());
      }
    }
  };
  let last = 0;
  for (let match; (match = tags.exec(part)); last = tags.lastIndex) {
    if (readers.size && match.index > last) {
      const text = part.slice(last, match.index);
      for (const reader of readers) if (reader.text.length < TEXT_LIMIT * 5) reader.text += text;
    }
    if (!match[3]) continue;
    const name = match[3].toLowerCase();
    if (match[2]) {
      const from = open.findLastIndex((tag) => tag.name === name);
      if (from >= 0) close(from);
      continue;
    }
    if (name === "br") for (const reader of readers) reader.text += " ";
    if ((name === "li" || name === "p") && open.at(-1)?.name === name) close(open.length - 1); // its closing tag was left out
    const attributes = match[4];
    const tag = {
      name,
      closed: false,
      readers: [],
      attribute(wanted) {
        const found = new RegExp(`(?:^|\\s)${wanted}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(attributes);
        return found ? (found[1] ?? found[2] ?? found[3]) : null;
      },
      read(done) {
        const reader = { text: "", done };
        tag.readers.push(reader);
        readers.add(reader);
      },
    };
    if (onTag(tag) === "stop") return;
    if (VOID.has(name) || attributes.endsWith("/")) tag.closed = true;
    else open.push(tag);
  }
  close(0);
}

// ---------------------------------------------------------------- Helpers

function first(items, pick) {
  for (const item of items) {
    const found = pick(item);
    if (found) return found;
  }
  return null;
}

function isType(node, type) {
  return [node?.["@type"]].flat().some((name) => typeof name === "string" && name.split(/[/:]/).pop().toLowerCase() === type);
}

/** The first bit of text in a schema.org value, which may be text, a list, or an object with a name. */
function textOf(value, depth = 0) {
  if (value == null || depth > 4) return undefined;
  if (Array.isArray(value)) return first(value, (item) => textOf(item, depth + 1)) ?? undefined;
  if (typeof value === "object") return textOf(value.name, depth + 1) ?? textOf(value.text, depth + 1) ?? textOf(value["@value"], depth + 1);
  return String(value).trim() || undefined;
}

function texts(value) {
  return [value].flat(2).slice(0, LIST_LIMIT).map((item) => short(textOf(item))).filter(Boolean);
}

function short(text) {
  return text?.trim().slice(0, TEXT_LIMIT) || undefined;
}

function imageOf(value) {
  if (Array.isArray(value)) return first(value, imageOf);
  if (value && typeof value === "object") return textOf(value.url) ?? textOf(value.contentUrl) ?? textOf(value["@id"]);
  return textOf(value);
}

function webAddress(link, base) {
  if (!link || !URL.canParse(link, base)) return undefined;
  const url = new URL(link, base);
  return /^https?:$/.test(url.protocol) ? url.href.slice(0, 2048) : undefined;
}

function meta(html, name) {
  const tag = new RegExp(`<meta\\b[^>]*(?:property|name)=["']?${name}["'\\s>][^>]*>`, "i").exec(html)?.[0];
  return short(tag && (/\bcontent="([^"]*)"/i.exec(tag) ?? /\bcontent='([^']*)'/i.exec(tag))?.[1]);
}
