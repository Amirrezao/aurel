/**
 * Dial layout and finish, as data. The layout follows the site's existing
 * drawn watch exactly (same proportions, measured on its 124 px dial radius),
 * so the 3D watch and the drawn one are the same design.
 *
 * Lengths here are fractions of the dial radius.
 */

import type { Reference } from '../../data/references';

/**
 * sunray   radial brushing: rays light up in turn as the dial moves (Nocturne)
 * clous    Clous de Paris guilloché: a field of tiny square pyramids (Ivoire)
 * lacquer  deep transparent lacquer over a sunray base (Sanguine)
 * matte    a fine, stone-like grain that drinks the light (Onyx)
 */
export type DialFinish = 'sunray' | 'clous' | 'lacquer' | 'matte';

export interface DialSpec {
  finish: DialFinish;
  /** dial colours, centre → edge */
  centre: string;
  edge: string;
  /** printed details (track, logo, small seconds) */
  print: string;
  /** printed details are metal (gilt) rather than ink */
  gilt: boolean;
  /** applied indices and hands */
  hands: string;
  /** shadow-side facet tint of hands and indices */
  handsShade: string;
  /** dial clear lacquer (0–1) */
  lacquer: number;
  /** colour of the lume's glow in the dark (Super-LumiNova grade) */
  lume: string;
}

/** Super-LumiNova afterglow colours: C3 glows green, BGW9 blue-white, and
 *  "Old Radium" a warm yellow-green that suits gold and champagne hands. */
export const LUME = { c3: '#7DF5A0', bgw9: '#A8DCFF', oldRadium: '#E3E89A' } as const;

/** Shared layout of every Aurel dial. */
export const LAYOUT = {
  // 60-step minute track
  trackOuter: 116 / 124,
  trackTick: 0.045,
  // applied baton indices
  indexInner: 84 / 124,
  indexOuter: 104 / 124,
  indexWidth: 5 / 124,
  // logo and line under it (centre of the text, from the dial centre towards 12)
  logoY: 66 / 124,
  logoSize: 12 / 124,
  subTextY: 52 / 124,
  subTextSize: 5 / 124,
  // small seconds at six
  subCentre: 58 / 124,
  subRadius: 29 / 124,
  // hands: tip and tail distance from the pivot, widest width
  hour: { tip: 60 / 124, tail: 12 / 124, width: 10 / 124 },
  minute: { tip: 98 / 124, tail: 14 / 124, width: 8 / 124 },
  seconds: { tip: 24 / 124, tail: 8 / 124, width: 2 / 124 },
  pin: 6 / 124,
} as const;

const FINISH: Record<Reference['slug'], { finish: DialFinish; gilt: boolean; lacquer: number; lume: string }> = {
  nocturne: { finish: 'sunray', gilt: false, lacquer: 0.7, lume: LUME.bgw9 },
  ivoire: { finish: 'clous', gilt: false, lacquer: 0.25, lume: LUME.oldRadium },
  sanguine: { finish: 'lacquer', gilt: false, lacquer: 1, lume: LUME.c3 },
  onyx: { finish: 'matte', gilt: true, lacquer: 0.15, lume: LUME.oldRadium },
};

export function dialSpecFor(ref: Reference): DialSpec {
  const f = FINISH[ref.slug];
  return {
    ...f,
    centre: ref.skin.d1,
    edge: ref.skin.d2,
    print: ref.skin.dt,
    hands: ref.skin.h1,
    handsShade: ref.skin.h2,
  };
}
