// @ts-check
/* Service worker: keeps a copy of the site for offline use.
 *
 * sw-manifest.js is generated at each deploy and holds the list of files and their version. When it changes,
 * the browser installs this worker again next to the running one. The new copy then waits: pages show
 * "new version available", and the visitor's agreement makes it take over (see app/pwa.js). */

const worker = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));

importScripts("/sw-manifest.js");
const { version, files } = /** @type {{ PRECACHE: { version: string, files: string[] } }} */ (/** @type {unknown} */ (self)).PRECACHE;

const CACHE = "price-checker-" + version;
/** Copies are named after their version. Only names of exactly this shape are ever deleted. */
const COPY = /^price-checker-[0-9a-f]{16}$/;

/**
 * Fetches files fresh from the network and stores them. One failure rejects: the caller knows the copy has gaps.
 * @param {Cache} cache
 * @param {string[]} urls
 */
async function keep(cache, urls) {
  await Promise.all(urls.map(async url => {
    const response = await fetch(url, { cache: "reload" });
    if (!response.ok || response.redirected) throw new Error("Cannot keep " + url + " offline");
    await cache.put(url, response);
  }));
}

worker.addEventListener("install", event => {
  // A failure aborts the install, and the browser tries again at its next check.
  event.waitUntil(caches.open(CACHE).then(cache => keep(cache, files)));
});

worker.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => COPY.test(name) && name !== CACHE).map(name => caches.delete(name)));
    // An older version taking over in the meantime may have deleted this copy while it was being made.
    const cache = await caches.open(CACHE);
    const kept = new Set((await cache.keys()).map(request => new URL(request.url).pathname));
    await keep(cache, files.filter(url => !kept.has(url))).catch(() => { /* Offline: the gaps are filled as pages are visited. */ });
    // Take charge of the pages already open, so they are offered the next update too.
    await worker.clients.claim();
  })());
});

// A page asks the waiting worker to take over, once the visitor accepts the update.
worker.addEventListener("message", event => {
  if (event.data?.type === "apply-update") worker.skipWaiting();
});

worker.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  // The API is never answered from the copy.
  if (request.method !== "GET" || url.origin !== worker.location.origin || url.pathname.startsWith("/api/")) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const kept = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
    if (kept) return kept;
    try {
      const response = await fetch(request);
      // A file missing from the copy is put back as soon as the network provides it.
      if (response.ok && !response.redirected && files.includes(url.pathname)) await cache.put(url.pathname, response.clone());
      return response;
    } catch (error) {
      // Offline, on a page that is not in the copy: show the home page rather than a browser error.
      const home = request.mode === "navigate" ? await cache.match("/") : undefined;
      if (home) return home;
      throw error;
    }
  })());
});
