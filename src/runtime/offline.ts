/**
 * Registers the service worker (public/sw.js) once the page has loaded and
 * gone idle, so it never competes with the first paint. Under the site's
 * Trusted Types policy a script URL must come through a named policy; this
 * one accepts exactly one URL.
 */

const SW = 'sw.js';
/** Opaque wrapper the browser accepts as a script URL (Trusted Types). */
type ScriptURL = { toString(): string };

export function registerOffline(): void {
  if (!('serviceWorker' in navigator) || location.protocol !== 'https:' && location.hostname !== 'localhost') return;
  const go = () => {
    let url: string | ScriptURL = SW;
    const tt = (window as Window & { trustedTypes?: { createPolicy(n: string, r: { createScriptURL(u: string): string }): { createScriptURL(u: string): ScriptURL } } }).trustedTypes;
    if (tt) {
      try {
        url = tt.createPolicy('aurel-sw', {
          createScriptURL: (u) => { if (u !== SW) throw new TypeError('blocked'); return u; },
        }).createScriptURL(SW);
      } catch { /* policy already made on this page */ }
    }
    navigator.serviceWorker.register(url as string).catch(() => { /* offline support is a bonus */ });
  };
  const idle = () => ('requestIdleCallback' in window ? requestIdleCallback(go, { timeout: 5000 }) : setTimeout(go, 2000));
  if (document.readyState === 'complete') idle();
  else addEventListener('load', idle, { once: true });
}
