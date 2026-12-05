/**
 * Midnight mode: the switch, the transition and the lamp.
 *
 *  - The switch is a plain button in the header ([data-mode-toggle]),
 *    aria-pressed while it is night. Pressing it flips between midnight and
 *    day; landing on what the clock would give anyway goes back to following
 *    the time (see setMode).
 *  - Night falls from the button: a same-document View Transition with a
 *    circular wipe out of the button's centre. No transition with reduced
 *    motion, or where the API is missing: the change is simply instant.
 *  - After dark the page is read by lamplight: a soft veil dims it, except in
 *    a pool of light that follows the pointer, the keyboard focus, or sits
 *    still on touch screens. The veil is one pre-drawn gradient moved with a
 *    transform, so following the pointer never repaints the page. Text in
 *    the dimmest part still meets WCAG AA contrast (veil alpha 0.4), and the
 *    veil is off when the visitor asks for more contrast or forced colours.
 */

import { PHASE_EVENT, setMode, type Phase } from './phase';

const reduce = matchMedia('(prefers-reduced-motion: reduce)');

function phaseNow(): Phase {
  return (document.documentElement.dataset.phase as Phase) || 'day';
}

/** Reflect the state on every switch on the page. */
function syncButtons(): void {
  const night = phaseNow() === 'night';
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-mode-toggle]')) {
    b.setAttribute('aria-pressed', night ? 'true' : 'false');
  }
}

function flip(button: HTMLElement): void {
  const next = phaseNow() === 'night' ? 'day' : 'midnight';
  const start = (document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } }).startViewTransition;
  if (!start || reduce.matches || document.visibilityState !== 'visible') {
    setMode(next);
    return;
  }
  const r = button.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  // Far enough to cover the furthest corner of the viewport.
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const root = document.documentElement;
  root.style.setProperty('--vt-x', `${x}px`);
  root.style.setProperty('--vt-y', `${y}px`);
  root.style.setProperty('--vt-r', `${Math.ceil(radius)}px`);
  root.classList.add('vt-midnight', next === 'midnight' ? 'vt-to-night' : 'vt-to-day');
  const done = () => root.classList.remove('vt-midnight', 'vt-to-night', 'vt-to-day');
  try {
    start.call(document, () => { setMode(next); }).finished.then(done, done);
  } catch {
    done();
    setMode(next);
  }
}

/** The lamp: a pool of light over the dimmed page, after dark. */
function initLamp(): void {
  const veil = document.createElement('div');
  veil.className = 'aurel-veil';
  veil.setAttribute('aria-hidden', 'true');
  document.body.append(veil);

  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  let tx = innerWidth / 2, ty = innerHeight * 0.42; // target
  let x = tx, y = ty;                                 // drawn
  let raf = 0, last = 0;
  const draw = () => { veil.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`; };
  const step = (now: number) => {
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    const k = reduce.matches ? 1 : 1 - Math.exp(-dt * 9); // a lamp carried, not a cursor
    x += (tx - x) * k;
    y += (ty - y) * k;
    draw();
    if (Math.abs(tx - x) + Math.abs(ty - y) > 0.5) raf = requestAnimationFrame(step);
    else { raf = 0; last = 0; }
  };
  const aim = (nx: number, ny: number) => {
    tx = nx; ty = ny;
    if (phaseNow() !== 'night') { x = tx; y = ty; draw(); return; } // no chasing while unseen
    if (!raf) raf = requestAnimationFrame(step);
  };
  draw();

  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || fine.matches) aim(e.clientX, e.clientY); }, { passive: true });
  // Keyboard: the light goes where the focus goes.
  document.addEventListener('focusin', (e) => {
    const el = e.target as Element | null;
    if (!el || !(el as HTMLElement).matches?.(':focus-visible')) return;
    const r = el.getBoundingClientRect();
    aim(r.left + r.width / 2, r.top + r.height / 2);
  });
  // Touch: the lamp rests above the middle of the screen.
  addEventListener('resize', () => { if (!fine.matches) aim(innerWidth / 2, innerHeight * 0.42); }, { passive: true });
}

export function initMidnight(): void {
  syncButtons();
  requestAnimationFrame(syncButtons); // again once the page's template has mounted
  document.documentElement.addEventListener(PHASE_EVENT, syncButtons);
  document.addEventListener('click', (e) => {
    const b = (e.target as Element | null)?.closest?.<HTMLElement>('[data-mode-toggle]');
    if (b) flip(b);
  });
  initLamp();
}
