# The link box's helper

A Cloudflare Worker. Recipe Printer sends it a link, and it fetches that page once and returns only the recipe.
Published at https://recipe-printer.skrabek.workers.dev since 30 December 2026. The app that uses it is in `../web`, and online at https://projects.skrabek.com/recipe-printer/.

## Commands

```
npm install          # once
npm test             # 15 tests in Cloudflare's own runtime, offline, about 13 seconds
npm run dev          # runs it on this computer at http://localhost:8787, for an app at http://localhost:8790
npx wrangler deploy --dry-run    # checks the settings, publishes nothing
npx wrangler deploy              # publishes it
```

## Asking for a recipe

`POST` with `{"url": "https://..."}`. A recipe comes back as `{"ok": true, "url", "siteName", "recipe", "groups", "notes"}`.
Text is as the site wrote it and can hold HTML, so **the app must clean and escape it**. `groups` is a list of
`{name, count}`: the next `count` ingredients go under that heading.

Otherwise it's `{"ok": false, "reason"}`:

| Reason | Meaning |
|---|---|
| `refused` | The site said no, or asked for a human check. Suggest the bookmark button |
| `no-recipe` | The page has no recipe data |
| `not-found`, `site-error`, `too-slow`, `unreachable` | The page is missing, or the site has a problem |
| `too-big`, `not-a-page` | Over 5 MB, or not a web page |
| `bad-link`, `bad-request` | Not a public web address |
| `left-out` | The site's owner asked to be left out |
| `busy` | A limit was reached. Try again in a minute |
| `off` | The off switch is on |

## Settings (`wrangler.jsonc`)

- **Off switch:** set `ENABLED` to `no` and publish.
- **Leave a site out:** add it to `BLOCKED_SITES`, such as `example.com, other.com`.
- **Limits per minute:** 10 per visitor, 30 per recipe site, 120 in total. Each Cloudflare location counts for itself, so they are approximate.

## What it won't do

It asks each site once, under its own name, and never works around a refusal. It follows at most 3 redirects, and won't visit
private or internal addresses, or anything that isn't an ordinary web address. It keeps no recipes, links or logs.

It can't check which numeric address a name leads to, because Workers don't allow that. It runs on Cloudflare's network rather
than the Bluehost server, so there is nothing private of ours beside it, and it only ever returns recipe fields.
