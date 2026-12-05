/**
 * Offline preview build: mirrors what `vite build` produces (bundled ES
 * modules, one stylesheet per page, hashed assets, relative URLs) using
 * esbuild directly. Used where Vite cannot be installed; the real deploy
 * runs `vite build` on GitHub Actions.
 *
 *   node scripts/preview-build.mjs [outDir] [--no-csp]
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, rmSync, mkdirSync, cpSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const esbuild = require(process.env.ESBUILD_PATH ?? '/opt/npm-tools/node_modules/esbuild');

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const out = resolve(root, args.find((a) => !a.startsWith('--')) ?? 'preview');
const keepCsp = !args.includes('--no-csp');

const rawPlugin = {
  name: 'raw',
  setup(build) {
    build.onResolve({ filter: /\?raw$/ }, (a) => ({ path: resolve(a.resolveDir, a.path.slice(0, -4)), namespace: 'raw' }));
    build.onLoad({ filter: /.*/, namespace: 'raw' }, (a) => ({ contents: readFileSync(a.path, 'utf8'), loader: 'text' }));
  },
};

// Offline: the Fontsource packages cannot be installed here, so the preview
// loads the same families from Google Fonts instead (production self-hosts).
const fontShim = {
  name: 'font-shim',
  setup(build) {
    build.onResolve({ filter: /^@fontsource-variable\// }, (a) => ({ path: a.path, namespace: 'font-shim' }));
    build.onLoad({ filter: /.*/, namespace: 'font-shim' }, () => ({ contents: '', loader: 'css' }));
  },
};
const GOOGLE_FONTS = '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n' +
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital,opsz,wght@0,6..96,400..700;1,6..96,400..700&amp;family=Hanken+Grotesk:wght@300..600&amp;display=swap">\n';

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, 'public'), out, { recursive: true });

const entries = ['home', 'product', 'bag', 'about'];
const result = await esbuild.build({
  entryPoints: Object.fromEntries(entries.map((e) => [e, join(root, 'src/entries', `${e}.ts`)])),
  bundle: true,
  splitting: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  sourcemap: false,
  outdir: join(out, 'assets'),
  entryNames: '[name]-[hash]',
  chunkNames: 'chunk-[hash]',
  assetNames: '[name]-[hash]',
  metafile: true,
  loader: { '.png': 'file', '.jpg': 'file', '.svg': 'file', '.woff2': 'file' },
  plugins: [rawPlugin, fontShim],
  logLevel: 'warning',
});

// Map each entry to its built JS and CSS file names.
const built = {};
for (const [file, meta] of Object.entries(result.metafile.outputs)) {
  if (!meta.entryPoint) continue;
  const name = meta.entryPoint.split('/').pop().replace('.ts', '');
  built[name] = { js: file.split('/').pop(), css: meta.cssBundle?.split('/').pop() };
}

// lab.html is the dev server's test bench: never part of a published build.
for (const page of readdirSync(root).filter((f) => f.endsWith('.html') && f !== 'lab.html')) {
  let html = readFileSync(join(root, page), 'utf8');
  html = html.replace(/<script type="module" src="\/src\/entries\/(\w+)\.ts"><\/script>/, (_m, entry) => {
    const b = built[entry];
    const css = b.css ? `<link rel="stylesheet" href="./assets/${b.css}">\n` : '';
    return `${keepCsp ? '' : GOOGLE_FONTS}${css}<script type="module" src="./assets/${b.js}"></script>`;
  });
  if (!keepCsp) html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n?/, '');
  writeFileSync(join(out, page), html);
}

const sizes = Object.entries(result.metafile.outputs).map(([f, m]) => `${f.split('/').pop()} ${(m.bytes / 1024).toFixed(1)} KB`);
console.log(`built ${Object.keys(built).length} entries into ${out}\n  ${sizes.join('\n  ')}`);
