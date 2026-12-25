// @ts-check
/* One item of the shopping list as its case shows it: the article of the basket it fills, what was read for it and its
 * cheapest product. Nothing here asks a shop for anything. No DOM and no storage here, so it can be tested on its own. */
import { byProduct, byUnitPrice } from './by-product.js';
import { itemResults } from './list-results.js';
import { searchKey } from './price-cache.js';
import { unitPrice } from './quantity.js';

/** @typedef {import('./list.js').Item} Item */
/** @typedef {import('./by-product.js').Sale} Sale */
/** `shops` showed a product, `unread` have not answered every search of the item yet, `answered` answered one at least.
 * `low` is the cheapest product on sale, when there is one.
 * @typedef {{products: number, shops: number, answered: number, unread: number, ticked: number, low: Sale | null}} Case */

/** The article of the basket that an item fills: the one it made, which has its identifier, otherwise the one that has its
 * name. @param {import('./basket.js').Basket} basket @param {Pick<Item, 'id' | 'name'>} item */
export function articleOf(basket, item) {
  return basket.find(article => article.id === item.id) ?? basket.find(article => searchKey(article.name) === searchKey(item.name));
}

/** The item that an article of the basket comes from, if it is in the list.
 * @param {import('./list.js').List} list @param {import('./basket.js').Basket} basket @param {string} id Of the article, or of the item. */
export function itemOf(list, basket, id) {
  return list.find(item => item.id === id) ?? list.find(item => articleOf(basket, item)?.id === id);
}

/** The screen of an item: the search page, opened on it. @param {Pick<Item, 'id' | 'name'>} item */
export const itemAddress = item => `/produits?q=${encodeURIComponent(item.name)}&article=${encodeURIComponent(item.id)}`;

/** The cheapest of what the stores show: by the price of a kilogram, a litre or a piece when a product has one, as the sort of
 * the results does, otherwise by the price to pay. Never a product that is not on sale.
 * @param {readonly import('./selection.js').Shown[]} shown @returns {Sale | null} */
export function cheapest(shown) {
  const { shared, alone } = byProduct(shown), all = [...shared, ...alone.flatMap(({ products }) => products)];
  const { products: [first], by } = byUnitPrice(all), unit = first && by.get(first.key);
  /** @param {Sale} sale */
  const worth = sale => {
    const price = unit ? unitPrice(sale.offer.unit_price_label) : null;
    return unit ? (price?.unit === unit ? price.price / price.per : Infinity) : sale.offer.price ?? Infinity;
  };
  const sales = (unit ? first.sales : all.flatMap(product => product.sales)).filter(sale => sale.offer.available && sale.offer.price !== null && worth(sale) < Infinity);
  return sales.reduce((/** @type {Sale | null} */ low, sale) => (low && worth(low) <= worth(sale) ? low : sale), null);
}

/** @param {Item} item @param {readonly import('./stores.js').Store[]} stores @param {import('./list-results.js').Kept} kept
 * @param {import('./basket.js').Basket} basket @returns {Case} */
export function caseOf(item, stores, kept, basket) {
  const { searches, shown } = itemResults(item, stores, kept), { shared, alone } = byProduct(shown);
  return {
    products: shared.length + alone.reduce((sum, { products }) => sum + products.length, 0),
    shops: shown.filter(({ result }) => result.items.length).length, answered: shown.length,
    unread: stores.length - shown.filter(({ read }) => read === searches).length,
    ticked: articleOf(basket, item)?.references.length ?? 0, low: cheapest(shown),
  };
}

/** What the foot of a case says when it has no price to show, never more than what is known: a store that has not answered
 * everything may still have a product. Empty when every store answered and none has one: a word to try is offered then.
 * @param {Case} seen @param {number} stores */
export function caseNote({ products, answered, unread }, stores) {
  if (products) return 'Aucun en vente';
  if (!answered) return 'Pas encore lu';
  return unread ? `Aucun produit dans ${answered === 1 ? 'un magasin' : `${answered} magasins`} sur ${stores}` : '';
}
