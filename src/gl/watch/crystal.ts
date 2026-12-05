/**
 * Sapphire crystals: a gently domed one over the dial and a flat display
 * window in the caseback.
 *
 * Sapphire's refractive index is 1.77 (glass is 1.5), so bare sapphire
 * mirrors about 7.7 % of the light at every surface face-on. Watch crystals
 * carry an anti-reflective coating that removes most of it and leaves a
 * faint residual reflection, usually blue (the coating cancels yellow and red
 * best). That blue sheen is modelled here: specular tinted blue, at about a
 * third of bare sapphire's strength.
 *
 * Two ways to draw it (see glassModeFor: coated by default):
 *  - on request: true transmission. The dome refracts what is beneath
 *    it, so the dial's edge is slightly magnified as through a real domed
 *    crystal. It costs an extra copy of the scene behind the glass per frame.
 *  - everyone else: a thin coated shell. Reflections are physically based
 *    (Fresnel: faint face-on, strong at grazing angles) and added over the
 *    dial with premultiplied blending, so the dial is never dimmed or hazed;
 *    there is no bending of the image, which a 1 mm crystal barely shows.
 */

import { AddEquation, CustomBlending, Mesh, MeshPhysicalNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, type BufferGeometry } from 'three/webgpu';
import { float, mix, normalView, positionViewDirection, pow, vec3 } from 'three/tsl';
import { lathe, toThree, type ProfilePoint } from '../geometry';
import { maskFromBloom } from '../bloom-mask';

export const SAPPHIRE_IOR = 1.77;
/** Residual reflection of a blue anti-reflective coating. */
const AR_TINT = vec3(0.62, 0.78, 1.0);
const AR_STRENGTH = 0.35;

export type GlassMode = 'refract' | 'coated';

function domeProfile(radius: number, rimY: number, rise: number): ProfilePoint[] {
  // A spherical cap sampled from the centre out (the lathe turns it round).
  const pts: ProfilePoint[] = [];
  const n = 18;
  for (let i = 0; i <= n; i++) {
    const r = (i / n) * radius;
    const t = r / radius;
    pts.push([r, rimY + rise * (1 - t * t)]);
  }
  return pts;
}

/**
 * Glass must not cover the lume in the bloom pass: it writes a fully
 * transparent "nothing" to the emissive output, so whatever glows beneath it
 * (the hands) passes straight through to the bloom.
 */
function keepGlowBeneath(m: MeshPhysicalNodeMaterial): MeshPhysicalNodeMaterial {
  maskFromBloom(m); // never part of the lume bloom (see bloom-mask.ts)
  return m;
}

function coatedMaterial(): MeshPhysicalNodeMaterial {
  const m = new MeshPhysicalNodeMaterial({
    metalness: 0,
    roughness: 0.03,
    ior: SAPPHIRE_IOR,
    transparent: true,
    depthWrite: false,
  });
  // No diffuse light: only what the surface reflects.
  m.colorNode = vec3(0, 0, 0);
  m.specularColorNode = AR_TINT;
  m.specularIntensity = AR_STRENGTH;
  // Coverage follows Fresnel: almost nothing face-on (the dial stays crisp),
  // more at grazing angles where any glass turns into a mirror.
  const facing = normalView.dot(positionViewDirection).abs();
  m.opacityNode = mix(float(0.015), float(0.55), pow(float(1).sub(facing), float(5)));
  // Premultiplied: the reflection is added at full strength, the dial behind
  // is only dimmed by the coverage above.
  m.blending = CustomBlending;
  m.blendEquation = AddEquation;
  m.blendSrc = OneFactor;
  m.blendDst = OneMinusSrcAlphaFactor;
  return keepGlowBeneath(m);
}

function refractingMaterial(): MeshPhysicalNodeMaterial {
  return keepGlowBeneath(new MeshPhysicalNodeMaterial({
    metalness: 0,
    roughness: 0.02,
    ior: SAPPHIRE_IOR,
    transmission: 1,
    thickness: 0.12, // 1.2 mm of sapphire under the dome's curve
    specularIntensity: AR_STRENGTH,
    specularColor: '#A0C4FF',
    transparent: true,
  }));
}

export class Crystals {
  readonly front: Mesh;
  readonly back: Mesh;
  readonly mode: GlassMode;
  private readonly frontMat: MeshPhysicalNodeMaterial;
  private readonly backMat: MeshPhysicalNodeMaterial;

  /**
   * @param opening bezel opening radius (the crystal sits in it)
   * @param rimY height of the crystal's edge (just under the bezel top)
   * @param backRadius / backY the caseback window
   */
  constructor(opening: number, rimY: number, backRadius: number, backY: number, segments: number, mode: GlassMode) {
    this.mode = mode;
    this.frontMat = mode === 'refract' ? refractingMaterial() : coatedMaterial();
    this.backMat = coatedMaterial(); // the movement side never needs refraction
    const dome: BufferGeometry = toThree(lathe(domeProfile(opening + 0.01, rimY, 0.09), segments));
    this.front = new Mesh(dome, this.frontMat);
    this.front.name = 'crystal';
    this.front.renderOrder = 2;
    // Caseback window: a flat disc facing down (walk the underside rim → centre).
    const back = toThree(lathe([[backRadius + 0.01, backY - 0.004], [0, backY - 0.004]], segments));
    this.back = new Mesh(back, this.backMat);
    this.back.name = 'caseback-crystal';
    this.back.renderOrder = 2;
  }

  dispose(): void {
    this.front.geometry.dispose();
    this.back.geometry.dispose();
    this.frontMat.dispose();
    this.backMat.dispose();
  }
}

/**
 * Which crystal a device gets: the coated shell, everywhere.
 *
 * Refraction was the default on tier 3 until it could be seen (a bloom-mask
 * bug kept the glass from drawing in daylight at first). Once visible
 * it cost twice over: three's transmission samples a copy of the frame
 * without MSAA, at a mip level derived from roughness and IOR, so the whole
 * dial behind the dome went soft (print, minute track, AUREL); and the extra
 * copy per frame pushed the quality governor into lowering the resolution.
 * A real 1 mm sapphire with AR coating is almost invisible face-on, which is
 * what the coated shell draws, sharp and cheap. `?glass=refract` keeps the
 * refracting crystal for study in the lab.
 */
export function glassModeFor(_tier: number): GlassMode {
  const q = new URLSearchParams(location.search).get('glass');
  if (q === 'refract' || q === 'coated') return q;
  return 'coated';
}
