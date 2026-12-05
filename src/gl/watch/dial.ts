/**
 * Dial, applied indices, hands and small seconds, generated from DialSpec.
 *
 * Draw calls are kept low on purpose (three.js's WebGPURenderer pays per
 * object): the dial and its print are one mesh, the indices are merged
 * into one, and each hand is one. Colours and finishes are uniforms, so
 * switching reference never recompiles a shader.
 */

import { BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, Group, Mesh, MeshPhysicalNodeMaterial, SRGBColorSpace, type Material } from 'three/webgpu';
import { abs, atan, float, floor, fract, fwidth, hash, length, mix, normalize, positionLocal, select, sign, sin, smoothstep, texture, transformNormalToView, uniform, uv, vec2, vec3 } from 'three/tsl';
import { lathe, type Geometry } from '../geometry';
import { createDialPrint, type DialPrint } from './dial-print';
import { LAYOUT, type DialSpec } from './dial-spec';

type F = DialSpec['finish'];
const FINISH_SUNRAY: Record<F, number> = { sunray: 1, lacquer: 0.6, clous: 0, matte: 0 };
const FINISH_CLOUS: Record<F, number> = { sunray: 0, lacquer: 0, clous: 1, matte: 0 };
const FINISH_GRAIN: Record<F, number> = { sunray: 0, lacquer: 0, clous: 0, matte: 1 };
const FINISH_ROUGH: Record<F, number> = { sunray: 0.3, lacquer: 0.24, clous: 0.34, matte: 0.62 };
const FINISH_METAL: Record<F, number> = { sunray: 0.3, lacquer: 0.12, clous: 0.2, matte: 0 };
/** Radial-brush anisotropy: a sunray dial's beam of light. */
const SUNRAY_ANISO = 0.82;
/** Clous de Paris: about 70 pyramids across the dial, facets at ~25°. */
const CLOUS_PITCH = 70;
const CLOUS_SLOPE = 0.45;
/** How glossy the clear coat over the dial is: grand-feu-like lacquer is a
 *  mirror, a satin dial's coat is soft, a matte dial's barely shines. */
const COAT_ROUGH: Record<F, number> = { sunray: 0.06, lacquer: 0.02, clous: 0.14, matte: 0.38 };

// ---------------------------------------------------------------- geometry

/** Flat disc on the lathe, with UVs mapped straight down onto the dial (print alignment). */
function disc(radius: number, y: number, segments: number, cx = 0, cz = 0, dialRadius = radius): BufferGeometry {
  const g = lathe([[0, y], [radius, y]], segments);
  for (let i = 0; i < g.positions.length / 3; i++) {
    g.positions[i * 3] += cx;
    g.positions[i * 3 + 2] += cz;
    // u: left→right; v: 12 o'clock (−Z) at 0, matching the canvas (flipY off)
    g.uvs[i * 2] = g.positions[i * 3] / (2 * dialRadius) + 0.5;
    g.uvs[i * 2 + 1] = g.positions[i * 3 + 2] / (2 * dialRadius) + 0.5;
  }
  return fromGeometry(g, true);
}

function fromGeometry(g: Geometry, flip: boolean): BufferGeometry {
  const idx = g.indices.slice();
  if (flip) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(g.positions, 3));
  out.setAttribute('normal', new BufferAttribute(g.normals, 3));
  out.setAttribute('uv', new BufferAttribute(g.uvs, 2));
  out.setIndex(new BufferAttribute(idx, 1));
  return out;
}

/** Collects flat-shaded triangles (each with its own normal) into one geometry. */
class TriangleSoup {
  private p: number[] = [];
  private n: number[] = [];

  tri(a: number[], b: number[], c: number[]): void {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0];
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    this.p.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) this.n.push(nx, ny, nz);
  }

  quad(a: number[], b: number[], c: number[], d: number[]): void {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3));
    return g;
  }
}

/** Rotate a point about Y by `a` (clockwise seen from above when a > 0). */
const rotY = (p: number[], a: number): number[] => {
  const c = Math.cos(a), s = Math.sin(a);
  return [p[0] * c - p[2] * s, p[1], p[0] * s + p[2] * c];
};

/**
 * Eleven applied baton indices (none at six, where the small seconds sit) with a roof-shaped top: two polished facets
 * meeting in a ridge, so one side catches the light while the other darkens,
 * the way faceted indices do. All of them in one geometry.
 */
function indices(dialR: number, y: number): BufferGeometry {
  const soup = new TriangleSoup();
  const w = (LAYOUT.indexWidth * dialR) / 2;
  const r0 = LAYOUT.indexInner * dialR;
  const r1 = LAYOUT.indexOuter * dialR;
  const h = 0.025, ridge = 0.04;
  for (let i = 0; i < 12; i++) {
    if (i === 6) continue; // six o'clock belongs to the small seconds, as on real dials
    const a = (i / 12) * Math.PI * 2;
    const P = (x: number, yy: number, z: number) => rotY([x, y + yy, z], a);
    // Along −Z (towards 12) before rotation.
    const iL = P(-w, h, -r0), iR = P(w, h, -r0), oL = P(-w, h, -r1), oR = P(w, h, -r1);
    const iC = P(0, ridge, -r0 - 0.004), oC = P(0, ridge, -r1 + 0.004);
    const iLb = P(-w, 0, -r0), iRb = P(w, 0, -r0), oLb = P(-w, 0, -r1), oRb = P(w, 0, -r1);
    soup.quad(iL, iC, oC, oL);       // left roof facet
    soup.quad(iC, iR, oR, oC);       // right roof facet
    soup.quad(iLb, iL, oL, oLb);     // left wall
    soup.quad(iR, iRb, oRb, oR);     // right wall
    soup.quad(iRb, iR, iC, iL); soup.tri(iRb, iL, iLb);   // inner end
    soup.quad(oL, oC, oR, oRb); soup.tri(oL, oRb, oLb);   // outer end
  }
  return soup.build();
}

/**
 * A dauphine hand pointing to 12 (−Z): a long diamond whose top is split by a
 * ridge from tip to tail into two flat facets, light on one side, dark on the
 * other. The pivot is at the origin.
 */
function dauphine(tip: number, tail: number, width: number, thickness: number, ridge: number): BufferGeometry {
  const soup = new TriangleSoup();
  const w = width / 2;
  const widest = tip - 0.84 * (tip + tail); // where the CSS clip-path is widest
  const T = [0, ridge, -tip], E = [0, ridge, tail];
  const L = [-w, thickness, -widest], R = [w, thickness, -widest];
  const Tb = [0, 0, -tip], Eb = [0, 0, tail], Lb = [-w, 0, -widest], Rb = [w, 0, -widest];
  soup.tri(T, L, E);              // left facet
  soup.tri(T, E, R);              // right facet
  soup.quad(Lb, L, T, Tb);        // edges
  soup.quad(Tb, T, R, Rb);
  soup.quad(Rb, R, E, Eb);
  soup.quad(Eb, E, L, Lb);
  soup.quad(Tb, Rb, Eb, Lb);      // underside
  return soup.build();
}

/** A thin baton hand (small seconds). */
function baton(tip: number, tail: number, width: number, thickness: number): BufferGeometry {
  const soup = new TriangleSoup();
  const w = width / 2;
  const box = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number) => {
    const p = (x: number, yy: number, z: number) => [x, yy, z];
    soup.quad(p(x0, y1, z0), p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0));
    soup.quad(p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0), p(x1, y0, z0));
    soup.quad(p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1), p(x0, y0, z1));
    soup.quad(p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0), p(x0, y0, z0));
    soup.quad(p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), p(x1, y0, z1));
  };
  box(-w, w, -tip, tail, 0, thickness);
  return soup.build();
}

// ---------------------------------------------------------------- the dial

export interface DialMaterials {
  /** polished metal of hands and indices */
  hands: MeshPhysicalNodeMaterial;
}

export class Dial {
  readonly group = new Group();
  /** hands and their pivots, on their own so the exploded view can lift them */
  readonly hands = new Group();
  private readonly print: DialPrint;
  private readonly printTex: CanvasTexture;
  private readonly centre = uniform(new Color());
  private readonly edge = uniform(new Color());
  private readonly sunray = uniform(1);
  private readonly clous = uniform(0);
  private readonly grain = uniform(0);
  private readonly rough = uniform(0.3);
  private readonly metal = uniform(0.2);
  private readonly gilt = uniform(0);
  private readonly lacquer = uniform(0.5);
  private readonly coatRough = uniform(0.06);
  private readonly dialMat: MeshPhysicalNodeMaterial;
  private readonly subMat: MeshPhysicalNodeMaterial;
  private readonly handMat: MeshPhysicalNodeMaterial;
  private readonly hour: Mesh;
  private readonly minute: Mesh;
  private readonly second: Mesh;
  private spec: DialSpec | null = null;
  private lumeLevel = 0;
  /** called when the print is redrawn after fonts arrive */
  onChange: (() => void) | null = null;

  constructor(dialR: number, seat: number, segments: number, printSize: number) {
    this.print = createDialPrint(printSize);
    this.printTex = new CanvasTexture(this.print.canvas);
    this.printTex.colorSpace = SRGBColorSpace;
    this.printTex.flipY = false;
    this.printTex.anisotropy = 8;

    const ink = texture(this.printTex, uv());
    const r = length(vec2(positionLocal.x, positionLocal.z)).div(dialR);

    // Dial: colour graded from centre to edge, the finish on top, then ink.
    this.dialMat = new MeshPhysicalNodeMaterial({ clearcoatRoughness: 0.05 });
    const px = positionLocal.x, pz = positionLocal.z;
    const base = mix(vec3(this.centre), vec3(this.edge), smoothstep(0.0, 0.95, r));
    const inkFree = ink.a.oneMinus();

    // Sunray. The real effect is the grooves' anisotropy: they stretch every
    // highlight across the rays (round the dial), so a beam of light lies
    // through the centre towards the lamp and sweeps round as the dial turns;
    // rays "light up in turn". The faint per-ray tone variation is the
    // engraving itself, faded out where rays get finer than a pixel.
    const ang = atan(pz, px).mul(72);
    const rays = mix(sin(ang).mul(0.5).add(0.5), float(0.5), smoothstep(0.6, 2.0, fwidth(ang)));
    const rLen = length(vec2(px, pz)).max(1e-4);
    this.dialMat.anisotropyNode = vec2(pz.negate().div(rLen), px.div(rLen)).mul(this.sunray.mul(SUNRAY_ANISO).mul(inkFree));

    // Clous de Paris: square pyramids on a grid turned 45°. Each pyramid has
    // four flat facets; their normals are exact (no bump approximation), and
    // the pattern fades to flat where a pyramid gets smaller than ~2 px.
    const k = CLOUS_PITCH / (2 * dialR);
    const gu = px.add(pz).mul(k * 0.7071), gv = pz.sub(px).mul(k * 0.7071);
    const cu = fract(gu).sub(0.5), cv = fract(gv).sub(0.5);
    const alongU = abs(cu).greaterThan(abs(cv));
    const du = select(alongU, sign(cu).negate(), float(0));
    const dv = select(alongU, float(0), sign(cv).negate());
    const visible = smoothstep(0.5, 0.15, fwidth(gu)).mul(this.clous).mul(inkFree);
    const s = float(CLOUS_SLOPE).mul(visible);
    // grid axes back to the dial plane (x, z)
    const nx = du.sub(dv).mul(0.7071).mul(s), nz = du.add(dv).mul(0.7071).mul(s);
    this.dialMat.normalNode = transformNormalToView(normalize(vec3(nx, 1, nz)));

    // Stone grain (matte): fine cells of slightly varied tone and roughness.
    const cell = hash(floor(px.mul(260)).add(floor(pz.mul(260)).mul(1301)));
    const grainAmt = this.grain.mul(smoothstep(1.2, 0.4, fwidth(px.mul(260))));
    const finish = base.mul(mix(float(1), mix(0.9, 1.1, rays), this.sunray.mul(0.6))).mul(cell.sub(0.5).mul(0.12).mul(grainAmt).add(1));
    this.dialMat.colorNode = mix(finish, ink.rgb, ink.a);
    const rough = this.rough.add(rays.sub(0.5).mul(0.1).mul(this.sunray)).add(cell.sub(0.5).mul(0.16).mul(grainAmt));
    this.dialMat.roughnessNode = mix(rough, float(0.3), ink.a.mul(this.gilt));
    this.dialMat.metalnessNode = mix(this.metal, float(1), ink.a.mul(this.gilt));
    this.dialMat.clearcoatNode = this.lacquer.mul(ink.a.oneMinus().mul(0.4).add(0.6));
    this.dialMat.clearcoatRoughnessNode = this.coatRough;

    // Small seconds: concentric "azurage" grooves instead of rays, same ink.
    this.subMat = new MeshPhysicalNodeMaterial({ clearcoatRoughness: 0.05 });
    const sr = LAYOUT.subRadius * dialR;
    const local = length(vec2(positionLocal.x, positionLocal.z.sub(LAYOUT.subCentre * dialR))).div(sr);
    const rings = sin(local.mul(70)).mul(0.5).add(0.5);
    // Circular graining: grooves run round the counter, so highlights stretch
    // across them, outwards from its centre.
    const sx = positionLocal.x, sz = positionLocal.z.sub(LAYOUT.subCentre * dialR);
    const sLen = length(vec2(sx, sz)).max(1e-4);
    this.subMat.anisotropyNode = vec2(sx.div(sLen), sz.div(sLen)).mul(0.6);
    const subBase = vec3(this.edge).mul(mix(0.82, 1.08, rings));
    this.subMat.colorNode = mix(subBase, ink.rgb, ink.a);
    this.subMat.roughnessNode = float(0.35).add(rings.mul(0.15));
    this.subMat.metalnessNode = mix(this.metal, float(1), ink.a.mul(this.gilt));
    this.subMat.clearcoatNode = this.lacquer.mul(0.5);
    this.subMat.clearcoatRoughnessNode = this.coatRough;

    this.handMat = new MeshPhysicalNodeMaterial({ metalness: 1, roughness: 0.14 });

    const subCz = LAYOUT.subCentre * dialR;
    const dialMesh = new Mesh(disc(dialR, seat, segments), this.dialMat);
    dialMesh.name = 'dial';
    const subMesh = new Mesh(disc(sr, seat + 0.003, Math.max(48, segments / 2), 0, subCz, dialR), this.subMat);
    subMesh.name = 'small-seconds';
    const idx = new Mesh(indices(dialR, seat), this.handMat);
    idx.name = 'indices';

    const L = LAYOUT;
    this.hour = new Mesh(dauphine(L.hour.tip * dialR, L.hour.tail * dialR, L.hour.width * dialR, 0.012, 0.03), this.handMat);
    this.hour.position.set(0, seat + 0.05, 0);
    this.hour.name = 'hour-hand';
    this.minute = new Mesh(dauphine(L.minute.tip * dialR, L.minute.tail * dialR, L.minute.width * dialR, 0.012, 0.028), this.handMat);
    this.minute.position.set(0, seat + 0.085, 0);
    this.minute.name = 'minute-hand';
    this.second = new Mesh(baton(L.seconds.tip * dialR, L.seconds.tail * dialR, L.seconds.width * dialR, 0.01), this.handMat);
    this.second.position.set(0, seat + 0.02, subCz);
    this.second.name = 'seconds-hand';

    // Pivots: a domed cap over the hands, a small one on the seconds hand.
    const pinR = L.pin * dialR;
    const pin = new Mesh(new CylinderGeometry(pinR * 0.8, pinR, 0.03, 32), this.handMat);
    pin.position.set(0, seat + 0.115, 0);
    const subPin = new Mesh(new CylinderGeometry(pinR * 0.4, pinR * 0.5, 0.02, 24), this.handMat);
    subPin.position.set(0, seat + 0.035, subCz);

    this.hands.add(this.hour, this.minute, this.second, pin, subPin);
    this.hands.name = 'hands';
    this.group.add(dialMesh, subMesh, idx, this.hands);
    this.group.name = 'dial';

    // Draw once now (fallback fonts), again when the real fonts are in.
    void this.print.fontsReady.then(() => {
      if (this.spec) this.redraw();
    });
  }

  get materials(): Material[] {
    return [this.dialMat, this.subMat, this.handMat];
  }

  /**
   * Lume: hands and indices glow in the reference's lume colour. `level` is
   * the charge (1 = just charged), so the glow can fade like real lume.
   * The emissive output also feeds the bloom pass, so only lume blooms.
   */
  setLume(level: number): void {
    this.lumeLevel = level;
    const colour = this.spec?.lume ?? '#7DF5A0';
    this.handMat.emissive.set(level > 0 ? colour : '#000000');
    this.handMat.emissiveIntensity = 1.25 * level;
  }

  setSpec(spec: DialSpec): void {
    this.spec = spec;
    this.centre.value.set(spec.centre);
    this.edge.value.set(spec.edge);
    this.sunray.value = FINISH_SUNRAY[spec.finish];
    this.clous.value = FINISH_CLOUS[spec.finish];
    this.grain.value = FINISH_GRAIN[spec.finish];
    this.rough.value = FINISH_ROUGH[spec.finish];
    this.metal.value = FINISH_METAL[spec.finish];
    this.gilt.value = spec.gilt ? 1 : 0;
    this.lacquer.value = spec.lacquer;
    this.coatRough.value = COAT_ROUGH[spec.finish];
    this.handMat.color.set(spec.hands);
    this.setLume(this.lumeLevel); // a new reference glows in its own lume colour
    this.redraw();
  }

  private redraw(): void {
    if (!this.spec) return;
    this.print.draw(this.spec.print);
    this.printTex.needsUpdate = true;
    this.onChange?.();
  }

  /** Show a time. Hands move continuously: the hour hand includes the minutes. */
  setTime(hours: number, minutes: number, seconds: number): void {
    const s = seconds / 60;
    const m = (minutes + s) / 60;
    const h = ((hours % 12) + m) / 12;
    this.hour.rotation.set(0, -h * Math.PI * 2, 0);
    this.minute.rotation.set(0, -m * Math.PI * 2, 0);
    this.second.rotation.set(0, -s * Math.PI * 2, 0);
  }

  dispose(): void {
    this.group.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); });
    [this.dialMat, this.subMat, this.handMat].forEach((m) => m.dispose());
    this.printTex.dispose();
  }
}
