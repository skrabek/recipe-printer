// The page Safari opens when Print is tapped in the iPhone's home screen app. It prints from a tap, because Safari doesn't
// always act on a print that a page starts by itself.
// Safari can hold an older offline copy of the app's other files, so only import what they have always exported.
import { readCarried } from "./carry.js";
import { fillSheet, fitSheet, pageRule } from "./sheet.js";

const $ = (id) => document.getElementById(id);
const PAGE_WIDTH = 816; // Letter paper, in CSS pixels

// The recipe moves from the address into the tab's history: a reload still has it, and a printed web address stays short.
const carried = readCarried(location.hash || String(history.state));
if (carried) {
  if (location.hash) history.replaceState(location.hash, "", location.pathname);
  show(carried);
} else $("lost").hidden = false;
addEventListener("hashchange", () => location.reload()); // another recipe, sent to this same tab

async function show({ recipe, options }) {
  const sheet = $("sheet");
  const fit = () => {
    fitSheet(sheet, options.onePage);
    const scale = Math.min(1, $("desk").clientWidth / PAGE_WIDTH);
    sheet.style.transform = scale < 1 ? `scale(${scale})` : "";
    $("frame").style.width = `${PAGE_WIDTH * scale}px`;
    $("frame").style.height = `${sheet.offsetHeight * scale}px`;
  };
  document.title = recipe.title; // also the suggested name when saving a PDF
  const paper = new CSSStyleSheet();
  paper.replaceSync(pageRule(recipe, options));
  document.adoptedStyleSheets = [paper];
  $("recipe").hidden = false;
  fillSheet(sheet, recipe, options);
  const photo = sheet.querySelector(".photo img");
  const photoReady = photo?.decode().catch(() => {
    // Some sites don't let their photos show anywhere else.
    sheet.querySelector(".masthead").classList.remove("has-photo");
    photo.closest(".photo").remove();
  });
  new ResizeObserver(fit).observe($("desk"));
  // Everything is ready before the button is, so a tap can print at once.
  $("print").onclick = () => window.print();
  await Promise.race([Promise.all([document.fonts.ready, photoReady]), new Promise((done) => setTimeout(done, 4000))]);
  fit();
  $("print").disabled = false;
}
