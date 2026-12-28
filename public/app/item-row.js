// @ts-check
/* What the line of an article says in the list: its price where it costs the least, or what is missing to have one. No DOM and
 * no storage here, so it can be tested on its own. */
import { itemSearches } from './items.js';
import { needLabel, unitPrice } from './quantity.js';
import { searchKey } from './price-cache.js';
import { basketTotals, better } from './totals.js';

/** @typedef {import('./items.js').Item} Item */
/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./totals.js').Line} Line */
/** Where a search is. `queries` are those it makes, `now` the one being read, as a cache names them.
 * @typedef {{shop: number, shops: number, store: Store | null, query: string, search: number, searches: number, queries: ReadonlySet<string>, now: string}} Running */
/** What the site found for an article: how many products suit it, among how many, and whether it could not tell which to propose.
 * @typedef {{count: number, products: number, doubt: boolean, answered: number}} Found */
/** `priced` has a price; `choose` waits for the visitor; `none` found nothing; `searching` and `waiting` are in the search under way;
 * `new` was never searched; `elsewhere` has no price in the chosen stores; `content` has one that cannot be counted before the visitor
 * says what a package holds; `unit` is sold in another unit than the quantity wanted, `unavailable` is not on sale.
 * @typedef {'priced' | 'choose' | 'none' | 'searching' | 'waiting' | 'new' | 'elsewhere' | 'content' | 'unit' | 'unavailable'} State */
/** @typedef {{state: State, need: string, product: string, proposed: boolean, count: number, cents: number | null, store: Store | null, at: string}} Row */

/** Where an article costs the least: for the quantity wanted, otherwise by the kilogram, the litre or the piece when that compares.
 * @param {Item} item @param {readonly Store[]} stores @returns {{store: Store, line: Line} | null} */
export function cheapestLine(item, stores) {
  const lines = basketTotals([item], stores).flatMap(({ store, lines: [line] }) => (line ? [{ store, line }] : []));
  const each = lines.map(({ line }) => unitPrice(line.seen.unit)), [first] = each;
  const compare = (!item.need || item.need.unit === 'pack') && !!first && each.every(by => by?.unit === first.unit);
  /** @param {number} at */
  const worth = at => { const by = each[at]; return compare && by ? by.price / by.per : lines[at].line.cents; };
  const [best] = lines.map((one, at) => ({ one, worth: worth(at) })).sort((a, b) => a.worth - b.worth);
  return best?.one ?? null;
}

/** Why the products of an article have no price that counts: what tells the most among the stores. @param {Item} item @param {readonly Store[]} stores
 * @returns {State} */
function uncounted(item, stores) {
  /** @type {import('./totals.js').Missing | undefined} */
  let why;
  for (const { missing: [one] } of basketTotals([item], stores)) if (one && better(one, why)) why = one;
  return why?.why === 'content' || why?.why === 'unit' || why?.why === 'unavailable' ? why.why : 'elsewhere';
}

/** @param {Item} item @param {{stores: readonly Store[], found: ReadonlyMap<string, Found>, running: Running | null}} seen
 * @returns {Row} */
export function rowOf(item, { stores, found, running }) {
  const best = cheapestLine(item, stores), known = found.get(item.id), need = item.need ? needLabel(item.need) : '';
  const asked = running ? itemSearches(item).map(searchKey).filter(key => running.queries.has(key)) : [];
  /** @param {State} state @returns {Row} */
  const row = state => ({ state, need, product: best?.line.reference.name ?? '', proposed: !item.chosen && !!best, count: known?.count ?? 0,
    cents: best?.line.cents ?? null, store: best?.store ?? null, at: best?.line.seen.at ?? '' });
  if (best) return row('priced');
  if (running && asked.includes(running.now)) return row('searching');
  // What the visitor chose is never asked for again as if nothing were chosen.
  const why = item.references.length && !asked.length ? uncounted(item, stores) : 'elsewhere';
  if (item.references.length && !asked.length && (item.chosen || why !== 'elsewhere')) return row(why);
  if (known?.products) return row('choose');
  if (asked.length) return row('waiting');
  if (item.references.length) return row('elsewhere');
  return row(known ? 'none' : 'new');
}
