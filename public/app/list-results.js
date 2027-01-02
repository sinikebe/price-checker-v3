// @ts-check
/* The shopping list and what is kept of its searches: what is still to search in each store, and what the searches of one
 * item showed, put together. Nothing here asks a shop for anything. No DOM and no storage here, so it can be tested on its own. */
import { productKey } from './by-product.js';
import { freshness } from './freshness.js';
import { itemSearches, listSearches } from './items.js';
import { searchKey, shopKey } from './price-cache.js';
import { shopLook } from './product-search.js';
import { unreadable } from './products.js';
import { codeLinks, referenceId, shopOwn, superseded, withCodes } from './selection.js';

/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./selection.js').Shown} Shown */
/** @typedef {import('./items.js').Item} Item */
/** What is kept of each search, under the name a cache gives it (`searchKey`), for the stores that showed something.
 * @typedef {ReadonlyMap<string, readonly Shown[]>} Kept */
/** What is still to search in one store, in groups that are asked for at once. @typedef {{store: Store, groups: string[][]}} ToSearch */
/** What one store showed for an item. `read` counts the searches of the item that were read there.
 * @typedef {Shown & {read: number}} ItemShown */

/** An answer without a product that can be used is no answer: a former version of the site kept some. @param {Kept} kept @param {string} query @param {Store} store */
const readIn = (kept, query, store) => kept.get(searchKey(query))?.find(shown => shopKey(shown.store) === shopKey(store) && !unreadable(shown.result))?.result;

/** Whether a search was read today in a store: it is not asked for again. A date to come is a clock that was wrong.
 * @param {Kept} kept @param {string} query @param {Store} store @param {number} [now] */
export function readToday(kept, query, store, now = Date.now()) {
  const at = readIn(kept, query, store)?.observedAt;
  return !!at && Date.parse(at) <= now && freshness(at, now).level === 'today';
}

/** Searches cut into groups of `max` at most, each in the first group that has room for it. Two searches that look the same to
 * a shop are never asked for at once: the second one waits for a later group. @param {readonly string[]} queries @param {number} max
 * @returns {string[][]} */
export function grouped(queries, max) {
  const size = Math.max(1, Math.floor(max) || 1);
  /** @type {{queries: string[], looks: Set<string>}[]} */
  const groups = [];
  for (const query of queries) {
    const look = shopLook(query), group = groups.find(({ queries, looks }) => queries.length < size && !looks.has(look));
    if (group) { group.queries.push(query); group.looks.add(look); } else groups.push({ queries: [query], looks: new Set([look]) });
  }
  return groups.map(group => group.queries);
}

/**
 * What a search of the list asks for: store after store, every search of the list that was not read there today, in groups of
 * `max` at most (`grouped`). A store with nothing left is not there. A search that stopped goes on where it was this way.
 * @param {readonly Pick<Item, 'name' | 'words' | 'rules'>[]} list @param {readonly Store[]} stores @param {Kept} kept @param {number} max @param {number} [now]
 * @returns {ToSearch[]}
 */
export function toSearch(list, stores, kept, max, now = Date.now()) {
  const all = [...listSearches(list).values()];
  return stores.flatMap(store => {
    const left = all.filter(query => !readToday(kept, query, store, now));
    return left.length ? [{ store, groups: grouped(left, max) }] : [];
  });
}

/** @param {readonly ToSearch[]} plan */
export const searchCount = plan => plan.reduce((sum, { groups }) => sum + groups.reduce((n, group) => n + group.length, 0), 0);

/** Tells the articles that may have to be proposed something else after an answer, for the numbers that a shop gives itself. One
 * with a product: its number is in the answer, or in the one that the answer replaces. One without: its searches showed such a
 * number, and the answer changed what is past (`moved`).
 * @param {Kept} kept @param {readonly (Shown | undefined)[]} answers @param {boolean} moved
 * @returns {(item: Pick<Item, 'name' | 'words' | 'rules' | 'references'>) => boolean} */
export function touchedBy(kept, answers, moved) {
  /** @param {Shown} shown */
  const own = ({ store, result }) => result.items.map(offer => referenceId(store.brand, offer)).filter(shopOwn);
  const numbers = new Set(answers.flatMap(shown => (shown ? own(shown) : [])));
  return ({ references, ...item }) => numbers.size > 0 && (references.length ? references.some(({ id }) => numbers.has(id))
    : moved && itemSearches(item).some(query => kept.get(searchKey(query))?.some(shown => own(shown).some(id => numbers.has(id)))));
}

/**
 * What the searches of one item showed, as one result for each store: each product once, as it was last read, in the order
 * of the searches then of the site. It goes to `byProduct` and to the results view as the results of one search do.
 * A store is there once one search of the item was read in it, at any date; `read` is under `searches` when some were not.
 * A product that a store shows without its EAN has it when `links` knows it: by default, from these searches and the item itself.
 * @param {Pick<Item, 'name' | 'words' | 'rules'> & Partial<Pick<Item, 'references'>>} item @param {readonly Store[]} stores @param {Kept} kept
 * What a store numbers itself and gave to another product since is not there.
 * @param {ReadonlyMap<string, string>} [known] From `codeLinks`. @param {ReadonlySet<import('./products.js').Offer>} [past] From
 * `superseded`: by default, from these searches.
 * @returns {{searches: number, shown: ItemShown[]}}
 */
export function itemResults(item, stores, kept, known, past) {
  const queries = itemSearches(item), read = stores.map(store => ({ store, results: queries.flatMap(query => readIn(kept, query, store) ?? []) }));
  const all = () => read.flatMap(({ store, results }) => results.map(result => ({ store, result })));
  const links = known ?? codeLinks(all(), item.references), gone = past ?? superseded(all());
  return { searches: queries.length, shown: read.flatMap(({ store, results }) => {
    if (!results.length) return [];
    const observedAt = results.map(result => result.observedAt).sort().at(-1) ?? '';
    /** @type {Map<string, {offer: import('./products.js').Offer, at: string}>} */
    const products = new Map();
    for (const result of results) for (const { at = result.observedAt, ...offer } of withCodes(store.brand, result.items.filter(offer => !gone.has(offer)), links)) {
      const key = productKey(store.brand, offer), known = products.get(key);
      // The place stays the one of the search that showed it first.
      if (!known) products.set(key, { offer, at }); else if (at > known.at) Object.assign(known, { offer, at });
    }
    return [{ store, read: results.length, result: {
      items: [...products.values()].map(({ offer, at }) => (at === observedAt ? offer : { ...offer, at })),
      partial: results.some(result => result.partial), skipped: results.reduce((sum, result) => sum + result.skipped, 0),
      catalogue: results.some(result => result.catalogue), observedAt,
    } }];
  }) };
}
