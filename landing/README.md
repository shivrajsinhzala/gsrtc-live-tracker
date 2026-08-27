# ST Tracker — landing page

Static, zero-dependency, no build step. Deploy the folder as-is.

## Pages

- **`index.html`** — the marketing homepage: hero, comparison against the official app, features,
  screenshots, popular routes, guides, FAQ. Every CTA on it links out to `tracker.shivrajsinh.in`
  — this domain never runs the tracker itself, on purpose. If this page ever starts to feel like
  the app rather than an advertisement for it, that's the bug to fix: nothing here should try to
  show a live bus.
- **`gsrtc-tracker.html`**, **`gsrtc-live-bus-tracking.html`**, **`st-bus-tracking.html`**,
  **`st-bus-live-location.html`** — hand-written, hitting the four highest-intent search phrases.
  Each has its own angle (comparison table, technical how-it-works, method-by-method guide,
  step-by-step how-to) rather than being a reworded copy of the homepage or of each other. Search
  engines treat near-duplicate pages built only to catch keyword variants as doorway pages and can
  suppress all of them — the differentiation here is deliberate, not decorative.
- **21 more pages, generated from `pages.data.mjs` by `scripts/build-landing-pages.mjs`** — see
  that file's own header comment for how to add or edit one. They split across three kinds, each
  with a real reason to be a separate page rather than a copy with the keyword swapped:
  - **Feature pages** (8): number plate format, fleet size, nearby stops, delay status, crowd
    reports, arrival alerts, timetable search, "is there a GSRTC app" — one page per distinct
    thing the app does.
  - **Route pages** (6): one page per city pair, covering *both* directions on it rather than a
    separate near-identical page per direction — the classic "X to Y" / "Y to X" duplicate trap.
    Every link on these uses a station ID already established elsewhere in this repo (the
    `CITY` map in `pages.data.mjs`, sourced from the same IDs `index.html`'s route chips already
    use) — never a guessed one, since a wrong ID sends a reader to an empty search silently.
  - **City hub pages** (7): one per city already covered by a route page, listing the real
    routes out of it.

  All of it is reachable by more than the sitemap: the homepage's `#guides` and `#routes`
  sections link to every guide, route and city page, and each generated page links back to at
  least two related ones. Nothing here is an orphan page found only by a crawler.
  Adding a new one: give it a genuinely different job, not a synonym of an existing page's title,
  and re-run the generator (`node scripts/build-landing-pages.mjs`) plus add it to `sitemap.xml`.

Intended host: **https://gsrtc.shivrajsinh.in** — that hostname is baked into `canonical`,
`hreflang`, the Open Graph tags, `robots.txt` and `sitemap.xml`. **If you host it anywhere else,
change it in those five places or the SEO works against you**: a canonical pointing at a domain
you do not serve tells Google to index the wrong URL.

## It shares the app's design tokens

`:root` in `styles.css` is a copy of the app's palette from `web/styles.css` — same navy
(`#1b3c77`), same surfaces, same ink, same radii, same font stack, same background wash, and the
same dark palette. Verified token-for-token: 29 shared light tokens and 23 dark, none differing.
There are no hard-coded colours anywhere below the token block.

**If the app's palette changes, copy it here too.** A marketing page in different colours from
the product it is selling reads as a different product.

## Why it is built the way it is

- **The Gujarati edition has its own URL** (`?lang=gu`). Language held only in `localStorage` is
  invisible to a crawler, so half the content would never be indexed and a link could not be
  shared in the language it was read in. `<html lang>`, `<title>` and the meta description all
  follow the switch.
- **Structured data**: `WebApplication`, `FAQPage` and `WebSite` blocks. The FAQ block is what
  Google lifts into rich results, which is most of the ranking value on the page.
- **The app screens are real captures of the live app**, taken by `node scripts/shoot.mjs`.
  Each is shot twice, light and dark, and the page serves whichever matches the reader — the
  `<source media>` handles the system preference with no JavaScript, and `applyTheme` rewrites
  the `srcset` when the toggle is used. Inside a `<picture>` a matching `<source>` always beats
  the `<img src>`, so rewriting the img alone does nothing; that is the bug this note exists to
  stop being reintroduced.
  WebP only, at 560x1204 — the PNGs were 1.5MB for the set and WebP is 216KB, of which one
  theme's ~108KB is ever fetched. **Re-run the script whenever the app's look changes**; that is
  the standing cost of using photographs of software rather than drawings of it.
- **Reveal animations only hide content once JavaScript has run** (`.js .reveal`). A page that
  hides its own text when a script fails is worse than a page with no animation.
- **Theme has three states**, not two: auto, light, dark. Someone who has never chosen should
  follow their phone at dusk; someone who has chosen should be obeyed.

## Google Tag Manager / GA4

`analytics.js` is a same-origin loader shared by every page in this folder — one line to edit,
not one per page. It is **inert by default**: `GTM_ID` is a placeholder (`GTM-XXXXXXX`), and the
file checks for that placeholder before doing anything, so nothing is fetched and no phantom
container ID is ever pinged until it is actually configured.

To turn it on:
1. Create a GTM container (and a GA4 property + tag inside it, if that's the goal) in
   [Google Tag Manager](https://tagmanager.google.com).
2. Put the real container ID (`GTM-XXXXXXX`) into the `GTM_ID` constant at the top of
   `analytics.js`. That's the only file that needs it — every page picks it up automatically.
3. Deploy. `landing/_headers` already allows `googletagmanager.com` and `google-analytics.com`
   in its CSP, so there is no second file to update.

Deliberately **not** Google's own inline bootstrap snippet: that snippet is an inline `<script>`,
which would need `'unsafe-inline'` in `script-src` to run. Loading it from this same-origin file
instead keeps the CSP to `'self'` plus one named external host — same discipline the app itself
uses for its own CSP (see `server/proxy.mjs`).

**This is scoped to the landing pages only, not the tracker app at `tracker.shivrajsinh.in`.**
The app's own `web/privacy.html` explicitly promises "no advertising IDs, cross-site trackers, or
anything given to a third party" — adding Google Analytics there would need that promise rewritten
first, and its CSP is `script-src 'self'` with no exceptions carved out yet. That's a product
decision for the owner to make deliberately, not a side effect of a landing-page analytics change.

## Releasing a change

`styles.css` and `app.js` carry a `?v=` stamp in `index.html`. **Bump it when you change
either**, or a visitor with the old file cached gets new markup against an old stylesheet —
which is exactly how the theme-swap looked broken while it was in fact fixed.

## Deploy

Any static host. Vercel, Netlify and Cloudflare Pages all serve this directory unchanged;
`_headers` is read by Netlify and Cloudflare Pages.

    npx vercel deploy --prod        # or drag the folder into Netlify

After the DNS is live, submit `https://gsrtc.shivrajsinh.in/sitemap.xml` in Google Search
Console — the sitemap declares both language URLs and pairs them with hreflang.

## Checked

No console errors, no horizontal overflow, all reveals fire, counters animate, both themes,
both languages, and the language switch round-trips losslessly back to English.
