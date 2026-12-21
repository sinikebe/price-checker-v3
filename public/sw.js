// @ts-check
/* Service worker: keeps a copy of the site for offline use.
 *
 * sw-manifest.js is generated at each deploy and holds the list of files and their version. When it changes,
 * the browser installs this worker again next to the running one. The new copy then waits: pages show
 * "new version available", and only the visitor's agreement makes it take over (see app/pwa.js). */

const worker = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));

importScripts("/sw-manifest.js");
const { version, files } = /** @type {{ PRECACHE: { version: string, files: string[] } }} */ (/** @type {unknown} */ (self)).PRECACHE;

const PREFIX = "price-checker-";
const CACHE = PREFIX + version;

worker.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Every file, fresh from the network. One failure aborts the install, so a copy is always complete.
    await Promise.all(files.map(async url => {
      const response = await fetch(url, { cache: "reload" });
      if (!response.ok || response.redirected) throw new Error("Cannot keep " + url + " offline");
      await cache.put(url, response);
    }));
  })());
});

worker.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(PREFIX) && name !== CACHE).map(name => caches.delete(name)));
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
    const kept = await cache.match(url.pathname);
    if (kept) return kept;
    try {
      return await fetch(request);
    } catch (error) {
      // Offline, on a page that is not in the copy: show the home page rather than a browser error.
      const home = request.mode === "navigate" ? await cache.match("/") : undefined;
      if (home) return home;
      throw error;
    }
  })());
});
