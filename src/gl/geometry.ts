/**
 * Procedural geometry: everything on the watch is generated, no 3D files.
 * The workhorse is the lathe: a 2D profile (radius, height) turned around the
 * Y axis, exactly how a watch case, bezel and crystal are made on a real lathe.
 */

import { BufferAttribute, BufferGeometry } from 'three/webgpu';

export interface Geometry {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

/** A profile point: [radius, height]. Repeat a point to make a sharp edge there. */
export type ProfilePoint = readonly [number, number];

/**
 * Turn a profile around Y. Walk the profile so the outside of the solid is on
 * your right when y points up (top: centre to rim; outer wall: downwards;
 * underside: rim to centre). Normals then face outwards.
 */
export function lathe(profile: readonly ProfilePoint[], segments = 96, arc = Math.PI * 2): Geometry {
  const n = profile.length;
  const same = (a: ProfilePoint, b: ProfilePoint | undefined) => !!b && a[0] === b[0] && a[1] === b[1];

  // Per-profile-vertex 2D normal; a repeated point splits the normal (hard edge).
  const pn: [number, number][] = profile.map((p, i) => {
    const prev = profile[i - 1];
    const next = profile[i + 1];
    let a = i > 0 && !same(p, prev) ? prev : p;
    let b = i < n - 1 && !same(p, next) ? next : p;
    if (same(p, next) && prev) { a = prev; b = p; }
    else if (same(p, prev) && next) { a = p; b = next; }
    const tx = b[0] - a[0];
    const ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    return [-ty / l, tx / l];
  });

  // Distance along the profile, for the V texture coordinate.
  const dist = [0];
  for (let i = 1; i < n; i++) dist.push(dist[i - 1] + Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]));
  const total = dist[n - 1] || 1;

  const cols = segments + 1;
  const positions = new Float32Array(cols * n * 3);
  const normals = new Float32Array(cols * n * 3);
  const uvs = new Float32Array(cols * n * 2);
  let v = 0;
  for (let s = 0; s < cols; s++) {
    const t = (s / segments) * arc;
    const c = Math.cos(t), sn = Math.sin(t);
    for (let i = 0; i < n; i++, v++) {
      const [r, y] = profile[i];
      positions.set([r * c, y, r * sn], v * 3);
      normals.set([pn[i][0] * c, pn[i][1], pn[i][0] * sn], v * 3);
      uvs.set([s / segments, dist[i] / total], v * 2);
    }
  }

  const indices: number[] = [];
  for (let s = 0; s < segments; s++) {
    for (let i = 0; i < n - 1; i++) {
      if (same(profile[i], profile[i + 1])) continue; // zero-length seam at a hard edge
      const a = s * n + i, b = a + n, c = a + 1, d = b + 1;
      indices.push(a, c, b, c, d, b);
    }
  }
  return { positions, normals, uvs, indices: new Uint32Array(indices) };
}

/** An axis-aligned box centred on the origin (lugs, hands, indices). */
export function box(w: number, h: number, d: number): Geometry {
  const x = w / 2, y = h / 2, z = d / 2;
  const faces: [number[], number[]][] = [
    [[1, 0, 0], [x, -y, -z, x, y, -z, x, y, z, x, -y, z]],
    [[-1, 0, 0], [-x, -y, z, -x, y, z, -x, y, -z, -x, -y, -z]],
    [[0, 1, 0], [-x, y, -z, -x, y, z, x, y, z, x, y, -z]],
    [[0, -1, 0], [-x, -y, z, -x, -y, -z, x, -y, -z, x, -y, z]],
    [[0, 0, 1], [x, -y, z, x, y, z, -x, y, z, -x, -y, z]],
    [[0, 0, -1], [-x, -y, -z, -x, y, -z, x, y, -z, x, -y, -z]],
  ];
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  faces.forEach(([nrm, p], f) => {
    positions.push(...p);
    for (let k = 0; k < 4; k++) normals.push(...nrm);
    uvs.push(0, 0, 0, 1, 1, 1, 1, 0);
    const o = f * 4;
    indices.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), uvs: new Float32Array(uvs), indices: new Uint32Array(indices) };
}

/**
 * Hand a generated geometry to three.js. The lathe emits clockwise triangles
 * and three.js treats counter-clockwise as front-facing, so lathe output is
 * flipped (the default); box() is already counter-clockwise: pass false.
 */
export function toThree(g: Geometry, flip = true): BufferGeometry {
  const idx = g.indices.slice();
  for (let i = 0; flip && i < idx.length; i += 3) {
    const t = idx[i + 1];
    idx[i + 1] = idx[i + 2];
    idx[i + 2] = t;
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(g.positions, 3));
  out.setAttribute('normal', new BufferAttribute(g.normals, 3));
  out.setAttribute('uv', new BufferAttribute(g.uvs, 2));
  out.setIndex(new BufferAttribute(idx, 1));
  return out;
}
