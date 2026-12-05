/**
 * Leather strap: two tapering bands swept from the spring bars outwards and
 * gently round the back, as on a display cushion. Stitching, painted edges
 * and a soft grain are drawn in the material (TSL), so the strap stays one
 * mesh and one draw call per side.
 */

import { BufferAttribute, BufferGeometry, Color, Mesh, MeshPhysicalNodeMaterial, Group } from 'three/webgpu';
import { abs, float, fract, mix, sin, smoothstep, step, uniform, uv, vec3 } from 'three/tsl';
import type { CaseSpec } from './spec';
import type { WatchSkin } from '../../data/references';

const SEG_ALONG = 48;
const SEG_ACROSS = 10;

/**
 * Sweep a rounded-rectangle section along a path in the watch's Y–Z plane.
 * `dir` is +1 for the 6 o'clock side (+Z), −1 for 12 o'clock (−Z).
 */
function band(spec: CaseSpec, dir: 1 | -1, length: number): BufferGeometry {
  const w0 = spec.lugWidth - 0.02;   // at the lugs
  const w1 = spec.lugWidth * 0.8;    // taper towards the buckle
  const t = 0.09;                     // leather thickness (0.9 mm × 10, padded)
  const z0 = spec.lugToLug / 2 - 0.2; // spring bar
  const y0 = spec.flank - 0.36;
  // Path: leaves the bar flat, then curves round towards the back (−Y).
  const path: [number, number][] = [];
  for (let i = 0; i <= SEG_ALONG; i++) {
    const s = (i / SEG_ALONG) * length;
    const bend = Math.max(0, s - 0.5);
    const a = Math.min(Math.PI * 0.42, bend * 0.38);
    // integrate a gently increasing curvature
    path.push([s, a]);
  }
  const pts: { z: number; y: number; nz: number; ny: number; s: number }[] = [];
  let z = z0, y = y0;
  for (let i = 0; i <= SEG_ALONG; i++) {
    const [s, a] = path[i];
    if (i > 0) {
      const ds = s - path[i - 1][0];
      z += Math.cos(a) * ds;
      y -= Math.sin(a) * ds;
    }
    // normal of the band's top surface (perpendicular to the path, pointing up/out)
    pts.push({ z, y, nz: Math.sin(a), ny: Math.cos(a), s });
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  // Section: top face, two rounded edges, bottom face, as one ring of points.
  const ring: { x: number; h: number; nx: number; nh: number; u: number }[] = [];
  for (let j = 0; j <= SEG_ACROSS; j++) ring.push({ x: -0.5 + j / SEG_ACROSS, h: 1, nx: 0, nh: 1, u: j / SEG_ACROSS });
  for (let k = 1; k < 4; k++) { const q = (k / 4) * Math.PI; ring.push({ x: 0.5, h: Math.cos(q), nx: Math.sin(q), nh: Math.cos(q), u: 1 }); }
  for (let j = SEG_ACROSS; j >= 0; j--) ring.push({ x: -0.5 + j / SEG_ACROSS, h: -1, nx: 0, nh: -1, u: j / SEG_ACROSS });
  for (let k = 1; k < 4; k++) { const q = (k / 4) * Math.PI; ring.push({ x: -0.5, h: -Math.cos(q), nx: -Math.sin(q), nh: -Math.cos(q), u: 0 }); }
  const R = ring.length;

  for (let i = 0; i <= SEG_ALONG; i++) {
    const p = pts[i];
    const f = i / SEG_ALONG;
    const width = w0 + (w1 - w0) * f;
    const thick = t * (1 - 0.25 * f);
    for (const r of ring) {
      const x = r.x * width;
      const off = (r.h * thick) / 2;
      positions.push(x, p.y + p.ny * off, dir * (p.z + p.nz * off));
      // normal: across (x) plus the section's up/down along the band normal
      const nx = r.nx, nu = r.nh;
      const ny = p.ny * nu, nz = dir * p.nz * nu;
      const l = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / l, ny / l, nz / l);
      uvs.push(r.u, p.s);
    }
  }
  for (let i = 0; i < SEG_ALONG; i++) {
    for (let j = 0; j < R; j++) {
      const a = i * R + j, b = i * R + ((j + 1) % R), c = a + R, d = b + R;
      if (dir > 0) indices.push(a, c, b, b, c, d);
      else indices.push(a, b, c, b, d, c);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  g.setIndex(new BufferAttribute(new Uint32Array(indices), 1));
  return g;
}

export class Strap {
  readonly group = new Group();
  private readonly face = uniform(new Color());
  private readonly edge = uniform(new Color());
  private readonly thread = uniform(new Color());
  private readonly material: MeshPhysicalNodeMaterial;

  constructor(spec: CaseSpec) {
    this.material = new MeshPhysicalNodeMaterial({ metalness: 0, roughness: 0.7, sheen: 0.4, sheenRoughness: 0.6 });
    const u = uv().x, v = uv().y;
    // Stitch line ~1.3 mm in from each edge, dashes ~2 mm long.
    const fromEdge = abs(u.sub(0.5)).mul(2);
    const line = smoothstep(0.80, 0.82, fromEdge).mul(smoothstep(0.88, 0.86, fromEdge));
    const dash = step(fract(v.mul(5.5)), float(0.62));
    const stitch = line.mul(dash);
    // Painted edges darken the last sliver; a faint grain breaks up the surface.
    const paint = smoothstep(0.93, 0.99, fromEdge);
    const grain = sin(u.mul(311.0).add(v.mul(97.0))).mul(sin(v.mul(263.0).sub(u.mul(53.0)))).mul(0.04);
    const leather = mix(vec3(this.face), vec3(this.edge), paint).mul(grain.add(1));
    this.material.colorNode = mix(leather, vec3(this.thread), stitch);
    this.material.roughnessNode = float(0.72).sub(stitch.mul(0.25)).add(grain);

    const top = new Mesh(band(spec, -1, 3.4), this.material);
    top.name = 'strap-12';
    const bottom = new Mesh(band(spec, 1, 3.8), this.material);
    bottom.name = 'strap-6';
    this.group.add(top, bottom);
    this.group.name = 'strap';
  }

  setSkin(skin: WatchSkin): void {
    this.face.value.set(skin.s1);
    this.edge.value.set(skin.s2);
    this.thread.value.set(skin.st);
  }

  dispose(): void {
    this.group.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); });
    this.material.dispose();
  }
}
