# Recipe Printer as a web app: the plan

30 December 2026. The link box helper is published at `recipe-printer.skrabek.workers.dev`, with its code in `worker/`. The app is built and tested in `web/`, with the bookmark button and the link box. It's online but unlisted at `projects.skrabek.com/recipe-printer/`: no card, and search engines are asked to skip it.

**[tested]** means I ran it. Links show what I looked up. **[assumed]** still needs checking.

## Recommendation

Build it at `projects.skrabek.com/recipe-printer/`, with two ways to get a recipe in:

1. **A "Print this recipe" bookmark button.** On a recipe page, you click it and Recipe Printer opens with the recipe laid out. It needs nothing on the server, and it works on sites with human checks because you opened the page yourself.
2. **A link box**, as in the Android app. Browsers don't let one site read another, so a small helper has to fetch the page. Run it on Cloudflare Workers, not on your Bluehost server.

The first version has both. The link box has an off switch, and the rest of the app works without it.

## Handling thousands of users

| Step | Who does the work |
|---|---|
| Opening the app the first time | Your site sends a few hundred KB **[assumed]**, mostly from Cloudflare's cache |
| Opening it again | The visitor's own offline copy |
| Bookmark button, scaling, converting, printing, saving | The visitor's browser |
| Photos | The recipe site |
| Link box | Cloudflare Workers, once per link. Your server does nothing |

For scale, 5,000 people pasting four links a month is 20,000 fetches. The Workers free plan allows [100,000 a day](https://developers.cloudflare.com/workers/platform/limits/).

## What the site sample showed

I requested the same ten recipe pages from three places, under an honest name. **Complete recipe data came back for seven of ten at home, six from Bluehost and seven from the Worker. [tested]**

| Site | Home | Bluehost | Worker |
|---|---|---|---|
| Budget Bytes, King Arthur, BBC Good Food, Sally's Baking, RecipeTin Eats | Complete | Complete | Complete |
| Food.com | Server error | Complete | Complete |
| Cookie and Kate | Refused | Refused | Complete |
| Allrecipes, Serious Eats | Complete | Refused | Refused |
| NYT Cooking | Refused | Refused | Refused |

- A rough web version of the parser, with your print stylesheet, turned the seven from home into Letter pages: five on one page, two on two. **[tested]**
- **The link box works for many sites, but not some of the biggest.** This is one small sample, and sites can change their minds.
- Results change. In November, Allrecipes, Serious Eats, Budget Bytes and Sally's refused the app's parser and NYT Cooking let it in. I don't know why they swapped.
- The Mediterranean Dish is a known refusal, so I didn't request it.
- A first Bluehost run gave no result, because Windows Defender blocked the file of saved pages. The second run sent back only counts.

## Ways to get the recipe

| Route | Works | Fails | Phone / desktop | Effort and upkeep |
|---|---|---|---|---|
| **Bookmark button** | Any page you can open | Some sites in Firefox ([open bug](https://bugzilla.mozilla.org/show_bug.cgi?id=866522)) | Not offered, setup is too fiddly / one click | Small, little upkeep |
| **Link box + Worker** | Sites that answer the Worker | Human checks, refusals, pages built by script | Easiest on both | Medium, needs looking after |
| **Paste the page** | Page text, as a last resort | Copying drops the hidden recipe data **[tested on 4 sites]** | Awkward / fine | Medium, less accurate |
| **Browser extension** | Same as the button, smoother | [Ordinary Chrome on Android](https://dev.to/extensionbooster/chrome-extensions-on-android-which-browsers-work-in-2026-2bd5) | No / best | Medium, store reviews |
| **Android share menu** | [Chrome on Android](https://github.com/mdn/browser-compat-data/blob/main/manifests/webapp/share_target.json), once installed | Passes only the link, so it needs the link box | Good / n/a | Small after the link box |
| **iPhone Shortcut** | [The open Safari page](https://support.apple.com/guide/shortcuts/apdb71a01d93/ios) | Needs a scripts setting switched on | OK / n/a | Small |

None adds a running cost, apart from possible extension store fees.

**A human check counts as a "no".** The app says so, links to the page and suggests the button. It won't pose as a browser, as the Android app does, or retry.

**The button keeps the recipe private.** It passes it after the `#` in the address, which browsers don't send to servers. The seven saved pages came to between 6,000 and 41,000 characters, and all seven opened correctly in Chrome. **[tested]**

## The link box helper (a Cloudflare Worker)

- **It fits the free plan's limit.** Each request gets [10 ms of processing](https://developers.cloudflare.com/workers/platform/limits/), not counting time spent waiting for the recipe site. The seven saved pages took 7 ms or less each, headings and notes included. **[timed on this computer]** On Cloudflare, no page hit the limit. **[tested]**
- **It gets its own address,** ending in `workers.dev`. A Worker can only use a `skrabek.com` address if the domain is [managed in your own Cloudflare account](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/), and its DNS is at Bluehost. **[tested]** Visitors never see the helper's address, so there's no need to move the domain.
- **Recipe sites can tell it's a Worker,** because Cloudflare [adds a label](https://developers.cloudflare.com/fundamentals/reference/http-headers/) to its requests. Some may refuse it for that, though seven of ten didn't. **[tested]**

A public "fetch this address" program attracts abuse, so it must:

- **Refuse private and internal addresses,** and check again at each redirect. A Worker can’t check which numeric address a name leads to, but nothing private of yours sits beside it ([OWASP guidance](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)).
- **Stay small:** web pages only, about 10 seconds and 5 MB, at most 3 redirects.
- **Return only recipe data,** never the page, so it's useless as a proxy.
- **Limit use** per visitor with Cloudflare's [rate limiter](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/), and answer browsers only from your site.
- **Keep no recipes or links,** including in logs.

**Fallback:** if recipe sites start refusing the Worker, a PHP version can run on Bluehost (PHP 8.3 with curl **[tested]**). It would need a hard cap, such as three fetches at once and a daily maximum, because your sites share that account.

## What carries over

| Piece | Verdict |
|---|---|
| Fonts | As they are |
| `recipe.css` | Nearly. Its rules must apply only to the recipe sheet, not the app around it |
| `fit.js` | Small edits, so it measures correctly when a phone shrinks the preview |
| Parser, scaler, converter, durations, renderer | Rewritten in JavaScript, same logic |
| Fetcher, on-screen browser, Android print and storage | Not carried over |

Of the 24 tests, 23 move across directly. The last only writes sample pages and becomes a real print check.

## Printing

Support is from [Mozilla's compatibility data](https://github.com/mdn/browser-compat-data/blob/main/css/at-rules/page.json).

| Feature | Chrome, Edge | Safari on Mac | iPhone | Firefox |
|---|---|---|---|---|
| Letter size | Yes **[tested]** | 18.2+ | 18.2+ | 95+ |
| Binder margin | Yes **[tested]** | 18.2+ | **Doubtful** ([report](https://bugs.webkit.org/show_bug.cgi?id=15548) of it broken in iOS 18.3) | Yes |
| Footer with page count | 131+ **[tested]** | No | No | No |
| Fit to one page | Yes **[tested]** | **[assumed]** | Only if margins work **[assumed]** | **[assumed]** |
| Ink saver look | Yes **[tested]** | **[assumed]** | **[assumed]** | **[assumed]** |

- **Lost everywhere:** a web page can't preselect Letter paper or black-and-white in the print dialog.
- Without the footer, the source and date still print at the end, but page numbers go. **[tested]**
- The shared skrabek bar prints on the recipe unless hidden, a one-line fix. **[tested]**
- "Tested" means PDFs saved from Chrome 159. I had no printer, Safari, iPhone or Firefox to test with, and Edge shares Chrome's engine.

## Saved recipes, offline and privacy

- **Recent** keeps the last 60 recipes in the browser, as the Android app does. They don't sync, and clearing browser data deletes them.
- **iPhone Safari** can delete saved data after [seven days of use without a visit](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/). Adding the app to the Home Screen helps, and so would a "save to file" option.
- **Offline** works using CutStack's method, though photos may be missing.
- **What leaves the device:** with the link box, the link goes to Cloudflare. Showing a photo always contacts the recipe site. The project card can't simply say "nothing leaves your browser".

## Copyright and site owners

These are flags, not legal advice.

- The US Copyright Office says [ingredient lists and simple directions](https://www.copyright.gov/circs/circ33.pdf) aren't protected, but descriptive writing can be, and photos usually are. Other countries differ.
- The current design prints the description, notes and photo, which are the riskier parts.
- Site terms may forbid automated fetching, and publishers lose the visit and the ads. Allrecipes' owner [publicly backs blocking crawlers that don't pay](https://www.cloudflare.com/en-ca/press/press-releases/2025/cloudflare-just-changed-how-ai-crawlers-scrape-the-internet-at-large/).
- Sensible limits: one page per person's request, no stored copies or public recipe pages, always a credit and working link, and a block list for owners who object.
- Ask a lawyer before charging for it or promoting it widely.

## Fitting into projects.skrabek.com

- **Source:** a `web/` folder in this project, added to the site's `sources.json` and `build.mjs`. The shared bar is added automatically.
- **Also needed:** card, icon, share picture, landing-page counts, `recipe-printer` in the `src/.htaccess` folder list, and later a skrabek.com slide.
- **Caching:** CutStack's rules and offline file list. The link box's answers are never cached.
- **Checks:** add the app page to the deploy checks.
- **The site stays plain files.** The Worker is deployed separately, from its own folder in this project, and tested separately.

## Build plan

| Phase | What you get | Size |
|---|---|---|
| **0. One check** | One sample page printed from an iPhone. The hosting check is done | Tiny |
| **1. First version** (done) | Bookmark button, link box, clear refusal messages, Android share menu, preview, batch, units, layout, print, Recent, offline, tests | Medium |
| **2. Online, unlisted** (online, not yet tried on phones or a printer) | Added to the site's build, tried on real phones and a printer | Small |
| **3. Launch** | Card, share picture, privacy page | Small |
| **4. If wanted** | Paste, iPhone Shortcut, extension, A4 | Small to medium |

## Main risks

1. Sites refuse the link box. Three of ten refuse the Worker today. The button is the safety net.
2. iPhone printouts ignore the margins. Phase 0 shows this.
3. Someone abuses the link box. Its limits and off switch contain it, and it can't slow your server.
4. A site owner objects. Credit and the block list help.

## Decisions for you

1. **Is this a quiet tool or a public project?** Public raises the copyright and abuse questions.
2. **Should the description, notes and photo print by default?** The first version prints notes, and the other two are switches that start off.
3. **Will you keep the Android app?** If so, it covers your phone and the web app can start with desktop.
