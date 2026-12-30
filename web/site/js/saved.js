// Recent recipes and layout choices, kept in this browser only.
import { DEFAULTS } from "./sheet.js";

const RECENT = "recipe-printer-recent-v1";
const OPTIONS = "recipe-printer-options-v1";
const LIMIT = 60;
let recent = []; // stands in when the browser won't store anything

export function recentRecipes() {
  const stored = read(RECENT);
  if (Array.isArray(stored)) recent = stored.filter((entry) => entry?.id && entry.recipe?.title && Array.isArray(entry.recipe.ingredientGroups));
  return recent;
}

export const findRecent = (id) => recentRecipes().find((entry) => entry.id === id)?.recipe ?? null;

/** Puts a recipe at the top of the list, replacing an older copy of the same page. Returns its id. */
export function remember(recipe) {
  const id = Date.now().toString(36);
  store([{ id, savedAt: Date.now(), recipe }, ...recentRecipes().filter((entry) => entry.recipe.sourceUrl !== recipe.sourceUrl)].slice(0, LIMIT));
  return id;
}

/** Takes a recipe off the list and returns a function that puts it back. */
export function forget(id) {
  const before = recentRecipes();
  store(before.filter((entry) => entry.id !== id));
  return () => store(before);
}

function store(entries) {
  recent = entries;
  // If storage is full, let the oldest recipes go until it fits.
  for (let keep = entries.length; keep > 0; keep = Math.floor(keep / 2)) if (write(RECENT, entries.slice(0, keep))) return;
  write(RECENT, []);
}

export function loadOptions() {
  const stored = read(OPTIONS) ?? {};
  const known = Object.entries(DEFAULTS).map(([key, value]) => [key, typeof stored[key] === typeof value ? stored[key] : value]);
  return { ...Object.fromEntries(known), batch: 1 }; // each recipe starts as a single batch
}

export const saveOptions = ({ batch, ...options }) => write(OPTIONS, options);

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
