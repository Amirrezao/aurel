/**
 * Act III, "At midnight, it shows its workings": the exploded view, in 3D.
 *
 * The same watch as on the stand, laid flat and taken apart along its own
 * axis: crystal, hands, dial, case, movement, caseback, strap. Scrolling the
 * four chapters (Case, Dial, Movement, Strap) lifts that chapter's layers a
 * little further out of the stack, swings the camera to the angle that shows
 * them best and puts a narrow light on them; everything else stays legible
 * in a low room light, with the lume carrying the dial (midnight).
 *
 * Labels are real HTML (selectable, crisp at any zoom, styled by the page),
 * anchored to points on each layer: every frame the anchors are projected to
 * the screen and the labels sit in a column beside the watch, joined to their
 * part by a hairline. The column is relaxed so labels never overlap, and they
 * are aria-hidden: the chapters beside the view carry the same words for
 * screen readers.
 *
 * Shares the stand's renderer (the canvas is handed between the two sections),
 * so the page still holds one GPU context.
 */

import { DirectionalLight, Group, PerspectiveCamera, Scene, SpotLight, Vector3, type Object3D, type WebGPURenderer } from 'three/webgpu';
import type { FrameInfo, FrameRequest, Stage } from './engine';
import type { GpuTier } from './gpu-tier';
import { WatchModel } from './watch/watch';
import { buildStudio, currentPhase, type Phase, type Studio } from './studio';
import { ShotSpring, type Shot } from './camera-timeline';
import { REFERENCES } from '../data/references';

type Layer = 'glass' | 'hands' | 'dial' | 'ring' | 'move' | 'back' | 'strap';
const ORDER: Layer[] = ['glass', 'hands', 'dial', 'ring', 'move', 'back', 'strap'];

/** Exploded heights along the dial axis, in model units (case = 3.9 across). */
const EXPLODE: Record<Layer, number> = { glass: 2.45, hands: 1.8, dial: 1.15, ring: 0, move: -1.3, back: -1.95, strap: -2.7 };
/** A chapter's own layers lift this much further out. */
const FOCUS_LIFT = 0.32;

/** The page's four chapters (home.js chapterDefs): their layers, camera and focus height. */
const CHAPTERS: { layers: Layer[]; shot: Shot; focusY: number }[] = [
  { layers: ['ring', 'back'], shot: { yaw: -26, pitch: 34, roll: 0, dolly: 1, key: 1, env: 1 }, focusY: -0.4 },
  { layers: ['dial', 'hands', 'glass'], shot: { yaw: -36, pitch: 52, roll: 0, dolly: 0.86, key: 1, env: 1 }, focusY: 1.5 },
  { layers: ['move'], shot: { yaw: -18, pitch: 18, roll: 0, dolly: 0.78, key: 1, env: 1 }, focusY: -1.5 },
  { layers: ['strap'], shot: { yaw: -58, pitch: 30, roll: 0, dolly: 1.5, key: 1, env: 1 }, focusY: -2.6 },
];
const OVERVIEW: Shot = { yaw: -32, pitch: 40, roll: 0, dolly: 1.05, key: 1, env: 1 };

/** Label text and where on the layer it is anchored (radius out from the axis). */
const LABELS: Record<Layer, { name: string; note: string; r: number; at?: [number, number, number] }> = {
  glass: { name: 'Crystal', note: 'Sapphire, AR-coated', r: 1.62 },
  hands: { name: 'Hands', note: 'Dauphine, lume-filled', r: 0.9 },
  dial: { name: 'Dial', note: 'Applied indices', r: 1.55 },
  ring: { name: 'Case', note: 'Steel, 39 mm', r: 1.95 },
  move: { name: 'Movement', note: '28,800 vph', r: 1.2 },
  back: { name: 'Caseback', note: 'Sapphire window', r: 1.3 },
  strap: { name: 'Strap', note: 'Calf, quick-release', r: 1.0, at: [0.55, 0, 3.1] },
};

export interface ExplodedInput { sel: number; chapter: number; night: boolean }

/** One damped value (critically damped, exact for any frame time). */
class Spring {
  x: number; v = 0;
  constructor(x: number) { this.x = x; }
  step(to: number, smooth: number, dt: number): boolean {
    if (smooth <= 0 || dt <= 0) { this.x = to; this.v = 0; return false; }
    const w = 2 / smooth, k = w * dt, e = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k);
    const c = this.x - to, t = (this.v + w * c) * dt;
    this.v = (this.v - w * t) * e;
    this.x = to + (c + t) * e;
    if (Math.abs(this.x - to) < 0.0008 && Math.abs(this.v) < 0.0008) { this.x = to; this.v = 0; return false; }
    return true;
  }
}

export class ExplodedStage implements Stage {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(26, 1, 0.1, 200);
  private readonly pivot = new Group();  // the watch, laid flat and turned
  private model: WatchModel | null = null;
  private studio: Studio | null = null;
  private renderer: WebGPURenderer | null = null;
  private phase: Phase = currentPhase();
  private readonly key = new DirectionalLight('#fff3e2', 0.7);
  private readonly rim = new DirectionalLight('#bcd6ff', 0.9);
  private readonly spot = new SpotLight('#fff1dc', 0, 30, 0.34, 0.65, 1.2);
  private readonly cam = new ShotSpring();
  private readonly focusY = new Spring(0);
  private readonly lifts = new Map<Layer, Spring>(ORDER.map((l) => [l, new Spring(0)]));
  private readonly spotY = new Spring(0);
  private readonly spotOn = new Spring(0);
  private base = new Map<Layer, number>();
  private input: ExplodedInput = { sel: 0, chapter: -1, night: false };
  private sel = -1;
  private labels: { layer: Layer; el: HTMLElement; line: SVGPolylineElement; dot: SVGCircleElement }[] = [];
  private labelHost: HTMLElement | null = null;
  private svg: SVGSVGElement | null = null;
  private readonly tmp = new Vector3();
  cssWidth = 1;
  cssHeight = 1;
  onChange: (() => void) | null = null;

  constructor() {
    this.key.position.set(-4, 6, 5);
    this.rim.position.set(5, 2, -4);
    this.scene.add(this.key, this.rim, this.spot, this.spot.target, this.pivot);
    this.pivot.rotation.set(0, -32 * Math.PI / 180, 0);
    this.scene.environmentIntensity = 0.55;
  }

  setup(renderer: WebGPURenderer, tier: GpuTier): void {
    this.renderer = renderer;
    this.applyStudio();
    if (this.model) return;
    const model = new WatchModel(tier);
    model.onChange = () => this.onChange?.();
    this.pivot.add(model.group);
    const layers = model.layers;
    for (const l of ORDER) this.base.set(l, layers[l].position.y);
    // Midnight: the lume carries the dial in this act.
    model.setNight(true);
    this.model = model;
  }

  private applyStudio(): void {
    if (!this.renderer) return;
    this.studio?.dispose();
    this.studio = buildStudio(this.renderer, this.phase);
    this.scene.environment = this.studio.texture;
  }

  /** Where the HTML labels live (an overlay over the canvas). */
  setLabelHost(host: HTMLElement): void {
    this.labelHost = host;
    const NS = 'http://www.w3.org/2000/svg';
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('class', 'ex-leaders');
    this.svg.setAttribute('aria-hidden', 'true');
    host.append(this.svg);
    this.labels = ORDER.map((layer) => {
      const el = document.createElement('div');
      el.className = 'ex-label';
      el.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.className = 'ex-label__name';
      name.textContent = LABELS[layer].name;
      const note = document.createElement('span');
      note.className = 'ex-label__note';
      note.textContent = LABELS[layer].note;
      el.append(name, note);
      host.append(el);
      const line = document.createElementNS(NS, 'polyline');
      const dot = document.createElementNS(NS, 'circle');
      dot.setAttribute('r', '2.2');
      this.svg!.append(line, dot);
      return { layer, el, line, dot };
    });
  }

  setInput(next: ExplodedInput): boolean {
    const d = this.input;
    this.input = next;
    return d.sel !== next.sel || d.chapter !== next.chapter || d.night !== next.night;
  }

  update({ dt, reducedMotion, time }: FrameInfo): FrameRequest {
    const model = this.model;
    if (!model) return false;
    const i = this.input;
    if (i.sel !== this.sel) {
      this.sel = i.sel;
      model.setReference(REFERENCES[Math.max(0, Math.min(REFERENCES.length - 1, i.sel))]);
    }
    const next = currentPhase();
    if (next !== this.phase) { this.phase = next; this.applyStudio(); }

    const ch = i.chapter >= 0 && i.chapter < CHAPTERS.length ? CHAPTERS[i.chapter] : null;
    const exploded = i.chapter >= 0;
    const smooth = reducedMotion ? 0 : 0.55;
    let moving = false;
    const layers = model.layers;
    // Lift each layer; the hands ride on the dial, so they get the difference.
    const abs: Partial<Record<Layer, number>> = {};
    for (const l of ORDER) {
      const to = exploded ? EXPLODE[l] + (ch?.layers.includes(l) ? FOCUS_LIFT : 0) : 0;
      const s = this.lifts.get(l)!;
      if (s.step(to, smooth, dt)) moving = true;
      abs[l] = s.x;
    }
    for (const l of ORDER) {
      const y = l === 'hands' ? abs.hands! - abs.dial! : abs[l]!;
      layers[l].position.y = this.base.get(l)! + y;
    }

    // Camera: the chapter's angle, or an overview of the whole stack.
    const shot = ch ? ch.shot : OVERVIEW;
    if (reducedMotion) this.cam.snap(shot); else if (this.cam.step(shot, 0.6, dt)) moving = true;
    if (this.focusY.step(ch ? ch.focusY : 0, smooth, dt)) moving = true;
    this.placeCamera(exploded);

    // A narrow light on the chapter's parts.
    const focusLayer = ch ? ch.layers[0] : null;
    if (this.spotY.step(focusLayer ? abs[focusLayer]! : 0, smooth, dt)) moving = true;
    if (this.spotOn.step(ch ? 1 : 0, reducedMotion ? 0 : 0.4, dt)) moving = true;
    this.spot.intensity = 260 * this.spotOn.x;
    this.spot.position.set(-2.5, this.spotY.x + 7, 4.5);
    this.spot.target.position.set(0, this.spotY.x, 0);
    this.scene.environmentIntensity = (exploded ? 0.5 : 0.75) * (1 - 0.25 * this.spotOn.x);

    const needs = model.update(dt, time, 0, reducedMotion);
    this.scene.updateMatrixWorld();
    this.placeLabels(exploded, ch?.layers ?? []);
    return moving ? true : needs;
  }

  private placeCamera(exploded: boolean): void {
    const deg = Math.PI / 180;
    const s = this.cam.value;
    const w = this.cssWidth, h = this.cssHeight;
    this.camera.aspect = w / h;
    // Fit the stack: taller when exploded, and never clipped on narrow screens.
    const extent = exploded ? 7.2 : 5;
    const fitH = extent / 2 / Math.tan((this.camera.fov * deg) / 2);
    const fitW = fitH / Math.min(1, this.camera.aspect * 1.05);
    const r = Math.max(fitH, fitW) * s.dolly * 1.15;
    const fy = this.focusY.x * 0.55;
    const cp = Math.cos(s.pitch * deg), sp = Math.sin(s.pitch * deg);
    this.camera.position.set(r * cp * Math.sin(s.yaw * deg * 0.25), fy + r * sp, r * cp * Math.cos(s.yaw * deg * 0.25));
    this.camera.lookAt(0, fy, 0);
    // Make room for the label column: the picture is shifted left by
    // rendering a window offset to the right of a wider virtual frame.
    const shift = w < 520 ? 0.12 : 0.2;
    const fullW = Math.round(w * (1 + shift));
    this.camera.setViewOffset(fullW, h, Math.round(w * shift), 0, w, h);
    this.camera.aspect = fullW / h;
    this.camera.updateProjectionMatrix();
    // Rotate the watch rather than the camera around it, so the light rig
    // stays put and the turn reads as the object being shown to you.
    this.pivot.rotation.set(0, s.yaw * deg, 0);
  }

  /** Project anchors, lay the labels out in a column beside the watch, draw leaders. */
  private placeLabels(exploded: boolean, focus: Layer[]): void {
    if (!this.labelHost || !this.svg || !this.model) return;
    const w = this.cssWidth, h = this.cssHeight;
    const layers = this.model.layers;
    const narrow = w < 520;
    const colX = narrow ? w - 14 : w - 28;
    const pts = this.labels.map((lb) => {
      const L = LABELS[lb.layer];
      const obj: Object3D = layers[lb.layer];
      // Anchor: on the layer's rim, on the side facing the label column.
      if (L.at) this.tmp.set(L.at[0], L.at[1], L.at[2]);
      else this.tmp.set(L.r * 0.92, 0, L.r * 0.35);
      obj.localToWorld(this.tmp);
      this.tmp.project(this.camera);
      return { lb, x: (this.tmp.x * 0.5 + 0.5) * w, y: (-this.tmp.y * 0.5 + 0.5) * h };
    });
    // Column: same order as the stack, nudged apart so no two labels collide.
    const gap = narrow ? 30 : 36;
    const ys = pts.map((p) => p.y);
    for (let k = 1; k < ys.length; k++) ys[k] = Math.max(ys[k], ys[k - 1] + gap);
    const over = ys[ys.length - 1] - (h - 24);
    if (over > 0) for (let k = 0; k < ys.length; k++) ys[k] -= over;
    for (let k = ys.length - 2; k >= 0; k--) ys[k] = Math.min(ys[k], ys[k + 1] - gap);
    pts.forEach((p, k) => {
      const on = focus.includes(p.lb.layer);
      const shown = exploded ? 1 : 0;
      const y = Math.round(ys[k]);
      p.lb.el.style.transform = `translate3d(${colX}px, ${y}px, 0) translate(-100%, -50%)`;
      p.lb.el.style.opacity = String(shown * (focus.length ? (on ? 1 : 0.5) : 0.85));
      p.lb.el.classList.toggle('is-on', on);
      const labelW = p.lb.el.offsetWidth || 120;
      const ex = colX - labelW - 10;
      const elbow = Math.max(p.x + 12, ex - 26);
      p.lb.line.setAttribute('points', `${p.x.toFixed(1)},${p.y.toFixed(1)} ${elbow.toFixed(1)},${y} ${ex.toFixed(1)},${y}`);
      p.lb.line.setAttribute('class', on ? 'is-on' : '');
      p.lb.line.style.opacity = String(shown * (on ? 0.9 : 0.35));
      p.lb.dot.setAttribute('cx', p.x.toFixed(1));
      p.lb.dot.setAttribute('cy', p.y.toFixed(1));
      p.lb.dot.style.opacity = String(shown * (on ? 1 : 0.5));
      p.lb.dot.setAttribute('class', on ? 'is-on' : '');
    });
    this.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  }

  dispose(): void {
    this.model?.dispose();
    this.studio?.dispose();
    this.svg?.remove();
    for (const l of this.labels) l.el.remove();
  }
}
