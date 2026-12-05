/**
 * The product page in 3D: the reference you opened, on its own
 * stand, the same watch as on the home page.
 *
 * The page keeps its controls (five views, four straps, engraving) and sends
 * their values here; each view is a camera shot, followed with the same
 * critically damped spring as the home page, so "Small seconds" glides in to
 * the sub-dial and "Caseback" swings round to the movement. A strap choice
 * recolours the strap; engraving is cut into the caseback ring around the
 * sapphire window. After dark (midnight mode) the lume is on, here too.
 */

import {
  CanvasTexture, DirectionalLight, DoubleSide, Group, Mesh, MeshPhysicalNodeMaterial, PerspectiveCamera,
  RingGeometry, Scene, SRGBColorSpace, type WebGPURenderer,
} from 'three/webgpu';
import type { FrameInfo, FrameRequest, Stage } from './engine';
import type { GpuTier } from './gpu-tier';
import { WatchModel } from './watch/watch';
import { CASE_39 } from './watch/spec';
import { buildStudio, currentPhase, type Phase, type Studio } from './studio';
import { ShotSpring, type Shot } from './camera-timeline';
import { REFERENCES } from '../data/references';
import { texture, uv, vec3 } from 'three/tsl';

export interface ProductInput {
  sel: number;
  /** 0 whole, 1 dial, 2 small seconds, 3 crown, 4 caseback */
  view: number;
  strap: { a: string; b: string; st: string };
  engrave: string;
  night: boolean;
  /** configurator: reference index whose case / dial to wear */
  metal?: number;
  dial?: number;
}

interface ViewShot { shot: Shot; panX: number; panY: number }
/** The page's five views as camera shots (pan in watch units, dial up = +y). */
const VIEWS: ViewShot[] = [
  { shot: { yaw: 0, pitch: 0, roll: 0, dolly: 1, key: 1, env: 1 }, panX: 0, panY: 0 },
  { shot: { yaw: 0, pitch: 4, roll: 0, dolly: 0.52, key: 1, env: 1 }, panX: 0, panY: 0 },
  { shot: { yaw: 6, pitch: 8, roll: 0, dolly: 0.3, key: 1.05, env: 1 }, panX: 0, panY: -0.74 },
  { shot: { yaw: -46, pitch: 6, roll: 0, dolly: 0.36, key: 1.1, env: 1 }, panX: 2.05, panY: 0 },
  { shot: { yaw: 180, pitch: 0, roll: 0, dolly: 0.92, key: 1, env: 1.05 }, panX: 0, panY: 0 },
];

class Spring {
  x: number; v = 0;
  constructor(x: number) { this.x = x; }
  step(to: number, smooth: number, dt: number): boolean {
    if (smooth <= 0 || dt <= 0) { this.x = to; this.v = 0; return false; }
    const w = 2 / smooth, k = w * dt, e = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k);
    const c = this.x - to, t = (this.v + w * c) * dt;
    this.v = (this.v - w * t) * e;
    this.x = to + (c + t) * e;
    if (Math.abs(this.x - to) < 0.0005 && Math.abs(this.v) < 0.0005) { this.x = to; this.v = 0; return false; }
    return true;
  }
}

export class ProductStage implements Stage {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(22, 1, 0.1, 200);
  private readonly turn = new Group();
  private model: WatchModel | null = null;
  private studio: Studio | null = null;
  private renderer: WebGPURenderer | null = null;
  private phase: Phase = currentPhase();
  private readonly key = new DirectionalLight('#fff6ea', 2);
  private readonly cam = new ShotSpring();
  private readonly panX = new Spring(0);
  private readonly panY = new Spring(0);
  private readonly drag = new Spring(0);
  private dragTo = 0;
  /** The visitor's own zoom on top of the view's shot (pinch, double tap, wheel). */
  private readonly zoom = new Spring(1);
  private zoomTo = 1;
  private input: ProductInput | null = null;
  private applied = { sel: -1, strap: '', engrave: '\u0000', metal: -1, dial: -1 };
  private engraving: { mesh: Mesh; tex: CanvasTexture; canvas: HTMLCanvasElement } | null = null;
  cssWidth = 1;
  cssHeight = 1;
  onChange: (() => void) | null = null;

  constructor() {
    this.key.position.set(-3, 5, 5);
    this.scene.add(this.key, this.turn);
    this.scene.environmentIntensity = 1.15;
  }

  setup(renderer: WebGPURenderer, tier: GpuTier): void {
    this.renderer = renderer;
    this.applyStudio();
    if (this.model) return;
    const model = new WatchModel(tier);
    model.onChange = () => this.onChange?.();
    model.group.rotation.set(Math.PI / 2, 0, 0); // dial towards the camera
    this.turn.add(model.group);
    this.model = model;
    this.engraving = this.buildEngraving(model.group);
  }

  private applyStudio(): void {
    if (!this.renderer) return;
    this.studio?.dispose();
    this.studio = buildStudio(this.renderer, this.phase);
    this.scene.environment = this.studio.texture;
  }

  /** The caseback ring the engraving is cut into (a thin annulus under the case). */
  private buildEngraving(parent: Group): { mesh: Mesh; tex: CanvasTexture; canvas: HTMLCanvasElement } {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1024;
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 8;
    const inner = 1.36, outer = CASE_39.diameter / 2 - 0.12;
    const ring = new RingGeometry(inner, outer, 128, 1);
    // RingGeometry UVs map the square around the ring: the canvas is drawn the same way.
    const mat = new MeshPhysicalNodeMaterial({ metalness: 1, roughness: 0.38, transparent: true, depthWrite: false, side: DoubleSide });
    // Only the cut letters are drawn: dark, slightly rough steel at the
    // bottom of the cut; everywhere else the ring is fully transparent.
    const ink = texture(tex, uv());
    mat.colorNode = vec3(0.16, 0.17, 0.18);
    mat.opacityNode = ink.a;
    const mesh = new Mesh(ring, mat);
    // Model frame: dial up (+y). The caseback faces down, just under the case.
    mesh.rotation.set(Math.PI / 2, 0, 0);
    mesh.position.y = CASE_39.backBottom - 0.004;
    mesh.renderOrder = 3;
    parent.add(mesh);
    return { mesh, tex, canvas };
  }

  private drawEngraving(text: string, ink: string): void {
    const e = this.engraving;
    if (!e) return;
    const c = e.canvas, g = c.getContext('2d')!;
    const S = c.width, R = S / 2;
    g.clearRect(0, 0, S, S);
    const outer = CASE_39.diameter / 2 - 0.12;
    const rText = R * (1.6 / outer);
    g.save();
    g.translate(R, R);
    // The ring is seen from behind, turned half round: draw it turned too.
    g.rotate(Math.PI);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // Characters around an arc. Top: read clockwise, letters upright.
    // Bottom: read left to right, letters upright from outside the ring.
    const arc = (s: string, r: number, size: number, bottom: boolean) => {
      g.font = `500 ${size}px "Hanken Grotesk Variable", "Hanken Grotesk", sans-serif`;
      const chars = [...s];
      const step = (size * 0.8) / r;
      const span = step * (chars.length - 1);
      chars.forEach((ch, k) => {
        g.save();
        if (!bottom) { g.rotate(-span / 2 + k * step); g.translate(0, -r); }
        else { g.rotate(span / 2 - k * step); g.translate(0, r); }
        g.fillText(ch, 0, 0);
        g.restore();
      });
    };
    arc('MAISON AUREL · 39 MM · SAPPHIRE', rText, 34, false);
    if (text) arc(text.toUpperCase(), rText, 46, true);
    g.restore();
    e.tex.needsUpdate = true;
  }

  setInput(next: ProductInput): boolean {
    const d = this.input;
    this.input = next;
    return !d || d.sel !== next.sel || d.view !== next.view || d.engrave !== next.engrave || d.night !== next.night
      || d.metal !== next.metal || d.dial !== next.dial
      || d.strap.a !== next.strap.a || d.strap.st !== next.strap.st;
  }

  /** Drag to turn (degrees). A view change returns the watch to its shot. */
  nudge(deg: number): void {
    this.spin = 0;
    this.dragTo = Math.max(-170, Math.min(170, this.dragTo + deg));
    this.onChange?.();
  }

  /** Zoom in on the current view, 1 (the view as set) to 3. */
  setZoom(z: number): void {
    this.zoomTo = Math.max(1, Math.min(3, z));
    this.onChange?.();
  }

  /** Let go after a flick: keep turning at this speed (degrees a second), slowing with friction. */
  fling(degPerSecond: number): void {
    this.spin = Math.max(-900, Math.min(900, degPerSecond));
    this.onChange?.();
  }
  private spin = 0;

  private lastView = -1;

  update({ dt, time, reducedMotion }: FrameInfo): FrameRequest {
    const model = this.model, i = this.input;
    if (!model || !i) return false;
    const next = currentPhase();
    if (next !== this.phase) { this.phase = next; this.applyStudio(); }
    if (i.sel !== this.applied.sel) {
      this.applied.sel = i.sel;
      model.setReference(REFERENCES[Math.max(0, Math.min(REFERENCES.length - 1, i.sel))]);
      this.applied.strap = '';
      this.applied.engrave = '\u0000';
      this.applied.metal = -1;
      this.applied.dial = -1;
    }
    const ref = (k: number | undefined) => REFERENCES[Math.max(0, Math.min(REFERENCES.length - 1, k ?? i.sel))];
    if ((i.metal ?? i.sel) !== this.applied.metal) { this.applied.metal = i.metal ?? i.sel; model.setMetal(ref(i.metal)); }
    if ((i.dial ?? i.sel) !== this.applied.dial) { this.applied.dial = i.dial ?? i.sel; model.setDial(ref(i.dial)); }
    const strapKey = `${i.strap.a}|${i.strap.b}|${i.strap.st}`;
    if (strapKey !== this.applied.strap) {
      this.applied.strap = strapKey;
      model.setStrap({ s1: i.strap.a, s2: i.strap.b, st: i.strap.st });
    }
    if (i.engrave !== this.applied.engrave) {
      this.applied.engrave = i.engrave;
      this.drawEngraving(i.engrave, '#000');
    }
    model.setNight(i.night);
    if (i.view !== this.lastView) { this.lastView = i.view; this.dragTo = 0; this.spin = 0; this.zoomTo = 1; }

    const v = VIEWS[Math.max(0, Math.min(VIEWS.length - 1, i.view))];
    const smooth = reducedMotion ? 0 : 0.5;
    let moving = false;
    if (reducedMotion) this.cam.snap(v.shot); else if (this.cam.step(v.shot, 0.55, dt)) moving = true;
    if (this.panX.step(v.panX, smooth, dt)) moving = true;
    if (this.panY.step(v.panY, smooth, dt)) moving = true;
    if (this.spin && !reducedMotion) {
      this.dragTo = Math.max(-170, Math.min(170, this.dragTo + this.spin * dt));
      this.spin *= Math.exp(-3.4 * dt);
      if (Math.abs(this.spin) < 3 || Math.abs(this.dragTo) >= 170) this.spin = 0;
      moving = true;
    }
    if (this.drag.step(this.dragTo, reducedMotion ? 0 : 0.18, dt)) moving = true;
    if (this.zoom.step(this.zoomTo, reducedMotion ? 0 : 0.16, dt)) moving = true;

    const s = this.cam.value, deg = Math.PI / 180;
    const w = this.cssWidth, h = this.cssHeight;
    this.camera.aspect = w / h;
    // Frame the case at about 46 % of the shorter side, as the drawn watch was.
    const fov = this.camera.fov * deg;
    const visibleH = (CASE_39.diameter / 0.46) / Math.min(1, w / h);
    // The visitor's zoom brings the camera closer, never inside the crystal.
    const dolly = Math.max(0.12, s.dolly / this.zoom.x);
    const dist = (visibleH / 2 / Math.tan(fov / 2)) * dolly;
    this.turn.rotation.set(0, (s.yaw + this.drag.x) * deg, 0);
    const cp = Math.cos(s.pitch * deg), sp = Math.sin(s.pitch * deg);
    // Pan: the aim point, turned with the watch so "crown" stays on the crown.
    const yr = (s.yaw + this.drag.x) * deg;
    const ax = this.panX.x * Math.cos(yr), az = -this.panX.x * Math.sin(yr), ay = this.panY.x;
    this.camera.position.set(ax, ay + dist * sp, az + dist * cp);
    this.camera.lookAt(ax, ay, az);
    this.camera.updateProjectionMatrix();
    this.key.intensity = 2 * s.key * (i.night ? 0.3 : 1);
    this.scene.environmentIntensity = 1.15 * s.env * (i.night ? 0.35 : 1);

    const needs = model.update(dt, time, 0, reducedMotion);
    return moving ? true : needs;
  }

  dispose(): void {
    this.model?.dispose();
    this.studio?.dispose();
    this.engraving?.tex.dispose();
  }
}
