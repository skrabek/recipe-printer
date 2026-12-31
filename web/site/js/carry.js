// An iPhone won't print from an app on the home screen, so Print opens print.html in Safari, which will. The app and
// Safari don't share what they've saved, so the recipe travels after the # in the address, which browsers never send to a server.
import { UNIT_SYSTEMS } from "./amounts.js";
import { isWebAddress } from "./parse.js";
import { BATCHES, DEFAULTS, SIZES } from "./sheet.js";

export const carryAddress = (app, recipe, options) => `${new URL("print.html", app)}#print=${encodeURIComponent(JSON.stringify({ recipe, options }))}`;

/** Reads a carried recipe and its layout. Returns null if there isn't one, or it's damaged. Anyone can write an address, so only what's expected gets through. */
export function readCarried(hash) {
  if (!hash.startsWith("#print=")) return null;
  let sent;
  try {
    sent = JSON.parse(decodeURIComponent(hash.slice(7)));
  } catch {
    return null;
  }
  const from = sent?.recipe;
  if (!text(from?.title) || !isWebAddress(from.sourceUrl)) return null;
  const recipe = { title: from.title, sourceUrl: from.sourceUrl };
  for (const key of ["siteName", "description", "author", "imageUrl", "servings", "prepTime", "cookTime", "totalTime", "category", "cuisine"]) recipe[key] = text(from[key]);
  recipe.ingredientGroups = list(from.ingredientGroups).map((group) => ({ name: text(group?.name), items: list(group?.items).filter(text) }));
  recipe.instructionSections = list(from.instructionSections).map((section) => ({ name: text(section?.name), steps: list(section?.steps).filter(text) }));
  recipe.notes = list(from.notes).filter(text);
  recipe.nutrition = list(from.nutrition).filter((fact) => text(fact?.label) && text(fact.value)).map(({ label, value }) => ({ label, value }));

  const chosen = sent.options ?? {};
  const options = Object.fromEntries(Object.entries(DEFAULTS).map(([key, value]) => [key, typeof chosen[key] === typeof value ? chosen[key] : value]));
  if (!Object.hasOwn(SIZES, options.size)) options.size = DEFAULTS.size;
  if (!Object.hasOwn(UNIT_SYSTEMS, options.units)) options.units = DEFAULTS.units;
  if (!BATCHES.some(([size]) => size === options.batch)) options.batch = DEFAULTS.batch;
  return { recipe, options };
}

const text = (value) => (typeof value === "string" && value ? value : null);
const list = (value) => (Array.isArray(value) ? value : []);
