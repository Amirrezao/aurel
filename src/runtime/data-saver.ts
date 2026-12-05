/**
 * Smart loading of the 3D engine. It is the largest download on the site, so
 * it starts only when it can pay off:
 *  - when its stage comes near the viewport (as before);
 *  - but on a data-saving connection (Save-Data, or a 2G-class link) only
 *    once the visitor reaches for the watch: a touch, a click or keyboard
 *    focus on the stage. Until then the drawn watch, which costs nothing
 *    extra, stays.
 */

interface Conn { saveData?: boolean; effectiveType?: string }

export function savingData(): boolean {
  const c = (navigator as Navigator & { connection?: Conn }).connection;
  return !!c?.saveData || c?.effectiveType === 'slow-2g' || c?.effectiveType === '2g'
    || matchMedia('(prefers-reduced-data: reduce)').matches;
}

/** Call `start` when any of `els` is near the viewport, or on first contact when saving data. */
export function loadWhenUseful(target: Element | Element[], start: () => void): void {
  const els = Array.isArray(target) ? target : [target];
  let done = false;
  const go = () => { if (!done) { done = true; start(); } };
  if (savingData()) {
    for (const el of els) for (const ev of ['pointerdown', 'focusin', 'keydown']) el.addEventListener(ev, go, { once: true, passive: true });
    return;
  }
  if (!('IntersectionObserver' in window)) { go(); return; }
  const io = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    io.disconnect();
    go();
  }, { rootMargin: '600px 0px' });
  for (const el of els) io.observe(el);
}

/* ---- Quiet moments ---------------------------------------------------------
 * The 3D engine's heavy steps (parsing three.js, building the watch, compiling
 * its shaders) each hold the main thread for a while, and while they run the
 * page cannot answer a finger. calm() resolves at a moment when the visitor is
 * not touching, scrolling or typing, while the page's own entrance (the
 * curtain, the titles) is not playing, and the browser is idle, so that work
 * lands between moments instead of in the middle of one. The poster holds the
 * stage meanwhile. After maxWait (under two seconds) it goes ahead anyway,
 * so a visitor who scrolls without pause is never kept waiting for the watch.
 */
let lastInput = -1e9;
if (typeof window !== 'undefined') {
  const mark = () => { lastInput = performance.now(); };
  for (const t of ['touchstart', 'touchmove', 'wheel', 'scroll', 'pointerdown', 'keydown']) {
    addEventListener(t, mark, { passive: true, capture: true });
  }
}

const idle = (fn: () => void) => {
  if ('requestIdleCallback' in window) requestIdleCallback(() => fn(), { timeout: 400 });
  else setTimeout(fn, 0);
};

/**
 * Is the page in the middle of its own entrance: the first-visit curtain on
 * screen, or a timed animation playing (the split titles, the curtain's
 * exit)? Those start from the main thread, so a long task now would make
 * them stutter or arrive late. Endless loops (dust, the typing dots) and
 * scroll-linked animations do not count.
 */
function entrancePlaying(): boolean {
  if (document.querySelector('[data-intro][aria-hidden="false"]')) return true;
  try {
    return document.getAnimations().some((a) => {
      if (a.playState !== 'running') return false;   // includes animations still in their delay
      if (a.timeline && !(a.timeline instanceof DocumentTimeline)) return false;
      const t = a.effect?.getComputedTiming();
      return !!t && t.iterations !== Infinity;
    });
  } catch {
    return false;
  }
}

export function calm(quietMs = 250, maxWait = 1800): Promise<void> {
  const start = performance.now();
  return new Promise((resolve) => {
    const check = () => {
      const now = performance.now();
      const since = now - lastInput;
      if (now - start > maxWait) { idle(resolve); return; }
      if (since < quietMs) { setTimeout(check, quietMs - since + 20); return; }
      if (entrancePlaying()) { setTimeout(check, 150); return; }
      idle(resolve);
    };
    check();
  });
}
