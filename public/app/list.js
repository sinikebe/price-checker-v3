// @ts-check
/* The shopping list: items written as free text, each with other words to try when it is searched. Nothing here asks a
 * shop for anything. No DOM and no storage here, so it can be tested on its own. */
import { MAX_ARTICLES, MAX_NAME, articleName } from './basket.js';
import { searchKey } from './price-cache.js';
import { record, text } from './stores.js';

/** `id` is the one of the article of the basket that the item will make. `name` is searched as it is; `words` are other
 * searches tried for the same item.
 * @typedef {{id: string, name: string, words: readonly string[]}} Item */
/** @typedef {readonly Item[]} List */

/** Where the list is kept on the device. */
export const LIST_KEY = 'price-checker.list';
export const MAX_ITEMS = MAX_ARTICLES;
export const MAX_WORDS = 5;
/** What a search accepts. */
const MAX_SEARCH = 100, MIN_SEARCH = 2;
/** Changes when what is saved changes shape. */
const VERSION = 1;

/** A name as it is kept: one line, long enough to be searched. Empty when it cannot be. @param {string} raw */
export function itemName(raw) {
  const name = articleName(raw);
  return name.length >= MIN_SEARCH ? name : '';
}

/** A word as it is kept, or empty. @param {string} raw */
export function itemWord(raw) {
  const word = raw.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim();
  return text(word, MAX_SEARCH, MIN_SEARCH) ? word : '';
}

/** The lines of a list pasted from elsewhere, without what marks them as lines there: a bullet, a box to tick, and a number
 * when every line has one, since a single « 6 œufs » is a name. @param {string} raw @returns {string[]} */
export function pastedLines(raw) {
  const lines = raw.split(/[\r\n]+/).map(line => line.trim().replace(/^(?:[-•*–]\s*)?(?:\[[ xX]?\]|[☐☑])\s*|^[-•*–]\s+/u, '').trim()).filter(Boolean);
  const numbered = /^\d{1,3}[.)]\s+/;
  return lines.length > 1 && lines.every(line => numbered.test(line)) ? lines.map(line => line.replace(numbered, '').trim()).filter(Boolean) : lines;
}

/** The words of an item, each search once, without the one its name already makes.
 * @param {string} name @param {readonly unknown[]} words @returns {string[]} */
function ownWords(name, words) {
  /** @type {Map<string, string>} */
  const kept = new Map();
  for (const raw of words) {
    const word = typeof raw === 'string' ? itemWord(raw) : '', key = searchKey(word);
    if (word && key !== searchKey(name) && !kept.has(key) && kept.size < MAX_WORDS) kept.set(key, word);
  }
  return [...kept.values()];
}

/** What is searched for an item: its name, then its words. @param {Item} item @returns {string[]} */
export const itemSearches = item => [item.name, ...item.words];

/** Every search of the list once, in its order, as a cache names them. Two items may share one.
 * @param {List} list @returns {Map<string, string>} What to send for each. */
export function listSearches(list) {
  /** @type {Map<string, string>} */
  const searches = new Map();
  for (const query of list.flatMap(itemSearches)) if (!searches.has(searchKey(query))) searches.set(searchKey(query), query);
  return searches;
}

/** The list with one item changed, or as it was if that item is not there any more.
 * @param {List} list @param {string} id @param {(item: Item) => Item} change @returns {List} */
function changed(list, id, change) {
  return list.some(item => item.id === id) ? list.map(item => (item.id === id ? change(item) : item)) : list;
}

/** Whether another item has this name already: it would be the same search. @param {List} list @param {string} name @param {string} [id] */
export const named = (list, name, id) => list.some(item => item.id !== id && searchKey(item.name) === searchKey(name));

/** The list with a new item at its end. The same list when the name cannot be searched, is there already, or there is
 * no room left. @param {List} list @param {string} id @param {string} raw @returns {List} */
export function addItem(list, id, raw) {
  const name = itemName(raw);
  if (!name || list.length >= MAX_ITEMS || named(list, name) || list.some(item => item.id === id)) return list;
  return [...list, { id, name, words: [] }];
}

/** @param {List} list @param {string} id @param {string} raw @returns {List} */
export function renameItem(list, id, raw) {
  const name = itemName(raw);
  if (!name || named(list, name, id) || list.find(item => item.id === id)?.name === name) return list;
  return changed(list, id, item => ({ ...item, name, words: ownWords(name, item.words) }));
}

/** @param {List} list @param {string} id @returns {List} */
export function removeItem(list, id) {
  return list.some(item => item.id === id) ? list.filter(item => item.id !== id) : list;
}

/** Undoes a removal: the item comes back at its place. The same list when it is there, or when there is no room left.
 * @param {List} list @param {Item} item As it was. @param {number} at Its place. @returns {List} */
export function putBackItem(list, item, at) {
  if (list.length >= MAX_ITEMS || list.some(other => other.id === item.id) || named(list, item.name)) return list;
  return [...list.slice(0, at), item, ...list.slice(at)];
}

/** The list with one more word to try for an item. The same list when the word cannot be searched, is searched for this
 * item already, or the item has all its words. @param {List} list @param {string} id @param {string} raw @returns {List} */
export function addWord(list, id, raw) {
  const item = list.find(other => other.id === id), words = item ? ownWords(item.name, [...item.words, raw]) : [];
  return item && words.length > item.words.length ? changed(list, id, () => ({ ...item, words })) : list;
}

/** @param {List} list @param {string} id @param {string} word @returns {List} */
export function removeWord(list, id, word) {
  if (!list.some(item => item.id === id && item.words.includes(word))) return list;
  return changed(list, id, item => ({ ...item, words: item.words.filter(other => other !== word) }));
}

/** @param {List} list */
export function writeList(list) {
  return JSON.stringify({ v: VERSION, items: list });
}

/** The saved list; null when there is one that this version cannot read. An unreadable item is left out alone, and so is
 * an unreadable word, or an item whose name another one has already. @param {string | null} raw @returns {List | null} */
export function readList(raw) {
  if (raw === null) return [];
  let value;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!record(value) || value.v !== VERSION || !Array.isArray(value.items)) return null;
  /** @type {Map<string, Item>} */
  const items = new Map();
  for (const item of value.items) {
    if (items.size >= MAX_ITEMS) break;
    if (!record(item) || !text(item.id, 60) || items.has(item.id) || !text(item.name, MAX_NAME, MIN_SEARCH)) continue;
    const name = itemName(item.name);
    // Two items of one name would be one search: the first one stays.
    if (!name || named([...items.values()], name)) continue;
    items.set(item.id, { id: item.id, name, words: ownWords(name, Array.isArray(item.words) ? item.words : []) });
  }
  return [...items.values()];
}
