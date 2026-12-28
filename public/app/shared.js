// @ts-check
/* A list that several devices share: what of the local list is shared, the changes between two states of it, and the local
 * list once the server said what the shared one is. Last change wins, field by field; a removal wins over a change. What stays
 * on the device (prices, proposals, what a package holds) never leaves it and survives. No DOM, storage or network here, so it
 * can be tested on its own. */
import { MAX_ITEMS, MAX_NAME, itemName, ownWords, readTaken } from './items.js';
import { searchKey } from './price-cache.js';
import { readNeed } from './quantity.js';
import { record, text } from './stores.js';

/** @typedef {import('./items.js').Item} Item */
/** @typedef {import('./selection.js').Reference} Reference */
/** A product that a visitor chose, without anything a store said of it. @typedef {{id: string, name: string, brand: string, quantity: string}} Pick */
/** One article as all the devices know it. The list is sorted by `pos`, then `id`. `picks` is null when the visitor chose nothing.
 * @typedef {{id: string, pos: number, name: string, words: string[], need: import('./quantity.js').Need | null, picks: Pick[] | null, taken: string | null}} SharedItem */
/** @typedef {{op: 'put', item: SharedItem} | {op: 'set', id: string, fields: Partial<Omit<SharedItem, 'id'>>} | {op: 'del', id: string}} Change */

export const MAX_PICKS = 10;
/** What the server accepts for one article, and for the texts of a pick. */
const MAX_JSON = 6000, PICK_NAME = 200, PICK_BRAND = 100, PICK_QUANTITY = 100;
/** What is compared and sent one by one. */
const FIELDS = /** @type {const} */ (['pos', 'name', 'words', 'need', 'picks', 'taken']);

/** Every value here is built with its keys in one order. @param {unknown} a @param {unknown} b */
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
/** @param {SharedItem} a @param {SharedItem} b */
const inOrder = (a, b) => a.pos - b.pos || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** @template {{id: string}} T @param {readonly T[]} list @returns {Map<string, T>} */
const byId = list => new Map(list.map(one => [one.id, one]));

/** No longer than the server accepts, never cut in the middle of a character. @param {string} raw @param {number} max */
function cut(raw, max) {
  if (raw.length <= max) return raw;
  let kept = '';
  for (const character of raw) { if (kept.length + character.length > max) break; kept += character; }
  return kept;
}

/** @param {Pick} reference @returns {Pick} */
const pick = ({ id, name, brand, quantity }) => ({ id, name: cut(name, PICK_NAME), brand: cut(brand, PICK_BRAND), quantity: cut(quantity, PICK_QUANTITY) });

/** @param {Item} item @param {number} pos @returns {SharedItem} */
function shared(item, pos) {
  /** @type {SharedItem} */
  const one = { id: item.id, pos, name: item.name, words: [...item.words], need: item.need ? { amount: item.need.amount, unit: item.need.unit } : null,
    picks: item.chosen && item.references.length ? item.references.slice(0, MAX_PICKS).map(pick) : null, taken: item.taken ?? null };
  // Long names full of quotes: the last products are left on this device rather than the whole article refused.
  while (one.picks && one.picks.length > 1 && JSON.stringify(one).length > MAX_JSON) one.picks = one.picks.slice(0, -1);
  return one;
}

/**
 * What the local list shares, in its order. An article of `base` keeps its `pos`; new ones stand between their neighbours, so
 * that adding one changes no other.
 * @param {readonly Item[]} items @param {readonly SharedItem[]} base What the server last said. @returns {SharedItem[]}
 */
export function shareItems(items, base) {
  const known = new Map(base.map(({ id, pos }) => [id, pos]));
  /** @type {(number | undefined)[]} */
  const places = items.map(({ id }) => known.get(id));
  for (let at = 0; at < places.length; at++) {
    if (places[at] !== undefined) continue;
    let end = at;
    while (end < places.length && places[end] === undefined) end++;
    const before = at ? places[at - 1] : undefined, after = places[end], count = end - at;
    for (let nth = 0; nth < count; nth++) {
      places[at + nth] = before === undefined ? (after === undefined ? nth : after - (count - nth))
        : after === undefined ? before + nth + 1 : before + (after - before) * (nth + 1) / (count + 1);
    }
    at = end;
  }
  return items.map((item, at) => shared(item, places[at] ?? 0));
}

/** The smallest changes from one state of the shared list to another: removals first, they make room.
 * @param {readonly SharedItem[]} base @param {readonly SharedItem[]} now @returns {Change[]} */
export function changesOf(base, now) {
  const before = byId(base), after = byId(now);
  /** @type {Change[]} */
  const changes = base.filter(({ id }) => !after.has(id)).map(({ id }) => ({ op: 'del', id }));
  for (const item of now) {
    const old = before.get(item.id);
    if (!old) { changes.push({ op: 'put', item }); continue; }
    const differing = FIELDS.filter(field => !same(item[field], old[field]));
    if (differing.length) changes.push({ op: 'set', id: item.id, fields: Object.fromEntries(differing.map(field => [field, item[field]])) });
  }
  return changes;
}

/** The list after changes, as the server applies them: a `set` for an article that is not there does nothing.
 * @param {readonly SharedItem[]} list @param {readonly Change[]} changes @returns {SharedItem[]} */
export function applied(list, changes) {
  const all = byId(list);
  for (const change of changes) {
    if (change.op === 'put') all.set(change.item.id, change.item);
    else if (change.op === 'del') all.delete(change.id);
    else { const old = all.get(change.id); if (old) all.set(change.id, { ...old, ...change.fields, id: old.id }); }
  }
  return [...all.values()].sort(inOrder);
}

/** The local article that a shared one makes. @param {SharedItem} now @param {Item} [item] What this device has for it.
 * @param {SharedItem} [was] What that shared before. @returns {Item} */
function localItem(now, item, was) {
  if (item && was && FIELDS.every(field => field === 'pos' || same(now[field], was[field]))) return item;
  let references = item?.references ?? [], chosen = item?.chosen ?? false;
  if (!item || !was || !same(now.picks, was.picks)) {
    // A product that this device knows keeps what was seen and said of it here, chosen or only proposed until now.
    const known = byId(references);
    references = (now.picks ?? []).map(one => { const mine = known.get(one.id); return !mine ? { ...one, prices: [] } : same(pick(mine), one) ? mine : { ...mine, ...one }; });
    chosen = references.length > 0;
  }
  // A proposal was made for the former name: it goes away with it, as when it is renamed here.
  if (item && !chosen && now.name !== item.name) references = [];
  return { id: now.id, name: now.name, words: now.words, ...(now.need && { need: now.need }), references, chosen, ...(now.taken && { taken: now.taken }) };
}

/**
 * The local list after the server said what the shared one is. A field changed here that the server does not know yet stays;
 * everything else follows the server. An article removed on either side is removed. Two articles of one name are one search
 * here: the first by pos then id stays, and since the other one is still in `remote`, the next `changesOf` removes it for
 * everybody. Beyond MAX_ITEMS, those that the server does not have yet go first. Returns the same array when nothing changes.
 * `remote` and `base` come from `readShared`, which is where a `taken` too old or too far ahead becomes none.
 * @param {readonly Item[]} items The local list.
 * @param {{base: readonly SharedItem[], sent: readonly Change[], remote: readonly SharedItem[], mine: boolean}} told `base`: what the
 * server said before. `sent`: changes of ours that it did not answer yet. `remote`: the whole list now. `mine`: whether this is
 * the answer to `sent`; otherwise nothing says whether the server has them.
 * @returns {readonly Item[]}
 */
export function received(items, { base, sent, remote, mine }) {
  const ours = sent.length ? applied(base, sent) : [...base], local = shareItems(items, ours);
  const before = byId(base), told = byId(ours), there = byId(remote), here = new Set(items.map(({ id }) => id));
  /** @type {{now: SharedItem, item?: Item, was?: SharedItem, known: boolean}[]} */
  let all = [];
  local.forEach((was, at) => {
    const now = there.get(was.id), old = before.get(was.id), said = told.get(was.id), item = items[at];
    if (!now) {
      // Removed for everybody, unless the server never had it from what it answered: it is new here, or put back here.
      if (!(mine ? said : old && said)) all.push({ now: was, item, was, known: false });
      return;
    }
    // What the server last knew of it from this device.
    const from = mine || !old ? said : old;
    /** @type {any} */
    const one = { ...now };
    // No device moves an article: where the server put it is where it is.
    for (const field of FIELDS) {
      if (field !== 'pos' && (!from || !same(was[field], from[field]) || (!mine && old && said && !same(said[field], old[field])))) one[field] = was[field];
    }
    all.push({ now: one, item, was, known: true });
  });
  // An article that this device does not have: new from the others, unless it was removed here.
  for (const now of remote) if (!here.has(now.id) && !(mine ? told.has(now.id) : before.has(now.id) || told.has(now.id))) all.push({ now, known: true });

  for (const one of all) { const words = ownWords(one.now.name, one.now.words); if (!same(words, one.now.words)) one.now = { ...one.now, words }; }
  all.sort((a, b) => inOrder(a.now, b.now));
  /** @type {Set<string>} */
  const names = new Set();
  all = all.filter(({ now }) => { const key = searchKey(now.name); return !names.has(key) && !!names.add(key); });
  for (let at = all.length - 1, extra = all.length - MAX_ITEMS; extra > 0 && at >= 0; at--) if (!all[at]?.known) { all.splice(at, 1); extra--; }
  all = all.slice(0, MAX_ITEMS);

  const next = all.map(({ now, item, was }) => localItem(now, item, was));
  return next.length === items.length && next.every((item, at) => item === items[at]) ? items : next;
}

/** @param {unknown} value @returns {Pick[] | null} */
function readPicks(value) {
  if (!Array.isArray(value)) return null;
  /** @type {Map<string, Pick>} */
  const picks = new Map();
  for (const one of value) {
    if (picks.size >= MAX_PICKS) break;
    if (!record(one) || !text(one.id, 60) || picks.has(one.id) || !text(one.name, PICK_NAME) || !text(one.brand, PICK_BRAND, 0) || !text(one.quantity, PICK_QUANTITY, 0)) continue;
    picks.set(one.id, { id: one.id, name: one.name, brand: one.brand, quantity: one.quantity });
  }
  return picks.size ? [...picks.values()] : null;
}

/**
 * Checks what came from outside, article by article, with the rules of the local list: what is unreadable is left out, an
 * article alone or one of its words, its quantity, its products. Two articles of one name both stay: `received` settles that,
 * since what it makes of them has to be told to the others.
 * @param {unknown} value @param {number} [now] @returns {SharedItem[]} Sorted by pos, then id.
 */
export function readShared(value, now = Date.now()) {
  if (!Array.isArray(value)) return [];
  /** @type {Map<string, SharedItem>} */
  const items = new Map();
  for (const one of value) {
    if (items.size >= MAX_ITEMS) break;
    if (!record(one) || !text(one.id, 60) || items.has(one.id) || typeof one.pos !== 'number' || !Number.isFinite(one.pos) || !text(one.name, MAX_NAME, 2)) continue;
    const name = itemName(one.name);
    if (!name) continue;
    // A word that the name already searches stays: two devices may have changed the name and the words at once, and `received`
    // takes it out for everybody.
    items.set(one.id, { id: one.id, pos: one.pos, name, words: ownWords('', Array.isArray(one.words) ? one.words : []), need: readNeed(one.need) ?? null,
      picks: readPicks(one.picks), taken: readTaken(one.taken, now) });
  }
  return [...items.values()].sort(inOrder);
}

/** Changes read back from storage, with the same rules. @param {unknown} value @param {number} [now] @returns {Change[]} */
export function readChanges(value, now = Date.now()) {
  if (!Array.isArray(value)) return [];
  /** @type {Change[]} */
  const changes = [];
  for (const one of value) {
    if (!record(one)) continue;
    if (one.op === 'del' && text(one.id, 60)) changes.push({ op: 'del', id: one.id });
    const [item] = one.op === 'put' ? readShared([one.item], now) : [];
    if (item) changes.push({ op: 'put', item });
    if (one.op !== 'set' || !record(one.fields)) continue;
    const { fields } = one;
    // Read as an article that has them, so that each field goes through the rules of its own.
    const [whole] = readShared([{ pos: 0, name: '??', ...fields, id: one.id }], now);
    if (whole) changes.push({ op: 'set', id: whole.id, fields: Object.fromEntries(FIELDS.filter(field => field in fields).map(field => [field, whole[field]])) });
  }
  return changes;
}
