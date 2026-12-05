/**
 * Cookie-free measurement and error logging.
 *
 * What it keeps, per page view, and nothing else:
 *  - the path, the referring site's host (never its full address), a coarse
 *    viewport bucket and the page's language and direction;
 *  - Core Web Vitals: LCP, CLS and INP (the slowest interaction, from Event
 *    Timing), measured with PerformanceObserver;
 *  - uncaught errors and rejected promises: message, file name and line,
 *    de-duplicated, at most ten per page, with query strings removed.
 *
 * No cookies, no storage, no identifiers, no fingerprinting: two visits can
 * never be linked. Global Privacy Control or Do Not Track switch it off
 * entirely. The report goes out once, when the page is hidden, with
 * navigator.sendBeacon to the address in <meta name="aurel-metrics">; with no
 * address (as on the portfolio build) it stays in the page, readable as
 * window.__aurelMetrics for debugging.
 */

interface ErrorRow { msg: string; at: string; n: number }
interface Report {
  path: string; ref: string; vw: string; lang: string; dir: string;
  lcp?: number; cls: number; inp?: number; errors: ErrorRow[];
}

declare global {
  interface Navigator { globalPrivacyControl?: boolean }
  interface Window { __aurelMetrics?: Report }
}

const MAX_ERRORS = 10;
const clean = (s: string) => s.replace(/[?#].*$/, '').slice(0, 300);
const file = (s: string) => clean(s).split('/').pop() ?? '';

export function optedOut(): boolean {
  return navigator.globalPrivacyControl === true || navigator.doNotTrack === '1';
}

export function initMetrics(): void {
  if (optedOut() || window.__aurelMetrics) return;
  const html = document.documentElement;
  const w = innerWidth;
  let ref = '';
  try { const r = new URL(document.referrer); if (r.host !== location.host) ref = r.host; } catch { /* none */ }
  const report: Report = {
    path: clean(location.pathname),
    ref,
    vw: w < 600 ? 'phone' : w < 1024 ? 'tablet' : 'desktop',
    lang: html.lang || 'en',
    dir: html.dir || getComputedStyle(html).direction,
    cls: 0,
    errors: [],
  };
  window.__aurelMetrics = report;

  // Errors: one row per distinct message and place, counted.
  const log = (msg: string, at: string) => {
    const key = msg.slice(0, 200);
    const row = report.errors.find((e) => e.msg === key && e.at === at);
    if (row) row.n++;
    else if (report.errors.length < MAX_ERRORS) report.errors.push({ msg: key, at, n: 1 });
  };
  addEventListener('error', (e) => {
    if (e.error || e.message) log(String(e.message || e.error), `${file(e.filename || '')}:${e.lineno || 0}`);
  });
  addEventListener('unhandledrejection', (e) => {
    const r = e.reason as { message?: string } | undefined;
    log('Unhandled rejection: ' + String(r?.message ?? r), '');
  });

  // Web Vitals.
  const observe = (type: string, cb: (list: PerformanceObserverEntryList) => void, extra: Record<string, unknown> = {}) => {
    try { new PerformanceObserver(cb).observe({ type, buffered: true, ...extra } as PerformanceObserverInit); } catch { /* unsupported */ }
  };
  observe('largest-contentful-paint', (l) => {
    const last = l.getEntries().at(-1);
    if (last) report.lcp = Math.round(last.startTime);
  });
  let session = 0, sessionStart = 0, sessionLast = 0;
  observe('layout-shift', (l) => {
    for (const e of l.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
      if (e.hadRecentInput) continue;
      // Session windows: shifts less than 1 s apart, within 5 s, add up.
      if (e.startTime - sessionLast > 1000 || e.startTime - sessionStart > 5000) { session = 0; sessionStart = e.startTime; }
      session += e.value;
      sessionLast = e.startTime;
      report.cls = Math.max(report.cls, Math.round(session * 1000) / 1000);
    }
  });
  observe('event', (l) => {
    for (const e of l.getEntries() as (PerformanceEntry & { interactionId?: number })[]) {
      if (e.interactionId) report.inp = Math.max(report.inp ?? 0, Math.round(e.duration));
    }
  }, { durationThreshold: 40 });

  // Send once, when the page goes away.
  const endpoint = document.querySelector<HTMLMetaElement>('meta[name="aurel-metrics"]')?.content.trim();
  let sent = false;
  addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden' || sent || !endpoint) return;
    sent = true;
    try { navigator.sendBeacon(endpoint, new Blob([JSON.stringify(report)], { type: 'application/json' })); } catch { /* offline */ }
  });
}
