/**
 * Starts the 3D stand. Loaded on demand (dynamic import) when the stand comes
 * near the viewport, so three.js never delays the first paint: until then,
 * and on devices without 3D, the drawn CSS watch is what people see.
 *
 * The legacy page script talks to the stand through one small bridge on
 * window, read on every frame of its own loop.
 */

import { Engine } from './engine';
import { StandStage, type StandInput } from './stand';
import { ExplodedStage } from './exploded';
import { trigger } from '../runtime/scroll';

export interface StandBridge {
  /** true once the first 3D frame is on screen in the stand */
  active: boolean;
  input(state: StandInput & { chapter?: number }): void;
}

declare global {
  interface Window { __aurelStandGL?: StandBridge }
}

export async function bootStand(): Promise<void> {
  const viewer = document.getElementById('aw-viewer');
  if (!viewer || window.__aurelStandGL) return;
  // The canvas belongs to this script, not to the page template: it travels
  // between the stand and the exploded view, and the template's
  // re-renders leave it alone (data-dc-foreign).
  const canvas = document.createElement('canvas');
  canvas.id = 'aw-gl';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('data-dc-foreign', '');
  viewer.insertBefore(canvas, viewer.firstChild);

  const engine = new Engine(canvas);
  const stage = new StandStage();
  stage.onChange = engine.invalidate;
  // The silk is laid out over the whole lit box around the canvas.
  const box = document.getElementById('viewer') ?? viewer;
  const size = () => {
    stage.cssWidth = Math.max(1, viewer.clientWidth);
    stage.cssHeight = Math.max(1, viewer.clientHeight);
    const a = viewer.getBoundingClientRect(), b = box.getBoundingClientRect();
    stage.setSilkFrame({
      canvasW: stage.cssWidth, canvasH: stage.cssHeight,
      boxW: Math.max(1, box.clientWidth), boxH: Math.max(1, box.clientHeight),
      left: Math.round(a.left - b.left - box.clientLeft), top: Math.round(a.top - b.top - box.clientTop),
    });
  };
  size();
  // Scroll lean: the stand's pass through the viewport, on the site's one
  // scroll timeline (same frame as the smoothed scroll).
  // Touch screens: the lean is set once, where the page opened, and then left
  // alone. A camera that moves with the scroll has to be redrawn on every
  // frame of the scroll, or else catch up after it, and on a phone either one
  // is felt; held still, the watch travels with the page like a photograph.
  const touch = matchMedia('(pointer: coarse)').matches;
  let leanSet = false;
  trigger({
    el: box,
    onUpdate: (p) => {
      if (touch && leanSet) return;
      leanSet = true;
      stage.setScroll(p);
    },
  });
  const ro = new ResizeObserver(size);
  ro.observe(viewer);
  if (box !== viewer) ro.observe(box);
  engine.setStage(stage);
  if (!(await engine.init())) { document.documentElement.classList.add('gl-noposter'); return; } // stays on the CSS watch

  // ---- Act III: the exploded view takes the same canvas.
  const stBox = document.getElementById('st-box');
  const exploded = stBox ? new ExplodedStage() : null;
  let host: 'stand' | 'inside' = 'stand';

  const bridge: StandBridge = {
    active: false,
    input(state) {
      const a = stage.setInput(state);
      const b = exploded?.setInput({ sel: state.sel, chapter: state.chapter ?? -1, night: state.night }) ?? false;
      if ((host === 'stand' && a) || (host === 'inside' && b)) engine.invalidate();
    },
  };
  window.__aurelStandGL = bridge;

  const root = document.documentElement;
  // A class goes on only once the canvas has drawn a real frame in its new
  // place, so neither section ever shows an empty box.
  const showWhenDrawn = (cls: string, want: () => boolean) => {
    const from = engine.stats.frames;
    const tick = () => {
      if (!want()) return;
      if (engine.stats.frames > from + 1) root.classList.add(cls);
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  showWhenDrawn('gl-stand', () => host === 'stand');
  const standOn = () => { bridge.active = true; };
  standOn();

  if (exploded && stBox) {
    const overlay = document.createElement('div');
    overlay.className = 'ex-overlay';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.setAttribute('data-dc-foreign', '');
    stBox.append(overlay);
    exploded.setLabelHost(overlay);
    exploded.onChange = engine.invalidate;
    const sizeEx = () => { exploded.cssWidth = Math.max(1, stBox.clientWidth); exploded.cssHeight = Math.max(1, stBox.clientHeight); };
    sizeEx();
    new ResizeObserver(sizeEx).observe(stBox);

    // The canvas lives where it is seen: in the stand while any of the stand
    // is on screen, in the exploded view once the stand is gone and the
    // exploded view is near. Moving a canvas keeps its GPU context.
    let standSeen = true, insideSeen = false;
    const moveTo = (want: 'stand' | 'inside') => {
      if (want === host) return;
      host = want;
      if (want === 'inside') {
        root.classList.remove('gl-stand');
        bridge.active = false;
        stBox.insertBefore(canvas, overlay);
        engine.setStage(exploded, true);
        showWhenDrawn('gl-inside', () => host === 'inside');
      } else {
        root.classList.remove('gl-inside');
        viewer.insertBefore(canvas, viewer.firstChild);
        engine.setStage(stage, true);
        showWhenDrawn('gl-stand', () => host === 'stand');
        bridge.active = true;
      }
    };
    const decide = () => { moveTo(!standSeen && insideSeen ? 'inside' : 'stand'); };
    // On touch screens the canvas goes to whichever of the two sections shows
    // more of itself once the scroll rests. In the text between them, where
    // neither is on screen, it stays where it is: a short pause there no
    // longer pays for a move, a new scene and a full-quality frame (and the
    // move back) while neither 3D view can even be seen.
    const onScreen = (el: Element) => {
      const r = el.getBoundingClientRect();
      return Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
    };
    const decideTouch = () => {
      const s = onScreen(viewer), i = onScreen(stBox);
      if (s === 0 && i === 0) return;
      moveTo(i > s ? 'inside' : 'stand');
    };
    // Compile the exploded view in idle time while the stand is on show, so the
    // hand-over to act III never stalls on shaders.
    const idle = (cb: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(cb, { timeout: 4000 }) : setTimeout(cb, 1500));
    setTimeout(() => idle(() => engine.prewarm(exploded)), 2500);
    // On touch screens, moving the canvas (a resize and a new scene) waits
    // until the scroll has come to rest, so a fast swipe never pays for it
    // mid-motion; the poster covers the section until then.
    const touchScreen = matchMedia('(pointer: coarse)').matches;
    let scrolledAt = 0, waiting = 0;
    const settle = () => {
      if (!touchScreen) { decide(); return; }
      clearTimeout(waiting);
      const quiet = performance.now() - scrolledAt;
      if (quiet >= 180) { decideTouch(); return; }
      waiting = window.setTimeout(settle, 180 - quiet + 20);
    };
    if (touchScreen) {
      addEventListener('scroll', () => { scrolledAt = performance.now(); }, { passive: true });
      addEventListener('scrollend', settle, { passive: true });
    }
    if (touchScreen) {
      // Called back as each section comes on screen, leaves it, or changes
      // share of it, so the choice above is made even where scrollend is missing.
      const steps = { threshold: [0, 0.25, 0.5, 0.75, 1] };
      new IntersectionObserver(settle, steps).observe(viewer);
      new IntersectionObserver(settle, steps).observe(stBox);
    } else {
      new IntersectionObserver(([e]) => { standSeen = e.isIntersecting; settle(); }).observe(viewer);
      new IntersectionObserver(([e]) => { insideSeen = e.isIntersecting; settle(); }, { rootMargin: '300px 0px' }).observe(stBox);
    }
  }
  Object.assign(window, { __aurelStandEngine: engine, __aurelExploded: exploded });
}
