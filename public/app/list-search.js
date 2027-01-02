// @ts-check
/* The search of a shopping list. The stores of one retailer are searched one after the other, never two at once: the tab of a shop
 * serves for all its searches before the next one opens. Different retailers are searched at the same time, when the extension can. Every answer is handed over as soon as it comes, unless it says nothing: it is then still to ask. Nothing is tried twice: a store that fails keeps its reason and
 * the next one goes on. No DOM and no storage here. */
import { findBatch, findProducts } from './product-search.js';
import { unreadable } from './products.js';

/** @typedef {import('./stores.js').Store} Store */
/** Where the search is: which store, and which of its searches is being read.
 * @typedef {{shop: number, shops: number, store: Store, search: number, searches: number, query: string}} Progress */
/** What became of one store: how many of the searches asked were read, and why the others were not. `unreadable` is for
 * products shown without one that can be used, `not_reached` for a store that the search stopped before. @typedef {{store: Store, asked: number, read: number, reason: string, reused?: number}} Outcome */

/** What ends the whole search: the visitor stopped it, here or in the tab of the shop, or the extension cannot take the rest. */
const ENDS = ['cancelled', 'busy', 'extension_stopped'];

/** The plan as it is searched: what is in one line goes one after the other, and the lines go at the same time. One line for each
 * retailer, or a single one. @template {{store: Store}} T @param {readonly T[]} plan @param {boolean} together @returns {[number, T][][]} */
export function lanes(plan, together) {
  /** @type {Map<string, [number, T][]>} */
  const lines = new Map();
  for (const [at, one] of plan.entries()) {
    const key = together ? one.store.brand : '', line = lines.get(key);
    if (line) line.push([at, one]); else lines.set(key, [[at, one]]);
  }
  return [...lines.values()];
}

/**
 * @param {import('./extension-probe.js').ProbeHost} win @param {import('./extension-probe.js').ExtensionInfo} extension
 * @param {readonly import('./list-results.js').ToSearch[]} plan What to search, from `toSearch`. An extension that takes one search
 * at a time gets them in the same order.
 * @param {AbortSignal} signal Stops it: what was read stays.
 * @param {{result: (store: Store, query: string, result: import('./products.js').Results) => void, progress?: (at: Progress) => void,
 *   guide?: (store: Store) => import('./steps.js').Guide | undefined, end?: (outcome: Outcome) => void}} hooks `guide` is asked at each
 *   store, `end` is told what became of it. With several retailers at once, `progress` tells of one store or the other: `shop` is its place in the plan.
 * @param {number} [timeout] @param {boolean} [together] Whether different retailers are searched at the same time. @returns {Promise<Outcome[]>} One for each store of the plan, in its order.
 */
export async function searchList(win, extension, plan, signal, hooks, timeout, together = false) {
  /** @type {Outcome[]} */
  const outcomes = plan.map(({ store, groups }) => ({ store, asked: groups.flat().length, read: 0, reason: 'not_reached' }));
  // What ends the search in one shop ends it in the others too.
  const all = new AbortController(), halt = () => all.abort(), lines = lanes(plan, together);
  if (signal.aborted) return outcomes;
  signal.addEventListener('abort', halt, { once: true });
  /** @param {number} at @param {import('./list-results.js').ToSearch} what @returns {Promise<boolean>} Whether the line goes on. */
  const one = async (at, { store, groups }) => {
    const outcome = outcomes[at], queries = groups.flat(), guide = hooks.guide?.(store);
    const read = new Set();
    const tell = () => hooks.progress?.({ shop: at + 1, shops: plan.length, store, search: Math.min(read.size + 1, outcome.asked), searches: outcome.asked,
      query: queries.find(query => !read.has(query)) ?? queries.at(-1) ?? '' });
    /** @param {string} query @param {import('./products.js').Results} result */
    const got = (query, result) => {
      read.add(query);
      // Not « nothing found », which would be kept until tomorrow.
      if (unreadable(result)) { tell(); return; }
      outcome.read++;
      if (result.fromManual) outcome.reused = (outcome.reused ?? 0) + 1;
      // What the page does with an answer never stops the search.
      try { hooks.result(store, query, result); } catch { /* It is read all the same. */ }
      tell();
    };
    tell();
    try {
      for (const group of groups) {
        if (extension.batch) await findBatch(win, extension, store, group, all.signal, (index, result) => got(group[index], result), timeout, guide, true);
        else for (const query of group) got(query, await findProducts(win, extension, store, query, all.signal, timeout, guide, true));
      }
      outcome.reason = outcome.read < read.size ? 'unreadable' : '';
    } catch (error) {
      outcome.reason = error instanceof Error ? error.message : 'failed';
    }
    hooks.end?.(outcome);
    if (!ENDS.includes(outcome.reason)) return true;
    // Busy with this retailer, because of another page: the others can go on.
    if (outcome.reason !== 'busy') halt();
    return false;
  };
  try {
    await Promise.all(lines.map(async line => {
      for (const [at, what] of line) if (all.signal.aborted || !await one(at, what)) break;
      // The visitor stopped nothing: the other stores of a retailer that is busy are to be tried again too.
      if (together && !all.signal.aborted && line.some(([at]) => outcomes[at].reason === 'busy')) for (const [at] of line) if (outcomes[at].reason === 'not_reached') outcomes[at].reason = 'busy';
    }));
  } finally { signal.removeEventListener('abort', halt); halt(); }
  return outcomes;
}

/** @param {number} count */
const searches = count => `${count} recherche${count > 1 ? 's' : ''}`;

/** How many searches were read, of how many. @param {number} read @param {number} asked */
export function readLabel(read, asked) {
  const lot = read ? `${searches(read)} faite${read > 1 ? 's' : ''}` : 'aucune recherche faite';
  return read === asked ? lot : `${lot} sur ${asked}`;
}

/** Whether a store was left by the visitor, here or in the tab of the shop, or never reached: it is still to read, and
 * nothing failed. @param {string} reason */
export const leftToRead = reason => reason === 'cancelled' || reason === 'not_reached';

/** The text of a step without the count that the extension puts in front of it: it counts the searches of one request, where
 * the page counts those of the whole store. What is left starts with a capital letter. Empty when the step says nothing else. @param {string} text */
export const stepText = text => text.replace(/^\s*recherche\s+\d+\s+sur\s+\d+\s*[.:·,;–—-]*\s*(.?)/isu, (_, first) => first.toUpperCase());
