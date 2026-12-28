// @ts-check
/* The results of the stores put together product by product: a product that several stores show is there once,
 * with what each of them asks for it. No DOM here, so it can be tested on its own. */
import { UNITS, unitPrice } from './quantity.js';
import { BRANDS } from './retailers.js';
import { codeLinks, referenceId, withCodes } from './selection.js';
import { areaOf, storeId } from './stores.js';

/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./products.js').Offer} Offer */
/** What one store shows of a product, and when it was read. @typedef {{store: Store, offer: Offer, at: string}} Sale */
/** `id` is what a tick keeps, `key` what tells the product from the others on screen, `sales` follows the order of the stores.
 * @typedef {{id: string, key: string, sales: Sale[]}} Product */
/** `cents` is null when it is unavailable. `rank` says how the price compares, and is empty when there is nothing to
 * compare it with; `more` is what it costs above the lowest price, in cents.
 * @typedef {Sale & {cents: number | null, rank: '' | 'same' | 'best' | 'more', more: number}} Compared */

/** What tells a product from the others of a retailer. A number that a shop gives itself may name two products in two stores
 * of one retailer: the name has to be the same too. @param {string} brand The retailer. @param {Offer} offer */
export function productKey(brand, offer) {
  const id = referenceId(brand, offer);
  return offer.reference || id.startsWith('ean:') ? id : `${id} ${offer.name.toLowerCase()}`;
}

/**
 * `shared` holds the products of several stores: those of the most stores first, then in the order of the sites.
 * `alone` holds the others under their store, in the order of its site. A product that one of them shows without its EAN goes with
 * the one that has it, under the same number of the retailer.
 * @param {readonly import('./selection.js').Shown[]} shown
 * @returns {{shared: Product[], alone: {store: Store, products: Product[]}[]}}
 */
export function byProduct(shown) {
  /** @type {Map<string, Product & {place: number}>} */
  const products = new Map(), links = codeLinks(shown);
  for (const { store, result } of shown) withCodes(store.brand, result.items, links).forEach((offer, place) => {
    const key = productKey(store.brand, offer), sale = { store, offer, at: offer.at ?? result.observedAt };
    const known = products.get(key);
    if (!known) products.set(key, { id: referenceId(store.brand, offer), key, sales: [sale], place });
    // Named twice by one store: the last one, whose price is also the one a tick keeps.
    else if (known.sales.at(-1)?.store === store) known.sales[known.sales.length - 1] = sale;
    else { known.sales.push(sale); known.place = Math.min(known.place, place); }
  });
  const all = [...products.values()];
  return {
    shared: all.filter(p => p.sales.length > 1).sort((a, b) => b.sales.length - a.sales.length || a.place - b.place),
    alone: shown.map(({ store }) => ({ store, products: all.filter(p => p.sales.length === 1 && p.sales[0].store === store) })).filter(s => s.products.length),
  };
}

/**
 * The products from the lowest price for a kilogram, a litre or a piece to the highest, each by the store that asks the least.
 * The three are never compared with one another: `units` says in which order they follow, the one of the most products first.
 * `by` tells which one places a product. The `without` last ones have no such price and keep the order they had.
 * @param {readonly Product[]} products
 * @returns {{products: Product[], units: import('./quantity.js').Unit[], by: Map<string, import('./quantity.js').Unit>, without: number}}
 */
export function byUnitPrice(products) {
  const all = products.map(product => {
    /** @type {Map<import('./quantity.js').Unit, number>} */
    const lowest = new Map();
    for (const { offer } of product.sales) {
      const by = offer.available ? unitPrice(offer.unit_price_label) : null;
      if (by) lowest.set(by.unit, Math.min(lowest.get(by.unit) ?? Infinity, by.price / by.per));
    }
    return { product, lowest };
  });
  /** @param {import('./quantity.js').Unit} unit */
  const count = unit => all.filter(({ lowest }) => lowest.has(unit)).length;
  const order = [...UNITS].sort((a, b) => count(b) - count(a));
  const groups = order.map(unit => ({ unit, own: all.filter(({ lowest }) => order.find(u => lowest.has(u)) === unit).sort((a, b) => (a.lowest.get(unit) ?? 0) - (b.lowest.get(unit) ?? 0)) })).filter(({ own }) => own.length);
  const last = all.filter(({ lowest }) => !lowest.size);
  return { products: [...groups.flatMap(({ own }) => own), ...last].map(({ product }) => product), units: groups.map(({ unit }) => unit),
    by: new Map(groups.flatMap(({ unit, own }) => own.map(({ product }) => [product.key, unit]))), without: last.length };
}

/** What each store asks for a product, cheapest first, then the stores where it is unavailable.
 * @param {Product} product @returns {Compared[]} */
export function compare({ sales }) {
  const priced = sales.map(sale => ({ ...sale, cents: sale.offer.available && sale.offer.price !== null ? Math.round(sale.offer.price * 100) : null }));
  const known = priced.flatMap(({ cents }) => cents ?? []), low = Math.min(...known), high = Math.max(...known);
  return priced.map(sale => {
    const more = sale.cents === null ? 0 : sale.cents - low;
    /** @type {Compared['rank']} */
    const rank = sale.cents === null || known.length < 2 ? '' : low === high ? 'same' : more ? 'more' : 'best';
    return { ...sale, rank, more };
  }).sort((a, b) => (a.cents ?? Infinity) - (b.cents ?? Infinity) || 0);
}

/**
 * The shortest name that tells each store from the others: its retailer, unless two stores of that retailer have the
 * same mode. `mode` is whether the mode is needed as well.
 * @param {readonly Store[]} stores @returns {Map<string, {name: string, mode: boolean}>}
 */
export function shopNames(stores) {
  return new Map(stores.map(store => {
    const brand = stores.filter(s => s.brand === store.brand), twins = brand.filter(s => s.channel === store.channel);
    const own = [store.name, areaOf(store)].filter(Boolean).join(' ');
    const name = twins.length === 1 ? BRANDS.find(b => b.id === store.brand)?.name ?? store.name
      : twins.some(s => s !== store && s.name === store.name && areaOf(s) === areaOf(store)) ? `${own}, ${store.address}` : own;
    return [storeId(store), { name, mode: brand.length > 1 }];
  }));
}

/**
 * The names of the stores for the narrow columns of the table. A long one keeps its retailer and its end, which is what most
 * often tells two stores of a retailer apart. It stays whole when that would make it the name of another.
 * @param {readonly Store[]} stores @returns {Map<string, string>}
 */
export function columnNames(stores) {
  const names = shopNames(stores), short = stores.map(store => {
    const name = names.get(storeId(store))?.name ?? store.name, retailer = BRANDS.find(b => b.id === store.brand)?.name ?? store.brand;
    const cut = `${retailer} … ${name.match(/[\s-](\S.{0,15})$/)?.[1] ?? name.split(/[\s-]/).at(-1)}`;
    return { store, name, cut: name.length > 24 && cut.length < name.length - 4 ? cut : name };
  });
  return new Map(short.map(({ store, name, cut }) =>
    [storeId(store), short.some(s => s.store !== store && s.store.channel === store.channel && s.cut === cut) ? name : cut]));
}
