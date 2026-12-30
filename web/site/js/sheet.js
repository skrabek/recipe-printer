// The printed page: recipe in, HTML out, then fitted to Letter paper. Ported from RecipeHtmlRenderer.kt and fit.js in
// the Android app. css/sheet.css styles it. Every word from a recipe goes through esc().
import { convertIngredient, convertText, scaleServings, splitQuantity, UNIT_SYSTEMS } from "./amounts.js";
import { isWebAddress } from "./parse.js";

export const DEFAULTS = { photo: false, description: false, notes: true, nutrition: false, checkboxes: true, binder: true, onePage: true, inkSaver: false, size: "medium", units: "original", batch: 1 };
export const SIZES = { small: 0.92, medium: 1, large: 1.1 };
export const BATCHES = [[0.5, "½×"], [1, "1×"], [2, "2×"], [3, "3×"]];

// An inch on the left clears a 3-hole punch (holes centered half an inch from the edge) with room to spare.
const margins = (binder) => (binder ? { left: "1in", right: "0.5in" } : { left: "0.55in", right: "0.55in" });

/** Fills a <main class="sheet"> with the recipe. */
export function fillSheet(sheet, recipe, options, printedOn = new Date()) {
  const { left, right } = margins(options.binder);
  sheet.className = ["sheet", options.inkSaver && "ink-saver", !options.checkboxes && "no-checkboxes"].filter(Boolean).join(" ");
  sheet.style.setProperty("--size", SIZES[options.size]);
  sheet.style.setProperty("--margin-left", left);
  sheet.style.setProperty("--margin-right", right);
  sheet.innerHTML = sheetHtml(recipe, options, printedOn);
}

export function sheetHtml(recipe, options, printedOn = new Date()) {
  const { batch, units } = options;
  const photo = options.photo && isWebAddress(recipe.imageUrl) ? recipe.imageUrl : null;
  const out = ['<div class="sheet-inner">'];

  // Where a 3-hole punch lands (1.25in, 5.5in and 9.75in from the top), measured from the text area. Screen only.
  if (options.binder) out.push(...["0.75in", "5in", "9.25in"].map((top) => `<div class="punch-hole" style="top: ${top}"></div>`));

  const kicker = [...new Set([recipe.category, recipe.cuisine].filter(Boolean))].join(" · ");
  const length = recipe.title.length > 60 ? " xlong" : recipe.title.length > 34 ? " long" : "";
  out.push(`<header class="masthead${photo ? " has-photo" : ""}"><div>`);
  if (kicker) out.push(`<p class="kicker">${esc(kicker)}</p>`);
  out.push(`<h1 class="title${length}">${esc(recipe.title)}</h1>`);
  if (options.description && recipe.description) out.push(`<p class="dek">${esc(recipe.description)}</p>`);
  const credit = byline(recipe);
  if (credit) out.push(`<p class="byline">${esc(credit)}</p>`);
  out.push("</div>");
  if (photo) out.push(`<figure class="photo"><img src="${esc(photo)}" alt="" referrerpolicy="no-referrer"></figure>`);
  out.push("</header>");

  const facts = [["Prep", recipe.prepTime], ["Cook", recipe.cookTime], ["Total", recipe.totalTime]].filter(([, value]) => value);
  if (recipe.servings) {
    const amount = scaleServings(recipe.servings, batch);
    facts.push([/^\d+$/.test(recipe.servings) || /serv/i.test(recipe.servings) ? "Serves" : "Makes", batch === 1 ? amount : `${amount} (${batchLabel(batch)})`]);
  }
  if (facts.length) out.push('<dl class="facts">', ...facts.map(([label, value]) => `<div class="fact"><dt>${label}</dt><dd>${esc(value)}</dd></div>`), "</dl>");

  // Long lists read better across the page than down a narrow column.
  const items = recipe.ingredientGroups.flatMap((group) => group.items);
  const stacked = items.length >= 20 || (items.length > 0 && items.reduce((sum, item) => sum + item.length, 0) / items.length > 58);
  out.push(`<div class="body${stacked ? " stacked" : ""}">`);
  const label = (name) => (name ? `<h3 class="group-label">${esc(name)}</h3>` : "");
  if (items.length) {
    const aside = [batch !== 1 && `${batchLabel(batch)} batch`, units !== "original" && UNIT_SYSTEMS[units]].filter(Boolean).join(" · ");
    out.push(`<section class="ingredients"><h2 class="section-label">Ingredients${aside ? `<span class="aside">${aside}</span>` : ""}</h2><div class="ingredient-list">`);
    for (const group of recipe.ingredientGroups) {
      out.push(label(group.name), "<ul>");
      for (const line of group.items) {
        const { quantity, rest } = splitQuantity(convertIngredient(line, batch, units));
        out.push(`<li><span class="box"></span>${quantity ? `<span class="qty">${esc(quantity)}</span> ` : ""}${esc(rest)}</li>`);
      }
      out.push("</ul>");
    }
    out.push("</div></section>");
  }
  if (recipe.instructionSections.length) {
    out.push('<section class="method"><h2 class="section-label">Method</h2><div class="method-steps">');
    for (const section of recipe.instructionSections)
      out.push(label(section.name), "<ol>", ...section.steps.map((step) => `<li>${esc(convertText(step, units))}</li>`), "</ol>");
    out.push("</div></section>");
  }
  out.push("</div>");

  if (options.notes && recipe.notes.length) {
    const long = recipe.notes.reduce((sum, note) => sum + note.length, 0) > 160;
    out.push(`<section class="notes${long ? " long" : ""}"><h2 class="section-label">Notes</h2><div class="notes-body">`, ...recipe.notes.map((note) => `<p>${esc(convertText(note, units))}</p>`), "</div></section>");
  }
  if (options.nutrition && recipe.nutrition.length)
    out.push('<section class="nutrition"><span><b>Per serving</b></span>', ...recipe.nutrition.map((fact) => `<span>${esc(fact.label)} ${esc(fact.value)}</span>`), "</section>");

  const source = esc(displayUrl(recipe.sourceUrl));
  const date = printedOn.toLocaleDateString(undefined, { dateStyle: "medium" });
  out.push(`<footer class="colophon"><span class="source">${isWebAddress(recipe.sourceUrl) ? `<a href="${esc(recipe.sourceUrl)}" target="_blank" rel="noopener">${source}</a>` : source}</span><span class="printed">Printed ${esc(date)}</span></footer>`);
  out.push("</div>");
  return out.join("");
}

/** Paper size and margins, with the title and page count in the bottom margin (Chrome and Edge print those). */
export function pageRule(recipe, options) {
  const { left, right } = margins(options.binder);
  const label = cssString([recipe.title, recipe.siteName].filter(Boolean).join("  ·  "));
  const box = "font-family: Inter, Roboto, sans-serif; font-size: 6.75pt; color: #78716c; letter-spacing: 0.02em;";
  return `@page { size: 8.5in 11in; margin: 0.5in ${right} 0.65in ${left}; @bottom-left { content: ${label}; ${box} } @bottom-right { content: counter(page) " / " counter(pages); ${box} } }`;
}

const PAGE_HEIGHT = 9.85 * 96; // the text area, in CSS pixels
const SMALLEST = 0.84;

/**
 * Measures the sheet, tightens a recipe that only just spills over so it lands on one page, and marks page breaks on
 * screen. offsetHeight ignores the preview's zoom, so a phone and a desktop measure the same page.
 */
export function fitSheet(sheet, onePage) {
  const inner = sheet.querySelector(".sheet-inner");
  inner.querySelectorAll(".page-guide").forEach((guide) => guide.remove());
  const heightAt = (fit) => {
    sheet.style.setProperty("--fit", fit);
    return inner.offsetHeight;
  };
  let fit = 1;
  let height = heightAt(fit);
  if (onePage && height > PAGE_HEIGHT) {
    while (height > PAGE_HEIGHT && fit > SMALLEST) {
      fit = Math.round((fit - 0.02) * 100) / 100;
      height = heightAt(fit);
    }
    if (height > PAGE_HEIGHT) height = heightAt((fit = 1)); // shrinking won't save a page, so keep the type full size
  }
  const pages = Math.max(1, Math.ceil(height / PAGE_HEIGHT - 0.005));
  for (let page = 2; page <= pages; page++) {
    const guide = document.createElement("div");
    guide.className = "page-guide";
    guide.style.top = `${(page - 1) * PAGE_HEIGHT}px`;
    guide.dataset.label = `Page ${page} ≈`;
    inner.append(guide);
  }
  return { pages, fit };
}

function byline({ author, siteName }) {
  const site = siteName && siteName.toLowerCase() !== author?.toLowerCase() ? siteName : null;
  return [author && `By ${author}`, site].filter(Boolean).join("  ·  ");
}

const batchLabel = (batch) => BATCHES.find(([value]) => value === batch)[1];
const displayUrl = (url) => url.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/#.*$/, "").replace(/\/+$/, "");
const cssString = (text) => `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/</g, "\\3C ").replace(/[\r\n\f]+/g, " ")}"`;
const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ESCAPES[c]);
