// The "Print this recipe" button. Its code runs on the recipe page, picks up only the parts that hold the recipe, and
// opens Recipe Printer with them after the # in the address, which browsers never send to a server.

/**
 * Runs on someone else's page, so it stands alone: nothing outside this function exists there. It copies parts into an
 * empty document before trimming them, so the recipe page itself is never touched.
 */
function pickUp(app) {
  const skip = /^(reviews?|comments?|aggregateRating|video|articleBody|interactionStatistic|keywords|potentialAction)$/;
  const data = [...document.querySelectorAll('script[type*="ld+json"]')].map((script) => script.textContent).filter((text) => /recipe/i.test(text)).map((text) => {
    try {
      return JSON.stringify(JSON.parse(text), (key, value) => (skip.test(key) ? undefined : value));
    } catch {
      return text;
    }
  });
  const plugins = ".wprm-recipe-ingredient-group, .wprm-recipe-notes, .tasty-recipes-ingredients-body, .tasty-recipes-ingredients, .tasty-recipes-notes-body, .tasty-recipes-notes, .recipe-notes";
  const wanted = [...document.querySelectorAll(data.length ? plugins : '[itemtype*="schema.org/recipe" i]')];
  const blank = document.implementation.createHTMLDocument("");
  const parts = wanted.filter((element) => !wanted.some((other) => other !== element && other.contains(element))).map((element) => {
    const copy = blank.importNode(element, true);
    copy.querySelectorAll("script, style, svg, iframe, noscript, form, video").forEach((extra) => extra.remove());
    for (const each of [copy, ...copy.querySelectorAll("*")])
      for (const { name } of [...each.attributes]) if (!/^(class|item(prop|scope|type)|content|datetime)$/.test(name) && !(name === "src" && each.matches("[itemprop]"))) each.removeAttribute(name);
    return copy.outerHTML;
  }).join("");
  const about = (query, name) => document.querySelector(query)?.getAttribute(name) ?? "";
  const canonical = document.querySelector('link[rel="canonical"]')?.href ?? "";
  const here = location.origin + location.pathname + location.search;
  const recipe = {
    url: canonical.startsWith(location.origin + "/") && canonical.length > location.origin.length + 1 ? canonical : here,
    title: document.title,
    site: about('meta[property="og:site_name"]', "content"),
    image: about('meta[property="og:image"]', "content"),
    data,
    parts,
  };
  const address = app + "#r=" + encodeURIComponent(JSON.stringify(recipe));
  if (!window.open(address, "_blank")) location.href = address;
}

/** The bookmark's address, for the copy of the app at `app`. */
export const bookmarkAddress = (app) => `javascript:${encodeURIComponent(`(${pickUp})(${JSON.stringify(app)})`)}`;

/** Reads what the button left in the address. Returns null if it isn't there or is damaged. */
export function readBookmark(hash) {
  if (!hash.startsWith("#r=")) return null;
  try {
    return JSON.parse(decodeURIComponent(hash.slice(3)));
  } catch {
    return {};
  }
}
