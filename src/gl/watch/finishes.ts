/**
 * Metal finishes of the case, as a watch finisher would name them.
 *
 *  polished  mirror surfaces: bezel, chamfers, crown, caseback ring
 *  satin     vertical satin brushing on the flank: fine lines parallel to the
 *            watch's axis. Brushed metal stretches its highlights across the
 *            lines, so on the flank they run round the case (along the
 *            surface's u direction on the lathe).
 *  lugTop    satin brushing along the length of each lug; its highlights run
 *            across the lug (the extrusion's v direction).
 *
 * Anisotropy uses three's physically based implementation (the glTF
 * KHR_materials_anisotropy model). three derives the surface direction from
 * the texture coordinates when a mesh has no stored tangents, and every
 * generated part here has coordinates laid along its real grain. On top of
 * the lobe, the individual brushing lines are drawn as faint per-line changes
 * of roughness and tone, which is what the eye reads as "brushed" up close.
 */

import { Color, MeshPhysicalNodeMaterial } from 'three/webgpu';
import { float, floor, fwidth, hash, mix, smoothstep, uniform, uv, vec2, vec3 } from 'three/tsl';

export interface CaseFinishes {
  polished: MeshPhysicalNodeMaterial;
  satin: MeshPhysicalNodeMaterial;
  lugTop: MeshPhysicalNodeMaterial;
  steel: MeshPhysicalNodeMaterial;
  setMetal(hex: string): void;
  dispose(): void;
}

/** Anisotropy strength: high enough to streak, low enough to stay metal, not hair. */
const STRENGTH = 0.78;
/** Brushing lines across one full turn of the flank / one lug width. */
const LINES_ROUND = 2200;
const LINES_ACROSS = 140;

export function createFinishes(): CaseFinishes {
  const metal = uniform(new Color('#E9ECEE'));

  const polished = new MeshPhysicalNodeMaterial({ metalness: 1, roughness: 0.1 });
  polished.colorNode = vec3(metal);

  // Flank: lines run vertically, one per slice of u round the case. Where a
  // line is narrower than a pixel the variation fades to its average, so the
  // flank never shimmers at a distance (only the anisotropic sheen remains).
  const satin = new MeshPhysicalNodeMaterial({ metalness: 1 });
  const ur = uv().x.mul(LINES_ROUND);
  const lineR = mix(hash(floor(ur)), float(0.5), smoothstep(0.35, 0.9, fwidth(ur)));
  satin.colorNode = vec3(metal).mul(mix(0.93, 1.03, lineR));
  satin.roughnessNode = float(0.3).add(lineR.sub(0.5).mul(0.09));
  satin.anisotropyNode = vec2(STRENGTH, 0); // highlight stretched along u (round the case)

  // Lug tops: lines along the lug, one per slice of its width (v).
  const lugTop = new MeshPhysicalNodeMaterial({ metalness: 1 });
  const vl = uv().y.mul(LINES_ACROSS * 10);
  const lineL = mix(hash(floor(vl)), float(0.5), smoothstep(0.35, 0.9, fwidth(vl)));
  lugTop.colorNode = vec3(metal).mul(mix(0.93, 1.03, lineL));
  lugTop.roughnessNode = float(0.32).add(lineL.sub(0.5).mul(0.09));
  lugTop.anisotropyNode = vec2(0, STRENGTH); // highlight stretched across the lug

  const steel = new MeshPhysicalNodeMaterial({ metalness: 1, roughness: 0.25, color: '#C9CED2' });

  return {
    polished, satin, lugTop, steel,
    setMetal(hex) {
      metal.value.set(hex);
    },
    dispose() {
      [polished, satin, lugTop, steel].forEach((m) => m.dispose());
    },
  };
}
