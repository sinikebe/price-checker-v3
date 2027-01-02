// @ts-check
/* The steps of a request: what the extension is doing, and what it waits for the visitor to do in the shop's tab.
 * Shared by the product search and the settings pane. The extension writes them; nothing here is about a shop.
 * No DOM here, so it can be tested on its own. */
import { text } from './stores.js';

/** @typedef {'auto' | 'manual'} Mode */
/** @typedef {{seq: number, state: 'running' | 'waiting', text: string, why: string}} Step */
/** What the visitor can ask for during a step.
 * @typedef {{showTab: () => void, leave: () => void}} Actions */
/** For an extension that announces its steps: who acts on the shop's site, and what the page does with each step.
 * @typedef {{mode: Mode, onStep: (step: Step, actions: Actions) => void}} Guide */

/** The extension waits 10 minutes for the visitor. This is a little more, in case it stops answering. */
export const WAITING_LIMIT = 11 * 60_000;
/** How long the extension has to leave a shop, once asked to, before the next one is searched. */
export const LEAVING_LIMIT = 3000;

export const WHY = { chosen: 'mode manuel', challenge: 'vérification demandée', cookies: 'cookies', dialog: 'fenêtre ouverte',
  not_found: 'élément introuvable', timeout: 'délai dépassé', unexpected_page: 'page inattendue' };
const STOPS = { ...WHY, cancelled: 'recherche annulée', skipped: 'magasin passé', manual_timeout: 'étape non terminée en 10 minutes', tab_closed: 'onglet fermé',
  store_unavailable: 'magasin indisponible sur le site', context_changed: 'choix du magasin rouvert ou changé', context_unconfirmed: 'magasin non confirmé',
  address_changed: 'adresse non retrouvée', no_location: 'ville non proposée', store_cards_not_ready: 'liste des magasins non confirmée',
  extension_stopped: 'extension arrêtée', site_error: 'erreur du site', interaction_required: 'action nécessaire sur le site', not_ready: 'page non prête',
  cookies_required: 'bandeau de cookies', wrong_store: 'autre magasin sur le site', carrefour_selection: 'magasin à choisir sur le site', busy: 'extension occupée',
  unsupported: 'magasin ou mode non pris en charge', invalid_response: 'réponse inexploitable', unreadable: 'aucun prix utilisable', invalid_job: 'demande refusée par l’extension' };

/** Why a request ended without an answer, in the detail of the search. An unknown reason is only kept if it is a plain code.
 * @param {string} reason */
export function stopLabel(reason) {
  return 'Arrêt : ' + (Object.hasOwn(STOPS, reason) ? STOPS[/** @type {keyof STOPS} */ (reason)] : /^[a-z_]{1,40}$/.test(reason) ? reason : 'erreur');
}

/** Copies only the known fields of a step. One that is not newer than the last, or that shows no letter nor digit, is left out.
 * @param {Record<string, unknown>} m @param {number} last @returns {Step | null} */
export function parseStep(m, last) {
  if (typeof m.seq !== 'number' || !Number.isSafeInteger(m.seq) || m.seq <= last ||
      (m.state !== 'running' && m.state !== 'waiting') || !text(m.text, 200) ||
      !/(?!\p{Default_Ignorable_Code_Point})[\p{L}\p{N}]/u.test(m.text)) return null;
  return { seq: m.seq, state: m.state, text: m.text,
    why: m.state === 'waiting' && typeof m.why === 'string' && Object.hasOwn(WHY, m.why) ? m.why : '' };
}

/** The last word of the extension on a request. It is free again by then: it closed the tab of the shop first. */
const LAST = ['aborted', 'search-results', 'search-done', 'store-locations'];

/** Follows one request: its steps and its time limit. The limit is set aside while the extension waits for the visitor,
 * and starts again in full when the extension goes on. A request that ends before the extension is done with it cancels it, then
 * waits for its last word, `LEAVING_LIMIT` at most: the extension refuses the next store as long as it is busy with this one.
 * @param {import('./extension-probe.js').ProbeHost} win @param {Record<string, unknown>} envelope @param {number} timeout
 * @param {(reason: string) => void} fail Ends the request. @param {Guide} [guide]
 * @param {boolean} [lasting] For a request whose length is not known before, like one that reads every page of the results: each step that says
 * something new then gives the rest the whole time again. */
export function follow(win, envelope, timeout, fail, guide, lasting = false) {
  let seq = 0, waiting = false, said = '';
  /** Why the shop is being left, once it is. */
  let leaving = '';
  const expire = () => { if (leaving) fail(leaving); else leave('timeout'); };
  let timer = win.setTimeout(expire, timeout);
  /** @param {number} delay */
  const limit = delay => { win.clearTimeout(timer); timer = win.setTimeout(expire, delay); };
  /** @param {string} type */
  const send = type => { try { win.postMessage({ ...envelope, type }, win.location.origin); } catch { /* Already stopped. */ } };
  /** @param {string} reason */
  const leave = reason => { if (!leaving) { leaving = reason; send('cancel'); limit(LEAVING_LIMIT); } };
  const actions = { showTab: () => send('show-tab'), leave: () => leave('skipped') };
  return {
    leave,
    stop: () => win.clearTimeout(timer),
    /** A part of the answer came: the rest has the whole time again. */
    again: () => { if (!waiting && !leaving) limit(timeout); },
    /** @param {Record<string, unknown>} m @returns {boolean} Whether there is nothing else to do with this message. */
    receive(m) {
      // Whatever it holds, what comes now is too late.
      if (leaving) { if (LAST.includes(String(m.type))) fail(leaving); return true; }
      if (m.type !== 'step') return false;
      const step = guide ? parseStep(m, seq) : null;
      if (!guide || !step) return true;
      seq = step.seq;
      if (step.state === 'waiting') limit(WAITING_LIMIT); else if (waiting || (lasting && step.text !== said)) limit(timeout);
      said = step.text;
      waiting = step.state === 'waiting';
      guide.onStep(step, actions);
      return true;
    },
  };
}
