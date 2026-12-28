// @ts-check
/* The references ticked in the search results, kept from one search to the next with the prices those
 * searches showed. Prices are only ever read while searching: nothing here asks a shop for anything.
 * No DOM and no storage here, so it can be tested on its own. */
import { readHolds } from './quantity.js';
import { productPage } from './retailers.js';
import { MAX_SELECTED, areaOf, brandOf, record, storeId, text } from './stores.js';

/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./products.js').Offer} Offer */
/** @typedef {import('./products.js').Results} Results */
/** The last price one store showed for a reference, with what it holds for: `area` is the delivery destination,
 * `catalogue` a price of the store whose mode was not confirmed. `price` is null when the product was unavailable. `url` is the
 * page of the product there, that older prices do not have.
 * @typedef {{store: string, name: string, channel: import('./retailers.js').Channel, area: string, catalogue: boolean,
 *   price: number | null, unit: string, url?: string, at: string}} SeenPrice */
/** `quantity` is the text of the packaging; `holds`, in the basket, what the visitor said a package holds.
 * @typedef {{id: string, name: string, brand: string, quantity: string, holds?: import('./quantity.js').Holds, prices: SeenPrice[]}} Reference */

/** Where the selection is kept: for this tab, until it is closed. */
export const SELECTION_KEY = 'price-checker.selection';
export const MAX_REFERENCES = 50;
/** One per store that can be chosen, so that no price of a chosen store is ever left out. */
const MAX_PRICES = MAX_SELECTED;

/**
 * GS1 keeps these prefixes for numbers a shop gives itself (counter, fruit, variable weight): two shops may
 * use the same one for two products.
 * @param {string} ean
 */
export function ownNumber(ean) {
  // An 8-digit number stays one when it is written with zeros in front.
  const short = ean.replace(/^0+/, '');
  return short.length <= 8 ? /^[02]/.test(short.padStart(8, '0')) : /^(?:02|04|2)/.test(ean.padStart(14, '0').slice(1));
}

/**
 * What names a product from one search and one store to the next: the retailer's own number when it gives one
 * (Auchan), which stays the same whether or not an EAN comes with it, otherwise the EAN. An EAN that only means
 * something in one shop stays in that shop. Possible EANs never decide.
 * @param {string} brand The retailer. @param {Pick<Offer, 'ean' | 'reference'>} offer
 */
export function referenceId(brand, offer) {
  if (offer.reference) return `${brand}:${offer.reference}`;
  const ean = offer.ean.padStart(14, '0');
  return ownNumber(offer.ean) ? `${brand}:${ean}` : `ean:${ean}`;
}

/**
 * The selection with this offer added, still without a price: `observe` adds those of the results on screen.
 * @param {readonly Reference[]} selection @param {string} brand @param {Offer} offer
 * @returns {readonly Reference[]}
 */
export function addReference(selection, brand, offer) {
  const id = referenceId(brand, offer);
  if (selection.length >= MAX_REFERENCES || selection.some(r => r.id === id)) return selection;
  return [...selection, { id, name: offer.name, brand: offer.brand, quantity: offer.quantity, prices: [] }];
}

/** @param {readonly Reference[]} selection @param {string} id */
export function removeReference(selection, id) {
  return selection.filter(r => r.id !== id);
}

/** What one store shows on screen. @typedef {{store: Store, result: Results}} Shown */
/** @typedef {import('./by-product.js').Product} Product */

/**
 * The selection with everything on screen added, in the order of the page and by the rules of ticking one by one.
 * The same selection when it adds nothing. `left` counts the references that found no room.
 * @param {readonly Reference[]} selection @param {readonly Product[]} products
 * @returns {{selection: readonly Reference[], left: number}}
 */
export function tickAll(selection, products) {
  /** @type {Set<string>} */
  const left = new Set();
  for (const { id, sales: [{ store, offer }] } of products) {
    selection = addReference(selection, store.brand, offer);
    if (!selection.some(r => r.id === id)) left.add(id);
  }
  return { selection, left: left.size };
}

/** The selection without what is on screen: what another search ticked stays.
 * @param {readonly Reference[]} selection @param {readonly Product[]} products */
export function untickAll(selection, products) {
  const ids = new Set(products.map(p => p.id));
  return selection.filter(r => !ids.has(r.id));
}

/** Whether what was read at a date stands against what was read at another. A date to come is a clock that was wrong: it
 * does not hold. @param {string} known @param {string} at @param {number} now */
export const holds = (known, at, now) => known >= at && Date.parse(known) <= now;

/**
 * The selection with the prices one store just showed: a later search that comes across a ticked reference
 * renews its price without asking the shop for more. The same selection when it changes nothing.
 * @param {readonly Reference[]} selection @param {Store} store @param {Results} results @param {number} [now]
 * @returns {readonly Reference[]}
 */
export function observe(selection, store, results, now = Date.now()) {
  const id = storeId(store);
  const offers = new Map(results.items.map(offer => [referenceId(store.brand, offer), offer]));
  let changed = false;
  const next = selection.map(reference => {
    const offer = offers.get(reference.id), known = reference.prices.find(p => p.store === id), at = offer?.at ?? results.observedAt;
    // Results still on screen may be older than the price kept.
    if (!offer || (known && holds(known.at, at, now))) return reference;
    changed = true;
    /** @type {SeenPrice} */
    const seen = { store: id, name: store.name, channel: store.channel,
      area: areaOf(store), catalogue: results.catalogue, price: offer.available ? offer.price : null, unit: offer.available ? offer.unit_price_label : '', url: offer.url, at };
    return { ...reference, prices: [...reference.prices.filter(p => p.store !== id), seen].slice(-MAX_PRICES) };
  });
  return changed ? next : selection;
}

/** The prices of one reference, cheapest first, then the stores where it was unavailable.
 * @param {Reference} reference */
export function sortedPrices(reference) {
  return [...reference.prices].sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity) || a.name.localeCompare(b.name, 'fr'));
}

/** @param {number} count */
export function selectionLabel(count) {
  return count <= 0 ? 'Aucune référence sélectionnée' : count === 1 ? '1 référence sélectionnée' : `${count} références sélectionnées`;
}

/** What is said of the references that the limit kept out. @param {number} left */
export function leftOut(left) {
  return left <= 0 ? '' : `La sélection est limitée à ${MAX_REFERENCES} références : ${left} ${left === 1 ? 'n’a pas été ajoutée' : 'n’ont pas été ajoutées'}.`;
}

/** @param {unknown} value @returns {SeenPrice | null} */
function parsePrice(value) {
  if (!record(value) || !text(value.store, 2500) || !text(value.name, 250) || (value.channel !== 'drive' && value.channel !== 'delivery') ||
      !text(value.area, 120, 0) || typeof value.catalogue !== 'boolean' || !text(value.unit, 100, 0) || !text(value.at, 40) || Number.isNaN(Date.parse(value.at)) ||
      (value.price !== null && (typeof value.price !== 'number' || !Number.isFinite(value.price) || value.price <= 0 || value.price >= 10000))) return null;
  const url = productPage(brandOf(value.store), value.url);
  return { store: value.store, name: value.name, channel: value.channel, area: value.area, catalogue: value.catalogue, price: value.price, unit: value.unit, ...(url && { url }), at: value.at };
}

/** The saved selection. Anything unreadable, malformed or repeated is dropped, never thrown.
 * @param {string | null} raw @returns {Reference[]} */
export function parseReferences(raw) {
  try { return readReferences(JSON.parse(raw ?? '[]')); } catch { return []; }
}

/** References read back from storage, field by field. @param {unknown} value @returns {Reference[]} */
export function readReferences(value) {
  if (!Array.isArray(value)) return [];
  /** @type {Map<string, Reference>} */
  const references = new Map();
  for (const item of value) {
    if (references.size >= MAX_REFERENCES) break;
    if (!record(item) || !text(item.id, 60) || references.has(item.id) || !text(item.name, 250) || !text(item.brand, 150, 0) ||
        !text(item.quantity, 100, 0) || !Array.isArray(item.prices)) continue;
    /** @type {Map<string, SeenPrice>} */
    const prices = new Map();
    for (const price of item.prices.slice(0, MAX_PRICES).map(parsePrice)) if (price) prices.set(price.store, price);
    const holds = readHolds(item.holds);
    references.set(item.id, { id: item.id, name: item.name, brand: item.brand, quantity: item.quantity, ...(holds && { holds }), prices: [...prices.values()] });
  }
  return [...references.values()];
}
