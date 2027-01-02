// @ts-check
// Public handshake contract only; no retailer implementation or automatic requests.
import { locatorTargets, searchTargets } from './retailers.js';
/** @typedef {{version: string, revision: string, search: string[], stores: string[], targets: import('./retailers.js').LocatorTarget[], searchTargets?: import('./retailers.js').SearchTarget[],
 * guidance?: true, batch?: number, manualCache?: true, parallel?: true, allPages?: true}} ExtensionInfo Guidance: it says its steps, and lets the visitor act instead of it. Batch: how many
 * searches it takes at once for one store. Parallel: it searches several retailers at the same time, one store each. AllPages: it reads the next pages of the results too. */
const BRANDS = /** @type {Record<string, string>} */ ({
  carrefour: 'Carrefour', auchan: 'Auchan', intermarche: 'Intermarché', coursesu: 'U', chronodrive: 'Chronodrive',
});
/** What the contract of a request for several searches allows. */
export const MAX_BATCH = 10;
/** @param {unknown} value @returns {value is Record<string, unknown>} */
function record(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }

/** @param {unknown} value @returns {string[] | null} */
function brands(value) {
  if (!record(value) || value.version !== 1 || !Array.isArray(value.targets) || value.targets.length > 32) return null;
  const found = new Set();
  for (const target of value.targets) {
    if (!record(target) || typeof target.adapter !== 'string') return null;
    if (Object.hasOwn(BRANDS, target.adapter)) found.add(BRANDS[target.adapter]);
  }
  return [...found];
}

/** @param {unknown} value */
function guides(value) {
  return record(value) && value.version === 1 && Array.isArray(value.modes) && ['auto', 'manual'].every(mode => /** @type {unknown[]} */ (value.modes).includes(mode));
}

/** How many searches one request may hold, 10 at most; 0 when it takes one at a time. @param {unknown} search */
function batch(search) {
  const max = record(search) && record(search.batch) ? search.batch.max : 0;
  return typeof max === 'number' && Number.isSafeInteger(max) && max >= 1 ? Math.min(max, MAX_BATCH) : 0;
}

/** Parse only the fields needed for diagnostics; never retain raw extension messages.
 * @param {unknown} value @param {string} id @returns {ExtensionInfo | null} */
export function parsePong(value, id) {
  if (!record(value) || value.source !== 'pc-ext' || value.type !== 'pong' || value.id !== id ||
      value.connector_id !== 'basket_browser' || typeof value.version !== 'string' ||
      !/^\d{1,5}(?:\.\d{1,5}){0,3}$/.test(value.version) || typeof value.revision !== 'string' ||
      !/^[a-f0-9]{40}$/.test(value.revision)) return null;
  const search = brands(value.search), stores = brands(value.store_locator);
  if (!search || !stores) return null;
  return { version: value.version, revision: value.revision, search, stores, targets: locatorTargets(value.store_locator), searchTargets: searchTargets(value.search),
    ...(guides(value.guidance) ? { guidance: true } : {}), ...(batch(value.search) ? { batch: batch(value.search) } : {}),
    ...(record(value.search) && value.search.manual_cache === 1 ? { manualCache: true } : {}),
    ...(record(value.search) && value.search.parallel === 1 ? { parallel: true } : {}), ...(record(value.search) && value.search.all_pages === 1 ? { allPages: true } : {}) };
}

/** @typedef {'connected' | 'compatible' | 'different-package' | 'multiple' | 'incompatible' | 'absent' | 'wrong-site' | 'error'} ProbeState */
/** @param {ExtensionInfo[]} replies @param {boolean} invalid
 * @param {{version: string, revision: string}} expected @returns {ProbeState} */
export function resultState(replies, invalid, expected) {
  if (replies.length > 1 || (invalid && replies.length > 0)) return 'multiple';
  if (invalid) return 'incompatible';
  if (!replies.length) return 'absent';
  const [info] = replies;
  if (info.version === expected.version && info.revision === expected.revision) return 'connected';
  return info.manualCache && info.targets.length && info.searchTargets?.length ? 'compatible' : 'different-package';
}

/** @typedef {{source: unknown, origin: string, data: unknown}} ProbeMessage */
/** @typedef {{location: {origin: string}, setTimeout: (callback: () => void, delay: number) => number,
 * clearTimeout: (id: number) => void,
 * addEventListener: (type: 'message', listener: (event: ProbeMessage) => void) => void,
 * removeEventListener: (type: 'message', listener: (event: ProbeMessage) => void) => void,
 * postMessage: (message: unknown, targetOrigin: string) => void}} ProbeHost */
/** Collect all responses for a short window, so duplicate installed packages are not hidden.
 * @param {ProbeHost} win @param {number} [timeout] @returns {Promise<{replies: ExtensionInfo[], invalid: boolean}>} */
export function probe(win, timeout = 2500) {
  const id = 'probe-' + crypto.randomUUID();
  return new Promise((resolve, reject) => {
    /** @type {ExtensionInfo[]} */
    const replies = [];
    let invalid = false;
    /** @param {ProbeMessage} event */
    const receive = event => {
      if (event.source !== win || event.origin !== win.location.origin || !record(event.data) ||
          event.data.source !== 'pc-ext' || event.data.type !== 'pong' || event.data.id !== id) return;
      const info = parsePong(event.data, id);
      if (info) { if (replies.length < 2) replies.push(info); } else invalid = true;
    };
    const finish = () => { win.removeEventListener('message', receive); resolve({ replies, invalid }); };
    const timer = win.setTimeout(finish, timeout);
    win.addEventListener('message', receive);
    try { win.postMessage({ source: 'pc-app', type: 'ping', id }, win.location.origin); }
    catch (error) { win.clearTimeout(timer); win.removeEventListener('message', receive); reject(error); }
  });
}

/** @param {string} origin @param {{origins: readonly string[], preview_domain: string}} expected
 * @returns {'base' | 'preview' | 'unsupported'} */
export function siteKind(origin, expected) {
  if (expected.origins.includes(origin)) return 'base';
  try {
    const url = new URL(origin), suffix = '.' + expected.preview_domain;
    if (!expected.preview_domain || url.origin !== origin || url.protocol !== 'https:' || url.port || !url.hostname.endsWith(suffix)) return 'unsupported';
    return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(url.hostname.slice(0, -suffix.length)) ? 'preview' : 'unsupported';
  } catch { return 'unsupported'; }
}

/** Explicit allowlist: no cookies, addresses, searches, page content or raw messages.
 * @param {ProbeState} state @param {ExtensionInfo[]} replies
 * @param {{version: string, revision: string, origins: readonly string[]}} expected */
export function diagnostic(state, replies, expected) {
  return [
    'Price Checker — test de connexion',
    `Résultat : ${state}`,
    `Sites prévus : ${expected.origins.join(', ')}`,
    `ZIP de test : ${expected.version} / ${expected.revision}`,
    ...replies.slice(0, 2).map((reply, index) => `Réponse ${index + 1} : ${reply.version} / ${reply.revision}${reply.manualCache ? ' · mémorisation disponible' : ''}`),
    'Test local de connexion uniquement ; aucun accès marchand vérifié.',
  ].join('\n');
}
