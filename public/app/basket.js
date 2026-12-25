// @ts-check
/* The basket: articles, each made of references the visitor considers equivalent, with the prices already
 * read while searching. Nothing here asks a shop for anything. No DOM and no storage here, so it can be
 * tested on its own. */
import { searchKey } from './price-cache.js';
import { readNeed } from './quantity.js';
import { MAX_REFERENCES, observe, readReferences } from './selection.js';
import { areaOf, record, storeId, text } from './stores.js';
import { normalize } from './text.js';

/** @typedef {import('./selection.js').Reference} Reference */
/** @typedef {import('./stores.js').Store} Store */
/** `search` is what was searched to fill it last, when it is known; `need` is the quantity wanted, when the visitor said one.
 * @typedef {{id: string, name: string, search?: string, need?: import('./quantity.js').Need, references: readonly Reference[]}} Article */
/** @typedef {readonly Article[]} Basket */

/** Where the basket is kept on the device. */
export const BASKET_KEY = 'price-checker.basket';
export const MAX_ARTICLES = 100;
export const MAX_NAME = 80;
/** Changes when what is saved changes shape. */
const VERSION = 1;

/** How many articles a basket holds, as written on the cart. @param {number} count */
export function articleLabel(count) {
  if (count <= 0) return 'vide';
  return count === 1 ? '1 article' : `${count} articles`;
}

/** @param {number} count */
export function referenceLabel(count) {
  return count === 1 ? '1 référence' : `${count} références`;
}

/** A name as it is kept: one line, no longer than MAX_NAME, never cut in the middle of a character.
 * Empty when nothing is left. @param {string} raw */
export function articleName(raw) {
  let name = '';
  for (const character of raw.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim()) {
    if (name.length + character.length > MAX_NAME) break;
    name += character;
  }
  return name.trim();
}

/** The name proposed for a new article: what was searched, otherwise its first reference.
 * @param {string} query @param {readonly Reference[]} references */
export function suggestedName(query, references) {
  const name = articleName(query) || articleName(references[0]?.name ?? '');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** What to search to find an article again. @param {Pick<Article, 'name' | 'search'>} article */
export const searchOf = article => article.search ?? article.name;

/** The searches that the articles open on, as a cache names them. @param {Basket} basket */
export const searchesOf = basket => new Set(basket.map(article => searchKey(searchOf(article))));

/** The search page opened on an article. @param {Article} article */
export const articleAddress = article => `/produits?q=${encodeURIComponent(searchOf(article))}&article=${encodeURIComponent(article.id)}`;

/** The article these references most likely complete: one that already holds one of them, otherwise the one
 * with that name. @param {Basket} basket @param {string} name @param {readonly Reference[]} references */
export function likelyArticle(basket, name, references) {
  const ids = new Set(references.map(r => r.id));
  return basket.find(article => article.references.some(r => ids.has(r.id))) ?? basket.find(article => normalize(article.name) === normalize(name));
}

/** These references, then the others, each once, with the latest price of each store.
 * @param {readonly Reference[]} first @param {readonly Reference[]} others @returns {Reference[]} */
function merged(first, others) {
  /** @type {Map<string, Reference>} */
  const references = new Map();
  for (const reference of [...first, ...others]) {
    const known = references.get(reference.id);
    if (!known) { references.set(reference.id, reference); continue; }
    const prices = new Map(known.prices.map(price => [price.store, price]));
    for (const price of reference.prices) if (!((prices.get(price.store)?.at ?? '') >= price.at)) prices.set(price.store, price);
    references.set(reference.id, { ...known, prices: [...prices.values()] });
  }
  return [...references.values()];
}

/** Whether an article can also hold these references. @param {Article} article @param {readonly Reference[]} references */
export function hasRoom(article, references) {
  return merged(article.references, references).length <= MAX_REFERENCES;
}

/** The basket with a new article at its end. @param {Basket} basket @param {Article} article @returns {Basket} */
export function addArticle(basket, article) {
  const name = articleName(article.name);
  if (!name || !article.references.length || basket.length >= MAX_ARTICLES || basket.some(a => a.id === article.id)) return basket;
  return [...basket, { ...article, name }];
}

/** The basket with one article changed, or as it was if that article is not there any more.
 * @param {Basket} basket @param {string} id @param {(article: Article) => Article} change @returns {Basket} */
function changed(basket, id, change) {
  return basket.some(a => a.id === id) ? basket.map(a => (a.id === id ? change(a) : a)) : basket;
}

/** @param {Basket} basket @param {string} id @param {readonly Reference[]} references */
export function addReferences(basket, id, references) {
  return changed(basket, id, article => (hasRoom(article, references) ? { ...article, references: merged(article.references, references) } : article));
}

/** The basket with an article holding these references and no other. What the visitor said of those it had stays, and the
 * latest price of each store. The same basket without any: an article is only taken out on purpose.
 * @param {Basket} basket @param {string} id @param {readonly Reference[]} references */
export function replaceReferences(basket, id, references) {
  const ids = new Set(references.map(r => r.id));
  return ids.size ? changed(basket, id, article => ({ ...article, references: merged(article.references.filter(r => ids.has(r.id)), references).slice(0, MAX_REFERENCES) })) : basket;
}

/** Whether an article holds these references and no other. @param {Article} article @param {readonly Reference[]} references */
export function holdsOnly(article, references) {
  return article.references.length === references.length && references.every(r => article.references.some(own => own.id === r.id));
}

/** The basket with what was searched to fill an article, or without it. @param {Basket} basket @param {string} id
 * @param {string | undefined} search */
export function setSearch(basket, id, search) {
  if (basket.find(a => a.id === id)?.search === search) return basket;
  return changed(basket, id, ({ search: _, ...article }) => (search ? { ...article, search } : article));
}

/** @param {Basket} basket @param {string} id @param {string} raw */
export function renameArticle(basket, id, raw) {
  const name = articleName(raw);
  return name ? changed(basket, id, article => ({ ...article, name })) : basket;
}

/** The basket with the quantity wanted for an article, or without one. @param {Basket} basket @param {string} id
 * @param {import('./quantity.js').Need | null} need */
export function setNeed(basket, id, need) {
  return changed(basket, id, ({ need: _, ...article }) => (need ? { ...article, need } : article));
}

/** The basket with what the visitor says one package of a reference holds, or back to what the shops write.
 * @param {Basket} basket @param {string} id @param {string} reference @param {import('./quantity.js').Unit} unit @param {number | null} amount
 * @returns {Basket} */
export function setHolds(basket, id, reference, unit, amount) {
  if (!basket.some(article => article.id === id && article.references.some(r => r.id === reference))) return basket;
  return changed(basket, id, article => ({ ...article, references: article.references.map(r => {
    if (r.id !== reference) return r;
    const { holds: { [unit]: _, ...others } = {}, ...rest } = r, holds = amount === null ? others : { ...others, [unit]: amount };
    return Object.keys(holds).length ? { ...rest, holds } : rest;
  }) }));
}

/** @param {Basket} basket @param {string} id @returns {Basket} */
export function removeArticle(basket, id) {
  return basket.some(article => article.id === id) ? basket.filter(article => article.id !== id) : basket;
}

/** The basket without one reference of an article, and without the article when it was its last one.
 * @param {Basket} basket @param {string} id @param {string} reference @returns {Basket} */
export function removeReferenceOf(basket, id, reference) {
  if (!basket.some(article => article.id === id && article.references.some(r => r.id === reference))) return basket;
  return changed(basket, id, article => ({ ...article, references: article.references.filter(r => r.id !== reference) }))
    .filter(article => article.references.length);
}

/** Undoes a removal: puts back what the article held, at its place, without losing what changed since. The same
 * basket when there is no room left for it.
 * @param {Basket} basket @param {Article} article As it was. @param {number} at Its place. @returns {Basket} */
export function putBack(basket, article, at) {
  const now = basket.find(a => a.id === article.id);
  // What is still there may have changed since: only what is gone comes back as it was.
  if (now) return hasRoom(now, article.references) ? changed(basket, now.id, a => ({ ...a, references: merged(article.references.map(r => a.references.find(kept => kept.id === r.id) ?? r), a.references) })) : basket;
  return basket.length >= MAX_ARTICLES ? basket : [...basket.slice(0, at), article, ...basket.slice(at)];
}

/** The basket with the prices one store just showed. The same basket when they change nothing.
 * @param {Basket} basket @param {Store} store @param {import('./products.js').Results} results @returns {Basket} */
export function observeBasket(basket, store, results) {
  let renewed = false;
  const next = basket.map(article => {
    const references = observe(article.references, store, results);
    if (references === article.references) return article;
    renewed = true;
    return { ...article, references };
  });
  return renewed ? next : basket;
}

/** The chosen stores where no reference of the article was ever seen, available or not. A price for another delivery
 * area says nothing of this one, even under the same identity.
 * @param {Article} article @param {readonly Store[]} stores */
export function storesWithoutPrice(article, stores) {
  const prices = article.references.flatMap(r => r.prices);
  return stores.filter(store => !prices.some(p => p.store === storeId(store) && p.area === areaOf(store)));
}

/** @param {Basket} basket */
export function writeBasket(basket) {
  return JSON.stringify({ v: VERSION, articles: basket });
}

/** The saved basket; null when there is one that this version cannot read. An unreadable article is left out
 * alone. @param {string | null} raw @returns {Basket | null} */
export function readBasket(raw) {
  if (raw === null) return [];
  let value;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!record(value) || value.v !== VERSION || !Array.isArray(value.articles)) return null;
  /** @type {Map<string, Article>} */
  const articles = new Map();
  for (const item of value.articles) {
    if (articles.size >= MAX_ARTICLES) break;
    if (!record(item) || !text(item.id, 60) || articles.has(item.id) || !text(item.name, MAX_NAME)) continue;
    const references = readReferences(item.references), need = readNeed(item.need);
    if (references.length) articles.set(item.id, { id: item.id, name: item.name, ...(text(item.search, 100, 2) && { search: item.search }), ...(need && { need }), references });
  }
  return [...articles.values()];
}
