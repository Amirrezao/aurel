/**
 * Scroll: one smooth, native scroll for the whole site, and one
 * timeline that everything scroll-linked reads from.
 *
 * The plan was Lenis + GSAP ScrollTrigger. Neither can be installed in this
 * build environment (no package network), so this module implements the
 * same two ideas in about 300 lines, on the same principles:
 *
 * Smoother (Lenis' model)
 *  - The page keeps its NATIVE scroll: real scrollbar, position: sticky,
 *    IntersectionObserver, find-in-page, keyboard, focus scrolling, scroll
 *    restoration and assistive tech all work untouched. Only wheel input is
 *    eased: the wheel moves a target and the window is scrolled towards it.
 *  - Touch stays fully native (iOS/Android momentum is better than any copy).
 *  - Damping is frame-rate independent: k = 1 − (1 − lerp)^(dt·60), so a
 *    120 Hz screen feels exactly like a 60 Hz one, only smoother.
 *  - Nested scrollers win: a wheel over an element that can still scroll in
 *    that direction (or marked data-scroll-prevent) is left alone; so is
 *    ctrl+wheel (zoom), sideways scrolling, and any page with scrolling locked.
 *  - Anything else that moves the page (keys, scrollbar drag, find, focus,
 *    an anchor jump) cancels the ease at once and the target follows it.
 *  - Reduced motion: no smoothing at all, and scrollTo jumps.
 *
 * Triggers (ScrollTrigger's model)
 *  - trigger({ el, start, end, onUpdate, onToggle }) gives a 0..1 progress of
 *    an element through the viewport, with "top bottom"-style edges.
 *  - Layout is measured once and again only on resize, font load or element
 *    resize (ResizeObserver), never during scroll, so scrolling never forces
 *    a layout. All triggers update together in one rAF per scroll frame,
 *    driven by the smoother's own frame while it eases, so a WebGL scene and
 *    the scroll can never drift apart by a frame.
 *  - Purely visual scroll effects should prefer CSS scroll-driven animations
 *    (animation-timeline), Baseline across engines since Firefox 159, which
 *    run off the main thread. Triggers are for what CSS cannot reach: the 3D
 *    stand, audio, state.
 */

type Edge = 'top' | 'center' | 'bottom' | number;
export interface TriggerOptions {
  el: Element;
  /** [element edge, viewport edge] where progress is 0. Default: top of el at bottom of viewport. */
  start?: [Edge, Edge];
  /** [element edge, viewport edge] where progress is 1. Default: bottom of el at top of viewport. */
  end?: [Edge, Edge];
  onUpdate?: (progress: number, velocity: number) => void;
  /** entered (true) or left (false) the start..end range */
  onToggle?: (active: boolean) => void;
}
export interface Trigger {
  readonly progress: number;
  readonly active: boolean;
  refresh(): void;
  kill(): void;
}
export interface ScrollState {
  y: number;
  /** px per second, signed */
  velocity: number;
  /** 0..1 over the whole page */
  progress: number;
}

const LERP = 0.1;          // Lenis' default intensity, per 60 Hz frame
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

let target = 0;            // where the wheel wants to be
let current = 0;           // where we last put the window
let easing = false;        // smoothing towards target
let raf = 0;
let lastT = 0;
let velocity = 0;
let lastY = 0;
let lastYAt = 0;
let tween: { from: number; to: number; t0: number; dur: number; done?: () => void } | null = null;
let started = false;

const listeners = new Set<(s: ScrollState) => void>();
const triggers = new Set<TriggerImpl>();
let pending = 0;

const maxY = () => Math.max(0, document.documentElement.scrollHeight - innerHeight);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function locked(): boolean {
  const cs = getComputedStyle(document.documentElement);
  return cs.overflowY === 'hidden' || cs.overflow === 'hidden' || getComputedStyle(document.body).overflowY === 'hidden';
}

/** Can this element (or an ancestor below <body>) still scroll by dy itself? */
function nestedTakes(start: EventTarget | null, dy: number): boolean {
  for (let el = start as Element | null; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    if (el.hasAttribute?.('data-scroll-prevent')) return true;
    if (el.scrollHeight <= el.clientHeight + 1) continue;
    const oy = getComputedStyle(el).overflowY;
    if (oy !== 'auto' && oy !== 'scroll' && oy !== 'overlay') continue;
    if (dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0) return true;
  }
  return false;
}

function setWindow(y: number): void {
  current = y;
  window.scrollTo(0, y);
}

function frame(now: number): void {
  raf = 0;
  const dt = lastT ? Math.min(0.1, (now - lastT) / 1000) : 1 / 60;
  lastT = now;
  if (tween) {
    const p = clamp((now - tween.t0) / tween.dur, 0, 1);
    const e = p === 1 ? 1 : 1 - Math.pow(2, -10 * p); // expo out, like Lenis' default
    const y = tween.from + (tween.to - tween.from) * e;
    target = y;
    setWindow(y);
    if (p === 1) { const done = tween.done; tween = null; easing = false; done?.(); }
  } else if (easing) {
    const k = 1 - Math.pow(1 - LERP, dt * 60);
    let y = current + (target - current) * k;
    if (Math.abs(target - y) < 0.5) { y = target; easing = false; }
    setWindow(y);
  }
  update(now);
  if (easing || tween) raf = requestAnimationFrame(frame);
  else lastT = 0;
}

function kick(): void {
  if (!raf) raf = requestAnimationFrame(frame);
}

function onWheel(e: WheelEvent): void {
  if (e.defaultPrevented || e.ctrlKey || reduce.matches) return;
  const dy0 = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1);
  if (Math.abs(e.deltaX) > Math.abs(dy0) || !dy0) return;
  if (maxY() <= 4 || locked() || nestedTakes(e.target, dy0)) return;
  if (!easing && !tween) { current = scrollY; target = current; }
  tween = null;
  target = clamp(target + dy0, 0, maxY());
  e.preventDefault();
  easing = true;
  kick();
}

/** A scroll we did not cause (keys, scrollbar, find, focus): follow it. */
function onScroll(): void {
  const y = scrollY;
  if ((easing || tween) && Math.abs(y - current) > 2) {
    easing = false;
    tween = null;
  }
  if (!easing && !tween) { current = y; target = y; }
  if (!pending && !raf) pending = requestAnimationFrame((t) => { pending = 0; update(t); });
}

function update(now: number): void {
  const y = scrollY;
  const dt = (now - lastYAt) / 1000;
  if (dt > 0) velocity = velocity * 0.6 + ((y - lastY) / dt) * 0.4;
  if (dt > 0.2) velocity = 0;
  lastY = y;
  lastYAt = now;
  const m = maxY();
  const state: ScrollState = { y, velocity, progress: m ? y / m : 0 };
  for (const t of triggers) t.update(y, velocity);
  for (const l of listeners) l(state);
}

// ------------------------------------------------------------- triggers

function edge(e: Edge, size: number): number {
  if (typeof e === 'number') return e <= 1 && e >= 0 ? e * size : e;
  return e === 'top' ? 0 : e === 'center' ? size / 2 : size;
}

class TriggerImpl implements Trigger {
  progress = 0;
  active = false;
  private a = 0;  // scrollY where progress is 0
  private b = 1;  // scrollY where progress is 1
  private readonly o: TriggerOptions;
  private readonly ro: ResizeObserver | null;

  constructor(o: TriggerOptions) {
    this.o = o;
    this.ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.refresh()) : null;
    this.ro?.observe(o.el);
    this.refresh();
  }

  refresh(): void {
    const r = this.o.el.getBoundingClientRect();
    const top = r.top + scrollY;
    const vh = innerHeight;
    const [se, sv] = this.o.start ?? ['top', 'bottom'];
    const [ee, ev] = this.o.end ?? ['bottom', 'top'];
    this.a = top + edge(se, r.height) - edge(sv, vh);
    this.b = top + edge(ee, r.height) - edge(ev, vh);
    if (this.b <= this.a) this.b = this.a + 1;
    this.update(scrollY, 0, true);
  }

  update(y: number, v: number, force = false): void {
    const p = clamp((y - this.a) / (this.b - this.a), 0, 1);
    const on = y >= this.a && y <= this.b;
    if (on !== this.active) { this.active = on; this.o.onToggle?.(on); }
    if (p !== this.progress || force) { this.progress = p; this.o.onUpdate?.(p, v); }
  }

  kill(): void {
    this.ro?.disconnect();
    triggers.delete(this);
  }
}

export function trigger(o: TriggerOptions): Trigger {
  start();
  const t = new TriggerImpl(o);
  triggers.add(t);
  return t;
}

export function refreshTriggers(): void {
  for (const t of triggers) t.refresh();
}

// ------------------------------------------------------------- public API

/** Listen to every scroll frame (smoothed or native). Returns an unsubscribe. */
export function onScrollFrame(fn: (s: ScrollState) => void): () => void {
  start();
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Glide to a position or element (expo-out, ~1 s, shorter for short hops).
 * Instant with reduced motion. Keyboard focus is the caller's business.
 */
export function scrollToY(to: number | Element, opts: { offset?: number; done?: () => void } = {}): void {
  start();
  let y = typeof to === 'number' ? to : (to.getBoundingClientRect().top + scrollY - scrollMarginTop(to));
  y = clamp(y + (opts.offset ?? 0), 0, maxY());
  if (reduce.matches) { setWindow(y); target = y; opts.done?.(); return; }
  const from = scrollY;
  const dist = Math.abs(y - from);
  if (dist < 1) { opts.done?.(); return; }
  current = from;
  tween = { from, to: y, t0: performance.now(), dur: clamp(400 + dist * 0.25, 500, 1300), done: opts.done };
  easing = false;
  kick();
}

function scrollMarginTop(el: Element): number {
  return parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
}

/** Same-page anchor links glide, then hand focus to the target (a11y). */
function onClick(e: MouseEvent): void {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href^="#"]');
  // Skip links jump: a glide would only delay someone who asked to skip.
  if (!a || a.hasAttribute('data-scroll-native') || a.classList.contains('aurel-skip')) return;
  const id = decodeURIComponent(a.getAttribute('href')!.slice(1));
  const el = id ? document.getElementById(id) : null;
  if (!el && id !== 'top') return;
  e.preventDefault();
  const dest: number | Element = el ?? 0;
  scrollToY(dest, {
    done: () => {
      if (!el) return;
      if (!el.matches('a, button, input, select, textarea, [tabindex]')) el.setAttribute('tabindex', '-1');
      (el as HTMLElement).focus({ preventScroll: true });
    },
  });
  if (location.hash !== '#' + id) {
    const oldURL = location.href;
    history.pushState(null, '', '#' + id);
    // pushState is silent; pages that follow the hash still hear about it.
    dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: location.href }));
  }
}

export function start(): void {
  if (started) return;
  started = true;
  current = target = lastY = scrollY;
  lastYAt = performance.now();
  addEventListener('wheel', onWheel, { passive: false });
  addEventListener('scroll', onScroll, { passive: true });
  document.addEventListener('click', onClick);
  const re = () => { target = clamp(target, 0, maxY()); refreshTriggers(); };
  addEventListener('resize', re, { passive: true });
  addEventListener('load', re);
  document.fonts?.ready.then(re, () => {});
  // The page grows (lazy sections, fonts): re-measure.
  if (typeof ResizeObserver === 'function') new ResizeObserver(re).observe(document.body);
  reduce.addEventListener('change', () => { easing = false; tween = null; });
}

/** Debug view for tests. */
export const scrollStats = () => ({ easing, tween: !!tween, target, current, triggers: triggers.size });
