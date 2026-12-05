/**
 * A procedural photo studio, baked once into a prefiltered HDR environment
 * map (PMREM). This is the "light former" approach: emissive shapes brighter
 * than white, filmed into a cube map. It gives what an HDRI gives (the
 * reflections that make polished metal read as metal) without a multi-
 * megabyte image download, and it can change with the time of day.
 *
 * Each softbox is graded, not flat: a bright core falling off softly to its
 * edges, the way a real diffusion panel looks. That fall-off is what turns a
 * reflection on a curved bezel from a hard white stripe into a highlight that
 * rolls round the metal.
 *
 * The rig: overhead softbox, tall strip left (the long highlight down the
 * flank), thin cool strip right, a ring light round the camera axis (face-on
 * views), a warm kicker behind (edge glint), a low front fill and a floor
 * bounce. Its colour follows the page's light phase.
 */

import { BackSide, Color, Mesh, MeshBasicNodeMaterial, PlaneGeometry, PMREMGenerator, Scene, SphereGeometry, TorusGeometry, type Texture, type WebGPURenderer, type RenderTarget } from 'three/webgpu';
import { abs, float, mix, pow, smoothstep, uv, vec3 } from 'three/tsl';

export type Phase = 'day' | 'dusk' | 'night' | 'dawn';

export interface Studio {
  texture: Texture;
  dispose(): void;
}

/** Per-phase grading of the rig: overall level, key tint, kicker tint. */
const PHASES: Record<Phase, { level: number; key: [number, number, number]; kick: string; fill: [number, number, number] }> = {
  day:   { level: 1.0,  key: [1.0, 0.99, 0.97], kick: '#C9A77A', fill: [0.55, 0.56, 0.58] },
  dusk:  { level: 0.92, key: [1.0, 0.93, 0.84], kick: '#E09A5B', fill: [0.6, 0.5, 0.45] },
  night: { level: 0.7,  key: [0.86, 0.9, 1.0],  kick: '#7F94B8', fill: [0.35, 0.4, 0.5] },
  dawn:  { level: 0.85, key: [1.0, 0.94, 0.95], kick: '#D9A0A6', fill: [0.55, 0.5, 0.56] },
};

/** A softbox: brightest in the middle, rolling off to the edges (u, v in 0–1). */
function softbox(w: number, h: number, rgb: [number, number, number], strength: number, x: number, y: number, z: number, edge = 0.35): Mesh {
  const m = new MeshBasicNodeMaterial();
  const du = abs(uv().x.sub(0.5)).mul(2), dv = abs(uv().y.sub(0.5)).mul(2);
  const fall = smoothstep(1.0, 1.0 - edge, du).mul(smoothstep(1.0, 1.0 - edge, dv));
  const core = pow(fall, float(1.4));
  m.colorNode = vec3(rgb[0], rgb[1], rgb[2]).mul(mix(0.35, 1.0, core).mul(fall).mul(strength));
  const mesh = new Mesh(new PlaneGeometry(w, h), m);
  mesh.position.set(x, y, z);
  mesh.lookAt(0, 0, 0); // a plane faces +Z: point it at the watch
  return mesh;
}

export function buildStudio(renderer: WebGPURenderer, phase: Phase = 'day'): Studio {
  const p = PHASES[phase] ?? PHASES.day;
  const L = p.level;
  const room = new Scene();
  const kick = new Color(p.kick);

  // Dark studio walls with a faint vertical gradient (brighter towards the floor bounce).
  const walls = new MeshBasicNodeMaterial({ side: BackSide });
  walls.colorNode = mix(vec3(0.05, 0.045, 0.04), vec3(0.025, 0.025, 0.03), smoothstep(0.3, 0.7, uv().y));
  room.add(new Mesh(new SphereGeometry(10, 32, 16), walls));

  // Light values above 1 are intentional: they are radiance, tamed by tone mapping.
  room.add(softbox(9, 5, p.key, 2.6 * L, 0, 8.5, 2.5, 0.5));            // overhead softbox
  room.add(softbox(1.8, 9, p.key, 1.6 * L, -8.5, 0.5, 1.5, 0.45));      // tall strip, camera-left
  room.add(softbox(1.2, 7, [0.72, 0.75, 0.8], 1.0 * L, 8.5, 0.5, 3));   // thin cool strip, camera-right
  room.add(softbox(2.4, 3.6, [kick.r, kick.g, kick.b], 2.2 * L, 7.5, 1.5, -5)); // warm kicker, behind-right
  room.add(softbox(12, 2.4, p.fill, 1.0 * L, 0, -1.5, 9, 0.6));         // low front fill: lights the flank
  room.add(softbox(14, 14, [0.06, 0.054, 0.048], 1, 0, -8.5, 0, 0.8));  // floor bounce

  // Ring light round the camera axis, about 35° off it: the classic watch
  // photography set-up. Face-on, every slope of a polished bezel, hand or
  // index mirrors part of the ring and reads bright silver; the flat dial
  // does not catch it, so it carries no glare.
  const ringMat = new MeshBasicNodeMaterial();
  ringMat.colorNode = vec3(p.key[0], p.key[1], p.key[2]).mul(1.25 * L);
  const ring = new Mesh(new TorusGeometry(5.4, 0.9, 12, 64), ringMat);
  ring.position.set(0, 0, 8);
  room.add(ring);

  const pmrem = new PMREMGenerator(renderer);
  const target: RenderTarget = pmrem.fromScene(room, 0.02);
  pmrem.dispose();
  room.traverse((o) => {
    if (o instanceof Mesh) {
      o.geometry.dispose();
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
    }
  });
  return { texture: target.texture, dispose: () => target.dispose() };
}

/** The page's current light phase (set on <html> by the inline head script). */
export function currentPhase(): Phase {
  const p = document.documentElement.dataset.phase;
  return p === 'dusk' || p === 'night' || p === 'dawn' ? p : 'day';
}
