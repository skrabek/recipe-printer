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

const BUTTON = "Open the recipe there and use the bookmark button below instead.";

/**
 * What to tell the person. `button` means the bookmark button is likely to work where the link box didn't. Phones and
 * tablets don't have the button, so `touch` leaves it out.
 */
export function explain(reason, url, touch) {
  const site = URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : "That site";
  const messages = {
    refused: [`${site} doesn't let the link box read its pages.`, "For now, that site only works from a computer."],
    "no-recipe": ["I couldn't find a recipe on that page."],
    "site-error": [`${site} had a problem sending that page.`, "Try again in a while."],
    "too-slow": [`${site} took too long to answer.`, "Try again in a while."],
    "too-big": ["That page is too big for the link box.", "For now, it only works from a computer."],
    unreachable: [`I couldn't reach ${site}.`, "Check the link and try again."],
    off: ["The link box isn't working right now.", "Try again later."],
  };
  const final = {
    "not-found": `${site} says that page doesn't exist. Check the link.`,
    "not-a-page": "That link goes to a file, not a web page.",
    "bad-link": "That link doesn't go to a public web page.",
    "left-out": `The owner of ${site} asked for it to be left out of Recipe Printer.`,
    busy: "The link box is busy. Wait a minute and try again.",
    offline: "You're offline, so the link box can't fetch a page. Your recent recipes still open and print.",
  };
  if (final[reason]) return { text: final[reason], button: false };
  const [what, onTouch] = messages[reason] ?? messages.off;
  return { text: [what, touch ? onTouch : BUTTON].filter(Boolean).join(" "), button: true };
}
