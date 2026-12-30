// The link box's helper: a small program on Cloudflare (../../worker) that fetches one page and sends back the recipe.
const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
const HELPER = LOCAL ? "helper" : "https://recipe-printer.skrabek.workers.dev/"; // web/server.mjs answers the first one

/** @returns the helper's answer: {ok: true, url, siteName, recipe, groups, notes} or {ok: false, reason} */
export async function askHelper(url, signal) {
  if (!navigator.onLine) return { ok: false, reason: "offline" };
  try {
    const response = await fetch(HELPER, { method: "POST", body: JSON.stringify({ url }), signal });
    return await response.json();
  } catch (error) {
    if (signal.aborted) throw error;
    return { ok: false, reason: "no-helper" };
  }
}

const USE_BUTTON = "Open the recipe there and use the bookmark button below instead.";

/** What to tell the person. `button` means the bookmark button is likely to work where the link box didn't. */
export function explain(reason, url) {
  const site = URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : "That site";
  const messages = {
    refused: [`${site} doesn't let the link box read its pages. ${USE_BUTTON}`, true],
    "no-recipe": [`I couldn't find a recipe on that page. If you can see one there, open it and try the bookmark button below.`, true],
    "site-error": [`${site} had a problem sending that page. ${USE_BUTTON}`, true],
    "too-slow": [`${site} took too long to answer. ${USE_BUTTON}`, true],
    "too-big": [`That page is too big for the link box. ${USE_BUTTON}`, true],
    unreachable: [`I couldn't reach ${site}. Check the link, or open the recipe and use the bookmark button below.`, true],
    "not-found": [`${site} says that page doesn't exist. Check the link.`, false],
    "not-a-page": ["That link goes to a file, not a web page.", false],
    "bad-link": ["That link doesn't go to a public web page.", false],
    "left-out": [`The owner of ${site} asked for it to be left out of Recipe Printer.`, false],
    busy: ["The link box is busy. Wait a minute and try again.", false],
    offline: ["You're offline, so the link box can't fetch a page. Your recent recipes still open and print.", false],
  };
  const [text, button] = messages[reason] ?? [`The link box isn't working right now. ${USE_BUTTON}`, true];
  return { text, button };
}
