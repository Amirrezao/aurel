/**
 * Mobile menu helpers. The menu itself is declarative HTML (popover + invoker
 * commands); this only adds two niceties:
 *  - a jump link inside the open sheet (e.g. "Collection") closes the sheet;
 *  - browsers without invoker commands get the same toggle in script.
 */

export function initHeader(): void {
  const nav = document.getElementById('aurel-nav');
  if (!nav || typeof nav.hidePopover !== 'function') return;

  // Capture phase: page scripts may stop the click (smooth-scroll links do).
  nav.addEventListener(
    'click',
    (event) => {
      const link = (event.target as Element | null)?.closest('a[href]');
      if (link && nav.matches(':popover-open')) nav.hidePopover();
    },
    true,
  );

  if (!('command' in HTMLButtonElement.prototype)) {
    document.addEventListener('click', (event) => {
      const button = (event.target as Element | null)?.closest<HTMLButtonElement>('button[commandfor="aurel-nav"]');
      if (!button) return;
      const command = button.getAttribute('command');
      if (command === 'hide-popover') nav.hidePopover();
      else nav.togglePopover();
    });
  }
}
