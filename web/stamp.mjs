// Lists the app's files in sw.js, so it works offline and notices when something changed.
//   node web/stamp.mjs                             the copy in web/site
//   node web/stamp.mjs --built <folder> [file...]  a finished copy, plus files from outside it such as ../assets/projects-bar.css
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** @returns sw.js as text, with its VERSION and FILES filled in */
export function stamped(folder, extra = []) {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !/^(sw\.js|share\.png|\.htaccess|.*\.txt)$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1).replaceAll("\\", "/")).concat(extra).sort();
  const hash = createHash("sha256");
  for (const file of files) hash.update(file).update(readFileSync(join(folder, file)));
  const list = files.map((file) => `  ${JSON.stringify(file === "index.html" ? "./" : file)},`).join("\n");
  return readFileSync(join(folder, "sw.js"), "utf8")
    .replace(/const VERSION = ".*";/, `const VERSION = "${hash.digest("hex").slice(0, 12)}";`)
    .replace(/const FILES = \[[^\]]*\];/, `const FILES = [\n${list}\n];`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const built = process.argv.indexOf("--built");
  const folder = built > 0 ? join(process.argv[built + 1]) : join(import.meta.dirname, "site");
  writeFileSync(join(folder, "sw.js"), stamped(folder, built > 0 ? process.argv.slice(built + 2) : []));
}
