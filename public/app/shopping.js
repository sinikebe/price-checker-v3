// @ts-check
/* « Mes courses »: what to take in each store of a way to buy the list, and what the visitor ticked as taken, kept on the
 * device for a week. A tick is for one product of one article in one store: another product or another store is not bought yet. */
import { splitBasket } from './split.js';
import { record, storeId, text } from './stores.js';
import { basketTotals } from './totals.js';

/** @typedef {import('./totals.js').Article} Article */
/** @typedef {import('./totals.js').Line} Line */
/** @typedef {import('./stores.js').Store} Store */
/** What was taken, and when it was ticked. @typedef {{item: string, reference: string, store: string, at: string}} Bought */
/** What to take in one store. @typedef {{store: Store, lines: Line[], cents: number, about: boolean}} Trip */
/** @typedef {{trips: Trip[], missing: import('./split.js').Left[], count: number, cents: number}} Plan */

/** Where the ticks are kept on the device. */
export const BOUGHT_KEY = 'price-checker.courses';
/** A tick is forgotten after this long: the next shopping starts from nothing. */
export const KEPT_MS = 7 * 86_400_000;
const MAX_BOUGHT = 300, VERSION = 1;

/** The address of the shopping in these stores, for a link. Each identity is encoded, then the whole once more: the shell
 * decodes it once. @param {readonly Store[]} stores */
export const coursesRoute = stores => `#courses=${encodeURIComponent(stores.map(store => encodeURIComponent(storeId(store))).join(' '))}`;

/** The stores an address names, among those the visitor chose; null when it names none, one that is not chosen any more, or
 * one twice. @param {string} param As the shell gives it. @param {readonly Store[]} stores @returns {Store[] | null} */
export function routeStores(param, stores) {
  /** @type {Store[]} */
  const named = [];
  for (const part of param.split(' ').filter(Boolean)) {
    let id = part;
    try { id = decodeURIComponent(part); } catch { return null; }
    const store = stores.find(other => storeId(other) === id);
    if (!store || named.includes(store)) return null;
    named.push(store);
  }
  return named.length ? named : null;
}

/** Each article where it costs the least among these stores, store by store, the one with the most articles first.
 * @param {readonly Article[]} items @param {readonly Store[]} stores @param {readonly Store[]} [chosen] All those of the visitor: what is
 * counted for an article without a quantity rests on them, as it does in « Où acheter ». @returns {Plan} */
export function plan(items, stores, chosen = stores) {
  const here = new Set(stores.map(storeId)), totals = items.length ? basketTotals(items, chosen).filter(({ store }) => here.has(storeId(store))) : [];
  const { parts, missing, count, cents } = splitBasket(items, totals, new Set());
  return { trips: parts.map(({ total: { store }, picks, cents: sum }) => ({ store, lines: picks.map(({ line }) => line), cents: sum, about: picks.some(({ line }) => !!line.content?.about) })), missing, count, cents };
}

/** @param {Line} line @returns {Omit<Bought, 'at'>} */
export const boughtKey = ({ article, reference, seen }) => ({ item: article.id, reference: reference.id, store: seen.store });

/** @param {readonly Bought[]} bought @param {Omit<Bought, 'at'>} key @param {readonly string[]} [numbers] The other names of the product: it may
 * have been ticked before its EAN was known. */
export const isBought = (bought, key, numbers = []) => bought.some(one => one.item === key.item && one.store === key.store && (one.reference === key.reference || numbers.includes(one.reference)));

/** The ticks with one more, or one fewer. An article has one at most: its former product, or its former store, is forgotten.
 * @param {readonly Bought[]} bought @param {Omit<Bought, 'at'>} key @param {boolean} on @param {number} [now] @returns {Bought[]} */
export function tick(bought, key, on, now = Date.now()) {
  const others = bought.filter(one => one.item !== key.item);
  return on ? [...others, { item: key.item, reference: key.reference, store: key.store, at: new Date(now).toISOString() }].slice(-MAX_BOUGHT) : others;
}

/** The ticks without those of these articles. @param {readonly Bought[]} bought @param {ReadonlySet<string>} items */
export const untickAll = (bought, items) => bought.filter(one => !items.has(one.item));

/** @param {readonly Bought[]} bought */
export const writeBought = bought => JSON.stringify({ v: VERSION, bought });

/** What was saved, without what is unreadable, older than a week, or dated after now: a clock that was wrong.
 * @param {string | null} raw @param {number} [now] @returns {Bought[]} */
export function readBought(raw, now = Date.now()) {
  let value;
  try { value = JSON.parse(raw ?? ''); } catch { return []; }
  if (!record(value) || value.v !== VERSION || !Array.isArray(value.bought)) return [];
  /** @type {Map<string, Bought>} */
  const bought = new Map();
  for (const one of value.bought.slice(-MAX_BOUGHT)) {
    if (!record(one) || !text(one.item, 60) || !text(one.reference, 60) || !text(one.store, 2500) || !text(one.at, 40)) continue;
    const at = Date.parse(one.at);
    if (Number.isNaN(at) || at > now || now - at > KEPT_MS) continue;
    bought.set(one.item, { item: one.item, reference: one.reference, store: one.store, at: one.at });
  }
  return [...bought.values()];
}
