// @ts-check
import { freshness } from './freshness.js';
import { record, text } from './stores.js';
import { parseResults, searchTarget } from './products.js';
import { follow } from './steps.js';
/** The shop's site cannot offer this store now: nobody can do anything about it in its tab.
 * @param {string} reason */
export const unavailable = reason => ['store_unavailable', 'no_location', 'address_changed'].includes(reason);

/** What the list of the shops is called, once `answered` of the `total` gave a result.
 * @param {number} total @param {number} answered */
export function shopsLabel(total, answered) {
  const one = total === 1;
  if (!answered) return one ? 'Votre magasin' : `Vos ${total} magasins`;
  if (answered === total) return one ? 'Votre magasin a répondu' : `Vos ${total} magasins ont répondu`;
  return `${answered} magasin${answered > 1 ? 's' : ''} sur ${total} ${answered > 1 ? 'ont' : 'a'} répondu`;
}

/** What the results on screen say at a glance: a list may be empty, or hold only a part of what the shop sells.
 * @param {readonly import('./products.js').Results[]} results */
export function shopsNote(results) {
  const empty = results.filter(r => !r.items.length).length, partial = results.filter(r => r.partial && r.items.length).length;
  return [empty && `${empty} sans produit`, partial && `${partial} liste${partial > 1 ? 's' : ''} partielle${partial > 1 ? 's' : ''}`].filter(Boolean).join(' · ');
}

/** What is said when no shop shows a product, never more than what is known: some may not have answered, or may have
 * given products that could not be read.
 * @param {string} query @param {number} total @param {readonly import('./products.js').Results[]} results Of those that answered. */
export function nothingFound(query, total, results) {
  if (!results.length || results.some(r => r.items.length)) return '';
  const skipped = results.reduce((sum, r) => sum + r.skipped, 0);
  if (skipped) return `Aucun produit à montrer pour « ${query} » : ${skipped === 1 ? 'une référence écartée, faute d’informations sûres' : `${skipped} références écartées, faute d’informations sûres`}.`;
  const where = total === 1 ? 'votre magasin' : results.length === total ? 'vos magasins' : results.length === 1 ? 'le seul magasin qui a répondu' : 'les magasins qui ont répondu';
  return `Aucun produit trouvé pour « ${query} » dans ${where}.`;
}

/** What is said of results that were kept: how old they are.
 * @param {readonly import('./products.js').Results[]} results @param {number} [now] */
export function keptLabel(results, now = Date.now()) {
  return `Résultats gardés, ${keptAge(results, now)}. Relancez la recherche pour des prix à jour.`;
}
/** How old kept results are, in a few words. @param {readonly import('./products.js').Results[]} results @param {number} [now] */
export function keptAge(results, now = Date.now()) {
  const dates = results.flatMap(r => r.items.length ? r.items.map(offer => offer.at ?? r.observedAt) : r.observedAt).sort(), [oldest, latest] = [dates[0], dates[dates.length - 1]].map(at => freshness(at, now).label);
  return `lus ${oldest === latest ? latest : `${latest} pour les plus récents, ${oldest} pour les plus anciens`}`;
}

/** What a search over `total` shops says at its end, when `missing` of them gave no answer.
 * @param {number} total @param {number} missing */
export function searchEnd(total, missing) {
  if (missing === total) return total > 1 ? 'Recherche terminée : aucun magasin n’a donné de résultat. La raison est sous chaque nom.'
    : 'Recherche terminée : ce magasin n’a pas donné de résultat. La raison est sous son nom.';
  const left = missing ? `, sauf dans ${missing} magasin${missing > 1 ? 's' : ''} : la raison est sous ${missing > 1 ? 'leur' : 'son'} nom` : '';
  return `Recherche terminée${left}. Les prix affichés excluent les frais de livraison et les remises conditionnelles.`;
}
/** @param {string} reason */
export function searchError(reason) {
  if (reason === 'cancelled') return 'Recherche annulée. Les résultats déjà reçus restent visibles.';
  if (reason === 'busy') return 'L’extension est occupée. Attendez la fin de sa tâche avant de réessayer.';
  if (reason === 'carrefour_selection') return 'Choisissez ce drive sur le site Carrefour, puis réessayez. Si le bon drive est déjà actif, mettez l’extension à jour. Aucun prix d’un autre magasin n’est affiché.';
  if (reason === 'wrong_store' || reason === 'context_unconfirmed') return 'Le magasin ou le mode n’a pas pu être confirmé. Aucun prix ne lui est attribué.';
  if (reason === 'context_changed') return 'Le choix du magasin a pu changer sur le site pendant la recherche. Aucun prix ajouté.';
  if (reason === 'store_unavailable') return 'Ce magasin ne peut pas être choisi en ce moment sur le site : il est peut-être fermé, sans créneau ou modifié.';
  if (reason === 'address_changed') return 'Le site n’a pas retrouvé l’adresse enregistrée pour ce magasin. Réessayez, ou recherchez-le à nouveau dans les réglages.';
  if (reason === 'no_location') return 'Le site ne propose pas la ville de ce magasin.';
  if (reason === 'extension_stopped') return 'L’extension s’est arrêtée. Rechargez-la puis vérifiez sa connexion.';
  if (reason === 'invalid_response') return 'La réponse reçue est inexploitable. Aucun prix ajouté.';
  if (reason === 'invalid_job') return 'L’extension a refusé cette demande. Vérifiez qu’elle est à jour, puis réessayez.';
  if (reason === 'unsupported') return 'Ce magasin ou ce mode n’est pas pris en charge par l’extension connectée.';
  if (reason === 'timeout') return 'Délai dépassé. Vérifiez l’onglet marchand, puis relancez explicitement la recherche.';
  if (reason === 'manual_timeout') return 'L’étape n’a pas été terminée en 10 minutes dans l’onglet du magasin. Relancez la recherche quand vous voulez.';
  if (reason === 'tab_closed') return 'L’onglet du magasin a été fermé. Relancez la recherche pour le rouvrir.';
  if (reason === 'skipped') return 'Magasin passé.';
  if (reason === 'cookies_required') return 'Répondez au bandeau de cookies dans l’onglet marchand, puis réessayez ici.';
  if (reason === 'challenge') return 'Le site demande une vérification humaine ou refuse l’accès. Regardez son onglet : terminez la vérification s’il en propose une, puis relancez la recherche. Sinon, réessayez plus tard.';
  return 'Recherche interrompue. Vérifiez l’onglet marchand (cookies, connexion ou contrôle du site), puis réessayez ici.';
}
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
      try {if(read(m,steps.again)){finished=true;cleanup();resolve();}} catch(e) {fail(e instanceof Error ? e.message : 'invalid_response',m.type === 'search-part');}
    };
    const steps=follow(win,envelope,timeout,fail,guide);
    win.addEventListener('message',receive);signal.addEventListener('abort',cancel,{once:true});
    const selection = target.selection === 'session' ? {storeHint:'session'} : {storeHint:store.key,channel:store.channel,
      store:{name:store.name,address:store.address,...(store.delivery_area ? {delivery_area:store.delivery_area} : {})}};
    try {win.postMessage({...envelope,type:'search',adapter:store.brand,...asked,...selection,...(guide ? {guidance:guide.mode} : {})},win.location.origin);} catch {fail('extension_stopped');}
  });
}
/** @param {import('./extension-probe.js').ProbeHost} win @param {import('./extension-probe.js').ExtensionInfo} extension
 * @param {import('./stores.js').Store} store @param {string} query @param {AbortSignal} signal @param {number} [timeout] @param {import('./steps.js').Guide} [guide] @returns {Promise<import('./products.js').Results>} */
export function findProducts(win, extension, store, query, signal, timeout = 120000, guide) {
  if (!text(query,100,2)) return Promise.reject(new Error(searchTarget(extension,store) ? 'invalid_request' : 'unsupported'));
  /** @type {import('./products.js').Results | undefined} */
  let result;
  return request(win,extension,store,{query:query.trim()},signal,timeout,guide,m => {
    if (m.type !== 'search-results') return false;
    result=parseResults(m,store);return true;
  }).then(() => /** @type {import('./products.js').Results} */ (result));
}
/** Several searches in one store, with one request, for an extension that says it takes them (`batch`). Each answer is given as
 * soon as it comes, with the place of its search; the time limit starts again then. What was given stays good when the rest fails.
 * An answer for a search that was not asked, or that was given already, is left out. Two searches that look the same to a shop
 * are not sent together.
 * @param {import('./extension-probe.js').ProbeHost} win @param {import('./extension-probe.js').ExtensionInfo} extension
 * @param {import('./stores.js').Store} store @param {readonly string[]} queries @param {AbortSignal} signal
 * @param {(index: number, result: import('./products.js').Results) => void} part @param {number} [timeout] @param {import('./steps.js').Guide} [guide]
 * @returns {Promise<void>} Once every search was answered. */
export function findBatch(win, extension, store, queries, signal, part, timeout = 120000, guide) {
  const asked = queries.map(query => query.trim());
  if (!searchTarget(extension,store) || !extension.batch) return Promise.reject(new Error('unsupported'));
  if (!asked.length || asked.length > extension.batch || new Set(asked.map(shopLook)).size < asked.length || !asked.every(query => text(query,100,2))) return Promise.reject(new Error('invalid_request'));
  const given = new Set();
  return request(win,extension,store,{queries:asked},signal,timeout,guide,(m,again) => {
    if (m.type === 'search-done') { if (given.size < asked.length) throw new Error('invalid_response'); return true; }
    if (m.type !== 'search-part' || typeof m.index !== 'number' || !Number.isSafeInteger(m.index) || m.index < 0 || m.index >= asked.length || given.has(m.index)) return false;
    const result = parseResults(m,store);
    given.add(m.index);again();part(m.index,result);
    return false;
  });
}
