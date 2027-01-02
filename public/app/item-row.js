// @ts-check
/* What the line of an article says in the list: its price where it costs the least, or what is missing to have one. No DOM and
 * no storage here, so it can be tested on its own. */
import { itemSearches } from './items.js';
import { needLabel } from './quantity.js';
import { searchKey } from './price-cache.js';
import { basketTotals, better } from './totals.js';

/** @typedef {import('./items.js').Item} Item */
/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./totals.js').Line} Line */
/** Where a search is: how many of its stores are done, and those being searched, one for each retailer at most. `queries` are those it makes, `now` the ones
 * being read, as a cache names them.
 * @typedef {{shops: number, done: number, active: readonly Store[], queries: ReadonlySet<string>, now: ReadonlySet<string>}} Running */
/** What the site found for an article: how many products suit it, among how many, and whether it could not tell which to propose.
 * @typedef {{count: number, products: number, doubt: boolean, answered: number}} Found */
/** `priced` has a price; `choose` waits for the visitor; `none` found nothing; `searching` and `waiting` are in the search under way;
 * `new` was never searched; `elsewhere` has no price in the chosen stores; `content` has one that cannot be counted before the visitor
 * says what a package holds; `unit` is sold in another unit than the quantity wanted, `unavailable` is not on sale.
 * @typedef {'priced' | 'choose' | 'none' | 'searching' | 'waiting' | 'new' | 'elsewhere' | 'content' | 'unit' | 'unavailable'} State */
/** @typedef {{state: State, need: string, product: string, proposed: boolean, packs: number, count: number, cents: number | null, store: Store | null, at: string}} Row */

/** Where a search is, in a few words; empty before the first store. @param {Running} running @param {(store: Store) => string} nameOf */
export function searchPlace({ shops, done, active }, nameOf) {
  const [only] = active;
  if (active.length === 1) return `Magasin ${done + 1} sur ${shops}\u00a0: ${nameOf(only)}`;
  const over = `${done} ${active.length ? '' : done > 1 ? 'magasins ' : 'magasin '}fini${done > 1 ? 's' : ''} sur ${shops}`;
  return active.length ? `${active.length} magasins en cours, ${over}` : done ? over : '';
}

/** Where an article costs the least, as « Où acheter » counts it.
 * @param {Item} item @param {readonly Store[]} stores @returns {{store: Store, line: Line} | null} */
export function cheapestLine(item, stores) {
  /** @type {{store: Store, line: Line} | null} */
  let low = null;
  for (const { store, lines: [line] } of basketTotals([item], stores)) if (line && better(line, low?.line)) low = { store, line };
  return low;
}

/** Why the products of an article have no price that counts: what tells the most among the stores. @param {Item} item @param {readonly Store[]} stores
 * @returns {State} */
function uncounted(item, stores) {
  /** @type {import('./totals.js').Missing | undefined} */
  let why;
  for (const { missing: [one] } of basketTotals([item], stores)) if (one && better(one, why)) why = one;
  return why?.why === 'content' || why?.why === 'unit' || why?.why === 'unavailable' ? why.why : 'elsewhere';
}

/** @param {Item} item @param {{stores: readonly Store[], found: {get: (id: string) => Found | undefined}, running: Running | null}} seen What was found is only asked for
 * when there is no price to show: it takes some time to work out.
 * @returns {Row} */
export function rowOf(item, { stores, found, running }) {
  const best = cheapestLine(item, stores), known = best ? undefined : found.get(item.id), need = item.need ? needLabel(item.need) : '';
  const asked = running ? itemSearches(item).map(searchKey).filter(key => running.queries.has(key)) : [];
  /** @param {State} state @returns {Row} */
  const row = state => ({ state, need, product: best?.line.reference.name ?? '', proposed: !item.chosen && !!best, packs: best?.line.count ?? 0, count: known?.count ?? 0,
    cents: best?.line.cents ?? null, store: best?.store ?? null, at: best?.line.seen.at ?? '' });
  if (best) return row('priced');
  if (running && asked.some(key => running.now.has(key))) return row('searching');
  // What the visitor chose is never asked for again as if nothing were chosen.
  const why = item.references.length && !asked.length ? uncounted(item, stores) : 'elsewhere';
  if (item.references.length && !asked.length && (item.chosen || why !== 'elsewhere')) return row(why);
  if (known?.products) return row('choose');
  if (asked.length) return row('waiting');
  if (item.references.length) return row('elsewhere');
  return row(known ? 'none' : 'new');
}
