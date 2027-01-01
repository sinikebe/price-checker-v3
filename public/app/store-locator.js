// @ts-check
// Public window-message contract. The extension owns all retailer navigation.
import { record, text, parseLocations, MIN_ADDRESS } from './stores.js';
import { follow } from './steps.js';

/** Why a retailer gave no store, in one or two short sentences. The page puts the way to try again beside it.
 * @param {string} reason */
export function locatorError(reason) {
  if (reason === 'cookies_required') return 'Le site demande votre choix pour les cookies. Faites-le dans son onglet.';
  if (reason === 'challenge') return 'Le site demande une vérification. Faites-la dans son onglet, ou réessayez plus tard.';
  if (reason === 'store_cards_not_ready') return 'Le site n’a pas montré ses magasins. Regardez son onglet.';
  if (reason === 'cancelled') return 'Recherche arrêtée.';
  if (reason === 'skipped') return 'Vous avez continué sans ce magasin.';
  if (reason === 'busy') return 'L’extension est occupée. Attendez qu’elle ait fini.';
  if (reason === 'timeout') return 'Le site n’a pas répondu à temps. Réessayez plus tard.';
  if (reason === 'manual_timeout') return 'L’étape n’a pas été faite en 10 minutes dans l’onglet du magasin.';
  if (reason === 'tab_closed') return 'L’onglet du magasin a été fermé.';
  if (reason === 'invalid_response') return 'La réponse du site n’a pas été comprise. Aucun magasin ajouté.';
  if (reason === 'invalid_job') return 'L’extension a refusé la demande. Vérifiez votre commune, et l’extension dans « Magasins ».';
  if (reason === 'address_changed') return 'Le site ne retrouve plus cette commune.';
  if (reason === 'no_location') return 'Le site ne connaît pas cette commune. Vérifiez le code postal et le nom.';
  if (reason === 'extension_stopped') return 'L’extension s’est arrêtée. Rechargez cette page, puis vérifiez l’extension dans « Magasins ».';
  return 'Le site ou l’extension a arrêté la recherche. Regardez l’onglet du magasin.';
}

/** One explicit request, bounded wait, no retry. Late/unrelated messages cannot replace newer results.
 * @param {import('./extension-probe.js').ProbeHost} win
 * @param {import('./extension-probe.js').ExtensionInfo} extension
 * @param {import('./retailers.js').LocatorTarget} target
 * @param {string} address @param {string | undefined} choice @param {AbortSignal} signal
 * @param {number} [timeout] @param {import('./steps.js').Guide} [guide] @returns {Promise<import('./stores.js').Locations>} */
export function locateStores(win, extension, target, address, choice, signal, timeout = 90000, guide) {
  if (!text(address, 250, MIN_ADDRESS) || (choice !== undefined && !text(choice, 250, MIN_ADDRESS)) ||
      !extension.targets.some(t => t.adapter === target.adapter && t.channel === target.channel)) return Promise.reject(new Error('invalid_request'));
  if (signal.aborted) return Promise.reject(new Error('cancelled'));
  const id = 'stores-' + crypto.randomUUID();
  const envelope = { source: 'pc-app', id, connector_id: 'basket_browser', revision: extension.revision };
  return new Promise((resolve, reject) => {
    let finished = false;
    const cleanup = () => { steps.stop(); win.removeEventListener('message', receive); signal.removeEventListener('abort', cancel); };
    /** @param {string} reason @param {boolean} [notify] */
    const fail = (reason, notify = false) => {
      if (finished) return;
      finished = true; cleanup();
      if (notify) { try { win.postMessage({ ...envelope, type: 'cancel' }, win.location.origin); } catch { /* Already stopped. */ } }
      reject(new Error(reason));
    };
    const cancel = () => fail('cancelled', true);
    /** @param {import('./extension-probe.js').ProbeMessage} event */
    const receive = event => {
      const m = event.data;
      if (event.source !== win || event.origin !== win.location.origin || !record(m) || m.source !== 'pc-ext' ||
          m.connector_id !== envelope.connector_id || m.revision !== extension.revision || m.id !== id || finished) return;
      if (steps.receive(m)) return;
      if (m.type === 'aborted') { fail(m.reason === 'not_ready' && m.stage === 'store-cards' ? 'store_cards_not_ready' : typeof m.reason === 'string' ? m.reason : 'failed'); return; }
      if (m.type !== 'store-locations') return;
      const result = parseLocations(m, target.adapter, target.channel, address);
      if (!result) { fail('invalid_response'); return; }
      finished = true; cleanup(); resolve(result);
    };
    const steps = follow(win, envelope, timeout, fail, guide);
    win.addEventListener('message', receive);
    signal.addEventListener('abort', cancel, { once: true });
    try { win.postMessage({ ...envelope, type: 'locate-stores', adapter: target.adapter, channel: target.channel,
      address: address.trim(), ...(choice === undefined ? {} : { selected_address: choice }), ...(guide ? { guidance: guide.mode } : {}) }, win.location.origin); }
    catch { fail('extension_stopped'); }
  });
}
