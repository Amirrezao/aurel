/** Engine test bench (noindex): the renderer on its own. */
import '../styles/fonts.css';
import '../styles/tokens.css';
import '../styles/base.css';
import { initPhase } from '../runtime/phase';
import { Engine, type BackendChoice } from '../gl/engine';
import { LabStage } from '../gl/lab-scene';
import { REFERENCES, referenceBySlug, type Slug } from '../data/references';

initPhase();

const canvas = document.querySelector<HTMLCanvasElement>('#stage');
const readout = document.querySelector<HTMLElement>('#readout');
const fallback = document.querySelector<HTMLElement>('#fallback');

async function start(canvas: HTMLCanvasElement, choice: BackendChoice): Promise<void> {
  if (!readout) return;
  const engine = new Engine(canvas, choice);
  const stage = new LabStage(REFERENCES[0]);
  stage.onChange = engine.invalidate;
  engine.setStage(stage);
  if (!(await engine.init())) {
    canvas.hidden = true;
    if (fallback) fallback.hidden = false;
    return;
  }

  document.querySelectorAll<HTMLButtonElement>('[data-ref]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ref = referenceBySlug(btn.dataset.ref as Slug);
      if (!ref) return;
      stage.setReference(ref);
      engine.invalidate();
      document.querySelectorAll('[data-ref]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    });
  });

  let dragging = false, lx = 0, ly = 0;
  canvas.addEventListener('pointerdown', (e) => {
    dragging = true; lx = e.clientX; ly = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    stage.nudge((e.clientX - lx) * 0.008, (e.clientY - ly) * 0.006);
    lx = e.clientX; ly = e.clientY;
    engine.invalidate();
  });
  const end = () => { dragging = false; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  const show = () => {
    const s = engine.stats;
    const q = s.quality;
    const state = s.paused ? `paused (${s.paused})` : s.running ? `${s.fps} fps` : 'resting, 0 fps';
    readout.textContent = `three.js r187 · ${s.backend} · tier ${s.tier.tier} (${s.tier.reason}) · ${state} · ${Math.round(1000 / q.budget)} Hz screen · pixels ${Math.round(q.scale * 100)}% (dpr ${s.dpr.toFixed(2)})${q.pressure !== 'nominal' ? ` · CPU ${q.pressure}` : ''}${q.saveData ? ' · Save-Data' : ''}`;
  };
  const timer = setInterval(show, 500);
  show();
  Object.assign(window, { __aurelEngine: engine, __aurelStage: stage });

  // Backend switch (lab only). A canvas keeps the first kind of context it
  // was given, so switching swaps in a fresh canvas and a fresh engine.
  const toggle = document.querySelector<HTMLButtonElement>('#backend');
  if (toggle) {
    toggle.textContent = engine.stats.backend === 'webgpu' ? 'Switch to WebGL2' : 'Try WebGPU';
    toggle.onclick = () => {
      const next: BackendChoice = engine.stats.backend === 'webgpu' ? 'webgl2' : 'webgpu';
      clearInterval(timer);
      engine.destroy();
      const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
      canvas.replaceWith(fresh);
      void start(fresh, next);
    };
  }
}

if (canvas) void start(canvas, 'auto');
