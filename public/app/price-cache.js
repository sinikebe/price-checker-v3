// @ts-check
/* What a search showed, cut into what a cache keeps: for each store, the list of the products it gave, and the last price
 * read for each of them. A price belongs to its product in its store, not to the search: a later one renews it wherever it
 * shows. These entries say nothing of the visitor nor of their basket, so that a cache other than this device could hold them
 * too, and keep several dates of a price where the device keeps the last. No DOM and no storage here. */
import { productKey } from './by-product.js';
import { readResults } from './products.js';
import { areaOf, record } from './stores.js';
import { normalize } from './text.js';

/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./products.js').Results} Results */
/** The products a store gave for a search, in the order of its site. @typedef {{products: string[], partial: boolean, skipped: number, catalogue: boolean, at: string}} List */
/** What a store asked for a product, and when. @typedef {{offer: import('./products.js').Offer, catalogue: boolean, at: string}} Price */

/** What names a search, however it was typed. @param {string} query */
export const searchKey = query => normalize(query).replace(/\s+/g, ' ');

/** What names a store in the cache. A retailer may give one identity to all the places it delivers to. @param {Store} store */
export const shopKey = store => JSON.stringify([store.brand, store.channel, store.key, areaOf(store)]);

/** @param {Store} store @param {Results} result @returns {{list: List, prices: Map<string, Price>}} */
export function toEntries(store, { items, partial, skipped, catalogue, observedAt }) {
  /** @type {Map<string, Price>} */
  const prices = new Map();
  for (const { at = observedAt, ...offer } of items) prices.set(productKey(store.brand, offer), { offer, catalogue, at });
  return { list: { products: [...prices.keys()], partial, skipped, catalogue, at: observedAt }, prices };
}

/** The results that these entries make, checked by the rules of what the extension sends: whatever holds them is not trusted.
 * Null when they cannot be read. @param {Store} store @param {unknown} list @param {readonly unknown[]} prices Those of its products.
 * @returns {Results | null} */
export function fromEntries(store, list, prices) {
  if (!record(list)) return null;
  const known = prices.filter(record);
  return readResults({
    items: known.map(({ offer, at }) => (record(offer) ? { ...offer, at } : null)), skipped: list.skipped, observedAt: list.at,
    partial: list.partial === true || known.length < prices.length, catalogue: list.catalogue === true || known.some(price => price.catalogue === true),
  }, store);
}
