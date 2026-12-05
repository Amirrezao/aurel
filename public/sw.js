/*
 * Maison Aurel service worker: repeat visits load from the device.
 *
 *  - /assets/* files carry a content hash in their name, so they never
 *    change: cache first, network only the first time. This is where the 3D
 *    engine (the largest file by far) lives; after one visit it never crosses
 *    the network again until it actually changes.
 *  - Pages (navigations): network first, so a new version is seen at once;
 *    navigation preload starts that request while this worker wakes up; if
 *    the network is slow (3 s) or gone, the last copy of the page is served.
 *  - Other same-origin files (icons, fonts, the grain texture): stale while
 *    revalidate.
 *  - Nothing cross-origin is touched; only GET; the asset cache is trimmed
 *    so old builds do not pile up.
 */

const VERSION = 'v1';
const ASSETS = `aurel-assets-${VERSION}`;
const PAGES = `aurel-pages-${VERSION}`;
const STATIC = `aurel-static-${VERSION}`;
const KEEP = [ASSETS, PAGES, STATIC];
const MAX_ASSETS = 80;

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(Promise.resolve());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    for (const key of await caches.keys()) if (key.startsWith('aurel-') && !KEEP.includes(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

async function trim(cache, max) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

async function cacheFirst(request) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type === 'basic') {
    await cache.put(request, res.clone());
    trim(cache, MAX_ASSETS);
  }
  return res;
}

async function networkFirst(event) {
  const cache = await caches.open(PAGES);
  const network = (async () => {
    const preload = await event.preloadResponse;
    const res = preload || await fetch(event.request);
    if (res.ok && res.type !== 'opaque') await cache.put(event.request, res.clone());
    return res;
  })();
  const timeout = new Promise((resolve) => setTimeout(resolve, 3000));
  try {
    const first = await Promise.race([network, timeout]);
    if (first) return first;
    return (await cache.match(event.request, { ignoreSearch: true })) || await network;
  } catch {
    const old = await cache.match(event.request, { ignoreSearch: true });
    if (old) return old;
    throw new Error('offline');
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(request);
  const fresh = fetch(request).then((res) => {
    if (res.ok && res.type === 'basic') cache.put(request, res.clone());
    return res;
  }).catch(() => hit);
  return hit || fresh;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') { event.respondWith(networkFirst(event)); return; }
  if (url.pathname.includes('/assets/')) { event.respondWith(cacheFirst(request)); return; }
  event.respondWith(staleWhileRevalidate(request));
});
