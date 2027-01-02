// @ts-check
/* The list: articles written as free text, each with other words to try when it is searched, the quantity wanted and the
 * products that suit it, with the prices seen. Nothing here asks a shop for anything. No DOM and no storage here, so it can
 * be tested on its own. */
import { searchKey } from './price-cache.js';
import { readNeed } from './quantity.js';
import { judge, readRules, stricter } from './rules.js';
import { MAX_REFERENCES, bothNumbers, correct, eanOfId, keyOf, observe, readReferences, recode, referenceId, shopOwn } from './selection.js';
import { record, text } from './stores.js';

/** @typedef {import('./selection.js').Reference} Reference */
/** @typedef {import('./quantity.js').Need} Need */
/** @typedef {import('./rules.js').Rules} Rules */
/** `name` is searched as it is, unless the `rules` say that it is only a label; `words` are other searches tried for the same article. `rules`
 * are what the visitor asks of its products besides. `references` are the products that suit
 * it: those the visitor ticked when `chosen`, never empty then, otherwise what the site proposes, that a later search may
 * replace, or none. `taken` is when the visitor put it in the trolley, whatever the store and the product.
 * @typedef {{id: string, name: string, words: readonly string[], need?: Need, rules?: Rules, references: readonly Reference[], chosen: boolean, taken?: string}} Item */

/** Where the list is kept on the device. */
export const ITEMS_KEY = 'price-checker.items';
export const MAX_ITEMS = 100;
export const MAX_WORDS = 5;
export const MAX_NAME = 80;
/** An article that was taken is to buy again after this long: the next shopping starts from nothing. */
export const TAKEN_MS = 7 * 86_400_000;
/** What a search accepts. */
const MAX_SEARCH = 100, MIN_SEARCH = 2;
/** Changes when what is saved changes shape. */
const VERSION = 1;

/** A name as it is kept: one line, no longer than MAX_NAME, never cut in the middle of a character, long enough to be searched.
 * Empty when it cannot be. @param {string} raw */
export function itemName(raw) {
  let name = '';
  for (const character of raw.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim()) {
    if (name.length + character.length > MAX_NAME) break;
    name += character;
  }
  name = name.trim();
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
  const mark = /^(?:[-•*–]\s*)?(?:\[[ xX]?\]|[☐☑])\s*|^[-•*–]\s+/u, numbered = /^\d{1,3}[.)]\s+/;
  const lines = raw.split(/[\r\n]+/).map(line => line.trim().replace(mark, '').trim()).filter(Boolean);
  return lines.length > 1 && lines.every(line => numbered.test(line)) ? lines.map(line => line.replace(numbered, '').trim()).filter(Boolean) : lines;
}

/** The words of an item, each search once, without the one its name already makes.
 * @param {string} name @param {readonly unknown[]} words @returns {string[]} */
export function ownWords(name, words) {
  /** @type {Map<string, string>} */
  const kept = new Map();
  for (const raw of words) {
    const word = typeof raw === 'string' ? itemWord(raw) : '', key = searchKey(word);
    if (word && key !== searchKey(name) && !kept.has(key) && kept.size < MAX_WORDS) kept.set(key, word);
  }
  return [...kept.values()];
}

/** What is searched for an item: its name, then its words. A name that is only a label is left out, as long as there is a word.
 * @param {Pick<Item, 'name' | 'words' | 'rules'>} item @returns {string[]} */
export const itemSearches = ({ name, words, rules }) => (rules?.unnamed && words.length ? [...words] : [name, ...words]);

/** Every search of the list once, in its order, as a cache names them. Two items may share one.
 * @param {readonly Pick<Item, 'name' | 'words' | 'rules'>[]} items @returns {Map<string, string>} What to send for each. */
export function listSearches(items) {
  /** @type {Map<string, string>} */
  const searches = new Map();
  for (const query of items.flatMap(itemSearches)) if (!searches.has(searchKey(query))) searches.set(searchKey(query), query);
  return searches;
}

/** The searches whose results are kept on the device: those of the list, as a cache names them.
 * @param {readonly Pick<Item, 'name' | 'words' | 'rules'>[]} items @returns {Set<string>} */
export const wanted = items => new Set(listSearches(items).keys());

/** The list with one item changed, or as it was if that item is not there any more.
 * @param {readonly Item[]} items @param {string} id @param {(item: Item) => Item} change @returns {readonly Item[]} */
function changed(items, id, change) {
  let any = false;
  const next = items.map(item => {
    const now = item.id === id ? change(item) : item;
    any ||= now !== item;
    return now;
  });
  return any ? next : items;
}

/** Whether another item has this name already: it would be the same search. @param {readonly Pick<Item, 'id' | 'name'>[]} items
 * @param {string} name @param {string} [id] */
export const named = (items, name, id) => items.some(item => item.id !== id && searchKey(item.name) === searchKey(name));

/** The list with a new item at its end. The same list when the name cannot be searched, is there already, or there is
 * no room left. @param {readonly Item[]} items @param {string} id @param {string} raw @returns {readonly Item[]} */
export function addItem(items, id, raw) {
  const name = itemName(raw);
  if (!name || items.length >= MAX_ITEMS || named(items, name) || items.some(item => item.id === id)) return items;
  return [...items, { id, name, words: [], references: [], chosen: false }];
}

/** A proposal was made for the former name: it goes away with it. What the visitor chose stays.
 * @param {readonly Item[]} items @param {string} id @param {string} raw @returns {readonly Item[]} */
export function renameItem(items, id, raw) {
  const name = itemName(raw);
  if (!name || named(items, name, id)) return items;
  return changed(items, id, item => (item.name === name ? item
    : { ...item, name, words: ownWords(name, item.words), ...(!item.chosen && { references: [] }) }));
}

/** @param {readonly Item[]} items @param {string} id @returns {readonly Item[]} */
export function removeItem(items, id) {
  return items.some(item => item.id === id) ? items.filter(item => item.id !== id) : items;
}

/** Undoes a removal: the item comes back at its place. The same list when it is there, or when there is no room left.
 * @param {readonly Item[]} items @param {Item} item As it was. @param {number} at Its place. @returns {readonly Item[]} */
export function putBackItem(items, item, at) {
  if (items.length >= MAX_ITEMS || items.some(other => other.id === item.id) || named(items, item.name)) return items;
  return [...items.slice(0, at), item, ...items.slice(at)];
}

/** The list with one more word to try for an item. The same list when the word cannot be searched, is searched for this
 * item already, or the item has all its words.
 * @param {readonly Item[]} items @param {string} id @param {string} raw @returns {readonly Item[]} */
export function addWord(items, id, raw) {
  return changed(items, id, item => {
    const words = ownWords(item.name, [...item.words, raw]);
    return words.length > item.words.length ? { ...item, words } : item;
  });
}

/** @param {readonly Item[]} items @param {string} id @param {string} word @returns {readonly Item[]} */
export function removeWord(items, id, word) {
  return changed(items, id, item => (item.words.includes(word) ? { ...item, words: item.words.filter(other => other !== word) } : item));
}

/** The list with the quantity wanted for an item, or without one. @param {readonly Item[]} items @param {string} id
 * @param {Need | null} need @returns {readonly Item[]} */
export function setNeed(items, id, need) {
  return changed(items, id, item => {
    if (need ? item.need?.amount === need.amount && item.need.unit === need.unit : !item.need) return item;
    const { need: _, ...rest } = item;
    return need ? { ...rest, need: { amount: need.amount, unit: need.unit } } : rest;
  });
}

/** The list with what the visitor asks of the products of an item, or without anything asked. What the site proposed goes away at once when
 * it does not suit, or when nobody knows whether it suits what is asked from now on: this device may not have what the stores showed, to propose
 * something else. @param {readonly Item[]} items @param {string} id @param {Rules} rules @param {import('./match.js').Facts} [facts] @returns {readonly Item[]} */
export function setRules(items, id, rules, facts) {
  const wanted = readRules(rules);
  return changed(items, id, item => {
    if (JSON.stringify(wanted) === JSON.stringify(item.rules)) return item;
    const { rules: _, ...rest } = item;
    const says = judge(wanted), more = judge(stricter(wanted, item.rules));
    const references = item.chosen ? item.references : item.references.filter(one => { const answer = facts?.(eanOfId(one.id)); return says([one], answer) !== 'out' && more([one], answer) === 'fits'; });
    return { ...rest, ...(wanted && { rules: wanted }), references: references.length === item.references.length ? item.references : references };
  });
}

/** Whether a product that another page proposed may stay. Without a barcode, no device can tell more than this one: what its name does not
 * say is a no. With one, another device may know it. @param {ReturnType<typeof judge>} says @param {Reference} one
 * @param {((ean: string) => import('./off.js').Answer | undefined) | undefined} facts */
function mayStay(says, one, facts) {
  const ean = eanOfId(one.id);
  return ean ? says([one], facts?.(ean)) !== 'out' : says([one], 'unusable') === 'fits';
}

/** The list where the articles that changed since `before` are not proposed any more what does not suit them: a page of before the rules may
 * have proposed it. What the visitor chose stays, until it is only proposed. @param {readonly Item[]} items
 * @param {ReadonlyMap<string, Item>} before @param {(ean: string) => import('./off.js').Answer | undefined} [facts] @returns {readonly Item[]} */
export function withoutUnfit(items, before, facts) {
  /** @param {Item | undefined} item */
  const told = item => JSON.stringify([item?.rules, item?.references, item?.chosen]);
  let any = false;
  const next = items.map(item => {
    if (item.chosen || !item.rules || told(item) === told(before.get(item.id))) return item;
    const says = judge(item.rules), references = item.references.filter(one => mayStay(says, one, facts));
    if (references.length === item.references.length) return item;
    any = true;
    return { ...item, references };
  });
  return any ? next : items;
}

/** When an article was taken, or nothing: too long ago, unreadable, or later than tomorrow, a clock that was wrong. The clock of
 * another device may be a little ahead. @param {unknown} at @param {number} [now] @returns {string | null} */
export function readTaken(at, now = Date.now()) {
  const when = typeof at === 'string' && at.length <= 40 ? Date.parse(at) : NaN;
  return when >= now - TAKEN_MS && when <= now + 86_400_000 ? /** @type {string} */ (at) : null;
}

/** The list with these articles taken, or to take again. @param {readonly Item[]} items @param {ReadonlySet<string>} ids @param {boolean} on
 * @param {number} [now] @returns {readonly Item[]} */
export function setTaken(items, ids, on, now = Date.now()) {
  if (!items.some(item => ids.has(item.id) && !!item.taken !== on)) return items;
  return items.map(item => {
    if (!ids.has(item.id) || !!item.taken === on) return item;
    const { taken: _, ...rest } = item;
    return on ? { ...rest, taken: new Date(now).toISOString() } : rest;
  });
}

/** The list with what the visitor says one package of a product holds, or back to what the shops write.
 * @param {readonly Item[]} items @param {string} id @param {string} reference @param {import('./quantity.js').Unit} unit
 * @param {number | null} amount @returns {readonly Item[]} */
export function setHolds(items, id, reference, unit, amount) {
  return changed(items, id, item => {
    const known = item.references.find(r => r.id === reference);
    if (!known || (known.holds?.[unit] ?? null) === amount) return item;
    return { ...item, references: item.references.map(r => {
      if (r !== known) return r;
      const { holds: { [unit]: _, ...others } = {}, ...rest } = r, holds = amount === null ? others : { ...others, [unit]: amount };
      return Object.keys(holds).length ? { ...rest, holds } : rest;
    }) };
  });
}

/** These references, each once, with what the visitor said of those the item had. A choice also keeps the latest price of each
 * store; a proposal only holds what was just seen.
 * @param {readonly Reference[]} known @param {readonly Reference[]} references @param {boolean} latest @returns {Reference[]} */
function taken(known, references, latest) {
  /** @type {Map<string, Reference>} */
  const all = new Map();
  for (const reference of references) {
    if (all.size >= MAX_REFERENCES) break;
    const key = keyOf(reference), same = all.get(reference.id) ?? known.find(r => r.id === reference.id);
    // Two products that a retailer gives one number: the last one takes the place, with nothing of the other.
    const before = same && keyOf(same) === key ? same : undefined;
    if (!before) { all.set(reference.id, reference); continue; }
    const numbers = bothNumbers(before, reference);
    if (!latest) { all.set(reference.id, { ...reference, ...numbers, ...(before.holds && { holds: before.holds }) }); continue; }
    const prices = new Map(before.prices.map(price => [price.store, price]));
    for (const price of reference.prices) if (!((prices.get(price.store)?.at ?? '') >= price.at)) prices.set(price.store, price);
    all.set(reference.id, { ...before, ...numbers, prices: [...prices.values()] });
  }
  return [...all.values()];
}

/** @param {Item} item @param {readonly Reference[]} references @param {boolean} chosen */
function holding(item, references, chosen) {
  return item.chosen === chosen && JSON.stringify(item.references) === JSON.stringify(references) ? item : { ...item, references, chosen };
}

/** The list with the products the visitor ticked for an item, and no other: fifty at most. Without any, the item is back to no
 * choice, and a later search may propose one. @param {readonly Item[]} items @param {string} id @param {readonly Reference[]} references
 * @returns {readonly Item[]} */
export function choose(items, id, references) {
  return changed(items, id, item => holding(item, taken(item.references, references, true), references.length > 0));
}

/** The list with what the site proposes for an item: nothing changes once the visitor chose.
 * @param {readonly Item[]} items @param {string} id @param {readonly Reference[]} references @returns {readonly Item[]} */
export function propose(items, id, references) {
  return changed(items, id, item => (item.chosen ? item : holding(item, taken(item.references, references, false), false)));
}

/** The list with the prices one store just showed, for the products chosen and for those proposed. The same list when they
 * change nothing. @param {readonly Item[]} items @param {import('./stores.js').Store} store @param {import('./products.js').Results} results
 * @param {number} [now] @param {ReadonlyMap<string, string>} [links] From `codeLinks`. @returns {readonly Item[]} */
export function observeItems(items, store, results, now = Date.now(), links = undefined) {
  let renewed = false;
  const next = items.map(item => {
    let references = observe(item.references, store, results, now, links);
    if (references === item.references) return item;
    // Proposed in an order of the visitor's own: a product only stands for the stores where it came first.
    if (item.rules?.sort && !item.chosen) references = references.map(one => {
      const mine = new Set(item.references.find(({ id }) => id === one.id)?.prices.map(price => price.store));
      return { ...one, prices: one.prices.filter(price => mine.has(price.store)) };
    });
    renewed = true;
    return { ...item, references };
  });
  return renewed ? next : items;
}

/** The list with the prices put right that a former version of the site took from another product of the same number, by the results
 * that the device keeps. Only the products that such a number names are looked at: this is done each time the page opens, and the
 * results may be many. The same list when it changes nothing.
 * @param {readonly Item[]} items @param {readonly import('./selection.js').Shown[]} shown @param {number} [now]
 * @returns {readonly Item[]} */
export function correctItems(items, shown, now = Date.now()) {
  const ids = new Set(items.flatMap(item => item.references.flatMap(({ id }) => (shopOwn(id) ? [id] : []))));
  if (!ids.size) return items;
  /** @type {Map<string, {store: import('./stores.js').Store, results: import('./products.js').Results, offer: import('./products.js').Offer, key: string}[]>} */
  const seen = new Map();
  for (const { store, result: results } of shown) for (const offer of results.items) {
    const id = offer.reference ? '' : referenceId(store.brand, offer);
    if (!ids.has(id)) continue;
    const all = seen.get(id) ?? [];
    all.push({ store, results, offer, key: keyOf({ ...offer, id }) });
    seen.set(id, all);
  }
  let corrected = false;
  const next = items.map(item => {
    const references = item.references.reduce((all, one) => correct(all, one, seen.get(one.id) ?? [], now), item.references);
    if (references === item.references) return item;
    corrected = true;
    return { ...item, references };
  });
  return corrected ? next : items;
}

/** The list with the EANs that are known now: a product kept under the number of a retailer goes under its EAN, and stays chosen.
 * The same list when it changes nothing. @param {readonly Item[]} items @param {ReadonlyMap<string, string>} links @returns {readonly Item[]} */
export function recodeItems(items, links) {
  const next = items.map(item => { const references = recode(item.references, links); return references === item.references ? item : { ...item, references }; });
  return next.some((item, at) => item !== items[at]) ? next : items;
}

/** @param {readonly Item[]} items */
export function writeItems(items) {
  return JSON.stringify({ v: VERSION, items });
}

/** @param {string | null} raw @param {string} list The name of what it holds. @returns {unknown[] | null} */
function saved(raw, list) {
  let value;
  try { value = JSON.parse(raw ?? ''); } catch { return null; }
  const entries = record(value) && value.v === VERSION ? value[list] : null;
  return Array.isArray(entries) ? entries : null;
}

/** The saved list; null when there is one that this version cannot read. An unreadable item is left out alone, and so is
 * an unreadable word, product or quantity, or an item whose name another one has already. A choice without any product is none.
 * @param {string | null} raw @param {number} [now] @returns {readonly Item[] | null} */
export function readItems(raw, now = Date.now()) {
  if (raw === null) return [];
  const entries = saved(raw, 'items');
  if (!entries) return null;
  /** @type {Map<string, Item>} */
  const items = new Map();
  for (const item of entries) {
    if (items.size >= MAX_ITEMS) break;
    if (!record(item) || !text(item.id, 60) || items.has(item.id) || !text(item.name, MAX_NAME, MIN_SEARCH)) continue;
    const name = itemName(item.name);
    // Two items of one name would be one search: the first one stays.
    if (!name || named([...items.values()], name)) continue;
    const references = readReferences(item.references), need = readNeed(item.need), rules = readRules(item.rules), taken = readTaken(item.taken, now);
    items.set(item.id, { id: item.id, name, words: ownWords(name, Array.isArray(item.words) ? item.words : []), ...(need && { need }), ...(rules && { rules }), references,
      chosen: item.chosen === true && references.length > 0, ...(taken && { taken }) });
  }
  return [...items.values()];
}

/** What the former versions kept apart, as they read it: the items of the list, and the articles of the basket with the products
 * ticked for each. @param {string | null} listRaw @param {string | null} basketRaw */
function former(listRaw, basketRaw) {
  /** @type {Map<string, {id: string, name: string, words: readonly unknown[]}>} */
  const list = new Map();
  for (const item of saved(listRaw, 'items') ?? []) {
    if (list.size >= MAX_ITEMS) break;
    if (!record(item) || !text(item.id, 60) || list.has(item.id) || !text(item.name, MAX_NAME, MIN_SEARCH)) continue;
    const name = itemName(item.name);
    if (name && !named([...list.values()], name)) list.set(item.id, { id: item.id, name, words: Array.isArray(item.words) ? item.words : [] });
  }
  /** @type {Map<string, {id: string, name: string, search: string, need: Need | undefined, references: Reference[]}>} */
  const basket = new Map();
  for (const article of saved(basketRaw, 'articles') ?? []) {
    if (basket.size >= MAX_ITEMS) break;
    if (!record(article) || !text(article.id, 60) || basket.has(article.id) || !text(article.name, MAX_NAME)) continue;
    const references = readReferences(article.references);
    const search = text(article.search, MAX_SEARCH, MIN_SEARCH) ? article.search : '';
    if (references.length) basket.set(article.id, { id: article.id, name: article.name, search, need: readNeed(article.need), references });
  }
  return { list: [...list.values()], basket: [...basket.values()] };
}

/**
 * The list that the former list and the former basket make together, for the first time this version opens. The items of the
 * list come first, in their order, each with the article it made in the basket: the one that has its identifier, otherwise the one
 * that has its name. What such an article was searched with, when it is not the name, becomes a word to try while there is room.
 * Then the articles that were only in the basket, in theirs, under what they were searched with when it is known: the name of an
 * article was a label of the visitor's own (« Pour dimanche »), that no shop is to be asked for. What was ticked is a choice.
 * Two articles of one name are one line, with the products of both, unless they hold different products for different
 * quantities: the second one is then named by its first product, when no line has that name.
 * @param {string | null} listRaw What `price-checker.list` holds. @param {string | null} basketRaw What `price-checker.basket` holds.
 * @returns {readonly Item[]}
 */
export function migrate(listRaw, basketRaw) {
  const { list, basket } = former(listRaw, basketRaw), ids = new Set(list.map(item => item.id));
  /** @type {Item[]} */
  const items = list.map(({ id, name, words }) => ({ id, name, words: ownWords(name, words), references: [], chosen: false }));
  /** @param {string} name */
  const called = name => items.findIndex(item => searchKey(item.name) === searchKey(name));
  // An identifier tells more than a name: the article that has the one of an item is the first to fill it.
  for (const article of [...basket.filter(({ id }) => ids.has(id)), ...basket.filter(({ id }) => !ids.has(id))]) {
    const made = itemName(article.references[0]?.name ?? '');
    let name = itemName(article.name), at = items.findIndex(item => item.id === article.id);
    if (at < 0) at = items.findIndex(item => ids.has(item.id) && searchKey(item.name) === searchKey(article.name));
    if (at < 0) {
      const searched = itemName(article.search);
      name = (searchKey(searched) !== searchKey(name) && searched) || name || made;
      at = called(name);
    }
    const twin = items[at];
    // The same name, but neither the same products nor the same quantity: two things that the visitor told apart.
    if (twin?.chosen && twin.id !== article.id && JSON.stringify(twin.need ?? null) !== JSON.stringify(article.need ?? null) &&
        !article.references.some(({ id }) => twin.references.some(other => other.id === id)) && made && called(made) < 0) {
      [name, at] = [made, -1];
    }
    if (at < 0 && name && items.length < MAX_ITEMS) at = items.push({ id: article.id, name, words: [], references: [], chosen: false }) - 1;
    const item = items[at];
    if (!item) continue;
    const need = item.need ?? article.need;
    const word = article.search || (item.name === made ? article.name : '');
    items[at] = { ...item, words: ownWords(item.name, [...item.words, word]), ...(need && { need }),
      references: taken(item.references, [...item.references, ...article.references], true), chosen: true };
  }
  return items;
}
