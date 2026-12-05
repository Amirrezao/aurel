/**
 * The render-lab stage: the complete parametric watch (case, lugs, crown,
 * dial, indices, hands) in the procedural studio, turnable by drag.
 * Any of the four references is a call to setReference().
 */

import { DirectionalLight, Group, PerspectiveCamera, Scene, type WebGPURenderer } from 'three/webgpu';
import type { FrameInfo, FrameRequest, Stage } from './engine';
import type { GpuTier } from './gpu-tier';
import { CASE_39 } from './watch/spec';
import { WatchModel } from './watch/watch';
import { buildStudio, currentPhase, type Studio } from './studio';
import { ContactShadow } from './contact-shadow';
import { clamp, damp } from './math';
import type { Reference } from '../data/references';

const REACH = CASE_39.lugToLug / 2; // the lugs are the farthest points

/** The idle turn stops after this long without input; any drag restarts it. */
const IDLE_TURN_SECONDS = 24;

export class LabStage implements Stage {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(28, 1, 0.1, 100);
  private readonly watch = new Group();
  private studio: Studio | null = null;
  private model: WatchModel | null = null;
  /** Floor shadow: the watch turns freely above a surface it nearly touches. */
  private readonly shadow = new ContactShadow({ axis: 'y', at: -1.9, depth: 2.6, size: 9, opacity: 0.75, blur: 0.02, shift: [0.25, 0.15] });
  private lastPose = '';
  private ref: Reference;
  private yaw = -0.5;
  private pitch = 0.62;
  private targetYaw = -0.5;
  private targetPitch = 0.62;
  private auto = true;
  /** seconds of idle turning left before the stage rests (saves battery) */
  private idleBudget = IDLE_TURN_SECONDS;
  /** called when something changes outside a frame (fonts arriving) */
  onChange: (() => void) | null = null;

  constructor(ref: Reference) {
    this.ref = ref;

    // A soft key light from upper-left gives the dial its lift; the studio map does the reflections.
    const key = new DirectionalLight('#fff6ea', 2.2);
    key.position.set(-3, 5, 4);
    this.scene.add(key);
    this.scene.environmentIntensity = 1.15;
  }

  setup(renderer: WebGPURenderer, tier: GpuTier): void {
    this.studio?.dispose();
    this.studio = buildStudio(renderer, currentPhase());
    this.shadow.dirty = true;
    if (!this.shadow.root.parent) this.scene.add(this.shadow.root);
    this.scene.environment = this.studio.texture;
    if (this.model) return;
    // The lab shows the watch head on its own; the strap would hide the lugs being inspected.
    this.model = new WatchModel(tier, { strap: false });
    this.model.onChange = () => this.onChange?.();
    this.watch.add(this.model.group);
    this.scene.add(this.watch);
    this.setReference(this.ref);
  }

  setReference(ref: Reference): void {
    this.ref = ref;
    this.model?.setReference(ref);
  }

  beforeRender(renderer: WebGPURenderer): void {
    this.shadow.update(renderer, this.scene);
  }

  /** Drag input in radians; stops the idle turn. */
  nudge(dYaw: number, dPitch: number): void {
    this.auto = false;
    this.idleBudget = IDLE_TURN_SECONDS;
    this.targetYaw += dYaw;
    this.targetPitch = clamp(this.targetPitch + dPitch, -0.2, 1.45);
  }

  update({ width, height, dt, reducedMotion }: FrameInfo): FrameRequest {
    const prevYaw = this.yaw;

    const turning = this.auto && !reducedMotion && this.idleBudget > 0;
    if (turning) {
      this.targetYaw += dt * 0.25;
      this.idleBudget -= dt;
    }
    this.yaw = damp(this.yaw, this.targetYaw, 8, dt);
    this.pitch = damp(this.pitch, this.targetPitch, 8, dt);
    this.watch.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    const pose = `${this.pitch.toFixed(3)}|${this.yaw.toFixed(3)}`;
    if (pose !== this.lastPose) {
      this.lastPose = pose;
      this.shadow.dirty = true;
    }
    // Live hands and movement (the rotor swings with how fast the watch turns).
    const turn = dt > 0 ? (this.yaw - prevYaw) / dt : 0;
    const needs = this.model ? this.model.update(dt, performance.now() / 1000, turn, reducedMotion) : 0;

    // Fit the watch, with margin, inside both the width and the height.
    const aspect = width / Math.max(1, height);
    const halfFov = (this.camera.fov * Math.PI) / 360;
    const dist = (REACH * 1.3) / Math.tan(halfFov) / Math.min(1, aspect);
    this.camera.aspect = aspect;
    this.camera.position.set(0, 0, dist);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();

    const settling = Math.abs(this.targetYaw - this.yaw) > 1e-4 || Math.abs(this.targetPitch - this.pitch) > 1e-4;
    // Full rate while anything turns; otherwise only as often as the seconds hand steps.
    return turning || settling || needs;
  }

  dispose(): void {
    this.model?.dispose();
    this.shadow.dispose();
    this.studio?.dispose();
    this.studio = null;
  }
}
