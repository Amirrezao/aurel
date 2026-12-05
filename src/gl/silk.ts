/**
 * The silk behind the stand: domain-warped fractal noise that drifts like
 * light on a silk backdrop, tinted by the dial on the stand and brightest
 * under the lamp. Ported from the page's own WebGL2 shader to TSL, so it is
 * drawn by the watch's renderer instead of a second WebGL context (browsers
 * cap live contexts and each one holds its own memory; one shared context is
 * the recommended practice).
 *
 * Cost stays tiny: the noise (20 octave lookups a pixel) is rendered into a
 * small target at about 0.4 of the stand's CSS size, and only 8 times a
 * second while it drifts (it moves a fraction of a pixel per step, so nothing
 * is lost), or when the lamp, tint or night level changes. Every frame just
 * stretches that target over the stand with linear filtering and a
 * full-resolution dither, so the dark gradient never bands.
 *
 * The pattern is laid out over the whole lit box (#viewer), not only the
 * canvas, so it is exactly the pattern the page drew before. It is added onto
 * the page (premultiplied canvas, alpha untouched), which is what the old
 * canvas did with mix-blend-mode: screen; at these dark values the two match.
 */

import {
  Color, CustomBlending, LinearFilter, Mesh, MeshBasicNodeMaterial, OneFactor, OrthographicCamera,
  PlaneGeometry, RenderTarget, Scene, Vector2, ZeroFactor, type WebGPURenderer,
} from 'three/webgpu';
import {
  dot, exp, float, floor, fract, length, mix, positionGeometry, pow, screenCoordinate, sin, smoothstep,
  min, select, sqrt, sRGBTransferEOTF, texture, uniform, uv, vec2, vec3, vec4, type Node,
} from 'three/tsl';
import { maskFromBloom } from './bloom-mask';

const h = (p: Node) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));

function noise(p: Node): Node {
  const i = floor(p), f = fract(p);
  const u = f.mul(f).mul(vec2(3, 3).sub(f.mul(2)));
  const a = h(i), b = h(i.add(vec2(1, 0))), c = h(i.add(vec2(0, 1))), d = h(i.add(vec2(1, 1)));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

/** Four octaves, each rotated and scaled (the same matrix as the original). */
function fbm(p0: Node): Node {
  let v: Node = float(0);
  let p = p0;
  let a = 0.5;
  for (let i = 0; i < 4; i++) {
    v = v.add(noise(p).mul(a));
    p = vec2(p.x.mul(1.6).sub(p.y.mul(1.2)), p.x.mul(1.2).add(p.y.mul(1.6)));
    a *= 0.5;
  }
  return v;
}

/**
 * Inverse of the toe of Khronos PBR Neutral (exposure 1), valid below its
 * highlight compression (0.76), where all of the silk lives. Neutral lowers
 * every channel by an offset taken from the darkest one: m - 6.25 m^2 below
 * 0.08, else 0.04. Solving for the input darkest channel gives the offset.
 */
function undoNeutralToe(y: Node): Node {
  const m = min(y.x, min(y.y, y.z));
  const mIn = select(m.lessThan(0.04), sqrt(m.div(6.25)), m.add(0.04));
  return y.add(mIn.sub(m));
}

/** Where the canvas sits inside the lit box, in CSS pixels. */
export interface SilkFrame {
  canvasW: number; canvasH: number;
  boxW: number; boxH: number;
  left: number; top: number;
}

/** Drift refresh rate: the pattern moves far less than a pixel per step. */
const DRIFT_FPS = 8;

export class Silk {
  /** The full-screen layer that goes into the stand's scene. */
  readonly mesh: Mesh;
  private readonly display: MeshBasicNodeMaterial;
  private readonly paint: MeshBasicNodeMaterial;
  private readonly target = new RenderTarget(2, 2, { depthBuffer: false });
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0, 1);
  private readonly time = uniform(0);
  private readonly lampX = uniform(0);
  private readonly lampY = uniform(-0.4);
  private readonly tint = uniform(new Color(0.2, 0.4, 0.45));
  private readonly night = uniform(0);
  /** canvas size, lit-box size and canvas offset in the box, CSS px */
  private readonly canvasSize = uniform(new Vector2(1, 1));
  private readonly boxSize = uniform(new Vector2(1, 1));
  private readonly offset = uniform(new Vector2(0, 0));
  private tintNow = [0.2, 0.4, 0.45];
  private nightNow = 0;
  private paintedAt = -1;
  private dirty = true;
  private key = '';
  /** Fine pointers get a slightly sharper target, touch screens a cheaper one. */
  private readonly scale = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 0.33 : 0.42;

  constructor() {
    this.target.texture.minFilter = LinearFilter;
    this.target.texture.magFilter = LinearFilter;
    this.target.texture.generateMipmaps = false;

    // ---- the pattern, painted into the small target
    const paint = new MeshBasicNodeMaterial({ depthTest: false, depthWrite: false });
    // CSS position of this texel inside the lit box (y down), then the
    // original's coordinates: centred, height-normalised, y up.
    const cs = this.canvasSize, bs = this.boxSize;
    const css = vec2(uv().x, float(1).sub(uv().y)).mul(cs).add(this.offset);
    const p = css.sub(bs.mul(0.5)).div(bs.y).mul(vec2(1, -1));
    const t = this.time.mul(0.035);
    const q = vec2(fbm(p.mul(1.5).add(vec2(0, t))), fbm(p.mul(1.5).add(vec2(5.2, t.negate()))));
    const r = vec2(
      fbm(p.mul(1.8).add(q.mul(2.2)).add(vec2(1.7, 9.2)).add(t.mul(0.6))),
      fbm(p.mul(1.8).add(q.mul(2.2)).add(vec2(8.3, 2.8)).sub(t.mul(0.4))),
    );
    const f = fbm(p.mul(2).add(r.mul(2.6)));
    const silk = smoothstep(0.42, 0.98, f).mul(sin(f.mul(9).add(t.mul(2))).mul(0.45).add(0.55));
    const aspect = bs.x.div(bs.y);
    const d = p.sub(vec2(this.lampX.mul(0.5).mul(aspect), this.lampY.mul(-0.5)));
    const lamp = exp(dot(d, d).mul(-2.6));
    const warm = vec3(0.95, 0.87, 0.74);
    let col: Node = vec3(this.tint).mul(silk).mul(lamp.mul(0.55).add(0.1)).add(warm.mul(silk).mul(lamp).mul(0.14));
    col = col.add(warm.mul(pow(lamp, float(3))).mul(0.035));
    // Night: the page used to dim the silk three times over (its own term,
    // the canvas opacity, the night veil it sat under). Now it is drawn above
    // the veil, so the same total falls here: about 2 % of the day level.
    col = col.mul(float(1).sub(this.night.mul(0.98)));
    col = col.mul(smoothstep(1.25, 0.25, length(p.mul(vec2(0.9, 1)))));
    paint.colorNode = col.max(0);
    this.paint = paint;
    const quad = new Mesh(new PlaneGeometry(1, 1), paint);
    quad.frustumCulled = false;
    this.scene.add(quad);
    this.camera.position.z = 0.5;

    // ---- the layer in the stand: stretch the target over the canvas
    const m = new MeshBasicNodeMaterial({ depthTest: false, depthWrite: false });
    m.vertexNode = vec4(positionGeometry.x.mul(2), positionGeometry.y.mul(2), 0, 1);
    // The original wrote straight display values. Here the frame is tone
    // mapped (Khronos PBR Neutral) and encoded to sRGB afterwards, and
    // Neutral's toe would crush these dark values to almost nothing. So the
    // display value is decoded to linear and Neutral's toe is undone: the
    // pixels that reach the screen are the original's.
    const dither = h(screenCoordinate.xy.add(fract(this.time))).sub(0.5).div(255);
    const shown = texture(this.target.texture, uv()).rgb.add(dither).max(0);
    m.colorNode = undoNeutralToe(sRGBTransferEOTF(shown));
    // Opaque list on purpose (drawn first, by render order); the custom
    // blending still applies, so it adds onto the page.
    m.transparent = false;
    m.blending = CustomBlending;
    m.blendSrc = OneFactor;
    m.blendDst = OneFactor;
    m.blendSrcAlpha = ZeroFactor;
    m.blendDstAlpha = OneFactor;
    maskFromBloom(m); // never part of the lume bloom (see bloom-mask.ts)
    this.display = m;
    this.mesh = new Mesh(new PlaneGeometry(1, 1), m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10; // first: everything else lands on top of it
    this.mesh.name = 'silk';
  }

  /** Lay the pattern out over the lit box; resizes the target. */
  setFrame(fr: SilkFrame): void {
    const k = `${fr.canvasW}|${fr.canvasH}|${fr.boxW}|${fr.boxH}|${fr.left}|${fr.top}`;
    if (k === this.key) return;
    this.key = k;
    this.canvasSize.value.set(fr.canvasW, fr.canvasH);
    this.boxSize.value.set(fr.boxW, fr.boxH);
    this.offset.value.set(fr.left, fr.top);
    const w = Math.max(2, Math.min(1024, Math.round(fr.canvasW * this.scale)));
    const hh = Math.max(2, Math.min(1024, Math.round(fr.canvasH * this.scale)));
    this.target.setSize(w, hh);
    this.dirty = true;
  }

  /**
   * Per frame. Eases the tint towards the dial on the stand and the night
   * level, follows the lamp. Returns how often it still needs frames:
   * true while easing, DRIFT_FPS while drifting, false when still (reduced
   * motion, once settled).
   */
  update(dt: number, time: number, dialHex: string, night: boolean, lx: number, ly: number, calm: boolean): boolean | number {
    const c = new Color(dialHex);
    const max = Math.max(c.r, c.g, c.b, 0.01);
    const goal = [c.r, c.g, c.b].map((v) => Math.min(1, (v / max) * 0.9));
    const k = calm ? 1 : 1 - Math.exp(-dt * 3);
    let easing = false;
    this.tintNow = this.tintNow.map((v, i) => {
      const n = v + (goal[i] - v) * k;
      if (Math.abs(goal[i] - n) > 0.002) easing = true;
      return n;
    });
    const nt = night ? 1 : 0;
    this.nightNow += (nt - this.nightNow) * k;
    if (Math.abs(nt - this.nightNow) > 0.002) easing = true;
    else this.nightNow = nt;

    const due = !calm && (this.paintedAt < 0 || time - this.paintedAt >= 1 / DRIFT_FPS - 0.004);
    if (easing || due || this.lampX.value !== lx || this.lampY.value !== ly) this.dirty = true;
    if (this.dirty) {
      this.paintedAt = time;
      this.time.value = calm ? 0 : time;
      this.tint.value.setRGB(this.tintNow[0], this.tintNow[1], this.tintNow[2]);
      this.night.value = this.nightNow;
      this.lampX.value = lx;
      this.lampY.value = ly;
    }
    if (easing) return true;
    return calm ? false : DRIFT_FPS;
  }

  /** Repaint the small target if anything changed. Call before the frame. */
  render(renderer: WebGPURenderer): void {
    if (!this.dirty) return;
    this.dirty = false;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(prev);
  }

  set visible(v: boolean) {
    this.mesh.visible = v;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.display.dispose();
    this.paint.dispose();
    this.target.dispose();
  }
}
