/**
 * Starts the product page's 3D watch. Loaded on demand like the
 * home stand; the drawn CSS watch shows until the first real frame, and stays
 * on devices without 3D. The page script publishes its state on
 * window.__aurelProductInput and pushes changes through the bridge.
 */

import { Engine } from './engine';
import { ProductStage, type ProductInput } from './product-stage';

declare global {
  interface Window {
    __aurelProductGL?: { input(s: ProductInput): void; turn(deg: number): void; zoom(z: number): void };
    __aurelProductInput?: ProductInput;
    /** Set by the page: hands its current zoom to the 3D watch once it is ready. */
    __aurelProductZoomed?: () => void;
  }
}

export async function bootProduct(): Promise<void> {
  const host = document.getElementById('pd-stage');
  if (!host || window.__aurelProductGL) return;
  const canvas = document.createElement('canvas');
  canvas.id = 'pd-gl';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('data-dc-foreign', '');
  host.insertBefore(canvas, host.firstChild);

  const engine = new Engine(canvas);
  const stage = new ProductStage();
  stage.onChange = engine.invalidate;
  const size = () => { stage.cssWidth = Math.max(1, host.clientWidth); stage.cssHeight = Math.max(1, host.clientHeight); };
  size();
  new ResizeObserver(size).observe(host);
  if (window.__aurelProductInput) stage.setInput(window.__aurelProductInput);
  engine.setStage(stage);
  if (!(await engine.init())) { canvas.remove(); document.documentElement.classList.add('gl-noposter'); return; }
  window.__aurelProductGL = { input: (s) => { if (stage.setInput(s)) engine.invalidate(); }, turn: (deg) => stage.nudge(deg), zoom: (z) => stage.setZoom(z) };
  window.__aurelProductZoomed?.();
  // Midnight mode or the hour turning: the lume follows without a page render.
  document.documentElement.addEventListener('aurel:phase', () => {
    const cur = window.__aurelProductInput;
    if (!cur) return;
    const night = document.documentElement.dataset.phase === 'night';
    window.__aurelProductInput = { ...cur, night };
    window.__aurelProductGL?.input(window.__aurelProductInput);
  });

  // Drag to turn the watch in your hand (horizontal only; the page scrolls vertically).
  // On release after a flick the watch keeps turning and slows down (momentum).
  let lastX: number | null = null;
  let lastT = 0, vel = 0;
  host.addEventListener('pointerdown', (e) => { if (e.isPrimary) { lastX = e.clientX; lastT = e.timeStamp; vel = 0; } });
  host.addEventListener('pointermove', (e) => {
    if (lastX === null || !e.isPrimary) return;
    // Two fingers on the stage are a pinch (pages/product.ts): no turning meanwhile.
    if (host.hasAttribute('data-pinching')) { lastX = null; vel = 0; return; }
    const deg = (e.clientX - lastX) * 0.45;
    stage.nudge(deg);
    const gap = Math.max(1, e.timeStamp - lastT);
    vel = vel * 0.6 + (deg / gap) * 1000 * 0.4;   // a short rolling average, in degrees a second
    lastX = e.clientX;
    lastT = e.timeStamp;
  });
  const up = (e: PointerEvent) => {
    if (lastX !== null && e.timeStamp - lastT < 120 && Math.abs(vel) > 40) stage.fling(vel);
    lastX = null;
    vel = 0;
  };
  host.addEventListener('pointerup', up);
  host.addEventListener('pointercancel', () => { lastX = null; vel = 0; });   // the browser took the gesture: no flick
  host.addEventListener('pointerleave', up);

  const from = engine.stats.frames;
  const show = () => {
    if (engine.stats.frames > from + 1) document.documentElement.classList.add('gl-product');
    else requestAnimationFrame(show);
  };
  requestAnimationFrame(show);
  Object.assign(window, { __aurelProductEngine: engine });
}
