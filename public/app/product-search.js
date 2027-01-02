// @ts-check
import { record, text } from './stores.js';
import { parseResults, searchTarget } from './products.js';
import { follow } from './steps.js';
/** The shop's site cannot offer this store now: nobody can do anything about it in its tab.
 * @param {string} reason */
export const unavailable = reason => ['store_unavailable', 'no_location', 'address_changed'].includes(reason);

/** Why a store did not give its prices, and what the visitor can do about it. @type {Record<string, string>} */
const ERRORS = {
  cancelled: 'Recherche arrêtée. Les prix déjà trouvés sont gardés.', busy: 'L’extension est occupée. Attendez un instant, puis réessayez.',
  carrefour_selection: 'Choisissez ce Drive sur le site de Carrefour, puis réessayez.',
  wrong_store: 'Le magasin n’a pas pu être confirmé sur son site\u00a0: aucun prix ne lui est attribué.',
  context_unconfirmed: 'Le magasin n’a pas pu être confirmé sur son site\u00a0: aucun prix ne lui est attribué.',
  context_changed: 'Le magasin a changé sur le site pendant la recherche. Réessayez.', store_unavailable: 'Ce magasin ne peut pas être choisi en ce moment sur son site.',
  address_changed: 'Le site ne retrouve pas l’adresse de ce magasin. Réessayez, ou ajoutez-le de nouveau dans «\u00a0Magasins\u00a0».',
  no_location: 'Le site ne propose pas la ville de ce magasin.', extension_stopped: 'L’extension s’est arrêtée. Rechargez cette page, puis réessayez.',
  invalid_response: 'Le site a répondu sans prix utilisable.', invalid_job: 'L’extension a refusé la demande. Vérifiez qu’elle est à jour, puis réessayez.',
  unsupported: 'L’extension ne sait pas encore chercher dans ce magasin.', timeout: 'Le site n’a pas répondu à temps. Réessayez plus tard.',
  unreadable: 'Ce magasin montre des produits, mais aucun prix utilisable. Réessayez plus tard.',
  manual_timeout: 'L’étape n’a pas été terminée en 10 minutes. Réessayez quand vous voulez.', tab_closed: 'L’onglet du magasin a été fermé.',
  skipped: 'Vous avez continué sans ce magasin.', cookies_required: 'Répondez au bandeau de cookies dans l’onglet du magasin, puis réessayez.',
  challenge: 'Le site veut vérifier que vous êtes une personne. Faites-le dans son onglet, puis réessayez.',
};
/** @param {string} reason */
export const searchError = reason => (Object.hasOwn(ERRORS, reason) ? ERRORS[reason] : 'La recherche s’est interrompue. Regardez l’onglet du magasin, puis réessayez.');

/** What a search looks like to the pages of the shops, which take no notice of accents, case or punctuation. The extension
 * refuses two searches that look the same in one request: they are asked for one after the other. A search stays named by
 * `searchKey`, and « pâte » and « pâté » are both made. @param {string} query */
export function shopLook(query) {
  const look = query.replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return look || query.replace(/\s+/g, ' ').trim();
}
/** One request for one store: its steps, its time limit, the way to cancel it and the checks of every message. What it asks
 * and what answers it are the caller's.
 * @param {import('./extension-probe.js').ProbeHost} win @param {import('./extension-probe.js').ExtensionInfo} extension
 * @param {import('./stores.js').Store} store @param {Record<string, unknown>} asked @param {AbortSignal} signal @param {number} timeout
 * @param {import('./steps.js').Guide | undefined} guide
 * @param {(m: Record<string, unknown>, again: () => void) => boolean} read Given what is neither a step nor a refusal: whether the answer
 * is complete. `again` gives the rest its whole time. What it throws ends the request. @returns {Promise<void>} */
function request(win, extension, store, asked, signal, timeout, guide, read) {
  const target = searchTarget(extension,store);
  if (!target) return Promise.reject(new Error('unsupported'));
  if (signal.aborted) return Promise.reject(new Error('cancelled'));
  // Only the steps tell that a long reading goes on.
  const everyPage = extension.allPages === true && !!guide;
  const envelope = {source:'pc-app',id:'search-'+crypto.randomUUID(),connector_id:'basket_browser',revision:extension.revision};
  return new Promise((resolve,reject) => {
    let finished = false;
    const cleanup = () => { steps.stop();win.removeEventListener('message',receive);signal.removeEventListener('abort',cancel); };
    /** @param {string} reason @param {boolean} [notify] */
    const fail = (reason,notify=false) => {
      if (finished) return; finished=true;cleanup();
      if (notify) { try {win.postMessage({...envelope,type:'cancel'},win.location.origin);} catch {} }
      reject(new Error(reason));
    };
    const cancel = () => fail('cancelled',true);
    /** @param {import('./extension-probe.js').ProbeMessage} event */
    const receive = event => {
      const m = event.data;
      if (event.source !== win || event.origin !== win.location.origin || !record(m) || m.source !== 'pc-ext' || m.id !== envelope.id || m.connector_id !== envelope.connector_id || m.revision !== extension.revision || finished) return;
      if (steps.receive(m)) return;
      if (m.type === 'aborted') {fail(typeof m.reason === 'string' ? m.reason : 'failed');return;}
      // After a part that cannot be trusted, the extension is still at work on the others.
      try {if(read(m,steps.again)){finished=true;cleanup();resolve();}} catch(e) {
        const reason = e instanceof Error ? e.message : 'invalid_response';
        if (m.type === 'search-part') steps.leave(reason); else fail(reason);
      }
    };
    const steps=follow(win,envelope,timeout,fail,guide,everyPage);
    win.addEventListener('message',receive);signal.addEventListener('abort',cancel,{once:true});
    const selection = target.selection === 'session' ? {storeHint:'session'} : {storeHint:store.key,channel:store.channel,
      store:{name:store.name,address:store.address,...(store.delivery_area ? {delivery_area:store.delivery_area} : {})}};
    try {win.postMessage({...envelope,type:'search',adapter:store.brand,...asked,...(everyPage ? {all_pages:true} : {}),...selection,...(guide ? {guidance:guide.mode} : {})},win.location.origin);} catch {fail('extension_stopped');}
  });
}
/** @param {import('./extension-probe.js').ProbeHost} win @param {import('./extension-probe.js').ExtensionInfo} extension
 * @param {import('./stores.js').Store} store @param {string} query @param {AbortSignal} signal @param {number} [timeout] @param {import('./steps.js').Guide} [guide]
 * @param {boolean} [reuseManual] @returns {Promise<import('./products.js').Results>} */
export function findProducts(win, extension, store, query, signal, timeout = 120000, guide, reuseManual = false) {
  if (!text(query,100,2)) return Promise.reject(new Error(searchTarget(extension,store) ? 'invalid_request' : 'unsupported'));
  /** @type {import('./products.js').Results | undefined} */
  let result;
  const manual = reuseManual && extension.manualCache === true;
  return request(win,extension,store,{query:query.trim(), ...(manual ? { reuse_manual: true } : {})},signal,timeout,guide,m => {
    if (m.type !== 'search-results') return false;
    result=parseResults(m,store,manual);return true;
  }).then(() => /** @type {import('./products.js').Results} */ (result));
}
/** Several searches in one store, with one request, for an extension that says it takes them (`batch`). Each answer is given as
 * soon as it comes, with the place of its search; the time limit starts again then. What was given stays good when the rest fails.
 * An answer for a search that was not asked, or that was given already, is left out. Two searches that look the same to a shop
 * are not sent together.
 * @param {import('./extension-probe.js').ProbeHost} win @param {import('./extension-probe.js').ExtensionInfo} extension
 * @param {import('./stores.js').Store} store @param {readonly string[]} queries @param {AbortSignal} signal
 * @param {(index: number, result: import('./products.js').Results) => void} part @param {number} [timeout] @param {import('./steps.js').Guide} [guide]
 * @param {boolean} [reuseManual] @returns {Promise<void>} Once every search was answered. */
export function findBatch(win, extension, store, queries, signal, part, timeout = 120000, guide, reuseManual = false) {
  const asked = queries.map(query => query.trim());
  if (!searchTarget(extension,store) || !extension.batch) return Promise.reject(new Error('unsupported'));
  if (!asked.length || asked.length > extension.batch || new Set(asked.map(shopLook)).size < asked.length || !asked.every(query => text(query,100,2))) return Promise.reject(new Error('invalid_request'));
  const given = new Set();
  const manual = reuseManual && extension.manualCache === true;
  return request(win,extension,store,{queries:asked, ...(manual ? { reuse_manual: true } : {})},signal,timeout,guide,(m,again) => {
    if (m.type === 'search-done') { if (given.size < asked.length) throw new Error('invalid_response'); return true; }
    if (m.type !== 'search-part' || typeof m.index !== 'number' || !Number.isSafeInteger(m.index) || m.index < 0 || m.index >= asked.length || given.has(m.index)) return false;
    const result = parseResults(m,store,manual);
    given.add(m.index);again();part(m.index,result);
    return false;
  });
}
