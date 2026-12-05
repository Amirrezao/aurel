/**
 * The watch as numbers. Every part of the 3D model is generated from this
 * spec, so a new reference, a 36 mm or 41 mm size, or a thinner case is a
 * change of numbers, not of geometry.
 *
 * Units: 1 = 10 mm. Axes: the dial faces +Y, 12 o'clock points to -Z,
 * 3 o'clock (the crown) points to +X.
 */

export interface CaseSpec {
  /** case diameter without crown (39 mm) */
  diameter: number;
  /** lug tip to lug tip (47 mm) */
  lugToLug: number;
  /** distance between the lugs, where the strap goes (20 mm) */
  lugWidth: number;
  /** thickness of one lug, side to side (2.3 mm) */
  lugThickness: number;
  /** top of the bezel (above the case centre line) */
  bezelTop: number;
  /** lowest point of the caseback */
  backBottom: number;
  /** half-height of the straight, brushed flank */
  flank: number;
  /** how much narrower (side to side) a lug is at its tip than at its root, 0–1 */
  lugTaper: number;
  /** crown: diameter, length, number of flutes */
  crownDiameter: number;
  crownLength: number;
  crownFlutes: number;
}

export const CASE_39: CaseSpec = {
  diameter: 3.9,
  lugToLug: 4.7,
  lugWidth: 2.0,
  lugThickness: 0.24,
  lugTaper: 0.22,
  // 9.8 mm without the crystal: a dress-watch thickness (the domed crystal adds the rest).
  bezelTop: 0.48,
  backBottom: -0.5,
  flank: 0.26,
  crownDiameter: 0.56,
  crownLength: 0.34,
  crownFlutes: 28,
};
