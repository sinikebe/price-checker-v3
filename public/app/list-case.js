// @ts-check
/* One item of the shopping list as its case shows it: the article of the basket it fills, what was read for it and its
 * cheapest product. Nothing here asks a shop for anything. No DOM and no storage here, so it can be tested on its own. */
import { byProduct, byUnitPrice } from './by-product.js';
import { addArticle, putBack } from './basket.js';
import { itemResults } from './list-results.js';
import { searchKey } from './price-cache.js';
import { unitPrice } from './quantity.js';

/** @typedef {import('./list.js').Item} Item */
/** @typedef {import('./by-product.js').Sale} Sale */
/** `shops` showed a product, `answered` answered every search of the item, `unread` have not yet: what they show may be a
 * part only, and they may still have a product. `low` is the cheapest product on sale, when there is one.
 * @typedef {{products: number, shops: number, answered: number, unread: number, ticked: number, low: Sale | null}} Case */

/** Where the screen of an item says which one it was, for the list to bring its case back into view. */
export const FROM_KEY = 'price-checker.list.from';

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

/** The basket with the article of an item, for what was just ticked: the one it has, otherwise the one that the last untick
 * took out, back at its place with its name, its quantity and what it opens on, otherwise a new one under the identifier and
 * the name of the item. @param {import('./basket.js').Basket} basket @param {Pick<Item, 'id' | 'name'>} item
 * @param {readonly import('./selection.js').Reference[]} references @param {{article: import('./basket.js').Article, at: number} | null} [gone]
 * @returns {import('./basket.js').Basket} */
export function withArticle(basket, item, references, gone = null) {
  if (articleOf(basket, item)) return basket;
  return gone ? putBack(basket, gone.article, gone.at) : addArticle(basket, { id: item.id, name: item.name, search: item.name, references });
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
  const { searches, shown } = itemResults(item, stores, kept), { shared, alone } = byProduct(shown), answered = shown.filter(({ read }) => read === searches).length;
  return {
    products: shared.length + alone.reduce((sum, { products }) => sum + products.length, 0),
    shops: shown.filter(({ result }) => result.items.length).length, answered, unread: stores.length - answered,
    ticked: articleOf(basket, item)?.references.length ?? 0, low: cheapest(shown),
  };
}

/** What the foot of a case says when it has no price to show, never more than what is known: a store only says that it has
 * no product once every search of the item was read there. Empty when every store did and none has one: a word to try is
 * offered then. @param {Case} seen @param {number} stores */
export function caseNote({ products, answered, unread }, stores) {
  if (products) return 'Aucun en vente';
  if (!answered) return 'Pas encore lu';
  return unread ? `Aucun produit dans ${answered === 1 ? 'un magasin' : `${answered} magasins`} sur ${stores}` : '';
}

/** What the screen of an item says when it has no product to show. It names no search: some may not have been made.
 * @param {Case} seen */
export function itemNothing({ products, answered, unread }) {
  if (products) return '';
  if (!unread) return 'Aucun produit trouvé pour cet article dans vos magasins. Essayez un autre mot-clé.';
  return answered ? `Aucun produit pour cet article dans ${answered === 1 ? 'le magasin qui a' : `les ${answered} magasins qui ont`} tout lu. Les autres n’ont pas lu toutes ses recherches.`
    : 'Aucun produit dans ce qui a été lu pour cet article. Aucun magasin n’a encore lu toutes ses recherches.';
}
