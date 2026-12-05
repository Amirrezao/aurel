/**
 * The complete Aurel watch: case, dial, hands, strap and movement, built from
 * the spec and dressed for any reference. Both the render lab and the home
 * page stand use this one model.
 *
 * Local frame: the dial faces +Y, 12 o'clock is −Z, the crown is +X.
 */

import { Group, Mesh, type Object3D } from 'three/webgpu';
import { createFinishes } from './finishes';
import type { GpuTier } from '../gpu-tier';
import { CASE_39 } from './spec';
import { buildCase } from './case';
import { Dial } from './dial';
import { dialSpecFor } from './dial-spec';
import { Movement, BEATS_PER_SECOND } from './clock';
import { Strap } from './strap';
import { Movement3D } from './movement';
import { Crystals, glassModeFor } from './crystal';
import type { Reference } from '../../data/references';

/** Lume (Super-LumiNova) charge and afterglow, in visit time. */
const LUME = {
  /** level the tail settles at: still clearly readable */
  floor: 0.42,
  /** seconds for the hyperbolic tail to halve its excess (n = 1) */
  tau: 24,
  n: 1.1,
  /** seconds of light for ~63 % charge */
  chargeTime: 6,
};

export class WatchModel {
  readonly group = new Group();
  readonly dial: Dial;
  readonly clock = new Movement();
  private readonly strap: Strap;
  private readonly movement: Movement3D;
  private readonly crystals: Crystals;
  private readonly finishes = createFinishes();
  private night = false;
  /** lume charge, 1 = just charged by light, fading in the dark */
  private charge = 1;
  private darkFor = 0;
  /** seconds in the light: the pigment charges while the lights are on.
   *  Starts full (a visitor arriving at night finds a charged dial). */
  private lightFor = LUME.chargeTime * 4;
  /** glow at the moment the lights went out (0..1) */
  private start = 1;
  /** called when something changes outside a frame (fonts arriving) */
  onChange: (() => void) | null = null;

  constructor(tier: GpuTier, options: { strap?: boolean } = {}) {
    const f = this.finishes;
    const parts = buildCase(CASE_39, { polished: f.polished, brushed: f.satin, lugTop: f.lugTop, steel: f.steel }, tier.segments);
    this.dial = new Dial(parts.opening, parts.dialSeat, tier.segments, tier.tier >= 2 ? 2048 : 1024);
    this.dial.onChange = () => this.onChange?.();
    this.dial.setTime(10, 9, 30);
    this.strap = new Strap(CASE_39);
    this.strap.group.visible = options.strap !== false;
    this.movement = new Movement3D(parts.backWindow + 0.01, parts.backWindowY + 0.1, Math.max(64, tier.segments / 2));
    this.crystals = new Crystals(parts.opening, CASE_39.bezelTop - 0.01, parts.backWindow, parts.backWindowY, tier.segments, glassModeFor(tier.tier));
    this.group.add(parts.group, this.dial.group, this.strap.group, this.movement.group, this.crystals.front, this.crystals.back);
    this.caseGroup = parts.group;
  }

  private readonly caseGroup: Object3D;

  /**
   * The watch's layers, top to bottom, for the exploded view.
   * Each is moved along the dial axis (+Y in the model frame).
   */
  get layers(): Record<'glass' | 'hands' | 'dial' | 'ring' | 'move' | 'back' | 'strap', Object3D> {
    return {
      glass: this.crystals.front,
      hands: this.dial.hands,
      dial: this.dial.group,
      ring: this.caseGroup,
      move: this.movement.group,
      back: this.crystals.back,
      strap: this.strap.group,
    };
  }

  setReference(ref: Reference): void {
    this.finishes.setMetal(ref.skin.m1);
    this.dial.setSpec(dialSpecFor(ref));
    this.strap.setSkin(ref.skin);
  }

  /** Configurator: the case metal of one reference... */
  setMetal(ref: Reference): void {
    this.finishes.setMetal(ref.skin.m1);
  }

  /** ...and the dial (finish, print, hands, lume) of another. */
  setDial(ref: Reference): void {
    this.dial.setSpec(dialSpecFor(ref));
  }

  /** A strap from the product page's choice (face, edge, stitching colours). */
  setStrap(colours: { s1: string; s2: string; st: string }): void {
    this.strap.setSkin(colours as Reference['skin']);
  }

  set strapVisible(on: boolean) {
    this.strap.group.visible = on;
  }

  /**
   * Night: the hands and indices give off their lume (the stand adds
   * a bloom pass on top). The stage dims its lights around this.
   */
  setNight(on: boolean): void {
    if (on === this.night) return;
    this.night = on;
    if (on) {
      // The afterglow starts from however much charge the light gave it.
      this.start = LUME.floor + (1 - LUME.floor) * (1 - Math.exp(-this.lightFor / LUME.chargeTime));
      this.darkFor = 0;
      this.charge = this.start;
    } else {
      this.lightFor = 0;
    }
    this.dial.setLume(on ? this.charge : 0);
  }

  /**
   * Advance the clock and the movement. Returns the frames per second the
   * watch needs on its own (8 for the beating seconds, more while setting).
   */
  update(dt: number, time: number, turnSpeed: number, reducedMotion: boolean): number {
    if (reducedMotion) {
      this.clock.settleNow();
      this.clock.beats = 1;
    } else {
      this.clock.beats = BEATS_PER_SECOND;
    }
    const t = this.clock.read(dt);
    this.dial.setTime(t.hours, t.minutes, t.seconds);
    this.movement.update(dt, time, turnSpeed, reducedMotion);
    if (this.night) {
      // Afterglow of strontium aluminate: not a single exponential but a
      // hyperbolic (power-law) tail, from traps of many depths emptying at
      // once: a bright first minute, then a long readable plateau. Hours are
      // compressed into a visit, so the curve is visible.
      this.darkFor += dt;
      const level = LUME.floor + (this.start - LUME.floor) / Math.pow(1 + this.darkFor / LUME.tau, LUME.n);
      if (Math.abs(level - this.charge) > 0.005) {
        this.charge = level;
        this.dial.setLume(level);
      }
    }
    else this.lightFor += dt;
    return this.clock.framesNeeded;
  }

  dispose(): void {
    this.group.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); });
    this.finishes.dispose();
    this.dial.dispose();
    this.strap.dispose();
    this.movement.dispose();
    this.crystals.dispose();
  }
}
