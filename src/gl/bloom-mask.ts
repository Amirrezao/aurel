/**
 * Bloom masks: materials that must never glow in the lume bloom (glass,
 * shadows, the silk) write a black emissive output in the bloom pass.
 *
 * That output may exist only while a pass with several outputs is drawing.
 * Outside one, three uses a material's own MRT node AS its whole output when
 * the frame goes through an internal render target (it does whenever tone
 * mapping is on), so the material would draw nothing at all: on WebGL the
 * draw is rejected ("active draw buffers with missing fragment shader
 * outputs"), on WebGPU it writes transparent black. So the mask is kept
 * aside and switched in only around a bloom frame. Programs are cached, so
 * switching back and forth compiles each variant once.
 */

import type { Material, Object3D } from 'three/webgpu';
import { mrt, vec4, type Node } from 'three/tsl';

const MASKS = new WeakMap<Material, Node>();

/** Mark a material as never part of the bloom. */
export function maskFromBloom(m: Material): void {
  MASKS.set(m, mrt({ emissive: vec4(0, 0, 0, 0) }));
}

/** Switch the masks of everything under `root` on (bloom pass) or off. */
export function setBloomMasks(root: Object3D, on: boolean): void {
  root.traverse((o) => {
    const mat = (o as { material?: Material | Material[] }).material;
    if (!mat) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) {
      const mask = MASKS.get(m);
      if (!mask) continue;
      const want = on ? mask : null;
      if (m.mrtNode !== want) {
        m.mrtNode = want;
        m.needsUpdate = true;
      }
    }
  });
}
