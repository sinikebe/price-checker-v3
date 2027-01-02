// @ts-check
/* A list that several devices share: what of the local list and of the stores is shared, the changes between two states of it,
 * and the local list once the server said what the shared one is. Last change wins, field by field; a removal wins over a change.
 * Prices are won by nobody: the latest seen in each store stays, so they only ever get newer. What stays on the device (prices of
 * stores that are not shared, the numbers of the retailers, where the stores were looked for) never leaves it and survives.
 * No DOM, storage or network here, so it can be tested on its own. */
import { MAX_ITEMS, MAX_NAME, itemName, ownWords, readTaken } from './items.js';
import { searchKey } from './price-cache.js';
import { readHolds, readNeed } from './quantity.js';
import { readRules } from './rules.js';
import { BRANDS, productPage } from './retailers.js';
import { keyOf } from './selection.js';
import { areaOf, brandOf, record, storeId, text } from './stores.js';

/** @typedef {import('./items.js').Item} Item */
/** @typedef {import('./selection.js').Reference} Reference */
/** @typedef {import('./selection.js').SeenPrice} SeenPrice */
/** @typedef {import('./stores.js').Store} Store */
/** The last price that a shared store showed for a product. `price` is null when it was unavailable. `area` is where it delivers for that
 * price: one name stands for every area of a retailer.
 * @typedef {{store: string, price: number | null, unit: string, at: string, url?: string, catalogue?: true, area?: string}} Price */
/** The shared stores, by what names them, and where each delivers. @typedef {ReadonlyMap<string, string>} Shared */
/** A product kept for an article, with what the visitor said one package holds. Its prices are sorted by store.
 * @typedef {{id: string, name: string, brand: string, quantity: string, holds?: import('./quantity.js').Holds, prices: Price[]}} Pick */
/** The products of an article: those the visitor ticked when `chosen`, otherwise what a device proposed. Null without any.
 * @typedef {{chosen: boolean, list: Pick[]} | null} Picks */
/** One article as all the devices know it. The list is sorted by `pos`, then `id`.
 * @typedef {{id: string, pos: number, name: string, words: string[], need: import('./quantity.js').Need | null, rules: import('./rules.js').Rules | null,
 *   picks: Picks, taken: string | null}} SharedItem */
/** A store as all the devices know it: never where it was looked for from, nor how far that is.
 * @typedef {{brand: string, channel: import('./retailers.js').Channel, key: string, name: string, address: string,
 *   identification: Store['identification'], area: {city: string, postcode: string} | null}} SharedStore */
/** `stores` replaces them all.
 * @typedef {{op: 'put', item: SharedItem} | {op: 'set', id: string, fields: Partial<Omit<SharedItem, 'id'>>} | {op: 'del', id: string} | {op: 'stores', stores: SharedStore[]}} Change */

export const MAX_PICKS = 10, MAX_SHARED_STORES = 20;
/** What the server accepts for one article without its `rules`, and for the texts of a product and of a price. */
const MAX_JSON = 12_000, PICK_NAME = 200, PICK_BRAND = 100, PICK_QUANTITY = 100, MAX_STORE_ID = 1200, MAX_UNIT = 100, MAX_URL = 500, MAX_AREA = 120;
const DAY = 86_400_000;
/** What is compared and sent one by one. */
const FIELDS = /** @type {const} */ (['pos', 'name', 'words', 'need', 'rules', 'picks', 'taken']);

/** Every value here is built with its keys in one order. @param {unknown} a @param {unknown} b */
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
/** @param {SharedItem} a @param {SharedItem} b */
const inOrder = (a, b) => a.pos - b.pos || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** @template {{id: string}} T @param {readonly T[]} list @returns {Map<string, T>} */
const byId = list => new Map(list.map(one => [one.id, one]));
/** @param {{store: string}} a @param {{store: string}} b */
const byStore = (a, b) => (a.store < b.store ? -1 : a.store > b.store ? 1 : 0);

/** No longer than the server accepts, never cut in the middle of a character. @param {string} raw @param {number} max */
function cut(raw, max) {
  if (raw.length <= max) return raw;
  let kept = '';
  for (const character of raw) { if (kept.length + character.length > max) break; kept += character; }
  return kept;
}

/** What a store says to all the devices. @param {Store} store @returns {SharedStore} */
const shareStore = ({ brand, channel, key, name, address, identification, delivery_area: area }) =>
  ({ brand, channel, key, name, address, identification, area: area ? { city: area.city, postcode: area.postcode } : null });

/** The stores that this device shares: the first twenty. Nothing of where they were looked for.
 * @param {readonly Store[]} stores @returns {SharedStore[]} */
export const shareStores = stores => stores.slice(0, MAX_SHARED_STORES).map(shareStore);

/** The store that a shared one is here: the one this device has when it says the same, with what only this device knows of it.
 * @param {readonly SharedStore[]} shared @param {readonly Store[]} [known] @returns {Store[]} */
export function localStores(shared, known = []) {
  const mine = new Map(known.map(store => [storeId(store), store]));
  return shared.map(one => {
    const had = mine.get(storeId(one));
    if (had && same(shareStore(had), one)) return had;
    const { brand, channel, key, name, address, identification, area } = one;
    return { key, brand, channel, name, address, distance_km: null, services: [], identification, searched_from: '', ...(area && { delivery_area: { city: area.city, postcode: area.postcode } }) };
  });
}

/** Stores that came from outside: what this device could not keep is left out, each store once, twenty at most.
 * @param {unknown} value @returns {SharedStore[]} */
export function readSharedStores(value) {
  if (!Array.isArray(value)) return [];
  /** @type {Map<string, SharedStore>} */
  const stores = new Map();
  for (const one of value) {
    if (stores.size >= MAX_SHARED_STORES) break;
    if (!record(one) || !BRANDS.some(brand => brand.id === one.brand) || (one.channel !== 'drive' && one.channel !== 'delivery') || !text(one.key, 1000) ||
        !text(one.name, 250) || !text(one.address, 300) || !['store_id', 'name_address', 'delivery_area'].includes(String(one.identification))) continue;
    const { area } = one, there = one.identification === 'delivery_area';
    // As a store is read here: a place to deliver to is named by its area, and nothing else has one.
    if (there ? one.channel !== 'delivery' || !record(area) || !text(area.city, 100) || typeof area.postcode !== 'string' || !/^\d{5}$/.test(area.postcode) : area !== null && area !== undefined) continue;
    /** @type {SharedStore} */
    const store = { brand: String(one.brand), channel: one.channel, key: one.key, name: one.name, address: one.address, identification: /** @type {Store['identification']} */ (one.identification),
      area: there && record(area) ? { city: String(area.city), postcode: String(area.postcode) } : null };
    if (!stores.has(storeId(store))) stores.set(storeId(store), store);
  }
  return [...stores.values()];
}

/** The last `stores` of these changes, if any. @param {readonly Change[]} changes @returns {SharedStore[] | undefined} */
const storesOf = changes => changes.reduce((/** @type {SharedStore[] | undefined} */ last, change) => (change.op === 'stores' ? change.stores : last), undefined);

/**
 * The stores of this device after the server said which are shared: last change wins, as a whole, in the order given, also when
 * somebody took them all away. Those changed here that the server does not know yet stay: so do those of a device that joins a list
 * which never had any, since nothing was ever said of them. Returns the same array when nothing changes.
 * @param {readonly Store[]} stores @param {{base: readonly SharedStore[], sent: readonly Change[], remote: readonly SharedStore[], mine: boolean}} told
 * @returns {readonly Store[]}
 */
export function receivedStores(stores, { base, sent, remote, mine }) {
  const here = shareStores(stores), said = storesOf(sent);
  // The same already: what this device has beyond the twenty that are shared stays here.
  if (same(here, remote) || !same(here, mine ? said ?? base : base) || (!mine && said && !same(said, base))) return stores;
  const next = localStores(remote, stores);
  return next.length === stores.length && next.every((store, at) => store === stores[at]) ? stores : next;
}

/** The later of two prices of one product in one store; at the same date, a fixed rule that every device has. @param {Price} a @param {Price} b */
function later(a, b) {
  const first = Date.parse(a.at), second = Date.parse(b.at);
  return first !== second ? (first > second ? a : b) : JSON.stringify(a) >= JSON.stringify(b) ? a : b;
}

/** Whether a price is one of a shared store, for where that store delivers now. @param {{store: string, area?: string}} price @param {Shared} stores */
const holdsAt = ({ store, area = '' }, stores) => stores.get(store) === area;
/** The prices of both sides, the latest of each store. @param {readonly Price[]} here @param {readonly Price[]} there @param {Shared} stores */
function joined(here, there, stores) {
  /** @type {Map<string, Price>} */
  const all = new Map();
  for (const price of [...here, ...there]) { const known = all.get(price.store); if (holdsAt(price, stores)) all.set(price.store, known ? later(known, price) : price); }
  return [...all.values()].sort(byStore);
}

/** What a price seen here says to the others. @param {SeenPrice} seen @returns {Price} */
function sharePrice(seen) {
  const url = productPage(brandOf(seen.store), seen.url);
  return { store: seen.store, price: seen.price, unit: cut(seen.unit, MAX_UNIT), at: seen.at, ...(url && url.length <= MAX_URL && { url }), ...(seen.catalogue && { catalogue: /** @type {const} */ (true) }), ...(seen.area && { area: seen.area }) };
}

/** A product without what the stores said of it: what a last change wins. @param {Pick} pick */
const product = ({ id, name, brand, quantity, holds }) => ({ id, name, brand, quantity, ...(holds && { holds }) });
/** @param {Picks | undefined} picks */
const products = picks => (picks ? { chosen: picks.chosen, list: picks.list.map(product) } : null);
/** Whether these products are proposed in an order of the visitor's own: each then only has the prices of the stores where it comes first, and a
 * price that is not there was taken away. @param {{rules: SharedItem['rules'], picks: Picks}} one */
const inOwnOrder = ({ rules, picks }) => !!rules?.sort && !picks?.chosen;

/** @param {Reference} reference @param {Shared} stores @param {number} now @returns {Pick} */
function pick({ id, name, brand, quantity, holds, prices }, stores, now) {
  const held = readHolds(holds);
  return { id, name: cut(name, PICK_NAME), brand: cut(brand, PICK_BRAND), quantity: cut(quantity, PICK_QUANTITY), ...(held && { holds: held }),
    // A date later than tomorrow is a clock that was wrong: it would stand against every price to come.
    prices: prices.filter(seen => holdsAt(seen, stores) && seen.store.length <= MAX_STORE_ID && Date.parse(seen.at) <= now + DAY).map(sharePrice).sort(byStore) };
}

/** How much an article takes of what the server accepts. What is asked of its products does not count: a page that does not know of it would
 * leave out other prices than this one, and each would put back those of the other. @param {SharedItem} one */
const weigh = one => JSON.stringify({ ...one, rules: undefined }).length;

/** An article with as many of its products as the server accepts, all their prices left: the last ones are left on this device
 * rather than the whole article refused. @param {SharedItem} one @returns {SharedItem} */
function trimmed(one) {
  if (!one.picks) return one;
  let { list } = one.picks;
  const bare = () => weigh({ ...one, picks: { chosen: !!one.picks?.chosen, list: list.map(each => ({ ...each, prices: [] })) } });
  while (list.length > 1 && bare() > MAX_JSON) list = list.slice(0, -1);
  return list === one.picks.list ? one : { ...one, picks: { chosen: one.picks.chosen, list } };
}

/**
 * An article no longer than the server accepts. The prices that are left out are the oldest, by a rule that only looks at what
 * the article holds: every device leaves out the same ones, and none sends back what another one left out. Each price counts for
 * its own text, whatever the others are: a device that knows more prices than another keeps the same ones of those both know.
 * @param {SharedItem} one Already `trimmed`. @returns {SharedItem}
 */
function fitted(one) {
  if (!one.picks) return one;
  const { chosen, list } = one.picks, count = list.reduce((sum, each) => sum + each.prices.length, 0);
  if (weigh(one) + count <= MAX_JSON) return one;
  let room = MAX_JSON - weigh({ ...one, picks: { chosen, list: list.map(each => ({ ...each, prices: [] })) } });
  const all = list.flatMap((each, at) => each.prices.map(price => ({ at, price, when: Date.parse(price.at), text: JSON.stringify(price) })));
  // The latest first; at the same date, the same fixed rule as between two prices of one store.
  all.sort((a, b) => b.when - a.when || (a.text > b.text ? -1 : a.text < b.text ? 1 : a.at - b.at));
  /** @type {Set<Price>} */
  const kept = new Set();
  for (const { price, text: json } of all) if (json.length + 1 <= room) { room -= json.length + 1; kept.add(price); }
  return { ...one, picks: { chosen, list: list.map(each => ({ ...each, prices: each.prices.filter(price => kept.has(price)) })) } };
}

/** @param {Item} item @param {number} pos @param {Shared} stores @param {number} now @returns {SharedItem} Not `fitted` yet. */
function shared(item, pos, stores, now) {
  return trimmed({ id: item.id, pos, name: item.name, words: [...item.words], need: item.need ? { amount: item.need.amount, unit: item.need.unit } : null, rules: readRules(item.rules) ?? null,
    picks: item.references.length ? { chosen: item.chosen, list: item.references.slice(0, MAX_PICKS).map(reference => pick(reference, stores, now)) } : null, taken: item.taken ?? null });
}

/** The place of each article: one of `base` keeps its `pos`; new ones stand between their neighbours, so that adding one changes no other.
 * @param {readonly Item[]} items @param {readonly SharedItem[]} base @returns {number[]} */
function placed(items, base) {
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
  return places.map(place => place ?? 0);
}
/** @param {readonly Store[]} stores @returns {Shared} */
const sharedAreas = stores => new Map(stores.slice(0, MAX_SHARED_STORES).map(store => [storeId(store), areaOf(store)]));

/**
 * What the local list shares, in its order: the articles, the products kept for each, chosen or only proposed, and the last
 * price of each in the shared stores.
 * @param {readonly Item[]} items @param {readonly SharedItem[]} base What the server last said. @param {readonly Store[]} [stores] Those of
 * this device: only their prices are shared. @param {number} [now] @returns {SharedItem[]}
 */
export function shareItems(items, base, stores = [], now = Date.now()) {
  const places = placed(items, base), areas = sharedAreas(stores);
  return items.map((item, at) => fitted(shared(item, places[at] ?? 0, areas, now)));
}

/** The smallest changes from one state of the shared articles to another: removals first, they make room.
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

/** The articles after changes, as the server applies them: a `set` for an article that is not there does nothing.
 * @param {readonly SharedItem[]} list @param {readonly Change[]} changes @returns {SharedItem[]} */
export function applied(list, changes) {
  const all = byId(list);
  for (const change of changes) {
    if (change.op === 'put') all.set(change.item.id, change.item);
    else if (change.op === 'del') all.delete(change.id);
    else if (change.op === 'set') { const old = all.get(change.id); if (old) all.set(change.id, { ...old, ...change.fields, id: old.id }); }
  }
  return [...all.values()].sort(inOrder);
}

/** The stores after changes. @param {readonly SharedStore[]} stores @param {readonly Change[]} changes @returns {readonly SharedStore[]} */
export const appliedStores = (stores, changes) => storesOf(changes) ?? stores;

/** A price learnt from the others, as this device keeps those it saw. @param {Price} price @param {Store} store @returns {SeenPrice} */
const seenPrice = ({ store: id, price, unit, at, url, catalogue }, store) =>
  ({ store: id, name: store.name, channel: store.channel, area: areaOf(store), catalogue: catalogue === true, price, unit, ...(url && { url }), at });

/** The local article that a shared one makes. @param {SharedItem} now Not `fitted`: with every price known. @param {ReadonlyMap<string, Store>} stores Those shared, by what names them.
 * @param {Item} [item] What this device has for it. @param {SharedItem} [was] What that shares, not `fitted` either. @returns {Item} */
function localItem(now, stores, item, was) {
  if (item && was && FIELDS.every(field => field === 'pos' || same(now[field], was[field]))) return item;
  let references = item?.references ?? [], chosen = item?.chosen ?? false;
  const picks = byId(now.picks?.list ?? []);
  if (!item || !was || !same(products(now.picks), products(was.picks))) {
    // A product that this device knows keeps what was seen and said of it here: prices of its other stores, numbers of the retailers.
    const known = byId(references);
    references = (now.picks?.list ?? []).map(one => {
      const mine = known.get(one.id);
      if (!mine || keyOf(mine) !== keyOf(one)) return { ...product(one), prices: [] };
      if (same(product(pick(mine, new Map(), 0)), product(one))) return mine;
      const { holds: _, ...rest } = mine;
      return { ...rest, ...product(one) };
    });
    chosen = !!now.picks?.chosen && references.length > 0;
  }
  // The prices that the others saw later, with the name of the store as this device has it. What this device alone knows stays.
  references = references.map(reference => {
    const news = (picks.get(reference.id)?.prices ?? []).flatMap(price => {
      const store = stores.get(price.store), mine = reference.prices.find(seen => seen.store === price.store);
      return store && (price.area ?? '') === areaOf(store) && !(mine && same(sharePrice(mine), price)) ? [seenPrice(price, store)] : [];
    });
    // In an order of the visitor's own, a price of a shared store that the others do not have any more went to another product.
    const mine = inOwnOrder(now) ? reference.prices.filter(seen => { const store = stores.get(seen.store); return !store || seen.area !== areaOf(store) || picks.get(reference.id)?.prices.some(price => price.store === seen.store); }) : reference.prices;
    if (!news.length) return mine.length === reference.prices.length ? reference : { ...reference, prices: mine };
    const told = new Map(news.map(seen => [seen.store, seen]));
    return { ...reference, prices: [...mine.map(seen => told.get(seen.store) ?? seen), ...news.filter(seen => !reference.prices.some(mine => mine.store === seen.store))] };
  });
  if (item && same(references, item.references)) references = item.references;
  return { id: now.id, name: now.name, words: now.words, ...(now.need && { need: now.need }), ...(now.rules && { rules: now.rules }), references, chosen, ...(now.taken && { taken: now.taken }) };
}

/**
 * The local list after the server said what the shared one is. A field changed here that the server does not know yet stays;
 * everything else follows the server. An article removed on either side is removed. The products of an article are one field,
 * prices put aside; what is only proposed here never wins over a choice made elsewhere. Each product that stays has, for each
 * shared store, the later price of the two sides; when they are proposed in an order of the visitor's own, only for the stores that the side
 * which wins proposes it for. Two articles of one name are one search here: the first by pos then id stays,
 * and since the other one is still in `remote`, the next `changesOf` removes it for everybody. Beyond MAX_ITEMS, those that the
 * server does not have yet go first. Returns the same array when nothing changes. `remote` and `base` come from `readShared`,
 * which is where a `taken` too old or too far ahead becomes none.
 * @param {readonly Item[]} items The local list.
 * @param {{base: readonly SharedItem[], sent: readonly Change[], remote: readonly SharedItem[], mine: boolean, stores?: readonly Store[], now?: number}} told
 * `base`: what the server said before. `sent`: changes of ours that it did not answer yet. `remote`: the whole list now. `mine`: whether
 * this is the answer to `sent`; otherwise nothing says whether the server has them. `stores`: those of this device once it knows which
 * are shared (`receivedStores`).
 * @returns {readonly Item[]}
 */
export function received(items, { base, sent, remote, mine, stores = [], now: today = Date.now() }) {
  const ours = sent.length ? applied(base, sent) : [...base], places = placed(items, ours), areas = sharedAreas(stores);
  // With every price this device knows, and as it would be sent.
  const wide = items.map((item, at) => shared(item, places[at] ?? 0, areas, today)), local = wide.map(fitted);
  const before = byId(base), told = byId(ours), there = byId(remote), here = new Set(items.map(({ id }) => id));
  /** @type {{now: SharedItem, item?: Item, was?: SharedItem, known: boolean}[]} */
  let all = [];
  local.forEach((was, at) => {
    const now = there.get(was.id), old = before.get(was.id), said = told.get(was.id), item = items[at], full = wide[at] ?? was;
    if (!now) {
      // Removed for everybody, unless the server never had it from what it answered: it is new here, or put back here.
      if (!(mine ? said : old && said)) all.push({ now: full, item, was: full, known: false });
      return;
    }
    // What the server last knew of it from this device.
    const from = mine || !old ? said : old;
    /** @param {(one: SharedItem) => unknown} of @returns Whether what this device has of it is not known by the server yet. */
    const own = of => !from || !same(of(was), of(from)) || (!mine && !!old && !!said && !same(of(said), of(old)));
    /** @type {any} */
    const one = { ...now };
    // No device moves an article: where the server put it is where it is.
    for (const field of FIELDS) if (field !== 'pos' && field !== 'picks' && own(each => each[field])) one[field] = was[field];
    // A device that searches proposes while somebody chooses: the choice stays.
    const proposed = !was.picks?.chosen && !old?.picks?.chosen && !!now.picks?.chosen;
    // In an order of the visitor's own, which store each product is proposed for is part of what the last change wins. A store that was
    // taken out moves no product.
    const ordered = inOwnOrder({ rules: one.rules, picks: was.picks }) && inOwnOrder({ rules: one.rules, picks: now.picks });
    /** @param {SharedItem} each */
    const placing = each => (ordered ? [products(each.picks), each.picks?.list.map(({ prices }) => prices.flatMap(({ store }) => (areas.has(store) ? [store] : [])))] : products(each.picks));
    const side = own(placing) && !proposed ? full : now, kept = side.picks;
    /** The prices that one side has for a product, and not for another one of the same number. @param {SharedItem} side @param {Pick} each */
    const pricesOf = (side, each) => side.picks?.list.find(other => other.id === each.id && keyOf(other) === keyOf(each))?.prices ?? [];
    one.picks = kept && { chosen: kept.chosen, list: kept.list.map(each => ({ ...each,
      prices: joined(pricesOf(full, each), pricesOf(now, each), areas).filter(({ store }) => !ordered || each.prices.some(price => price.store === store)) })) };
    all.push({ now: one, item, was: full, known: true });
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

  const known = new Map(stores.slice(0, MAX_SHARED_STORES).map(store => [storeId(store), store]));
  const next = all.map(({ now, item, was }) => localItem(now, known, item, was));
  return next.length === items.length && next.every((item, at) => item === items[at]) ? items : next;
}

/** @param {unknown} value @param {number} now @returns {Price | null} */
function readPrice(value, now) {
  if (!record(value) || !text(value.store, MAX_STORE_ID) || !text(value.unit, MAX_UNIT, 0) || !text(value.at, 40) || !(Date.parse(value.at) <= now + DAY) ||
      (value.area !== undefined && !text(value.area, MAX_AREA)) || (value.price !== null && (typeof value.price !== 'number' || !Number.isFinite(value.price) || value.price <= 0 || value.price >= 10000))) return null;
  const url = productPage(brandOf(value.store), value.url);
  return { store: value.store, price: value.price, unit: value.unit, at: value.at, ...(url && url.length <= MAX_URL && { url }), ...(value.catalogue === true && { catalogue: /** @type {const} */ (true) }), ...(typeof value.area === 'string' && { area: value.area }) };
}

/** @param {unknown} value @param {number} now @returns {Picks} */
function readPicks(value, now) {
  // The first version sent an array: always a choice, and no price.
  const list = Array.isArray(value) ? value : record(value) && Array.isArray(value.list) ? value.list : null;
  if (!list) return null;
  /** @type {Map<string, Pick>} */
  const picks = new Map();
  for (const one of list) {
    if (picks.size >= MAX_PICKS) break;
    if (!record(one) || !text(one.id, 60) || picks.has(one.id) || !text(one.name, PICK_NAME) || !text(one.brand, PICK_BRAND, 0) || !text(one.quantity, PICK_QUANTITY, 0)) continue;
    const holds = readHolds(one.holds), prices = (Array.isArray(one.prices) ? one.prices : []).flatMap(price => readPrice(price, now) ?? []);
    picks.set(one.id, { id: one.id, name: one.name, brand: one.brand, quantity: one.quantity, ...(holds && { holds }), prices: joined(prices, [], new Map(prices.map(({ store, area = '' }) => [store, area]))).slice(0, MAX_SHARED_STORES) });
  }
  return picks.size ? { chosen: Array.isArray(value) || (record(value) && value.chosen === true), list: [...picks.values()] } : null;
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
    items.set(one.id, { id: one.id, pos: one.pos, name, words: ownWords('', Array.isArray(one.words) ? one.words : []), need: readNeed(one.need) ?? null, rules: readRules(one.rules) ?? null,
      picks: readPicks(one.picks, now), taken: readTaken(one.taken, now) });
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
    if (one.op === 'stores') changes.push({ op: 'stores', stores: readSharedStores(one.stores) });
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
