// @ts-check
/* The search of a shopping list: store after store, so that the tab of a shop serves for all its searches before the next
 * one opens. Every answer is handed over as soon as it comes. Nothing is tried twice: a store that fails keeps its reason and
 * the next one goes on. No DOM and no storage here. */
import { findBatch, findProducts } from './product-search.js';

/** @typedef {import('./stores.js').Store} Store */
/** Where the search is: which store, and which of its searches is being read.
 * @typedef {{shop: number, shops: number, store: Store, search: number, searches: number, query: string}} Progress */
/** What became of one store: how many of the searches asked were read, and why the others were not. `not_reached` is for a
 * store that the search stopped before. @typedef {{store: Store, asked: number, read: number, reason: string}} Outcome */

/** What ends the whole search: the visitor stopped it, here or in the tab of the shop, or the extension cannot take the rest. */
const ENDS = ['cancelled', 'busy', 'extension_stopped'];

/**
 * @param {import('./extension-probe.js').ProbeHost} win @param {import('./extension-probe.js').ExtensionInfo} extension
 * @param {readonly import('./list-results.js').ToSearch[]} plan What to search, from `toSearch`. An extension that takes one search
 * at a time gets them in the same order.
 * @param {AbortSignal} signal Stops it: what was read stays.
 * @param {{result: (store: Store, query: string, result: import('./products.js').Results) => void, progress?: (at: Progress) => void,
 *   guide?: (store: Store) => import('./steps.js').Guide | undefined, end?: (outcome: Outcome) => void}} hooks `guide` is asked at each
 *   store, `end` is told what became of it.
 * @param {number} [timeout] @returns {Promise<Outcome[]>} One for each store of the plan, in its order.
 */
export async function searchList(win, extension, plan, signal, hooks, timeout) {
  const outcomes = plan.map(({ store, groups }) => ({ store, asked: groups.flat().length, read: 0, reason: 'not_reached' }));
  for (const [at, { store, groups }] of plan.entries()) {
    if (signal.aborted) break;
    const outcome = outcomes[at], queries = groups.flat(), guide = hooks.guide?.(store);
    const tell = () => hooks.progress?.({ shop: at + 1, shops: plan.length, store, search: Math.min(outcome.read + 1, outcome.asked), searches: outcome.asked,
      query: queries[Math.min(outcome.read, outcome.asked - 1)] });
    /** @param {string} query @param {import('./products.js').Results} result */
    const got = (query, result) => {
      outcome.read++;
      // What the page does with an answer never stops the search.
      try { hooks.result(store, query, result); } catch { /* It is read all the same. */ }
      tell();
    };
    tell();
    try {
      for (const group of groups) {
        if (extension.batch) await findBatch(win, extension, store, group, signal, (index, result) => got(group[index], result), timeout, guide);
        else for (const query of group) got(query, await findProducts(win, extension, store, query, signal, timeout, guide));
      }
      outcome.reason = '';
    } catch (error) {
      outcome.reason = error instanceof Error ? error.message : 'failed';
    }
    hooks.end?.(outcome);
    if (ENDS.includes(outcome.reason)) break;
  }
  return outcomes;
}

/** @param {number} count */
const searches = count => `${count} recherche${count > 1 ? 's' : ''}`;

/** How many searches were read, of how many. @param {number} read @param {number} asked */
export function readLabel(read, asked) {
  const lot = read ? `${searches(read)} lue${read > 1 ? 's' : ''}` : 'aucune recherche lue';
  return read === asked ? lot : `${lot} sur ${asked}`;
}

/** Whether a store was left by the visitor, here or in the tab of the shop, or never reached: it is still to read, and
 * nothing failed. @param {string} reason */
export const leftToRead = reason => reason === 'cancelled' || reason === 'not_reached';

/** How many stores did not read everything for another reason than a stop. @param {readonly Outcome[]} outcomes */
export const failures = outcomes => outcomes.filter(outcome => outcome.reason && !leftToRead(outcome.reason)).length;

/** What a search of the list says at its end, never more than what is known: what was read, and where some is missing.
 * @param {readonly Outcome[]} outcomes */
export function listEnd(outcomes) {
  const read = outcomes.reduce((sum, outcome) => sum + outcome.read, 0), asked = outcomes.reduce((sum, outcome) => sum + outcome.asked, 0);
  const missing = failures(outcomes), said = `${readLabel(read, asked)}.`, why = missing ? ` ${endNote(missing)}\u00a0: la raison est sous ${missing === 1 ? 'son' : 'leur'} nom.` : '';
  if (outcomes.some(outcome => leftToRead(outcome.reason))) return `Recherche arrêtée\u00a0: ${said} Ce qui a été lu est gardé.${why}`;
  return `Recherche terminée\u00a0: ${said}${why}`;
}

/** The same in a few words, for the bar at the bottom. @param {number} missing The stores where something failed. */
export const endNote = missing => (missing === 1 ? 'Un magasin n’a pas tout lu' : `${missing} magasins n’ont pas tout lu`);

/** The text of a step without the count that the extension puts in front of it: it counts the searches of one request, where
 * the page counts those of the whole store. What is left starts with a capital letter. Empty when the step says nothing else. @param {string} text */
export const stepText = text => text.replace(/^\s*recherche\s+\d+\s+sur\s+\d+\s*[.:·,;–—-]*\s*(.?)/isu, (_, first) => first.toUpperCase());
