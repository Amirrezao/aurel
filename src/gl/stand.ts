/**
 * The home page stand, rendered in 3D.
 *
 * The page keeps its own controls (drag, pinch, zoom buttons, the five views,
 * tilt-to-turn, the night switch). They produce the same numbers they always
 * did (rotation in degrees, zoom, pan in CSS pixels), and this stage turns
 * those numbers into a camera that frames the watch exactly where the CSS
 * watch used to stand. So the controls feel identical, only the watch is real.
 */

import { DirectionalLight, Group, MaterialBlending, PerspectiveCamera, RenderPipeline, Scene, type WebGPURenderer } from 'three/webgpu';
import { BlendMode, emissive, mrt, output, pass, vec4 } from 'three/tsl';
import { bloom, type BloomNode } from 'three/addons/tsl/display/BloomNode.js';
import type { FrameInfo, FrameRequest, Stage } from './engine';
import type { GpuTier } from './gpu-tier';
import { WatchModel } from './watch/watch';
import { buildStudio, currentPhase, type Phase, type Studio } from './studio';
import { Silk, type SilkFrame } from './silk';
import { setBloomMasks } from './bloom-mask';
import { damp } from './math';
import { CameraTimeline, NEUTRAL, ShotSpring, revealAt, type Shot } from './camera-timeline';
import { REFERENCES } from '../data/references';

/** What the page's controls produce, read every frame. */
export interface StandInput {
  rx: number;   // degrees, positive tips the top away
  ry: number;   // degrees, positive turns the right side away
  z: number;    // zoom, 1–4
  px: number;   // horizontal pan in stand pixels
  lx: number;   // lamp position, −1.3…1.3 across the stand
  ly: number;
  sel: number;  // reference index
  night: boolean;
  /** the exploded view is open: the drawn CSS watch takes the stand, the
   *  3D watch steps aside and only the silk behind it is drawn */
  story?: boolean;
  /** the page's opening curtain: 'show' while it covers the page */
  intro?: 'show' | 'leave' | 'gone';
}

/** The CSS watch was drawn 300 px across (the bezel) for a 39 mm case. */
const CSS_CASE_PX = 300;
const CASE_DIAMETER = 3.9;
/** The CSS stand's perspective, so the 3D camera has the same depth. */
const CSS_PERSPECTIVE = 1400;
/** The CSS stand put the watch centre at 57 % of its height. */
const CENTRE_Y = 0.57;

export class StandStage implements Stage {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(20, 1, 0.1, 200);
  private readonly tilt = new Group();   // rx
  private readonly turn = new Group();   // ry
  private readonly key = new DirectionalLight('#fff6ea', 2.2);
  private model: WatchModel | null = null;
  private studio: Studio | null = null;
  private renderer: WebGPURenderer | null = null;
  private phase: Phase = currentPhase();
  private phaseWatch: MutationObserver | null = null;
  // No backdrop shadow. A shadow filmed onto a flat
  // plane behind a watch that turns freely, and that the camera now orbits,
  // read as a dark shape travelling beside the case, most of all when zoomed
  // in. The studio light and the floor reflection seat the watch instead.
  /** The drifting silk behind the watch (was a second WebGL canvas). */
  private readonly silk = new Silk();
  /** Night only: lume bloom through a post-processing pipeline (tier 2+). */
  private pipeline: RenderPipeline | null = null;
  private bloomNode: BloomNode | null = null;
  private input: StandInput = { rx: -8, ry: 0, z: 1, px: 0, lx: 0, ly: -0.4, sel: 0, night: false };
  private drawn: StandInput | null = null;
  private sel = -1;
  private nightMix = 0;
  private prevRy = 0;
  /** Phones and tablets: no drifting silk and no lume halo, as on the product
   *  page. The silk alone asks for a new frame eight times a second for as
   *  long as the stand is near the screen; without it the stand redraws only
   *  for the watch itself (its reveal, a turn, the seconds hand). */
  private lite = false;
  /** css size of the stand, for framing */
  cssWidth = 1;
  cssHeight = 1;
  onChange: (() => void) | null = null;

  constructor() {
    this.key.position.set(-3, 5, 4);
    this.scene.add(this.silk.mesh, this.key, this.tilt);
    this.tilt.add(this.turn);
    this.scene.environmentIntensity = 1.15;
  }

  setup(renderer: WebGPURenderer, tier: GpuTier): void {
    this.renderer = renderer;
    this.lite = tier.mobile;
    this.silk.mesh.visible = !this.lite;
    this.applyStudio();
    // The studio follows the page's light phase (day, dusk, night, dawn).
    this.phaseWatch?.disconnect();
    this.phaseWatch = new MutationObserver(() => {
      const next = currentPhase();
      if (next !== this.phase) {
        this.phase = next;
        this.applyStudio();
        this.onChange?.();
      }
    });
    this.phaseWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-phase'] });
    this.setupBloom(renderer, tier);
    if (this.model) return;
    this.model = new WatchModel(tier);
    this.model.onChange = () => this.onChange?.();
    // Model frame has the dial facing +Y; stand forward is +Z (towards the camera).
    this.model.group.rotation.set(Math.PI / 2, 0, 0);
    this.turn.add(this.model.group);
  }

  private applyStudio(): void {
    if (!this.renderer) return;
    this.studio?.dispose();
    this.studio = buildStudio(this.renderer, this.phase);
    this.scene.environment = this.studio.texture;
  }

  beforeRender(renderer: WebGPURenderer): void {
    if (!this.lite) this.silk.render(renderer);
  }

  /** Where the canvas sits inside the lit box, for the silk's layout. */
  setSilkFrame(frame: SilkFrame): void {
    this.silk.setFrame(frame);
    this.onChange?.();
  }

  /**
   * Selective bloom for the lume. The scene pass writes two outputs: the
   * normal image and its emissive part (only lume is emissive). Only the
   * emissive part is blurred into a glow, which is added to the image while
   * the image's own alpha is kept, so the glow lands softly on the page
   * behind the transparent canvas. The emissive output blends like the
   * material does, so the sapphire crystal over the dial does not wipe it.
   */
  private setupBloom(renderer: WebGPURenderer, tier: GpuTier): void {
    this.pipeline?.dispose();
    this.bloomNode?.dispose();
    this.pipeline = null;
    this.bloomNode = null;
    if (tier.tier < 2 || this.lite) return; // entry level and phones: the lume still glows, without the halo
    const scenePass = pass(this.scene, this.camera);
    const targets = mrt({ output, emissive });
    targets.setBlendMode('emissive', new BlendMode(MaterialBlending));
    scenePass.setMRT(targets);
    const colour = scenePass.getTextureNode('output');
    this.bloomNode = bloom(scenePass.getTextureNode('emissive'), 0, 0.4, 0);
    const pipeline = new RenderPipeline(renderer);
    pipeline.outputNode = vec4(colour.rgb.add(this.bloomNode.rgb), colour.a);
    this.pipeline = pipeline;
  }

  draw(): boolean {
    const bloomOn = !!this.pipeline && !!this.bloomNode && this.nightMix >= 0.01;
    // Masks only inside the two-output bloom pass (see bloom-mask.ts).
    setBloomMasks(this.scene, bloomOn);
    if (!bloomOn) return false;
    this.bloomNode!.strength.value = 0.5 * this.nightMix;
    this.pipeline!.render();
    return true;
  }

  /** Act I/II camera: where the stand is in its pass through the
   *  viewport, the shot that position asks for, and the camera following it. */
  private scrollP = 0.5;
  private readonly cam = new ShotSpring();
  private camMoving = false;
  /** seconds since the opening curtain lifted; -1 = no reveal (returning visit) */
  private revealT = -1;
  private revealArmed = false;

  /**
   * Where the stand is in its pass through the viewport (0 entering from
   * below, 0.5 centred, 1 leaving at the top). The shot for it comes from the
   * stand's timeline (STAND_SHOTS).
   */
  setScroll(progress: number): void {
    if (Math.abs(progress - this.scrollP) < 0.0005) return;
    this.scrollP = progress;
    this.onChange?.();
  }

  /** Feed the page's control state. Returns true if the picture must change. */
  setInput(next: StandInput): boolean {
    this.input = next;
    const d = this.drawn;
    return !d || Math.abs(d.rx - next.rx) > 0.01 || Math.abs(d.ry - next.ry) > 0.01 || Math.abs(d.z - next.z) > 0.0005
      || Math.abs(d.px - next.px) > 0.05 || Math.abs(d.lx - next.lx) > 0.002 || Math.abs(d.ly - next.ly) > 0.002
      || d.sel !== next.sel || d.night !== next.night || !!d.story !== !!next.story || d.intro !== next.intro;
  }

  update({ dt, time, reducedMotion }: FrameInfo): FrameRequest {
    const i = this.input;
    const model = this.model;
    if (!model) return false;
    if (i.sel !== this.sel) {
      this.sel = i.sel;
      model.setReference(REFERENCES[Math.max(0, Math.min(REFERENCES.length - 1, i.sel))]);
    }
    model.setNight(i.night);

    const deg = Math.PI / 180;
    // ---- the shot: opening reveal, then the scroll timeline
    // Booted under the curtain, or as it lifts: the watch comes out of the dark.
    if (i.intro === 'show' || (!this.drawn && i.intro === 'leave')) this.revealArmed = true;
    if (this.revealArmed && i.intro !== 'show' && this.revealT < 0) this.revealT = 0;
    let target: Shot;
    let sweep = 0;
    let revealing = false;
    if (this.revealArmed && i.intro === 'show') {
      target = { ...NEUTRAL, key: 0, env: 0.04 }; // dark under the curtain
    } else if (this.revealT >= 0 && !reducedMotion) {
      this.revealT += dt;
      const r = revealAt(this.revealT);
      const scrolled = STAND_SHOTS.sample(this.scrollP);
      // The reveal plays over whatever the scroll asks for.
      target = { ...scrolled, ...r.shot, yaw: scrolled.yaw + r.shot.yaw, pitch: scrolled.pitch + r.shot.pitch, dolly: scrolled.dolly * r.shot.dolly };
      sweep = r.sweep;
      revealing = !r.done;
      if (r.done) { this.revealT = -1; this.revealArmed = false; }
    } else {
      target = reducedMotion ? { ...NEUTRAL } : STAND_SHOTS.sample(this.scrollP);
    }
    if (reducedMotion) this.cam.snap(target);
    // The reveal is choreographed in time already: follow it tightly.
    else this.camMoving = this.cam.step(target, revealing ? 0.12 : 0.32, dt);
    const shot = this.cam.value;
    this.tilt.rotation.set(-i.rx * deg, 0, 0);
    this.turn.rotation.set(0, i.ry * deg, 0);

    // Frame exactly like the CSS stand: same scale, same centre, same perspective.
    const w = this.cssWidth, h = this.cssHeight;
    const base = Math.min(1, w / 430, h / 476);
    const pxToWorld = CASE_DIAMETER / (CSS_CASE_PX * base * i.z);
    const visibleH = h * pxToWorld;
    this.camera.fov = (2 * Math.atan(h / 2 / CSS_PERSPECTIVE) * 180) / Math.PI;
    this.camera.aspect = w / h;
    const dist = visibleH / 2 / Math.tan((this.camera.fov * deg) / 2);
    // Pan (translate before scale in the CSS) and the 57 % centre line.
    this.tilt.position.set(i.px * base * pxToWorld, -(CENTRE_Y - 0.5) * visibleH, 0);
    // The camera rig (eye and aim) orbits the watch's centre by the shot:
    // with a neutral shot it is exactly the CSS stand's framing, and while
    // orbiting the watch keeps its place in the composition.
    const px0 = this.tilt.position.x, py0 = this.tilt.position.y;
    const orbit = (x: number, y: number, z: number): [number, number, number] => {
      // relative to the pivot; pitch about X (eye rises), then yaw about Y (eye moves right)
      let rx = x - px0, ry = y - py0, rz = z;
      const cp = Math.cos(shot.pitch * deg), sp = Math.sin(shot.pitch * deg);
      [ry, rz] = [ry * cp + rz * sp, -ry * sp + rz * cp];
      const cyw = Math.cos(shot.yaw * deg), syw = Math.sin(shot.yaw * deg);
      [rx, rz] = [rx * cyw + rz * syw, -rx * syw + rz * cyw];
      return [rx + px0, ry + py0, rz];
    };
    const aim = orbit(0, 0, 0);
    const eye = orbit(0, 0, dist);
    this.camera.position.set(
      aim[0] + (eye[0] - aim[0]) * shot.dolly,
      aim[1] + (eye[1] - aim[1]) * shot.dolly,
      aim[2] + (eye[2] - aim[2]) * shot.dolly,
    );
    this.camera.up.set(Math.sin(shot.roll * deg), Math.cos(shot.roll * deg), 0);
    this.camera.lookAt(aim[0], aim[1], aim[2]);
    this.camera.updateProjectionMatrix();

    // The lamp follows the pointer, as it did over the CSS watch; during the
    // reveal it swings in from the left first (a glint along the bezel).
    const kx = -1.5 + i.lx * 4, kz = 4;
    const sw = sweep * deg;
    this.key.position.set(kx * Math.cos(sw) - kz * Math.sin(sw), 5 - i.ly * 3, kx * Math.sin(sw) + kz * Math.cos(sw));

    // Night: lights fall away and the lume takes over.
    this.nightMix = damp(this.nightMix, i.night ? 1 : 0, reducedMotion ? 60 : 4, dt);
    this.scene.environmentIntensity = 1.3 * (1 - this.nightMix * 0.72) * shot.env;
    this.key.intensity = 2.2 * (1 - this.nightMix * 0.8) * shot.key;

    const turnSpeed = dt > 0 ? ((i.ry - this.prevRy) * deg) / dt : 0;
    this.prevRy = i.ry;
    const story = !!i.story;
    model.group.visible = !story;
    const needs = story ? false : model.update(dt, time, turnSpeed, reducedMotion);
    const ref = REFERENCES[Math.max(0, Math.min(REFERENCES.length - 1, i.sel))];
    const silk = this.lite ? false : this.silk.update(dt, time, ref.skin.d1, i.night, i.lx, i.ly, reducedMotion);
    this.drawn = { ...i };
    const fading = Math.abs(this.nightMix - (i.night ? 1 : 0)) > 0.002;
    return merge(fading || this.camMoving || revealing || needs, silk);
  }

  dispose(): void {
    this.pipeline?.dispose();
    this.bloomNode?.dispose();
    this.phaseWatch?.disconnect();
    this.silk.dispose();
    this.model?.dispose();
    this.studio?.dispose();
  }
}

/**
 * The stand's shots through its pass. Centred (0.5) is the CSS
 * stand's own framing. Rising out of view the camera climbs and comes round
 * to a three-quarter view from above, closer, as the studio light goes
 * down towards act III (midnight, the next section); coming back into view
 * from below it starts low and slightly wide.
 */
const STAND_SHOTS = new CameraTimeline([
  { at: 0, shot: { yaw: 12, pitch: -9, roll: 1.5, dolly: 1.08, key: 0.92, env: 0.95 } },
  { at: 0.5, shot: NEUTRAL },
  { at: 0.7, shot: { yaw: -14, pitch: 15, roll: -2, dolly: 0.9, key: 0.95, env: 0.93 } },
  { at: 1, shot: { yaw: -28, pitch: 32, roll: -4, dolly: 0.78, key: 0.7, env: 0.72 } },
]);

/** The more demanding of two frame requests (true = every frame). */
function merge(a: FrameRequest, b: FrameRequest): FrameRequest {
  if (a === true || b === true) return true;
  if (!a) return b;
  if (!b) return a;
  return Math.max(a, b);
}
