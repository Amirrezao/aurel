# Maison Aurel

A concept luxury watch boutique, designed and built from scratch by **Amirreza Ashab** as a portfolio piece. The brand is fictional and prices are illustrative.

Live: <https://amirrezao.github.io/aurel/>

## The idea: "Aurel at Midnight"

The site lives in the visitor's own time. By day the watches sit under studio light; after 8 pm the dial lights itself and the page reads the lume. The light phase (`day`, `dusk`, `night`, `dawn`) comes from the local clock only, with no location or personal data. See [`docs/creative-direction.md`](docs/creative-direction.md).

## Stack

| Layer | Choice |
|---|---|
| Build | Vite 8 (Rolldown), multi-page |
| Language | TypeScript 7, strict, throughout (3D engine, runtime, data, page components) |
| Rendering | Static HTML snapshot per page, hydrated by a small runtime (`src/runtime/dc.ts`) |
| Styling | CSS with design tokens in OKLCH and Display P3 (`src/styles/tokens.css`) |
| Type | Bodoni Moda (weight + optical size) and Hanken Grotesk, self-hosted variable fonts via Fontsource, with metric-matched fallbacks so the font swap causes no layout shift |
| 3D | three.js r187 `WebGPURenderer` with TSL materials (same scene on WebGPU or WebGL2), procedural geometry and a procedural studio environment, Khronos PBR Neutral tone mapping, render-on-demand with GPU tiers and adaptive resolution (`src/gl/`; `lab.html` is a test bench for the dev server only, not published) |
| Motion | Cross-document View Transitions, CSS and requestAnimationFrame |
| Security | Strict Content Security Policy (no `eval`, no inline handlers, one hashed inline script) and Trusted Types: HTML reaches the DOM only through one named policy |

## Structure

```
index.html, about.html, bag.html, product-*.html   pages: <head> + static snapshot in <x-dc>
src/
  entries/      one entry per page type (home, product, bag, about)
  gl/           3D engine: engine.ts (renderer lifecycle), gpu-tier.ts, quality.ts (adaptive resolution), studio.ts, geometry.ts (lathe), three.d.ts
  data/         references.ts (the four watches) and config.ts (cases, dials, prices): one typed source for every page
  runtime/      dc.ts (templates + hydration), bag.ts, phase.ts, transitions.ts, scroll.ts, sound.ts, concierge.ts
  templates/    live page templates, imported as strings
  pages/        page components: page-base.ts (sound, pointer polish, scroll memory shared by every page) and one per page
  styles/       tokens.css, base.css, transitions.css, one stylesheet per page
  assets/       textures bundled by Vite
public/         files served as-is (icons, share images in og/, robots.txt, sitemap.xml, sw.js)
scripts/        prerender.py, check-snapshots.py (+ snapshot_hash.py), preview-build.mjs, seo.mjs, posters.py, a11y-audit.py, device-tests.py
(tests/)       not in the repository: created locally by `npm run test:devices`, which stores visual baselines there
docs/           creative direction
```

## How a page works

1. The HTML file already contains the full rendered page inside `<x-dc>`, so the first frame paints before any script runs, and search engines, crawlers and visitors without JavaScript read the whole page.
2. A tiny inline script in `<head>` sets the light phase before that first frame.
3. The page bundle renders the template and **hydrates**: it keeps every snapshot node that matches and only patches what differs. Nothing is thrown away, so nothing flashes.

## Scripts

```bash
npm install
npm run dev          # local dev server
npm run build        # type-check, then production build into dist/
npm run preview      # serve dist/
npm run lint         # Oxlint
npm run prerender    # rebuild the static snapshots from the templates (needs Python + Playwright)
npm run posters      # re-render the first-paint posters from the 3D watch (after changing its look)
npm run seo          # regenerate structured data, share-image tags and the sitemap from src/data
npm run a11y         # accessibility audit of every page: desktop and phone, day and midnight, reduced motion
npm run test:devices # journeys and visual comparisons on seven emulated devices, on every installed browser engine
```

After editing a template, run `npm run prerender` so the snapshot in each HTML file matches what the page renders. After changing a price, material or description in `src/data`, run `npm run seo`. The build checks this: `scripts/check-snapshots.py` stops it when a snapshot is older than its templates, page components or data.

## The adviser

A client adviser in the corner of every page (`src/runtime/concierge.ts`). Every answer is written in advance by the house: a three-question fitting that ends on a real case, dial and price, and notes on size, movement, water resistance, delivery, returns, warranty, engraving, straps and the salon. Typed questions are matched to those notes by keyword; anything else gets an honest "I don't have a note on that". The conversation is an ARIA log, so a screen reader hears each new line once.

## Try it on

On every product page, "Try it on" opens the camera and draws the watch on the visitor's wrist (`src/ar/try-on.ts`, loaded only when asked for). A hand-landmark model running on the device places it just above the wrist joint, sizes the 39 mm case from the knuckles and turns it so the crown faces the hand. Without the model (offline, blocked, older devices) the watch is placed by hand: drag, pinch, scroll, turn. The camera picture never leaves the device, and the camera is released as soon as the dialog closes.

## First paint

The 3D engine is fetched as soon as the page starts, and draws when its stage is near. Until its first frame, the stage shows a poster rendered from the 3D watch itself (`public/poster/`, made by `scripts/posters.py`): one per reference, for day and night, at the two layouts whose framing differs. Only the poster that matches is downloaded (about 15–40 KB), and the live renderer takes over with a 0.3 s cross-fade, so the page opens on the 3D look.

## Search and sharing

Each page carries one JSON-LD graph generated by `scripts/seo.mjs`: WebSite, Organization and Person on every page, and on product pages a Product that is a variant of one ProductGroup (the 39 mm case, varying by case material and dial colour). The pages are marked up as product snippets, not merchant listings: nothing is for sale, so there is no seller, stock or shipping claim, and every product says it is a concept. Each reference has its own share card in `public/og/`, rendered from the 3D watch itself.

## Deploy

Pushing to `main` runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml): install, type-check, lint, build, verify every page and its snapshot, then publish to GitHub Pages. Pull requests get the same checks without deploying. The token is read-only except in the deploy job; Dependabot keeps actions and packages current with a 7-day cooldown. In repository settings, set Pages > Source to **GitHub Actions**.

## Licence

All rights reserved. See [LICENSE](LICENSE).
