// @ts-check
/* Offline use and updates. Registers the service worker, and proposes the new version when one is ready.
 * Nothing is replaced under the visitor's feet: the new version waits until they accept, then every open
 * page of the site reloads on it. */

/** @param {ServiceWorker} waiting The new version, installed and waiting. */
function proposeUpdate(waiting) {
  if (document.querySelector(".update")) return;
  const text = Object.assign(document.createElement("p"), { textContent: "Une nouvelle version est disponible." });
  const apply = Object.assign(document.createElement("button"), { type: "button", className: "primary", textContent: "Mettre à jour" });
  const later = Object.assign(document.createElement("button"), { type: "button", className: "later", textContent: "Plus tard" });
  const banner = Object.assign(document.createElement("div"), { className: "update" });
  banner.setAttribute("role", "status");
  banner.append(text, apply, later);
  apply.addEventListener("click", () => {
    apply.disabled = true;
    waiting.postMessage({ type: "apply-update" });
  });
  later.addEventListener("click", () => banner.remove());
  document.body.append(banner);
}

async function start() {
  // The first visit has no worker in charge yet; after that, a change of worker means an update was accepted.
  const updating = Boolean(navigator.serviceWorker.controller);
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!updating || reloaded) return;
    reloaded = true;
    location.reload();
  });

  const registration = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
  if (registration.waiting && navigator.serviceWorker.controller) proposeUpdate(registration.waiting);
  registration.addEventListener("updatefound", () => {
    const installing = registration.installing;
    installing?.addEventListener("statechange", () => {
      if (installing.state === "installed" && navigator.serviceWorker.controller) proposeUpdate(installing);
    });
  });
  // An installed app can stay open for days: look for a new version each time it comes back to the front.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") registration.update().catch(() => { /* Offline: try again next time. */ });
  });
}

// Not while developing locally: the copy would hide the files being edited.
const local = location.hostname === "localhost" || location.hostname === "127.0.0.1";
if ("serviceWorker" in navigator && !local) start().catch(() => { /* No offline copy; the site still works online. */ });
