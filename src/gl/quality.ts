/**
 * The quality governor: decides, frame by frame, how many pixels the watch is
 * worth on this device right now.
 *
 * It starts from the GPU tier, then listens to four signals:
 *  1. Frame time, against this screen's own refresh rate (60, 90, 120 Hz…),
 *     measured from the 90th percentile of a rolling window, so one slow frame
 *     does not trigger a drop and a jittery device does not oscillate.
 *  2. CPU pressure (Compute Pressure API, Chromium): when the system reports
 *     "serious" or "critical" (heat, other apps), resolution steps down before
 *     the frame rate does.
 *  3. Save-Data: the visitor asked for a lighter web; start lower.
 *
 * The result is a resolution scale from 0.7 to 1 of the tier's DPR cap, and
 * it applies to frames in motion only: the engine draws every frame that
 * stays on screen (at rest, between seconds-hand beats, after a gesture) at
 * the full DPR (see Engine.tick). So a slow moment can soften a turn of the
 * watch, never the watch you are looking at.
 *
 * Nothing is remembered between pages any more: a scale learned in one bad
 * moment (a busy tab, a scroll storm) used to follow the visitor around and
 * only climb back after long calm runs, which an idle stand rarely has.
 */

import type { GpuTier } from './gpu-tier';

export type Pressure = 'nominal' | 'fair' | 'serious' | 'critical';

export interface QualityState {
  /** 0.5–1, multiplied into the tier's DPR cap */
  scale: number;
  /** detected refresh interval in ms (16.7 at 60 Hz, 8.3 at 120 Hz) */
  budget: number;
  /** 90th-percentile frame time over the window, ms */
  p90: number;
  pressure: Pressure;
  saveData: boolean;
}

const WINDOW = 48;
const MIN = 0.7; // even in motion, never softer than this
const MAX = 1;

interface PressureRecordLike { state: Pressure }
type PressureObserverCtor = new (cb: (records: PressureRecordLike[]) => void) => {
  observe(source: 'cpu', options?: { sampleInterval?: number }): Promise<void>;
  disconnect(): void;
};

export class QualityGovernor {
  readonly state: QualityState;
  private samples: number[] = [];
  private intervals: number[] = [];
  /** Ignore the first frames: shader compilation and texture upload hitch them. */
  private cooldown = 45;
  private calm = 0;
  private quietUntil = 0;
  private pressureObserver: { disconnect(): void } | null = null;
  private readonly tier: GpuTier;
  /** called when the scale changes, so the engine can redraw at the new size */
  onChange: (() => void) | null = null;

  constructor(tier: GpuTier) {
    this.tier = tier;
    const saveData = !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
      || matchMedia('(prefers-reduced-data: reduce)').matches;
    this.state = {
      scale: saveData ? 0.75 : MAX,
      budget: 16.7,
      p90: 16.7,
      pressure: 'nominal',
      saveData,
    };
    void this.watchPressure();
  }

  private async watchPressure(): Promise<void> {
    const Ctor = (globalThis as { PressureObserver?: PressureObserverCtor }).PressureObserver;
    if (!Ctor) return;
    try {
      const observer = new Ctor((records) => {
        const last = records[records.length - 1];
        if (!last || last.state === this.state.pressure) return;
        this.state.pressure = last.state;
        if (last.state === 'serious' || last.state === 'critical') {
          this.set(this.state.scale - (last.state === 'critical' ? 0.25 : 0.15));
          this.cooldown = 120;
        }
      });
      await observer.observe('cpu', { sampleInterval: 2000 });
      this.pressureObserver = observer;
    } catch {
      /* not allowed in this context (e.g. cross-origin frame): fine */
    }
  }

  /**
   * Feed one frame. `interval` is the time since the previous frame (what the
   * screen gave us), `work` is how long our own update + render call took.
   * Only consecutive frames count: the first frame after an idle pause is skipped.
   */
  sample(interval: number, work: number): void {
    if (interval <= 0 || interval > 100) return;
    if (performance.now() < this.quietUntil) return;

    // Learn the refresh rate, but only from frames where our own work was
    // light: then the interval is the screen's pace (60/120 Hz, or 30 Hz in
    // iOS Low Power Mode), not our slowness. A slow device must not be
    // mistaken for a 30 Hz screen, or it would never be helped.
    if (work < interval * 0.5) this.intervals.push(interval);
    if (this.intervals.length > 30) this.intervals.shift();
    if (this.intervals.length >= 10) {
      const sorted = [...this.intervals].sort((a, b) => a - b);
      const fastest = sorted[Math.floor(sorted.length * 0.2)];
      // Snap to common refresh rates so the budget is stable.
      const rates = [240, 165, 144, 120, 90, 75, 60, 50, 30];
      const hz = rates.find((r) => 1000 / r >= fastest * 0.9) ?? 60;
      this.state.budget = 1000 / hz;
    }

    // Judge by the slower of the two: a frame is slow if the screen waited, or if our work was heavy.
    this.samples.push(Math.max(interval, work));
    if (this.samples.length > WINDOW) this.samples.shift();
    if (this.samples.length < 12) return;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const p90 = sorted[Math.floor(sorted.length * 0.9)];
    this.state.p90 = p90;

    if (--this.cooldown > 0) return;
    const budget = this.state.budget;
    const constrained = this.state.pressure === 'serious' || this.state.pressure === 'critical';
    if (p90 > budget * 1.45) {
      // Missing frames: step down hard, then wait for the change to show.
      this.set(this.state.scale - 0.1);
      this.cooldown = 24;
      this.calm = 0;
    } else if (p90 < budget * 1.12 && !constrained && this.state.scale < MAX) {
      // Comfortably on time for ~2 seconds: try a little sharper.
      if (++this.calm > 120) {
        this.set(this.state.scale + 0.05);
        this.cooldown = 60;
        this.calm = 0;
      }
    } else {
      this.calm = 0;
    }
  }

  /** Forget the frame history (after an idle pause, a resize or a tab switch). */
  reset(): void {
    this.samples = [];
    this.calm = 0;
    this.cooldown = 8;
  }

  /** Ignore frame timings for a while (the page is busy with its own work). */
  quiet(ms: number): void {
    this.quietUntil = Math.max(this.quietUntil, performance.now() + ms);
    this.samples = [];
    this.calm = 0;
  }

  /** Device pixel ratio for a frame in motion. */
  dpr(): number {
    return Math.max(0.75, this.fullDpr() * this.state.scale);
  }

  /** Device pixel ratio for a frame at rest: everything this tier allows. */
  fullDpr(): number {
    return Math.min(window.devicePixelRatio || 1, this.tier.maxDpr);
  }

  private set(scale: number): void {
    const next = Math.round(Math.min(MAX, Math.max(MIN, scale)) * 100) / 100;
    if (next === this.state.scale) return;
    this.state.scale = next;
    this.onChange?.();
  }

  dispose(): void {
    this.pressureObserver?.disconnect();
    this.pressureObserver = null;
  }
}
