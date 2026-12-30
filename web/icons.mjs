// Draws the app's icons: a measuring cup whose markings are the lines of a recipe.
//   node web/icons.mjs     (after npm install; uses the installed Chrome)
// icon.svg is for the tab and the header, with three heavy markings that stay clear when tiny. The two PNGs are for
// home screens. They have four markings, and room for phones to crop them to a circle.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const GROUND = "#9a3412";
const PAPER = "#fffbf7";
const site = join(import.meta.dirname, "site");

/** @param scale how much of the 64-unit tile the cup fills   @param marks [top, width] of each marking */
function icon(scale, height, marks) {
  const [x, y] = [32.4, 32.25].map((center) => +(32 - center * scale).toFixed(2)); // centers the cup, handle included
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="${GROUND}" d="M0 0h64v64H0z"/><g transform="translate(${x} ${y}) scale(${scale})">
  <path fill="${PAPER}" d="M5.5 9H47l-3.7 42a5 5 0 0 1-5 4.5H18a5 5 0 0 1-5-4.5l-2.4-29C10.2 17 8.5 14.5 5.2 12 3.7 10.8 4 9 5.5 9z"/>
  <path fill="none" stroke="${PAPER}" stroke-width="5.5" d="M44 17.75h9.5a4 4 0 0 1 4 4.4l-1.3 13.5a4 4 0 0 1-4 3.6H42"/>
  <g fill="${GROUND}">${marks.map(([top, width]) => `<rect x="19" y="${top}" width="${width}" height="${height}" rx="1.5"/>`).join("")}</g>
</g></svg>
`;
}

writeFileSync(join(site, "icon.svg"), icon(0.84, 6, [[17.5, 18], [28.75, 18], [40, 10]]));

const browser = await chromium.launch({ channel: "chrome" });
for (const size of [192, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${icon(0.68, 4.5, [[17, 18], [25.7, 9], [34.4, 18], [43.1, 9]])}`);
  await page.screenshot({ path: join(site, `icon-${size}.png`) });
}
await browser.close();
