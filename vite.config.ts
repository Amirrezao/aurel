import { defineConfig } from 'vite';
import { resolve } from 'node:path';

/**
 * Maison Aurel: multi-page site, one HTML entry per page.
 * The four product pages share one bundle (src/entries/product.ts).
 * Deployed under https://amirrezao.github.io/aurel/, hence the base.
 */
const pages = ['index', 'about', 'bag', 'product-nocturne', 'product-ivoire', 'product-sanguine', 'product-onyx'];
const input = Object.fromEntries(pages.map((p) => [p, resolve(import.meta.dirname, `${p}.html`)]));
// lab.html, the 3D engine's test bench, is served by the dev server only and is
// never part of the published site.

export default defineConfig({
  base: '/aurel/',
  appType: 'mpa',
  // Vite 8: the top-level input is used by both the dev server and the build.
  input,
  build: {
    // Also set for the build itself, so every page is built on any Vite 8.x.
    rolldownOptions: { input },
    target: 'es2022',
    cssMinify: true,
    assetsInlineLimit: 0, // keep textures as cacheable files
  },
});
