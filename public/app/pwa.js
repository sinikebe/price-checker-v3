// @ts-check
/* Offline use and updates. Registers the service worker, and proposes the new version when one is ready.
 * Nothing is replaced under the visitor's feet: the new version waits until they accept, then every open
 * page of the site reloads on it. */

const APPLY = { type: "apply-update" };

/**
 * Asks the version that is ready to take over. It is looked up at the click, not when the bar appeared:
 * a later deploy may have replaced the version first proposed, or may still be copying its files.
 * @param {HTMLButtonElement} button
 */
async function applyUpdate(button) {
  button.disabled = true;
  const registration = await navigator.serviceWorker.getRegistration();
  const next = registration?.waiting ?? registration?.installing;
  if (!next) { button.disabled = false; return; }
  if (next.state === "installed") { next.postMessage(APPLY); return; }
  next.addEventListener("statechange", () => {
    if (next.state === "installed") next.postMessage(APPLY);
    else if (next.state === "redundant") button.disabled = false;
  });
}

function proposeUpdate() {
  if (document.querySelector(".update")) return;
  const text = Object.assign(document.createElement("p"), { textContent: "Une nouvelle version est disponible." });
  const apply = Object.assign(document.createElement("button"), { type: "button", className: "primary", textContent: "Mettre à jour" });
  const later = Object.assign(document.createElement("button"), { type: "button", className: "later", textContent: "Plus tard" });
  const banner = Object.assign(document.createElement("div"), { className: "update" });
  banner.setAttribute("role", "status");
  banner.append(text, apply, later);
  apply.addEventListener("click", () => { applyUpdate(apply).catch(() => { apply.disabled = false; }); });
  later.addEventListener("click", () => banner.remove());
  document.body.append(banner);
}

async function start() {
  // The first worker to take charge of a page changes nothing on screen. A replacement means an update was
  // accepted, here or in another page: reload on the new version.
  let controlled = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (controlled) location.reload();
    controlled = true;
  });

  const registration = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
  /** @param {ServiceWorker} worker A version being copied: propose it once it is ready, unless it is the very first. */
  const follow = worker => worker.addEventListener("statechange", () => {
    if (worker.state === "installed" && navigator.serviceWorker.controller) proposeUpdate();
  });
  if (registration.waiting && navigator.serviceWorker.controller) proposeUpdate();
  if (registration.installing) follow(registration.installing);
  registration.addEventListener("updatefound", () => { if (registration.installing) follow(registration.installing); });
  // An installed app can stay open for days: look for a new version each time it comes back to the front.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") registration.update().catch(() => { /* Offline: try again next time. */ });
  });
}

// Not while developing locally: the copy would hide the files being edited.
const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
if ("serviceWorker" in navigator && !local) {
  start().catch(error => console.warn("Price Checker : la copie hors ligne n'a pas pu être préparée.", error));
}
