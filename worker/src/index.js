// The link box's helper. It fetches one recipe page for one person and returns only the recipe.
//
//   POST {"url": "https://..."}  ->  {"ok": true, "url", "siteName", "recipe", "groups", "notes"}
//                                or  {"ok": false, "reason": "..."}   (reasons are listed in README.md)
//
// It names itself honestly, asks once, and takes a refusal as a no. It keeps nothing and logs nothing.
import { extract } from "./extract.js";
import { checkLink, visitorKey } from "./links.js";

const USER_AGENT = "RecipePrinter/1.0 (fetches one page when a person asks)";
const TIME_LIMIT_MS = 10_000;
const PAGE_LIMIT = 5 * 1024 * 1024;
const REQUEST_LIMIT = 4096;
const MAX_REDIRECTS = 3;

/** A reason the app can explain to the person. */
class Stop extends Error {
  constructor(reason, status = 200) {
    super(reason);
    this.reason = reason;
    this.status = status;
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (!origin || !list(env.ALLOWED_ORIGINS).includes(origin)) return new Response("Not available", { status: 403 });
    const headers = { "Access-Control-Allow-Origin": origin, Vary: "Origin", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
    if (request.method === "OPTIONS")
      return new Response(null, { status: 204, headers: { ...headers, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" } });

    try {
      if (request.method !== "POST") throw new Stop("bad-request", 405);
      return Response.json({ ok: true, ...(await getRecipe(request, env)) }, { headers });
    } catch (error) {
      const stop = error instanceof Stop ? error : new Stop("unreachable");
      return Response.json({ ok: false, reason: stop.reason }, { status: stop.status, headers });
    }
  },
};

async function getRecipe(request, env) {
  if (env.ENABLED !== "yes") throw new Stop("off", 503);
  await limit(env.PER_VISITOR, visitorKey(request.headers.get("CF-Connecting-IP")));

  let link;
  try {
    link = JSON.parse(new TextDecoder().decode(await readUpTo(request.body, REQUEST_LIMIT))).url;
  } catch {
    throw new Stop("bad-request", 400);
  }
  const blocked = list(env.BLOCKED_SITES);
  const url = allowed(link, blocked);
  await limit(env.PER_SITE, url.hostname);
  await limit(env.TOTAL, "all");

  // One clock for the whole visit: redirects, waiting and downloading.
  const signal = AbortSignal.timeout(TIME_LIMIT_MS);
  try {
    const { response, finalUrl } = await visit(url, blocked, signal);
    const bytes = await readUpTo(response.body, PAGE_LIMIT, signal);
    const found = extract(decode(bytes, response.headers.get("Content-Type")), finalUrl.href);
    if (!found) throw new Stop("no-recipe");
    return { url: finalUrl.href, ...found };
  } catch (error) {
    if (!(error instanceof Stop) && signal.aborted) throw new Stop("too-slow");
    throw error;
  }
}

/** Asks for the page once, following a few redirects and checking each address on the way. */
async function visit(url, blocked, signal) {
  for (let hops = 0; ; hops++) {
    const response = await fetch(url, {
      redirect: "manual",
      signal,
      headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.9" },
    });
    const next = [301, 302, 303, 307, 308].includes(response.status) && response.headers.get("Location");
    if (!next) {
      const reason = refusal(response);
      if (reason) {
        await response.body?.cancel();
        throw new Stop(reason);
      }
      return { response, finalUrl: url };
    }
    await response.body?.cancel();
    if (hops === MAX_REDIRECTS) throw new Stop("unreachable");
    url = allowed(URL.canParse(next, url.href) ? new URL(next, url.href).href : "", blocked);
  }
}

/** Why this answer isn't a page to read, or null. Human checks and blocks are a no: never retried, never worked around. */
function refusal(response) {
  const { status, headers } = response;
  if (headers.get("cf-mitigated") === "challenge" || [401, 402, 403, 407, 429, 451].includes(status)) return "refused";
  if (status === 404 || status === 410) return "not-found";
  if (status !== 200) return "site-error";
  if (!/^\s*(text\/html|application\/xhtml\+xml)\b/i.test(headers.get("Content-Type") ?? "")) return "not-a-page";
  if (Number(headers.get("Content-Length")) > PAGE_LIMIT) return "too-big";
  return null;
}

function allowed(link, blocked) {
  const url = checkLink(link);
  if (!url) throw new Stop("bad-link", 400);
  if (blocked.some((site) => url.hostname === site || url.hostname.endsWith(`.${site}`))) throw new Stop("left-out");
  return url;
}

async function limit(limiter, key) {
  const { success } = await limiter.limit({ key });
  if (!success) throw new Stop("busy", 429);
}

/** Reads a body, giving up as soon as it passes the limit (a page can be far bigger than it claims). */
async function readUpTo(body, max, signal) {
  const chunks = [];
  let size = 0;
  for await (const chunk of body ?? []) {
    signal?.throwIfAborted();
    size += chunk.byteLength;
    if (size > max) throw new Stop("too-big");
    chunks.push(chunk);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return all;
}

function decode(bytes, contentType) {
  const inHeader = /charset=["']?([\w-]+)/i.exec(contentType ?? "")?.[1];
  const inPage = inHeader ? null : /<meta[^>]+charset=["']?([\w-]+)/i.exec(new TextDecoder("latin1").decode(bytes.subarray(0, 2048)))?.[1];
  try {
    return new TextDecoder(inHeader ?? inPage ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes); // a character set nobody has heard of
  }
}

function list(text) {
  return (text ?? "").split(",").map((part) => part.trim().toLowerCase()).filter(Boolean);
}
