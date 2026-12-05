/**
 * Case, lugs, spring bars and crown, generated from a CaseSpec.
 *
 * Like a real case, the finishes alternate: a polished bezel, a brushed
 * flank, brushed lug tops with polished chamfers and sides, a stepped
 * caseback. Each finish is its own material (finishes.ts); the brushed ones
 * have anisotropic highlights that follow their grain.
 */

import { BufferGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, Shape, type Material } from 'three/webgpu';
import { lathe, toThree, type ProfilePoint } from '../geometry';
import type { CaseSpec } from './spec';

export interface CaseMaterials {
  polished: Material;
  /** vertical satin brushing of the flank */
  brushed: Material;
  /** satin brushing along the lug tops */
  lugTop: Material;
  /** spring bars and the crown tube: plain steel whatever the case metal */
  steel: Material;
}

export interface CaseParts {
  group: Group;
  /** radius and height of the sapphire display window in the caseback */
  backWindow: number;
  backWindowY: number;
  /** inner radius of the bezel opening (where the crystal sits) */
  opening: number;
  /** height of the dial seat */
  dialSeat: number;
}

/** A lathe whose radius is modulated around the axis (crown flutes). */
function fluted(profile: readonly ProfilePoint[], segments: number, flutes: number, depth: number, rows: (i: number) => boolean): BufferGeometry {
  const g = lathe(profile, segments);
  const n = profile.length;
  for (let s = 0; s <= segments; s++) {
    const t = (s / segments) * Math.PI * 2;
    // Rounded-square wave: flat lands with soft grooves, like a machined crown.
    const wave = Math.pow(Math.abs(Math.cos((t * flutes) / 2)), 6);
    const k = 1 - depth * wave;
    for (let i = 0; i < n; i++) {
      if (!rows(i)) continue;
      const v = (s * n + i) * 3;
      g.positions[v] *= k;
      g.positions[v + 2] *= k;
    }
  }
  const geo = toThree(g);
  geo.computeVertexNormals();
  return geo;
}

/** Side profile of one lug, in (outward distance from centre, height). */
function lugShape(spec: CaseSpec): Shape {
  const R = spec.diameter / 2;
  const tip = spec.lugToLug / 2;
  // Start well inside the case wall, measured at the lug's outer face, so no gap shows.
  const outerX = spec.lugWidth / 2 + spec.lugThickness;
  const root = Math.sqrt(R * R - outerX * outerX) - 0.12;
  const s = new Shape();
  s.moveTo(root, spec.flank);
  // Top: leaves the case just under the bezel, then drops steeply towards the
  // wrist; a pronounced drop is what makes short dress-watch lugs look elegant.
  s.bezierCurveTo(R + 0.12, spec.flank + 0.03, tip - 0.32, spec.flank - 0.02, tip, spec.flank - 0.3);
  // Tip: a short rounded end.
  s.quadraticCurveTo(tip + 0.035, spec.flank - 0.42, tip - 0.04, spec.flank - 0.5);
  // Underside: curves up so the watch hugs the wrist.
  s.bezierCurveTo(tip - 0.3, -spec.flank - 0.02, R + 0.1, -spec.flank - 0.04, root, -spec.flank - 0.06);
  s.lineTo(root, spec.flank);
  return s;
}

export function buildCase(spec: CaseSpec, mats: CaseMaterials, segments: number): CaseParts {
  const R = spec.diameter / 2;
  const top = spec.bezelTop;
  const f = spec.flank;
  const opening = R - 0.33;
  const dialSeat = top - 0.12;
  const group = new Group();
  group.name = 'case';

  // Bezel: polished, a gentle convex slope from the crystal out to the flank.
  const bezel: ProfilePoint[] = [
    [opening, dialSeat], [opening, dialSeat], [opening, top - 0.02], [opening, top - 0.02],
    [opening + 0.04, top], [R - 0.14, top - 0.04], [R - 0.06, top - 0.08], [R - 0.01, top - 0.15],
    [R, f + 0.02], [R, f + 0.02],
  ];
  // Mid-case: the straight brushed flank, with a small polished break at each edge (in the bezel and back).
  const mid: ProfilePoint[] = [[R, f + 0.02], [R, -f], [R, -f]];
  // Caseback: steps in twice, a polished ring around a brushed centre.
  const back: ProfilePoint[] = [
    [R, -f], [R - 0.03, -f - 0.06], [R - 0.12, -f - 0.12], [R - 0.12, -f - 0.12],
    [R - 0.36, -f - 0.18], [R - 0.36, -f - 0.18], [R - 0.38, spec.backBottom + 0.04], [R - 0.38, spec.backBottom + 0.04],
    [R - 0.6, spec.backBottom], [R - 0.6, spec.backBottom],
    // The display window's wall, so the case interior never shows.
    [R - 0.6, spec.backBottom + 0.12],
  ];

  group.add(
    named(new Mesh(toThree(lathe(bezel, segments)), mats.polished), 'bezel'),
    named(new Mesh(toThree(lathe(mid, segments)), mats.brushed), 'flank'),
    named(new Mesh(toThree(lathe(back, segments)), mats.polished), 'caseback-ring'),
  );

  // Lugs: one extruded side profile, chamfered, placed four times.
  // ExtrudeGeometry gives two material groups: 0 = the flat sides (polished),
  // 1 = the extruded surface: top, tip and underside (brushed).
  const lugGeo = new ExtrudeGeometry(lugShape(spec), {
    depth: spec.lugThickness - 0.04,
    bevelEnabled: true,
    // A wider bevel: the polished chamfer that catches light between the faces.
    bevelThickness: 0.03,
    bevelSize: 0.028,
    bevelSegments: 3,
    curveSegments: 20,
  });
  // Shape space (x outward, y up, extrude along z) → world: outward = -Z (12 o'clock), extrude along X.
  lugGeo.rotateY(Math.PI / 2);
  lugGeo.translate(-(spec.lugThickness - 0.04) / 2, 0, 0);
  taperLug(lugGeo, spec);
  const lugX = spec.lugWidth / 2 + spec.lugThickness / 2;
  for (const side of [-1, 1]) {
    for (const end of [0, 1]) {
      const lug = new Mesh(lugGeo, [mats.polished, mats.lugTop]);
      lug.position.set(side * lugX, 0, 0);
      lug.rotation.set(0, end * Math.PI, 0);
      lug.name = `lug-${end ? '6' : '12'}-${side < 0 ? 'left' : 'right'}`;
      group.add(lug);
    }
  }

  // Spring bars: hold the strap; visible between the lugs when the strap is off (exploded view).
  const barGeo = new CylinderGeometry(0.06, 0.06, spec.lugWidth + 0.05, 16).rotateZ(Math.PI / 2);
  const barZ = spec.lugToLug / 2 - 0.2;
  for (const z of [-barZ, barZ]) {
    const bar = new Mesh(barGeo, mats.steel);
    bar.position.set(0, spec.flank - 0.36, z); // through the lower, dropped part of the lug
    bar.name = 'spring-bar';
    group.add(bar);
  }

  // Crown at 3 o'clock: tube, then a fluted crown with a polished, domed end.
  const cr = spec.crownDiameter / 2;
  const L = spec.crownLength;
  const crownProfile: ProfilePoint[] = [
    [0, L + 0.012], [cr * 0.55, L + 0.006], [cr * 0.88, L - 0.02], [cr * 0.88, L - 0.02], // domed end
    [cr, L - 0.05], [cr, 0.05], [cr * 0.92, 0.0], [cr * 0.92, 0.0],                      // fluted body
    [0.14, 0.0],
  ];
  const crownGeo = fluted(crownProfile, Math.max(96, segments), spec.crownFlutes, 0.07, (i) => i >= 4 && i <= 5);
  crownGeo.rotateZ(-Math.PI / 2); // lathe axis Y → +X
  const crown = new Mesh(crownGeo, mats.polished);
  crown.position.set(R + 0.1, 0, 0);
  crown.name = 'crown';
  const tubeGeo = new CylinderGeometry(0.13, 0.13, 0.14, 24).rotateZ(Math.PI / 2);
  const tube = new Mesh(tubeGeo, mats.steel);
  tube.position.set(R + 0.04, 0, 0);
  tube.name = 'crown-tube';
  group.add(crown, tube);

  return { group, opening, dialSeat, backWindow: R - 0.6, backWindowY: spec.backBottom };
}

/**
 * Narrow the lug towards its tip (side to side), the gentle inward taper of
 * classic dress-watch lugs. The taper is gentle, so the original smooth
 * normals stay valid (recomputing them would facet the non-indexed extrusion).
 */
function taperLug(geo: BufferGeometry, spec: CaseSpec): void {
  const pos = geo.getAttribute('position');
  const R = spec.diameter / 2;
  const tip = spec.lugToLug / 2;
  for (let i = 0; i < pos.count; i++) {
    const out = -pos.getZ(i); // lug built pointing to −Z
    const t = Math.min(1, Math.max(0, (out - R) / (tip - R)));
    pos.setX(i, pos.getX(i) * (1 - spec.lugTaper * t * t));
  }
  pos.needsUpdate = true;
}

function named(m: Mesh, name: string): Mesh {
  m.name = name;
  return m;
}
