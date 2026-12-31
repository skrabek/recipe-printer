import { UNIT_SYSTEMS } from "./amounts.js";
import { bookmarkAddress, readBookmark } from "./bookmark.js";
import { carryAddress, readCarried } from "./carry.js";
import { askHelper, explain } from "./helper.js";
import { findLink, fromBookmark, fromHelper } from "./parse.js";
import { SAMPLE } from "./sample.js";
import { findRecent, forget, loadOptions, recentRecipes, remember, saveOptions } from "./saved.js";
import { BATCHES, DEFAULTS, fillSheet, fitSheet, pageRule } from "./sheet.js";

const $ = (id) => document.getElementById(id);
const TITLE = document.title;
const APP = location.origin + location.pathname;
const ON_HOME_SCREEN = navigator.standalone === true; // opened from an iPhone or iPad home screen, where printing does nothing
const PAGE_WIDTH = 816; // Letter paper, in CSS pixels
const paper = new CSSStyleSheet(); // holds the @page rule
document.adoptedStyleSheets = [paper];

let options = loadOptions();
let recipe = null; // the one on screen
let asking = null; // the link box's request, while it runs
let carriedOptions = null; // set while a recipe sent over from the home screen app is opening

// ------------------------------------------------------------ Getting around
// Home is the bare address and a recipe is #recipe=<id>, so Back, reload and links in Recent all work.

function route() {
  const picked = readBookmark(location.hash);
  if (picked) {
    const found = fromBookmark(picked);
    // Replaces the long address, so the recipe doesn't linger in it.
    if (found) return location.replace(`#recipe=${remember(found)}`);
    history.replaceState(null, "", location.pathname);
    showHome();
    return say("I couldn't find a recipe on that page. Some pages only show one as a picture or a video.", { link: picked.url });
  }
  const carried = readCarried(location.hash);
  if (carried) {
    // If the link opened inside the app instead of in Safari, ask for Safari by name.
    if (ON_HOME_SCREEN) location.href = `x-safari-${location.href}`;
    carriedOptions = carried.options;
    return location.replace(`#recipe=${carried.recipe.sourceUrl === SAMPLE.sourceUrl ? "sample" : remember(carried.recipe)}`);
  }
  const id = /^#recipe=(\w+)$/.exec(location.hash)?.[1];
  const found = id === "sample" ? SAMPLE : id && findRecent(id);
  if (found) showRecipe(found);
  else showHome();
}

function showHome() {
  recipe = null;
  document.title = TITLE;
  $("recipe").hidden = true;
  $("home").hidden = false;
  listRecent();
}

function showRecipe(next) {
  asking?.abort();
  recipe = next;
  options.batch = 1;
  const printNow = carriedOptions && !ON_HOME_SCREEN;
  if (carriedOptions) options = carriedOptions;
  carriedOptions = null;
  document.title = recipe.title; // also the suggested name when saving a PDF
  say("");
  $("home").hidden = true;
  $("recipe").hidden = false;
  $("source").href = recipe.sourceUrl;
  $("source").parentElement.hidden = recipe === SAMPLE;
  openLayout(false);
  drawControls();
  draw();
  scrollTo(0, 0);
  if (printNow) document.fonts.ready.then(print);
}

// ----------------------------------------------------------------- Home

function listRecent() {
  const entries = recentRecipes();
  $("recent-area").hidden = !entries.length;
  $("sample-area").hidden = entries.length > 0;
  if (!entries.length) drawSample();
  $("recent").replaceChildren(...entries.map(({ id, savedAt, recipe: { title, siteName, ingredientGroups } }) => {
    const count = ingredientGroups.reduce((sum, group) => sum + group.items.length, 0);
    const day = new Date(savedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    const link = make("a", { href: `#recipe=${id}` }, make("b", {}, title), make("span", {}, [siteName, count && `${count} ingredients`, day].filter(Boolean).join(" · ")));
    const remove = make("button", { type: "button", className: "quiet", ariaLabel: `Remove ${title}` }, "Remove");
    remove.onclick = () => {
      const undo = forget(id);
      listRecent();
      say(`Removed ${title}.`, { action: ["Undo", () => (undo(), listRecent(), say(""))] });
    };
    return make("li", {}, link, remove);
  }));
}

function drawSample() {
  const sheet = $("sample-sheet");
  if (!sheet.firstChild) fillSheet(sheet, SAMPLE, { ...DEFAULTS, binder: false });
}

/** Shows a message under the link box, with an optional link to the page and one button. */
function say(text, { link, action } = {}) {
  const parts = text ? [make("p", {}, text)] : [];
  if (link && URL.canParse(link)) parts.push(make("a", { href: link, target: "_blank", rel: "noopener" }, "Open the page"));
  if (action) {
    const button = make("button", { type: "button", className: "quiet" }, action[0]);
    button.onclick = action[1];
    parts.push(button);
  }
  $("message").replaceChildren(...parts);
}

async function getRecipe(typed) {
  asking?.abort();
  $("button-help").classList.remove("suggested");
  const url = findLink(typed);
  if (!url) {
    $("link").focus();
    return say(typed.trim() ? "That doesn't look like a link. Copy it from your browser's address bar." : "Paste a link first.");
  }
  const mine = (asking = new AbortController());
  $("get").disabled = true;
  say(`Reading ${new URL(url).hostname.replace(/^www\./, "")}…`, { action: ["Cancel", () => (mine.abort(), say(""))] });
  try {
    const answer = await askHelper(url, mine.signal);
    if (mine.signal.aborted) return;
    const found = answer.ok ? fromHelper(answer) : null;
    if (found) {
      $("link").value = "";
      location.hash = `recipe=${remember(found)}`;
      return;
    }
    const { text, button } = explain(answer.ok ? "no-recipe" : answer.reason, url, matchMedia("(hover: none) and (pointer: coarse)").matches);
    say(text, { link: button ? url : null });
    $("button-help").classList.toggle("suggested", button);
  } catch (error) {
    if (!mine.signal.aborted) throw error;
  } finally {
    if (asking === mine) {
      asking = null;
      $("get").disabled = false;
    }
  }
}

// --------------------------------------------------------------- Recipe

const SIZE_LABELS = { small: "Small", medium: "Medium", large: "Large" };

function drawControls() {
  const none = (missing, what) => (missing ? `This recipe has no ${what}` : null);
  $("quick").replaceChildren(choice("Batch", "batch", BATCHES), choice("Units", "units", Object.entries(UNIT_SYSTEMS)));
  $("layout").replaceChildren(
    choice("Text size", "size", Object.entries(SIZE_LABELS)),
    toggle("onePage", "Fit to one page", "Shrinks the type slightly when a recipe just spills over"),
    toggle("binder", "Binder margin", "A wider left margin for 3-hole punching"),
    toggle("checkboxes", "Ingredient checkboxes", "Tick items off as you gather them"),
    toggle("notes", "Notes", none(!recipe.notes.length, "notes"), !recipe.notes.length),
    toggle("description", "Description", none(!recipe.description, "description"), !recipe.description),
    toggle("photo", "Photo", none(!recipe.imageUrl, "photo"), !recipe.imageUrl),
    toggle("nutrition", "Nutrition", none(!recipe.nutrition.length, "nutrition facts"), !recipe.nutrition.length),
    toggle("inkSaver", "Ink saver", "Black accents and a gray photo"),
  );
}

function choice(label, key, choices) {
  const buttons = choices.map(([value, text]) => make("label", {}, make("input", { type: "radio", name: key, value, checked: options[key] === value }), make("span", {}, text)));
  return make("fieldset", { className: "choice" }, make("legend", {}, label), make("div", {}, ...buttons));
}

function toggle(key, label, hint, disabled = false) {
  const input = make("input", { type: "checkbox", role: "switch", name: key, checked: options[key] && !disabled, disabled });
  return make("label", { className: "toggle" }, make("span", {}, label, hint && make("small", {}, hint)), input);
}

function change({ target }) {
  const { name, value, type, checked } = target;
  options[name] = type === "checkbox" ? checked : name === "batch" ? Number(value) : value;
  saveOptions(options);
  draw();
}

function draw() {
  const sheet = $("sheet");
  fillSheet(sheet, recipe, options);
  paper.replaceSync(pageRule(recipe, options));
  const photo = sheet.querySelector(".photo img");
  photo?.addEventListener("error", () => {
    // Some sites don't let their photos show anywhere else.
    sheet.querySelector(".masthead").classList.remove("has-photo");
    photo.closest(".photo").remove();
    const input = $("layout").elements.photo;
    input.checked = false;
    input.closest("label").querySelector("small")?.remove();
    input.previousElementSibling.append(make("small", {}, "The recipe's site wouldn't send the photo"));
    fit();
  });
  fit();
}

function fit() {
  const { pages } = fitSheet($("sheet"), options.onePage);
  $("pages").textContent = pages === 1 ? "Fits on 1 page" : `${pages} pages`;
  scalePreview();
}

/** Shrinks the preview to the space there is. A transform doesn't change the layout, so it can't change the page count. */
function scalePreview() {
  if (!recipe) return;
  const sheet = $("sheet");
  const scale = Math.min(1, $("desk").clientWidth / PAGE_WIDTH);
  sheet.style.transform = scale < 1 ? `scale(${scale})` : "";
  $("frame").style.width = `${PAGE_WIDTH * scale}px`;
  $("frame").style.height = `${sheet.offsetHeight * scale}px`;
}

async function print() {
  if (ON_HOME_SCREEN) return make("a", { href: carryAddress(APP, recipe, options), target: "_blank", rel: "noopener" }).click();
  const photo = $("sheet").querySelector(".photo img");
  if (photo && !photo.complete) await Promise.race([photo.decode().catch(() => {}), new Promise((done) => setTimeout(done, 4000))]);
  window.print();
}

function openLayout(open) {
  $("layout").classList.toggle("open", open);
  $("open-layout").setAttribute("aria-expanded", open);
}

// --------------------------------------------------------------- Helpers

function make(tag, properties = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(properties)) name in element ? (element[name] = value) : element.setAttribute(name, value);
  element.append(...children.filter(Boolean));
  return element;
}

// ----------------------------------------------------------------- Start

$("bookmark").href = bookmarkAddress(APP);
$("bookmark").onclick = (event) => {
  event.preventDefault();
  say("Drag that button to your bookmarks bar, then click it on a recipe page.");
};
$("android").hidden = !/Android/.test(navigator.userAgent);
$("link-form").onsubmit = (event) => {
  event.preventDefault();
  getRecipe($("link").value);
};
$("quick").onchange = change;
$("layout").onchange = change;
for (const form of ["quick", "layout"]) $(form).onsubmit = (event) => event.preventDefault();
$("print").onclick = print;
$("open-layout").onclick = () => openLayout($("open-layout").getAttribute("aria-expanded") !== "true");
addEventListener("keydown", (event) => {
  if (event.key === "Escape") openLayout(false);
});
addEventListener("hashchange", route);
new ResizeObserver(scalePreview).observe($("desk"));
document.fonts.addEventListener("loadingdone", () => recipe && fit()); // the first layout may have used a stand-in font

let installPrompt = null;
addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  $("install").hidden = false;
});
$("install").onclick = () => {
  installPrompt?.prompt();
  $("install").hidden = true;
};

route();
// Android's share menu opens the installed app at ?url=...&text=..., often with the link inside the text.
const shared = new URLSearchParams(location.search);
const sharedText = [shared.get("url"), shared.get("text"), shared.get("title")].filter(Boolean).join(" ");
if (sharedText) {
  history.replaceState(null, "", location.pathname);
  $("link").value = findLink(sharedText) ?? sharedText;
  getRecipe($("link").value);
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {}); // only needed for offline
