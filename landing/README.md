# ST Tracker — landing page

Static, zero-dependency, no build step. Three files plus icons. Deploy the folder as-is.

Intended host: **https://gsrtc.shivrajsinh.in** — that hostname is baked into `canonical`,
`hreflang`, the Open Graph tags, `robots.txt` and `sitemap.xml`. **If you host it anywhere else,
change it in those five places or the SEO works against you**: a canonical pointing at a domain
you do not serve tells Google to index the wrong URL.

## Why it is built the way it is

- **The Gujarati edition has its own URL** (`?lang=gu`). Language held only in `localStorage` is
  invisible to a crawler, so half the content would never be indexed and a link could not be
  shared in the language it was read in. `<html lang>`, `<title>` and the meta description all
  follow the switch.
- **Structured data**: `WebApplication`, `FAQPage` and `WebSite` blocks. The FAQ block is what
  Google lifts into rich results, which is most of the ranking value on the page.
- **The app screens are markup, not screenshots.** They stay sharp at any size, weigh nothing,
  follow the reader's theme, and cannot go stale the way a picture of last month's build does.
  To use real screenshots instead, replace each `.shot-frame` with
  `<img src="screens/track.png" width="..." height="..." loading="lazy" alt="...">` — keep the
  `width`/`height` so the page does not jump while they load.
- **Reveal animations only hide content once JavaScript has run** (`.js .reveal`). A page that
  hides its own text when a script fails is worse than a page with no animation.
- **Theme has three states**, not two: auto, light, dark. Someone who has never chosen should
  follow their phone at dusk; someone who has chosen should be obeyed.

## Deploy

Any static host. Vercel, Netlify and Cloudflare Pages all serve this directory unchanged;
`_headers` is read by Netlify and Cloudflare Pages.

    npx vercel deploy --prod        # or drag the folder into Netlify

After the DNS is live, submit `https://gsrtc.shivrajsinh.in/sitemap.xml` in Google Search
Console — the sitemap declares both language URLs and pairs them with hreflang.

## Checked

No console errors, no horizontal overflow, all reveals fire, counters animate, both themes,
both languages, and the language switch round-trips losslessly back to English.
