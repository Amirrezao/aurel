/**
 * Search and sharing metadata, generated from the same data the
 * pages use, so a price or a material can never drift between the page, the
 * structured data and the share card.
 *
 *   node scripts/seo.mjs
 *
 * Rewrites, in the root HTML files:
 *  - the JSON-LD graph of each page (one <script type="application/ld+json">)
 *  - og:image / twitter:image and their alt text on product pages
 *  - public/sitemap.xml, with image entries and today's lastmod
 *
 * Structured data choices:
 *  - Product snippets, not merchant listings: nothing can be bought here, so
 *    the pages claim no seller, stock, shipping or return policy. The offer
 *    carries the price shown on the page and nothing more.
 *  - The four references are variants of one case, so each Product is
 *    isVariantOf a ProductGroup that varies by material (case) and colour
 *    (dial), with stable @ids that every page shares.
 *  - One @graph per page, linked by @id: WebSite, Organization, Person.
 *  - Every product says plainly that it is a concept.
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const esbuild = require(process.env.ESBUILD_PATH ?? '/opt/npm-tools/node_modules/esbuild');
const root = resolve(import.meta.dirname, '..');

// Load the typed catalogue (src/data/*.ts) without a TypeScript runtime.
async function load(file) {
  const out = await esbuild.build({ entryPoints: [join(root, file)], bundle: true, format: 'esm', write: false, platform: 'neutral' });
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
}
const { REFERENCES } = await load('src/data/references.ts');
const { CASES, DIALS, defaultsFor, priceOf } = await load('src/data/config.ts');

const SITE = 'https://amirrezao.github.io/aurel/';
const ID = { site: SITE + '#website', org: SITE + '#house', author: SITE + '#author', group: SITE + '#aurel-39' };
const today = new Date().toISOString().slice(0, 10);
const CONCEPT = 'A concept watch: part of a design and development portfolio, not offered for sale.';

const pageUrl = (r) => `${SITE}product-${r.slug}.html`;
const ogImage = (r) => `${SITE}og/${r.slug}.jpg`;
const ogAlt = (r) => `The ${r.name} by Maison Aurel, ${r.short.replace(/\.$/, '').toLowerCase()}, with its price and the words A concept watch boutique.`;

const author = {
  '@type': 'Person', '@id': ID.author, name: 'Amirreza Ashab',
  jobTitle: 'Web designer and front-end developer',
};
const org = {
  '@type': 'Organization', '@id': ID.org, name: 'Maison Aurel', url: SITE,
  logo: { '@type': 'ImageObject', url: SITE + 'apple-touch-icon.png', width: 180, height: 180 },
  description: 'An imagined London watch house: a concept boutique designed and built by Amirreza Ashab.',
  founder: { '@id': ID.author },
};
const website = {
  '@type': 'WebSite', '@id': ID.site, name: 'Maison Aurel', alternateName: 'Aurel', url: SITE, inLanguage: 'en-GB',
  description: 'A concept watch boutique: turn, zoom and take apart a watch built entirely in code, then try it on your wrist.',
  publisher: { '@id': ID.org }, creator: { '@id': ID.author },
};

const productId = (r) => pageUrl(r) + '#product';
const group = {
  '@type': 'ProductGroup', '@id': ID.group, productGroupID: 'AUREL-39', name: 'Aurel 39 mm',
  description: 'One 39 mm case and one self-winding movement, in four characters.',
  brand: { '@type': 'Brand', name: 'Maison Aurel' },
  variesBy: ['https://schema.org/material', 'https://schema.org/color'],
  hasVariant: REFERENCES.map((r) => ({ '@id': productId(r) })),
};

function product(r) {
  const cfg = defaultsFor(r.slug, r.strapIndex);
  const c = CASES.find((x) => x.id === cfg.case);
  const d = DIALS.find((x) => x.id === cfg.dial);
  const spec = (name, value, unitCode) => ({ '@type': 'PropertyValue', name, value, ...(unitCode ? { unitCode } : {}) });
  return {
    '@type': 'Product', '@id': productId(r), name: `${r.name} by Maison Aurel`, url: pageUrl(r),
    sku: `AUR-${r.no}-${r.slug.toUpperCase()}`,
    description: r.story,
    disambiguatingDescription: CONCEPT,
    image: [ogImage(r)],
    brand: { '@type': 'Brand', name: 'Maison Aurel' },
    category: 'Apparel & Accessories > Jewelry > Watches',
    material: c.label, color: d.label,
    isVariantOf: { '@id': ID.group },
    additionalProperty: [
      spec('Case diameter', 39, 'MMT'), spec('Lug to lug', 47, 'MMT'), spec('Water resistance', 50, 'MTR'),
      spec('Movement', 'Self-winding, small seconds at six'), spec('Crystal', 'Sapphire, front and caseback'),
      spec('Strap', `${r.strapName}, ${r.buckle}`),
    ],
    offers: { '@type': 'Offer', url: pageUrl(r), price: priceOf(cfg.case, cfg.dial).toFixed(2), priceCurrency: 'GBP', itemCondition: 'https://schema.org/NewCondition' },
  };
}

const crumbs = (items) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })),
});
const graph = (...nodes) => ({ '@context': 'https://schema.org', '@graph': nodes });

const pages = {
  'index.html': graph(website, org, author, {
    '@type': 'CollectionPage', '@id': SITE + '#page', url: SITE, name: 'Maison Aurel, a concept watch boutique',
    isPartOf: { '@id': ID.site }, about: { '@id': ID.group }, inLanguage: 'en-GB', dateModified: today,
    mainEntity: { '@type': 'ItemList', itemListElement: REFERENCES.map((r, i) => ({ '@type': 'ListItem', position: i + 1, url: pageUrl(r), name: r.name })) },
  }),
  'about.html': graph(website, org, author, {
    '@type': 'AboutPage', '@id': SITE + 'about.html#page', url: SITE + 'about.html', name: 'About this project · Maison Aurel',
    isPartOf: { '@id': ID.site }, inLanguage: 'en-GB', dateModified: today,
    about: { '@type': 'CreativeWork', name: 'Maison Aurel', creator: { '@id': ID.author },
      keywords: 'WebGPU, three.js, TSL, Web Audio, view transitions, accessibility, front-end development' },
  }, crumbs([['Maison Aurel', SITE], ['About', SITE + 'about.html']])),
  'bag.html': graph(website, { '@type': 'WebPage', '@id': SITE + 'bag.html#page', url: SITE + 'bag.html', name: 'Your bag · Maison Aurel', isPartOf: { '@id': ID.site } }),
};
for (const r of REFERENCES) {
  pages[`product-${r.slug}.html`] = graph(org, group, product(r), crumbs([['Maison Aurel', SITE], ['Collection', SITE + '#collection'], [r.name, pageUrl(r)]]));
}

const LD = /<script type="application\/ld\+json">[\s\S]*?<\/script>\n?/g;
const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

for (const [file, data] of Object.entries(pages)) {
  const path = join(root, file);
  let html = readFileSync(path, 'utf8');
  const first = html.search(LD);
  html = html.replace(LD, '');
  const tag = `<script type="application/ld+json">${json(data)}</script>\n`;
  const at = first >= 0 ? first : html.indexOf('<script type="module"');
  html = html.slice(0, at) + tag + html.slice(at);

  const r = REFERENCES.find((x) => file === `product-${x.slug}.html`);
  if (r) {
    html = html
      .replace(/(<meta (?:property="og:image"|name="twitter:image") content=")[^"]*"/g, `$1${ogImage(r)}"`)
      .replace(/(<meta (?:property="og:image:alt"|name="twitter:image:alt") content=")[^"]*"/g, `$1${attr(ogAlt(r))}"`)
      .replace('<meta property="og:type" content="website">', '<meta property="og:type" content="product">');
  }
  if (!html.includes('max-image-preview')) {
    html = html.replace('<meta name="robots" content="index, follow">', '<meta name="robots" content="index, follow, max-image-preview:large">');
  }
  writeFileSync(path, html);
  console.log(file, (json(data).length / 1024).toFixed(1) + ' KB');
}

// Sitemap: every indexable page, with its share image.
const urls = [
  [SITE, SITE + 'og-image.jpg'],
  ...REFERENCES.map((r) => [pageUrl(r), ogImage(r)]),
  [SITE + 'about.html', SITE + 'og-image.jpg'],
];
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.map(([loc, img]) => `  <url><loc>${loc}</loc><lastmod>${today}</lastmod><image:image><image:loc>${img}</image:loc></image:image></url>`).join('\n')}
</urlset>
`;
writeFileSync(join(root, 'public/sitemap.xml'), sitemap);
console.log('sitemap', urls.length, 'urls');
