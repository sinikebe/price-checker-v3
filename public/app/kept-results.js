// @ts-check
/* The results of the searches of the list, kept on the device so that an article opens on them again, and that a list is not
 * searched twice, without asking a shop for anything. Too large for the storage of the list, which they must never fill: they
 * have their own. They are only a copy, that the page does without when it cannot have it. */
import { freshness } from './freshness.js';
import { wanted } from './items.js';
import { fromEntries, replaces, searchKey, shopKey, toEntries, unused } from './price-cache.js';

/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./selection.js').Shown} Shown */
/** @typedef {readonly Pick<import('./items.js').Item, 'name' | 'words' | 'rules'>[]} Items */

/** A copy in another shape is made again rather than converted: raising the version empties what the older one kept. */
const DATABASE = 'price-checker', VERSION = 1;
/** Under [search, shop], and under [shop, product]. */
const LISTS = 'lists', PRICES = 'prices';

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

/** Leaves out the searches that the list does not ask for any more, unless they were made today, then the prices that are in no list.
 * For when a page opens: until then, what was taken out of the list may still come back into it.
 * @param {Items} items @returns {Promise<void>} */
export async function forgetSearches(items) {
  const searches = wanted(items);
  try {
    await run('readwrite', async (lists, prices) => {
      const [keys, kept, priced] = await Promise.all([answer(lists.getAllKeys()), answer(lists.getAll()), answer(prices.getAllKeys())]);
      // Both come in the order of the keys. What was asked today for something that is not in the list is not asked again today.
      const all = /** @type {[string, string][]} */ (keys).map(([search, shop], at) => ({ search, shop, products: kept[at]?.products }));
      for (const [at, { search }] of all.entries()) if (typeof kept[at]?.at === 'string' && freshness(kept[at].at).level === 'today') searches.add(search);
      const old = unused(all, /** @type {[string, string][]} */ (priced), searches);
      for (const { search, shop } of old.lists) lists.delete([search, shop]);
      for (const key of old.prices) prices.delete(key);
    });
  } catch { /* They only take some room. */ }
}

/** Keeps what these stores just showed for a search. @param {string} query @param {readonly Shown[]} shown
 * @returns {Promise<void>} It never fails: without a copy, the search has to be started again. */
export async function keepResults(query, shown) {
  const search = searchKey(query);
  try {
    await run('readwrite', async (lists, prices) => {
      await Promise.all(shown.flatMap(({ store, result }) => {
        const shop = shopKey(store), read = toEntries(store, result);
        return [renew(lists, [search, shop], read.list, true), ...[...read.prices].map(([product, price]) => renew(prices, [shop, product], price, true))];
      }));
    });
  } catch { /* Refused by the browser. */ }
}

/** What is kept of several searches for these stores, under the name a cache gives each (`searchKey`): what the searches of a
 * list, or of one of its items, showed. Null when the browser keeps nothing for this site. The prices of a store are read at once when most of
 * them are needed: one by one, thousands of products take seconds.
 * @param {readonly string[]} queries @param {readonly Store[]} stores @returns {Promise<Map<string, Shown[]> | null>} */
export async function keptSearches(queries, stores) {
  const names = queries.map(searchKey);
  try {
    return await run('readonly', async (lists, prices) => {
      const read = await Promise.all(stores.map(async store => {
        const shop = shopKey(store), all = IDBKeyRange.bound([shop], [shop, []]);
        const [found, held] = await Promise.all([Promise.all(names.map(name => answer(lists.get([name, shop])))), answer(prices.count(all))]);
        /** @type {string[]} */
        const needed = [...new Set(found.flatMap(list => (Array.isArray(list?.products) ? list.products.filter((/** @type {unknown} */ product) => typeof product === 'string') : [])))];
        /** @type {Map<string, unknown>} */
        const known = new Map();
        if (needed.length * 3 > held) {
          const [keys, values] = await Promise.all([answer(prices.getAllKeys(all)), answer(prices.getAll(all))]);
          for (const [at, key] of /** @type {[string, string][]} */ (keys).entries()) known.set(key[1], values[at]);
        } else await Promise.all(needed.map(async product => { known.set(product, await answer(prices.get([shop, product]))); }));
        return found.map(list => {
          // What cannot be read of one store says nothing of the others.
          try {
            const result = list && fromEntries(store, list, list.products.map((/** @type {string} */ product) => known.get(product)));
            return result ? [{ store, result }] : [];
          } catch { return []; }
        });
      }));
      return new Map(names.map((name, at) => [name, read.flatMap(shown => shown[at])]));
    });
  } catch { return null; }
}
