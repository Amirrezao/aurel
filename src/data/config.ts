/**
 * The configurator's options and prices, and how a configuration
 * is written into a URL so it can be shared.
 *
 * Prices are built from parts, and the four references are simply four
 * configurations of them: Nocturne = steel + petrol (£6,400), Sanguine =
 * steel + oxblood lacquer (£6,900), Onyx = blackened steel + black dial
 * (£7,200), Ivoire = rose gold + bone dial (£14,800). So a mixed watch is
 * priced the same way as the catalogue, never by invention. (Concept
 * project: illustrative prices.)
 *
 * The URL holds only what differs from the page's own reference, with short
 * readable values: product-nocturne.html?case=gold&dial=oxblood&strap=chestnut
 * &engrave=FOR%20A. Unknown or malformed values are ignored, never trusted.
 */

import type { Slug } from './references';
import { formatMoney } from '../runtime/i18n';

export interface Option { id: string; ref: Slug; label: string }
export const CASES: (Option & { price: number })[] = [
  { id: 'steel', ref: 'nocturne', label: 'Brushed steel', price: 6400 },
  { id: 'black', ref: 'onyx', label: 'Blackened steel', price: 7000 },
  { id: 'gold', ref: 'ivoire', label: 'Rose gold', price: 14600 },
];
export const DIALS: (Option & { premium: number })[] = [
  { id: 'petrol', ref: 'nocturne', label: 'Petrol sunray', premium: 0 },
  { id: 'bone', ref: 'ivoire', label: 'Bone satin', premium: 200 },
  { id: 'oxblood', ref: 'sanguine', label: 'Oxblood lacquer', premium: 500 },
  { id: 'black', ref: 'onyx', label: 'Black, gilt track', premium: 200 },
];
/** Same order as the product page's strap list. */
export const STRAP_IDS = ['petrol', 'black', 'chestnut', 'burgundy'] as const;

const CASE_OF: Record<Slug, string> = { nocturne: 'steel', ivoire: 'gold', sanguine: 'steel', onyx: 'black' };
const DIAL_OF: Record<Slug, string> = { nocturne: 'petrol', ivoire: 'bone', sanguine: 'oxblood', onyx: 'black' };

export interface Config { case: string; dial: string; strap: number; engrave: string }

export function defaultsFor(slug: Slug, strapIndex: number): Config {
  return { case: CASE_OF[slug], dial: DIAL_OF[slug], strap: strapIndex, engrave: '' };
}

export function priceOf(caseId: string, dialId: string): number {
  const c = CASES.find((x) => x.id === caseId) ?? CASES[0];
  const d = DIALS.find((x) => x.id === dialId) ?? DIALS[0];
  return c.price + d.premium;
}

export const money = (n: number) => formatMoney(n);

/** Engraving the URL may carry: the same 20 characters the field allows. */
const clean = (s: string) => s.toUpperCase().replace(/[^A-Z0-9 .&'\-·]/g, '').slice(0, 20);

export function readConfig(search: string, base: Config): Config {
  const q = new URLSearchParams(search);
  const out = { ...base };
  const c = q.get('case'), d = q.get('dial'), s = q.get('strap'), e = q.get('engrave');
  if (c && CASES.some((x) => x.id === c)) out.case = c;
  if (d && DIALS.some((x) => x.id === d)) out.dial = d;
  if (s) { const i = (STRAP_IDS as readonly string[]).indexOf(s); if (i >= 0) out.strap = i; }
  if (e) out.engrave = clean(e);
  return out;
}

/** The query string for a configuration: only what differs from the defaults. */
export function writeConfig(cfg: Config, base: Config, search: string): string {
  const q = new URLSearchParams(search);
  const set = (k: string, v: string, def: string) => { if (v && v !== def) q.set(k, v); else q.delete(k); };
  set('case', cfg.case, base.case);
  set('dial', cfg.dial, base.dial);
  set('strap', STRAP_IDS[cfg.strap] ?? '', STRAP_IDS[base.strap] ?? '');
  set('engrave', clean(cfg.engrave), '');
  const s = q.toString();
  return s ? '?' + s : '';
}
