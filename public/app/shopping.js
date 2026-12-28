// @ts-check
/* « Mes courses »: what to take in each store of a way to buy the list. What is ticked there is said of the article itself
 * (`taken`), whatever the store: once it is in the trolley, nobody has to buy it elsewhere. */
import { splitBasket } from './split.js';
import { storeId } from './stores.js';
import { basketTotals } from './totals.js';

/** @typedef {import('./totals.js').Article} Article */
/** @typedef {import('./totals.js').Line} Line */
/** @typedef {import('./stores.js').Store} Store */
/** What to take in one store. @typedef {{store: Store, lines: Line[], cents: number, about: boolean}} Trip */
/** @typedef {{trips: Trip[], missing: import('./split.js').Left[], count: number, cents: number}} Plan */

/** The address of the shopping in these stores, for a link. Each identity is encoded, then the whole once more: the shell
 * decodes it once. @param {readonly Store[]} stores */
export const coursesRoute = stores => `#courses=${encodeURIComponent(stores.map(store => encodeURIComponent(storeId(store))).join(' '))}`;

/** The stores an address names, among those the visitor chose; null when it names none, one that is not chosen any more, or
 * one twice. @param {string} param As the shell gives it. @param {readonly Store[]} stores @returns {Store[] | null} */
export function routeStores(param, stores) {
  /** @type {Store[]} */
  const named = [];
  for (const part of param.split(' ').filter(Boolean)) {
    let id = part;
    try { id = decodeURIComponent(part); } catch { return null; }
    const store = stores.find(other => storeId(other) === id);
    if (!store || named.includes(store)) return null;
    named.push(store);
  }
  return named.length ? named : null;
}

/** Each article where it costs the least among these stores, store by store, the one with the most articles first.
 * @param {readonly Article[]} items @param {readonly Store[]} stores @param {readonly Store[]} [chosen] All those of the visitor: what is
 * counted for an article without a quantity rests on them, as it does in « Où acheter ». @returns {Plan} */
export function plan(items, stores, chosen = stores) {
  const here = new Set(stores.map(storeId)), totals = items.length ? basketTotals(items, chosen).filter(({ store }) => here.has(storeId(store))) : [];
  const { parts, missing, count, cents } = splitBasket(items, totals, new Set());
  return { trips: parts.map(({ total: { store }, picks, cents: sum }) => ({ store, lines: picks.map(({ line }) => line), cents: sum, about: picks.some(({ line }) => !!line.content?.about) })), missing, count, cents };
}
