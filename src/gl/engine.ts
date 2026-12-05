/**
 * The Aurel render engine, on three.js r187.
 *
 * three's WebGPURenderer is used for every device. The same scene and the same
 * TSL materials run on its WebGPU backend or its WebGL2 backend. WebGPU is the
 * default where the browser has it (confirmed on a real device on 3 Dec 2026;
 * headless test browsers cannot show WebGPU canvases, so automated checks use
 * ?gl=webgl2). three falls back to WebGL2 by itself where WebGPU is missing.
 * Entry-level devices always get WebGL2, the safer path on old mobile drivers.
 *
 * Rules, for a site that may be opened by millions of phones:
 *  - render on demand: no frame unless something changed or an animation asks,
 *    and slow animations (a seconds hand) ask for only the frames they need;
 *  - draw nothing while the canvas is off-screen, the tab is hidden, the page
 *    is being prerendered, frozen or kept in the back/forward cache;
 *  - let the quality governor set the resolution from real frame times,
 *    CPU pressure and Save-Data (quality.ts);
 *  - survive a lost GPU (driver reset, backgrounded phone) by rebuilding.
 *
 * Scenes plug in through `Stage`, so pages never touch the renderer directly.
 */

import { NeutralToneMapping, SRGBColorSpace, WebGPURenderer, type PerspectiveCamera, type Scene } from 'three/webgpu';
import { detectTier, refineTier, type GpuTier } from './gpu-tier';
import { calm } from '../runtime/data-saver';
import { QualityGovernor, type QualityState } from './quality';

export interface FrameInfo {
  width: number;
  height: number;
  /** seconds since the previous drawn frame (capped at 0.1) */
  dt: number;
  /** seconds since the engine started */
  time: number;
  /** the visitor asked for less motion: no idle spinning, no flourishes */
  reducedMotion: boolean;
}

/**
 * What a stage wants after a frame:
 *  false  nothing is moving: stop drawing until invalidate()
 *  true   full frame rate (dragging, camera moves)
 *  n > 0  n frames per second, aligned to the wall clock: frame k is drawn on
 *         the first display refresh after k/n seconds past a whole second,
 *         so an 8-beat seconds hand is drawn exactly once per beat
 */
export type FrameRequest = boolean | number;

export interface Stage {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  /** create GPU-side resources (environment maps); called again after a rebuild */
  setup(renderer: WebGPURenderer, tier: GpuTier): void;
  /** advance the scene and say what comes next */
  update(frame: FrameInfo): FrameRequest;
  /** optional off-screen passes (contact shadow) right before the frame is drawn */
  beforeRender?(renderer: WebGPURenderer): void;
  /** optional own drawing (post-processing); return true if the frame was drawn */
  draw?(renderer: WebGPURenderer): boolean;
  dispose(): void;
}

export type Backend = 'webgpu' | 'webgl2' | 'none';
export type BackendChoice = 'auto' | 'webgpu' | 'webgl2';
export type PauseReason = 'offscreen' | 'hidden' | 'prerender' | 'frozen' | null;

/** WebGPU first (confirmed on a real device); set false to make WebGL2 the default again. */
const WEBGPU_BY_DEFAULT = true;

export interface EngineStats {
  backend: Backend;
  frames: number;
  /** frames actually drawn in the last second */
  fps: number;
  dpr: number;
  running: boolean;
  paused: PauseReason;
  deviceLosses: number;
  tier: GpuTier;
  quality: QualityState;
}

/** Which beat of the wall-clock grid a performance.now() timestamp falls in. */
const slot = (t: number, interval: number) => Math.floor((performance.timeOrigin + t) / interval);

export class Engine {
  readonly canvas: HTMLCanvasElement;
  tier: GpuTier;
  readonly stats: EngineStats;
  private readonly governor: QualityGovernor;
  private readonly choice: BackendChoice;
  private readonly motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  private renderer: WebGPURenderer | null = null;
  private stage: Stage | null = null;
  private ready = false;
  private raf = 0;
  private lastTick = 0;
  private lastDraw = 0;
  private minInterval = 0;
  private consecutive = false;
  /** one more frame at full resolution once motion stops */
  private refine = false;
  private readonly start = performance.now();
  private dirty = true;
  private onScreen = false;
  private frozen = false;
  private cssW = 1;
  private cssH = 1;
  private drawnThisSecond = 0;
  private secondStart = performance.now();
  /** when the page last scrolled: frames drawn during a scroll are lighter */
  private scrollAt = -1e9;
  private observers: (ResizeObserver | IntersectionObserver)[] = [];
  private readonly cleanups: (() => void)[] = [];

  constructor(canvas: HTMLCanvasElement, choice: BackendChoice = 'auto') {
    this.canvas = canvas;
    this.choice = choice;
    this.tier = detectTier();
    this.governor = new QualityGovernor(this.tier);
    this.governor.onChange = this.invalidate;
    // While the page itself scrolls, the browser's own work stretches our
    // frame intervals; that is not the watch being slow, so it is not counted.
    this.listen(window, 'scroll', () => { this.governor.quiet(250); this.scrollAt = performance.now(); }, { passive: true });
    this.stats = {
      backend: 'none', frames: 0, fps: 0, dpr: 0, running: false, paused: null,
      deviceLosses: 0, tier: this.tier, quality: this.governor.state,
    };

    const ro = new ResizeObserver(([entry]) => {
      const box = entry.contentBoxSize?.[0];
      this.cssW = Math.max(1, box ? box.inlineSize : entry.contentRect.width);
      this.cssH = Math.max(1, box ? box.blockSize : entry.contentRect.height);
      this.governor.reset();
      this.invalidate();
    });
    ro.observe(canvas);
    // Start drawing a little before the watch scrolls into view, so it is never caught blank.
    const io = new IntersectionObserver(([entry]) => {
      this.onScreen = entry.isIntersecting;
      if (this.onScreen) this.invalidate();
    }, { rootMargin: '200px 0px' });
    io.observe(canvas);
    this.observers.push(ro, io);

    this.listen(document, 'visibilitychange', this.wake);
    // Back/forward cache and frozen background tabs keep the page alive: stay silent there.
    this.listen(window, 'pagehide', () => { this.frozen = true; });
    this.listen(window, 'pageshow', () => { this.frozen = false; this.wake(); });
    this.listen(document, 'freeze', () => { this.frozen = true; });
    this.listen(document, 'resume', () => { this.frozen = false; this.wake(); });
    // A prerendered page (Speculation Rules) must not touch the GPU until it is shown.
    this.listen(document, 'prerenderingchange', this.wake);
    this.listen(this.motionQuery, 'change', this.invalidate);
  }

  /** Every listener the engine adds goes through here, so dispose() removes all of them. */
  private listen(target: EventTarget, type: string, fn: () => void, options?: AddEventListenerOptions): void {
    target.addEventListener(type, fn, options);
    this.cleanups.push(() => target.removeEventListener(type, fn, options));
  }

  private get prerendering(): boolean {
    return (document as Document & { prerendering?: boolean }).prerendering === true;
  }

  /** Create the renderer. Resolves false when the device cannot render 3D at all. */
  async init(): Promise<boolean> {
    if (this.tier.tier === 0) return false;
    if (this.prerendering) {
      await new Promise<void>((done) => document.addEventListener('prerenderingchange', () => done(), { once: true }));
    }
    this.tier = await refineTier(this.tier);
    this.stats.tier = this.tier;

    // Explicit choice, then ?gl=webgl2|webgpu (testing, support), then policy.
    const query = new URLSearchParams(location.search).get('gl');
    const pick = this.choice !== 'auto' ? this.choice : query === 'webgpu' || query === 'webgl2' ? query : 'auto';
    const forceWebGL = pick === 'webgl2' || (pick === 'auto' && (!WEBGPU_BY_DEFAULT || this.tier.tier === 1));
    const renderer = new WebGPURenderer({
      canvas: this.canvas,
      antialias: this.tier.msaa,
      alpha: true,
      forceWebGL,
      powerPreference: this.tier.mobile ? 'low-power' : 'high-performance',
    });
    try {
      await renderer.init();
    } catch (err) {
      console.warn('[aurel] 3D renderer unavailable', err);
      renderer.dispose();
      return false;
    }
    renderer.toneMapping = NeutralToneMapping; // Khronos PBR Neutral: true product colour
    renderer.toneMappingExposure = 1;
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    renderer.onDeviceLost = (info) => {
      console.warn('[aurel] GPU lost, rebuilding', info.message);
      this.stats.deviceLosses++;
      void this.rebuild();
    };
    this.renderer = renderer;
    this.stats.backend = renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2';
    this.ready = true;
    if (this.stage) this.prepare(this.stage);
    this.invalidate();
    return true;
  }

  /** Stages already set up on the current renderer (a GPU loss makes a new one). */
  private prepared = new WeakMap<Stage, WebGPURenderer>();

  /** Stages whose shaders/pipelines are compiled on the current renderer. */
  private warm = new WeakMap<Stage, WebGPURenderer>();

  private prepare(stage: Stage): void {
    const renderer = this.renderer;
    if (!renderer || this.prepared.get(stage) === renderer) return;
    this.prepared.set(stage, renderer);
    // Building the watch and compiling its shaders each take the main thread
    // for a moment: do each between gestures (see calm()), never during one.
    void calm().then(() => {
      if (this.renderer !== renderer) return;
      stage.setup(renderer, this.tier);
      return calm().then(() => this.compile(stage, renderer));
    });
  }

  private compile(stage: Stage, renderer: WebGPURenderer): void {
    if (this.renderer !== renderer) return;
    // Compile every material's program (WebGL, in parallel where the driver
    // has KHR_parallel_shader_compile) or pipeline (WebGPU,
    // createRenderPipelineAsync) before the first frame, off the critical
    // path: no stall when the watch first appears. Until then the stage is
    // simply not drawn, and the drawn CSS watch stays in its place.
    const done = () => { if (this.renderer === renderer) { this.warm.set(stage, renderer); if (stage === this.stage) this.invalidate(); } };
    try {
      renderer.compileAsync(stage.scene, stage.camera).then(done, done);
    } catch {
      done();
    }
  }

  /** Set up and compile a stage ahead of time, without showing it (idle time). */
  prewarm(stage: Stage): void {
    this.prepare(stage);
  }

  /**
   * Show a stage. By default the previous one is disposed; with keep, it is
   * only set aside (the home page passes one renderer between the stand and
   * the exploded view, so the GPU holds a single context).
   */
  setStage(stage: Stage, keep = false): void {
    if (stage === this.stage) return;
    if (!keep) this.stage?.dispose();
    this.stage = stage;
    this.prepare(stage);
    this.consecutive = false;
    this.governor.reset();
    this.invalidate();
  }

  /** Ask for one more frame. Cheap to call often. */
  invalidate = (): void => {
    this.dirty = true;
    this.minInterval = 0;
    this.schedule();
  };

  private wake = (): void => {
    this.governor.reset();
    this.consecutive = false;
    this.invalidate();
  };

  private pauseReason(): PauseReason {
    if (this.prerendering) return 'prerender';
    if (this.frozen) return 'frozen';
    if (document.visibilityState !== 'visible') return 'hidden';
    if (!this.onScreen) return 'offscreen';
    return null;
  }

  private schedule(): void {
    this.stats.paused = this.pauseReason();
    if (this.raf || !this.ready || !this.stage || this.stats.paused) {
      if (!this.raf) this.stats.running = false;
      return;
    }
    this.raf = requestAnimationFrame(this.tick);
    this.stats.running = true;
  }

  private tick = (now: number): void => {
    this.raf = 0;
    const renderer = this.renderer;
    const stage = this.stage;
    this.stats.paused = this.pauseReason();
    if (!this.ready || !renderer || !stage || this.stats.paused) {
      this.stats.running = false;
      this.consecutive = false;
      return;
    }

    // Not compiled yet: wait (prepare() asks for a frame when it is).
    if (this.warm.get(stage) !== renderer) {
      this.stats.running = false;
      this.consecutive = false;
      return;
    }

    // Phones, while the page itself scrolls: draw nothing. The browser moves
    // the canvas with the page on its own, and the GPU is left entirely to
    // the scroll; the watch catches up (eased) the moment the scroll rests.
    if (this.tier.mobile && now - this.scrollAt < 160) {
      this.next();
      this.consecutive = false;
      return;
    }

    // Slow animations: wait, without drawing, until the next beat of the wall-clock grid.
    if (!this.dirty && !this.refine && this.minInterval && slot(now, this.minInterval) === slot(this.lastDraw, this.minInterval)) {
      this.next();
      this.consecutive = false;
      return;
    }

    const interval = now - this.lastTick;
    const dt = Math.min(0.1, Math.max(0, (now - (this.lastDraw || now)) / 1000));
    this.lastTick = now;
    this.lastDraw = now;

    // Sharp at rest, adaptive in motion. Only frames inside a run of
    // full-rate frames (dragging, turning, easing) may drop resolution; any
    // frame that ends up on screen for longer (the 8-beat seconds hand, the
    // last frame after a gesture) is drawn at the full DPR of this device.
    // Resolution is a cost paid only while the eye cannot see it.
    this.refine = false;
    const moving = this.consecutive;
    const dpr = moving ? this.governor.dpr() : this.governor.fullDpr();
    if (dpr !== this.stats.dpr) {
      renderer.setPixelRatio(dpr);
      this.stats.dpr = dpr;
    }
    renderer.setSize(this.cssW, this.cssH, false);

    this.dirty = false;
    const t0 = performance.now();
    const request = stage.update({
      width: Math.round(this.cssW * dpr),
      height: Math.round(this.cssH * dpr),
      dt,
      time: (now - this.start) / 1000,
      reducedMotion: this.motionQuery.matches,
    });
    stage.beforeRender?.(renderer);
    if (!stage.draw?.(renderer)) renderer.render(stage.scene, stage.camera);
    const work = performance.now() - t0;
    this.stats.frames++;
    this.countFps(now);

    // Only back-to-back full-rate frames say anything about speed.
    const fullRate = request === true || this.dirty;
    if (this.consecutive && fullRate) this.governor.sample(interval, work);
    this.consecutive = fullRate;

    if (this.dirty || request === true) {
      this.minInterval = 0;
      this.next();
    } else if (typeof request === 'number' && request > 0) {
      this.minInterval = 1000 / request;
      this.next();
    } else if (dpr < this.governor.fullDpr()) {
      // Motion just stopped on a reduced-resolution frame: redraw it sharp.
      this.minInterval = 0;
      this.refine = true;
      this.consecutive = false;
      this.next();
    } else {
      this.minInterval = 0;
      this.stats.running = false;
    }
  };

  /**
   * Queue the next tick. Something during this frame (a quality change, a
   * resize) may already have queued one through invalidate(); never queue a
   * second, or two loops would run side by side.
   */
  private next(): void {
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
    this.stats.running = true;
  }

  private countFps(now: number): void {
    this.drawnThisSecond++;
    if (now - this.secondStart >= 1000) {
      this.stats.fps = Math.round((this.drawnThisSecond * 1000) / (now - this.secondStart));
      this.drawnThisSecond = 0;
      this.secondStart = now;
    }
  }

  /** After a GPU loss: drop the old renderer and start a new one on the same canvas. */
  private async rebuild(): Promise<void> {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ready = false;
    this.stats.running = false;
    const old = this.renderer;
    this.renderer = null;
    try { old?.dispose(); } catch { /* already gone with the device */ }
    // A lost WebGL context comes back asynchronously; give the browser a moment.
    await new Promise((r) => setTimeout(r, 250));
    this.stats.dpr = 0;
    await this.init();
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ready = false;
    this.observers.forEach((o) => o.disconnect());
    this.cleanups.forEach((fn) => fn());
    this.governor.dispose();
    this.stage?.dispose();
    this.stage = null;
    this.renderer?.dispose();
    this.renderer = null;
  }
}
