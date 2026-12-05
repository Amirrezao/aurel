/**
 * Cinematic page transitions (cross-document View Transitions).
 *
 * A link with data-vt="<selector>" names the element that flies; on the next
 * page the element marked data-vt-land receives it. The landing side runs in
 * a tiny inline script in <head> (it has to catch `pagereveal` before the
 * first frame); this module handles the leaving side. Browsers without
 * support simply change page as usual.
 */

const FLIGHT = 'aurel-watch';
const FLAG = 'aurel-vt';

/** Minimal shape of the `pageswap` event (not yet in every DOM typing). */
interface PageSwapEventLike extends Event {
  viewTransition: { finished: Promise<void> } | null;
}

function setFlag(on: boolean): void {
  try {
    if (on) sessionStorage.setItem(FLAG, '1');
    else sessionStorage.removeItem(FLAG);
  } catch {
    /* storage blocked: the transition just falls back to a cross-fade */
  }
}

export function initTransitions(): void {
  let launch: HTMLElement | null = null;

  document.addEventListener(
    'click',
    (e) => {
      const target = e.target as Element | null;
      const link = target?.closest?.<HTMLAnchorElement>('a[data-vt]');
      launch = link ? document.querySelector<HTMLElement>(link.getAttribute('data-vt') ?? '') : null;
    },
    true,
  );

  window.addEventListener('pageswap', (event) => {
    const e = event as PageSwapEventLike;
    if (!e.viewTransition || !launch) {
      setFlag(false);
      return;
    }
    const el = launch;
    el.style.viewTransitionName = FLIGHT;
    const clear = () => {
      el.style.viewTransitionName = '';
    };
    e.viewTransition.finished.then(clear, clear);
    setFlag(true);
  });

  const header = document.querySelector<HTMLElement>('[data-vt-header]');
  if (header) header.style.viewTransitionName = 'aurel-header';
}
