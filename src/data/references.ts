/**
 * The four Maison Aurel references: one typed source of truth for every page
 * (home stand, product pages, bag, configurator) and for the 3D renderer. Colours are the watch's own materials, not UI colours.
 */

export type Slug = 'nocturne' | 'ivoire' | 'sanguine' | 'onyx';

/** Material colours: m = case metal (light→dark), d = dial (centre→edge),
 *  dt = dial print, h = hands, s = strap faces, st = stitching. */
export interface WatchSkin {
  m1: string; m2: string; m3: string;
  d1: string; d2: string; dt: string;
  h1: string; h2: string;
  s1: string; s2: string; st: string;
}

export interface Reference {
  no: '01' | '02' | '03' | '04';
  slug: Slug;
  name: string;
  /** The hour of the night this reference stands for ("Aurel at Midnight"). */
  hour: string;
  price: string;
  /** One line for collection cards. */
  short: string;
  /** Two sentences for the home stand. */
  desc: string;
  /** The longer story on the product page. */
  story: string;
  caseLabel: string;
  dialShort: string;
  dial: string;
  strapName: string;
  /** Index into the product page's strap list. */
  strapIndex: number;
  buckle: string;
  skin: WatchSkin;
  /** Ambient colour behind the product stage. */
  glow: string;
}

const STEEL = { m1: '#E9ECEE', m2: '#A9B0B5', m3: '#5E666C' } as const;

export const REFERENCES: readonly Reference[] = [
  {
    no: '01', slug: 'nocturne', name: 'Nocturne', hour: '23:00', price: '£6,400',
    short: 'Petrol sunray dial, brushed steel.',
    desc: 'A petrol sunray dial that moves from teal to near black as the wrist turns. Brushed steel case, small seconds at six.',
    story: 'A petrol sunray dial that moves from teal to near black as the wrist turns. The case is brushed steel with a polished inner bevel, and the seconds run in their own register at six.',
    caseLabel: 'Brushed steel, 39 mm', dialShort: 'Petrol sunray', dial: 'Petrol sunray, applied indices',
    strapName: 'Petrol calf leather', strapIndex: 0, buckle: 'steel pin buckle',
    skin: { ...STEEL, d1: '#1F5560', d2: '#0A2229', dt: '#E8E2D4', h1: '#F4F5F6', h2: '#AEB5BA', s1: '#1B2B30', s2: '#0F1A1E', st: '#5C7A80' },
    glow: '#1A272C',
  },
  {
    no: '02', slug: 'ivoire', name: 'Ivoire', hour: '06:00', price: '£14,800',
    short: 'Bone dial, rose gold case.',
    desc: 'A warm bone dial in a rose gold case, with hands cut from the same metal. The dress watch of the four.',
    story: 'A warm bone dial in a rose gold case, with hands and indices cut from the same metal. The quietest of the four, and the one made for a shirt cuff.',
    caseLabel: 'Rose gold, 39 mm', dialShort: 'Bone, satin finish', dial: 'Bone, satin finish, gold indices',
    strapName: 'Chestnut calf leather', strapIndex: 2, buckle: 'rose gold pin buckle',
    skin: { m1: '#F3D2BC', m2: '#C99577', m3: '#7D5340', d1: '#F4EEDF', d2: '#D9CDB4', dt: '#3A2E25', h1: '#C99577', h2: '#8A5E48', s1: '#6B4630', s2: '#47301F', st: '#C9A77A' },
    glow: '#2A2320',
  },
  {
    no: '03', slug: 'sanguine', name: 'Sanguine', hour: '04:00', price: '£6,900',
    short: 'Oxblood lacquer, brushed steel.',
    desc: 'Oxblood lacquer over a sunray base, in steel. Dark in the shade, deep red under a lamp.',
    story: 'Oxblood lacquer laid over a sunray base. In the shade it reads almost black; under a lamp it turns deep red, and the steel hands catch every change.',
    caseLabel: 'Brushed steel, 39 mm', dialShort: 'Oxblood lacquer', dial: 'Oxblood lacquer over sunray',
    strapName: 'Burgundy calf leather', strapIndex: 3, buckle: 'steel pin buckle',
    skin: { ...STEEL, d1: '#7A1E2A', d2: '#2E090F', dt: '#F1E4D6', h1: '#F4F5F6', h2: '#AEB5BA', s1: '#2A1114', s2: '#1A0A0C', st: '#9A4A52' },
    glow: '#2A1518',
  },
  {
    no: '04', slug: 'onyx', name: 'Onyx', hour: '01:00', price: '£7,200',
    short: 'Blackened steel, champagne hands.',
    desc: 'Blackened steel, a black dial and champagne hands. The only reference with a gilt minute track.',
    story: 'Blackened steel, a black dial and champagne hands. The only reference with a gilt minute track, so the time reads in gold against the dark.',
    caseLabel: 'Blackened steel, 39 mm', dialShort: 'Black, gilt track', dial: 'Black, gilt minute track',
    strapName: 'Black calf leather', strapIndex: 1, buckle: 'blackened steel pin buckle',
    skin: { m1: '#5A5F63', m2: '#2B2E31', m3: '#111315', d1: '#2A2C2E', d2: '#0A0B0C', dt: '#C9A77A', h1: '#E2C9A4', h2: '#A8875C', s1: '#17181A', s2: '#0C0D0E', st: '#C9A77A' },
    glow: '#1C1E20',
  },
];

export function referenceBySlug(slug: string): Reference | undefined {
  return REFERENCES.find((r) => r.slug === slug);
}
