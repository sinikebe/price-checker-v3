// @ts-check
/* The results of the searches that the articles of the basket come from, and of those of the shopping list, kept on the device
 * so that an article opens on them again, and that a list is not searched twice, without asking a shop for anything. Too large for the storage of the basket, which they must never fill: they
 * have their own. They are only a copy, that the page does without when it cannot have it. */
import { searchesOf } from './basket.js';
import { listSearches } from './list.js';
import { savedList } from './list-store.js';
import { fromEntries, replaces, searchKey, shopKey, toEntries, unused } from './price-cache.js';

/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./selection.js').Shown} Shown */

/** A copy in another shape is made again rather than converted: raising the version empties what the older one kept. */
const DATABASE = 'price-checker', VERSION = 1;
/** Under [search, shop], and under [shop, product]. */
const LISTS = 'lists', PRICES = 'prices';

/** The searches whose results are kept: those the articles of the basket open on, and those of the shopping list.
 * @param {import('./basket.js').Basket} basket */
const wanted = basket => new Set([...searchesOf(basket), ...listSearches(savedList()).keys()]);

/** @template T @param {IDBRequest<T>} request @returns {Promise<T>} */
const answer = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/** @type {Promise<IDBDatabase> | null} */
let opening = null;
function database() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of [...db.objectStoreNames]) db.deleteObjectStore(name);
      for (const name of [LISTS, PRICES]) db.createObjectStore(name);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      // Another tab needs it in a newer shape, or the browser took it back: it is opened again at the next use.
      db.onversionchange = () => { db.close(); opening = null; };
      db.onclose = () => { opening = null; };
      resolve(db);
    };
  });
  opening.catch(() => { opening = null; });
  return opening;
}

/** @template T @param {IDBTransactionMode} mode @param {(lists: IDBObjectStore, prices: IDBObjectStore) => Promise<T>} work
 * @returns {Promise<T>} What the work gave, once it is all saved. */
async function run(mode, work) {
  const transaction = (await database()).transaction([LISTS, PRICES], mode);
  const [given] = await Promise.all([work(transaction.objectStore(LISTS), transaction.objectStore(PRICES)), new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
  })]);
  return given;
}

/** @param {IDBObjectStore} entries @param {string[]} key @param {{at: string}} entry @param {boolean} add */
async function renew(entries, key, entry, add) {
  if (replaces(await answer(entries.get(key)), entry, add)) entries.put(entry, key);
}

/** Leaves out the searches that neither an article nor the list needs any more, then the prices that are in no list. For when a page opens:
 * until then, what was taken out of the basket may still come back into it.
 * @param {import('./basket.js').Basket} basket @returns {Promise<void>} */
export async function forgetSearches(basket) {
  const searches = wanted(basket);
  try {
    await run('readwrite', async (lists, prices) => {
      const [keys, kept, priced] = await Promise.all([answer(lists.getAllKeys()), answer(lists.getAll()), answer(prices.getAllKeys())]);
      // Both come in the order of the keys.
      const all = /** @type {[string, string][]} */ (keys).map(([search, shop], at) => ({ search, shop, products: kept[at]?.products }));
      const old = unused(all, /** @type {[string, string][]} */ (priced), searches);
      for (const { search, shop } of old.lists) lists.delete([search, shop]);
      for (const key of old.prices) prices.delete(key);
    });
  } catch { /* They only take some room. */ }
}

/** Keeps what these stores just showed for a search, if an article of the basket opens on it or the list holds it. Another search only renews the
 * prices of the products that are kept already.
 * @param {string} query @param {readonly Shown[]} shown @param {import('./basket.js').Basket} basket
 * @returns {Promise<void>} It never fails: without a copy, the search has to be started again. */
export async function keepResults(query, shown, basket) {
  const search = searchKey(query), add = wanted(basket).has(search);
  try {
    await run('readwrite', async (lists, prices) => {
      await Promise.all(shown.flatMap(({ store, result }) => {
        const shop = shopKey(store), read = toEntries(store, result);
        return [...(add ? [renew(lists, [search, shop], read.list, add)] : []), ...[...read.prices].map(([product, price]) => renew(prices, [shop, product], price, add))];
      }));
    });
  } catch { /* Refused by the browser. */ }
}

/** What is kept of a search for these stores; null when the browser keeps nothing for this site.
 * @param {string} query @param {readonly Store[]} stores @returns {Promise<Shown[] | null>} */
export async function keptResults(query, stores) {
  try {
    const found = await run('readonly', (lists, prices) => Promise.all(stores.map(async store => {
      // What cannot be read of one store says nothing of the others.
      try {
        const shop = shopKey(store), list = await answer(lists.get([searchKey(query), shop]));
        const result = list && fromEntries(store, list, await Promise.all(list.products.map((/** @type {string} */ product) => answer(prices.get([shop, product])))));
        return result ? [{ store, result }] : [];
      } catch { return []; }
    })));
    return found.flat();
  } catch { return null; }
}

/** What is kept of several searches for these stores, under the name a cache gives each (`searchKey`): what the searches of a
 * list, or of one of its items, showed. Null when the browser keeps nothing for this site.
 * @param {readonly string[]} queries @param {readonly Store[]} stores @returns {Promise<Map<string, Shown[]> | null>} */
export async function keptSearches(queries, stores) {
  const found = await Promise.all(queries.map(query => keptResults(query, stores)));
  /** @type {Map<string, Shown[]>} */
  const kept = new Map();
  for (const [at, shown] of found.entries()) { if (!shown) return null; kept.set(searchKey(queries[at]), shown); }
  return kept;
}
