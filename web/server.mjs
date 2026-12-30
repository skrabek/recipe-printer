// Runs Recipe Printer on this computer at http://127.0.0.1:4191/recipe-printer/, the way it would sit on the website.
//   node web/server.mjs     (needs only Node; PORT=1234 to change the port)
// The link box works here too. It uses the same code as the published helper, but fetches from this computer.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, sep } from "node:path";
import helper from "../worker/src/index.js";
import { stamped } from "./stamp.mjs";

const site = join(import.meta.dirname, "site");
const base = "/recipe-printer/";
const port = Number(process.env.PORT || 4191);
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const noLimit = { limit: async () => ({ success: true }) };
const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
const settings = { ENABLED: "yes", ALLOWED_ORIGINS: hosts.map((host) => `http://${host}`).join(), BLOCKED_SITES: "", PER_VISITOR: noLimit, PER_SITE: noLimit, TOTAL: noLimit };

createServer(async (request, response) => {
  const send = (status, headers, body) => response.writeHead(status, { "Cache-Control": "no-cache", ...headers }).end(body);
  try {
    if (!hosts.includes(request.headers.host)) return send(403, {}, "Not available");
    const { pathname } = new URL(request.url, "http://x");
    const path = decodeURIComponent(pathname);
    if (!path.startsWith(base)) return send(302, { Location: base });
    if (path === `${base}helper`) {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = request.method === "POST" ? Buffer.concat(chunks) : undefined;
      const answer = await helper.fetch(new Request(`http://${request.headers.host}/`, { method: request.method, headers: { Origin: request.headers.origin ?? "" }, body }), settings);
      return send(answer.status, Object.fromEntries(answer.headers), await answer.text());
    }
    const file = join(site, path.slice(base.length) || "index.html");
    if (!file.startsWith(site + sep)) return send(403, {}, "Not available");
    const type = { "Content-Type": types[extname(file)] ?? "application/octet-stream" };
    send(200, type, path === `${base}sw.js` ? stamped(site) : await readFile(file));
  } catch {
    if (!response.headersSent) send(404, { "Content-Type": "text/plain" }, "Not found");
  }
}).listen(port, "127.0.0.1", () => console.log(`Recipe Printer is running at http://127.0.0.1:${port}${base}  (Ctrl+C to stop)`));
